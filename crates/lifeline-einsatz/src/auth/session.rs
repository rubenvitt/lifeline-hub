use crate::auth::provider::Anmeldeweg;
use crate::auth::Benutzer;
use crate::error::AppError;
use axum::extract::{FromRef, FromRequestParts};
use axum::http::request::Parts;
use axum_extra::extract::cookie::CookieJar;
use sqlx::SqlitePool;
use std::sync::OnceLock;

/// Name des Session-Cookies ohne TLS (LAN, Dev). Unter TLS gilt [`SESSION_COOKIE_TLS`].
pub const SESSION_COOKIE: &str = "lifeline_sid";

/// Name des Session-Cookies unter TLS (LLH-2397, ADR-0180): das Präfix `__Host-` nimmt der
/// Browser nur mit `Secure`, `Path=/` und ohne `Domain` an. Eine Nachbar-Subdomain kann es also
/// nicht setzen (Cookie Tossing). Ohne TLS legte der Browser es gar nicht ab.
pub const SESSION_COOKIE_TLS: &str = "__Host-lifeline_sid";

/// Der Name des Session-Cookies für eine Anfrage, deren Transport [`SichererTransport`] ist
/// (`secure`): unter TLS [`SESSION_COOKIE_TLS`], sonst [`SESSION_COOKIE`]. Setzen, Lesen und
/// Räumen gehen alle über diese Wahl; unter TLS gilt ein Cookie ohne Präfix als „kein Cookie“.
pub fn session_cookie_name(secure: bool) -> &'static str {
    if secure {
        SESSION_COOKIE_TLS
    } else {
        SESSION_COOKIE
    }
}

/// Der Sitzungstoken aus dem Cookie, das zum Transport gehört ([`session_cookie_name`]). Der
/// Name wird exakt verglichen: ein Cookie, das nur nach dem Kürzen von Leerzeichen so hieße,
/// fällt schon in `auth::cookie_kopf` als unlesbares Paar weg (Nicht-ASCII,
/// `tests/cookie_praefix.rs`); den `jar` dafür liest [`crate::auth::cookie_kopf::jar`].
pub fn sitzungs_token(jar: &CookieJar, secure: bool) -> Option<&str> {
    jar.get(session_cookie_name(secure)).map(|c| c.value())
}

/// Extractor: der Sitzungstoken der Anfrage aus dem Cookie ihres Transports
/// ([`sitzungs_token`]), ungeprüft. Für Routen, die nach [`CurrentUser`] nur noch den Token
/// brauchen (Push-Abos hängen an der Sitzung), ohne den Transport selbst zu bestimmen.
#[derive(Debug, Clone)]
pub struct SitzungsCookie(pub Option<String>);

impl<S: Send + Sync> FromRequestParts<S> for SitzungsCookie {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let secure = cookie_secure() || weitergeleitet_als_https(&parts.headers);
        let jar = crate::auth::cookie_kopf::jar(&parts.headers);
        Ok(SitzungsCookie(
            sitzungs_token(&jar, secure).map(str::to_string),
        ))
    }
}

/// Räumt das Session-Cookie des Transports. Das Löschen von `__Host-…` trägt selbst `Secure` und
/// `Path=/`, sonst verwirft der Browser es. Unter TLS geht ein übrig gebliebenes Cookie ohne
/// Präfix mit (Bestand von vor LLH-2397).
pub fn sitzungs_cookie_raeumen(jar: CookieJar, secure: bool) -> CookieJar {
    use axum_extra::extract::cookie::Cookie;
    let jar = jar.remove(
        Cookie::build((session_cookie_name(secure), ""))
            .path("/")
            .secure(secure)
            .build(),
    );
    if secure {
        jar.remove(Cookie::build((SESSION_COOKIE, "")).path("/").build())
    } else {
        jar
    }
}

/// Prozessweit erzwungenes `Secure` (`true` bei eigenem TLS oder `--cookie-secure`,
/// `Config::cookies_secure`; ungesetzt `false`). Hinter einem TLS-Proxy entscheidet zusätzlich
/// jede Anfrage selbst, s. [`SichererTransport`].
/// OnceLock statt AppState-Feld, damit die Inline-Test-Konstruktionen unberührt bleiben.
static COOKIE_SECURE: OnceLock<bool> = OnceLock::new();

/// Einmalig beim Serverstart setzen (`Config::cookies_secure`). Doppelsetzen wird ignoriert.
pub fn set_cookie_secure(v: bool) {
    let _ = COOKIE_SECURE.set(v);
}

/// Ob `Secure` prozessweit erzwungen ist (Default false → HTTP-Betrieb). Cookies beziehen
/// `Secure` über [`SichererTransport`], nicht hierüber.
pub fn cookie_secure() -> bool {
    *COOKIE_SECURE.get().unwrap_or(&false)
}

/// Ob ein TLS-terminierender Proxy die Anfrage als https weiterreicht: erster Wert von
/// `X-Forwarded-Proto` ist `https`. Bei einer Proxy-Kette steht der Transport zum Browser vorn.
pub fn weitergeleitet_als_https(headers: &axum::http::HeaderMap) -> bool {
    headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(',').next())
        .is_some_and(|proto| proto.trim().eq_ignore_ascii_case("https"))
}

/// Ob die Cookies dieser Antwort `Secure` tragen (LFH-603): prozessweit erzwungen (`--tls`,
/// `--cookie-secure`) oder weil ein TLS-Proxy (Traefik) die Anfrage als https weiterreicht.
/// Ein direkter http-Aufruf (LAN, Dev) bekommt kein `Secure`, sonst legte der Browser das Cookie
/// nicht ab und die Anmeldung schlüge fehl.
///
/// Anders als `X-Forwarded-For` (s. `crate::extract::PeerIp`) darf der Kopf hier ungeprüft
/// gelten: Wer ihn fälscht, ändert nur das Cookie seiner eigenen Antwort. Der Browser eines
/// anderen schickt ihn nicht, und Traefik überschreibt einen mitgeschickten Wert.
#[derive(Debug, Clone, Copy)]
pub struct SichererTransport(pub bool);

impl<S: Send + Sync> FromRequestParts<S> for SichererTransport {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        Ok(SichererTransport(
            cookie_secure() || weitergeleitet_als_https(&parts.headers),
        ))
    }
}

/// Erzeugt einen neuen, kryptografisch zufälligen Session-Token (64 Hex-Zeichen).
pub fn neuer_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("Zufallsquelle des Systems");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// SHA-256-Hex eines Session-Tokens für die At-Rest-Speicherung. In der DB steht nur dieser
/// Hash; ein 256-Bit-Zufallstoken braucht kein Salt/Argon2.
pub fn hash_token(token: &str) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(token.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Öffentliche Kennung einer Sitzung (LFH-1092): 128 Bit Zufall als Hex, unabhängig vom Token.
/// Sie steht in der Sitzungsliste und adressiert das Beenden; aus ihr folgt nichts über den Token.
fn neue_kennung() -> String {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).expect("Zufallsquelle des Systems");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Takt, in dem „zuletzt gesehen“ fortgeschrieben wird (LFH-1092, design.md D2). Eine Anfrage
/// innerhalb des Takts schreibt nichts und öffnet damit keine Schreibtransaktion; die Liste zeigt
/// den Zeitpunkt mit dieser Unschärfe.
pub const ZULETZT_GESEHEN_TAKT_MINUTEN: i64 = 5;

/// Leerlauffrist einer Personensitzung (LLH-2322): sie endet so viele Tage nach ihrer letzten
/// Benutzung. Jede angenommene Anfrage schiebt das Ende im Takt von „zuletzt gesehen“
/// ([`fortschreiben`]), nie über [`HOECHSTDAUER_TAGE`] hinaus.
pub const LEERLAUF_TAGE: i64 = 7;

/// Höchstdauer einer Personensitzung ab dem Anmelden (LLH-2322), gespeichert in
/// `session.hoechstens_bis`. Eine Quelle für die Obergrenze in der DB und das `Max-Age` des
/// Cookies (LFH-779): das Cookie lebt nie kürzer als die Sitzung dahinter.
pub const HOECHSTDAUER_TAGE: i64 = 30;

/// Legt eine neue Session für den Benutzer an (Ende nach [`LEERLAUF_TAGE`], höchstens
/// [`HOECHSTDAUER_TAGE`]) und liefert den Token.
/// `geraet` ist die grobe Bezeichnung aus dem User-Agent ([`crate::auth::geraet_bezeichnung`]),
/// `anmeldeweg` der Weg des `login_ok`-Eintrags dieser Anmeldung (LFH-1152): ihn schreiben
/// Abmeldung und Beenden der Sitzung in die Spur.
///
/// Ein Gerätekonto (LFH-892) bekommt hier nie eine Sitzung: jeder Anmeldeweg einer Person läuft
/// durch diese Funktion, ein Gerät meldet sich nur über den Kopplungscode an
/// ([`anlegen_geraet`]). Zusätzlich zum Passwort-Sentinel, der den Passwortweg schon sperrt.
pub async fn anlegen(
    pool: &SqlitePool,
    benutzer_id: i64,
    geraet: Option<&str>,
    anmeldeweg: Anmeldeweg,
) -> Result<String, AppError> {
    anlegen_mit(
        pool,
        benutzer_id,
        geraet,
        anmeldeweg,
        anmeldeweg.bestaetigt_beim_anlegen(),
    )
    .await
}

/// Wie [`anlegen`], mit ausdrücklicher Wahl, ob die Sitzung schon mit offenem
/// Bestätigungsfenster beginnt (`bestaetigt_at`, [`crate::auth::bestaetigung`], LLH-2174).
pub async fn anlegen_mit(
    pool: &SqlitePool,
    benutzer_id: i64,
    geraet: Option<&str>,
    anmeldeweg: Anmeldeweg,
    bestaetigt: bool,
) -> Result<String, AppError> {
    einfuegen(
        pool,
        benutzer_id,
        geraet,
        anmeldeweg,
        bestaetigt,
        "now",
        &format!("+{HOECHSTDAUER_TAGE} days"),
    )
    .await
}

/// Wie [`anlegen`], aber mit vorgegebener Höchstdauer `hoechstens_bis` (Format der Spalte) statt
/// [`HOECHSTDAUER_TAGE`] ab jetzt: für eine Sitzung, die aus einer anderen hervorgeht und deren
/// Höchstdauer erbt (Anmeldung im Systembrowser, LLH-2176, LLH-2322). Sie gleitet selbst bis
/// dorthin. Das Bestätigungsfenster folgt dem Anmeldeweg
/// ([`Anmeldeweg::bestaetigt_beim_anlegen`], LLH-2174).
pub async fn anlegen_bis(
    pool: &SqlitePool,
    benutzer_id: i64,
    geraet: Option<&str>,
    anmeldeweg: Anmeldeweg,
    hoechstens_bis: &str,
) -> Result<String, AppError> {
    einfuegen(
        pool,
        benutzer_id,
        geraet,
        anmeldeweg,
        anmeldeweg.bestaetigt_beim_anlegen(),
        hoechstens_bis,
        "+0 seconds",
    )
    .await
}

/// Gemeinsamer Teil von [`anlegen_mit`] und [`anlegen_bis`]: Höchstdauer ist
/// `datetime(basis, versatz)`, das Ende [`LEERLAUF_TAGE`] ab jetzt, aber nie danach.
async fn einfuegen(
    pool: &SqlitePool,
    benutzer_id: i64,
    geraet: Option<&str>,
    anmeldeweg: Anmeldeweg,
    bestaetigt: bool,
    basis: &str,
    versatz: &str,
) -> Result<String, AppError> {
    if crate::geraet::repo::ist_geraetekonto(pool, benutzer_id).await? {
        return Err(AppError::Unauthorized);
    }
    let token = neuer_token();
    sqlx::query(
        "INSERT INTO session (token_hash, benutzer_id, hoechstens_bis, expires_at, kennung, \
                              zuletzt_gesehen_at, geraet, anmeldeweg, bestaetigt_at) \
         VALUES (?1, ?2, datetime(?3, ?4), min(datetime('now', ?5), datetime(?3, ?4)), ?6, \
                 datetime('now'), ?7, ?8, CASE WHEN ?9 THEN datetime('now') END)",
    )
    .bind(hash_token(&token))
    .bind(benutzer_id)
    .bind(basis)
    .bind(versatz)
    .bind(format!("+{LEERLAUF_TAGE} days"))
    .bind(neue_kennung())
    .bind(geraet)
    .bind(anmeldeweg.as_str())
    .bind(bestaetigt)
    .execute(pool)
    .await?;
    Ok(token)
}

/// Grenze einer noch lebenden Sitzung: ihre Höchstdauer wie gespeichert und die Restlaufzeit bis
/// dorthin in Sekunden (für das `Max-Age` des Cookies, LLH-2322). Eine Sitzung von vor der
/// Höchstdauer (Spalte leer) gilt mit ihrem Ende.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SitzungEnde {
    pub hoechstens_bis: String,
    pub rest_sekunden: i64,
}

/// Das Ende der lebenden Personensitzung `kennung` von `benutzer_id` (LLH-2176); `None`, wenn es
/// sie nicht gibt, sie abgelaufen ist, einer anderen Person gehört oder eine Gerätesitzung ist.
pub async fn ende_lebender_sitzung(
    pool: &SqlitePool,
    benutzer_id: i64,
    kennung: &str,
) -> Result<Option<SitzungEnde>, AppError> {
    let zeile: Option<(String, i64)> = sqlx::query_as(
        "SELECT COALESCE(hoechstens_bis, expires_at), \
                CAST(strftime('%s', COALESCE(hoechstens_bis, expires_at)) - strftime('%s', 'now') \
                     AS INTEGER) \
         FROM session \
         WHERE kennung = ? AND benutzer_id = ? AND kopplung_id IS NULL \
           AND expires_at > datetime('now')",
    )
    .bind(kennung)
    .bind(benutzer_id)
    .fetch_optional(pool)
    .await?;
    Ok(zeile.map(|(hoechstens_bis, rest_sekunden)| SitzungEnde {
        hoechstens_bis,
        rest_sekunden,
    }))
}

/// Die Höchstdauer der lebenden Personensitzung `kennung` (LLH-2322, für `/me`); `None` für eine
/// Gerätesitzung, eine Sitzung von vor der Höchstdauer oder eine, die es nicht mehr gibt.
pub async fn hoechstens_bis_zu(
    pool: &SqlitePool,
    kennung: &str,
) -> Result<Option<String>, AppError> {
    let wert: Option<Option<String>> = sqlx::query_scalar(
        "SELECT hoechstens_bis FROM session WHERE kennung = ? AND kopplung_id IS NULL",
    )
    .bind(kennung)
    .fetch_optional(pool)
    .await?;
    Ok(wert.flatten())
}

/// Löscht die Personensitzung hinter `token`, wenn sie `benutzer_id` gehört, und liefert ihre
/// Kennung (LLH-2322, D10): eine neue Anmeldung derselben Person im selben Browser ersetzt die
/// alte. Die Sitzung einer anderen Person und eine Gerätesitzung bleiben stehen. Der Aufrufer
/// meldet die Kennung an [`crate::live::LiveHub::melde_sitzung_ende`].
pub async fn loeschen_wenn_von(
    pool: &SqlitePool,
    token: &str,
    benutzer_id: i64,
) -> Result<Option<String>, AppError> {
    let kennung: Option<Option<String>> = sqlx::query_scalar(
        "DELETE FROM session WHERE token_hash = ? AND benutzer_id = ? AND kopplung_id IS NULL \
         RETURNING kennung",
    )
    .bind(hash_token(token))
    .bind(benutzer_id)
    .fetch_optional(pool)
    .await?;
    Ok(kennung.flatten())
}

/// Löscht eine Session anhand ihres Tokens (idempotent) und liefert ihre Kennung, falls es sie
/// gab. Der Aufrufer meldet sie an [`crate::live::LiveHub::melde_sitzung_ende`].
pub async fn loeschen(pool: &SqlitePool, token: &str) -> Result<Option<String>, AppError> {
    let kennung: Option<Option<String>> =
        sqlx::query_scalar("DELETE FROM session WHERE token_hash = ? RETURNING kennung")
            .bind(hash_token(token))
            .fetch_optional(pool)
            .await?;
    Ok(kennung.flatten())
}

/// Logout: die iOS- und Android-Anmeldungen dieser Sitzung (LLH-2040, LLH-2633) und die Sitzung selbst, in einer
/// Transaktion. Getrennt könnte ein `PUT /api/ios-push/registration` derselben Sitzung dazwischen
/// das Gerät neu anmelden, und die Sitzung zu löschen setzte dann nur `session_token_hash` auf
/// NULL (Review M6). Liefert die Kennung der Sitzung wie [`loeschen`].
pub async fn abmelden(pool: &SqlitePool, token: &str) -> Result<Option<String>, AppError> {
    let mut tx = pool.begin().await?;
    crate::ios_push::repo::loeschen_fuer_sitzungen(&mut tx, &[hash_token(token)]).await?;
    crate::android_push::repo::loeschen_fuer_sitzungen(&mut tx, &[hash_token(token)]).await?;
    let kennung: Option<Option<String>> =
        sqlx::query_scalar("DELETE FROM session WHERE token_hash = ? RETURNING kennung")
            .bind(hash_token(token))
            .fetch_optional(&mut *tx)
            .await?;
    tx.commit().await?;
    Ok(kennung.flatten())
}

/// Löscht alle Sessions eines Benutzers AUSSER der zum übergebenen Token (Passwortwechsel,
/// LFH-471) und liefert ihre Kennungen. Läuft auf dem Executor des Aufrufers, damit der Wechsel
/// mit dem neuen Hash in einer Transaktion steht. Die iOS- und Android-Anmeldungen gehen mit, außer denen der
/// eigenen Sitzung, auch die ohne Sitzung (LLH-2321, wie „Alle anderen beenden“): sonst pushte
/// ein verlorenes Gerät weiter.
pub async fn andere_loeschen(
    conn: &mut sqlx::SqliteConnection,
    benutzer_id: i64,
    eigener_token: &str,
) -> Result<Vec<String>, AppError> {
    let eigener_hash = hash_token(eigener_token);
    crate::ios_push::repo::loeschen_fuer_benutzer_ausser(
        &mut *conn,
        benutzer_id,
        Some(eigener_hash.as_str()),
    )
    .await?;
    crate::android_push::repo::loeschen_fuer_benutzer_ausser(
        &mut *conn,
        benutzer_id,
        Some(eigener_hash.as_str()),
    )
    .await?;
    let kennungen: Vec<Option<String>> = sqlx::query_scalar(
        "DELETE FROM session WHERE benutzer_id = ? AND token_hash <> ? RETURNING kennung",
    )
    .bind(benutzer_id)
    .bind(&eigener_hash)
    .fetch_all(conn)
    .await?;
    Ok(kennungen.into_iter().flatten().collect())
}

/// Löscht ALLE Sessions eines Benutzers und alle seine iOS- und Android-Anmeldungen, auch die ohne Sitzung
/// (LLH-2321: sonst pushte ein verlorenes iPhone nach Einmalpasswort oder Zweitfaktor-Reset
/// weiter). Die eine Stelle für jeden Weg, der alle Sitzungen einer Person beendet; läuft auf dem
/// Executor des Aufrufers, also in dessen Transaktion. Liefert die Kennungen der Sitzungen für
/// [`crate::live::LiveHub::melde_sitzung_ende`].
pub async fn alle_loeschen(
    conn: &mut sqlx::SqliteConnection,
    benutzer_id: i64,
) -> Result<Vec<String>, AppError> {
    crate::ios_push::repo::loeschen_fuer_benutzer(&mut *conn, benutzer_id).await?;
    crate::android_push::repo::loeschen_fuer_benutzer(&mut *conn, benutzer_id).await?;
    let kennungen: Vec<Option<String>> =
        sqlx::query_scalar("DELETE FROM session WHERE benutzer_id = ? RETURNING kennung")
            .bind(benutzer_id)
            .fetch_all(conn)
            .await?;
    Ok(kennungen.into_iter().flatten().collect())
}

/// Was ein deaktiviertes Konto nicht behalten darf: alle Sitzungen samt iOS-Anmeldungen
/// ([`alle_loeschen`]; LLH-2040, sonst pushte das alte Gerät nach einer Reaktivierung wieder).
/// Die eine Stelle für jeden Weg, der `aktiv` auf 0 setzt (`deaktivieren`, `bearbeiten`,
/// Stammdaten vom Hub), in dessen Transaktion. Liefert die Kennungen der Sitzungen.
pub async fn konto_deaktiviert(
    conn: &mut sqlx::SqliteConnection,
    benutzer_id: i64,
) -> Result<Vec<String>, AppError> {
    alle_loeschen(conn, benutzer_id).await
}

/// Eine Personensitzung in der Sitzungsliste (LFH-1092). Zeitpunkte als UTC-`datetime`.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, sqlx::FromRow, utoipa::ToSchema)]
pub struct SitzungAnzeige {
    pub kennung: String,
    pub angemeldet_at: String,
    /// Letzte Anfrage dieser Sitzung, auf [`ZULETZT_GESEHEN_TAKT_MINUTEN`] genau.
    pub zuletzt_gesehen_at: String,
    /// Grobe Bezeichnung wie „Firefox · Windows“; fehlt, wenn unbekannt.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub geraet: Option<String>,
    /// Die Sitzung, mit der diese Anfrage kommt.
    pub aktuell: bool,
}

/// Die laufenden Personensitzungen eines Benutzers, zuletzt gesehen zuerst. Sitzungen
/// gekoppelter Geräte und abgelaufene erscheinen nicht. `aktuelle_kennung` markiert die eigene.
pub async fn liste(
    pool: &SqlitePool,
    benutzer_id: i64,
    aktuelle_kennung: Option<&str>,
) -> Result<Vec<SitzungAnzeige>, AppError> {
    Ok(sqlx::query_as::<_, SitzungAnzeige>(
        "SELECT kennung, erstellt_at AS angemeldet_at, \
                COALESCE(zuletzt_gesehen_at, erstellt_at) AS zuletzt_gesehen_at, geraet, \
                COALESCE(kennung = ?, 0) AS aktuell \
         FROM session \
         WHERE benutzer_id = ? AND kopplung_id IS NULL AND kennung IS NOT NULL \
           AND expires_at > datetime('now') \
         ORDER BY zuletzt_gesehen_at DESC, erstellt_at DESC, kennung",
    )
    .bind(aktuelle_kennung)
    .bind(benutzer_id)
    .fetch_all(pool)
    .await?)
}

/// Welche Personensitzungen [`beenden`] löscht.
#[derive(Debug, Clone, Copy)]
pub enum Auswahl<'a> {
    /// Genau die Sitzung mit dieser Kennung.
    Eine(&'a str),
    /// Alle, außer der mit dieser Kennung (`None`: alle).
    AlleAusser(Option<&'a str>),
}

/// Eine von [`beenden`] gelöschte Sitzung, für Audit und Strom-Ende.
#[derive(Debug, Clone, PartialEq, Eq, sqlx::FromRow)]
pub struct BeendeteSitzung {
    pub kennung: String,
    pub angemeldet_at: String,
    pub geraet: Option<String>,
    /// Gespeicherter Anmeldeweg (`None` bei einer Sitzung von vor LFH-1152), lesen über
    /// [`Anmeldeweg::aus_gespeichert`].
    pub anmeldeweg: Option<String>,
}

/// Beendet Personensitzungen eines Benutzers (LFH-1092, design.md D5): löscht nur die Zeilen,
/// nichts am Konto, und nie eine Sitzung eines gekoppelten Geräts. Liefert die gelöschten.
pub async fn beenden(
    pool: &SqlitePool,
    benutzer_id: i64,
    auswahl: Auswahl<'_>,
) -> Result<Vec<BeendeteSitzung>, AppError> {
    let mut tx = pool.begin().await?;
    let beendet = beenden_tx(&mut tx, benutzer_id, auswahl).await?;
    tx.commit().await?;
    Ok(beendet)
}

/// [`beenden`] in der Transaktion des Aufrufers, für einen Weg, der mit dem Beenden noch etwas
/// anderes ändert (Passkey entfernen, LLH-2174). Live-Ende und Spur nach dem Commit über
/// `routes::sitzung::nach_dem_beenden`.
pub async fn beenden_tx(
    conn: &mut sqlx::SqliteConnection,
    benutzer_id: i64,
    auswahl: Auswahl<'_>,
) -> Result<Vec<BeendeteSitzung>, AppError> {
    let bedingung = "benutzer_id = ? AND kopplung_id IS NULL AND kennung IS NOT NULL";
    let rueckgabe = "RETURNING kennung, erstellt_at AS angemeldet_at, geraet, anmeldeweg";
    // Die iOS-Anmeldungen gehen in derselben Transaktion mit (LLH-2040): ein beendetes Gerät soll
    // nicht weiter pushen. „Alle (anderen)“ trifft alle des Kontos außer der behaltenen Sitzung,
    // auch die ohne Sitzung: das verlorene Gerät hat oft keine gültige mehr.
    let beendet = match auswahl {
        Auswahl::Eine(kennung) => {
            let hashes: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "SELECT token_hash FROM session WHERE {bedingung} AND kennung = ?"
            )))
            .bind(benutzer_id)
            .bind(kennung)
            .fetch_all(&mut *conn)
            .await?;
            crate::ios_push::repo::loeschen_fuer_sitzungen(&mut *conn, &hashes).await?;
            crate::android_push::repo::loeschen_fuer_sitzungen(&mut *conn, &hashes).await?;
            let sql = format!("DELETE FROM session WHERE {bedingung} AND kennung = ? {rueckgabe}");
            sqlx::query_as::<_, BeendeteSitzung>(sqlx::AssertSqlSafe(sql))
                .bind(benutzer_id)
                .bind(kennung)
                .fetch_all(&mut *conn)
                .await?
        }
        Auswahl::AlleAusser(ausser) => {
            let filter = "kennung IS NOT COALESCE(?, '')";
            let behalten: Option<String> = match ausser {
                Some(kennung) => {
                    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                        "SELECT token_hash FROM session WHERE {bedingung} AND kennung = ?"
                    )))
                    .bind(benutzer_id)
                    .bind(kennung)
                    .fetch_optional(&mut *conn)
                    .await?
                }
                None => None,
            };
            crate::ios_push::repo::loeschen_fuer_benutzer_ausser(
                &mut *conn,
                benutzer_id,
                behalten.as_deref(),
            )
            .await?;
            crate::android_push::repo::loeschen_fuer_benutzer_ausser(
                &mut *conn,
                benutzer_id,
                behalten.as_deref(),
            )
            .await?;
            let sql = format!("DELETE FROM session WHERE {bedingung} AND {filter} {rueckgabe}");
            sqlx::query_as::<_, BeendeteSitzung>(sqlx::AssertSqlSafe(sql))
                .bind(benutzer_id)
                .bind(ausser)
                .fetch_all(&mut *conn)
                .await?
        }
    };
    Ok(beendet)
}

/// Löscht alle abgelaufenen Sitzungen (Purge-Lauf, Phase C2, LFH-928). Die Bedingung ist das
/// Gegenstück zum Filter in [`sitzung_aus_token`]: was dort nicht mehr authentifiziert, fällt
/// hier. Ohne diesen Lauf bliebe jede Anmeldung eines Geräts, das sich nie abmeldet, als Zeile
/// mit Benutzer und Zeitpunkt für immer stehen. Liefert die Zahl gelöschter Sitzungen.
pub async fn purge_abgelaufene(pool: &SqlitePool) -> Result<u64, sqlx::Error> {
    let ergebnis = sqlx::query("DELETE FROM session WHERE expires_at <= datetime('now')")
        .execute(pool)
        .await?;
    Ok(ergebnis.rows_affected())
}

/// Benutzer und Anmeldeweg hinter einem Session-Token, ohne Gültigkeitsprüfung. Für die
/// Audit-Spur beim Logout, die beides VOR dem Löschen der Session bestimmen muss. Eine
/// abgelaufene Sitzung steht nur bis zum nächsten Purge-Lauf (Phase C2); danach bleibt der Logout
/// ohne Benutzer und mit [`Anmeldeweg::Unbekannt`], wie eine Sitzung von vor LFH-1152.
pub async fn herkunft_zu_token(pool: &SqlitePool, token: &str) -> (Option<i64>, Anmeldeweg) {
    let zeile: Option<(i64, Option<String>)> =
        sqlx::query_as("SELECT benutzer_id, anmeldeweg FROM session WHERE token_hash = ?")
            .bind(hash_token(token))
            .fetch_optional(pool)
            .await
            .ok()
            .flatten();
    match zeile {
        Some((benutzer_id, weg)) => (
            Some(benutzer_id),
            Anmeldeweg::aus_gespeichert(weg.as_deref()),
        ),
        None => (None, Anmeldeweg::Unbekannt),
    }
}

/// Legt die Sitzung eines gekoppelten Geräts an (LFH-892) und liefert den Token. Läuft in der
/// Transaktion der Code-Einlösung; das Ende ist das der Kopplung (eine Verlängerung zieht es
/// nach, `geraet::repo::verlaengern`).
pub async fn anlegen_geraet(
    conn: &mut sqlx::SqliteConnection,
    benutzer_id: i64,
    kopplung_id: i64,
    expires_at: &str,
) -> Result<String, AppError> {
    let token = neuer_token();
    sqlx::query(
        "INSERT INTO session (token_hash, benutzer_id, expires_at, kopplung_id, kennung, zuletzt_gesehen_at, \
                              anmeldeweg) \
         VALUES (?, ?, ?, ?, ?, datetime('now'), ?)",
    )
    .bind(hash_token(&token))
    .bind(benutzer_id)
    .bind(expires_at)
    .bind(kopplung_id)
    .bind(neue_kennung())
    .bind(Anmeldeweg::Geraetecode.as_str())
    .execute(conn)
    .await?;
    Ok(token)
}

/// Löst eine gültige (nicht abgelaufene) Session zu einem aktiven Benutzer auf.
pub async fn benutzer_aus_token(pool: &SqlitePool, token: &str) -> Result<Benutzer, AppError> {
    sitzung_aus_token(pool, token).await.map(|(b, _, _)| b)
}

/// Die öffentliche Kennung der Sitzung einer Anfrage (LFH-1092). [`CurrentUser`] legt sie in die
/// Extensions; die Live-Ströme lesen sie dort, um mit ihrer Sitzung zu enden.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SitzungKennung(pub String);

/// Extractor: die [`SitzungKennung`] der Anfrage, sofern ein vorheriger Extractor
/// ([`CurrentUser`], [`AdminUser`], `EinsatzKontext`) die Sitzung schon aufgelöst hat. Steht in
/// der Argumentliste deshalb NACH ihm; axum löst Extractors in dieser Reihenfolge auf.
#[derive(Debug, Clone)]
pub struct AktuelleSitzung(pub Option<SitzungKennung>);

impl<S: Send + Sync> FromRequestParts<S> for AktuelleSitzung {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        Ok(AktuelleSitzung(
            parts.extensions.get::<SitzungKennung>().cloned(),
        ))
    }
}

/// Wie [`benutzer_aus_token`], liefert bei einer Gerätesitzung zusätzlich deren Kontext und die
/// Kennung der Sitzung. Eine Gerätesitzung, deren Kopplung widerrufen, abgelaufen oder deren
/// Einsatz nicht mehr aktiv ist, ist tot (401), bei jeder Anfrage neu geprüft: so wirkt ein
/// Widerruf sofort (design.md D7).
///
/// Schreibt „zuletzt gesehen“ fort, aber nur, wenn der Wert älter als
/// [`ZULETZT_GESEHEN_TAKT_MINUTEN`] ist (LFH-1092, design.md D2). Scheitert das Schreiben, bleibt
/// die Anfrage gültig: die Angabe ist Komfort, keine Prüfung.
pub async fn sitzung_aus_token(
    pool: &SqlitePool,
    token: &str,
) -> Result<
    (
        Benutzer,
        Option<crate::geraet::GeraetKontext>,
        Option<SitzungKennung>,
    ),
    AppError,
> {
    #[derive(sqlx::FromRow)]
    struct Zeile {
        #[sqlx(flatten)]
        benutzer: Benutzer,
        kopplung_id: Option<i64>,
        kennung: Option<String>,
        gesehen_veraltet: bool,
    }
    let token_hash = hash_token(token);
    let zeile = sqlx::query_as::<_, Zeile>(
        "SELECT b.id, b.org_id, b.anzeigename, b.benutzername, b.passwort_hash, \
                b.system_rolle, b.org_rolle, b.aktiv, b.erstellt_at, b.neue_oberflaeche, b.konto_kennung, \
                s.kopplung_id, s.kennung, \
                COALESCE(s.zuletzt_gesehen_at < datetime('now', ?), 1) AS gesehen_veraltet \
         FROM session s \
         JOIN benutzer b ON b.id = s.benutzer_id \
         WHERE s.token_hash = ? AND s.expires_at > datetime('now') AND b.aktiv = 1",
    )
    .bind(format!("-{ZULETZT_GESEHEN_TAKT_MINUTEN} minutes"))
    .bind(&token_hash)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::Unauthorized)?;

    if zeile.gesehen_veraltet {
        if let Err(e) = fortschreiben(pool, &token_hash).await {
            tracing::warn!(error = %e, "zuletzt gesehen nicht fortgeschrieben");
        }
    }

    let geraet = match zeile.kopplung_id {
        None => None,
        Some(kopplung_id) => Some(
            crate::geraet::repo::kontext_wenn_gueltig(pool, kopplung_id)
                .await?
                .ok_or(AppError::Unauthorized)?,
        ),
    };
    Ok((zeile.benutzer, geraet, zeile.kennung.map(SitzungKennung)))
}

/// Schreibt „zuletzt gesehen“ fort und lässt eine Personensitzung gleiten (LLH-2322): das Ende
/// rückt auf [`LEERLAUF_TAGE`] ab jetzt, nie über `hoechstens_bis` hinaus und nie früher als
/// bisher. Eine Gerätesitzung (`kopplung_id`) gleitet nicht; ihr Ende zieht die Kopplung nach.
/// Ein Schreibvorgang, gerufen nur nach dem Takt [`ZULETZT_GESEHEN_TAKT_MINUTEN`].
async fn fortschreiben(pool: &SqlitePool, token_hash: &str) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE session SET zuletzt_gesehen_at = datetime('now'), \
                expires_at = CASE WHEN kopplung_id IS NULL AND hoechstens_bis IS NOT NULL \
                    THEN max(expires_at, min(datetime('now', ?), hoechstens_bis)) \
                    ELSE expires_at END \
         WHERE token_hash = ?",
    )
    .bind(format!("+{LEERLAUF_TAGE} days"))
    .bind(token_hash)
    .execute(pool)
    .await?;
    Ok(())
}

/// Kopf, mit dem ein Browser-Tab bei schreibenden Anfragen den Benutzer nennt, den er anzeigt
/// (LFH-387). Das Session-Cookie gilt für den ganzen Origin; meldet sich in einem anderen Tab
/// jemand anderes an, liefe jede Schreibaktion des alten Tabs sonst still unter der neuen
/// Sitzung.
pub const ERWARTETER_BENUTZER_ID_HEADER: &str = "x-erwarteter-benutzer-id";

/// Bindet eine schreibende Anfrage an den erwarteten Benutzer.
///
/// Optional, aber strikt — dasselbe Muster wie der Queue-Besitzer aus LFH-334
/// (`routen_support::fordere_offline_queue_benutzer`): ohne Kopf bleibt alles wie bisher
/// (Skripte, Tests, ältere Frontend-Stände), ein ungültiger oder abweichender Wert ist 412.
/// Lesende Methoden sind nicht gebunden. Der Aufrufer prüft die Sitzung VORHER, damit eine tote
/// Sitzung 401 bleibt.
pub fn pruefe_erwarteten_benutzer(
    methode: &axum::http::Method,
    headers: &axum::http::HeaderMap,
    aktueller_benutzer_id: i64,
) -> Result<(), AppError> {
    if methode.is_safe() {
        return Ok(());
    }
    let Some(erwartet) = headers.get(ERWARTETER_BENUTZER_ID_HEADER) else {
        return Ok(());
    };
    let passt = erwartet
        .to_str()
        .ok()
        .and_then(|wert| wert.trim().parse::<i64>().ok())
        .is_some_and(|id| id == aktueller_benutzer_id);
    if passt {
        Ok(())
    } else {
        Err(AppError::SitzungsBenutzerMismatch)
    }
}

/// Kopf, mit dem ein Tab beim Nachholen einer gescheiterten Abmeldung die Sitzung nennt, die er
/// beenden will (LLH-1535): ihre öffentliche Kennung aus `/me`.
pub const ERWARTETE_SITZUNG_HEADER: &str = "x-erwartete-sitzung";

/// Bindet `POST /api/auth/logout` an die erwartete Sitzung. Ohne Kopf bleibt alles wie bisher; ein
/// Wert, der nicht die Kennung der Cookie-Sitzung ist, ist 412 — dann hat sich inzwischen jemand
/// neu angemeldet, und dessen Sitzung bleibt. Eine Sitzung ohne Kennung passt zu keinem Wert.
pub fn pruefe_erwartete_sitzung(
    headers: &axum::http::HeaderMap,
    kennung: Option<&SitzungKennung>,
) -> Result<(), AppError> {
    let Some(erwartet) = headers.get(ERWARTETE_SITZUNG_HEADER) else {
        return Ok(());
    };
    let passt = match (erwartet.to_str(), kennung) {
        (Ok(wert), Some(SitzungKennung(k))) => wert.trim() == k,
        _ => false,
    };
    if passt {
        Ok(())
    } else {
        Err(AppError::SitzungsBenutzerMismatch)
    }
}

/// Wer einen Antrag beim Führer stellt (Spiegel-Anträge, D11). Nur
/// `instanz::spiegel::antrag::ausfuehren` legt sie an ([`AntragAkteur::neu`]); `CurrentUser`
/// nimmt das Konto daraus statt aus dem Cookie.
#[derive(Debug, Clone, Copy)]
pub struct AntragAkteur {
    benutzer_id: i64,
}

impl AntragAkteur {
    /// Nur für `instanz::spiegel::antrag::ausfuehren`: die Extension ersetzt das Cookie.
    pub fn neu(benutzer_id: i64) -> Self {
        Self { benutzer_id }
    }

    pub fn benutzer_id(&self) -> i64 {
        self.benutzer_id
    }
}

/// Eine gespielte Stelle des Trainingsmodus (LLH-2718, ADR-0205): Kennung ihrer internen
/// Gerätekopplung. Nur `uebung::spieler::akteur::ausfuehren` legt sie an ([`SpielerAkteur::neu`]);
/// `CurrentUser` nimmt Konto und Gerätekontext daraus statt aus dem Cookie und prüft die
/// Routenliste der Ansicht wie bei jedem Gerät.
#[derive(Debug, Clone, Copy)]
pub struct SpielerAkteur {
    kopplung_id: i64,
}

impl SpielerAkteur {
    /// Nur für `uebung::spieler::akteur::ausfuehren`: die Extension ersetzt das Cookie.
    pub(crate) fn neu(kopplung_id: i64) -> Self {
        Self { kopplung_id }
    }

    pub fn kopplung_id(&self) -> i64 {
        self.kopplung_id
    }
}

/// Extractor: der aktuell angemeldete Benutzer (aus Session-Cookie).
/// Liefert 401, wenn kein gültiger Session-Cookie vorliegt, und 412, wenn eine schreibende
/// Anfrage einen anderen Benutzer erwartet ([`pruefe_erwarteten_benutzer`], LFH-387). Weil
/// `AdminUser` und `EinsatzKontext` hierüber laufen, greift die Bindung an jeder
/// authentifizierten Schreibroute, vor dem Handler und damit vor jedem Idempotenz-Lookup.
pub struct CurrentUser(pub Benutzer);

impl<S> FromRequestParts<S> for CurrentUser
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        // Ein Antrag eines Spiegels, den diese Instanz als Führer ausführt (LLH-1492, D11): das
        // Konto steht in der Extension, die nur `instanz::spiegel::antrag::ausfuehren` setzt.
        if let Some(akteur) = parts.extensions.get::<AntragAkteur>().copied() {
            let benutzer = sqlx::query_as::<_, Benutzer>(
                "SELECT b.id, b.org_id, b.anzeigename, b.benutzername, b.passwort_hash, \
                        b.system_rolle, b.org_rolle, b.aktiv, b.erstellt_at, b.neue_oberflaeche, b.konto_kennung \
                 FROM benutzer b WHERE b.id = ? AND b.aktiv = 1",
            )
            .bind(akteur.benutzer_id())
            .fetch_optional(&SqlitePool::from_ref(state))
            .await?
            .ok_or(AppError::Unauthorized)?;
            return Ok(CurrentUser(benutzer));
        }
        // Eine gespielte Stelle (LLH-2718): handelt als ihre interne Gerätekopplung, nur solange
        // die Übung sie spielen lässt (sonst 403), und nur über die Routen ihrer Ansicht.
        if let Some(akteur) = parts.extensions.get::<SpielerAkteur>().copied() {
            let (benutzer, geraet) = crate::uebung::spieler::akteur::aufloesen(
                &SqlitePool::from_ref(state),
                akteur.kopplung_id(),
            )
            .await?;
            fordere_geraeteroute(parts, state, &geraet).await?;
            parts.extensions.insert(geraet);
            return Ok(CurrentUser(benutzer));
        }
        let jar = crate::auth::cookie_kopf::jar(&parts.headers);
        let secure = cookie_secure() || weitergeleitet_als_https(&parts.headers);
        let token = sitzungs_token(&jar, secure)
            .map(str::to_string)
            .ok_or(AppError::Unauthorized)?;

        let (benutzer, geraet, kennung) =
            sitzung_aus_token(&SqlitePool::from_ref(state), &token).await?;
        if let Some(geraet) = geraet {
            fordere_geraeteroute(parts, state, &geraet).await?;
            parts.extensions.insert(geraet);
        }
        if let Some(kennung) = kennung {
            parts.extensions.insert(kennung);
        }
        pruefe_erwarteten_benutzer(&parts.method, &parts.headers, benutzer.id)?;
        Ok(CurrentUser(benutzer))
    }
}

/// Schranke einer Gerätesitzung (LFH-892, design.md D5): die Route muss in der Routenliste der
/// Ansicht stehen (sonst 403), und eine Einsatzroute muss den gekoppelten Einsatz meinen (sonst
/// 404 wie ein unbekannter Einsatz). Ohne `MatchedPath` (Fallback) ist nichts erlaubt.
async fn fordere_geraeteroute<S: Send + Sync>(
    parts: &mut Parts,
    state: &S,
    geraet: &crate::geraet::GeraetKontext,
) -> Result<(), AppError> {
    let pfad = parts
        .extensions
        .get::<axum::extract::MatchedPath>()
        .map(|p| p.as_str().to_owned())
        .ok_or(AppError::Forbidden)?;
    if !crate::geraet::darf_route(geraet.ansicht, parts.method.as_str(), &pfad) {
        return Err(AppError::Forbidden);
    }
    if pfad.starts_with("/api/incidents/{id}") {
        use axum::extract::Path;
        use std::collections::HashMap;
        let Path(params) = Path::<HashMap<String, String>>::from_request_parts(parts, state)
            .await
            .map_err(|_| AppError::NotFound)?;
        let einsatz_id: Option<i64> = params.get("id").and_then(|s| s.parse().ok());
        if einsatz_id != Some(geraet.einsatz_id) {
            return Err(AppError::NotFound);
        }
    }
    Ok(())
}

/// Extractor: der aktuell angemeldete Benutzer, der zusätzlich Admin sein muss.
/// Liefert 401 ohne Session, 403 bei fehlender Admin-Rolle.
pub struct AdminUser(pub Benutzer);

impl<S> FromRequestParts<S> for AdminUser
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let CurrentUser(benutzer) = CurrentUser::from_request_parts(parts, state).await?;
        if benutzer.ist_admin() {
            Ok(AdminUser(benutzer))
        } else {
            Err(AppError::Forbidden)
        }
    }
}

/// Extractor: darf die Personalliste der eigenen Org lesen (LLH-2380, Stufe 1). Name, Telefon,
/// Personalnummer und Bemerkung aller Kräfte bekommt nur, wer damit disponiert: System-Admin oder
/// Führungskraft der Org ([`Benutzer::darf_admin_bereich`]) oder ein Mitglied eines laufenden
/// Einsatzes der eigenen Org mit `module:personal:write` (LLH-2282, Entwurf §12; mitgeliefert
/// Einsatzleitung und Führungspersonal). 401 ohne Sitzung, sonst 403.
pub struct PersonalLeser(pub Benutzer);

impl<S> FromRequestParts<S> for PersonalLeser
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let CurrentUser(benutzer) = CurrentUser::from_request_parts(parts, state).await?;
        if benutzer.darf_admin_bereich()
            || disponiert_in_laufendem_einsatz(&SqlitePool::from_ref(state), &benutzer).await?
        {
            Ok(PersonalLeser(benutzer))
        } else {
            Err(AppError::Forbidden)
        }
    }
}

/// Extractor: darf die übrigen Stammdaten der eigenen Org lesen (LLH-2380, Stufe 2): Fahrzeuge,
/// Material, externe Stellen, Einheiten-Vorlagen. System-Admin oder Führungskraft der Org, oder
/// Mitglied in irgendeinem Einsatz der eigenen Org (jede Rolle, auch abgeschlossen; die Seite
/// Material und die Einsatzdaten zeigen den Bestand jedem Mitglied). Ein Konto ganz ohne Rolle
/// bekommt 403.
pub struct StammdatenLeser(pub Benutzer);

impl<S> FromRequestParts<S> for StammdatenLeser
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let CurrentUser(benutzer) = CurrentUser::from_request_parts(parts, state).await?;
        if benutzer.darf_admin_bereich()
            || ist_einsatzmitglied(&SqlitePool::from_ref(state), &benutzer).await?
        {
            Ok(StammdatenLeser(benutzer))
        } else {
            Err(AppError::Forbidden)
        }
    }
}

/// Mitglied eines laufenden Einsatzes der eigenen Org, das dort im Modul Personal schreibt. Die
/// Rechte kommen wie an den Gates aus der Mitgliedschaft (`rechte`, bei NULL die mitgelieferte
/// Rolle), nie aus dem Rollennamen.
async fn disponiert_in_laufendem_einsatz(
    pool: &SqlitePool,
    benutzer: &Benutzer,
) -> Result<bool, AppError> {
    use crate::einsatz::modul::{ModulMarker, Personal};
    let zeilen: Vec<(String, Option<String>)> = sqlx::query_as(
        "SELECT m.einsatz_rolle, m.rechte FROM einsatz_mitgliedschaft m \
         JOIN einsatz e ON e.id = m.einsatz_id \
         WHERE m.benutzer_id = ? AND e.org_id = ? AND e.status = 'aktiv'",
    )
    .bind(benutzer.id)
    .bind(benutzer.org_id)
    .fetch_all(pool)
    .await?;
    Ok(zeilen.into_iter().any(|(rolle, rechte)| {
        crate::einsatz::EinsatzRolle::parse(&rolle).is_some_and(|rolle| {
            Personal::KEY.is_some_and(|m| {
                crate::einsatzrolle::rechte_der_mitgliedschaft(rolle, rechte.as_deref())
                    .darf_schreiben(m)
            })
        })
    }))
}

/// Mitglied (jede Rolle) in irgendeinem Einsatz der eigenen Org.
async fn ist_einsatzmitglied(pool: &SqlitePool, benutzer: &Benutzer) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM einsatz_mitgliedschaft m \
         JOIN einsatz e ON e.id = m.einsatz_id \
         WHERE m.benutzer_id = ? AND e.org_id = ?)",
    )
    .bind(benutzer.id)
    .bind(benutzer.org_id)
    .fetch_one(pool)
    .await?)
}

/// Extractor: der angemeldete Benutzer, der Betreiber sein muss (LLH-2222, ADR-0135). Für die
/// Routen, die für die ganze Instanz wirken (Sicherung, Datenträger, Anmeldewege,
/// Karten-Registry). 401 ohne Sitzung, 403 ohne System-Rolle Admin wie [`AdminUser`], 403 mit
/// Grund, wenn der Admin nicht Betreiber ist ([`crate::auth::betreiber::Betreiber`]).
pub struct BetreiberUser(pub Benutzer);

/// Grund der Ablehnung eines Admins, der nicht Betreiber ist.
pub const NUR_BETREIBER: &str =
    "Diese Einstellung gilt für den ganzen Server und ist dem Betreiber vorbehalten.";

impl<S> FromRequestParts<S> for BetreiberUser
where
    S: Send + Sync,
    SqlitePool: FromRef<S>,
    crate::auth::betreiber::Betreiber: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let AdminUser(benutzer) = AdminUser::from_request_parts(parts, state).await?;
        let mut conn = SqlitePool::from_ref(state).acquire().await?;
        if crate::auth::betreiber::Betreiber::from_ref(state)
            .ist_betreiber(&mut conn, &benutzer)
            .await?
        {
            Ok(BetreiberUser(benutzer))
        } else {
            Err(AppError::ForbiddenMit(NUR_BETREIBER.into()))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Legt eine Org + einen Benutzer an und liefert dessen id.
    async fn benutzer_anlegen(pool: &SqlitePool, aktiv: i64) -> i64 {
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash, aktiv) \
             VALUES (1, 'Max', 'max', 'hash', ?)",
        )
        .bind(aktiv)
        .execute(pool)
        .await
        .unwrap();
        sqlx::query_scalar::<_, i64>("SELECT id FROM benutzer WHERE benutzername = 'max'")
            .fetch_one(pool)
            .await
            .unwrap()
    }

    fn kopf(wert: &str) -> axum::http::HeaderMap {
        let mut headers = axum::http::HeaderMap::new();
        headers.insert(ERWARTETER_BENUTZER_ID_HEADER, wert.parse().unwrap());
        headers
    }

    #[test]
    fn erwarteter_benutzer_bindet_nur_schreibende_methoden() {
        use axum::http::Method;
        let leer = axum::http::HeaderMap::new();
        for methode in [Method::POST, Method::PUT, Method::PATCH, Method::DELETE] {
            assert!(pruefe_erwarteten_benutzer(&methode, &kopf("7"), 7).is_ok());
            assert!(pruefe_erwarteten_benutzer(&methode, &kopf(" 7 "), 7).is_ok());
            assert!(
                pruefe_erwarteten_benutzer(&methode, &leer, 7).is_ok(),
                "ohne Kopf bleibt alles wie bisher"
            );
            for falsch in ["8", "", "abc", "7x"] {
                assert!(
                    matches!(
                        pruefe_erwarteten_benutzer(&methode, &kopf(falsch), 7),
                        Err(AppError::SitzungsBenutzerMismatch)
                    ),
                    "{methode} mit Kopf {falsch:?} muss 412 sein"
                );
            }
        }
        for methode in [Method::GET, Method::HEAD, Method::OPTIONS] {
            assert!(
                pruefe_erwarteten_benutzer(&methode, &kopf("8"), 7).is_ok(),
                "lesende Anfragen sind nicht gebunden ({methode})"
            );
        }
    }

    #[test]
    fn cookie_secure_default_false() {
        assert!(!cookie_secure());
    }

    /// LFH-603: Nur ein `https` als erster Wert von `X-Forwarded-Proto` zählt. Bei einer
    /// Proxy-Kette steht der Transport zum Browser vorn.
    #[test]
    fn weitergeleitet_als_https_liest_den_ersten_proto_wert() {
        let kopf = |wert: &str| {
            let mut h = axum::http::HeaderMap::new();
            h.insert(
                "x-forwarded-proto",
                axum::http::HeaderValue::from_str(wert).unwrap(),
            );
            h
        };
        for ja in ["https", "HTTPS", " https ", "https, http", "https,http"] {
            assert!(weitergeleitet_als_https(&kopf(ja)), "{ja:?} ist https");
        }
        for nein in ["http", "", "http, https", "wss", "httpsx"] {
            assert!(
                !weitergeleitet_als_https(&kopf(nein)),
                "{nein:?} ist kein https"
            );
        }
        assert!(
            !weitergeleitet_als_https(&axum::http::HeaderMap::new()),
            "ohne Kopf kein https"
        );
    }

    /// Kein Cookie-Bau liest das prozessweite Flag an [`SichererTransport`] vorbei, sonst fiele
    /// die Erkennung hinter dem Proxy für dieses Cookie still weg.
    #[test]
    fn cookies_nehmen_den_transport_der_anfrage() {
        let quelle = include_str!("../../../../src/routes/auth.rs");
        assert_eq!(
            quelle.matches(concat!("cookie_", "secure()")).count(),
            0,
            "routes/auth.rs: Secure über den Extractor `SichererTransport` beziehen"
        );
    }

    #[test]
    fn neuer_token_ist_64_hex_zeichen() {
        let t = neuer_token();
        assert_eq!(t.len(), 64);
        assert!(t.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(t, neuer_token(), "Tokens müssen sich unterscheiden");
    }

    #[tokio::test]
    async fn anlegen_speichert_nur_hash_nicht_klartext() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;

        let token = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();

        let gespeichert: String = sqlx::query_scalar("SELECT token_hash FROM session")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_ne!(
            gespeichert, token,
            "Der Klartext-Token darf nicht in der DB liegen"
        );
        assert_eq!(
            gespeichert,
            hash_token(&token),
            "In der DB muss der SHA-256-Hash des Tokens stehen"
        );
        // Gegenprobe: der Klartext-Token findet per Gleichheit keine Session.
        let treffer: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM session WHERE token_hash = ?")
            .bind(&token)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(treffer, 0, "Klartext-Token darf keine Session matchen");
    }

    /// Tage von jetzt bis zur Spalte `spalte` der einzigen Sitzung mit `token`.
    async fn tage_bis(pool: &SqlitePool, token: &str, spalte: &str) -> f64 {
        sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT julianday({spalte}) - julianday('now') FROM session WHERE token_hash = ?"
        )))
        .bind(hash_token(token))
        .fetch_one(pool)
        .await
        .unwrap()
    }

    /// Setzt Spalten einer Sitzung per SQL-Ausdruck (`expires_at = datetime('now', '+1 day')` …).
    async fn setze(pool: &SqlitePool, token: &str, zuweisung: &str) {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE session SET {zuweisung} WHERE token_hash = ?"
        )))
        .bind(hash_token(token))
        .execute(pool)
        .await
        .unwrap();
    }

    fn ungefaehr(ist: f64, soll: f64) -> bool {
        (ist - soll).abs() < 0.01
    }

    #[tokio::test]
    async fn neue_sitzung_laeuft_nach_leerlauf_und_hat_hoechstdauer() {
        // LLH-2322: 7 Tage Leerlauf, 30 Tage höchstens. Bewusst als Literale: eine andere Dauer
        // ist eine Entscheidung (ADR), kein Nebeneffekt einer Konstante.
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;
        let token = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        let ende = tage_bis(&pool, &token, "expires_at").await;
        let hoechstens = tage_bis(&pool, &token, "hoechstens_bis").await;
        assert!(
            ungefaehr(ende, 7.0),
            "Ende nach 7 Tagen erwartet, war {ende}"
        );
        assert!(
            ungefaehr(hoechstens, 30.0),
            "Höchstdauer 30 Tage erwartet, war {hoechstens}"
        );
    }

    #[tokio::test]
    async fn benutzung_schiebt_ende_im_takt() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;
        let token = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        setze(
            &pool,
            &token,
            "expires_at = datetime('now', '+1 day'), zuletzt_gesehen_at = datetime('now', '-10 minutes')",
        )
        .await;
        sitzung_aus_token(&pool, &token).await.unwrap();
        let ende = tage_bis(&pool, &token, "expires_at").await;
        assert!(
            ungefaehr(ende, 7.0),
            "nach Benutzung 7 Tage erwartet, war {ende}"
        );
    }

    #[tokio::test]
    async fn benutzung_im_takt_schreibt_nichts() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;
        let token = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        setze(
            &pool,
            &token,
            "expires_at = datetime('now', '+1 day'), zuletzt_gesehen_at = datetime('now', '-1 minute')",
        )
        .await;
        sitzung_aus_token(&pool, &token).await.unwrap();
        let ende = tage_bis(&pool, &token, "expires_at").await;
        assert!(
            ungefaehr(ende, 1.0),
            "innerhalb des Takts unverändert, war {ende}"
        );
    }

    #[tokio::test]
    async fn gleiten_endet_an_der_hoechstdauer() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;
        let token = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        setze(
            &pool,
            &token,
            "expires_at = datetime('now', '+1 day'), hoechstens_bis = datetime('now', '+2 days'), \
             zuletzt_gesehen_at = datetime('now', '-10 minutes')",
        )
        .await;
        sitzung_aus_token(&pool, &token).await.unwrap();
        let ende = tage_bis(&pool, &token, "expires_at").await;
        assert!(
            ungefaehr(ende, 2.0),
            "an der Höchstdauer gekappt, war {ende}"
        );
    }

    #[tokio::test]
    async fn gleiten_verkuerzt_nie() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;
        let token = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        setze(
            &pool,
            &token,
            "expires_at = datetime('now', '+9 days'), hoechstens_bis = datetime('now', '+20 days'), \
             zuletzt_gesehen_at = datetime('now', '-10 minutes')",
        )
        .await;
        sitzung_aus_token(&pool, &token).await.unwrap();
        let ende = tage_bis(&pool, &token, "expires_at").await;
        assert!(
            ungefaehr(ende, 9.0),
            "Gleiten darf nicht verkürzen, war {ende}"
        );
    }

    #[tokio::test]
    async fn geraetesitzung_gleitet_nicht() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;
        // Kopplung ohne Einsatz: die Sitzungszeile braucht nur ihre Kennung, geprüft wird hier
        // allein das Fortschreiben.
        let token = {
            let mut conn = pool.acquire().await.unwrap();
            sqlx::query("PRAGMA foreign_keys = OFF")
                .execute(&mut *conn)
                .await
                .unwrap();
            let token = anlegen_geraet(&mut conn, id, 999, "2099-01-01 00:00:00")
                .await
                .unwrap();
            sqlx::query("PRAGMA foreign_keys = ON")
                .execute(&mut *conn)
                .await
                .unwrap();
            token
        };
        setze(
            &pool,
            &token,
            "expires_at = datetime('now', '+1 day'), zuletzt_gesehen_at = datetime('now', '-10 minutes')",
        )
        .await;
        fortschreiben(&pool, &hash_token(&token)).await.unwrap();
        let ende = tage_bis(&pool, &token, "expires_at").await;
        assert!(
            ungefaehr(ende, 1.0),
            "Gerätesitzung gleitet nicht, war {ende}"
        );
        let hoechstens: Option<String> =
            sqlx::query_scalar("SELECT hoechstens_bis FROM session WHERE token_hash = ?")
                .bind(hash_token(&token))
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(hoechstens, None);
        let gesehen_alter_min: f64 = sqlx::query_scalar(
            "SELECT (julianday('now') - julianday(zuletzt_gesehen_at)) * 1440 FROM session \
             WHERE token_hash = ?",
        )
        .bind(hash_token(&token))
        .fetch_one(&pool)
        .await
        .unwrap();
        assert!(
            gesehen_alter_min < 0.5,
            "zuletzt gesehen trotzdem fortgeschrieben"
        );
    }

    #[tokio::test]
    async fn hash_aus_db_taugt_nicht_als_cookie() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;

        let token = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        // Der Klartext-Token (aus dem Cookie) löst weiterhin auf.
        assert!(benutzer_aus_token(&pool, &token).await.is_ok());

        // Der in der DB gespeicherte Wert, als Cookie eingesetzt, löst NICHT auf.
        let gespeichert: String = sqlx::query_scalar("SELECT token_hash FROM session")
            .fetch_one(&pool)
            .await
            .unwrap();
        let err = benutzer_aus_token(&pool, &gespeichert).await.unwrap_err();
        assert!(
            matches!(err, AppError::Unauthorized),
            "Der DB-Hash darf kein gültiger Login-Schlüssel sein"
        );
    }

    #[tokio::test]
    async fn anlegen_und_aufloesen_roundtrip() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;

        let token = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        let benutzer = benutzer_aus_token(&pool, &token).await.unwrap();
        assert_eq!(benutzer.id, id);
        assert_eq!(benutzer.benutzername, "max");
    }

    #[tokio::test]
    async fn unbekannter_token_ist_unauthorized() {
        let pool = crate::db::test_pool().await;
        benutzer_anlegen(&pool, 1).await;
        let err = benutzer_aus_token(&pool, "gibtsnicht").await.unwrap_err();
        assert!(matches!(err, AppError::Unauthorized));
    }

    #[tokio::test]
    async fn abgelaufene_session_ist_unauthorized() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;
        // Session mit Ablauf in der Vergangenheit direkt einfügen (Hash des Tokens "alt",
        // damit der hashende Lookup die Zeile findet und wirklich am Ablauf scheitert).
        sqlx::query(
            "INSERT INTO session (token_hash, benutzer_id, expires_at) \
             VALUES (?, ?, datetime('now', '-1 day'))",
        )
        .bind(hash_token("alt"))
        .bind(id)
        .execute(&pool)
        .await
        .unwrap();
        let err = benutzer_aus_token(&pool, "alt").await.unwrap_err();
        assert!(matches!(err, AppError::Unauthorized));
    }

    #[tokio::test]
    async fn session_eines_inaktiven_benutzers_ist_unauthorized() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 0).await; // inaktiv
        let token = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        let err = benutzer_aus_token(&pool, &token).await.unwrap_err();
        assert!(matches!(err, AppError::Unauthorized));
    }

    #[tokio::test]
    async fn loeschen_invalidiert_session() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;
        let token = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        loeschen(&pool, &token).await.unwrap();
        let err = benutzer_aus_token(&pool, &token).await.unwrap_err();
        assert!(matches!(err, AppError::Unauthorized));
    }

    // --- LFH-1092: Kennung, Gerät, zuletzt gesehen, Liste, Beenden ---

    async fn kennung_zu(pool: &SqlitePool, token: &str) -> String {
        sqlx::query_scalar("SELECT kennung FROM session WHERE token_hash = ?")
            .bind(hash_token(token))
            .fetch_one(pool)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn anlegen_speichert_kennung_geraet_und_zuletzt_gesehen() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;
        let a = anlegen(&pool, id, Some("Firefox · Windows"), Anmeldeweg::Passwort)
            .await
            .unwrap();
        let b = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();

        let (kennung, geraet, frisch): (String, Option<String>, bool) = sqlx::query_as(
            "SELECT kennung, geraet, zuletzt_gesehen_at >= datetime('now', '-1 minute') \
             FROM session WHERE token_hash = ?",
        )
        .bind(hash_token(&a))
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(kennung.len(), 32);
        assert!(kennung.chars().all(|c| c.is_ascii_hexdigit()));
        assert!(
            !a.contains(&kennung),
            "die Kennung ist kein Teil des Tokens"
        );
        assert_eq!(geraet.as_deref(), Some("Firefox · Windows"));
        assert!(frisch);
        assert_ne!(kennung, kennung_zu(&pool, &b).await);
    }

    #[tokio::test]
    async fn zuletzt_gesehen_wird_nur_nach_dem_takt_geschrieben() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;
        let token = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        let setze = |vor: &'static str| {
            let pool = pool.clone();
            let token = token.clone();
            async move {
                sqlx::query(
                    "UPDATE session SET zuletzt_gesehen_at = datetime('now', ?) WHERE token_hash = ?",
                )
                .bind(vor)
                .bind(hash_token(&token))
                .execute(&pool)
                .await
                .unwrap();
            }
        };
        let alter_in_minuten = || async {
            sqlx::query_scalar::<_, f64>(
                "SELECT (julianday('now') - julianday(zuletzt_gesehen_at)) * 1440 FROM session",
            )
            .fetch_one(&pool)
            .await
            .unwrap()
        };

        setze("-2 minutes").await;
        let (_, _, kennung) = sitzung_aus_token(&pool, &token).await.unwrap();
        assert_eq!(
            kennung,
            Some(SitzungKennung(kennung_zu(&pool, &token).await))
        );
        assert!(
            alter_in_minuten().await > 1.5,
            "innerhalb des Takts kein Schreiben"
        );

        setze("-6 minutes").await;
        sitzung_aus_token(&pool, &token).await.unwrap();
        assert!(
            alter_in_minuten().await < 0.5,
            "nach dem Takt fortgeschrieben"
        );
    }

    #[tokio::test]
    async fn liste_markiert_die_aktuelle_und_laesst_abgelaufene_weg() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;
        let a = anlegen(&pool, id, Some("Firefox · Windows"), Anmeldeweg::Passwort)
            .await
            .unwrap();
        let b = anlegen(&pool, id, Some("Safari · iPadOS"), Anmeldeweg::Passwort)
            .await
            .unwrap();
        let c = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        sqlx::query("UPDATE session SET zuletzt_gesehen_at = datetime('now', '-1 hour') WHERE token_hash = ?")
            .bind(hash_token(&b))
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "UPDATE session SET expires_at = datetime('now', '-1 minute') WHERE token_hash = ?",
        )
        .bind(hash_token(&c))
        .execute(&pool)
        .await
        .unwrap();
        let ka = kennung_zu(&pool, &a).await;

        let liste = liste(&pool, id, Some(&ka)).await.unwrap();
        let kurz: Vec<(Option<&str>, bool)> = liste
            .iter()
            .map(|s| (s.geraet.as_deref(), s.aktuell))
            .collect();
        assert_eq!(
            kurz,
            vec![
                (Some("Firefox · Windows"), true),
                (Some("Safari · iPadOS"), false)
            ],
            "zuletzt gesehen zuerst, abgelaufene nicht"
        );
    }

    /// LFH-1152: die Sitzung trägt ihren Anmeldeweg; Logout-Nachschlag und Beenden liefern ihn,
    /// eine Sitzung ohne gespeicherten Weg liefert `Unbekannt`.
    #[tokio::test]
    async fn sitzung_merkt_sich_ihren_anmeldeweg() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;
        let passkey = anlegen(&pool, id, None, Anmeldeweg::Webauthn)
            .await
            .unwrap();
        let alt = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        sqlx::query("UPDATE session SET anmeldeweg = NULL WHERE token_hash = ?")
            .bind(hash_token(&alt))
            .execute(&pool)
            .await
            .unwrap();

        assert_eq!(
            herkunft_zu_token(&pool, &passkey).await,
            (Some(id), Anmeldeweg::Webauthn)
        );
        assert_eq!(
            herkunft_zu_token(&pool, &alt).await,
            (Some(id), Anmeldeweg::Unbekannt)
        );
        assert_eq!(
            herkunft_zu_token(&pool, "kein-token").await,
            (None, Anmeldeweg::Unbekannt)
        );

        let kp = kennung_zu(&pool, &passkey).await;
        let beendet = beenden(&pool, id, Auswahl::Eine(&kp)).await.unwrap();
        assert_eq!(beendet[0].anmeldeweg.as_deref(), Some("webauthn"));
        let beendet = beenden(&pool, id, Auswahl::AlleAusser(None)).await.unwrap();
        assert_eq!(beendet[0].anmeldeweg, None);
    }

    #[tokio::test]
    async fn beenden_loescht_nur_die_auswahl_und_laesst_das_konto() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;
        let a = anlegen(&pool, id, Some("Firefox · Windows"), Anmeldeweg::Passwort)
            .await
            .unwrap();
        let b = anlegen(&pool, id, Some("Safari · iPadOS"), Anmeldeweg::Passwort)
            .await
            .unwrap();
        let c = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        let (ka, kb) = (kennung_zu(&pool, &a).await, kennung_zu(&pool, &b).await);
        let konto = || async {
            sqlx::query_as::<_, (i64, String)>(
                "SELECT aktiv, passwort_hash FROM benutzer WHERE id = ?",
            )
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap()
        };
        let vorher = konto().await;

        let eine = beenden(&pool, id, Auswahl::Eine(&kb)).await.unwrap();
        assert_eq!(eine.len(), 1);
        assert_eq!(eine[0].kennung, kb);
        assert_eq!(eine[0].geraet.as_deref(), Some("Safari · iPadOS"));
        assert!(matches!(
            benutzer_aus_token(&pool, &b).await,
            Err(AppError::Unauthorized)
        ));
        assert!(
            beenden(&pool, id, Auswahl::Eine(&kb))
                .await
                .unwrap()
                .is_empty(),
            "idempotent"
        );

        let andere = beenden(&pool, id, Auswahl::AlleAusser(Some(&ka)))
            .await
            .unwrap();
        assert_eq!(andere.len(), 1, "nur c");
        assert!(
            benutzer_aus_token(&pool, &a).await.is_ok(),
            "die ausgenommene bleibt"
        );
        assert!(benutzer_aus_token(&pool, &c).await.is_err());

        let alle = beenden(&pool, id, Auswahl::AlleAusser(None)).await.unwrap();
        assert_eq!(alle.len(), 1);
        assert!(benutzer_aus_token(&pool, &a).await.is_err());
        assert_eq!(konto().await, vorher, "Konto unverändert");
    }

    #[tokio::test]
    async fn loeschwege_liefern_die_kennungen() {
        let pool = crate::db::test_pool().await;
        let id = benutzer_anlegen(&pool, 1).await;
        let a = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        let b = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        let c = anlegen(&pool, id, None, Anmeldeweg::Passwort)
            .await
            .unwrap();
        let (ka, kb, kc) = (
            kennung_zu(&pool, &a).await,
            kennung_zu(&pool, &b).await,
            kennung_zu(&pool, &c).await,
        );
        assert_eq!(loeschen(&pool, &a).await.unwrap(), Some(ka));
        assert_eq!(loeschen(&pool, &a).await.unwrap(), None);
        let mut conn = pool.acquire().await.unwrap();
        assert_eq!(andere_loeschen(&mut conn, id, &c).await.unwrap(), vec![kb]);
        assert_eq!(alle_loeschen(&mut conn, id).await.unwrap(), vec![kc]);
    }
}
