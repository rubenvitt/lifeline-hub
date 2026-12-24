use crate::app::AppState;
use crate::auth::admin_audit::{self, AdminAktion, AdminEintrag, Ziel, ZugangsAngaben};
use crate::auth::session::{self, AdminUser};
use crate::auth::{
    BenutzerAnzeige, OrgRolle, SystemRolle, ANZEIGENAME_MAX, ORG_ROLLE_KEINE,
    PASSWORT_HASH_SSO_ONLY, ROLLE_ADMIN, ROLLE_KEINER,
};
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PeerIp;
use crate::extract::PfadParam;
use crate::routes::support::{parse_enum, pflicht, pflicht_max};
use axum::extract::State;
use axum::http::{header, StatusCode};
use axum::Json;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// Mindestlänge für Passwörter in Zeichen (AUTH-08: nicht in Bytes). Gilt beim Anlegen durch den
/// Admin und beim Self-Service-Wechsel (LFH-471) — beide prüfen über [`pruefe_passwort_laenge`].
const PASSWORT_MIN_LEN: usize = 8;

/// Höchstlänge für neue Passwörter in Zeichen (LFH-921). Der Login nimmt höchstens 4 KiB Body an
/// (`AUTH_START_BODY_MAX` in `src/app.rs`); ein längeres Passwort ließe sich setzen, aber nie
/// wieder eingeben. 128 Zeichen passen auch JSON-escaped (bis 12 Byte je Zeichen) neben einen
/// ebenso langen Namen in die Grenze.
const PASSWORT_MAX_LEN: usize = 128;

/// 400, wenn ein neues Passwort kürzer als [`PASSWORT_MIN_LEN`] oder länger als
/// [`PASSWORT_MAX_LEN`] Zeichen ist. Eine Stelle für die Grenzen und ihre Meldungen, damit
/// Anlegen und Wechsel nicht auseinanderlaufen. Selbst gewählte Passwörter (Wechsel, Festlegen)
/// gehen zusätzlich durch `auth::passwort_pruefung` (LLH-2284), das diese Prüfung einschließt.
pub(crate) fn pruefe_passwort_laenge(passwort: &str) -> Result<(), AppError> {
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

#[derive(Debug, Deserialize)]
pub struct NeuerBenutzer {
    pub anzeigename: String,
    pub benutzername: String,
    pub passwort: String,
    /// 'admin' oder 'keiner'; fehlt das Feld, gilt 'keiner'.
    pub system_rolle: Option<String>,
    /// 'fuehrungskraft' oder 'keine'; fehlt das Feld, gilt 'keine'.
    pub org_rolle: Option<String>,
}

/// Partielle Änderung eines bestehenden Benutzers (PATCH, LFH-286). `None` = Feld nicht
/// ändern. `benutzername` (Login-Identität) und Passwort sind hier bewusst nicht änderbar; das
/// Passwort wechselt sein Inhaber selbst, mit dem alten (`POST /api/auth/password`, LFH-471), oder
/// die Administration vergibt ein Einmalpasswort (`POST /api/users/{id}/one-time-password`,
/// LFH-1121).
#[derive(Debug, Deserialize)]
pub struct PatchBenutzer {
    pub anzeigename: Option<String>,
    /// 'admin' oder 'keiner'.
    pub system_rolle: Option<String>,
    /// 'fuehrungskraft' oder 'keine'.
    pub org_rolle: Option<String>,
    /// false = deaktivieren (Sessions werden gelöscht), true = reaktivieren.
    pub aktiv: Option<bool>,
    /// Vormerkung für die neue Oberfläche in Übungen; gilt nur auf dieser Instanz.
    pub neue_oberflaeche: Option<bool>,
}

impl PatchBenutzer {
    /// Ob der PATCH etwas ändert, das zum Konto selbst gehört (Name, Rollen, Aktivität) und damit
    /// bei einem Konto vom Hub gesperrt ist. Der Schalter für die neue Oberfläche gehört nicht dazu.
    fn changes_account(&self) -> bool {
        self.anzeigename.is_some()
            || self.system_rolle.is_some()
            || self.org_rolle.is_some()
            || self.aktiv.is_some()
    }
}

/// Validiert einen System-Rollen-Wert (400 bei ungültig). Geteilt von `anlegen`/`bearbeiten`,
/// damit die erlaubte Rollenmenge nur an einer Stelle definiert ist.
fn pruefe_system_rolle(wert: &str) -> Result<(), AppError> {
    parse_enum(
        SystemRolle::parse,
        wert,
        "system_rolle muss 'admin' oder 'keiner' sein",
    )?;
    Ok(())
}

/// Grund der 403, wenn die Verwaltung einer Org an einer Mehr-Org-Instanz jemanden zum System-Admin
/// machen will (LLH-2223).
pub(crate) const ADMIN_VERGABE_MEHRERE_ORGS: &str = "Diese Instanz trägt mehrere Organisationen. \
     Die Rolle System-Admin gilt für alle; die Verwaltung einer Organisation vergibt sie hier nicht.";

/// Verweigert mit 403, dass ein Konto über die Verwaltung einer Org System-Admin wird, sobald die
/// Instanz mehrere Orgs trägt (LLH-2223, ADR-0134). Die Rolle gilt für die ganze Instanz, die
/// Verwaltung ist auf eine Org geschnitten: Der Admin von Org A machte sonst ein Konto seiner Org
/// zum Admin aller. `wird_admin` heißt: Das Konto ist danach System-Admin und war es vorher nicht.
/// Herabstufen, Deaktivieren und Reaktivieren nehmen nichts hinzu und bleiben erlaubt.
async fn verweigere_admin_vergabe(
    pool: &sqlx::SqlitePool,
    wird_admin: bool,
) -> Result<(), AppError> {
    if wird_admin && crate::org::has_mehrere_orgs(pool).await? {
        return Err(AppError::ForbiddenMit(ADMIN_VERGABE_MEHRERE_ORGS.into()));
    }
    Ok(())
}

/// Validiert einen Org-Rollen-Wert (400 bei ungültig). Geteilt von `anlegen`/`bearbeiten`.
fn pruefe_org_rolle(wert: &str) -> Result<(), AppError> {
    parse_enum(
        OrgRolle::parse,
        wert,
        "org_rolle muss 'fuehrungskraft' oder 'keine' sein",
    )?;
    Ok(())
}

/// Spaltenliste für `query_as::<_, BenutzerAnzeige>`. `passwort_gesetzt` leitet sich aus dem Hash ab
/// (LFH-828): Das `?` bindet [`PASSWORT_HASH_SSO_ONLY`], damit der Sentinel nicht als zweites
/// Literal neben der Konstante steht. Es steht vor jedem `?` der `WHERE`-Klausel, also wird der
/// Sentinel zuerst gebunden.
const ANZEIGE_SPALTEN: &str = "SELECT id, org_id, anzeigename, benutzername, system_rolle, \
     org_rolle, aktiv, erstellt_at, neue_oberflaeche, totp_aktiviert, passwort_hash <> ? AS passwort_gesetzt, \
     (SELECT COUNT(*) FROM webauthn_credential w WHERE w.benutzer_id = b.id) AS passkey_anzahl, \
     EXISTS (SELECT 1 FROM demo_herkunft dh \
             WHERE dh.tabelle = 'konto' AND dh.datensatz_id = b.id) AS ist_demo \
     FROM benutzer b";

/// Schreibt den Schalter „Neue Oberfläche in Übungen“. Ohne Eintrag in der Admin-Spur: er ändert
/// weder Zugang noch Rechte.
async fn update_neue_oberflaeche(
    executor: impl sqlx::SqliteExecutor<'_>,
    id: i64,
    neue_oberflaeche: bool,
) -> Result<(), AppError> {
    sqlx::query("UPDATE benutzer SET neue_oberflaeche = ? WHERE id = ?")
        .bind(neue_oberflaeche)
        .bind(id)
        .execute(executor)
        .await?;
    Ok(())
}

/// Lädt die öffentliche Darstellung eines Benutzers nach einer Änderung durch den Admin.
async fn anzeige_laden(pool: &sqlx::SqlitePool, id: i64) -> Result<BenutzerAnzeige, AppError> {
    let sql = format!("{ANZEIGE_SPALTEN} WHERE id = ?");
    Ok(
        sqlx::query_as::<_, BenutzerAnzeige>(sqlx::AssertSqlSafe(sql))
            .bind(PASSWORT_HASH_SSO_ONLY)
            .bind(id)
            .fetch_one(pool)
            .await?,
    )
}

/// GET /api/users — Liste der Benutzer der eigenen Organisation (ohne Passwort-Hashes,
/// LFH-1123). Admin-only. Enthält den MFA-Status (`totp_aktiviert`, LFH-43 Increment 5 Task 6)
/// und `passwort_gesetzt` (LFH-828).
pub async fn liste(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
) -> Result<Json<Vec<BenutzerAnzeige>>, AppError> {
    // Gerätekonten (LFH-892) sind keine Personen: sie erscheinen nicht in der Verwaltung.
    let sql = format!(
        "{ANZEIGE_SPALTEN} WHERE org_id = ? AND {} AND {} ORDER BY id",
        crate::geraet::repo::OHNE_GERAETEKONTEN,
        crate::instanz::spiegel::OHNE_STELLVERTRETER
    );
    let benutzer = sqlx::query_as::<_, BenutzerAnzeige>(sqlx::AssertSqlSafe(sql))
        .bind(PASSWORT_HASH_SSO_ONLY)
        .bind(admin.org_id)
        .fetch_all(&state.pool)
        .await?;
    Ok(Json(benutzer))
}

/// POST /api/users — neuen Benutzer anlegen. Admin-only. Steht in der Admin-Spur (LFH-1005).
///
/// Das Konto steht danach unter Änderungszwang (LFH-1121): Das Passwort aus der Anlage gilt wie
/// ein Einmalpasswort, der erste Passwort-Login führt in den Schritt „Neues Passwort festlegen“.
/// Trägt die Instanz mehrere Orgs, ist `system_rolle: "admin"` 403 (LLH-2223).
pub async fn anlegen(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    JsonBody(req): JsonBody<NeuerBenutzer>,
) -> Result<(StatusCode, Json<BenutzerAnzeige>), AppError> {
    pflicht(&req.benutzername, "Benutzername")?;
    // Dieselbe Vorverarbeitung wie der Login (LFH-921, LFH-981): getrimmt, höchstens 128 Zeichen.
    let benutzername = crate::auth::benutzername::normalisiere(&req.benutzername)?;
    let anzeigename = pflicht_max(&req.anzeigename, "Anzeigename", ANZEIGENAME_MAX)?;
    pruefe_passwort_laenge(&req.passwort)?;
    let rolle = req.system_rolle.as_deref().unwrap_or(ROLLE_KEINER);
    pruefe_system_rolle(rolle)?;

    let org_rolle = req.org_rolle.as_deref().unwrap_or(ORG_ROLLE_KEINE);
    pruefe_org_rolle(org_rolle)?;
    verweigere_admin_vergabe(&state.pool, rolle == ROLLE_ADMIN).await?;

    // Unter dem KDF-Gate und auf dem Blocking-Pool, nicht auf dem Worker (LFH-921).
    let hash = crate::auth::provider::password::hash_gedrosselt(&req.passwort).await?;
    // Der neue Benutzer gehört zur Organisation DES ANLEGENDEN ADMINS (F05/LFH-232).
    // Vorher stand hier `ORDER BY id LIMIT 1` — mit einer zweiten Organisation wäre jedes
    // angelegte Konto still in Org 1 gelandet, und für Org 2 hätte sich überhaupt kein
    // Benutzer anlegen lassen. Ein org-fremdes Konto ist genau der Nicht-Admin, der
    // anschließend fremde Stammdaten liest.
    let org_id = admin.org_id;

    // Auch der Index ohne Groß-/Kleinschreibung (Migration 0151) meldet sich dort: `Admin` neben
    // `admin` ist vergeben (`Conflict`). Geteilt mit den Übungskonten (LLH-2316).
    let system_rolle = SystemRolle::parse(rolle)
        .ok_or_else(|| AppError::Internal(format!("Systemrolle {rolle} ungeprüft")))?;
    let org_rolle_wert = OrgRolle::parse(org_rolle)
        .ok_or_else(|| AppError::Internal(format!("Org-Rolle {org_rolle} ungeprüft")))?;
    let id = {
        let mut conn = state.pool.acquire().await?;
        crate::auth::konto::anlegen_tx(
            &mut conn,
            &crate::auth::konto::NeuesKonto {
                org_id,
                anzeigename: &anzeigename,
                benutzername,
                passwort_hash: &hash,
                system_rolle,
                org_rolle: org_rolle_wert,
            },
        )
        .await?
    };

    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: AdminAktion::BenutzerAngelegt,
            akteur: &admin,
            ziel: Ziel::Benutzer { id, benutzername },
            angaben: Some(ZugangsAngaben {
                system_rolle: SystemRolle::parse(rolle),
                org_rolle: OrgRolle::parse(org_rolle),
                ..ZugangsAngaben::default()
            }),
            peer_ip,
        },
    )
    .await;

    let angelegt = anzeige_laden(&state.pool, id).await?;

    Ok((StatusCode::CREATED, Json(angelegt)))
}

/// Das Zielkonto einer Admin-Route unter `/api/users/{id}…`: eine Person der Organisation des
/// Admins (LFH-1123). Ein Konto einer fremden Organisation ist 404 wie ein unbekanntes, sonst
/// sähe und änderte der Admin einer Org die Konten aller anderen. Ein Gerätekonto (LFH-892)
/// verwaltet die Einsatzleitung über seine Kopplung, nicht der Admin: auch 404. Ebenso ein
/// Stellvertreter eines Spiegels oder ein Platzhalter eines eingespielten Archivs
/// (`spiegel::OHNE_STELLVERTRETER`): sie sind keine Personen dieser Instanz. Geteilt mit den
/// Sitzungsrouten (`routes::sitzung`, LFH-1092).
pub(crate) async fn ziel_laden(
    pool: &sqlx::SqlitePool,
    admin: &crate::auth::Benutzer,
    id: i64,
) -> Result<crate::auth::Benutzer, AppError> {
    let ziel = sqlx::query_as::<_, crate::auth::Benutzer>(
        sqlx::AssertSqlSafe(format!(
            "SELECT id, org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle, aktiv, erstellt_at, neue_oberflaeche \
             FROM benutzer b WHERE id = ? AND org_id = ? AND {}",
            crate::instanz::spiegel::OHNE_STELLVERTRETER
        )),
    )
    .bind(id)
    .bind(admin.org_id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)?;
    if crate::geraet::repo::ist_geraetekonto(pool, id).await? {
        return Err(AppError::NotFound);
    }
    Ok(ziel)
}

/// Verweigert eine Änderung, die den **letzten aktiven Admin** aus der Menge der aktiven
/// Admins entfernen würde — sei es durch Deaktivieren oder durch Entzug der Admin-Rolle.
/// `bleibt_aktiver_admin` beschreibt den Zielzustand NACH der Änderung. Nur brisant, wenn
/// `ziel` aktuell ein aktiver Admin ist; gezählt wird in der Org des Ziels (LFH-1123). Geteilt
/// von `deaktivieren` und `bearbeiten` (LFH-286) — eine Quelle der Wahrheit für den
/// Aussperr-Schutz.
///
/// LIMITIERUNG (LFH-287, gehört in die SSO-Admin-Härtung LFH-277): gezählt wird nach ROLLE
/// (`system_rolle=admin AND aktiv=1`), NICHT nach tatsächlich authentifizierbarem Login-Weg.
/// Ein SSO-only-Admin (Sentinel-Hash `PASSWORT_HASH_SSO_ONLY`, kein lokales Passwort) zählt
/// hier voll mit. Seit LFH-286 kann ein OIDC-Nutzer zum Admin befördert werden — bliebe nach
/// einem Downgrade nur noch ein SSO-only-Admin übrig UND ist der IdP unerreichbar bzw. der
/// `oidc`-Provider deaktiviert, käme niemand mehr in den Admin-Bereich (kein Fremd-Passwort-
/// Reset). Der belastbare Fix (Zählung nur lokal-/passkey-authentifizierbarer Admins +
/// Admin-Linking) gehört zusammen in die SSO-Härtung, nicht in LFH-286.
///
/// LIMITIERUNG (TOCTOU, ebenfalls LFH-287): der `COUNT` läuft VOR der Schreib-Transaktion des
/// Aufrufers. Zwei nebenläufige Downgrade-/Deaktivier-Requests auf verschiedene Admins sehen
/// beide `count > 1` und committen beide → im Extremfall null aktive Admins. Bestehendes
/// Verhalten (schon in `deaktivieren` so), durch die Wiederverwendung in `bearbeiten` aber auf
/// eine zweite Route ausgeweitet. Der atomare Fix (bedingtes `UPDATE ... WHERE EXISTS(anderer
/// aktiver Admin)` bzw. `BEGIN IMMEDIATE`) gehört in dieselbe Guard-Überarbeitung (LFH-287).
async fn verweigere_admin_lockout(
    pool: &sqlx::SqlitePool,
    ziel: &crate::auth::Benutzer,
    bleibt_aktiver_admin: bool,
) -> Result<(), AppError> {
    if !(ziel.ist_admin() && ziel.aktiv) || bleibt_aktiver_admin {
        return Ok(());
    }
    // Gezählt wird in der Org des Ziels (LFH-1123): ein Admin einer fremden Org kann sie nicht
    // verwalten und hält sie deshalb nicht offen. An einer Mehr-Org-Instanz wächst ein verlorener
    // Admin über die Verwaltung nicht nach (LLH-2223); der Schutz bleibt deshalb je Org.
    let aktive_admins: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM benutzer WHERE system_rolle = ? AND aktiv = 1 AND org_id = ?",
    )
    .bind(ROLLE_ADMIN)
    .bind(ziel.org_id)
    .fetch_one(pool)
    .await?;
    if aktive_admins <= 1 {
        return Err(AppError::Conflict(
            "Der letzte aktive Admin kann nicht deaktiviert oder herabgestuft werden".into(),
        ));
    }
    Ok(())
}

/// Optionaler Body des Deaktivierens (LLH-2198). Ohne Body gilt `confirmed: false`.
#[derive(Debug, Default, Deserialize)]
pub struct DeactivateBody {
    /// Die Rückfrage „letzte Person mit Zugriff verwalten“ (vormals „letzte aktive
    /// Einsatzleitung“) ist bestätigt.
    #[serde(default)]
    pub confirmed: bool,
}

/// Verweigert das Deaktivieren eines Kontos, das in laufenden Einsätzen als letzte aktive Person
/// den Zugriff verwaltet (LLH-2198, seit LLH-2282 nach `incident:members`), mit 409 und der Liste
/// dieser Einsätze. Läuft in der
/// Schreibtransaktion des Deaktivierens. Geteilt von `deaktivieren` (mit Bestätigung) und
/// `bearbeiten` (ohne: bestätigt wird nur über `/deactivate`). Bestätigt liefert es die Einsätze
/// für die Admin-Spur (LLH-2247).
async fn verweigere_leitung_lockout(
    conn: &mut sqlx::SqliteConnection,
    ziel_id: i64,
    bestaetigt: bool,
) -> Result<Vec<crate::error::BetroffenerEinsatz>, AppError> {
    let einsaetze =
        crate::einsatz::repo::einsaetze_mit_letzter_verwaltung_tx(conn, ziel_id).await?;
    if bestaetigt || einsaetze.is_empty() {
        Ok(einsaetze)
    } else {
        Err(AppError::LetzteEinsatzleitung(einsaetze))
    }
}

/// POST /api/users/{id}/deactivate — Benutzer deaktivieren + Sessions löschen.
/// Verweigert die Deaktivierung des letzten aktiven Admins. Ist das Konto die letzte aktive
/// Einsatzleitung laufender Einsätze, 409 mit diesen Einsätzen, bis `confirmed: true` kommt
/// (LLH-2198). Admin-only. Steht in der Admin-Spur (LFH-1005).
pub async fn deaktivieren(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(id): PfadParam<i64>,
    body: Option<JsonBody<DeactivateBody>>,
) -> Result<Json<BenutzerAnzeige>, AppError> {
    let bestaetigt = body.is_some_and(|JsonBody(b)| b.confirmed);
    let ziel = ziel_laden(&state.pool, &admin, id).await?;

    // Letzten aktiven Admin schützen: Deaktivieren setzt aktiv=0, der Nutzer bliebe also
    // kein aktiver Admin (geteilter Guard mit `bearbeiten`, LFH-286).
    verweigere_admin_lockout(&state.pool, &ziel, false).await?;

    // `BEGIN IMMEDIATE`: die Prüfung der Einsatzleitung sieht denselben Stand, den das UPDATE
    // schreibt (LLH-2198).
    let mut tx = state.pool.begin_with("BEGIN IMMEDIATE").await?;
    let ohne_leitung = verweigere_leitung_lockout(&mut tx, id, bestaetigt).await?;
    // Sitzungen und iOS-Anmeldungen (LLH-2040) und Unterschriftsschlüssel (LLH-1490, Spec
    // `org-admin-unterschrift`) gehen mit dem Konto; geteilt mit dem Demo-Entfernen (LLH-2316).
    let crate::auth::konto::KontoDeaktiviert {
        sitzungen: beendet,
        widerrufene_schluessel: schluessel,
    } = crate::auth::konto::deaktivieren_tx(&mut tx, id, &crate::zeit::jetzt()).await?;
    tx.commit().await?;
    state.live.melde_sitzung_ende(beendet);
    write_schluessel_widerruf_spur(&state.pool, &admin, &ziel.anzeigename, &schluessel, peer_ip)
        .await;

    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: AdminAktion::BenutzerDeaktiviert,
            akteur: &admin,
            ziel: Ziel::Benutzer {
                id,
                benutzername: &ziel.benutzername,
            },
            // Die Einsätze, die dabei ihre letzte aktive Einsatzleitung verloren (LLH-2247).
            angaben: (!ohne_leitung.is_empty()).then(|| ZugangsAngaben {
                einsaetze: Some(ohne_leitung),
                ..Default::default()
            }),
            peer_ip,
        },
    )
    .await;

    let aktualisiert = anzeige_laden(&state.pool, id).await?;

    Ok(Json(aktualisiert))
}

/// Je widerrufenem Unterschriftsschlüssel ein Eintrag der Admin-Spur (LLH-1490).
pub(crate) async fn write_schluessel_widerruf_spur(
    pool: &sqlx::SqlitePool,
    admin: &crate::auth::Benutzer,
    inhaber: &str,
    fingerabdruecke: &[String],
    peer_ip: Option<std::net::IpAddr>,
) {
    for fp in fingerabdruecke {
        admin_audit::schreibe(
            pool,
            AdminEintrag {
                aktion: AdminAktion::UnterschriftWiderrufen,
                akteur: admin,
                ziel: Ziel::Unterschrift(inhaber),
                angaben: Some(ZugangsAngaben {
                    fingerabdruck: Some(fp.clone()),
                    ..ZugangsAngaben::default()
                }),
                peer_ip,
            },
        )
        .await;
    }
}

/// PATCH /api/users/{id} — bestehenden Benutzer bearbeiten (LFH-286). Admin-only.
/// Partielle Semantik: nur mitgeschickte Felder ändern sich (`None` = unverändert).
/// `benutzername` (Login-Identität) und Passwort sind bewusst NICHT änderbar. Rollen werden
/// wie in `anlegen` validiert (400 bei ungültig). Der letzte aktive Admin ist gegen
/// Downgrade/Deaktivierung geschützt (409, geteilter Guard). Trägt die Instanz mehrere Orgs, macht
/// er niemanden neu zum System-Admin (403, LLH-2223). Beim Deaktivieren (`aktiv=false`)
/// werden die Sessions des Nutzers gelöscht (analog `deaktivieren`); Rollen-/Aktiv-Änderungen
/// wirken für laufende Sessions ohnehin sofort, da der Session-Extractor Rolle+`aktiv` pro
/// Request frisch aus der DB liest.
///
/// **Admin-Spur (LFH-1005):** ändert der PATCH eine Rolle oder den Aktiv-Zustand, entsteht je
/// Aktion ein Eintrag wie bei den eigenen Routen; sonst wäre die Bearbeitung ein Weg an der Spur
/// vorbei. Eine reine Anzeigenamen-Änderung schreibt nichts.
pub async fn bearbeiten(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(id): PfadParam<i64>,
    JsonBody(req): JsonBody<PatchBenutzer>,
) -> Result<Json<BenutzerAnzeige>, AppError> {
    let ziel = ziel_laden(&state.pool, &admin, id).await?;

    // Nur der Schalter: eigener Weg, denn das UPDATE unten nennt Name und Rollen und läuft bei
    // einem Konto vom Hub in den Schreibschutz (Trigger `benutzer_schutz_u`), auch ohne Änderung.
    if let (false, Some(neue_oberflaeche)) = (req.changes_account(), req.neue_oberflaeche) {
        update_neue_oberflaeche(&state.pool, id, neue_oberflaeche).await?;
        return Ok(Json(anzeige_laden(&state.pool, id).await?));
    }

    // Zielwerte auflösen: mitgeschickt → validieren; sonst Bestandswert (partielle PATCH-Semantik).
    let anzeigename = match &req.anzeigename {
        // Auch unverändert mitgeschickt geprüft (LLH-1702, design.md D2 der Change
        // `a13nxa2k-notuebernahme-erklaerung-begrenzen`): ein Bestandsname über der Grenze ist
        // 400, bis ihn jemand beim Bearbeiten kürzt. Der Server kürzt hier nichts.
        Some(n) => pflicht_max(n, "Anzeigename", ANZEIGENAME_MAX)?,
        None => ziel.anzeigename.clone(),
    };

    let system_rolle = match &req.system_rolle {
        Some(r) => {
            pruefe_system_rolle(r)?;
            r.clone()
        }
        None => ziel.system_rolle.as_str().to_string(),
    };

    let org_rolle = match &req.org_rolle {
        Some(r) => {
            pruefe_org_rolle(r)?;
            r.clone()
        }
        None => ziel.org_rolle.as_str().to_string(),
    };

    let aktiv = req.aktiv.unwrap_or(ziel.aktiv);

    // Nur die Erhöhung zählt: ein unverändert mitgeschicktes `admin` (der Dialog schickt die Rolle
    // immer mit) ändert nichts (LLH-2223).
    verweigere_admin_vergabe(
        &state.pool,
        system_rolle == ROLLE_ADMIN && !ziel.ist_admin(),
    )
    .await?;

    // Aussperr-Schutz: bliebe der Nutzer nach der Änderung ein aktiver Admin?
    let bleibt_aktiver_admin = system_rolle == ROLLE_ADMIN && aktiv;
    verweigere_admin_lockout(&state.pool, &ziel, bleibt_aktiver_admin).await?;

    let mut tx = state.pool.begin_with("BEGIN IMMEDIATE").await?;
    // Deaktivieren über den PATCH prüft dieselbe Einsatzleitung, ohne Bestätigung (LLH-2198).
    if ziel.aktiv && !aktiv {
        verweigere_leitung_lockout(&mut tx, id, false).await?;
    }
    // Ändert die Verwaltung die System-Rolle, entscheidet wieder der Hub über sie (ADR-0140).
    sqlx::query(
        "UPDATE benutzer SET anzeigename = ?, system_rolle = ?, org_rolle = ?, aktiv = ?, \
         system_rolle_am_server = CASE WHEN ? THEN 0 ELSE system_rolle_am_server END WHERE id = ?",
    )
    .bind(&anzeigename)
    .bind(&system_rolle)
    .bind(&org_rolle)
    .bind(aktiv)
    .bind(system_rolle != ziel.system_rolle.as_str())
    .bind(id)
    .execute(&mut *tx)
    .await?;
    if let Some(neue_oberflaeche) = req.neue_oberflaeche {
        update_neue_oberflaeche(&mut *tx, id, neue_oberflaeche).await?;
    }
    // Beim Deaktivieren Sitzungen und iOS-Anmeldungen des Nutzers beenden (wie `deaktivieren`).
    let beendet = if aktiv {
        Vec::new()
    } else {
        session::konto_deaktiviert(&mut tx, id).await?
    };
    // Wer kein aktiver Admin mehr ist, verliert seine Unterschriftsschlüssel im selben Commit
    // (LLH-1490, Spec `org-admin-unterschrift`).
    let schluessel = if bleibt_aktiver_admin {
        Vec::new()
    } else {
        crate::auth::unterschrift::repo::alle_des_benutzers_widerrufen(
            &mut tx,
            id,
            &crate::zeit::jetzt(),
        )
        .await?
    };
    tx.commit().await?;
    state.live.melde_sitzung_ende(beendet);
    write_schluessel_widerruf_spur(&state.pool, &admin, &anzeigename, &schluessel, peer_ip).await;

    // Je geänderter Rolle alt → neu (LFH-1152: strukturiert, die Verwaltung beschriftet).
    let mut rollen = ZugangsAngaben::default();
    if system_rolle != ziel.system_rolle.as_str() {
        rollen.system_rolle_vorher = Some(ziel.system_rolle);
        rollen.system_rolle = SystemRolle::parse(&system_rolle);
    }
    if org_rolle != ziel.org_rolle.as_str() {
        rollen.org_rolle_vorher = Some(ziel.org_rolle);
        rollen.org_rolle = OrgRolle::parse(&org_rolle);
    }
    let aktiv_aktion = match (ziel.aktiv, aktiv) {
        (true, false) => Some(AdminAktion::BenutzerDeaktiviert),
        (false, true) => Some(AdminAktion::BenutzerReaktiviert),
        _ => None,
    };
    let rollen_aktion = (rollen != ZugangsAngaben::default())
        .then_some((AdminAktion::RolleGeaendert, Some(rollen)));
    for (aktion, angaben) in rollen_aktion
        .into_iter()
        .chain(aktiv_aktion.map(|a| (a, None)))
    {
        admin_audit::schreibe(
            &state.pool,
            AdminEintrag {
                aktion,
                akteur: &admin,
                ziel: Ziel::Benutzer {
                    id,
                    benutzername: &ziel.benutzername,
                },
                angaben,
                peer_ip,
            },
        )
        .await;
    }

    let aktualisiert = anzeige_laden(&state.pool, id).await?;

    Ok(Json(aktualisiert))
}

/// POST /api/users/{id}/totp/reset — Admin-Reset des TOTP-Zweitfaktors eines Nutzers
/// (LFH-43, Increment 5 Task 6, `AdminUser`-gegated). Setzt `totp_secret = NULL` und
/// `totp_aktiviert = 0` UND löscht die Recovery-Codes des Nutzers (`storage::loesche_recovery_codes`
/// — Plan-MUST: keine stale Codes nach einem Reset) sowie dessen Sessions (analog `deaktivieren`
/// oben — ein laufender zweiter Faktor bzw. eine laufende Session sollen den Reset nicht
/// überleben). Alle drei Schreiboperationen laufen in EINER Transaktion.
///
/// `404`, falls kein Benutzer mit `id` in der Org des Admins existiert (geprüft VOR der
/// Transaktion über [`ziel_laden`], analog `deaktivieren`). Steht in der Admin-Spur (LFH-1005).
pub async fn totp_reset(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(id): PfadParam<i64>,
) -> Result<Json<BenutzerAnzeige>, AppError> {
    let benutzername = ziel_laden(&state.pool, &admin, id).await?.benutzername;

    let mut tx = state.pool.begin().await?;
    // Mit dem Secret gehen auch Replay-Merker und Sperre des zweiten Faktors (LFH-791): ein
    // neues Enrollment beginnt sauber.
    sqlx::query(
        "UPDATE benutzer SET totp_secret = NULL, totp_aktiviert = 0, totp_letzter_schritt = NULL, \
         totp_fehlversuche = 0, totp_gesperrt_bis = NULL WHERE id = ?",
    )
    .bind(id)
    .execute(&mut *tx)
    .await?;
    crate::auth::totp::storage::loesche_recovery_codes(&mut *tx, id).await?;
    let beendet = session::alle_loeschen(&mut tx, id).await?;
    tx.commit().await?;
    state.live.melde_sitzung_ende(beendet);

    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: AdminAktion::ZweitfaktorZurueckgesetzt,
            akteur: &admin,
            ziel: Ziel::Benutzer {
                id,
                benutzername: &benutzername,
            },
            angaben: None,
            peer_ip,
        },
    )
    .await;

    let aktualisiert = anzeige_laden(&state.pool, id).await?;

    Ok(Json(aktualisiert))
}

/// Antwort von `POST /api/users/{id}/one-time-password` (LFH-1121): das erzeugte Einmalpasswort,
/// genau dieses eine Mal.
#[derive(Debug, Serialize, ToSchema)]
pub struct Einmalpasswort {
    pub einmalpasswort: String,
}

/// POST /api/users/{id}/one-time-password — die Administration vergibt einer Person ein
/// Einmalpasswort (LFH-1121, Spec `konto-einmalpasswort`). Der Server erzeugt es, setzt es als
/// Passwort, stellt das Konto unter Änderungszwang und beendet alle Sitzungen der Person; der
/// nächste Passwort-Login führt in den Schritt „Neues Passwort festlegen“.
///
/// Abweisungen, jeweils ohne Änderung und ohne Spur: Passwort-Provider aus 403; fremde
/// Organisation, Gerätekonto oder unbekannt 404 ([`ziel_laden`]); das eigene Konto 422
/// (das wechselt der Admin im Profil, mit dem alten Passwort); ein SSO-only-Konto 422.
///
/// Die Antwort trägt `Cache-Control: no-store`; das Passwort steht weder in der Spur noch im Log.
pub async fn einmalpasswort(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(id): PfadParam<i64>,
) -> Result<
    (
        [(header::HeaderName, &'static str); 1],
        Json<Einmalpasswort>,
    ),
    AppError,
> {
    crate::routes::auth::passwort_provider_aktiv(&state.pool).await?;
    let ziel = ziel_laden(&state.pool, &admin, id).await?;
    if ziel.id == admin.id {
        return Err(AppError::UnprocessableEntity(
            "Das eigene Passwort wird im Profil geändert.".into(),
        ));
    }
    if ziel.passwort_hash == PASSWORT_HASH_SSO_ONLY {
        return Err(AppError::UnprocessableEntity(
            "Dieses Konto meldet sich über SSO an und hat kein Passwort.".into(),
        ));
    }

    let einmalpasswort = crate::auth::passwort_wechsel::erzeuge_einmalpasswort();
    let hash = crate::auth::provider::password::hash_gedrosselt(&einmalpasswort).await?;

    // Rettungsweg bei verlorenem Passkey (LLH-1493, ADR-0120): wo für das Ziel die
    // Passkey-Pflicht gilt, wäre das Einmalpasswort sonst wertlos. Seine Anmelde-Passkeys fallen
    // mit; den neuen legt er nach der Anmeldung selbst an.
    let passkeys_entfernen =
        crate::instanz::stammdaten::geheimnis::is_passkey_pflichtig(&state.pool, &ziel).await?;

    let mut tx = state.pool.begin().await?;
    sqlx::query("UPDATE benutzer SET passwort_hash = ?, passwort_wechsel_pflicht = 1 WHERE id = ?")
        .bind(&hash)
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let passkeys_entfernt = if passkeys_entfernen {
        sqlx::query("DELETE FROM webauthn_credential WHERE benutzer_id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await?
            .rows_affected() as i64
    } else {
        0
    };
    let beendet = session::alle_loeschen(&mut tx, id).await?;
    tx.commit().await?;
    state.live.melde_sitzung_ende(beendet);

    admin_audit::schreibe(
        &state.pool,
        AdminEintrag {
            aktion: AdminAktion::EinmalpasswortVergeben,
            akteur: &admin,
            ziel: Ziel::Benutzer {
                id,
                benutzername: &ziel.benutzername,
            },
            angaben: (passkeys_entfernt > 0).then(|| ZugangsAngaben {
                passkeys_entfernt: Some(passkeys_entfernt),
                ..Default::default()
            }),
            peer_ip,
        },
    )
    .await;

    Ok((
        [(header::CACHE_CONTROL, "no-store")],
        Json(Einmalpasswort { einmalpasswort }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// AUTH-08: die Untergrenze zählt Zeichen, nicht UTF-8-Bytes. Mutationsprobe: mit
    /// `passwort.len()` gehen „Müller1“ (8 Byte) und „ääää“ (8 Byte) durch.
    #[test]
    fn mindestlaenge_zaehlt_zeichen_nicht_bytes() {
        for zu_kurz in ["Müller1", "ääää"] {
            assert!(
                matches!(
                    pruefe_passwort_laenge(zu_kurz),
                    Err(AppError::Validation(_))
                ),
                "{zu_kurz} hat weniger als {PASSWORT_MIN_LEN} Zeichen"
            );
        }
        assert!(pruefe_passwort_laenge("Müllerin").is_ok());
    }
}
