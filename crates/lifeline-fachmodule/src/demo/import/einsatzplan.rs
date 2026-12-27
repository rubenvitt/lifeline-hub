//! Schichtplan des Demo-Einsatzes (LLH-2316, Entwurf „Stadtfest“): Blöcke an Einheiten des
//! Drehbuchs mit Stamm-Personal, über denselben Plan-Kern wie die Seite „Schichtplan“
//! (`plan_repo::create_block_tx` mit [`Einsatzplan`], Muster `demo/planung.rs` mit `Vorplanung`).
//! Kein ETB (der Plan ist Soll, LLH-1552 D7); die Blöcke fallen mit dem Einsatz.

use chrono::{DurationRound, TimeDelta};
use sqlx::SqliteConnection;

use super::super::szenario::EinsatzplanBlockVorlage;
use super::{frueher, Ablauf};
use crate::abloesung::schichtplan::plan_repo::{self, BlockEingabe};
use crate::abloesung::schichtplan::repo::Einsatzplan;
use crate::abloesung::schichtplan::{PlanPerson, Posten};
use crate::error::AppError;

impl Ablauf<'_> {
    pub(super) async fn einsatzplan(
        &mut self,
        conn: &mut SqliteConnection,
        bloecke: &[EinsatzplanBlockVorlage],
    ) -> Result<(), AppError> {
        if bloecke.is_empty() {
            return Ok(());
        }
        // Anker im Raster des Plans: der Import auf die Viertelstunde abgerundet.
        let anker = self
            .jetzt
            .and_utc()
            .duration_trunc(TimeDelta::minutes(15))
            .map_err(|e| AppError::Internal(format!("Demo-Schichtplan: Anker {e}")))?;
        let plan = Einsatzplan {
            einsatz_id: self.einsatz_id,
        };
        let jetzt = crate::zeit::formatiere(self.jetzt);
        for b in bloecke {
            let (einheit_id, _) = frueher(&self.einheiten, "Einheit", b.einheit)?;
            let personen = b
                .personal
                .iter()
                .map(|p| self.stamm.personal(p).map(PlanPerson::Stamm))
                .collect::<Result<Vec<_>, _>>()?;
            let eingabe = BlockEingabe {
                posten: Posten::Einheit(einheit_id),
                von: crate::zeit::formatiere_utc(anker + TimeDelta::minutes(b.von_min)),
                bis: crate::zeit::formatiere_utc(anker + TimeDelta::minutes(b.bis_min)),
                soll_anzahl: None,
                quali_soll: None,
                personen,
                notiz: None,
            };
            plan_repo::create_block_tx(conn, &plan, self.admin_id, &eingabe, &jetzt).await?;
        }
        Ok(())
    }
}
