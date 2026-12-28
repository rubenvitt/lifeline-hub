//! Melden (design.md D4, D9): die meldende Seite meldet sich in festen Abständen signiert beim
//! Gegenüber. Die Antwort trägt Widerrufe von Org-Zuordnungen und die Nachlieferung der
//! Unterschriftsschlüssel; eine Meldung trägt umgekehrt Widerrufe der meldenden Seite. Die
//! erreichte Seite baut nie selbst eine Verbindung auf.
//!
//! Das Schema hier ist über alle Protokollversionen nur additiv: Melden geht immer, auch wenn die
//! Versionen weiter auseinanderliegen (D5).

use super::extractor::MELDEN_PFAD;
use super::fuehrung::austausch::{self as fuehrung_austausch, AkteMeldung};
use super::fuehrung::repo as fuehrung_repo;
use super::identitaet::{self, Identitaet};
use super::repo::{self, KopplungZeile};
use super::signatur::{self, AnfrageDraft, ANTWORT_KOPF, SCHEMA};
use super::stammdaten::bestand::{self as stammdaten_bestand, StammdatenBestand};
use super::stammdaten::{self, liefern, StammdatenArt, StammdatenLieferung};
use super::{org_kennung, InstanzKopplungZustand, PROTOKOLL};
use crate::auth::admin_audit::{self, AdminAktion, Ziel, ZugangsAngaben};
use crate::auth::unterschrift::repo as unterschrift;
use crate::auth::unterschrift::UnterschriftSchluesselLieferung;
use crate::error::AppError;
use crate::org::einstellungen as org_einstellungen;
use chrono::Utc;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use sqlx::SqlitePool;
use std::sync::OnceLock;
use std::time::Duration;

/// Größte Antwort, die die meldende Seite liest.
pub const ANTWORT_MAX: usize = 1024 * 1024;
/// Obergrenze des Abstands bei wiederholten Fehlern.
pub const ABSTAND_MAX_S: u64 = 600;
/// Höchstzahl Orgs je Meldung und je Antwort, ebenso Widerrufe je Meldung (`src/AGENTS.md`,
/// Listen von außen).
pub const ORGS_MAX: usize = 256;
/// Höchstlänge eines age-Empfängers (`age1…`, Bech32, 62 Zeichen) mit Luft.
pub const AGE_EMPFAENGER_MAX: usize = 128;
/// Obergrenze für den quantensicheren age-Empfänger (`age1pq1…`, rund 2000 Zeichen; LLH-2638).
pub const AGE_EMPFAENGER_PQ_MAX: usize = 4096;
/// Wie lange eine angebahnte Kopplung auf ihre erste Meldung wartet (D2).
pub const ANGEBAHNT_MINUTEN: i64 = 15;

static ABSTAND_S: OnceLock<u64> = OnceLock::new();

/// Byte-Budget der Stammdaten in einer Antwort, vor Abzug der Unterschriftsschlüssel. Das Budget
/// der Führungsakten geht immer vorab ab, auch ohne Schalter (LLH-1672): sonst läge die Antwort
/// über [`ANTWORT_MAX`] und würde bei jeder Wiederholung gleich gebaut.
const STAMMDATEN_BUDGET: usize =
    ANTWORT_MAX - stammdaten::ANTWORT_RESERVE - fuehrung_austausch::ANTWORT_BYTES;

/// Setzt den Abstand einmal beim Start (`--instanz-melden-sekunden`).
pub fn set_abstand(sekunden: u64) {
    let _ = ABSTAND_S.set(sekunden);
}

/// Abstand der Meldungen in Sekunden (`--instanz-melden-sekunden`).
pub fn abstand_s() -> u64 {
    ABSTAND_S.get().copied().unwrap_or(60)
}

/// Abstand bis zur nächsten Meldung nach `fehlversuche` Fehlschlägen in Folge: verdoppelt bis
/// [`ABSTAND_MAX_S`].
pub fn next_abstand(grund: u64, fehlversuche: u32) -> u64 {
    grund
        .saturating_mul(1u64 << fehlversuche.min(16))
        .min(ABSTAND_MAX_S.max(grund))
}

// ── Leitung ──────────────────────────────────────────────────────────────────────────────────

/// Eine Org in einer Meldung, aus Sicht der meldenden Seite: die Kennung der Org beim Gegenüber
/// und der höchste Stand der Unterschriftsschlüssel, den wir von dort haben.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct MeldenOrg {
    pub org: String,
    pub unterschrift_stand: i64,
    /// Übernommener Stand der Stammdaten (LLH-1493, D2); `-1` = aus dieser Zuordnung keine
    /// Stammdaten (die Org hat schon eine andere Quelle).
    #[serde(default)]
    pub stammdaten_stand: i64,
    /// Direktkopplung: Unterschriftsschlüssel der meldenden Seite seit der Quittung der
    /// erreichten Seite (LLH-1678, design.md D6). Leer an einer Standardkopplung.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub unterschrift: Vec<UnterschriftSchluesselLieferung>,
    /// Direktkopplung: bis zu diesem Stand gilt die erste Lieferung als Grundstock; die erreichte
    /// Seite übernimmt den Wert nur einmal.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unterschrift_grundstock_bis: Option<i64>,
    /// Prüfsumme der aus dieser Zuordnung übernommenen Zeilen (`stammdaten::bestand::checksum`,
    /// LLH-1871, design.md D3 der Change `n2ge2224-reste-nach-restore-abraeumen`); fehlt ohne
    /// Stammdaten aus dieser Zuordnung und vor LLH-1871.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stammdaten_checksum: Option<String>,
}

/// Byte-Budget der Unterschriftsschlüssel in einer Meldung (LLH-1678, design.md D6): neben den
/// Führungsakten ([`fuehrung_austausch::MELDUNG_BYTES`]) muss alles in [`super::extractor::MELDEN_MAX`]
/// passen (Test `groesste_anfrage_passt_in_die_grenze`). Was nicht passt, folgt mit der nächsten
/// Meldung.
pub const UNTERSCHRIFT_ANFRAGE_BYTES: usize = 12 * 1024;

/// Body von `POST /api/instance/check-in`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeldenAnfrage {
    pub name: String,
    pub softwarestand: String,
    pub protokoll: u32,
    pub orgs: Vec<MeldenOrg>,
    /// Org-Kennungen beim Gegenüber, die die meldende Seite widerrufen hat.
    #[serde(default)]
    pub widerrufen: Vec<String>,
    /// Stammdatenarten, die die meldende Seite übernehmen kann (LLH-1493, D2); leer = keine
    /// Stammdaten (eine Instanz vor LLH-1493).
    #[serde(default)]
    pub stammdaten_arten: Vec<String>,
    /// age-Empfänger der meldenden Seite für Kontogeheimnisse (D6), klassisch (`age1…`). Bis
    /// 1.0.0 für Gegenüber vor LLH-2638, die nur ihn kennen und längere abweisen.
    #[serde(default)]
    pub age_empfaenger: Option<String>,
    /// Quantensicherer age-Empfänger der meldenden Seite (`age1pq1…`, LLH-2638, ADR-0190). Die
    /// erreichte Seite verschlüsselt an ihn, sobald er kommt; ein Gegenüber vor LLH-2638 übergeht
    /// das Feld.
    #[serde(default)]
    pub age_empfaenger_pq: Option<String>,
    /// Der Betreiber der meldenden Seite hat die Datenträgerverschlüsselung bestätigt (D6).
    #[serde(default)]
    pub datentraeger_verschluesselt: bool,
    /// Führungsakten der meldenden Seite seit der letzten Quittung (LLH-1491, D3); leer ohne
    /// Schalter oder vor LLH-1491.
    #[serde(default)]
    pub fuehrung: Vec<AkteMeldung>,
    /// Bis zu diesem Stand der erreichten Seite hat die meldende Seite Akten übernommen.
    #[serde(default)]
    pub fuehrung_bis: i64,
    /// Bis zu diesem eigenen Stand hat die erreichte Seite nach dem Wissen der meldenden Seite
    /// schon quittiert (ihr `fuehrung_gesendet_bis`, LLH-1708, design.md D5 der Change
    /// `xi5ugyt8-fuehrung-stand-nach-restore`). Liegt die erreichte Seite darunter, wurde sie aus
    /// einer Sicherung zurückgespielt. 0 vor LLH-1708.
    #[serde(default)]
    pub fuehrung_gesendet_bis: i64,
    /// Direktkopplung: der Fingerabdruck des Zertifikats der erreichten Seite, den die meldende
    /// Seite als beglaubigt gespeichert hat (LLH-1497, Anzeige „Zertifikat bestätigt“).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tls_zertifikat: Option<String>,
    /// Die meldende Seite kennt die Einsatzrolle `mitarbeit` (LLH-1817, design.md D7). Ein
    /// älterer Stand nennt es nicht: dann `false`, und `mitarbeit` geht ihm als `beobachter` zu.
    #[serde(default)]
    pub rolle_mitarbeit: bool,
    /// Die meldende Seite kennt eigene Einsatzrollen (LLH-2282, Entwurf §7). Ein älterer Stand
    /// nennt es nicht: dann `false`, und eine Mitgliedschaft geht ihm ohne `rolle_id`,
    /// `rolle_name` und `rechte` mit ihrer Grundstufe zu.
    #[serde(default)]
    pub rollen_rechte: bool,
    /// Die meldende Seite kennt abwählbares Lesen je Modul (LLH-2526, LLH-2527). Ein älterer
    /// Stand nennt es nicht: dann `false`, und eine Mitgliedschaft, die nicht alle Module liest,
    /// geht ihm nicht zu.
    #[serde(default)]
    pub rollen_lesen: bool,
    /// Die meldende Seite nimmt vermittelte Helfergeräte an (LLH-2392, ADR-0153). Ein älterer
    /// Stand nennt es nicht: dann `false`, und der Hub vermittelt ihm nichts.
    #[serde(default)]
    pub helfer_vermittlung: bool,
    /// Die meldende Seite nimmt vermittelte Sichtungen der Helfer-App an (LLH-2450, ADR-0184).
    /// Ein älterer Stand nennt es nicht: dann `false`, und der Hub sperrt Sichtungen an die
    /// Einsätze, die er führt (er quittierte die unbekannte Meldung und verwürfe sie).
    #[serde(default)]
    pub helfer_sichtung: bool,
    /// Schalterstand der Führung je Einsatz der meldenden Seite (`LIFELINE_FUEHRUNG`, LLH-2487).
    /// Ein älterer Stand nennt ihn nicht: dann `None`, und die erreichte Seite zeigt „unbekannt“.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fuehrung_an: Option<bool>,
    /// Öffentlicher ML-DSA-65-Schlüssel der meldenden Seite (Base64url, LLH-2653, ADR-0191). Die
    /// erreichte Seite speichert den ersten und prüft danach nur noch hybrid; ein Gegenüber vor
    /// LLH-2653 übergeht das Feld.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub schluessel_pq: Option<String>,
}

impl MeldenAnfrage {
    /// Der age-Empfänger, an den die erreichte Seite Kontogeheimnisse verschlüsselt: der
    /// quantensichere, wenn er kommt und lesbar ist, sonst der klassische (LLH-2638, ADR-0190).
    pub fn age_ziel(&self) -> Option<&str> {
        self.age_empfaenger_pq
            .as_deref()
            .filter(|a| {
                a.trim()
                    .parse::<crate::age_schluessel::Empfaenger>()
                    .is_ok_and(|e| e.ist_pq())
            })
            .or(self.age_empfaenger.as_deref())
    }
}

/// Eine Org in der Antwort.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeldenOrgAntwort {
    pub org: String,
    pub widerrufen: bool,
    #[serde(default)]
    pub unterschrift: Vec<UnterschriftSchluesselLieferung>,
    /// Nachlieferung der Stammdaten (LLH-1493, D2).
    #[serde(default)]
    pub stammdaten: Vec<StammdatenLieferung>,
    /// Bis zu diesem Stand darf die meldende Seite ihren Stammdaten-Stand setzen.
    #[serde(default)]
    pub stammdaten_bis: i64,
    /// Direktkopplung: bis hierher hat die erreichte Seite die Schlüssel der meldenden Seite
    /// übernommen (LLH-1678, design.md D6).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unterschrift_quittung: Option<i64>,
    /// ids der gültigen Unterschriftsschlüssel der Org hier (LLH-1871, design.md D1): Was die
    /// meldende Seite aus dieser Zuordnung gültig hat und hier fehlt, gilt dort nicht mehr. Fehlt
    /// vor LLH-1871 und wenn der Bestand nicht mehr in die Antwort passt.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unterschrift_bestand: Option<Vec<i64>>,
    /// Bestand der Stammdaten je Art (D5): nur bei abweichender Prüfsumme und wenn die meldende
    /// Seite alle Änderungen hat. Was dort aus dieser Zuordnung stammt und hier fehlt, räumt sie ab.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stammdaten_bestand: Option<Vec<StammdatenBestand>>,
    /// Zahl offener Einsatzvorschläge der Org hier, ohne Probealarme (LLH-1679, ADR-0202): nur
    /// über eine Kopplung, die Alarme trägt ([`super::Fluss::Alarme`]), nie die Vorschläge selbst.
    /// Ein älterer Stand nennt sie nicht: dann unbekannt.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub einsatzvorschlaege_offen: Option<i64>,
}

/// Antwort auf eine Meldung.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeldenAntwort {
    pub name: String,
    pub softwarestand: String,
    pub protokoll: u32,
    pub orgs: Vec<MeldenOrgAntwort>,
    /// Führungsakten der erreichten Seite über `fuehrung_bis` der Meldung (LLH-1491, D3).
    #[serde(default)]
    pub fuehrung: Vec<AkteMeldung>,
    /// Bis zu diesem Stand der meldenden Seite hat die erreichte Seite Akten übernommen.
    #[serde(default)]
    pub fuehrung_bis: i64,
    /// Es bleiben weitere Akten: die meldende Seite meldet sich gleich wieder.
    #[serde(default)]
    pub fuehrung_mehr: bool,
    /// Die erreichte Seite nimmt Hinweise im Abgleich an (LLH-1495, design.md D4). Ein älterer
    /// Stand nennt es nicht: dann `false`, und die meldende Seite pusht selbst.
    #[serde(default)]
    pub hinweise: bool,
    /// Die erreichte Seite bietet Web Push an (D4).
    #[serde(default)]
    pub web_push: bool,
    /// Die erreichte Seite bietet iOS-Push an (LLH-2040). Je Kanal getrennt: die meldende Seite
    /// lässt den eigenen iOS-Push an Konten vom Hub nur aus, wenn der Hub ihn anbietet. Ein
    /// älterer Stand nennt es nicht: dann `false`.
    #[serde(default)]
    pub ios_push: bool,
    /// Seit wann das Push-Relais die erreichte Seite sperrt (`ios_push_relais.gesperrt_at`, UTC;
    /// LLH-2074). Nur mit iOS-Push; die Sperre zählt, bis das Relais wieder annimmt (ein Versand
    /// oder die Nachfrage alle `SPERRE_GILT_MINUTEN`, ADR-0163); der Zeitpunkt ist ihr Beginn. Die meldende Seite zeigt sie der Einsatzleitung, pusht
    /// aber nicht selbst: die Geräte sind am Hub angemeldet. Ein älterer Stand nennt es nicht:
    /// dann nicht gesperrt.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ios_push_gesperrt_seit: Option<String>,
    /// Die erreichte Seite kennt die Einsatzrolle `mitarbeit` (LLH-1817, design.md D7); wie
    /// [`MeldenAnfrage::rolle_mitarbeit`].
    #[serde(default)]
    pub rolle_mitarbeit: bool,
    /// Die erreichte Seite kennt eigene Einsatzrollen (LLH-2282, Entwurf §7); wie
    /// [`MeldenAnfrage::rollen_rechte`].
    #[serde(default)]
    pub rollen_rechte: bool,
    /// Die erreichte Seite kennt abwählbares Lesen je Modul (LLH-2526); wie
    /// [`MeldenAnfrage::rollen_lesen`].
    #[serde(default)]
    pub rollen_lesen: bool,
    /// Schalterstand der Führung je Einsatz der erreichten Seite (LLH-2487); wie
    /// [`MeldenAnfrage::fuehrung_an`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fuehrung_an: Option<bool>,
    /// Öffentlicher ML-DSA-65-Schlüssel der erreichten Seite (LLH-2653); wie
    /// [`MeldenAnfrage::schluessel_pq`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub schluessel_pq: Option<String>,
}

/// Bytes eines Feldes der Antwort samt Namen und Trennzeichen (LLH-1871): was es vom Budget der
/// Stammdaten abzieht.
fn field_bytes<T: Serialize>(wert: &T) -> usize {
    serde_json::to_vec(wert)
        .map(|v| v.len())
        .unwrap_or(usize::MAX / 2)
        + 32
}

fn client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        crate::ausgehend::client_builder(crate::ausgehend::Zweck::Instanzkopplung)
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(15))
            .no_gzip()
            .build()
            .expect("HTTP-Client der Instanzkopplung")
    })
}

/// Normalisiert die Adresse des Gegenübers: `https://` (für Loopback auch `http://`, nur für
/// Tests und lokale Versuche), ohne Query, Fragment und abschließenden Schrägstrich. Ein Pfad
/// bleibt (Instanz hinter einem Proxy unter einem Präfix).
pub fn normalize_adresse(eingabe: &str) -> Result<String, AppError> {
    let url = reqwest::Url::parse(eingabe.trim())
        .map_err(|_| AppError::Validation("Adresse ist keine gültige URL.".into()))?;
    let host = url.host_str().unwrap_or_default();
    let loopback = host.eq_ignore_ascii_case("localhost")
        || host
            .trim_start_matches('[')
            .trim_end_matches(']')
            .parse::<std::net::IpAddr>()
            .is_ok_and(|ip| ip.is_loopback());
    match url.scheme() {
        "https" => {}
        "http" if loopback => {}
        _ => {
            return Err(AppError::Validation(
                "Die Adresse muss mit https:// beginnen.".into(),
            ))
        }
    }
    if host.is_empty() || !url.username().is_empty() || url.password().is_some() {
        return Err(AppError::Validation(
            "Adresse ist keine gültige URL.".into(),
        ));
    }
    let mut basis = format!("{}://{}", url.scheme(), host.to_ascii_lowercase());
    if let Some(port) = url.port() {
        basis.push_str(&format!(":{port}"));
    }
    basis.push_str(url.path().trim_end_matches('/'));
    Ok(basis)
}

/// Text, wenn das Gegenüber einen Weg der Kopplung nicht kennt (unsigniertes 404): Es hat einen
/// anderen Softwarestand, etwa vor oder nach den englischen Routen (LLH-2053).
pub const ANDERER_STAND: &str = "Die andere Instanz kennt diesen Weg nicht, vermutlich hat sie \
     einen anderen Softwarestand. Beide Instanzen auf denselben Stand bringen.";

/// Höchstlänge eines Fehlertexts der Gegenstelle (LLH-2182, INST-08): Er landet in
/// `letzter_fehler`, und die Admin-Seite zeigt ihn jeder Org der Kopplung.
pub const FEHLERTEXT_MAX: usize = 300;

/// `error` aus dem Body einer Fehlerantwort, signiert oder nicht, auf [`FEHLERTEXT_MAX`] Zeichen
/// gekürzt; ohne `error` leer. Unsignierte Fehler kommen weiter an (ältere Stände, ein Proxy davor),
/// dürfen aber nicht beliebig viel Text hinterlassen.
fn fehlertext(rumpf: &[u8]) -> String {
    let text = serde_json::from_slice::<serde_json::Value>(rumpf)
        .ok()
        .and_then(|v| v.get("error").and_then(|e| e.as_str()).map(str::to_string))
        .unwrap_or_default();
    if text.chars().count() <= FEHLERTEXT_MAX {
        return text;
    }
    let mut gekuerzt: String = text.chars().take(FEHLERTEXT_MAX - 1).collect();
    gekuerzt.push('…');
    gekuerzt
}

/// Deutet eine Antwort ohne Signatur auf `pfad`. Melden kennt jeder Stand, ein 404 dort heißt
/// also: anderer Weg, anderer Stand ([`ANDERER_STAND`]); auf anderen Wegen kann ein 404 auch
/// „nicht gefunden“ heißen und bleibt, wie es ist.
fn deute_unsigniert(pfad: &str, status: u16, text: String) -> SendError {
    if (200..300).contains(&status) {
        SendError::AntwortUngueltig("ohne Signatur".into())
    } else if status == 404 && pfad == MELDEN_PFAD {
        SendError::Abgelehnt(status, ANDERER_STAND.into())
    } else {
        SendError::Abgelehnt(status, text)
    }
}

/// Warum eine Nachricht an das Gegenüber scheiterte.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SendError {
    /// Nicht erreichbar oder Zeitüberschreitung.
    Netz(String),
    /// Das Gegenüber hat mit diesem Status abgelehnt.
    Abgelehnt(u16, String),
    /// Die Antwort war nicht vom Gegenüber signiert oder passte nicht.
    AntwortUngueltig(String),
    /// Direktkopplung: das gezeigte TLS-Zertifikat ist nicht das beglaubigte (vor dem Senden
    /// abgebrochen); [`send_signed_bis`] holt dann die signierte Aussage ein.
    ZertifikatGewechselt,
    /// Direktkopplung: auch die signierte Aussage beglaubigt das gezeigte Zertifikat nicht; es geht
    /// nichts hinaus (Spec `instanz-kopplung`).
    ZertifikatPasstNicht,
}

impl std::fmt::Display for SendError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SendError::Netz(t) => write!(f, "nicht erreichbar: {t}"),
            SendError::Abgelehnt(s, t) if t.is_empty() => write!(f, "abgelehnt ({s})"),
            SendError::Abgelehnt(s, t) => write!(f, "abgelehnt ({s}): {t}"),
            SendError::AntwortUngueltig(t) => write!(f, "Antwort ungültig: {t}"),
            SendError::ZertifikatGewechselt | SendError::ZertifikatPasstNicht => {
                f.write_str(repo::ZERTIFIKAT_PASST_NICHT)
            }
        }
    }
}

/// Eine geprüfte Antwort des Gegenübers.
#[derive(Debug)]
pub struct VerifiedAntwort<T> {
    pub wert: T,
    /// Uhr des Gegenübers minus unsere, in Sekunden.
    pub uhr_abweichung_s: i64,
    /// Das geprüfte Antworttoken, für [`signatur::is_pq_beleg`].
    pub token: String,
}

/// Schickt eine signierte Anfrage an das Gegenüber und prüft dessen signierte Antwort.
pub async fn send_signed<A: Serialize, T: DeserializeOwned>(
    pool: &SqlitePool,
    identitaet: &Identitaet,
    kopplung: &KopplungZeile,
    pfad: &str,
    anfrage: &A,
) -> Result<VerifiedAntwort<T>, SendError> {
    send_signed_bis(pool, identitaet, kopplung, pfad, anfrage, ANTWORT_MAX).await
}

/// Wie [`send_signed`], mit eigener Lesegrenze der Antwort (Abgleich, LLH-1492).
///
/// Direktkopplung (LLH-1497, design.md D3): Zeigt die Gegenstelle ein anderes als das beglaubigte
/// Zertifikat, bricht der Versand vor dem Senden ab; dann holt [`bestaetige_zertifikat`] eine
/// signierte Aussage ohne Nutzdaten ein, und nur wenn sie das gezeigte Zertifikat nennt, geht die
/// Anfrage einmal neu hinaus.
pub async fn send_signed_bis<A: Serialize, T: DeserializeOwned>(
    pool: &SqlitePool,
    identitaet: &Identitaet,
    kopplung: &KopplungZeile,
    pfad: &str,
    anfrage: &A,
    antwort_max: usize,
) -> Result<VerifiedAntwort<T>, SendError> {
    match send_signed_einmal(identitaet, kopplung, pfad, anfrage, antwort_max).await {
        Err(SendError::ZertifikatGewechselt) => {}
        sonst => return sonst,
    }
    // Kann die Gegenstelle keine gültige Aussage liefern (unsigniert, abgelehnt), passt das
    // gezeigte Zertifikat nicht; nur ein Netzfehler bleibt einer (Spec „Fremdes Zertifikat“).
    let neu = match bestaetige_zertifikat(identitaet, kopplung).await {
        Ok(neu) => neu,
        Err(SendError::Netz(t)) => return Err(SendError::Netz(t)),
        Err(_) => return Err(SendError::ZertifikatPasstNicht),
    };
    if let Err(e) = save_neues_zertifikat(pool, kopplung, &neu).await {
        return Err(SendError::Netz(format!(
            "Zertifikat nicht gespeichert: {e}"
        )));
    }
    let mut k = kopplung.clone();
    k.tls_zertifikat = Some(neu);
    match send_signed_einmal(identitaet, &k, pfad, anfrage, antwort_max).await {
        Err(SendError::ZertifikatGewechselt) => Err(SendError::ZertifikatPasstNicht),
        sonst => sonst,
    }
}

/// Pfad der signierten Aussage über das TLS-Zertifikat (design.md D3).
pub const ZERTIFIKAT_PFAD: &str = "/api/instance/certificate";

/// Antwort auf `POST /api/instance/certificate`: der Fingerabdruck des Zertifikats, das die
/// erreichte Seite gerade zeigt, von ihr signiert.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ZertifikatAussage {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tls_zertifikat: Option<String>,
}

/// Holt über eine Verbindung ohne Pin eine signierte Aussage über das Zertifikat der Gegenstelle
/// ein (leere Anfrage, keine Nutzdaten). Passt die Aussage zum gesehenen Zertifikat, wird sie als
/// neuer Pin gespeichert und in die Admin-Spur geschrieben (Spec `instanz-kopplung`, „Ein neues
/// Zertifikat wird vor den Nutzdaten bestätigt“).
async fn bestaetige_zertifikat(
    identitaet: &Identitaet,
    kopplung: &KopplungZeile,
) -> Result<String, SendError> {
    let client = super::zertifikat::build_client(None).map_err(SendError::Netz)?;
    let (antwort, gesehen) = send_signed_mit::<_, ZertifikatAussage>(
        &client,
        identitaet,
        kopplung,
        ZERTIFIKAT_PFAD,
        &serde_json::json!({}),
        ANTWORT_MAX,
    )
    .await?;
    match (antwort.wert.tls_zertifikat, gesehen) {
        (Some(a), Some(g)) if a == g => Ok(g),
        _ => Err(SendError::ZertifikatPasstNicht),
    }
}

/// Speichert einen per [`bestaetige_zertifikat`] neu beglaubigten Pin samt Spur, wenn er sich
/// geändert hat. Aufgerufen von den Läufen, die den Pool kennen.
pub async fn save_neues_zertifikat(
    pool: &sqlx::SqlitePool,
    kopplung: &KopplungZeile,
    neu: &str,
) -> Result<(), AppError> {
    if kopplung.tls_zertifikat.as_deref() == Some(neu) {
        return Ok(());
    }
    // Die Verbindung vor der Spur zurückgeben: der Pool kann eine einzige sein.
    let orgs = {
        let mut conn = pool.acquire().await?;
        repo::save_tls_zertifikat(&mut conn, kopplung.id, Some(neu)).await?;
        repo::list_orgs_aktiv(&mut conn, kopplung.id).await?
    };
    schreibe_zertifikat_spur(pool, kopplung, &orgs).await;
    Ok(())
}

/// Spur „Zertifikat gewechselt“ in jeder aktiven Org der Kopplung.
async fn schreibe_zertifikat_spur(
    pool: &sqlx::SqlitePool,
    kopplung: &KopplungZeile,
    orgs: &[repo::OrgZeile],
) {
    for o in orgs {
        crate::auth::admin_audit::schreibe_ohne_akteur(
            pool,
            crate::auth::admin_audit::AdminAktion::InstanzZertifikatGewechselt,
            o.org_id,
            &kopplung.gegenueber_name,
            crate::auth::admin_audit::Ziel::Instanz(&kopplung.gegenueber_name),
            Some(build_angaben_gegenstelle(kopplung, &o.fremde_org_name)),
            None,
        )
        .await;
    }
}

/// Sucht die Gegenstelle einer Direktkopplung im LAN unter neuer Adresse (LLH-1497, design.md
/// D6). Eine Adresse gilt erst, wenn dort die signierte Aussage über das Zertifikat kommt; dann
/// liefert sie Adresse und beglaubigten Fingerabdruck. Gespeichert wird erst in
/// [`uebernimm_adresse`], außerhalb der Frist (LLH-2181).
/// `Err(Some(fehler))`: eine Adresse antwortete, aber nicht gültig; `Err(None)`: nichts gefunden.
async fn finde_neue_adresse(
    pool: &SqlitePool,
    identitaet: &Identitaet,
    kopplung: &KopplungZeile,
) -> Result<Result<(String, String), Option<SendError>>, AppError> {
    // Die Proben enden vor der Frist des Jobs, damit der Grund einer ungültigen Antwort nicht mit
    // einer hängenden Adresse verfällt (LLH-2235).
    let proben_ende = tokio::time::Instant::now() + AUFLOESEN_MAX - PROBEN_RESERVE;
    if !super::entdeckung::is_an(pool).await? {
        return Ok(Err(None));
    }
    // Nur Ankündigungen mit Kennung UND Fingerabdruck der Gegenstelle: eine gefälschte mit
    // fremdem Schlüssel kommt gar nicht erst in Frage (die Aussage prüft ohnehin die Signatur).
    // Mit diesem Schlüssel signierte Adressen zuerst, die neueste Ankündigung zuerst (LLH-2341).
    let Some(schluessel) = super::basis32::parse_b64(&kopplung.gegenueber_schluessel)
        .and_then(|b| <[u8; 32]>::try_from(b).ok())
    else {
        return Ok(Err(None));
    };
    let gefunden = super::entdeckung::suche_kennung(
        pool,
        &kopplung.gegenueber_kennung,
        &schluessel,
        super::entdeckung::SUCHDAUER,
    )
    .await?;
    let mut offen = gefunden
        .iter()
        .filter_map(|a| normalize_adresse(a).ok())
        .filter(|a| kopplung.gegenueber_adresse.as_deref() != Some(a.as_str()))
        .collect::<Vec<String>>()
        .into_iter();
    // Gestaffelt parallel (LLH-2235): die nächste Probe startet, sobald eine scheitert, spätestens
    // nach `PROBE_STAFFEL`; die erste gültige gewinnt, die übrigen fallen mit `laufend` weg. Eine
    // hängende Adresse hält so die übrigen nicht auf.
    let probe = |adresse: String| {
        let mut k = kopplung.clone();
        k.gegenueber_adresse = Some(adresse.clone());
        async move {
            match bestaetige_zertifikat(identitaet, &k).await {
                Ok(fp) => Ok((adresse, fp)),
                Err(e) => Err(e),
            }
        }
    };
    let mut laufend = futures::stream::FuturesUnordered::new();
    laufend.extend(offen.next().map(probe));
    let mut letzter = None;
    while !laufend.is_empty() {
        tokio::select! {
            Some(ergebnis) = futures::StreamExt::next(&mut laufend) => match ergebnis {
                Ok(gefunden) => return Ok(Ok(gefunden)),
                Err(e) => {
                    // Der Grund einer Adresse, die geantwortet hat, geht dem einer unerreichbaren
                    // vor: eine hängende Adresse überdeckt ihn sonst (LLH-2235).
                    if letzter.is_none() || !matches!(e, SendError::Netz(_)) {
                        letzter = Some(e);
                    }
                    laufend.extend(offen.next().map(probe));
                }
            },
            () = tokio::time::sleep(PROBE_STAFFEL), if offen.len() > 0 => {
                laufend.extend(offen.next().map(probe));
            }
            () = tokio::time::sleep_until(proben_ende) => break,
        }
    }
    Ok(Err(letzter))
}

/// Abstand, nach dem das Neuauflösen die nächste Adresse probt, auch wenn die vorige noch nicht
/// geantwortet hat (LLH-2235).
pub const PROBE_STAFFEL: Duration = Duration::from_millis(250);

/// So lange vor [`AUFLOESEN_MAX`] enden die Proben und geben den letzten Grund zurück (LLH-2235).
const PROBEN_RESERVE: Duration = Duration::from_millis(500);

/// Speichert die per [`finde_neue_adresse`] signiert bestätigte Adresse samt Pin und schreibt sie in
/// die Spur jeder aktiven Org. Läuft nicht unter der Frist des Neuauflösens, damit ein Abbruch nie
/// eine Adresse ohne Pin und Spur hinterlässt (LLH-2181). Adresse und Pin in einer Transaktion und
/// nur, solange die Kopplung noch so steht wie beim Start des Jobs; sonst `None`, ohne Spur
/// (LLH-2235).
async fn uebernimm_adresse(
    pool: &SqlitePool,
    kopplung: &KopplungZeile,
    adresse: String,
    fp: String,
) -> Result<Option<KopplungZeile>, AppError> {
    let mut k = kopplung.clone();
    k.gegenueber_adresse = Some(adresse.clone());
    let pin_neu = kopplung.tls_zertifikat.as_deref() != Some(fp.as_str());
    // Die Verbindung vor der Spur zurückgeben: der Pool kann eine einzige sein.
    let orgs = {
        let mut tx = pool.begin().await?;
        if !repo::save_adresse(&mut tx, kopplung, &adresse).await? {
            return Ok(None);
        }
        if pin_neu {
            repo::save_tls_zertifikat(&mut tx, kopplung.id, Some(&fp)).await?;
        }
        let orgs = repo::list_orgs_aktiv(&mut tx, kopplung.id).await?;
        tx.commit().await?;
        orgs
    };
    if pin_neu {
        schreibe_zertifikat_spur(pool, kopplung, &orgs).await;
    }
    for o in orgs {
        admin_audit::schreibe_ohne_akteur(
            pool,
            AdminAktion::InstanzAdresseGeaendert,
            o.org_id,
            &kopplung.gegenueber_name,
            Ziel::Instanz(&kopplung.gegenueber_name),
            Some(build_angaben_gegenstelle(&k, &o.fremde_org_name)),
            None,
        )
        .await;
    }
    k.tls_zertifikat = Some(fp);
    Ok(Some(k))
}

/// Höchstdauer von Suche und Proben eines Neuauflösens (LLH-2181); das Speichern danach zählt
/// nicht mit.
pub const AUFLOESEN_MAX: Duration = Duration::from_secs(10);

/// Laufende Neuauflösungen je (eigene Kennung, Kopplung): höchstens eine je Kopplung. Die eigene
/// Kennung gehört dazu, weil Tests mehrere Instanzen in einem Prozess fahren.
fn laufende_aufloesungen() -> &'static std::sync::Mutex<std::collections::HashSet<(String, i64)>> {
    static L: std::sync::OnceLock<std::sync::Mutex<std::collections::HashSet<(String, i64)>>> =
        std::sync::OnceLock::new();
    L.get_or_init(Default::default)
}

/// Gibt den Platz einer Neuauflösung frei, wenn ihr Job endet (auch bei Abbruch).
struct AufloesenPlatz((String, i64));

impl Drop for AufloesenPlatz {
    fn drop(&mut self) {
        laufende_aufloesungen()
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .remove(&self.0);
    }
}

/// Startet [`finde_neue_adresse`] als eigenen Job, wenn für die Kopplung keiner läuft; höchstens
/// [`AUFLOESEN_MAX`]. Gefunden und signiert bestätigt, meldet er sich gleich dort; antwortet eine
/// Adresse ungültig, steht ihr Grund an der Kopplung. Den Fehlversuch hat der Meldelauf schon
/// vermerkt.
fn start_aufloesen(pool: &SqlitePool, identitaet: Identitaet, kopplung: KopplungZeile) {
    let schluessel = (identitaet.kennung.clone(), kopplung.id);
    let frei = laufende_aufloesungen()
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .insert(schluessel.clone());
    if !frei {
        return;
    }
    let platz = AufloesenPlatz(schluessel);
    let pool = pool.clone();
    tokio::spawn(async move {
        let _platz = platz;
        let gefunden = tokio::time::timeout(
            AUFLOESEN_MAX,
            finde_neue_adresse(&pool, &identitaet, &kopplung),
        )
        .await;
        match gefunden {
            Ok(Ok(Ok((adresse, fp)))) => {
                let neu = match uebernimm_adresse(&pool, &kopplung, adresse, fp).await {
                    Ok(Some(neu)) => neu,
                    Ok(None) => {
                        tracing::info!(
                            kopplung = kopplung.id,
                            "Kopplung seit Beginn des Neuauflösens geändert; Adresse verworfen"
                        );
                        return;
                    }
                    Err(e) => {
                        tracing::warn!(kopplung = kopplung.id, fehler = %e, "Neue Adresse nicht gespeichert");
                        return;
                    }
                };
                if let Err(e) = Box::pin(melden_einmal_mit(&pool, &neu, false)).await {
                    tracing::warn!(kopplung = kopplung.id, fehler = %e, "Meldung nach Neuauflösen gescheitert");
                }
            }
            Ok(Ok(Err(Some(probe)))) => {
                if let Ok(mut conn) = pool.acquire().await {
                    let _ =
                        repo::save_letzter_fehler(&mut conn, &kopplung, &probe.to_string()).await;
                }
            }
            Ok(Ok(Err(None))) => {}
            Ok(Err(e)) => {
                tracing::warn!(kopplung = kopplung.id, fehler = %e, "Neuauflösen gescheitert");
            }
            Err(_) => {
                tracing::info!(kopplung = kopplung.id, "Neuauflösen nach Frist beendet");
            }
        }
    });
}

async fn send_signed_einmal<A: Serialize, T: DeserializeOwned>(
    identitaet: &Identitaet,
    kopplung: &KopplungZeile,
    pfad: &str,
    anfrage: &A,
    antwort_max: usize,
) -> Result<VerifiedAntwort<T>, SendError> {
    let client = match kopplung.art() {
        super::InstanzKopplungArt::Standard => client().clone(),
        super::InstanzKopplungArt::VorOrt => {
            // Ohne beglaubigten Pin geht über eine Direktkopplung nichts hinaus.
            let pin = kopplung
                .tls_zertifikat
                .as_deref()
                .ok_or(SendError::ZertifikatGewechselt)?;
            super::zertifikat::client(pin).map_err(SendError::Netz)?
        }
    };
    send_signed_mit(&client, identitaet, kopplung, pfad, anfrage, antwort_max)
        .await
        .map(|(a, _)| a)
}

/// Eine signierte Anfrage über `client`; liefert die geprüfte Antwort und den Fingerabdruck des
/// Zertifikats, über das sie kam (nur bei einem Client mit `tls_info`).
async fn send_signed_mit<A: Serialize, T: DeserializeOwned>(
    client: &reqwest::Client,
    identitaet: &Identitaet,
    kopplung: &KopplungZeile,
    pfad: &str,
    anfrage: &A,
    antwort_max: usize,
) -> Result<(VerifiedAntwort<T>, Option<String>), SendError> {
    let basis = kopplung
        .gegenueber_adresse
        .as_deref()
        .ok_or_else(|| SendError::Netz("keine Adresse".into()))?;
    let schluessel = kopplung
        .pruefschluessel()
        .ok_or_else(|| SendError::AntwortUngueltig("Schlüssel des Gegenübers unlesbar".into()))?;
    let body = serde_json::to_vec(anfrage).expect("Anfrage ist serialisierbar");
    let (token, jti) = signatur::sign_anfrage(
        identitaet,
        &AnfrageDraft {
            ziel_kennung: &kopplung.gegenueber_kennung,
            methode: "POST",
            pfad,
            body: &body,
        },
        Utc::now().timestamp(),
        kopplung.is_hybrid(),
    );
    let resp = client
        .post(format!("{basis}{pfad}"))
        .header(reqwest::header::AUTHORIZATION, format!("{SCHEMA} {token}"))
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| {
            if super::zertifikat::is_passt_nicht(&e) {
                SendError::ZertifikatGewechselt
            } else {
                SendError::Netz(e.without_url().to_string())
            }
        })?;
    let gesehen = super::zertifikat::gesehen(&resp);
    let status = resp.status().as_u16();
    let antwort_token = resp
        .headers()
        .get(ANTWORT_KOPF)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let rumpf = crate::http_begrenzt::lies_begrenzt(resp, antwort_max)
        .await
        .map_err(|e| SendError::Netz(e.to_string()))?;
    let Some(antwort_token) = antwort_token else {
        return Err(deute_unsigniert(pfad, status, fehlertext(&rumpf)));
    };
    let jetzt = Utc::now().timestamp();
    let claims = signatur::verify_antwort(
        &antwort_token,
        &schluessel,
        &kopplung.gegenueber_kennung,
        &identitaet.kennung,
        &jti,
        status,
        &rumpf,
        jetzt,
    )
    .map_err(|e| SendError::AntwortUngueltig(e.to_string()))?;
    if !(200..300).contains(&status) {
        return Err(SendError::Abgelehnt(status, fehlertext(&rumpf)));
    }
    let wert = serde_json::from_slice(&rumpf)
        .map_err(|e| SendError::AntwortUngueltig(format!("Body unlesbar: {e}")))?;
    Ok((
        VerifiedAntwort {
            wert,
            uhr_abweichung_s: claims.iat.saturating_sub(jetzt),
            token: antwort_token,
        },
        gesehen,
    ))
}

/// Prüft die Listen einer Meldung gegen [`ORGS_MAX`] (gezählt vor dem Entdoppeln) und
/// entdoppelt sie: je Org-Kennung zählt der erste Eintrag.
fn dedupe_anfrage(anfrage: &MeldenAnfrage) -> Result<(Vec<&MeldenOrg>, Vec<&str>), AppError> {
    if anfrage.orgs.len() > ORGS_MAX || anfrage.widerrufen.len() > ORGS_MAX {
        return Err(AppError::Validation(format!(
            "Eine Meldung darf höchstens {ORGS_MAX} Orgs und {ORGS_MAX} Widerrufe nennen."
        )));
    }
    if anfrage.stammdaten_arten.len() > stammdaten::ARTEN_MAX
        || anfrage
            .age_empfaenger
            .as_ref()
            .is_some_and(|a| a.len() > AGE_EMPFAENGER_MAX)
        || anfrage
            .age_empfaenger_pq
            .as_ref()
            .is_some_and(|a| a.len() > AGE_EMPFAENGER_PQ_MAX)
        || anfrage
            .schluessel_pq
            .as_ref()
            .is_some_and(|a| a.len() > super::hybrid::MLDSA65_OEFFENTLICH_B64)
    {
        return Err(AppError::Validation(
            "Stammdatenarten oder age-Empfänger über der Grenze.".into(),
        ));
    }
    let mut gesehen = std::collections::HashSet::new();
    let orgs = anfrage
        .orgs
        .iter()
        .filter(|o| gesehen.insert(o.org.as_str()))
        .collect();
    let mut gesehen = std::collections::HashSet::new();
    let widerrufen = anfrage
        .widerrufen
        .iter()
        .map(String::as_str)
        .filter(|w| gesehen.insert(*w))
        .collect();
    Ok((orgs, widerrufen))
}

/// Prüft die Listen einer Antwort gegen [`ORGS_MAX`] und [`unterschrift::LIEFERUNGEN_MAX`] (über
/// alle Orgs zusammen). Eine
/// Org doppelt macht die Antwort ungültig, statt entdoppelt zu werden: sonst entschiede die
/// Reihenfolge, ob ein Widerruf gilt.
fn check_antwort(antwort: &MeldenAntwort) -> Result<(), String> {
    if antwort.orgs.len() > ORGS_MAX {
        return Err(format!("mehr als {ORGS_MAX} Orgs in der Antwort"));
    }
    let lieferungen: usize = antwort.orgs.iter().map(|o| o.unterschrift.len()).sum();
    if lieferungen > unterschrift::LIEFERUNGEN_MAX {
        return Err(format!(
            "mehr als {} Unterschriftsschlüssel in der Antwort",
            unterschrift::LIEFERUNGEN_MAX
        ));
    }
    let stammdaten: usize = antwort.orgs.iter().map(|o| o.stammdaten.len()).sum();
    if stammdaten > stammdaten::STAMMDATEN_MAX + stammdaten::ABHAENGIGE_MAX {
        return Err("zu viele Stammdaten in der Antwort".into());
    }
    // Bestand (LLH-1871): Schlüssel-ids über alle Orgs, Arten je Org, Stammdaten-Schlüssel über
    // alle Orgs.
    let bestand: usize = antwort
        .orgs
        .iter()
        .filter_map(|o| o.unterschrift_bestand.as_ref())
        .map(Vec::len)
        .sum();
    if bestand > unterschrift::BESTAND_MAX {
        return Err(format!(
            "mehr als {} Schlüssel im Bestand der Antwort",
            unterschrift::BESTAND_MAX
        ));
    }
    let listen = antwort
        .orgs
        .iter()
        .filter_map(|o| o.stammdaten_bestand.as_ref());
    if listen.clone().any(|l| l.len() > stammdaten::ARTEN_MAX) {
        return Err("zu viele Arten im Bestand der Stammdaten".into());
    }
    let schluessel: usize = listen.flatten().map(|b| b.schluessel.len()).sum();
    if schluessel > stammdaten_bestand::BESTAND_STAMMDATEN_MAX {
        return Err("zu viele Schlüssel im Bestand der Stammdaten".into());
    }
    // Jede Spalte einer Zeile wird in `stammdaten::uebernehmen` ins Objekt geschrieben; eine Zahl
    // oder ein Text dort ließe das in Panik geraten (LLH-2184).
    if antwort
        .orgs
        .iter()
        .flat_map(|o| o.stammdaten.iter())
        .any(|l| l.daten.as_ref().is_some_and(|d| !d.is_object()))
    {
        return Err("Stammdaten-Zeile ohne Objekt".into());
    }
    let unterlisten_zu_lang = antwort
        .orgs
        .iter()
        .flat_map(|o| o.stammdaten.iter())
        .filter_map(|l| l.daten.as_ref()?.get("unterlisten")?.as_object())
        .flat_map(|m| m.values())
        .any(|v| {
            v.as_array()
                .is_some_and(|a| a.len() > stammdaten::UNTERLISTE_MAX)
        });
    if unterlisten_zu_lang {
        return Err("Unterliste in den Stammdaten über der Grenze".into());
    }
    let mut gesehen = std::collections::HashSet::new();
    if !antwort.orgs.iter().all(|o| gesehen.insert(o.org.as_str())) {
        return Err("eine Org doppelt in der Antwort".into());
    }
    Ok(())
}

// ── Meldende Seite ───────────────────────────────────────────────────────────────────────────

/// Meldet sich einmal bei einer Kopplung, in der diese Instanz sich meldet, und übernimmt die
/// Antwort. `widerrufen` sind Org-Zuordnungen, die hier gerade widerrufen wurden und deren
/// Widerruf mitgehen soll (sie sind schon nicht mehr aktiv). Fehler landen an der Kopplung, nicht
/// beim Aufrufer.
pub async fn melden_einmal(pool: &SqlitePool, kopplung: &KopplungZeile) -> Result<(), AppError> {
    melden_einmal_mit(pool, kopplung, true).await
}

/// Die Sperre des Hubs am Push-Relais aus seiner Meldeantwort (LLH-2074), wie die meldende Seite
/// sie speichert. Ein kanonischer Zeitpunkt (ADR-0012) gilt wie gemeldet. Einen anderen Wert (ein
/// fehlerhafter oder fremder Hub) verschluckt sie nicht: die Sperre gilt, mit dem schon
/// gespeicherten Zeitpunkt oder sonst `jetzt`, damit der Wert nicht bei jeder Meldung springt.
fn sperrzeit_uebernehmen(
    kopplung: &KopplungZeile,
    gemeldet: Option<&str>,
    jetzt: &str,
) -> Option<String> {
    let gemeldet = gemeldet?;
    if crate::zeit::parse_streng(gemeldet).is_some() {
        return Some(gemeldet.to_string());
    }
    match &kopplung.gegenueber_ios_push_gesperrt_seit {
        Some(bisher) => Some(bisher.clone()),
        None => {
            tracing::warn!(
                kopplung_id = kopplung.id,
                "iOS-Push-Sperre des Gegenübers ohne gültigen Zeitpunkt; gilt ab jetzt"
            );
            Some(jetzt.to_string())
        }
    }
}

/// Wie [`melden_einmal`]; `aufloesen` erlaubt höchstens ein Neuauflösen der Adresse je Lauf, damit
/// zwei angekündigte Adressen einander nicht ohne Ende ablösen (LLH-1497, Review).
async fn melden_einmal_mit(
    pool: &SqlitePool,
    kopplung: &KopplungZeile,
    aufloesen: bool,
) -> Result<(), AppError> {
    let identitaet = identitaet::load_or_create(pool)
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?;
    // Stammdaten (LLH-1493): was diese Instanz empfangen kann; ändert es sich, beginnt die
    // Nachlieferung bei 0. Je Org nur die Quelle (älteste Zuordnung) bekommt Stammdaten.
    let age = stammdaten::geheimnis::load_or_create_age(pool).await?;
    let datentraeger = stammdaten::geheimnis::is_datentraeger_bestaetigt(pool).await?;
    let kennzeichen = stammdaten::empfangs_kennzeichen(datentraeger);
    let mut checksums: std::collections::HashMap<i64, String> = Default::default();
    let quellen: Vec<i64> = crate::write_retry!(pool, |conn| {
        let mut quellen = Vec::new();
        checksums.clear();
        for o in repo::list_orgs_aktiv(conn, kopplung.id).await? {
            if stammdaten::herkunft::find_quelle(conn, o.org_id).await? == Some(o.id) {
                repo::save_stammdaten_kennzeichen(conn, o.id, &kennzeichen).await?;
                quellen.push(o.id);
                // Prüfsumme der übernommenen Zeilen (LLH-1871, design.md D3 der Change
                // `n2ge2224-reste-nach-restore-abraeumen`).
                let herkunft = stammdaten_bestand::load_herkunft(conn, o.id).await?;
                checksums.insert(o.id, stammdaten_bestand::checksum(&herkunft));
            } else if kopplung.art().traegt(super::Fluss::Stammdaten) {
                // Über eine Direktkopplung fließen nie Stammdaten (LLH-1497): kein Hinweis dort.
                repo::add_stammdaten_hinweise(
                    conn,
                    o.id,
                    &[
                        "Stammdaten dieser Org kommen schon aus einer anderen Kopplung."
                            .to_string(),
                    ],
                )
                .await?;
            }
        }
        Ok(quellen)
    })?;
    let (aktiv, offen) = {
        let mut conn = pool.acquire().await?;
        let mut offen = repo::list_orgs_widerruf_offen(&mut conn, kopplung.id).await?;
        // Mehr offene Widerrufe, als eine Meldung tragen darf, gehen in Portionen: Als gemeldet
        // gilt nur, was hier mitgeht, der Rest folgt mit der nächsten Meldung (LLH-2019). Die
        // aktiven Zuordnungen begrenzt schon `repo::check_org_platz`.
        offen.truncate(ORGS_MAX);
        (repo::list_orgs_aktiv(&mut conn, kopplung.id).await?, offen)
    };
    // Führung je Einsatz (LLH-1491, D3): Akten seit der letzten Quittung des Gegenübers.
    let fuehrung_an = super::fuehrung::is_enabled(pool).await?;
    // Über eine widerrufene Kopplung, die sich nur noch meldet, um den Widerruf zu überbringen,
    // gehen keine Akten (LLH-2231). Ihre Stände reisen unverändert mit: Ein Gegenüber, das den
    // Widerruf noch nicht kennt, sieht dann nichts Neues und setzt nichts zurück.
    let (is_fuehrung_aktiv, fuehrung_ausgang, fuehrung_gesendet, fuehrung_empfangen) =
        if fuehrung_an {
            crate::write_retry!(pool, |conn| {
                fuehrung_repo::ensure_akten(conn).await?;
                let (gesendet, empfangen) =
                    fuehrung_repo::load_kopplung_staende(conn, kopplung.id).await?;
                let is_aktiv = repo::is_aktiv_mit_zuordnung(conn, kopplung.id).await?;
                let ausgang = if is_aktiv {
                    fuehrung_austausch::build_ausgang(
                        conn,
                        kopplung,
                        gesendet,
                        fuehrung_austausch::MELDUNG_BYTES,
                    )
                    .await?
                } else {
                    fuehrung_austausch::Ausgang::default()
                };
                Ok((is_aktiv, ausgang, gesendet, empfangen))
            })?
        } else {
            (false, fuehrung_austausch::Ausgang::default(), 0, 0)
        };
    // Höchster Stand, den diese Meldung abdeckt: Mehr darf das Gegenüber nicht quittieren
    // (LLH-1672); sonst fiele, was wegen `AKTEN_MAX` oder des Budgets hier blieb.
    let gesendet_hoechst = fuehrung_ausgang.bis.max(fuehrung_gesendet);
    // Auch die meldende Seite liefert ihre Schlüssel (LLH-1678, design.md D6): über eine
    // Direktkopplung samt den übernommenen, mit Grundstock; an den Hub nur die hier registrierten,
    // dort warten sie auf die Bestätigung eines Admins.
    let mut schluessel_aus: Vec<(Vec<UnterschriftSchluesselLieferung>, Option<i64>)> =
        Vec::with_capacity(aktiv.len());
    {
        let vor_ort = kopplung.art() == super::InstanzKopplungArt::VorOrt;
        let mut conn = pool.acquire().await?;
        let mut bytes = UNTERSCHRIFT_ANFRAGE_BYTES;
        for o in &aktiv {
            let weiter = if vor_ort {
                unterschrift::Weiter::AusserZuordnung(o.id)
            } else {
                unterschrift::Weiter::NurLokal
            };
            let mut lieferung = unterschrift::nachlieferung(
                &mut conn,
                o.org_id,
                o.unterschrift_gesendet_bis,
                unterschrift::LIEFERUNGEN_MAX,
                weiter,
            )
            .await?;
            let mut n = 0;
            for l in &lieferung {
                let b = serde_json::to_vec(l).map_or(usize::MAX, |v| v.len());
                if b > bytes {
                    break;
                }
                bytes -= b;
                n += 1;
            }
            lieferung.truncate(n);
            let bis = if vor_ort {
                Some(unterschrift::load_hoechster_stand(&mut conn, o.org_id).await?)
            } else {
                None
            };
            schluessel_aus.push((lieferung, bis));
        }
    }
    let anfrage = MeldenAnfrage {
        name: super::name().to_string(),
        softwarestand: super::softwarestand().to_string(),
        protokoll: PROTOKOLL,
        orgs: aktiv
            .iter()
            .zip(schluessel_aus)
            .map(|(o, (unterschrift, grundstock_bis))| MeldenOrg {
                org: o.fremde_org_kennung.clone(),
                unterschrift_stand: o.unterschrift_stand,
                stammdaten_stand: if quellen.contains(&o.id) {
                    o.stammdaten_stand
                } else {
                    -1
                },
                unterschrift,
                unterschrift_grundstock_bis: grundstock_bis,
                stammdaten_checksum: checksums.get(&o.id).cloned(),
            })
            .collect(),
        widerrufen: offen.iter().map(|o| o.fremde_org_kennung.clone()).collect(),
        stammdaten_arten: stammdaten::eigene_arten(),
        age_empfaenger: Some(age.klassisch.to_public().to_string()),
        age_empfaenger_pq: Some(age.pq.to_public().to_string()),
        datentraeger_verschluesselt: datentraeger,
        fuehrung: fuehrung_ausgang.akten,
        fuehrung_bis: fuehrung_empfangen,
        fuehrung_gesendet_bis: fuehrung_gesendet,
        tls_zertifikat: kopplung.tls_zertifikat.clone(),
        rolle_mitarbeit: rolle_mitarbeit_melden(),
        rollen_rechte: rollen_rechte_melden(),
        rollen_lesen: rollen_lesen_melden(),
        helfer_vermittlung: crate::helfer::vermittlung::is_aktiv(),
        helfer_sichtung: crate::helfer::vermittlung::sichtung::is_aktiv(),
        fuehrung_an: Some(fuehrung_an),
        schluessel_pq: Some(identitaet.oeffentlich_pq_b64()),
    };
    let jetzt = crate::zeit::jetzt();
    let ergebnis =
        send_signed::<_, MeldenAntwort>(pool, &identitaet, kopplung, MELDEN_PFAD, &anfrage).await;
    let antwort = match ergebnis.and_then(|a| match check_antwort(&a.wert) {
        Ok(()) => Ok(a),
        Err(grund) => Err(SendError::AntwortUngueltig(grund)),
    }) {
        Ok(a) => a,
        Err(f) => {
            // Direktkopplung nicht erreichbar: die Gegenstelle im LAN unter ihrer Kennung suchen
            // (LLH-1497, Spec `instanz-entdeckung`), in einem eigenen Job, damit der Meldelauf die
            // übrigen Kopplungen nicht warten lässt (LLH-2181). Erst den Fehlschlag speichern:
            // der Job schreibt nur, solange `fehlversuche > 0` gilt, und sein Ergebnis darf der
            // Meldelauf nicht überschreiben (LLH-2235).
            tracing::warn!(kopplung = kopplung.id, fehler = %f, "Meldung bei gekoppelter Instanz gescheitert");
            save_fehlschlag(pool, kopplung, &f.to_string()).await?;
            if aufloesen
                && matches!(f, SendError::Netz(_))
                && kopplung.art() == super::InstanzKopplungArt::VorOrt
            {
                start_aufloesen(pool, identitaet.clone(), kopplung.clone());
            }
            return Ok(());
        }
    };
    let antwort_token = antwort.token;
    let a = antwort.wert;
    // Bleibt mehr Führung, als in diese Meldung passte, meldet sie sich gleich wieder (D3).
    // Eigener Rest nur, wenn das Gegenüber quittiert hat (sonst hörte ein Gegenüber ohne Schalter
    // die Meldung jede fünf Sekunden).
    // Quittung des Gegenübers, höchstens bis zum Stand, den diese Meldung abdeckte (LLH-1672).
    let quittung = a.fuehrung_bis.min(gesendet_hoechst);
    let fortschritt = quittung > fuehrung_gesendet;
    // Nur über eine aktive Kopplung (LLH-2231): Ein widerrufenes Gegenüber setzte sonst mit
    // `fuehrung_mehr` die nächste Meldung sofort an. Wirksam wird das, solange Widerrufe offen
    // bleiben (mehr als `ORGS_MAX`); danach ist die Kopplung nicht mehr fällig.
    let naechste =
        if is_fuehrung_aktiv && ((fuehrung_ausgang.mehr && fortschritt) || a.fuehrung_mehr) {
            jetzt.clone()
        } else {
            add_sekunden(&jetzt, abstand_s() as i64).unwrap_or(jetzt.clone())
        };
    // Sperre des Hubs am Push-Relais (LLH-2074): nur kanonisch gespeichert (ADR-0012).
    let ios_push_gesperrt_seit =
        sperrzeit_uebernehmen(kopplung, a.ios_push_gesperrt_seit.as_deref(), &jetzt);
    let sperre_geaendert = ios_push_gesperrt_seit != kopplung.gegenueber_ios_push_gesperrt_seit;
    let mut abgelehnt_alle = Vec::new();
    let mut vom_gegenueber_widerrufen = Vec::new();
    let mut stammdaten_geaendert: Vec<i64> = Vec::new();
    // Orgs, deren Zahl offener Einsatzvorschläge am Hub sich geändert hat (LLH-1679).
    let mut vorschlaege_geaendert: Vec<i64> = Vec::new();
    let mut sitzungen_beendet: Vec<String> = Vec::new();
    let mut fuehrung_folgen = Vec::new();
    let mut nicht_gefuehrt_alle: Vec<(repo::OrgZeile, unterschrift::NichtGefuehrt)> = Vec::new();
    let mut einstellungen_wechsel: Vec<(repo::OrgZeile, org_einstellungen::SpurWechsel)> =
        Vec::new();
    // `(einsatz_id, person_id)` der Helfer, deren Personenposition der Abgleich gelöscht hat
    // (LLH-2162); live gemeldet nach dem Commit.
    let mut personen_geloescht: Vec<(i64, i64)> = Vec::new();
    crate::write_retry!(pool, |conn| {
        abgelehnt_alle.clear();
        nicht_gefuehrt_alle.clear();
        einstellungen_wechsel.clear();
        personen_geloescht.clear();
        vom_gegenueber_widerrufen.clear();
        stammdaten_geaendert.clear();
        vorschlaege_geaendert.clear();
        sitzungen_beendet.clear();
        fuehrung_folgen.clear();
        repo::mark_gesehen(
            conn,
            kopplung.id,
            &a.softwarestand,
            a.protokoll,
            Some(antwort.uhr_abweichung_s),
            &jetzt,
        )
        .await?;
        let pq = a
            .schluessel_pq
            .as_deref()
            .filter(|k| signatur::is_pq_beleg(&antwort_token, signatur::TYP_ANTWORT, k));
        repo::save_schluessel_pq(conn, kopplung.id, pq).await?;
        repo::save_faehigkeiten(
            conn,
            kopplung.id,
            a.hinweise,
            a.web_push,
            a.ios_push,
            ios_push_gesperrt_seit.as_deref(),
            a.rolle_mitarbeit,
        )
        .await?;
        repo::save_rollen_rechte(conn, kopplung.id, a.rollen_rechte).await?;
        repo::save_rollen_lesen(conn, kopplung.id, a.rollen_lesen).await?;
        repo::save_gegenueber_fuehrung(conn, kopplung.id, a.fuehrung_an).await?;
        let ids: Vec<i64> = offen.iter().map(|o| o.id).collect();
        repo::mark_widerruf_gemeldet(conn, &ids, &jetzt).await?;
        for oa in &a.orgs {
            let Some(o) = aktiv.iter().find(|o| o.fremde_org_kennung == oa.org) else {
                continue;
            };
            if oa.widerrufen {
                if let Some(einsaetze) =
                    repo::org_widerrufen(conn, o.id, None, &jetzt, true).await?
                {
                    vom_gegenueber_widerrufen.push(o.clone());
                    fuehrung_folgen.extend(
                        einsaetze
                            .into_iter()
                            .map(|einsatz_id| fuehrung_austausch::Folge::Kopf { einsatz_id }),
                    );
                }
                continue;
            }
            // Zahl offener Einsatzvorschläge am Hub (LLH-1679, ADR-0202).
            if kopplung.art().traegt(super::Fluss::Alarme)
                && repo::save_hub_vorschlaege(conn, o.id, oa.einsatzvorschlaege_offen).await?
            {
                vorschlaege_geaendert.push(o.org_id);
            }
            let ziel = unterschrift::Ziel {
                kopplung_org_id: o.id,
                org_id: o.org_id,
                fremde_org_kennung: &o.fremde_org_kennung,
                vor_ort: kopplung.art() == super::InstanzKopplungArt::VorOrt,
            };
            if let Some(q) = oa.unterschrift_quittung {
                repo::save_unterschrift_gesendet_bis(conn, o.id, q).await?;
            }
            // Über eine Direktkopplung wartet jeder nachgelieferte Schlüssel ohne Gegenzeichnung auf
            // einen Admin hier: Die erreichte Seite reicht auch Schlüssel weiter, die bei ihr ohne
            // Gegenzeichnung gelten (der erste eines Hubs), sie gingen sonst verloren (Review vor
            // dem PR, design.md D6).
            let pflicht = if ziel.vor_ort {
                unterschrift::GegenzeichnungPflicht::NurBestaetigung
            } else {
                unterschrift::GegenzeichnungPflicht::Pflicht
            };
            // Die Bestände gelten nur für die Stände, die diese Meldung nannte (Review LLH-1871):
            // vor den Lieferungen lesen, die sie selbst heben.
            let staende_vorher = repo::load_staende(conn, o.id).await?;
            for ab in unterschrift::accept_lieferungen_bis(
                conn,
                &ziel,
                &oa.unterschrift,
                None,
                pflicht,
                &jetzt,
            )
            .await?
            {
                abgelehnt_alle.push((o.clone(), ab));
            }
            let quelle = quellen.contains(&o.id);
            // Fristen und Ortungsschalter vor der Übernahme (LLH-2161): Was der Hub daran ändert,
            // steht danach in der Admin-Spur hier, mit ihm als Urheber. Vorher und nachher in
            // dieser Transaktion, damit auch eine vom Hub entfernte Zeile (Abräumen) zählt.
            let einstellungen_vorher = if quelle {
                Some(org_einstellungen::laden_oder_default(&mut *conn, o.org_id).await?)
            } else {
                None
            };
            let mut ergebnis = if quelle {
                stammdaten::uebernehmen::uebernehmen(conn, o, &oa.stammdaten, Some(&age)).await?
            } else {
                Default::default()
            };
            // Abräumen, was das Gegenüber nicht mehr führt (LLH-1871, design.md D2, D7): nach den
            // Lieferungen dieser Antwort, damit ein gelieferter Widerruf als solcher gilt.
            let weg =
                apply_bestaende(conn, o, oa, quelle, Some(&age), staende_vorher, &jetzt).await?;
            nicht_gefuehrt_alle.extend(weg.schluessel.into_iter().map(|n| (o.clone(), n)));
            if quelle {
                ergebnis.geaendert |= weg.ergebnis.geaendert;
                ergebnis
                    .deaktivierte_konten
                    .extend(weg.ergebnis.deaktivierte_konten);
                ergebnis.hinweise.extend(weg.ergebnis.hinweise);
                if weg.zeilen > 0 {
                    ergebnis
                        .hinweise
                        .push(hinweis_zeilen(weg.zeilen, &kopplung.gegenueber_name));
                }
                repo::save_stammdaten_stand(conn, o.id, o.stammdaten_stand, oa.stammdaten_bis)
                    .await?;
                repo::add_stammdaten_hinweise(conn, o.id, &ergebnis.hinweise).await?;
                for konto in &ergebnis.deaktivierte_konten {
                    sitzungen_beendet
                        .extend(crate::auth::session::konto_deaktiviert(conn, *konto).await?);
                }
                if ergebnis.geaendert {
                    stammdaten_geaendert.push(o.org_id);
                }
            }
            if let Some(vorher) = einstellungen_vorher {
                let nachher = org_einstellungen::laden_oder_default(&mut *conn, o.org_id).await?;
                // Endet mit dieser Übernahme die Personenortung („Auch Personen orten“ oder
                // „Ortung im Einsatz“ aus), verschwinden die Personen der laufenden Helfer wie am
                // Hub in derselben Transaktion von der Karte (LLH-2162). Nur beim Wechsel: ein
                // Abgleich, der den Schalter aus lässt, löscht nichts.
                if vorher.ortung_freigabe().personen && !nachher.ortung_freigabe().personen {
                    personen_geloescht.extend(
                        crate::helfer::position::personen_der_org_loeschen(conn, o.org_id).await?,
                    );
                }
                einstellungen_wechsel.extend(
                    org_einstellungen::spur_wechsel(
                        vorher.fristen(),
                        vorher.ortung_freigabe(),
                        &nachher,
                    )
                    .into_iter()
                    .map(|w| (o.clone(), w)),
                );
            }
        }
        // Ein Hinweis je Meldung: Ablehnung, nicht mehr geführte Schlüssel und Führung zusammen,
        // sonst ersetzte der letzte die übrigen (Review LLH-1871). Geschrieben nach der Führung.
        let mut hinweis = Vec::new();
        if let Some((_, ab)) = abgelehnt_alle.last() {
            hinweis.push(format!(
                "Unterschriftsschlüssel von {} ({}) abgelehnt: {}",
                ab.benutzer_name, ab.fingerabdruck, ab.grund
            ));
        }
        if !nicht_gefuehrt_alle.is_empty() {
            hinweis.push(hinweis_schluessel(
                nicht_gefuehrt_alle.len(),
                &kopplung.gegenueber_name,
            ));
        }
        // Spricht die Quelle zum ersten Mal Protokoll 3, liefert sie die Ursprungskennung mit
        // (LLH-1497, design.md D5): einmal von vorn, damit jede übernommene Zeile sie trägt.
        if kopplung
            .gegenueber_protokoll
            .is_some_and(|p| p < i64::from(super::PROTOKOLL_VOR_ORT))
            && a.protokoll >= super::PROTOKOLL_VOR_ORT
        {
            for id in &quellen {
                sqlx::query("UPDATE instanz_kopplung_org SET stammdaten_stand = 0 WHERE id = ?")
                    .bind(id)
                    .execute(&mut *conn)
                    .await?;
            }
        }
        // Die Führung nur über eine aktive Kopplung mit gültiger Zuordnung, wie in
        // `handle_meldung` (LLH-2231, Gegenrichtung zu LLH-2182): Nach dem eigenen Widerruf meldet
        // sich diese Seite weiter, bis er zugestellt ist, aber die Quittung des früheren
        // Gegenübers höbe sonst den Zähler und stempelte die Akten jeder anderen Kopplung neu.
        // Geprüft nach den Widerrufen dieser Antwort.
        if fuehrung_an && repo::is_aktiv_mit_zuordnung(conn, kopplung.id).await? {
            // Bruchstelle (D11): die letzte erfolgreiche Meldung VOR dieser.
            let eingang = fuehrung_austausch::apply_eingang(
                conn,
                kopplung,
                &a.fuehrung,
                kopplung.zuletzt_gesehen_at.as_deref(),
            )
            .await?;
            fuehrung_repo::save_kopplung_staende(conn, kopplung.id, Some(quittung), eingang.bis)
                .await?;
            // Rückschritt des Gegenübers (LLH-1708, D2): Seine Quittung liegt unter dem, was es
            // schon bestätigt hatte, es hat also Akten mit einer Sicherung verloren. 0 sagt ein
            // Gegenüber ohne Schalter oder vor LLH-1491 immer; das ist kein Rückschritt.
            if a.fuehrung_bis > 0 && a.fuehrung_bis < fuehrung_gesendet {
                fuehrung_repo::reset_gesendet_bis(conn, kopplung.id, a.fuehrung_bis).await?;
            }
            // Rückschritt des eigenen Zählers (D3): Wer selbst zurückgespielt wurde, hebt ihn über
            // die Quittung. Für diese Kopplung braucht es kein neues Stempeln (sie sendet ab dem
            // eigenen `gesendet_bis`), wohl aber für jede, in der diese Instanz erreichte Seite ist.
            fuehrung_austausch::repair_stand(conn, kopplung, a.fuehrung_bis).await?;
            if let Some(h) = &eingang.hinweis {
                hinweis.push(h.clone());
            }
            // Anhängen, nicht zuweisen (LLH-1855): Die Kopf-Folgen eines Widerrufs durch das
            // Gegenüber stehen schon in der Liste.
            fuehrung_folgen.extend(eingang.folgen);
        }
        // Ein Hinweis je Meldung: Schlüssel und Führung zusammen, das Feld hat einen Platz.
        if !hinweis.is_empty() {
            repo::set_hinweis(conn, kopplung.id, &hinweis.join(" ")).await?;
        }
        repo::update_zustand_nach_orgs(
            conn,
            kopplung.id,
            InstanzKopplungZustand::VomGegenueberWiderrufen,
        )
        .await?;
        // Der Meldeversuch gehört zur Meldung (LLH-1674): Klemmt er, gilt nichts davon, und die
        // nächste Meldung holt alles nach. Sonst stünden committete Wechsel ohne ihre Folgen.
        repo::save_meldeversuch(conn, kopplung.id, None, &naechste).await?;
        Ok(())
    })?;
    // Nach dem Commit kein `?` mehr vor den Folgen: Alarm, Benachrichtigung, Kopf-Ereignis und
    // Admin-Spur der übernommenen Akten.
    fuehrung_austausch::run_folgen(pool, kopplung, &fuehrung_folgen).await;
    if let Some(live) = stammdaten::live() {
        // Beginnt oder endet die Sperre des Hubs, holen offene Einsätze ihren Kopf neu (Band).
        if sperre_geaendert {
            super::spiegel::hinweis::sperre_melden(pool, live, kopplung.id).await;
        }
        for org_id in &stammdaten_geaendert {
            live.publiziere_stammdaten(*org_id);
        }
        for org_id in &vorschlaege_geaendert {
            live.publiziere_einsatzvorschlaege(*org_id);
        }
        for (einsatz_id, person_id) in &personen_geloescht {
            crate::ortung::publiziere_live(
                live,
                *einsatz_id,
                crate::ortung::Ortungsziel::Person(*person_id),
            );
        }
        live.melde_sitzung_ende(sitzungen_beendet);
    }

    for o in &vom_gegenueber_widerrufen {
        admin_audit::schreibe_ohne_akteur(
            pool,
            AdminAktion::InstanzKopplungVomGegenueberWiderrufen,
            o.org_id,
            &kopplung.gegenueber_name,
            Ziel::Instanz(&kopplung.gegenueber_name),
            Some(build_angaben_gegenstelle(kopplung, &o.fremde_org_name)),
            None,
        )
        .await;
    }
    for (o, n) in &nicht_gefuehrt_alle {
        let mut angaben = build_angaben_gegenstelle(kopplung, &o.fremde_org_name);
        angaben.fingerabdruck = Some(n.fingerabdruck.clone());
        angaben.grund = Some(format!("führt {} nicht mehr", kopplung.gegenueber_name));
        admin_audit::schreibe_ohne_akteur(
            pool,
            AdminAktion::UnterschriftWiderrufen,
            o.org_id,
            &kopplung.gegenueber_name,
            Ziel::Unterschrift(&n.benutzer_name),
            Some(angaben),
            None,
        )
        .await;
    }
    // Vom Hub übernommene Fristen und Ortungsschalter (LLH-2161): dieselben Aktionen wie beim
    // Ändern von Hand, als Urheber die Gegenstelle, in den Angaben dazu ihre Kennung und Org.
    for (o, w) in einstellungen_wechsel {
        let angaben = ZugangsAngaben {
            tage_vorher: w.angaben.as_ref().and_then(|a| a.tage_vorher),
            tage: w.angaben.as_ref().and_then(|a| a.tage),
            ..build_angaben_gegenstelle(kopplung, &o.fremde_org_name)
        };
        admin_audit::schreibe_ohne_akteur(
            pool,
            w.aktion,
            o.org_id,
            &kopplung.gegenueber_name,
            Ziel::Org(w.ziel),
            Some(angaben),
            None,
        )
        .await;
    }
    for (o, ab) in &abgelehnt_alle {
        let mut angaben = build_angaben_gegenstelle(kopplung, &o.fremde_org_name);
        angaben.fingerabdruck = Some(ab.fingerabdruck.clone());
        angaben.grund = Some(ab.grund.clone());
        admin_audit::schreibe_ohne_akteur(
            pool,
            AdminAktion::UnterschriftAbgelehnt,
            o.org_id,
            &kopplung.gegenueber_name,
            Ziel::Unterschrift(&ab.benutzer_name),
            Some(angaben),
            None,
        )
        .await;
    }
    Ok(())
}

/// Nimmt einen Bestand der Stammdaten in die Antwort auf, wenn er passt (LLH-1871, D5): in die
/// restlichen `bytes` und unter die restlichen `schluessel` der Antwort, die Grenze, die die
/// meldende Seite in [`check_antwort`] über alle Orgs prüft. Zählt beide herunter.
fn take_bestand(bestand: &[StammdatenBestand], bytes: &mut usize, schluessel: &mut usize) -> bool {
    let b = field_bytes(&bestand);
    let n: usize = bestand.iter().map(|x| x.schluessel.len()).sum();
    if b > *bytes || n > *schluessel {
        return false;
    }
    *bytes -= b;
    *schluessel -= n;
    true
}

/// Hinweis an der Org-Zuordnung zu abgeräumten Zeilen (LLH-1871, D7).
fn hinweis_zeilen(n: usize, gegenueber: &str) -> String {
    if n == 1 {
        format!("1 Zeile, die {gegenueber} nicht mehr führt, wurde entfernt oder stillgelegt.")
    } else {
        format!("{n} Zeilen, die {gegenueber} nicht mehr führt, wurden entfernt oder stillgelegt.")
    }
}

/// Hinweis an der Kopplung zu widerrufenen Schlüsseln, die das Gegenüber nicht mehr führt (D2).
fn hinweis_schluessel(n: usize, gegenueber: &str) -> String {
    let folge = if n == 1 {
        "Er gilt hier nicht mehr."
    } else {
        "Sie gelten hier nicht mehr."
    };
    format!(
        "{gegenueber} führt {n} Unterschriftsschlüssel nicht mehr (aus einer Sicherung \
         zurückgespielt?). {folge}"
    )
}

/// Was das Abräumen nach den Beständen einer Antwort bewirkt hat.
#[derive(Debug, Default)]
struct Abgeraeumt {
    /// Widerrufene Schlüssel.
    schluessel: Vec<unterschrift::NichtGefuehrt>,
    /// Ergebnis der Löschungen über die Übernahme.
    ergebnis: stammdaten::uebernehmen::Ergebnis,
    /// Zahl der abgeräumten Zeilen.
    zeilen: usize,
}

/// Meldende Seite (LLH-1871, design.md D2, D7): widerruft die Schlüssel und räumt (nur als Quelle
/// der Stammdaten) die Zeilen der Zuordnung ab, die in den Beständen der Antwort fehlen. Das gilt
/// nur, solange die Stände der Zuordnung vor den Lieferungen dieser Antwort (`staende_vorher`)
/// noch die gemeldeten sind: Hat eine andere Meldung inzwischen geliefert, ist der Bestand überholt
/// und fehlte darin, was sie brachte.
async fn apply_bestaende(
    conn: &mut sqlx::SqliteConnection,
    o: &repo::OrgZeile,
    oa: &MeldenOrgAntwort,
    quelle: bool,
    age: Option<&(dyn age::Identity + Sync)>,
    staende_vorher: (i64, i64),
    jetzt: &str,
) -> Result<Abgeraeumt, AppError> {
    let mut aus = Abgeraeumt::default();
    if staende_vorher != (o.unterschrift_stand, o.stammdaten_stand) {
        return Ok(aus);
    }
    if let Some(bestand) = &oa.unterschrift_bestand {
        aus.schluessel = unterschrift::revoke_fehlende(conn, o.id, bestand, jetzt).await?;
    }
    if let (true, Some(liste)) = (quelle, &oa.stammdaten_bestand) {
        let fehlend = build_fehlende(conn, o.id, liste).await?;
        if !fehlend.is_empty() {
            aus.ergebnis = stammdaten::uebernehmen::uebernehmen(conn, o, &fehlend, age).await?;
            aus.zeilen = fehlend.len();
        }
    }
    Ok(aus)
}

/// Meldende Seite (LLH-1871, design.md D7): die übernommenen Zeilen der Zuordnung in den Arten der
/// Liste, die darin fehlen, als Löschungen. Unbekannte Arten der Liste bleiben außen vor.
async fn build_fehlende(
    conn: &mut sqlx::SqliteConnection,
    kopplung_org_id: i64,
    liste: &[StammdatenBestand],
) -> Result<Vec<StammdatenLieferung>, AppError> {
    let gefuehrt: std::collections::HashMap<&str, std::collections::HashSet<&str>> = liste
        .iter()
        .filter(|b| StammdatenArt::parse(&b.art).is_some())
        .map(|b| {
            (
                b.art.as_str(),
                b.schluessel.iter().map(String::as_str).collect(),
            )
        })
        .collect();
    let mut fehlend: Vec<StammdatenLieferung> =
        stammdaten_bestand::load_herkunft(conn, kopplung_org_id)
            .await?
            .into_iter()
            .filter(|(art, schluessel)| {
                gefuehrt
                    .get(art.as_str())
                    .is_some_and(|s| !s.contains(schluessel.as_str()))
            })
            .map(|(art, schluessel)| StammdatenLieferung {
                art,
                schluessel,
                stand: 0,
                geloescht: true,
                daten: None,
                geheimnis: None,
                ursprung: None,
            })
            .collect();
    fehlend.sort_by(|a, b| (&a.art, &a.schluessel).cmp(&(&b.art, &b.schluessel)));
    Ok(fehlend)
}

/// Angaben zur Gegenstelle für die Admin-Spur.
pub fn build_angaben_gegenstelle(kopplung: &KopplungZeile, fremde_org: &str) -> ZugangsAngaben {
    ZugangsAngaben {
        instanz_kennung: Some(kopplung.gegenueber_kennung.clone()),
        fingerabdruck: crate::instanz::basis32::parse_b64(&kopplung.gegenueber_schluessel)
            .map(|b| crate::instanz::basis32::fingerabdruck(&b)),
        adresse: kopplung.gegenueber_adresse.clone(),
        fremde_org: Some(fremde_org.to_string()),
        ..ZugangsAngaben::default()
    }
}

fn add_sekunden(zeit: &str, sekunden: i64) -> Option<String> {
    crate::zeit::parse(zeit)
        .map(|t| crate::zeit::formatiere(t + chrono::Duration::seconds(sekunden)))
}

/// Fehlertext an der Kopplung, wenn ihre Meldung in Panik geriet (LLH-2184).
pub(crate) const MELDUNG_ABGEBROCHEN: &str = "Meldung abgebrochen (interner Fehler)";

/// Hält einen gescheiterten Meldeversuch fest: Fehler an der Kopplung, Abstand verdoppelt.
async fn save_fehlschlag(
    pool: &SqlitePool,
    kopplung: &KopplungZeile,
    fehler: &str,
) -> Result<(), AppError> {
    let jetzt = crate::zeit::jetzt();
    let abstand = next_abstand(abstand_s(), kopplung.fehlversuche as u32 + 1);
    let naechste = add_sekunden(&jetzt, abstand as i64).unwrap_or(jetzt);
    let mut conn = pool.acquire().await?;
    repo::save_meldeversuch(&mut conn, kopplung.id, Some(fehler), &naechste).await
}

/// Ein Durchlauf des Hintergrund-Tasks: alle fälligen Meldungen, dann angebahnte Kopplungen
/// verwerfen, die zu lange warten.
pub async fn run_durchlauf(pool: &SqlitePool) -> Result<(), AppError> {
    run_durchlauf_mit(
        pool,
        |pool, k| async move { melden_einmal(&pool, &k).await },
    )
    .await
}

/// Wie [`run_durchlauf`] mit der Meldung je Kopplung als Parameter (Tests). Jede Kopplung meldet
/// sich in einem eigenen Task (LLH-2184, `src/AGENTS.md`, Instanzkopplung): Ein Fehler oder eine
/// Panik wird ihr Fehlversuch mit Abstand, die übrigen melden sich weiter; den ersten Fehler gibt
/// der Lauf danach zurück. Der Meldeversuch einer gelungenen Meldung bleibt in deren Transaktion
/// (LLH-1674); geschrieben wird hier nur nach dem Zurückrollen. Gerät eine Meldung erst nach ihrem
/// Commit in Panik (Folgen, Live), zählt sie trotzdem als Fehlversuch: ein Abstand zu viel, kein
/// Verlust.
async fn run_durchlauf_mit<F, Fut>(pool: &SqlitePool, melde: F) -> Result<(), AppError>
where
    F: Fn(SqlitePool, KopplungZeile) -> Fut,
    Fut: std::future::Future<Output = Result<(), AppError>> + Send + 'static,
{
    let jetzt = crate::zeit::jetzt();
    let mut erster: Option<AppError> = None;
    for k in repo::list_faellige_meldungen(pool, &jetzt).await? {
        let (fehler, f) = match tokio::spawn(melde(pool.clone(), k.clone())).await {
            Ok(Ok(())) => continue,
            Ok(Err(e)) => {
                tracing::warn!(kopplung = k.id, error = %e, "Instanzkopplung: Meldung gescheitert");
                (e.to_string(), e)
            }
            Err(j) => {
                tracing::error!(kopplung = k.id, error = %j, "Instanzkopplung: Meldung in Panik");
                let text = MELDUNG_ABGEBROCHEN.to_string();
                (text.clone(), AppError::Internal(text))
            }
        };
        if let Err(e) = save_fehlschlag(pool, &k, &fehler).await {
            tracing::warn!(kopplung = k.id, error = %e, "Instanzkopplung: Fehlversuch nicht gespeichert");
        }
        erster.get_or_insert(f);
    }
    if let Some(grenze) = crate::zeit::plus_minuten(&jetzt, -ANGEBAHNT_MINUTEN) {
        repo::discard_angebahnte(pool, &grenze).await?;
    }
    erster.map_or(Ok(()), Err)
}

/// Startet den Hintergrund-Task: alle fünf Sekunden ein [`run_durchlauf`] in einem eigenen Task,
/// damit eine Panik den Takt nicht beendet (LLH-2184). Ohne Kopplung baut er nie eine Verbindung
/// auf.
pub fn start(pool: SqlitePool) {
    tokio::spawn(async move {
        let mut takt = tokio::time::interval(Duration::from_secs(5));
        takt.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            takt.tick().await;
            let p = pool.clone();
            match tokio::spawn(async move { run_durchlauf(&p).await }).await {
                Ok(Ok(())) => {}
                Ok(Err(e)) => tracing::warn!(error = %e, "Instanzkopplung: Durchlauf gescheitert"),
                Err(j) => tracing::error!(error = %j, "Instanzkopplung: Durchlauf in Panik"),
            }
        }
    });
}

// ── Erreichte Seite ──────────────────────────────────────────────────────────────────────────

/// Beantwortet eine Meldung (Handler `POST /api/instance/check-in`): hält fest, was das Gegenüber
/// über sich sagt, übernimmt dessen Widerrufe und liefert Widerrufe und Unterschriftsschlüssel
/// je Org.
pub async fn handle_meldung(
    pool: &SqlitePool,
    identitaet: &Identitaet,
    kopplung: &KopplungZeile,
    anfrage: &MeldenAnfrage,
    web_push: bool,
    ios_push: bool,
    ios_push_gesperrt_seit: Option<String>,
    pq_belegt: bool,
) -> Result<MeldenAntwort, AppError> {
    if kopplung.richtung() != Some(super::InstanzKopplungRichtung::WirdGemeldet) {
        return Err(AppError::Forbidden);
    }
    let (anfrage_orgs, anfrage_widerrufen) = dedupe_anfrage(anfrage)?;
    if anfrage.fuehrung.len() > fuehrung_austausch::AKTEN_MAX {
        return Err(AppError::Validation(format!(
            "Eine Meldung darf höchstens {} Führungsakten tragen.",
            fuehrung_austausch::AKTEN_MAX
        )));
    }
    let jetzt = crate::zeit::jetzt();
    let fuehrung_an = super::fuehrung::is_enabled(pool).await?;
    let mut vom_gegenueber = Vec::new();
    let mut fuehrung_folgen = Vec::new();
    let mut fuehrung_ausgang = fuehrung_austausch::Ausgang::default();
    let mut fuehrung_bis = 0;
    let mut bestand_gesendet: Vec<(i64, String)> = Vec::new();
    let orgs = crate::write_retry!(pool, |conn| {
        vom_gegenueber.clear();
        fuehrung_folgen.clear();
        fuehrung_ausgang = fuehrung_austausch::Ausgang::default();
        fuehrung_bis = 0;
        repo::mark_gesehen(
            conn,
            kopplung.id,
            &anfrage.softwarestand,
            anfrage.protokoll,
            None,
            &jetzt,
        )
        .await?;
        // Nur ein Schlüssel, mit dem die Meldung selbst signiert ist (`pq_belegt`).
        let pq = anfrage.schluessel_pq.as_deref().filter(|_| pq_belegt);
        repo::save_schluessel_pq(conn, kopplung.id, pq).await?;
        repo::save_rolle_mitarbeit(conn, kopplung.id, anfrage.rolle_mitarbeit).await?;
        repo::save_rollen_rechte(conn, kopplung.id, anfrage.rollen_rechte).await?;
        repo::save_rollen_lesen(conn, kopplung.id, anfrage.rollen_lesen).await?;
        repo::save_helfer_vermittlung(conn, kopplung.id, anfrage.helfer_vermittlung).await?;
        repo::save_helfer_sichtung(conn, kopplung.id, anfrage.helfer_sichtung).await?;
        repo::save_gegenueber_fuehrung(conn, kopplung.id, anfrage.fuehrung_an).await?;
        if kopplung.art() == super::InstanzKopplungArt::VorOrt {
            repo::save_tls_zertifikat_gemeldet(
                conn,
                kopplung.id,
                anfrage.tls_zertifikat.as_deref().filter(|t| t.len() <= 128),
            )
            .await?;
        }
        let alle = repo::list_orgs(conn, kopplung.id).await?;
        let kennung = |o: &repo::OrgZeile| org_kennung(&identitaet.kennung, o.org_id);
        for w in anfrage_widerrufen.iter().copied() {
            if let Some(o) = alle
                .iter()
                .find(|o| o.widerrufen_at.is_none() && kennung(o) == w)
            {
                if let Some(einsaetze) =
                    repo::org_widerrufen(conn, o.id, None, &jetzt, true).await?
                {
                    vom_gegenueber.push(o.clone());
                    fuehrung_folgen.extend(
                        einsaetze
                            .into_iter()
                            .map(|einsatz_id| fuehrung_austausch::Folge::Kopf { einsatz_id }),
                    );
                }
            }
        }
        repo::save_gegenueber_empfang(
            conn,
            kopplung.id,
            anfrage.age_ziel(),
            anfrage.datentraeger_verschluesselt,
        )
        .await?;
        let arten: std::collections::HashSet<StammdatenArt> = anfrage
            .stammdaten_arten
            .iter()
            .filter_map(|a| StammdatenArt::parse(a))
            .collect();
        // Die Stammdaten bekommen, was Unterschriftsschlüssel, Führung und Reserve übrig lassen
        // (D2, LLH-1672).
        let mut stammdaten_budget = liefern::Budget::neu(STAMMDATEN_BUDGET);
        let mut orgs = Vec::with_capacity(anfrage_orgs.len());
        let mut gemeldet = Vec::new();
        // Die Nachlieferung teilt sich eine Grenze über alle Orgs; was nicht passt, folgt mit der
        // nächsten Meldung, weil der Stand je Org nur bis zum Gelieferten wandert.
        let mut budget = unterschrift::LIEFERUNGEN_MAX;
        let mut bestand_rest = unterschrift::BESTAND_MAX;
        let mut schluessel_rest = stammdaten_bestand::BESTAND_STAMMDATEN_MAX;
        bestand_gesendet.clear();
        // Was nach einem Rückschritt dieser Seite erneut geht (LLH-1853, D2 und D4): ein Hinweis
        // für alle Ströme, damit keiner den anderen überschreibt. Ohne Org-Namen: Eine Kopplung
        // mit mehreren Orgs zeigt ihren Hinweis jeder davon.
        let mut erneut: Vec<&str> = Vec::new();
        for mo in anfrage_orgs.iter().copied() {
            // Die jüngste Zuordnung mit dieser Kennung entscheidet.
            let zuordnung = alle.iter().rev().find(|o| kennung(o) == mo.org);
            let aktiv = zuordnung.filter(|o| {
                o.widerrufen_at.is_none() && !vom_gegenueber.iter().any(|v| v.id == o.id)
            });
            if let Some(o) = aktiv {
                repo::confirm_org(conn, o.id).await?;
            }
            match aktiv {
                Some(o) => {
                    let vor_ort = kopplung.art() == super::InstanzKopplungArt::VorOrt;
                    // Die Schlüssel der meldenden Seite übernehmen (LLH-1678, design.md D6): über
                    // eine Direktkopplung ihre erste Lieferung bis `grundstock_bis` als Grundstock,
                    // alles danach und alles vom ELW am Hub nur zur Bestätigung durch einen Admin.
                    // Die Grenze des Grundstocks gilt ab der ersten Meldung, auch einer leeren:
                    // Sonst würde ein später registrierter Schlüssel sie erst setzen und als
                    // Grundstock gelten (Review vor dem PR).
                    let grundstock_bis = match (vor_ort, mo.unterschrift_grundstock_bis) {
                        (true, Some(bis)) => {
                            Some(repo::save_unterschrift_grundstock_bis(conn, o.id, bis).await?)
                        }
                        (true, None) => o.unterschrift_grundstock_bis,
                        (false, _) => None,
                    };
                    if !mo.unterschrift.is_empty() {
                        // Die meldende Seite zeichnet ihre Schlüssel nicht gegen (ihre Org verteilt
                        // dort nicht): nach dem Grundstock wartet jeder auf einen Admin hier, wie
                        // die Schlüssel eines ELW am Hub.
                        let (bis, pflicht) = (
                            grundstock_bis,
                            unterschrift::GegenzeichnungPflicht::NurBestaetigung,
                        );
                        let ziel = unterschrift::Ziel {
                            kopplung_org_id: o.id,
                            org_id: o.org_id,
                            fremde_org_kennung: &o.fremde_org_kennung,
                            vor_ort,
                        };
                        for ab in unterschrift::accept_lieferungen_bis(
                            conn,
                            &ziel,
                            &mo.unterschrift,
                            bis,
                            pflicht,
                            &jetzt,
                        )
                        .await?
                        {
                            tracing::warn!(
                                fingerabdruck = %ab.fingerabdruck,
                                grund = %ab.grund,
                                "Unterschriftsschlüssel der meldenden Seite abgelehnt"
                            );
                        }
                    }
                    let quittung = Some(repo::load_unterschrift_stand(conn, o.id).await?);
                    // Rückschritt dieser Seite (LLH-1853, design.md D2 der Change
                    // `cz5332jn-unterschrift-stammdaten-nach-restore`): Die meldende Seite kennt
                    // einen Stand, den diese Seite nie vergeben hat. Dann gehen die Schlüssel der
                    // Org erneut, über dem gemeldeten Stand. Der höchste vergebene Stand zählt die
                    // weitergereichten Schlüssel einer Direktkopplung mit (LLH-1678).
                    if mo.unterschrift_stand
                        > unterschrift::load_hoechster_stand(conn, o.org_id).await?
                        && mo.unterschrift_stand <= fuehrung_austausch::STAND_RAISE_MAX
                        && unterschrift::renew_schluessel_stand_ueber(
                            conn,
                            o.org_id,
                            mo.unterschrift_stand,
                        )
                        .await?
                            > 0
                    {
                        if !erneut.contains(&"Unterschriftsschlüssel") {
                            erneut.push("Unterschriftsschlüssel");
                        }
                    }
                    let weiter = if vor_ort {
                        unterschrift::Weiter::AusserZuordnung(o.id)
                    } else {
                        unterschrift::Weiter::NurLokal
                    };
                    let lieferung = unterschrift::nachlieferung(
                        conn,
                        o.org_id,
                        mo.unterschrift_stand,
                        budget,
                        weiter,
                    )
                    .await?;
                    // Füllte die Nachlieferung ihr Budget, kann mehr folgen: dann noch kein
                    // Bestand, sonst gälte ein Widerruf der nächsten Seite schon jetzt als „nicht
                    // mehr geführt“ (Review LLH-1871).
                    let vollstaendig = lieferung.len() < budget.min(unterschrift::LIEFERUNGEN_MAX);
                    budget -= lieferung.len();
                    let unterschrift_bytes: usize = lieferung
                        .iter()
                        .map(|l| serde_json::to_vec(l).map(|v| v.len()).unwrap_or(0))
                        .sum();
                    stammdaten_budget.bytes =
                        stammdaten_budget.bytes.saturating_sub(unterschrift_bytes);
                    // Bestand der Schlüssel (LLH-1871, design.md D1 der Change
                    // `n2ge2224-reste-nach-restore-abraeumen`): mit jeder Antwort, solange er über
                    // alle Orgs unter der Grenze bleibt; geht vom Budget ab wie die Lieferungen.
                    let unterschrift_bestand = if vollstaendig {
                        unterschrift::load_bestand(conn, o.org_id, weiter)
                            .await?
                            .filter(|ids| ids.len() <= bestand_rest)
                    } else {
                        None
                    };
                    if let Some(ids) = &unterschrift_bestand {
                        bestand_rest -= ids.len();
                        stammdaten_budget.bytes =
                            stammdaten_budget.bytes.saturating_sub(field_bytes(ids));
                    } else if vollstaendig {
                        tracing::warn!(
                            kopplung = kopplung.id,
                            org_id = o.org_id,
                            "Bestand der Unterschriftsschlüssel passt nicht in die Antwort"
                        );
                    }
                    // Stammdaten und Geheimnisse nur über eine Kopplung, die sie trägt (LLH-1497).
                    let traegt_stammdaten =
                        mo.stammdaten_stand >= 0 && kopplung.art().traegt(super::Fluss::Stammdaten);
                    let nach = if !traegt_stammdaten {
                        liefern::Nachlieferung::default()
                    } else {
                        // Rückschritt dieser Seite (LLH-1853, design.md D4): Die meldende Seite
                        // kennt einen Log-Stand der Org, den diese Seite nie vergeben hat. Dann
                        // geht die Org einmal ganz, über dem gemeldeten Stand.
                        if mo.stammdaten_stand
                            > liefern::load_hoechster_log_stand(conn, o.org_id).await?
                            && mo.stammdaten_stand <= fuehrung_austausch::STAND_RAISE_MAX
                            && liefern::renew_log_der_org(conn, o.org_id, mo.stammdaten_stand)
                                .await?
                                > 0
                        {
                            if !erneut.contains(&"Stammdaten") {
                                erneut.push("Stammdaten");
                            }
                        }
                        liefern::nachlieferung(
                            conn,
                            o.org_id,
                            mo.stammdaten_stand,
                            &mut stammdaten_budget,
                            &arten,
                            &liefern::Empfaenger {
                                kopplung_org_id: o.id,
                                age: anfrage.age_ziel(),
                                datentraeger_bestaetigt: anfrage.datentraeger_verschluesselt,
                            },
                        )
                        .await?
                    };
                    // Bestand der Stammdaten (D5): nur bei abweichender Prüfsumme, wenn die
                    // meldende Seite alle Änderungen hat und die Sendebremse es erlaubt.
                    let mut liste = None;
                    if let Some(summe) = mo
                        .stammdaten_checksum
                        .as_deref()
                        .filter(|s| s.len() == stammdaten_bestand::CHECKSUM_LEN)
                        .filter(|_| traegt_stammdaten)
                    {
                        let auf_stand = mo.stammdaten_stand
                            >= liefern::load_hoechster_stand(conn, o.org_id, &arten).await?;
                        if auf_stand {
                            let bestand = stammdaten_bestand::load(conn, o.org_id, &arten).await?;
                            let eigene =
                                stammdaten_bestand::checksum(&stammdaten_bestand::pairs(&bestand));
                            if eigene != summe
                                && stammdaten_bestand::can_send(
                                    &identitaet.kennung,
                                    o.id,
                                    summe,
                                    std::time::Instant::now(),
                                )
                            {
                                if take_bestand(
                                    &bestand,
                                    &mut stammdaten_budget.bytes,
                                    &mut schluessel_rest,
                                ) {
                                    bestand_gesendet.push((o.id, summe.to_string()));
                                    liste = Some(bestand);
                                } else {
                                    tracing::warn!(
                                        kopplung = kopplung.id,
                                        org_id = o.org_id,
                                        "Bestand der Stammdaten passt nicht in die Antwort"
                                    );
                                }
                            }
                        }
                    }
                    // Alarme kommen am Hub an; der meldende ELW erfährt nur die Zahl (LLH-1679).
                    let einsatzvorschlaege_offen = if kopplung.art().traegt(super::Fluss::Alarme) {
                        Some(
                            crate::alarmuebernahme::repo::zahl_offen(conn, o.org_id, &jetzt)
                                .await?,
                        )
                    } else {
                        None
                    };
                    orgs.push(MeldenOrgAntwort {
                        org: mo.org.clone(),
                        widerrufen: false,
                        unterschrift: lieferung,
                        stammdaten: nach.zeilen,
                        stammdaten_bis: nach.bis.max(mo.stammdaten_stand),
                        unterschrift_quittung: quittung,
                        unterschrift_bestand,
                        stammdaten_bestand: liste,
                        einsatzvorschlaege_offen,
                    });
                }
                None => {
                    if let Some(o) = zuordnung {
                        gemeldet.push(o.id);
                    }
                    orgs.push(MeldenOrgAntwort {
                        org: mo.org.clone(),
                        widerrufen: true,
                        unterschrift: Vec::new(),
                        stammdaten: Vec::new(),
                        stammdaten_bis: 0,
                        unterschrift_quittung: None,
                        unterschrift_bestand: None,
                        stammdaten_bestand: None,
                        einsatzvorschlaege_offen: None,
                    });
                }
            }
        }
        repo::mark_widerruf_gemeldet(conn, &gemeldet, &jetzt).await?;
        repo::update_zustand_nach_orgs(
            conn,
            kopplung.id,
            InstanzKopplungZustand::VomGegenueberWiderrufen,
        )
        .await?;
        // Vor der Führung gesetzt: Was danach anders dasteht, hat diese Meldung geschrieben.
        let rueckschritt_hinweis = (!erneut.is_empty()).then(|| {
            format!(
                "{} kennt schon spätere Stände, als diese Instanz vergeben hat (aus einer \
                 Sicherung zurückgespielt?). Erneut an {} gehen: {}.",
                kopplung.gegenueber_name,
                kopplung.gegenueber_name,
                erneut.join(", ")
            )
        });
        if let Some(eigen) = &rueckschritt_hinweis {
            repo::set_hinweis(conn, kopplung.id, eigen).await?;
        }
        // Melden bleibt nach dem Widerruf erlaubt, weil es Widerrufe überbringt; die Führung aber
        // nur über eine aktive Kopplung mit gültiger Zuordnung (LLH-2182, INST-04). Sonst höbe
        // die Quittung eines früheren Gegenübers den Zähler und stempelte die Akten jeder
        // anderen Kopplung neu. Geprüft nach den Widerrufen dieser Meldung.
        if fuehrung_an && repo::is_aktiv_mit_zuordnung(conn, kopplung.id).await? {
            // Führung je Einsatz (LLH-1491, D3, D7): erst übernehmen (eine Anfrage wird dabei
            // erfüllt), dann die eigenen Akten über der Quittung der meldenden Seite. Davor ein
            // Rückschritt des eigenen Zählers (LLH-1708, D3), damit jeder Stand dieser Meldung
            // über der Quittung liegt.
            fuehrung_austausch::repair_stand(conn, kopplung, anfrage.fuehrung_bis).await?;
            fuehrung_repo::ensure_akten(conn).await?;
            // Verlorene Quittung (LLH-1708, D5): Liegt der eigene Empfangsstand unter dem, was die
            // meldende Seite als quittiert führt, wurde diese Seite zurückgespielt. Dann gilt die
            // alte Quittung, auch wenn diese Meldung schon eine neue Akte bringt; die meldende
            // Seite setzt ihren Sendestand darauf zurück und schickt die verlorenen Akten erneut.
            // Bis dahin bleibt der Empfangsstand stehen, damit auch eine Wiederholung nach einer
            // verlorenen Antwort den Rückschritt noch zeigt. Nur bei 0 nicht: Eine Quittung 0
            // setzt die meldende Seite nicht zurück, sie schickte sonst ewig dieselbe Seite.
            let empfangen_vorher = fuehrung_repo::load_kopplung_staende(conn, kopplung.id)
                .await?
                .1;
            let rueckschritt = empfangen_vorher < anfrage.fuehrung_gesendet_bis;
            let eingang = fuehrung_austausch::apply_eingang(
                conn,
                kopplung,
                &anfrage.fuehrung,
                kopplung.zuletzt_gesehen_at.as_deref(),
            )
            .await?;
            // Die Quittung der meldenden Seite gilt hier nur für diesen Aufruf (`ab` unten); jeder
            // Stand einer Akte kommt aus dem eigenen Zähler, eine Kappung darauf änderte nichts.
            fuehrung_repo::save_kopplung_staende(
                conn,
                kopplung.id,
                Some(anfrage.fuehrung_bis),
                if rueckschritt && empfangen_vorher > 0 {
                    None
                } else {
                    eingang.bis
                },
            )
            .await?;
            if let Some(h) = &eingang.hinweis {
                repo::set_hinweis(conn, kopplung.id, h).await?;
            }
            // Anhängen, nicht zuweisen (LLH-1855): Die Kopf-Folgen eines Widerrufs durch das
            // Gegenüber stehen schon in der Liste.
            fuehrung_folgen.extend(eingang.folgen);
            fuehrung_bis = if rueckschritt {
                empfangen_vorher
            } else {
                fuehrung_repo::load_kopplung_staende(conn, kopplung.id)
                    .await?
                    .1
            };
            fuehrung_ausgang = fuehrung_austausch::build_ausgang(
                conn,
                kopplung,
                anfrage.fuehrung_bis,
                fuehrung_austausch::ANTWORT_BYTES,
            )
            .await?;
        }
        // Hat die Führung in dieser Meldung einen Hinweis gesetzt, bleibt er dahinter stehen.
        if let Some(eigen) = &rueckschritt_hinweis {
            if let Some(h) = repo::load_hinweis(conn, kopplung.id)
                .await?
                .filter(|h| h != eigen)
            {
                repo::set_hinweis(conn, kopplung.id, &format!("{eigen} {h}")).await?;
            }
        }
        Ok(orgs)
    })?;
    // Erst nach dem Commit: Ein verworfener Versuch hätte die Liste sonst gebremst (D6).
    let gesendet_at = std::time::Instant::now();
    for (kopplung_org_id, summe) in &bestand_gesendet {
        stammdaten_bestand::mark_sent(&identitaet.kennung, *kopplung_org_id, summe, gesendet_at);
    }
    fuehrung_austausch::run_folgen(pool, kopplung, &fuehrung_folgen).await;
    for o in &vom_gegenueber {
        admin_audit::schreibe_ohne_akteur(
            pool,
            AdminAktion::InstanzKopplungVomGegenueberWiderrufen,
            o.org_id,
            &kopplung.gegenueber_name,
            Ziel::Instanz(&kopplung.gegenueber_name),
            Some(build_angaben_gegenstelle(kopplung, &o.fremde_org_name)),
            None,
        )
        .await;
    }
    Ok(MeldenAntwort {
        name: super::name().to_string(),
        softwarestand: super::softwarestand().to_string(),
        protokoll: PROTOKOLL,
        orgs,
        fuehrung: fuehrung_ausgang.akten,
        fuehrung_bis,
        fuehrung_mehr: fuehrung_ausgang.mehr,
        hinweise: true,
        web_push,
        ios_push,
        ios_push_gesperrt_seit: ios_push_gesperrt_seit.filter(|_| ios_push),
        rolle_mitarbeit: rolle_mitarbeit_melden(),
        rollen_rechte: rollen_rechte_melden(),
        rollen_lesen: rollen_lesen_melden(),
        fuehrung_an: Some(fuehrung_an),
        schluessel_pq: Some(identitaet.oeffentlich_pq_b64()),
    })
}

/// Ob diese Instanz die Einsatzrolle `mitarbeit` beim Melden nennt (LLH-1817, design.md D7):
/// immer, außer ein Test stellt eine ältere Instanz nach ([`rolle_mitarbeit_fuer_tests`]).
fn rolle_mitarbeit_melden() -> bool {
    ROLLE_MITARBEIT.load(std::sync::atomic::Ordering::Relaxed)
}

static ROLLE_MITARBEIT: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);

/// Test-Hook: lässt diese Instanz die Fähigkeit `rolle_mitarbeit` nicht nennen (`false`), wie ein
/// Stand vor LLH-1817, oder wieder nennen (`true`, Vorgabe). Nicht `cfg(test)`, kein Aufrufer im
/// Produktcode. Der Schalter gilt prozessweit für jede Instanz: nur in einem Test-Binary aufrufen,
/// dessen Tests nacheinander laufen (`NACHEINANDER` in `tests/instanz_mitarbeit_nachtrag.rs`).
#[doc(hidden)]
pub fn rolle_mitarbeit_fuer_tests(an: bool) {
    ROLLE_MITARBEIT.store(an, std::sync::atomic::Ordering::Relaxed);
}

/// Ob diese Instanz eigene Einsatzrollen beim Melden nennt (LLH-2282, Entwurf §7): immer, außer
/// ein Test stellt eine ältere Instanz nach ([`rollen_rechte_fuer_tests`]).
fn rollen_rechte_melden() -> bool {
    ROLLEN_RECHTE.load(std::sync::atomic::Ordering::Relaxed)
}

static ROLLEN_RECHTE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);

/// Test-Hook: lässt diese Instanz die Fähigkeit `rollen_rechte` nicht nennen (`false`), wie ein
/// Stand vor LLH-2282, oder wieder nennen (`true`, Vorgabe). Wie [`rolle_mitarbeit_fuer_tests`]
/// prozessweit: nur in einem Test-Binary aufrufen, dessen Tests nacheinander laufen.
#[doc(hidden)]
pub fn rollen_rechte_fuer_tests(an: bool) {
    ROLLEN_RECHTE.store(an, std::sync::atomic::Ordering::Relaxed);
}

/// Ob diese Instanz abwählbares Lesen je Modul beim Melden nennt (LLH-2526): immer, außer ein
/// Test stellt eine ältere Instanz nach ([`rollen_lesen_fuer_tests`]).
fn rollen_lesen_melden() -> bool {
    ROLLEN_LESEN.load(std::sync::atomic::Ordering::Relaxed)
}

static ROLLEN_LESEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);

/// Test-Hook: lässt diese Instanz die Fähigkeit `rollen_lesen` nicht nennen (`false`), wie ein
/// Stand vor LLH-2526, oder wieder nennen (`true`, Vorgabe). Wie [`rolle_mitarbeit_fuer_tests`]
/// prozessweit: nur in einem Test-Binary aufrufen, dessen Tests nacheinander laufen.
#[doc(hidden)]
pub fn rollen_lesen_fuer_tests(an: bool) {
    ROLLEN_LESEN.store(an, std::sync::atomic::Ordering::Relaxed);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Nur ein 404 auf Melden heißt „anderer Softwarestand“ (LLH-2053); auf einem anderen Weg
    /// bleibt es „nicht gefunden“, ein 2xx ohne Signatur bleibt ungültig.
    #[test]
    fn unsigniertes_404_heisst_nur_beim_melden_anderer_stand() {
        let nicht_gefunden = || "Nicht gefunden".to_string();
        assert_eq!(
            deute_unsigniert(MELDEN_PFAD, 404, nicht_gefunden()),
            SendError::Abgelehnt(404, ANDERER_STAND.into())
        );
        assert_eq!(
            deute_unsigniert(
                crate::instanz::extractor::SPIEGEL_PFAD,
                404,
                nicht_gefunden()
            ),
            SendError::Abgelehnt(404, nicht_gefunden())
        );
        assert_eq!(
            deute_unsigniert(MELDEN_PFAD, 500, nicht_gefunden()),
            SendError::Abgelehnt(500, nicht_gefunden())
        );
        assert_eq!(
            deute_unsigniert(MELDEN_PFAD, 200, String::new()),
            SendError::AntwortUngueltig("ohne Signatur".into())
        );
    }

    /// LLH-2182, INST-08: Den Fehlertext der Gegenstelle zeigt die Admin-Seite jeder Org der
    /// Kopplung; er wird gekürzt, ob signiert oder nicht.
    #[test]
    fn fehlertext_der_gegenstelle_ist_gekuerzt() {
        let lang = "x".repeat(5_000);
        let rumpf = serde_json::to_vec(&serde_json::json!({ "error": lang })).unwrap();
        let text = fehlertext(&rumpf);
        assert_eq!(text.chars().count(), FEHLERTEXT_MAX);
        assert!(text.ends_with('…'));
        let SendError::Abgelehnt(_, unsigniert) = deute_unsigniert(MELDEN_PFAD, 500, text.clone())
        else {
            panic!("abgelehnt erwartet");
        };
        assert_eq!(unsigniert, text);
        // Kurze Texte bleiben, wie sie sind; ohne `error` bleibt der Text leer.
        assert_eq!(
            fehlertext(br#"{"error":"Keine Berechtigung"}"#),
            "Keine Berechtigung"
        );
        assert_eq!(fehlertext(b"<html>"), "");
        // Mehrbytige Zeichen werden nicht zerteilt.
        let umlaute = serde_json::to_vec(&serde_json::json!({ "error": "ä".repeat(400) })).unwrap();
        assert_eq!(fehlertext(&umlaute).chars().count(), FEHLERTEXT_MAX);
    }

    fn anfrage(orgs: &[&str], widerrufen: &[&str]) -> MeldenAnfrage {
        MeldenAnfrage {
            name: "ELW".into(),
            softwarestand: "1".into(),
            protokoll: PROTOKOLL,
            orgs: orgs
                .iter()
                .enumerate()
                .map(|(i, o)| MeldenOrg {
                    org: (*o).into(),
                    unterschrift_stand: i as i64,
                    stammdaten_stand: 0,
                    unterschrift: Vec::new(),
                    unterschrift_grundstock_bis: None,
                    stammdaten_checksum: None,
                })
                .collect(),
            widerrufen: widerrufen.iter().map(|w| (*w).into()).collect(),
            stammdaten_arten: Vec::new(),
            age_empfaenger: None,
            age_empfaenger_pq: None,
            datentraeger_verschluesselt: false,
            fuehrung: Vec::new(),
            tls_zertifikat: None,
            fuehrung_bis: 0,
            fuehrung_gesendet_bis: 0,
            rolle_mitarbeit: true,
            rollen_rechte: true,
            rollen_lesen: true,
            helfer_vermittlung: true,
            helfer_sichtung: true,
            fuehrung_an: Some(true),
            schluessel_pq: None,
        }
    }

    /// LLH-2182, INST-04: Melden bleibt nach dem Widerruf erlaubt (es überbringt Widerrufe), aber
    /// die Quittung einer widerrufenen Kopplung hebt den Führungszähler nicht und stempelt keine
    /// Akten anderer Kopplungen neu. Erst eine aktive Kopplung mit aktiver Zuordnung darf das.
    #[tokio::test]
    async fn widerrufene_kopplung_hebt_den_fuehrungszaehler_nicht() {
        let pool = crate::db::test_pool().await;
        let ich = identitaet::load_or_create(&pool).await.unwrap();
        for sql in [
            "UPDATE instanz_identitaet SET fuehrung_an = 1",
            "INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Org')",
            "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
             gegenueber_name, richtung, zustand) \
             VALUES (1, 'gegen', 'x', 'Gegenstelle', 'wird_gemeldet', 'widerrufen')",
            "INSERT INTO instanz_kopplung_org (id, kopplung_id, org_id, fremde_org_kennung, \
             fremde_org_name, widerrufen_at) \
             VALUES (1, 1, 1, 'gegen/1', 'Org', '2026-11-22 00:00:00')",
        ] {
            sqlx::query(sqlx::AssertSqlSafe(sql))
                .execute(&pool)
                .await
                .unwrap();
        }
        let stand = || async {
            let mut conn = pool.acquire().await.unwrap();
            fuehrung_repo::load_stand(&mut conn).await.unwrap()
        };
        let melden = |quittung: i64| {
            let pool = pool.clone();
            let ich = ich.clone();
            async move {
                let k = repo::load_kopplung(&pool, 1).await.unwrap();
                let mut a = anfrage(&[], &[]);
                a.fuehrung_bis = quittung;
                handle_meldung(&pool, &ich, &k, &a, false, false, None, false)
                    .await
                    .unwrap();
            }
        };
        let vorher = stand().await;
        let quittung = vorher + 1_000_000;
        assert!(quittung <= fuehrung_austausch::STAND_RAISE_MAX);

        // Hier widerrufen: Kopplung und Zuordnung.
        melden(quittung).await;
        assert_eq!(stand().await, vorher, "widerrufene Kopplung");

        // Kopplung noch aktiv, aber keine Zuordnung mehr gültig.
        sqlx::query("UPDATE instanz_kopplung SET zustand = 'aktiv'")
            .execute(&pool)
            .await
            .unwrap();
        melden(quittung).await;
        assert_eq!(stand().await, vorher, "keine aktive Zuordnung");

        // Gegenprobe: aktive Kopplung mit aktiver Zuordnung hebt.
        sqlx::query("UPDATE instanz_kopplung SET zustand = 'aktiv'")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("UPDATE instanz_kopplung_org SET widerrufen_at = NULL")
            .execute(&pool)
            .await
            .unwrap();
        melden(quittung).await;
        assert_eq!(stand().await, quittung, "aktive Kopplung");
    }

    #[test]
    fn anfrage_ohne_sendestand_liest_sich_mit_null() {
        // Eine meldende Seite vor LLH-1708 schickt `fuehrung_gesendet_bis` nicht (D4).
        let mut v = serde_json::to_value(anfrage(&["h/1"], &[])).unwrap();
        v.as_object_mut().unwrap().remove("fuehrung_gesendet_bis");
        let a: MeldenAnfrage = serde_json::from_value(v).unwrap();
        assert_eq!(a.fuehrung_gesendet_bis, 0);
    }

    #[test]
    fn meldung_wird_entdoppelt_und_der_erste_eintrag_zaehlt() {
        let a = anfrage(&["h/1", "h/2", "h/1"], &["h/3", "h/3"]);
        let (orgs, widerrufen) = dedupe_anfrage(&a).unwrap();
        assert_eq!(
            orgs.iter()
                .map(|o| (o.org.as_str(), o.unterschrift_stand))
                .collect::<Vec<_>>(),
            [("h/1", 0), ("h/2", 1)]
        );
        assert_eq!(widerrufen, ["h/3"]);
    }

    #[test]
    fn meldung_ueber_der_grenze_wird_abgelehnt_auch_wenn_doppelt() {
        let viele = vec!["h/1"; ORGS_MAX + 1];
        assert!(matches!(
            dedupe_anfrage(&anfrage(&viele, &[])),
            Err(AppError::Validation(_))
        ));
        assert!(matches!(
            dedupe_anfrage(&anfrage(&[], &viele)),
            Err(AppError::Validation(_))
        ));
        assert!(dedupe_anfrage(&anfrage(&vec!["h/1"; ORGS_MAX], &vec!["h/1"; ORGS_MAX])).is_ok());
    }

    fn antwort(orgs: usize, lieferungen: usize) -> MeldenAntwort {
        let lieferung: UnterschriftSchluesselLieferung =
            serde_json::from_value(serde_json::json!({
                "id": 1, "benutzer_name": "A", "credential_id": "c", "schluessel": "s",
                "alg": "ES256", "rp_id": "r", "origin": "o", "bezeichnung": "b",
                "zustand": "gueltig", "stand": 1
            }))
            .expect("Lieferung");
        MeldenAntwort {
            name: "Hub".into(),
            softwarestand: "1".into(),
            protokoll: PROTOKOLL,
            orgs: (0..orgs)
                .map(|i| MeldenOrgAntwort {
                    org: format!("h/{i}"),
                    widerrufen: false,
                    unterschrift: vec![lieferung.clone(); lieferungen],
                    stammdaten: Vec::new(),
                    stammdaten_bis: 0,
                    unterschrift_quittung: None,
                    unterschrift_bestand: None,
                    stammdaten_bestand: None,
                    einsatzvorschlaege_offen: None,
                })
                .collect(),
            fuehrung: Vec::new(),
            fuehrung_bis: 0,
            fuehrung_mehr: false,
            hinweise: true,
            web_push: false,
            ios_push: false,
            ios_push_gesperrt_seit: None,
            rolle_mitarbeit: true,
            rollen_rechte: true,
            rollen_lesen: true,
            fuehrung_an: Some(true),
            schluessel_pq: None,
        }
    }

    /// LLH-2487: Der Schalterstand der Führung ist additiv. Ein älterer Stand nennt ihn nicht, dann
    /// gilt er als unbekannt (`None`), nicht als Fehler; ein neuer nennt ihn in beide Richtungen.
    #[test]
    fn fuehrung_an_fehlt_bei_aelterem_stand() {
        let mut alt = serde_json::to_value(anfrage(&["h/1"], &[])).unwrap();
        alt.as_object_mut().unwrap().remove("fuehrung_an");
        let a: MeldenAnfrage = serde_json::from_value(alt).expect("ältere Meldung lesbar");
        assert_eq!(a.fuehrung_an, None);
        let mut alt = serde_json::to_value(antwort(1, 0)).unwrap();
        alt.as_object_mut().unwrap().remove("fuehrung_an");
        let a: MeldenAntwort = serde_json::from_value(alt).expect("ältere Antwort lesbar");
        assert_eq!(a.fuehrung_an, None);

        let neu = serde_json::to_value(anfrage(&["h/1"], &[])).unwrap();
        assert_eq!(neu["fuehrung_an"], serde_json::json!(true));
        let mut aus = antwort(1, 0);
        aus.fuehrung_an = Some(false);
        let neu = serde_json::to_value(aus).unwrap();
        assert_eq!(neu["fuehrung_an"], serde_json::json!(false));
    }

    #[test]
    fn antwort_eines_aelteren_hubs_traegt_keinen_bestand() {
        let a: MeldenAntwort = serde_json::from_value(serde_json::json!({
            "name": "Hub", "softwarestand": "1", "protokoll": PROTOKOLL,
            "orgs": [{"org": "h/1", "widerrufen": false}]
        }))
        .expect("ältere Antwort");
        assert_eq!(a.orgs[0].unterschrift_bestand, None);
        assert_eq!(a.orgs[0].stammdaten_bestand, None);
        let o: MeldenOrg =
            serde_json::from_value(serde_json::json!({"org": "h/1", "unterschrift_stand": 3}))
                .expect("ältere Meldung");
        assert_eq!(o.stammdaten_checksum, None);
        // Ohne Bestand schreibt die Antwort die Felder nicht: Ein älterer ELW liest sie wie bisher.
        let text = serde_json::to_string(&antwort(1, 0)).expect("JSON");
        assert!(!text.contains("bestand"), "{text}");
    }

    #[test]
    fn bestand_ueber_der_grenze_ist_ungueltig() {
        let mut a = antwort(2, 0);
        a.orgs[0].unterschrift_bestand = Some(vec![1; unterschrift::BESTAND_MAX / 2]);
        a.orgs[1].unterschrift_bestand = Some(vec![2; unterschrift::BESTAND_MAX / 2]);
        assert!(check_antwort(&a).is_ok());
        a.orgs[1].unterschrift_bestand = Some(vec![2; unterschrift::BESTAND_MAX / 2 + 1]);
        assert!(
            check_antwort(&a).is_err(),
            "die Grenze gilt für die ganze Antwort, nicht je Org"
        );

        let art = |n: usize| StammdatenBestand {
            art: "fahrzeug".into(),
            schluessel: vec!["1".into(); n],
        };
        let mut a = antwort(2, 0);
        a.orgs[0].stammdaten_bestand = Some(vec![art(0); stammdaten::ARTEN_MAX]);
        assert!(check_antwort(&a).is_ok());
        a.orgs[0].stammdaten_bestand = Some(vec![art(0); stammdaten::ARTEN_MAX + 1]);
        assert!(check_antwort(&a).is_err(), "zu viele Arten");
        let halb = stammdaten_bestand::BESTAND_STAMMDATEN_MAX / 2;
        a.orgs[0].stammdaten_bestand = Some(vec![art(halb)]);
        a.orgs[1].stammdaten_bestand = Some(vec![art(halb)]);
        assert!(check_antwort(&a).is_ok());
        a.orgs[1].stammdaten_bestand = Some(vec![art(halb + 1)]);
        assert!(check_antwort(&a).is_err(), "zu viele Schlüssel");
    }

    #[test]
    fn hinweise_zum_abraeumen_in_einzahl_und_mehrzahl() {
        assert_eq!(
            hinweis_zeilen(1, "Hub"),
            "1 Zeile, die Hub nicht mehr führt, wurde entfernt oder stillgelegt."
        );
        assert_eq!(
            hinweis_zeilen(3, "Hub"),
            "3 Zeilen, die Hub nicht mehr führt, wurden entfernt oder stillgelegt."
        );
        assert_eq!(
            hinweis_schluessel(1, "Hub"),
            "Hub führt 1 Unterschriftsschlüssel nicht mehr (aus einer Sicherung zurückgespielt?). \
             Er gilt hier nicht mehr."
        );
        assert!(hinweis_schluessel(2, "Hub").ends_with("Sie gelten hier nicht mehr."));
    }

    #[test]
    fn bestand_der_stammdaten_passt_nach_bytes_und_zahl() {
        let b = vec![StammdatenBestand {
            art: "fahrzeug".into(),
            schluessel: vec!["1".into(), "2".into(), "3".into()],
        }];
        let bytes = field_bytes(&b);
        let (mut rest_b, mut rest_n) = (bytes - 1, 3);
        assert!(
            !take_bestand(&b, &mut rest_b, &mut rest_n),
            "zu viele Bytes"
        );
        assert_eq!((rest_b, rest_n), (bytes - 1, 3), "nichts abgezogen");
        let (mut rest_b, mut rest_n) = (bytes, 2);
        assert!(
            !take_bestand(&b, &mut rest_b, &mut rest_n),
            "zu viele Schlüssel"
        );
        // Über mehrere Orgs: Die zweite Liste passt nicht mehr unter die Zahl der Schlüssel.
        let (mut rest_b, mut rest_n) = (10 * bytes, 5);
        assert!(take_bestand(&b, &mut rest_b, &mut rest_n));
        assert_eq!((rest_b, rest_n), (9 * bytes, 2));
        assert!(!take_bestand(&b, &mut rest_b, &mut rest_n), "zweite Org");
    }

    /// Eine meldende Seite mit einer Zuordnung, einem übernommenen gültigen Schlüssel (fremde id
    /// 10) und einem übernommenen Fahrzeug (fremder Schlüssel 5).
    async fn elw_mit_uebernommenem() -> (SqlitePool, i64, i64) {
        use crate::auth::unterschrift::pruefen::test_authenticator::SoftwarePasskey;
        use crate::auth::unterschrift::{
            UnterschriftSchluesselLieferung, UnterschriftSchluesselZustand,
        };
        let pool = crate::db::test_pool().await;
        crate::auth::bootstrap::bootstrap_admin(&pool, "Org", "admin", Some("startpw12"))
            .await
            .unwrap();
        let mut conn = pool.acquire().await.unwrap();
        let k = repo::create_or_renew_kopplung(
            &mut conn,
            &repo::Gegenueber {
                kennung: "hub-kennung",
                schluessel_b64: "AAAA",
                name: "Hub",
                softwarestand: "1",
                protokoll: PROTOKOLL,
                art: super::super::InstanzKopplungArt::Standard,
            },
            super::super::InstanzKopplungRichtung::MeldetSich,
            Some("https://hub.example.org"),
            None,
            InstanzKopplungZustand::Aktiv,
            "2026-11-13 12:00:00",
        )
        .await
        .unwrap()
        .id;
        let ko =
            repo::create_org_zuordnung(&mut conn, k, 1, "hub-kennung/1", "Hub-Org", Some(1), true)
                .await
                .unwrap();
        let p = SoftwarePasskey::new("a", [1u8; 32]);
        let l = UnterschriftSchluesselLieferung {
            id: 10,
            benutzer_name: "admin10".into(),
            credential_id: p.credential_id.clone(),
            alg: "es256".into(),
            schluessel: p.oeffentlich(),
            rp_id: "hub.example.org".into(),
            origin: "https://hub.example.org".into(),
            bezeichnung: "Stick".into(),
            zustand: UnterschriftSchluesselZustand::Gueltig,
            gegenzeichnung: None,
            stand: 3,
            aufnahme_org: None,
        };
        let ziel = unterschrift::Ziel {
            kopplung_org_id: ko,
            org_id: 1,
            fremde_org_kennung: "hub-kennung/1",
            vor_ort: false,
        };
        unterschrift::accept_lieferungen(&mut conn, &ziel, &[l], true, "2026-11-13 12:00:00")
            .await
            .unwrap();
        let fahrzeug: i64 = sqlx::query_scalar(
            "INSERT INTO fahrzeug (org_id, funkrufname) VALUES (1, 'Verloren 1') RETURNING id",
        )
        .fetch_one(&mut *conn)
        .await
        .unwrap();
        stammdaten::herkunft::save(
            &mut conn,
            ko,
            1,
            StammdatenArt::Fahrzeug,
            "5",
            &fahrzeug.to_string(),
            None,
        )
        .await
        .unwrap();
        sqlx::query("UPDATE instanz_kopplung_org SET stammdaten_stand = 7 WHERE id = ?")
            .bind(ko)
            .execute(&mut *conn)
            .await
            .unwrap();
        drop(conn);
        (pool, k, ko)
    }

    fn leere_bestaende(ko_org: &str) -> MeldenOrgAntwort {
        MeldenOrgAntwort {
            org: ko_org.into(),
            widerrufen: false,
            unterschrift: Vec::new(),
            stammdaten: Vec::new(),
            stammdaten_bis: 7,
            unterschrift_quittung: None,
            unterschrift_bestand: Some(Vec::new()),
            stammdaten_bestand: Some(vec![StammdatenBestand {
                art: "fahrzeug".into(),
                schluessel: Vec::new(),
            }]),
            einsatzvorschlaege_offen: None,
        }
    }

    async fn zustand_und_fahrzeuge(pool: &SqlitePool) -> (String, i64) {
        let zustand: String = sqlx::query_scalar(
            "SELECT zustand FROM unterschrift_schluessel WHERE herkunft = 'gegenueber'",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        let fahrzeuge: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM fahrzeug")
            .fetch_one(pool)
            .await
            .unwrap();
        (zustand, fahrzeuge)
    }

    #[tokio::test]
    async fn ueberholte_bestaende_raeumen_nichts_ab() {
        let (pool, k, ko) = elw_mit_uebernommenem().await;
        let mut conn = pool.acquire().await.unwrap();
        let o = repo::list_orgs_aktiv(&mut conn, k).await.unwrap().remove(0);
        assert_eq!(o.id, ko);
        let oa = leere_bestaende(&o.fremde_org_kennung);
        // Eine andere Meldung hat inzwischen geliefert: Die Stände sind nicht mehr die gemeldeten.
        for (u, s) in [
            (o.unterschrift_stand + 1, o.stammdaten_stand),
            (o.unterschrift_stand, 0),
        ] {
            let a = apply_bestaende(
                &mut conn,
                &o,
                &oa,
                true,
                None,
                (u, s),
                "2026-11-13 12:01:00",
            )
            .await
            .unwrap();
            assert!(a.schluessel.is_empty() && a.zeilen == 0, "{u}/{s}");
        }
        drop(conn);
        assert_eq!(
            zustand_und_fahrzeuge(&pool).await,
            ("gueltig".to_string(), 1)
        );
    }

    #[tokio::test]
    async fn aktuelle_bestaende_raeumen_ab() {
        let (pool, k, _) = elw_mit_uebernommenem().await;
        let mut conn = pool.acquire().await.unwrap();
        let o = repo::list_orgs_aktiv(&mut conn, k).await.unwrap().remove(0);
        let oa = leere_bestaende(&o.fremde_org_kennung);
        let staende = (o.unterschrift_stand, o.stammdaten_stand);
        let a = apply_bestaende(
            &mut conn,
            &o,
            &oa,
            true,
            None,
            staende,
            "2026-11-13 12:01:00",
        )
        .await
        .unwrap();
        assert_eq!(a.schluessel.len(), 1);
        assert_eq!(a.zeilen, 1);
        drop(conn);
        assert_eq!(
            zustand_und_fahrzeuge(&pool).await,
            ("widerrufen".to_string(), 0)
        );
    }

    #[tokio::test]
    async fn ohne_quelle_bleiben_die_zeilen() {
        let (pool, k, _) = elw_mit_uebernommenem().await;
        let mut conn = pool.acquire().await.unwrap();
        let o = repo::list_orgs_aktiv(&mut conn, k).await.unwrap().remove(0);
        let oa = leere_bestaende(&o.fremde_org_kennung);
        let staende = (o.unterschrift_stand, o.stammdaten_stand);
        let a = apply_bestaende(
            &mut conn,
            &o,
            &oa,
            false,
            None,
            staende,
            "2026-11-13 12:01:00",
        )
        .await
        .unwrap();
        assert_eq!((a.schluessel.len(), a.zeilen), (1, 0));
        drop(conn);
        assert_eq!(
            zustand_und_fahrzeuge(&pool).await,
            ("widerrufen".to_string(), 1)
        );
    }

    #[test]
    fn antwort_eines_aelteren_hubs_nennt_keine_faehigkeiten() {
        let a: MeldenAntwort = serde_json::from_value(serde_json::json!({
            "name": "Hub", "softwarestand": "1", "protokoll": PROTOKOLL, "orgs": []
        }))
        .expect("ältere Antwort");
        assert!(!a.hinweise);
        assert!(!a.web_push);
        assert!(!a.ios_push);
        assert_eq!(
            a.ios_push_gesperrt_seit, None,
            "älterer Hub: nicht gesperrt"
        );
    }

    #[test]
    fn alte_antwort_ohne_feld_heisst_keine_mitarbeit() {
        // Ein Stand vor LLH-1817 nennt `rolle_mitarbeit` weder in der Anfrage noch in der Antwort.
        let mut v = serde_json::to_value(anfrage(&["h/1"], &[])).unwrap();
        v.as_object_mut().unwrap().remove("rolle_mitarbeit");
        let a: MeldenAnfrage = serde_json::from_value(v).unwrap();
        assert!(!a.rolle_mitarbeit, "Anfrage");
        let a: MeldenAntwort = serde_json::from_value(serde_json::json!({
            "name": "Hub", "softwarestand": "1", "protokoll": PROTOKOLL, "orgs": []
        }))
        .expect("ältere Antwort");
        assert!(!a.rolle_mitarbeit, "Antwort");
        // Der eigene Stand nennt die Fähigkeit in beiden Richtungen.
        assert_eq!(
            serde_json::to_value(anfrage(&[], &[])).unwrap()["rolle_mitarbeit"],
            serde_json::json!(true)
        );
    }

    #[test]
    fn alte_meldung_ohne_feld_heisst_keine_eigenen_rollen() {
        // Ein Stand vor LLH-2282 nennt `rollen_rechte` weder in der Anfrage noch in der Antwort.
        let mut v = serde_json::to_value(anfrage(&["h/1"], &[])).unwrap();
        v.as_object_mut().unwrap().remove("rollen_rechte");
        let a: MeldenAnfrage = serde_json::from_value(v).unwrap();
        assert!(!a.rollen_rechte, "Anfrage");
        let a: MeldenAntwort = serde_json::from_value(serde_json::json!({
            "name": "Hub", "softwarestand": "1", "protokoll": PROTOKOLL, "orgs": []
        }))
        .expect("ältere Antwort");
        assert!(!a.rollen_rechte, "Antwort");
        assert_eq!(
            serde_json::to_value(anfrage(&[], &[])).unwrap()["rollen_rechte"],
            serde_json::json!(true)
        );
    }

    #[test]
    fn alte_meldung_ohne_feld_heisst_kein_lesen_je_modul() {
        // Ein Stand vor LLH-2526 nennt `rollen_lesen` weder in der Anfrage noch in der Antwort.
        let mut v = serde_json::to_value(anfrage(&["h/1"], &[])).unwrap();
        v.as_object_mut().unwrap().remove("rollen_lesen");
        let a: MeldenAnfrage = serde_json::from_value(v).unwrap();
        assert!(!a.rollen_lesen, "Anfrage");
        let a: MeldenAntwort = serde_json::from_value(serde_json::json!({
            "name": "Hub", "softwarestand": "1", "protokoll": PROTOKOLL, "orgs": []
        }))
        .expect("ältere Antwort");
        assert!(!a.rollen_lesen, "Antwort");
        assert_eq!(
            serde_json::to_value(anfrage(&[], &[])).unwrap()["rollen_lesen"],
            serde_json::json!(true)
        );
    }

    #[test]
    fn antwort_ueber_der_grenze_oder_mit_doppelter_org_ist_ungueltig() {
        assert!(check_antwort(&antwort(1, unterschrift::LIEFERUNGEN_MAX)).is_ok());
        let mut doppelt = antwort(2, 0);
        doppelt.orgs[1].org = doppelt.orgs[0].org.clone();
        assert!(check_antwort(&doppelt).is_err(), "Org doppelt");
        assert!(check_antwort(&antwort(ORGS_MAX, 0)).is_ok());
        assert!(check_antwort(&antwort(ORGS_MAX + 1, 0)).is_err());
        assert!(check_antwort(&antwort(1, unterschrift::LIEFERUNGEN_MAX + 1)).is_err());
        assert!(
            check_antwort(&antwort(2, unterschrift::LIEFERUNGEN_MAX / 2 + 1)).is_err(),
            "die Grenze gilt für die ganze Antwort, nicht je Org"
        );
    }

    /// Die größte Lieferung eines Unterschriftsschlüssels: jedes Feld so groß, wie es beim
    /// Registrieren und Gegenzeichnen höchstens angenommen wird.
    fn groesste_lieferung() -> UnterschriftSchluesselLieferung {
        // Jedes Feld so groß, wie es beim Registrieren und Gegenzeichnen höchstens angenommen
        // wird; Namen und Bezeichnung mit Umlauten (zwei Byte je Zeichen).
        use crate::auth::unterschrift::pruefen::{
            AUTHENTICATOR_DATA_MAX, CLIENT_DATA_JSON_MAX, CREDENTIAL_ID_MAX, SIGNATUR_MAX,
        };
        let cid = "A".repeat(CREDENTIAL_ID_MAX);
        let name = "ü".repeat(unterschrift::NAME_MAX);
        let bezeichnung = "ü".repeat(crate::auth::unterschrift::BEZEICHNUNG_MAX);
        let erklaerung = serde_json::to_string(&serde_json::json!({
            "typ": "unterschriftsschluessel-aufnahme", "org": "k".repeat(88),
            "credential_id": cid, "schluessel_hash": "h".repeat(43),
            "fingerabdruck": "F".repeat(39), "inhaber": name,
            "zeitpunkt": "2026-11-08 12:00:00", "rp_id": "r".repeat(253),
            "origin": "o".repeat(261), "alg": "es256"
        }))
        .expect("Erklärung");
        serde_json::from_value(serde_json::json!({
            "id": i64::MAX, "benutzer_name": name, "credential_id": cid,
            "schluessel": "s".repeat(87), "alg": "es256", "rp_id": "r".repeat(253),
            "origin": "o".repeat(261), "bezeichnung": bezeichnung,
            "zustand": "widerrufen", "stand": i64::MAX,
            "gegenzeichnung": {
                "erklaerung": erklaerung,
                "assertion": {
                    "credential_id": cid,
                    "authenticator_data": "a".repeat(AUTHENTICATOR_DATA_MAX),
                    "client_data_json": "c".repeat(CLIENT_DATA_JSON_MAX),
                    "signatur": "s".repeat(SIGNATUR_MAX)
                },
                "unterzeichner_credential_id": cid
            }
        }))
        .expect("Lieferung")
    }

    /// Die meldende Seite liefert ihre Schlüssel in der Meldung (LLH-1678, design.md D6): Die
    /// größte Lieferung passt allein ins Budget, sonst bliebe sie ewig hängen. Die größte zulässige
    /// Meldung passt in die Körpergrenze des Meldepfads (LLH-1877), sonst lehnte die erreichte
    /// Seite jede Meldung ab, und die Kopplung meldete sich dauerhaft vergeblich. Gerechnet wird
    /// von oben: die Hülle mit [`ORGS_MAX`] Orgs und Widerrufen, jedes Feld an seiner Grenze,
    /// dazu die Budgets der Führungsakten und der Schlüssel samt allem, was sie nicht mitzählen.
    #[test]
    fn groesste_anfrage_passt_in_die_grenze() {
        use super::super::extractor::body_max;
        let lieferung = groesste_lieferung();
        let eine = serde_json::to_vec(&lieferung).expect("JSON").len();
        assert!(
            eine <= UNTERSCHRIFT_ANFRAGE_BYTES,
            "{eine} Byte je Schlüssel über {UNTERSCHRIFT_ANFRAGE_BYTES}"
        );
        // Die erreichte Seite baut die Org-Kennung selbst (`org_kennung`: UUID, `/`, `i64`, höchstens
        // 56 Zeichen); 88 ist die Grenze, die sie an der Org eines Einlösers prüft
        // (`routes::instanz`, `KENNUNG_MAX + 24`), also mit Luft.
        let kennung = "k".repeat(88);
        let mut a = anfrage(
            &vec![kennung.as_str(); ORGS_MAX],
            &vec![kennung.as_str(); ORGS_MAX],
        );
        for o in &mut a.orgs {
            o.unterschrift_stand = i64::MIN;
            o.stammdaten_stand = i64::MIN;
            o.unterschrift_grundstock_bis = Some(i64::MIN);
            o.stammdaten_checksum = Some("0".repeat(stammdaten_bestand::CHECKSUM_LEN));
        }
        a.fuehrung_bis = i64::MIN;
        a.fuehrung_gesendet_bis = i64::MIN;
        // `config::instanz_anzeigename` lässt 120 Zeichen; ein Steuerzeichen kostet in JSON sechs
        // Byte (`\u0001`).
        a.name = "\u{1}".repeat(120);
        a.softwarestand = "s".repeat(64);
        a.stammdaten_arten = stammdaten::eigene_arten();
        a.age_empfaenger = Some("a".repeat(AGE_EMPFAENGER_MAX));
        a.age_empfaenger_pq = Some("a".repeat(AGE_EMPFAENGER_PQ_MAX));
        a.schluessel_pq = Some("a".repeat(super::super::hybrid::MLDSA65_OEFFENTLICH_B64));
        a.datentraeger_verschluesselt = true;
        a.tls_zertifikat = Some("f".repeat(64));
        let huelle = serde_json::to_vec(&a).expect("JSON").len();
        // Führung: `build_ausgang` packt Akten bis `MELDUNG_BYTES` zusammen, dazu höchstens ein
        // Komma je Akte.
        let fuehrung = fuehrung_austausch::MELDUNG_BYTES + fuehrung_austausch::AKTEN_MAX;
        // Schlüssel: Inhalte bis `UNTERSCHRIFT_ANFRAGE_BYTES` über alle Orgs (`melden_einmal_mit`),
        // dazu je Org der Rahmen des Felds und je Lieferung höchstens ein Komma; eine Lieferung
        // ist länger als ein Byte, also höchstens so viele Kommas wie Byte im Budget.
        let rahmen = r#","unterschrift":[]"#.len();
        let schluessel = 2 * UNTERSCHRIFT_ANFRAGE_BYTES + ORGS_MAX * rahmen;
        let groesste = huelle + fuehrung + schluessel;
        let grenze = body_max(MELDEN_PFAD);
        assert!(groesste <= grenze, "{groesste} Byte über {grenze}");
        // Die Rechnung liegt über einer gebauten Meldung mit großer Akte und großem Schlüssel.
        a.orgs[0].unterschrift = vec![lieferung; UNTERSCHRIFT_ANFRAGE_BYTES / eine];
        let akte = fuehrung_austausch::tests::akte_mit_bytes(fuehrung_austausch::AKTE_BYTES);
        a.fuehrung = vec![akte];
        let gebaut = serde_json::to_vec(&a).expect("JSON").len();
        assert!(
            gebaut <= groesste,
            "{gebaut} Byte über der Rechnung {groesste}"
        );
    }

    /// LLH-2638: die erreichte Seite nimmt den pq-Empfänger, wenn er kommt und lesbar ist, sonst
    /// den klassischen; ein pq-Empfänger über der Grenze weist die Meldung ab.
    #[test]
    fn age_ziel_bevorzugt_pq_und_grenze() {
        let pq = crate::age_schluessel::neue_identitaet()
            .to_public()
            .to_string();
        let klassisch = crate::age_schluessel::neue_klassische_identitaet()
            .to_public()
            .to_string();
        assert!(pq.len() > AGE_EMPFAENGER_MAX && pq.len() <= AGE_EMPFAENGER_PQ_MAX);
        let mut a = anfrage(&[], &[]);
        assert_eq!(a.age_ziel(), None);
        a.age_empfaenger = Some(klassisch.clone());
        assert_eq!(a.age_ziel(), Some(klassisch.as_str()));
        a.age_empfaenger_pq = Some(pq.clone());
        assert_eq!(a.age_ziel(), Some(pq.as_str()));
        // Unlesbar oder klassisch im pq-Feld: der klassische gilt.
        a.age_empfaenger_pq = Some("age1pq1kaputt".into());
        assert_eq!(a.age_ziel(), Some(klassisch.as_str()));
        a.age_empfaenger_pq = Some(klassisch.clone());
        assert_eq!(a.age_ziel(), Some(klassisch.as_str()));
        a.age_empfaenger_pq = Some("a".repeat(AGE_EMPFAENGER_PQ_MAX));
        assert!(dedupe_anfrage(&a).is_ok());
        a.age_empfaenger_pq = Some("a".repeat(AGE_EMPFAENGER_PQ_MAX + 1));
        assert!(dedupe_anfrage(&a).is_err());
        // Eine meldende Seite vor LLH-2638 schickt das Feld nicht: der klassische gilt.
        let mut json = serde_json::to_value(&a).unwrap();
        json.as_object_mut().unwrap().remove("age_empfaenger_pq");
        let alt: MeldenAnfrage = serde_json::from_value(json).unwrap();
        assert_eq!(alt.age_ziel(), Some(klassisch.as_str()));
    }

    /// Die größte zulässige Antwort muss in [`ANTWORT_MAX`] passen, sonst bliebe Melden bei vielen
    /// Schlüsseln dauerhaft an einer unlesbaren Antwort hängen.
    #[test]
    fn groesste_antwort_passt_in_die_lesegrenze() {
        let lieferung = groesste_lieferung();
        let mut a = antwort(ORGS_MAX, 0);
        for o in &mut a.orgs {
            o.org = "k".repeat(88);
        }
        a.fuehrung_bis = i64::MAX;
        a.fuehrung_mehr = true;
        // Hülle: alle Org-Einträge, ohne Schlüssel, Stammdaten und Akten.
        let huelle = serde_json::to_vec(&a).expect("JSON").len();
        a.orgs[0].unterschrift = vec![lieferung.clone(); unterschrift::LIEFERUNGEN_MAX];
        // Der volle Bestand der Schlüssel (LLH-1871) geht wie die Lieferungen vom Budget ab.
        let bestand = vec![i64::MAX; unterschrift::BESTAND_MAX];
        let bestand_bytes = serde_json::to_vec(&bestand).expect("JSON").len();
        a.orgs[1].unterschrift_bestand = Some(bestand);
        let unterschrift_bytes = serde_json::to_vec(&lieferung).expect("JSON").len()
            * unterschrift::LIEFERUNGEN_MAX
            + bestand_bytes;
        // Führungsakten (LLH-1672): `build_ausgang` packt höchstens `ANTWORT_BYTES`, je Akte
        // höchstens `AKTE_BYTES`.
        let akte = fuehrung_austausch::tests::akte_mit_bytes(fuehrung_austausch::AKTE_BYTES);
        let akte_bytes = serde_json::to_vec(&akte).expect("JSON").len();
        let akten =
            (fuehrung_austausch::ANTWORT_BYTES / akte_bytes).min(fuehrung_austausch::AKTEN_MAX);
        assert!(
            akten > 0,
            "die größte Akte des Ausgangs passt in eine Antwort"
        );
        a.fuehrung = vec![akte; akten];
        // Die Teile der Antwort: Schlüssel und Stammdaten zusammen höchstens `STAMMDATEN_BUDGET`
        // (die Stammdaten füllen nur auf, was die Schlüssel übrig lassen), die Führung höchstens
        // `ANTWORT_BYTES`, die Reserve trägt Hülle, Trennzeichen der Akten und eine einzelne
        // übergroße Stammdatenzeile (höchstens die halbe Reserve).
        assert!(
            unterschrift_bytes <= STAMMDATEN_BUDGET,
            "{unterschrift_bytes} Byte Schlüssel sprengen das Budget"
        );
        assert_eq!(
            STAMMDATEN_BUDGET + fuehrung_austausch::ANTWORT_BYTES + stammdaten::ANTWORT_RESERVE,
            ANTWORT_MAX,
            "die Führung geht vom Budget der Stammdaten ab"
        );
        assert!(
            huelle + fuehrung_austausch::AKTEN_MAX + stammdaten::ANTWORT_RESERVE / 2
                <= stammdaten::ANTWORT_RESERVE,
            "{huelle} Byte Hülle lassen keinen Platz für eine übergroße Stammdatenzeile"
        );
        // Gegenprobe am Stück: volle Schlüssel und Akten, der Rest des Budgets als Stammdaten.
        let groesse = serde_json::to_vec(&a).expect("JSON").len();
        let stammdaten_rest = STAMMDATEN_BUDGET - unterschrift_bytes;
        assert!(
            groesse + stammdaten_rest + stammdaten::ANTWORT_RESERVE / 2 < ANTWORT_MAX,
            "{groesse} Byte und {stammdaten_rest} Byte Stammdaten passen nicht in {ANTWORT_MAX}"
        );
    }

    #[test]
    fn abstand_verdoppelt_sich_bis_zur_obergrenze() {
        assert_eq!(next_abstand(60, 0), 60);
        assert_eq!(next_abstand(60, 1), 120);
        assert_eq!(next_abstand(60, 3), 480);
        assert_eq!(next_abstand(60, 4), 600);
        assert_eq!(next_abstand(60, 40), 600);
        assert_eq!(
            next_abstand(900, 2),
            900,
            "Grundabstand über der Grenze bleibt"
        );
    }

    #[test]
    fn adresse_wird_normalisiert() {
        assert_eq!(
            normalize_adresse(" https://Hub.Example.org/ ").unwrap(),
            "https://hub.example.org"
        );
        assert_eq!(
            normalize_adresse("https://hub.example.org:8443/lifeline/?x=1#y").unwrap(),
            "https://hub.example.org:8443/lifeline"
        );
        assert_eq!(
            normalize_adresse("http://127.0.0.1:3000").unwrap(),
            "http://127.0.0.1:3000"
        );
        assert!(normalize_adresse("http://hub.example.org").is_err());
        assert!(normalize_adresse("ftp://hub.example.org").is_err());
        assert!(normalize_adresse("https://nutzer:pw@hub.example.org").is_err());
        assert!(normalize_adresse("hub.example.org").is_err());
    }

    /// Zwei meldende Kopplungen ohne Gegenüber im Netz; die Meldung ersetzt eine Attrappe.
    async fn zwei_meldende() -> SqlitePool {
        let pool = crate::db::test_pool().await;
        for id in [1, 2] {
            sqlx::query(
                "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
                 gegenueber_name, richtung, zustand, gegenueber_adresse) \
                 VALUES (?, ?, 'x', 'G', 'meldet_sich', 'aktiv', 'https://h')",
            )
            .bind(id)
            .bind(format!("g{id}"))
            .execute(&pool)
            .await
            .unwrap();
        }
        pool
    }

    async fn fehlversuch(pool: &SqlitePool, id: i64) -> (Option<String>, i64, Option<String>) {
        sqlx::query_as(
            "SELECT letzter_fehler, fehlversuche, naechste_meldung_at FROM instanz_kopplung \
             WHERE id = ?",
        )
        .bind(id)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    /// LLH-2184 (INST-06): Scheitert die Meldung einer Kopplung, meldet sich die nächste trotzdem;
    /// die gescheiterte bekommt Fehler und Abstand, statt jeden Tick wieder vorn zu stehen.
    #[tokio::test]
    async fn eine_gescheiterte_kopplung_haelt_die_naechste_nicht_an() {
        let pool = zwei_meldende().await;
        let gemeldet = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let g = gemeldet.clone();
        let jetzt = crate::zeit::jetzt();
        let r = run_durchlauf_mit(&pool, move |_pool, k| {
            let g = g.clone();
            async move {
                if k.id == 1 {
                    return Err(AppError::Internal("kaputt".into()));
                }
                g.lock().unwrap().push(k.id);
                Ok(())
            }
        })
        .await;
        assert!(
            r.is_err(),
            "der Lauf meldet den Fehler nach allen Kopplungen (LLH-1674)"
        );
        assert_eq!(*gemeldet.lock().unwrap(), vec![2]);
        let (fehler, versuche, naechste) = fehlversuch(&pool, 1).await;
        assert!(fehler.is_some_and(|f| f.contains("kaputt")));
        assert_eq!(versuche, 1);
        assert!(naechste.is_some_and(|n| n > jetzt), "Abstand gesetzt");
        assert_eq!(fehlversuch(&pool, 2).await.1, 0);
    }

    /// LLH-2184 (INST-06): Eine Panik in der Meldung einer Kopplung beendet den Lauf nicht und
    /// zählt wie ein Fehler.
    #[tokio::test]
    async fn eine_panik_in_einer_kopplung_haelt_die_naechste_nicht_an() {
        let pool = zwei_meldende().await;
        let gemeldet = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let g = gemeldet.clone();
        let r = run_durchlauf_mit(&pool, move |_pool, k| {
            let g = g.clone();
            async move {
                assert_ne!(k.id, 1, "Attrappe: Panik in Kopplung 1");
                g.lock().unwrap().push(k.id);
                Ok(())
            }
        })
        .await;
        assert!(r.is_err(), "auch eine Panik meldet der Lauf am Ende");
        assert_eq!(*gemeldet.lock().unwrap(), vec![2]);
        let (fehler, versuche, _) = fehlversuch(&pool, 1).await;
        assert_eq!(fehler.as_deref(), Some(MELDUNG_ABGEBROCHEN));
        assert_eq!(versuche, 1);
    }

    /// LLH-2184 (Audit R1): Stammdaten-`daten`, die kein Objekt sind, ließen `translate` beim
    /// Schreiben einer Spalte in Panik geraten; die Antwort gilt als ungültig.
    #[test]
    fn stammdaten_ohne_objekt_lehnt_die_antwort_ab() {
        let mit = |daten: Option<serde_json::Value>| {
            let mut a = antwort(1, 0);
            a.orgs[0].stammdaten = vec![StammdatenLieferung {
                art: "einheit_typ".into(),
                schluessel: "1".into(),
                stand: 1,
                geloescht: false,
                daten,
                geheimnis: None,
                ursprung: None,
            }];
            a
        };
        assert!(check_antwort(&mit(Some(serde_json::json!(5)))).is_err());
        assert!(check_antwort(&mit(Some(serde_json::json!("x")))).is_err());
        assert!(check_antwort(&mit(Some(serde_json::json!([1])))).is_err());
        assert!(check_antwort(&mit(Some(serde_json::json!({})))).is_ok());
        assert!(check_antwort(&mit(None)).is_ok());
    }
}
