//! Was eine Einsatzkraft außerhalb des Personals trägt (LLH-2698): von der Entlassung über
//! die Route und von „Ich bin raus“ der Helfer-App gemeinsam genutzt.

use crate::app_zustand::AppState;
use crate::error::AppError;
use crate::live::LiveEvent;

/// Was eine Kraft außerhalb des Personalmoduls trägt, in der Transaktion gefragt; jede Ansicht
/// bekommt nach dem Commit ihr eigenes Ereignis. `personal` erreicht nur Leser mit Personal- oder
/// Kartenrecht; die anderen Ansichten haben ihr eigenes Gate (LLH-1164, LLH-1178, LLH-1182).
/// Fan-out für das Entlassen (LLH-1079) und das Ändern der Angaben (LLH-1067, design.md D5).
#[derive(Debug, Default)]
pub struct Betroffen {
    /// Den Vermerk „nicht mehr disponiert“ liest die Führungsstelle; sie hängt an `einsatz`
    /// (wie das getragene Fahrzeug in LFH-1106). Ihren Namen friert sie selbst ein, ein
    /// geänderter Name erreicht sie nicht.
    pub einsatzleiter: bool,
    /// Einheiten (Mitglieder mit Name und Funktion, Führer mit Name).
    pub einheiten: Vec<i64>,
    /// Abschnitte, die die Kraft leitet (Name).
    pub abschnitte: Vec<i64>,
    /// UHS, an der die Kraft arbeitet (Stärke, Name, Funktion).
    pub uhs: Option<i64>,
    /// Fahrzeug, dessen Besatzung die Kraft ist (Stärke).
    pub fahrzeug: Option<i64>,
    /// Schäden, die die Kraft als Geschädigte tragen (Name).
    pub schaeden: Vec<i64>,
}

impl Betroffen {
    /// Beim Entlassen vor dem Lösen gefragt. Schadensbezug, Auftrag und Bestätigungen bleiben
    /// unverändert und melden nichts.
    pub async fn load_entlassen_tx(
        conn: &mut sqlx::SqliteConnection,
        einsatz_id: i64,
        ep_id: i64,
        fahrzeug: Option<i64>,
    ) -> Result<Self, AppError> {
        Ok(Self {
            einsatzleiter: crate::einsatz::fuehrungsstelle::is_einsatzleiter_tx(
                conn, einsatz_id, ep_id,
            )
            .await?,
            einheiten: crate::einheit::mitglied_repo::load_betroffene_einheiten_tx(
                conn, einsatz_id, ep_id,
            )
            .await?,
            abschnitte: crate::einsatzabschnitt::repo::load_geleitete_abschnitte_tx(
                conn, einsatz_id, ep_id,
            )
            .await?,
            uhs: crate::uhs::kraefte::uhs_der_kraft_tx(conn, einsatz_id, ep_id).await?,
            fahrzeug,
            schaeden: Vec::new(),
        })
    }

    /// Nach geänderten Angaben: Name und Funktion lesen Einheit und UHS live, den Namen allein
    /// auch Abschnitt und Schaden.
    pub async fn load_angaben_tx(
        conn: &mut sqlx::SqliteConnection,
        einsatz_id: i64,
        ep_id: i64,
        name_geaendert: bool,
    ) -> Result<Self, AppError> {
        let mut betroffen = Self {
            einheiten: crate::einheit::mitglied_repo::load_betroffene_einheiten_tx(
                conn, einsatz_id, ep_id,
            )
            .await?,
            uhs: crate::uhs::kraefte::uhs_der_kraft_tx(conn, einsatz_id, ep_id).await?,
            ..Self::default()
        };
        if name_geaendert {
            betroffen.abschnitte = crate::einsatzabschnitt::repo::load_geleitete_abschnitte_tx(
                conn, einsatz_id, ep_id,
            )
            .await?;
            betroffen.schaeden =
                crate::schaden::repo::load_geschaedigt_durch_tx(conn, einsatz_id, ep_id).await?;
        }
        Ok(betroffen)
    }

    /// Nach dem Commit: je betroffene Ansicht ihr Ereignis.
    pub async fn melden(&self, state: &AppState, einsatz_id: i64) {
        if self.einsatzleiter {
            crate::live::org::kopf_melden(&state.pool, &state.live, einsatz_id, &[]).await;
        }
        for einheit_id in &self.einheiten {
            crate::einheit::status_setzen::sse_einheit(state, einsatz_id, *einheit_id);
        }
        for abschnitt_id in &self.abschnitte {
            state.live.publiziere_objekt(
                einsatz_id,
                LiveEvent::Abschnitt,
                "abschnitt_id",
                *abschnitt_id,
            );
        }
        if let Some(uhs_id) = self.uhs {
            state
                .live
                .publiziere_objekt(einsatz_id, LiveEvent::Uhs, "uhs_id", uhs_id);
        }
        if let Some(ef_id) = self.fahrzeug {
            crate::fahrzeug::status_setzen::sse_fahrzeug(state, einsatz_id, ef_id);
        }
        for schaden_id in &self.schaeden {
            state
                .live
                .publiziere_objekt(einsatz_id, LiveEvent::Schaden, "schaden_id", *schaden_id);
        }
    }
}
