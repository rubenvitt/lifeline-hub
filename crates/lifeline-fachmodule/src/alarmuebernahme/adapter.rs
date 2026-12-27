//! Alarme, die ein Adapter abruft (LLH-1193 Divera, LLH-1195 Postfach): gemeinsamer Weg in den
//! Alarm-Eingang.
//!
//! Eine Adapterart, die Alarme abruft ([`crate::adapter::art::AdapterArt::is_alarm`]), liefert je
//! Meldung ihre Rohdaten und die schon gedeutete Normalform ([`AdapterAlarm`]). In der Transaktion
//! des Laufs legt [`AlarmUebernahme`] jede neue Meldung wie ein Einwurf in `alarmmeldung` ab
//! (`zugang_id` = Adapter) und deutet sie über [`super::einwurf_deuten_tx`]; der Vorschlag hat
//! die Herkunft `adapter`, sein Profil ist der Code der Art. Ohne vermerkte Freigabe des
//! Aufgabenträgers am Adapter (G2) wird nur abgelegt.
//!
//! Was schon da ist, schreibt ein Lauf nicht noch einmal: eine Meldung, deren `message_id` in der
//! Ablage liegt oder deren `sequence` der Vorschlag schon übernommen hat, überspringt er. So legt
//! ein Abruf, der immer den ganzen Stand liefert (Divera), nur Änderungen ab.

use std::sync::Mutex;

use futures::future::BoxFuture;
use serde_json::Value;
use sqlx::SqliteConnection;

use super::repo::{Quelle, QuelleArt};
use super::{Alarm, Folge, Profil};
use crate::adapter::art::Uebernahme;
use crate::adapter::repo::Adapter;
use crate::error::AppError;
use crate::public_api::einwurf::ablage::{self, AlarmInhalt, ROHDATEN_MAX};

/// Eine Meldung, wie eine Alarm-Art sie abgerufen hat.
#[derive(Debug, Clone, PartialEq)]
pub struct AdapterAlarm {
    /// Die Rohdaten für die Ablage (ohne Felder, die Lifeline Hub nicht annimmt, G6).
    pub inhalt: AlarmInhalt,
    /// Die Normalform; `None`, wenn die Art nichts Brauchbares darin fand (Deutung
    /// `ungedeutet`).
    pub alarm: Option<Alarm>,
    /// Nur ablegen, wenn zu `external_id` schon ein offener Vorschlag besteht: etwa ein in der
    /// Quelle beendeter oder ein alter Alarm, der keinen neuen Vorschlag mehr ergeben soll.
    pub nur_bei_offenem_vorschlag: bool,
}

/// Baut die Rohdaten einer Meldung für die Ablage. `message_id` unterscheidet Fassungen derselben
/// Meldung (Divera: `ts_update`; Postfach: die Message-ID der Mail). Sind die Rohdaten größer als
/// [`ROHDATEN_MAX`], steht an ihrer Stelle nur ihre Größe: Gedeutet wird aus der Normalform.
pub fn inhalt(
    external_id: Option<String>,
    message_id: Option<String>,
    rohdaten: &Value,
) -> AlarmInhalt {
    let mut text = rohdaten.to_string();
    let inhalt_hash = crate::anhang::repo::sha256_hex(text.as_bytes());
    if text.len() > ROHDATEN_MAX {
        text = serde_json::json!({ "zu_gross": text.len() }).to_string();
    }
    let kuerze =
        |k: Option<String>| k.map(|k| k.chars().take(ablage::KENNUNG_MAX).collect::<String>());
    AlarmInhalt {
        external_id: kuerze(external_id),
        message_id: kuerze(message_id),
        inhalt_hash,
        rohdaten: text,
    }
}

/// Liegt die Meldung schon so vor, dass ein Lauf sie überspringt? Ja, wenn ihre `message_id`
/// schon abgelegt ist, wenn der Vorschlag zu `external_id` ihre `sequence` schon hat, oder wenn
/// sie nur zu einem offenen Vorschlag zählt und es keinen gibt.
async fn is_erledigt(
    conn: &mut SqliteConnection,
    adapter_id: &str,
    meldung: &AdapterAlarm,
) -> Result<bool, AppError> {
    let external_id = meldung.inhalt.external_id.as_deref();
    if let Some(message_id) = meldung.inhalt.message_id.as_deref() {
        let abgelegt: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM alarmmeldung WHERE zugang_id = ? AND message_id = ? \
             AND external_id IS ?",
        )
        .bind(adapter_id)
        .bind(message_id)
        .bind(external_id)
        .fetch_one(&mut *conn)
        .await?;
        if abgelegt > 0 {
            return Ok(true);
        }
    }
    let Some(external_id) = external_id else {
        return Ok(meldung.nur_bei_offenem_vorschlag);
    };
    let vorschlag: Option<(String, Option<i64>)> = sqlx::query_as(
        "SELECT zustand, letzte_sequence FROM einsatzvorschlag \
         WHERE zugang_id = ? AND external_id = ?",
    )
    .bind(adapter_id)
    .bind(external_id)
    .fetch_optional(&mut *conn)
    .await?;
    let sequence = meldung.alarm.as_ref().and_then(|a| a.sequence);
    Ok(match vorschlag {
        None => meldung.nur_bei_offenem_vorschlag,
        Some((zustand, letzte)) => {
            let bekannt = matches!((sequence, letzte), (Some(neu), Some(alt)) if neu <= alt);
            bekannt || (meldung.nur_bei_offenem_vorschlag && zustand != "offen")
        }
    })
}

/// Legt eine Meldung des Adapters ab und deutet sie, in der Transaktion des Laufs. Die Freigabe
/// liest es dort neu, damit ein gerade entfernter Vermerk sofort gilt.
pub async fn melden_tx(
    conn: &mut SqliteConnection,
    adapter: &Adapter,
    profil: Profil,
    inhalt: &AlarmInhalt,
    alarm: Option<&Alarm>,
    jetzt: &str,
) -> Result<Folge, AppError> {
    let freigegeben = crate::adapter::repo::is_freigegeben(&mut *conn, &adapter.id).await?;
    let abgelegt = ablage::ablegen(&mut *conn, adapter.org_id, &adapter.id, inhalt, jetzt).await?;
    let quelle = Quelle {
        art: QuelleArt::Adapter,
        org_id: adapter.org_id,
        zugang_id: &adapter.id,
        name: &adapter.name,
        profil,
    };
    super::einwurf_deuten_tx(conn, &quelle, freigegeben, alarm, abgelegt, jetzt).await
}

/// Die Übernahme einer Alarm-Art: legt ab und deutet, was neu ist, und meldet nach dem Commit,
/// was daraus wurde (Live-Ereignis, Hinweis an die Anlegeberechtigten, Quittungen).
pub struct AlarmUebernahme {
    profil: Profil,
    meldungen: Vec<AdapterAlarm>,
    /// Was der letzte Versuch der Übernahme ergab; bei belegter Datenbank läuft sie mehrmals.
    folgen: Mutex<Vec<Folge>>,
}

impl AlarmUebernahme {
    pub fn new(profil: Profil, meldungen: Vec<AdapterAlarm>) -> Self {
        AlarmUebernahme {
            profil,
            meldungen,
            folgen: Mutex::new(Vec::new()),
        }
    }

    fn folgen(&self) -> Vec<Folge> {
        self.folgen.lock().map(|f| f.clone()).unwrap_or_default()
    }
}

impl Uebernahme for AlarmUebernahme {
    fn anzahl(&self) -> i64 {
        self.meldungen.len() as i64
    }

    fn uebernehmen<'a>(
        &'a self,
        conn: &'a mut SqliteConnection,
        adapter: &'a Adapter,
    ) -> BoxFuture<'a, Result<i64, AppError>> {
        Box::pin(async move {
            let jetzt = crate::zeit::jetzt();
            let mut folgen = Vec::new();
            for meldung in &self.meldungen {
                if is_erledigt(&mut *conn, &adapter.id, meldung).await? {
                    continue;
                }
                let folge = melden_tx(
                    &mut *conn,
                    adapter,
                    self.profil,
                    &meldung.inhalt,
                    meldung.alarm.as_ref(),
                    &jetzt,
                )
                .await?;
                folgen.push(folge);
            }
            let n = folgen.len() as i64;
            if let Ok(mut f) = self.folgen.lock() {
                *f = folgen;
            }
            Ok(n)
        })
    }

    fn nach_commit<'a>(
        &'a self,
        pool: &'a sqlx::SqlitePool,
        live: &'a crate::live::LiveHub,
        adapter: &'a Adapter,
    ) -> BoxFuture<'a, ()> {
        Box::pin(async move {
            for folge in self.folgen() {
                super::nach_commit(pool, live, adapter.org_id, &folge).await;
            }
        })
    }
}

#[cfg(test)]
mod tests;
