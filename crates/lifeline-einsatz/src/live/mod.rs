pub mod org;
pub mod praesenz;
pub mod strom;

use crate::wire_enum::wire_enum;
use serde::Serialize;
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, RwLock};
use std::time::{Duration, Instant};
use tokio::sync::broadcast;
use utoipa::ToSchema;

// `as_str()` ist der load-bearing SSE-Wire-Tag: das Frontend filtert exakt auf diesen String
// (`EINSATZ_STREAM_EVENTS` in `queryKeys.ts`); Änderungen bricht der Cross-Language-
// Kontrakttest (`live_event_wire` + FE `liveEvent.contract.test.ts`).
wire_enum! {
    /// SSE-Wire-Event-Namen als BE↔FE-Kontrakt (LFH-298). Schema-Anker für die OpenAPI-Union;
    /// die Emitter routen über `as_str()`, das Frontend filtert exakt auf diese Wire-Tags.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum LiveEvent {
        Uhs => "uhs",
        Schaden => "schaden",
        Fahrzeug => "fahrzeug",
        Material => "material",
        Tier => "tier",
        LageZone => "lage_zone",
        FreiesZeichen => "freies_zeichen",
        Gefahr => "gefahr",
        Einheit => "einheit",
        Abschnitt => "abschnitt",
        Person => "person",
        Personal => "personal",
        Lagebericht => "lagebericht",
        Chat => "chat",
        Erinnerung => "erinnerung",
        Auftrag => "auftrag",
        Nachforderung => "nachforderung",
        Meldung => "meldung",
        /// Offene Meldungsvorschläge von Fremdsystemen (LLH-2180): neue gebündelt
        /// ([`LiveHub::publiziere_meldung_vorschlag`]), Verwerfen, Übernehmen und Änderungen an
        /// der Freigabe sofort. Lädt nur Vorschlagsliste und Modulzähler neu.
        MeldungVorschlag => "meldung_vorschlag",
        Bereitstellungsraum => "bereitstellungsraum",
        KarteBild => "karte_bild",
        /// Liste oder Daten einer Fremdebene der Lagekarte (LLH-2099).
        KarteFremdebene => "karte_fremdebene",
        Etb => "etb",
        Befehl => "befehl",
        /// Versandliste des Ausgangskorbs an Lagebericht, Befehl und Nachforderung (LLH-2093).
        Ausgang => "ausgang",
        /// Termin, Abschluss und Verlauf der Lagebesprechung (LLH-1111).
        Lagebesprechung => "lagebesprechung",
        /// Kommunikationsplan und Fernmeldeskizze des Moduls Fernmeldewesen (LLH-1180).
        Fernmeldewesen => "fernmeldewesen",
        Dokument => "dokument",
        /// Eingang, Übernahme und Verwerfen im Dokumenten-Eingang (LLH-2292). Nutzlast nur die
        /// Einsatzkennung; eine Übernahme meldet zusätzlich `dokument`.
        DokumentEingang => "dokument_eingang",
        Abloesung => "abloesung",
        Betreuung => "betreuung",
        /// Evakuierungsbezirke und ihre Standmeldungen (LLH-1034).
        Evakuierung => "evakuierung",
        Verpflegung => "verpflegung",
        /// Anrufe am Informationstelefon (LFH-554).
        Infotelefon => "infotelefon",
        KartenAnsicht => "karten_ansicht",
        LageSnapshot => "lage_snapshot",
        Sofortmeldung => "sofortmeldung",
        Einsatz => "einsatz",
        /// Mitgliederliste des Einsatzes (i6k6mzed, design.md D2): Aufnahme, Rolle,
        /// Führungsfunktion, Entfernen. Aus ihr lösen Aufträge, Erinnerungen, Organigramm,
        /// Fernmeldeskizze und Kommunikationsplan S1–S6 auf.
        Mitglieder => "mitglieder",
        /// Benachrichtigungen eines `melden`-Aufrufs (LLH-1207, design.md D2): EINE Nachricht im
        /// Ring, je Verbindung nur mit der Nutzlast ihres Nutzers ([`LiveNachricht::empfaenger`]).
        Benachrichtigung => "benachrichtigung",
        /// Wer gerade welche Einzelangabe bearbeitet (LLH-1946): der ganze sichtbare Stand eines
        /// Einsatzes, am Ring vorbei und ohne `id:` (`praesenz`, `routes::live`).
        Praesenz => "praesenz",
        /// Helfer-Kopplungen eines Einsatzes (Helfer-App, Spec 2026-11-24-vakwvkpg): Einlösen,
        /// Bestätigen, Ablehnen, Abmelden, Verlängern, Pause und neue Positionen (gedrosselt,
        /// [`LiveHub::publiziere_helfer_position`]), dazu der Stand eines Helfer-Alarms
        /// ([`LiveHub::publiziere_helfer_alarm`], LLH-2567). Nur an die Einsatzleitung
        /// ([`LiveEvent::nur_leitung`]): wer `incident:helpers` hat, darf auch die Alarmübersicht
        /// lesen. Nutzlast nur Kennungen.
        Helfer => "helfer",
        /// Eine einsatzlokale Sprechgruppe wurde angelegt, geändert oder entfernt (LLH-2413): nur bei
        /// Wirkung, nicht beim idempotenten Treffer und nicht bei abgelehntem Schreiben. Nutzlast
        /// nur die Einsatzkennung.
        Sprechgruppe => "sprechgruppe",
        /// Ein Auftrag an die eigene Helfer-Kopplung (Stufe 2, ADR-0111): nur im Strom der
        /// genannten Kopplung, am Ring vorbei über einen eigenen Broadcast
        /// ([`LiveHub::melde_helfer_auftrag`], `routes::live`); Nutzlast nur `task_id`. Die Seite
        /// im Browser empfängt es nie, nur die Android-Helfer-App.
        HelferAuftrag => "helfer_auftrag",
        /// Ein Alarm an das eigene Helfergerät (ADR-0176): nur im Strom des Geräts
        /// (`GET /api/helper-devices/me/live`), am Ring vorbei über einen eigenen Broadcast
        /// ([`LiveHub::melde_helfer_alarm`]); Nutzlast nur `alarm_id`. Die Seite empfängt es nie.
        HelferAlarm => "helfer_alarm",
        /// Ein Alarm an das eigene Helfergerät ist beendet ([`LiveHub::melde_helfer_alarm_ende`]),
        /// sonst wie `helfer_alarm`.
        HelferAlarmEnde => "helfer_alarm_ende",
        Lagged => "lagged",
    }
}

impl LiveEvent {
    /// Die Module, deren Daten dieses Event betrifft — die Gate-Menge des
    /// Live-Filters (F01/LFH-227). Ein Abonnent erhält das Event, wenn er MINDESTENS
    /// EINES dieser Module sehen darf. Eine leere Menge heißt „gehört keinem Modul — erreicht
    /// jeden, der die Tür des Stroms passiert" (`EinsatzLesezugriff` ohne Modul, `routes/live.rs`).
    /// Sie steht nur wenigen Events zu: dem Kontroll-Event `lagged`, dem Einsatzkopf `einsatz` und
    /// der Mitgliederliste `mitglieder`, deren GETs hinter genau derselben Tür liegen (LFH-555,
    /// i6k6mzed), der Benachrichtigung, die statt eines Moduls eine Empfängerliste trägt
    /// (LLH-1207), der Präsenz mit ihrem Gate je Eintrag (LLH-1946), `helfer`, das nur die
    /// Einsatzleitung erreicht ([`Self::nur_leitung`], Helfer-App), und `sprechgruppe`, dessen
    /// Liste (`GET …/talk-groups`) hinter `EinsatzLesezugriff` ohne Modul liegt und dessen
    /// Nutzlast nur die Einsatzkennung trägt (LLH-2413). Gepinnt von
    /// `ungegatet_sind_nur_lagged_einsatz_mitglieder_benachrichtigung_und_sprechgruppe`.
    ///
    /// **Füll-Regel (sicherheitstragend):** hier steht das Modul, zu dessen Datenobjekt
    /// das Event gehört — NICHT das Modul der Route, die es ausgelöst hat. Ein
    /// zweites Modul kommt nur dazu, wenn dessen eigener, re-gegateter GET die Existenz
    /// desselben Objekts ohnehin offenlegt (sonst wäre die Aufnahme ein Metadaten-Leak).
    /// Die breitere Cache-Invalidierung des Frontends (`EINSATZ_STREAM_EVENTS`) ist
    /// bewusst NICHT die Quelle: sie beantwortet „welcher Cache könnte stale sein",
    /// nicht „wer darf erfahren, dass sich etwas geändert hat".
    ///
    /// Der `match` ist exhaustiv — eine neue [`LiveEvent`]-Variante bricht die
    /// Compilierung, bis sie hier eine Gate-Menge (oder ein bewusstes `&[]`) bekommt.
    /// Das ersetzt einen Drift-Guard mit statischem Literal-Scan vollständig.
    pub fn modul_keys(self) -> &'static [&'static str] {
        match self {
            LiveEvent::Uhs => &["unfallhilfsstellen"],
            LiveEvent::Schaden => &["schaeden"],
            LiveEvent::Fahrzeug => &["fahrzeuge"],
            LiveEvent::Material => &["material"],
            LiveEvent::Tier => &["tiere"],
            // Dual: `/gefahrengebiete` (Modul `gefahrenzonen`) listet die `lage_zone`-Zeilen
            // seiner Gebiete (`gefahr::repo::gebiete_liste`) — Anlage/Auflösung einer Zone
            // ist dort ohnehin sichtbar. Ohne diesen Key fröre die Gebiets-Übersicht ein,
            // weil `anlegen`/`aufloesen` NUR `lage_zone` feuern (kein `gefahr`-Event).
            LiveEvent::LageZone => &["lagekarte", "gefahrenzonen"],
            LiveEvent::FreiesZeichen => &["lagekarte"],
            LiveEvent::Gefahr => &["gefahrenzonen"],
            // Die drei folgenden speisen zusätzlich `/karte/fuehrungskraefte` — eine
            // explizit auf `lagekarte` gegatete Route, die ALLE disponierten Personen samt
            // Position und den aus `einsatz_einheit.fuehrer_id` / `einsatzabschnitt.leiter_id`
            // abgeleiteten Führungsflags liefert. Ein `lagekarte`-Leser sieht diese Daten per
            // GET vollständig; ohne den Key fröre sein Führungskräfte-Layer ein.
            //
            // Dazu `verpflegung` (LLH-1055, design.md D4): `GET …/catering` legt in der
            // Empfängerliste Name, Gliederung, Abschnitt und Stärke derselben Einheiten und
            // Abschnitte selbst offen, auch ohne Modul `einheiten`. Ohne den Key fröre die Liste
            // am Tresen ein. NICHT bei `Personal`: die Verpflegung zeigt keine disponierten
            // Personen.
            LiveEvent::Einheit => &["einheiten", "lagekarte", "verpflegung"],
            LiveEvent::Abschnitt => &["einsatzabschnitte", "lagekarte", "verpflegung"],
            // NICHT `lagekarte`: die Karte zeigt disponiertes Personal, keine betroffenen
            // Personen. Ein Widen hier wäre der Metadaten-Leak, den F01 gerade schließt.
            LiveEvent::Person => &["personen"],
            LiveEvent::Personal => &["personal", "lagekarte"],
            LiveEvent::Lagebericht => &["lageberichte"],
            // NUR `chat`: die Lagekarte zeigt keine Chat-Inhalte, ein `lagekarte`-Leser
            // erführe sonst Kanal-/Nachrichten-Existenz ohne jeden GET-Anspruch darauf.
            LiveEvent::Chat => &["chat"],
            LiveEvent::Erinnerung => &["erinnerungen"],
            LiveEvent::Auftrag => &["auftraege"],
            LiveEvent::Nachforderung => &["nachforderungen"],
            // Dual: `lage/meldungen` (EinsatzLesezugriff<Lagemeldungen>) liefert die
            // Lageobjekte derselben Meldungen — die Existenz ist dort ohnehin sichtbar.
            LiveEvent::Meldung => &["meldungen", "lagemeldungen"],
            // Die Vorschläge liegen hinter `EinsatzLesezugriff<Meldungen>`; die Lagemeldungen
            // zeigen sie nicht.
            LiveEvent::MeldungVorschlag => &["meldungen"],
            LiveEvent::Bereitstellungsraum => &["bereitstellungsraeume"],
            LiveEvent::KarteBild => &["lagekarte"],
            LiveEvent::KarteFremdebene => &["lagekarte"],
            LiveEvent::Etb => &["etb"],
            // Befehle sind Teil des Auftrags-Moduls (Marker `Auftraege`).
            LiveEvent::Befehl => &["auftraege"],
            // Ein Versand gehört zu seiner Quelle: Lagebericht, Befehl (Modul `auftraege`) oder
            // Nachforderung; die Versandliste liegt hinter dem Lesen des jeweiligen Moduls
            // (LLH-2093, Spec Abschnitt 5). Das Ereignis trägt nur die Einsatz-Kennung.
            LiveEvent::Ausgang => &["lageberichte", "auftraege", "nachforderungen"],
            // Nur `fernmeldewesen`: Kommunikationsplan und Skizze sind Datenobjekte dieses Moduls,
            // auch wenn ihre Pfade unter `…/staff` liegen (LLH-1180, design.md D3).
            LiveEvent::Fernmeldewesen => &["fernmeldewesen"],
            // Nur `lagebesprechung`: Abschluss und Termin sind Datenobjekte dieses Moduls. NICHT
            // `einsatzdaten`, obwohl beide `einsatz.naechste_lagebesprechung_at` schreiben
            // (LFH-46, Entscheidung 11): ein `einsatzdaten`-Leser ohne dieses Recht erführe sonst,
            // DASS eine Besprechung stattgefunden hat. Den neuen Termin erfährt jeder Kopf-Leser
            // über das eigene `einsatz`-Event — und das feuert nur, wenn sich der Termin
            // TATSÄCHLICH ändert (LFH-555, design.md D3).
            LiveEvent::Lagebesprechung => &["lagebesprechung"],
            // Nur `dokumente`: das Dokument ist ein Datenobjekt der Dokumentenablage; der
            // ETB-Nachweis läuft über das eigene `etb`-Ereignis. Den Abschnittsnamen am Bezug
            // frischt für Leser ohne Abschnittsrecht dieses Ereignis auf (LLH-1501,
            // `routes::einsatzabschnitt::sse_namens_traeger`), nicht ein zweiter Key hier.
            LiveEvent::Dokument => &["dokumente"],
            // Nur `dokumente`: der Eingang liegt hinter `EinsatzErfassungsfreigabe<Dokumente>`.
            LiveEvent::DokumentEingang => &["dokumente"],
            // Nur `abloesung`: Schichten sind Datenobjekte des Ablösungsmoduls. Der
            // Scheduler-Hinweis zu einer Ablösungsfrist geht über DIESES Event statt über
            // `erinnerung` — so erreicht er Ablösungs-Leser, ohne dass sie alle Erinnerungen
            // des Einsatzes erfahren (LFH-635, design.md D3). Die Rhythmus-Vorgaben listen jeden
            // Abschnitt mit Namen; Anlegen, Umbenennen und Auflösen eines Abschnitts melden
            // deshalb auch dieses Ereignis (LLH-1501).
            LiveEvent::Abloesung => &["abloesung"],
            // Nur `betreuung`: Stellen und ihre Belegungsreihen sind Datenobjekte des
            // Betreuungsmoduls (LFH-639). NICHT `einsatzabschnitte`, obwohl die Übersicht den
            // Abschnittsnamen per Join mitliest: die Richtung ist umgekehrt — ein
            // Abschnitts-Ereignis macht die Betreuungs-Übersicht stale, und das invalidiert das
            // Frontend über `EINSATZ_STREAM_EVENTS.abschnitt` (design.md D6), ohne dass ein
            // Abschnitts-Leser von Stellen erführe. Für Leser ohne Abschnittsrecht meldet das
            // Umbenennen und Auflösen die Stellen selbst mit `betreuung` (LLH-1291,
            // `routes::einsatzabschnitt::sse_namens_traeger`). Der ETB-Nachweis läuft über `etb`.
            //
            // Dazu `verpflegung` (LLH-1295, design.md D4): `GET …/catering` legt in der
            // Empfängerliste Kennung und Bezeichnung derselben Stellen selbst offen, auch ohne
            // Modul `betreuung`; ohne den Key fröre die Wahl am Tresen ein, und ein Storno, der
            // den Bezug von Ausgaben löst, bliebe unsichtbar. Die Nutzlast trägt nur Kennungen.
            // Bewusst hingenommen (design.md D4, wie bei `Einheit`): das Ereignis feuert auch bei
            // Belegungsmeldungen, Leser nur der Verpflegung erfahren so den Zeitpunkt einer
            // Meldung an einer Stelle, deren Bezeichnung sie ohnehin sehen, nicht ihren Inhalt.
            LiveEvent::Betreuung => &["betreuung", "verpflegung"],
            // Nur `evakuierung` (LLH-1034): Bezirke und ihre Standreihen gehören seit der Trennung
            // dem eigenen Modul. NICHT `betreuung`: wer nur die Stellen liest, erführe sonst von
            // jedem Bezirk. Abschnittsnamen wie bei `Betreuung` (Frontend und LLH-1291).
            LiveEvent::Evakuierung => &["evakuierung"],
            // Nur `verpflegung`: Zeitfenster und Ausgaben sind Datenobjekte des
            // Verpflegungsmoduls (LFH-634). NICHT `nachforderungen`, obwohl eine Ausgabe auf
            // eine Nachforderung verweist: das DTO trägt davon nur die Kennung, die Namen löst
            // die Oberfläche aus der Nachforderungs-Query auf, und die frischt deren eigenes
            // Ereignis auf (design.md D6). Der ETB-Nachweis läuft über `etb`.
            LiveEvent::Verpflegung => &["verpflegung"],
            // Nur `infotelefon`: Anrufe sind Datenobjekte des eigenen Moduls (i6k6mzed,
            // design.md D3), auch wenn ihre Pfade unter `…/staff` liegen.
            LiveEvent::Infotelefon => &["infotelefon"],
            // Die Kartenansicht-Konfiguration lebt auf der Lage-Karte; wer `lagekarte`
            // sehen darf, darf ihre Änderung erfahren (Cache-Invalidierung des Switchers).
            LiveEvent::KartenAnsicht => &["lagekarte"],
            // Snapshots frieren das Lagebild ein und leben auf der Lage-Karte; wer `lagekarte`
            // sehen darf, darf die Anlage/Änderung/Löschung eines Standes erfahren.
            LiveEvent::LageSnapshot => &["lagekarte"],
            LiveEvent::Sofortmeldung => &["meldungen"],
            // Einsatzkopf (LFH-555): gehört keinem Modul. `GET /api/incidents/{id}` liegt hinter
            // derselben Tür wie der Strom (`EinsatzLesezugriff` ohne Modul) — wer den Strom
            // öffnen darf, darf den Kopf lesen und damit auch erfahren, dass er sich geändert
            // hat. Ein Modul-Key hier (etwa `einsatzdaten`) ließe genau die Kopf-Leser ohne
            // dieses Modul mit einem stehenden Cache zurück. Nutzlast nur die Einsatzkennung.
            // Auch eine Mitgliedschaftsänderung feuert es (LFH-854): kein Leck, denn die
            // Mitgliederliste mit allen Rollen liegt ebenfalls hinter dieser Tür.
            LiveEvent::Einsatz => &[],
            // Mitgliederliste (i6k6mzed, design.md D2): gehört keinem Modul. `GET …/members`
            // liegt hinter derselben Tür wie der Strom (`EinsatzLesezugriff` ohne Modul); dieselbe
            // Änderung meldet ohnehin `einsatz`. Nutzlast nur die Einsatzkennung.
            LiveEvent::Mitglieder => &[],
            // Benachrichtigung (LLH-1207, design.md D2): ungegatet, weil ihr Empfängerfilter enger
            // ist als jedes Modul. Sie erreicht nur die Verbindungen der Nutzer in
            // `LiveNachricht::empfaenger`, je mit seiner Nutzlast (Live und Replay,
            // `LiveNachricht::fuer`), ohne
            // Empfänger niemanden ([`LiveEvent::braucht_empfaenger`]). Das Modulrecht am Bezug
            // prüft die Empfängerauflösung (`benachrichtigung::aufloesung`), nicht dieses Gate.
            LiveEvent::Benachrichtigung => &[],
            // Präsenz (LLH-1946, Entwurf D2): ungegatet als Variante, weil das Gate je EINTRAG
            // greift. Jeder Eintrag teilt das Gate seines Bezugsereignisses
            // (`praesenz::PraesenzObjekt::bezug`: Einsatz und Führungsstelle wie `einsatz`, eine
            // Einheit wie `einheit`); `PraesenzStand::fuer` filtert je Verbindung. Läuft nie durch
            // den Ring, nur über den eigenen Präsenz-Broadcast.
            LiveEvent::Praesenz => &[],
            // Helfer (Spec Helfer-App): ungegatet als Modul, weil das Gate die Rolle ist. Die
            // Helfer-Übersicht (`GET /api/incidents/{id}/helpers`) liegt hinter
            // `EinsatzLeitungszugriff`, keinem Modul; das Ereignis erreicht nur Verbindungen der
            // Einsatzleitung ([`LiveEvent::nur_leitung`], `LiveNachricht::fuer_verbindung`).
            LiveEvent::Helfer => &[],
            // Sprechgruppe (LLH-2413): gehört keinem Modul. Die Liste `GET …/talk-groups` liegt
            // hinter `EinsatzLesezugriff` ohne Modul (`crates/lifeline-einsatz/src/einsatz/modul.rs`); der Name steht in
            // Abschnitten, Einheiten, Führungsstelle und Kommunikationsplan.
            LiveEvent::Sprechgruppe => &[],
            // Helfer-Auftrag (ADR-0111): Gate ist die Kopplung selbst; läuft nie durch den Ring.
            LiveEvent::HelferAuftrag => &[],
            // Helfer-Alarm (ADR-0176): Gate ist das Gerät selbst; läuft nie durch den Ring.
            LiveEvent::HelferAlarm | LiveEvent::HelferAlarmEnde => &[],
            // Kontroll-Event ohne Fachbezug: muss JEDEN Abonnenten erreichen, sonst
            // hängt der Resync nach Ring-Overflow/Neustart.
            LiveEvent::Lagged => &[],
        }
    }

    /// Ob dieses Event an einen Abonnenten gehen darf, der die Module in `erlaubt`
    /// sehen darf. Ungegatete Kontroll-Events (leere Gate-Menge) passieren immer.
    pub fn sichtbar_fuer(self, erlaubt: &HashSet<&'static str>) -> bool {
        let keys = self.modul_keys();
        keys.is_empty() || keys.iter().any(|k| erlaubt.contains(k))
    }

    /// Ob dieses Event nur an benannte Empfänger gehen darf (LLH-1207). Ohne Empfängerliste
    /// erreicht es dann niemanden: fail-closed, damit ein Emitter ohne Liste nicht an jeden geht.
    pub const fn braucht_empfaenger(self) -> bool {
        // `HelferAuftrag` und die Helfer-Alarme laufen nie durch den Ring; käme eines doch hinein,
        // erreichte es niemanden.
        matches!(
            self,
            LiveEvent::Benachrichtigung
                | LiveEvent::HelferAuftrag
                | LiveEvent::HelferAlarm
                | LiveEvent::HelferAlarmEnde
        )
    }

    /// Ob dieses Event nur an Verbindungen der Einsatzleitung gehen darf (Helfer-App). Ohne das
    /// Kennzeichen der Verbindung erreicht es niemanden: fail-closed wie
    /// [`Self::braucht_empfaenger`].
    pub const fn nur_leitung(self) -> bool {
        matches!(self, LiveEvent::Helfer)
    }
}

/// Kapazität des Broadcast-Puffers pro Einsatz. Großzügig bemessen für
/// Erfassungs-Bursts; läuft ein langsamer Client über, erhält er ein
/// `lagged`-Signal und resynct per GET (siehe SSE-Route).
const KANAL_KAPAZITAET: usize = 256;

/// Größe des Replay-Ringpuffers pro Einsatz (F14/LFH-263). Ein kurz getrennter Client
/// (Reconnect mit `Last-Event-ID`) bekommt die verpassten Nachrichten nachgeliefert;
/// liegt seine Last-Event-ID vor dem ältesten Ring-Eintrag, gilt eine `Luecke` → Voll-Resync.
const REPLAY_KAPAZITAET: usize = 256;

/// Wie lange ein Kanal ohne Empfänger mit Ring und Zähler stehen bleibt (LFH-918). Ein Client,
/// der innerhalb dieser Frist zurückkommt, bekommt die verpassten Nachrichten nachgeliefert —
/// auch die, die genau in sein Offline-Fenster fielen. Danach räumt der Sweep den Kanal ab, und
/// eine alte `Last-Event-ID` ergibt `Luecke`.
pub const REPLAY_KARENZ: Duration = Duration::from_secs(10 * 60);

/// Takt des Sweeps über verwaiste Kanäle ([`LiveHub::starte_kanal_sweep`]). Ein leerer Kanal
/// verschwindet damit zwischen `REPLAY_KARENZ` und `REPLAY_KARENZ + KANAL_SWEEP_TAKT` nach dem
/// Moment, in dem sein letzter Empfänger wegfiel.
const KANAL_SWEEP_TAKT: Duration = Duration::from_secs(5 * 60);

/// Fenster, in dem neue Meldungsvorschläge eines Einsatzes gebündelt gemeldet werden
/// ([`LiveHub::publiziere_meldung_vorschlag`], LLH-2180): höchstens ein Ereignis sofort und eins
/// am Ende des Fensters.
pub const VORSCHLAG_BUENDEL: Duration = Duration::from_secs(5);

/// Was ein neuer Meldungsvorschlag am Live-Kanal auslöst ([`LiveHub::vorschlag_buendel`]).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BuendelSchritt {
    /// Jetzt senden; das Fenster beginnt.
    Sofort,
    /// Nach dieser Wartezeit einmal senden; im Fenster kam schon eins.
    Nachlauf(Duration),
    /// Ein Nachlauf ist schon geplant.
    Nichts,
}

/// Stand der Bündelung eines Einsatzes.
#[derive(Debug, Clone, Copy)]
struct BuendelStand {
    /// Zuletzt gesendet (sofort oder als Nachlauf).
    zuletzt: tokio::time::Instant,
    nachlauf_geplant: bool,
}

/// Abstand, in dem eine neue Position eines Helfers der Leitung höchstens gemeldet wird
/// ([`LiveHub::publiziere_helfer_position`]); der Takt der App ist 30 s.
pub const HELFER_DROSSEL: Duration = Duration::from_secs(30);

/// Abstand, in dem die Leitung eine Änderung höchstens als `helfer` erfährt, die ein Helfer selbst
/// auslöst: Ziel wechseln, pausieren, fortsetzen ([`LiveHub::publiziere_helfer_selbst`],
/// LLH-2193, GER-09). Kurz, weil die Leitung beim Bestätigen auf das Ziel schaut.
pub const HELFER_MELDUNG_DROSSEL: Duration = Duration::from_secs(5);

/// Fenster der Drossel [`HELFER_MELDUNG_DROSSEL`] je Helfer-Kopplung.
#[derive(Clone, Copy, Debug)]
struct HelferFenster {
    /// Wann die letzte Meldung hinausging.
    seit: tokio::time::Instant,
    /// Ob am Ende des Fensters schon ein Nachzügler wartet.
    nachzuegler: bool,
}

/// Eine Live-Nachricht im Einsatz-Kanal: eine monotone Id plus SSE-Event-Name und
/// serialisierte Daten. Clients abonnieren denselben Kanal und filtern per Event-Name
/// (`etb`, `person`, …) — sensible Payload gehört NICHT in `data`.
///
/// `id` = `"{epoch}-{n}"`: `n` ist pro Einsatz streng monoton, `epoch` ist prozess-eindeutig
/// (Prozessstart). Nach einem Serverneustart ändert sich die epoch → alte `Last-Event-ID`s
/// werden als `Luecke` erkannt statt auf wiederverwendete `n` zu aliasen (best-effort-Replay).
/// Innerhalb des Prozesses vergibt ein Einsatz kein `n` zweimal, auch nicht, wenn der Sweep
/// seinen Kanal abräumt und ein neues Abonnement ihn neu anlegt (LFH-918): der neue Kanal
/// beginnt hinter jeder bisher im Prozess vergebenen Nummer (`Kanaele::hoechste_id`).
/// Verschiedene Einsätze dürfen dieselbe Nummer tragen, der Replay läuft je Einsatz.
#[derive(Clone, Debug)]
pub struct LiveNachricht {
    pub id: String,
    /// Getypter Wire-Tag (nicht `String`): so ist der Modul-Filter im SSE-Builder ein
    /// exhaustiver `match` über [`LiveEvent::modul_keys`] statt eines Rück-Parsens mit
    /// fail-closed-Laufzeitnetz (F01/LFH-227).
    pub event: LiveEvent,
    /// Nutzlast für alle; leer bei einer Nachricht mit [`Self::empfaenger`].
    pub data: String,
    /// Die einzigen Nutzer, deren Verbindungen die Nachricht erreichen darf, je mit IHRER
    /// Nutzlast (LLH-1207, design.md D2): so belegt ein `melden` mit vielen Empfängern genau
    /// einen Platz im Ring. `None` = jeder, den das Modul-Gate durchlässt, mit [`Self::data`].
    /// Intern, nie auf dem Draht: sonst erführe jeder die Adressaten und ihre Kennungen.
    pub empfaenger: Option<Arc<[Zustellung]>>,
}

/// Die Nutzlast einer Nachricht für genau einen Nutzer ([`LiveNachricht::empfaenger`]).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Zustellung {
    pub benutzer_id: i64,
    pub data: Arc<str>,
}

impl LiveNachricht {
    /// Die Nachricht, wie sie an die Verbindung von `benutzer_id` mit den Modulen `erlaubt`
    /// geht, oder `None`: das Modul-Gate des Events und, wo gesetzt, die Empfängerliste; ein
    /// Empfänger bekommt seine eigene Nutzlast, ein Fremder nichts (auch kein leeres Ereignis).
    /// Ein Event, das Empfänger braucht, geht ohne Liste an niemanden. Gilt für Live und Replay
    /// (`routen_support::sse_stream_mit_replay`).
    pub fn fuer(mut self, benutzer_id: i64, erlaubt: &HashSet<&'static str>) -> Option<Self> {
        if !self.event.sichtbar_fuer(erlaubt) || self.event.nur_leitung() {
            return None;
        }
        match self.empfaenger.take() {
            Some(liste) => {
                let z = liste.iter().find(|z| z.benutzer_id == benutzer_id)?;
                self.data = z.data.to_string();
                Some(self)
            }
            None if self.event.braucht_empfaenger() => None,
            None => Some(self),
        }
    }

    /// Wie [`Self::fuer`], für eine Verbindung der Art `art`:
    ///
    /// - [`ConnectionKind::Leitung`]: nur dann passieren die Ereignisse mit
    ///   [`LiveEvent::nur_leitung`] (Helfer-App).
    /// - [`ConnectionKind::Lagemonitor`] (LLH-1743, Spec `lagemonitor`, „Sofortmeldungen erreichen
    ///   den Monitor sofort“, design.md D7): eine Sofortmeldung geht als Signal ohne Inhalt an ihn,
    ///   auch ohne das Modul Meldungen; die Nutzlast ist `{}`, also weder Text noch Kennung. Alle
    ///   anderen Ereignisse filtert das Modul-Gate wie sonst; das Gate von `sofortmeldung` selbst
    ///   bleibt `meldungen` ([`LiveEvent::modul_keys`]).
    /// - [`ConnectionKind::Helfer`] (LLH-2193, GER-05): aus dem Ring nur `lagged`. Die Ereignisse
    ///   ohne Modul (`einsatz`, `mitglieder`) gehören dem Einsatzkopf und der Mitgliederliste, die
    ///   der Helfer nicht lesen darf; Aufträge und das Ende der Kopplung laufen am Ring vorbei.
    pub fn fuer_verbindung(
        self,
        benutzer_id: i64,
        erlaubt: &HashSet<&'static str>,
        art: ConnectionKind,
    ) -> Option<Self> {
        if self.event.nur_leitung() {
            return (art == ConnectionKind::Leitung).then_some(self);
        }
        match art {
            ConnectionKind::Helfer => (self.event == LiveEvent::Lagged).then_some(self),
            ConnectionKind::Lagemonitor
                if self.event == LiveEvent::Sofortmeldung && self.empfaenger.is_none() =>
            {
                Some(Self {
                    data: "{}".into(),
                    ..self
                })
            }
            _ => self.fuer(benutzer_id, erlaubt),
        }
    }
}

/// Wer eine Verbindung des Einsatz-Stroms hält ([`LiveNachricht::fuer_verbindung`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ConnectionKind {
    /// Eine Person in Führung des Einsatzes (keine Gerätesitzung).
    Leitung,
    /// Jede andere Person.
    Person,
    /// Ein gekoppelter Lagemonitor.
    Lagemonitor,
    /// Eine Helfer-Kopplung (Helfer-App).
    Helfer,
    /// Jedes andere gekoppelte Gerät.
    Geraet,
}

/// Ergebnis eines (Wieder-)Abonnements mit `Last-Event-ID` (F14/LFH-263).
pub enum Replay {
    /// Erstverbindung (kein `Last-Event-ID`) → nichts nachzuliefern.
    Keine,
    /// Seit der `Last-Event-ID` verpasste Nachrichten, aufsteigend.
    Events(Vec<LiveNachricht>),
    /// Die angeforderte Id ist nicht (mehr) bedienbar — Ring-Overflow oder fremde
    /// Prozess-Epoch (Neustart). Der Client muss voll resyncen (`lagged`).
    Luecke,
}

/// Ein Einsatz-Kanal: Broadcast-Sender + Zähler + Replay-Ring. Alle drei werden IMMER
/// unter demselben Write-Lock des `LiveHub` angefasst — so kann zwischen dem Ring-Snapshot
/// und dem `subscribe()` in `abonniere_mit_replay` kein `send` aus `publiziere_event`
/// dazwischenfunken (exactly-once, gap-/dup-frei).
///
/// Der Kanal überlebt seinen letzten Empfänger (LFH-918): Ring und Zähler bleiben, bis der
/// Sweep ihn nach [`REPLAY_KARENZ`] ohne Empfänger abräumt.
struct Kanal {
    sender: broadcast::Sender<LiveNachricht>,
    /// Erste Nummer, die dieser Kanal vergeben hat bzw. vergeben wird. Eine `Last-Event-ID`
    /// derselben Epoch davor stammt aus einem abgeräumten Vorgänger → `Luecke`.
    erste_id: u64,
    naechste_id: u64,
    ring: VecDeque<LiveNachricht>,
    /// Seit wann der Kanal keinen Empfänger mehr hat; `None`, solange einer lauscht oder der
    /// Sweep die Leere noch nicht gesehen hat.
    leer_seit: Option<Instant>,
}

impl Kanal {
    fn neu(erste_id: u64) -> Self {
        Self {
            sender: broadcast::channel(KANAL_KAPAZITAET).0,
            erste_id,
            naechste_id: erste_id,
            ring: VecDeque::new(),
            leer_seit: None,
        }
    }
}

/// Inhalt des `LiveHub`-Locks: die Kanäle und die höchste im Prozess vergebene oder verworfene
/// Nummer. Ein neu angelegter Kanal beginnt bei `hoechste_id + 1` (LFH-918).
#[derive(Default)]
struct Kanaele {
    map: HashMap<i64, Kanal>,
    hoechste_id: u64,
}

/// Registry der Live-Kanäle: pro Einsatz ein `Kanal`, über den getaggte `LiveNachricht`-
/// Einträge an alle SSE-Abonnenten gehen.
///
/// Klonbar (teilt denselben inneren Zustand) — wird im `AppState` gehalten.
#[derive(Clone)]
pub struct LiveHub {
    kanaele: Arc<RwLock<Kanaele>>,
    /// Prozessweiter Org-Kanal (LFH-734): Org-Ereignisse aller Organisationen, gefiltert erst
    /// beim Abonnenten ([`org::OrgAbonnent::sieht`]). Ohne Ring und ohne Id (LFH-734, design.md D4).
    org: broadcast::Sender<org::OrgNachricht>,
    /// Prozess-Epoch (Prozessstart). Teil jeder Nachrichten-Id; ein Neustart erzeugt eine
    /// andere Epoch → Replay über einen Neustart hinweg wird als `Luecke` erkannt.
    epoch: u64,
    /// Beendete Gerätekopplungen (LFH-892, design.md D7): Widerruf, neuer Code, Einsatzabschluss.
    /// Ein Live-Strom einer Gerätesitzung endet, sobald seine Kopplung hier erscheint.
    kopplung_ende: broadcast::Sender<i64>,
    /// Aufträge an Helfer-Apps (ADR-0111): `(Kopplungen, Auftrag)`. Nur der Live-Strom einer
    /// genannten Helfer-Kopplung reicht es weiter (SSE `helfer_auftrag`); kein [`LiveEvent`].
    helfer_auftrag: broadcast::Sender<(Vec<i64>, i64)>,
    /// Alarme an Helfergeräte (ADR-0176): `(Ereignis, Geräte, Alarm)`, Ereignis `HelferAlarm` oder
    /// `HelferAlarmEnde`. Nur der Live-Strom eines genannten Geräts reicht es weiter.
    helfer_alarm: broadcast::Sender<(LiveEvent, Vec<i64>, i64)>,
    /// Beendete Sitzungen, als öffentliche Kennung (LFH-1092, design.md D6): Beenden über die
    /// Sitzungsliste, Logout, Passwortwechsel, Deaktivieren, Zweitfaktor-Reset. Ein Live-Strom
    /// endet, sobald seine Sitzung hier erscheint.
    sitzung_ende: broadcast::Sender<String>,
    /// Geänderte Mitgliedschaften als `(Einsatz, Benutzer)` (LLH-2526): Aufnahme, Rolle,
    /// Führungsfunktion, Entfernen, nachgeführte Einsatzrolle. Der Live-Strom dieser Person in
    /// diesem Einsatz endet; der Neuaufbau prüft Mitgliedschaft und Lesen je Modul frisch.
    rechte_geaendert: broadcast::Sender<(i64, i64)>,
    /// Zulassung und Lebensdauer der Live-Ströme (LFH-920): je Benutzer und insgesamt
    /// gedeckelt, jeder Strom endet nach seiner Lebensdauer.
    pub stroeme: strom::StromZulassung,
    /// Web Push (LLH-1223), nur mit `--web-push` beim Start eingerichtet
    /// ([`Self::web_push_einrichten`]). Hier, weil jede Benachrichtigung über den Hub zugestellt
    /// wird und `benachrichtigung::melden` sonst an jedem Aufrufer einen Parameter mehr bräuchte.
    web_push: Arc<std::sync::OnceLock<crate::web_push::WebPush>>,
    /// iOS-Push über das Relais, nur mit `--ios-push` beim Start eingerichtet
    /// ([`Self::ios_push_einrichten`]); aus demselben Grund hier wie `web_push`.
    ios_push: Arc<std::sync::OnceLock<Arc<dyn crate::ios_push::IosVersand>>>,
    /// Verteiler an die Dauerdienste der Android-App (LLH-2633), immer da: er braucht keinen
    /// Dienst außerhalb.
    android_push: crate::android_push::AndroidPush,
    /// Wer gerade welche Angabe bearbeitet (LLH-1946, Entwurf D3): nur im Speicher.
    praesenz: Arc<praesenz::PraesenzSpeicher>,
    /// Geänderte Präsenzstände, am Replay-Ring vorbei (Entwurf D2): ohne Id, ohne Nachlieferung.
    praesenz_tx: broadcast::Sender<praesenz::PraesenzStand>,
    /// Wann je Helfer-Kopplung zuletzt eine Position als `helfer` gemeldet wurde
    /// ([`Self::publiziere_helfer_position`]); nur im Speicher.
    helfer_drossel: Arc<std::sync::Mutex<HashMap<i64, Instant>>>,
    /// Bündelung neuer Meldungsvorschläge je Einsatz ([`Self::publiziere_meldung_vorschlag`]);
    /// nur im Speicher. `tokio::time::Instant`, damit Tests die Uhr anhalten können.
    vorschlag_buendel: Arc<std::sync::Mutex<HashMap<i64, BuendelStand>>>,
    /// Fenster der Meldungen, die ein Helfer selbst auslöst
    /// ([`Self::publiziere_helfer_selbst`]); nur im Speicher.
    helfer_fenster: Arc<std::sync::Mutex<HashMap<i64, HelferFenster>>>,
}

impl Default for LiveHub {
    fn default() -> Self {
        Self::new()
    }
}

/// Zerlegt eine Nachrichten-Id `"{epoch}-{n}"` in ihre beiden Zahlen.
fn parse_id(roh: &str) -> Option<(u64, u64)> {
    let (e, n) = roh.split_once('-')?;
    Some((e.parse().ok()?, n.parse().ok()?))
}

/// Bestimmt aus dem Ring, ob und welche Nachrichten seit `roh` (der `Last-Event-ID`) verpasst
/// wurden. `naechste_id` ist die nächste zu vergebende Id; die zuletzt vergebene war
/// `naechste_id - 1`. `erste_id` ist die erste Nummer des Kanals (siehe [`Kanal`]).
fn bestimme_replay(
    ring: &VecDeque<LiveNachricht>,
    erste_id: u64,
    naechste_id: u64,
    epoch: u64,
    roh: &str,
) -> Replay {
    let Some((e, n)) = parse_id(roh) else {
        return Replay::Luecke; // unparsbare Id → sicherheitshalber Voll-Resync
    };
    if e != epoch {
        return Replay::Luecke; // fremde Epoch (Neustart)
    }
    // `saturating_add`, weil `n` aus der client-kontrollierten Last-Event-ID stammt
    // (parse_id akzeptiert bis u64::MAX) — `n + 1` würde bei u64::MAX im Debug/Test-Build
    // panicken. Eine „aus der Zukunft" liegende Id fällt so sauber auf „nichts Neues".
    // Liegt die nächste erwartete Nummer vor dem Kanalbeginn, stammt die Id aus einem
    // abgeräumten Vorgänger: was dazwischen lag, ist weg — auch bei leerem Ring (LFH-918).
    if n.saturating_add(1) < erste_id {
        return Replay::Luecke;
    }
    if n.saturating_add(1) >= naechste_id {
        return Replay::Events(Vec::new());
    }
    // Es gibt Nachrichten mit Id-Nummer > n. Ist die erste davon (n+1) noch im Ring?
    match ring.front().and_then(|m| parse_id(&m.id)).map(|(_, mn)| mn) {
        None => Replay::Events(Vec::new()), // Ring leer → nichts nachzuliefern
        Some(aeltestes) if n.saturating_add(1) < aeltestes => Replay::Luecke, // (n+1) bereits evictet
        Some(_) => {
            let verpasst = ring
                .iter()
                .filter(|m| parse_id(&m.id).is_some_and(|(_, mn)| mn > n))
                .cloned()
                .collect();
            Replay::Events(verpasst)
        }
    }
}

impl LiveHub {
    /// Neuer, leerer Hub mit einer prozess-eindeutigen Epoch (Prozessstart-Zeitstempel).
    pub fn new() -> Self {
        Self::mit_stromgrenzen(strom::StromGrenzen::default())
    }

    /// Wie [`Self::new`], mit eigenen Grenzen für die Live-Ströme (Tests stellen sie klein).
    pub fn mit_stromgrenzen(grenzen: strom::StromGrenzen) -> Self {
        let epoch = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0);
        let praesenz_tx = broadcast::channel(256).0;
        Self {
            kanaele: Arc::new(RwLock::new(Kanaele::default())),
            org: broadcast::channel(org::ORG_KANAL_KAPAZITAET).0,
            epoch,
            kopplung_ende: broadcast::channel(256).0,
            helfer_auftrag: broadcast::channel(256).0,
            helfer_alarm: broadcast::channel(256).0,
            sitzung_ende: broadcast::channel(256).0,
            rechte_geaendert: broadcast::channel(256).0,
            stroeme: strom::StromZulassung::neu(grenzen),
            web_push: Arc::default(),
            ios_push: Arc::default(),
            android_push: crate::android_push::AndroidPush::default(),
            praesenz: Arc::new(praesenz::PraesenzSpeicher::mit_melden(praesenz_tx.clone())),
            praesenz_tx,
            helfer_drossel: Arc::default(),
            vorschlag_buendel: Arc::default(),
            helfer_fenster: Arc::default(),
        }
    }

    /// Beginnt oder verlängert die Präsenz eines Fensters (LLH-1946) und verteilt den Stand,
    /// wenn er sich geändert hat — auch den eines anderen Einsatzes, den das Fenster verlassen hat.
    pub fn praesenz_setzen(
        &self,
        einsatz_id: i64,
        eintrag: praesenz::PraesenzEintrag,
    ) -> Result<(), crate::error::AppError> {
        self.praesenz
            .setze_mit_vorgaenger(einsatz_id, eintrag, Instant::now())?;
        Ok(())
    }

    /// Beendet die Präsenz eines Fensters in diesem Einsatz; verteilt nur, wenn es eine gab.
    pub fn praesenz_entfernen(&self, einsatz_id: i64, meldung: &praesenz::PraesenzEintrag) {
        self.praesenz.entferne(einsatz_id, meldung);
    }

    /// Der ungefilterte Präsenzstand eines Einsatzes (für den Stand beim Verbinden).
    pub fn praesenz_stand(&self, einsatz_id: i64) -> praesenz::PraesenzStand {
        self.praesenz.stand(einsatz_id)
    }

    /// Abonniert geänderte Präsenzstände aller Einsätze; gefiltert wird beim Abonnenten.
    pub fn abonniere_praesenz(&self) -> broadcast::Receiver<praesenz::PraesenzStand> {
        self.praesenz_tx.subscribe()
    }

    /// Entfernt Abgelaufenes und verteilt die betroffenen Stände.
    pub fn praesenz_raeumen(&self, jetzt: Instant) {
        self.praesenz.raeume(jetzt);
    }

    /// Startet den Aufräumtakt der Präsenz (nur im Server-Lauf, wie [`Self::starte_kanal_sweep`]).
    pub fn starte_praesenz_sweep(&self) {
        let hub = self.clone();
        tokio::spawn(async move {
            let mut ticker = tokio::time::interval(praesenz::PRAESENZ_RAEUM_TAKT);
            loop {
                ticker.tick().await;
                hub.praesenz_raeumen(Instant::now());
            }
        });
    }

    /// Richtet Web Push für diesen Hub ein (LLH-1223, nur beim Start mit `--web-push`). Ein
    /// zweiter Aufruf ändert nichts.
    pub fn web_push_einrichten(&self, web_push: crate::web_push::WebPush) {
        let _ = self.web_push.set(web_push);
    }

    /// Richtet iOS-Push für diesen Hub ein (nur beim Start mit `--ios-push`). Ein zweiter
    /// Aufruf ändert nichts.
    pub fn ios_push_einrichten(&self, ios_push: impl crate::ios_push::IosVersand) {
        let _ = self.ios_push.set(Arc::new(ios_push));
    }

    /// iOS-Push, falls eingerichtet. Den Versand selbst (`ios_push::IosPush`) liefert
    /// `IosPush::am_live` in den Fachmodulen darüber.
    pub fn ios_push(&self) -> Option<&dyn crate::ios_push::IosVersand> {
        self.ios_push.get().map(|v| v.as_ref())
    }

    /// Verteiler an die Android-Geräte (LLH-2633).
    pub fn android_push(&self) -> &crate::android_push::AndroidPush {
        &self.android_push
    }

    /// Web Push, falls eingerichtet.
    pub fn web_push(&self) -> Option<&crate::web_push::WebPush> {
        self.web_push.get()
    }

    /// Meldet eine beendete Gerätekopplung (LFH-892): offene Live-Ströme dieser Kopplung enden.
    pub fn melde_kopplung_ende(&self, kopplung_id: i64) {
        // Ohne Abonnenten ist `send` ein Fehler ohne Folgen: dann ist kein Strom offen.
        let _ = self.kopplung_ende.send(kopplung_id);
    }

    /// Meldet den Helfer-Kopplungen `kopplung_ids` einen neuen oder geänderten Auftrag (ADR-0111).
    pub fn melde_helfer_auftrag(&self, kopplung_ids: Vec<i64>, auftrag_id: i64) {
        if kopplung_ids.is_empty() {
            return;
        }
        // Ohne Abonnenten ist `send` ein Fehler ohne Folgen: dann ist kein Strom offen.
        let _ = self.helfer_auftrag.send((kopplung_ids, auftrag_id));
    }

    /// Abonniert die Aufträge an Helfer-Apps.
    pub fn abonniere_helfer_auftrag(&self) -> broadcast::Receiver<(Vec<i64>, i64)> {
        self.helfer_auftrag.subscribe()
    }

    /// Meldet den Helfergeräten `geraet_ids` einen neuen Alarm (ADR-0176).
    pub fn melde_helfer_alarm(&self, geraet_ids: Vec<i64>, alarm_id: i64) {
        self.melde_an_helfergeraete(LiveEvent::HelferAlarm, geraet_ids, alarm_id);
    }

    /// Meldet den Helfergeräten `geraet_ids` das Ende eines Alarms.
    pub fn melde_helfer_alarm_ende(&self, geraet_ids: Vec<i64>, alarm_id: i64) {
        self.melde_an_helfergeraete(LiveEvent::HelferAlarmEnde, geraet_ids, alarm_id);
    }

    fn melde_an_helfergeraete(&self, ereignis: LiveEvent, geraet_ids: Vec<i64>, alarm_id: i64) {
        if geraet_ids.is_empty() {
            return;
        }
        // Ohne Abonnenten ist `send` ein Fehler ohne Folgen: dann ist kein Strom offen.
        let _ = self.helfer_alarm.send((ereignis, geraet_ids, alarm_id));
    }

    /// Abonniert die Alarme an Helfergeräte.
    pub fn abonniere_helfer_alarm(&self) -> broadcast::Receiver<(LiveEvent, Vec<i64>, i64)> {
        self.helfer_alarm.subscribe()
    }

    /// Abonniert die beendeten Gerätekopplungen.
    pub fn abonniere_kopplung_ende(&self) -> broadcast::Receiver<i64> {
        self.kopplung_ende.subscribe()
    }

    /// Meldet beendete Sitzungen (LFH-1092): offene Live-Ströme dieser Sitzungen enden. Jeder
    /// Weg, der Zeilen aus `session` löscht, meldet deren Kennungen hier (`src/AGENTS.md`).
    pub fn melde_sitzung_ende<I, K>(&self, kennungen: I)
    where
        I: IntoIterator<Item = K>,
        K: Into<String>,
    {
        for kennung in kennungen {
            // Ohne Abonnenten ist `send` ein Fehler ohne Folgen: dann ist kein Strom offen.
            let _ = self.sitzung_ende.send(kennung.into());
        }
    }

    /// Abonniert die beendeten Sitzungen.
    pub fn abonniere_sitzung_ende(&self) -> broadcast::Receiver<String> {
        self.sitzung_ende.subscribe()
    }

    /// Meldet geänderte Mitgliedschaften (LLH-2526): offene Live-Ströme dieser Personen in
    /// `einsatz_id` enden, damit ein abgewähltes Lesen nicht im offenen Strom weiterläuft.
    pub fn melde_rechte_geaendert(&self, einsatz_id: i64, benutzer_ids: &[i64]) {
        for &benutzer_id in benutzer_ids {
            // Ohne Abonnenten ist `send` ein Fehler ohne Folgen: dann ist kein Strom offen.
            let _ = self.rechte_geaendert.send((einsatz_id, benutzer_id));
        }
    }

    /// Abonniert die geänderten Mitgliedschaften.
    pub fn abonniere_rechte_geaendert(&self) -> broadcast::Receiver<(i64, i64)> {
        self.rechte_geaendert.subscribe()
    }

    /// Abonniert den Org-Kanal (LFH-734). Gefiltert wird beim Abonnenten, nicht hier.
    pub fn abonniere_org(&self) -> broadcast::Receiver<org::OrgNachricht> {
        self.org.subscribe()
    }

    /// Ein Stammdaten-Katalog von `org_id` hat sich geändert; erreicht jeden Abonnenten dieser
    /// Organisation.
    pub fn publiziere_stammdaten(&self, org_id: i64) {
        self.publiziere_org(org::OrgNachricht {
            org_id,
            event: org::OrgLiveEvent::Stammdaten,
            empfaenger: org::OrgEmpfaenger::Organisation,
            nutzlast: None,
        });
    }

    /// Die Einsatzliste zu einem Einsatz von `org_id` kann sich geändert haben; erreicht die
    /// Leser des Einsatzes und `benutzer_ids`. Den Normalfall deckt
    /// [`org::einsatzliste_melden`] ab, das Org und Mitglieder selbst liest.
    pub fn publiziere_einsatzliste(&self, org_id: i64, benutzer_ids: Vec<i64>) {
        self.publiziere_org(org::OrgNachricht {
            org_id,
            event: org::OrgLiveEvent::Einsatzliste,
            empfaenger: org::OrgEmpfaenger::Einsatzleser {
                benutzer_ids: benutzer_ids.into(),
            },
            nutzlast: None,
        });
    }

    /// Eine Org-Benachrichtigung (LLH-1207, design.md D2) an genau `benutzer_ids`, mit Nutzlast
    /// (`benachrichtigung::BenachrichtigungEreignis`). Kein System-Admin und keine org-weite
    /// Führungskraft liest mit ([`org::OrgEmpfaenger::Benutzer`]).
    pub fn publiziere_org_benachrichtigung(
        &self,
        org_id: i64,
        data: String,
        benutzer_ids: Vec<i64>,
    ) {
        self.publiziere_org(org::OrgNachricht {
            org_id,
            event: org::OrgLiveEvent::OrgBenachrichtigung,
            empfaenger: org::OrgEmpfaenger::Benutzer {
                benutzer_ids: benutzer_ids.into(),
            },
            nutzlast: Some(data.into()),
        });
    }

    /// Eine Planung von `org_id` hat sich geändert (LLH-1585); erreicht nur die Planer dieser
    /// Organisation ([`org::OrgEmpfaenger::Planer`]).
    pub fn publiziere_planung(&self, org_id: i64, planung_id: i64) {
        self.publiziere_org(org::OrgNachricht {
            org_id,
            event: org::OrgLiveEvent::Planung,
            empfaenger: org::OrgEmpfaenger::Planer,
            nutzlast: Some(format!(r#"{{"id":{planung_id}}}"#).into()),
        });
    }

    /// Die offenen Einsatzvorschläge von `org_id` haben sich geändert (LLH-1192); erreicht nur
    /// die Anlegeberechtigten dieser Organisation ([`org::OrgEmpfaenger::Anleger`]).
    pub fn publiziere_einsatzvorschlaege(&self, org_id: i64) {
        self.publiziere_org(org::OrgNachricht {
            org_id,
            event: org::OrgLiveEvent::Einsatzvorschlaege,
            empfaenger: org::OrgEmpfaenger::Anleger,
            nutzlast: None,
        });
    }

    fn publiziere_org(&self, nachricht: org::OrgNachricht) {
        // Err heißt nur „kein Empfänger" — dann geht die Nachricht verloren, wie im Einsatz-Kanal.
        let _ = self.org.send(nachricht);
    }

    /// Abonniert den Live-Kanal eines Einsatzes (legt ihn bei Bedarf an) und liefert einen
    /// Empfänger. Dünner Wrapper um [`Self::abonniere_mit_replay`] ohne `Last-Event-ID`.
    pub fn abonniere(&self, einsatz_id: i64) -> broadcast::Receiver<LiveNachricht> {
        self.abonniere_mit_replay(einsatz_id, None).1
    }

    /// Abonniert mit optionaler `Last-Event-ID` und liefert `(Replay, Empfänger)`. Dünner
    /// Wrapper um [`Self::abonniere_mit_position`].
    pub fn abonniere_mit_replay(
        &self,
        einsatz_id: i64,
        seit: Option<String>,
    ) -> (Replay, broadcast::Receiver<LiveNachricht>) {
        let (replay, rx, _) = self.abonniere_mit_position(einsatz_id, seit);
        (replay, rx)
    }

    /// Abonniert mit optionaler `Last-Event-ID` und liefert `(Replay, Empfänger, Position)`.
    ///
    /// Snapshot des Replay-Rings UND `subscribe()` passieren unter EINER Write-Lock-
    /// Acquisition — dieselbe Lock, die `publiziere_event` nimmt. Dadurch kann zwischen dem
    /// Snapshot und dem Abonnieren kein `send` dazwischenkommen: der Client erhält jede
    /// Nachricht genau einmal (per Replay ODER live), ohne Lücke oder Dublette am Nahtpunkt.
    ///
    /// Die Position ist die Id der zuletzt vergebenen Nummer, unter derselben Sperre gelesen
    /// (LFH-922, design.md D4). Der Einsatz-Strom sendet sie nach dem Replay als `id:` ohne
    /// Daten; so schickt auch ein Tab, der noch kein Ereignis empfangen hat, beim Neuverbinden
    /// eine `Last-Event-ID`. Ein Kanal ohne Nachricht hat `erste_id - 1`: das ergibt in
    /// [`bestimme_replay`] „nichts verpasst", nicht `Luecke`.
    pub fn abonniere_mit_position(
        &self,
        einsatz_id: i64,
        seit: Option<String>,
    ) -> (Replay, broadcast::Receiver<LiveNachricht>, String) {
        let mut kanaele = self.kanaele.write().expect("LiveHub-Lock");
        let Kanaele { map, hoechste_id } = &mut *kanaele;
        let kanal = map
            .entry(einsatz_id)
            .or_insert_with(|| Kanal::neu(hoechste_id.saturating_add(1)));
        kanal.leer_seit = None;
        let replay = match seit {
            None => Replay::Keine,
            Some(roh) => bestimme_replay(
                &kanal.ring,
                kanal.erste_id,
                kanal.naechste_id,
                self.epoch,
                &roh,
            ),
        };
        let rx = kanal.sender.subscribe();
        let position = format!("{}-{}", self.epoch, kanal.naechste_id.saturating_sub(1));
        (replay, rx, position)
    }

    /// Räumt Kanäle ab, die seit mindestens [`REPLAY_KARENZ`] keinen Empfänger haben (LFH-918).
    ///
    /// Ein Kanal ohne Empfänger, dessen Leere noch nicht vermerkt ist (letzter Empfänger fiel
    /// ohne folgendes Publish weg), bekommt `jetzt` als Beginn seiner Karenz. Kanäle mit
    /// Empfänger bleiben unberührt. `jetzt` ist Parameter, damit Tests die Uhr führen.
    pub fn raeume_verwaiste(&self, jetzt: Instant) {
        let mut kanaele = self.kanaele.write().expect("LiveHub-Lock");
        kanaele.map.retain(|_, kanal| {
            // Jeder neue Empfänger kommt über `abonniere_mit_replay`, das `leer_seit` löscht.
            if kanal.sender.receiver_count() > 0 {
                return true;
            }
            let seit = *kanal.leer_seit.get_or_insert(jetzt);
            jetzt.saturating_duration_since(seit) < REPLAY_KARENZ
        });
    }

    /// Startet den periodischen Sweep über verwaiste Kanäle (nur im Server-Lauf, wie
    /// `erinnerung::scheduler::starte_scheduler`).
    pub fn starte_kanal_sweep(&self) {
        let hub = self.clone();
        tokio::spawn(async move {
            let mut ticker = tokio::time::interval(KANAL_SWEEP_TAKT);
            loop {
                ticker.tick().await;
                hub.raeume_verwaiste(Instant::now());
            }
        });
    }

    /// Meldet einen geänderten ETB-Eintrag an alle Abonnenten — **ID-only**
    /// (F01/LFH-227). Der Wrapper ist der einzige `etb`-Emitter im Code; ihn auf IDs
    /// umzustellen entfernt die ETB-Volltexte (inhalt/von/an/erfasser_name) an ~12
    /// Aufrufstellen auf einen Schlag aus dem Broadcast. Clients refetchen über den
    /// `etb`-GET, der die Modul-Berechtigung ohnehin prüft.
    pub fn publiziere(&self, einsatz_id: i64, etb_id: i64) {
        crate::etb::nachlauf::verteilt(etb_id);
        self.publiziere_event(
            einsatz_id,
            LiveEvent::Etb,
            format!(r#"{{"einsatz_id":{einsatz_id},"etb_id":{etb_id}}}"#),
        );
    }

    /// Modul-Ereignis mit der üblichen ID-only-Payload `{"einsatz_id": …, <schluessel>: id}`.
    pub fn publiziere_objekt(&self, einsatz_id: i64, event: LiveEvent, schluessel: &str, id: i64) {
        self.publiziere_objekt_mit(einsatz_id, event, schluessel, id, &[]);
    }

    /// Wie [`Self::publiziere_objekt`], dazu Kennzeichen, die dem Client einen gezielten
    /// Abgleich erlauben (LFH-931): `nur_inhalt` (Entwurfs-PATCH ohne Kopfänderung),
    /// `anhang` (Datei an einem Schaden). Nur Wahrheitswerte, nie Inhalte.
    pub fn publiziere_objekt_mit(
        &self,
        einsatz_id: i64,
        event: LiveEvent,
        schluessel: &str,
        id: i64,
        kennzeichen: &[&str],
    ) {
        let mut data = serde_json::Map::new();
        data.insert("einsatz_id".into(), einsatz_id.into());
        data.insert(schluessel.into(), id.into());
        for k in kennzeichen {
            data.insert((*k).into(), true.into());
        }
        self.publiziere_event(
            einsatz_id,
            event,
            serde_json::Value::Object(data).to_string(),
        );
    }

    /// Helfer-Ereignis der Leitung (Helfer-App): Nutzlast `{"einsatz_id": …, "helfer_id": …}`.
    pub fn publiziere_helfer(&self, einsatz_id: i64, kopplung_id: i64) {
        self.publiziere_objekt(einsatz_id, LiveEvent::Helfer, "helfer_id", kopplung_id);
    }

    /// Der Stand eines Helfer-Alarms hat sich geändert (Auslösen, übergeben, gesehen, zugestellt,
    /// Antwort, Ende; LLH-2567): `helfer` mit `{"einsatz_id": …, "helfer_alarm_id": …}`, damit
    /// die Leitung ihre Alarmübersicht neu lädt.
    pub fn publiziere_helfer_alarm(&self, einsatz_id: i64, alarm_id: i64) {
        self.publiziere_objekt(einsatz_id, LiveEvent::Helfer, "helfer_alarm_id", alarm_id);
    }

    /// Wie [`Self::publiziere_helfer`] nach einer gespeicherten Position, höchstens einmal je
    /// [`HELFER_DROSSEL`] und Kopplung: die Leitung sieht „letzte Position“, ohne dass jede
    /// Sendung ihre Übersicht neu lädt. Die Lagekarte bekommt jede Position über ihr eigenes
    /// Ereignis.
    pub fn publiziere_helfer_position(&self, einsatz_id: i64, kopplung_id: i64) {
        let jetzt = Instant::now();
        {
            let mut drossel = self
                .helfer_drossel
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            if drossel
                .get(&kopplung_id)
                .is_some_and(|t| jetzt.duration_since(*t) < HELFER_DROSSEL)
            {
                return;
            }
            drossel.retain(|_, t| jetzt.duration_since(*t) < HELFER_DROSSEL);
            drossel.insert(kopplung_id, jetzt);
        }
        self.publiziere_helfer(einsatz_id, kopplung_id);
    }

    /// Entscheidet für einen neuen Meldungsvorschlag am Einsatz, ob jetzt, als Nachlauf oder gar
    /// nicht gesendet wird, und vermerkt die Entscheidung. Räumt Einsätze ohne geplanten Nachlauf
    /// auf, deren Fenster vorbei ist.
    pub fn vorschlag_buendel(
        &self,
        einsatz_id: i64,
        jetzt: tokio::time::Instant,
    ) -> BuendelSchritt {
        let mut buendel = self
            .vorschlag_buendel
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        buendel.retain(|_, b| {
            b.nachlauf_geplant || jetzt.saturating_duration_since(b.zuletzt) < VORSCHLAG_BUENDEL
        });
        match buendel.get_mut(&einsatz_id) {
            None => {
                buendel.insert(
                    einsatz_id,
                    BuendelStand {
                        zuletzt: jetzt,
                        nachlauf_geplant: false,
                    },
                );
                BuendelSchritt::Sofort
            }
            Some(b) if b.nachlauf_geplant => BuendelSchritt::Nichts,
            Some(b) => {
                let vergangen = jetzt.saturating_duration_since(b.zuletzt);
                if vergangen >= VORSCHLAG_BUENDEL {
                    b.zuletzt = jetzt;
                    BuendelSchritt::Sofort
                } else {
                    b.nachlauf_geplant = true;
                    BuendelSchritt::Nachlauf(VORSCHLAG_BUENDEL - vergangen)
                }
            }
        }
    }

    /// Ein neuer Meldungsvorschlag eines Fremdsystems (LLH-2180): `meldung_vorschlag`, gebündelt
    /// je Einsatz auf eins sofort und höchstens eins am Ende von [`VORSCHLAG_BUENDEL`]. Der
    /// Nachlauf trägt den letzten Stand; ohne Tokio-Laufzeit wird sofort gesendet.
    pub fn publiziere_meldung_vorschlag(&self, einsatz_id: i64) {
        match self.vorschlag_buendel(einsatz_id, tokio::time::Instant::now()) {
            BuendelSchritt::Sofort => {
                self.publiziere_einsatz(einsatz_id, LiveEvent::MeldungVorschlag)
            }
            BuendelSchritt::Nichts => {}
            BuendelSchritt::Nachlauf(warten) => {
                let Ok(laufzeit) = tokio::runtime::Handle::try_current() else {
                    self.nachlauf_senden(einsatz_id);
                    return;
                };
                let hub = self.clone();
                laufzeit.spawn(async move {
                    tokio::time::sleep(warten).await;
                    hub.nachlauf_senden(einsatz_id);
                });
            }
        }
    }

    /// Sendet den geplanten Nachlauf und beginnt damit ein neues Fenster.
    fn nachlauf_senden(&self, einsatz_id: i64) {
        {
            let mut buendel = self
                .vorschlag_buendel
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            buendel.insert(
                einsatz_id,
                BuendelStand {
                    zuletzt: tokio::time::Instant::now(),
                    nachlauf_geplant: false,
                },
            );
        }
        self.publiziere_einsatz(einsatz_id, LiveEvent::MeldungVorschlag);
    }

    /// Wie [`Self::publiziere_helfer`] nach einer Änderung, die der Helfer selbst auslöst (Ziel,
    /// Pause; LLH-2193, GER-09): höchstens eine Meldung je [`HELFER_MELDUNG_DROSSEL`] und
    /// Kopplung. Die erste geht sofort hinaus; was danach im Fenster kommt, fasst EIN Nachzügler am
    /// Fensterende zusammen. Anders als bei der Position ([`Self::publiziere_helfer_position`])
    /// geht so kein letzter Stand verloren: die Leitung lädt ihre Übersicht nach dem Nachzügler.
    /// Braucht eine Tokio-Laufzeit (der Nachzügler ist ein eigener Task).
    pub fn publiziere_helfer_selbst(&self, einsatz_id: i64, kopplung_id: i64) {
        let jetzt = tokio::time::Instant::now();
        let nachzuegler_bis = {
            let mut fenster = self
                .helfer_fenster
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            fenster.retain(|_, f| {
                f.nachzuegler || jetzt.duration_since(f.seit) < HELFER_MELDUNG_DROSSEL
            });
            match fenster.get_mut(&kopplung_id) {
                None => {
                    fenster.insert(
                        kopplung_id,
                        HelferFenster {
                            seit: jetzt,
                            nachzuegler: false,
                        },
                    );
                    None
                }
                Some(f) if f.nachzuegler => return,
                Some(f) => {
                    f.nachzuegler = true;
                    Some(f.seit + HELFER_MELDUNG_DROSSEL)
                }
            }
        };
        let Some(bis) = nachzuegler_bis else {
            self.publiziere_helfer(einsatz_id, kopplung_id);
            return;
        };
        let hub = self.clone();
        tokio::spawn(async move {
            tokio::time::sleep_until(bis).await;
            hub.helfer_fenster
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .insert(
                    kopplung_id,
                    HelferFenster {
                        seit: tokio::time::Instant::now(),
                        nachzuegler: false,
                    },
                );
            hub.publiziere_helfer(einsatz_id, kopplung_id);
        });
    }

    /// Modul-Ereignis ohne Objekt-Kennung: Payload `{"einsatz_id": …}` (Listen-Refresh).
    pub fn publiziere_einsatz(&self, einsatz_id: i64, event: LiveEvent) {
        self.publiziere_event(
            einsatz_id,
            event,
            serde_json::json!({ "einsatz_id": einsatz_id }).to_string(),
        );
    }

    /// Sendet ein getaggtes Event an alle Abonnenten eines Einsatzes.
    ///
    /// Vergibt die monotone Id, pflegt den Replay-Ring und sendet — alles unter EINEM
    /// Write-Lock (dieselbe Lock wie `abonniere_mit_replay`, siehe dort). Existiert kein
    /// Kanal (nie abonniert oder vom Sweep abgeräumt), geht die Nachricht verloren — neue
    /// Abonnenten erhalten nur nachfolgende Einträge. Sie verbraucht trotzdem eine Nummer,
    /// damit ein später angelegter Kanal hinter ihr beginnt und ein Client mit älterer Id
    /// `Luecke` sieht statt „nichts verpasst".
    ///
    /// Hat der Kanal keinen Empfänger mehr, bleiben Ring und Zähler stehen (LFH-918): ein
    /// Client, der innerhalb der [`REPLAY_KARENZ`] zurückkommt, bekommt gerade diese Nachricht
    /// nachgeliefert. Abgebaut wird nur im Sweep ([`Self::raeume_verwaiste`]).
    pub fn publiziere_event(&self, einsatz_id: i64, event: LiveEvent, data: String) {
        self.publiziere_nachricht(einsatz_id, event, data, None);
    }

    /// Wie [`Self::publiziere_event`], aber nur für die Verbindungen der Empfänger, je mit ihrer
    /// eigenen Nutzlast, live und im Replay (LLH-1207, design.md D2). EINE Nachricht im Ring,
    /// gleich wie viele Empfänger; die Liste reist intern mit, nie auf dem Draht.
    pub fn publiziere_an(&self, einsatz_id: i64, event: LiveEvent, zustellungen: Vec<Zustellung>) {
        if zustellungen.is_empty() {
            return;
        }
        self.publiziere_nachricht(einsatz_id, event, String::new(), Some(zustellungen.into()));
    }

    fn publiziere_nachricht(
        &self,
        einsatz_id: i64,
        event: LiveEvent,
        data: String,
        empfaenger: Option<Arc<[Zustellung]>>,
    ) {
        let mut kanaele = self.kanaele.write().expect("LiveHub-Lock");
        let Kanaele { map, hoechste_id } = &mut *kanaele;
        let Some(kanal) = map.get_mut(&einsatz_id) else {
            *hoechste_id = hoechste_id.saturating_add(1); // kein Kanal → verwerfen
            return;
        };
        let n = kanal.naechste_id;
        kanal.naechste_id += 1;
        *hoechste_id = (*hoechste_id).max(n);
        let nachricht = LiveNachricht {
            id: format!("{}-{n}", self.epoch),
            event,
            data,
            empfaenger,
        };
        if kanal.ring.len() >= REPLAY_KAPAZITAET {
            kanal.ring.pop_front();
        }
        kanal.ring.push_back(nachricht.clone());
        // send() liefert Err, wenn kein Empfänger mehr lauscht: die Karenz beginnt.
        if kanal.sender.send(nachricht).is_ok() {
            kanal.leer_seit = None;
        } else {
            kanal.leer_seit.get_or_insert_with(Instant::now);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Extrahiert die Epoch aus einer Nachrichten-Id (für deterministische Replay-Tests).
    fn epoch_von(id: &str) -> u64 {
        parse_id(id).unwrap().0
    }

    #[tokio::test]
    async fn abonnent_empfaengt_publizierte_nachricht() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere(1, 7);
        assert_eq!(
            rx.recv().await.unwrap().data,
            r#"{"einsatz_id":1,"etb_id":7}"#
        );
    }

    #[tokio::test]
    async fn nachricht_geht_nur_an_passenden_einsatz() {
        let hub = LiveHub::new();
        let mut rx1 = hub.abonniere(1);
        let mut rx2 = hub.abonniere(2);
        hub.publiziere(1, 7);

        assert!(rx1.recv().await.unwrap().data.contains(r#""etb_id":7"#));
        assert!(rx2.try_recv().is_err());
    }

    #[tokio::test]
    async fn publiziere_ohne_abonnenten_ist_harmlos() {
        let hub = LiveHub::new();
        hub.publiziere(99, 1); // darf nicht panicken
    }

    fn hat_kanal(hub: &LiveHub, einsatz_id: i64) -> bool {
        hub.kanaele.read().unwrap().map.contains_key(&einsatz_id)
    }

    /// Seit LFH-918 baut ein Publish ohne Empfänger den Kanal nicht mehr ab: Ring und Zähler
    /// bleiben für den Reconnect stehen, abgeräumt wird erst nach der Karenz im Sweep.
    #[tokio::test]
    async fn kanal_ohne_empfaenger_bleibt_bis_zur_karenz() {
        let hub = LiveHub::new();
        let rx = hub.abonniere(1);
        drop(rx); // letzter Empfänger weg
        hub.publiziere(1, 1);
        assert!(
            hat_kanal(&hub, 1),
            "Publish ohne Empfänger darf nicht abbauen"
        );
        hub.raeume_verwaiste(Instant::now());
        assert!(hat_kanal(&hub, 1), "vor Ablauf der Karenz bleibt der Kanal");
        hub.raeume_verwaiste(Instant::now() + REPLAY_KARENZ);
        assert!(!hat_kanal(&hub, 1), "nach der Karenz räumt der Sweep ab");
    }

    #[tokio::test]
    async fn mehrere_abonnenten_erhalten_dieselbe_nachricht() {
        let hub = LiveHub::new();
        let mut a = hub.abonniere(1);
        let mut b = hub.abonniere(1);
        hub.publiziere(1, 7);
        let erwartet = r#"{"einsatz_id":1,"etb_id":7}"#;
        assert_eq!(a.recv().await.unwrap().data, erwartet);
        assert_eq!(b.recv().await.unwrap().data, erwartet);
    }

    #[tokio::test]
    async fn publiziere_event_traegt_event_typ() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere_event(
            1,
            LiveEvent::Person,
            r#"{"einsatz_id":1,"person_id":5}"#.into(),
        );
        let n = rx.recv().await.unwrap();
        assert_eq!(n.event, LiveEvent::Person);
        assert_eq!(n.data, r#"{"einsatz_id":1,"person_id":5}"#);
    }

    #[tokio::test]
    async fn publiziere_wrapt_als_etb_event() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere(1, 42);
        let n = rx.recv().await.unwrap();
        assert_eq!(n.event, LiveEvent::Etb);
        // ID-only (F01/LFH-227): KEIN Volltext mehr im Broadcast.
        assert_eq!(n.data, r#"{"einsatz_id":1,"etb_id":42}"#);
    }

    // --- F01/LFH-227: Modul-Gate-Registry ---

    /// Helfer-App: `helfer` erreicht nur Verbindungen der Einsatzleitung, auch mit allen Modulen;
    /// ohne Kennzeichen (`fuer`, etwa im Replay ohne Verbindung) niemanden.
    #[test]
    fn helfer_geht_nur_an_die_leitung() {
        let n = LiveNachricht {
            id: "1".into(),
            event: LiveEvent::Helfer,
            data: r#"{"einsatz_id":1,"helfer_id":3}"#.into(),
            empfaenger: None,
        };
        let alle: HashSet<&'static str> =
            crate::einsatz::modul::MODUL_KEYS.iter().copied().collect();
        assert!(n
            .clone()
            .fuer_verbindung(7, &alle, ConnectionKind::Person)
            .is_none());
        assert!(n.clone().fuer(7, &alle).is_none());
        let an_leitung = n
            .fuer_verbindung(7, &HashSet::new(), ConnectionKind::Leitung)
            .expect("Leitung bekommt das Ereignis");
        assert_eq!(an_leitung.data, r#"{"einsatz_id":1,"helfer_id":3}"#);
    }

    /// LLH-2193 (GER-05): eine Helfer-Verbindung bekommt aus dem Ring nur `lagged`, auch die
    /// Ereignisse ohne Modul nicht, die jede andere Verbindung erreichen.
    #[test]
    fn helfer_verbindung_bekommt_nur_lagged() {
        let nachricht = |event| LiveNachricht {
            id: "1".into(),
            event,
            data: r#"{"einsatz_id":1}"#.into(),
            empfaenger: None,
        };
        let keine = HashSet::new();
        for event in [LiveEvent::Einsatz, LiveEvent::Mitglieder, LiveEvent::Helfer] {
            assert!(
                nachricht(event)
                    .fuer_verbindung(7, &keine, ConnectionKind::Helfer)
                    .is_none(),
                "{event:?}"
            );
        }
        assert!(nachricht(LiveEvent::Einsatz)
            .fuer_verbindung(7, &keine, ConnectionKind::Geraet)
            .is_some());
        assert!(nachricht(LiveEvent::Lagged)
            .fuer_verbindung(7, &keine, ConnectionKind::Helfer)
            .is_some());
    }

    /// LLH-2193 (GER-05): der Filter der Helfer-Verbindung ist eine Erlaubnisliste. Auch mit
    /// allen Modulen und jedem Ereignis, das später dazukommt (etwa `meldung_vorschlag`,
    /// LLH-2180), erreicht sie aus dem Ring nichts außer `lagged`.
    #[test]
    fn helfer_verbindung_bekommt_kein_anderes_ereignis_auch_mit_allen_modulen() {
        let alle: HashSet<&'static str> =
            crate::einsatz::modul::MODUL_KEYS.iter().copied().collect();
        for event in LiveEvent::ALLE {
            let n = LiveNachricht {
                id: "1".into(),
                event,
                data: r#"{"einsatz_id":1}"#.into(),
                empfaenger: None,
            };
            let an_helfer = n.fuer_verbindung(7, &alle, ConnectionKind::Helfer);
            assert_eq!(an_helfer.is_some(), event == LiveEvent::Lagged, "{event:?}");
        }
    }

    #[test]
    fn erster_vorschlag_sendet_sofort_weitere_planen_genau_einen_nachlauf() {
        let hub = LiveHub::new();
        let t0 = tokio::time::Instant::now();
        assert_eq!(hub.vorschlag_buendel(1, t0), BuendelSchritt::Sofort);
        assert_eq!(
            hub.vorschlag_buendel(1, t0 + Duration::from_secs(2)),
            BuendelSchritt::Nachlauf(Duration::from_secs(3))
        );
        assert_eq!(
            hub.vorschlag_buendel(1, t0 + Duration::from_secs(3)),
            BuendelSchritt::Nichts
        );
        // Ein anderer Einsatz hat sein eigenes Fenster.
        assert_eq!(
            hub.vorschlag_buendel(2, t0 + Duration::from_secs(3)),
            BuendelSchritt::Sofort
        );
    }

    #[test]
    fn nach_dem_fenster_sendet_ein_vorschlag_wieder_sofort() {
        let hub = LiveHub::new();
        let t0 = tokio::time::Instant::now();
        assert_eq!(hub.vorschlag_buendel(1, t0), BuendelSchritt::Sofort);
        assert_eq!(
            hub.vorschlag_buendel(1, t0 + VORSCHLAG_BUENDEL),
            BuendelSchritt::Sofort
        );
    }

    #[tokio::test(start_paused = true)]
    async fn gebuendelte_vorschlaege_verlieren_den_letzten_stand_nicht() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere_meldung_vorschlag(1);
        hub.publiziere_meldung_vorschlag(1);
        hub.publiziere_meldung_vorschlag(1);
        let erst = rx.try_recv().unwrap();
        assert_eq!(erst.event, LiveEvent::MeldungVorschlag);
        assert!(rx.try_recv().is_err(), "im Fenster kein zweites sofort");
        tokio::time::sleep(VORSCHLAG_BUENDEL + Duration::from_millis(10)).await;
        let nach = rx.try_recv().unwrap();
        assert_eq!(nach.event, LiveEvent::MeldungVorschlag);
        assert_eq!(nach.data, r#"{"einsatz_id":1}"#);
        assert!(rx.try_recv().is_err(), "genau ein Nachlauf");
        // Der Nachlauf öffnet ein neues Fenster: der nächste wird wieder gebündelt.
        hub.publiziere_meldung_vorschlag(1);
        assert!(rx.try_recv().is_err());
        tokio::time::sleep(VORSCHLAG_BUENDEL + Duration::from_millis(10)).await;
        assert!(rx.try_recv().is_ok());
    }

    #[test]
    fn helfer_position_ist_gedrosselt() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere_helfer_position(1, 5);
        hub.publiziere_helfer_position(1, 5);
        hub.publiziere_helfer_position(1, 6);
        hub.publiziere_helfer(1, 5);
        let mut daten = Vec::new();
        while let Ok(n) = rx.try_recv() {
            assert_eq!(n.event, LiveEvent::Helfer);
            daten.push(n.data);
        }
        assert_eq!(
            daten,
            vec![
                r#"{"einsatz_id":1,"helfer_id":5}"#,
                r#"{"einsatz_id":1,"helfer_id":6}"#,
                r#"{"einsatz_id":1,"helfer_id":5}"#,
            ]
        );
    }

    /// LLH-2193 (GER-09): 100 Änderungen aus Helferhand über eine Minute ergeben eine Meldung
    /// sofort und je Fenster einen Nachzügler, nicht 100. Nach einer Pause geht die nächste
    /// wieder sofort hinaus.
    #[tokio::test(start_paused = true)]
    async fn helfer_meldung_ist_gedrosselt_mit_nachzuegler() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        let mut zaehle = move || {
            let mut n = 0;
            while let Ok(m) = rx.try_recv() {
                assert_eq!(m.event, LiveEvent::Helfer);
                n += 1;
            }
            n
        };
        hub.publiziere_helfer_selbst(1, 5);
        assert_eq!(zaehle(), 1, "die erste sofort");
        for _ in 0..99 {
            tokio::time::sleep(Duration::from_millis(600)).await;
            hub.publiziere_helfer_selbst(1, 5);
        }
        tokio::time::sleep(HELFER_MELDUNG_DROSSEL).await;
        let n = 1 + zaehle();
        assert_eq!(n, 13, "eine sofort, ein Nachzügler je 5 s");

        // Eine andere Kopplung hat ihr eigenes Fenster; nach der Ruhe wieder sofort.
        hub.publiziere_helfer_selbst(1, 6);
        tokio::time::sleep(HELFER_MELDUNG_DROSSEL * 2).await;
        hub.publiziere_helfer_selbst(1, 5);
        assert_eq!(zaehle(), 2);
    }

    /// LLH-1743 D7: der Lagemonitor bekommt `sofortmeldung` ohne Inhalt, aber kein anderes
    /// Meldungsereignis; ohne den Schalter bleibt das Modul-Gate allein maßgeblich.
    #[test]
    fn lagemonitor_bekommt_sofortmeldung_als_signal_ohne_inhalt() {
        let nachricht = |event| LiveNachricht {
            id: "1".into(),
            event,
            data: r#"{"meldung_id":3}"#.into(),
            empfaenger: None,
        };
        let monitor: HashSet<&'static str> = HashSet::from(["lagekarte", "unfallhilfsstellen"]);

        let n = nachricht(LiveEvent::Sofortmeldung)
            .fuer_verbindung(7, &monitor, ConnectionKind::Lagemonitor)
            .expect("Signal an den Monitor");
        assert_eq!(n.data, "{}");
        assert!(nachricht(LiveEvent::Meldung)
            .fuer_verbindung(7, &monitor, ConnectionKind::Lagemonitor)
            .is_none());
        // Ohne Lagemonitor: kein Modul Meldungen, kein Ereignis.
        assert!(nachricht(LiveEvent::Sofortmeldung)
            .fuer_verbindung(7, &monitor, ConnectionKind::Person)
            .is_none());
        // Mit dem Modul bleibt die Nutzlast für Personen unverändert.
        let leser: HashSet<&'static str> = HashSet::from(["meldungen"]);
        let n = nachricht(LiveEvent::Sofortmeldung)
            .fuer_verbindung(7, &leser, ConnectionKind::Person)
            .unwrap();
        assert_eq!(n.data, r#"{"meldung_id":3}"#);
    }

    /// Guard: jeder Gate-Key muss ein echter Modul-Key sein. Ein Tippfehler hier wäre
    /// sonst ein stiller fail-closed (das Event erreichte niemanden mehr) — der
    /// `match` selbst kann das nicht fangen, weil er nur Vollständigkeit erzwingt.
    #[test]
    fn gate_keys_sind_echte_modul_keys() {
        use crate::einsatz::modul::MODUL_KEYS;
        for ev in LiveEvent::ALLE {
            for key in ev.modul_keys() {
                assert!(
                    MODUL_KEYS.contains(key),
                    "{}: Gate-Key {key:?} steht nicht in MODUL_KEYS",
                    ev.as_str()
                );
            }
        }
    }

    /// Ungegatet sind genau das Kontroll-Event `lagged`, der Einsatzkopf `einsatz` (LFH-555), die
    /// Mitgliederliste `mitglieder` (i6k6mzed), die Benachrichtigung (LLH-1207) und die
    /// Sprechgruppe (LLH-2413, Nutzlast nur Kennungen). Die ersten drei
    /// gehören keinem Modul und erreichen jeden, der die Tür des Stroms passiert; die Benachrichtigung ist enger als jedes Modul,
    /// weil sie nur an ihre Empfänger geht ([`LiveEvent::braucht_empfaenger`], unten gepinnt).
    /// Rutschte ein Fach-Event versehentlich auf `&[]`, liefe es an JEDEM Modul-Gate vorbei —
    /// die Lücke, die F01 schließt.
    #[test]
    fn ungegatet_sind_nur_lagged_einsatz_mitglieder_benachrichtigung_und_sprechgruppe() {
        let mut ungegatet: Vec<&str> = LiveEvent::ALLE
            .iter()
            .filter(|ev| ev.modul_keys().is_empty())
            .map(|ev| ev.as_str())
            .collect();
        ungegatet.sort_unstable();
        assert_eq!(
            ungegatet,
            vec![
                "benachrichtigung",
                "einsatz",
                "helfer",
                "helfer_alarm",
                "helfer_alarm_ende",
                "helfer_auftrag",
                "lagged",
                "mitglieder",
                "praesenz",
                "sprechgruppe"
            ]
        );
        let nur_leitung: Vec<&str> = LiveEvent::ALLE
            .iter()
            .filter(|ev| ev.nur_leitung())
            .map(|ev| ev.as_str())
            .collect();
        assert_eq!(
            nur_leitung,
            vec!["helfer"],
            "ein ungegatetes Fach-Event braucht ein anderes Gate"
        );
        let mit_empfaengern: Vec<&str> = LiveEvent::ALLE
            .iter()
            .filter(|ev| ev.braucht_empfaenger())
            .map(|ev| ev.as_str())
            .collect();
        // `helfer_auftrag` (ADR-0111) läuft am Ring vorbei; die Empfängerpflicht hält es dort
        // fail-closed.
        assert_eq!(
            mit_empfaengern,
            vec![
                "benachrichtigung",
                "helfer_auftrag",
                "helfer_alarm",
                "helfer_alarm_ende"
            ],
            "ein ungegatetes Fach-Event braucht eine Empfängerliste"
        );
    }

    fn zustellung(benutzer_id: i64, data: &str) -> Zustellung {
        Zustellung {
            benutzer_id,
            data: data.into(),
        }
    }

    fn benachrichtigung_an(empfaenger: Option<Vec<Zustellung>>) -> LiveNachricht {
        LiveNachricht {
            id: "1-1".into(),
            event: LiveEvent::Benachrichtigung,
            data: String::new(),
            empfaenger: empfaenger.map(Into::into),
        }
    }

    /// LLH-1207, design.md D2: die Benachrichtigung erreicht nur ihre Empfänger, je mit ihrer
    /// eigenen Nutzlast, auch ohne jedes Modulrecht; ein fremder Nutzer mit allen Modulen bekommt
    /// nichts.
    #[test]
    fn benachrichtigung_erreicht_jeden_empfaenger_mit_seiner_nutzlast() {
        let alle: HashSet<&'static str> = crate::einsatz::modul::MODUL_KEYS.into_iter().collect();
        let n = benachrichtigung_an(Some(vec![zustellung(7, "a"), zustellung(8, "b")]));
        let fuer_7 = n.clone().fuer(7, &HashSet::new()).expect("Empfänger 7");
        assert_eq!(fuer_7.data, "a");
        assert!(
            fuer_7.empfaenger.is_none(),
            "die Liste verlässt den Hub nicht"
        );
        assert_eq!(n.clone().fuer(8, &HashSet::new()).unwrap().data, "b");
        assert!(n.fuer(9, &alle).is_none());
    }

    /// Ohne Empfängerliste geht eine Benachrichtigung an niemanden (fail-closed); ein gewöhnliches
    /// Event ohne Liste bleibt beim Modul-Gate und behält seine Nutzlast.
    #[test]
    fn benachrichtigung_ohne_empfaenger_erreicht_niemanden() {
        let alle: HashSet<&'static str> = crate::einsatz::modul::MODUL_KEYS.into_iter().collect();
        assert!(benachrichtigung_an(None).fuer(7, &alle).is_none());
        let etb = LiveNachricht {
            id: "1-2".into(),
            event: LiveEvent::Etb,
            data: "{}".into(),
            empfaenger: None,
        };
        assert_eq!(
            etb.clone().fuer(7, &HashSet::from(["etb"])).unwrap().data,
            "{}"
        );
        assert!(etb.fuer(7, &HashSet::new()).is_none());
    }

    /// Ein Aufruf mit zwei Empfängern ist EINE Nachricht: der Ring wächst um eins, und die
    /// Empfängerliste reist mit in den Replay.
    #[tokio::test]
    async fn publiziere_an_belegt_einen_ringplatz_fuer_alle_empfaenger() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere_event(1, LiveEvent::Etb, "vorher".into());
        let n1 = rx.recv().await.unwrap();
        hub.publiziere_an(
            1,
            LiveEvent::Benachrichtigung,
            vec![zustellung(7, "a"), zustellung(8, "b")],
        );
        let live = rx.recv().await.unwrap();
        assert_eq!(live.empfaenger.as_deref().map(<[_]>::len), Some(2));
        assert!(rx.try_recv().is_err(), "genau eine Nachricht");
        let Replay::Events(v) = hub.abonniere_mit_replay(1, Some(n1.id)).0 else {
            panic!("die Benachrichtigung muss als Replay-Event kommen");
        };
        assert_eq!(v.len(), 1);
        assert_eq!(v[0].clone().fuer(8, &HashSet::new()).unwrap().data, "b");
        hub.publiziere_an(1, LiveEvent::Benachrichtigung, Vec::new());
        assert!(rx.try_recv().is_err(), "ohne Empfänger keine Nachricht");
    }

    /// Pinnt die Gate-Menge JEDES Events (nicht nur „nicht leer"). Eine Verbreiterung ist
    /// die gefährliche Richtung — sie öffnet still einen Kanal für Nutzer, die das Modul
    /// nicht sehen dürfen, und bräche sonst keinen einzigen Test. Jede Änderung hier ist
    /// eine bewusste Entscheidung entlang der Füll-Regel in [`LiveEvent::modul_keys`]:
    /// ein zweiter Key nur, wenn der re-gegatete GET jenes Moduls dasselbe Objekt ohnehin
    /// zeigt (Begründung gehört an die Variante).
    #[test]
    fn gate_mengen_sind_gepinnt() {
        let erwartet: &[(LiveEvent, &[&str])] = &[
            (LiveEvent::Uhs, &["unfallhilfsstellen"]),
            (LiveEvent::Schaden, &["schaeden"]),
            (LiveEvent::Fahrzeug, &["fahrzeuge"]),
            (LiveEvent::Material, &["material"]),
            (LiveEvent::Tier, &["tiere"]),
            (LiveEvent::LageZone, &["lagekarte", "gefahrenzonen"]),
            (LiveEvent::FreiesZeichen, &["lagekarte"]),
            (LiveEvent::Gefahr, &["gefahrenzonen"]),
            // Empfängerliste der Verpflegung (LLH-1055, design.md D4).
            (
                LiveEvent::Einheit,
                &["einheiten", "lagekarte", "verpflegung"],
            ),
            (
                LiveEvent::Abschnitt,
                &["einsatzabschnitte", "lagekarte", "verpflegung"],
            ),
            (LiveEvent::Person, &["personen"]),
            (LiveEvent::Personal, &["personal", "lagekarte"]),
            (LiveEvent::Lagebericht, &["lageberichte"]),
            (LiveEvent::Chat, &["chat"]),
            (LiveEvent::Erinnerung, &["erinnerungen"]),
            (LiveEvent::Auftrag, &["auftraege"]),
            (LiveEvent::Nachforderung, &["nachforderungen"]),
            (LiveEvent::Meldung, &["meldungen", "lagemeldungen"]),
            (LiveEvent::MeldungVorschlag, &["meldungen"]),
            (LiveEvent::Bereitstellungsraum, &["bereitstellungsraeume"]),
            (LiveEvent::KarteBild, &["lagekarte"]),
            (LiveEvent::KarteFremdebene, &["lagekarte"]),
            (LiveEvent::Etb, &["etb"]),
            (LiveEvent::Befehl, &["auftraege"]),
            // Versandliste je Quelle (LLH-2093, Begründung an der Variante).
            (
                LiveEvent::Ausgang,
                &["lageberichte", "auftraege", "nachforderungen"],
            ),
            (LiveEvent::Lagebesprechung, &["lagebesprechung"]),
            (LiveEvent::Fernmeldewesen, &["fernmeldewesen"]),
            (LiveEvent::Dokument, &["dokumente"]),
            (LiveEvent::DokumentEingang, &["dokumente"]),
            (LiveEvent::Abloesung, &["abloesung"]),
            // Empfängerliste der Verpflegung (LLH-1295, design.md D4).
            (LiveEvent::Betreuung, &["betreuung", "verpflegung"]),
            (LiveEvent::Evakuierung, &["evakuierung"]),
            (LiveEvent::Verpflegung, &["verpflegung"]),
            (LiveEvent::Infotelefon, &["infotelefon"]),
            (LiveEvent::KartenAnsicht, &["lagekarte"]),
            (LiveEvent::LageSnapshot, &["lagekarte"]),
            (LiveEvent::Sofortmeldung, &["meldungen"]),
            (LiveEvent::Einsatz, &[]),
            // Tür des Stroms wie `einsatz` (i6k6mzed, Begründung an der Variante).
            (LiveEvent::Mitglieder, &[]),
            // Empfängerfilter statt Modul-Gate (LLH-1207, Begründung an der Variante).
            (LiveEvent::Benachrichtigung, &[]),
            // Gate je Eintrag über das Bezugsereignis (LLH-1946, Begründung an der Variante).
            (LiveEvent::Praesenz, &[]),
            // Gate ist die Einsatzleitung (Helfer-App, Begründung an der Variante).
            (LiveEvent::Helfer, &[]),
            // Nur im Strom der eigenen Helfer-Kopplung (ADR-0111, Begründung an der Variante).
            (LiveEvent::HelferAuftrag, &[]),
            // Nur im Strom des eigenen Helfergeräts (ADR-0176, Begründung an der Variante).
            (LiveEvent::HelferAlarm, &[]),
            (LiveEvent::HelferAlarmEnde, &[]),
            // Liste der Sprechgruppen gehört keinem Modul (LLH-2413, Begründung an der Variante).
            (LiveEvent::Sprechgruppe, &[]),
            (LiveEvent::Lagged, &[]),
        ];
        for (ev, keys) in erwartet {
            assert_eq!(
                ev.modul_keys(),
                *keys,
                "Gate-Menge von {} geändert — Füll-Regel prüfen und hier bewusst nachziehen",
                ev.as_str()
            );
        }
        assert_eq!(
            erwartet.len(),
            LiveEvent::ALLE.len(),
            "Tabelle deckt nicht alle LiveEvent-Varianten"
        );
    }

    #[test]
    fn sichtbar_fuer_prueft_schnittmenge() {
        let nur_etb: HashSet<&'static str> = HashSet::from(["etb"]);
        assert!(LiveEvent::Etb.sichtbar_fuer(&nur_etb));
        assert!(!LiveEvent::Chat.sichtbar_fuer(&nur_etb));
        // Kontroll-Event passiert auch eine leere Erlaubnis-Menge.
        assert!(LiveEvent::Lagged.sichtbar_fuer(&HashSet::new()));
        // Einsatzkopf (LFH-555): erreicht auch ein Mitglied ohne jede Modulfreigabe.
        assert!(LiveEvent::Einsatz.sichtbar_fuer(&HashSet::new()));
        // Mitgliederliste (i6k6mzed): ebenso.
        assert!(LiveEvent::Mitglieder.sichtbar_fuer(&HashSet::new()));
        // Dual gegatetes Event: EIN passendes Modul genügt.
        let nur_lage: HashSet<&'static str> = HashSet::from(["lagemeldungen"]);
        assert!(LiveEvent::Meldung.sichtbar_fuer(&nur_lage));
    }

    /// `person` (betroffene Personen) und `personal` (disponierte Einsatzkräfte) sind
    /// seit F01/LFH-227 getrennte Tags mit getrennten Gates — vorher trug EIN Tag beide
    /// ID-Räume, womit ein `personal`-Leser die IDs betroffener Personen mitbekam.
    #[test]
    fn person_und_personal_sind_getrennt_gegatet() {
        assert_eq!(LiveEvent::Person.modul_keys(), &["personen"]);
        assert_eq!(LiveEvent::Personal.modul_keys(), &["personal", "lagekarte"]);
        let nur_personal: HashSet<&'static str> = HashSet::from(["personal"]);
        assert!(!LiveEvent::Person.sichtbar_fuer(&nur_personal));
        assert!(LiveEvent::Personal.sichtbar_fuer(&nur_personal));
    }

    // --- F14/LFH-263: monotone Ids + Replay ---

    #[tokio::test]
    async fn ids_sind_pro_einsatz_monoton_und_unabhaengig() {
        let hub = LiveHub::new();
        let mut a = hub.abonniere(1);
        let mut b = hub.abonniere(2);
        hub.publiziere_event(1, LiveEvent::Etb, "a1".into());
        hub.publiziere_event(1, LiveEvent::Etb, "a2".into());
        hub.publiziere_event(2, LiveEvent::Etb, "b1".into());

        let a1 = a.recv().await.unwrap();
        let a2 = a.recv().await.unwrap();
        let b1 = b.recv().await.unwrap();
        assert_eq!(parse_id(&a1.id).unwrap().1, 1);
        assert_eq!(parse_id(&a2.id).unwrap().1, 2);
        assert_eq!(
            parse_id(&b1.id).unwrap().1,
            1,
            "Einsatz 2 zählt unabhängig ab 1"
        );
    }

    /// Die Position eines Abonnements (LFH-922, design.md D4) ist die zuletzt vergebene
    /// Nummer des Kanals: ein Neuverbinden damit liefert genau das, was danach kam.
    #[tokio::test]
    async fn position_ist_die_zuletzt_vergebene_nummer() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere_event(1, LiveEvent::Etb, "eins".into());
        hub.publiziere_event(1, LiveEvent::Etb, "zwei".into());
        rx.recv().await.unwrap();
        let n2 = rx.recv().await.unwrap();

        let (_, _rx2, position) = hub.abonniere_mit_position(1, None);
        assert_eq!(position, n2.id);
        let Replay::Events(nichts) = hub.abonniere_mit_replay(1, Some(position.clone())).0 else {
            panic!("die Position ist bedienbar");
        };
        assert!(nichts.is_empty());

        hub.publiziere_event(1, LiveEvent::Etb, "drei".into());
        let Replay::Events(verpasst) = hub.abonniere_mit_replay(1, Some(position)).0 else {
            panic!("die Position ist bedienbar");
        };
        assert_eq!(
            verpasst.iter().map(|m| m.data.as_str()).collect::<Vec<_>>(),
            ["drei"]
        );
    }

    /// Ein Kanal ohne Nachricht hat eine Position, die beim Neuverbinden „nichts verpasst"
    /// ergibt, nicht `Luecke`: frisch im Prozess und nach Sweep und Neuanlage (LFH-918).
    #[tokio::test]
    async fn position_eines_leeren_kanals_ergibt_nichts_verpasst() {
        let hub = LiveHub::new();
        let (_, rx, position) = hub.abonniere_mit_position(1, None);
        assert!(
            matches!(hub.abonniere_mit_replay(1, Some(position)).0, Replay::Events(v) if v.is_empty()),
            "frischer Kanal"
        );

        hub.publiziere_event(1, LiveEvent::Etb, "eins".into());
        drop(rx);
        hub.raeume_verwaiste(Instant::now());
        hub.raeume_verwaiste(Instant::now() + REPLAY_KARENZ);
        assert!(!hat_kanal(&hub, 1));

        let (_, _rx, position) = hub.abonniere_mit_position(1, None);
        assert!(
            matches!(hub.abonniere_mit_replay(1, Some(position.clone())).0, Replay::Events(v) if v.is_empty()),
            "neu angelegter Kanal nach dem Sweep"
        );
        hub.publiziere_event(1, LiveEvent::Etb, "zwei".into());
        assert!(
            matches!(hub.abonniere_mit_replay(1, Some(position)).0, Replay::Events(v) if v.len() == 1),
            "was nach der Position kam, wird nachgeliefert"
        );
    }

    #[tokio::test]
    async fn abonniere_mit_replay_ohne_seit_ist_keine() {
        let hub = LiveHub::new();
        let (replay, _rx) = hub.abonniere_mit_replay(1, None);
        assert!(matches!(replay, Replay::Keine));
    }

    #[tokio::test]
    async fn replay_liefert_nur_verpasste_nachrichten() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere_event(1, LiveEvent::Etb, "eins".into());
        hub.publiziere_event(1, LiveEvent::Etb, "zwei".into());
        let n1 = rx.recv().await.unwrap(); // id …-1

        // Client hatte n1 gesehen und verbindet neu → nur "zwei" (id …-2) ist verpasst.
        let (replay, _rx2) = hub.abonniere_mit_replay(1, Some(n1.id.clone()));
        match replay {
            Replay::Events(v) => {
                assert_eq!(v.len(), 1);
                assert_eq!(v[0].data, "zwei");
            }
            _ => panic!("erwartete Events, keine Luecke/Keine"),
        }
    }

    #[tokio::test]
    async fn replay_auf_aktuellem_stand_ist_leer() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere_event(1, LiveEvent::Etb, "eins".into());
        let n1 = rx.recv().await.unwrap();
        let (replay, _rx2) = hub.abonniere_mit_replay(1, Some(n1.id.clone()));
        assert!(matches!(replay, Replay::Events(v) if v.is_empty()));
    }

    #[tokio::test]
    async fn replay_bei_ring_overflow_ist_luecke() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        // Erste Nachricht merken, dann den Ring (REPLAY_KAPAZITAET) sicher überlaufen lassen.
        hub.publiziere_event(1, LiveEvent::Etb, "erste".into());
        let n1 = rx.recv().await.unwrap();
        for i in 0..(REPLAY_KAPAZITAET as i32 + 5) {
            hub.publiziere_event(1, LiveEvent::Etb, format!("f{i}"));
        }
        // n1 ist längst aus dem Ring evictet → Luecke.
        let (replay, _rx2) = hub.abonniere_mit_replay(1, Some(n1.id.clone()));
        assert!(matches!(replay, Replay::Luecke));
    }

    #[tokio::test]
    async fn replay_bei_fremder_epoch_ist_luecke() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere_event(1, LiveEvent::Etb, "eins".into());
        let n1 = rx.recv().await.unwrap();
        let fremde_epoch = epoch_von(&n1.id) + 1; // simuliert einen Serverneustart
        let (replay, _rx2) = hub.abonniere_mit_replay(1, Some(format!("{fremde_epoch}-1")));
        assert!(matches!(replay, Replay::Luecke));
    }

    #[tokio::test]
    async fn replay_bei_unparsbarer_last_event_id_ist_luecke() {
        // Der Last-Event-ID-Header ist client-kontrolliert und wird roh durchgereicht.
        let hub = LiveHub::new();
        let _rx = hub.abonniere(1);
        hub.publiziere_event(1, LiveEvent::Etb, "eins".into());
        for seit in ["kaputt", "1-abc", ""] {
            let (replay, _) = hub.abonniere_mit_replay(1, Some(seit.to_string()));
            assert!(
                matches!(replay, Replay::Luecke),
                "unparsbare Last-Event-ID {seit:?} muss Luecke (Voll-Resync) ergeben"
            );
        }
    }

    #[tokio::test]
    async fn replay_bei_u64_max_last_event_id_panickt_nicht() {
        // Adversariale Id: echte epoch (passiert den Epoch-Guard) + u64::MAX. Ohne
        // saturating_add wuerde n + 1 im Debug/Test-Build panicken.
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere_event(1, LiveEvent::Etb, "eins".into());
        let n1 = rx.recv().await.unwrap();
        let epoch = epoch_von(&n1.id);
        let (replay, _) = hub.abonniere_mit_replay(1, Some(format!("{epoch}-{}", u64::MAX)));
        // „aus der Zukunft" → nichts Neues, kein Panic.
        assert!(matches!(replay, Replay::Events(v) if v.is_empty()));
    }

    #[tokio::test]
    async fn replay_traegt_alarm_events_nach() {
        // F14-Kern: der Mittelfrist rechtfertigt sich über verpasste ALARME. Eine während der
        // Trennung gesendete sofortmeldung muss beim Reconnect nachgeliefert werden (der FE-Hook
        // feuert dann seinen Alarm-Listener genau einmal).
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere_event(1, LiveEvent::Etb, "vorher".into());
        let n1 = rx.recv().await.unwrap();
        hub.publiziere_event(1, LiveEvent::Sofortmeldung, r#"{"meldung_id":3}"#.into());

        let (replay, _rx2) = hub.abonniere_mit_replay(1, Some(n1.id.clone()));
        match replay {
            Replay::Events(v) => {
                assert_eq!(v.len(), 1);
                assert_eq!(v[0].event, LiveEvent::Sofortmeldung);
            }
            _ => panic!("verpasste sofortmeldung muss als Replay-Event kommen"),
        }
    }

    // --- LFH-918: Kanal überlebt den letzten Empfänger, Sweep nach Karenz ---

    #[tokio::test]
    async fn replay_nach_empfaenger_abbau_liefert_alarm_nach() {
        // Der einzige Empfänger reißt ab; im Offline-Fenster feuert der Scheduler eine
        // Erinnerung. Beim Reconnect mit der alten Last-Event-ID muss genau sie nachkommen.
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere_event(1, LiveEvent::Etb, "vorher".into());
        let n1 = rx.recv().await.unwrap();
        drop(rx);
        hub.publiziere_event(1, LiveEvent::Erinnerung, r#"{"erinnerung_id":4}"#.into());

        let (replay, _rx2) = hub.abonniere_mit_replay(1, Some(n1.id.clone()));
        match replay {
            Replay::Events(v) => {
                assert_eq!(v.len(), 1);
                assert_eq!(v[0].event, LiveEvent::Erinnerung);
                assert_eq!(v[0].data, r#"{"erinnerung_id":4}"#);
            }
            _ => panic!("die verpasste Erinnerung muss als Replay-Event kommen"),
        }
    }

    #[tokio::test]
    async fn verwaister_kanal_verschwindet_nach_karenz_ohne_publish() {
        // Ruhender Einsatz: der letzte Betrachter schließt, danach wird nichts mehr publiziert.
        let hub = LiveHub::new();
        drop(hub.abonniere(1));
        let t0 = Instant::now();
        hub.raeume_verwaiste(t0); // vermerkt die Leere
        hub.raeume_verwaiste(t0 + REPLAY_KARENZ - Duration::from_secs(1));
        assert!(hat_kanal(&hub, 1), "vor Ablauf der Karenz bleibt der Kanal");
        hub.raeume_verwaiste(t0 + REPLAY_KARENZ);
        assert!(!hat_kanal(&hub, 1), "nach der Karenz ist er weg");
    }

    #[tokio::test]
    async fn kanal_mit_empfaenger_bleibt_im_sweep() {
        let hub = LiveHub::new();
        let _rx = hub.abonniere(1);
        drop(hub.abonniere(2));
        let t0 = Instant::now();
        hub.raeume_verwaiste(t0);
        hub.raeume_verwaiste(t0 + REPLAY_KARENZ * 10);
        assert!(
            hat_kanal(&hub, 1),
            "ein Kanal mit Empfänger bleibt unberührt"
        );
        assert!(!hat_kanal(&hub, 2));
    }

    #[tokio::test]
    async fn neues_abonnement_beendet_die_karenz() {
        let hub = LiveHub::new();
        drop(hub.abonniere(1));
        let t0 = Instant::now();
        hub.raeume_verwaiste(t0);
        // Ein Client kommt zurück und geht wieder; seine Leere zählt neu ab dem nächsten Sweep.
        drop(hub.abonniere(1));
        hub.raeume_verwaiste(t0 + REPLAY_KARENZ);
        assert!(
            hat_kanal(&hub, 1),
            "die Karenz beginnt nach dem Abonnement neu"
        );
        hub.raeume_verwaiste(t0 + REPLAY_KARENZ * 2);
        assert!(!hat_kanal(&hub, 1));
    }

    /// Nach Sweep und Neuanlage liegt eine alte Id derselben Epoch vor `erste_id` des neuen
    /// Kanals: das ist eine Lücke, nie „nichts verpasst" — auch bei leerem Ring.
    #[tokio::test]
    async fn replay_nach_sweep_ist_luecke() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere_event(1, LiveEvent::Etb, "eins".into());
        let n1 = rx.recv().await.unwrap();
        hub.publiziere_event(1, LiveEvent::Etb, "zwei".into());
        drop(rx);
        hub.raeume_verwaiste(Instant::now());
        hub.raeume_verwaiste(Instant::now() + REPLAY_KARENZ);
        assert!(!hat_kanal(&hub, 1));

        let (replay, _rx2) = hub.abonniere_mit_replay(1, Some(n1.id.clone()));
        assert!(
            matches!(replay, Replay::Luecke),
            "alte Id nach Sweep muss Luecke sein"
        );
    }

    /// Auch wer das letzte Event vor dem Sweep gesehen hat, erfährt von einer Nachricht, die
    /// zwischen Sweep und Neuanlage ins Leere ging: sie verbraucht eine Nummer.
    #[tokio::test]
    async fn verworfene_nachricht_nach_sweep_ergibt_luecke() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere_event(1, LiveEvent::Etb, "eins".into());
        let n1 = rx.recv().await.unwrap();
        drop(rx);
        hub.raeume_verwaiste(Instant::now());
        hub.raeume_verwaiste(Instant::now() + REPLAY_KARENZ);
        hub.publiziere_event(1, LiveEvent::Sofortmeldung, "{}".into()); // kein Kanal → verworfen

        let (replay, _rx2) = hub.abonniere_mit_replay(1, Some(n1.id.clone()));
        assert!(matches!(replay, Replay::Luecke));
    }

    /// Wer nach dem Sweep auf dem letzten Stand zurückkommt, ohne dass etwas verloren ging,
    /// bekommt keine Lücke gemeldet.
    #[tokio::test]
    async fn replay_nach_sweep_auf_aktuellem_stand_ist_leer() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere_event(1, LiveEvent::Etb, "eins".into());
        let n1 = rx.recv().await.unwrap();
        drop(rx);
        hub.raeume_verwaiste(Instant::now());
        hub.raeume_verwaiste(Instant::now() + REPLAY_KARENZ);

        let (replay, _rx2) = hub.abonniere_mit_replay(1, Some(n1.id.clone()));
        assert!(matches!(replay, Replay::Events(v) if v.is_empty()));
    }

    /// Ein anderer Einsatz mit kleineren Nummern darf den Neubeginn nicht nach vorn ziehen:
    /// sonst aliaste eine alte Id des abgeräumten Einsatzes auf eine neue Nummer.
    #[tokio::test]
    async fn neuanlage_beginnt_hinter_der_hoechsten_nummer_aller_einsaetze() {
        let hub = LiveHub::new();
        let mut a = hub.abonniere(1);
        let _b = hub.abonniere(2);
        for i in 0..10 {
            hub.publiziere_event(1, LiveEvent::Etb, format!("a{i}"));
        }
        let mut alte_ids = Vec::new();
        for _ in 0..10 {
            alte_ids.push(a.recv().await.unwrap().id);
        }
        hub.publiziere_event(2, LiveEvent::Etb, "b".into()); // Einsatz 2 steht erst bei 1
        drop(a);
        hub.raeume_verwaiste(Instant::now());
        hub.raeume_verwaiste(Instant::now() + REPLAY_KARENZ);
        assert!(!hat_kanal(&hub, 1));
        assert!(hat_kanal(&hub, 2));

        // Alte Id mitten aus dem abgeräumten Bereich: nie „nichts verpasst", nie ein Replay.
        let (replay, _rx) = hub.abonniere_mit_replay(1, Some(alte_ids[4].clone()));
        assert!(matches!(replay, Replay::Luecke));
        let (_, mut rx) = hub.abonniere_mit_replay(1, None);
        hub.publiziere_event(1, LiveEvent::Etb, "neu".into());
        let neu = rx.recv().await.unwrap();
        assert!(parse_id(&neu.id).unwrap().1 > parse_id(&alte_ids[9]).unwrap().1);
    }

    #[tokio::test]
    async fn ids_bleiben_ueber_den_sweep_monoton() {
        let hub = LiveHub::new();
        let mut rx = hub.abonniere(1);
        hub.publiziere_event(1, LiveEvent::Etb, "eins".into());
        hub.publiziere_event(1, LiveEvent::Etb, "zwei".into());
        let _ = rx.recv().await.unwrap();
        let n2 = rx.recv().await.unwrap();
        drop(rx);
        hub.raeume_verwaiste(Instant::now());
        hub.raeume_verwaiste(Instant::now() + REPLAY_KARENZ);

        let mut rx = hub.abonniere(1);
        hub.publiziere_event(1, LiveEvent::Etb, "drei".into());
        let n3 = rx.recv().await.unwrap();
        assert!(
            parse_id(&n3.id).unwrap().1 > parse_id(&n2.id).unwrap().1,
            "der neu angelegte Kanal vergibt keine Nummer ein zweites Mal"
        );
    }
}
