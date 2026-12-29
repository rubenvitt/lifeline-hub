//! Admin-Spur (LFH-1005): wer hat wann den Zugang verändert.
//!
//! `auth::audit` beantwortet „wer hat sich wann angemeldet“. Hier steht die zweite Hälfte: welcher
//! Admin ein Konto angelegt, deaktiviert, reaktiviert, in der Rolle geändert, ihm den Zweitfaktor
//! genommen oder einen Anmeldeweg geschaltet hat. Für ein Führungssystem im Behördenbetrieb ist
//! das dieselbe Frage.
//!
//! **Eigene Tabelle `admin_audit`, nicht `auth_audit`:** eine Admin-Aktion hat zwei Beteiligte
//! und manchmal gar kein Zielkonto (Anmeldeweg); in `auth_audit` hätten `benutzername` und
//! `provider` eine zweite Bedeutung bekommen, und der Spalten-CHECK hätte einen Rebuild der
//! lebenden Anmeldespur verlangt (Muster 0143).
//!
//! **Personenbezug:** Namen und IP sind personenbezogen, deshalb eine eigene Frist
//! ([`AUFBEWAHRUNG_TAGE`]), durchgesetzt von [`purge_abgelaufene`] im Purge-Scheduler.
//!
//! **Lesen:** `GET /api/access-log/access-changes` (System-Admin, LFH-1097,
//! [`liste`]); das Lesen selbst schreibt keinen Eintrag.

use crate::auth::spur::SpurFilter;
use crate::auth::spur_nachholen;
use crate::auth::{Benutzer, OrgRolle, SystemRolle};
use crate::wire_enum::wire_enum;
use serde::{Deserialize, Serialize};
use sqlx::{QueryBuilder, Sqlite, SqlitePool};
use std::net::IpAddr;
use utoipa::ToSchema;

/// Aufbewahrungsfrist der Admin-Spur in Tagen.
///
/// Länger als die 90 Tage der Anmeldespur: Admin-Aktionen sind selten, und eine missbräuchliche
/// Zugangsänderung fällt oft erst Monate später auf (Jahresprüfung, Personalwechsel). Die Menge
/// personenbezogener Angaben bleibt dabei klein.
pub const AUFBEWAHRUNG_TAGE: i64 = 365;

wire_enum! {
    /// Protokollierte Admin-Aktion. Die Wire-Werte stehen als CHECK in
    /// `migrations/0156_admin_audit.sql`, erweitert in `0170_admin_audit_sitzung_beendet.sql`,
    /// `0174_admin_audit_einmalpasswort.sql`, `0269_admin_audit_lesezugang.sql` und
    /// `0301_admin_audit_instanz.sql` (zuletzt neu gefasst in
    /// `0441_admin_audit_einsatzrolle_bestaetigt.sql`) — beide Seiten müssen zusammenpassen
    /// (Test `jede_aktion_passiert_den_db_check`). Zugleich Schema-Anker der Union in
    /// [`ZugangsaenderungAnzeige`] (LFH-120).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum AdminAktion {
        BenutzerAngelegt => "benutzer_angelegt",
        BenutzerDeaktiviert => "benutzer_deaktiviert",
        BenutzerReaktiviert => "benutzer_reaktiviert",
        /// System- oder Org-Rolle geändert; die Angaben nennen alt → neu.
        RolleGeaendert => "rolle_geaendert",
        ZweitfaktorZurueckgesetzt => "zweitfaktor_zurueckgesetzt",
        AnmeldewegAktiviert => "anmeldeweg_aktiviert",
        AnmeldewegDeaktiviert => "anmeldeweg_deaktiviert",
        /// Eine Sitzung des Zielkontos beendet (LFH-1092), ein Eintrag je Sitzung; die Angaben
        /// nennen Gerät und Anmeldezeit.
        SitzungBeendet => "sitzung_beendet",
        /// Einmalpasswort vergeben (LFH-1121): neues Passwort mit Änderungszwang, alle Sitzungen
        /// beendet. Ohne Detail; das Passwort steht nie in der Spur.
        EinmalpasswortVergeben => "einmalpasswort_vergeben",
        /// Lesezugang für eine externe Anzeige angelegt (LLH-1484). Seit LLH-1638 schreibt das
        /// kein Weg mehr (der Schlüsselweg `llh_lm_` ist entfernt); der Wert bleibt, damit alte
        /// Einträge lesbar sind.
        LesezugangAngelegt => "lesezugang_angelegt",
        /// Lesezugang für eine externe Anzeige widerrufen (LLH-1484); nur noch in alten
        /// Einträgen.
        LesezugangWiderrufen => "lesezugang_widerrufen",
        /// Kopplungscode für eine andere Instanz ausgestellt (LLH-1490). Der Code steht nie in
        /// der Spur.
        InstanzCodeAusgestellt => "instanz_code_ausgestellt",
        /// Eine andere Instanz hat einen Kopplungscode dieser Org eingelöst (ausstellende Seite;
        /// ausgelöst vom Gegenüber, ohne handelnde Person).
        InstanzCodeEingeloest => "instanz_code_eingeloest",
        /// Die Gegenstelle einer Direktkopplung zeigt ein neues TLS-Zertifikat, das sie signiert
        /// beglaubigt hat (LLH-1497; meldende Seite, ohne handelnde Person).
        InstanzZertifikatGewechselt => "instanz_zertifikat_gewechselt",
        /// Die Gegenstelle einer Direktkopplung wurde im LAN unter neuer Adresse gefunden und hat
        /// dort signiert geantwortet (LLH-1497; meldende Seite, ohne handelnde Person).
        InstanzAdresseGeaendert => "instanz_adresse_geaendert",
        /// Diese Instanz hat sich mit dem Code einer anderen gekoppelt (einlösende Seite).
        InstanzGekoppelt => "instanz_gekoppelt",
        /// Die Org-Zuordnung einer Kopplung hier widerrufen.
        InstanzKopplungWiderrufen => "instanz_kopplung_widerrufen",
        /// Das Gegenüber hat die Kopplung widerrufen und es signiert mitgeteilt.
        InstanzKopplungVomGegenueberWiderrufen => "instanz_kopplung_vom_gegenueber_widerrufen",
        /// Unterschriftsschlüssel registriert (LLH-1490).
        UnterschriftRegistriert => "unterschrift_registriert",
        /// Neuen Unterschriftsschlüssel gegengezeichnet.
        UnterschriftGegengezeichnet => "unterschrift_gegengezeichnet",
        /// Unterschriftsschlüssel widerrufen, von Hand oder mit dem Konto.
        UnterschriftWiderrufen => "unterschrift_widerrufen",
        /// Ein vom Gegenüber gelieferter Unterschriftsschlüssel wurde verworfen (ohne gültige
        /// Gegenzeichnung eines bekannten Schlüssels).
        UnterschriftAbgelehnt => "unterschrift_abgelehnt",
        /// Ein Admin hat einen vom Gegenüber gelieferten Unterschriftsschlüssel bestätigt
        /// (LLH-1605).
        UnterschriftBestaetigt => "unterschrift_bestaetigt",
        /// Ein Admin hat einen vom Gegenüber gelieferten Unterschriftsschlüssel zurückgewiesen.
        UnterschriftZurueckgewiesen => "unterschrift_zurueckgewiesen",
        /// Notübernahme der Führung eines Einsatzes (LLH-1491): an der erklärenden Seite und an
        /// der meldenden Seite beim Bestätigen.
        FuehrungNotuebernahme => "fuehrung_notuebernahme",
        /// Eine ungültige Übernahme der Führung wurde verworfen (LLH-1491).
        FuehrungVerworfen => "fuehrung_verworfen",
        /// Die meldende Seite hat einer Notübernahme widersprochen (LLH-1491).
        FuehrungWiderspruch => "fuehrung_widerspruch",
        /// LLH-1493: „ELW verloren“ — Kopplung widerrufen, Geheimnisse der dorthin verteilten
        /// Konten ungültig (Migration 0307).
        InstanzElwVerloren => "instanz_elw_verloren",
        ArchivSchluesselEingetragen => "archiv_schluessel_eingetragen",
        ArchivSchluesselGeprueft => "archiv_schluessel_geprueft",
        ArchivSchluesselEntfernt => "archiv_schluessel_entfernt",
        ArchivHeruntergeladen => "archiv_heruntergeladen",
        /// Ein Archivblock wurde per Befehl eingespielt (LLH-1494, D10); ohne handelnde Person.
        ArchivEingespielt => "archiv_eingespielt",
        /// Ein Löschersuchen für Personen in allen Blöcken eines Archivs vollzogen, per Befehl
        /// mit dem Archiv-Schlüssel (LLH-1712); ohne handelnde Person, ohne Namen.
        ArchivPersonGeschwaerzt => "archiv_person_geschwaerzt",
        /// Im Archiv eines Einsatzes per Befehl nach einer Person gesucht (LLH-1712); ohne
        /// handelnde Person, ohne Suchtext.
        ArchivDurchsucht => "archiv_durchsucht",
        /// Alle Blöcke eines Archivs an die aktuellen Archiv-Schlüssel der Org neu verschlüsselt,
        /// per Befehl mit einem bisherigen Schlüssel (LLH-2638, ADR-0190); ohne handelnde Person.
        ArchivUmgeschluesselt => "archiv_umgeschluesselt",
        /// Aus einem Einsatzvorschlag wurde ein Einsatz angelegt (LLH-1192, Migration
        /// `*_einsatzvorschlag.sql`). Ziel ist der Vorschlag mit Quelle, nie der Meldungstext.
        EinsatzvorschlagAngenommen => "einsatzvorschlag_angenommen",
        /// Ein Einsatzvorschlag wurde mit einem laufenden Einsatz verknüpft.
        EinsatzvorschlagVerknuepft => "einsatzvorschlag_verknuepft",
        /// Ein Einsatzvorschlag wurde verworfen.
        EinsatzvorschlagVerworfen => "einsatzvorschlag_verworfen",
        /// Die Freigabe des Aufgabenträgers an einem Einwurf-Zugang vermerkt (LLH-1192, G2).
        EinwurfZugangFreigabeVermerkt => "einwurf_zugang_freigabe_vermerkt",
        /// Die Freigabe an einem Einwurf-Zugang entfernt: er legt nur noch ab.
        EinwurfZugangFreigabeEntfernt => "einwurf_zugang_freigabe_entfernt",
        /// Das Profil eines Einwurf-Zugangs geändert (Normalform, BOSWatch, Fireboard, FE2).
        EinwurfZugangProfilGeaendert => "einwurf_zugang_profil_geaendert",
        /// Probealarm an einem Einwurf-Zugang ausgelöst.
        EinwurfZugangProbealarm => "einwurf_zugang_probealarm",
        /// Maschinenzugang für ein Fremdsystem angelegt (LLH-1652, Migration
        /// `*_admin_audit_maschinenzugang.sql`). Der Code steht nie in der Spur.
        MaschinenzugangAngelegt => "maschinenzugang_angelegt",
        /// Neuer Einmal-Code für einen bestehenden Zugang (Schlüsselwechsel).
        MaschinenzugangCodeAusgestellt => "maschinenzugang_code_ausgestellt",
        /// Ein Fremdsystem hat einen Code eingelöst und seinen Schlüssel gebunden (ausgelöst
        /// vom Fremdsystem, ohne handelnde Person).
        MaschinenzugangSchluesselGebunden => "maschinenzugang_schluessel_gebunden",
        /// Name, Scopes oder „gültig bis“ eines Zugangs geändert.
        MaschinenzugangGeaendert => "maschinenzugang_geaendert",
        /// Maschinenzugang widerrufen.
        MaschinenzugangWiderrufen => "maschinenzugang_widerrufen",
        /// Einwurf-Zugang für einen Absender ohne Signatur angelegt (LLH-1654, Migration
        /// `*_admin_audit_einwurf_zugang.sql`). Der Schlüssel steht nie in der Spur.
        EinwurfZugangAngelegt => "einwurf_zugang_angelegt",
        /// Neuer Schlüssel für einen bestehenden Einwurf-Zugang; der alte gilt nicht mehr.
        EinwurfZugangSchluesselGewechselt => "einwurf_zugang_schluessel_gewechselt",
        /// Einwurf-Zugang widerrufen.
        EinwurfZugangWiderrufen => "einwurf_zugang_widerrufen",
        /// Webhook an einem Maschinenzugang eingerichtet (LLH-1656, Migration
        /// `*_admin_audit_webhook.sql`). Die Angaben nennen den Host des Ziels, nie den Pfad.
        MaschinenzugangWebhookAngelegt => "maschinenzugang_webhook_angelegt",
        /// Ziel oder Ereignisarten eines Webhooks geändert.
        MaschinenzugangWebhookGeaendert => "maschinenzugang_webhook_geaendert",
        /// Webhook entfernt.
        MaschinenzugangWebhookEntfernt => "maschinenzugang_webhook_entfernt",
        /// Ein angehaltener Webhook wurde wieder aufgenommen.
        MaschinenzugangWebhookWiederAufgenommen => "maschinenzugang_webhook_wieder_aufgenommen",
        /// Ziel im privaten Netz für einen Webhook bewusst erlaubt (LAN-Ausnahme).
        MaschinenzugangWebhookLanErlaubt => "maschinenzugang_webhook_lan_erlaubt",
        /// LAN-Ausnahme eines Webhooks zurückgenommen.
        MaschinenzugangWebhookLanEntzogen => "maschinenzugang_webhook_lan_entzogen",
        /// Fingerabdruck des Zielzertifikats an einem Webhook hinterlegt oder gewechselt
        /// (LLH-1872, Migration 0367); Angaben `fingerabdruck`, beim Wechsel
        /// `fingerabdruck_vorher`.
        MaschinenzugangWebhookPinGesetzt => "maschinenzugang_webhook_pin_gesetzt",
        /// Fingerabdruck eines Webhooks entfernt; Angabe `fingerabdruck_vorher`.
        MaschinenzugangWebhookPinEntfernt => "maschinenzugang_webhook_pin_entfernt",
        /// Zertifikat eines Ziels für einen Webhook abgerufen (nur gelesen); Angaben `host` und,
        /// falls erhalten, `fingerabdruck`.
        MaschinenzugangWebhookZertifikatAbgerufen => "maschinenzugang_webhook_zertifikat_abgerufen",
        /// Adapter angelegt (LLH-2017, Migration 0361).
        AdapterAngelegt => "adapter_angelegt",
        /// Name, Einstellungen oder Intervall eines Adapters geändert.
        AdapterGeaendert => "adapter_geaendert",
        /// Adapter samt Geheimnissen gelöscht.
        AdapterGeloescht => "adapter_geloescht",
        /// Ein Geheimnis eines Adapters gesetzt oder ersetzt; nie der Wert.
        AdapterGeheimnisGesetzt => "adapter_geheimnis_gesetzt",
        /// Ein Geheimnis eines Adapters entfernt.
        AdapterGeheimnisEntfernt => "adapter_geheimnis_entfernt",
        /// Ziel im privaten Netz für einen Adapter bewusst erlaubt (LAN-Ausnahme).
        AdapterLanErlaubt => "adapter_lan_erlaubt",
        /// LAN-Ausnahme eines Adapters zurückgenommen.
        AdapterLanEntzogen => "adapter_lan_entzogen",
        /// Adapter von einem Admin angehalten.
        AdapterAngehalten => "adapter_angehalten",
        /// Angehaltener Adapter fortgesetzt.
        AdapterFortgesetzt => "adapter_fortgesetzt",
        /// Die Freigabe des Aufgabenträgers an einem Adapter vermerkt, der Alarme abruft
        /// (LLH-1193, G2; Migration `*_alarm_adapter.sql`).
        AdapterFreigabeVermerkt => "adapter_freigabe_vermerkt",
        /// Die Freigabe an einem Adapter entfernt: er legt Alarme nur noch ab.
        AdapterFreigabeEntfernt => "adapter_freigabe_entfernt",
        /// An einem Adapter eine Webhook-Adresse erzeugt, die seinen Abruf anstößt (LLH-2669,
        /// Migration `*_adapter_ausloeser.sql`); auch eine neue, die die alte ablöst.
        AdapterWebhookErzeugt => "adapter_webhook_erzeugt",
        /// Die Webhook-Adresse eines Adapters entfernt: er ruft nur noch im Intervall ab.
        AdapterWebhookEntfernt => "adapter_webhook_entfernt",
        /// Fremdebenen der Lagekarte dürfen Ziele im eigenen Netz abrufen (LLH-2099, Migration
        /// 0374); org-weiter Schalter, Ziel `fremdebenen_lan`.
        FremdebenenLanErlaubt => "fremdebenen_lan_erlaubt",
        /// Diese Erlaubnis zurückgenommen.
        FremdebenenLanEntzogen => "fremdebenen_lan_entzogen",
        /// Org-Schalter „Ortung im Einsatz“ (Helfer-App) eingeschaltet (LLH-2120, Migration
        /// 0386); Ziel `ortung`. Das Einschalten bestätigt Einwilligung bzw.
        /// Betriebsvereinbarung.
        OrtungEingeschaltet => "ortung_eingeschaltet",
        /// „Ortung im Einsatz“ ausgeschaltet.
        OrtungAusgeschaltet => "ortung_ausgeschaltet",
        /// „Auch Personen orten“ eingeschaltet; Ziel `ortung_personen`.
        OrtungPersonenEingeschaltet => "ortung_personen_eingeschaltet",
        /// „Auch Personen orten“ ausgeschaltet, von Hand oder mit „Ortung im Einsatz“.
        OrtungPersonenAusgeschaltet => "ortung_personen_ausgeschaltet",
        /// Aufbewahrungs-Dauer der Org geändert (LLH-2140, Migration 0392); Ziel
        /// `aufbewahrung_frist`, die Angaben nennen `tage_vorher` → `tage` (fehlt = keine Frist).
        AufbewahrungFristGeaendert => "aufbewahrung_frist_geaendert",
        /// Skelett-Frist der Org geändert; Ziel `skelett_frist`. Eine kürzere Frist löscht im
        /// nächsten Purge-Lauf unumkehrbar, die Spur zeigt, wer sie gesetzt hat.
        SkelettFristGeaendert => "skelett_frist_geaendert",
        /// Nachbereitung der Org geändert; Ziel `nachbereitung_frist`.
        NachbereitungFristGeaendert => "nachbereitung_frist_geaendert",
        /// Sicherung der ganzen Datenbank über `GET /api/backup` abgerufen (LLH-2187). Ziel ist
        /// der Dateiname; die Endung `.sqlite.age` zeigt, dass die Sicherung verschlüsselt war.
        SicherungHeruntergeladen => "sicherung_heruntergeladen",
        /// Der System-Admin der Einsatz-Org hat einem Einsatz ohne aktive Einsatzleitung eine
        /// bestimmt (LLH-2198, Migration 0403). Ziel ist das bestimmte Konto, ohne Angaben; den
        /// Einsatz nennt sein ETB-Systemeintrag.
        EinsatzleitungBestimmt => "einsatzleitung_bestimmt",
        /// Ein Admin hat einen oder alle Passkeys eines Kontos entfernt oder mit „Alle
        /// entfernen“ nur Sitzungen beendet (LLH-2174); die Angaben nennen die Zahl der
        /// entfernten Passkeys (`passkeys_entfernt`, fehlt bei keinem) und der beendeten
        /// Sitzungen (`sitzungen_beendet`).
        PasskeysEntfernt => "passkeys_entfernt",
        /// Org-QR für Helfergeräte angelegt oder ersetzt (LLH-2391, Migration 0416); Ziel
        /// „Org-QR“. Der Code steht nie in der Spur.
        HelfergeraetEinladungAngelegt => "helfergeraet_einladung_angelegt",
        /// Org-QR für Helfergeräte widerrufen.
        HelfergeraetEinladungWiderrufen => "helfergeraet_einladung_widerrufen",
        /// Helfergerät freigeschaltet; Ziel ist der Gerätename.
        HelfergeraetFreigeschaltet => "helfergeraet_freigeschaltet",
        /// Antrag eines Helfergeräts abgelehnt (gelöscht).
        HelfergeraetAbgelehnt => "helfergeraet_abgelehnt",
        /// Helfergerät gesperrt.
        HelfergeraetGesperrt => "helfergeraet_gesperrt",
        /// Gesperrtes Helfergerät wieder freigeschaltet.
        HelfergeraetEntsperrt => "helfergeraet_entsperrt",
        /// Helfergerät entfernt.
        HelfergeraetEntfernt => "helfergeraet_entfernt",
        /// Helfergruppe angelegt (LLH-2566); Ziel ist die Kennung der Gruppe.
        HelfergruppeAngelegt => "helfergruppe_angelegt",
        /// Helfergruppe umbenannt.
        HelfergruppeUmbenannt => "helfergruppe_umbenannt",
        /// Helfergruppe gelöscht.
        HelfergruppeGeloescht => "helfergruppe_geloescht",
        /// Gruppen eines Helfergeräts gesetzt; Ziel ist das Gerät.
        HelfergeraetGruppenGesetzt => "helfergeraet_gruppen_gesetzt",
        /// Die Instanz hat per Befehl eine neue Kennung und ein neues Schlüsselpaar bekommen
        /// (LLH-2378, `instanz-identitaet-erneuern`, Migration 0459): eine Kopie der Datenbank
        /// läuft als eigene Instanz. Angaben: neuer Fingerabdruck und beendete Anmeldungen.
        InstanzIdentitaetErneuert => "instanz_identitaet_erneuert",
        /// Ein Admin am ELW hat ein gleichnamiges lokales Konto mit dem Konto vom Hub verknüpft
        /// (LLH-2489, ADR-0185, Migration 0475); Ziel ist das Konto, Angaben nennen die Org dort.
        KontoVerknuepft => "konto_verknuepft",
        /// Ein Admin am ELW hat ein lokales Konto umbenannt, damit das gleichnamige Konto vom Hub
        /// ankommt (LLH-2489); Angaben `name_vorher` und `name`, die Org dort.
        KontoUmbenannt => "konto_umbenannt",
        /// Eigene Einsatzrolle der Org angelegt (LLH-2282, Migration 0439); Ziel ist ihr Name.
        EinsatzrolleAngelegt => "einsatzrolle_angelegt",
        /// Name, Beschreibung oder Rechte einer eigenen Einsatzrolle geändert; Ziel ist der neue
        /// Name. Welche laufenden Einsätze sie nachgeführt hat, nennen deren ETB-Systemeinträge.
        EinsatzrolleGeaendert => "einsatzrolle_geaendert",
        /// Eigene Einsatzrolle gelöscht; Ziel ist ihr Name.
        EinsatzrolleGeloescht => "einsatzrolle_geloescht",
        /// Neue Rechte des Katalogs an einer eigenen Einsatzrolle bestätigt, ohne ihre Rechte zu
        /// ändern (LLH-2528, Migration 0440); Ziel ist ihr Name.
        EinsatzrolleBestaetigt => "einsatzrolle_bestaetigt",
    }
}

/// Worauf die Aktion zielt.
#[derive(Debug, Clone, Copy)]
pub enum Ziel<'a> {
    /// Ein Konto, mit seinem Benutzernamen (Login-Identität; umbenennen nur bei einem
    /// Namenskonflikt mit dem Hub, LLH-2489).
    Benutzer { id: i64, benutzername: &'a str },
    /// Ein Anmeldeweg, mit seiner id (`passwort`, `oidc`, …).
    Anmeldeweg(&'a str),
    /// Eine gekoppelte Instanz, mit ihrem Namen (LLH-1490).
    Instanz(&'a str),
    /// Ein Unterschriftsschlüssel, mit Inhaber und Bezeichnung (LLH-1490).
    Unterschrift(&'a str),
    /// Ein Archiv-Schlüssel der Org (Bezeichnung) oder ein Einsatz im Archiv (Nummer), LLH-1494.
    Archiv(&'a str),
    /// Ein Maschinenzugang für ein Fremdsystem, mit seinem Namen (LLH-1652).
    Maschinenzugang(&'a str),
    /// Ein Einwurf-Zugang für einen Absender ohne Signatur, mit seinem Namen (LLH-1654).
    EinwurfZugang(&'a str),
    /// Ein Adapter, mit seinem Namen (LLH-2017).
    Adapter(&'a str),
    /// Eine org-weite Einstellung, mit ihrem Schlüssel (LLH-2099).
    Org(&'a str),
    /// Eine Sicherung der Datenbank, mit ihrem Dateinamen (LLH-2187).
    Sicherung(&'a str),
    /// Ein Helfergerät mit seiner Kennung („Helfergerät #<id>“, nie dem Gerätenamen: der ist eine
    /// Eingabe der Person und die Spur unveränderlich), oder der Org-QR der Helfergeräte
    /// (LLH-2391).
    Helfergeraet(&'a str),
    /// Eine eigene Einsatzrolle der Org, mit ihrem Namen (LLH-2282).
    Einsatzrolle(&'a str),
    /// Ein Einsatzvorschlag, mit Kennung, Quelle und Einsatznummer (LLH-1192).
    Einsatzvorschlag(&'a str),
}

/// Was eine Zugangsänderung über Aktion und Ziel hinaus festhält (LFH-1152). Liegt als JSON in
/// `admin_audit.detail` und geht strukturiert an die Verwaltung, die Rollen und Zeit nach ihren
/// Konventionen beschriftet: Server und Frontend führen Rollennamen und Zeitformat so nur einmal.
/// Flach statt je Aktion getaggt; welche Felder stehen, ergibt sich aus der Aktion:
///
/// - `benutzer_angelegt`: `system_rolle`, `org_rolle`.
/// - `rolle_geaendert`: je geänderter Rolle `…_vorher` und die neue.
/// - `sitzung_beendet`: `geraet` (falls bekannt) und `angemeldet_at`.
/// - `instanz_*`: `instanz_kennung`, `fingerabdruck`, `fremde_org`, bei der meldenden Seite `adresse`;
///   `instanz_elw_verloren` zusätzlich `anzahl` (Konten mit ungültig gemachten Geheimnissen).
/// - `archiv_schluessel_*`: `fingerabdruck`; `archiv_heruntergeladen`: `fingerabdruck` (Schlüssel
///   des Blocks, durch Komma getrennt) und `block`.
/// - `archiv_eingespielt`: keine; Ziel ist der eingespielte Einsatz.
/// - `archiv_person_geschwaerzt`, `archiv_durchsucht`, `archiv_umgeschluesselt`: keine; Ziel ist
///   der archivierte Einsatz.
/// - `unterschrift_*`: `fingerabdruck`; `unterschrift_abgelehnt` zusätzlich `grund` und die
///   Gegenstelle.
/// - `maschinenzugang_*`: `zugang_id` und `scopes`; `_schluessel_gebunden` zusätzlich
///   `fingerabdruck` und beim Wechsel `fingerabdruck_vorher`; `_geaendert` zusätzlich
///   `scopes_vorher`, falls die Scopes wechselten.
/// - `einwurf_zugang_*`: `zugang_id` und `scopes` (genau ein Zweck). Nie der Schlüssel oder
///   sein Hash.
/// - `maschinenzugang_webhook_*` (LLH-1656): `zugang_id` und `host` des Ziels, nie der Pfad.
/// - `adapter_*` (LLH-2017): `adapter_id`, `adapter_art`, bei `_geheimnis_*` der `platz`, bei
///   einer URL in den Einstellungen ihr `host`. Nie ein Geheimnis, nie ein Pfad.
/// - `passkeys_entfernt` (LLH-2174): `passkeys_entfernt` und `sitzungen_beendet`.
/// - `*_frist_geaendert` (LLH-2140): `tage_vorher` und `tage`; ein fehlendes Feld heißt
///   „keine Frist“ (vorher keine gesetzt bzw. geleert).
/// - `benutzer_deaktiviert` (LLH-2247): `einsaetze`, falls das Konto dabei die letzte aktive
///   Einsatzleitung laufender Einsätze war (bestätigtes Deaktivieren); sonst keine Angaben.
/// - `einsatzleitung_bestimmt` (LLH-2283): `grund` und `einsaetze` (genau der Einsatz des
///   Notwegs); Ziel ist das bestimmte Konto.
/// - `instanz_identitaet_erneuert` (LLH-2378): `fingerabdruck` (der neue) und
///   `sitzungen_beendet`; Ziel ist „diese Instanz“.
/// - `helfergruppe_*` (LLH-2573): `name`; `helfergruppe_umbenannt` zusätzlich `name_vorher`.
///   Ziel bleibt „Helfergruppe #<id>“. Den Gruppennamen gibt die Verwaltung ein, keine Person.
/// - `konto_verknuepft` (LLH-2489): `instanz_kennung`, `fremde_org` und `sitzungen_beendet`;
///   `konto_umbenannt`: `name_vorher`, `name` (Benutzernamen) und die Gegenstelle.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct ZugangsAngaben {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub system_rolle_vorher: Option<SystemRolle>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub system_rolle: Option<SystemRolle>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub org_rolle_vorher: Option<OrgRolle>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub org_rolle: Option<OrgRolle>,
    /// Grobe Gerätebezeichnung der beendeten Sitzung.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub geraet: Option<String>,
    /// Anmeldezeit der beendeten Sitzung, UTC im SQLite-Format wie `zeitpunkt`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub angemeldet_at: Option<String>,
    /// Instanzkopplung (LLH-1490): Kennung der Gegenstelle.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instanz_kennung: Option<String>,
    /// Fingerabdruck der Gegenstelle oder des Unterschriftsschlüssels.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fingerabdruck: Option<String>,
    /// Adresse der Gegenstelle (nur auf der Seite, die sich meldet).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adresse: Option<String>,
    /// Org der Gegenstelle.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fremde_org: Option<String>,
    /// Warum ein Unterschriftsschlüssel verworfen wurde.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grund: Option<String>,
    /// „ELW verloren“ (LLH-1493): Zahl der Konten, deren Geheimnisse ungültig wurden.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anzahl: Option<i64>,
    /// Einmalpasswort für einen Admin unter Passkey-Pflicht (LLH-1493): Zahl der entfernten
    /// Anmelde-Passkeys; ebenso beim Notfallbefehl `admin-zugang-zuruecksetzen`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub passkeys_entfernt: Option<i64>,
    /// Passkey-Entfernung durch einen Admin (LLH-2174): Zahl der beendeten Sitzungen des Kontos.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sitzungen_beendet: Option<i64>,
    /// Archiv (LLH-1494): Nummer des heruntergeladenen Blocks.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub block: Option<i64>,
    /// Maschinenzugang (LLH-1652): seine Kennung.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub zugang_id: Option<String>,
    /// Maschinenzugang: Scopes (Wire-Werte) nach der Aktion.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scopes: Option<Vec<String>>,
    /// Maschinenzugang: Scopes vor einer Änderung.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scopes_vorher: Option<Vec<String>>,
    /// Maschinenzugang: Fingerabdruck des abgelösten Schlüssels beim Wechsel.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fingerabdruck_vorher: Option<String>,
    /// Webhook (LLH-1656): Host des Ziels. Nie die ganze URL, ihr Pfad kann ein Token tragen.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub host: Option<String>,
    /// Adapter (LLH-2017): seine Kennung.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adapter_id: Option<String>,
    /// Adapter: Code seiner Art.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adapter_art: Option<String>,
    /// Adapter: Platz des gesetzten oder entfernten Geheimnisses (nie der Wert).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub platz: Option<String>,
    /// Frist der Org (LLH-2140): Tage vor der Änderung; fehlt, wenn vorher keine Frist galt.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tage_vorher: Option<i64>,
    /// Frist der Org: Tage nach der Änderung; fehlt, wenn die Frist geleert wurde.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tage: Option<i64>,
    /// Deaktivieren (LLH-2247): Einsätze, die dabei ihre letzte aktive Einsatzleitung verloren,
    /// mit Bezeichnung im Stand dieses Moments.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub einsaetze: Option<Vec<crate::error::BetroffenerEinsatz>>,
    /// Helfergruppe (LLH-2573): ihr Name nach der Aktion, beim Löschen der letzte.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Helfergruppe: ihr Name vor dem Umbenennen.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name_vorher: Option<String>,
}

impl ZugangsAngaben {
    /// Liest gespeicherte Angaben; ein Text von vor LFH-1152 (oder sonst kein Objekt mit
    /// mindestens einem bekannten Feld) ist keine.
    fn aus_detail(detail: &str) -> Option<ZugangsAngaben> {
        serde_json::from_str::<ZugangsAngaben>(detail)
            .ok()
            .filter(|a| *a != ZugangsAngaben::default())
    }
}

/// Ein Eintrag der Admin-Spur.
#[derive(Debug, Clone)]
pub struct AdminEintrag<'a> {
    pub aktion: AdminAktion,
    pub akteur: &'a Benutzer,
    pub ziel: Ziel<'a>,
    pub angaben: Option<ZugangsAngaben>,
    pub peer_ip: Option<IpAddr>,
}

/// Schreibt einen Eintrag der Admin-Spur, dazu eine `tracing`-Zeile im Request-Span. Aufrufer
/// rufen das NACH dem Commit ihrer Aktion: eine abgewiesene Aktion hinterlässt nichts.
///
/// Der Eintrag gehört zur Org der handelnden Person (LLH-1151); ein Zielkonto liegt seit
/// LFH-1123 immer in derselben Org, und das Schalten eines Anmeldewegs zählt zur Org des Admins.
///
/// **Schlägt bewusst nie nach außen durch** (wie `audit::schreibe`): eine Kontosperre im Vorfall
/// darf nicht an einer klemmenden Audit-Tabelle scheitern. Scheitert das Schreiben, holt der
/// Server den Eintrag mit seinem Zeitpunkt nach (LLH-2629, [`crate::auth::spur_nachholen`]); was
/// trotzdem verloren geht, meldet er laut.
pub async fn schreibe(pool: &SqlitePool, eintrag: AdminEintrag<'_>) {
    let (ziel_benutzer_id, ziel) = ziel_teile(eintrag.ziel);
    let zeile = AdminZeile {
        aktion: eintrag.aktion,
        akteur_id: Some(eintrag.akteur.id),
        akteur_name: crate::auth::benutzername::fuer_protokoll(&eintrag.akteur.benutzername)
            .into_owned(),
        ziel_benutzer_id,
        ziel: crate::auth::benutzername::fuer_protokoll(ziel).into_owned(),
        detail: eintrag
            .angaben
            .as_ref()
            .map(|a| serde_json::to_string(a).expect("ZugangsAngaben sind serialisierbar")),
        peer_ip: eintrag.peer_ip.map(|ip| ip.to_string()),
        org_id: eintrag.akteur.org_id,
        zeitpunkt: crate::zeit::jetzt(),
    };

    tracing::info!(
        aktion = zeile.aktion.as_str(),
        akteur_id = eintrag.akteur.id,
        akteur = %zeile.akteur_name,
        ziel_benutzer_id = ?zeile.ziel_benutzer_id,
        ziel = %zeile.ziel,
        detail = ?zeile.detail,
        peer_ip = ?zeile.peer_ip,
        "Zugang durch Admin geändert"
    );

    spur_nachholen::schreiben(pool, spur_nachholen::Zeile::Admin(zeile)).await;
}

/// Ein Eintrag der Admin-Spur, fertig zum Einfügen (LLH-2629): Namen schon gekürzt, der Zeitpunkt
/// ist der der Aktion, auch wenn der Eintrag erst später nachgeholt wird.
#[derive(Debug, Clone)]
pub(crate) struct AdminZeile {
    pub aktion: AdminAktion,
    /// `None`: eine gekoppelte Instanz hat ausgelöst, `akteur_name` ist die Gegenstelle.
    pub akteur_id: Option<i64>,
    pub akteur_name: String,
    pub ziel_benutzer_id: Option<i64>,
    pub ziel: String,
    pub detail: Option<String>,
    pub peer_ip: Option<String>,
    pub org_id: i64,
    pub zeitpunkt: String,
}

impl AdminZeile {
    /// Ein Eintrag ohne handelnde Person dieser Instanz (LLH-1490).
    fn ohne_akteur(
        aktion: AdminAktion,
        org_id: i64,
        gegenstelle: &str,
        ziel: Ziel<'_>,
        angaben: Option<ZugangsAngaben>,
        peer_ip: Option<IpAddr>,
    ) -> AdminZeile {
        let (ziel_benutzer_id, ziel) = ziel_teile(ziel);
        AdminZeile {
            aktion,
            akteur_id: None,
            akteur_name: crate::auth::benutzername::fuer_protokoll(gegenstelle).into_owned(),
            ziel_benutzer_id,
            ziel: crate::auth::benutzername::fuer_protokoll(ziel).into_owned(),
            detail: angaben
                .as_ref()
                .map(|a| serde_json::to_string(a).expect("ZugangsAngaben sind serialisierbar")),
            peer_ip: peer_ip.map(|ip| ip.to_string()),
            org_id,
            zeitpunkt: crate::zeit::jetzt(),
        }
    }

    pub(crate) async fn einfuegen<'e>(
        &self,
        e: impl sqlx::SqliteExecutor<'e>,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "INSERT INTO admin_audit (zeitpunkt, aktion, akteur_id, akteur_name, ziel_benutzer_id, ziel, detail, peer_ip, org_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&self.zeitpunkt)
        .bind(self.aktion.as_str())
        .bind(self.akteur_id)
        .bind(&self.akteur_name)
        .bind(self.ziel_benutzer_id)
        .bind(&self.ziel)
        .bind(self.detail.as_deref())
        .bind(self.peer_ip.as_deref())
        .bind(self.org_id)
        .execute(e)
        .await?;
        Ok(())
    }
}

/// Ein Eintrag, den eine gekoppelte Instanz ausgelöst hat, nicht eine Person dieser Instanz
/// (LLH-1490, design.md D11): `akteur_id` NULL, als Name die Gegenstelle. Schlägt wie
/// [`schreibe`] nie nach außen durch.
pub async fn schreibe_ohne_akteur(
    pool: &SqlitePool,
    aktion: AdminAktion,
    org_id: i64,
    gegenstelle: &str,
    ziel: Ziel<'_>,
    angaben: Option<ZugangsAngaben>,
    peer_ip: Option<IpAddr>,
) {
    tracing::info!(
        aktion = aktion.as_str(),
        gegenstelle = %crate::auth::benutzername::fuer_protokoll(gegenstelle),
        ziel = %crate::auth::benutzername::fuer_protokoll(ziel_teile(ziel).1),
        detail = ?angaben.as_ref().and_then(|a| serde_json::to_string(a).ok()),
        "Zugang durch gekoppelte Instanz geändert"
    );
    let zeile = AdminZeile::ohne_akteur(aktion, org_id, gegenstelle, ziel, angaben, peer_ip);
    spur_nachholen::schreiben(pool, spur_nachholen::Zeile::Admin(zeile)).await;
}

/// Wie [`schreibe_ohne_akteur`], aber in der Transaktion `conn` und mit Fehler: für einen
/// Schreibweg, der ohne seinen Eintrag nicht gelten soll (Archiv einspielen, LLH-1494). Ohne
/// eigene Log-Zeile: die Transaktion kann wiederholt werden, der Aufrufer protokolliert nach dem
/// Commit.
pub async fn schreibe_ohne_akteur_tx(
    conn: &mut sqlx::SqliteConnection,
    aktion: AdminAktion,
    org_id: i64,
    gegenstelle: &str,
    ziel: Ziel<'_>,
) -> Result<(), sqlx::Error> {
    einfuegen_ohne_akteur(conn, aktion, org_id, gegenstelle, ziel, None, None).await
}

/// Wie [`schreibe_ohne_akteur_tx`], mit Angaben (LLH-2378: Kommando
/// `instanz-identitaet-erneuern`).
pub async fn schreibe_ohne_akteur_tx_mit_angaben(
    conn: &mut sqlx::SqliteConnection,
    aktion: AdminAktion,
    org_id: i64,
    gegenstelle: &str,
    ziel: Ziel<'_>,
    angaben: ZugangsAngaben,
) -> Result<(), sqlx::Error> {
    einfuegen_ohne_akteur(conn, aktion, org_id, gegenstelle, ziel, Some(angaben), None).await
}

/// Ein Eintrag mit handelnder Person in der Transaktion `conn` und mit Fehler: für einen
/// Schreibweg, der ohne seinen Eintrag nicht gelten soll (Archiv einspielen über die Verwaltung,
/// LLH-1711). Wie [`schreibe`] in der Org der Person, aber ohne eigene Log-Zeile: die Transaktion
/// kann wiederholt werden, der Aufrufer protokolliert nach dem Commit.
pub async fn schreibe_tx(
    conn: &mut sqlx::SqliteConnection,
    aktion: AdminAktion,
    akteur: &Benutzer,
    ziel: Ziel<'_>,
    peer_ip: Option<IpAddr>,
) -> Result<(), sqlx::Error> {
    let (ziel_benutzer_id, ziel) = ziel_teile(ziel);
    sqlx::query(
        "INSERT INTO admin_audit (aktion, akteur_id, akteur_name, ziel_benutzer_id, ziel, detail, peer_ip, org_id)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?)",
    )
    .bind(aktion.as_str())
    .bind(akteur.id)
    .bind(crate::auth::benutzername::fuer_protokoll(&akteur.benutzername))
    .bind(ziel_benutzer_id)
    .bind(crate::auth::benutzername::fuer_protokoll(ziel))
    .bind(peer_ip.map(|ip| ip.to_string()))
    .bind(akteur.org_id)
    .execute(conn)
    .await?;
    Ok(())
}

/// Konto (falls eines) und Text eines Ziels.
fn ziel_teile(ziel: Ziel<'_>) -> (Option<i64>, &str) {
    match ziel {
        Ziel::Benutzer { id, benutzername } => (Some(id), benutzername),
        Ziel::Anmeldeweg(t)
        | Ziel::Instanz(t)
        | Ziel::Unterschrift(t)
        | Ziel::Archiv(t)
        | Ziel::Maschinenzugang(t)
        | Ziel::EinwurfZugang(t)
        | Ziel::Adapter(t)
        | Ziel::Org(t)
        | Ziel::Sicherung(t)
        | Ziel::Helfergeraet(t)
        | Ziel::Einsatzrolle(t)
        | Ziel::Einsatzvorschlag(t) => (None, t),
    }
}

async fn einfuegen_ohne_akteur<'e>(
    e: impl sqlx::SqliteExecutor<'e>,
    aktion: AdminAktion,
    org_id: i64,
    gegenstelle: &str,
    ziel: Ziel<'_>,
    angaben: Option<ZugangsAngaben>,
    peer_ip: Option<IpAddr>,
) -> Result<(), sqlx::Error> {
    AdminZeile::ohne_akteur(aktion, org_id, gegenstelle, ziel, angaben, peer_ip)
        .einfuegen(e)
        .await
}

/// Eine Zeile der Admin-Spur, wie die Verwaltung sie liest (LFH-1097).
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct ZugangsaenderungAnzeige {
    pub id: i64,
    /// UTC im SQLite-Format `YYYY-MM-DD HH:MM:SS`.
    pub zeitpunkt: String,
    #[schema(value_type = AdminAktion)]
    pub aktion: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub akteur_id: Option<i64>,
    /// Benutzername der handelnden Person zum Zeitpunkt der Aktion, gekürzt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub akteur_name: Option<String>,
    /// Gesetzt, wenn das Ziel ein Konto ist; fehlt beim Anmeldeweg.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ziel_benutzer_id: Option<i64>,
    /// Benutzername des Zielkontos oder id des Anmeldewegs.
    pub ziel: String,
    /// Freier Text, nur noch bei Einträgen von vor LFH-1152; neuere tragen `angaben`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[sqlx(skip)]
    pub angaben: Option<ZugangsAngaben>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub peer_ip: Option<String>,
}

/// Liest die Admin-Spur der Org `org_id`, neueste zuerst (LLH-1151): ihre Einträge und
/// serverweite ohne Org (nur Altbestand ohne Konto), nie die einer anderen Org. `konto` trifft die
/// handelnde Person UND das Zielkonto („was hat dieses Konto getan oder erlitten“), nie einen
/// Anmeldeweg gleichen Namens.
pub async fn liste(
    pool: &SqlitePool,
    org_id: i64,
    filter: &SpurFilter,
    aktion: Option<AdminAktion>,
) -> Result<Vec<ZugangsaenderungAnzeige>, sqlx::Error> {
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(
        "SELECT id, zeitpunkt, aktion, akteur_id, akteur_name, ziel_benutzer_id, ziel, detail, \
                peer_ip \
         FROM admin_audit WHERE (org_id IS NULL OR org_id = ",
    );
    qb.push_bind(org_id);
    qb.push(")");
    if let Some(aktion) = aktion {
        qb.push(" AND aktion = ");
        qb.push_bind(aktion.as_str());
    }
    if let Some(konto) = &filter.konto {
        qb.push(" AND (");
        SpurFilter::konto_enthalten(&mut qb, "akteur_name", konto);
        qb.push(" OR (ziel_benutzer_id IS NOT NULL AND ");
        SpurFilter::konto_enthalten(&mut qb, "ziel", konto);
        qb.push("))");
    }
    filter.zeitraum_und_cursor(&mut qb);
    filter.ordnung_und_seite(&mut qb);
    let mut zeilen: Vec<ZugangsaenderungAnzeige> = qb.build_query_as().fetch_all(pool).await?;
    for zeile in &mut zeilen {
        if let Some(angaben) = zeile.detail.as_deref().and_then(ZugangsAngaben::aus_detail) {
            zeile.angaben = Some(angaben);
            zeile.detail = None;
        }
    }
    Ok(zeilen)
}

/// Löscht Einträge, deren Aufbewahrungsfrist abgelaufen ist. Liefert die Anzahl. Idempotent.
pub async fn purge_abgelaufene(pool: &SqlitePool) -> Result<u64, sqlx::Error> {
    let ergebnis =
        sqlx::query("DELETE FROM admin_audit WHERE zeitpunkt < datetime('now', ? || ' days')")
            .bind(format!("-{AUFBEWAHRUNG_TAGE}"))
            .execute(pool)
            .await?;
    Ok(ergebnis.rows_affected())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    async fn admin(pool: &SqlitePool) -> Benutzer {
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, system_rolle) \
             VALUES (1, 'Admin', 'admin', 'h', 'admin')",
        )
        .execute(pool)
        .await
        .unwrap();
        sqlx::query_as(
            "SELECT id, org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle, aktiv, erstellt_at, neue_oberflaeche \
             FROM benutzer WHERE benutzername = 'admin'",
        )
        .fetch_one(pool)
        .await
        .unwrap()
    }

    /// Jede Variante passiert den DB-CHECK. Ein Tippfehler in `as_str()` oder ein neuer Wert ohne
    /// Migrations-Nachzug fiele sonst erst im Betrieb auf, als stiller Verlust der Spur.
    #[tokio::test]
    async fn jede_aktion_passiert_den_db_check() {
        let pool = db::test_pool().await;
        let akteur = admin(&pool).await;

        for aktion in AdminAktion::ALLE {
            schreibe(
                &pool,
                AdminEintrag {
                    aktion,
                    akteur: &akteur,
                    ziel: Ziel::Anmeldeweg("oidc"),
                    angaben: None,
                    peer_ip: None,
                },
            )
            .await;
        }

        let anzahl: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM admin_audit")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(
            anzahl,
            AdminAktion::ALLE.len() as i64,
            "jede AdminAktion muss den CHECK aus migrations/0156 passieren"
        );
    }

    #[tokio::test]
    async fn ziel_benutzer_traegt_id_und_gekuerzten_namen() {
        let pool = db::test_pool().await;
        let akteur = admin(&pool).await;
        let lang = "x".repeat(100);

        schreibe(
            &pool,
            AdminEintrag {
                aktion: AdminAktion::ZweitfaktorZurueckgesetzt,
                akteur: &akteur,
                ziel: Ziel::Benutzer {
                    id: akteur.id,
                    benutzername: &lang,
                },
                angaben: None,
                peer_ip: Some("203.0.113.5".parse().unwrap()),
            },
        )
        .await;

        let zeile: (
            Option<i64>,
            Option<String>,
            Option<i64>,
            String,
            Option<String>,
        ) = sqlx::query_as(
            "SELECT akteur_id, akteur_name, ziel_benutzer_id, ziel, peer_ip FROM admin_audit",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(
            zeile,
            (
                Some(akteur.id),
                Some("admin".to_string()),
                Some(akteur.id),
                format!("{}…", "x".repeat(64)),
                Some("203.0.113.5".to_string()),
            )
        );
    }

    /// LFH-1152: Angaben gehen als JSON in die Tabelle und kommen strukturiert zurück; ein Text
    /// von vorher bleibt Text, auch einer, der wie JSON aussieht, aber keine Angaben trägt.
    #[tokio::test]
    async fn angaben_kommen_strukturiert_zurueck_alter_text_bleibt() {
        let pool = db::test_pool().await;
        let akteur = admin(&pool).await;
        let angaben = ZugangsAngaben {
            org_rolle_vorher: Some(OrgRolle::Keine),
            org_rolle: Some(OrgRolle::Fuehrungskraft),
            ..ZugangsAngaben::default()
        };
        schreibe(
            &pool,
            AdminEintrag {
                aktion: AdminAktion::RolleGeaendert,
                akteur: &akteur,
                ziel: Ziel::Benutzer {
                    id: akteur.id,
                    benutzername: "admin",
                },
                angaben: Some(angaben.clone()),
                peer_ip: None,
            },
        )
        .await;
        let gespeichert: String = sqlx::query_scalar("SELECT detail FROM admin_audit")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(
            gespeichert,
            r#"{"org_rolle_vorher":"keine","org_rolle":"fuehrungskraft"}"#
        );
        for alt in [
            "org_rolle: keine → fuehrungskraft",
            "{}",
            r#"{"org_rolle":"chef"}"#,
            "{kaputt",
        ] {
            sqlx::query(
                "INSERT INTO admin_audit (aktion, akteur_name, ziel, detail)                  VALUES ('rolle_geaendert', 'admin', 'admin', ?)",
            )
            .bind(alt)
            .execute(&pool)
            .await
            .unwrap();
        }

        let filter = SpurFilter {
            limit: 10,
            ..SpurFilter::default()
        };
        let zeilen = liste(&pool, akteur.org_id, &filter, None).await.unwrap();
        let gelesen: Vec<(Option<&str>, Option<&ZugangsAngaben>)> = zeilen
            .iter()
            .map(|z| (z.detail.as_deref(), z.angaben.as_ref()))
            .collect();
        assert_eq!(
            gelesen,
            vec![
                (Some("{kaputt"), None),
                (Some(r#"{"org_rolle":"chef"}"#), None),
                (Some("{}"), None),
                (Some("org_rolle: keine → fuehrungskraft"), None),
                (None, Some(&angaben)),
            ]
        );
    }

    /// Anlage und beendete Sitzung kommen ebenso strukturiert zurück (LFH-1152).
    #[tokio::test]
    async fn angaben_von_anlage_und_sitzung_kommen_zurueck() {
        let pool = db::test_pool().await;
        let akteur = admin(&pool).await;
        let anlage = ZugangsAngaben {
            system_rolle: Some(SystemRolle::Keiner),
            org_rolle: Some(OrgRolle::Keine),
            ..ZugangsAngaben::default()
        };
        let sitzung = ZugangsAngaben {
            geraet: Some("Safari · iPadOS".to_string()),
            angemeldet_at: Some("2026-10-10 12:13:34".to_string()),
            ..ZugangsAngaben::default()
        };
        for (aktion, angaben) in [
            (AdminAktion::BenutzerAngelegt, &anlage),
            (AdminAktion::SitzungBeendet, &sitzung),
        ] {
            schreibe(
                &pool,
                AdminEintrag {
                    aktion,
                    akteur: &akteur,
                    ziel: Ziel::Benutzer {
                        id: akteur.id,
                        benutzername: "admin",
                    },
                    angaben: Some(angaben.clone()),
                    peer_ip: None,
                },
            )
            .await;
        }

        let filter = SpurFilter {
            limit: 10,
            ..SpurFilter::default()
        };
        let zeilen = liste(&pool, akteur.org_id, &filter, None).await.unwrap();
        let gelesen: Vec<(&str, Option<&str>, Option<&ZugangsAngaben>)> = zeilen
            .iter()
            .map(|z| (z.aktion.as_str(), z.detail.as_deref(), z.angaben.as_ref()))
            .collect();
        assert_eq!(
            gelesen,
            vec![
                ("sitzung_beendet", None, Some(&sitzung)),
                ("benutzer_angelegt", None, Some(&anlage)),
            ]
        );
    }

    #[tokio::test]
    async fn purge_loescht_nur_abgelaufene() {
        let pool = db::test_pool().await;

        // Knapp innerhalb der Frist (bleibt) und knapp darüber (fliegt).
        sqlx::query(
            "INSERT INTO admin_audit (zeitpunkt, aktion, ziel) VALUES
             (datetime('now', '-364 days'), 'anmeldeweg_aktiviert', 'oidc'),
             (datetime('now', '-366 days'), 'anmeldeweg_deaktiviert', 'oidc')",
        )
        .execute(&pool)
        .await
        .unwrap();

        assert_eq!(purge_abgelaufene(&pool).await.unwrap(), 1);
        let rest: String = sqlx::query_scalar("SELECT aktion FROM admin_audit")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(rest, "anmeldeweg_aktiviert");

        // Idempotenz: ein zweiter Lauf findet nichts mehr.
        assert_eq!(purge_abgelaufene(&pool).await.unwrap(), 0);
    }
}
