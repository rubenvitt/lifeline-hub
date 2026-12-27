//! Weitergeben aus einem Bereitstellungsraum an eine Einheit im selben Raum (LLH-2537, Entwurf
//! `docs/superpowers/specs/2026-12-08-poya35au-material-im-feld-design.md`, „Weitergeben am BR“).
//!
//! Fachlich ein Aufteilen mit Ort = Einheit; geht die ganze Menge, wechselt nur der Ort (keine
//! zweite Zeile). Quelle ist immer ein Posten an einem Bereitstellungsraum, Ziel eine aktive
//! Einheit, die gerade in genau diesem Raum steht (`einsatz_einheit.aktueller_br_id`). Für ein
//! gekoppeltes BR-Gerät prüft die Route vorher, dass der Raum der eigene ist (404).

use super::disposition_repo;
use super::ort::{self, MaterialOrt, OrtPatch};
use super::{EinsatzMaterialAnzeige, MaterialArt};
use crate::error::AppError;
use sqlx::SqliteConnection;

/// Ergebnis einer Weitergabe, für ETB und Antwort.
#[derive(Debug, Clone)]
pub struct Weitergabe {
    /// Der Posten im Raum danach; `None`, wenn die ganze Menge gewandert ist.
    pub im_raum: Option<EinsatzMaterialAnzeige>,
    /// Der Posten bei der Einheit (bei der ganzen Menge die bisherige Zeile).
    pub bei_einheit: EinsatzMaterialAnzeige,
    pub br_id: i64,
    pub einheit_id: i64,
    /// Menge des Postens vor der Weitergabe.
    pub menge_vorher: i64,
}

/// Warum eine Einheit kein Ziel ist; die Route macht daraus 403 (Gerät) oder 422 (Person).
pub const NICHT_IM_RAUM: &str = "Die Einheit steht nicht in diesem Bereitstellungsraum";

/// Der Raum eines Postens: fremde Zeile 404, an keinem Bereitstellungsraum 422. „Beendet“ (409)
/// prüft der Schreibweg.
pub async fn raum_des_postens_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    em_id: i64,
) -> Result<i64, AppError> {
    match ort::load_ort_tx(conn, einsatz_id, em_id).await? {
        Some(MaterialOrt::Bereitstellungsraum(br)) => Ok(br),
        _ => Err(AppError::UnprocessableEntity(
            "Weitergeben geht nur aus einem Bereitstellungsraum".into(),
        )),
    }
}

/// Ob die Einheit aktiv ist und gerade im Raum `br_id` steht. Fremd oder unbekannt 404,
/// aufgelöst 409 (wie jedes Ziel, [`ort::require_ziel_tx`]).
pub async fn einheit_im_raum_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einheit_id: i64,
    br_id: i64,
) -> Result<bool, AppError> {
    crate::einheit::repo::require_aktiv_tx(conn, einsatz_id, einheit_id).await?;
    let raum: Option<i64> = sqlx::query_scalar(
        "SELECT aktueller_br_id FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?",
    )
    .bind(einheit_id)
    .bind(einsatz_id)
    .fetch_one(&mut *conn)
    .await?;
    Ok(raum == Some(br_id))
}

/// Gibt `menge` des Postens an die Einheit weiter. Vorbedingungen (Raum des Postens, Einheit im
/// Raum) prüft die Route mit [`raum_des_postens_tx`] und [`einheit_im_raum_tx`] in derselben
/// Transaktion. Mehr als der Rest → 409 „Nur noch X von Y übrig“ (wie `bewegung`); ganze Menge
/// ohne Ausgabe → nur Ortswechsel, sonst Aufteilen ([`disposition_repo::teile_auf_tx`], das auch
/// Geräte und bestimmte Stücke ablehnt).
pub async fn weitergeben_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    em_id: i64,
    menge: i64,
    br_id: i64,
    einheit_id: i64,
) -> Result<Weitergabe, AppError> {
    let vorher = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
    let rest = vorher.menge - vorher.ausgegeben;
    let ziel = MaterialOrt::Einheit(einheit_id);
    let ganz = menge == vorher.menge && vorher.ausgegeben == 0;
    if !ganz && menge > rest {
        return Err(AppError::Conflict(format!(
            "Nur noch {rest} von {} übrig",
            vorher.menge
        )));
    }
    if ganz || vorher.art == MaterialArt::Geraet {
        // Ein Gerät ist ein Stück: es wandert ganz oder gar nicht.
        if !ganz {
            return Err(AppError::UnprocessableEntity(
                "Ein Gerät wandert nur ganz".into(),
            ));
        }
        ort::set_ort_tx(conn, einsatz_id, em_id, Some(ziel)).await?;
        let bei_einheit = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
        return Ok(Weitergabe {
            im_raum: None,
            bei_einheit,
            br_id,
            einheit_id,
            menge_vorher: vorher.menge,
        });
    }
    let (neu_id, _) = disposition_repo::teile_auf_tx(
        conn,
        einsatz_id,
        em_id,
        menge,
        OrtPatch {
            einheit_id: Some(Some(einheit_id)),
            ..OrtPatch::default()
        },
    )
    .await?;
    let im_raum = disposition_repo::load_anzeige_tx(conn, einsatz_id, em_id, true).await?;
    let bei_einheit = disposition_repo::load_anzeige_tx(conn, einsatz_id, neu_id, true).await?;
    Ok(Weitergabe {
        im_raum: Some(im_raum),
        bei_einheit,
        br_id,
        einheit_id,
        menge_vorher: vorher.menge,
    })
}
