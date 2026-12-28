pub mod repo;

use crate::error::AppError;
use serde::Serialize;
use utoipa::ToSchema;

/// Max. Upload-Größe (wie anhang). Body-Limit der Route liegt knapp darüber.
pub const MAX_GROESSE: usize = 25 * 1024 * 1024;

/// Anzeige-DTO (ohne BLOB-Bytes). `sichtbar` als bool für saubere JSON-Ausgabe.
#[derive(Debug, Clone, PartialEq, Serialize, sqlx::FromRow, ToSchema)]
pub struct HintergrundbildAnzeige {
    pub id: i64,
    pub einsatz_id: i64,
    pub name: String,
    pub mime: String,
    pub groesse: i64,
    pub ecken_json: String,
    pub opazitaet: i64,
    pub sichtbar: bool,
    pub reihenfolge: i64,
    /// Ansichts-Zugehörigkeit (LFH-320): `None` = auf allen Ansichten sichtbar.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ansicht_id: Option<i64>,
    pub hochgeladen_von: i64,
    pub erstellt_at: String,
    pub geaendert_at: String,
}

pub fn pruefe_groesse(len: usize) -> Result<(), AppError> {
    if len == 0 {
        return Err(AppError::Validation("Bild ist leer".into()));
    }
    if len > MAX_GROESSE {
        return Err(AppError::Validation(format!(
            "Bild ist zu groß ({} MiB erlaubt)",
            MAX_GROESSE / 1024 / 1024
        )));
    }
    Ok(())
}

/// Erkennt den MIME-Typ an den Magic-Bytes (robuster als die Endung); nur PNG und JPEG.
pub fn erkenne_bild_mime(daten: &[u8]) -> Result<&'static str, AppError> {
    const PNG: &[u8] = &[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    const JPEG: &[u8] = &[0xFF, 0xD8, 0xFF];
    if daten.starts_with(PNG) {
        Ok("image/png")
    } else if daten.starts_with(JPEG) {
        Ok("image/jpeg")
    } else {
        Err(AppError::Validation(
            "Nur PNG- oder JPEG-Bilder werden unterstützt".into(),
        ))
    }
}

/// Meldung des 422, wenn sich ein Hintergrundbild nicht von Metadaten bereinigen lässt (LLH-1635).
/// Anders als bei Anhängen gibt es für Kartenbilder keinen Original-Abruf.
pub const UNBEREINIGBAR_MELDUNG: &str = "Das Bild lässt sich nicht von Metadaten bereinigen.";

/// Bereinigt die gespeicherten Bytes für die Auslieferung (LLH-1635): ohne EXIF/GPS, XMP, IPTC und
/// Kommentare, nur die Ausrichtung bleibt (`anhang::metadaten`, LFH-747). Gespeichert bleibt das
/// Original. Lässt sich ein Bild nicht bereinigen → 422, nie das Original.
pub fn bereinigt(daten: Vec<u8>, mime: &str) -> Result<Vec<u8>, AppError> {
    use std::borrow::Cow;
    match crate::anhang::metadaten::bereinigen(&daten, mime) {
        Ok(Cow::Owned(neu)) => Ok(neu),
        Ok(Cow::Borrowed(_)) => Ok(daten),
        Err(crate::anhang::metadaten::Unbereinigbar(grund)) => {
            tracing::warn!(grund, "Hintergrundbild lässt sich nicht bereinigen");
            Err(AppError::UnprocessableEntity(UNBEREINIGBAR_MELDUNG.into()))
        }
    }
}

/// Upload-Prüfung (LLH-1635): ein Bild, das sich nicht bereinigen lässt, käme nie auf die Karte.
/// Deshalb schon beim Hochladen 422 statt eines Bildes, das beim Anzeigen fehlt.
pub fn pruefe_bereinigbar(daten: &[u8], mime: &str) -> Result<(), AppError> {
    crate::anhang::metadaten::bereinigen(daten, mime)
        .map(|_| ())
        .map_err(|crate::anhang::metadaten::Unbereinigbar(grund)| {
            tracing::info!(grund, "Hintergrundbild beim Hochladen nicht bereinigbar");
            AppError::UnprocessableEntity(UNBEREINIGBAR_MELDUNG.into())
        })
}

/// Längster Name eines Kartenhintergrunds in Zeichen (LLH-2188). Ein getippter Name darüber ist
/// 400; ein Name aus dem Dateinamen wird gekürzt (`src/AGENTS.md`, „Eingabegrenzen“). Spiegel
/// `KARTE_BILD_NAME_MAX` in `frontend/src/api/eingabegrenzen.ts`.
pub const NAME_MAX: usize = 200;

/// Längster Rohtext der Ecken in Bytes (LLH-2188): vier Paare brauchen weit unter 200 Bytes.
pub const ECKEN_JSON_MAX: usize = 2048;

/// Prüft `ecken_json` (höchstens [`ECKEN_JSON_MAX`] Bytes, genau vier endliche [lng,lat]-Paare)
/// und liefert die Normalform zum Speichern (LLH-2188): gespeichert wird nie der Rohtext.
pub fn normalisiere_ecken(ecken_json: &str) -> Result<String, AppError> {
    if ecken_json.len() > ECKEN_JSON_MAX {
        return Err(AppError::Validation("Ecken sind zu lang".into()));
    }
    let ecken: Vec<[f64; 2]> = serde_json::from_str(ecken_json)
        .map_err(|_| AppError::Validation("Ecken sind kein gültiges JSON".into()))?;
    if ecken.len() != 4 {
        return Err(AppError::Validation(
            "Genau 4 Eckpunkte erforderlich".into(),
        ));
    }
    if ecken.iter().flatten().any(|z| !z.is_finite()) {
        return Err(AppError::Validation(
            "Ecken sind keine endlichen Zahlen".into(),
        ));
    }
    serde_json::to_string(&ecken).map_err(|e| AppError::Internal(format!("Ecken: {e}")))
}

/// Name aus dem Dateinamen der Datei: niemand hat ihn getippt, also gekürzt auf [`NAME_MAX`].
pub fn name_aus_dateiname(dateiname: &str) -> String {
    dateiname.chars().take(NAME_MAX).collect()
}

pub fn pruefe_opazitaet(o: i64) -> Result<(), AppError> {
    if (0..=100).contains(&o) {
        Ok(())
    } else {
        Err(AppError::Validation("Opazität muss 0–100 sein".into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // LLH-2188: Ecken werden normalisiert gespeichert, nicht als Rohtext.
    #[test]
    fn normalisiert_ecken_ohne_leerraum() {
        let roh = " [ [1, 2],[3.5,4],[5,6] ,[7,8]] ";
        assert_eq!(
            normalisiere_ecken(roh).unwrap(),
            "[[1.0,2.0],[3.5,4.0],[5.0,6.0],[7.0,8.0]]"
        );
    }

    #[test]
    fn ecken_ueber_2048_bytes_sind_400() {
        let roh = format!("[[1,2],[3,4],[5,6],[7,8]]{}", " ".repeat(ECKEN_JSON_MAX));
        assert!(matches!(
            normalisiere_ecken(&roh),
            Err(AppError::Validation(m)) if m == "Ecken sind zu lang"
        ));
    }

    #[test]
    fn drei_ecken_sind_400() {
        assert!(matches!(
            normalisiere_ecken("[[1,2],[3,4],[5,6]]"),
            Err(AppError::Validation(_))
        ));
    }

    // PNG-Magic: 89 50 4E 47 0D 0A 1A 0A ; JPEG: FF D8 FF
    #[test]
    fn erkennt_png() {
        let png = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0];
        assert_eq!(erkenne_bild_mime(&png).unwrap(), "image/png");
    }
    #[test]
    fn erkennt_jpeg() {
        let jpg = [0xFF, 0xD8, 0xFF, 0xE0, 0, 0];
        assert_eq!(erkenne_bild_mime(&jpg).unwrap(), "image/jpeg");
    }
    #[test]
    fn lehnt_fremdformat_ab() {
        let gif = *b"GIF89a..";
        assert!(erkenne_bild_mime(&gif).is_err());
    }
    #[test]
    fn groesse_null_und_zu_gross() {
        assert!(pruefe_groesse(0).is_err());
        assert!(pruefe_groesse(MAX_GROESSE + 1).is_err());
        assert!(pruefe_groesse(1024).is_ok());
    }
    #[test]
    fn ecken_genau_vier_paare() {
        let ok = "[[9.0,50.0],[9.1,50.0],[9.1,49.9],[9.0,49.9]]";
        assert!(normalisiere_ecken(ok).is_ok());
        assert!(normalisiere_ecken("[[9.0,50.0],[9.1,50.0]]").is_err()); // nur 2
        assert!(normalisiere_ecken("kein json").is_err());
    }
    #[test]
    fn opazitaet_bereich() {
        assert!(pruefe_opazitaet(0).is_ok());
        assert!(pruefe_opazitaet(100).is_ok());
        assert!(pruefe_opazitaet(101).is_err());
        assert!(pruefe_opazitaet(-1).is_err());
    }
}
