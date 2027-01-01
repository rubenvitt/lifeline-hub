//! Prüfung eines selbst gewählten neuen Passworts (LLH-2284).
//!
//! Zwei Stufen, Regel in `src/AGENTS.md`, „Benutzername und KDF“:
//!
//! - [`pruefe_sofort`] ohne Netz: Länge und die eingebettete Liste häufiger Passwörter.
//! - [`Leckpruefung::pruefe`] beim Leckdienst (`api.pwnedpasswords.com`), nur mit
//!   `--passwort-leckpruefung`. Nach dem k-Anonymitäts-Verfahren gehen nur die ersten fünf
//!   Zeichen des SHA-1-Hashes hinaus, mit `Add-Padding: true`, damit die Größe der Antwort nichts
//!   verrät. Jeder Fehler des Dienstes nimmt das Passwort an (ADR-0167).
//!
//! Die Liste `haeufige_passwoerter.txt` stammt aus SecLists
//! (`Passwords/Common-Credentials/xato-net-10-million-passwords-10000.txt`, abgerufen am
//! 07.12.2026), MIT-Lizenz, Copyright (c) 2018 Daniel Miessler. Gefiltert auf 8 bis 128 Zeichen
//! (kürzere lehnt die Länge ab), kleingeschrieben, sortiert, ohne Doppelte:
//!
//! ```text
//! curl -sS https://raw.githubusercontent.com/danielmiessler/SecLists/master/Passwords/Common-Credentials/xato-net-10-million-passwords-10000.txt \
//!   | LC_ALL=C awk '{sub(/\r$/,"")} length($0)>=8 && length($0)<=128' | tr 'A-Z' 'a-z' \
//!   | LC_ALL=C sort -u > crates/lifeline-einsatz/src/auth/haeufige_passwoerter.txt
//! ```

use crate::ausgehend::Zweck;
use crate::error::AppError;
use crate::http_begrenzt::{lies_begrenzt, LeseFehler, DECKEL_LECKPRUEFUNG};
use crate::log_drossel::Sammelzeile;
use sha1::{Digest, Sha1};
use std::collections::HashSet;
use std::sync::LazyLock;
use std::time::Duration;

/// Adresse des Leckdienstes; fest, ohne Schalter für einen Spiegel (Design-Doc, Ansatz 3).
const LECKDIENST: &str = "https://api.pwnedpasswords.com";

/// Zeitlimit für den ganzen Abruf: die Person wartet auf die Antwort.
const ZEITLIMIT: Duration = Duration::from_secs(3);

/// Meldung bei einem Treffer, gleich für Liste und Leckdienst: sie verrät nicht, ob die
/// Online-Prüfung eingeschaltet ist.
pub(crate) const MELDUNG_LECK: &str =
    "Dieses Passwort ist aus bekannten Datenlecks bekannt und deshalb unsicher. Bitte ein anderes wählen.";

/// Die eingebettete Liste, eine Zeile je Passwort (kleingeschrieben, 8–128 Zeichen, sortiert).
const LISTE: &str = include_str!("haeufige_passwoerter.txt");

static HAEUFIGE: LazyLock<HashSet<&'static str>> = LazyLock::new(|| LISTE.lines().collect());

/// Die Stufe ohne Netz: 400 bei falscher Länge (`pruefe_passwort_laenge`), 422 mit
/// [`MELDUNG_LECK`], wenn das Passwort (ohne Groß- und Kleinschreibung) in der Liste steht.
pub fn pruefe_sofort(passwort: &str) -> Result<(), AppError> {
    crate::auth::passwort_pruefung::pruefe_passwort_laenge(passwort)?;
    if HAEUFIGE.contains(passwort.to_lowercase().as_str()) {
        return Err(AppError::UnprocessableEntity(MELDUNG_LECK.into()));
    }
    Ok(())
}

/// Online-Stufe der Prüfung (`--passwort-leckpruefung`). `Default` ist aus: kein Client, keine
/// Verbindung, [`Leckpruefung::pruefe`] nimmt alles an.
#[derive(Clone, Default)]
pub struct Leckpruefung {
    ziel: Option<Ziel>,
}

#[derive(Clone)]
struct Ziel {
    client: reqwest::Client,
    basis: String,
}

impl std::fmt::Debug for Leckpruefung {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Leckpruefung")
            .field("an", &self.is_an())
            .finish()
    }
}

/// Warum die Online-Stufe ein Passwort ohne Antwort annimmt; steht so im Log, ohne Bezug zum
/// Passwort.
enum Ausfall {
    Netz(reqwest::Error),
    Status(reqwest::StatusCode),
    Antwort(LeseFehler),
}

impl std::fmt::Display for Ausfall {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Ausfall::Netz(e) => write!(f, "Netz: {e}"),
            Ausfall::Status(s) => write!(f, "Status {s}"),
            Ausfall::Antwort(e) => write!(f, "Antwort: {e}"),
        }
    }
}

impl Leckpruefung {
    /// Eingeschaltet gegen den Leckdienst.
    pub fn an() -> Self {
        Self::mit_basis(LECKDIENST)
    }

    /// Eingeschaltet gegen eine andere Basisadresse. Nur für Tests mit einem Stub des Dienstes;
    /// der Betrieb kennt keinen Schalter dafür.
    #[doc(hidden)]
    pub fn mit_basis(basis: &str) -> Self {
        let client = crate::ausgehend::client_builder(Zweck::Leckpruefung)
            .redirect(reqwest::redirect::Policy::none())
            .timeout(ZEITLIMIT)
            .build();
        match client {
            Ok(client) => Self {
                ziel: Some(Ziel {
                    client,
                    basis: basis.trim_end_matches('/').to_string(),
                }),
            },
            Err(e) => {
                tracing::warn!(fehler = %e, "Leckprüfung aus: HTTP-Client nicht baubar");
                Self::default()
            }
        }
    }

    /// Ob die Online-Stufe fragt.
    pub fn is_an(&self) -> bool {
        self.ziel.is_some()
    }

    /// 422 mit [`MELDUNG_LECK`], wenn der Dienst das Passwort kennt; sonst und bei jedem Fehler
    /// des Dienstes `Ok`.
    pub async fn pruefe(&self, passwort: &str) -> Result<(), AppError> {
        let Some(ziel) = &self.ziel else {
            return Ok(());
        };
        let (praefix, suffix) = zerlege(passwort);
        match ziel.frage(&praefix).await {
            Ok(antwort) if ist_treffer(&antwort, &suffix) => {
                Err(AppError::UnprocessableEntity(MELDUNG_LECK.into()))
            }
            Ok(_) => Ok(()),
            Err(ausfall) => {
                static AUSFALL: Sammelzeile = Sammelzeile::neu();
                if let Some(f) = AUSFALL.zaehlen() {
                    tracing::warn!(
                        ausfall = %ausfall,
                        anzahl = f.anzahl,
                        seit_s = f.seit_s,
                        "Leckprüfung nicht erreichbar, Passwort angenommen; Sammelzeile, \
                         höchstens eine je Minute"
                    );
                }
                Ok(())
            }
        }
    }
}

impl Ziel {
    /// Die Bereichsantwort des Dienstes für ein Präfix aus fünf Hex-Zeichen.
    async fn frage(&self, praefix: &str) -> Result<String, Ausfall> {
        let resp = self
            .client
            .get(format!("{}/range/{praefix}", self.basis))
            .header("Add-Padding", "true")
            .send()
            .await
            .map_err(|e| Ausfall::Netz(e.without_url()))?;
        if resp.status() != reqwest::StatusCode::OK {
            return Err(Ausfall::Status(resp.status()));
        }
        let rumpf = lies_begrenzt(resp, DECKEL_LECKPRUEFUNG)
            .await
            .map_err(Ausfall::Antwort)?;
        Ok(String::from_utf8_lossy(&rumpf).into_owned())
    }
}

/// SHA-1 des Passworts als Hex in Großbuchstaben, geteilt in die fünf Zeichen, die hinausgehen,
/// und die 35, die bleiben.
fn zerlege(passwort: &str) -> (String, String) {
    let hash: String = Sha1::digest(passwort.as_bytes())
        .iter()
        .map(|b| format!("{b:02X}"))
        .collect();
    let (praefix, suffix) = hash.split_at(5);
    (praefix.to_string(), suffix.to_string())
}

/// Ob die Antwort (`SUFFIX:ANZAHL` je Zeile) den Suffix mit einer Anzahl über 0 nennt.
/// Füllzeilen tragen 0; eine unlesbare Anzahl zählt nicht.
fn ist_treffer(antwort: &str, suffix: &str) -> bool {
    antwort.lines().any(|zeile| {
        zeile.trim().split_once(':').is_some_and(|(s, anzahl)| {
            s.eq_ignore_ascii_case(suffix) && anzahl.trim().parse::<u64>().is_ok_and(|n| n > 0)
        })
    })
}

/// Mindestlänge für Passwörter in Zeichen (AUTH-08: nicht in Bytes). Gilt beim Anlegen durch den
/// Admin und beim Self-Service-Wechsel (LFH-471) — beide prüfen über [`pruefe_passwort_laenge`].
pub const PASSWORT_MIN_LEN: usize = 8;

/// Höchstlänge für neue Passwörter in Zeichen (LFH-921). Der Login nimmt höchstens 4 KiB Body an
/// (`AUTH_START_BODY_MAX` in `src/app.rs`); ein längeres Passwort ließe sich setzen, aber nie
/// wieder eingeben. 128 Zeichen passen auch JSON-escaped (bis 12 Byte je Zeichen) neben einen
/// ebenso langen Namen in die Grenze.
pub const PASSWORT_MAX_LEN: usize = 128;

/// 400, wenn ein neues Passwort kürzer als [`PASSWORT_MIN_LEN`] oder länger als
/// [`PASSWORT_MAX_LEN`] Zeichen ist. Eine Stelle für die Grenzen und ihre Meldungen, damit
/// Anlegen und Wechsel nicht auseinanderlaufen. Selbst gewählte Passwörter (Wechsel, Festlegen)
/// gehen zusätzlich durch `auth::passwort_pruefung` (LLH-2284), das diese Prüfung einschließt.
pub fn pruefe_passwort_laenge(passwort: &str) -> Result<(), AppError> {
    if passwort.chars().count() < PASSWORT_MIN_LEN {
        return Err(AppError::Validation(format!(
            "Passwort muss mindestens {PASSWORT_MIN_LEN} Zeichen haben"
        )));
    }
    if passwort.chars().count() > PASSWORT_MAX_LEN {
        return Err(AppError::Validation(format!(
            "Passwort darf höchstens {PASSWORT_MAX_LEN} Zeichen haben"
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn haeufiges_passwort_ist_422_auch_in_grossbuchstaben() {
        for pw in ["password", "PassWord", "12345678", "QWERTYUIOP"] {
            match pruefe_sofort(pw) {
                Err(AppError::UnprocessableEntity(m)) => assert_eq!(m, MELDUNG_LECK),
                x => panic!("{pw}: {x:?}"),
            }
        }
    }

    #[test]
    fn seltenes_passwort_ist_ok() {
        assert!(pruefe_sofort("Kaffeekanne-Lagekarte-7").is_ok());
    }

    #[test]
    fn laenge_geht_vor_liste() {
        assert!(matches!(
            pruefe_sofort("1234567"),
            Err(AppError::Validation(_))
        ));
    }

    #[test]
    fn zerlegung_nach_bekanntem_vektor() {
        // SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
        assert_eq!(
            zerlege("password"),
            (
                "5BAA6".to_string(),
                "1E4C9B93F3F0682250B6CF8331B7EE68FD8".to_string()
            )
        );
    }

    #[test]
    fn antwort_auswerten() {
        let s = "1E4C9B93F3F0682250B6CF8331B7EE68FD8";
        assert!(ist_treffer(
            &format!("0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n{s}:3730471\r\n"),
            s
        ));
        assert!(ist_treffer(&format!("{}:2\n", s.to_lowercase()), s));
        assert!(!ist_treffer(&format!("{s}:0\r\n"), s), "Füllzeile");
        assert!(!ist_treffer("0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n", s));
        assert!(!ist_treffer(&format!("{s}:kaputt\r\n"), s));
    }

    #[tokio::test]
    async fn aus_nimmt_alles_an() {
        assert!(!Leckpruefung::default().is_an());
        assert!(Leckpruefung::default().pruefe("password").await.is_ok());
    }

    /// Wer auf die Antwort wartet, wartet höchstens 3 s. Virtuelle Uhr: gemessen wird nur die
    /// Frist, nicht die Geschwindigkeit des Rechners (LLH-2771).
    #[tokio::test(start_paused = true)]
    async fn schweigender_dienst_nimmt_nach_drei_sekunden_an() {
        // Ein Port, der annimmt, aber nie antwortet.
        let stumm = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let leck = Leckpruefung::mit_basis(&format!("http://{}", stumm.local_addr().unwrap()));

        let beginn = tokio::time::Instant::now();
        let ergebnis = tokio::time::timeout(Duration::from_secs(60), leck.pruefe("password"))
            .await
            .expect("der Abruf hat eine Frist");
        let dauer = beginn.elapsed();

        assert!(
            ergebnis.is_ok(),
            "ohne Antwort gilt das Passwort als angenommen"
        );
        assert!(
            dauer >= Duration::from_secs(3) && dauer < Duration::from_secs(4),
            "{dauer:?}"
        );
    }

    #[test]
    fn liste_ist_sortiert_klein_und_8_bis_128_zeichen() {
        let zeilen: Vec<&str> = LISTE.lines().collect();
        assert!(zeilen.len() > 3000, "{}", zeilen.len());
        for z in &zeilen {
            let n = z.chars().count();
            assert!((8..=128).contains(&n), "{z:?}");
            assert_eq!(*z, z.to_lowercase(), "{z:?}");
        }
        for paar in zeilen.windows(2) {
            assert!(paar[0] < paar[1], "{paar:?}");
        }
    }
}
