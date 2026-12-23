//! Instanzkopplung (LLH-1490, Herleitung
//! `openspec/changes/archive/2026-11-08-ckq15vzr-instanzkopplung-schluessel/design.md`): Verwaltung durch den
//! Org-Admin (`/api/admin/instance/…`) und die Routen, die eine andere Instanz ruft
//! (`/api/instance/…`: Einlösen öffentlich, Melden signiert). Herleitung im `design.md` der
//! Change, D2–D11.

use crate::app::AppState;
use crate::auth::admin_audit::{self, AdminAktion, AdminEintrag, Ziel, ZugangsAngaben};
use crate::auth::session::{AdminUser, CurrentUser};
use crate::auth::unterschrift::pruefen::{self, UnterschriftAssertion};
use crate::auth::unterschrift::repo as unterschrift;
use crate::auth::unterschrift::zeremonie::{self, Zeremonie};
use crate::auth::unterschrift::{
    AufnahmeErklaerung, Gegenzeichnung, LetzterSchluesselHalter, UnterschriftSchluesselAnzeige,
    UnterschriftSchluesselLieferung, UnterschriftSchluesselZustand, TYP_AUFNAHME,
};
use crate::error::AppError;
use crate::extract::{JsonBody, PeerIp, PfadParam};
use crate::instanz::basis32::{b64, fingerabdruck, parse_b64, sha256_b64};
use crate::instanz::code::{self as kcode, Ableitung};
use crate::instanz::extractor::{signed_antwort, GekoppelteInstanz};
use crate::instanz::identitaet::{self, parse_oeffentlich, Identitaet};
use crate::instanz::melden::{self, MeldenAnfrage};
use crate::instanz::repo::{self, Gegenueber, InstanzKopplungAnzeige};
use crate::instanz::signatur::{self, ANTWORT_KOPF};
use crate::instanz::{
    org_kennung, zertifikat, InstanzKopplungArt, InstanzKopplungRichtung, InstanzKopplungZustand,
    PROTOKOLL, PROTOKOLL_VOR_ORT,
};
use crate::write_retry;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::Response;
use axum::Json;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use webauthn_rs::prelude::{
    COSEAlgorithm, COSEKeyType, CreationChallengeResponse, ECDSACurve, RegisterPublicKeyCredential,
};

/// Längste Kennung einer Instanz auf der Leitung (eine UUID hat 36 Zeichen).
const KENNUNG_MAX: usize = 64;
/// Längster Name einer Instanz oder Org auf der Leitung.
const NAME_MAX: usize = 200;
/// Längste Bezeichnung eines Unterschriftsschlüssels.
pub const BEZEICHNUNG_MAX: usize = 80;

fn identitaet_error(e: anyhow::Error) -> AppError {
    AppError::Internal(format!("Instanzidentität: {e}"))
}

async fn org_name(pool: &sqlx::SqlitePool, org_id: i64) -> Result<String, AppError> {
    Ok(
        sqlx::query_scalar("SELECT name FROM organisation WHERE id = ?")
            .bind(org_id)
            .fetch_optional(pool)
            .await?
            .unwrap_or_default(),
    )
}

// ── Übersicht ────────────────────────────────────────────────────────────────────────────────

/// Alles, was die Admin-Seite „Instanzkopplung“ zeigt.
#[derive(Debug, Serialize, ToSchema)]
pub struct InstanzUebersicht {
    pub name: String,
    pub kennung: String,
    pub fingerabdruck: String,
    pub protokoll: u32,
    pub softwarestand: String,
    /// Passkeys sind eingerichtet (`--webauthn-rp-id`); ohne sie gibt es keine
    /// Unterschriftsschlüssel und damit keinen Kopplungscode.
    pub passkeys_eingerichtet: bool,
    /// Diese Instanz spricht selbst TLS (`--tls`): Voraussetzung für einen Code der Art „vor Ort“
    /// (LLH-1497, design.md D3).
    pub tls_eigen: bool,
    /// Die LAN-Entdeckung ist eingeschaltet (`--lan-entdeckung`, design.md D6).
    pub lan_entdeckung: bool,
    /// Der anfragende Admin hat einen gültigen Unterschriftsschlüssel (Voraussetzung für
    /// „Code ausstellen“).
    pub eigener_schluessel: bool,
    /// Der Betreiber hat die Datenträgerverschlüsselung bestätigt
    /// (`--datentraeger-verschluesselung-extern`); ohne sie bekommt diese Instanz keine
    /// Kontogeheimnisse (LLH-1493, D6).
    pub datentraeger_bestaetigt: bool,
    /// Das Push-Relais nimmt diese Instanz nicht an (`403`, LLH-2040): seit wann, UTC. Nur mit
    /// `--ios-push`; die Verwaltung zeigt dann die Warnung.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ios_push_relais_gesperrt_seit: Option<String>,
    /// Die Führung je Einsatz ist an dieser Instanz eingeschaltet (`LIFELINE_FUEHRUNG`); die Seite
    /// vergleicht sie mit dem Stand des Gegenübers (LLH-2487).
    pub fuehrung_an: bool,
    pub kopplungen: Vec<InstanzKopplungAnzeige>,
    pub schluessel: Vec<UnterschriftSchluesselAnzeige>,
}

/// GET /api/admin/instance — Identität dieser Instanz, Kopplungen und Unterschriftsschlüssel der
/// eigenen Org. Lesen darf, wer die Verwaltung sieht (wie die Lagemonitore); handeln nur der
/// Admin.
pub async fn uebersicht(
    State(state): State<AppState>,
    CurrentUser(admin): CurrentUser,
) -> Result<Json<InstanzUebersicht>, AppError> {
    if !admin.darf_admin_bereich() {
        return Err(AppError::Forbidden);
    }
    let i = identitaet::load_or_create(&state.pool)
        .await
        .map_err(identitaet_error)?;
    let eigener = {
        let mut conn = state.pool.acquire().await?;
        !unterschrift::list_gueltige_eigene(&mut conn, admin.id)
            .await?
            .is_empty()
    };
    Ok(Json(InstanzUebersicht {
        name: crate::instanz::name().to_string(),
        kennung: i.kennung.clone(),
        fingerabdruck: i.fingerabdruck(),
        protokoll: PROTOKOLL,
        softwarestand: crate::instanz::softwarestand().to_string(),
        passkeys_eingerichtet: crate::auth::unterschrift::rp().is_some(),
        tls_eigen: identitaet::load_tls_zertifikat(&state.pool)
            .await?
            .is_some(),
        lan_entdeckung: crate::instanz::entdeckung::is_an(&state.pool).await?,
        eigener_schluessel: eigener,
        datentraeger_bestaetigt: crate::instanz::stammdaten::geheimnis::is_datentraeger_bestaetigt(
            &state.pool,
        )
        .await?,
        ios_push_relais_gesperrt_seit: match state.live.ios_push() {
            Some(_) => crate::ios_push::repo::relais_gesperrt_seit(&state.pool).await?,
            None => None,
        },
        fuehrung_an: crate::instanz::fuehrung::is_enabled(&state.pool).await?,
        kopplungen: repo::list_fuer_org(&state.pool, admin.org_id).await?,
        schluessel: unterschrift::list_fuer_org(&state.pool, admin.org_id, admin.id).await?,
    }))
}

// ── Code ausstellen ──────────────────────────────────────────────────────────────────────────

/// Ein frisch ausgestellter Kopplungscode. Der Code verlässt den Server nur hier, einmal.
#[derive(Debug, Serialize, ToSchema)]
pub struct KopplungscodeAntwort {
    /// In Vierergruppen, z. B. `ABCD-EFGH-JKMN-PQRS`.
    pub code: String,
    pub laeuft_ab_at: String,
    /// Fingerabdruck dieser Instanz zum Abgleich an der einlösenden Seite.
    pub fingerabdruck: String,
    /// Art der Kopplung, die der Code stiftet (LLH-1497).
    pub art: InstanzKopplungArt,
    /// Normalisierte Adresse, an die ein Standardcode gebunden ist (LLH-2233); fehlt bei „vor
    /// Ort“.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub adresse: Option<String>,
}

/// Body von `POST /api/admin/instance/codes`; ohne `art` eine Standardkopplung.
#[derive(Debug, Default, Deserialize, ToSchema)]
pub struct CodeAusstellenBody {
    /// `vor_ort` für eine Direktkopplung zweier Instanzen im selben Netz (LLH-1497).
    #[serde(default)]
    pub art: Option<String>,
    /// Adresse, unter der die andere Instanz diese erreicht und den Code einlöst; Pflicht für
    /// einen Standardcode, bei „vor Ort“ ohne Wirkung (LLH-2233).
    #[serde(default)]
    pub adresse: Option<String>,
}

/// POST /api/admin/instance/codes — stellt einen Kopplungscode für die Org des Admins aus. Nur mit
/// eigenem gültigem Unterschriftsschlüssel (409), damit die gekoppelte Instanz mindestens einen
/// Admin-Schlüssel der Org kennt (Spec `instanz-kopplung`).
pub async fn code_ausstellen(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    rumpf: axum::body::Bytes,
) -> Result<(StatusCode, Json<KopplungscodeAntwort>), AppError> {
    let body: CodeAusstellenBody = if rumpf.iter().all(u8::is_ascii_whitespace) {
        CodeAusstellenBody::default()
    } else {
        serde_json::from_slice(&rumpf)
            .map_err(|_| AppError::Validation("Ungültiger Body.".into()))?
    };
    let art = match body.art.as_deref() {
        None => InstanzKopplungArt::Standard,
        Some(a) => InstanzKopplungArt::parse(a)
            .ok_or_else(|| AppError::Validation("Unbekannte Art der Kopplung.".into()))?,
    };
    // Eine Direktkopplung beglaubigt das eigene TLS-Zertifikat (design.md D3): ohne `--tls` gibt
    // es keins, das sich beglaubigen ließe.
    if art == InstanzKopplungArt::VorOrt
        && identitaet::load_tls_zertifikat(&state.pool)
            .await?
            .is_none()
    {
        return Err(AppError::Conflict(
            "Eine Direktkopplung vor Ort braucht TLS an dieser Instanz (--tls).".into(),
        ));
    }
    {
        let mut conn = state.pool.acquire().await?;
        if unterschrift::list_gueltige_eigene(&mut conn, admin.id)
            .await?
            .is_empty()
        {
            return Err(AppError::Conflict(
                "Bitte zuerst einen eigenen Unterschriftsschlüssel registrieren: eine gekoppelte \
                 Instanz muss mindestens einen Admin-Schlüssel der Organisation kennen."
                    .into(),
            ));
        }
        // Derselbe Grundstock wie beim Einlösen: zu viele Schlüssel scheitern hier mit Grund,
        // nicht erst an der anderen Instanz.
        unterschrift::grundstock(&mut conn, admin.org_id, weiter_fuer(art, 0)).await?;
    }
    let adresse = gebundene_adresse(art, body.adresse.as_deref())?;
    let i = identitaet::load_or_create(&state.pool)
        .await
        .map_err(identitaet_error)?;
    let code = kcode::generate();
    let ableitung = kcode::derive(&code);
    let laeuft_ab_at = crate::zeit::plus_minuten(&crate::zeit::jetzt(), kcode::GUELTIG_MINUTEN)
        .ok_or_else(|| AppError::Internal("Zeit".into()))?;
    repo::code_ausstellen(
        &state.pool,
        admin.org_id,
        &ableitung,
        admin.id,
        &laeuft_ab_at,
        art,
        adresse.as_deref(),
    )
    .await?;
    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: AdminAktion::InstanzCodeAusgestellt,
            akteur: &admin,
            ziel: Ziel::Instanz(match art {
                InstanzKopplungArt::Standard => "Kopplungscode",
                InstanzKopplungArt::VorOrt => "Kopplungscode (vor Ort)",
            }),
            angaben: None,
            peer_ip,
        },
    )
    .await;
    Ok((
        StatusCode::CREATED,
        Json(KopplungscodeAntwort {
            code: kcode::format_anzeige(&code),
            laeuft_ab_at,
            fingerabdruck: i.fingerabdruck(),
            art,
            adresse,
        }),
    ))
}

/// Die Adresse, an die ein Code gebunden wird (LLH-2233): bei einem Standardcode Pflicht und
/// normalisiert wie die Eingabe der einlösenden Seite, damit beide Zeichen für Zeichen
/// vergleichen; bei „vor Ort“ keine, dort trägt das gepinnte Zertifikat (ADR-0029).
fn gebundene_adresse(
    art: InstanzKopplungArt,
    eingabe: Option<&str>,
) -> Result<Option<String>, AppError> {
    match art {
        InstanzKopplungArt::VorOrt => Ok(None),
        InstanzKopplungArt::Standard => match eingabe.map(str::trim) {
            None | Some("") => Err(AppError::Validation(
                "Bitte die Adresse angeben, unter der die andere Instanz diese erreicht.".into(),
            )),
            Some(a) => melden::normalize_adresse(a).map(Some),
        },
    }
}

// ── Einlösen ─────────────────────────────────────────────────────────────────────────────────

/// Eine Org auf der Leitung.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OrgLeitung {
    pub kennung: String,
    pub name: String,
}

/// Body von `POST /api/instance/pair` (design.md D2). Der Code selbst ist nicht dabei.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KoppelnAnfrage {
    pub suche: String,
    pub jti: String,
    pub protokoll: u32,
    pub kennung: String,
    pub schluessel: String,
    pub name: String,
    pub softwarestand: String,
    pub org: OrgLeitung,
    pub pruefwert: String,
    /// Die einlösende Seite nimmt nur einen Code der Art `vor_ort` an: sie erreicht die
    /// ausstellende nur ohne Vertrauen des Betriebssystems ins Zertifikat (LLH-1497, design.md
    /// D3). Ein Code einer anderen Art wird dann nicht verbraucht.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub nur_vor_ort: bool,
    /// Adresse, über die die einlösende Seite einlöst (LLH-2233). Nur ein Hinweis, nicht im
    /// Transkript: die ausstellende Seite weist damit einen ehrlichen Fehler ab, bevor der Code
    /// verbraucht ist; die Sicherheit trägt die signierte `KoppelnAntwort::adresse`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adresse: Option<String>,
}

/// Antwort auf `POST /api/instance/pair`, zusätzlich signiert (Kopf [`ANTWORT_KOPF`]).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KoppelnAntwort {
    pub kennung: String,
    pub schluessel: String,
    pub name: String,
    pub softwarestand: String,
    pub protokoll: u32,
    pub org: OrgLeitung,
    pub unterschrift: Vec<UnterschriftSchluesselLieferung>,
    pub pruefwert: String,
    /// Art der Kopplung, die der Code stiftet (LLH-1497); fehlt bei Protokoll 2 und heißt dann
    /// `standard`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub art: Option<String>,
    /// Direktkopplung: Fingerabdruck des TLS-Zertifikats der ausstellenden Seite, durch die
    /// Signatur dieser Antwort beglaubigt (design.md D3).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tls_zertifikat: Option<String>,
    /// Standardkopplung: die Adresse, an die der Code gebunden ist, durch die Signatur dieser
    /// Antwort beglaubigt (LLH-2233). Die einlösende Seite koppelt nur, wenn sie genau diese
    /// benutzt hat.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adresse: Option<String>,
}

impl KoppelnAntwort {
    /// Art der Kopplung; eine unbekannte Art ist ein Fehler der Gegenstelle.
    fn art(&self) -> Option<InstanzKopplungArt> {
        match self.art.as_deref() {
            None => Some(InstanzKopplungArt::Standard),
            Some(a) => InstanzKopplungArt::parse(a),
        }
    }
}

/// Ziel eines Spur-Eintrags zur Kopplung: der Name der Gegenstelle, bei einer Direktkopplung mit
/// „(vor Ort)“ (LLH-1497).
fn spur_ziel(name: &str, art: Option<InstanzKopplungArt>) -> String {
    match art {
        Some(InstanzKopplungArt::VorOrt) => format!("{name} (vor Ort)"),
        _ => name.to_string(),
    }
}

fn is_zu_lang(text: &str, max: usize) -> bool {
    text.is_empty() || text.chars().count() > max
}

/// POST /api/instance/pair — eine andere Instanz löst einen Kopplungscode dieser Instanz ein.
/// Öffentlich (das Gegenüber ist noch nicht bekannt). Reihenfolge wie bei der Gerätekopplung:
/// Sperre der Adresse (429), dann prüfen; jeder Fehlschlag ist einheitlich 401.
pub async fn koppeln(
    State(state): State<AppState>,
    PeerIp(peer_ip): PeerIp,
    JsonBody(a): JsonBody<KoppelnAnfrage>,
) -> Result<Response, AppError> {
    if let Some(ip) = peer_ip {
        if crate::auth::rate_limit::code::ist_gesperrt(
            crate::auth::rate_limit::code::Weg::InstanzKoppeln,
            ip,
        ) {
            return Err(AppError::TooManyRequests(
                "Zu viele fehlgeschlagene Versuche. Bitte kurz warten.".to_string(),
            ));
        }
    }
    let i = identitaet::load_or_create(&state.pool)
        .await
        .map_err(identitaet_error)?;
    let ergebnis = check_koppeln(&state, &i, &a).await;
    let (org_id, antwort) = match ergebnis {
        Ok(Ok(wert)) => wert,
        // Mit gültigem Code ist die Gegenstelle ausgewiesen: Abweisungen, die sie beheben kann
        // (Art, Protokoll), gehen klar hinaus und verbrauchen den Code nicht (LLH-1497).
        Ok(Err(klar)) => return Err(klar),
        // Nach außen einheitlich 401, auch bei einem Konflikt mit einer bestehenden Kopplung.
        Err(AppError::Unauthorized | AppError::Conflict(_)) => {
            if let Some(ip) = peer_ip {
                crate::auth::rate_limit::code::fehlversuch(
                    crate::auth::rate_limit::code::Weg::InstanzKoppeln,
                    ip,
                );
            }
            tracing::warn!(peer_ip = ?peer_ip, "Instanzkopplung abgewiesen");
            return Err(AppError::Unauthorized);
        }
        Err(e) => return Err(e),
    };
    let fp = parse_b64(&a.schluessel)
        .map(|b| fingerabdruck(&b))
        .unwrap_or_default();
    let ziel = spur_ziel(&a.name, antwort.art());
    admin_audit::schreibe_ohne_akteur(
        &state.pool,
        AdminAktion::InstanzCodeEingeloest,
        org_id,
        &a.name,
        Ziel::Instanz(&ziel),
        Some(ZugangsAngaben {
            instanz_kennung: Some(a.kennung.clone()),
            fingerabdruck: Some(fp),
            fremde_org: Some(a.org.name.clone()),
            ..ZugangsAngaben::default()
        }),
        peer_ip,
    )
    .await;
    Ok(signed_antwort(
        &i,
        &a.kennung,
        &a.jti,
        StatusCode::OK,
        &antwort,
        a.protokoll >= crate::instanz::PROTOKOLL_HYBRID,
    ))
}

/// Prüft und vollzieht das Einlösen. Außen `Err` = nach außen einheitlich 401 (oder ein
/// technischer Fehler); innen `Err` = klare Abweisung an eine Gegenstelle mit gültigem Code, ohne
/// dass der Code verbraucht wird.
async fn check_koppeln(
    state: &AppState,
    i: &Identitaet,
    a: &KoppelnAnfrage,
) -> Result<Result<(i64, KoppelnAntwort), AppError>, AppError> {
    if is_zu_lang(&a.kennung, KENNUNG_MAX)
        || is_zu_lang(&a.name, NAME_MAX)
        || is_zu_lang(&a.org.kennung, KENNUNG_MAX + 24)
        || is_zu_lang(&a.org.name, NAME_MAX)
        || a.softwarestand.chars().count() > 64
        || is_zu_lang(&a.jti, 64)
        || a.kennung == i.kennung
        || parse_oeffentlich(&a.schluessel).is_none()
    {
        return Err(AppError::Unauthorized);
    }
    let jetzt = crate::zeit::jetzt();
    let transkript_e = kcode::transkript_einloeser(
        &a.suche,
        &a.kennung,
        &a.schluessel,
        &a.org.kennung,
        &a.org.name,
        &a.name,
        &a.jti,
    );
    let tls_eigen = identitaet::load_tls_zertifikat(&state.pool).await?;
    let ergebnis = crate::write_retry!(&state.pool, |conn| {
        let Some(code) = repo::find_offener_code(conn, &a.suche, &jetzt).await? else {
            return Err(AppError::Unauthorized);
        };
        if !kcode::is_pruefwert_valid(&code.k_einloeser, &transkript_e, &a.pruefwert) {
            return Err(AppError::Unauthorized);
        }
        if let Some(klar) = check_art(conn, a, &code, tls_eigen.as_deref()).await? {
            return Ok(Err(klar));
        }
        if !repo::consume_code(conn, &a.suche, &jetzt).await? {
            return Err(AppError::Unauthorized);
        }
        let kopplung_id = repo::create_or_renew_kopplung(
            conn,
            &Gegenueber {
                kennung: &a.kennung,
                schluessel_b64: &a.schluessel,
                name: &a.name,
                softwarestand: &a.softwarestand,
                protokoll: a.protokoll,
                art: code.art,
            },
            InstanzKopplungRichtung::WirdGemeldet,
            None,
            None,
            InstanzKopplungZustand::Angebahnt,
            &jetzt,
        )
        .await?
        .id;
        let ko = repo::create_org_zuordnung(
            conn,
            kopplung_id,
            code.org_id,
            &a.org.kennung,
            &a.org.name,
            code.ausgestellt_von,
            false,
        )
        .await?;
        let (lieferung, _) =
            unterschrift::grundstock(conn, code.org_id, weiter_fuer(code.art, ko)).await?;
        Ok(Ok((
            code.org_id,
            lieferung,
            code.k_aussteller,
            code.art,
            code.adresse,
        )))
    })?;
    let (org_id, unterschrift, k_aussteller, art, adresse) = match ergebnis {
        Ok(wert) => wert,
        Err(klar) => return Ok(Err(klar)),
    };
    let schluessel = i.oeffentlich_b64();
    let pruefwert = kcode::pruefwert(
        &k_aussteller,
        &kcode::transkript_aussteller(&transkript_e, &i.kennung, &schluessel),
    );
    Ok(Ok((
        org_id,
        KoppelnAntwort {
            kennung: i.kennung.clone(),
            schluessel,
            name: crate::instanz::name().to_string(),
            softwarestand: crate::instanz::softwarestand().to_string(),
            protokoll: PROTOKOLL,
            org: OrgLeitung {
                kennung: org_kennung(&i.kennung, org_id),
                name: org_name(&state.pool, org_id).await?,
            },
            unterschrift,
            pruefwert,
            art: Some(art.as_str().to_string()),
            tls_zertifikat: match art {
                InstanzKopplungArt::VorOrt => tls_eigen,
                InstanzKopplungArt::Standard => None,
            },
            adresse: match art {
                InstanzKopplungArt::Standard => adresse,
                InstanzKopplungArt::VorOrt => None,
            },
        },
    )))
}

/// Klare Abweisungen beim Einlösen eines gültigen Codes (LLH-1497, Spec `instanz-kopplung`): ein
/// Code „vor Ort“ an eine zu alte Gegenstelle (426) oder ohne eigenes TLS (409), ein anderer Code
/// an eine Gegenstelle, die nur „vor Ort“ annimmt (409), und eine andere Art als die der
/// bestehenden Kopplung (409).
async fn check_art(
    conn: &mut sqlx::SqliteConnection,
    a: &KoppelnAnfrage,
    code: &repo::OffenerCode,
    tls_eigen: Option<&str>,
) -> Result<Option<AppError>, AppError> {
    if code.art == InstanzKopplungArt::VorOrt && a.protokoll < PROTOKOLL_VOR_ORT {
        return Ok(Some(AppError::UpgradeRequired(
            "Eine Direktkopplung vor Ort braucht an beiden Instanzen Protokoll 3. Update nötig: \
             einlösende Instanz."
                .into(),
        )));
    }
    if code.art == InstanzKopplungArt::VorOrt && tls_eigen.is_none() {
        return Ok(Some(AppError::Conflict(
            "Die ausstellende Instanz spricht kein TLS mehr (--tls); eine Direktkopplung vor Ort \
             ist so nicht möglich."
                .into(),
        )));
    }
    // Erst die bestehende Kopplung: ihr Hinweis sagt, welche Art der Code haben muss (Spec
    // „Art passt nicht“), auch wenn der Versuch ohne Kettenprüfung kam.
    if let Some(alt) = repo::find_kopplung(conn, &a.kennung).await? {
        if alt.art() != code.art && repo::is_art_fest(conn, alt.id).await? {
            return Ok(Some(AppError::Conflict(repo::art_konflikt(alt.art()))));
        }
        // Sonst scheiterte das Anlegen der Zuordnung danach am selben Grund und ginge als
        // einheitlicher 401 hinaus, gezählt als Fehlversuch (LLH-2019). Nur bei einer Kopplung,
        // in der die Gegenstelle sich hier meldet: jede andere lehnt das Koppeln ohnehin ab.
        if alt.richtung() == Some(InstanzKopplungRichtung::WirdGemeldet) {
            if let Some(voll) = repo::check_org_platz(conn, alt.id).await? {
                return Ok(Some(voll));
            }
        }
    }
    // Vor `nur_vor_ort` (LLH-2233): Wer eine Adresse eintippt, für die das Zertifikat nicht gilt,
    // kommt im zweiten Versuch mit `nur_vor_ort` an und soll die richtige Adresse lesen.
    if let (Some(gebunden), Some(hinweis)) = (&code.adresse, &a.adresse) {
        if melden::normalize_adresse(hinweis).ok().as_deref() != Some(gebunden.as_str()) {
            return Ok(Some(AppError::UnprocessableEntity(format!(
                "Dieser Code gilt für die Adresse {gebunden}, eingelöst wurde über {hinweis}. \
                 Bitte über die Adresse aus dem Code-Dialog einlösen; ist die ausstellende \
                 Instanz dort nicht erreichbar, einen neuen Code für die Adresse ausstellen \
                 lassen, über die sie erreichbar ist."
            ))));
        }
    }
    if a.nur_vor_ort && code.art != InstanzKopplungArt::VorOrt {
        return Ok(Some(AppError::Conflict(
            "Das Zertifikat der anderen Instanz ist nicht vertrauenswürdig. Ohne vertrauenswürdiges \
             Zertifikat geht nur ein Code der Art „Direktkopplung vor Ort“."
                .into(),
        )));
    }
    Ok(None)
}

#[derive(Debug, Deserialize)]
pub struct EinloesenBody {
    pub adresse: String,
    pub code: String,
}

/// POST /api/admin/instance/redeem — koppelt diese Instanz mit dem Code einer anderen. Die
/// Org des Admins wird an die Org des Ausstellers gebunden; danach meldet sich diese Instanz
/// sofort.
pub async fn einloesen(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    JsonBody(body): JsonBody<EinloesenBody>,
) -> Result<(StatusCode, Json<InstanzKopplungAnzeige>), AppError> {
    let code = kcode::normalize(&body.code).ok_or_else(|| {
        AppError::Validation("Der Code hat 16 Zeichen, etwa ABCD-EFGH-JKMN-PQRS.".into())
    })?;
    let adresse = melden::normalize_adresse(&body.adresse)?;
    let i = identitaet::load_or_create(&state.pool)
        .await
        .map_err(identitaet_error)?;
    let ableitung = kcode::derive(&code);
    let eigene_org = OrgLeitung {
        kennung: org_kennung(&i.kennung, admin.org_id),
        name: org_name(&state.pool, admin.org_id).await?,
    };
    let (antwort, pin) = send_einloesen(&i, &adresse, &ableitung, &eigene_org).await?;
    let art = antwort.art().unwrap_or(InstanzKopplungArt::Standard);
    if antwort.kennung == i.kennung {
        return Err(AppError::UnprocessableEntity(
            "Eine Instanz kann sich nicht mit sich selbst koppeln.".into(),
        ));
    }

    let jetzt = crate::zeit::jetzt();
    let (kopplung_id, spur_orgs, abgelehnt) = crate::write_retry!(&state.pool, |conn| {
        let erneuert = repo::create_or_renew_kopplung(
            conn,
            &Gegenueber {
                kennung: &antwort.kennung,
                schluessel_b64: &antwort.schluessel,
                name: &antwort.name,
                softwarestand: &antwort.softwarestand,
                protokoll: antwort.protokoll,
                art,
            },
            InstanzKopplungRichtung::MeldetSich,
            Some(&adresse),
            Some(admin.org_id),
            InstanzKopplungZustand::Aktiv,
            &jetzt,
        )
        .await?;
        let kopplung_id = erneuert.id;
        repo::save_tls_zertifikat(conn, kopplung_id, pin.as_deref()).await?;
        let org_zeile = repo::create_org_zuordnung(
            conn,
            kopplung_id,
            admin.org_id,
            &antwort.org.kennung,
            &antwort.org.name,
            Some(admin.id),
            true,
        )
        .await?;
        let ziel = unterschrift::Ziel {
            kopplung_org_id: org_zeile,
            org_id: admin.org_id,
            fremde_org_kennung: &antwort.org.kennung,
            vor_ort: art == InstanzKopplungArt::VorOrt,
        };
        let abgelehnt =
            unterschrift::accept_lieferungen(conn, &ziel, &antwort.unterschrift, true, &jetzt)
                .await?;
        // Die Orgs für die Spur einer neuen Adresse in derselben Transaktion: nach dem Commit
        // fehlte die Spur sonst, wenn das Lesen scheitert (LLH-2181).
        let spur_orgs = match &erneuert.adresse_vorher {
            Some(v) if *v != adresse => repo::list_orgs_aktiv(conn, kopplung_id).await?,
            _ => Vec::new(),
        };
        Ok((kopplung_id, spur_orgs, abgelehnt))
    })?;
    if !abgelehnt.is_empty() {
        tracing::warn!(
            ?abgelehnt,
            "Grundstock enthielt nicht unterstützte Schlüssel"
        );
    }
    let kopplung = repo::load_kopplung(&state.pool, kopplung_id).await?;
    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: AdminAktion::InstanzGekoppelt,
            akteur: &admin,
            ziel: Ziel::Instanz(&spur_ziel(&antwort.name, Some(art))),
            angaben: Some(melden::build_angaben_gegenstelle(
                &kopplung,
                &antwort.org.name,
            )),
            peer_ip,
        },
    )
    .await;
    spur_adresse_geaendert(&state.pool, &kopplung, &spur_orgs, &admin, peer_ip).await;
    // Die erste Meldung macht die Kopplung beim Aussteller aktiv.
    melden::melden_einmal(&state.pool, &kopplung).await?;
    Ok((
        StatusCode::CREATED,
        Json(repo::load_anzeige_fuer_org(&state.pool, kopplung_id, admin.org_id).await?),
    ))
}

/// Eine neue Adresse nach dem Erneuern in die Spur jeder aktiven Org der Kopplung (LLH-2181):
/// die eigene mit dem Admin, andere ohne Akteur.
async fn spur_adresse_geaendert(
    pool: &sqlx::SqlitePool,
    kopplung: &repo::KopplungZeile,
    orgs: &[repo::OrgZeile],
    admin: &crate::auth::Benutzer,
    peer_ip: Option<std::net::IpAddr>,
) {
    for o in orgs {
        let angaben = melden::build_angaben_gegenstelle(kopplung, &o.fremde_org_name);
        if o.org_id == admin.org_id {
            admin_audit::schreibe(
                pool,
                AdminEintrag {
                    aktion: AdminAktion::InstanzAdresseGeaendert,
                    akteur: admin,
                    ziel: Ziel::Instanz(&kopplung.gegenueber_name),
                    angaben: Some(angaben),
                    peer_ip,
                },
            )
            .await;
        } else {
            admin_audit::schreibe_ohne_akteur(
                pool,
                AdminAktion::InstanzAdresseGeaendert,
                o.org_id,
                &kopplung.gegenueber_name,
                Ziel::Instanz(&kopplung.gegenueber_name),
                Some(angaben),
                None,
            )
            .await;
        }
    }
}

/// Schickt die Einlöse-Anfrage und prüft die Antwort: Prüfwert des Ausstellers (bindet dessen
/// Schlüssel an den Code) und die Signatur der Antwort mit genau diesem Schlüssel.
///
/// Direktkopplung (LLH-1497, design.md D3): Vertraut das Betriebssystem dem Zertifikat der
/// ausstellenden Seite nicht, geht ein zweiter Versuch ohne Kettenprüfung hinaus, der nur einen
/// Code „vor Ort“ annimmt (`nur_vor_ort`). Bei einem Code „vor Ort“ muss die signierte Antwort den
/// Fingerabdruck genau des Zertifikats nennen, über das sie kam; er wird zurückgegeben und gepinnt.
async fn send_einloesen(
    i: &Identitaet,
    adresse: &str,
    ableitung: &Ableitung,
    eigene_org: &OrgLeitung,
) -> Result<(KoppelnAntwort, Option<String>), AppError> {
    let unerreichbar = |e: String| {
        AppError::BadGateway(format!(
            "Die Instanz unter {adresse} ist nicht erreichbar: {e}"
        ))
    };
    let plattform = crate::ausgehend::client_builder(crate::ausgehend::Zweck::Instanzkopplung)
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(std::time::Duration::from_secs(5))
        .timeout(std::time::Duration::from_secs(15))
        .tls_info(true)
        .build()
        .map_err(|e| AppError::Internal(e.to_string()))?;
    match send_einloesen_mit(i, adresse, ableitung, eigene_org, &plattform, false).await {
        Err(EinloesenFehler::Zertifikat(_)) => {
            let erfassung =
                zertifikat::build_client(None).map_err(|e| AppError::Internal(e.clone()))?;
            send_einloesen_mit(i, adresse, ableitung, eigene_org, &erfassung, true)
                .await
                .map_err(|e| match e {
                    EinloesenFehler::Zertifikat(t) | EinloesenFehler::Netz(t) => unerreichbar(t),
                    EinloesenFehler::App(e) => e,
                })
        }
        Err(EinloesenFehler::Netz(t)) => Err(unerreichbar(t)),
        Err(EinloesenFehler::App(e)) => Err(e),
        Ok(wert) => Ok(wert),
    }
}

/// Warum die signierte Adresse einer Einlöse-Antwort nicht trägt (LLH-2233).
#[derive(Debug, PartialEq, Eq)]
enum AdresseError {
    /// Die Antwort nennt keine: ältere Gegenstelle.
    Fehlt,
    /// Die Antwort nennt eine andere als die benutzte.
    Abweichend(String),
}

/// Prüft die signierte Adresse einer Standardkopplung gegen die benutzte (normalisiert,
/// [`melden::normalize_adresse`]); auch die genannte wird normalisiert, damit eine andere
/// Schreibweise derselben Adresse trägt.
fn check_adresse_antwort(genannt: Option<&str>, benutzt: &str) -> Result<(), AdresseError> {
    let genannt = genannt.ok_or(AdresseError::Fehlt)?;
    match melden::normalize_adresse(genannt) {
        Ok(n) if n == benutzt => Ok(()),
        _ => Err(AdresseError::Abweichend(genannt.to_string())),
    }
}

enum EinloesenFehler {
    /// Das Betriebssystem vertraut dem Zertifikat nicht.
    Zertifikat(String),
    Netz(String),
    App(AppError),
}

impl From<AppError> for EinloesenFehler {
    fn from(e: AppError) -> Self {
        Self::App(e)
    }
}

/// Ein unsigniertes 404 beim Einlösen: Die Adresse kennt `/api/instance/pair` nicht, etwa weil
/// dort ein Stand vor den englischen Wegen läuft (LLH-2053).
const KOPPELN_UNBEKANNT: &str = "kennt den Weg zum Koppeln nicht. Ist dort eine Instanz mit einem \
     anderen Softwarestand, beide auf denselben Stand bringen; sonst die Adresse prüfen.";

async fn send_einloesen_mit(
    i: &Identitaet,
    adresse: &str,
    ableitung: &Ableitung,
    eigene_org: &OrgLeitung,
    client: &reqwest::Client,
    nur_vor_ort: bool,
) -> Result<(KoppelnAntwort, Option<String>), EinloesenFehler> {
    let schluessel = i.oeffentlich_b64();
    let jti = signatur::new_jti();
    let transkript_e = kcode::transkript_einloeser(
        &ableitung.suche,
        &i.kennung,
        &schluessel,
        &eigene_org.kennung,
        &eigene_org.name,
        crate::instanz::name(),
        &jti,
    );
    let anfrage = KoppelnAnfrage {
        suche: ableitung.suche.clone(),
        jti: jti.clone(),
        protokoll: PROTOKOLL,
        kennung: i.kennung.clone(),
        schluessel,
        name: crate::instanz::name().to_string(),
        softwarestand: crate::instanz::softwarestand().to_string(),
        org: eigene_org.clone(),
        pruefwert: kcode::pruefwert(&ableitung.k_einloeser, &transkript_e),
        nur_vor_ort,
        adresse: Some(adresse.to_string()),
    };
    let resp = client
        .post(format!("{adresse}/api/instance/pair"))
        .json(&anfrage)
        .send()
        .await
        .map_err(|e| {
            let zertifikat_fehler = zertifikat::is_zertifikat_fehler(&e);
            let text = e.without_url().to_string();
            if zertifikat_fehler {
                EinloesenFehler::Zertifikat(text)
            } else {
                EinloesenFehler::Netz(text)
            }
        })?;
    let gesehen = zertifikat::gesehen(&resp);
    let status = resp.status();
    let token = resp
        .headers()
        .get(ANTWORT_KOPF)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let rumpf = crate::http_begrenzt::lies_begrenzt(resp, melden::ANTWORT_MAX)
        .await
        .map_err(|e| EinloesenFehler::Netz(e.to_string()))?;
    let meldung = || {
        serde_json::from_slice::<serde_json::Value>(&rumpf)
            .ok()
            .and_then(|v| v["error"].as_str().map(str::to_string))
            .unwrap_or_else(|| "Die andere Instanz lehnt den Code ab.".into())
    };
    match status.as_u16() {
        200 => {}
        401 => {
            return Err(AppError::UnprocessableEntity(
                "Der Code ist ungültig, abgelaufen oder schon eingelöst.".into(),
            )
            .into())
        }
        409 => return Err(AppError::Conflict(meldung()).into()),
        // Eine klare Abweisung der Gegenstelle mit Text, etwa eine andere Adresse (LLH-2233).
        422 => return Err(AppError::UnprocessableEntity(meldung()).into()),
        426 => return Err(AppError::UpgradeRequired(meldung()).into()),
        429 => {
            return Err(AppError::TooManyRequests(
                "Die andere Instanz lehnt gerade weitere Versuche ab. Bitte kurz warten.".into(),
            )
            .into())
        }
        404 => {
            let text = format!("Die Instanz unter {adresse} {KOPPELN_UNBEKANNT}");
            return Err(AppError::BadGateway(text).into());
        }
        s => return Err(EinloesenFehler::Netz(format!("Antwort {s}"))),
    }
    let nicht_vertrauenswuerdig = |grund: &str| {
        tracing::warn!(
            adresse,
            grund,
            "Antwort beim Einlösen nicht vertrauenswürdig"
        );
        EinloesenFehler::App(AppError::BadGateway(format!(
            "Die Antwort von {adresse} ist nicht vertrauenswürdig ({grund}). Steht zwischen den \
             Instanzen etwas, das die Verbindung verändert?"
        )))
    };
    let a: KoppelnAntwort =
        serde_json::from_slice(&rumpf).map_err(|_| nicht_vertrauenswuerdig("Antwort unlesbar"))?;
    if a.unterschrift.len() > unterschrift::LIEFERUNGEN_MAX {
        return Err(nicht_vertrauenswuerdig("zu viele Unterschriftsschlüssel"));
    }
    let transkript_a = kcode::transkript_aussteller(&transkript_e, &a.kennung, &a.schluessel);
    if !kcode::is_pruefwert_valid(&ableitung.k_aussteller, &transkript_a, &a.pruefwert) {
        return Err(nicht_vertrauenswuerdig("Prüfwert stimmt nicht"));
    }
    // Beim Koppeln ist der ML-DSA-Schlüssel der ausstellenden Seite noch unbekannt: er kommt mit
    // der ersten Meldeantwort (LLH-2653, ADR-0191).
    let schluessel_a = parse_oeffentlich(&a.schluessel)
        .map(signatur::Pruefschluessel::Uebergang)
        .ok_or_else(|| nicht_vertrauenswuerdig("Schlüssel"))?;
    let token = token.ok_or_else(|| nicht_vertrauenswuerdig("ohne Signatur"))?;
    signatur::verify_antwort(
        &token,
        &schluessel_a,
        &a.kennung,
        &i.kennung,
        &jti,
        200,
        &rumpf,
        chrono::Utc::now().timestamp(),
    )
    .map_err(|e| nicht_vertrauenswuerdig(&e.to_string()))?;
    // Ab hier ist die Antwort von der ausstellenden Seite signiert: Art und Fingerabdruck sind
    // ihre Aussage (design.md D3).
    let pin = match a.art() {
        Some(InstanzKopplungArt::VorOrt) => {
            let beglaubigt = a.tls_zertifikat.as_deref();
            match (beglaubigt, gesehen.as_deref()) {
                (Some(b), Some(g)) if b == g => Some(g.to_string()),
                _ => return Err(nicht_vertrauenswuerdig("Zertifikat passt nicht")),
            }
        }
        Some(InstanzKopplungArt::Standard) if !nur_vor_ort => {
            match check_adresse_antwort(a.adresse.as_deref(), adresse) {
                Ok(()) => None,
                Err(AdresseError::Abweichend(genannt)) => {
                    tracing::warn!(
                        adresse,
                        genannt = %genannt,
                        "Gegenstelle nennt beim Einlösen eine andere Adresse"
                    );
                    return Err(EinloesenFehler::App(AppError::BadGateway(format!(
                        "Die andere Instanz nennt sich erreichbar unter {genannt}, eingelöst \
                         wurde über {adresse}. Steht zwischen den Instanzen etwas, das die \
                         Verbindung umleitet? Der Code ist verbraucht: einen neuen ausstellen \
                         und über {genannt} einlösen."
                    ))));
                }
                Err(AdresseError::Fehlt) => {
                    return Err(EinloesenFehler::App(AppError::UnprocessableEntity(
                        "Die andere Instanz bestätigt ihre Adresse nicht; vermutlich hat sie \
                         einen älteren Softwarestand. Der Code ist verbraucht: die andere \
                         Instanz aktualisieren und einen neuen Code ausstellen."
                            .into(),
                    )))
                }
            }
        }
        // Eine ausstellende Instanz mit Protokoll 2 kennt `nur_vor_ort` nicht und verbraucht
        // den Code trotzdem (Review LLH-1497): klar sagen, dass er neu ausgestellt werden muss.
        Some(InstanzKopplungArt::Standard) => {
            return Err(EinloesenFehler::App(AppError::Conflict(
                "Das Zertifikat der anderen Instanz ist nicht vertrauenswürdig, und sie hat den \
                 Code als Standardkopplung eingelöst (eine Instanz ohne Direktkopplung vor Ort). \
                 Der Code ist verbraucht: das Zertifikat dort vertrauenswürdig machen oder die \
                 andere Instanz aktualisieren und einen neuen Code ausstellen."
                    .into(),
            )))
        }
        None => return Err(nicht_vertrauenswuerdig("unbekannte Art der Kopplung")),
    };
    Ok((a, pin))
}

// ── Melden ───────────────────────────────────────────────────────────────────────────────────

/// POST /api/instance/check-in — eine gekoppelte Instanz meldet sich (signiert, design.md D4).
/// Auch ein Fehler geht signiert hinaus (LLH-2182, INST-08).
pub async fn melden(State(state): State<AppState>, anfrage: GekoppelteInstanz) -> Response {
    let ergebnis = melden_signiert(&state, &anfrage).await;
    anfrage.signiert(ergebnis).await
}

async fn melden_signiert(
    state: &AppState,
    anfrage: &GekoppelteInstanz,
) -> Result<Response, AppError> {
    let body: MeldenAnfrage = anfrage.json()?;
    // Sperrt das Push-Relais diese Instanz, erfährt es der ELW (LLH-2074).
    let ios_push_gesperrt_seit = match state.live.ios_push() {
        Some(_) => crate::ios_push::repo::relais_gesperrt_seit(&state.pool).await?,
        None => None,
    };
    let antwort = melden::handle_meldung(
        &state.pool,
        &anfrage.identitaet,
        &anfrage.kopplung,
        &body,
        state.live.web_push().is_some(),
        state.live.ios_push().is_some(),
        ios_push_gesperrt_seit,
        body.schluessel_pq.as_deref().is_some_and(|k| {
            crate::instanz::signatur::is_pq_beleg(&anfrage.token, signatur::TYP_ANFRAGE, k)
        }),
    )
    .await?;
    Ok(anfrage.antwort(StatusCode::OK, &antwort))
}

/// Antwort von `GET /api/admin/instance/lan`.
#[derive(Debug, Serialize, ToSchema)]
pub struct InstanzLanAntwort {
    /// Die LAN-Entdeckung läuft hier nicht (`--lan-entdeckung` mit `--tls`).
    pub aus: bool,
    #[schema(required)]
    pub gefunden: Vec<crate::instanz::entdeckung::InstanzGefunden>,
    /// Es kamen mehr Instanzen, als die Liste zeigt (LLH-2341).
    pub gekuerzt: bool,
}

/// GET /api/admin/instance/lan — sucht einige Sekunden nach angekündigten Instanzen im lokalen
/// Netz (LLH-1497, Spec `instanz-entdeckung`, „Liste „Im Netz gefunden“ beim Einlösen“). Nur für
/// Admins; eine Ankündigung begründet kein Vertrauen.
pub async fn lan(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
) -> Result<Json<InstanzLanAntwort>, AppError> {
    if !crate::instanz::entdeckung::is_an(&state.pool).await? {
        return Ok(Json(InstanzLanAntwort {
            aus: true,
            gefunden: Vec::new(),
            gekuerzt: false,
        }));
    }
    let fund = crate::instanz::entdeckung::suche(
        &state.pool,
        crate::instanz::entdeckung::SUCHDAUER,
        Some(admin.org_id),
    )
    .await?;
    Ok(Json(InstanzLanAntwort {
        aus: false,
        gefunden: fund.gefunden,
        gekuerzt: fund.gekuerzt,
    }))
}

/// POST /api/instance/certificate — signierte Aussage über das eigene TLS-Zertifikat für die
/// meldende Seite einer Direktkopplung (LLH-1497, design.md D3). Ohne Nutzdaten; die meldende
/// Seite vergleicht die Aussage mit dem Zertifikat, das sie gesehen hat. Auch ein Fehler geht
/// signiert hinaus (LLH-2182, INST-08).
pub async fn zertifikat(State(state): State<AppState>, anfrage: GekoppelteInstanz) -> Response {
    let ergebnis = zertifikat_signiert(&state, &anfrage).await;
    anfrage.signiert(ergebnis).await
}

async fn zertifikat_signiert(
    state: &AppState,
    anfrage: &GekoppelteInstanz,
) -> Result<Response, AppError> {
    if anfrage.kopplung.richtung() != Some(InstanzKopplungRichtung::WirdGemeldet)
        || anfrage.kopplung.art() != InstanzKopplungArt::VorOrt
    {
        return Err(AppError::Forbidden);
    }
    let antwort = melden::ZertifikatAussage {
        tls_zertifikat: identitaet::load_tls_zertifikat(&state.pool).await?,
    };
    Ok(anfrage.antwort(StatusCode::OK, &antwort))
}

// ── Abgleich der Einsätze (LLH-1492) ─────────────────────────────────────────────────────────

/// POST /api/instance/mirror — eine gekoppelte Instanz gleicht Einsätze ab (signiert, design.md
/// D6): Lieferungen ihrer Einsätze und ihre Stände der unseren hinein, unsere hinaus. Auch ein
/// Fehler geht signiert hinaus (LLH-2182, INST-08).
pub async fn spiegel_abgleich(
    State(state): State<AppState>,
    axum::Extension(platz): axum::Extension<crate::instanz::spiegel::antrag::RouterPlatz>,
    anfrage: GekoppelteInstanz,
) -> Response {
    let ergebnis = spiegel_abgleich_signiert(&state, &platz, &anfrage).await;
    anfrage.signiert(ergebnis).await
}

async fn spiegel_abgleich_signiert(
    state: &AppState,
    platz: &crate::instanz::spiegel::antrag::RouterPlatz,
    anfrage: &GekoppelteInstanz,
) -> Result<Response, AppError> {
    let body: crate::instanz::spiegel::paket::SpiegelPaket = anfrage.json()?;
    let antwort = crate::etb::nachlauf::ohne_verteilung(
        crate::etb::nachlauf::GRUND_SPIEGEL,
        crate::instanz::spiegel::abgleich::handle_abgleich(
            &state.pool,
            &state.live,
            platz.router().as_ref(),
            &anfrage.identitaet,
            &anfrage.kopplung,
            &body,
        ),
    )
    .await?;
    Ok(anfrage.antwort(StatusCode::OK, &antwort))
}

/// GET /api/incidents/{id}/requests — die eigenen Anträge an einem Spiegel (LLH-1492, Spec
/// `spiegel-antraege`); an einem eigenen Einsatz leer.
pub async fn antraege_liste(
    State(state): State<AppState>,
    ctx: crate::einsatz::kontext::EinsatzLesezugriff,
) -> Result<Json<Vec<crate::instanz::spiegel::antrag::SpiegelAntragAnzeige>>, AppError> {
    Ok(Json(
        crate::instanz::spiegel::antrag::liste(&state.pool, ctx.einsatz.id, ctx.benutzer.id)
            .await?,
    ))
}

/// DELETE /api/incidents/{id}/requests/{antrag_id} — verwirft einen eigenen, abgelehnten Antrag.
/// Lese- statt Schreib-Gate: der Antrag ist Buchführung dieser Instanz, keine Einsatzdaten, und
/// gehört dem Konto, das ihn gestellt hat.
pub async fn antrag_verwerfen(
    State(state): State<AppState>,
    ctx: crate::einsatz::kontext::EinsatzLesezugriff,
    PfadParam((_eid, antrag_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    crate::instanz::spiegel::antrag::verwerfen(
        &state.pool,
        ctx.einsatz.id,
        ctx.benutzer.id,
        antrag_id,
    )
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

// ── Bruchstelle nachreichen (LLH-1646) ─────────────────────────────────────────────────────

/// Welche Module die Person in diesem Einsatz nutzen darf: Die Liste der Bruchstelle zeigt
/// Inhalte nur dort (LLH-1646, Entwurf „Rechte“).
async fn modul_freigabe_fuer(
    state: &AppState,
    ctx: &crate::einsatz::kontext::EinsatzKontext,
) -> Result<impl Fn(&str) -> bool, AppError> {
    let (overrides, org_defaults) = crate::einsatz::berechtigung::lade_modul_regeln(
        &state.pool,
        ctx.einsatz.id,
        ctx.einsatz.org_id,
    )
    .await?;
    let benutzer = ctx.benutzer.clone();
    let org_id = ctx.einsatz.org_id;
    let fuehrung = ctx.modul_fuehrung();
    let lesen = ctx.modul_person().lesen.cloned();
    // Leseweg: Sichtbarkeit der Bruchstellen; Stellen prüft das Erfassungsrecht je Art dazu.
    Ok(move |modul: &str| {
        crate::einsatz::berechtigung::modul_freigabe(
            &overrides,
            &org_defaults,
            modul,
            &benutzer,
            org_id,
            crate::einsatz::berechtigung::ModulPerson {
                fuehrung,
                lesen: lesen.as_ref(),
            },
        )
        .zugriff
    })
}

/// GET /api/incidents/{id}/breaks — die nicht übernommenen Erfassungen eines Spiegels nach
/// einer Notübernahme (LLH-1646, N2): offen, nach Zeit; Inhalte nur mit Freigabe des Moduls.
pub async fn bruchstelle_liste(
    State(state): State<AppState>,
    ctx: crate::einsatz::kontext::EinsatzLesezugriff,
) -> Result<Json<Vec<crate::instanz::spiegel::bruchstelle::BruchErfassung>>, AppError> {
    let darf = modul_freigabe_fuer(&state, &ctx).await?;
    Ok(Json(
        crate::instanz::spiegel::bruchstelle::liste(&state.pool, ctx.einsatz.id, darf).await?,
    ))
}

/// Antwort auf „Als Antrag stellen“ und „Alle stellen“: die Zähler im Kopf ändern sich.
async fn bruchstelle_geaendert(state: &AppState, einsatz_id: i64) {
    crate::live::org::kopf_melden(&state.pool, &state.live, einsatz_id, &[]).await;
}

/// POST /api/incidents/{id}/breaks/{bruch_id}/request — stellt eine nicht übernommene
/// Erfassung als Antrag an den Führer (LLH-1646, N1, N3). 202 mit dem Antrag wie eine Erfassung
/// am Spiegel; ein zweites Stellen liefert denselben Antrag.
pub async fn bruchstelle_stellen(
    State(state): State<AppState>,
    ctx: crate::einsatz::kontext::EinsatzSchreibzugriff,
    PfadParam((_eid, bruch_id)): PfadParam<(i64, i64)>,
) -> Result<Response, AppError> {
    let darf = modul_freigabe_fuer(&state, &ctx).await?;
    let liste =
        crate::instanz::spiegel::bruchstelle::liste(&state.pool, ctx.einsatz.id, &darf).await?;
    // Nur, was die Person in der Liste stellen könnte (Modul der Zeile und der Antragsart).
    if let Some(e) = liste.iter().find(|e| e.id == bruch_id) {
        if e.verborgen {
            return Err(AppError::Forbidden);
        }
        // Der Antrag ist eine Erfassung im Modul seiner Art: dessen Erfassungsrecht (LLH-2282).
        if let Some(art) = &e.antrag_art {
            ctx.fordere_erfassungszugriff(
                &state.pool,
                crate::instanz::spiegel::bruchstelle::modul_des_antrags(art),
            )
            .await?;
        }
    }
    let einsatz_id = ctx.einsatz.id;
    let benutzer_id = ctx.benutzer.id;
    let gestellt = crate::write_retry!(&state.pool, |conn| {
        crate::instanz::spiegel::bruchstelle::stellen_tx(conn, einsatz_id, bruch_id, benutzer_id)
            .await
    })?;
    if gestellt.neu {
        crate::instanz::spiegel::takt::wecken();
        bruchstelle_geaendert(&state, einsatz_id).await;
    }
    Ok(axum::response::IntoResponse::into_response((
        StatusCode::ACCEPTED,
        Json(serde_json::json!({
            "antrag": { "id": gestellt.antrag_id, "zustand": gestellt.zustand }
        })),
    )))
}

/// POST /api/incidents/{id}/breaks/requests — stellt alle nachreichbaren Erfassungen in der
/// Reihenfolge ihrer Zeit (LLH-1646, N5). Was noch nicht geht, bleibt offen und steht mit Grund in
/// der Antwort.
pub async fn bruchstelle_alle_stellen(
    State(state): State<AppState>,
    ctx: crate::einsatz::kontext::EinsatzSchreibzugriff,
) -> Result<Json<crate::instanz::spiegel::bruchstelle::BruchAlleErgebnis>, AppError> {
    let darf = modul_freigabe_fuer(&state, &ctx).await?;
    // Je Antragsart wie die Einzelroute: Erfassungsrecht im Modul und dessen Freigabe (LLH-2282).
    let darf_erfassen =
        |modul: &str| ctx.fordere_modul_erfassen(Some(modul)).is_ok() && darf(modul);
    let ergebnis = crate::instanz::spiegel::bruchstelle::alle_stellen(
        &state.pool,
        ctx.einsatz.id,
        ctx.benutzer.id,
        &darf,
        darf_erfassen,
    )
    .await?;
    if ergebnis.gestellt > 0 {
        bruchstelle_geaendert(&state, ctx.einsatz.id).await;
    }
    Ok(Json(ergebnis))
}

/// POST /api/incidents/{id}/breaks/{bruch_id}/discard — legt eine nicht übernommene
/// Erfassung ab (LLH-1646, N6). Auch am abgeschlossenen Einsatz und nach beendetem Abgleich.
pub async fn bruchstelle_verwerfen(
    State(state): State<AppState>,
    ctx: crate::einsatz::kontext::EinsatzSchreibfreigabe,
    PfadParam((_eid, bruch_id)): PfadParam<(i64, i64)>,
) -> Result<StatusCode, AppError> {
    // Ablegen nur, was die Person auch sehen darf: `verwerfen` prüft das Modul der Zeile.
    let darf = modul_freigabe_fuer(&state, &ctx).await?;
    crate::instanz::spiegel::bruchstelle::verwerfen(
        &state.pool,
        ctx.einsatz.id,
        bruch_id,
        ctx.benutzer.id,
        darf,
    )
    .await?;
    bruchstelle_geaendert(&state, ctx.einsatz.id).await;
    Ok(StatusCode::NO_CONTENT)
}

/// GET /api/requests/rejected — die eigenen abgelehnten Anträge an Einsätzen, die kein Spiegel
/// mehr sind (LLH-1648, nach der Verwahrung am Hub). Einsatzübergreifend und ohne Einsatz-Lese-Gate:
/// nach der Schonfrist liest die Person den Einsatz nicht mehr, ihren Antrag aber schon.
pub async fn antraege_abgelehnt(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<Vec<crate::instanz::spiegel::antrag::AbgelehnterAntragAnzeige>>, AppError> {
    Ok(Json(
        crate::instanz::spiegel::antrag::abgelehnte_ohne_spiegel(&state.pool, benutzer.id).await?,
    ))
}

/// DELETE /api/requests/rejected/{antrag_id} — verwirft einen davon (204; fremd oder am Spiegel
/// 404).
pub async fn antrag_abgelehnt_verwerfen(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
    PfadParam(antrag_id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    crate::instanz::spiegel::antrag::verwerfen_ohne_spiegel(&state.pool, benutzer.id, antrag_id)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

// ── Widerruf ─────────────────────────────────────────────────────────────────────────────────

/// POST /api/admin/instance/pairings/{id}/revoke — nimmt die Org des Admins aus der Kopplung.
/// Ohne Org-Zuordnung gilt die Kopplung als widerrufen. Meldet sich diese Instanz beim Gegenüber,
/// geht der Widerruf sofort signiert hinaus; sonst erfährt das Gegenüber ihn bei seiner nächsten
/// Meldung. Idempotent.
pub async fn widerrufen(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(kopplung_id): PfadParam<i64>,
) -> Result<Json<InstanzKopplungAnzeige>, AppError> {
    let vorher = repo::load_anzeige_fuer_org(&state.pool, kopplung_id, admin.org_id).await?; // 404
    let jetzt = crate::zeit::jetzt();
    let widerrufen = crate::write_retry!(&state.pool, |conn| {
        let Some(o) = repo::list_orgs_aktiv(conn, kopplung_id)
            .await?
            .into_iter()
            .find(|o| o.org_id == admin.org_id)
        else {
            return Ok(None);
        };
        let w = repo::org_widerrufen(conn, o.id, Some(admin.id), &jetzt, false).await?;
        repo::update_zustand_nach_orgs(conn, kopplung_id, InstanzKopplungZustand::Widerrufen)
            .await?;
        Ok(w)
    })?;
    if let Some(einsaetze) = widerrufen {
        // Freigegebene Einsätze: geöffnete Oberflächen laden neu (LLH-1491, LLH-1703).
        for einsatz_id in einsaetze {
            crate::instanz::fuehrung::notify_wechsel(&state.pool, &state.live, einsatz_id).await;
        }
        let kopplung = repo::load_kopplung(&state.pool, kopplung_id).await?;
        admin_audit::schreibe(
            &state.pool,
            AdminEintrag {
                aktion: AdminAktion::InstanzKopplungWiderrufen,
                akteur: &admin,
                ziel: Ziel::Instanz(&kopplung.gegenueber_name),
                angaben: Some(melden::build_angaben_gegenstelle(
                    &kopplung,
                    &vorher.org.fremde_org_name,
                )),
                peer_ip,
            },
        )
        .await;
        if kopplung.richtung() == Some(InstanzKopplungRichtung::MeldetSich) {
            melden::melden_einmal(&state.pool, &kopplung).await?;
        }
    }
    Ok(Json(
        repo::load_anzeige_fuer_org(&state.pool, kopplung_id, admin.org_id).await?,
    ))
}

// ── Stammdaten (LLH-1493) ────────────────────────────────────────────────────────────────────

/// POST /api/admin/instance/pairings/{id}/resync — „Erneut abgleichen“ an der meldenden
/// Seite (design.md D5): Stand der Org-Zuordnung des Admins auf 0, Hinweise leer; die nächste
/// Meldung holt alles neu und gleicht ab. 422 an der erreichten Seite.
pub async fn stammdaten_neu(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PfadParam(kopplung_id): PfadParam<i64>,
) -> Result<Json<InstanzKopplungAnzeige>, AppError> {
    repo::load_anzeige_fuer_org(&state.pool, kopplung_id, admin.org_id).await?; // 404
    let kopplung = repo::load_kopplung(&state.pool, kopplung_id).await?;
    if kopplung.richtung() != Some(InstanzKopplungRichtung::MeldetSich) {
        return Err(AppError::UnprocessableEntity(
            "Stammdaten kommen nur in der Kopplung, in der sich diese Instanz meldet.".into(),
        ));
    }
    let zuordnung = {
        let mut conn = state.pool.acquire().await?;
        repo::list_orgs_aktiv(&mut conn, kopplung_id)
            .await?
            .into_iter()
            .find(|o| o.org_id == admin.org_id)
            .ok_or(AppError::NotFound)?
    };
    repo::reset_stammdaten(&state.pool, zuordnung.id).await?;
    melden::melden_einmal(&state.pool, &kopplung).await?;
    Ok(Json(
        repo::load_anzeige_fuer_org(&state.pool, kopplung_id, admin.org_id).await?,
    ))
}

/// Kopplung und Org-Zuordnung des Admins an der meldenden Seite, für die Auswege eines
/// Namenskonflikts (LLH-2489). 404 ohne Kopplung der Org, 422 an der erreichten Seite.
async fn konflikt_zuordnung(
    state: &AppState,
    admin: &crate::auth::Benutzer,
    kopplung_id: i64,
) -> Result<(repo::KopplungZeile, repo::OrgZeile), AppError> {
    repo::load_anzeige_fuer_org(&state.pool, kopplung_id, admin.org_id).await?; // 404
    let kopplung = repo::load_kopplung(&state.pool, kopplung_id).await?;
    if kopplung.richtung() != Some(InstanzKopplungRichtung::MeldetSich)
        || kopplung.art() != InstanzKopplungArt::Standard
    {
        return Err(AppError::UnprocessableEntity(
            "Stammdaten kommen nur in der Kopplung, in der sich diese Instanz meldet.".into(),
        ));
    }
    let zuordnung = {
        let mut conn = state.pool.acquire().await?;
        repo::list_orgs_aktiv(&mut conn, kopplung_id)
            .await?
            .into_iter()
            .find(|o| o.org_id == admin.org_id)
            .ok_or(AppError::NotFound)?
    };
    Ok((kopplung, zuordnung))
}

/// Nach einem Ausweg: Stammdaten der Org neu abgleichen, damit das Konto vom Hub gleich kommt.
/// Erreicht die Meldung den Hub gerade nicht, holt die nächste reguläre sie nach.
async fn nach_ausweg_abgleichen(
    state: &AppState,
    kopplung: &repo::KopplungZeile,
    zuordnung: &repo::OrgZeile,
) {
    // Der Ausweg ist schon gespeichert und gespurt; ein gescheiterter Abgleich holt der nächste
    // Lauf nach, statt die Antwort rot zu machen.
    if let Err(e) = repo::reset_stammdaten(&state.pool, zuordnung.id).await {
        tracing::warn!(kopplung_id = kopplung.id, fehler = %e, "Neuabgleich nach Kontokonflikt nicht angestoßen");
        return;
    }
    if let Err(e) = melden::melden_einmal(&state.pool, kopplung).await {
        tracing::warn!(kopplung_id = kopplung.id, fehler = %e, "Abgleich nach Kontokonflikt verschoben");
    }
}

/// Welches Konto vom Hub ein Ausweg betrifft (LLH-2489).
#[derive(Debug, Deserialize, ToSchema)]
pub struct KontoKonfliktWahl {
    /// `schluessel` aus `konto_konflikte` der Kopplung.
    pub schluessel: String,
}

/// POST /api/admin/instance/pairings/{id}/account-conflicts/link — „Verknüpfen“ (LLH-2489,
/// ADR-0185): Das gleichnamige lokale Konto wird das Konto vom Hub. Es behält seine ID, damit
/// Mitgliedschaften, Einträge und Passkeys; Name, Rollen, Passwort und zweiter Faktor kommen
/// danach vom Hub, seine Sitzungen enden. Nur an der meldenden Seite, nur für ein Konto „nur
/// hier“ der eigenen Org (sonst 422), nicht das eigene (422). 404 ohne Konflikt, 409, wenn das
/// Konto inzwischen anders heißt. Danach gleicht die Org ihre Stammdaten neu ab.
pub async fn konto_verknuepfen(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(kopplung_id): PfadParam<i64>,
    JsonBody(wahl): JsonBody<KontoKonfliktWahl>,
) -> Result<Json<InstanzKopplungAnzeige>, AppError> {
    let (kopplung, zuordnung) = konflikt_zuordnung(&state, &admin, kopplung_id).await?;
    // Prüfen und Schreiben in einer Schreibtransaktion: der Abgleich kann dazwischenfunken.
    let geloest = write_retry!(&state.pool, |conn| {
        crate::instanz::stammdaten::konflikt::verknuepfen(
            conn,
            zuordnung.id,
            zuordnung.org_id,
            &wahl.schluessel,
            admin.id,
        )
        .await
    })?;
    let beendet = geloest.sitzungen.len() as i64;
    state.live.melde_sitzung_ende(geloest.sitzungen);
    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: AdminAktion::KontoVerknuepft,
            akteur: &admin,
            ziel: Ziel::Benutzer {
                id: geloest.konto_id,
                benutzername: &geloest.benutzername,
            },
            angaben: Some(ZugangsAngaben {
                instanz_kennung: Some(kopplung.gegenueber_kennung.clone()),
                fremde_org: Some(zuordnung.fremde_org_name.clone()),
                sitzungen_beendet: (beendet > 0).then_some(beendet),
                ..Default::default()
            }),
            peer_ip,
        },
    )
    .await;
    nach_ausweg_abgleichen(&state, &kopplung, &zuordnung).await;
    Ok(Json(
        repo::load_anzeige_fuer_org(&state.pool, kopplung_id, admin.org_id).await?,
    ))
}

/// Neuer Benutzername für das lokale Konto eines Namenskonflikts (LLH-2489).
#[derive(Debug, Deserialize, ToSchema)]
pub struct KontoKonfliktUmbenennen {
    pub schluessel: String,
    pub benutzername: String,
}

/// POST /api/admin/instance/pairings/{id}/account-conflicts/rename — „Umbenennen“ (LLH-2489):
/// Das gleichnamige lokale Konto bekommt einen neuen Benutzernamen, das Konto vom Hub kommt als
/// eigenes. Sitzungen und Passwort bleiben. Dieselben Schranken wie beim Verknüpfen, außer dem
/// eigenen Konto; 409, wenn der neue Name vergeben ist. Danach gleicht die Org neu ab.
pub async fn konto_umbenennen(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(kopplung_id): PfadParam<i64>,
    JsonBody(eingabe): JsonBody<KontoKonfliktUmbenennen>,
) -> Result<Json<InstanzKopplungAnzeige>, AppError> {
    crate::routes::support::pflicht(&eingabe.benutzername, "Benutzername")?;
    let neu = crate::auth::benutzername::normalisiere(&eingabe.benutzername)?.to_string();
    let (kopplung, zuordnung) = konflikt_zuordnung(&state, &admin, kopplung_id).await?;
    // Prüfen und Schreiben in einer Schreibtransaktion: der Abgleich kann dazwischenfunken.
    let geloest = write_retry!(&state.pool, |conn| {
        crate::instanz::stammdaten::konflikt::umbenennen(
            conn,
            zuordnung.id,
            zuordnung.org_id,
            &eingabe.schluessel,
            &neu,
        )
        .await
    })?;
    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: AdminAktion::KontoUmbenannt,
            akteur: &admin,
            ziel: Ziel::Benutzer {
                id: geloest.konto_id,
                benutzername: &neu,
            },
            angaben: Some(ZugangsAngaben {
                name_vorher: Some(geloest.benutzername.clone()),
                name: Some(neu.clone()),
                instanz_kennung: Some(kopplung.gegenueber_kennung.clone()),
                fremde_org: Some(zuordnung.fremde_org_name.clone()),
                ..Default::default()
            }),
            peer_ip,
        },
    )
    .await;
    nach_ausweg_abgleichen(&state, &kopplung, &zuordnung).await;
    Ok(Json(
        repo::load_anzeige_fuer_org(&state.pool, kopplung_id, admin.org_id).await?,
    ))
}

/// Antwort auf „ELW verloren“: die Kopplung danach und wie viele Konten betroffen sind.
#[derive(Debug, Serialize, ToSchema)]
pub struct ElwVerlorenAntwort {
    pub kopplung: InstanzKopplungAnzeige,
    pub konten: i64,
}

/// POST /api/admin/instance/pairings/{id}/lost — „ELW verloren“ an der erreichten Seite
/// (LLH-1493, design.md D8): widerruft die Org-Zuordnung des Admins, macht Passwort und zweiten
/// Faktor jedes Kontos ungültig, dessen Geheimnisse dorthin gingen, und beendet dessen Sitzungen.
/// 422 an der meldenden Seite. Die Passkeys dieser Konten werden mit entfernt, nur die des
/// handelnden Admins bleiben (LLH-2174); ihre Zahl steht als `passkeys_entfernt` im Audit.
/// Wieder hinein geht es deshalb nur per Einmalpasswort; der handelnde Admin behält seinen
/// Passkey.
pub async fn elw_verloren(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(kopplung_id): PfadParam<i64>,
) -> Result<Json<ElwVerlorenAntwort>, AppError> {
    let vorher = repo::load_anzeige_fuer_org(&state.pool, kopplung_id, admin.org_id).await?; // 404
    let kopplung = repo::load_kopplung(&state.pool, kopplung_id).await?;
    if kopplung.richtung() != Some(InstanzKopplungRichtung::WirdGemeldet) {
        return Err(AppError::UnprocessableEntity(
            "„ELW verloren“ gibt es nur an der Instanz, bei der sich der ELW meldet.".into(),
        ));
    }
    // Über eine Direktkopplung gingen nie Geheimnisse (LLH-1497): nichts zu entwerten.
    if !kopplung.art().traegt(crate::instanz::Fluss::Geheimnisse) {
        return Err(AppError::Conflict(
            "„ELW verloren“ gibt es nur an einer Standardkopplung: vor Ort gehen keine \
             Passwörter über die Kopplung."
                .into(),
        ));
    }
    // Nach einem normalen Widerruf bleibt die Aktion, solange dort gelieferte Geheimnisse
    // gelten; ein zweites Mal setzte sie wiederhergestellte Zugänge erneut zurück.
    if vorher.org.widerrufen_at.is_some() && vorher.org.stammdaten.konten_mit_geheimnis == 0 {
        return Err(AppError::Conflict(
            "Dort gilt kein Passwort von hier mehr; die Kopplung ist schon widerrufen.".into(),
        ));
    }
    let jetzt = crate::zeit::jetzt();
    let zuordnung_id = vorher.org.id;
    let (konten, beendet, freigegeben, passkeys) = crate::write_retry!(&state.pool, |conn| {
        let freigegeben = repo::org_widerrufen(conn, zuordnung_id, Some(admin.id), &jetzt, false)
            .await?
            .unwrap_or_default();
        repo::update_zustand_nach_orgs(conn, kopplung_id, InstanzKopplungZustand::Widerrufen)
            .await?;
        // Jede Zuordnung der eigenen Org an dieser Kopplung, auch frühere: was je dorthin ging,
        // gilt als bekannt.
        let konten: Vec<i64> = sqlx::query_scalar(
            "SELECT DISTINCT l.benutzer_id FROM instanz_geheimnis_lieferung l \
             JOIN instanz_kopplung_org o ON o.id = l.kopplung_org_id \
             JOIN benutzer b ON b.id = l.benutzer_id \
             WHERE o.kopplung_id = ? AND o.org_id = ? AND b.org_id = ?",
        )
        .bind(kopplung_id)
        .bind(admin.org_id)
        .bind(admin.org_id)
        .fetch_all(&mut *conn)
        .await?;
        let mut beendet = Vec::new();
        let mut passkeys = 0_i64;
        for id in &konten {
            sqlx::query(
                "UPDATE benutzer SET passwort_hash = ?, totp_secret = NULL, totp_aktiviert = 0, \
                 totp_letzter_schritt = NULL, totp_fehlversuche = 0, totp_gesperrt_bis = NULL \
                 WHERE id = ?",
            )
            .bind(crate::auth::PASSWORT_HASH_KEIN_LOKALES)
            .bind(id)
            .execute(&mut *conn)
            .await?;
            crate::auth::totp::storage::loesche_recovery_codes(&mut *conn, *id).await?;
            beendet.extend(crate::auth::session::alle_loeschen(conn, *id).await?);
            if *id != admin.id {
                passkeys += crate::auth::webauthn::storage::entferne_alle(conn, *id).await?;
            }
        }
        // Was dorthin ging, ist jetzt wertlos: die Spur fällt, damit die Aktion nicht erneut
        // greift und die Passkey-Pflicht nicht mehr an diesen Lieferungen hängt.
        sqlx::query(
            "DELETE FROM instanz_geheimnis_lieferung WHERE kopplung_org_id IN \
             (SELECT id FROM instanz_kopplung_org WHERE kopplung_id = ? AND org_id = ?)",
        )
        .bind(kopplung_id)
        .bind(admin.org_id)
        .execute(&mut *conn)
        .await?;
        Ok((konten.len() as i64, beendet, freigegeben, passkeys))
    })?;
    state.live.melde_sitzung_ende(beendet);
    for einsatz_id in freigegeben {
        crate::instanz::fuehrung::notify_wechsel(&state.pool, &state.live, einsatz_id).await;
    }
    let mut angaben = melden::build_angaben_gegenstelle(&kopplung, &vorher.org.fremde_org_name);
    angaben.anzahl = Some(konten);
    angaben.passkeys_entfernt = (passkeys > 0).then_some(passkeys);
    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: AdminAktion::InstanzElwVerloren,
            akteur: &admin,
            ziel: Ziel::Instanz(&kopplung.gegenueber_name),
            angaben: Some(angaben),
            peer_ip,
        },
    )
    .await;
    Ok(Json(ElwVerlorenAntwort {
        kopplung: repo::load_anzeige_fuer_org(&state.pool, kopplung_id, admin.org_id).await?,
        konten,
    }))
}

/// GET /api/instance/master-data/origin — welche Stammdaten der eigenen Org vom Hub kommen
/// (design.md D9). Lesen darf jede angemeldete Person: die Oberfläche sperrt danach die
/// Bearbeitung, verrät aber nichts, was die Listen nicht ohnehin zeigen.
pub async fn stammdaten_herkunft(
    State(state): State<AppState>,
    CurrentUser(user): CurrentUser,
) -> Result<Json<crate::instanz::stammdaten::herkunft::StammdatenHerkunftAnzeige>, AppError> {
    Ok(Json(
        crate::instanz::stammdaten::herkunft::load_anzeige(
            &state.pool,
            user.org_id,
            user.system_rolle == crate::auth::SystemRolle::Admin,
        )
        .await?,
    ))
}

// ── Unterschriftsschlüssel ───────────────────────────────────────────────────────────────────

fn passkeys_missing() -> AppError {
    AppError::NotImplemented(
        "Passkeys sind an dieser Instanz nicht eingerichtet (LIFELINE_WEBAUTHN_RP_ID und \
         LIFELINE_WEBAUTHN_RP_ORIGIN)."
            .into(),
    )
}

fn zeremonie_full(_: crate::auth::ablauf_speicher::Voll) -> AppError {
    AppError::ServiceUnavailable("Gerade laufen zu viele Vorgänge. Bitte kurz warten.".into())
}

#[derive(Debug, Deserialize)]
pub struct RegistrierenStartBody {
    pub bezeichnung: String,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct UnterschriftRegistrierenStart {
    pub zeremonie: String,
    /// Optionen für `navigator.credentials.create` (`publicKey`).
    #[schema(value_type = Object)]
    pub optionen: CreationChallengeResponse,
}

/// POST /api/admin/instance/signing-keys/register/start — beginnt die Registrierung eines
/// Unterschriftsschlüssels. Eigener, zufälliger User-Handle je Schlüssel: der Anmeldeweg findet
/// ihn nie (design.md D7).
pub async fn registrieren_start(
    AdminUser(admin): AdminUser,
    JsonBody(body): JsonBody<RegistrierenStartBody>,
) -> Result<Json<UnterschriftRegistrierenStart>, AppError> {
    let bezeichnung =
        crate::routes::support::pflicht_max(&body.bezeichnung, "bezeichnung", BEZEICHNUNG_MAX)?;
    crate::auth::unterschrift::rp().ok_or_else(passkeys_missing)?;
    let webauthn = crate::auth::webauthn::webauthn().ok_or_else(passkeys_missing)?;
    let (optionen, zustand) = webauthn
        .start_passkey_registration(
            uuid::Uuid::new_v4(),
            &format!("{} (Unterschrift)", admin.benutzername),
            &format!("Unterschrift {}", admin.anzeigename),
            None,
        )
        .map_err(|e| AppError::Internal(format!("Registrierung konnte nicht starten: {e}")))?;
    let zeremonie = zeremonie::store(Zeremonie::Registrierung {
        benutzer_id: admin.id,
        bezeichnung,
        zustand,
    })
    .map_err(zeremonie_full)?;
    Ok(Json(UnterschriftRegistrierenStart {
        zeremonie,
        optionen,
    }))
}

#[derive(Debug, Deserialize)]
pub struct RegistrierenAbschlussBody {
    pub zeremonie: String,
    pub antwort: RegisterPublicKeyCredential,
}

/// POST /api/admin/instance/signing-keys/register/finish — schließt die Registrierung ab.
/// Nur ES256 (P-256); ein RSA-Passkey wird mit 422 abgelehnt.
pub async fn registrieren_abschluss(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    JsonBody(body): JsonBody<RegistrierenAbschlussBody>,
) -> Result<(StatusCode, Json<UnterschriftSchluesselAnzeige>), AppError> {
    let (rp_id, origin) = crate::auth::unterschrift::rp().ok_or_else(passkeys_missing)?;
    let webauthn = crate::auth::webauthn::webauthn().ok_or_else(passkeys_missing)?;
    let Some(Zeremonie::Registrierung {
        bezeichnung,
        zustand,
        ..
    }) = zeremonie::take(&body.zeremonie, admin.id)
    else {
        return Err(AppError::Validation(
            "Registrierung abgelaufen oder unbekannt".into(),
        ));
    };
    let passkey = webauthn
        .finish_passkey_registration(&body.antwort, &zustand)
        .map_err(|e| AppError::Validation(format!("Registrierung abgelehnt: {e}")))?;
    let schluessel = es256_punkt(&passkey).ok_or_else(|| {
        AppError::UnprocessableEntity(
            "Dieser Passkey nutzt ein Verfahren, das für Unterschriften nicht unterstützt wird \
             (nur ES256). Bitte einen anderen Passkey wählen."
                .into(),
        )
    })?;
    let credential_id = b64(passkey.cred_id().as_ref());
    let id = crate::write_retry!(&state.pool, |conn| {
        unterschrift::create_lokal(
            conn,
            &unterschrift::NeuerSchluessel {
                org_id: admin.org_id,
                benutzer_id: admin.id,
                benutzer_name: &admin.anzeigename,
                credential_id: &credential_id,
                schluessel: &schluessel,
                rp_id,
                origin,
                bezeichnung: &bezeichnung,
            },
        )
        .await
    })?;
    let anzeige = unterschrift::load_anzeige(&state.pool, admin.org_id, admin.id, id).await?;
    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: AdminAktion::UnterschriftRegistriert,
            akteur: &admin,
            ziel: Ziel::Unterschrift(&format!("{} · {}", admin.anzeigename, bezeichnung)),
            angaben: Some(ZugangsAngaben {
                fingerabdruck: Some(anzeige.fingerabdruck.clone()),
                ..ZugangsAngaben::default()
            }),
            peer_ip,
        },
    )
    .await;
    Ok((StatusCode::CREATED, Json(anzeige)))
}

/// Der öffentliche Schlüssel eines ES256-Passkeys als unkomprimierter SEC1-Punkt (Base64url).
fn es256_punkt(passkey: &webauthn_rs::prelude::Passkey) -> Option<String> {
    let k = passkey.get_public_key();
    if k.type_ != COSEAlgorithm::ES256 {
        return None;
    }
    let COSEKeyType::EC_EC2(ec) = &k.key else {
        return None;
    };
    if ec.curve != ECDSACurve::SECP256R1 || ec.x.len() != 32 || ec.y.len() != 32 {
        return None;
    }
    let mut punkt = Vec::with_capacity(65);
    punkt.push(0x04);
    punkt.extend_from_slice(&ec.x);
    punkt.extend_from_slice(&ec.y);
    Some(b64(&punkt))
}

#[derive(Debug, Serialize, ToSchema)]
pub struct UnterschriftGegenzeichnenStart {
    pub zeremonie: String,
    /// Challenge für `navigator.credentials.get` (Base64url): SHA-256 der Erklärung.
    pub challenge: String,
    pub rp_id: String,
    /// Die eigenen gültigen Unterschriftsschlüssel (Base64url), für `allowCredentials`.
    pub credential_ids: Vec<String>,
    /// Die Erklärung im Wortlaut, zur Anzeige.
    pub erklaerung: String,
}

/// POST /api/admin/instance/signing-keys/{id}/countersign/start — bildet die Erklärung, mit der
/// der Admin einen wartenden Schlüssel seiner Org gegenzeichnet. Die Challenge entsteht hier, nie
/// im Browser.
pub async fn gegenzeichnen_start(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<Json<UnterschriftGegenzeichnenStart>, AppError> {
    let (rp_id, _) = crate::auth::unterschrift::rp().ok_or_else(passkeys_missing)?;
    let i = identitaet::load_or_create(&state.pool)
        .await
        .map_err(identitaet_error)?;
    let (ziel, eigene) = {
        let mut conn = state.pool.acquire().await?;
        (
            unterschrift::load(&mut conn, admin.org_id, id).await?,
            unterschrift::list_gueltige_eigene(&mut conn, admin.id).await?,
        )
    };
    if ziel.herkunft != "lokal"
        || ziel.zustand() != UnterschriftSchluesselZustand::WartetAufGegenzeichnung
    {
        return Err(AppError::Conflict(
            "Dieser Schlüssel wartet nicht auf eine Gegenzeichnung.".into(),
        ));
    }
    if eigene.is_empty() {
        return Err(AppError::Conflict(
            "Gegenzeichnen kann nur, wer selbst einen gültigen Unterschriftsschlüssel hat.".into(),
        ));
    }
    let schluessel_bytes =
        parse_b64(&ziel.schluessel).ok_or_else(|| AppError::Internal("Schlüssel".into()))?;
    let erklaerung = serde_json::to_string(&AufnahmeErklaerung {
        typ: TYP_AUFNAHME.into(),
        org: org_kennung(&i.kennung, admin.org_id),
        credential_id: ziel.credential_id.clone(),
        schluessel_hash: sha256_b64(&schluessel_bytes),
        fingerabdruck: ziel.fingerabdruck.clone(),
        inhaber: ziel.benutzer_name.clone(),
        zeitpunkt: crate::zeit::jetzt(),
        rp_id: ziel.rp_id.clone(),
        origin: ziel.origin.clone(),
        alg: ziel.alg.clone(),
    })
    .expect("serialisierbar");
    let challenge = pruefen::challenge(&erklaerung);
    let zeremonie = zeremonie::store(Zeremonie::Gegenzeichnung {
        benutzer_id: admin.id,
        ziel_id: id,
        erklaerung: erklaerung.clone(),
    })
    .map_err(zeremonie_full)?;
    Ok(Json(UnterschriftGegenzeichnenStart {
        zeremonie,
        challenge,
        rp_id: rp_id.to_string(),
        credential_ids: eigene.into_iter().map(|e| e.credential_id).collect(),
        erklaerung,
    }))
}

#[derive(Debug, Deserialize)]
pub struct GegenzeichnenAbschlussBody {
    pub zeremonie: String,
    pub assertion: UnterschriftAssertion,
}

/// POST /api/admin/instance/signing-keys/{id}/countersign/finish — prüft die Unterschrift
/// des Admins über die Erklärung mit einem seiner gültigen Schlüssel und macht den neuen gültig.
pub async fn gegenzeichnen_abschluss(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(id): PfadParam<i64>,
    JsonBody(body): JsonBody<GegenzeichnenAbschlussBody>,
) -> Result<Json<UnterschriftSchluesselAnzeige>, AppError> {
    let Some(Zeremonie::Gegenzeichnung {
        ziel_id,
        erklaerung,
        ..
    }) = zeremonie::take(&body.zeremonie, admin.id)
    else {
        return Err(AppError::Validation(
            "Gegenzeichnung abgelaufen oder unbekannt".into(),
        ));
    };
    if ziel_id != id {
        return Err(AppError::Validation(
            "Gegenzeichnung gehört zu einem anderen Schlüssel".into(),
        ));
    }
    let mut conn = state.pool.acquire().await?;
    let eigene = unterschrift::list_gueltige_eigene(&mut conn, admin.id).await?;
    drop(conn);
    let unterzeichner = eigene
        .iter()
        .find(|e| e.credential_id == body.assertion.credential_id)
        .ok_or_else(|| {
            AppError::UnprocessableEntity(
                "Unterschrieben mit einem Schlüssel, der kein gültiger eigener ist.".into(),
            )
        })?;
    pruefen::verify(
        &erklaerung,
        &body.assertion,
        &unterzeichner.pruef_schluessel(),
    )
    .map_err(|f| AppError::UnprocessableEntity(format!("Unterschrift ungültig: {f}")))?;
    let gegenzeichnung = Gegenzeichnung {
        erklaerung,
        assertion: body.assertion.clone(),
        unterzeichner_credential_id: unterzeichner.credential_id.clone(),
    };
    crate::write_retry!(&state.pool, |conn| {
        unterschrift::save_gegenzeichnung(conn, admin.org_id, id, &gegenzeichnung).await
    })?;
    let anzeige = unterschrift::load_anzeige(&state.pool, admin.org_id, admin.id, id).await?;
    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: AdminAktion::UnterschriftGegengezeichnet,
            akteur: &admin,
            ziel: Ziel::Unterschrift(&format!(
                "{} · {}",
                anzeige.benutzer_name, anzeige.bezeichnung
            )),
            angaben: Some(ZugangsAngaben {
                fingerabdruck: Some(anzeige.fingerabdruck.clone()),
                ..ZugangsAngaben::default()
            }),
            peer_ip,
        },
    )
    .await;
    Ok(Json(anzeige))
}

/// GET /api/admin/instance/last-keys — Konten der eigenen Org, deren Deaktivieren oder
/// Herabstufen die Kopplungen ohne gültigen Unterschriftsschlüssel zurückließe; die
/// Benutzerverwaltung warnt davor (LLH-1605, design.md D5).
pub async fn letzte_schluessel(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
) -> Result<Json<Vec<LetzterSchluesselHalter>>, AppError> {
    Ok(Json(
        unterschrift::list_letzte_halter(&state.pool, admin.org_id).await?,
    ))
}

/// Obergrenze der Eingabe beim Bestätigen (`src/AGENTS.md`, Eingabegrenzen): vier Zeichen,
/// großzügig mit Trennzeichen und Leerraum.
const FINGERABDRUCK_ENDE_MAX: usize = 16;

#[derive(Debug, Deserialize)]
pub struct BestaetigenBody {
    /// Die letzten vier Zeichen des Fingerabdrucks, wie der Inhaber sie nennt.
    pub fingerabdruck_ende: String,
}

/// POST /api/admin/instance/signing-keys/{id}/confirm — bestätigt einen vom Gegenüber
/// nachgelieferten, wartenden Schlüssel (LLH-1605, design.md D3). Verlangt die letzten vier
/// Zeichen des Fingerabdrucks (422, wenn sie nicht passen); ein eigener Unterschriftsschlüssel ist
/// nicht nötig.
pub async fn unterschrift_bestaetigen(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(id): PfadParam<i64>,
    JsonBody(body): JsonBody<BestaetigenBody>,
) -> Result<Json<UnterschriftSchluesselAnzeige>, AppError> {
    let eingabe = crate::routes::support::pflicht_max(
        &body.fingerabdruck_ende,
        "fingerabdruck_ende",
        FINGERABDRUCK_ENDE_MAX,
    )?;
    decide_unterschrift(&state, &admin, peer_ip, id, Some(&eingabe)).await
}

/// POST /api/admin/instance/signing-keys/{id}/reject — weist einen vom Gegenüber
/// nachgelieferten, wartenden Schlüssel zurück; er wird nie gültig.
pub async fn unterschrift_zurueckweisen(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(id): PfadParam<i64>,
) -> Result<Json<UnterschriftSchluesselAnzeige>, AppError> {
    decide_unterschrift(&state, &admin, peer_ip, id, None).await
}

/// Bestätigt (`eingabe` gesetzt) oder weist zurück (`None`).
async fn decide_unterschrift(
    state: &AppState,
    admin: &crate::auth::Benutzer,
    peer_ip: Option<std::net::IpAddr>,
    id: i64,
    eingabe: Option<&str>,
) -> Result<Json<UnterschriftSchluesselAnzeige>, AppError> {
    let jetzt = crate::zeit::jetzt();
    // Die Zuordnung für die Admin-Spur kommt aus derselben Transaktion: scheitert das Lesen,
    // bleibt auch die Entscheidung aus, statt ohne Spureintrag zu gelten.
    let (zeile, gegenstelle) = crate::write_retry!(&state.pool, |conn| {
        let zeile = unterschrift::load(conn, admin.org_id, id).await?;
        if zeile.zustand() != UnterschriftSchluesselZustand::WartetAufBestaetigung {
            return Err(AppError::UnprocessableEntity(
                "Der Schlüssel wartet nicht auf eine Bestätigung.".into(),
            ));
        }
        let wirkung = match eingabe {
            Some(e) => {
                if !unterschrift::is_fingerabdruck_ende(&zeile.fingerabdruck, e) {
                    return Err(AppError::UnprocessableEntity(
                        "Die Zeichen passen nicht zum Fingerabdruck. Bitte die letzten vier \
                         Zeichen beim Inhaber erfragen."
                            .into(),
                    ));
                }
                unterschrift::confirm(conn, admin.org_id, id, admin.id, &jetzt).await?
            }
            None => unterschrift::reject(conn, admin.org_id, id, admin.id, &jetzt).await?,
        };
        if !wirkung {
            return Err(AppError::UnprocessableEntity(
                "Der Schlüssel wartet nicht auf eine Bestätigung.".into(),
            ));
        }
        let gegenstelle = match zeile.kopplung_org_id {
            Some(ko) => repo::load_zuordnung_gegenstelle(conn, ko).await?,
            None => None,
        };
        Ok((zeile, gegenstelle))
    })?;
    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: if eingabe.is_some() {
                AdminAktion::UnterschriftBestaetigt
            } else {
                AdminAktion::UnterschriftZurueckgewiesen
            },
            akteur: admin,
            ziel: Ziel::Unterschrift(&format!("{} · {}", zeile.benutzer_name, zeile.bezeichnung)),
            angaben: Some(ZugangsAngaben {
                fingerabdruck: Some(zeile.fingerabdruck.clone()),
                instanz_kennung: gegenstelle.as_ref().map(|(k, _)| k.clone()),
                fremde_org: gegenstelle.map(|(_, o)| o),
                ..ZugangsAngaben::default()
            }),
            peer_ip,
        },
    )
    .await;
    Ok(Json(
        unterschrift::load_anzeige(&state.pool, admin.org_id, admin.id, id).await?,
    ))
}

/// POST /api/admin/instance/signing-keys/{id}/revoke — widerruft einen lokalen
/// Unterschriftsschlüssel der Org. Der letzte gültige einer Org, die ihre Schlüssel an eine
/// gekoppelte Instanz verteilt, bleibt (409). Idempotent.
pub async fn unterschrift_widerrufen(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(id): PfadParam<i64>,
) -> Result<Json<UnterschriftSchluesselAnzeige>, AppError> {
    let jetzt = crate::zeit::jetzt();
    let (wirkung, zeile) = crate::write_retry!(&state.pool, |conn| {
        let zeile = unterschrift::load(conn, admin.org_id, id).await?;
        if zeile.herkunft != "lokal" {
            return Err(AppError::UnprocessableEntity(
                "Schlüssel einer gekoppelten Instanz widerruft diese selbst.".into(),
            ));
        }
        // Nur ein gültiger Schlüssel kann der letzte gültige sein; ein wartender (etwa nach dem
        // Deaktivieren des letzten Halters, LLH-1605) bliebe sonst unwiderrufbar hängen.
        if zeile.zustand() == UnterschriftSchluesselZustand::Gueltig
            && unterschrift::is_letzter_bei_kopplung(conn, admin.org_id, id).await?
        {
            return Err(AppError::Conflict(
                "Das ist der letzte gültige Unterschriftsschlüssel der Organisation, und eine \
                 gekoppelte Instanz verlässt sich auf ihn. Erst einen weiteren registrieren und \
                 gegenzeichnen oder die Kopplungen widerrufen."
                    .into(),
            ));
        }
        let w = unterschrift::widerrufen(conn, admin.org_id, id, &jetzt).await?;
        Ok((w, zeile))
    })?;
    if wirkung {
        admin_audit::schreibe(
            &state.pool,
            AdminEintrag {
                aktion: AdminAktion::UnterschriftWiderrufen,
                akteur: &admin,
                ziel: Ziel::Unterschrift(&format!(
                    "{} · {}",
                    zeile.benutzer_name, zeile.bezeichnung
                )),
                angaben: Some(ZugangsAngaben {
                    fingerabdruck: Some(zeile.fingerabdruck.clone()),
                    ..ZugangsAngaben::default()
                }),
                peer_ip,
            },
        )
        .await;
    }
    Ok(Json(
        unterschrift::load_anzeige(&state.pool, admin.org_id, admin.id, id).await?,
    ))
}

/// Welche Unterschriftsschlüssel der Grundstock einer Kopplung der Art `art` trägt: über eine
/// Direktkopplung auch die übernommenen, außer denen der Zuordnung `ko` (LLH-1678, design.md D6).
fn weiter_fuer(art: InstanzKopplungArt, ko: i64) -> unterschrift::Weiter {
    match art {
        InstanzKopplungArt::VorOrt => unterschrift::Weiter::AusserZuordnung(ko),
        InstanzKopplungArt::Standard => unterschrift::Weiter::NurLokal,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// LLH-2233: Die einlösende Seite koppelt nur, wenn die signierte Antwort genau die benutzte
    /// Adresse nennt, in jeder Schreibweise derselben Adresse.
    #[test]
    fn adresse_der_antwort() {
        let benutzt = "https://hub.example.org";
        assert_eq!(
            check_adresse_antwort(Some("https://hub.example.org"), benutzt),
            Ok(())
        );
        assert_eq!(
            check_adresse_antwort(Some("https://HUB.example.org:443/"), benutzt),
            Ok(())
        );
        assert_eq!(
            check_adresse_antwort(Some("https://mitte.example"), benutzt),
            Err(AdresseError::Abweichend("https://mitte.example".into()))
        );
        assert_eq!(
            check_adresse_antwort(None, benutzt),
            Err(AdresseError::Fehlt)
        );
    }
}
