//! Das Sprachmodell der Org für den Wortlaut gespielter Stellen (LLH-2723, Trainingsmodus 9/11,
//! ADR-0207). Der Rahmen in `lifeline-einsatz` (`uebung::spieler::wortlaut`) kennt nur den Trait
//! [`Formulierer`]; hier steht der Weg über die Anbindung `sprachmodell` der Org (ADR-0178):
//! `adapter::live::live_kontext` und `Rahmen::sprachmodell`, kein eigener Client.
//!
//! Vorbereitet wird erst beim ersten Ruf eines Takts, also nur, wenn eine Stelle wirklich etwas
//! meldet. Scheitert ein Ruf, ruft der Takt das Modell der Org [`PAUSE`] lang nicht ([`Pausen`]):
//! ohne Netz kostet das höchstens alle zwei Minuten einen Zeitdeckel. Nichts aus Vorlage oder
//! Antwort steht in einem Log.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use futures::future::BoxFuture;
use sqlx::SqlitePool;
use tokio::sync::OnceCell;

use crate::adapter::live::{live_kontext, LiveKontext};
use crate::adapter::sprachmodell::Anfrage;
use crate::adapter::sprachmodell_art::CODE;
use crate::adapter::Rahmen;
use crate::uebung::spieler::wortlaut::{self, Formulierer, Ruffehler};

/// So lange ruft der Takt das Modell einer Org nach einem Fehlschlag nicht.
pub const PAUSE: Duration = Duration::from_secs(120);

/// Pausen je Org, im Speicher des Takts (nach einem Neustart wird wieder gefragt).
#[derive(Default)]
pub struct Pausen(Mutex<HashMap<i64, Instant>>);

impl Pausen {
    /// Ob das Modell der Org gerade pausiert.
    pub fn pausiert(&self, org_id: i64) -> bool {
        let mut m = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let jetzt = Instant::now();
        m.retain(|_, bis| *bis > jetzt);
        m.contains_key(&org_id)
    }

    /// Pausiert das Modell der Org ab jetzt.
    pub fn setzen(&self, org_id: i64) {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(org_id, Instant::now() + PAUSE);
    }
}

/// Was beim ersten Ruf eines Takts vorbereitet wurde.
struct Vorbereitet {
    org_id: Option<i64>,
    kontext: Option<LiveKontext>,
}

/// Das Modell der Org eines Übungseinsatzes, für einen Takt.
pub struct OrgModell<'a> {
    pool: &'a SqlitePool,
    rahmen: &'a Rahmen,
    pausen: &'a Pausen,
    einsatz_id: i64,
    anweisung: String,
    vorbereitet: OnceCell<Vorbereitet>,
}

impl<'a> OrgModell<'a> {
    pub fn neu(
        pool: &'a SqlitePool,
        rahmen: &'a Rahmen,
        pausen: &'a Pausen,
        einsatz_id: i64,
    ) -> Self {
        Self {
            pool,
            rahmen,
            pausen,
            einsatz_id,
            anweisung: wortlaut::anweisung(),
            vorbereitet: OnceCell::new(),
        }
    }

    /// Die Org, wenn der Takt das Modell gerufen hat.
    pub fn org_id(&self) -> Option<i64> {
        self.vorbereitet.get().and_then(|v| v.org_id)
    }

    async fn vorbereiten(&self) -> Vorbereitet {
        let org_id: Option<i64> = sqlx::query_scalar("SELECT org_id FROM einsatz WHERE id = ?")
            .bind(self.einsatz_id)
            .fetch_optional(self.pool)
            .await
            .ok()
            .flatten();
        let Some(org) = org_id.filter(|o| !self.pausen.pausiert(*o)) else {
            return Vorbereitet {
                org_id,
                kontext: None,
            };
        };
        let adapter = match crate::adapter::repo::load_fuer_org(self.pool, org, CODE).await {
            Ok(Some(a)) if !a.is_angehalten() => a,
            _ => {
                return Vorbereitet {
                    org_id,
                    kontext: None,
                }
            }
        };
        // Am Hub, gestört oder ohne Schlüssel: kein Modell, Textbausteine (der Grund steht an der
        // Anbindung bzw. im Log von `live_kontext`).
        let kontext = live_kontext(
            self.pool,
            self.rahmen,
            &self.rahmen.arten,
            org,
            &adapter.id,
            CODE,
        )
        .await
        .ok();
        Vorbereitet { org_id, kontext }
    }
}

impl Formulierer for OrgModell<'_> {
    fn formuliere<'b>(
        &'b self,
        stellenart: &'b str,
        vorlage: &'b str,
    ) -> BoxFuture<'b, Result<String, Ruffehler>> {
        Box::pin(async move {
            let v = self.vorbereitet.get_or_init(|| self.vorbereiten()).await;
            let Some(kontext) = &v.kontext else {
                return Err(Ruffehler::KeinModell);
            };
            let anfrage = Anfrage {
                abschnitt: stellenart,
                facts: vorlage,
            };
            self.rahmen
                .sprachmodell
                .0
                .formuliere(kontext, &anfrage, &self.anweisung)
                .await
                .map_err(|f| Ruffehler::Gescheitert(f.art.as_str().to_string()))
        })
    }
}
