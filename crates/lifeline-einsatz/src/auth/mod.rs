pub mod ablauf_speicher;
pub mod admin_audit;
pub mod admin_rolle;
pub mod audit;
pub mod benutzername;
pub mod bestaetigung;
pub mod betreiber;
pub mod bootstrap;
pub mod cookie_kopf;
pub mod cookie_uebergang;
pub mod geraet_bezeichnung;
pub mod huelle;
pub mod konto;
pub mod notfall;
pub mod oidc;
pub mod passkey_pflicht;
pub mod password;
pub mod passwort_pruefung;
pub mod passwort_wechsel;
pub mod provider;
pub mod rate_limit;
pub mod session;
pub mod sitzung_cookie;
pub mod spur;
pub mod spur_nachholen;
pub mod start_drossel;
pub mod totp;
pub mod unterschrift;
pub mod webauthn;

use crate::wire_enum::wire_enum;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// Wert der System-Rolle für Administratoren (serverweite Verwaltung).
pub const ROLLE_ADMIN: &str = SystemRolle::Admin.as_str();
/// Wert der System-Rolle für reguläre Benutzer ohne Admin-Rechte.
pub const ROLLE_KEINER: &str = SystemRolle::Keiner.as_str();

/// Org-weite Rolle, die das Anlegen von Einsätzen erlaubt (orthogonal zu `system_rolle`).
pub const ORG_ROLLE_FUEHRUNGSKRAFT: &str = OrgRolle::Fuehrungskraft.as_str();
/// Org-weite Rolle ohne besondere Befugnisse (Default).
pub const ORG_ROLLE_KEINE: &str = OrgRolle::Keine.as_str();

/// Sentinel-`passwort_hash` für SSO-only-Benutzer (JIT-provisioniert via OIDC, LFH-41
/// Increment 3): bewusst KEIN `$argon2`-PHC-String, damit `password::verifizieren`
/// dagegen sicher `false` liefert (kein lokaler Passwort-Login für SSO-Konten möglich).
/// „Sentinel statt Migration": KEINE `passwort_hash`-nullable-Spalte, KEIN `benutzer`-
/// Tabellen-Rebuild (40 FK-Abhängige) — der bestehende NOT-NULL-Text-Spaltentyp bleibt.
///
/// Weil der Wert nicht parsbar ist, kehrte `verifizieren` früher ohne jeden Argon2-Lauf
/// zurück — und die Antwortzeit verriet damit, welche Konten SSO-only sind. Der Zweig brennt
/// seit LFH-310 einen Wegwerf-Hash; wer hier etwas ändert, liest die Begründung an
/// [`password::verifizieren`] mit.
pub const PASSWORT_HASH_SSO_ONLY: &str = "!sso-kein-lokales-passwort";

/// Platzhalter-`passwort_hash` für ein Konto ohne gültiges lokales Passwort (LLH-1493, Change
/// `ca8v0psv-stammdaten-verteilung`, design.md D6/D8): ein vom Hub übernommenes Konto ohne
/// Geheimnis und ein Konto nach „ELW verloren“. Wie [`PASSWORT_HASH_SSO_ONLY`] kein PHC-String,
/// `password::verifizieren` liefert dafür `false` (mit Wegwerf-Lauf). Wieder hinein geht es per
/// Einmalpasswort oder Passkey.
pub const PASSWORT_HASH_KEIN_LOKALES: &str = "!kein-lokales-passwort";

/// Höchstlänge des Anzeigenamens eines Kontos in Zeichen (LLH-1702, `src/AGENTS.md`,
/// „Eingabegrenzen“). Der Name steht als Unterzeichner in der Erklärung einer Notübernahme, deren
/// Größe das Gegenüber begrenzt (`instanz::fuehrung::dienst::erklaerung_text`).
pub const ANZEIGENAME_MAX: usize = 200;

/// Kürzt einen Anzeigenamen, den kein Mensch an dieser Instanz eingibt (Stammdaten einer
/// gekoppelten Instanz, SSO-Erstanmeldung, Stellvertreter, Unterzeichner einer Erklärung), auf
/// seine ersten [`ANZEIGENAME_MAX`] Zeichen. Eingaben an einer Maske werden nicht gekürzt,
/// sondern mit 400 abgelehnt (`routen_support::pflicht_max`).
pub fn truncate_anzeigename(name: &str) -> String {
    name.chars().take(ANZEIGENAME_MAX).collect()
}

wire_enum! {
    /// System-Rolle (Schema-Anker für die OpenAPI-Union, LFH-120). Wire == `system_rolle`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
    pub enum SystemRolle {
        Admin => "admin",
        Keiner => "keiner",
    }
    try_from = |s| format!("Ungültige SystemRolle: {s}");
}

wire_enum! {
    /// Org-weite Rolle (Schema-Anker für die OpenAPI-Union, LFH-120). Wire == `org_rolle`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
    pub enum OrgRolle {
        Fuehrungskraft => "fuehrungskraft",
        Keine => "keine",
    }
    try_from = |s| format!("Ungültige OrgRolle: {s}");
}

/// Interner Benutzer-Datensatz inklusive Passwort-Hash.
/// Wird NICHT direkt serialisiert — für API-Antworten `anzeige()` verwenden.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Benutzer {
    pub id: i64,
    pub org_id: i64,
    pub anzeigename: String,
    pub benutzername: String,
    pub passwort_hash: String,
    #[sqlx(try_from = "String")]
    pub system_rolle: SystemRolle,
    #[sqlx(try_from = "String")]
    pub org_rolle: OrgRolle,
    pub aktiv: bool,
    pub erstellt_at: String,
    /// Schalter „Neue Oberfläche in Übungen“. Ohne Vorgabe beim Lesen: jede Abfrage für
    /// [`Benutzer`] liest die Spalte mit, sonst meldete eine Anmeldung still `false`.
    pub neue_oberflaeche: bool,
    /// Feste Kennung des Kontos (LLH-2378, ADR-0179), aus ihr und der Instanzkennung entsteht die
    /// Speicherkennung je Konto. Nur die Anmeldung (`session::sitzung_aus_token`) liest sie mit;
    /// andere Abfragen lassen die Spalte weg und bekommen `None`.
    #[sqlx(default)]
    pub konto_kennung: Option<String>,
}

/// Ohne Mitgliedschaft lesbare Einsätze eines Benutzers ([`Benutzer::fremdeinsatz_lesezugriff`]).
/// Eine Reichweite über alle Organisationen gibt es nicht, auch nicht für den System-Admin
/// (LLH-2353, ADR-0136).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FremdeinsatzLesezugriff {
    /// System-Admin oder org-weite Führungskraft: jeder Einsatz der eigenen Organisation.
    EigeneOrg(i64),
    /// Alle anderen: nur über die Mitgliedschaft.
    Keiner,
}

impl Benutzer {
    /// Ob dieser Benutzer die System-Rolle Admin hat.
    pub fn ist_admin(&self) -> bool {
        self.system_rolle == SystemRolle::Admin
    }

    /// Ob dieser Benutzer Einsätze anlegen darf: System-Admin ODER org-weite Führungskraft.
    ///
    /// Bewusst getrennt von [`Self::ist_hoehere_berechtigung`], auch wenn das Prädikat
    /// heute identisch ist: „anlegen" und „erweiterter Lesezugriff" sind verschiedene
    /// Konzepte. Würde der erweiterte Lesezugriff künftig auf weitere Rollen ausgedehnt,
    /// soll das nicht automatisch das Anlegerecht aufweichen (und umgekehrt).
    pub fn darf_einsatz_anlegen(&self) -> bool {
        self.ist_admin() || self.org_rolle == OrgRolle::Fuehrungskraft
    }

    /// Ob dieser Benutzer im Notweg eine weitere Einsatzleitung bestimmen darf (LLH-2283,
    /// `docs/superpowers/specs/2026-12-07-hnjmf5cr-notweg-einsatzleitung-design.md`, D1):
    /// System-Admin ODER org-weite Führungskraft. Bewusst eigenständig wie
    /// [`Self::darf_einsatz_anlegen`]; die Org-Gleichheit prüft das Gate.
    pub fn darf_notweg_einsatzleitung(&self) -> bool {
        self.ist_admin() || self.org_rolle == OrgRolle::Fuehrungskraft
    }

    /// Ob dieser Benutzer den Admin-Bereich sehen darf (Stammdaten + globale
    /// Einstellungen lesen): System-Admin ODER org-weite Führungskraft.
    ///
    /// Bewusst eigenständig — „Admin-Bereich lesen" und „Einsatz anlegen" sind
    /// verschiedene Konzepte, auch wenn das Prädikat heute identisch ist.
    pub fn darf_admin_bereich(&self) -> bool {
        self.ist_admin() || self.org_rolle == OrgRolle::Fuehrungskraft
    }

    /// Höhere Berechtigung mit erweitertem Einsatz-Zugriff: System-Admin oder
    /// org-weite Führungskraft. Darf u.a. abgeschlossene Einsätze auch nach der
    /// DSGVO-Schonfrist lesen. Der Lesezugriff ohne Mitgliedschaft ist bewusst NICHT an
    /// dieses Prädikat gebunden, sondern an [`Self::darf_fremdeinsatz_lesen`] (Org-Isolation,
    /// LFH-115): System-Admin und org-weite Führungskraft nur innerhalb der eigenen Org
    /// (LLH-2353, ADR-0136).
    ///
    /// Bewusst eigenständig (siehe [`Self::darf_einsatz_anlegen`]); keine Delegation,
    /// damit sich die beiden Berechtigungsmengen unabhängig entwickeln können.
    pub fn ist_hoehere_berechtigung(&self) -> bool {
        self.ist_admin() || self.org_rolle == OrgRolle::Fuehrungskraft
    }

    /// Ob dieser Benutzer einen Einsatz einer (möglicherweise fremden) Organisation
    /// ohne Mitgliedschaft lesen darf (LFH-115, Org-Isolation):
    /// - System-Admin und org-weite Führungskraft: NUR wenn der Einsatz zur eigenen
    ///   Organisation gehört (`self.org_id == einsatz_org_id`). Die System-Rolle öffnet keine
    ///   fremde Org (LLH-2353, ADR-0136).
    /// - Alle anderen: nie (Zugriff läuft dann über die Mitgliedschaft).
    ///
    /// Chokepoint für den Cross-Org-Lesezugriff; wird aus [`crate::einsatz::berechtigung::darf_lesen`]
    /// heraus aufgerufen, nachdem die DSGVO-Hard-Blocks (Tombstone/Aufbewahrungsfrist) geprüft sind.
    pub fn darf_fremdeinsatz_lesen(&self, einsatz_org_id: i64) -> bool {
        match self.fremdeinsatz_lesezugriff() {
            FremdeinsatzLesezugriff::EigeneOrg(org_id) => org_id == einsatz_org_id,
            FremdeinsatzLesezugriff::Keiner => false,
        }
    }

    /// Reichweite von [`Self::darf_fremdeinsatz_lesen`] als Wert, damit eine Listenabfrage
    /// dieselbe Grenze in SQL ziehen kann (`einsatz::repo::liste_fuer`, LFH-933) — die eine
    /// Quelle für beide.
    pub fn fremdeinsatz_lesezugriff(&self) -> FremdeinsatzLesezugriff {
        if self.ist_admin() || self.org_rolle == OrgRolle::Fuehrungskraft {
            FremdeinsatzLesezugriff::EigeneOrg(self.org_id)
        } else {
            FremdeinsatzLesezugriff::Keiner
        }
    }

    /// Sichere, serialisierbare Darstellung ohne Passwort-Hash.
    ///
    /// `totp_aktiviert` kommt bewusst als Parameter vom Aufrufer, NICHT aus `self`:
    /// `Benutzer`s FromRow-Query-Feldliste ist an mehreren unabhängigen Stellen (Session-
    /// Auflösung, Passwort-/OIDC-/WebAuthn-Login) dupliziert (Memory:
    /// sqlx-09-sqlsafestr-query-as) und trägt bewusst KEINE `totp_*`-Spalten — ein neues Feld
    /// hier hätte alle diese SELECTs anfassen müssen (LFH-43 Task 6). Aufrufer, die den
    /// MFA-Status bereits kennen (z. B. `login`s Branch-Bool, `totp_finish`s Erfolgsfall) oder
    /// ihn gezielt nachladen (`me`), reichen ihn hier durch. Ebenso `passkey_anzahl`
    /// (`webauthn::storage::anzahl`), aus demselben Grund und mit Wert 0 für „keiner“.
    pub fn anzeige(&self, totp_aktiviert: bool, passkey_anzahl: i64) -> BenutzerAnzeige {
        BenutzerAnzeige {
            id: self.id,
            org_id: self.org_id,
            anzeigename: self.anzeigename.clone(),
            benutzername: self.benutzername.clone(),
            system_rolle: self.system_rolle,
            org_rolle: self.org_rolle,
            aktiv: self.aktiv,
            erstellt_at: self.erstellt_at.clone(),
            totp_aktiviert,
            passwort_gesetzt: self.passwort_hash != PASSWORT_HASH_SSO_ONLY,
            passkey_anzahl,
            ist_demo: false,
            neue_oberflaeche: self.neue_oberflaeche,
        }
    }
}

/// Öffentliche Benutzerdarstellung (ohne Passwort-Hash) für API-Antworten.
#[derive(Debug, Clone, Serialize, sqlx::FromRow, ToSchema)]
pub struct BenutzerAnzeige {
    pub id: i64,
    /// Organisation des Benutzers (LFH-753): der Client spiegelt damit Rechte, die an der
    /// Einsatz-Org hängen (Frist nur für den Admin der Einsatz-Org).
    pub org_id: i64,
    pub anzeigename: String,
    pub benutzername: String,
    #[sqlx(try_from = "String")]
    pub system_rolle: SystemRolle,
    #[sqlx(try_from = "String")]
    pub org_rolle: OrgRolle,
    pub aktiv: bool,
    pub erstellt_at: String,
    /// MFA-Status (LFH-43, Increment 5 Task 6): `true`, wenn der Nutzer TOTP als zweiten Faktor
    /// aktiviert hat. Zeigt sowohl der Admin-Benutzerliste als auch dem eigenen Profil
    /// (`GET /api/auth/me`) den Status an.
    pub totp_aktiviert: bool,
    // Herleitung: `anzeige()` vergleicht den Hash mit `PASSWORT_HASH_SSO_ONLY`, die SQL-Abfragen
    // in `routes::benutzer` tun es mit gebundenem Sentinel (`ANZEIGE_SPALTEN`). Der `///`-Text
    // landet im API-Vertrag (openapi.json), deshalb steht das hier und nicht dort.
    /// `true`, wenn das Konto ein lokales Passwort hat; ein SSO-only-Konto hat keins (LFH-828).
    /// Das Profil bietet den Passwortwechsel nur dann an. Hash und Sentinel verlassen den Server
    /// nie.
    pub passwort_gesetzt: bool,
    /// Zahl der Passkeys des Kontos (LLH-2174): die Verwaltung zeigt sie je Konto, das Profil
    /// kennt damit gleich den Zustand seiner Passkey-Liste.
    pub passkey_anzahl: i64,
    /// `true` für ein Übungskonto aus dem Demo-Import (LLH-2316); die Verwaltung zeigt die
    /// Demo-Marke. Gefüllt nur aus der Benutzerliste der Verwaltung, sonst `false`.
    pub ist_demo: bool,
    /// `true`, wenn die Verwaltung das Konto für die neue Oberfläche in Übungen vorgemerkt hat.
    /// Gilt nur auf dieser Instanz.
    pub neue_oberflaeche: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn name_an_der_grenze_bleibt_und_ein_laengerer_verliert_nur_den_rest() {
        let genau = "ä".repeat(ANZEIGENAME_MAX);
        assert_eq!(truncate_anzeigename(&genau), genau, "Zeichen, nicht Byte");
        let lang = format!("{genau}xyz");
        assert_eq!(truncate_anzeigename(&lang), genau);
        assert_eq!(truncate_anzeigename("Erika"), "Erika");
    }

    fn benutzer_mit(system_rolle: &str, org_rolle: &str) -> Benutzer {
        Benutzer {
            id: 1,
            org_id: 1,
            anzeigename: "Test".into(),
            benutzername: "test".into(),
            passwort_hash: "h".into(),
            system_rolle: SystemRolle::parse(system_rolle).unwrap(),
            org_rolle: OrgRolle::parse(org_rolle).unwrap(),
            aktiv: true,
            erstellt_at: "2026-05-23".into(),
            neue_oberflaeche: false,
            konto_kennung: None,
        }
    }

    #[test]
    fn admin_darf_einsatz_anlegen() {
        assert!(benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE).darf_einsatz_anlegen());
    }

    #[test]
    fn fuehrungskraft_darf_einsatz_anlegen() {
        assert!(benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT).darf_einsatz_anlegen());
    }

    #[test]
    fn normaler_benutzer_darf_nicht_anlegen() {
        assert!(!benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE).darf_einsatz_anlegen());
    }

    #[test]
    fn admin_ist_hoehere_berechtigung() {
        assert!(benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE).ist_hoehere_berechtigung());
    }

    #[test]
    fn fuehrungskraft_ist_hoehere_berechtigung() {
        assert!(benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT).ist_hoehere_berechtigung());
    }

    #[test]
    fn normaler_benutzer_ist_keine_hoehere_berechtigung() {
        assert!(!benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE).ist_hoehere_berechtigung());
    }

    // --- darf_fremdeinsatz_lesen: Org-Isolation beim Lesen (LFH-115) ---
    // benutzer_mit(...) hat org_id = 1; variiert wird der einsatz_org_id-Parameter.

    #[test]
    fn admin_liest_ohne_mitgliedschaft_nur_die_eigene_org() {
        // LLH-2353, ADR-0136: auch der System-Admin liest fremde Einsätze nur in der eigenen Org.
        let admin = benutzer_mit(ROLLE_ADMIN, ORG_ROLLE_KEINE);
        assert!(admin.darf_fremdeinsatz_lesen(1));
        assert!(!admin.darf_fremdeinsatz_lesen(2));
        assert_eq!(
            admin.fremdeinsatz_lesezugriff(),
            FremdeinsatzLesezugriff::EigeneOrg(1)
        );
    }

    #[test]
    fn fuehrungskraft_darf_eigenen_org_einsatz_lesen() {
        // Org-Führungskraft (org_id=1) darf Einsätze der eigenen Org auch ohne Mitgliedschaft lesen.
        assert!(benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT).darf_fremdeinsatz_lesen(1));
    }

    #[test]
    fn fuehrungskraft_darf_fremden_org_einsatz_nicht_lesen() {
        // Die geschlossene Lücke: Führungskraft aus Org 1 darf Einsatz aus Org 2 NICHT lesen.
        assert!(!benutzer_mit(ROLLE_KEINER, ORG_ROLLE_FUEHRUNGSKRAFT).darf_fremdeinsatz_lesen(2));
    }

    #[test]
    fn normaler_benutzer_darf_keinen_fremdeinsatz_lesen() {
        assert!(!benutzer_mit(ROLLE_KEINER, ORG_ROLLE_KEINE).darf_fremdeinsatz_lesen(1));
    }
}
