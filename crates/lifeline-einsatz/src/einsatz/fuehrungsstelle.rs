//! Die eigene Führungsstelle eines Einsatzes (LFH-849): die Gegenstelle des Funkplans (ELW,
//! Einsatzleitung) mit Rufname, Sprechgruppen, Telefon und weiteren Verbindungen (LLH-1134) und den
//! Fahrzeugen, die sie tragen (LFH-1106), dazu der Einsatzleiter nach FwDV 100 (LFH-1199). Seit
//! LFH-1181 ein Ort mit Ausstattung: Art (mobil, ortsfest), Bezeichnung und Standort (Adresse,
//! Koordinate; `migrations/0179_einsatz_fuehrungsstelle_ort.sql`).
//!
//! Eine Zeile je Einsatz (Migration 0145), lazy beim ersten Schreiben; fehlt sie, gilt die
//! Führungsstelle als nicht erfasst und der Abruf liefert alle Angaben leer. Sprechgruppen (0145)
//! und Fahrzeuge (0171) hängen in eigenen Zuordnungstabellen. Nicht zu verwechseln
//! mit `einsatz_mitgliedschaft.fuehrungsstelle` (Freitext je Person, LFH-461).
//!
//! Herleitung: `openspec/changes/archive/2026-10-04-lfh-849-eigene-fuehrungsstelle/design.md` (D2);
//! Einsatzleiter: `openspec/changes/archive/2026-10-11-lfh-1199-einsatzleiter-angabe/design.md` (D1–D3);
//! Ort: `openspec/changes/archive/2026-10-11-lfh-1181-fuehrungsstelle-ort/design.md` (D1, D2).

use crate::error::AppError;
use crate::wire_enum::wire_enum;
use serde::Serialize;
use sqlx::{SqliteConnection, SqlitePool};
use utoipa::ToSchema;

wire_enum! {
    /// Art der Führungsstelle (FwDV 100): `mobil` (ELW, Führungsfahrzeug) oder `ortsfest`
    /// (Feuerwehrhaus, TEL im Rathaus). Nie leer, Vorgabe `mobil`; die CHECK-Liste in
    /// `migrations/0179_einsatz_fuehrungsstelle_ort.sql` spiegelt `ALLE`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum FuehrungsstellenArt {
        Mobil => "mobil",
        Ortsfest => "ortsfest",
    }
}

/// Höchstlänge der Bezeichnung (LFH-1181, `src/AGENTS.md`, „Eingabegrenzen“).
pub const FUEHRUNGSSTELLE_BEZEICHNUNG_MAX: usize = 200;
/// Höchstlänge der Standort-Adresse, wie der Ort eines Schadens (`schaden::ORT_MAX`).
pub const FUEHRUNGSSTELLE_ADRESSE_MAX: usize = 500;

wire_enum! {
    /// Woher der Einsatzleiter kommt (LFH-1199). Wire == `as_str()`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
    pub enum EinsatzleiterArt {
        /// Eine disponierte Person dieses Einsatzes (`einsatz_personal`).
        Personal => "personal",
        /// Ein externer Einsatzleiter als Freitext, etwa der Kreisbrandmeister.
        Extern => "extern",
    }
    try_from = |s| format!("Ungültige Art des Einsatzleiters: {s}");
}

/// Höchstlänge des Freitexts eines externen Einsatzleiters (`src/AGENTS.md`, „Eingabegrenzen“). Spiegel: `frontend/src/api/eingabegrenzen.ts`.
pub const EINSATZLEITER_NAME_MAX: usize = 200;

/// Der Einsatzleiter, wie der Client ihn liest.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct EinsatzleiterAnzeige {
    pub art: EinsatzleiterArt,
    /// Bei `personal` der beim Setzen eingefrorene Name, bei `extern` der Freitext. Fehlt nur nach
    /// der Schwärzung des Einsatzes.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Die Dispositionszeile (`einsatz_personal.id`); fehlt bei `extern` und nach dem Entlassen.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub personal_id: Option<i64>,
    /// `false`, wenn die Person aus dem Einsatz entlassen ist (Name bleibt, `ON DELETE SET NULL`);
    /// bei `extern` immer `false`.
    pub personal_noch_disponiert: bool,
    /// Seit wann er die Einsatzleitung hat (UTC `YYYY-MM-DD HH:MM:SS`).
    pub seit: String,
}

/// Die vier Spalten des Einsatzleiters an `einsatz_fuehrungsstelle` und ob seine Person noch
/// disponiert ist (`einsatz_personal`-Treffer), so gelesen von der Führungsstelle, vom Einsatzkopf
/// und von der Einsatzliste (LLH-1168). Eine Umformung für alle drei: [`Self::anzeige`].
#[derive(Debug, Clone, Default, sqlx::FromRow)]
pub struct EinsatzleiterSpalten {
    pub einsatzleiter_art: Option<String>,
    pub einsatzleiter_personal_id: Option<i64>,
    pub einsatzleiter_name: Option<String>,
    pub einsatzleiter_seit: Option<String>,
    pub einsatzleiter_noch_disponiert: bool,
}

impl EinsatzleiterSpalten {
    /// Art und seit stehen nur gemeinsam (LFH-1199, D1); eine unbekannte Art kann der CHECK
    /// nicht liefern. Fehlt eins, ist kein Einsatzleiter erfasst.
    pub fn anzeige(self) -> Option<EinsatzleiterAnzeige> {
        let art = self
            .einsatzleiter_art
            .as_deref()
            .and_then(EinsatzleiterArt::parse)?;
        Some(EinsatzleiterAnzeige {
            art,
            name: self.einsatzleiter_name,
            personal_id: self.einsatzleiter_personal_id,
            personal_noch_disponiert: art == EinsatzleiterArt::Personal
                && self.einsatzleiter_noch_disponiert,
            seit: self.einsatzleiter_seit?,
        })
    }
}

/// Höchstzahl der Fahrzeuge einer Führungsstelle (LFH-937, `src/AGENTS.md`, „Eingabegrenzen“).
pub const FAHRZEUGE_JE_FUEHRUNGSSTELLE_MAX: usize = 16;

/// Fahrzeug-Liste von außen: sortiert, entdoppelt, höchstens
/// [`FAHRZEUGE_JE_FUEHRUNGSSTELLE_MAX`] (sonst 400), vor jedem Schreiben.
pub fn normalisiere_fahrzeug_ids(mut ids: Vec<i64>) -> Result<Vec<i64>, AppError> {
    ids.sort_unstable();
    ids.dedup();
    if ids.len() > FAHRZEUGE_JE_FUEHRUNGSSTELLE_MAX {
        return Err(AppError::Validation(format!(
            "Höchstens {FAHRZEUGE_JE_FUEHRUNGSSTELLE_MAX} Fahrzeuge je Führungsstelle"
        )));
    }
    Ok(ids)
}

/// Prüft zuerst, dass keine ID ein entlassenes oder storniertes Fahrzeug dieses Einsatzes ist
/// (409, Lebenszyklus), dann, dass jede ID eine Dispositionszeile dieses Einsatzes ist; sonst 422
/// (Zusammenhang, `src/AGENTS.md`, Statuscode-Konvention). Eine Abfrage für die ganze Liste.
pub async fn pruefe_fahrzeuge(
    pool: &SqlitePool,
    einsatz_id: i64,
    ids: &[i64],
) -> Result<(), AppError> {
    if ids.is_empty() {
        return Ok(());
    }
    // Ein entlassenes oder storniertes Fahrzeug trägt keine Führungsstelle (409, LLH-1079). Der
    // Lebenszyklus geht dem Zusammenhang vor: steht in derselben Liste auch ein nicht
    // disponiertes Fahrzeug, bleibt es beim 409.
    for &id in ids {
        crate::fahrzeug::disposition_repo::require_nicht_beendet(pool, einsatz_id, id).await?;
    }
    let disponiert: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM einsatz_fahrzeug \
         WHERE id IN (SELECT value FROM json_each(?)) AND einsatz_id = ?",
    )
    .bind(crate::kraefte_disposition::ids_json(ids))
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    if let Some(id) = ids.iter().find(|id| !disponiert.contains(id)) {
        return Err(AppError::UnprocessableEntity(format!(
            "Fahrzeug {id} ist diesem Einsatz nicht disponiert"
        )));
    }
    Ok(())
}

/// Trägt die Dispositionszeile die Führungsstelle? Wer sie löscht, fragt vorher: die Kaskade
/// (Migration 0171) löst die Zuordnung still, das Ereignis `einsatz` muss der Aufrufer melden.
pub async fn traegt_fahrzeug_tx(
    conn: &mut SqliteConnection,
    einsatz_fahrzeug_id: i64,
) -> Result<bool, AppError> {
    let treffer: Option<i64> = sqlx::query_scalar(
        "SELECT 1 FROM einsatz_fuehrungsstelle_fahrzeug WHERE einsatz_fahrzeug_id = ?",
    )
    .bind(einsatz_fahrzeug_id)
    .fetch_optional(&mut *conn)
    .await?;
    Ok(treffer.is_some())
}

/// Ist die Dispositionszeile der Einsatzleiter? Wer sie löscht, fragt vorher: `ON DELETE SET NULL`
/// (Migration 0177) setzt den Vermerk „nicht mehr disponiert“ still, das Ereignis `einsatz` muss
/// der Aufrufer melden (LLH-1164).
pub async fn is_einsatzleiter_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    einsatz_personal_id: i64,
) -> Result<bool, AppError> {
    let treffer: Option<i64> = sqlx::query_scalar(
        "SELECT 1 FROM einsatz_fuehrungsstelle \
         WHERE einsatz_id = ? AND einsatzleiter_personal_id = ?",
    )
    .bind(einsatz_id)
    .bind(einsatz_personal_id)
    .fetch_optional(&mut *conn)
    .await?;
    Ok(treffer.is_some())
}

/// Absender eines Eintrags, mit dem die Führung nach außen geht, etwa einer Nachforderung
/// (LLH-1104 D5): der Rufname der eigenen Führungsstelle, sonst ihre Bezeichnung. Ist keine
/// gepflegt, der ETB-Vorschlag des Erstellers (`anVorbelegung`, `frontend/src/fuehrung/AGENTS.md`):
/// seine Führungsstelle aus der Mitgliedschaft, die seit i6k6mzed (D2) auch sein Sachgebiet trägt.
/// `None`, wenn nichts davon bekannt ist; dann setzt `etb::repo` die Systemkennung (LFH-894).
pub async fn absender_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
) -> Result<Option<String>, AppError> {
    let stelle: Option<Option<String>> = sqlx::query_scalar(
        "SELECT COALESCE(NULLIF(TRIM(rufname), ''), NULLIF(TRIM(bezeichnung), '')) \
         FROM einsatz_fuehrungsstelle WHERE einsatz_id = ?",
    )
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some(Some(s)) = stelle {
        return Ok(Some(s));
    }
    let mitglied: Option<(Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT fuehrungsfunktion, fuehrungsstelle FROM einsatz_mitgliedschaft \
         WHERE einsatz_id = ? AND benutzer_id = ?",
    )
    .bind(einsatz_id)
    .bind(benutzer_id)
    .fetch_optional(&mut *conn)
    .await?;
    if let Some((code, text)) = mitglied {
        let karte = crate::fuehrung::repo::labelkarte_fuer_einsatz(&mut *conn, einsatz_id).await?;
        let vorschlag = super::repo::vorbelegung(&karte, code.as_deref(), text)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        return Ok(vorschlag);
    }
    Ok(None)
}
