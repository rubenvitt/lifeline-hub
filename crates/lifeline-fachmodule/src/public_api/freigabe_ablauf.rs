//! Ende einer Freigabe durch den Ablauf ihres Zugangs (LLH-2337, LLH-2698): aus dem Takt des
//! Erinnerungs-Planers und von den Routen der Anbindungen gemeinsam genutzt.

use crate::error::AppError;
use crate::live::LiveHub;
use crate::public_api::freigabe::{self};
use sqlx::{SqliteConnection, SqlitePool};

/// Hält ein früherer Einsatz hier als Spiegel her und nimmt er Anträge an? `None`: geführt.
pub async fn spiegel_lage(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Option<bool>, AppError> {
    let spiegel: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM einsatz_spiegel WHERE einsatz_id = ?)")
            .bind(einsatz_id)
            .fetch_one(&mut *conn)
            .await?;
    if !spiegel {
        return Ok(None);
    }
    Ok(Some(
        crate::instanz::spiegel::antrag::abgleich_laeuft_tx(conn, einsatz_id).await?,
    ))
}

/// Gehört die Person im Einsatz zur Führung (`incident:leadership`, LLH-2282)? Nur von ihr nimmt
/// der Führer einen Antrag an; sonst lehnte er ihn ab, und er bliebe als abgelehnt stehen.
pub async fn is_in_fuehrung(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
) -> Result<bool, AppError> {
    let zeile: Option<(String, Option<String>)> = sqlx::query_as(
        "SELECT einsatz_rolle, rechte FROM einsatz_mitgliedschaft \
         WHERE einsatz_id = ? AND benutzer_id = ?",
    )
    .bind(einsatz_id)
    .bind(benutzer_id)
    .fetch_optional(&mut *conn)
    .await?;
    Ok(zeile.is_some_and(|(rolle, rechte)| {
        crate::einsatz::EinsatzRolle::parse(&rolle).is_some_and(|rolle| {
            crate::einsatzrolle::rechte_der_mitgliedschaft(rolle, rechte.as_deref())
                .hat_einsatzrecht(crate::einsatz::recht::EinsatzRecht::Leadership)
        })
    }))
}

/// ETB-Text zum Ende einer Freigabe durch das verstrichene „gültig bis“ ihres Zugangs.
pub fn ablauf_text(name: &str) -> String {
    format!(
        "Die Freigabe dieses Einsatzes für die Anbindung „{name}“ ist mit deren Ablauf beendet."
    )
}

/// Eine Freigabe, deren Zugang abgelaufen ist.
#[derive(sqlx::FromRow)]
pub struct AbgelaufeneFreigabe {
    einsatz_id: i64,
    name: String,
    gueltig_bis: String,
    /// Wer freigegeben hat, sonst wer den Zugang angelegt hat; `None`, wenn beide Konten fehlen.
    von: Option<i64>,
}

/// Was [`ablauf_beenden_tx`] beendet hat.
pub struct AblaufEnde {
    pub einsatz_id: i64,
    /// Der Einsatz läuft: offene Vorschläge des Zugangs sind mit dem Ende verfallen (LLH-2180).
    pub laeuft: bool,
    /// Der ETB-Eintrag, falls hier einer entstand (geführter Einsatz); für den Live-Kanal.
    pub etb_id: Option<i64>,
}

/// Beendet die Freigabe eines Zugangs, dessen „gültig bis“ bis `jetzt` verstrichen ist (LLH-2337),
/// und nennt das Ende mit dem Zeitpunkt des Ablaufs: im ETB eines laufenden, hier geführten
/// Einsatzes als Systemeintrag; an einem Spiegel als Antrag an den Führer, im Namen der Person,
/// die freigegeben hat, wenn sie dort zur Führung gehört und der Abgleich läuft. `None`: kein
/// abgelaufener Zugang mit Freigabe, auch wenn er inzwischen verlängert oder widerrufen ist. Die
/// Prüfung steht in derselben Transaktion wie das Löschen: jeder Ablauf zählt genau einmal, und
/// eine nach einer Verlängerung neu erteilte Freigabe fällt nicht mit.
pub async fn ablauf_beenden_tx(
    conn: &mut SqliteConnection,
    zugang_id: &str,
    jetzt: &str,
) -> Result<Option<AblaufEnde>, AppError> {
    let Some(f): Option<AbgelaufeneFreigabe> = sqlx::query_as(
        "SELECT f.einsatz_id, z.name, z.gueltig_bis, \
                COALESCE(f.freigegeben_von, z.angelegt_von) AS von \
         FROM maschinenzugang_freigabe f JOIN maschinenzugang z ON z.id = f.zugang_id \
         WHERE f.zugang_id = ? AND z.zustand <> 'widerrufen' AND z.gueltig_bis IS NOT NULL \
           AND z.gueltig_bis <= ?",
    )
    .bind(zugang_id)
    .bind(jetzt)
    .fetch_optional(&mut *conn)
    .await?
    else {
        return Ok(None);
    };
    if !freigabe::beenden_tx(conn, zugang_id, f.einsatz_id).await? {
        return Ok(None);
    }
    let laeuft: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM einsatz \
         WHERE id = ? AND status = 'aktiv' AND geloescht_at IS NULL)",
    )
    .bind(f.einsatz_id)
    .fetch_one(&mut *conn)
    .await?;
    let mut ende = AblaufEnde {
        einsatz_id: f.einsatz_id,
        laeuft,
        etb_id: None,
    };
    if !laeuft {
        return Ok(Some(ende));
    }
    let Some(von) = f.von else {
        tracing::warn!(
            zugang_id,
            einsatz_id = f.einsatz_id,
            "Freigabe abgelaufen; ohne Konto für den ETB-Eintrag"
        );
        return Ok(Some(ende));
    };
    let text = ablauf_text(&f.name);
    match spiegel_lage(conn, f.einsatz_id).await? {
        None => {
            let startwert =
                crate::einsatz::einstellungen::etb_startwert(&mut *conn, f.einsatz_id).await?;
            ende.etb_id = Some(
                crate::etb::system_audit_zu_tx(
                    conn,
                    f.einsatz_id,
                    von,
                    startwert,
                    &text,
                    &f.gueltig_bis,
                )
                .await?,
            );
        }
        Some(false) => {}
        Some(true) => {
            if is_in_fuehrung(conn, f.einsatz_id, von).await? {
                let name: String =
                    sqlx::query_scalar("SELECT anzeigename FROM benutzer WHERE id = ?")
                        .bind(von)
                        .fetch_one(&mut *conn)
                        .await?;
                let eintrag = crate::instanz::spiegel::antrag::EtbAntrag {
                    typ: crate::etb::EtbTyp::Entscheidung,
                    inhalt: &text,
                    von: &name,
                    an: &f.name,
                    ereigniszeit: Some(&f.gueltig_bis),
                };
                crate::instanz::spiegel::antrag::etb_beantragen_zu_tx(
                    conn,
                    f.einsatz_id,
                    von,
                    &eintrag,
                )
                .await?;
            }
        }
    }
    Ok(Some(ende))
}

/// Verteilt das Ende einer Freigabe durch Ablauf nach dem Commit.
pub fn ablauf_verteilen(live: &LiveHub, ende: &AblaufEnde) {
    if let Some(etb_id) = ende.etb_id {
        live.publiziere(ende.einsatz_id, etb_id);
    }
    if ende.laeuft {
        live.publiziere_einsatz(ende.einsatz_id, crate::live::LiveEvent::MeldungVorschlag);
    }
}

/// Beendet die Freigaben abgelaufener Zugänge (LLH-2337), aus dem Takt des Erinnerungs-Planers
/// ([`ablauf_beenden_tx`]). Das richtet sich nach dem Zustand, nicht nach einem Zeitfenster, und
/// holt deshalb auch einen Ablauf während eines Neustarts nach. Jede Freigabe für sich: ein Fehler
/// kostet nur sie, der nächste Takt versucht sie erneut. Liefert die Zahl der beendeten Freigaben.
pub async fn abgelaufene_beenden(pool: &SqlitePool, live: &LiveHub, jetzt: &str) -> usize {
    let (n, luecken) = crate::etb::nachlauf::klammer(pool, async {
        let zugaenge: Vec<String> = match sqlx::query_scalar(
            "SELECT f.zugang_id \
             FROM maschinenzugang_freigabe f JOIN maschinenzugang z ON z.id = f.zugang_id \
             WHERE z.zustand <> 'widerrufen' AND z.gueltig_bis IS NOT NULL \
               AND z.gueltig_bis <= ? \
             ORDER BY z.gueltig_bis, f.zugang_id",
        )
        .bind(jetzt)
        .fetch_all(pool)
        .await
        {
            Ok(z) => z,
            Err(e) => {
                tracing::warn!("Abgelaufene Freigaben nicht gelesen: {e}");
                return 0;
            }
        };
        let mut n = 0;
        for zugang_id in &zugaenge {
            match crate::write_retry!(pool, |conn| {
                ablauf_beenden_tx(conn, zugang_id, jetzt).await
            }) {
                Ok(None) => {}
                Ok(Some(ende)) => {
                    n += 1;
                    ablauf_verteilen(live, &ende);
                }
                Err(e) => tracing::error!(
                    error = %e,
                    zugang_id = %zugang_id,
                    "Abgelaufene Freigabe nicht beendet"
                ),
            }
        }
        n
    })
    .await;
    if !luecken.is_empty() {
        tracing::error!("{}", crate::etb::nachlauf::melde(&luecken));
    }
    n
}
