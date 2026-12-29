//! Extractor für signierte Anfragen gekoppelter Instanzen (design.md D3, Muster ADR-0005):
//! Signatur, Ziel, Methode, Pfad, Body-Hash, Zeitfenster, Wiederholschutz und Protokollfenster
//! sind geprüft, bevor ein Handler läuft. Jede Ablehnung ist 401 ohne Grund nach außen; der Grund
//! steht im Log. Der Body wird erst nach der Signatur gelesen, und Fehlversuche vor einer gültigen
//! Signatur sperren die Quelle (429, LLH-2182).

use super::identitaet::{self, Identitaet};
use super::repo::{self, KopplungZeile};
use super::signatur::{self, Anfrage, SignaturError, SCHEMA, TYP_ANFRAGE, UHR_TOLERANZ_S};
use super::{protokollfenster, Protokollfenster, PROTOKOLL};
use crate::auth::rate_limit;
use crate::error::AppError;
use crate::extract::PeerIp;
use crate::log_drossel::SammelzeileJe;
use axum::body::Bytes;
use axum::extract::{FromRef, FromRequest, FromRequestParts, Request};
use axum::http::header::AUTHORIZATION;
use axum::response::{IntoResponse, Response};
use chrono::{TimeZone, Utc};
use sqlx::SqlitePool;
use std::net::IpAddr;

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
    /// Das geprüfte Token, für [`signatur::is_pq_beleg`].
    pub token: String,
}

/// So viele Zeichen einer frei gewählten `kid` stehen höchstens im Log (LLH-2232).
const KID_IM_LOG: usize = 8;

/// Drossel der Zeile „Anfrage einer Instanz abgelehnt“ vor der Signatur, je Grund, bei gefundener
/// Kopplung je Grund und Kopplung (LLH-2232, [`reject_gezaehlt`]). Der Schlüssel ist nie die
/// `kid`: Die wählt der Absender frei, und die Tabelle wüchse mit jeder Anfrage. Die Gründe sind
/// eine feste Menge („ohne Token“, „unbekannte Instanz“, die Texte von [`SignaturError`]).
static ABGELEHNT_VOR_SIGNATUR: SammelzeileJe = SammelzeileJe::neu();

/// Drossel derselben Zeile nach gefundener Kopplung, je Kennung der Kopplung (LLH-2182): Wer ein
/// mitgeschnittenes Token wiederholt, flutet sonst das Log. Höchstens so viele Schlüssel, wie es
/// Kopplungen gibt.
static ABGELEHNT_KOPPLUNG: SammelzeileJe = SammelzeileJe::neu();

/// Von wem eine abgelehnte Anfrage kommt, so weit es im Log stehen darf.
#[derive(Clone, Copy)]
enum Absender<'a> {
    /// Kein lesbarer Kopf.
    Keiner,
    /// `kid` aus dem Kopf, zu der es keine Kopplung gibt: frei gewählt und bis 32 KiB lang, im Log
    /// nur ihre ersten [`KID_IM_LOG`] Zeichen.
    Unbekannt(&'a str),
    /// Kennung einer gefundenen Kopplung, aus der eigenen Tabelle.
    Kopplung(&'a str),
}

impl std::fmt::Display for Absender<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Absender::Keiner => f.write_str("ohne Kennung"),
            Absender::Unbekannt(kid) => {
                let anfang: String = kid.chars().take(KID_IM_LOG).collect();
                let gekuerzt = if anfang.len() < kid.len() { "…" } else { "" };
                write!(
                    f,
                    "unbekannte kid {anfang:?}{gekuerzt} ({} Bytes)",
                    kid.len()
                )
            }
            Absender::Kopplung(kennung) => write!(f, "Kopplung {kennung:?}"),
        }
    }
}

/// Schreibt die Zeile „Anfrage einer Instanz abgelehnt“, höchstens eine je
/// [`crate::log_drossel::SAMMEL_ABSTAND`] und `schluessel`, mit der Zahl der Ablehnungen seither
/// (LLH-2232). `true`, wenn sie geschrieben wurde.
fn ablehnung_melden(
    drossel: &SammelzeileJe,
    schluessel: &str,
    grund: &str,
    absender: Absender<'_>,
    peer_ip: Option<IpAddr>,
) -> bool {
    let Some(faellig) = drossel.zaehlen(schluessel) else {
        return false;
    };
    tracing::warn!(
        grund,
        absender = %absender,
        peer_ip = ?peer_ip,
        anzahl = faellig.anzahl,
        seit_s = faellig.seit_s,
        "Anfrage einer Instanz abgelehnt (Sammelzeile, höchstens eine je Minute und Grund bzw. Kopplung)"
    );
    true
}

/// Ablehnung nach gefundener Kopplung, die nicht als Fehlversuch zählt; Logzeile gedrosselt je
/// Kennung der Kopplung ([`ABGELEHNT_KOPPLUNG`]).
fn reject(grund: &str, kennung: &str) -> AppError {
    ablehnung_melden(
        &ABGELEHNT_KOPPLUNG,
        kennung,
        grund,
        Absender::Kopplung(kennung),
        None,
    );
    AppError::Unauthorized
}

/// Ablehnung, bevor eine gültige Signatur feststeht (LLH-2182, INST-05): zählt als Fehlversuch der
/// Quelle ([`rate_limit::instanz`]), die nach [`rate_limit::MAX_FEHLVERSUCHE`] je Fenster gesperrt
/// wird. Die Logzeile drosselt zusätzlich [`ABGELEHNT_VOR_SIGNATUR`] je Grund (LLH-2232): Wer viele
/// Adressen hat, käme sonst mit einer Zeile je Anfrage durch. Ist die Kopplung schon gefunden
/// (Signatur ungültig, fremdes Ziel), je Grund und Kopplung: Eine Flut mit der Kennung von A
/// verdeckt sonst die falsche Signatur von B. Beides ist eine endliche Menge, nie die `kid`.
fn reject_gezaehlt(peer_ip: Option<IpAddr>, grund: &str, absender: Absender<'_>) -> AppError {
    if let Some(ip) = peer_ip {
        rate_limit::instanz::fehlversuch(ip);
    }
    let schluessel = match absender {
        Absender::Kopplung(kennung) => format!("{grund} {kennung}"),
        Absender::Keiner | Absender::Unbekannt(_) => grund.to_string(),
    };
    ablehnung_melden(
        &ABGELEHNT_VOR_SIGNATUR,
        &schluessel,
        grund,
        absender,
        peer_ip,
    );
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
/// (ADR-0192).
enum Ablehnung {
    Unsigniert(AppError),
    Signiert {
        identitaet: Identitaet,
        ziel_kennung: String,
        bezug: String,
        fehler: AppError,
        hybrid: bool,
    },
}

impl From<AppError> for Ablehnung {
    fn from(fehler: AppError) -> Self {
        Ablehnung::Unsigniert(fehler)
    }
}

impl<S> FromRequest<S> for GekoppelteInstanz
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = Response;

    async fn from_request(req: Request, state: &S) -> Result<Self, Self::Rejection> {
        match pruefen(req, state).await {
            Ok(instanz) => Ok(instanz),
            Err(Ablehnung::Unsigniert(fehler)) => Err(fehler.into_response()),
            Err(Ablehnung::Signiert {
                identitaet,
                ziel_kennung,
                bezug,
                fehler,
                hybrid,
            }) => Err(signed_fehler(&identitaet, &ziel_kennung, &bezug, fehler, hybrid).await),
        }
    }
}

/// Reihenfolge (LLH-2182, INST-05): Sperre der Quelle, Kopf, Kopplung, Signatur mit Ziel, Methode,
/// Pfad und Zeit, Wiederholschutz; erst dann der Body und sein Hash, danach Protokoll und Zustand.
/// Ein Fremder mit der Kennung einer gekoppelten Instanz belegt so keinen Speicher für den Body und
/// je Versuch nur die Lesezugriffe für Kopplung und eigene Identität, bis seine Quelle gesperrt ist.
async fn pruefen<S>(req: Request, state: &S) -> Result<GekoppelteInstanz, Ablehnung>
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    let pool = SqlitePool::from_ref(state);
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
        .ok_or_else(|| reject_gezaehlt(peer_ip, "ohne Token", Absender::Keiner))?
        .to_string();
    let kopf = signatur::parse_kopf(&token, TYP_ANFRAGE)
        .map_err(|e| reject_gezaehlt(peer_ip, &e.to_string(), Absender::Keiner))?;
    let kopplung = {
        let mut conn = pool.acquire().await.map_err(AppError::from)?;
        repo::find_kopplung(&mut conn, &kopf.kid).await?
    }
    .ok_or_else(|| {
        reject_gezaehlt(
            peer_ip,
            "unbekannte Instanz",
            Absender::Unbekannt(&kopf.kid),
        )
    })?;
    // Ab hier steht im Log die Kennung aus der eigenen Tabelle, nicht die aus dem Kopf.
    let kennung = kopplung.gegenueber_kennung.as_str();
    let schluessel = kopplung
        .pruefschluessel()
        .ok_or_else(|| reject("gespeicherter Schlüssel unlesbar", kennung))?;
    let identitaet = identitaet::load_or_create(&pool)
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
            reject_gezaehlt(peer_ip, &e.to_string(), Absender::Kopplung(kennung))
        } else {
            reject(&e.to_string(), kennung)
        }
    })?;
    if kopplung.zustand() == Some(super::InstanzKopplungZustand::VomGegenueberWiderrufen) {
        return Err(reject("Kopplung vom Gegenüber widerrufen", kennung).into());
    }
    // Wiederholschutz vor dem Body: Ein mitgeschnittenes Token, erneut geschickt, belegt keinen
    // Speicher für seinen Body (LLH-2182). Die `jti` verbraucht auch eine Anfrage, die danach am
    // Body scheitert; der Absender schickt ohnehin jede Anfrage mit neuer `jti`.
    let bis = Utc
        .timestamp_opt(claims.exp + UHR_TOLERANZ_S, 0)
        .single()
        .map(crate::zeit::formatiere_utc)
        .ok_or_else(|| reject("Ablauf unlesbar", kennung))?;
    if !repo::remember_jti(&pool, &kopplung.gegenueber_kennung, &claims.jti, &bis).await? {
        return Err(reject("Wiederholung", kennung).into());
    }
    // Ab hier gilt die Signatur: Fehler gehen signiert an den Absender (INST-08).
    let signiert = |fehler: AppError| Ablehnung::Signiert {
        identitaet: identitaet.clone(),
        ziel_kennung: kopplung.gegenueber_kennung.clone(),
        bezug: claims.jti.clone(),
        fehler,
        hybrid: is_hybrid_pv(claims.pv),
    };
    let body = match axum::body::to_bytes(body, body_max(parts.uri.path())).await {
        Ok(b) => b,
        Err(_) => {
            return Err(signiert(AppError::PayloadTooLarge(
                "Anfrage ist zu groß.".into(),
            )))
        }
    };
    signatur::check_body(&claims, &body).map_err(|e| reject(&e.to_string(), kennung))?;
    if let Err(fehler) = check_protokoll(parts.uri.path(), claims.pv) {
        return Err(signiert(fehler));
    }
    // Außer Melden (das Widerrufe überbringt) und der Aussage über das Zertifikat (die vor der
    // ersten Meldung nötig sein kann, LLH-1497) nur bei aktiver Kopplung.
    if parts.uri.path() != MELDEN_PFAD
        && parts.uri.path() != super::melden::ZERTIFIKAT_PFAD
        && kopplung.zustand() != Some(super::InstanzKopplungZustand::Aktiv)
    {
        return Err(reject("Kopplung nicht aktiv", kennung).into());
    }
    Ok(GekoppelteInstanz {
        kopplung,
        claims,
        body,
        identitaet,
        token,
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

/// Ob die Antwort auf eine Anfrage mit Protokoll `pv` hybrid signiert wird (LLH-2653): Der
/// Absender nennt seinen Stand signiert in der Anfrage, das ist frischer als die Kopplung.
fn is_hybrid_pv(pv: u32) -> bool {
    pv >= super::PROTOKOLL_HYBRID
}

impl GekoppelteInstanz {
    /// Ob die Antwort an den Absender hybrid signiert wird ([`is_hybrid_pv`]).
    pub fn is_hybrid(&self) -> bool {
        is_hybrid_pv(self.claims.pv)
    }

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
            self.is_hybrid(),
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
            self.is_hybrid(),
        )
    }
}

/// Eine JSON-Antwort mit Signatur im Kopf [`signatur::ANTWORT_KOPF`]; `hybrid` wie bei
/// [`signatur::sign_antwort`].
pub fn signed_antwort<T: serde::Serialize>(
    identitaet: &Identitaet,
    ziel_kennung: &str,
    bezug: &str,
    status: axum::http::StatusCode,
    wert: &T,
    hybrid: bool,
) -> axum::response::Response {
    let body = serde_json::to_vec(wert).expect("Antwort ist serialisierbar");
    signed_body(identitaet, ziel_kennung, bezug, status, body, hybrid)
}

/// Ein Fehler als signierte Antwort: Status und Body wie [`AppError`] ihn nach außen gibt.
pub async fn signed_fehler(
    identitaet: &Identitaet,
    ziel_kennung: &str,
    bezug: &str,
    fehler: AppError,
    hybrid: bool,
) -> Response {
    let unsigniert = fehler.into_response();
    let status = unsigniert.status();
    let body = axum::body::to_bytes(unsigniert.into_body(), BODY_MAX)
        .await
        .map(|b| b.to_vec())
        .unwrap_or_else(|_| b"{}".to_vec());
    signed_body(identitaet, ziel_kennung, bezug, status, body, hybrid)
}

/// Fertiger JSON-Body mit Signatur im Kopf [`signatur::ANTWORT_KOPF`].
fn signed_body(
    identitaet: &Identitaet,
    ziel_kennung: &str,
    bezug: &str,
    status: axum::http::StatusCode,
    body: Vec<u8>,
    hybrid: bool,
) -> Response {
    let token = signatur::sign_antwort(
        identitaet,
        ziel_kennung,
        bezug,
        status.as_u16(),
        &body,
        Utc::now().timestamp(),
        hybrid,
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

    fn zeilen(log: &str) -> Vec<&str> {
        log.lines()
            .filter(|z| z.contains("Anfrage einer Instanz abgelehnt"))
            .collect()
    }

    /// Akzeptanzkriterium LLH-2232: 1000 Ablehnungen „ohne Token“ mit wechselnder Adresse ergeben
    /// eine Zeile; die Drossel zählt je Grund, die Adresse teilt die Zählung nicht. Dass der
    /// Eingang über diese Drossel läuft, belegt `erfundene_kennungen_fuellen_das_log_nicht`.
    /// Mutationsprobe: ohne Drossel 1000 Zeilen.
    #[test]
    fn tausend_anfragen_ohne_token_sind_eine_zeile() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let drossel = SammelzeileJe::neu();
        for i in 0..1000u32 {
            let ip = IpAddr::from(std::net::Ipv6Addr::from(0x2001_0db8_u128 << 96 | i as u128));
            ablehnung_melden(
                &drossel,
                "ohne Token",
                "ohne Token",
                Absender::Keiner,
                Some(ip),
            );
        }

        let log = puffer.text();
        assert_eq!(zeilen(&log).len(), 1, "{log}");
    }

    /// Mutationsprobe: mit einer Zählung für alle Gründe schwiege „Signatur ungültig“.
    #[test]
    fn ein_lauter_grund_verdeckt_keinen_leisen() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let drossel = SammelzeileJe::neu();
        for _ in 0..100 {
            ablehnung_melden(&drossel, "ohne Token", "ohne Token", Absender::Keiner, None);
        }
        let signatur = SignaturError::Signatur.to_string();
        ablehnung_melden(
            &drossel,
            &signatur,
            &signatur,
            Absender::Kopplung("hub-1"),
            None,
        );

        let log = puffer.text();
        let zeilen = zeilen(&log);
        assert_eq!(zeilen.len(), 2, "{log}");
        assert!(zeilen[1].contains("Signatur ungültig") && zeilen[1].contains("hub-1"));
    }

    /// Akzeptanzkriterium LLH-2232: Die frei gewählte `kid` einer unbekannten Instanz steht nur
    /// mit ihren ersten Zeichen im Log, auch bei 32 KiB. Mutationsprobe: die ganze `kid` loggen.
    #[test]
    fn unbekannte_kid_steht_nur_gekuerzt_im_log() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let kid = format!("abcdefgh{}", "X".repeat(32 * 1024));
        ablehnung_melden(
            &SammelzeileJe::neu(),
            "unbekannte Instanz",
            "unbekannte Instanz",
            Absender::Unbekannt(&kid),
            None,
        );

        let log = puffer.text();
        let zeilen = zeilen(&log);
        assert_eq!(zeilen.len(), 1, "{log}");
        assert!(zeilen[0].contains("abcdefgh"), "{log}");
        assert!(!zeilen[0].contains("abcdefghX"), "{log}");
        assert!(zeilen[0].len() < 1024, "{log}");
    }

    /// Ein Steuerzeichen in der `kid` bricht die Zeile nicht um (Debug-Schreibweise).
    #[test]
    fn kid_mit_zeilenumbruch_faelscht_keine_zeile() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        ablehnung_melden(
            &SammelzeileJe::neu(),
            "unbekannte Instanz",
            "unbekannte Instanz",
            Absender::Unbekannt("a\nINFO x"),
            None,
        );
        let log = puffer.text();
        assert_eq!(log.lines().count(), 1, "{log}");
    }

    /// Der Instanz-Eingang drosselt je Grund, nie je `kid`: 1000 erfundene Kennungen mit
    /// demselben Grund ergeben eine Zeile. Mutationsprobe: `kid` als Schlüssel.
    #[test]
    fn erfundene_kennungen_fuellen_das_log_nicht() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        // Eigener Grund, damit kein anderer Test dieselbe Zählung der statischen Drossel trifft.
        let grund = "Testgrund LLH-2232";
        for i in 0..1000 {
            let kid = format!("erfunden-{i}");
            let _ = reject_gezaehlt(None, grund, Absender::Unbekannt(&kid));
        }
        let log = puffer.text();
        assert_eq!(zeilen(&log).len(), 1, "{log}");
    }

    /// Vor der Signatur, aber mit gefundener Kopplung (Signatur ungültig, fremdes Ziel), zählt
    /// jede Kopplung für sich: Wer mit der Kennung von A flutet, verdeckt nicht die falsche
    /// Signatur von B nach einem Schlüsselwechsel. Mutationsprobe: Schlüssel nur der Grund.
    #[test]
    fn eine_geflutete_kopplung_verdeckt_keine_andere() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        let grund = SignaturError::Signatur.to_string();
        for _ in 0..100 {
            let _ = reject_gezaehlt(None, &grund, Absender::Kopplung("test-llh-2232-a"));
        }
        let _ = reject_gezaehlt(None, &grund, Absender::Kopplung("test-llh-2232-b"));
        let log = puffer.text();
        let zeilen = zeilen(&log);
        assert_eq!(zeilen.len(), 2, "{log}");
        assert!(zeilen[1].contains("test-llh-2232-b"), "{log}");
    }

    /// „…“ steht nur, wenn wirklich gekürzt wurde.
    #[test]
    fn kurze_kid_steht_ohne_auslassungszeichen() {
        assert_eq!(
            Absender::Unbekannt("abc").to_string(),
            r#"unbekannte kid "abc" (3 Bytes)"#
        );
        assert_eq!(
            Absender::Unbekannt("abcdefghi").to_string(),
            r#"unbekannte kid "abcdefgh"… (9 Bytes)"#
        );
    }

    /// Nach gefundener Kopplung je Kennung: eine laute Kopplung verdeckt keine leise.
    #[test]
    fn ablehnungen_nach_der_kopplung_je_kennung() {
        let (puffer, _log) = crate::test_log::LogPuffer::einfangen();
        for _ in 0..100 {
            let _ = reject("Wiederholung", "test-llh-2232-laut");
        }
        let _ = reject("Wiederholung", "test-llh-2232-leise");
        let log = puffer.text();
        let zeilen = zeilen(&log);
        assert_eq!(zeilen.len(), 2, "{log}");
        assert!(zeilen[1].contains("test-llh-2232-leise"), "{log}");
    }
}
