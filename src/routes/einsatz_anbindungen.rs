//! Freigabe eines Einsatzes für Maschinenzugänge durch die Einsatzleitung (LLH-1638, ADR-0113,
//! Spec `maschinenzugang`, „Einsatzbezogenes Lesen braucht die Freigabe der Einsatzleitung“).
//!
//! Das Paneel „Anbindungen“ der Seite „Geräte“ liest und schaltet hier. Die Zugänge legt der
//! System-Admin an (`routes::anbindungen`); welchen Einsatz ein Zugang liest, entscheidet die
//! Einsatzleitung. Je Zugang ist das höchstens einer: Einschalten an einem zweiten Einsatz stellt
//! um (`public_api::freigabe`).
//!
//! Wie das Lagebild für Externe gilt die Freigabe an jeder Instanz, die den Einsatz hat, geführt
//! oder als Spiegel: Fremdsysteme kommen am Hub an, ein vom ELW geführter Einsatz liegt dort als
//! Spiegel. Der ETB-Eintrag geht am Spiegel als Antrag an den Führer
//! ([`super::leitung_freigabe`]). Herleitung:
//! `openspec/changes/archive/2026-11-12-f658d8o6-lage-fuer-maschinenzugaenge/design.md` (D4, D5).

use super::leitung_freigabe::{
    etb_vermerken, fordere_freigabe_moeglich, im_tx_aktiv, SpiegelEintrag,
};
use crate::app::AppState;
use crate::einsatz::kontext::EinsatzLesezugriff;
use crate::error::AppError;
use crate::extract::PfadParam;
use crate::live::LiveHub;
use crate::public_api::freigabe::{self, AnbindungFreigabe, FreigabeWirkung};
use axum::extract::State;
use axum::Json;
use sqlx::{SqliteConnection, SqlitePool};

async fn liste_fuer(
    state: &AppState,
    org_id: i64,
    einsatz_id: i64,
) -> Result<Json<Vec<AnbindungFreigabe>>, AppError> {
    let mut conn = state.pool.acquire().await?;
    Ok(Json(
        freigabe::list_fuer_einsatz(&mut conn, org_id, einsatz_id, &crate::zeit::jetzt()).await?,
    ))
}

/// GET /api/incidents/{id}/integrations — die Maschinenzugänge der Org, für die sich ein Einsatz
/// freigeben lässt, aus Sicht dieses Einsatzes. Nur mit `incident:sharing` (LLH-2282; mitgeliefert
/// nur die Einsatzleitung).
pub async fn liste(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
) -> Result<Json<Vec<AnbindungFreigabe>>, AppError> {
    ctx.fordere_recht(crate::einsatz::recht::EinsatzRecht::Sharing)?;
    liste_fuer(&state, ctx.einsatz.org_id, ctx.einsatz.id).await
}

/// Hält ein früherer Einsatz hier als Spiegel her und nimmt er Anträge an? `None`: geführt.
async fn spiegel_lage(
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
async fn is_in_fuehrung(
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

/// Vermerkt im ETB eines Einsatzes, der nicht der des Handlers ist (der frühere beim Umstellen),
/// was mit seiner Freigabe geschah. Geführt: Systemeintrag. Als Spiegel: Antrag an den Führer,
/// aber nur, wenn der Abgleich läuft und die Person dort zur Führung gehört; sonst lehnte der
/// Führer den Antrag ab, und er bliebe als abgelehnt stehen.
async fn im_frueheren_vermerken(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    von: i64,
    von_name: &str,
    an: &str,
    text: &str,
) -> Result<Option<i64>, AppError> {
    match spiegel_lage(conn, einsatz_id).await? {
        None => etb_vermerken(conn, einsatz_id, None, von, text).await,
        Some(false) => Ok(None),
        Some(true) => {
            if !is_in_fuehrung(conn, einsatz_id, von).await? {
                return Ok(None);
            }
            etb_vermerken(
                conn,
                einsatz_id,
                Some(SpiegelEintrag { von: von_name, an }),
                von,
                text,
            )
            .await
        }
    }
}

/// PUT /api/incidents/{id}/integrations/{zid}/grant — der Zugang liest ab jetzt diesen Einsatz.
/// Las er einen anderen, endet dessen Freigabe; beide ETBs nennen das. Idempotent.
pub async fn freigeben(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
    PfadParam((_eid, zugang_id)): PfadParam<(i64, String)>,
) -> Result<Json<Vec<AnbindungFreigabe>>, AppError> {
    fordere_freigabe_moeglich(&ctx)?;
    let einsatz_id = ctx.einsatz.id;
    let org_id = ctx.einsatz.org_id;
    let spiegel = ctx.einsatz.spiegel.spiegel_ist;
    let von = ctx.benutzer.id;
    let name = ctx.benutzer.anzeigename.clone();
    let jetzt = crate::zeit::jetzt();
    let (etb_ids, abgeloest) = crate::write_retry!(&state.pool, |conn| {
        // Der Extractor sah den Stand vor der Transaktion; ein Abschluss oder eine
        // Führungsübergabe dazwischen darf keine Freigabe hinterlassen.
        im_tx_aktiv(conn, einsatz_id, spiegel).await?;
        let zugang = freigabe::load_freigebbar(conn, org_id, &zugang_id, &jetzt).await?;
        if spiegel && freigabe::is_am_hub_erlaubt(&zugang) {
            return Err(AppError::Conflict(freigabe::SPIEGEL_MELDUNGEN_GRUND.into()));
        }
        let mut etb_ids = Vec::new();
        let mut abgeloest = None;
        match freigabe::freigeben_tx(conn, &zugang.id, einsatz_id, von).await? {
            FreigabeWirkung::Keine => {}
            wirkung => {
                let text = format!(
                    "Einsatz für die Anbindung „{}“ freigegeben von {name}.",
                    zugang.name
                );
                let am_spiegel = spiegel.then_some(SpiegelEintrag {
                    von: &name,
                    an: &zugang.name,
                });
                if let Some(id) = etb_vermerken(conn, einsatz_id, am_spiegel, von, &text).await? {
                    etb_ids.push((einsatz_id, id));
                }
                if let FreigabeWirkung::Abgeloest { vorher } = wirkung {
                    abgeloest = Some(vorher);
                    let text = format!(
                        "Anbindung „{}“ liest jetzt einen anderen Einsatz (umgestellt von \
                         {name}).",
                        zugang.name
                    );
                    if let Some(id) =
                        im_frueheren_vermerken(conn, vorher, von, &name, &zugang.name, &text)
                            .await?
                    {
                        etb_ids.push((vorher, id));
                    }
                }
            }
        }
        Ok((etb_ids, abgeloest))
    })?;
    for (einsatz_id, etb_id) in etb_ids {
        state.live.publiziere(einsatz_id, etb_id);
    }
    // Am früheren Einsatz sind die offenen Vorschläge des Zugangs damit verfallen (LLH-2180).
    if let Some(vorher) = abgeloest {
        state
            .live
            .publiziere_einsatz(vorher, crate::live::LiveEvent::MeldungVorschlag);
    }
    liste_fuer(&state, org_id, einsatz_id).await
}

/// DELETE /api/incidents/{id}/integrations/{zid}/grant — der Zugang liest diesen Einsatz nicht
/// mehr. Idempotent; das ETB nennt nur die Wirkung.
pub async fn freigabe_beenden(
    State(state): State<AppState>,
    ctx: EinsatzLesezugriff,
    PfadParam((_eid, zugang_id)): PfadParam<(i64, String)>,
) -> Result<Json<Vec<AnbindungFreigabe>>, AppError> {
    fordere_freigabe_moeglich(&ctx)?;
    let einsatz_id = ctx.einsatz.id;
    let org_id = ctx.einsatz.org_id;
    let spiegel = ctx.einsatz.spiegel.spiegel_ist;
    let von = ctx.benutzer.id;
    let name = ctx.benutzer.anzeigename.clone();
    let etb_id = crate::write_retry!(&state.pool, |conn| {
        im_tx_aktiv(conn, einsatz_id, spiegel).await?;
        // Auch ein Zugang, der inzwischen widerrufen oder abgelaufen ist, lässt sich ausschalten;
        // nur ein fremder ist 404.
        let zugang = crate::public_api::zugang::laden_in_org(conn, org_id, &zugang_id)
            .await?
            .ok_or(AppError::NotFound)?;
        if !freigabe::beenden_tx(conn, &zugang.id, einsatz_id).await? {
            return Ok(None);
        }
        // Abgleich beendet: das Ende muss trotzdem gelten, nur der Antrag entfällt. Sonst läse
        // der Zugang den Spiegel weiter, solange er aktiv ist.
        if spiegel && !crate::instanz::spiegel::antrag::abgleich_laeuft_tx(conn, einsatz_id).await?
        {
            return Ok(None);
        }
        let text = format!(
            "Freigabe für die Anbindung „{}“ beendet von {name}.",
            zugang.name
        );
        let am_spiegel = spiegel.then_some(SpiegelEintrag {
            von: &name,
            an: &zugang.name,
        });
        etb_vermerken(conn, einsatz_id, am_spiegel, von, &text).await
    })?;
    if let Some(etb_id) = etb_id {
        state.live.publiziere(einsatz_id, etb_id);
    }
    // Offene Vorschläge des Zugangs sind mit dem Ende verfallen (LLH-2180); auch ohne Wirkung
    // gesendet, das Neuladen ist billig.
    state
        .live
        .publiziere_einsatz(einsatz_id, crate::live::LiveEvent::MeldungVorschlag);
    liste_fuer(&state, org_id, einsatz_id).await
}

/// Beendet die Freigabe eines Zugangs, weil ein Admin ihn widerrufen oder ihm den letzten
/// Lese-Scope mit Einsatzbezug entzogen hat (design.md D5). Führt die Instanz den gelesenen
/// Einsatz, nennt dessen ETB den Vorgang mit `text`; liegt er als Spiegel vor, steht er allein
/// in der Admin-Spur: ein Admin ohne Rolle im Einsatz ist kein Absender, den der Führer annähme.
/// Liefert Einsatz und ETB-Eintrag für den Live-Kanal.
pub(crate) async fn freigabe_entziehen_tx(
    conn: &mut SqliteConnection,
    zugang_id: &str,
    von: i64,
    text: &str,
) -> Result<Option<(i64, i64)>, AppError> {
    let Some(einsatz_id) = freigabe::delete_fuer_zugang_tx(conn, zugang_id).await? else {
        return Ok(None);
    };
    if spiegel_lage(conn, einsatz_id).await?.is_some() {
        return Ok(None);
    }
    Ok(etb_vermerken(conn, einsatz_id, None, von, text)
        .await?
        .map(|etb_id| (einsatz_id, etb_id)))
}

/// ETB-Text zum Ende einer Freigabe durch das verstrichene „gültig bis“ ihres Zugangs.
pub(crate) fn ablauf_text(name: &str) -> String {
    format!(
        "Die Freigabe dieses Einsatzes für die Anbindung „{name}“ ist mit deren Ablauf beendet."
    )
}

/// Eine Freigabe, deren Zugang abgelaufen ist.
#[derive(sqlx::FromRow)]
struct AbgelaufeneFreigabe {
    einsatz_id: i64,
    name: String,
    gueltig_bis: String,
    /// Wer freigegeben hat, sonst wer den Zugang angelegt hat; `None`, wenn beide Konten fehlen.
    von: Option<i64>,
}

/// Was [`ablauf_beenden_tx`] beendet hat.
pub(crate) struct AblaufEnde {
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
pub(crate) async fn ablauf_beenden_tx(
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
pub(crate) fn ablauf_verteilen(live: &LiveHub, ende: &AblaufEnde) {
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
