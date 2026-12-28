//! Anträge (design.md D9, D11, Spec `spiegel-antraege`).
//!
//! - Am Spiegel fängt [`schicht`] eine beantragbare Erfassung ab ([`BEANTRAGBAR`]), bildet ihre
//!   Verweise auf die Kennungen des Führers ab und legt sie als Antrag ab (202 „ausstehend“).
//! - Der Abgleich bringt offene Anträge zum Führer ([`offene_antraege`]) und Quittungen zurück
//!   ([`quittungen_uebernehmen`]).
//! - Der Führer führt einen Antrag über den eigenen Router aus ([`ausfuehren`]), als hätte das
//!   Konto die Erfassung bei ihm gemacht; die Extension [`AntragAkteur`] ersetzt dabei das Cookie.
//!   Sie entsteht nur hier, HTTP kann sie nicht setzen.

use super::abbildung;
use super::paket::{
    Antrag, AntragQuittung, KontoAngabe, ANTRAEGE_BYTES_MAX, ANTRAEGE_MAX, ANTRAG_DATEN_MAX,
};
use crate::error::AppError;
use crate::instanz::repo::KopplungZeile;
use crate::instanz::stammdaten::StammdatenArt;
use axum::extract::{MatchedPath, Request, State};
use axum::http::{Method, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::Router;
use serde_json::{json, Value};
use sqlx::{SqliteConnection, SqlitePool};
use std::sync::{Arc, OnceLock, Weak};
use tower::ServiceExt;

/// Ziel eines Verweises in Pfad oder Body eines Antrags.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AntragZiel {
    /// Eine Zeile des Einsatzes; der Spiegel bildet sie über `spiegel_herkunft` ab.
    Einsatz(&'static str),
    /// Stammdaten; abgebildet von der meldenden Seite (D5).
    Stammdaten(StammdatenArt),
    /// Eine Zeile des Einsatzes, deren Tabelle ein Typfeld nennt (`(Wert, Tabelle)`).
    Polymorph {
        typ_pfad: &'static str,
        ziele: &'static [(&'static str, &'static str)],
    },
}

/// Ein Verweis im Body: Pfad wie `kraefte[].einheit_id` (`[]` = jedes Element einer Liste).
#[derive(Debug, Clone, Copy)]
pub struct BodyVerweis {
    pub pfad: &'static str,
    pub ziel: AntragZiel,
}

/// Eine beantragbare Erfassung (Spec `spiegel-antraege`): Art wie in der Offline-Warteschlange,
/// Methode und Routenvorlage, Verweise in Pfad und Body, Feld der `client_id` und die Tabelle der
/// entstehenden Zeile.
#[derive(Debug, Clone, Copy)]
pub struct Beantragbar {
    pub art: &'static str,
    pub methode: &'static str,
    pub pfad: &'static str,
    pub pfad_verweise: &'static [(&'static str, &'static str)],
    pub body_verweise: &'static [BodyVerweis],
    pub client_id: Option<&'static str>,
    /// Tabelle der entstehenden Hauptzeile.
    pub ergebnis: &'static str,
    /// Wo die Antwort deren Kennung trägt (`id`, `belegung.id`); leer = keine neue Zeile.
    pub ergebnis_feld: &'static str,
    /// Welches Recht der Einsatzrolle den Antrag trägt, wie die Route selbst (LLH-1817).
    pub recht: Antragsrecht,
}

/// Das Recht, das ein Antrag am Spiegel braucht: dieselbe Schranke wie die Route am Führer.
/// `Erfassen` gilt genau für die Routen der Positivliste des Erfassungs-Gates (ADR-0072):
/// ETB-Eintrag und Meldung; dort darf auch die Einsatzrolle Mitarbeit erfassen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Antragsrecht {
    Schreiben,
    Erfassen,
}

/// Das Feld, in dem die Route einer beantragbaren Erfassung ihre Erfassungszeit annimmt;
/// `None`, wo sie keine kennt oder der Client sie immer mitschickt (Meldung: Ereigniszeit ist
/// Pflicht). Der Wächter `jede_beantragbare_art_nennt_ihre_erfassungszeit` hält die Liste vollständig.
pub const ERFASSUNGSZEIT: &[(&str, Option<&str>)] = &[
    ("etb", Some("ereigniszeit")),
    ("meldung", None),
    ("person", Some("zeitpunkt_at")),
    ("sichtung", Some("zeitpunkt_at")),
    ("verbleib", Some("zeitpunkt_at")),
    ("notiz", Some("zeitpunkt_at")),
    ("transport", Some("zeitpunkt_at")),
    ("anlass", Some("zeitpunkt_at")),
    ("massnahme", Some("zeitpunkt_at")),
    ("verletzung", Some("zeitpunkt_at")),
    ("stand", Some("zeitpunkt_at")),
    ("belegung", Some("zeitpunkt_at")),
    ("registrierung", Some("zeitpunkt_at")),
    ("abmeldung", Some("zeitpunkt_at")),
    ("eintreffen", Some("zeitpunkt_at")),
    ("ausgabe", Some("zeitpunkt_at")),
    ("schaden", Some("zeitpunkt_at")),
    ("anruf", Some("eingang_at")),
    ("materialbewegung", Some("recorded_at")),
];

fn erfassungszeit_feld(art: &str) -> Option<&'static str> {
    ERFASSUNGSZEIT
        .iter()
        .find(|(a, _)| *a == art)
        .and_then(|(_, f)| *f)
}

/// Die beantragbaren Erfassungen. Ergänzt aus der Aufnahme der Routen; der Wächter
/// `jede_vormerkbare_art_ist_eingeordnet` hält sie mit der Offline-Warteschlange gleich.
pub const BEANTRAGBAR: &[Beantragbar] = &[
    b(
        "etb",
        "/api/incidents/{id}/etb",
        &[],
        &[e("berichtigt_eintrag_id", "etb_eintrag")],
        "etb_eintrag",
        "id",
    ),
    b(
        "meldung",
        "/api/incidents/{id}/reports",
        &[],
        &[
            e("einheit_id", "einsatz_einheit"),
            e("abschnitt_id", "einsatzabschnitt"),
        ],
        "meldung",
        "id",
    ),
    b(
        "person",
        "/api/incidents/{id}/persons",
        &[],
        &[
            e("uhs_id", "uhs"),
            e("bestaetigt_personal_id", "einsatz_personal"),
            e("versorgende_einheit_id", "einsatz_einheit"),
            e("meldung_id", "meldung"),
        ],
        "einsatz_person",
        "id",
    ),
    b(
        "sichtung",
        "/api/incidents/{id}/persons/{pid}/triage",
        PERSON,
        &[e("bestaetigt_personal_id", "einsatz_personal")],
        "person_sichtung",
        "id",
    ),
    b(
        "verbleib",
        "/api/incidents/{id}/persons/{pid}/whereabouts",
        PERSON,
        &[
            e("betreuungsstelle_id", "betreuungsstelle"),
            e("bestaetigt_personal_id", "einsatz_personal"),
            e("einsatz_fahrzeug_id", "einsatz_fahrzeug"),
        ],
        "person_verbleib",
        "id",
    ),
    b(
        "notiz",
        "/api/incidents/{id}/persons/{pid}/notes",
        PERSON,
        &[],
        "person_verlaufsnotiz",
        "id",
    ),
    b(
        "transport",
        "/api/incidents/{id}/persons/{pid}/transport",
        PERSON,
        &[e("bestaetigt_personal_id", "einsatz_personal")],
        "person_transport",
        "id",
    ),
    b(
        "anlass",
        "/api/incidents/{id}/persons/{pid}/reason",
        PERSON,
        &[],
        "person_anlass",
        "id",
    ),
    b(
        "massnahme",
        "/api/incidents/{id}/persons/{pid}/interventions",
        PERSON,
        &[e("bestaetigt_personal_id", "einsatz_personal")],
        "person_massnahme",
        "id",
    ),
    b(
        "verletzung",
        "/api/incidents/{id}/persons/{pid}/injuries",
        PERSON,
        &[e("bestaetigt_personal_id", "einsatz_personal")],
        "person_verletzung",
        "id",
    ),
    b(
        "stand",
        "/api/incidents/{id}/evacuation/districts/{bid}/progress",
        &[("bid", "evakuierungsbezirk")],
        &[],
        "evakuierung_stand",
        "meldung_id",
    ),
    b(
        "belegung",
        "/api/incidents/{id}/care/positions/{sid}/occupancies",
        STELLE,
        &[],
        "betreuungsstelle_belegung",
        "meldung_id",
    ),
    b(
        "registrierung",
        "/api/incidents/{id}/care/positions/{sid}/registrations",
        STELLE,
        &[e("haushalt_id", "haushalt")],
        "haushalt",
        "id",
    ),
    b(
        "abmeldung",
        "/api/incidents/{id}/care/positions/{sid}/departures",
        STELLE,
        &[
            e("haushalt_id", "haushalt"),
            e("person_ids[]", "einsatz_person"),
        ],
        "person_verbleib",
        "",
    ),
    b(
        "eintreffen",
        "/api/incidents/{id}/staging-areas/{bid}/arrival",
        &[("bid", "bereitstellungsraum")],
        &[
            BodyVerweis {
                pfad: "kraft.objekt_id",
                ziel: AntragZiel::Polymorph {
                    typ_pfad: "kraft.objekt_typ",
                    ziele: &[
                        ("einheit", "einsatz_einheit"),
                        ("fahrzeug", "einsatz_fahrzeug"),
                    ],
                },
            },
            BodyVerweis {
                pfad: "vorlage.vorlage_id",
                ziel: AntragZiel::Stammdaten(StammdatenArt::EinheitVorlage),
            },
            e("nachforderung_id", "nachforderung"),
        ],
        "br_belegung",
        "belegung.id",
    ),
    b(
        "ausgabe",
        "/api/incidents/{id}/catering/time-slots/{zid}/distributions",
        &[("zid", "verpflegung_zeitfenster")],
        &[
            e("nachforderung_id", "nachforderung"),
            e("verpflegungsstelle_id", "verpflegungsstelle"),
            e("einheit_id", "einsatz_einheit"),
            e("abschnitt_id", "einsatzabschnitt"),
            e("betreuungsstelle_id", "betreuungsstelle"),
        ],
        "verpflegung_ausgabe",
        "ausgabe_id",
    ),
    // Schaden (LLH-2495): die eigene Organisation als Geschädigte leitet der Server aus dem
    // Einsatz ab, `geschaedigt_organisation_id` braucht deshalb keine Übersetzung.
    b(
        "schaden",
        "/api/incidents/{id}/damages",
        &[],
        &[
            e("geschaedigt_person_id", "einsatz_person"),
            e("geschaedigt_personal_id", "einsatz_personal"),
        ],
        "einsatz_schaden",
        "id",
    ),
    // LLH-2494: ein Anruf verweist auf keine Zeile; die Uhrzeit ist der Eingang.
    b(
        "anruf",
        "/api/incidents/{id}/staff/info-line",
        &[],
        &[],
        "infotelefon_anruf",
        "id",
    ),
    // LLH-2536: Entnehmen oder Zurücklegen an einem Posten. Der Führer rechnet die Menge auf
    // seinen Stand und erkennt die `client_id` wieder (LLH-2535); die Bewegung wird gespiegelt.
    b(
        "materialbewegung",
        "/api/incidents/{id}/material/{em_id}/movements",
        &[("em_id", "einsatz_material")],
        &[],
        "einsatz_material_bewegung",
        "movement.id",
    ),
];

const PERSON: &[(&str, &str)] = &[("pid", "einsatz_person")];
const STELLE: &[(&str, &str)] = &[("sid", "betreuungsstelle")];

const fn e(pfad: &'static str, tabelle: &'static str) -> BodyVerweis {
    BodyVerweis {
        pfad,
        ziel: AntragZiel::Einsatz(tabelle),
    }
}

const fn b(
    art: &'static str,
    pfad: &'static str,
    pfad_verweise: &'static [(&'static str, &'static str)],
    body_verweise: &'static [BodyVerweis],
    ergebnis: &'static str,
    ergebnis_feld: &'static str,
) -> Beantragbar {
    Beantragbar {
        art,
        methode: "POST",
        pfad,
        pfad_verweise,
        body_verweise,
        client_id: Some("client_id"),
        ergebnis,
        ergebnis_feld,
        recht: if is_erfassung(pfad) {
            Antragsrecht::Erfassen
        } else {
            Antragsrecht::Schreiben
        },
    }
}

/// Ob die Route zur Positivliste des Erfassungs-Gates gehört: ETB-Eintrag und Meldung.
const fn is_erfassung(pfad: &str) -> bool {
    const fn gleich(a: &str, b: &str) -> bool {
        let (a, b) = (a.as_bytes(), b.as_bytes());
        if a.len() != b.len() {
            return false;
        }
        let mut i = 0;
        while i < a.len() {
            if a[i] != b[i] {
                return false;
            }
            i += 1;
        }
        true
    }
    gleich(pfad, "/api/incidents/{id}/etb") || gleich(pfad, "/api/incidents/{id}/reports")
}

/// Arten der Offline-Warteschlange, die keine Anträge sind, mit Grund.
pub const NICHT_BEANTRAGBAR: &[(&str, &str)] = &[
    (
        "eingaenge_gelesen",
        "Benachrichtigungen werden nicht gespiegelt; der Lesestand bleibt an dieser Instanz",
    ),
    (
        "benachrichtigung_quittiert",
        "Benachrichtigungen werden nicht gespiegelt; die Quittung bleibt an dieser Instanz",
    ),
    (
        "erinnerung_abschluss",
        "Zustandswechsel an einer bestehenden Erinnerung, kein neuer Datensatz; am Spiegel bleibt Erledigen gesperrt",
    ),
];

// `AntragAkteur` liegt bei `CurrentUser` in Fach A (LLH-2699, ADR-0204).
pub use crate::auth::session::AntragAkteur;

/// Platz für den fertigen Router, an jeder Anfrage als Extension (D11): Der Führer führt Anträge
/// über ihn aus. Gesetzt in `app::build_router_mit`, sobald der Router steht.
///
/// Der Platz hält den Router nur schwach (LLH-2701): Der Router trägt den Platz als Extension,
/// ein starker Verweis zurück wäre ein Kreis. Dann würde kein Router je frei, mit ihm sein
/// `AppState` samt Pool und Datenbank (in den Integrationstests rund 10 MB je Test). Stark hält
/// ihn der Router, den `build_router_mit` zurückgibt.
#[derive(Debug, Clone, Default)]
pub struct RouterPlatz(pub Arc<OnceLock<Weak<Router>>>);

impl RouterPlatz {
    pub fn router(&self) -> Option<Router> {
        self.0.get().and_then(Weak::upgrade).map(|r| (*r).clone())
    }
}

/// Die beantragbare Erfassung zu Methode und Routenvorlage.
pub fn beantragbar(methode: &Method, pfad: &str) -> Option<&'static Beantragbar> {
    BEANTRAGBAR
        .iter()
        .find(|b| b.methode == methode.as_str() && b.pfad == pfad)
}

// ── Am Spiegel ───────────────────────────────────────────────────────────────────────────────

/// Schicht vor den Einsatzrouten (D9): eine beantragbare Erfassung an einem Spiegel wird zum
/// Antrag, alles andere läuft weiter (am Spiegel sperrt der Schutz-Trigger, D10).
pub async fn schicht(
    State(pool): State<SqlitePool>,
    pfad: Option<MatchedPath>,
    req: Request,
    next: Next,
) -> Response {
    let Some(b) = pfad.and_then(|p| beantragbar(req.method(), p.as_str())) else {
        return next.run(req).await;
    };
    let Some(einsatz_id) = einsatz_aus_pfad(req.uri().path()) else {
        return next.run(req).await;
    };
    let spiegel: Option<String> =
        match sqlx::query_scalar("SELECT fremde_kennung FROM einsatz_spiegel WHERE einsatz_id = ?")
            .bind(einsatz_id)
            .fetch_optional(&pool)
            .await
        {
            Ok(s) => s,
            Err(e) => return AppError::from(e).into_response(),
        };
    let Some(kennung) = spiegel else {
        return next.run(req).await;
    };
    match beantragen(&pool, b, einsatz_id, &kennung, req).await {
        Ok(r) => r,
        Err(e) => e.into_response(),
    }
}

fn einsatz_aus_pfad(pfad: &str) -> Option<i64> {
    pfad.strip_prefix("/api/incidents/")?
        .split('/')
        .next()?
        .parse()
        .ok()
}

/// Wendet `f` auf jeden Wert am Pfad an (`a.b`, `liste[].feld`).
fn jeder_wert<'a>(wert: &'a mut Value, pfad: &str, ziele: &mut Vec<&'a mut Value>) {
    let (kopf, rest) = match pfad.split_once('.') {
        Some((k, r)) => (k, Some(r)),
        None => (pfad, None),
    };
    let (name, liste) = match kopf.strip_suffix("[]") {
        Some(n) => (n, true),
        None => (kopf, false),
    };
    let Some(feld) = wert.get_mut(name) else {
        return;
    };
    let mut knoten: Vec<&'a mut Value> = if liste {
        match feld {
            Value::Array(a) => a.iter_mut().collect(),
            _ => Vec::new(),
        }
    } else {
        vec![feld]
    };
    match rest {
        None => ziele.append(&mut knoten),
        Some(r) => {
            for k in knoten {
                jeder_wert(k, r, ziele);
            }
        }
    }
}

/// Bildet einen lokalen Einsatzverweis auf die Kennung des Führers ab.
async fn einsatz_fremd(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    tabelle: &str,
    lokal: &str,
) -> Result<Option<String>, AppError> {
    if tabelle == "einsatz" {
        return Ok(sqlx::query_scalar(
            "SELECT fremder_schluessel FROM spiegel_herkunft WHERE einsatz_id = ? AND art = 'einsatz'",
        )
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?);
    }
    let fremd: Option<String> = sqlx::query_scalar(
        "SELECT fremder_schluessel FROM spiegel_herkunft \
         WHERE einsatz_id = ? AND art = ? AND lokaler_schluessel = ?",
    )
    .bind(einsatz_id)
    .bind(tabelle)
    .bind(lokal)
    .fetch_optional(&mut *conn)
    .await?;
    match fremd {
        Some(f) => Ok(Some(f)),
        // Eine mitbenutzte Katalogzeile (LLH-1629).
        None => Ok(super::katalog::fremd(conn, einsatz_id, tabelle, lokal).await?),
    }
}

/// Kopplung und Rolle der Seite, an der ein Spiegel hängt.
async fn kopplung_des_spiegels(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Option<(i64, i64, bool)>, AppError> {
    let z: Option<(i64, i64, String)> = sqlx::query_as(
        "SELECT o.kopplung_id, o.id, k.richtung || '/' || k.art FROM einsatz_spiegel s \
         JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id \
         JOIN instanz_kopplung k ON k.id = o.kopplung_id \
         WHERE s.einsatz_id = ? AND s.beendet_at IS NULL AND o.widerrufen_at IS NULL",
    )
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    // Übersetzt über die Herkunft nur die meldende Seite einer Standardkopplung (LLH-1497).
    Ok(z.map(|(k, o, r)| (k, o, r == "meldet_sich/standard")))
}

/// Legt eine Erfassung am Spiegel als Antrag ab.
async fn beantragen(
    pool: &SqlitePool,
    b: &Beantragbar,
    einsatz_id: i64,
    _kennung: &str,
    req: Request,
) -> Result<Response, AppError> {
    use axum::extract::FromRequestParts;
    let (mut parts, body) = req.into_parts();
    let crate::auth::session::CurrentUser(benutzer) =
        crate::auth::session::CurrentUser::from_request_parts(&mut parts, pool).await?;
    // Dieselbe Schranke wie die Route: Schreib- oder Erfassungsrecht im Modul des Pfads (die
    // Mitgliedschaft samt Rechten ist gespiegelt, LLH-2282). Die Eigen-Prüfungen beim Erfassen
    // (keine Lagemeldung, nur eigene Berichtigungen) greifen beim Führer, der den Antrag unter dem
    // Konto des Antragstellers über dieselbe Route ausführt (`AntragAkteur`).
    let rechte = crate::einsatz::repo::mitgliedschaft_von(pool, einsatz_id, benutzer.id)
        .await?
        .map(|(_, rechte)| rechte)
        .unwrap_or_default();
    let modul = crate::einsatz::modul::key_fuer_pfad(b.pfad).flatten();
    match b.recht {
        Antragsrecht::Schreiben => {
            crate::einsatz::berechtigung::fordere_schreibrecht(&rechte, modul)?
        }
        Antragsrecht::Erfassen => {
            crate::einsatz::berechtigung::fordere_erfassungsrecht(&rechte, modul)?
        }
    }
    let status: String = sqlx::query_scalar("SELECT status FROM einsatz WHERE id = ?")
        .bind(einsatz_id)
        .fetch_one(pool)
        .await?;
    if status != "aktiv" {
        return Err(AppError::Conflict(
            "Einsatz ist abgeschlossen und schreibgeschützt".into(),
        ));
    }
    let params = axum::extract::RawPathParams::from_request_parts(&mut parts, pool)
        .await
        .map_err(|_| AppError::NotFound)?;
    let bytes = axum::body::to_bytes(body, crate::extract::JSON_BODY_MAX)
        .await
        .map_err(|_| AppError::PayloadTooLarge("Anfrage ist zu groß.".into()))?;
    if bytes.len() > ANTRAG_DATEN_MAX {
        return Err(AppError::PayloadTooLarge(
            "Für einen Antrag an die führende Instanz ist die Erfassung zu groß.".into(),
        ));
    }
    let daten: Value = serde_json::from_slice(&bytes)
        .map_err(|e| AppError::Validation(format!("Body unlesbar: {e}")))?;
    if daten
        .get("anhang_ids")
        .and_then(Value::as_array)
        .is_some_and(|a| !a.is_empty())
    {
        // Das Feld ist für sich gültig; es scheitert am Zustand „Spiegel“, also 422
        // (`src/AGENTS.md`, Statuscode-Konvention).
        return Err(AppError::UnprocessableEntity(
            "Anhänge gehen an einem Spiegel nicht; ohne Anhang erneut erfassen.".into(),
        ));
    }
    let pfad: Vec<(String, String)> = params
        .iter()
        .filter(|(name, _)| *name != "id")
        .map(|(name, wert)| (name.to_string(), wert.to_string()))
        .collect();
    let (id, zustand, neu) = crate::write_retry!(pool, |conn| {
        lege_an_tx(conn, b, einsatz_id, benutzer.id, &pfad, daten.clone(), None).await
    })?;
    if neu {
        super::takt::wecken();
    }
    Ok(antrag_antwort(id, &zustand))
}

/// Grund, wenn ein Verweis einer Erfassung auf eine Zeile zeigt, die der Führer (noch) nicht
/// kennt und die hier im Einsatz oder in der Bruchstelle steht (sonst [`BEZUG_ENTFERNT`]): ein
/// Zustand, also 422 (`src/AGENTS.md`, Statuscode-Konvention). Die Bruchstelle meldet damit auch
/// einen Bezug, der schon nachgereicht, aber noch nicht wieder hier ist; ihre Kette wartet dann
/// (`bruchstelle::ketten_fortsetzen`), ein einzelnes Stellen meldet ihn.
pub const BEZUG_WARTET: &str = "Bezug noch nicht beim Führer.";

/// Grund, wenn ein Verweis auf eine Kennung zeigt, die es am Spiegel nirgends gibt, weder mit
/// Herkunft noch im Einsatz noch in der Bruchstelle (LLH-1864): Der Führer hat die Zeile entfernt
/// (der Spiegel mit ihr die Herkunft), oder sie war nie vergeben. Es kommt nichts mehr, also
/// nicht [`BEZUG_WARTET`]; die Kette der Bruchstelle löst einen solchen Eintrag mit Grund.
/// Derselbe Wortlaut, mit dem der Führer einen Antrag ablehnt, dessen Bezug beim Ausführen fehlt.
pub const BEZUG_ENTFERNT: &str = "Bezug nicht mehr vorhanden.";

/// Der Fehler für einen Verweis ohne Herkunft: Steht die Zeile noch im Einsatz (nach dem Wechsel
/// zum Spiegel, bis der neue Führer seine Abbildung geliefert hat, `Zeile.gegen`) oder in der
/// Bruchstelle, kann sie noch beim Führer ankommen ([`BEZUG_WARTET`]); sonst gibt es sie nicht
/// mehr ([`BEZUG_ENTFERNT`]).
async fn ohne_herkunft(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    tabelle: &str,
    lokal: &str,
) -> Result<AppError, AppError> {
    let wartet = is_im_einsatz(&mut *conn, einsatz_id, tabelle, lokal).await?
        || super::bruchstelle::is_entfernt(conn, einsatz_id, tabelle, lokal).await?;
    let grund = if wartet { BEZUG_WARTET } else { BEZUG_ENTFERNT };
    Ok(AppError::UnprocessableEntity(grund.into()))
}

/// Ob die Zeile `lokal` in `tabelle` in diesem Einsatz steht. Nur in diesem: SQLite vergibt die
/// Kennung einer gelöschten Zeile neu (wie `fuehrung::uebernimm_bruch_antwort`).
async fn is_im_einsatz(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    tabelle: &str,
    lokal: &str,
) -> Result<bool, AppError> {
    let schema = super::schema::schema().await?;
    let Some(t) = schema.tabelle(tabelle) else {
        return Ok(false);
    };
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT EXISTS (SELECT 1 FROM {} WHERE {} AND {} = ?)",
        t.name,
        t.schluessel.gleich(t.name),
        super::art::einsatz_ausdruck(t.scoping, t.name)
    )))
    .bind(lokal)
    .bind(einsatz_id)
    .fetch_one(&mut *conn)
    .await?)
}

/// Legt eine Erfassung am Spiegel als Antrag ab, auf einer offenen Transaktion: Kern von
/// [`beantragen`] und vom Nachreichen der Bruchstelle (LLH-1646). Bildet die Verweise in Pfad
/// (`pfad`, ohne `id`) und Body auf die Kennungen des Führers ab, setzt die Erfassungszeit und
/// legt den Antrag an. Gibt es zur `client_id` schon einen, kommt dieser zurück (`neu` = false).
/// `client_id_vorgabe` setzt die `client_id` im Body, wo sie fehlt. Liefert `(id, zustand, neu)`.
/// 422, wenn ein Verweis keine Herkunft hat: [`BEZUG_WARTET`], solange die Zeile im Einsatz oder
/// in der Bruchstelle steht, sonst [`BEZUG_ENTFERNT`].
pub(super) async fn lege_an_tx(
    conn: &mut SqliteConnection,
    b: &Beantragbar,
    einsatz_id: i64,
    benutzer_id: i64,
    pfad: &[(String, String)],
    mut daten: Value,
    client_id_vorgabe: Option<&str>,
) -> Result<(i64, String, bool), AppError> {
    if let (Some(feld), Some(vorgabe), Some(o)) =
        (b.client_id, client_id_vorgabe, daten.as_object_mut())
    {
        if o.get(feld)
            .and_then(Value::as_str)
            .is_none_or(|s| s.trim().is_empty())
        {
            o.insert(feld.to_string(), Value::from(vorgabe));
        }
    }
    // Die Erfassung mit den eigenen Kennungen: Wird dieser Spiegel selbst Führer, führt er den
    // Antrag damit aus (LLH-1641, E5).
    let mut daten_lokal = daten.clone();
    let client_id = match b.client_id {
        Some(feld) => Some(
            daten
                .get(feld)
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(|| AppError::Validation("client_id fehlt.".into()))?
                .to_string(),
        ),
        None => None,
    };
    let Some((_kopplung_id, kopplung_org_id, meldend)) =
        kopplung_des_spiegels(&mut *conn, einsatz_id).await?
    else {
        return Err(AppError::Conflict(
            "Der Abgleich dieses Spiegels ist beendet; ein Antrag geht nicht mehr.".into(),
        ));
    };
    if let Some(c) = &client_id {
        let vorhanden: Option<(i64, String)> = sqlx::query_as(
            "SELECT id, zustand FROM spiegel_antrag WHERE einsatz_id = ? AND art = ? AND client_id = ?",
        )
        .bind(einsatz_id)
        .bind(b.art)
        .bind(c)
        .fetch_optional(&mut *conn)
        .await?;
        if let Some((id, zustand)) = vorhanden {
            return Ok((id, zustand, false));
        }
    }
    let mut pfad_parameter = serde_json::Map::new();
    let mut pfad_lokal = serde_json::Map::new();
    for (name, wert) in pfad {
        pfad_lokal.insert(
            name.clone(),
            wert.parse::<i64>()
                .map(Value::from)
                .unwrap_or(Value::from(wert.as_str())),
        );
        let ziel = b
            .pfad_verweise
            .iter()
            .find(|(n, _)| n == name)
            .map(|(_, t)| *t);
        let fremd = match ziel {
            Some(t) => match einsatz_fremd(&mut *conn, einsatz_id, t, wert).await? {
                Some(f) => f,
                None => return Err(ohne_herkunft(&mut *conn, einsatz_id, t, wert).await?),
            },
            None => wert.clone(),
        };
        pfad_parameter.insert(name.clone(), Value::from(fremd));
    }
    for v in b.body_verweise {
        let ziel = match v.ziel {
            AntragZiel::Polymorph { typ_pfad, ziele } => {
                let mut kopie = daten.clone();
                let mut typen = Vec::new();
                jeder_wert(&mut kopie, typ_pfad, &mut typen);
                // Wie die Route: Leerraum zählt nicht (`objekt_typ: " einheit"`).
                let typ = typen
                    .first()
                    .and_then(|t| t.as_str())
                    .map(|t| t.trim().to_string());
                match ziele.iter().find(|(w, _)| Some(*w) == typ.as_deref()) {
                    Some((_, t)) => AntragZiel::Einsatz(t),
                    None => continue,
                }
            }
            z => z,
        };
        let mut werte = Vec::new();
        jeder_wert(&mut daten, v.pfad, &mut werte);
        for w in werte {
            let Some(id) = w.as_i64() else { continue };
            *w = match ziel {
                AntragZiel::Polymorph { .. } => continue,
                AntragZiel::Einsatz(t) => {
                    let lokal = id.to_string();
                    let Some(f) = einsatz_fremd(&mut *conn, einsatz_id, t, &lokal).await? else {
                        return Err(ohne_herkunft(&mut *conn, einsatz_id, t, &lokal).await?);
                    };
                    f.parse::<i64>().map(Value::from).unwrap_or(Value::from(f))
                }
                AntragZiel::Stammdaten(art) if meldend => {
                    abbildung::stammdaten_fremd(&mut *conn, kopplung_org_id, art, id)
                        .await?
                        .map_or(Value::Null, Value::from)
                }
                AntragZiel::Stammdaten(_) => Value::from(id),
            };
        }
    }
    let jetzt = crate::zeit::jetzt();
    // Die Erfassungszeit des Antrags gilt beim Führer (Spec `spiegel-antraege`, „Der Führer
    // übernimmt im Namen des Kontos“): ohne eigene Angabe setzte er sonst die Zeit der Ausführung.
    if let Some(feld) = erfassungszeit_feld(b.art) {
        for d in [&mut daten, &mut daten_lokal] {
            if let Some(o) = d.as_object_mut() {
                if o.get(feld).is_none_or(Value::is_null) {
                    o.insert(feld.to_string(), Value::from(jetzt.clone()));
                }
            }
        }
    }
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO spiegel_antrag (einsatz_id, art, methode, pfad_vorlage, pfad_parameter, \
         pfad_lokal, daten, daten_lokal, benutzer_id, client_id, erfasst_at, geaendert_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(b.art)
    .bind(b.methode)
    .bind(b.pfad)
    .bind(Value::Object(pfad_parameter).to_string())
    .bind(Value::Object(pfad_lokal).to_string())
    .bind(daten.to_string())
    .bind(daten_lokal.to_string())
    .bind(benutzer_id)
    .bind(&client_id)
    .bind(&jetzt)
    .bind(&jetzt)
    .fetch_one(&mut *conn)
    .await?;
    Ok((id, "ausstehend".to_string(), true))
}

/// Läuft der Abgleich dieses Spiegels noch, nimmt er also Anträge an (LLH-1496: ein Widerruf
/// gilt auch ohne Antrag, wenn der Abgleich beendet ist)?
pub async fn abgleich_laeuft_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<bool, AppError> {
    Ok(kopplung_des_spiegels(conn, einsatz_id).await?.is_some())
}

/// Legt am Spiegel einen ETB-Eintrag als Antrag ab, für einen Schreibweg des Servers, der beim
/// Führer einen Systemeintrag schriebe (LLH-1496, design.md D7: Freigabe eines Lagebilds für
/// Externe). Beim Führer kommt er als Eintrag des Kontos an, wie eine Erfassung am Spiegel; `von`
/// und `an` sind dort Pflicht. 409, wenn der Abgleich des Spiegels beendet ist.
pub async fn etb_beantragen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    typ: crate::etb::EtbTyp,
    inhalt: &str,
    von: &str,
    an: &str,
) -> Result<i64, AppError> {
    let eintrag = EtbAntrag {
        typ,
        inhalt,
        von,
        an,
        ereigniszeit: None,
    };
    etb_beantragen_zu_tx(conn, einsatz_id, benutzer_id, &eintrag).await
}

/// Ein ETB-Eintrag, den der Spiegel beim Führer beantragt ([`etb_beantragen_zu_tx`]).
pub struct EtbAntrag<'a> {
    pub typ: crate::etb::EtbTyp,
    pub inhalt: &'a str,
    pub von: &'a str,
    pub an: &'a str,
    /// Zeitpunkt des Ereignisses (`zeit::FORMAT`); ohne Angabe jetzt.
    pub ereigniszeit: Option<&'a str>,
}

/// Wie [`etb_beantragen_tx`], mit der Ereigniszeit des Antrags statt jetzt: das Ende einer
/// Freigabe durch Ablauf steht zum Zeitpunkt des Ablaufs im ETB (LLH-2337).
pub async fn etb_beantragen_zu_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    eintrag: &EtbAntrag<'_>,
) -> Result<i64, AppError> {
    let EtbAntrag {
        typ,
        inhalt,
        von,
        an,
        ereigniszeit,
    } = *eintrag;
    if kopplung_des_spiegels(conn, einsatz_id).await?.is_none() {
        return Err(AppError::Conflict(
            "Der Abgleich dieses Spiegels ist beendet; ein Antrag geht nicht mehr.".into(),
        ));
    }
    let b = BEANTRAGBAR
        .iter()
        .find(|b| b.art == "etb")
        .expect("ETB-Eintrag ist beantragbar");
    let jetzt = crate::zeit::jetzt();
    let client_id = uuid::Uuid::new_v4().to_string();
    let daten = json!({
        "typ": typ.as_str(),
        "inhalt": inhalt,
        "von": von,
        "an": an,
        "ereigniszeit": ereigniszeit.unwrap_or(&jetzt),
        "client_id": client_id,
    });
    // Ohne Verweise sind die Daten beim Führer und hier dieselben (LLH-1641, E5).
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO spiegel_antrag (einsatz_id, art, methode, pfad_vorlage, daten, daten_lokal, \
         benutzer_id, client_id, erfasst_at, geaendert_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) \
         RETURNING id",
    )
    .bind(einsatz_id)
    .bind(b.art)
    .bind(b.methode)
    .bind(b.pfad)
    .bind(daten.to_string())
    .bind(daten.to_string())
    .bind(benutzer_id)
    .bind(&client_id)
    .bind(&jetzt)
    .bind(&jetzt)
    .fetch_one(&mut *conn)
    .await?;
    super::takt::wecken();
    Ok(id)
}

fn antrag_antwort(id: i64, zustand: &str) -> Response {
    (
        StatusCode::ACCEPTED,
        axum::Json(json!({ "antrag": { "id": id, "zustand": zustand } })),
    )
        .into_response()
}

/// Die offenen Anträge an Einsätze, die das Gegenüber dieser Kopplung führt, die ältesten zuerst
/// und höchstens [`ANTRAEGE_BYTES_MAX`] (mindestens einer); dazu ihre Größe im Paket, die vor
/// den Lieferungen vom Budget abgeht.
pub async fn offene_antraege(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    meldend: bool,
) -> Result<(Vec<Antrag>, usize), AppError> {
    #[allow(clippy::type_complexity)]
    let zeilen: Vec<(
        i64,
        String,
        String,
        String,
        String,
        String,
        String,
        i64,
        Option<String>,
        String,
        i64,
        String,
        Option<String>,
    )> = sqlx::query_as(
        "SELECT a.id, s.fremde_kennung, a.art, a.methode, a.pfad_vorlage, a.pfad_parameter, \
             a.daten, a.benutzer_id, a.client_id, a.erfasst_at, o.id, b.anzeigename, \
             a.daten_lokal \
             FROM spiegel_antrag a JOIN einsatz_spiegel s ON s.einsatz_id = a.einsatz_id \
             JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id \
             JOIN benutzer b ON b.id = a.benutzer_id \
             WHERE o.kopplung_id = ? AND o.widerrufen_at IS NULL AND s.beendet_at IS NULL \
             AND a.zustand IN ('ausstehend', 'zugestellt') ORDER BY a.id LIMIT ?",
    )
    .bind(kopplung_id)
    .bind(ANTRAEGE_MAX as i64)
    .fetch_all(&mut *conn)
    .await?;
    let mut antraege = Vec::with_capacity(zeilen.len());
    let mut bytes = 0usize;
    for (
        id,
        kennung,
        art,
        methode,
        pfad,
        parameter,
        daten,
        benutzer,
        client_id,
        erfasst,
        ko,
        name,
        daten_lokal,
    ) in zeilen
    {
        let ursprung = antrag_ursprung(conn, &art, &pfad, &methode, daten_lokal.as_deref()).await?;
        let gegen_id = if meldend {
            abbildung::stammdaten_fremd(conn, ko, StammdatenArt::Konto, benutzer).await?
        } else {
            None
        };
        let gegen_id = match gegen_id {
            Some(g) => Some(g),
            None => abbildung::stellvertreter_fremd(conn, kopplung_id, benutzer).await?,
        };
        antraege.push(Antrag {
            id,
            kennung,
            art,
            methode,
            pfad_vorlage: pfad,
            pfad_parameter: serde_json::from_str(&parameter).unwrap_or_default(),
            daten: serde_json::from_str(&daten).unwrap_or(Value::Null),
            konto: KontoAngabe {
                id: benutzer,
                anzeigename: name,
                gegen_id,
                ursprung: abbildung::konto_ursprung(conn, benutzer).await?,
            },
            client_id,
            erfasst_at: erfasst,
            ursprung,
        });
        let groesse = antraege
            .last()
            .and_then(|a| serde_json::to_vec(a).ok())
            .map_or(0, |v| v.len());
        if bytes + groesse > ANTRAEGE_BYTES_MAX && antraege.len() > 1 {
            antraege.pop();
            break;
        }
        bytes += groesse;
    }
    Ok((antraege, bytes))
}

/// Nach einem gelungenen Abgleich: die gesendeten Anträge sind zugestellt.
pub async fn markiere_zugestellt(conn: &mut SqliteConnection, ids: &[i64]) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE spiegel_antrag SET zustand = 'zugestellt', geaendert_at = ? \
         WHERE zustand = 'ausstehend' AND id IN (SELECT value FROM json_each(?))",
    )
    .bind(crate::zeit::jetzt())
    .bind(serde_json::to_string(ids).unwrap_or_else(|_| "[]".into()))
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Übernimmt Quittungen des Führers; liefert die Spiegel, deren Anträge sich geändert haben
/// (Live-Ereignis: die Antragsliste am Spiegel gleicht sich ab, auch ohne neue Zeile).
pub async fn quittungen_uebernehmen(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    quittungen: &[AntragQuittung],
) -> Result<Vec<i64>, AppError> {
    let mut einsaetze = Vec::new();
    for q in quittungen.iter().take(ANTRAEGE_MAX) {
        let zustand = match q.ergebnis.as_str() {
            "uebernommen" => "uebernommen",
            _ => "abgelehnt",
        };
        let geaendert: Option<i64> = sqlx::query_scalar(
            "UPDATE spiegel_antrag SET zustand = ?, grund = ?, ergebnis_art = ?, \
             ergebnis_schluessel = ?, geaendert_at = ? \
             WHERE id = ? AND zustand IN ('ausstehend', 'zugestellt') \
             AND einsatz_id IN (SELECT s.einsatz_id FROM einsatz_spiegel s \
                 JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id \
                 WHERE o.kopplung_id = ?) RETURNING einsatz_id",
        )
        .bind(zustand)
        .bind(
            q.grund
                .as_deref()
                .map(|g| g.chars().take(GRUND_MAX).collect::<String>()),
        )
        .bind(&q.ergebnis_art)
        .bind(&q.ergebnis_schluessel)
        .bind(crate::zeit::jetzt())
        .bind(q.id)
        .bind(kopplung_id)
        .fetch_optional(&mut *conn)
        .await?;
        if geaendert.is_some() {
            // Eine nachgereichte Erfassung der Bruchstelle folgt ihrem Antrag (LLH-1646).
            super::bruchstelle::quittung_uebernehmen(
                conn,
                q.id,
                zustand == "abgelehnt",
                q.ergebnis_schluessel.as_deref(),
                q.grund.as_deref(),
            )
            .await?;
        }
        if let Some(e) = geaendert {
            if !einsaetze.contains(&e) {
                einsaetze.push(e);
            }
        }
    }
    Ok(einsaetze)
}

// ── Beim Führer ──────────────────────────────────────────────────────────────────────────────

/// Grund einer Ablehnung, wenn das Konto am Führer kein Mitglied des Einsatzes ist (LLH-2183).
pub const NICHT_MITGLIED: &str = "Konto ist am Führer nicht Mitglied des Einsatzes.";

fn abgelehnt(id: i64, grund: &str) -> AntragQuittung {
    AntragQuittung {
        id,
        ergebnis: "abgelehnt".into(),
        grund: Some(grund.into()),
        ergebnis_art: None,
        ergebnis_schluessel: None,
    }
}

/// Führt einen Antrag aus (D11). `None`: vorübergehend gescheitert (5xx), die Gegenseite stellt
/// erneut zu. Eine zweite Zustellung bekommt dieselbe Quittung, ohne erneut auszuführen.
pub async fn ausfuehren(
    pool: &SqlitePool,
    router: &Router,
    kopplung: &KopplungZeile,
    meldend: bool,
    a: &Antrag,
) -> Result<Option<AntragQuittung>, AppError> {
    let fingerabdruck = format!(
        "{}|{}|{}",
        a.art,
        a.client_id.as_deref().unwrap_or(""),
        a.erfasst_at
    );
    let gespeichert: Option<(String, String)> = sqlx::query_as(
        "SELECT quittung, fingerabdruck FROM spiegel_antrag_eingang \
         WHERE kopplung_id = ? AND fremde_antrag_id = ?",
    )
    .bind(kopplung.id)
    .bind(a.id)
    .fetch_optional(pool)
    .await?;
    if let Some((q, f)) = &gespeichert {
        if *f == fingerabdruck {
            return Ok(serde_json::from_str(q).ok());
        }
    }
    let mut ausgefuehrt = None;
    let quittung =
        match ausfuehren_innen(pool, router, kopplung, meldend, a, &mut ausgefuehrt).await? {
            Some(q) => q,
            None => return Ok(None),
        };
    crate::write_retry!(pool, |conn| {
        // Eine andere Erfassung unter derselben Nummer (Spiegel wiederhergestellt) ersetzt den
        // alten Eingang.
        let eingang_neu = sqlx::query(
            "INSERT INTO spiegel_antrag_eingang (kopplung_id, fremde_antrag_id, fingerabdruck, \
             quittung, erstellt_at) VALUES (?, ?, ?, ?, ?) \
             ON CONFLICT (kopplung_id, fremde_antrag_id) DO UPDATE SET \
             fingerabdruck = excluded.fingerabdruck, quittung = excluded.quittung, \
             erstellt_at = excluded.erstellt_at, gemeldet_at = NULL \
             WHERE spiegel_antrag_eingang.fingerabdruck <> excluded.fingerabdruck",
        )
        .bind(kopplung.id)
        .bind(a.id)
        .bind(&fingerabdruck)
        .bind(serde_json::to_string(&quittung).unwrap_or_default())
        .bind(crate::zeit::jetzt())
        .execute(&mut *conn)
        .await?
        .rows_affected();
        // Prüfspur beim Führer (LLH-2183): welche Instanz beantragt hat, als welches Konto. Nur
        // wenn dieser Lauf den Eingang geschrieben hat: eine gleichzeitige zweite Zustellung
        // desselben Antrags findet ihn schon vor und hinterlässt keine zweite Spur.
        if let (Some((einsatz_id, konto)), true, 1) =
            (ausgefuehrt, quittung.ergebnis == "uebernommen", eingang_neu)
        {
            sqlx::query(
                "INSERT INTO spiegel_antrag_herkunft (einsatz_id, art, ergebnis_art, \
                 ergebnis_schluessel, benutzer_id, gegenueber_kennung, gegenueber_name, \
                 kopplung_art, fremde_antrag_id, ausgefuehrt_at) \
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(einsatz_id)
            .bind(&a.art)
            .bind(&quittung.ergebnis_art)
            .bind(&quittung.ergebnis_schluessel)
            .bind(konto)
            .bind(&kopplung.gegenueber_kennung)
            .bind(&kopplung.gegenueber_name)
            .bind(kopplung.art().as_str())
            .bind(a.id)
            .bind(crate::zeit::jetzt())
            .execute(&mut *conn)
            .await?;
        }
        Ok(())
    })?;
    Ok(Some(quittung))
}

/// Ursprungskennungen der Verweise auf Stammdaten im Body eines Antrags, aus der Erfassung mit
/// den eigenen Kennungen (LLH-1497, design.md D5).
async fn antrag_ursprung(
    conn: &mut SqliteConnection,
    art: &str,
    pfad: &str,
    methode: &str,
    daten_lokal: Option<&str>,
) -> Result<std::collections::BTreeMap<String, String>, AppError> {
    let mut aus = std::collections::BTreeMap::new();
    let Some(b) = BEANTRAGBAR
        .iter()
        .find(|b| b.art == art && b.pfad == pfad && b.methode == methode)
    else {
        return Ok(aus);
    };
    let Some(mut daten) = daten_lokal.and_then(|d| serde_json::from_str::<Value>(d).ok()) else {
        return Ok(aus);
    };
    for v in b.body_verweise {
        let AntragZiel::Stammdaten(ziel) = v.ziel else {
            continue;
        };
        let mut werte = Vec::new();
        jeder_wert(&mut daten, v.pfad, &mut werte);
        if let Some(id) = werte.first().and_then(|w| w.as_i64()) {
            if let Some(u) = abbildung::ursprung(conn, ziel, id).await? {
                aus.insert(v.pfad.to_string(), u);
            }
        }
    }
    Ok(aus)
}

async fn ausfuehren_innen(
    pool: &SqlitePool,
    router: &Router,
    kopplung: &KopplungZeile,
    meldend: bool,
    a: &Antrag,
    // Einsatz und Konto, sobald der Antrag zum Router geht (für die Prüfspur, LLH-2183).
    ausgefuehrt: &mut Option<(i64, i64)>,
) -> Result<Option<AntragQuittung>, AppError> {
    let Some(b) = BEANTRAGBAR
        .iter()
        .find(|b| b.art == a.art && b.pfad == a.pfad_vorlage && b.methode == a.methode)
    else {
        return Ok(Some(abgelehnt(a.id, "Unbekannte Art des Antrags.")));
    };
    // Nur Einsätze, die hier geführt werden und deren Org der Kopplung zugeordnet ist.
    let einsatz: Option<(i64, i64, i64)> = sqlx::query_as(
        "SELECT e.id, o.id, e.org_id FROM einsatz e JOIN instanz_kopplung_org o ON o.org_id = e.org_id \
         WHERE e.kennung = ? AND e.spiegel = 0 AND o.kopplung_id = ? AND o.widerrufen_at IS NULL",
    )
    .bind(&a.kennung)
    .bind(kopplung.id)
    .fetch_optional(pool)
    .await?;
    let Some((einsatz_id, kopplung_org_id, org_id)) = einsatz else {
        // Hier ein Spiegel desselben Einsatzes: Die Führung wechselt gerade (LLH-1641, E5). Keine
        // Quittung, damit der Antragsteller erneut zustellt oder ihn selbst ausführt, sobald er
        // führt.
        let spiegel: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM einsatz WHERE kennung = ? AND spiegel = 1)",
        )
        .bind(&a.kennung)
        .fetch_one(pool)
        .await?;
        if spiegel {
            return Ok(None);
        }
        return Ok(Some(abgelehnt(a.id, "Führung liegt nicht hier.")));
    };
    let mut conn = pool.acquire().await?;
    // Die Kennung beim Führer zählt nur von der meldenden Seite einer Standardkopplung: nur sie
    // kennt sie ehrlich über die Herkunft der Stammdaten (LLH-2183, INST-09).
    let gegen_id = a
        .konto
        .gegen_id
        .filter(|_| super::abgleich::is_gegenueber_meldend(kopplung));
    let konto = match gegen_id {
        Some(g) => Some(g),
        None if meldend => {
            abbildung::stammdaten_lokal(
                &mut conn,
                kopplung_org_id,
                StammdatenArt::Konto,
                a.konto.id,
            )
            .await?
        }
        None => None,
    };
    // Über die Ursprungskennung (LLH-1497): dasselbe Konto aus derselben Quelle.
    let konto = match (konto, &a.konto.ursprung) {
        (Some(k), _) => Some(k),
        (None, Some(u)) => {
            abbildung::nach_ursprung(&mut conn, org_id, StammdatenArt::Konto, u).await?
        }
        (None, None) => None,
    };
    let konto: Option<i64> = match konto {
        Some(k) => {
            sqlx::query_scalar(
                "SELECT b.id FROM benutzer b WHERE b.id = ? AND b.aktiv = 1 AND b.org_id = ? \
             AND NOT EXISTS (SELECT 1 FROM spiegel_konto sk WHERE sk.benutzer_id = b.id)",
            )
            .bind(k)
            .bind(org_id)
            .fetch_optional(&mut *conn)
            .await?
        }
        None => None,
    };
    let Some(konto) = konto else {
        return Ok(Some(abgelehnt(a.id, "Konto am Führer unbekannt.")));
    };
    // Zweite Schranke vor dem Router: ein Antrag wirkt nur als Mitglied des Einsatzes, auch wenn
    // eine künftige beantragbare Route die Einsatzrolle nicht verlangte (LLH-2183).
    let mitglied: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM einsatz_mitgliedschaft \
         WHERE einsatz_id = ? AND benutzer_id = ?)",
    )
    .bind(einsatz_id)
    .bind(konto)
    .fetch_one(&mut *conn)
    .await?;
    if !mitglied {
        return Ok(Some(abgelehnt(a.id, NICHT_MITGLIED)));
    }
    let mut daten = a.daten.clone();
    // Direktkopplung (LLH-1497): Stammdaten kommen mit den Kennungen des Antragstellers, allein
    // die Ursprungskennung zählt.
    let vor_ort = kopplung.art() == crate::instanz::InstanzKopplungArt::VorOrt;
    if meldend || vor_ort {
        for v in b.body_verweise {
            let AntragZiel::Stammdaten(art) = v.ziel else {
                continue;
            };
            let ursprung = a.ursprung.get(v.pfad);
            let mut werte = Vec::new();
            jeder_wert(&mut daten, v.pfad, &mut werte);
            for w in werte {
                if let Some(id) = w.as_i64() {
                    let lokal = if vor_ort {
                        None
                    } else {
                        abbildung::stammdaten_lokal(&mut conn, kopplung_org_id, art, id).await?
                    };
                    let lokal = match (lokal, ursprung) {
                        (Some(l), _) => Some(l),
                        (None, Some(u)) => {
                            abbildung::nach_ursprung(&mut conn, org_id, art, u).await?
                        }
                        (None, None) => None,
                    };
                    *w = lokal.map_or(Value::Null, Value::from);
                }
            }
        }
    }
    drop(conn);
    let mut uri = b.pfad.replace("{id}", &einsatz_id.to_string());
    for (name, wert) in &a.pfad_parameter {
        let text = match wert {
            Value::String(s) => s.clone(),
            w => w.to_string(),
        };
        if text
            .chars()
            .any(|c| !c.is_ascii_alphanumeric() && c != '-' && c != '_')
        {
            return Ok(Some(abgelehnt(a.id, BEZUG_ENTFERNT)));
        }
        uri = uri.replace(&format!("{{{name}}}"), &text);
    }
    if uri.contains('{') {
        return Ok(Some(abgelehnt(a.id, BEZUG_ENTFERNT)));
    }
    let mut anfrage = axum::http::Request::builder()
        .method(b.methode)
        .uri(uri)
        .header(axum::http::header::CONTENT_TYPE, "application/json")
        .body(axum::body::Body::from(daten.to_string()))
        .map_err(|e| AppError::Internal(e.to_string()))?;
    anfrage.extensions_mut().insert(AntragAkteur::neu(konto));
    *ausgefuehrt = Some((einsatz_id, konto));
    let antwort = router
        .clone()
        .oneshot(anfrage)
        .await
        .map_err(|e| AppError::Internal(format!("{e:?}")))?;
    let status = antwort.status();
    let rumpf = axum::body::to_bytes(antwort.into_body(), 1024 * 1024)
        .await
        .unwrap_or_default();
    let wert: Value = serde_json::from_slice(&rumpf).unwrap_or(Value::Null);
    if status.is_server_error() {
        tracing::warn!(antrag = a.id, %status, "Antrag beim Führer vorübergehend gescheitert");
        return Ok(None);
    }
    if status.is_success() {
        let feld = b
            .ergebnis_feld
            .split('.')
            .filter(|t| !t.is_empty())
            .try_fold(&wert, |w, t| w.get(t));
        let schluessel = feld.filter(|_| !b.ergebnis_feld.is_empty()).and_then(|v| {
            v.as_i64()
                .map(|i| i.to_string())
                .or(v.as_str().map(str::to_string))
        });
        return Ok(Some(AntragQuittung {
            id: a.id,
            ergebnis: "uebernommen".into(),
            grund: None,
            ergebnis_art: schluessel.as_ref().map(|_| b.ergebnis.to_string()),
            ergebnis_schluessel: schluessel,
        }));
    }
    let grund = if status == StatusCode::NOT_FOUND {
        BEZUG_ENTFERNT.to_string()
    } else {
        wert.get("error")
            .and_then(Value::as_str)
            .unwrap_or("Abgelehnt.")
            .to_string()
    };
    Ok(Some(abgelehnt(a.id, &grund)))
}

/// Führt offene Anträge an Einsätze aus, die diese Instanz jetzt selbst führt (LLH-1641, E5): Sie
/// gingen als Spiegel an den alten Führer und kamen nicht mehr zurück. Mit der Erfassung in den
/// eigenen Kennungen (`daten_lokal`); `client_id` schützt vor einer zweiten Zeile, falls der alte
/// Führer den Antrag schon ausgeführt hatte. Liefert die Einsätze, deren Anträge sich änderten.
pub async fn fuehre_eigene_aus(pool: &SqlitePool, router: &Router) -> Result<Vec<i64>, AppError> {
    #[allow(clippy::type_complexity)]
    let offen: Vec<(i64, i64, String, String, String, String, Option<String>, String, i64)> =
        sqlx::query_as(
            "SELECT a.id, a.einsatz_id, a.art, a.methode, a.pfad_vorlage, a.pfad_lokal, \
             a.daten_lokal, a.daten, a.benutzer_id FROM spiegel_antrag a \
             JOIN einsatz e ON e.id = a.einsatz_id \
             WHERE e.spiegel = 0 AND a.zustand IN ('ausstehend', 'zugestellt') ORDER BY a.id LIMIT ?",
        )
        .bind(ANTRAEGE_MAX as i64)
        .fetch_all(pool)
        .await?;
    let mut einsaetze = Vec::new();
    for (id, einsatz_id, art, methode, pfad, pfad_lokal, daten_lokal, daten, benutzer) in offen {
        let b = BEANTRAGBAR
            .iter()
            .find(|b| b.art == art && b.pfad == pfad && b.methode == methode);
        // Ein Antrag ohne eigene Erfassung (vor LLH-1641 gestellt) geht mit den Daten für
        // den Führer, wenn darin keine Kennung steht: Dann sind sie hier dieselben.
        let daten_lokal = daten_lokal.or_else(|| {
            b.filter(|b| ohne_kennungen(b, &pfad_lokal, &daten))
                .map(|_| daten)
        });
        let ergebnis = match (b, daten_lokal) {
            (Some(b), Some(daten)) => {
                eigen_ausfuehren(router, b, id, einsatz_id, &pfad_lokal, daten, benutzer).await?
            }
            _ => Some(Err("Führung gewechselt; bitte neu erfassen.".to_string())),
        };
        let Some(ergebnis) = ergebnis else { continue };
        crate::write_retry!(pool, |conn| {
            match &ergebnis {
                // Die Zeile steht jetzt hier; der Antrag hat nichts mehr zu sagen.
                Ok(()) => {
                    sqlx::query("DELETE FROM spiegel_antrag WHERE id = ?")
                        .bind(id)
                        .execute(&mut *conn)
                        .await?;
                }
                Err(grund) => {
                    sqlx::query(
                        "UPDATE spiegel_antrag SET zustand = 'abgelehnt', grund = ?, \
                         geaendert_at = ? WHERE id = ?",
                    )
                    .bind(grund.chars().take(GRUND_MAX).collect::<String>())
                    .bind(crate::zeit::jetzt())
                    .bind(id)
                    .execute(&mut *conn)
                    .await?;
                }
            }
            Ok(())
        })?;
        if !einsaetze.contains(&einsatz_id) {
            einsaetze.push(einsatz_id);
        }
    }
    Ok(einsaetze)
}

/// Trägt ein Antrag keine Kennung in Pfad und Body? Dann gelten seine Daten beim Führer und
/// hier gleich.
fn ohne_kennungen(b: &Beantragbar, pfad_lokal: &str, daten: &str) -> bool {
    let pfad_leer = serde_json::from_str::<serde_json::Map<String, Value>>(pfad_lokal)
        .is_ok_and(|m| m.is_empty());
    let Ok(wert) = serde_json::from_str::<Value>(daten) else {
        return false;
    };
    pfad_leer
        && b.body_verweise.iter().all(|v| {
            let mut kopie = wert.clone();
            let mut werte = Vec::new();
            jeder_wert(&mut kopie, v.pfad, &mut werte);
            werte.iter().all(|w| w.is_null())
        })
}

/// Ein eigener Antrag über den Router. `None`: vorübergehend gescheitert (5xx) oder wieder als
/// Antrag angenommen (202).
async fn eigen_ausfuehren(
    router: &Router,
    b: &Beantragbar,
    antrag_id: i64,
    einsatz_id: i64,
    pfad_lokal: &str,
    daten: String,
    benutzer: i64,
) -> Result<Option<Result<(), String>>, AppError> {
    let parameter: serde_json::Map<String, Value> =
        serde_json::from_str(pfad_lokal).unwrap_or_default();
    let mut uri = b.pfad.replace("{id}", &einsatz_id.to_string());
    for (name, wert) in &parameter {
        let text = match wert {
            Value::String(s) => s.clone(),
            w => w.to_string(),
        };
        if text
            .chars()
            .any(|c| !c.is_ascii_alphanumeric() && c != '-' && c != '_')
        {
            return Ok(Some(Err(BEZUG_ENTFERNT.into())));
        }
        uri = uri.replace(&format!("{{{name}}}"), &text);
    }
    if uri.contains('{') {
        return Ok(Some(Err(BEZUG_ENTFERNT.into())));
    }
    let mut anfrage = axum::http::Request::builder()
        .method(b.methode)
        .uri(uri)
        .header(axum::http::header::CONTENT_TYPE, "application/json")
        .body(axum::body::Body::from(daten))
        .map_err(|e| AppError::Internal(e.to_string()))?;
    anfrage.extensions_mut().insert(AntragAkteur::neu(benutzer));
    let antwort = router
        .clone()
        .oneshot(anfrage)
        .await
        .map_err(|e| AppError::Internal(format!("{e:?}")))?;
    let status = antwort.status();
    if status.is_server_error() {
        tracing::warn!(%status, "Eigener Antrag nach Führungswechsel vorübergehend gescheitert");
        return Ok(None);
    }
    let rumpf = axum::body::to_bytes(antwort.into_body(), 1024 * 1024)
        .await
        .unwrap_or_default();
    let wert: Value = serde_json::from_slice(&rumpf).unwrap_or(Value::Null);
    if status == StatusCode::ACCEPTED {
        // Die Führung ist inzwischen wieder gewechselt, und die Route hat einen Antrag
        // angenommen. Ist es dieser (gleiche `client_id`), bleibt er und geht an den Führer.
        // Ist es ein neuer, ersetzt der den alten.
        let neu = wert.pointer("/antrag/id").and_then(Value::as_i64);
        return Ok(if neu == Some(antrag_id) {
            None
        } else {
            Some(Ok(()))
        });
    }
    if status.is_success() {
        return Ok(Some(Ok(())));
    }
    Ok(Some(Err(if status == StatusCode::NOT_FOUND {
        BEZUG_ENTFERNT.to_string()
    } else {
        wert.get("error")
            .and_then(Value::as_str)
            .unwrap_or("Abgelehnt.")
            .to_string()
    })))
}

/// Quittungen, die der Führer als meldende Seite noch mitgeben muss.
pub async fn offene_quittungen(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<Vec<AntragQuittung>, AppError> {
    let zeilen: Vec<String> = sqlx::query_scalar(
        "SELECT quittung FROM spiegel_antrag_eingang \
         WHERE kopplung_id = ? AND gemeldet_at IS NULL ORDER BY fremde_antrag_id LIMIT ?",
    )
    .bind(kopplung_id)
    .bind(ANTRAEGE_MAX as i64)
    .fetch_all(&mut *conn)
    .await?;
    Ok(zeilen
        .iter()
        .filter_map(|q| serde_json::from_str(q).ok())
        .collect())
}

/// Eine Quittung ist angekommen, wenn die Gegenseite den Antrag nicht mehr schickt.
pub async fn markiere_gemeldet(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    gesendet: &[i64],
    noch_offen: &[i64],
) -> Result<(), AppError> {
    let erledigt: Vec<i64> = gesendet
        .iter()
        .filter(|id| !noch_offen.contains(id))
        .copied()
        .collect();
    sqlx::query(
        "UPDATE spiegel_antrag_eingang SET gemeldet_at = ? \
         WHERE kopplung_id = ? AND fremde_antrag_id IN (SELECT value FROM json_each(?))",
    )
    .bind(crate::zeit::jetzt())
    .bind(kopplung_id)
    .bind(serde_json::to_string(&erledigt).unwrap_or_else(|_| "[]".into()))
    .execute(&mut *conn)
    .await?;
    Ok(())
}

// ── Anzeige am Spiegel ───────────────────────────────────────────────────────────────────────

/// Ein Antrag, wie die Person ihn am Spiegel sieht (Spec `spiegel-antraege`).
#[derive(Debug, Clone, serde::Serialize, utoipa::ToSchema)]
pub struct SpiegelAntragAnzeige {
    pub id: i64,
    /// Art wie in der Offline-Warteschlange (`etb`, `sichtung`, …).
    pub art: String,
    /// `ausstehend`, `zugestellt`, `uebernommen` (Zeile noch nicht im Spiegel) oder `abgelehnt`.
    pub zustand: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grund: Option<String>,
    pub erfasst_at: String,
    /// Pfadparameter mit den Kennungen dieser Instanz (etwa `pid` der Person).
    #[schema(value_type = Object)]
    pub ziel: Value,
    /// Die erfassten Daten (Kennungen der führenden Instanz).
    #[schema(value_type = Object)]
    pub daten: Value,
}

/// Die eigenen Anträge eines Spiegels, die noch etwas zu sagen haben: offene, abgelehnte und
/// übernommene, deren Zeile der Spiegel noch nicht hat.
pub async fn liste(
    pool: &SqlitePool,
    einsatz_id: i64,
    benutzer_id: i64,
) -> Result<Vec<SpiegelAntragAnzeige>, AppError> {
    let zeilen: Vec<(i64, String, String, Option<String>, String, String, String)> =
        sqlx::query_as(
            "SELECT a.id, a.art, a.zustand, a.grund, a.erfasst_at, a.pfad_lokal, a.daten \
         FROM spiegel_antrag a WHERE a.einsatz_id = ? AND a.benutzer_id = ? \
         AND (a.zustand <> 'uebernommen' OR (a.ergebnis_schluessel IS NOT NULL AND NOT EXISTS ( \
             SELECT 1 FROM spiegel_herkunft h WHERE h.einsatz_id = a.einsatz_id \
             AND h.art = a.ergebnis_art AND h.fremder_schluessel = a.ergebnis_schluessel))) \
         ORDER BY a.id",
        )
        .bind(einsatz_id)
        .bind(benutzer_id)
        .fetch_all(pool)
        .await?;
    Ok(zeilen
        .into_iter()
        .map(
            |(id, art, zustand, grund, erfasst_at, ziel, daten)| SpiegelAntragAnzeige {
                id,
                art,
                zustand,
                grund,
                erfasst_at,
                ziel: serde_json::from_str(&ziel).unwrap_or(Value::Null),
                daten: serde_json::from_str(&daten).unwrap_or(Value::Null),
            },
        )
        .collect())
}

/// Verwirft einen eigenen, abgelehnten Antrag; sonst 404.
pub async fn verwerfen(
    pool: &SqlitePool,
    einsatz_id: i64,
    benutzer_id: i64,
    antrag_id: i64,
) -> Result<(), AppError> {
    let geloescht = crate::write_retry!(pool, |conn| {
        Ok(sqlx::query(
            "DELETE FROM spiegel_antrag WHERE id = ? AND einsatz_id = ? AND benutzer_id = ? \
             AND zustand = 'abgelehnt'",
        )
        .bind(antrag_id)
        .bind(einsatz_id)
        .bind(benutzer_id)
        .execute(&mut *conn)
        .await?
        .rows_affected())
    })?;
    if geloescht == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// Frist abgelehnter Anträge (Spec `spiegel-antraege`, wie die Offline-Warteschlange).
pub const ABGELEHNT_TAGE: i64 = 30;

/// Höchstlänge eines Ablehnungsgrunds, der hier gespeichert wird (Zeichen).
pub const GRUND_MAX: usize = 500;

// ── Nach der Verwahrung (LLH-1648) ───────────────────────────────────────────────────────────

/// Ein abgelehnter Antrag an einem Einsatz, der kein Spiegel mehr ist: der Hub hat ihn in
/// Verwahrung genommen (`lebensende::umwandeln`). Das Hinweisband am Spiegel gibt es dann nicht
/// mehr, und nach der Schonfrist liest ein Mitglied den Einsatz nicht mehr. Die Person sieht ihre
/// abgelehnten Anträge deshalb einsatzübergreifend, bis [`ABGELEHNT_TAGE`] vorbei sind.
#[derive(Debug, Clone, serde::Serialize, utoipa::ToSchema)]
pub struct AbgelehnterAntragAnzeige {
    pub id: i64,
    pub einsatz_id: i64,
    /// Nummer und Stichwort des Einsatzes; Lagedaten trägt der Antrag nicht.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub einsatznummer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stichwort: Option<String>,
    /// Art wie in der Offline-Warteschlange (`etb`, `sichtung`, …).
    pub art: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grund: Option<String>,
    pub erfasst_at: String,
    /// Bis dahin bleibt der Antrag (30 Tage nach der Ablehnung); danach räumt ihn der Purge.
    pub frist_bis: String,
    /// Die erfassten Daten (Kennungen der führenden Instanz).
    #[schema(value_type = Object)]
    pub daten: Value,
}

/// Die abgelehnten Anträge eines Kontos an Einsätzen ohne Spiegel, ältester zuerst. Ohne
/// Einsatz-Lese-Gate: der Antrag ist Buchführung des Kontos, keine Einsatzdaten (wie
/// [`verwerfen`]). Ein gelöschter Einsatz (Tombstone) und eine abgelaufene Frist fallen heraus.
pub async fn abgelehnte_ohne_spiegel(
    pool: &SqlitePool,
    benutzer_id: i64,
) -> Result<Vec<AbgelehnterAntragAnzeige>, AppError> {
    let grenze =
        crate::zeit::formatiere_utc(chrono::Utc::now() - chrono::Duration::days(ABGELEHNT_TAGE));
    #[allow(clippy::type_complexity)]
    let zeilen: Vec<(
        i64,
        i64,
        Option<String>,
        Option<String>,
        String,
        Option<String>,
        String,
        String,
        String,
    )> = sqlx::query_as(
        "SELECT a.id, a.einsatz_id, e.einsatznummer_intern, e.stichwort, a.art, a.grund, \
                a.erfasst_at, a.geaendert_at, a.daten \
         FROM spiegel_antrag a JOIN einsatz e ON e.id = a.einsatz_id \
         WHERE a.benutzer_id = ? AND a.zustand = 'abgelehnt' AND a.geaendert_at >= ? \
           AND e.geloescht_at IS NULL \
           AND NOT EXISTS (SELECT 1 FROM einsatz_spiegel s WHERE s.einsatz_id = a.einsatz_id) \
         ORDER BY a.geaendert_at, a.id",
    )
    .bind(benutzer_id)
    .bind(grenze)
    .fetch_all(pool)
    .await?;
    Ok(zeilen
        .into_iter()
        .map(
            |(
                id,
                einsatz_id,
                einsatznummer,
                stichwort,
                art,
                grund,
                erfasst_at,
                abgelehnt,
                daten,
            )| {
                let frist_bis = crate::zeit::parse_utc(&abgelehnt)
                    .map(|t| {
                        crate::zeit::formatiere_utc(t + chrono::Duration::days(ABGELEHNT_TAGE))
                    })
                    .unwrap_or(abgelehnt);
                AbgelehnterAntragAnzeige {
                    id,
                    einsatz_id,
                    einsatznummer: einsatznummer.filter(|n| !n.trim().is_empty()),
                    stichwort: stichwort.filter(|s| !s.trim().is_empty()),
                    art,
                    grund,
                    erfasst_at,
                    frist_bis,
                    daten: serde_json::from_str(&daten).unwrap_or(Value::Null),
                }
            },
        )
        .collect())
}

/// Verwirft einen eigenen, abgelehnten Antrag an einem Einsatz ohne Spiegel; sonst 404. Am
/// Spiegel bleibt [`verwerfen`] mit dem Einsatz im Pfad zuständig.
pub async fn verwerfen_ohne_spiegel(
    pool: &SqlitePool,
    benutzer_id: i64,
    antrag_id: i64,
) -> Result<(), AppError> {
    let geloescht = crate::write_retry!(pool, |conn| {
        Ok(sqlx::query(
            "DELETE FROM spiegel_antrag WHERE id = ? AND benutzer_id = ? AND zustand = 'abgelehnt' \
             AND NOT EXISTS (SELECT 1 FROM einsatz_spiegel s \
                             WHERE s.einsatz_id = spiegel_antrag.einsatz_id)",
        )
        .bind(antrag_id)
        .bind(benutzer_id)
        .execute(&mut *conn)
        .await?
        .rows_affected())
    })?;
    if geloescht == 0 {
        return Err(AppError::NotFound);
    }
    Ok(())
}

/// Räumt abgelehnte Anträge nach [`ABGELEHNT_TAGE`] und übernommene, deren Zeile der Spiegel hat.
pub async fn aufraeumen(pool: &SqlitePool) -> Result<u64, AppError> {
    let grenze =
        crate::zeit::formatiere_utc(chrono::Utc::now() - chrono::Duration::days(ABGELEHNT_TAGE));
    let a = sqlx::query(
        "DELETE FROM spiegel_antrag WHERE (zustand = 'abgelehnt' AND geaendert_at < ?) \
         OR (zustand = 'uebernommen' AND (ergebnis_schluessel IS NULL OR EXISTS ( \
             SELECT 1 FROM spiegel_herkunft h WHERE h.einsatz_id = spiegel_antrag.einsatz_id \
             AND h.art = spiegel_antrag.ergebnis_art \
             AND h.fremder_schluessel = spiegel_antrag.ergebnis_schluessel)))",
    )
    .bind(grenze)
    .execute(pool)
    .await?
    .rows_affected();
    Ok(a)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    /// Ein Eintreffen mit Einheitsvorlage nennt deren Ursprungskennung aus der Erfassung mit den
    /// eigenen Kennungen (LLH-1497, design.md D5).
    #[tokio::test]
    async fn ein_eintreffen_nennt_den_ursprung_seiner_einheitsvorlage() {
        let pool = crate::db::test_pool().await;
        crate::auth::bootstrap::bootstrap_admin(&pool, "Org", "admin", Some("startpw12"))
            .await
            .unwrap();
        crate::instanz::identitaet::load_or_create(&pool)
            .await
            .unwrap();
        let ich: String = sqlx::query_scalar("SELECT kennung FROM instanz_identitaet")
            .fetch_one(&pool)
            .await
            .unwrap();
        let b = BEANTRAGBAR.iter().find(|b| b.art == "eintreffen").unwrap();
        let mut conn = pool.acquire().await.unwrap();
        let u = antrag_ursprung(
            &mut conn,
            b.art,
            b.pfad,
            b.methode,
            Some(r#"{"kraft": {"objekt_typ": "einheit", "objekt_id": 3}, "vorlage": {"vorlage_id": 12}}"#),
        )
        .await
        .unwrap();
        assert_eq!(u.get("vorlage.vorlage_id"), Some(&format!("{ich}/12")));
        assert_eq!(u.len(), 1, "nur Stammdaten, keine Einsatzzeilen: {u:?}");
        // Ohne Erfassung mit eigenen Kennungen (älterer Antrag) keine Angabe.
        let leer = antrag_ursprung(&mut conn, b.art, b.pfad, b.methode, None)
            .await
            .unwrap();
        assert!(leer.is_empty());
    }

    /// Am Spiegel trägt genau die Positivliste des Erfassungs-Gates (ADR-0072) das Recht
    /// `Erfassen`: POST auf ETB und Meldungen (LLH-2008). Eine weitere Route mit `Erfassen` ließe
    /// die Mitarbeit dort beantragen, was sie am Führer nicht darf.
    #[test]
    fn nur_etb_und_meldung_sind_mit_erfassungsrecht_beantragbar() {
        let erfassen: BTreeSet<(&str, &str)> = BEANTRAGBAR
            .iter()
            .filter(|b| b.recht == Antragsrecht::Erfassen)
            .map(|b| (b.methode, b.pfad))
            .collect();
        assert_eq!(
            erfassen,
            BTreeSet::from([
                ("POST", "/api/incidents/{id}/etb"),
                ("POST", "/api/incidents/{id}/reports"),
            ])
        );
    }

    /// Jede beantragbare Art sagt, wo ihre Route die Erfassungszeit annimmt (oder dass sie keine
    /// braucht); eine neue Art ohne Eintrag landete beim Führer mit der Zeit der Ausführung.
    #[test]
    fn jede_beantragbare_art_nennt_ihre_erfassungszeit() {
        let arten: BTreeSet<&str> = BEANTRAGBAR.iter().map(|b| b.art).collect();
        let genannt: BTreeSet<&str> = ERFASSUNGSZEIT.iter().map(|(a, _)| *a).collect();
        assert_eq!(arten, genannt);
    }

    /// Jede Art der Offline-Warteschlange ist beantragbar oder mit Grund ausgenommen (Spec
    /// `spiegel-antraege`, „Neue vormerkbare Erfassungen werden eingeordnet“). Die ETB-Erfassung
    /// hat eine eigene Warteschlange und heißt hier `etb`.
    #[test]
    fn jede_vormerkbare_art_ist_eingeordnet() {
        let wurzel = concat!(env!("CARGO_MANIFEST_DIR"), "/../..");
        let queue = std::fs::read_to_string(format!("{wurzel}/frontend/src/offline/queue.ts"))
            .expect("queue.ts");
        let person =
            std::fs::read_to_string(format!("{wurzel}/frontend/src/offline/personEintrag.ts"))
                .expect("personEintrag.ts");
        let mut arten: BTreeSet<String> = BTreeSet::new();
        let typ = &queue[queue.find("export type OfflineSchreibaktion").unwrap()..];
        let typ = &typ[..typ.find("PersonEintragAktion;").unwrap()];
        for teil in typ.split("art: '").skip(1) {
            arten.insert(teil.split('\'').next().unwrap().to_string());
        }
        let liste = &person[person.find("PERSON_EINTRAG_ARTEN = [").unwrap()..];
        let liste = &liste[..liste.find(']').unwrap()];
        for teil in liste.split('\'').skip(1).step_by(2) {
            arten.insert(teil.to_string());
        }
        arten.insert("etb".into());
        let bekannt: BTreeSet<String> = BEANTRAGBAR
            .iter()
            .map(|b| b.art.to_string())
            .chain(NICHT_BEANTRAGBAR.iter().map(|(a, _)| a.to_string()))
            .collect();
        assert_eq!(
            arten, bekannt,
            "BEANTRAGBAR/NICHT_BEANTRAGBAR passen nicht zur Warteschlange"
        );
    }

    /// Jede beantragbare Art trägt eine `client_id` (LLH-1630). Stürzt der Führer nach der
    /// Ausführung und vor dem Speichern der Quittung ab, kommt der Antrag wieder; die Route
    /// erkennt ihn dann an der `client_id` wie ein Replay der Warteschlange (ADR-0008) und legt
    /// nichts zweimal an. Eine Art ohne `client_id` bräuchte eine andere Sicherung.
    #[test]
    fn jede_beantragbare_art_traegt_eine_client_id() {
        let ohne: Vec<&str> = BEANTRAGBAR
            .iter()
            .filter(|b| b.client_id.is_none())
            .map(|b| b.art)
            .collect();
        assert!(ohne.is_empty(), "beantragbar ohne client_id: {ohne:?}");
    }

    /// Jede Routenvorlage gibt es im Router, und ihre Pfadparameter sind abgebildet.
    #[test]
    fn jede_vorlage_steht_im_router_und_jeder_parameter_ist_abgebildet() {
        let app = std::fs::read_to_string(concat!(
            concat!(env!("CARGO_MANIFEST_DIR"), "/../.."),
            "/src/app.rs"
        ))
        .expect("app.rs");
        for b in BEANTRAGBAR {
            assert!(
                app.contains(&format!("\"{}\"", b.pfad)),
                "{} fehlt im Router",
                b.pfad
            );
            for teil in b.pfad.split('{').skip(1) {
                let name = teil.split('}').next().unwrap();
                assert!(
                    name == "id" || b.pfad_verweise.iter().any(|(n, _)| *n == name),
                    "{}: Parameter {name} ohne Ziel",
                    b.pfad
                );
            }
            for (_, t) in b.pfad_verweise {
                assert!(
                    super::super::art::kategorie(t).is_some(),
                    "{t} wird nicht gespiegelt"
                );
            }
        }
    }

    #[test]
    fn werte_am_pfad_auch_in_listen() {
        let mut v = json!({"a": {"b": 1}, "l": [{"x": 2}, {"x": 3}], "p": [4, 5]});
        let mut werte = Vec::new();
        jeder_wert(&mut v, "l[].x", &mut werte);
        for w in werte {
            *w = Value::from(w.as_i64().unwrap() * 10);
        }
        let mut werte = Vec::new();
        jeder_wert(&mut v, "p[]", &mut werte);
        assert_eq!(werte.len(), 2);
        assert_eq!(v["l"], json!([{"x": 20}, {"x": 30}]));
        let mut werte = Vec::new();
        jeder_wert(&mut v, "a.b", &mut werte);
        assert_eq!(werte.len(), 1);
    }
}
