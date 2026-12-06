//! Demo-Daten zur Laufzeit (LFH-690). Die Routen existieren nur mit `--demo-daten`
//! (`app::RouterOptionen`), die Handler prüfen den Schalter deshalb nicht. Alle Endpunkte
//! stehen hinter [`AdminUser`] (anonym 401, jede andere Rolle 403).
//!
//! Die Org ist die des Admins (`benutzer.org_id`). Jede Schreibaktion läuft in genau einem
//! `write_retry!`, und jede Antwort trägt den Status aus derselben Transaktion.
//!
//! **Lage im Pfad (LLH-1576):** Schreibwege nennen die Lage (`/api/demo-data/{lage}`) und
//! wirken nur auf sie; eine unbekannte Lage ist 404. Der Status nennt immer alle Lagen.
//!
//! **`lagged` nach Entfernen und Neu-Import:** nach dem Commit geht [`LiveEvent::Lagged`] mit
//! der Nutzlast `resync` über [`crate::live::LiveHub::publiziere_event`] auf den Kanal des alten
//! Demo-Einsatzes. Nie aus der Transaktion heraus: ein Rollback oder Wiederholversuch
//! hinterließe sonst ein falsches Signal.
//!
//! **Übungskonten (LLH-2316, ADR-0164):** mit `{"uebungskonten": true}` legt der Import je Lage
//! ein Führungs- und ein Mitarbeitskonto an oder nimmt sie wieder. Einmalpasswort und Hash
//! entstehen hier, VOR `write_retry!` (ein Wiederholversuch hasht nicht neu); das Demo-Modul sieht
//! nur Hashes. Die Passwörter stehen nur in der Antwort (`no-store`), nie im Bericht oder in der
//! Spur.

use chrono::Timelike;
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;
use utoipa::ToSchema;

use crate::app::AppState;
use crate::auth::admin_audit::{self, AdminAktion, AdminEintrag, Ziel, ZugangsAngaben};
use crate::auth::session::AdminUser;
use crate::auth::Benutzer;
use crate::demo::entfernen::DeaktiviertesKonto;
use crate::demo::uebungskonten::{UebungskontoErgebnis, UebungskontoRolle, UebungskontoVorlage};
use crate::demo::{
    entfernen, import, DemoBericht, DemoDatenStatus, DemoImportKopf, DemoLage, DemoLageStatus,
};
use crate::error::AppError;
use crate::extract::{JsonBody, PeerIp, PfadParam};
use crate::live::org::{einsatzleser_lesen, einsatzliste_melden, Einsatzleser};
use crate::live::LiveEvent;
use axum::extract::State;
use axum::http::{header, StatusCode};
use axum::Json;

/// Optionen eines Imports; der Body ist optional, ohne ihn gilt `uebungskonten: false`. Wie
/// andere Eingabe-Bodies kein Schema: das Frontend führt den Typ selbst (`api/types.ts`).
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct DemoImportOptionen {
    /// Je ein Übungskonto „Führung“ und „Mitarbeit“ anlegen oder wieder nehmen; braucht die
    /// Anmeldung mit Passwort (sonst 403).
    pub uebungskonten: bool,
}

/// Zugang eines Übungskontos; nur in dieser einen Antwort sichtbar.
#[derive(Debug, Serialize, ToSchema)]
pub struct UebungskontoZugang {
    pub benutzername: String,
    pub anzeigename: String,
    pub rolle: UebungskontoRolle,
    /// Einmalpasswort; die erste Anmeldung verlangt ein neues.
    pub einmalpasswort: String,
}

/// Antwort von Import und Neu-Import: der Status wie bei `GET`, dazu die Zugänge der
/// Übungskonten (leer ohne Häkchen).
#[derive(Debug, Serialize, ToSchema)]
pub struct DemoImportAntwort {
    #[serde(flatten)]
    pub status: DemoDatenStatus,
    pub uebungskonten: Vec<UebungskontoZugang>,
}

/// `Cache-Control: no-store`: die Antwort kann Einmalpasswörter tragen.
type OhneCache = [(header::HeaderName, &'static str); 1];
const OHNE_CACHE: OhneCache = [(header::CACHE_CONTROL, "no-store")];

/// Einmalpasswörter und ihre Hashes, VOR der Transaktion erzeugt. Ohne Häkchen leer und ohne
/// Prüfung des Providers.
async fn uebungskonten_vorbereiten(
    state: &AppState,
    optionen: &DemoImportOptionen,
) -> Result<Vec<(UebungskontoVorlage, String)>, AppError> {
    if !optionen.uebungskonten {
        return Ok(Vec::new());
    }
    crate::routes::auth::passwort_provider_aktiv(&state.pool).await?;
    let mut konten = Vec::with_capacity(2);
    for rolle in [UebungskontoRolle::Fuehrung, UebungskontoRolle::Mitarbeit] {
        let einmalpasswort = crate::auth::passwort_wechsel::erzeuge_einmalpasswort();
        let passwort_hash =
            crate::auth::provider::password::hash_gedrosselt(&einmalpasswort).await?;
        konten.push((
            UebungskontoVorlage {
                rolle,
                passwort_hash,
            },
            einmalpasswort,
        ));
    }
    Ok(konten)
}

/// Nach dem Commit: Sitzungsende der wieder genommenen Konten melden, Spur je Konto schreiben
/// und die Zugänge für die Antwort zusammenstellen.
async fn uebungskonten_nachlauf(
    state: &AppState,
    admin: &Benutzer,
    peer_ip: Option<std::net::IpAddr>,
    vorbereitet: Vec<(UebungskontoVorlage, String)>,
    ergebnisse: Vec<UebungskontoErgebnis>,
) -> Vec<UebungskontoZugang> {
    let mut zugaenge = Vec::with_capacity(ergebnisse.len());
    for konto in ergebnisse {
        state
            .live
            .melde_sitzung_ende(konto.beendete_sitzungen.clone());
        let ziel = Ziel::Benutzer {
            id: konto.benutzer_id,
            benutzername: &konto.benutzername,
        };
        let aktionen: &[AdminAktion] = if konto.wieder_genutzt {
            &[
                AdminAktion::BenutzerReaktiviert,
                AdminAktion::EinmalpasswortVergeben,
            ]
        } else {
            &[
                AdminAktion::BenutzerAngelegt,
                AdminAktion::EinmalpasswortVergeben,
            ]
        };
        for &aktion in aktionen {
            // Entfernte Passkeys des vorigen Übenden stehen wie beim Einmalpasswort der
            // Benutzerverwaltung an der Vergabe.
            let angaben = (aktion == AdminAktion::EinmalpasswortVergeben
                && konto.passkeys_entfernt > 0)
                .then(|| ZugangsAngaben {
                    passkeys_entfernt: Some(konto.passkeys_entfernt),
                    ..ZugangsAngaben::default()
                });
            admin_audit::schreibe(
                &state.pool,
                AdminEintrag {
                    aktion,
                    akteur: admin,
                    ziel,
                    angaben,
                    peer_ip,
                },
            )
            .await;
        }
        let einmalpasswort = vorbereitet
            .iter()
            .find(|(v, _)| v.rolle == konto.rolle)
            .map(|(_, p)| p.clone())
            .unwrap_or_default();
        zugaenge.push(UebungskontoZugang {
            benutzername: konto.benutzername,
            anzeigename: konto.anzeigename,
            rolle: konto.rolle,
            einmalpasswort,
        });
    }
    zugaenge
}

/// Nach dem Commit: Sitzungsende, Spur und widerrufene Schlüssel der deaktivierten Konten.
async fn deaktivierte_konten_melden(
    state: &AppState,
    admin: &Benutzer,
    peer_ip: Option<std::net::IpAddr>,
    deaktiviert: Vec<DeaktiviertesKonto>,
) {
    for konto in deaktiviert {
        state.live.melde_sitzung_ende(konto.sitzungen);
        admin_audit::schreibe(
            &state.pool,
            AdminEintrag {
                aktion: AdminAktion::BenutzerDeaktiviert,
                akteur: admin,
                ziel: Ziel::Benutzer {
                    id: konto.benutzer_id,
                    benutzername: &konto.benutzername,
                },
                angaben: None,
                peer_ip,
            },
        )
        .await;
        crate::routes::benutzer::write_schluessel_widerruf_spur(
            &state.pool,
            admin,
            &konto.benutzername,
            &konto.widerrufene_schluessel,
            peer_ip,
        )
        .await;
    }
}

/// Liest den Stand der Demo-Daten einer Org auf einer Verbindung: je Lage in der Reihenfolge von
/// [`DemoLage::ALLE`] ein Eintrag aus [`lage_status_tx`].
async fn status_tx(conn: &mut SqliteConnection, org_id: i64) -> Result<DemoDatenStatus, AppError> {
    let mut lagen = Vec::with_capacity(DemoLage::ALLE.len());
    for lage in DemoLage::ALLE {
        lagen.push(lage_status_tx(conn, org_id, lage).await?);
    }
    Ok(DemoDatenStatus { lagen })
}

/// Stand einer Lage.
///
/// - Aktiver Kopf: `importiert`, Kopf samt Einsatzbezeichnung, Bericht des Imports.
/// - Kein aktiver Kopf: `importiert: false` und der Bericht des jüngsten geschlossenen Kopfes
///   dieser Lage, sonst keiner. „Jüngster“ nach `id` (monoton), nicht nach `entfernt_at`
///   (Sekundenauflösung).
///
/// Der Einsatz wird per `LEFT JOIN` nur in der eigenen Org gelesen. Fehlt er, bleibt der Import
/// „importiert“ mit leerer Bezeichnung: der Kopf sperrt den nächsten Import weiter (409).
async fn lage_status_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    lage: DemoLage,
) -> Result<DemoLageStatus, AppError> {
    let aktiv: Option<(i64, String, i64, String, String)> = sqlx::query_as(
        "SELECT d.id, d.importiert_at, d.einsatz_id, COALESCE(e.bezeichnung, ''), d.bericht \
         FROM demo_import d \
         LEFT JOIN einsatz e ON e.id = d.einsatz_id AND e.org_id = d.org_id \
         WHERE d.org_id = ? AND d.szenario = ? AND d.entfernt_at IS NULL",
    )
    .bind(org_id)
    .bind(lage.as_str())
    .fetch_optional(&mut *conn)
    .await?;
    if let Some((id, importiert_at, einsatz_id, einsatz_bezeichnung, bericht)) = aktiv {
        return Ok(DemoLageStatus {
            lage,
            importiert: true,
            import: Some(DemoImportKopf {
                id,
                importiert_at,
                einsatz_id,
                einsatz_bezeichnung,
            }),
            bericht: Some(bericht_lesen(&bericht)?),
        });
    }

    let letzter: Option<String> = sqlx::query_scalar(
        "SELECT bericht FROM demo_import \
         WHERE org_id = ? AND szenario = ? AND entfernt_at IS NOT NULL ORDER BY id DESC LIMIT 1",
    )
    .bind(org_id)
    .bind(lage.as_str())
    .fetch_optional(&mut *conn)
    .await?;
    Ok(DemoLageStatus {
        lage,
        importiert: false,
        import: None,
        bericht: letzter.as_deref().map(bericht_lesen).transpose()?,
    })
}

/// Die Lage aus dem Pfad; eine unbekannte ist 404 wie ein unbekannter Pfad.
fn lage_aus_pfad(segment: &str) -> Result<DemoLage, AppError> {
    DemoLage::parse(segment).ok_or(AppError::NotFound)
}

fn bericht_lesen(json: &str) -> Result<DemoBericht, AppError> {
    serde_json::from_str(json)
        .map_err(|e| AppError::Internal(format!("Demo-Bericht nicht lesbar: {e}")))
}

/// ID und Leser des Demo-Einsatzes des aktiven Kopfes der Lage, nur wenn es ihn in der eigenen
/// Org gibt; sonst löscht `entfernen_tx` keinen Einsatz, und kein Kanal bekommt ein `lagged`. Die
/// Leser werden VOR dem `DELETE` gelesen: mit dem Einsatz fallen auch die Mitgliedschaften, und
/// die Mitglieder sollen das Verschwinden aus ihrer Liste trotzdem erfahren (LFH-734).
async fn alter_demo_einsatz_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    lage: DemoLage,
) -> Result<Option<(i64, Einsatzleser)>, AppError> {
    let id: Option<i64> = sqlx::query_scalar(
        "SELECT e.id FROM demo_import d \
         JOIN einsatz e ON e.id = d.einsatz_id AND e.org_id = d.org_id \
         WHERE d.org_id = ? AND d.szenario = ? AND d.entfernt_at IS NULL",
    )
    .bind(org_id)
    .bind(lage.as_str())
    .fetch_optional(&mut *conn)
    .await?;
    let Some(id) = id else { return Ok(None) };
    Ok(einsatzleser_lesen(conn, id).await?.map(|leser| (id, leser)))
}

/// Org-Ereignisse nach dem Commit (LFH-734): die Liste verliert den alten und gewinnt den neuen
/// Demo-Einsatz, die Kataloge Fahrzeuge, Personal und Material ändern sich.
async fn org_ereignisse_senden(
    state: &AppState,
    org_id: i64,
    alt: Option<Einsatzleser>,
    neu: Option<i64>,
) {
    if let Some(leser) = alt {
        leser.melden(&state.live);
    }
    if let Some(einsatz_id) = neu {
        einsatzliste_melden(&state.pool, &state.live, einsatz_id, &[]).await;
    }
    state.live.publiziere_stammdaten(org_id);
}

/// Importzeitpunkt: UTC, auf Sekunden gekürzt. Einmal vor `write_retry!` gelesen, damit ein
/// Wiederholversuch dieselbe Szenariouhr nimmt.
fn jetzt() -> chrono::NaiveDateTime {
    let t = chrono::Utc::now().naive_utc();
    t.with_nanosecond(0).unwrap_or(t)
}

/// Resynchronisation für offene Tabs des entfernten Demo-Einsatzes; nur nach dem Commit.
fn resync_senden(state: &AppState, alt: Option<i64>) {
    if let Some(einsatz_id) = alt {
        state
            .live
            .publiziere_event(einsatz_id, LiveEvent::Lagged, "resync".into());
    }
}

/// GET /api/demo-data — Stand der Demo-Daten der eigenen Organisation, je Lage. 200.
pub async fn status(
    State(state): State<AppState>,
    AdminUser(benutzer): AdminUser,
) -> Result<Json<DemoDatenStatus>, AppError> {
    let mut conn = state.pool.acquire().await?;
    Ok(Json(status_tx(&mut conn, benutzer.org_id).await?))
}

/// POST /api/demo-data/{lage} — eine Demo-Lage importieren. 201; 404 bei unbekannter Lage, 409
/// bei aktivem Import dieser Lage, 422 bei fehlendem Katalogeintrag; mit Übungskonten 403 ohne
/// Anmeldung mit Passwort und 409, wenn ein fremdes Konto den Namen trägt.
pub async fn importieren(
    State(state): State<AppState>,
    AdminUser(benutzer): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(segment): PfadParam<String>,
    body: Option<JsonBody<DemoImportOptionen>>,
) -> Result<(StatusCode, OhneCache, Json<DemoImportAntwort>), AppError> {
    let lage = lage_aus_pfad(&segment)?;
    let optionen = body.map(|JsonBody(o)| o).unwrap_or_default();
    let vorbereitet = uebungskonten_vorbereiten(&state, &optionen).await?;
    let vorlagen: Vec<UebungskontoVorlage> = vorbereitet.iter().map(|(v, _)| v.clone()).collect();
    let (org_id, admin_id, jetzt) = (benutzer.org_id, benutzer.id, jetzt());
    let (neu, konten, status) = crate::write_retry!(&state.pool, |conn| {
        let neu = crate::etb::nachlauf::ohne_verteilung(
            crate::etb::nachlauf::GRUND_DEMO,
            import::importieren_mit_konten_tx(conn, org_id, admin_id, lage, jetzt, &vorlagen),
        )
        .await?;
        Ok((neu.einsatz_id, neu.konten, status_tx(conn, org_id).await?))
    })?;
    org_ereignisse_senden(&state, org_id, None, Some(neu)).await;
    let uebungskonten =
        uebungskonten_nachlauf(&state, &benutzer, peer_ip, vorbereitet, konten).await;
    Ok((
        StatusCode::CREATED,
        OHNE_CACHE,
        Json(DemoImportAntwort {
            status,
            uebungskonten,
        }),
    ))
}

/// POST /api/demo-data/{lage}/reimport — eine Lage entfernen und neu importieren in EINER
/// Transaktion: scheitert der Import, rollt auch das Entfernen zurück. Ohne aktiven Import der
/// Lage nur der Import. 200; 404 bei unbekannter Lage, 422 bei fehlendem Katalogeintrag.
pub async fn neu_importieren(
    State(state): State<AppState>,
    AdminUser(benutzer): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(segment): PfadParam<String>,
    body: Option<JsonBody<DemoImportOptionen>>,
) -> Result<(OhneCache, Json<DemoImportAntwort>), AppError> {
    let lage = lage_aus_pfad(&segment)?;
    let optionen = body.map(|JsonBody(o)| o).unwrap_or_default();
    let vorbereitet = uebungskonten_vorbereiten(&state, &optionen).await?;
    let vorlagen: Vec<UebungskontoVorlage> = vorbereitet.iter().map(|(v, _)| v.clone()).collect();
    let (org_id, admin_id, jetzt) = (benutzer.org_id, benutzer.id, jetzt());
    let (alt, deaktiviert, neu, konten, status) = crate::write_retry!(&state.pool, |conn| {
        let aktiv: Option<i64> = sqlx::query_scalar(
            "SELECT id FROM demo_import WHERE org_id = ? AND szenario = ? AND entfernt_at IS NULL",
        )
        .bind(org_id)
        .bind(lage.as_str())
        .fetch_optional(&mut *conn)
        .await?;
        let (alt, deaktiviert) = if aktiv.is_some() {
            let alt = alter_demo_einsatz_tx(conn, org_id, lage).await?;
            let entfernt = entfernen::entfernen_mit_konten_tx(conn, org_id, lage).await?;
            (alt, entfernt.deaktiviert)
        } else {
            (None, Vec::new())
        };
        let neu = crate::etb::nachlauf::ohne_verteilung(
            crate::etb::nachlauf::GRUND_DEMO,
            import::importieren_mit_konten_tx(conn, org_id, admin_id, lage, jetzt, &vorlagen),
        )
        .await?;
        Ok((
            alt,
            deaktiviert,
            neu.einsatz_id,
            neu.konten,
            status_tx(conn, org_id).await?,
        ))
    })?;
    resync_senden(&state, alt.as_ref().map(|a| a.0));
    org_ereignisse_senden(&state, org_id, alt.map(|a| a.1), Some(neu)).await;
    // Ein Konto, das das Entfernen deaktiviert und der Import wieder genommen hat, steht mit
    // beidem in der Spur; seine Sitzungen enden in jedem Fall.
    deaktivierte_konten_melden(&state, &benutzer, peer_ip, deaktiviert).await;
    let uebungskonten =
        uebungskonten_nachlauf(&state, &benutzer, peer_ip, vorbereitet, konten).await;
    Ok((
        OHNE_CACHE,
        Json(DemoImportAntwort {
            status,
            uebungskonten,
        }),
    ))
}

/// DELETE /api/demo-data/{lage} — eine Demo-Lage entfernen. 200; 404 bei unbekannter Lage,
/// 409, wenn die Lage nicht importiert ist.
/// Übungskonten werden deaktiviert, nicht gelöscht; das geht auch ohne Anmeldung mit Passwort.
pub async fn entfernen(
    State(state): State<AppState>,
    AdminUser(benutzer): AdminUser,
    PeerIp(peer_ip): PeerIp,
    PfadParam(segment): PfadParam<String>,
) -> Result<Json<DemoDatenStatus>, AppError> {
    let lage = lage_aus_pfad(&segment)?;
    let org_id = benutzer.org_id;
    let (alt, deaktiviert, status) = crate::write_retry!(&state.pool, |conn| {
        let alt = alter_demo_einsatz_tx(conn, org_id, lage).await?;
        let entfernt = entfernen::entfernen_mit_konten_tx(conn, org_id, lage).await?;
        Ok((alt, entfernt.deaktiviert, status_tx(conn, org_id).await?))
    })?;
    resync_senden(&state, alt.as_ref().map(|a| a.0));
    org_ereignisse_senden(&state, org_id, alt.map(|a| a.1), None).await;
    deaktivierte_konten_melden(&state, &benutzer, peer_ip, deaktiviert).await;
    Ok(Json(status))
}
