//! Bewegungen eines Verbrauchsguts (LLH-2535, Entwurf
//! `docs/superpowers/specs/2026-12-08-poya35au-material-im-feld-design.md`, „Server“).
//!
//! „Entnehmen“ und „Zurücklegen“ buchen eine Menge, nie einen Stand: der Server rechnet
//! `ausgegeben ± menge` in der Schreibtransaktion. Zwei Arbeitsplätze am selben Posten addieren
//! sich so, und eine Warteschlange ohne Netz kann später nachbuchen. Jede Bewegung steht als
//! Zeile in `einsatz_material_bewegung`; dieselbe `client_id` bucht im Einsatz nur einmal.

use super::{EinsatzMaterialAnzeige, MaterialArt};
use crate::error::AppError;
use crate::wire_enum::wire_enum;
use serde::Serialize;
use sqlx::SqliteConnection;
use utoipa::ToSchema;

/// Längste `client_id` (wie bei der Verpflegungsausgabe, LFH-688).
pub const CLIENT_ID_MAX: usize = 64;

wire_enum! {
    /// Art einer Bewegung: `issue` = entnommen (Ausgabe steigt), `return` = zurückgelegt (sinkt).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum MaterialMovementKind {
        Issue => "issue",
        Return => "return",
    }
}

/// Eine gebuchte Bewegung. Zeiten im Wire-Format `JJJJ-MM-TT HH:MM:SS` (UTC): `recorded_at` ist
/// die Zeit am Gerät (nach der Serveruhr gekappt), `booked_at` die Buchung beim Server.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct MaterialMovement {
    pub id: i64,
    pub kind: MaterialMovementKind,
    pub quantity: i64,
    /// Ausgegebene Menge des Postens vor und nach dieser Bewegung.
    pub issued_before: i64,
    pub issued_after: i64,
    pub recorded_at: String,
    pub booked_at: String,
    pub client_id: Option<String>,
}

/// Antwort von `POST …/material/{em_id}/movements`: die Bewegung und der Posten danach (bei einem
/// Replay der Posten, wie er jetzt steht).
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct MaterialMovementResult {
    pub movement: MaterialMovement,
    pub material: EinsatzMaterialAnzeige,
}

/// Wie viele Bewegungen `GET …/material/{em_id}/movements` höchstens liefert („Letzte Buchungen“
/// der Zählseite am Gerät, LLH-2536).
pub const LETZTE_MAX: i64 = 20;

/// Eine Bewegung für „Letzte Buchungen“ (LLH-2536): wann, wie viel und von welchem Konto (am Gerät
/// dessen Bezeichnung, sonst der Anzeigename der Person). `recorded_at` im Wire-Format wie
/// [`MaterialMovement`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct MaterialMovementEntry {
    pub id: i64,
    pub kind: MaterialMovementKind,
    pub quantity: i64,
    pub recorded_at: String,
    pub booked_by: String,
}

/// Die jüngsten Bewegungen eines Postens im Einsatz, neueste zuerst (Erfassungszeit, dann
/// Buchungsfolge), höchstens [`LETZTE_MAX`].
pub async fn list_letzte(
    pool: &sqlx::SqlitePool,
    einsatz_id: i64,
    em_id: i64,
) -> Result<Vec<MaterialMovementEntry>, AppError> {
    let zeilen: Vec<(i64, String, i64, String, String)> = sqlx::query_as(
        "SELECT b.id, b.art, b.menge, b.erfasst_at, u.anzeigename \
         FROM einsatz_material_bewegung b JOIN benutzer u ON u.id = b.gebucht_von \
         WHERE b.einsatz_id = ? AND b.einsatz_material_id = ? \
         ORDER BY b.erfasst_at DESC, b.id DESC LIMIT ?",
    )
    .bind(einsatz_id)
    .bind(em_id)
    .bind(LETZTE_MAX)
    .fetch_all(pool)
    .await?;
    zeilen
        .into_iter()
        .map(|(id, art, menge, erfasst_at, von)| {
            let kind = MaterialMovementKind::parse(&art)
                .ok_or_else(|| AppError::Internal(format!("Unbekannte Bewegung «{art}»")))?;
            Ok(MaterialMovementEntry {
                id,
                kind,
                quantity: menge,
                recorded_at: erfasst_at,
                booked_by: von,
            })
        })
        .collect()
}

/// Was die Route geprüft übergibt.
#[derive(Debug, Clone, Copy)]
pub struct BewegungEingabe<'a> {
    pub kind: MaterialMovementKind,
    pub menge: i64,
    /// Erfassungszeit, schon über `support::meldezeitpunkt` gekappt.
    pub erfasst_at: &'a str,
    pub client_id: Option<&'a str>,
    pub gebucht_von: i64,
}

type Zeile = (
    i64,
    i64,
    String,
    i64,
    i64,
    i64,
    String,
    String,
    Option<String>,
);

fn aus_zeile(z: Zeile) -> Result<(i64, MaterialMovement), AppError> {
    let (id, em_id, art, menge, vorher, nachher, erfasst_at, gebucht_at, client_id) = z;
    let kind = MaterialMovementKind::parse(&art)
        .ok_or_else(|| AppError::Internal(format!("Unbekannte Bewegung «{art}»")))?;
    Ok((
        em_id,
        MaterialMovement {
            id,
            kind,
            quantity: menge,
            issued_before: vorher,
            issued_after: nachher,
            recorded_at: erfasst_at,
            booked_at: gebucht_at,
            client_id,
        },
    ))
}

/// Die gespeicherte Bewegung mit dieser `client_id` im Einsatz samt ihrem Posten. Einsatzgebunden:
/// dieselbe `client_id` in einem anderen Einsatz findet nichts. Läuft auf dem Pool (Vorab-Lookup
/// der Route) wie in der Transaktion.
pub async fn load_by_client_id<'e, E: sqlx::SqliteExecutor<'e>>(
    ex: E,
    einsatz_id: i64,
    client_id: &str,
) -> Result<Option<(i64, MaterialMovement)>, AppError> {
    let zeile: Option<Zeile> = sqlx::query_as(
        "SELECT id, einsatz_material_id, art, menge, ausgegeben_vorher, ausgegeben_nachher, \
             erfasst_at, gebucht_at, client_id FROM einsatz_material_bewegung \
         WHERE einsatz_id = ? AND client_id = ?",
    )
    .bind(einsatz_id)
    .bind(client_id)
    .fetch_optional(ex)
    .await?;
    zeile.map(aus_zeile).transpose()
}

/// Ein Replay gilt nur für DIESELBE Bewegung: derselbe Posten, dieselbe Art, dieselbe Menge.
/// Sonst 422 (der gespeicherte Zusammenhang verbietet die Aktion, wie bei der Verpflegungsausgabe
/// an einem anderen Zeitfenster): die fremde Bewegung zurückzugeben behauptete eine Buchung, die
/// der Client so nicht geschickt hat.
pub fn check_replay(
    gespeichert: (i64, MaterialMovement),
    em_id: i64,
    kind: MaterialMovementKind,
    menge: i64,
) -> Result<MaterialMovement, AppError> {
    let (posten, bewegung) = gespeichert;
    if posten == em_id && bewegung.kind == kind && bewegung.quantity == menge {
        Ok(bewegung)
    } else {
        Err(AppError::UnprocessableEntity(
            "client_id gehört zu einer anderen Bewegung".into(),
        ))
    }
}

/// Bucht eine Bewegung: prüft den Posten (404 fremd oder unbekannt, 409 beendet, 422 Gerät),
/// dann die Menge gegen den Stand IN der Transaktion (409 „mehr als übrig“ bzw. „mehr zurück als
/// ausgegeben“: ein anderer Platz kann inzwischen gebucht haben), schreibt die Ausgabe und die
/// Bewegung. Jede Ablehnung schreibt nichts. Den ETB-Eintrag und die Live-Meldungen setzt die
/// Route.
pub async fn buchen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    em_id: i64,
    eingabe: BewegungEingabe<'_>,
) -> Result<MaterialMovement, AppError> {
    super::disposition_repo::require_aktiv_tx(conn, einsatz_id, em_id).await?;
    let (art, menge, ausgegeben): (String, i64, i64) = sqlx::query_as(
        "SELECT art, menge, ausgegeben FROM einsatz_material WHERE id = ? AND einsatz_id = ?",
    )
    .bind(em_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)?;
    let art = MaterialArt::try_from(art).map_err(AppError::Internal)?;
    if art != MaterialArt::Verbrauchsgut {
        return Err(AppError::UnprocessableEntity(
            "Entnehmen und Zurücklegen gibt es nur für Verbrauchsgut".into(),
        ));
    }
    let nachher = naechste_ausgabe(eingabe.kind, menge, ausgegeben, eingabe.menge)?;
    sqlx::query("UPDATE einsatz_material SET ausgegeben = ? WHERE id = ? AND einsatz_id = ?")
        .bind(nachher)
        .bind(em_id)
        .bind(einsatz_id)
        .execute(&mut *conn)
        .await?;
    let zeile: Zeile = sqlx::query_as(
        "INSERT INTO einsatz_material_bewegung (einsatz_id, einsatz_material_id, art, menge, \
             ausgegeben_vorher, ausgegeben_nachher, erfasst_at, gebucht_von, client_id) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) \
         RETURNING id, einsatz_material_id, art, menge, ausgegeben_vorher, ausgegeben_nachher, \
             erfasst_at, gebucht_at, client_id",
    )
    .bind(einsatz_id)
    .bind(em_id)
    .bind(eingabe.kind.as_str())
    .bind(eingabe.menge)
    .bind(ausgegeben)
    .bind(nachher)
    .bind(eingabe.erfasst_at)
    .bind(eingabe.gebucht_von)
    .bind(eingabe.client_id)
    .fetch_one(&mut *conn)
    .await?;
    Ok(aus_zeile(zeile)?.1)
}

/// Die Ausgabe nach der Bewegung, oder 409 mit dem, was der Stand noch zulässt.
pub fn naechste_ausgabe(
    kind: MaterialMovementKind,
    menge: i64,
    ausgegeben: i64,
    bewegt: i64,
) -> Result<i64, AppError> {
    match kind {
        MaterialMovementKind::Issue => {
            let rest = menge - ausgegeben;
            if bewegt > rest {
                return Err(AppError::Conflict(if rest == 0 {
                    "Nichts mehr übrig".into()
                } else {
                    format!("Nur noch {rest} von {menge} übrig")
                }));
            }
            Ok(ausgegeben + bewegt)
        }
        MaterialMovementKind::Return => {
            if bewegt > ausgegeben {
                return Err(AppError::Conflict(if ausgegeben == 0 {
                    "Nichts ausgegeben".into()
                } else {
                    format!("Nur {ausgegeben} ausgegeben")
                }));
            }
            Ok(ausgegeben - bewegt)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn grund(e: Result<i64, AppError>) -> String {
        match e {
            Err(AppError::Conflict(m)) => m,
            other => panic!("409 erwartet, war {other:?}"),
        }
    }

    #[test]
    fn naechste_ausgabe_rechnet_relativ_und_prueft_den_stand() {
        use MaterialMovementKind::{Issue, Return};
        assert_eq!(naechste_ausgabe(Issue, 50, 12, 3).unwrap(), 15);
        assert_eq!(naechste_ausgabe(Issue, 50, 12, 38).unwrap(), 50);
        assert_eq!(naechste_ausgabe(Return, 50, 12, 12).unwrap(), 0);
        assert_eq!(
            grund(naechste_ausgabe(Issue, 50, 12, 39)),
            "Nur noch 38 von 50 übrig"
        );
        assert_eq!(
            grund(naechste_ausgabe(Issue, 50, 50, 1)),
            "Nichts mehr übrig"
        );
        assert_eq!(
            grund(naechste_ausgabe(Return, 50, 12, 13)),
            "Nur 12 ausgegeben"
        );
        assert_eq!(
            grund(naechste_ausgabe(Return, 50, 0, 1)),
            "Nichts ausgegeben"
        );
    }

    #[test]
    fn art_roundtrip() {
        for k in [MaterialMovementKind::Issue, MaterialMovementKind::Return] {
            assert_eq!(MaterialMovementKind::parse(k.as_str()), Some(k));
        }
        assert_eq!(MaterialMovementKind::parse("Issue"), None);
    }
}
