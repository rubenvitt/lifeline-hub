//! Benachrichtigungen (LLH-1207, Change `kcjecn9e-benachrichtigungskonzept`, design.md D1–D4,
//! D6; Spec `benachrichtigungen`).
//!
//! **Eine Stelle entscheidet, wer eine Benachrichtigung bekommt.** Ein Schreibweg oder der
//! Scheduler meldet nach dem Commit nur, *was* geschah: Art, Bezug, Auslöser und Adressaten als
//! Vorgabe ([`Anlass`]). [`melden`] löst daraus die Empfänger auf ([`aufloesung`]), schreibt je
//! Empfänger eine Zeile ([`repo`]) und stellt jedem genau sein Ereignis zu: im Einsatz-Strom
//! `benachrichtigung` als EINE Nachricht mit der Nutzlast je Empfänger, für die Org-Arten im
//! Org-Kanal
//! `org_benachrichtigung`. Den Text bildet der Server erst beim Lesen aus dem Bezug ([`text`]).
//!
//! ```ignore
//! // nach dem Commit eines Auftrags an S4
//! benachrichtigung::melden(
//!     &state.pool,
//!     &state.live,
//!     Anlass::neu(einsatz_id, BenachrichtigungArt::AuftragErteilt, Bezug::neu(BenachrichtigungBezugTyp::Auftrag, auftrag_id))
//!         .von(ctx.benutzer.id)
//!         .an(Adressat::Funktion(Fuehrungsfunktion::S4)),
//! )
//! .await;
//! ```

pub mod adapter;
pub mod alarm;
pub mod anzeige;
pub mod aufloesung;
pub mod einsatzvorschlag;
pub mod hinweis_ausgang;
pub mod repo;
pub mod text;
pub mod vorgabe;

#[cfg(test)]
mod tests;

use crate::benachrichtigung::hinweis_ausgang::Kanal;
use crate::fuehrung::Fuehrungsfunktion;
use crate::live::{LiveEvent, LiveHub, Zustellung};
use crate::wire_enum::wire_enum;
use serde::Serialize;
use sqlx::SqlitePool;
use std::collections::HashSet;
use utoipa::ToSchema;

wire_enum! {
    /// Wie laut eine Benachrichtigung ist (Spec „Drei Stufen“; LLH-1143, Entscheidung zu LLH-1142
    /// E1: Alarm, Eingang, Still). Die Stufe einer Art ist fest ([`BenachrichtigungArt::stufe`]);
    /// *still* entsteht erst beim Empfänger, wenn er die Art abgeschaltet hat oder die Vorgabe
    /// des Einsatzes sie für jede seiner Funktionen still stellt ([`aufloesung`], [`vorgabe`]).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, ToSchema)]
    pub enum BenachrichtigungStufe {
        /// Lauter Ton, Toast, OS-Meldung bei verdecktem Tab; nicht abschaltbar.
        Alarm => "alarm",
        /// Die Stufe *Eingang* (Wire-Wert bleibt `hinweis`): Eingangsband, dezenter Ton, Zähler im
        /// Knopf „Eingänge“, im Tab-Titel und am App-Symbol; je Art abschaltbar.
        Hinweis => "hinweis",
        /// Nur im Verlauf: schon gelesen geschrieben, zählt nie, kein Ton, kein Band, kein Push.
        Still => "still",
    }
    try_from = |s| format!("Ungültige BenachrichtigungStufe: {s}");
}

wire_enum! {
    /// Der geschlossene Katalog der Benachrichtigungsarten (design.md D4). Die Stufe ist je Art
    /// fest ([`BenachrichtigungArt::stufe`]); wer sie ändern will, ändert die Spec. Die
    /// CHECK-Liste der jüngsten Migration der Tabelle (`migrations/0481_einsatzvorschlag.sql`)
    /// spiegelt `ALLE`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, ToSchema)]
    pub enum BenachrichtigungArt {
        Sofortmeldung => "sofortmeldung",
        SofortmeldungEskaliert => "sofortmeldung_eskaliert",
        AuftragUeberfaellig => "auftrag_ueberfaellig",
        AbloesungFaellig => "abloesung_faellig",
        ErinnerungFaellig => "erinnerung_faellig",
        AbloesungVorwarnung => "abloesung_vorwarnung",
        /// Planungshinweis (LLH-1131): kurz vor der Fälligkeit ist noch keine ablösende Einheit
        /// geplant. Eine eigene Art, aber keine Einstufung der Schicht (die bleibt bei drei).
        AbloesungPlanung => "abloesung_planung",
        /// Bei der geplanten ablösenden Einheit tut sich etwas, oder ihre Planung entfällt
        /// (LLH-1131). Was, steckt im Bezug (`abloeser_*`), wie beim Status einer Nachforderung.
        AbloesungAbloeser => "abloesung_abloeser",
        /// Ein Wechsel an einer UHS oder in der Pause ist laut Schichtplan fällig (LLH-2277):
        /// einmal je Zeitpunkt (Bezug `schichtplan_wechsel`), nur wenn zu ihm kein Hinweis zu
        /// einer Schicht derselben Minute besteht (`abloesung::schichtplan::hinweis`).
        PlanWechselFaellig => "plan_wechsel_faellig",
        AuftragErteilt => "auftrag_erteilt",
        AuftragQuittiert => "auftrag_quittiert",
        AuftragErledigt => "auftrag_erledigt",
        /// Ein Empfänger hat den Auftrag abgelehnt (LLH-2154, Helfer-App): an den Auftraggeber,
        /// Bezug ist die Empfängerzeile.
        AuftragAbgelehnt => "auftrag_abgelehnt",
        Befehl => "befehl",
        Lagebericht => "lagebericht",
        Meldung => "meldung",
        /// Die letzte Rückmeldung einer Einheit ist älter als die Rückmeldefrist (LLH-1425):
        /// einmal je Überfälligkeit, vom Scheduler (`meldung::rueckmeldung`).
        RueckmeldungUeberfaellig => "rueckmeldung_ueberfaellig",
        /// Die laufende Dienststrecke einer Einheit ist länger als der Höchstdienst des
        /// Schichtplans (LLH-2277): einmal je Strecke, vom Scheduler (`zeitachse::einstufung`).
        DienstZuLang => "dienst_zu_lang",
        LagebesprechungVorher => "lagebesprechung_vorher",
        LagebesprechungFaellig => "lagebesprechung_faellig",
        NachforderungStatus => "nachforderung_status",
        /// Das erwartete Eintreffen einer Nachforderung ist verstrichen (LLH-2277): Auto-Frist am
        /// Bezug `nachforderung`, an Ersteller und S4.
        NachforderungUeberfaellig => "nachforderung_ueberfaellig",
        Gefahr => "gefahr",
        /// Die Warnstufe eines Gefahrengebiets (höchste Zelle der Matrix) steigt auf „akut“
        /// (LLH-2330): an die Leser der Lagekarte, einmal je Übergang von unten.
        GefahrVerschaerft => "gefahr_verschaerft",
        SichtungEins => "sichtung_eins",
        /// Eine Person ist als vermisst gemeldet oder auf vermisst gesetzt (LLH-1425).
        Vermisstenmeldung => "vermisstenmeldung",
        WiederVerfuegbar => "wieder_verfuegbar",
        ChatErwaehnung => "chat_erwaehnung",
        /// Die Dateien eines Einsatzes überschreiten die Hinweisgrenze (LLH-2188,
        /// `speicher::hinweis_pruefen`): an die Einsatzleitung, ohne Auslöser.
        SpeicherKontingent => "speicher_kontingent",
        /// Eine Gerätekopplung läuft in 60 Minuten ab (LLH-2277, `geraet::vorwarnung`): an die
        /// Einsatzleitung, einmal je Ablaufzeit. Helfer-Kopplungen haben ihren eigenen Weg.
        KopplungLaeuftAb => "kopplung_laeuft_ab",
        /// Org-Art: erreicht den Aufgenommenen auch außerhalb eines Einsatzes.
        EinsatzAufnahme => "einsatz_aufnahme",
        /// Org-Art: erreicht Führungskräfte, die den neuen Einsatz lesen dürfen.
        EinsatzNeu => "einsatz_neu",
        /// Nur für die Einstellungen: Unwetter erkennt der Browser selbst (design.md D4). Seit
        /// LLH-1425 ein Alarm (Warnstufe rot), also ohne Schalter.
        Unwetter => "unwetter",
        /// Eine gekoppelte Instanz hat eine Übernahme der Führung gemeldet, die hier nicht trägt
        /// (LLH-1491, Spec `instanz-fuehrung`): ein Alarm an die Einsatzleitung.
        FuehrungUngueltig => "fuehrung_ungueltig",
        /// Eine gültige Notübernahme wartet auf die Entscheidung der Einsatzleitung (LLH-1491).
        FuehrungUebernommen => "fuehrung_uebernommen",
        /// Die Gegenstelle einer Direktkopplung bittet um die Führung; die Einsatzleitung
        /// entscheidet (LLH-1678, Spec `benachrichtigungen`, „Führung angefragt“).
        FuehrungAngefragt => "fuehrung_angefragt",
        /// Org-Art (LLH-2026): der Lauf hat eine Anbindung angehalten, weil nur ein Mensch den
        /// Fehler beheben kann. An die Admins der Org des Adapters.
        AdapterEingriff => "adapter_eingriff",
        /// Org-Art (LLH-2026): eine Anbindung ist seit 30 Minuten am Stück gestört.
        AdapterGestoert => "adapter_gestoert",
        /// Org-Art (LLH-2026): eine gemeldete Anbindung läuft von selbst wieder (Entwarnung).
        AdapterWiederOk => "adapter_wieder_ok",
        /// Org-Art (LLH-2277): ein Einsatz wurde ohne Aufbewahrungsfrist abgeschlossen; an die
        /// System-Admins seiner Org.
        AufbewahrungOhneFrist => "aufbewahrung_ohne_frist",
        /// Org-Art (LLH-2283): eine Admin oder Führungskraft hat im Notweg eine weitere
        /// Einsatzleitung bestimmt; an die bisherige aktive Einsatzleitung. Ohne Grund und Namen
        /// (der Grund steht im ETB).
        EinsatzleitungNotweg => "einsatzleitung_notweg",
        /// Ein Spiegel bleibt nach der Nachbereitung stehen, weil Erfassungen seiner Bruchstelle
        /// offen sind (LLH-2486, `einsatz::abraeumen`): an die Einsatzleitung, einmal je Einsatz,
        /// ohne Auslöser. Der Sprung öffnet die Liste „Nicht übernommen“.
        BruchstelleOffen => "bruchstelle_offen",
        /// Org-Art (LLH-2635): ein Einsatz ist archiviert und wird nach der Karenz geschwärzt; an
        /// die System-Admins seiner Org, damit sie das Archiv bis dahin prüfen. Der Sprung öffnet
        /// die Archivakte; lesen dürfen ihn die Admins, auch wenn der Einsatz gesperrt ist
        /// ([`BenachrichtigungArt::liest_archivakte`]).
        EinsatzArchiviert => "einsatz_archiviert",
        /// Org-Art (LLH-1192): eine Alarmmeldung ist ein neuer Einsatzvorschlag; an alle, die in
        /// seiner Org Einsätze anlegen dürfen. Probealarme melden sich nicht. Entscheidet jemand
        /// oder beendet die Quelle ihn, ist der Hinweis für alle erledigt.
        Einsatzvorschlag => "einsatzvorschlag",
    }
    try_from = |s| format!("Ungültige Benachrichtigungsart: {s}");
}

impl BenachrichtigungArt {
    /// Die feste Stufe der Art (design.md D4, Matrix der Spec; Katalog LLH-1142 E1). Alarm sind
    /// genau Sofortmeldung, ihre Eskalation, überfälliger Auftrag, fällige Ablösung,
    /// Vermisstenmeldung, Unwetter (Warnstufe rot, erkannt im Browser, LLH-1425) und eine
    /// ungültige Übernahme der Führung (LLH-1491).
    pub const fn stufe(self) -> BenachrichtigungStufe {
        match self {
            BenachrichtigungArt::Sofortmeldung
            | BenachrichtigungArt::SofortmeldungEskaliert
            | BenachrichtigungArt::AuftragUeberfaellig
            | BenachrichtigungArt::AbloesungFaellig
            | BenachrichtigungArt::Vermisstenmeldung
            | BenachrichtigungArt::Unwetter
            | BenachrichtigungArt::FuehrungUngueltig => BenachrichtigungStufe::Alarm,
            BenachrichtigungArt::ErinnerungFaellig
            | BenachrichtigungArt::AbloesungVorwarnung
            | BenachrichtigungArt::AbloesungPlanung
            | BenachrichtigungArt::AbloesungAbloeser
            | BenachrichtigungArt::PlanWechselFaellig
            | BenachrichtigungArt::AuftragErteilt
            | BenachrichtigungArt::AuftragQuittiert
            | BenachrichtigungArt::AuftragErledigt
            | BenachrichtigungArt::AuftragAbgelehnt
            | BenachrichtigungArt::Befehl
            | BenachrichtigungArt::Lagebericht
            | BenachrichtigungArt::Meldung
            | BenachrichtigungArt::RueckmeldungUeberfaellig
            | BenachrichtigungArt::DienstZuLang
            | BenachrichtigungArt::LagebesprechungVorher
            | BenachrichtigungArt::LagebesprechungFaellig
            | BenachrichtigungArt::NachforderungStatus
            | BenachrichtigungArt::NachforderungUeberfaellig
            | BenachrichtigungArt::Gefahr
            | BenachrichtigungArt::GefahrVerschaerft
            | BenachrichtigungArt::SichtungEins
            | BenachrichtigungArt::WiederVerfuegbar
            | BenachrichtigungArt::ChatErwaehnung
            | BenachrichtigungArt::SpeicherKontingent
            | BenachrichtigungArt::KopplungLaeuftAb
            | BenachrichtigungArt::EinsatzAufnahme
            | BenachrichtigungArt::EinsatzNeu
            | BenachrichtigungArt::FuehrungUebernommen
            | BenachrichtigungArt::FuehrungAngefragt
            | BenachrichtigungArt::AdapterEingriff
            | BenachrichtigungArt::AdapterGestoert
            | BenachrichtigungArt::AdapterWiederOk
            | BenachrichtigungArt::AufbewahrungOhneFrist
            | BenachrichtigungArt::EinsatzleitungNotweg
            | BenachrichtigungArt::BruchstelleOffen
            | BenachrichtigungArt::EinsatzArchiviert
            | BenachrichtigungArt::Einsatzvorschlag => BenachrichtigungStufe::Hinweis,
        }
    }

    /// Org-Arten gehen über den Org-Kanal (`org_benachrichtigung`), nicht über den Einsatz-Strom:
    /// ihr Empfänger hat den Einsatz typischerweise nicht offen (design.md D2). Die Störungen einer
    /// Anbindung (LLH-2026) haben gar keinen Einsatz.
    pub const fn ist_org(self) -> bool {
        matches!(
            self,
            BenachrichtigungArt::EinsatzAufnahme
                | BenachrichtigungArt::EinsatzNeu
                | BenachrichtigungArt::AdapterEingriff
                | BenachrichtigungArt::AdapterGestoert
                | BenachrichtigungArt::AdapterWiederOk
                | BenachrichtigungArt::AufbewahrungOhneFrist
                | BenachrichtigungArt::EinsatzleitungNotweg
                | BenachrichtigungArt::EinsatzArchiviert
                | BenachrichtigungArt::Einsatzvorschlag
        )
    }

    /// Arten, deren Ziel die Archivakte ist (LLH-2635): Der Einsatz ist dann zur Löschung
    /// vorgemerkt und für alle gesperrt, die Archivakte lesen aber die System-Admins seiner Org.
    /// Sie, und nur sie, erreicht die Art; das Leserecht am Einsatz zählt dafür nicht.
    pub const fn liest_archivakte(self) -> bool {
        matches!(self, BenachrichtigungArt::EinsatzArchiviert)
    }

    /// Arten, die nur als Schalter in den Einstellungen bestehen und nie gemeldet werden.
    pub const fn nur_einstellung(self) -> bool {
        matches!(self, BenachrichtigungArt::Unwetter)
    }

    /// Ob die Art am Einsatz je Funktion still gestellt werden kann (LLH-1421, design.md D2):
    /// nur Arten der Stufe Eingang, keine Org-Art (die erreicht den Empfänger außerhalb des
    /// Einsatzes) und nicht `unwetter` (erkennt der Browser selbst). Alarme nie.
    pub const fn vorgabe_einstellbar(self) -> bool {
        matches!(self.stufe(), BenachrichtigungStufe::Hinweis)
            && !self.ist_org()
            && !self.nur_einstellung()
    }

    /// Die Vorgabe des Katalogs, solange die Einsatzleitung für die Art nichts festgelegt hat
    /// (LLH-1421, design.md D2; Entscheidung zu LLH-1142 E2): `true` = für jede Funktion still.
    /// Heute nur „Lagebericht freigegeben“; er steht im Verlauf, ohne zu zählen.
    pub const fn vorgabe_still(self) -> bool {
        matches!(self, BenachrichtigungArt::Lagebericht)
    }
}

wire_enum! {
    /// Wozu eine Benachrichtigung gehört. Der Bezug bestimmt das Modul, das ein Empfänger sehen
    /// muss ([`BenachrichtigungBezugTyp::modul`]), den Sprungpfad und die Detailzeile ([`text`]).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, ToSchema)]
    pub enum BenachrichtigungBezugTyp {
        /// Der Einsatz selbst (Org-Arten); `bezug_id` ist die Einsatzkennung.
        Einsatz => "einsatz",
        Meldung => "meldung",
        /// Eine Meldung (`meldung.id`), die gerade in die Lage übernommen wurde (LLH-1062). Wie bei
        /// der Ablösung steckt das Ereignis im Bezug, damit die Übernahme ohne neue Art (und ohne
        /// Tabellenumbau) einen eigenen Titel und Sprung hat. Die Kennung ist die Meldung, nicht
        /// das Lageobjekt.
        LageUebernahme => "lage_uebernahme",
        Auftrag => "auftrag",
        /// Eine Empfänger-Zeile eines Auftrags (`auftrag_empfaenger.id`), für die Quittung: die
        /// Detailzeile nennt den quittierenden Empfänger, der Sprung führt zum Auftrag.
        AuftragEmpfaenger => "auftrag_empfaenger",
        Befehl => "befehl",
        Lagebericht => "lagebericht",
        Erinnerung => "erinnerung",
        /// Eine Schicht des Ablösungsmoduls (`einsatz_abloesung.id`).
        Abloesung => "abloesung",
        /// Eine Schicht (`einsatz_abloesung.id`) mit dem, was ihre geplante ablösende Einheit
        /// getan hat (LLH-1131): alarmiert, eingetroffen, am Bereitstellungsraum eingetroffen,
        /// abgerufen, oder dass ihre Planung entfallen ist. Wie bei der Nachforderung steckt das
        /// Ereignis im Bezug, weil die Zeile keinen Text trägt (design.md D1).
        AbloeserAlarmiert => "abloeser_alarmiert",
        AbloeserEingetroffen => "abloeser_eingetroffen",
        AbloeserBrEingetroffen => "abloeser_br_eingetroffen",
        AbloeserAbgerufen => "abloeser_abgerufen",
        AbloeserEntfallen => "abloeser_entfallen",
        /// Die Alarmierung bzw. das Eintreffen, mit dem die offene Periode der geplanten
        /// ablösenden Einheit begann, ist in der Kräfte-Zeitachse gestrichen (LLH-1425): der
        /// Hinweis „alarmiert“ bzw. „eingetroffen“ gilt nicht mehr.
        AbloeserAlarmierungGestrichen => "abloeser_alarmierung_gestrichen",
        AbloeserEintreffenGestrichen => "abloeser_eintreffen_gestrichen",
        /// Die Entlassung der ablösenden Einheit, mit der ihre Planung entfiel, ist gestrichen:
        /// die Planung ist zurückgeholt (LLH-1510), der Hinweis „entfallen“ gilt nicht mehr.
        AbloeserWiederhergestellt => "abloeser_wiederhergestellt",
        /// Ein Wechselzeitpunkt des Schichtplans (LLH-1555 Welle 3); `bezug_id` ist der Zeitpunkt
        /// in Minuten seit 1970 (UTC). Vorwarnung und Fälligkeit aller Schichten, die laut Plan
        /// zu diesem Zeitpunkt wechseln, melden sich gebündelt einmal mit diesem Bezug statt je
        /// Schicht (EEMUA 191, `erinnerung::benachrichtigung`). Die Detailzeile zählt die Wechsel
        /// beim Lesen.
        SchichtplanWechsel => "schichtplan_wechsel",
        /// Der Termin der Lagebesprechung am Einsatz; `bezug_id` ist die Einsatzkennung.
        Lagebesprechung => "lagebesprechung",
        Nachforderung => "nachforderung",
        /// Eine Nachforderung (`nachforderung.id`) mit dem Status, in den sie gewechselt ist
        /// (`nachforderung_status`, LLH-1216). Der Status steckt im Bezug, weil die Zeile keinen
        /// Text trägt (design.md D1) und die Nachforderung beim Lesen schon weiter sein kann; so
        /// nennt jeder Hinweis den Status seines Wechsels. `angefordert` steht nur am Absetzen
        /// (LLH-2277), nie an einem Wechsel zurück.
        NachforderungAngefordert => "nachforderung_angefordert",
        NachforderungZugesagt => "nachforderung_zugesagt",
        NachforderungUnterwegs => "nachforderung_unterwegs",
        NachforderungEingetroffen => "nachforderung_eingetroffen",
        NachforderungAbgelehnt => "nachforderung_abgelehnt",
        Gefahrengebiet => "gefahrengebiet",
        /// Betroffene Person (`einsatz_person.id`).
        Person => "person",
        /// Einheit im Einsatz (`einsatz_einheit.id`).
        Einheit => "einheit",
        /// Disponiertes Fahrzeug (`einsatz_fahrzeug.id`).
        Fahrzeug => "fahrzeug",
        ChatNachricht => "chat_nachricht",
        /// Eine Gerätekopplung (`geraet_kopplung.id`, LLH-2277): ihr Ablauf steht bevor.
        GeraetKopplung => "geraet_kopplung",
        /// Ein Versuch eines Adapters (`adapter_versuch.id`), der eine Störungsmeldung ausgelöst
        /// hat (LLH-2026). Den Adapter selbst trägt `benachrichtigung.adapter_id`; die Kennung
        /// des Versuchs bleibt ohne FK, weil der Verlauf gekappt wird.
        Adapter => "adapter",
        /// Ein Einsatzvorschlag (`einsatzvorschlag.id`, LLH-1192); den Ort trägt
        /// `benachrichtigung.einsatzvorschlag_id`.
        Einsatzvorschlag => "einsatzvorschlag",
    }
    try_from = |s| format!("Ungültiger Bezug: {s}");
}

impl BenachrichtigungBezugTyp {
    /// Das Modul, dem das Bezugsobjekt gehört. Ein Empfänger MUSS es lesen dürfen, beim Melden
    /// und erneut beim Lesen (Spec „Der Server bestimmt die Empfänger“). `None` heißt: nur der
    /// Einsatz selbst muss lesbar sein.
    ///
    /// Dieselbe Füll-Regel wie [`LiveEvent::modul_keys`]: das Modul des Datenobjekts, nicht das
    /// der auslösenden Route.
    pub const fn modul(self) -> Option<&'static str> {
        match self {
            BenachrichtigungBezugTyp::Einsatz => None,
            BenachrichtigungBezugTyp::Meldung => Some("meldungen"),
            BenachrichtigungBezugTyp::LageUebernahme => Some("lagemeldungen"),
            // Befehle sind Teil des Auftrags-Moduls (Marker `Auftraege`).
            BenachrichtigungBezugTyp::Auftrag
            | BenachrichtigungBezugTyp::AuftragEmpfaenger
            | BenachrichtigungBezugTyp::Befehl => Some("auftraege"),
            BenachrichtigungBezugTyp::Lagebericht => Some("lageberichte"),
            BenachrichtigungBezugTyp::Erinnerung => Some("erinnerungen"),
            BenachrichtigungBezugTyp::Abloesung
            | BenachrichtigungBezugTyp::AbloeserAlarmiert
            | BenachrichtigungBezugTyp::AbloeserEingetroffen
            | BenachrichtigungBezugTyp::AbloeserBrEingetroffen
            | BenachrichtigungBezugTyp::AbloeserAbgerufen
            | BenachrichtigungBezugTyp::AbloeserEntfallen
            | BenachrichtigungBezugTyp::AbloeserAlarmierungGestrichen
            | BenachrichtigungBezugTyp::AbloeserEintreffenGestrichen
            | BenachrichtigungBezugTyp::AbloeserWiederhergestellt
            | BenachrichtigungBezugTyp::SchichtplanWechsel => Some("abloesung"),
            BenachrichtigungBezugTyp::Lagebesprechung => Some("lagebesprechung"),
            BenachrichtigungBezugTyp::Nachforderung
            | BenachrichtigungBezugTyp::NachforderungAngefordert
            | BenachrichtigungBezugTyp::NachforderungZugesagt
            | BenachrichtigungBezugTyp::NachforderungUnterwegs
            | BenachrichtigungBezugTyp::NachforderungEingetroffen
            | BenachrichtigungBezugTyp::NachforderungAbgelehnt => Some("nachforderungen"),
            // Die Spec meldet eine neue Gefahr an die Leser der Lagekarte und springt dorthin;
            // die Karte zeigt das Gebiet (`lagekartePfad` mit `gefahrengebiet`).
            BenachrichtigungBezugTyp::Gefahrengebiet => Some("lagekarte"),
            BenachrichtigungBezugTyp::Person => Some("personen"),
            BenachrichtigungBezugTyp::Einheit => Some("einheiten"),
            BenachrichtigungBezugTyp::Fahrzeug => Some("fahrzeuge"),
            BenachrichtigungBezugTyp::ChatNachricht => Some("chat"),
            // Die Geräteliste steht unter den Einstellungen des Einsatzes, ohne eigenes Modul;
            // gemeldet wird nur an die Einsatzleitung, die verlängern darf.
            BenachrichtigungBezugTyp::GeraetKopplung => None,
            // Kein Einsatz, kein Modul: lesen darf, wer Admin der Org des Adapters ist.
            BenachrichtigungBezugTyp::Adapter => None,
            // Kein Einsatz: lesen darf, wer in der Org des Vorschlags Einsätze anlegen darf.
            BenachrichtigungBezugTyp::Einsatzvorschlag => None,
        }
    }
}

/// Das Objekt, auf das eine Benachrichtigung verweist.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Bezug {
    pub typ: BenachrichtigungBezugTyp,
    pub id: i64,
}

impl Bezug {
    pub const fn neu(typ: BenachrichtigungBezugTyp, id: i64) -> Self {
        Self { typ, id }
    }
}

/// Wer eine Benachrichtigung bekommen soll, als Vorgabe des Schreibwegs (design.md D3). Die
/// Auflösung in Nutzer und alle Ausschlüsse übernimmt [`aufloesung::empfaenger`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Adressat {
    /// Die Nutzer, die die Funktion im Einsatz besetzen: Stab-Besetzung (EL: Einsatzleiter der
    /// Führungsstelle), ersatzweise die Funktion der Mitgliedschaft (Spec „Meine Funktion“).
    Funktion(Fuehrungsfunktion),
    /// Der Nutzer, der mit diesem Einsatzpersonal (`einsatz_personal.id`) verknüpft ist; ohne
    /// Verknüpfung niemand.
    Person(i64),
    /// Genau dieser Nutzer.
    Nutzer(i64),
    /// Alle Mitglieder des Einsatzes, die dieses Modul lesen dürfen.
    ModulLeser(&'static str),
    /// Alle Mitglieder des Einsatzes mit Schreibrecht (Einsatzleitung, Führungspersonal), die
    /// dieses Modul erreichen: wer eine Meldung bearbeiten kann, nie ein Beobachter (LLH-1062).
    ModulSchreiber(&'static str),
    /// Die Führungskräfte und Admins der Einsatz-Organisation, die den Einsatz ohne
    /// Mitgliedschaft lesen dürfen (für `einsatz_neu`).
    Fuehrungskraefte,
    /// Die Mitglieder mit der Rolle Einsatzleitung (LLH-1491: Führung je Einsatz).
    Einsatzleitung,
    /// Die aktiven System-Admins der Org (LLH-2026): am Ort [`Ort::Adapter`] die Org des
    /// Adapters, nur sie können ihn ändern; am Einsatz die Org des Einsatzes, auch ohne
    /// Mitgliedschaft (LLH-2277, Aufbewahrung ohne Frist).
    OrgAdmins,
}

/// Woran eine Benachrichtigung hängt (LLH-2026): an einem Einsatz oder, für die Störung einer
/// Anbindung, an einem Adapter der Org, oder an einem Einsatzvorschlag (LLH-1192). Nur der
/// Einsatz-Ort reist zum Hub.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Ort {
    Einsatz(i64),
    Adapter { org_id: i64, adapter_id: String },
    Einsatzvorschlag { org_id: i64, vorschlag_id: i64 },
}

/// Was geschah: die eine Eingabe von [`melden`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Anlass {
    /// Einsatz oder Adapter (LLH-2026).
    pub ort: Ort,
    pub art: BenachrichtigungArt,
    pub bezug: Bezug,
    /// Wer das Ereignis ausgelöst hat; `None` beim Scheduler. Der Auslöser bekommt nie eine
    /// Benachrichtigung dafür (Spec „Eigene Aktionen benachrichtigen den Auslöser nicht“).
    pub ausloeser: Option<i64>,
    pub adressaten: Vec<Adressat>,
    /// Die gemeinte Einheit, wenn der Bezug sie nicht allein trägt: beim Hinweis zur ablösenden
    /// Einheit die geplante Einheit, um die es geht (LLH-1511). Die Zeile hält nur die ID fest,
    /// den Namen liest die Detailzeile beim Lesen (design.md D1, keine Textspalte).
    pub einheit_id: Option<i64>,
    /// Die Untereinheit, deren Ereignis den Hinweis ausgelöst hat, wenn nicht die gemeinte
    /// Einheit selbst (LLH-1509: geplanter Verband, alarmiert wurde seine Staffel). Nur die ID,
    /// wie [`Self::einheit_id`].
    pub durch_einheit_id: Option<i64>,
}

impl Anlass {
    /// Ein Anlass ohne Auslöser und ohne Adressaten; [`Self::von`] und [`Self::an`] ergänzen.
    pub fn neu(einsatz_id: i64, art: BenachrichtigungArt, bezug: Bezug) -> Self {
        Self {
            ort: Ort::Einsatz(einsatz_id),
            art,
            bezug,
            ausloeser: None,
            adressaten: Vec::new(),
            einheit_id: None,
            durch_einheit_id: None,
        }
    }

    /// Die Störung einer Anbindung (LLH-2026): an die Admins der Org des Adapters, ohne Auslöser.
    pub fn adapter(org_id: i64, adapter_id: &str, art: BenachrichtigungArt, bezug: Bezug) -> Self {
        Self {
            ort: Ort::Adapter {
                org_id,
                adapter_id: adapter_id.to_string(),
            },
            art,
            bezug,
            ausloeser: None,
            adressaten: vec![Adressat::OrgAdmins],
            einheit_id: None,
            durch_einheit_id: None,
        }
    }

    /// Ein neuer Einsatzvorschlag (LLH-1192): an die Anlegeberechtigten seiner Org, ohne
    /// Auslöser.
    pub fn einsatzvorschlag(org_id: i64, vorschlag_id: i64) -> Self {
        Self {
            ort: Ort::Einsatzvorschlag {
                org_id,
                vorschlag_id,
            },
            art: BenachrichtigungArt::Einsatzvorschlag,
            bezug: Bezug::neu(BenachrichtigungBezugTyp::Einsatzvorschlag, vorschlag_id),
            ausloeser: None,
            adressaten: Vec::new(),
            einheit_id: None,
            durch_einheit_id: None,
        }
    }

    /// Der Einsatz des Anlasses; `None` an Adapter und Einsatzvorschlag.
    pub fn einsatz_id(&self) -> Option<i64> {
        match self.ort {
            Ort::Einsatz(id) => Some(id),
            Ort::Adapter { .. } | Ort::Einsatzvorschlag { .. } => None,
        }
    }

    /// Der Adapter des Anlasses; sonst `None`.
    pub fn adapter_id(&self) -> Option<&str> {
        match &self.ort {
            Ort::Adapter { adapter_id, .. } => Some(adapter_id),
            Ort::Einsatz(_) | Ort::Einsatzvorschlag { .. } => None,
        }
    }

    /// Der Einsatzvorschlag des Anlasses (LLH-1192); sonst `None`.
    pub fn einsatzvorschlag_id(&self) -> Option<i64> {
        match self.ort {
            Ort::Einsatzvorschlag { vorschlag_id, .. } => Some(vorschlag_id),
            Ort::Einsatz(_) | Ort::Adapter { .. } => None,
        }
    }

    /// Setzt den Auslöser (den angemeldeten Nutzer des Schreibwegs).
    pub fn von(mut self, benutzer_id: i64) -> Self {
        self.ausloeser = Some(benutzer_id);
        self
    }

    /// Fügt einen Adressaten hinzu.
    pub fn an(mut self, adressat: Adressat) -> Self {
        self.adressaten.push(adressat);
        self
    }

    /// Hält die gemeinte Einheit fest (LLH-1511).
    pub fn einheit(mut self, einheit_id: i64) -> Self {
        self.einheit_id = Some(einheit_id);
        self
    }

    /// Hält die Untereinheit fest, deren Ereignis den Hinweis ausgelöst hat (LLH-1509).
    pub fn durch(mut self, einheit_id: i64) -> Self {
        self.durch_einheit_id = Some(einheit_id);
        self
    }
}

/// Nutzlast des Live-Ereignisses `benachrichtigung` (Einsatz-Strom) und
/// `org_benachrichtigung` (Org-Kanal). Nur Kennungen und Kataloge (F01): den Text holt der
/// Client über `GET /api/notifications/{id}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct BenachrichtigungEreignis {
    /// Der Einsatz; `null` bei der Störung einer Anbindung (LLH-2026). Immer mitgesendet, damit
    /// Client und Service Worker denselben Tag bilden.
    #[schema(required)]
    pub einsatz_id: Option<i64>,
    pub benachrichtigung_id: i64,
    pub art: BenachrichtigungArt,
    pub stufe: BenachrichtigungStufe,
    pub bezug_typ: BenachrichtigungBezugTyp,
    pub bezug_id: i64,
    /// `true`: der Empfänger hat sie quittiert, ihre Toasts auf seinen anderen Verbindungen
    /// verschwinden (Spec „Quittieren gilt für alle Verbindungen des Nutzers“).
    pub quittiert: bool,
    /// „Alle gelesen“ (LLH-1143, design.md D4): der Empfänger hat seine Eingänge dieses Einsatzes
    /// bis einschließlich dieser Kennung gelesen. Steht nur am Quittier-Ereignis von
    /// `POST …/notifications/read`; die übrigen Felder nennen die jüngste davon, ein
    /// älterer Client liest es als deren Einzelquittung.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gelesen_bis: Option<i64>,
    /// Zeitpunkt des letzten Wiederrufs eines Alarms (LLH-2662); fehlt beim ersten Ruf. Der Client
    /// erkennt daran einen neuen Ruf an einem Alarm, den er schon ausgeblendet hat.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gerufen_at: Option<String>,
}

/// Der Verlauf eines Einsatzes für den Knopf „Eingänge“ (LLH-1143, design.md D3): die jüngsten
/// eigenen Benachrichtigungen samt Text und die Zahl der ungelesenen Eingänge darunter.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct BenachrichtigungVerlauf {
    /// Jüngste zuerst, höchstens [`repo::LISTE_MAX`]; ohne die, deren Modul der Nutzer nicht
    /// (mehr) lesen darf.
    pub eintraege: Vec<BenachrichtigungAnzeige>,
    /// Ungelesene Eingänge (Stufe `hinweis`, unquittiert) unter `eintraege`; Alarme und Stilles
    /// zählen nie.
    pub ungelesen: i64,
}

/// Die offenen Alarme einer Person in einem Einsatz (Spec Lebenslinie, Regel 22), auch die schon
/// gesehenen, ohne Zeitfenster; je Sache einer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct OpenAlarms {
    /// Ungesehene zuerst, darin jüngste zuerst; höchstens [`repo::OFFENE_ALARME_MAX`].
    pub entries: Vec<OpenAlarm>,
    /// Alle offenen Alarme, auch die über der Obergrenze.
    pub total: i64,
    /// Die ungesehenen darunter.
    pub unseen: i64,
}

/// Ein offener Alarm zu einer Sache.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct OpenAlarm {
    /// Die jüngste Zeile der Sache.
    pub notification: BenachrichtigungAnzeige,
    /// Ungesehene frühere Zeilen derselben Sache: „Gesehen“ quittiert sie mit.
    pub older_unseen_ids: Vec<i64>,
    /// Was sich dazu übernehmen lässt (`POST …/takeovers`); leer, wenn niemand übernehmen kann.
    /// Ein gebündelter Alarm „Ablösung fällig“ nennt jede laufende Schicht seines Zeitpunkts.
    pub takeover_references: Vec<TakeoverReference>,
    /// Ob er mit „Gesehen“ endet ([`alarm::ends_when_seen`]). Sonst bleibt er offen, bis seine Ursache
    /// weg ist, auch wenn ihn niemand übernehmen kann.
    pub ends_when_seen: bool,
}

/// Verweis auf eine Sache, die sich übernehmen lässt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct TakeoverReference {
    pub reference_type: crate::uebernahme::UebernahmeBezugTyp,
    pub reference_id: i64,
}

/// Eine Benachrichtigung mit ihrem Text, wie der Empfänger sie liest.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct BenachrichtigungAnzeige {
    pub id: i64,
    /// Der Einsatz; `null` bei der Störung einer Anbindung (LLH-2026).
    #[schema(required)]
    pub einsatz_id: Option<i64>,
    pub art: BenachrichtigungArt,
    pub stufe: BenachrichtigungStufe,
    pub bezug_typ: BenachrichtigungBezugTyp,
    pub bezug_id: i64,
    pub erstellt_at: String,
    /// „Gesehen“: der Empfänger selbst hat sie quittiert. Läuft die Übernahme eines Alarms ohne
    /// Handlung ab, ist das Feld wieder leer ([`crate::uebernahme::ablauf`]).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub quittiert_at: Option<String>,
    /// Der Anlass ist für alle Empfänger vorbei, etwa der Auftrag von allen quittiert
    /// ([`alarm`]), oder die Zeile ist von einem neueren Alarm derselben Sache abgelöst. Fehlt
    /// sonst, auch wenn der Empfänger sie gesehen hat.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub erledigt_at: Option<String>,
    /// Zeitpunkt des letzten Wiederrufs, wie im Ereignis ([`BenachrichtigungEreignis`]).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gerufen_at: Option<String>,
    /// Überschrift je Art, etwa „Neuer Auftrag“.
    pub titel: String,
    /// Kennung des Bezugs ohne Inhalte Betroffener, etwa „Auftrag #12“; fehlt, wo es keine gibt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    /// Die Zeiten in `detail` (LLH-2434, [`crate::zeitstellen`]): die Oberfläche schreibt sie in
    /// der wirksamen Schreibweise, auch der Wahl am Gerät. Fehlt ohne Zeit.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail_zeitstellen: Option<Vec<crate::zeitstellen::Zeitstelle>>,
    /// Sprungziel im Frontend (Muster aus `frontend/src/routing/deeplinks.ts`).
    pub pfad: String,
}

/// Meldet einen Anlass nach dem Commit: Empfänger auflösen, je Empfänger eine Zeile schreiben,
/// je Zeile das Ereignis zustellen. Liefert die Empfänger (Nutzerkennungen, aufsteigend).
///
/// Wie bei den Org-Ereignissen lässt ein Fehler die schon committete Anfrage nicht scheitern:
/// er wird geloggt, und niemand wird benachrichtigt.
pub async fn melden(pool: &SqlitePool, live: &LiveHub, anlass: Anlass) -> Vec<i64> {
    match melden_mit_fehler(pool, live, &anlass).await {
        Ok(empfaenger) => empfaenger,
        Err(e) => {
            tracing::warn!(
                ort = ?anlass.ort,
                art = anlass.art.as_str(),
                fehler = %e,
                "Benachrichtigung nicht gemeldet"
            );
            Vec::new()
        }
    }
}

async fn melden_mit_fehler(
    pool: &SqlitePool,
    live: &LiveHub,
    anlass: &Anlass,
) -> Result<Vec<i64>, crate::error::AppError> {
    if anlass.art.nur_einstellung() {
        tracing::warn!(
            art = anlass.art.as_str(),
            "Art besteht nur in den Einstellungen und wird nicht gemeldet"
        );
        return Ok(Vec::new());
    }
    // Am Adapter (LLH-2026): kein Einsatz, also kein Hub; diese Instanz stellt selbst zu.
    let Some(einsatz_id) = anlass.einsatz_id() else {
        let aufgeloest = aufloesung::empfaenger(pool, anlass).await?;
        let mit_stufe = mit_stufe(anlass, &aufgeloest.benutzer_ids, &aufgeloest.still_ids);
        ausliefern(
            pool,
            live,
            anlass,
            aufgeloest.org_id,
            &mit_stufe,
            &UeberHub::default(),
        )
        .await?;
        return Ok(aufgeloest.benutzer_ids);
    };
    // Über den Hub (LLH-1495, design.md D2, D4): der Anlass reist zum Hub, unabhängig davon, ob
    // hier jemand gemeint ist; bietet der Hub Push an, pusht diese Instanz nicht selbst.
    // Ist der Anlass nicht vorgemerkt, erfährt der Hub nichts: dann pusht diese Instanz selbst.
    let ziele = hub_ziele(pool, einsatz_id).await;
    let vorgemerkt = match vormerken_fuer_hub(pool, &ziele, anlass).await {
        Ok(()) => true,
        Err(e) => {
            tracing::warn!(einsatz_id, fehler = %e, "Hinweis für den Hub nicht vorgemerkt");
            false
        }
    };
    let aufgeloest = aufloesung::empfaenger(pool, anlass).await?;
    // Den Push übernimmt der Hub nur für Konten, die er kennt; den übrigen (Spontanhelfer,
    // Mitglieder anderer Orgs) pusht diese Instanz selbst (Entscheidung 12.11.2026). Je Kanal
    // getrennt (LLH-2040): kann der Hub einen Kanal nicht, pusht diese Instanz ihn selbst.
    let ueber_hub = if vorgemerkt {
        UeberHub {
            web_push: konten_am_hub(pool, &ziele, Kanal::WebPush, &aufgeloest.benutzer_ids).await,
            ios_push: konten_am_hub(pool, &ziele, Kanal::IosPush, &aufgeloest.benutzer_ids).await,
        }
    } else {
        UeberHub::default()
    };
    let mit_stufe = mit_stufe(anlass, &aufgeloest.benutzer_ids, &aufgeloest.still_ids);
    ausliefern(
        pool,
        live,
        anlass,
        aufgeloest.org_id,
        &mit_stufe,
        &ueber_hub,
    )
    .await?;
    Ok(aufgeloest.benutzer_ids)
}

/// Die Kopplungen, über die Hinweise dieses Einsatzes zum Hub reisen (LLH-1495, design.md D4);
/// ein Fehler gilt als „keine“: dann pusht diese Instanz selbst, nichts geht still verloren.
async fn hub_ziele(
    pool: &SqlitePool,
    einsatz_id: i64,
) -> Vec<crate::benachrichtigung::hinweis_ausgang::Ziel> {
    let ziele = async {
        let mut conn = pool.acquire().await?;
        crate::benachrichtigung::hinweis_ausgang::ziele(&mut conn, einsatz_id).await
    };
    match ziele.await {
        Ok(z) => z,
        Err(e) => {
            tracing::warn!(einsatz_id, fehler = %e, "Kopplungen des Einsatzes nicht lesbar");
            Vec::new()
        }
    }
}

/// Die Empfänger, an die der Hub im Kanal `kanal` pusht (LLH-1495, design.md D4; je Kanal
/// LLH-2040); ein Fehler gilt als „keine“: dann pusht diese Instanz allen selbst.
async fn konten_am_hub(
    pool: &SqlitePool,
    ziele: &[crate::benachrichtigung::hinweis_ausgang::Ziel],
    kanal: Kanal,
    benutzer_ids: &[i64],
) -> HashSet<i64> {
    if !crate::benachrichtigung::hinweis_ausgang::pusht_ueber_hub(ziele, kanal) {
        return HashSet::new();
    }
    let konten = async {
        let mut conn = pool.acquire().await?;
        crate::benachrichtigung::hinweis_ausgang::konten_am_hub(
            &mut conn,
            ziele,
            kanal,
            benutzer_ids,
        )
        .await
    };
    konten.await.unwrap_or_else(|e| {
        tracing::warn!(fehler = %e, "Konten am Hub nicht lesbar, Push von hier");
        HashSet::new()
    })
}

async fn vormerken_fuer_hub(
    pool: &SqlitePool,
    ziele: &[crate::benachrichtigung::hinweis_ausgang::Ziel],
    anlass: &Anlass,
) -> Result<(), sqlx::Error> {
    if ziele.is_empty() {
        return Ok(());
    }
    let mut tx = pool.begin().await?;
    crate::benachrichtigung::hinweis_ausgang::vormerken(&mut tx, ziele, anlass).await?;
    tx.commit().await?;
    crate::benachrichtigung::hinweis_ausgang::wecken();
    Ok(())
}

/// Je Empfänger seine Stufe: die der Art, für die Stillen `still` (LLH-1143, design.md D2).
fn mit_stufe(
    anlass: &Anlass,
    benutzer_ids: &[i64],
    still_ids: &[i64],
) -> Vec<(i64, BenachrichtigungStufe)> {
    benutzer_ids
        .iter()
        .map(|&id| (id, anlass.art.stufe()))
        .chain(
            still_ids
                .iter()
                .map(|&id| (id, BenachrichtigungStufe::Still)),
        )
        .collect()
}

/// Die Empfänger, denen der Hub pusht, je Kanal (LLH-1495, design.md D4; je Kanal LLH-2040).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct UeberHub {
    pub web_push: HashSet<i64>,
    pub ios_push: HashSet<i64>,
}

/// Schreibt je aufgelöstem Empfänger eine Zeile mit seiner Stufe und stellt sie zu (Live, Web
/// Push, iOS-Push). Nur für Empfänger, die [`aufloesung::empfaenger`] für diesen Anlass geliefert
/// hat. An die Konten in `ueber_hub` geht im jeweiligen Kanal kein Push: ihnen pusht der Hub
/// (LLH-1495, design.md D4).
async fn ausliefern(
    pool: &SqlitePool,
    live: &LiveHub,
    anlass: &Anlass,
    org_id: i64,
    mit_stufe: &[(i64, BenachrichtigungStufe)],
    ueber_hub: &UeberHub,
) -> Result<(), crate::error::AppError> {
    if mit_stufe.is_empty() {
        return Ok(());
    }
    let zeilen = repo::anlegen(pool, anlass, mit_stufe).await?;
    let ereignisse: Vec<(i64, BenachrichtigungEreignis)> = zeilen
        .into_iter()
        .map(|(benutzer_id, stufe, id)| {
            (
                benutzer_id,
                BenachrichtigungEreignis {
                    einsatz_id: anlass.einsatz_id(),
                    benachrichtigung_id: id,
                    art: anlass.art,
                    stufe,
                    bezug_typ: anlass.bezug.typ,
                    bezug_id: anlass.bezug.id,
                    quittiert: false,
                    gelesen_bis: None,
                    gerufen_at: None,
                },
            )
        })
        .collect();
    zustellen(live, org_id, anlass.einsatz_id(), anlass.art, &ereignisse);
    // Web Push an die Geräte der Empfänger (LLH-1223, Spec `web-push`): dieselbe Nutzlast wie
    // das Live-Ereignis, in einem eigenen Task; ohne `--web-push` nichts.
    if let Some(web_push) = live.web_push() {
        web_push.versenden(
            pool,
            ereignisse
                .iter()
                // Stilles erreicht kein Gerät (design.md D2): es ist schon gelesen.
                .filter(|(b, e)| {
                    e.stufe != BenachrichtigungStufe::Still && !ueber_hub.web_push.contains(b)
                })
                .map(|(benutzer_id, e)| crate::web_push::Sendung {
                    benutzer_id: *benutzer_id,
                    art: e.art,
                    nutzlast: serde_json::to_string(e).expect("Nutzlast serialisierbar"),
                    alarm: e.stufe == BenachrichtigungStufe::Alarm,
                })
                .collect(),
        );
    }
    // iOS-Push an die angemeldeten Geräte (LLH-2040), mit denselben Filtern, in einem eigenen
    // Task; ohne `--ios-push` nichts. Den Text bildet der Versand je Empfänger, auch ohne Einsatz
    // (Störung einer Anbindung, LLH-2077).
    if let Some(ios_push) = live.ios_push() {
        ios_push.versenden(
            ereignisse
                .iter()
                .filter(|(b, e)| {
                    e.stufe != BenachrichtigungStufe::Still && !ueber_hub.ios_push.contains(b)
                })
                .map(|(benutzer_id, e)| crate::ios_push::IosSendung {
                    benutzer_id: *benutzer_id,
                    ereignis: e.clone(),
                    alarm: e.stufe == BenachrichtigungStufe::Alarm,
                })
                .collect(),
        );
    }
    Ok(())
}

/// Erledigt die offenen Benachrichtigungen der Art `art` zu den Bezügen `typ`/`ids` für ALLE
/// Empfänger: der Anlass ist für jeden erledigt, etwa eine gesichtete Meldung (LLH-1062, Spec
/// „Sichten räumt den Hinweis bei allen“). Jeder Empfänger bekommt sein Quittier-Ereignis wie beim
/// eigenen Quittieren, auf allen Verbindungen. Wie [`melden`] lässt ein Fehler die committete
/// Anfrage nicht scheitern. Liefert die Zahl der erledigten Zeilen.
pub async fn erledigen(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    typ: BenachrichtigungBezugTyp,
    ids: &[i64],
) -> usize {
    if ids.is_empty() {
        return 0;
    }
    // Für alle erledigt gilt auch am Hub (LLH-1495, design.md D5).
    let ziele = hub_ziele(pool, einsatz_id).await;
    if !ziele.is_empty() {
        let vorgemerkt = async {
            let mut tx = pool.begin().await?;
            crate::benachrichtigung::hinweis_ausgang::vormerken_erledigt(
                &mut tx, &ziele, einsatz_id, art, typ, ids,
            )
            .await?;
            tx.commit().await
        };
        match vorgemerkt.await {
            Ok(()) => crate::benachrichtigung::hinweis_ausgang::wecken(),
            Err(e) => {
                tracing::warn!(einsatz_id, fehler = %e, "Erledigt für den Hub nicht vorgemerkt")
            }
        }
    }
    let zeilen = match repo::quittieren_fuer_bezug(pool, einsatz_id, art, typ, ids).await {
        Ok(z) => z,
        Err(e) => {
            tracing::warn!(einsatz_id, art = art.as_str(), fehler = %e, "Benachrichtigungen nicht erledigt");
            return 0;
        }
    };
    quittiert_zustellen(pool, live, einsatz_id, art, &zeilen).await;
    zeilen.len()
}

/// Stellt jedem Empfänger der gerade quittierten `zeilen` sein Quittier-Ereignis zu, wie beim
/// eigenen Quittieren.
async fn quittiert_zustellen(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    zeilen: &[repo::Zeile],
) {
    if zeilen.is_empty() {
        return;
    }
    let org_id: Option<i64> = sqlx::query_scalar("SELECT org_id FROM einsatz WHERE id = ?")
        .bind(einsatz_id)
        .fetch_optional(pool)
        .await
        .unwrap_or(None);
    if let Some(org_id) = org_id {
        zustellen(
            live,
            org_id,
            Some(einsatz_id),
            art,
            &quittier_ereignisse(zeilen),
        );
    }
}

/// Das Quittier-Ereignis je Zeile, an ihren Empfänger.
fn quittier_ereignisse(zeilen: &[repo::Zeile]) -> Vec<(i64, BenachrichtigungEreignis)> {
    zeilen
        .iter()
        .map(|z| (z.benutzer_id, ereignis_der_zeile(z, true)))
        .collect()
}

fn ereignis_der_zeile(z: &repo::Zeile, quittiert: bool) -> BenachrichtigungEreignis {
    BenachrichtigungEreignis {
        einsatz_id: z.einsatz_id,
        benachrichtigung_id: z.id,
        art: z.art,
        stufe: z.stufe,
        bezug_typ: z.bezug_typ,
        bezug_id: z.bezug_id,
        quittiert,
        gelesen_bis: None,
        gerufen_at: z.gerufen_at.clone(),
    }
}

/// Erledigt die offenen Störungsmeldungen eines Adapters für ALLE Empfänger (LLH-2026): er läuft
/// wieder, oder ein Admin hat eingegriffen. Jeder Empfänger bekommt sein Quittier-Ereignis über
/// den Org-Kanal. Die Entwarnung bleibt stehen. Wie [`melden`] lässt ein Fehler nichts scheitern.
/// Liefert die Zahl der erledigten Zeilen.
pub async fn erledigen_adapter(
    pool: &SqlitePool,
    live: &LiveHub,
    org_id: i64,
    adapter_id: &str,
) -> usize {
    let zeilen = match repo::quittieren_fuer_adapter(pool, adapter_id).await {
        Ok(z) => z,
        Err(e) => {
            tracing::warn!(adapter = adapter_id, fehler = %e, "Störungsmeldungen nicht erledigt");
            return 0;
        }
    };
    quittiert_zustellen_adapter(live, org_id, &zeilen);
    zeilen.len()
}

/// Stellt jedem Empfänger der gerade quittierten Adapter-Zeilen sein Quittier-Ereignis über den
/// Org-Kanal zu (LLH-2026); für Zeilen, die der Aufrufer in seiner Transaktion quittiert hat
/// (`repo::quittieren_fuer_adapter_in`), nach deren Commit.
pub fn quittiert_zustellen_adapter(live: &LiveHub, org_id: i64, zeilen: &[repo::Zeile]) {
    for z in zeilen {
        let ereignisse = quittier_ereignisse(std::slice::from_ref(z));
        zustellen(live, org_id, None, z.art, &ereignisse);
    }
}

/// Richtet die Benachrichtigungen eines Bezugs neu aus, wenn sich sein Adressat ändert (LLH-1381:
/// korrigierte Empfängerfunktion einer Meldung). `neu` ist der Anlass nach dem neuen Stand,
/// `None`, wenn er keinen mehr hat; Art und Bezug stehen in `art`/`bezug`. Wer nach
/// [`aufloesung::empfaenger`] nicht mehr gemeint ist, dessen offene Zeile ist erledigt (mit
/// Quittier-Ereignis); wer gemeint ist und zu diesem Bezug noch nie eine Zeile hatte, bekommt eine.
/// Wer schon eine hat, offen oder selbst quittiert, behält sie und bekommt keine zweite: je Person
/// höchstens ein Hinweis zum Bezug. Wie [`melden`] lässt ein Fehler die committete Anfrage nicht
/// scheitern.
pub async fn umadressieren(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    bezug: Bezug,
    neu: Option<Anlass>,
) {
    if let Err(e) = umadressieren_mit_fehler(pool, live, einsatz_id, art, bezug, neu).await {
        tracing::warn!(einsatz_id, art = art.as_str(), fehler = %e, "Benachrichtigungen nicht umadressiert");
    }
}

async fn umadressieren_mit_fehler(
    pool: &SqlitePool,
    live: &LiveHub,
    einsatz_id: i64,
    art: BenachrichtigungArt,
    bezug: Bezug,
    neu: Option<Anlass>,
) -> Result<(), crate::error::AppError> {
    debug_assert!(neu
        .as_ref()
        .is_none_or(|a| a.einsatz_id() == Some(einsatz_id) && a.art == art && a.bezug == bezug));
    let aufgeloest = match &neu {
        Some(anlass) => Some(aufloesung::empfaenger(pool, anlass).await?),
        None => None,
    };
    // Gemeint sind auch die Stillen (LLH-1143): ihre Zeile bleibt, sie ist nur schon gelesen.
    let gemeint: Vec<i64> = aufgeloest.as_ref().map_or_else(Vec::new, |a| {
        a.benutzer_ids.iter().chain(&a.still_ids).copied().collect()
    });
    let erledigt =
        repo::quittieren_fuer_bezug_ausser(pool, einsatz_id, art, bezug.typ, bezug.id, &gemeint)
            .await?;
    quittiert_zustellen(pool, live, einsatz_id, art, &erledigt).await;
    let (Some(anlass), Some(aufgeloest)) = (neu, aufgeloest) else {
        return Ok(());
    };
    let hatten = repo::empfaenger_des_bezugs(pool, einsatz_id, art, bezug.typ, bezug.id).await?;
    let dazu: Vec<(i64, BenachrichtigungStufe)> =
        mit_stufe(&anlass, &aufgeloest.benutzer_ids, &aufgeloest.still_ids)
            .into_iter()
            .filter(|(id, _)| !hatten.contains(id))
            .collect();
    // Neu Gemeinte pusht diese Instanz selbst: `umadressieren` reist nicht zum Hub (LLH-1495,
    // design.md D6), sonst erführen sie es nirgends.
    ausliefern(
        pool,
        live,
        &anlass,
        aufgeloest.org_id,
        &dazu,
        &UeberHub::default(),
    )
    .await
}

/// „Alle gelesen“ (LLH-1143, design.md D4): quittiert die eigenen Zeilen von `benutzer_id` im
/// Einsatz bis einschließlich `bis_id`, außer Alarmen (die quittiert jeder einzeln, Spec), und
/// meldet es seinen Verbindungen mit EINEM Quittier-Ereignis samt `gelesen_bis` — nie eines je
/// Zeile, das drängte bei vielen Eingängen die anderen Clients in `lagged`. Liefert die Zahl der
/// jetzt gelesenen Zeilen.
pub async fn gelesen_bis(
    pool: &SqlitePool,
    live: &LiveHub,
    org_id: i64,
    einsatz_id: i64,
    benutzer_id: i64,
    bis_id: i64,
) -> Result<usize, crate::error::AppError> {
    let zeilen = repo::gelesen_bis(pool, benutzer_id, einsatz_id, bis_id).await?;
    if let Some(j) = zeilen.iter().max_by_key(|z| z.id) {
        let ereignis = BenachrichtigungEreignis {
            einsatz_id: Some(einsatz_id),
            benachrichtigung_id: j.id,
            art: j.art,
            stufe: j.stufe,
            bezug_typ: j.bezug_typ,
            bezug_id: j.bezug_id,
            quittiert: true,
            gelesen_bis: Some(bis_id),
            gerufen_at: None,
        };
        zustellen(
            live,
            org_id,
            Some(einsatz_id),
            j.art,
            &[(benutzer_id, ereignis)],
        );
    }
    Ok(zeilen.len())
}

/// Stellt die Ereignisse einer Art und eines Einsatzes zu, je `(benutzer_id, Ereignis)` genau
/// an diesen Nutzer. Einsatz-Arten gehen als EINE Nachricht in den Einsatz-Strom (ein Platz im
/// Ring, gleich wie viele Empfänger), jede Verbindung bekommt nur die Nutzlast ihres Nutzers;
/// Org-Arten gehen einzeln über den Org-Kanal (ohne Ring). Auch das Quittier-Ereignis geht
/// diesen Weg, dann mit einem einzigen Eintrag. `einsatz_id` ist `None` nur bei einer Org-Art am
/// Adapter (LLH-2026).
pub fn zustellen(
    live: &LiveHub,
    org_id: i64,
    einsatz_id: Option<i64>,
    art: BenachrichtigungArt,
    ereignisse: &[(i64, BenachrichtigungEreignis)],
) {
    // Dieselben Ereignisse an die Dauerdienste der Android-App (LLH-2633): neue und quittierte;
    // Filter und Text bildet der Strom je Gerät.
    live.android_push().verteilen(ereignisse);
    publish_ereignisse(live, org_id, einsatz_id, art, ereignisse);
}

/// Ruft Alarme wieder, die nach dem Ende einer Übernahme noch bestehen
/// ([`crate::uebernahme::ablauf`]): je Zeile dasselbe Ereignis wie beim ersten Mal, mit
/// `gerufen_at`, an ihren Empfänger. Nur im offenen Browser, nicht als Push an Browser, iOS oder
/// Android: das Telefon hat schon einmal gerufen (Entscheidung zum Plan Lebenslinie, F7).
pub fn publish_wieder(live: &LiveHub, org_id: i64, einsatz_id: i64, zeilen: &[repo::Zeile]) {
    // Eine Nachricht je Art, nicht je Empfänger: ein Platz im Ring wie bei `melden`.
    for gleiche in zeilen.chunk_by(|a, b| a.art == b.art) {
        let ereignisse: Vec<_> = gleiche
            .iter()
            .map(|z| (z.benutzer_id, ereignis_der_zeile(z, false)))
            .collect();
        publish_ereignisse(live, org_id, Some(einsatz_id), gleiche[0].art, &ereignisse);
    }
}

/// Der Live-Teil von [`zustellen`].
fn publish_ereignisse(
    live: &LiveHub,
    org_id: i64,
    einsatz_id: Option<i64>,
    art: BenachrichtigungArt,
    ereignisse: &[(i64, BenachrichtigungEreignis)],
) {
    let nutzlast = |e: &BenachrichtigungEreignis| {
        debug_assert!(e.einsatz_id == einsatz_id && e.art == art);
        serde_json::to_string(e).expect("Nutzlast serialisierbar")
    };
    if art.ist_org() {
        for (benutzer_id, e) in ereignisse {
            live.publiziere_org_benachrichtigung(org_id, nutzlast(e), vec![*benutzer_id]);
        }
    } else if let Some(einsatz_id) = einsatz_id {
        live.publiziere_an(
            einsatz_id,
            LiveEvent::Benachrichtigung,
            ereignisse
                .iter()
                .map(|(benutzer_id, e)| Zustellung {
                    benutzer_id: *benutzer_id,
                    data: nutzlast(e).into(),
                })
                .collect(),
        );
    }
}
