//! Bodies und Feldprüfung der Zeichnungen ohne Einsatz (ADR-0181, ADR-0182): dieselben Formen
//! für die Karte einer Planung (`/api/plans/{id}/zones`, `/free-symbols`, LLH-2582) und für eine
//! Skizze der Karte ohne Einsatz (`/api/sketches/…`, LLH-2583).
//!
//! Feldfehler 400 vor jedem Zusammenhang (422); geprüft wird mit denselben Bausteinen wie an der
//! Lagekarte des Einsatzes ([`crate::lage_zone`], [`pruefe_zeichen_spec`]). Die Felder sind
//! englisch (neue Typen, `AGENTS.md`).

use serde::Deserialize;

use crate::error::AppError;
use crate::freies_zeichen::pruefung::pruefe_zeichen_spec;
use crate::lage_zone::{self, Kreis};
use crate::routes::support::{
    deserialize_optional_field, optional_max, optional_max_tri, pruefe_koordinate, trimme,
    trimme_tri,
};
use crate::zeichnung::{self, NeueZone, NeuesZeichen, ZonenAenderung, ZEICHEN_LABEL_MAX};

// ---------------------------------------------------------------------------------------------
// Flächen und Linien
// ---------------------------------------------------------------------------------------------

/// Kreis um einen Punkt: Mitte in WGS84 und Radius in Metern; die Fläche rechnet der Server.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DrawingCircle {
    pub center_lat: f64,
    pub center_lon: f64,
    pub radius_m: f64,
}

impl From<DrawingCircle> for Kreis {
    fn from(c: DrawingCircle) -> Self {
        Kreis {
            mitte_lat: c.center_lat,
            mitte_lon: c.center_lon,
            radius_m: c.radius_m,
        }
    }
}

/// POST-Body einer Zone. Ohne `circle` sind `geometry_type` und `geometry` Pflicht; mit `circle`
/// ist `geometry` verboten und `geometry_type` höchstens `Polygon` (wie an der Lagezone).
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewDrawingZone {
    pub kind: String,
    pub geometry_type: Option<String>,
    /// GeoJSON-Geometrie als String.
    pub geometry: Option<String>,
    pub circle: Option<DrawingCircle>,
    pub label: Option<String>,
    /// `#rrggbb`; zählt nur an einer freien Skizze.
    pub color: Option<String>,
    pub note: Option<String>,
}

/// Prüft Geometrie oder Kreis wie [`crate::routes::lage_zone`]; liefert Klasse und Geometrie.
fn geometrie_neu(body: &NewDrawingZone) -> Result<(&'static str, String, Option<Kreis>), AppError> {
    if let Some(c) = body.circle {
        let k = Kreis::from(c);
        lage_zone::validiere_kreis_neu(&body.kind, body.geometry_type.as_deref(), &k)?;
        if body.geometry.is_some() {
            return Err(AppError::UnprocessableEntity(
                "Kreis und Geometrie schließen sich aus: die Kreisfläche rechnet der Server".into(),
            ));
        }
        return Ok((
            "Polygon",
            lage_zone::kreis_polygon(k.mitte_lat, k.mitte_lon, k.radius_m),
            Some(k),
        ));
    }
    let (Some(geometrie_typ), Some(geometrie)) = (&body.geometry_type, &body.geometry) else {
        return Err(AppError::Validation(
            "geometry_type und geometry fehlen (oder circle angeben)".into(),
        ));
    };
    lage_zone::validiere_neu(&body.kind, geometrie_typ, geometrie)?;
    let klasse = if geometrie_typ == "Polygon" {
        "Polygon"
    } else {
        "LineString"
    };
    Ok((klasse, geometrie.clone(), None))
}

/// Eine neue Zone aus dem Body: Felder (400), Geometrie, dann der Typ ohne Einsatz (422).
pub fn neue_zone(body: &NewDrawingZone) -> Result<NeueZone, AppError> {
    let label = optional_max(body.label.clone(), "Bezeichnung", lage_zone::LABEL_MAX)?;
    let notiz = optional_max(body.note.clone(), "Notiz", lage_zone::NOTIZ_MAX)?;
    let farbe = if body.kind == "freie_skizze" {
        trimme(body.color.clone())
            .map(|f| lage_zone::farbe_normiert(&f))
            .transpose()?
    } else {
        None
    };
    let (geometrie_typ, geometrie, kreis) = geometrie_neu(body)?;
    let typ = zeichnung::pruefe_typ(&body.kind)?;
    Ok(NeueZone {
        typ,
        geometrie_typ,
        geometrie,
        label,
        farbe,
        notiz,
        kreis,
    })
}

/// PATCH-Body einer Zone: absent = unverändert, `null` oder leer leert `label`, `color`, `note`.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DrawingZonePatch {
    pub kind: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub label: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub color: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub note: Option<Option<String>>,
    /// Neuer Radius einer Kreiszone; an einer Zone ohne Kreis 422.
    pub circle_radius_m: Option<f64>,
    /// Neue Mitte einer Kreiszone, nur als Paar mit `circle_center_lon`.
    pub circle_center_lat: Option<f64>,
    pub circle_center_lon: Option<f64>,
    /// Neue Geometrie derselben Klasse (punktweise Bearbeitung); nimmt die Kreisangaben.
    pub geometry: Option<String>,
    /// Altwerte der geänderten Felder (LLH-2745, Feld-CAS wie an der Lagekarte): weicht einer
    /// ab, 409 `veraltet`. Ohne `expected` kein Vergleich.
    #[serde(default)]
    pub expected: Option<DrawingZoneExpected>,
}

/// Altwerte einer Zone mit den Feldnamen des Bodys: absent = kein Vergleich, `null` = leer
/// erwartet. Die Geometrie als ganzer String, der Kreis nur ganz (Mitte und Radius).
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DrawingZoneExpected {
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub label: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub color: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub note: Option<Option<String>>,
    #[serde(default)]
    pub geometry: Option<String>,
    #[serde(default)]
    pub circle_radius_m: Option<f64>,
    #[serde(default)]
    pub circle_center_lat: Option<f64>,
    #[serde(default)]
    pub circle_center_lon: Option<f64>,
}

/// Wire-Namen der Zone an Planung und Skizze, für die Meldungen des Feld-CAS.
const ZONEN_FELDNAMEN: lage_zone::ZonenFeldnamen = lage_zone::ZonenFeldnamen {
    typ: "kind",
    label: "label",
    farbe: "color",
    notiz: "note",
    geometrie: "geometry",
    kreis_radius_m: "circle_radius_m",
    kreis_mitte_lat: "circle_center_lat",
    kreis_mitte_lon: "circle_center_lon",
};

/// Die Änderung einer Zone aus dem Body: jedes Feld für sich (400); den Zusammenhang (422) prüft
/// der Kern am gespeicherten Stand.
pub fn zonen_aenderung(mut body: DrawingZonePatch) -> Result<ZonenAenderung, AppError> {
    // Altwerte nur zu einer Änderung desselben Felds, der Kreis nur ganz (422).
    let e = body.expected.take().unwrap_or_default();
    let erwartet = lage_zone::zonen_altwerte(
        lage_zone::ZonenErwartetEingabe {
            typ: e.kind,
            label: e.label,
            farbe: e.color,
            notiz: e.note,
            geometrie: e.geometry,
            kreis_radius_m: e.circle_radius_m,
            kreis_mitte_lat: e.circle_center_lat,
            kreis_mitte_lon: e.circle_center_lon,
        },
        ZONEN_FELDNAMEN,
        lage_zone::ZonenPatchLage {
            typ: body.kind.is_some(),
            label: body.label.is_some(),
            farbe: body.color.is_some(),
            notiz: body.note.is_some(),
            geometrie: body.geometry.is_some(),
            kreis: body.circle_radius_m.is_some()
                || body.circle_center_lat.is_some()
                || body.circle_center_lon.is_some(),
        },
        &[],
    )?;
    if let Some(r) = body.circle_radius_m {
        lage_zone::pruefe_radius(r)?;
    }
    let kreis_mitte = match (body.circle_center_lat, body.circle_center_lon) {
        (Some(lat), Some(lon)) => {
            lage_zone::pruefe_kreis(&Kreis {
                mitte_lat: lat,
                mitte_lon: lon,
                radius_m: 1.0,
            })?;
            Some((lat, lon))
        }
        (None, None) => None,
        _ => {
            return Err(AppError::Validation(
                "circle_center_lat und circle_center_lon nur zusammen".into(),
            ))
        }
    };
    if let Some(g) = &body.geometry {
        lage_zone::pruefe_geometrie_groesse(g, "geometry")?;
    }
    let label = optional_max_tri(body.label, "Bezeichnung", lage_zone::LABEL_MAX)?;
    let notiz = optional_max_tri(body.note, "Notiz", lage_zone::NOTIZ_MAX)?;
    let farbe = match trimme_tri(body.color) {
        Some(Some(f)) => Some(Some(lage_zone::farbe_normiert(&f)?)),
        sonst => sonst,
    };
    let typ = body
        .kind
        .as_deref()
        .map(zeichnung::pruefe_typ)
        .transpose()?;
    Ok(ZonenAenderung {
        typ,
        label,
        farbe,
        notiz,
        kreis_radius_m: body.circle_radius_m,
        kreis_mitte,
        geometrie: body.geometry,
        erwartet,
    })
}

// ---------------------------------------------------------------------------------------------
// Freie taktische Zeichen
// ---------------------------------------------------------------------------------------------

/// POST-Body eines freien Zeichens.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewDrawingSymbol {
    pub lat: f64,
    pub lon: f64,
    /// Kanonische Zeichenbeschreibung, geprüft durch [`pruefe_zeichen_spec`].
    pub symbol_spec: String,
    pub label: Option<String>,
}

/// Ein neues Zeichen aus dem Body: Beschreibung, Länge, Ort in WGS84 (422 außerhalb).
pub fn neues_zeichen(body: &NewDrawingSymbol) -> Result<NeuesZeichen, AppError> {
    let zeichen_spec = pruefe_zeichen_spec(&body.symbol_spec)?;
    let label = optional_max(body.label.clone(), "Bezeichnung", ZEICHEN_LABEL_MAX)?;
    if !body.lat.is_finite() || !body.lon.is_finite() {
        return Err(AppError::Validation(
            "lat und lon müssen Zahlen sein".into(),
        ));
    }
    pruefe_koordinate(Some(body.lat), Some(body.lon), "lat", "lon")?;
    Ok(NeuesZeichen {
        lat: body.lat,
        lon: body.lon,
        zeichen_spec,
        label,
    })
}

/// PATCH-Body eines freien Zeichens: absent = unverändert, `null` oder leer leert `label`. Der
/// Ort bleibt (wie am Einsatz).
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DrawingSymbolPatch {
    pub symbol_spec: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub label: Option<Option<String>>,
    /// Altwerte der geänderten Felder (LLH-2745): weicht einer ab, 409 `veraltet`.
    #[serde(default)]
    pub expected: Option<DrawingSymbolExpected>,
}

/// Altwerte eines Zeichens mit den Feldnamen des Bodys.
#[derive(Debug, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DrawingSymbolExpected {
    #[serde(default)]
    pub symbol_spec: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub label: Option<Option<String>>,
}

/// Beschreibung (geprüft), Bezeichnung (Länge) und Altwerte eines Zeichen-Patches.
pub type ZeichenAenderung = (
    Option<String>,
    Option<Option<String>>,
    zeichnung::ZeichenAltwerte,
);

/// Die Änderung eines Zeichens aus dem Body.
pub fn zeichen_aenderung(body: DrawingSymbolPatch) -> Result<ZeichenAenderung, AppError> {
    let e = body.expected.unwrap_or_default();
    crate::feld_cas::pruefe_felder(
        &[
            (
                "symbol_spec",
                e.symbol_spec.is_some(),
                body.symbol_spec.is_some(),
            ),
            ("label", e.label.is_some(), body.label.is_some()),
        ],
        &[],
    )?;
    let zeichen_spec = body
        .symbol_spec
        .as_deref()
        .map(pruefe_zeichen_spec)
        .transpose()?;
    let label = optional_max_tri(body.label, "Bezeichnung", ZEICHEN_LABEL_MAX)?;
    let erwartet = zeichnung::ZeichenAltwerte {
        zeichen_spec: e.symbol_spec,
        label: trimme_tri(e.label),
    };
    Ok((zeichen_spec, label, erwartet))
}
