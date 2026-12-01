//! Extractor für signierte Anfragen gekoppelter Instanzen (design.md D3, Muster ADR-0005):
//! Signatur, Ziel, Methode, Pfad, Body-Hash, Zeitfenster, Wiederholschutz und Protokollfenster
//! sind geprüft, bevor ein Handler läuft. Jede Ablehnung ist 401 ohne Grund nach außen; der Grund
//! steht im Log. Der Body wird erst nach der Signatur gelesen, und Fehlversuche vor einer gültigen
//! Signatur sperren die Quelle (429, LLH-2182).

use super::identitaet::{self, parse_oeffentlich, Identitaet};
use super::repo::{self, KopplungZeile};
use super::signatur::{self, Anfrage, SignaturError, SCHEMA, TYP_ANFRAGE, UHR_TOLERANZ_S};
use super::{protokollfenster, Protokollfenster, PROTOKOLL};
use crate::app::AppState;
use crate::auth::rate_limit;
use crate::error::AppError;
use crate::extract::PeerIp;
use axum::body::Bytes;
use axum::extract::{FromRequest, FromRequestParts, Request};
use axum::http::header::AUTHORIZATION;
use axum::response::{IntoResponse, Response};
use chrono::{TimeZone, Utc};
use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::{LazyLock, Mutex};
use std::time::Instant;

/// Größter Body einer Anfrage zwischen Instanzen, soweit der Pfad keine eigene Grenze hat
/// ([`body_max`]).
pub const BODY_MAX: usize = 64 * 1024;

/// Größter Body einer Meldung (LLH-1877). Die größte zulässige Meldung trägt
/// `melden::ORGS_MAX` Orgs und ebenso viele Widerrufe, volle Führungsakten
/// (`fuehrung_austausch::MELDUNG_BYTES`) und volles Schlüsselbudget
/// (`melden::UNTERSCHRIFT_ANFRAGE_BYTES`), zusammen rund 140 KiB; das passte nicht in
/// [`BODY_MAX`], und die erreichte Seite lehnte jede Meldung einer Instanz mit vielen Orgs ab.
/// Eine eigene Grenze statt gekürzter Budgets, weil schon die Org-Einträge allein über 64 KiB
/// kommen können. Beleg: Test `melden::tests::groesste_anfrage_passt_in_die_grenze`.
pub const MELDEN_MAX: usize = 192 * 1024;

/// Pfad, der auch bei zu großem Abstand der Protokollversionen geht (design.md D5).
pub const MELDEN_PFAD: &str = "/api/instance/check-in";

/// Pfad des Abgleichs der Einsätze (LLH-1492, design.md D6); er trägt größere Pakete.
pub const SPIEGEL_PFAD: &str = "/api/instance/mirror";

/// Körpergrenze je Pfad: der Abgleich trägt Lieferungen, Melden die Liste aller Orgs, alles
/// andere bleibt bei [`BODY_MAX`].
pub fn body_max(pfad: &str) -> usize {
    match pfad {
        SPIEGEL_PFAD => super::spiegel::paket::SPIEGEL_MAX,
        MELDEN_PFAD => MELDEN_MAX,
        _ => BODY_MAX,
    }
}

/// Eine geprüfte Anfrage einer gekoppelten Instanz.
#[derive(Debug)]
pub struct GekoppelteInstanz {
    pub kopplung: KopplungZeile,
    pub claims: Anfrage,
    pub body: Bytes,
    /// Die eigene Identität, mit der die Antwort signiert wird.
    pub identitaet: Identitaet,
}

/// Ablehnung nach gefundener Kopplung, die nicht als Fehlversuch zählt. Die Logzeile kommt
/// höchstens einmal je [`rate_limit::MELDE_ABSTAND`] und Kennung, mit der Zahl der still
/// abgewiesenen (LLH-2182): Wer ein mitgeschnittenes Token wiederholt, flutet sonst das Log. Die
/// Tabelle hat höchstens so viele Einträge, wie es Kopplungen gibt.
fn reject(grund: &str, kennung: &str) -> AppError {
    static ZULETZT: LazyLock<Mutex<HashMap<String, (Option<Instant>, u64)>>> =
        LazyLock::new(|| Mutex::new(HashMap::new()));
    let jetzt = Instant::now();
    let still = {
        let mut tabelle = ZULETZT.lock().unwrap_or_else(|e| e.into_inner());
        let eintrag = tabelle.entry(kennung.to_string()).or_insert((None, 0));
        if eintrag.0.is_none_or(|zuletzt| {
            jetzt.saturating_duration_since(zuletzt) >= rate_limit::MELDE_ABSTAND
        }) {
            let still = eintrag.1;
            *eintrag = (Some(jetzt), 0);
            Some(still)
        } else {
            eintrag.1 += 1;
            None
        }
    };
    if let Some(still) = still {
        tracing::warn!(kennung, grund, still, "Anfrage einer Instanz abgelehnt");
    }
    AppError::Unauthorized
}

/// Ablehnung, bevor eine gültige Signatur feststeht (LLH-2182, INST-05): zählt als Fehlversuch der
/// Quelle ([`rate_limit::instanz`]). Die Logzeile drosselt damit die Sperre: etwa
/// [`rate_limit::MAX_FEHLVERSUCHE`] je Fenster und Quelle (gleichzeitige Anfragen kommen alle an der
/// Sperrprüfung vorbei, wie bei der Anmeldung), danach eine je Minute.
fn reject_gezaehlt(peer_ip: Option<IpAddr>, grund: &str, kennung: Option<&str>) -> AppError {
    if let Some(ip) = peer_ip {
        rate_limit::instanz::fehlversuch(ip);
    }
    tracing::warn!(kennung = ?kennung, peer_ip = ?peer_ip, grund, "Anfrage einer Instanz abgelehnt");
    AppError::Unauthorized
}

/// 429 für eine am Instanz-Eingang gesperrte Quelle ([`rate_limit::instanz`]). Die Logzeile ist
/// eine Sammelzeile über alle Quellen (LLH-2320): höchstens eine je Minute, mit der Zahl der
/// seither abgewiesenen Anfragen und der gerade gesperrten Quellen. Mit einer Zeile je Quelle
/// schriebe ein Fremder mit vielen Adressen (ein IPv6-/48) je Adresse eine.
fn quelle_pruefen(
    peer_ip: Option<IpAddr>,
    drossel: &crate::log_drossel::Sammelzeile,
) -> Result<(), AppError> {
    let Some(ip) = peer_ip else {
        return Ok(());
    };
    if !rate_limit::instanz::ist_gesperrt(ip) {
        return Ok(());
    }
    if let Some(rate_limit::SperrMeldung {
        anzahl,
        seit_s,
        quellen,
    }) = rate_limit::instanz::sperre_melden(drossel)
    {
        tracing::warn!(
            peer_ip = %ip,
            anzahl,
            seit_s,
            quellen,
            "Instanz-Eingang für gesperrte Quelle abgewiesen, Sammelzeile"
        );
    }
    Err(AppError::TooManyRequests(
        "Zu viele fehlgeschlagene Versuche. Bitte kurz warten.".into(),
    ))
}

/// Fehler, die zeigen, dass die Anfrage nicht vom Schlüssel der Kopplung stammt oder nicht für
/// diese Instanz gilt: Die echte Gegenstelle schickt nie ein fremdes Ziel. Alles andere (Claims,
/// Methode, Pfad, Body, Zeit) kommt mit gültiger Signatur von der Gegenstelle selbst und zählt
/// nicht; sonst sperrte etwa eine falsch gehende Uhr ihre eigene Adresse aus.
fn is_vor_signatur(e: &SignaturError) -> bool {
    matches!(
        e,
        SignaturError::Form
            | SignaturError::Algorithmus
            | SignaturError::Signatur
            | SignaturError::Ziel
    )
}

/// Ablehnung durch den Extractor (LLH-2182, INST-08): bis die Signatur gilt unsigniert (meist 401
/// ohne Grund), danach signiert an den Absender, so wie jede Antwort an eine gekoppelte Instanz
/// (ADR-0034).
enum Ablehnung {
    Unsigniert(AppError),
    Signiert {
        identitaet: Identitaet,
        ziel_kennung: String,
        bezug: String,
        fehler: AppError,
    },
}

impl From<AppError> for Ablehnung {
    fn from(fehler: AppError) -> Self {
        Ablehnung::Unsigniert(fehler)
    }
}

impl FromRequest<AppState> for GekoppelteInstanz {
    type Rejection = Response;

    async fn from_request(req: Request, state: &AppState) -> Result<Self, Self::Rejection> {
        match pruefen(req, state).await {
            Ok(instanz) => Ok(instanz),
            Err(Ablehnung::Unsigniert(fehler)) => Err(fehler.into_response()),
            Err(Ablehnung::Signiert {
                identitaet,
                ziel_kennung,
                bezug,
                fehler,
            }) => Err(signed_fehler(&identitaet, &ziel_kennung, &bezug, fehler).await),
        }
    }
}

/// Reihenfolge (LLH-2182, INST-05): Sperre der Quelle, Kopf, Kopplung, Signatur mit Ziel, Methode,
/// Pfad und Zeit, Wiederholschutz; erst dann der Body und sein Hash, danach Protokoll und Zustand.
/// Ein Fremder mit der Kennung einer gekoppelten Instanz belegt so keinen Speicher für den Body und
/// je Versuch nur die Lesezugriffe für Kopplung und eigene Identität, bis seine Quelle gesperrt ist.
async fn pruefen(req: Request, state: &AppState) -> Result<GekoppelteInstanz, Ablehnung> {
    let (mut parts, body) = req.into_parts();
    let PeerIp(peer_ip) = match PeerIp::from_request_parts(&mut parts, state).await {
        Ok(p) => p,
        Err(never) => match never {},
    };
    {
        static GESPERRT: crate::log_drossel::Sammelzeile = crate::log_drossel::Sammelzeile::neu();
        quelle_pruefen(peer_ip, &GESPERRT)?;
    }
    let token = parts
        .headers
        .get(AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix(SCHEMA))
        .and_then(|v| v.strip_prefix(' '))
        .ok_or_else(|| reject_gezaehlt(peer_ip, "ohne Token", None))?
        .to_string();
    let kopf = signatur::parse_kopf(&token, TYP_ANFRAGE)
        .map_err(|e| reject_gezaehlt(peer_ip, &e.to_string(), None))?;
    let kopplung = {
        let mut conn = state.pool.acquire().await.map_err(AppError::from)?;
        repo::find_kopplung(&mut conn, &kopf.kid).await?
    }
    .ok_or_else(|| reject_gezaehlt(peer_ip, "unbekannte Instanz", Some(&kopf.kid)))?;
    let schluessel = parse_oeffentlich(&kopplung.gegenueber_schluessel)
        .ok_or_else(|| reject("gespeicherter Schlüssel unlesbar", &kopf.kid))?;
    let identitaet = identitaet::load_or_create(&state.pool)
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?;
    // Der Absender signiert den API-Pfad ohne den Pfad seiner Basisadresse; ein Proxy vor
    // dieser Instanz darf ein Präfix abschneiden, die Prüfung sieht denselben Pfad.
    let pfad = parts
        .uri
        .path_and_query()
        .map(|p| p.as_str())
        .unwrap_or_else(|| parts.uri.path());
    let jetzt = Utc::now().timestamp();
    let claims = signatur::verify_anfrage_ohne_body(
        &token,
        &schluessel,
        &kopplung.gegenueber_kennung,
        &identitaet.kennung,
        parts.method.as_str(),
        pfad,
        jetzt,
    )
    .map_err(|e| {
        if is_vor_signatur(&e) {
            reject_gezaehlt(peer_ip, &e.to_string(), Some(&kopf.kid))
        } else {
            reject(&e.to_string(), &kopf.kid)
        }
    })?;
    if kopplung.zustand() == Some(super::InstanzKopplungZustand::VomGegenueberWiderrufen) {
        return Err(reject("Kopplung vom Gegenüber widerrufen", &kopf.kid).into());
    }
    // Wiederholschutz vor dem Body: Ein mitgeschnittenes Token, erneut geschickt, belegt keinen
    // Speicher für seinen Body (LLH-2182). Die `jti` verbraucht auch eine Anfrage, die danach am
    // Body scheitert; der Absender schickt ohnehin jede Anfrage mit neuer `jti`.
    let bis = Utc
        .timestamp_opt(claims.exp + UHR_TOLERANZ_S, 0)
        .single()
        .map(crate::zeit::formatiere_utc)
        .ok_or_else(|| reject("Ablauf unlesbar", &kopf.kid))?;
    if !repo::remember_jti(&state.pool, &kopplung.gegenueber_kennung, &claims.jti, &bis).await? {
        return Err(reject("Wiederholung", &kopf.kid).into());
    }
    // Ab hier gilt die Signatur: Fehler gehen signiert an den Absender (INST-08).
    let signiert = |fehler: AppError| Ablehnung::Signiert {
        identitaet: identitaet.clone(),
        ziel_kennung: kopplung.gegenueber_kennung.clone(),
        bezug: claims.jti.clone(),
        fehler,
    };
    let body = match axum::body::to_bytes(body, body_max(parts.uri.path())).await {
        Ok(b) => b,
        Err(_) => {
            return Err(signiert(AppError::PayloadTooLarge(
                "Anfrage ist zu groß.".into(),
            )))
        }
    };
    signatur::check_body(&claims, &body).map_err(|e| reject(&e.to_string(), &kopf.kid))?;
    if let Err(fehler) = check_protokoll(parts.uri.path(), claims.pv) {
        return Err(signiert(fehler));
    }
    // Außer Melden (das Widerrufe überbringt) und der Aussage über das Zertifikat (die vor der
    // ersten Meldung nötig sein kann, LLH-1497) nur bei aktiver Kopplung.
    if parts.uri.path() != MELDEN_PFAD
        && parts.uri.path() != super::melden::ZERTIFIKAT_PFAD
        && kopplung.zustand() != Some(super::InstanzKopplungZustand::Aktiv)
    {
        return Err(reject("Kopplung nicht aktiv", &kopf.kid).into());
    }
    Ok(GekoppelteInstanz {
        kopplung,
        claims,
        body,
        identitaet,
    })
}

/// Protokollfenster (design.md D5): Melden geht immer, alles andere nur bei höchstens einem Stand
/// Abstand (sonst 426).
pub fn check_protokoll(pfad: &str, pv: u32) -> Result<(), AppError> {
    if pfad != MELDEN_PFAD && protokollfenster(PROTOKOLL, pv) != Protokollfenster::Voll {
        return Err(AppError::UpgradeRequired(format!(
            "Protokoll {pv} wird hier nicht mehr verstanden (hier {PROTOKOLL}); nur Melden geht."
        )));
    }
    Ok(())
}

impl GekoppelteInstanz {
    /// Liest den Body als JSON; kaputt → 400 im `{error}`-Format.
    pub fn json<T: serde::de::DeserializeOwned>(&self) -> Result<T, AppError> {
        serde_json::from_slice(&self.body)
            .map_err(|e| AppError::Validation(format!("Body unlesbar: {e}")))
    }

    /// Ein Fehler als signierte Antwort an den Absender, im `{error}`-Format von [`AppError`]
    /// (LLH-2182, INST-08).
    pub async fn fehler(&self, fehler: AppError) -> Response {
        signed_fehler(
            &self.identitaet,
            &self.kopplung.gegenueber_kennung,
            &self.claims.jti,
            fehler,
        )
        .await
    }

    /// Das Ergebnis eines Handlers: Erfolg wie geliefert (schon über [`Self::antwort`] signiert),
    /// ein Fehler über [`Self::fehler`]. Jeder Handler des Instanz-Eingangs antwortet so.
    pub async fn signiert(&self, ergebnis: Result<Response, AppError>) -> Response {
        match ergebnis {
            Ok(antwort) => antwort,
            Err(fehler) => self.fehler(fehler).await,
        }
    }

    /// Eine signierte JSON-Antwort an den Absender (design.md D3).
    pub fn antwort<T: serde::Serialize>(
        &self,
        status: axum::http::StatusCode,
        wert: &T,
    ) -> axum::response::Response {
        signed_antwort(
            &self.identitaet,
            &self.kopplung.gegenueber_kennung,
            &self.claims.jti,
            status,
            wert,
        )
    }
}

/// Eine JSON-Antwort mit Signatur im Kopf [`signatur::ANTWORT_KOPF`].
pub fn signed_antwort<T: serde::Serialize>(
    identitaet: &Identitaet,
    ziel_kennung: &str,
    bezug: &str,
    status: axum::http::StatusCode,
    wert: &T,
) -> axum::response::Response {
    let body = serde_json::to_vec(wert).expect("Antwort ist serialisierbar");
    signed_body(identitaet, ziel_kennung, bezug, status, body)
}

/// Ein Fehler als signierte Antwort: Status und Body wie [`AppError`] ihn nach außen gibt.
pub async fn signed_fehler(
    identitaet: &Identitaet,
    ziel_kennung: &str,
    bezug: &str,
    fehler: AppError,
) -> Response {
    let unsigniert = fehler.into_response();
    let status = unsigniert.status();
    let body = axum::body::to_bytes(unsigniert.into_body(), BODY_MAX)
        .await
        .map(|b| b.to_vec())
        .unwrap_or_else(|_| b"{}".to_vec());
    signed_body(identitaet, ziel_kennung, bezug, status, body)
}

/// Fertiger JSON-Body mit Signatur im Kopf [`signatur::ANTWORT_KOPF`].
fn signed_body(
    identitaet: &Identitaet,
    ziel_kennung: &str,
    bezug: &str,
    status: axum::http::StatusCode,
    body: Vec<u8>,
) -> Response {
    let token = signatur::sign_antwort(
        identitaet,
        ziel_kennung,
        bezug,
        status.as_u16(),
        &body,
        Utc::now().timestamp(),
    );
    (
        status,
        [
            (
                axum::http::header::CONTENT_TYPE,
                "application/json".to_string(),
            ),
            (
                axum::http::HeaderName::from_static(signatur::ANTWORT_KOPF),
                token,
            ),
        ],
        body,
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Akzeptanzkriterium LLH-2320: 100 gesperrte Quellen (je ein IPv6-/64), die in derselben
    /// Minute je zehnmal anfragen, schreiben genau eine WARN-Zeile mit der Zahl der gesperrten
    /// Quellen. Mutationsprobe: mit einer Zeile je Quelle stehen 100 Zeilen da.
    #[test]
    fn gesperrte_quellen_schreiben_eine_sammelzeile() {
        let quellen: Vec<IpAddr> = (0..100u128)
            .map(|n| std::net::Ipv6Addr::from(0x2001_0db8_2321_u128 << 80 | n << 64 | 7).into())
            .collect();
        for ip in &quellen {
            for _ in 0..rate_limit::MAX_FEHLVERSUCHE {
                rate_limit::instanz::fehlversuch(*ip);
            }
        }

        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let drossel = crate::log_drossel::Sammelzeile::neu();
        for _ in 0..10 {
            for ip in &quellen {
                let err = quelle_pruefen(Some(*ip), &drossel).unwrap_err();
                assert!(matches!(err, AppError::TooManyRequests(_)), "{err:?}");
            }
        }
        assert!(quelle_pruefen(Some("192.0.2.99".parse().unwrap()), &drossel).is_ok());

        let log = puffer.text();
        let zeilen: Vec<&str> = log
            .lines()
            .filter(|z| z.contains("Instanz-Eingang für gesperrte Quelle abgewiesen"))
            .collect();
        assert_eq!(zeilen.len(), 1, "{log}");
        assert!(zeilen[0].contains("WARN"), "{log}");
        assert_eq!(crate::test_log::feld(zeilen[0], "anzahl"), Some(1), "{log}");
        // Andere Tests dürfen parallel weitere Quellen in derselben Tabelle sperren.
        let quellen_feld = crate::test_log::feld(zeilen[0], "quellen");
        assert!(quellen_feld.is_some_and(|n| n >= 100), "{log}");
    }

    #[test]
    fn melden_geht_immer_anderes_nur_im_fenster() {
        assert!(check_protokoll(MELDEN_PFAD, PROTOKOLL + 5).is_ok());
        assert!(check_protokoll("/api/instance/something", PROTOKOLL + 1).is_ok());
        let fehler = check_protokoll("/api/instance/something", PROTOKOLL + 2).unwrap_err();
        assert_eq!(fehler.status(), axum::http::StatusCode::UPGRADE_REQUIRED);
    }

    #[test]
    fn abgleich_und_melden_haben_eigene_grenzen() {
        assert_eq!(
            body_max(SPIEGEL_PFAD),
            crate::instanz::spiegel::paket::SPIEGEL_MAX
        );
        assert_eq!(body_max(MELDEN_PFAD), MELDEN_MAX);
        assert_eq!(body_max(super::super::melden::ZERTIFIKAT_PFAD), BODY_MAX);
        assert_eq!(body_max("/api/instance/something"), BODY_MAX);
    }
}
