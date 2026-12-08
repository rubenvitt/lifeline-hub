use crate::app::AppState;
use crate::auth::session::{BetreiberUser, CurrentUser};
use crate::config::{default_online_styles, OfflineKatalogEintrag, OnlineStyle, OnlineStyleTyp};
use crate::error::AppError;
use crate::extract::JsonBody;
use crate::extract::PfadParam;
use crate::karte::auto_aktualisierung::{AusstehenderBau, BauStand, LadeFehler};
use crate::karte::download::{self, Fortschritt};
use crate::karte::proxy;
use crate::karte::quellen;
use crate::karte::registry::repo::{
    self, OfflineKarte, OfflineKarteEingabe, OnlineQuelle, OnlineQuelleEingabe, OnlineQuelleFelder,
};
use crate::karte::tile_cache;
use crate::karte::typen::{BuildJob, RegionDto};
use crate::lagebild_extern::KartenZugriff;
use crate::routes::support::{deserialize_optional_field, etag_von, if_none_match_matcht, pflicht};
use axum::body::Body;
use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use karten_katalog::{JobStatus, Zeitplan};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Component, Path as FsPath};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use utoipa::ToSchema;

/// Antwort von `GET /api/map/config`. Liefert NUR, was die Karte zur Laufzeit braucht —
/// NICHT den Server-Dateipfad der Offline-Kartendatei. Shape ist eingefroren (Frontend-Vertrag,
/// `frontend/src/api/karte.ts`); nur die Datenquelle wechselte von ENV/Extension auf die DB.
#[derive(Debug, Serialize, ToSchema)]
pub struct KarteConfigAntwort {
    pub online_styles: Vec<OnlineStyle>,
    pub offline_verfuegbar: bool,
    /// Tile-Endpoint-Template der ERSTEN sichtbaren Offline-Region inkl. Cache-Bust `?v=<token>`.
    /// **Kompat-Feld** (LFH-188): die eigentliche Quelle der Wahrheit ist `offline_regionen`; alte
    /// Clients ohne Multi-Region-Support degradieren auf diese eine Region. Der Token wechselt bei
    /// Karten-Swap, sonst cacht MapLibre den alten Tile-Aufbau unter gleicher URL → korrupte Tiles.
    pub offline_tiles_url: Option<String>,
    /// Pflicht-Attribution der ersten sichtbaren Region (Kompat). `None`, wenn keine Region bereit.
    pub offline_attribution: Option<String>,
    /// Grober Kachel-Typ der ersten sichtbaren Region (LFH-185): `"vektor"` (pbf) oder `"raster"`
    /// (png/jpg/webp) — Kompat. `None`, wenn keine Region bereit.
    #[schema(value_type = Option<crate::config::OnlineStyleTyp>)]
    pub offline_format: Option<String>,
    /// Alle gemeinsam anzuzeigenden Offline-Regionen (LFH-188): die Offline-Karte ist die
    /// VEREINIGUNG aller bereiten Regionen, je Region eine eigene Vector-Source. Leere Liste =
    /// keine Region bereit (= `offline_verfuegbar = false`).
    pub offline_regionen: Vec<OfflineRegionConfig>,
    /// True, wenn der zentrale karten-service konfiguriert ist (URL+Token) → Admin darf Region-Builds
    /// anstoßen. Steuert die Sichtbarkeit der Bau-UI (LFH-203). Reine Verfügbarkeit, kein Secret.
    pub karten_bau_verfuegbar: bool,
    /// Fachebenen, die der Betreiber abgeschaltet hat (LLH-2104, etwa `nina` mit
    /// `--nina false`). Die Lagekarte zeigt sie nicht und fragt sie nie ab; ihre Route antwortet
    /// 404. Leer, wenn alle Ebenen an sind.
    pub fachebenen_abgeschaltet: Vec<String>,
}

/// Eine gemeinsam angezeigte Offline-Region im Config-Vertrag (LFH-188). `tiles_url` ist
/// region-adressiert (`/api/map/offline/{karte_id}/tiles/{z}/{x}/{y}?v=<token>`), sodass das
/// Frontend je Region eine eigene Vector-Source mit eigenem Cache-Bust bindet.
#[derive(Debug, Serialize, ToSchema)]
pub struct OfflineRegionConfig {
    pub karte_id: i64,
    pub name: String,
    pub tiles_url: String,
    pub attribution: Option<String>,
    /// `"vektor"` (pbf) oder `"raster"` (png/jpg/webp) — steuert die Style-Wahl je Region.
    #[schema(value_type = crate::config::OnlineStyleTyp)]
    pub format: String,
    /// Maximaler Zoom der Vector-Source: Regional-Packs `14` (Shortbread-Voll-Detail), die
    /// Welt-Übersicht `6` (Low-Zoom-Basis, LFH-207) → MapLibre überzoomt sie darüber als Kontext.
    pub maxzoom: u32,
}

/// Voll-Detail-Maxzoom der Regional-Packs (Shortbread z2–14).
const REGION_MAXZOOM: u32 = 14;
/// Maxzoom der Welt-Übersicht (Low-Zoom-Basis) — darüber überzoomt MapLibre sie als groben Kontext.
const WELT_MAXZOOM: u32 = 6;

/// GET /api/map/config — Basemap-Verfügbarkeit fürs Frontend, frisch aus der DB-Registry.
pub async fn config(
    // LLH-2200: nur mit Sitzung oder Lagebild-Link, wie der Karten-Proxy (LFH-1072). Die Antwort
    // nennt die URL direkter Quellen samt eingetragenem Anbieter-Schlüssel; die Seite `/extern`
    // fragt mit dem Schlüssel ihres Links.
    _zugriff: KartenZugriff,
    State(state): State<AppState>,
) -> Result<Json<KarteConfigAntwort>, AppError> {
    // Proxied Quellen (proxy=1) bekommen relative /api/map/proxy/...-URLs; die Upstream-`url`
    // (inkl. Key) verlässt den Server NIE über diesen Endpunkt. Direkte Quellen (proxy=0) werden
    // unverändert ausgeliefert (Browser lädt sie selbst).
    let online_styles: Vec<OnlineStyle> = repo::aktive_online_quellen_fuer_config(&state.pool)
        .await?
        .into_iter()
        .map(|q| {
            let typ = match q.typ.as_str() {
                "raster" => OnlineStyleTyp::Raster,
                _ => OnlineStyleTyp::Vektor,
            };
            let url = if q.proxy {
                proxy::proxy_config_url(q.id, &typ)
            } else {
                q.url
            };
            OnlineStyle {
                name: q.name,
                url,
                typ,
                attribution: q.attribution,
                hinweis: None,
                dunkel: q.dunkel,
            }
        })
        .collect();
    // Multi-Region (LFH-188): die Offline-Karte ist die Vereinigung ALLER bereiten Regionen. Je
    // Region ein region-adressierter Tile-Endpoint mit eigenem Cache-Bust-Token; das Frontend bindet
    // je Region eine eigene Vector-Source. Kein Datei-Open — Werte sind operator-deklariert (LFH-185).
    let mut offline_regionen: Vec<OfflineRegionConfig> =
        repo::sichtbare_offline_karten(&state.pool)
            .await?
            .into_iter()
            .map(|r| {
                // Cache-Bust-Token URL-safe halten (geaendert_at enthält Leerzeichen/Doppelpunkte).
                let v: String = r
                    .version
                    .chars()
                    .filter(|c| c.is_ascii_alphanumeric())
                    .collect();
                OfflineRegionConfig {
                    tiles_url: format!("/api/map/offline/{}/tiles/{{z}}/{{x}}/{{y}}?v={v}", r.id),
                    karte_id: r.id,
                    name: r.name,
                    attribution: r.lizenz,
                    format: grob_format(&r.format).to_string(),
                    maxzoom: REGION_MAXZOOM,
                }
            })
            .collect();
    // Welt-Übersicht (LFH-207): falls eingebettet, IMMER als unterste Basis-Ebene voranstellen
    // (Low-Zoom z2–6). Damit ist die Karte global nie leer; die Regional-Packs (maxzoom 14) zeichnen
    // sich mit Straßendetail darüber. `karte_id: 0` ist synthetisch (DB-ids ≥ 1 → kollisionsfrei).
    if let Some(version) = crate::karte::assets::welt_uebersicht_version() {
        offline_regionen.insert(
            0,
            OfflineRegionConfig {
                karte_id: 0,
                name: "Welt-Übersicht".into(),
                tiles_url: format!("/api/map/offline/world/tiles/{{z}}/{{x}}/{{y}}?v={version}"),
                attribution: Some("© OpenStreetMap contributors (ODbL)".into()),
                format: "vektor".into(),
                maxzoom: WELT_MAXZOOM,
            },
        );
    }
    // Kompat-Felder (LFH-188): erste sichtbare Region, damit alte Clients degradieren.
    let erste = offline_regionen.first();
    let offline_tiles_url = erste.map(|r| r.tiles_url.clone());
    let offline_attribution = erste.and_then(|r| r.attribution.clone());
    let offline_format = erste.map(|r| r.format.clone());
    // Bau-UI-Verfügbarkeit (LFH-203): reine Konfigurations-Prüfung, kein Netzwerk-Call zum
    // karten-service. Beide Werte müssen gesetzt sein — Token ohne URL (oder umgekehrt) ist keine
    // funktionsfähige Konfiguration.
    let karten_bau_verfuegbar =
        state.karten_service_url.is_some() && state.karten_service_token.is_some();
    Ok(Json(KarteConfigAntwort {
        online_styles,
        offline_verfuegbar: !offline_regionen.is_empty(),
        offline_tiles_url,
        offline_attribution,
        offline_format,
        offline_regionen,
        karten_bau_verfuegbar,
        fachebenen_abgeschaltet: state
            .fachebenen
            .abgeschaltet
            .iter()
            .map(|q| q.to_string())
            .collect(),
    }))
}

/// Grober Kachel-Typ je Blob-Format (LFH-185): `"vektor"` (pbf) oder `"raster"` (png/jpg/webp) —
/// steuert die Frontend-Style-Wahl. Kein Datei-Open (operator-deklariert in der DB).
fn grob_format(format: &str) -> &'static str {
    match format {
        "png" | "jpg" | "webp" => "raster",
        _ => "vektor",
    }
}

/// GET /api/map/offline/tiles/{z}/{x}/{y} — **Kompat-Endpoint** (LFH-188): Kachel der ERSTEN
/// sichtbaren Offline-Region (via `aktive_offline_karte_pfad_und_format`, LIMIT 1). Für alte
/// Clients ohne Multi-Region-Support; neue Clients nutzen den region-adressierten Endpoint.
pub async fn offline_tiles(
    State(state): State<AppState>,
    PfadParam((z, x, y)): PfadParam<(i64, i64, i64)>,
) -> Result<Response, AppError> {
    let Some((pfad_rel, format)) = repo::aktive_offline_karte_pfad_und_format(&state.pool).await?
    else {
        return Ok(StatusCode::NO_CONTENT.into_response());
    };
    serve_offline_tile(&state, &pfad_rel, &format, z, x, y).await
}

/// GET /api/map/offline/{karte_id}/tiles/{z}/{x}/{y} — region-adressierte Kachel EINER bereiten
/// Offline-Region (LFH-188, Multi-Region). Das Frontend bindet je sichtbarer Region eine eigene
/// Vector-Source auf diesen Endpoint. `204`, wenn die Region unbekannt/nicht bereit ist.
pub async fn offline_tiles_region(
    State(state): State<AppState>,
    PfadParam((karte_id, z, x, y)): PfadParam<(i64, i64, i64, i64)>,
) -> Result<Response, AppError> {
    let Some((pfad_rel, format)) =
        repo::offline_karte_pfad_und_format(&state.pool, karte_id).await?
    else {
        return Ok(StatusCode::NO_CONTENT.into_response());
    };
    serve_offline_tile(&state, &pfad_rel, &format, z, x, y).await
}

/// GET /api/map/offline/world/tiles/{z}/{x}/{y} — Kachel der eingebetteten Welt-Übersicht
/// (Low-Zoom-Basis, LFH-207), beim Start nach `karten_dir/welt-uebersicht.mbtiles` extrahiert.
/// `204`, wenn keine Welt-Übersicht eingebettet/extrahiert ist (dann fehlt die Datei → serve_offline_tile
/// liefert über den Containment-Check ohnehin 204). Immer Vektor (`pbf`, Shortbread).
pub async fn offline_welt_tiles(
    State(state): State<AppState>,
    PfadParam((z, x, y)): PfadParam<(i64, i64, i64)>,
) -> Result<Response, AppError> {
    serve_offline_tile(
        &state,
        crate::karte::assets::WELT_UEBERSICHT_DATEI,
        "pbf",
        z,
        x,
        y,
    )
    .await
}

/// Liest eine Kachel aus einer relativen MBTiles-Datei unter `karten_dir` und baut die Antwort.
/// Geteilt von `offline_tiles` (aktive/erste Region) und `offline_tiles_region` (per id). Vektor
/// (`pbf`) → gzip-MVT, Raster (`png`/`jpg`/`webp`) → Bild ohne Content-Encoding (LFH-185). Öffnet
/// die Datei read-only (gecacht je Pfad in `mbtiles::reader()`), Y-Flip in mbtiles.rs.
async fn serve_offline_tile(
    state: &AppState,
    pfad_rel: &str,
    format: &str,
    z: i64,
    x: i64,
    y: i64,
) -> Result<Response, AppError> {
    use crate::karte::mbtiles;
    // Range-Guard VOR `lies_tile`: z/x/y kommen roh (netzwerk-kontrolliert) aus der URL. `lies_tile`
    // shiftet `1i64 << z` für den TMS-Y-Flip — ein absurdes z (negativ oder > 24) würde im
    // Debug-Build panicken bzw. im Release-Build maskiert überlaufen. Kein valider XYZ-Zoom liegt
    // außerhalb von 0..=24.
    // Geteilter Guard mit dem Kachel-Proxy (LFH-930), samt oberer Grenze `x, y < 2^z`.
    if !proxy::kachel_koordinate_gueltig(z, x, y) {
        return Ok(StatusCode::NO_CONTENT.into_response());
    }
    // Pfad-Guard analog zum bisherigen tiles-Handler (relativ, kein Traversal).
    let p = FsPath::new(pfad_rel);
    if p.is_absolute() || p.components().any(|c| matches!(c, Component::ParentDir)) {
        return Ok(StatusCode::NO_CONTENT.into_response());
    }
    let voll = state.karten_dir.join(p);
    // Containment via canonicalize fängt zusätzlich Symlinks: der reale Zielpfad MUSS unter dem
    // realen karten_dir liegen, sonst keine Auslieferung (Parität zum `tiles`-Handler,
    // Defense-in-Depth gegen einen Symlink auf eine fremde SQLite-Datei → kein Blob-Leak). Geprüft
    // wird bei jeder Anfrage, auch beim Cache-Treffer: sqlx öffnet Verbindungen später erneut über
    // den Pfad. `canonicalize` blockiert (Dateisystem), deshalb im Blocking-Pool (LFH-934).
    let (basis, real) = {
        let basis_dir = state.karten_dir.clone();
        let ziel = voll.clone();
        tokio::task::spawn_blocking(move || (basis_dir.canonicalize(), ziel.canonicalize()))
            .await
            .map_err(|e| AppError::Internal(format!("Pfad auflösen: {e}")))?
    };
    let basis =
        basis.map_err(|e| AppError::Internal(format!("karten_dir nicht auflösbar: {e}")))?;
    let real = match real {
        Ok(r) if r.starts_with(&basis) => r,
        _ => return Ok(StatusCode::NO_CONTENT.into_response()),
    };
    // Gecacht je registriertem Pfad (LFH-934): mehrere Regionen behalten je ihren Pool.
    let pool = mbtiles::reader()
        .reader_fuer(&voll, &real, || mbtiles::oeffne_readonly(&real))
        .await
        .map_err(|e| AppError::Internal(format!("MBTiles öffnen: {e}")))?;
    match mbtiles::lies_tile(&pool, z, x, y).await {
        Ok(Some(daten)) => {
            let (content_type, encoding) = format_mime_encoding(format);
            let mut builder = Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, content_type)
                .header(header::CACHE_CONTROL, "public, max-age=86400");
            // Content-Encoding NUR bei gzip-MVT (pbf); Raster-Blobs sind unkomprimiert.
            if let Some(enc) = encoding {
                builder = builder.header(header::CONTENT_ENCODING, enc);
            }
            Ok(builder.body(Body::from(daten)).unwrap())
        }
        Ok(None) => Ok(StatusCode::NO_CONTENT.into_response()),
        Err(e) => Err(AppError::Internal(format!("Tile lesen: {e}"))),
    }
}

/// Content-Type + optionales Content-Encoding je Kachel-Blob-Format (LFH-185). Nur Vektor (`pbf`)
/// ist gzip-komprimiert (Shortbread-MVT); Raster-Blobs (png/jpg/webp) tragen KEIN Content-Encoding.
fn format_mime_encoding(format: &str) -> (&'static str, Option<&'static str>) {
    match format {
        "png" => ("image/png", None),
        "jpg" => ("image/jpeg", None),
        "webp" => ("image/webp", None),
        _ => ("application/x-protobuf", Some("gzip")), // pbf (Vektor, Default)
    }
}

/// Validiert das optionale Kachel-Format aus einem Request-Body (Default `pbf`, LFH-185); liefert
/// bei ungültigem Wert eine 400-Validation (`AppError::Validation`) statt eines DB-CHECK-500 —
/// konsistent zum typ-Check in `validiere_online`.
fn validiere_format(format: Option<&str>) -> Result<String, AppError> {
    let f = format
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("pbf");
    if !matches!(f, "pbf" | "png" | "jpg" | "webp") {
        return Err(AppError::Validation(format!(
            "Ungültiges Kachel-Format (pbf/png/jpg/webp): {f}"
        )));
    }
    Ok(f.to_string())
}

/// Hex-kodiert die ersten 16 Bytes (128 Bit reichen als ETag) eines Hashes.
fn hex_kurz(bytes: &[u8]) -> String {
    bytes.iter().take(16).map(|b| format!("{b:02x}")).collect()
}

/// Baut die Antwort für ein eingebettetes Offline-Asset (Glyphs/Sprite) oder `404`, wenn es
/// unter `pfad` nicht in `KartenAssets` liegt.
///
/// Cache (LFH-198): die Asset-URLs sind versionslos (`fonts/{stack}/{range}.pbf`,
/// `sprites/basemap…`). Ein langes `max-age` würde Clients nach einem Placeholder→real-Asset-Swap
/// (neues Binary, gleiche URL) bis zu einer Woche stale cachen lassen. Stattdessen ein
/// content-abhängiger, starker `ETag` (rust-embed liefert den sha256 der eingebetteten Datei zur
/// Compile-Zeit) + `Cache-Control: no-cache`: der Client darf cachen, MUSS aber bei jedem Load
/// revalidieren → `304`, solange das Asset gleich ist; frische Bytes, sobald es sich ändert.
fn embedded_antwort(pfad: &str, content_type: &str, if_none_match: Option<&str>) -> Response {
    let Some(f) = crate::karte::assets::KartenAssets::get(pfad) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let etag = format!("\"{}\"", hex_kurz(&f.metadata.sha256_hash()));
    if if_none_match == Some(etag.as_str()) {
        return Response::builder()
            .status(StatusCode::NOT_MODIFIED)
            .header(header::ETAG, &etag)
            .header(header::CACHE_CONTROL, "no-cache")
            .body(Body::empty())
            .unwrap();
    }
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CACHE_CONTROL, "no-cache")
        .header(header::ETAG, &etag)
        .body(Body::from(f.data.into_owned()))
        .unwrap()
}

/// Liest den `If-None-Match`-Header (für die Conditional-Requests der eingebetteten Assets).
fn if_none_match(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
}

/// GET /api/map/offline/fonts/{fontstack}/{datei} — eingebettete SDF-Glyphs (OFL).
/// `{datei}` = `<range>.pbf` (z. B. `0-255.pbf`), so wie MapLibres glyphs-Template es anfragt.
pub async fn offline_fonts(
    headers: HeaderMap,
    PfadParam((fontstack, datei)): PfadParam<(String, String)>,
) -> Response {
    // `.pbf` abstreifen: validiere_range erwartet `<int>-<int>` OHNE Suffix (src/karte/proxy.rs).
    let Some(range) = datei.strip_suffix(".pbf") else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    // Proxy-Validatoren gegen Path-Traversal wiederverwenden.
    if proxy::validiere_fontstack(&fontstack).is_err() || proxy::validiere_range(range).is_err() {
        return StatusCode::BAD_REQUEST.into_response();
    }
    embedded_antwort(
        &format!("fonts/{fontstack}/{datei}"),
        "application/x-protobuf",
        if_none_match(&headers),
    )
}

/// GET /api/map/offline/sprites/{datei} — eingebettetes Sprite (png/json, +@2x).
pub async fn offline_sprite(headers: HeaderMap, PfadParam(datei): PfadParam<String>) -> Response {
    // Nur bekannte Basisnamen zulassen (kein Traversal).
    let ct = if datei.ends_with(".png") {
        "image/png"
    } else if datei.ends_with(".json") {
        "application/json"
    } else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    if datei.contains('/') || datei.contains("..") {
        return StatusCode::BAD_REQUEST.into_response();
    }
    embedded_antwort(&format!("sprites/{datei}"), ct, if_none_match(&headers))
}

#[cfg(test)]
mod offline_assets_tests {
    use super::*;

    #[test]
    fn finde_nicht_registrierte_filtert_registrierte_und_part() {
        // Lokaler Region-Import (LFH-199): nur vorhandene, unregistrierte .mbtiles listen.
        let dir = std::env::temp_dir().join("lfh199-vorhandene-test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("bremen.mbtiles"), b"x").unwrap(); // vorhanden, unregistriert
        std::fs::write(dir.join("karte-1.mbtiles"), b"xx").unwrap(); // registriert → raus
        std::fs::write(dir.join("download.mbtiles.part"), b"xxx").unwrap(); // .part → raus
        std::fs::write(dir.join("notes.txt"), b"y").unwrap(); // kein mbtiles → raus
        let registrierte: HashSet<String> = ["karte-1.mbtiles".to_string()].into_iter().collect();
        let out = finde_nicht_registrierte(&dir, &registrierte);
        assert_eq!(out.len(), 1, "nur die unregistrierte .mbtiles: {out:?}");
        assert_eq!(out[0].dateiname, "bremen.mbtiles");
        assert_eq!(out[0].groesse, 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn offline_fonts_lehnt_bad_range_ab() {
        // Handler direkt aufrufen (kein Server nötig): Path ist ein Tuple-Wrapper.
        let r = offline_fonts(
            HeaderMap::new(),
            PfadParam(("Noto Sans Regular".into(), "boese.pbf".into())),
        )
        .await;
        assert_eq!(r.status(), StatusCode::BAD_REQUEST);
        // Ohne .pbf-Suffix ebenfalls ablehnen.
        let r2 = offline_fonts(
            HeaderMap::new(),
            PfadParam(("Noto Sans Regular".into(), "0-255".into())),
        )
        .await;
        assert_eq!(r2.status(), StatusCode::BAD_REQUEST);
    }

    // Positivpfad Glyphs: gültiger Fontstack (mit Leerzeichen) + Range → eingebettetes .pbf als
    // application/x-protobuf. Cache-Header bewusst nicht geprüft (siehe embedded_antwort-Tests).
    #[tokio::test]
    async fn offline_fonts_liefert_eingebettetes_pbf() {
        let r = offline_fonts(
            HeaderMap::new(),
            PfadParam(("Noto Sans Regular".into(), "0-255.pbf".into())),
        )
        .await;
        assert_eq!(r.status(), StatusCode::OK);
        assert_eq!(
            r.headers().get(header::CONTENT_TYPE).unwrap(),
            "application/x-protobuf"
        );
    }

    // Positivpfad Sprite: .json → application/json, .png → image/png.
    #[tokio::test]
    async fn offline_sprite_liefert_json_und_png() {
        let j = offline_sprite(HeaderMap::new(), PfadParam("basemap.json".into())).await;
        assert_eq!(j.status(), StatusCode::OK);
        assert_eq!(
            j.headers().get(header::CONTENT_TYPE).unwrap(),
            "application/json"
        );
        let p = offline_sprite(HeaderMap::new(), PfadParam("basemap.png".into())).await;
        assert_eq!(p.status(), StatusCode::OK);
        assert_eq!(p.headers().get(header::CONTENT_TYPE).unwrap(), "image/png");
    }

    // Sprite-Guards: unbekannte Endung → 400, Traversal → 400.
    #[tokio::test]
    async fn offline_sprite_lehnt_fremde_endung_und_traversal_ab() {
        assert_eq!(
            offline_sprite(HeaderMap::new(), PfadParam("basemap.txt".into()))
                .await
                .status(),
            StatusCode::BAD_REQUEST
        );
        assert_eq!(
            offline_sprite(HeaderMap::new(), PfadParam("../geheim.png".into()))
                .await
                .status(),
            StatusCode::BAD_REQUEST
        );
    }

    // A2 (LFH-198): eingebettete Assets tragen versionslose URLs. Statt 1-Woche-max-age (der beim
    // Placeholder→real-Asset-Swap bis 7 Tage stale cachen würde) → content-abhängiger ETag +
    // `no-cache` (Client cacht, revalidiert aber). Kein Staleness nach einem Binary-Update.
    #[test]
    fn embedded_antwort_setzt_etag_und_no_cache() {
        let r = embedded_antwort("sprites/basemap.json", "application/json", None);
        assert_eq!(r.status(), StatusCode::OK);
        assert_eq!(r.headers().get(header::CACHE_CONTROL).unwrap(), "no-cache");
        assert!(r.headers().get(header::ETAG).is_some(), "ETag gesetzt");
    }

    // Passendes If-None-Match → 304 (kein Body neu übertragen), ETag weiterhin gesetzt.
    #[test]
    fn embedded_antwort_304_bei_passendem_if_none_match() {
        let etag = embedded_antwort("sprites/basemap.json", "application/json", None)
            .headers()
            .get(header::ETAG)
            .unwrap()
            .to_str()
            .unwrap()
            .to_string();
        let r = embedded_antwort("sprites/basemap.json", "application/json", Some(&etag));
        assert_eq!(r.status(), StatusCode::NOT_MODIFIED);
        assert_eq!(r.headers().get(header::ETAG).unwrap(), &etag);
    }

    // Nicht-passender ETag → normale 200-Auslieferung.
    #[test]
    fn embedded_antwort_200_bei_fremdem_if_none_match() {
        let r = embedded_antwort(
            "sprites/basemap.json",
            "application/json",
            Some("\"veraltet\""),
        );
        assert_eq!(r.status(), StatusCode::OK);
    }
}

/// `Cache-Control` der Fachebenen-Antwort (LFH-594): der Browser darf sie halten, MUSS aber vor
/// jeder Verwendung per `If-None-Match` nachfragen — der Poll-Takt bestimmt die Aktualität, nicht
/// eine geratene Frische. `private`: kein geteilter Proxy-Cache dazwischen, über den Stand
/// entscheidet allein dieser Server.
const FACHEBENEN_CACHE_CONTROL: &str = "private, no-cache";

/// Antwort einer Fachebene mit ETag, bei passendem `If-None-Match` als `304` ohne Body (LFH-594).
///
/// Der ETag ist der Hash der ausgelieferten Bytes, nicht `gespeichert_at` des Cache-Eintrags:
/// so ändert er sich genau dann, wenn sich die Antwort ändert — auch bei Ebenen, die nicht aus
/// einem Eintrag, sondern je Anfrage entstehen (KRITIS aus dem Bestand, Energie je Ausschnitt,
/// Stale- und Offline-Umschläge). Die `bbox` braucht keinen eigenen Anteil: sie steht in der
/// URL, unter der der Browser speichert und nachfragt, und zwei Ausschnitte mit gleichem Inhalt
/// dürfen denselben ETag tragen. Serialisiert wird trotzdem bei jedem Abruf; gespart wird die
/// Leitung (Autobahn ~1,3 MB je Poll), nicht die Serverarbeit.
pub(crate) fn fachebene_antwort(
    antwort: &crate::karte::typen::FachebeneAntwort,
    req_headers: &HeaderMap,
) -> Result<Response, AppError> {
    use sha2::{Digest, Sha256};
    let bytes = serde_json::to_vec(antwort)
        .map_err(|e| AppError::Internal(format!("Fachebene nicht serialisierbar: {e}")))?;
    let etag = etag_von(&hex_kurz(&Sha256::digest(&bytes)));
    if if_none_match_matcht(req_headers, &etag) {
        return Ok((
            StatusCode::NOT_MODIFIED,
            [
                (header::ETAG, etag),
                (header::CACHE_CONTROL, FACHEBENEN_CACHE_CONTROL.to_string()),
            ],
        )
            .into_response());
    }
    Ok((
        [
            (header::CONTENT_TYPE, "application/json".to_string()),
            (header::ETAG, etag),
            (header::CACHE_CONTROL, FACHEBENEN_CACHE_CONTROL.to_string()),
        ],
        bytes,
    )
        .into_response())
}

/// GET /api/map/overlays/{quelle} — externe Lagedaten als GeoJSON-Umschlag, bedingt
/// abrufbar über `ETag`/`If-None-Match` (LFH-594, s. [`fachebene_antwort`]).
pub async fn fachebenen(
    // LLH-2200: erstes Argument wie bei den Proxy-Routen, ohne Sitzung oder Lagebild-Link 401,
    // bevor Cache oder Quelle gefragt werden: Fremde lösten sonst je Ausschnitt einen Abruf bei
    // Overpass oder Copernicus aus.
    _zugriff: KartenZugriff,
    State(state): State<AppState>,
    headers: HeaderMap,
    PfadParam(quelle): PfadParam<String>,
    Query(params): Query<HashMap<String, String>>,
) -> Result<Response, AppError> {
    // LLH-2104: eine abgeschaltete Ebene fragt weder Cache noch Quelle (MoWaS-Auflage
    // „nicht gewerblich“ bei `nina`); vor jedem anderen Schritt, auch vor dem ETag-Vergleich.
    if state.fachebenen.is_abgeschaltet(&quelle) {
        return Err(AppError::NotFound);
    }
    let bbox = params.get("bbox").map(|s| s.as_str());
    // Fachebenen-Cache liegt in einer eigenen Cache-DB (F09/LFH-240: keine Konkurrenz um den
    // operativen Writer); Fallback auf den operativen Pool, falls sie nicht anlegbar ist.
    let cache = crate::cache_db::cache_pool(&state.karten_dir).await;
    let cache_pool = cache.as_ref().unwrap_or(&state.pool);
    let antwort = match quelle.as_str() {
        "dwd" => quellen::fetch_dwd(&state.fachebenen, cache_pool).await,
        "pegelonline" => quellen::fetch_pegelonline(&state.fachebenen, cache_pool).await,
        "nina" => quellen::fetch_nina(&state.fachebenen, cache_pool).await,
        "hochwasser" => quellen::fetch_hochwasser(&state.fachebenen, cache_pool).await,
        "autobahn" => quellen::fetch_autobahn(&state.fachebenen, cache_pool).await,
        // LLH-1637: Rastanlagen derselben Quelle, eigene Ebene mit 24 h TTL.
        "autobahn_parken" => quellen::fetch_autobahn_parken(&state.fachebenen, cache_pool).await,
        "luftqualitaet" => quellen::fetch_luftqualitaet(&state.fachebenen, cache_pool).await,
        "odl" => quellen::fetch_odl(&state.fachebenen, cache_pool).await,
        // KRITIS (LFH-83) kommt aus dem Extrakt-Bestand — kein externer Abruf je Anfrage.
        "kritis" => {
            let bbox =
                bbox.ok_or_else(|| AppError::Validation("bbox-Parameter erforderlich".into()))?;
            let bbox = crate::karte::typen::Bbox::parse(bbox).map_err(AppError::Validation)?;
            crate::karte::kritis::bestand::abfrage(cache_pool, &bbox).await
        }
        // LFH-81: wie KRITIS bbox-pflichtig (OSM je Ausschnitt, MaStR bundesweit gecacht und
        // je Anfrage auf den Ausschnitt gefiltert).
        "energie" => {
            let bbox =
                bbox.ok_or_else(|| AppError::Validation("bbox-Parameter erforderlich".into()))?;
            quellen::fetch_energie(&state.fachebenen, cache_pool, bbox).await?
        }
        // LLH-1200: bbox-pflichtig wie Energie; `archiv=1` nimmt auch abgeschlossene
        // Aktivierungen, die älter als 30 Tage sind.
        "copernicus" => {
            let bbox =
                bbox.ok_or_else(|| AppError::Validation("bbox-Parameter erforderlich".into()))?;
            let archiv = params.get("archiv").is_some_and(|a| a == "1");
            crate::karte::copernicus::fetch_copernicus(&state.fachebenen, cache_pool, bbox, archiv)
                .await?
        }
        _ => return Err(AppError::Validation(format!("Unbekannte Quelle: {quelle}"))),
    };
    fachebene_antwort(&antwort, &headers)
}

/// GET /api/map/overlays/copernicus/images?bbox=…[&archiv=1] — Satellitenbilder der gezeigten
/// Copernicus-Produkte (LLH-2021), im Umschlag der Fachebenen und bedingt abrufbar wie sie.
pub async fn copernicus_bilder(
    // LLH-2200: wie [`fachebenen`].
    _zugriff: KartenZugriff,
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<HashMap<String, String>>,
) -> Result<Response, AppError> {
    let cache = crate::cache_db::cache_pool(&state.karten_dir).await;
    let cache_pool = cache.as_ref().unwrap_or(&state.pool);
    let archiv = params.get("archiv").is_some_and(|a| a == "1");
    let antwort = crate::karte::copernicus_bilder::fetch_copernicus_bilder(
        &state.fachebenen,
        cache_pool,
        &state.karten_dir,
        params.get("bbox").map(String::as_str),
        archiv,
    )
    .await?;
    fachebene_antwort(&antwort, &headers)
}

/// Cache-Kopf einer Copernicus-Bildkachel: privat wie die Proxy-Kacheln (LFH-1072), nur Angemeldete
/// bekommen sie; ein Tag, weil der Server Kopf und Kachel bis zur Verdrängung hält.
pub const COPERNICUS_KACHEL_CACHE_CONTROL: &str = "private, max-age=86400, immutable";

/// GET /api/map/overlays/copernicus/images/{bild}/{z}/{x}/{y} — PNG-Kachel eines Bildes
/// (LLH-2021). Nur Kennungen aus der Bilderliste, nie Pfade: 404 sonst, 400 bei falscher Kachel,
/// 204 ohne Inhalt, 502, wenn die Quelle fehlt und die Kachel nicht im Cache liegt.
pub async fn copernicus_bild_kachel(
    // Erstes Argument wie bei den Proxy-Routen: ohne Sitzung 401, bevor Kennung oder Kachel
    // geprüft werden und bevor ein Abruf die Quelle erreicht.
    _zugriff: KartenZugriff,
    State(state): State<AppState>,
    PfadParam((bild, z, x, y)): PfadParam<(String, i64, i64, i64)>,
) -> Result<Response, AppError> {
    use crate::karte::copernicus_bilder::{
        hole_bereich_s3, liefere_kachel, KachelAntwort, KachelFehler,
    };
    let cache = crate::karte::tile_cache::cache_oeffnen(&state.karten_dir)
        .await
        .map_err(|e| AppError::ServiceUnavailable(format!("Kachel-Cache nicht verfügbar: {e}")))?;
    match liefere_kachel(&cache, &hole_bereich_s3, &bild, z, x, y).await {
        Ok(KachelAntwort::Png(png)) => Ok((
            [
                (header::CONTENT_TYPE, "image/png"),
                (header::CACHE_CONTROL, COPERNICUS_KACHEL_CACHE_CONTROL),
            ],
            png,
        )
            .into_response()),
        Ok(KachelAntwort::Leer) => Ok(StatusCode::NO_CONTENT.into_response()),
        Err(KachelFehler::Unbekannt) => Err(AppError::NotFound),
        Err(KachelFehler::Ungueltig) => {
            Err(AppError::Validation("Keine gültige Kachel z/x/y".into()))
        }
        Err(KachelFehler::Quelle(e)) => {
            tracing::warn!("Copernicus-Bildkachel: {e}");
            Err(AppError::BadGateway(
                "Satellitenbild nicht erreichbar".into(),
            ))
        }
    }
}

// ===== Admin-CRUD der Karten-Registry (alle hinter BetreiberUser, LLH-2222) =====

fn default_aktiv() -> bool {
    true
}

/// Proxy ist Default-an (LFH-190): neue Quellen werden serverseitig geproxt + gecacht. Abschaltbar
/// pro Quelle (manche Anbieter, z. B. OSM-Standard-Tiles, verbieten Proxying/Caching).
fn default_proxy() -> bool {
    true
}

/// Request-Body zum Anlegen/Aktualisieren einer Online-Quelle.
#[derive(Debug, Deserialize)]
pub struct OnlineQuelleBody {
    pub name: String,
    pub url: String,
    pub typ: String,
    pub attribution: Option<String>,
    #[serde(default)]
    pub sortier: i64,
    #[serde(default = "default_aktiv")]
    pub aktiv: bool,
    /// Serverseitig proxen + cachen (LFH-182/190). Default **true** (Weglassen ⇒ proxen);
    /// abschaltbar pro Quelle für proxy-verbotene Anbieter.
    #[serde(default = "default_proxy")]
    pub proxy: bool,
    /// Dunkle Grundlage (LLH-1486). Default **false**: eine Online-Karte gilt als hell.
    #[serde(default)]
    pub dunkel: bool,
}

/// Request-Body zum Registrieren einer Offline-Karte (Grundstein: vorhandene Datei).
#[derive(Debug, Deserialize)]
pub struct OfflineKarteBody {
    pub name: String,
    pub pfad: String,
    pub quell_url: Option<String>,
    pub lizenz: Option<String>,
    pub kachel_schema: Option<String>,
    /// Kachel-Format (LFH-185): `pbf` (Default, Vektor) oder `png`/`jpg`/`webp` (Raster).
    pub format: Option<String>,
    #[serde(default)]
    pub sortier: i64,
}

/// PATCH-Body einer Online-Quelle (LFH-306, echter Teil-Patch): **jedes** Feld ist optional,
/// absent = unverändert. Bewusst getrennt von [`OnlineQuelleBody`], der seine Pflichtfelder
/// beim Anlegen weiterhin strukturell erzwingt.
///
/// **Kein `#[serde(default …)]`** an `sortier`/`aktiv`/`proxy`: der Default `proxy = true`
/// des Anlege-Bodys machte aus jedem PATCH ohne `proxy` ein stilles Zurückschalten einer
/// bewusst direkt geladenen Quelle auf den Proxy — inklusive Invalidierung ihrer
/// Kachel-Slots.
///
/// `attribution` ist Tri-State, aber NICHT weil die Spalte geleert werden dürfte: die
/// Lizenzauflage macht sie zur Pflicht. Der Tri-State trennt allein `null`/`""`
/// (Leerwunsch → 400) von „nicht gesendet" (zulässig, solange der gespeicherte Wert trägt);
/// ein schlichtes `Option<String>` kollabierte beides zu `None` und ließe `null` durch.
#[derive(Debug, Deserialize)]
pub struct OnlineQuellePatch {
    pub name: Option<String>,
    pub url: Option<String>,
    pub typ: Option<String>,
    #[serde(default, deserialize_with = "deserialize_optional_field")]
    pub attribution: Option<Option<String>>,
    pub sortier: Option<i64>,
    pub aktiv: Option<bool>,
    pub proxy: Option<bool>,
    pub dunkel: Option<bool>,
}

/// Normalisierter Teil-Patch: nur die gesendeten Felder sind `Some`.
struct OnlinePatchNormalisiert {
    name: Option<String>,
    url: Option<String>,
    typ: Option<String>,
    attribution: Option<String>,
    sortier: Option<i64>,
    aktiv: Option<bool>,
    proxy: Option<bool>,
    dunkel: Option<bool>,
    /// `url` ODER `proxy` standen im Patch → die Proxy-Slots der Quelle sind stale.
    beruehrt_proxy_ziel: bool,
}

impl OnlinePatchNormalisiert {
    fn felder(&self) -> OnlineQuelleFelder<'_> {
        OnlineQuelleFelder {
            name: self.name.as_deref(),
            url: self.url.as_deref(),
            typ: self.typ.as_deref(),
            attribution: self.attribution.as_deref(),
            sortier: self.sortier,
            aktiv: self.aktiv,
            proxy: self.proxy,
            dunkel: self.dunkel,
        }
    }
}

/// SSRF-/Platzhalter-Vorabprüfung einer **proxied** Quell-URL (LFH-182).
///
/// Geteilt von Anlegen und Teil-PATCH, damit das Download-Gate nur an EINER Stelle
/// definiert ist. URL roh belassen (kein `Url`-Roundtrip — der würde `{}` percent-kodieren),
/// aber vorab prüfen: nur unterstützte Platzhalter, und SSRF-Check auf einer
/// materialisierten Probe (Platzhalter durch 0/Dummy ersetzt).
fn pruefe_proxy_url(url: &str) -> Result<(), AppError> {
    let unbekannt = proxy::unbekannte_platzhalter(url);
    if !unbekannt.is_empty() {
        return Err(AppError::Validation(format!(
            "Nicht unterstützte Platzhalter in der Proxy-URL: {}",
            unbekannt.join(", ")
        )));
    }
    let probe = proxy::subst_template(&proxy::subst_glyphs(url, "a", "0-0"), 0, 0, 0);
    let parsed = reqwest::Url::parse(&probe)
        .map_err(|e| AppError::Validation(format!("Ungültige Proxy-URL: {e}")))?;
    download::url_ist_sicher(&parsed).map_err(AppError::Validation)
}

/// Validiert einen Teil-PATCH gegen den **Effektivzustand** (Patch gewinnt, sonst Bestand).
///
/// Die beiden mehrspaltigen Invarianten dieser Route hängen am gemergten Zustand, nicht am
/// Body allein:
///
/// 1. **Attribution ist Pflicht** (Lizenzauflage). Ein PATCH ohne das Feld ist zulässig —
///    aber nur, solange der GESPEICHERTE Wert trägt. `null`/`""` bleibt 400.
/// 2. **Das SSRF-/Platzhalter-Gate hängt am Paar (`url`, `proxy`)**, nicht an `url` allein.
///    `{"proxy":true}` auf eine Quelle mit interner, direkt geladener URL wäre sonst ein
///    Bypass des Download-Gates: der Server begänne, eine interne Adresse selbst zu holen,
///    ohne dass die URL je geprüft wurde. Deshalb läuft die Prüfung, sobald `url` ODER
///    `proxy` im Patch steht — immer gegen das effektive Paar.
///
/// Geschrieben wird trotzdem **nur der Patch**, nie der gemergte Zustand (das wäre wieder
/// Vollersatz).
fn validiere_online_patch(
    body: OnlineQuellePatch,
    bestand: &OnlineQuelle,
) -> Result<OnlinePatchNormalisiert, AppError> {
    let name = match &body.name {
        Some(n) => {
            let n = pflicht(&n, "Name")?;
            Some(n.to_string())
        }
        None => None,
    };
    let url = match &body.url {
        Some(u) => {
            let u = pflicht(&u, "URL")?;
            Some(u.to_string())
        }
        None => None,
    };
    if let Some(t) = &body.typ {
        if t != "vektor" && t != "raster" {
            return Err(AppError::Validation(
                "Typ muss 'vektor' oder 'raster' sein".into(),
            ));
        }
    }
    let attribution_pflicht =
        || AppError::Validation("Attribution ist Pflicht (Lizenzauflage)".into());
    let attribution = match &body.attribution {
        // Gesendet: muss nach dem Trimmen tragen — `null` wie `""` sind Leerwunsch → 400.
        Some(wert) => Some(
            wert.as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(attribution_pflicht)?
                .to_string(),
        ),
        // Nicht gesendet: der gespeicherte Wert muss die Pflicht tragen.
        None => {
            bestand
                .attribution
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(attribution_pflicht)?;
            None
        }
    };

    // Das Gate hängt am EFFEKTIVEN Paar (url, proxy), nicht am Body allein. Die https-Pflicht
    // direkter Quellen greift nur bei einem geänderten Paar: eine Altquelle mit `http://` lässt
    // sich so weiter umbenennen oder abschalten (LLH-2234).
    let beruehrt_proxy_ziel = body.url.is_some() || body.proxy.is_some();
    if beruehrt_proxy_ziel {
        let url_effektiv = url.as_deref().unwrap_or(&bestand.url);
        let proxy_effektiv = body.proxy.unwrap_or(bestand.proxy);
        if proxy_effektiv {
            pruefe_proxy_url(url_effektiv)?;
        } else if url_effektiv != bestand.url || proxy_effektiv != bestand.proxy {
            // Das Formular schickt `url` und `proxy` immer mit; geprüft wird nur ein neues Paar.
            pruefe_direkte_url(url_effektiv)?;
        }
    }

    Ok(OnlinePatchNormalisiert {
        name,
        url,
        typ: body.typ,
        attribution,
        sortier: body.sortier,
        aktiv: body.aktiv,
        proxy: body.proxy,
        dunkel: body.dunkel,
        beruehrt_proxy_ziel,
    })
}

/// `true`, wenn die URL mit `https://` beginnt (getrimmt, Groß/Klein egal).
fn is_https(url: &str) -> bool {
    url.trim()
        .get(..8)
        .is_some_and(|p| p.eq_ignore_ascii_case("https://"))
}

/// Direkte Quellen (proxy=0) lädt der Browser selbst, und die scharfe App-CSP lässt fremde Hosts
/// nur über `https:` zu (LLH-2234, ADR-0127). Eine `http://`-Direktquelle lüde nie; der Proxy
/// holt sie dagegen weiter. Form gültig, Lage verbietet: 422 (`src/AGENTS.md`, Statuscodes).
fn pruefe_direkte_url(url: &str) -> Result<(), AppError> {
    if is_https(url) {
        Ok(())
    } else {
        Err(AppError::UnprocessableEntity(
            "Direkte Kartenquellen brauchen https://. Für http-Quellen den Server-Proxy einschalten."
                .into(),
        ))
    }
}

/// Validiert + normalisiert einen Online-Quelle-Body zum **Anlegen**.
/// Name/URL nicht leer (getrimmt), `typ ∈ {vektor,raster}`, **Attribution Pflicht** (Lizenzauflage).
fn validiere_online(body: OnlineQuelleBody) -> Result<OnlineQuelleEingabe, AppError> {
    let name = pflicht(&body.name, "Name")?;
    let url = pflicht(&body.url, "URL")?;
    if body.typ != "vektor" && body.typ != "raster" {
        return Err(AppError::Validation(
            "Typ muss 'vektor' oder 'raster' sein".into(),
        ));
    }
    let attribution = body
        .attribution
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| AppError::Validation("Attribution ist Pflicht (Lizenzauflage)".into()))?
        .to_string();
    let proxy_effektiv = body.proxy;
    // Proxied Quellen (key-basiert) durchlaufen das SSRF-/Platzhalter-Gate. Direkte Quellen
    // (proxy=0) bleiben unverändert: der Browser lädt sie selbst, keine Server-seitige
    // Prüfung nötig.
    if proxy_effektiv {
        pruefe_proxy_url(&url)?;
    } else {
        pruefe_direkte_url(&url)?;
    }
    Ok(OnlineQuelleEingabe {
        name: name.to_string(),
        url: url.to_string(),
        typ: body.typ,
        attribution: Some(attribution),
        sortier: body.sortier,
        aktiv: body.aktiv,
        proxy: proxy_effektiv,
        dunkel: body.dunkel,
    })
}

/// GET /api/map/online-sources — alle Online-Quellen. Lesen: admin ODER Führungskraft
/// (read-only), Muster wie `org_einstellungen` — Schreiben nur der Betreiber (LLH-2222).
pub async fn online_liste(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<Vec<OnlineQuelle>>, AppError> {
    if !benutzer.darf_admin_bereich() {
        return Err(AppError::Forbidden);
    }
    let mut quellen = repo::liste_online_quellen(&state.pool).await?;
    // darf_admin_bereich() schließt Führungskräfte (read-only) ein. Die Upstream-`url` einer
    // proxied Quelle enthält den Key → nur dem Betreiber (der sie eingegeben hat) im Klartext
    // zeigen, für alle anderen maskieren, auch den Admin einer Org (LLH-2222).
    let mut conn = state.pool.acquire().await?;
    if !state.betreiber.ist_betreiber(&mut conn, &benutzer).await? {
        for q in &mut quellen {
            if q.proxy {
                q.url = "***".into();
            }
        }
    }
    Ok(Json(quellen))
}

/// POST /api/map/online-sources — neue Online-Quelle anlegen (Admin).
pub async fn online_anlegen(
    State(state): State<AppState>,
    _betreiber: BetreiberUser,
    JsonBody(body): JsonBody<OnlineQuelleBody>,
) -> Result<(StatusCode, Json<OnlineQuelle>), AppError> {
    let eingabe = validiere_online(body)?;
    let quelle = repo::anlegen_online_quelle(&state.pool, &eingabe).await?;
    Ok((StatusCode::CREATED, Json(quelle)))
}

/// GET /api/map/online-sources/catalog — kuratierter Vorschlagskatalog (eingebaute Shortlist).
pub async fn online_katalog(_betreiber: BetreiberUser) -> Result<Json<Vec<OnlineStyle>>, AppError> {
    Ok(Json(default_online_styles()))
}

/// PATCH /api/map/online-sources/{id} — Online-Quelle teilweise aktualisieren (Admin).
///
/// Echter Teil-Patch (LFH-306): Feld absent = unverändert. Validiert gegen den
/// Effektivzustand — insbesondere läuft das SSRF-Gate auch bei `{"proxy":true}` ohne `url`.
pub async fn online_aktualisieren(
    State(state): State<AppState>,
    _betreiber: BetreiberUser,
    PfadParam(id): PfadParam<i64>,
    JsonBody(body): JsonBody<OnlineQuellePatch>,
) -> Result<Json<OnlineQuelle>, AppError> {
    // Bestand zuerst — liefert zugleich das 404 für unbekannte ids.
    let bestand = repo::finde_online_quelle(&state.pool, id)
        .await?
        .ok_or(AppError::NotFound)?;
    let n = validiere_online_patch(body, &bestand)?;
    let aktualisiert = repo::patche_online_quelle(&state.pool, id, n.felder())
        .await?
        .ok_or(AppError::NotFound)?;
    // Nur wenn `url` oder `proxy` im Patch standen, sind die Slots stale. Ein reiner
    // Umbenenn-/Sortier-Patch darf den Kachel-Cache der Quelle NICHT wegwerfen.
    if n.beruehrt_proxy_ziel {
        repo::slots_loeschen(&state.pool, id).await?;
    }
    Ok(Json(aktualisiert))
}

/// DELETE /api/map/online-sources/{id} — Online-Quelle löschen (Admin).
pub async fn online_loeschen(
    State(state): State<AppState>,
    _betreiber: BetreiberUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    if repo::loesche_online_quelle(&state.pool, id).await? {
        // Verwaiste Proxy-Slots explizit entfernen (zusätzlich zu ON DELETE CASCADE, dessen
        // Enforcement in SQLite PRAGMA-abhängig ist).
        repo::slots_loeschen(&state.pool, id).await?;
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(AppError::NotFound)
    }
}

/// GET /api/map/offline-maps — alle Offline-Karten. Lesen: admin ODER Führungskraft (read-only).
/// Listen-Antwort = DB-Zeile + Live-Download-Fortschritt. `geladen`/`gesamt` (Bytes) kommen nur
/// für `status='laedt'` aus dem transienten In-Memory-State (keine DB-Spalte); `gesamt` ist
/// `null`, wenn die Quelle keine Content-Length lieferte. Das Frontend rendert daraus den
/// Fortschrittsbalken.
#[derive(Debug, Serialize, ToSchema)]
pub struct OfflineKarteAntwort {
    #[serde(flatten)]
    pub karte: OfflineKarte,
    pub geladen: Option<i64>,
    pub gesamt: Option<i64>,
    /// True, wenn der Katalog für DIESELBE Karte (über den Namen) inzwischen eine ANDERE (neuere)
    /// Quell-URL führt als die installierte `quell_url` → im UI „Update verfügbar". Offline-Check
    /// (rein gegen den eingebauten Katalog, kein Netz). Lädt der Katalog/Mirror einen neueren
    /// Stand (anderes Datum in der URL), wird das hier automatisch sichtbar.
    pub update_verfuegbar: bool,
    /// Aktuelle Katalog-URL dieser Karte, wenn ein Update verfügbar ist (für den Re-Download).
    pub katalog_url: Option<String>,
    /// SHA256-Pin der aktuellen Katalog-URL (für den verifizierten Re-Download beim Update).
    pub katalog_sha256: Option<String>,
    /// LFH-993: Heruntergeladene Karte (gemanagter Pfad) mit Quell-URL — nur sie kann „Jetzt
    /// aktualisieren“ und die automatische Aktualisierung. Registrierte Karten fasst der Hub nicht
    /// an.
    pub aktualisierbar: bool,
}

/// Extrahiert `(geladen, gesamt)`-Bytes aus einem Download-Fortschritt für die Liste. `gesamt` ist
/// `None`, wenn die Quelle keine Content-Length lieferte (`0` = unbekannt).
fn fortschritt_werte(f: &Fortschritt) -> (i64, Option<i64>) {
    let g = f.gesamt.load(Ordering::Relaxed);
    (
        f.geladen.load(Ordering::Relaxed) as i64,
        (g > 0).then_some(g as i64),
    )
}

/// GET /api/map/offline-maps — alle Offline-Karten. Lesen: admin ODER Führungskraft (read-only).
/// Ein passender Katalog-Eintrag für ein Update: gleicher `name`, andere (neuere) `url` — und
/// **vollständig gepinnt/lieferbar** (echte URL + sha256). Ein ungebauter Platzhalter (TODO-URL)
/// wird NIE als Update angeboten, sonst liefe „Aktualisieren" auf eine nicht-ladbare URL
/// (LFH-206-Bugfix). Karten ohne `quell_url` (z. B. per eigener URL registriert) gelten als aktuell.
///
/// LFH-993: Auch bei GLEICHER URL ist ein Eintrag neuer, wenn sein Pin von der Prüfsumme der
/// installierten Datei abweicht — die Dateinamen tragen nur das Datum, ein zweiter Bau am selben
/// Tag behält die URL. Ohne installierte Prüfsumme lässt sich das nicht belegen → aktuell.
pub(crate) fn finde_update_eintrag<'a>(
    name: &str,
    quell_url: Option<&str>,
    sha256_installiert: Option<&str>,
    katalog: &'a [OfflineKatalogEintrag],
) -> Option<&'a OfflineKatalogEintrag> {
    let qu = quell_url?;
    katalog.iter().find(|e| {
        let neuer_pin = matches!(
            (e.sha256.as_deref(), sha256_installiert),
            (Some(pin), Some(ist)) if pin != ist
        );
        e.name == name && (e.url != qu || neuer_pin) && crate::config::eintrag_ist_lieferbar(e)
    })
}

#[cfg(test)]
mod update_check_tests {
    use super::*;

    fn eintrag(name: &str, url: &str, sha256: Option<String>) -> OfflineKatalogEintrag {
        OfflineKatalogEintrag {
            name: name.into(),
            url: url.into(),
            region: "X".into(),
            groesse: 1_000,
            lizenz: "© OSM (ODbL)".into(),
            kachel_schema: "shortbread".into(),
            quelle: "t".into(),
            sha256,
            gruppe: None,
            adressindex: None,
        }
    }

    #[test]
    fn kein_update_auf_ungebauten_platzhalter() {
        // LFH-206: ein ungebauter Platzhalter ohne Pin (nicht lieferbar) darf NIE als Update
        // erscheinen — sonst lädt „Aktualisieren" eine nicht-ladbare URL (der Bug, den Schweiz/NRW
        // auslösten).
        let katalog = vec![eintrag(
            "Schweiz",
            "https://karten.example/switzerland.shortbread.mbtiles",
            None,
        )];
        assert!(finde_update_eintrag(
            "Schweiz",
            Some("https://mirror.example/switzerland.20260701.mbtiles"),
            None,
            &katalog,
        )
        .is_none());
    }

    #[test]
    fn update_auf_lieferbaren_neueren_eintrag() {
        let katalog = vec![eintrag(
            "Schweiz",
            "https://mirror.example/switzerland.20260706.mbtiles",
            Some("a".repeat(64)),
        )];
        let hit = finde_update_eintrag(
            "Schweiz",
            Some("https://mirror.example/switzerland.20260701.mbtiles"),
            None,
            &katalog,
        );
        assert_eq!(
            hit.map(|e| e.url.as_str()),
            Some("https://mirror.example/switzerland.20260706.mbtiles")
        );
    }

    #[test]
    fn kein_update_bei_gleicher_url_oder_ohne_quelle() {
        let katalog = vec![eintrag(
            "Schweiz",
            "https://mirror.example/switzerland.20260706.mbtiles",
            Some("a".repeat(64)),
        )];
        // Gleiche URL → aktuell, kein Update.
        assert!(finde_update_eintrag(
            "Schweiz",
            Some("https://mirror.example/switzerland.20260706.mbtiles"),
            None,
            &katalog
        )
        .is_none());
        // Keine quell_url (eigene URL registriert) → gilt als aktuell.
        assert!(finde_update_eintrag("Schweiz", None, None, &katalog).is_none());
    }

    #[test]
    fn zweiter_bau_am_selben_tag_mit_anderem_pin_ist_update() {
        // LFH-993: Der Dateiname trägt nur das Datum; ein zweiter Bau am selben Tag behält die URL.
        let url = "https://mirror.example/switzerland.20260706.mbtiles";
        let katalog = vec![eintrag("Schweiz", url, Some("b".repeat(64)))];
        let hit = finde_update_eintrag("Schweiz", Some(url), Some(&"a".repeat(64)), &katalog);
        assert_eq!(hit.map(|e| e.url.as_str()), Some(url));
    }

    #[test]
    fn gleiche_url_und_gleicher_pin_ist_aktuell() {
        let url = "https://mirror.example/switzerland.20260706.mbtiles";
        let katalog = vec![eintrag("Schweiz", url, Some("a".repeat(64)))];
        assert!(
            finde_update_eintrag("Schweiz", Some(url), Some(&"a".repeat(64)), &katalog).is_none()
        );
    }

    #[test]
    fn gleiche_url_ohne_installierte_pruefsumme_ist_aktuell() {
        // Ohne eigene Prüfsumme (registrierte Karte) lässt sich ein Neubau nicht belegen.
        let url = "https://mirror.example/switzerland.20260706.mbtiles";
        let katalog = vec![eintrag("Schweiz", url, Some("b".repeat(64)))];
        assert!(finde_update_eintrag("Schweiz", Some(url), None, &katalog).is_none());
    }
}

pub async fn offline_liste(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<Vec<OfflineKarteAntwort>>, AppError> {
    if !benutzer.darf_admin_bereich() {
        return Err(AppError::Forbidden);
    }
    let rows = repo::liste_offline_karten(&state.pool).await?;
    // Quell-URL im Klartext nur für den Betreiber (LLH-2222); Führungskräfte und Admins einer Org
    // sehen sie ohne Geheimnis (LLH-2202).
    let mut conn = state.pool.acquire().await?;
    let ist_betreiber = state.betreiber.ist_betreiber(&mut conn, &benutzer).await?;
    drop(conn);
    // Hybrid-Katalog aus dem prozessweiten Cache (LFH-199) — kein Netz-Call in der Liste; den Fetch
    // macht der `offline_katalog`-Handler und füllt den Cache, den wir hier für den Update-Check
    // mitnutzen.
    let katalog = crate::karte::katalog::katalog_aus_cache();
    // Ladende Karten mit Live-Bytes aus dem In-Memory-Fortschritt anreichern (kein await unter
    // dem Lock).
    let map = download::lies_fortschritt(&state.download_fortschritt);
    let antwort: Vec<OfflineKarteAntwort> = rows
        .into_iter()
        .map(|k| {
            // Fortschritt für JEDE Zeile mit laufendem Download-Eintrag zeigen — nicht nur
            // status='laedt' (Neu-Zeile-Download), sondern auch den In-Place-Reload (B3), der die
            // Zeile bewusst 'bereit'+aktiv lässt, damit die alte Datei bis zum Swap weiterserviert.
            let (geladen, gesamt) = match map.get(&k.id) {
                Some(f) => {
                    let (g, ge) = fortschritt_werte(f);
                    (Some(g), ge)
                }
                None => (None, None),
            };
            // Update-Erkennung: gleicher Name, andere (neuere) URL — aber NUR gegen einen
            // LIEFERBAREN Katalog-Eintrag (gepinnt, echte URL). Sonst böte ein ungebauter
            // compiled-in Platzhalter (TODO-URL) sich als „Update" an und „Aktualisieren" liefe
            // auf eine nicht-ladbare URL (LFH-206-Bugfix; tritt v.a. mit leerem Katalog-Cache nach
            // Neustart auf, wo nur die compiled-in Platzhalter greifen).
            let neuere = finde_update_eintrag(
                &k.name,
                k.quell_url.as_deref(),
                k.sha256.as_deref(),
                &katalog,
            );
            let aktualisierbar = ist_gemanagt(&k) && k.quell_url.is_some();
            // LLH-2202: Führungskräfte sehen die Quell-URL ohne Query (Token einer signierten
            // Bucket-URL), Fragment und Anmeldedaten; der Pfad trägt den Datenstand.
            let mut k = k;
            if !ist_betreiber {
                k.quell_url = k
                    .quell_url
                    .as_deref()
                    .and_then(download::quell_url_ohne_geheimnis);
            }
            OfflineKarteAntwort {
                aktualisierbar,
                karte: k,
                geladen,
                gesamt,
                update_verfuegbar: neuere.is_some(),
                katalog_url: neuere.map(|e| e.url.clone()),
                katalog_sha256: neuere.and_then(|e| e.sha256.clone()),
            }
        })
        .collect();
    drop(map);
    Ok(Json(antwort))
}

/// POST /api/map/offline-maps — vorhandene Offline-Karte registrieren (Admin).
pub async fn offline_registrieren(
    State(state): State<AppState>,
    _betreiber: BetreiberUser,
    JsonBody(body): JsonBody<OfflineKarteBody>,
) -> Result<(StatusCode, Json<OfflineKarte>), AppError> {
    let name = pflicht(&body.name, "Name")?;
    let pfad = pflicht(&body.pfad, "Pfad")?;
    // Pfade müssen relativ zum verwalteten karten_dir sein. Absolute/Traversal-Pfade würden über
    // den unauthentifizierten Tile-Endpunkt beliebige Server-Dateien exponieren → ablehnen.
    let pfad_geprueft = FsPath::new(&pfad);
    if pfad_geprueft.is_absolute()
        || pfad_geprueft
            .components()
            .any(|c| matches!(c, Component::ParentDir))
    {
        return Err(AppError::Validation(
            "Kartenpfad muss relativ und ohne '..' sein".into(),
        ));
    }
    // Attribution ist Pflicht — Parität zu offline_download/validiere_online. Die Offline-Basemap
    // rendert sie quellen-unabhängig (config.offline_attribution); ohne Lizenz würde eine
    // aktivierte registrierte Karte offline ohne Pflicht-Attribution gezeigt (Lizenzverstoß).
    let lizenz = body
        .lizenz
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            AppError::Validation("Lizenz/Attribution ist Pflicht (offline sichtbar)".into())
        })?
        .to_string();
    // Kachel-Schema ist erweiterbar; ohne Angabe gilt der Shortbread-Default (Migration-Default).
    let kachel_schema = body
        .kachel_schema
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("shortbread")
        .to_string();
    let format = validiere_format(body.format.as_deref())?;
    let eingabe = OfflineKarteEingabe {
        name: name.to_string(),
        pfad: pfad.to_string(),
        quell_url: body.quell_url,
        lizenz: Some(lizenz),
        kachel_schema,
        format,
        sortier: body.sortier,
    };
    let karte = repo::registriere_offline_karte(&state.pool, &eingabe).await?;
    Ok((StatusCode::CREATED, Json(karte)))
}

/// POST /api/map/offline-maps/{id}/activate — als aktive Basemap setzen (Admin).
pub async fn offline_aktivieren(
    State(state): State<AppState>,
    _betreiber: BetreiberUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<Json<OfflineKarte>, AppError> {
    repo::aktiviere_offline_karte(&state.pool, id)
        .await?
        .map(Json)
        .ok_or(AppError::NotFound)
}

/// DELETE /api/map/offline-maps/{id} — Offline-Karte löschen (Admin).
///
/// Entfernt zusätzlich die vom Download-Manager VERWALTETE Datei (`karte-{id}.mbtiles` + evtl.
/// `.part`), sonst leckt jeder Download→Löschen-Zyklus mehrere GB. Extern registrierte Karten
/// (beliebiger admin-gelieferter Pfad) werden bewusst NICHT von der Platte gelöscht.
pub async fn offline_loeschen(
    State(state): State<AppState>,
    _betreiber: BetreiberUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    // LFH-934: Ein laufender Download schriebe über sein offenes Handle weiter in die entlinkte
    // `.part` und belegte Bandbreite und Platte bis zum Ende. Erst abbrechen, dann löschen. Den
    // Slot hält das Löschen bis zum Ende selbst, damit kein Reload dazwischen startet.
    let Some(_slot) = download::sperre_slot(&state.download_fortschritt, id) else {
        return Err(AppError::UnprocessableEntity(
            "Für diese Karte läuft ein Download; zuerst abbrechen, dann löschen".into(),
        ));
    };
    // Zeile vor dem DB-Delete lesen, um gemanagte Downloads von extern Registrierten zu trennen.
    let karte = repo::finde_offline_karte(&state.pool, id).await?;
    if !repo::loesche_offline_karte(&state.pool, id).await? {
        return Err(AppError::NotFound);
    }
    // LFH-993: Laufzustand des Wächters vergessen — die id kann neu vergeben werden.
    state.auto_aktualisierung.vergiss(id);
    if let Some(k) = karte {
        // Gemanagt = von uns heruntergeladen: download_at gesetzt, Pfad-Platzhalter (Download lief
        // bzw. scheiterte vor markiere_bereit) oder der abgeleitete Download-Dateiname.
        let ist_gemanagt =
            k.download_at.is_some() || k.pfad.is_empty() || k.pfad == format!("karte-{id}.mbtiles");
        if ist_gemanagt {
            download::entferne_download_dateien(&state.karten_dir, id).await;
        }
        // Reader-Cache ist NUR nach Pfad gekeyt: ein Neu-Download kann denselben Pfad
        // (`karte-{id}.mbtiles`, rowid-Wiederverwendung ohne AUTOINCREMENT) bei neuer Inode
        // erhalten — ohne Invalidierung würde der alte, gecachte Reader (Datei-Handle auf die
        // entlinkte Datei) weiterservieren. Auch extern registrierte Karten geben ihren Pool frei.
        crate::karte::mbtiles::invalidate_reader_fuer(&state.karten_dir.join(&k.pfad));
        crate::karte::mbtiles::invalidate_reader_fuer(
            &state.karten_dir.join(format!("karte-{id}.mbtiles")),
        );
    }
    Ok(StatusCode::NO_CONTENT)
}

// ===== Offline-Karten-Download-Manager (LFH-181) =====

/// Eine im karten_dir vorhandene, aber noch nicht registrierte MBTiles-Datei — Kandidat für den
/// lokalen Import gebauter Region-Packs (LFH-199, ohne Download/Hosting).
#[derive(Debug, Serialize, PartialEq, ToSchema)]
pub struct VorhandeneKarte {
    pub dateiname: String,
    pub groesse: i64,
}

/// Scannt `karten_dir` nach `*.mbtiles`-Dateien, die in `registrierte` (Registry-Pfade) NICHT
/// vorkommen. `.part` (laufende Downloads) und Nicht-mbtiles werden übersprungen. Best-effort:
/// Lesefehler → leere Liste. Ergebnis nach Dateiname sortiert (stabile UI-Reihenfolge).
fn finde_nicht_registrierte(
    karten_dir: &FsPath,
    registrierte: &HashSet<String>,
) -> Vec<VorhandeneKarte> {
    let Ok(eintraege) = std::fs::read_dir(karten_dir) else {
        return Vec::new();
    };
    let mut out: Vec<VorhandeneKarte> = eintraege
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_str()?.to_string();
            // Nur echte .mbtiles (`.mbtiles.part` endet auf `.part` → raus), nicht bereits registriert.
            if !name.ends_with(".mbtiles") || registrierte.contains(&name) {
                return None;
            }
            let groesse = e.metadata().ok()?.len() as i64;
            Some(VorhandeneKarte {
                dateiname: name,
                groesse,
            })
        })
        .collect();
    out.sort_by(|a, b| a.dateiname.cmp(&b.dateiname));
    out
}

/// GET /api/map/offline-maps/existing — im karten_dir liegende, noch nicht registrierte
/// MBTiles (lokaler Import gebauter Region-Packs, LFH-199). Admin only.
pub async fn offline_vorhandene(
    State(state): State<AppState>,
    _betreiber: BetreiberUser,
) -> Result<Json<Vec<VorhandeneKarte>>, AppError> {
    let registrierte: HashSet<String> = repo::liste_offline_karten(&state.pool)
        .await?
        .into_iter()
        .map(|k| k.pfad)
        .collect();
    Ok(Json(finde_nicht_registrierte(
        &state.karten_dir,
        &registrierte,
    )))
}

/// GET /api/map/offline-maps/catalog — kuratierter Download-Vorschlagskatalog (Admin).
/// Hybrid (LFH-199): compiled-in Default ∪ best-effort geholtes Remote-Manifest (füllt den Cache,
/// den `offline_liste` mitnutzt). Fetch-Fehler → nur compiled-in.
/// `?frisch=1` umgeht die Manifest-Cache-TTL (LFH-206, „Bauen & laden"): direkt nach einem fertigen
/// Region-Bau soll der neue Eintrag sofort erscheinen, nicht erst nach der ~5-min-TTL.
pub async fn offline_katalog(
    State(state): State<AppState>,
    _betreiber: BetreiberUser,
    Query(params): Query<HashMap<String, String>>,
) -> Result<Json<Vec<OfflineKatalogEintrag>>, AppError> {
    // Kurz getimeboxter Client (fachebenen: 8 s), NICHT der GB-download_client (kein Globaltimeout) —
    // der Manifest-Abruf ist ein kleiner JSON-Request und darf den Handler nicht lange blockieren.
    let client = &state.fachebenen.client;
    let katalog = if params
        .get("frisch")
        .is_some_and(|v| v == "1" || v == "true")
    {
        crate::karte::katalog::effektiver_katalog_frisch(client).await
    } else {
        crate::karte::katalog::effektiver_katalog(client).await
    };
    Ok(Json(katalog))
}

/// Request-Body zum Starten eines Offline-Karten-Downloads (aus Katalog oder eigener URL).
#[derive(Debug, Deserialize)]
pub struct OfflineDownloadBody {
    pub name: String,
    pub url: String,
    pub lizenz: String,
    pub kachel_schema: Option<String>,
    /// Kachel-Format (LFH-185): `pbf` (Default, Vektor) oder `png`/`jpg`/`webp` (Raster).
    #[serde(default)]
    pub format: Option<String>,
    /// Erwartete Größe (Bytes) aus dem Katalog — für den Plattenplatz-Check vorab.
    #[serde(default)]
    pub groesse_erwartet: Option<i64>,
    /// Erwarteter SHA256 (hex) aus dem Katalog-Pin — gegen den berechneten Hash verifiziert.
    #[serde(default)]
    pub sha256_erwartet: Option<String>,
}

/// Finalisiert einen erfolgreich heruntergeladenen Download: die erste bereite Karte wird
/// automatisch aktiviert, solange keine andere aktiv ist (Bestand bleibt). Aktualisiert wird eine
/// Karte nicht über eine neue Zeile, sondern in-place (`starte_in_place_reload`, LFH-994).
/// Best-effort — Fehler werden geloggt, nicht propagiert (der Download selbst ist bereits `bereit`).
async fn finalisiere_erfolgreichen_download(pool: &sqlx::SqlitePool, id: i64) {
    match repo::aktiviere_wenn_keine_aktive(pool, id).await {
        Ok(true) => tracing::info!("Offline-Karte {id}: als Basemap aktiviert (erste bereite)"),
        Ok(false) => {}
        Err(e) => tracing::warn!("Auto-Aktivieren der Offline-Karte {id} fehlgeschlagen: {e}"),
    }
}

/// Finalisiert einen In-Place-Hot-Swap (B3, LFH-187): benennt die fertige `.part`-Datei atomar über
/// die weiterhin aktive Datei `karte-{id}.mbtiles`, aktualisiert die Metadaten DERSELBEN Zeile
/// (Größe/sha256/geaendert_at → neuer Cache-Bust-Token) und verwirft den Reader-Cache. Die Zeile
/// bleibt durchgehend `bereit`+aktiv → die Live-Karte serviert bis zum atomaren Swap die alte
/// Datei, danach die neue. Fehler werden zurückgegeben; die `.part` räumt der Aufrufer auf.
async fn finalisiere_in_place_download(
    pool: &sqlx::SqlitePool,
    karten_dir: &FsPath,
    id: i64,
    groesse: i64,
    sha256: &str,
    neue_quell_url: &str,
) -> Result<(), String> {
    let dateiname = format!("karte-{id}.mbtiles");
    let part = karten_dir.join(format!("{dateiname}.part"));
    let ziel = karten_dir.join(&dateiname);
    // Atomarer Swap: POSIX-rename ersetzt die Zieldatei in-place; die alte Inode bleibt für bereits
    // geöffnete Reader gültig, bis der gecachte Pool dieses Pfads verworfen wird.
    tokio::fs::rename(&part, &ziel)
        .await
        .map_err(|e| format!("Rename: {e}"))?;
    // Reader-Cache VOR dem DB-Update verwerfen: die Datei hat eine neue Inode, der gecachte Pool
    // (per Pfad gekeyt) hält sonst das alte Handle → würde die alte Datei weiterservieren. Nur
    // dieser Pfad; die übrigen Regionen behalten ihren Pool (LFH-934).
    crate::karte::mbtiles::invalidate_reader_fuer(&ziel);
    repo::markiere_bereit(pool, id, &dateiname, groesse, sha256)
        .await
        .map_err(|e| format!("markiere_bereit: {e}"))?;
    // quell_url auf die neue (Katalog-)URL setzen — sonst bliebe die Update-Erkennung
    // (quell_url != katalog.url) dauerhaft „Update verfügbar" und das „Stand"-Datum veraltet.
    repo::aktualisiere_quell_url(pool, id, neue_quell_url)
        .await
        .map_err(|e| format!("quell_url: {e}"))?;
    Ok(())
}

/// Verarbeitet das Download-Ergebnis eines In-Place-Reloads (B3): bei Erfolg atomarer Swap +
/// Metadaten-Update; bei Fehler NUR `.part`-Cleanup — bewusst KEIN `status='fehler'`, denn die alte
/// Datei ist intakt und bleibt aktiv+ausgeliefert (ein Downgrade würde die Live-Karte grundlos
/// abschalten). In den Handler-Task ausgelagert, damit der Fehlerpfad ohne AppState testbar ist.
///
/// LFH-993: Das Ergebnis geht an den Wächter (`AutoAktualisierung::melde_ergebnis`), damit ein
/// Fehler an der Karte sichtbar wird. Prüfsummenfehler und Abbruch sperren die Kombination.
async fn verarbeite_in_place_ergebnis(
    pool: &sqlx::SqlitePool,
    karten_dir: &FsPath,
    id: i64,
    neue_quell_url: &str,
    ergebnis: Result<download::DownloadErgebnis, download::DownloadFehler>,
) -> Result<(), LadeFehler> {
    let part = karten_dir.join(format!("karte-{id}.mbtiles.part"));
    match ergebnis {
        Ok(erg) => match finalisiere_in_place_download(
            pool,
            karten_dir,
            id,
            erg.groesse,
            &erg.sha256,
            neue_quell_url,
        )
        .await
        {
            Ok(()) => {
                tracing::info!(
                    "Offline-Karte {id}: In-Place-Reload fertig ({} Bytes)",
                    erg.groesse
                );
                Ok(())
            }
            Err(e) => {
                tracing::error!("In-Place-Swap {id} fehlgeschlagen: {e}");
                // .part aufräumen (bei erfolgtem Rename ein No-op); alte Karte bleibt aktiv.
                let _ = tokio::fs::remove_file(&part).await;
                Err(LadeFehler {
                    text: format!("Tausch fehlgeschlagen: {e}"),
                    sperren: false,
                })
            }
        },
        Err(fehler) => {
            tracing::warn!("In-Place-Reload der Karte {id} fehlgeschlagen: {fehler}");
            let _ = tokio::fs::remove_file(&part).await;
            let sperren = matches!(
                fehler,
                download::DownloadFehler::HashMismatch { .. }
                    | download::DownloadFehler::Abgebrochen
            );
            Err(LadeFehler {
                text: fehler.to_string(),
                sperren,
            })
        }
    }
}

/// Nur unsere gemanagten Downloads (`karte-{id}.mbtiles`) dürfen in-place ersetzt werden —
/// extern registrierte Karten (beliebiger admin-gelieferter Pfad) verwalten wir nicht.
pub(crate) fn ist_gemanagt(karte: &OfflineKarte) -> bool {
    karte.pfad == format!("karte-{}.mbtiles", karte.id)
}

fn pruefe_gemanagt(karte: &OfflineKarte) -> Result<(), AppError> {
    if ist_gemanagt(karte) {
        Ok(())
    } else {
        Err(AppError::UnprocessableEntity(
            "In-Place-Aktualisierung nur für heruntergeladene Karten (nicht extern registrierte)"
                .into(),
        ))
    }
}

/// Gemeinsamer In-Place-Start (D3, LFH-993) für „Jetzt aktualisieren“ und den Wächter: Plattenplatz prüfen, Fortschritts-Slot atomar reservieren, Download im Hintergrund,
/// danach Tausch oder Aufräumen und Meldung an den Wächter. Die `url` ist bereits geprüft
/// (`validiere_download_url`). `422` bei registrierter Karte, zu wenig Platz oder laufendem
/// Download; `404`, wenn die Karte inzwischen gelöscht ist.
pub(crate) async fn starte_in_place_reload(
    state: &AppState,
    karte: &OfflineKarte,
    url: reqwest::Url,
    sha256_erwartet: Option<String>,
    groesse_erwartet: Option<i64>,
) -> Result<(), AppError> {
    pruefe_gemanagt(karte)?;
    let id = karte.id;
    // Sofortiger Plattenplatz-Check bei bekannter Größe (der Per-URL-Content-Length-Check in
    // lade_datei bleibt der Backstop).
    if let Some(erwartet) = groesse_erwartet.filter(|g| *g > 0) {
        if let Ok(frei) = fs4::available_space(&state.karten_dir) {
            if !download::genug_platz(frei, erwartet as u64) {
                let benoetigt = (erwartet as u64).saturating_add(erwartet as u64 / 10);
                return Err(AppError::UnprocessableEntity(format!(
                    "Nicht genug Speicherplatz im Kartenverzeichnis: {frei} Bytes frei, \
                     ~{benoetigt} Bytes benötigt"
                )));
            }
        }
    }

    // Atomare Slot-Reservierung (Check+Insert unter EINEM write-Lock) — verhindert das TOCTOU zweier
    // paralleler In-Place-Reloads auf dieselbe id, die sonst denselben `.part` truncaten/interleaven
    // und eine korrupte Datei über die Live-Karte swappen würden (der sha256-Pin fängt das NICHT,
    // da lade_datei den eigenen Stream hasht, nicht die Datei auf Platte).
    let fortschritt = Arc::new(Fortschritt::default());
    if !download::reserviere_fortschritt(&state.download_fortschritt, id, fortschritt.clone()) {
        return Err(AppError::UnprocessableEntity(
            "Für diese Karte läuft bereits ein Download".into(),
        ));
    }
    // LFH-934: Zwischen dem Lesen der Zeile und der Reservierung kann ein Löschen gelaufen sein
    // (der Katalogabruf davor dauert). Ohne Zeile lüde der Reload eine verwaiste Datei.
    match repo::finde_offline_karte(&state.pool, id).await {
        Ok(Some(_)) => {}
        weg => {
            download::schreibe_fortschritt(&state.download_fortschritt).remove(&id);
            weg?;
            return Err(AppError::NotFound);
        }
    }

    let pool = state.pool.clone();
    let client = state.download_client.clone();
    let karten_dir = state.karten_dir.clone();
    let fortschritt_map = state.download_fortschritt.clone();
    let auto = state.auto_aktualisierung.clone();
    let neue_quell_url = url.to_string();
    tokio::spawn(async move {
        let part = karten_dir.join(format!("karte-{id}.mbtiles.part"));
        tracing::info!(
            "Offline-Karte {id}: In-Place-Reload startet von {}",
            download::host_fuer_log(&url)
        );
        let ergebnis = download::lade_datei(
            &client,
            url,
            &part,
            &fortschritt,
            sha256_erwartet.as_deref(),
            download::MAX_DOWNLOAD_BYTES,
        )
        .await;
        let ausgang =
            verarbeite_in_place_ergebnis(&pool, &karten_dir, id, &neue_quell_url, ergebnis).await;
        // LLH-1119: Adressindex des neuen Stands, solange der Slot noch belegt ist.
        if ausgang.is_ok() {
            crate::karte::adressindex::lade_zur_karte(&client, &karten_dir, id, &neue_quell_url)
                .await;
        }
        download::schreibe_fortschritt(&fortschritt_map).remove(&id);
        auto.melde_ergebnis(id, &neue_quell_url, sha256_erwartet.as_deref(), ausgang);
    });
    Ok(())
}

/// POST /api/map/offline-maps/download — startet einen Hintergrund-Download (Admin).
///
/// Legt IMMER eine NEUE Zeile an (kein Re-Download in eine aktive Karte) — die Live-Lagekarte
/// bleibt während des Mehr-GB-Downloads verfügbar, bis der Admin die neue Karte aktiviert.
/// Antwortet sofort `202` mit der Zeile (Status `laedt`); das Frontend pollt die Liste.
/// Aktualisiert wird eine bestehende Karte in-place in derselben Zeile (`starte_in_place_reload`).
pub async fn offline_download(
    State(state): State<AppState>,
    _betreiber: BetreiberUser,
    JsonBody(body): JsonBody<OfflineDownloadBody>,
) -> Result<(StatusCode, Json<OfflineKarte>), AppError> {
    let name = pflicht(&body.name, "Name")?;
    // Attribution ist Pflicht (Lizenzauflage, offline sichtbar) — Parität zur Online-Quelle.
    let lizenz = body.lizenz.trim();
    if lizenz.is_empty() {
        return Err(AppError::Validation(
            "Lizenz/Attribution ist Pflicht (offline sichtbar)".into(),
        ));
    }
    // SSRF-Guard: nur https, keine internen Ziele. Redirects werden je Hop erneut geprüft.
    let url = download::validiere_download_url(&body.url).map_err(AppError::Validation)?;
    let kachel_schema = body
        .kachel_schema
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("shortbread")
        .to_string();

    // Plattenplatz-Check vorab gegen die erwartete (Katalog-)Größe, mit 10 % Reserve — für den
    // sofortigen 422 im Katalog-Pfad. Der Per-URL-Pfad (ohne groesse_erwartet) wird zusätzlich in
    // lade_datei anhand der Content-Length geprüft (LFH-187/B2).
    if let Some(erwartet) = body.groesse_erwartet.filter(|g| *g > 0) {
        if let Ok(frei) = fs4::available_space(&state.karten_dir) {
            if !download::genug_platz(frei, erwartet as u64) {
                let benoetigt = (erwartet as u64).saturating_add(erwartet as u64 / 10);
                return Err(AppError::UnprocessableEntity(format!(
                    "Nicht genug Speicherplatz im Kartenverzeichnis: {frei} Bytes frei, \
                     ~{benoetigt} Bytes benötigt"
                )));
            }
        }
    }

    let format = validiere_format(body.format.as_deref())?;
    let karte = repo::neue_download_karte(
        &state.pool,
        &repo::OfflineDownloadEingabe {
            name: name.to_string(),
            quell_url: url.to_string(),
            lizenz: lizenz.to_string(),
            kachel_schema,
            format,
            sortier: 0,
        },
    )
    .await?;

    // Fortschritt registrieren, dann den eigentlichen Download in einen Hintergrund-Task auslagern.
    let fortschritt = Arc::new(Fortschritt::default());
    state
        .download_fortschritt
        .write()
        .unwrap()
        .insert(karte.id, fortschritt.clone());

    let pool = state.pool.clone();
    let client = state.download_client.clone();
    let karten_dir = state.karten_dir.clone();
    let fortschritt_map = state.download_fortschritt.clone();
    let id = karte.id;
    let sha256_erwartet = body.sha256_erwartet.clone();
    let quell_url = url.to_string();
    tokio::spawn(async move {
        let dateiname = format!("karte-{id}.mbtiles");
        let part = karten_dir.join(format!("{dateiname}.part"));
        tracing::info!(
            "Offline-Karte {id}: Download startet von {}",
            download::host_fuer_log(&url)
        );
        let ergebnis = download::lade_datei(
            &client,
            url,
            &part,
            &fortschritt,
            sha256_erwartet.as_deref(),
            download::MAX_DOWNLOAD_BYTES,
        )
        .await;
        match ergebnis {
            Ok(erg) => {
                // Atomarer Swap: erst nach vollständigem Download .part → finalen Pfad.
                let ziel = karten_dir.join(&dateiname);
                if let Err(e) = tokio::fs::rename(&part, &ziel).await {
                    tracing::error!("Rename der Kartendatei {id} fehlgeschlagen: {e}");
                    let _ = tokio::fs::remove_file(&part).await;
                    if let Err(e) = repo::setze_status(&pool, id, "fehler").await {
                        tracing::error!(
                            "setze_status('fehler') für Karte {id} fehlgeschlagen: {e}"
                        );
                    }
                } else if let Err(e) =
                    repo::markiere_bereit(&pool, id, &dateiname, erg.groesse, &erg.sha256).await
                {
                    tracing::error!("markiere_bereit({id}) fehlgeschlagen: {e}");
                    // Bereits umbenannte finale Datei aufräumen, sonst verwaist sie ohne DB-Record.
                    let _ = tokio::fs::remove_file(&ziel).await;
                    if let Err(e) = repo::setze_status(&pool, id, "fehler").await {
                        tracing::error!(
                            "setze_status('fehler') für Karte {id} fehlgeschlagen: {e}"
                        );
                    }
                } else {
                    tracing::info!(
                        "Offline-Karte {id}: Download fertig ({} Bytes)",
                        erg.groesse
                    );
                    finalisiere_erfolgreichen_download(&pool, id).await;
                    // LLH-1119: Adressindex der Region, solange der Slot noch belegt ist.
                    crate::karte::adressindex::lade_zur_karte(&client, &karten_dir, id, &quell_url)
                        .await;
                }
            }
            Err(fehler) => {
                tracing::warn!("Download der Karte {id} fehlgeschlagen: {fehler}");
                let _ = tokio::fs::remove_file(&part).await; // Teil-Datei aufräumen
                if let Err(e) = repo::setze_status(&pool, id, "fehler").await {
                    tracing::error!("setze_status('fehler') für Karte {id} fehlgeschlagen: {e}");
                }
            }
        }
        // Fortschritt-Eintrag in JEDEM Ausgang entfernen (sonst wächst die Map unbegrenzt).
        download::schreibe_fortschritt(&fortschritt_map).remove(&id);
    });

    Ok((StatusCode::ACCEPTED, Json(karte)))
}

/// POST /api/map/offline-maps/{id}/cancel — laufenden Download ODER In-Place-Reload
/// abbrechen (Admin). Setzt das Abbruch-Flag; der Task bricht beim nächsten Chunk ab und räumt die
/// `.part`-Datei auf. Ein Neu-Zeile-Download (`offline_download`) geht danach auf Status `fehler`;
/// ein In-Place-Reload (`starte_in_place_reload`) lässt die alte Karte bewusst UNANGETASTET bereit+aktiv
/// (kein Downgrade). `404`, wenn für die `id` kein Download/Reload läuft.
pub async fn offline_abbrechen(
    State(state): State<AppState>,
    _betreiber: BetreiberUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<StatusCode, AppError> {
    let laufend = download::lies_fortschritt(&state.download_fortschritt)
        .get(&id)
        .cloned();
    match laufend {
        Some(f) => {
            f.abbruch.store(true, Ordering::Relaxed);
            Ok(StatusCode::NO_CONTENT)
        }
        None => Err(AppError::NotFound),
    }
}

// ===== Region-Bau-Trigger (LFH-203, Komponente B2) =====

/// Request-Body für den Region-Bau-Trigger: nur der Region-Slug, den der zentrale
/// karten-service zum Bauen braucht.
#[derive(Debug, Deserialize)]
pub struct OfflineBauBody {
    pub slug: String,
}

/// Dedizierter, schlichter Client für den Call an den zentralen karten-service (LFH-203) —
/// bewusst NICHT `state.download_client`: dessen `SichererResolver` (SSRF-Schutz, s.o.) blockt
/// Loopback/interne Adressen, weil Download-URLs dort UNVERTRAUTE, admin-eingegebene Ziele sind.
/// Der karten-service ist dagegen ein vom Betreiber KONFIGURIERTER, vertrauenswürdiger Endpunkt —
/// der SSRF-Block würde sowohl den 127.0.0.1-Mock in Tests als auch legitime LAN-/Nicht-Internet-
/// Deployments verhindern, in denen der Service ohne öffentliche Internet-Route erreichbar ist.
/// Prozessweit mit kurzem Timeout (der Aufruf startet nur einen Build, wartet nicht auf ihn).
static KARTEN_SERVICE_CLIENT: std::sync::LazyLock<reqwest::Client> =
    std::sync::LazyLock::new(|| {
        crate::ausgehend::client_builder(crate::ausgehend::Zweck::KartenService)
            .timeout(std::time::Duration::from_secs(10))
            .build()
            .expect("karten-service-Client baubar")
    });

/// Schickt eine Anfrage an den karten-service in einem Client-Span und reicht den Trace weiter
/// (`traceparent`, LLH-2522): Hub und karten-service stehen so in einem Trace. Ohne
/// OpenTelemetry geht die Anfrage unverändert hinaus. `name` ist Methode und fester Pfad des
/// Dienstes, nie die URL samt Host.
async fn karten_service_senden(
    name: &str,
    anfrage: reqwest::RequestBuilder,
) -> reqwest::Result<reqwest::Response> {
    use tracing::Instrument as _;
    let span = tracing::info_span!(
        "karten_service",
        otel.name = name,
        otel.kind = "client",
        http.response.status_code = tracing::field::Empty,
        otel.status_code = tracing::field::Empty,
    );
    let kopf = span.in_scope(lifeline_telemetry::propagation_headers);
    let antwort = anfrage.headers(kopf).send().instrument(span.clone()).await;
    match &antwort {
        Ok(r) => lifeline_telemetry::record_http_status(&span, r.status().as_u16()),
        Err(_) => {
            span.record("otel.status_code", "error");
        }
    }
    antwort
}

/// Liest eine Antwort des karten-service gedeckelt (LLH-2202): Der Client entpackt gzip, eine
/// gepackte Bombe endet am Deckel statt im OOM-Kill des Servers.
async fn service_antwort<T: serde::de::DeserializeOwned>(
    resp: reqwest::Response,
) -> Result<T, crate::http_begrenzt::LeseFehler> {
    crate::http_begrenzt::lies_json_begrenzt(resp, crate::http_begrenzt::DECKEL_KARTEN_SERVICE)
        .await
}

/// POST /api/map/offline-maps/build — stößt einen Region-Build beim zentralen karten-service
/// an (Admin, LFH-203). Das Bearer-Token bleibt server-side: der Browser ruft NUR lifeline-hub,
/// lifeline-hub reicht den Trigger mit Token an `POST {url}/builds` weiter und gibt die
/// Service-Antwort (`{job_id}`) unverändert durch. `501`, wenn der Service nicht konfiguriert ist
/// (URL+Token beide Pflicht); `502`, wenn der Service unerreichbar ist oder nicht erfolgreich
/// antwortet.
pub async fn offline_bauen(
    State(state): State<AppState>,
    _betreiber: BetreiberUser,
    JsonBody(body): JsonBody<OfflineBauBody>,
) -> Result<(StatusCode, Json<serde_json::Value>), AppError> {
    let slug = pflicht(&body.slug, "slug")?;
    let (Some(url), Some(token)) = (
        state.karten_service_url.as_deref(),
        state.karten_service_token.as_deref(),
    ) else {
        return Err(AppError::NotImplemented(
            "karten-service nicht konfiguriert".into(),
        ));
    };
    let resp = karten_service_senden(
        "POST /builds",
        KARTEN_SERVICE_CLIENT
            .post(format!("{}/builds", url.trim_end_matches('/')))
            .bearer_auth(token)
            .json(&serde_json::json!({ "slug": slug })),
    )
    .await
    .map_err(|e| {
        AppError::BadGateway(format!("karten-service unerreichbar: {}", e.without_url()))
    })?;
    let status = resp.status();
    let antwort: serde_json::Value = service_antwort(resp).await.unwrap_or(serde_json::json!({}));
    if !status.is_success() {
        return Err(AppError::BadGateway(format!(
            "karten-service {status}: {antwort}"
        )));
    }
    Ok((StatusCode::ACCEPTED, Json(antwort)))
}

// ===== Region-Bau-Status-Proxies (LFH-203, Komponente B3) =====

/// Gemeinsamer Helfer für die beiden reinen Lese-Proxies unten: `GET {url}{pfad}` mit Bearer-Token
/// über den dedizierten `KARTEN_SERVICE_CLIENT` (s.o., NICHT `download_client`). Fehlt die
/// Service-Konfiguration (URL/Token), ist das Feature schlicht aus — anders als bei `offline_bauen`
/// (dort `501`, weil ein Trigger ohne Ziel ein Fehler ist) antworten die Listen-Endpunkte hier mit
/// einer leeren Liste (`200`), damit das Admin-UI ohne konfigurierten Service einfach nichts
/// anzeigt statt einen Fehlerzustand rendern zu müssen.
///
/// LFH-323: Die Antwort wird jetzt TYPISIERT deserialisiert (`Vec<T>`, T aus dem geteilten Crate
/// `karten-katalog`) statt roh als `serde_json::Value` durchgereicht — der Cross-Service-Vertrag
/// läuft damit durch den Typ-Codegen. Die Wire-Form ist byte-identisch (Deserialisieren →
/// Re-Serialisieren derselben Felder), die Admin-UI-Konsumenten bleiben unverändert.
pub(crate) async fn service_get_liste<T: serde::de::DeserializeOwned>(
    st: &AppState,
    pfad: &str,
) -> Result<Vec<T>, AppError> {
    let (Some(url), Some(token)) = (
        st.karten_service_url.as_deref(),
        st.karten_service_token.as_deref(),
    ) else {
        return Ok(Vec::new());
    };
    let resp = karten_service_senden(
        &format!("GET {pfad}"),
        KARTEN_SERVICE_CLIENT
            .get(format!("{}{}", url.trim_end_matches('/'), pfad))
            .bearer_auth(token),
    )
    .await
    .map_err(|e| {
        AppError::BadGateway(format!("karten-service unerreichbar: {}", e.without_url()))
    })?;
    if !resp.status().is_success() {
        return Err(AppError::BadGateway(format!(
            "karten-service {}",
            resp.status()
        )));
    }
    service_antwort::<Vec<T>>(resp)
        .await
        .map_err(|e| AppError::BadGateway(format!("karten-service-Antwort: {e}")))
}

/// GET /api/map/offline-maps/buildable-regions — forwarded `GET {url}/regions` des zentralen
/// karten-service (Admin, LFH-203). Liefert die vom Service baubaren Regionen für die Admin-UI-Liste.
pub async fn offline_baubare_regionen(
    State(st): State<AppState>,
    _betreiber: BetreiberUser,
) -> Result<Json<Vec<RegionDto>>, AppError> {
    Ok(Json(service_get_liste::<RegionDto>(&st, "/regions").await?))
}

/// GET /api/map/offline-maps/build-status — forwarded `GET {url}/builds` des zentralen
/// karten-service (Admin, LFH-203). Liefert den Build-Status (u.a. laufende/abgeschlossene Jobs)
/// zum Polling im Admin-UI.
pub async fn offline_bau_status(
    State(st): State<AppState>,
    _betreiber: BetreiberUser,
) -> Result<Json<Vec<BuildJob>>, AppError> {
    Ok(Json(service_get_liste::<BuildJob>(&st, "/builds").await?))
}

// ===== Automatische Aktualisierung (LFH-993) =====
//
// Herleitung (D6, D7, D10):
// `openspec/changes/archive/2026-10-02-lfh-993-offline-karten-auto-aktualisierung/design.md`. Der Wächter selbst liegt in `karte::auto_aktualisierung`.

/// Antwort-Phase von „Jetzt aktualisieren“.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum JetztPhase {
    /// Ein neuerer Stand lag schon im Katalog und lädt.
    Laedt,
    /// Neubau eingereiht.
    BauWartet,
    /// Ein Bau der Region lief schon; der Hub hängt sich an.
    Baut,
    /// Nichts Neueres, kein Bau möglich.
    Aktuell,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct JetztAktualisierenAntwort {
    pub phase: JetztPhase,
}

/// Laufende Phase einer Karte in der Verwaltung.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum AktualisierungsPhase {
    BauWartet,
    Baut,
    WartetAufKatalog,
    Laedt,
}

/// Erreichbarkeit des karten-service aus Sicht des Hubs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum BauDienst {
    NichtKonfiguriert,
    Erreichbar,
    Unerreichbar,
}

/// Phase und letzter Fehler einer Karte; nur Karten mit einem von beiden stehen in der Liste.
#[derive(Debug, Serialize, ToSchema)]
pub struct KarteAktualisierung {
    pub karte_id: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phase: Option<AktualisierungsPhase>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fehler: Option<String>,
}

/// Status der automatischen Aktualisierung für die Verwaltung (D7). Zeiten RFC 3339, UTC.
#[derive(Debug, Serialize, ToSchema)]
pub struct AktualisierungsStatus {
    pub automatisch: bool,
    pub intervall_stunden: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub letzte_pruefung_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub naechste_pruefung_at: Option<String>,
    pub bau_dienst: BauDienst,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub naechster_bau_at: Option<String>,
    pub karten: Vec<KarteAktualisierung>,
}

/// Body zum Speichern der Einstellung (Admin).
#[derive(Debug, Deserialize)]
pub struct AutoAktualisierungBody {
    pub automatisch: bool,
    pub intervall_stunden: u64,
}

/// Läuft der Job noch (eingereiht, baut, lädt hoch, veröffentlicht)?
fn job_aktiv(s: &JobStatus) -> bool {
    matches!(
        s,
        JobStatus::Queued | JobStatus::Building | JobStatus::Uploading | JobStatus::Publishing
    )
}

/// Kurzer Lese-Aufruf an den karten-service für die Statusanzeige: 3 s statt 10 s, damit ein
/// hängender Dienst die Verwaltung nicht aufhält. `Ok(None)` bei 404 (älterer Dienst ohne die
/// Route), `Err` bei Netzfehler oder anderem Status.
async fn service_get_kurz<T: serde::de::DeserializeOwned>(
    url: &str,
    token: &str,
    pfad: &str,
) -> Result<Option<T>, String> {
    let resp = karten_service_senden(
        &format!("GET {pfad}"),
        KARTEN_SERVICE_CLIENT
            .get(format!("{}{}", url.trim_end_matches('/'), pfad))
            .bearer_auth(token)
            .timeout(std::time::Duration::from_secs(3)),
    )
    .await
    .map_err(|e| e.without_url().to_string())?;
    if resp.status() == StatusCode::NOT_FOUND {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status()));
    }
    service_antwort::<T>(resp)
        .await
        .map(Some)
        .map_err(|e| e.to_string())
}

/// Stößt beim karten-service einen Bau an und gibt die Job-ID zurück (`502` bei Fehlern).
async fn bau_anstossen(url: &str, token: &str, slug: &str) -> Result<u64, AppError> {
    let resp = karten_service_senden(
        "POST /builds",
        KARTEN_SERVICE_CLIENT
            .post(format!("{}/builds", url.trim_end_matches('/')))
            .bearer_auth(token)
            .json(&serde_json::json!({ "slug": slug })),
    )
    .await
    .map_err(|e| {
        AppError::BadGateway(format!("karten-service unerreichbar: {}", e.without_url()))
    })?;
    let status = resp.status();
    let antwort: serde_json::Value = service_antwort(resp).await.unwrap_or(serde_json::json!({}));
    if !status.is_success() {
        return Err(AppError::BadGateway(format!(
            "karten-service {status}: {antwort}"
        )));
    }
    antwort["job_id"]
        .as_u64()
        .ok_or_else(|| AppError::BadGateway(format!("karten-service ohne job_id: {antwort}")))
}

/// POST /api/map/offline-maps/{id}/update-now — Aktualisierung sofort anstoßen
/// (Admin, D6). Neuerer Katalogstand → sofort laden (`202 laedt`); sonst Neubau beim
/// karten-service, dessen Ergebnis der Wächter lädt (`202 bau_wartet|baut`); ohne Dienst oder
/// baubare Region `200 aktuell`. `422` bei registrierter Karte oder laufender Aktualisierung,
/// `502` bei unerreichbarem Dienst.
pub async fn offline_jetzt_aktualisieren(
    State(state): State<AppState>,
    _betreiber: BetreiberUser,
    PfadParam(id): PfadParam<i64>,
) -> Result<(StatusCode, Json<JetztAktualisierenAntwort>), AppError> {
    let karte = repo::finde_offline_karte(&state.pool, id)
        .await?
        .ok_or(AppError::NotFound)?;
    let Some(quell_url) = karte
        .quell_url
        .clone()
        .filter(|_| ist_gemanagt(&karte) && karte.status == "bereit")
    else {
        return Err(AppError::UnprocessableEntity(
            "Nur bereite, heruntergeladene Karten mit Quell-URL lassen sich aktualisieren".into(),
        ));
    };
    let auto = &state.auto_aktualisierung;
    let laeuft = download::lies_fortschritt(&state.download_fortschritt).contains_key(&id)
        || auto.zustand().ausstehende_bauten.contains_key(&id);
    if laeuft {
        return Err(AppError::UnprocessableEntity(
            "Für diese Karte läuft bereits eine Aktualisierung".into(),
        ));
    }

    let katalog = auto.katalog_frisch().await;
    if let Some(e) = finde_update_eintrag(
        &karte.name,
        Some(&quell_url),
        karte.sha256.as_deref(),
        &katalog,
    ) {
        // Der ausdrückliche Anstoß hebt eine Sperre nach Prüfsummenfehler auf (D4).
        auto.zustand().gesperrt.remove(&id);
        auto.lade(&state, &karte, e).await?;
        return Ok((
            StatusCode::ACCEPTED,
            Json(JetztAktualisierenAntwort {
                phase: JetztPhase::Laedt,
            }),
        ));
    }

    let dienst = state
        .karten_service_url
        .as_deref()
        .zip(state.karten_service_token.as_deref());
    let slug = karten_katalog::slug_aus_url(&quell_url);
    if let (Some((url, token)), Some(slug)) = (dienst, slug) {
        let regionen = service_get_liste::<RegionDto>(&state, "/regions").await?;
        if regionen.iter().any(|r| r.slug == slug) {
            let jobs = service_get_liste::<BuildJob>(&state, "/builds").await?;
            let laufend = jobs
                .iter()
                .filter(|j| j.slug == slug && job_aktiv(&j.status))
                .max_by_key(|j| j.id);
            let (job_id, stand, phase) = match laufend {
                Some(j) if matches!(j.status, JobStatus::Queued) => {
                    (j.id, BauStand::Wartet, JetztPhase::BauWartet)
                }
                Some(j) => (j.id, BauStand::Baut, JetztPhase::Baut),
                None => (
                    bau_anstossen(url, token, &slug).await?,
                    BauStand::Wartet,
                    JetztPhase::BauWartet,
                ),
            };
            {
                let mut z = auto.zustand();
                z.gesperrt.remove(&id);
                z.fehler.remove(&id);
                z.ausstehende_bauten.insert(
                    id,
                    AusstehenderBau {
                        slug,
                        job_id,
                        stand,
                    },
                );
            }
            auto.wecken();
            return Ok((
                StatusCode::ACCEPTED,
                Json(JetztAktualisierenAntwort { phase }),
            ));
        }
    }
    Ok((
        StatusCode::OK,
        Json(JetztAktualisierenAntwort {
            phase: JetztPhase::Aktuell,
        }),
    ))
}

/// Baut den Status aus Einstellung, Wächterzustand, Downloads und (live) dem karten-service.
async fn aktualisierungs_status(state: &AppState) -> Result<AktualisierungsStatus, AppError> {
    let auto = &state.auto_aktualisierung;
    let einst = auto.einstellung(&state.pool).await;
    let jetzt = chrono::Utc::now();

    // karten-service: Jobs und Zeitplan, beide mit kurzem Timeout; ein Fehler ist „unerreichbar“.
    let (bau_dienst, jobs, naechster_bau_at) = match state
        .karten_service_url
        .as_deref()
        .zip(state.karten_service_token.as_deref())
    {
        None => (BauDienst::NichtKonfiguriert, Vec::new(), None),
        Some((url, token)) => {
            let jobs = service_get_kurz::<Vec<BuildJob>>(url, token, "/builds").await;
            let zeitplan = service_get_kurz::<Zeitplan>(url, token, "/zeitplan").await;
            match (jobs, zeitplan) {
                (Ok(j), Ok(z)) => (
                    BauDienst::Erreichbar,
                    j.unwrap_or_default(),
                    z.and_then(|z| z.naechster_lauf),
                ),
                _ => (BauDienst::Unerreichbar, Vec::new(), None),
            }
        }
    };

    let karten_db = repo::liste_offline_karten(&state.pool).await?;
    let laufend: HashSet<i64> = download::lies_fortschritt(&state.download_fortschritt)
        .keys()
        .copied()
        .collect();
    let (ausstehend, fehler, letzte) = {
        let z = auto.zustand();
        (
            z.ausstehende_bauten.clone(),
            z.fehler.clone(),
            z.letzte_pruefung_at,
        )
    };
    let phase_aus_job = |s: &JobStatus| match s {
        JobStatus::Queued => Some(AktualisierungsPhase::BauWartet),
        JobStatus::Building | JobStatus::Uploading | JobStatus::Publishing => {
            Some(AktualisierungsPhase::Baut)
        }
        JobStatus::Done => Some(AktualisierungsPhase::WartetAufKatalog),
        JobStatus::Failed(_) => None,
    };
    let mut karten = Vec::new();
    for k in &karten_db {
        let phase = if laufend.contains(&k.id) {
            Some(AktualisierungsPhase::Laedt)
        } else if let Some(bau) = ausstehend.get(&k.id) {
            // Live-Stand des Jobs, sonst der zuletzt vom Wächter gesehene.
            match (&bau.stand, jobs.iter().find(|j| j.id == bau.job_id)) {
                (BauStand::WartetAufKatalog { .. }, _) => {
                    Some(AktualisierungsPhase::WartetAufKatalog)
                }
                (_, Some(j)) => phase_aus_job(&j.status),
                (BauStand::Wartet, None) => Some(AktualisierungsPhase::BauWartet),
                (BauStand::Baut, None) => Some(AktualisierungsPhase::Baut),
            }
        } else if k.status == "bereit" {
            // Auch Bauten, die der Zeitplan des karten-service ausgelöst hat (D7.3).
            k.quell_url
                .as_deref()
                .and_then(karten_katalog::slug_aus_url)
                .and_then(|slug| {
                    jobs.iter()
                        .filter(|j| j.slug == slug && job_aktiv(&j.status))
                        .max_by_key(|j| j.id)
                })
                .and_then(|j| phase_aus_job(&j.status))
        } else {
            None
        };
        let fehler = fehler.get(&k.id).cloned();
        if phase.is_some() || fehler.is_some() {
            karten.push(KarteAktualisierung {
                karte_id: k.id,
                phase,
                fehler,
            });
        }
    }

    Ok(AktualisierungsStatus {
        automatisch: einst.automatisch,
        intervall_stunden: einst.intervall_stunden,
        letzte_pruefung_at: letzte.map(|t| t.to_rfc3339()),
        naechste_pruefung_at: auto.naechste_pruefung(einst, jetzt).map(|t| t.to_rfc3339()),
        bau_dienst,
        naechster_bau_at,
        karten,
    })
}

/// Fehlertext je Karte für alle außer dem Betreiber (LLH-2225, ADR-0135).
const FEHLER_OHNE_EINZELHEITEN: &str = "Aktualisierung fehlgeschlagen";

/// GET /api/map/offline-maps/auto-update — Status der automatischen Aktualisierung (D7).
/// Lesen: admin ODER Führungskraft, wie die Liste. Ein unerreichbarer karten-service ist
/// `bau_dienst: unerreichbar`, kein Fehler der Seite.
///
/// Der Fehlertext je Karte kommt von außen (Download-Meldung samt URL, Text des
/// Kartenbau-Dienstes) und gilt der ganzen Instanz. Nur der Betreiber, der darauf handeln kann,
/// liest ihn; alle anderen sehen nur, dass die Aktualisierung fehlschlug (LLH-2225, ADR-0135).
pub async fn offline_aktualisierung_status(
    State(state): State<AppState>,
    CurrentUser(benutzer): CurrentUser,
) -> Result<Json<AktualisierungsStatus>, AppError> {
    if !benutzer.darf_admin_bereich() {
        return Err(AppError::Forbidden);
    }
    let mut status = aktualisierungs_status(&state).await?;
    let mut conn = state.pool.acquire().await?;
    if !state.betreiber.ist_betreiber(&mut conn, &benutzer).await? {
        for karte in &mut status.karten {
            if karte.fehler.is_some() {
                karte.fehler = Some(FEHLER_OHNE_EINZELHEITEN.to_string());
            }
        }
    }
    Ok(Json(status))
}

/// PUT /api/map/offline-maps/auto-update/settings — Automatik an/aus und Prüfabstand
/// speichern (Admin, D10). Wirkt ohne Neustart (der Wächter wird geweckt). `400` bei einem
/// Prüfabstand außerhalb 1…168 Stunden. Antwort: der aktuelle Status.
pub async fn offline_aktualisierung_einstellen(
    State(state): State<AppState>,
    BetreiberUser(admin): BetreiberUser,
    JsonBody(body): JsonBody<AutoAktualisierungBody>,
) -> Result<Json<AktualisierungsStatus>, AppError> {
    if !crate::karte::auto_aktualisierung::intervall_ist_gueltig(body.intervall_stunden) {
        return Err(AppError::Validation(format!(
            "Prüfabstand muss zwischen {} und {} Stunden liegen",
            crate::karte::auto_aktualisierung::INTERVALL_STUNDEN_MIN,
            crate::karte::auto_aktualisierung::INTERVALL_STUNDEN_MAX
        )));
    }
    repo::speichere_auto_aktualisierung(
        &state.pool,
        body.automatisch,
        body.intervall_stunden,
        Some(admin.id),
    )
    .await?;
    state.auto_aktualisierung.wecken();
    Ok(Json(aktualisierungs_status(&state).await?))
}

// ===== Style-/Tile-Proxy (LFH-182) =====
//
// Alle Endpunkte verlangen eine Sitzung (LFH-1072): sie rufen mit dem Key des Betreibers beim
// Anbieter ab, anonyme Abrufe verbrauchten sein Kontingent. `KartenZugriff` steht als erstes
// Argument, damit 401 vor jeder Prüfung von Quelle, Slot oder Koordinate fällt; gekoppelte Geräte
// bestehen die Schranke über `geraet::ALLE_GERAETE`, die Seite des Lagebilds für Externe über
// einen gültigen Link (LLH-1496). Antworten sind nur privat
// zwischenspeicherbar ([`privates_cache_control`]).
//
// Quelle muss existieren + proxy=1 + aktiv=1 (sonst 404). Jede Upstream-URL läuft
// VOR dem Fetch durch `url_ist_sicher` (Schema/Literal); der `proxy_client` ergänzt den pinnenden
// DNS-Resolver (Anti-Rebinding) + per-Hop-Redirect-Prüfung. Clients können nie eine eigene
// Ziel-URL wählen — nur die gespeicherte Quelle-`url` (style/raster) bzw. recordete Slots.

/// Lädt die Quelle und stellt sicher, dass sie geproxyt werden DARF (existiert, proxy=1, aktiv=1).
async fn aktive_proxy_quelle(state: &AppState, id: i64) -> Result<OnlineQuelle, AppError> {
    match repo::finde_online_quelle(&state.pool, id).await? {
        Some(q) if q.proxy && q.aktiv => Ok(q),
        _ => Err(AppError::NotFound),
    }
}

/// SSRF-Gate vor jedem Upstream-Fetch: parst die URL und prüft Schema/Literal-IP.
fn ssrf_geprueft(upstream: &str) -> Result<reqwest::Url, AppError> {
    let u = reqwest::Url::parse(upstream)
        .map_err(|e| AppError::Internal(format!("ungültige Upstream-URL: {e}")))?;
    download::url_ist_sicher(&u).map_err(AppError::Internal)?;
    Ok(u)
}

/// Fehler der Proxy-Service-Schicht als Antwort: eine erschöpfte Proxy-Grenze ist Lastabwurf
/// (503, LFH-930), alles andere bleibt 500.
fn proxy_fehler(e: proxy::ProxyFehler) -> AppError {
    match e {
        proxy::ProxyFehler::Ueberlast => AppError::ServiceUnavailable(
            "Kartenproxy vorübergehend ausgelastet — bitte erneut versuchen.".into(),
        ),
        andere => AppError::Internal(andere.to_string()),
    }
}

/// Kachelkoordinaten außerhalb von `z 0..=24`, `x, y 0..2^z` beantworten die Proxy-Routen mit
/// 204 wie `serve_offline_tile`, BEVOR Quelle, Template oder Upstream angefasst werden (LFH-930).
/// Bewusst nicht 400 (`src/AGENTS.md`, Statuscode-Konvention): das Feld ist für sich gültig (ein
/// nicht numerisches `z` bleibt 400 über `PfadParam`), es gibt die Kachel nur nicht; MapLibre
/// zeigt 204 als leere Kachel, statt je Kachel einen Fehler zu melden.
fn keine_kachel(z: i64, x: i64, y: i64) -> Option<Response> {
    (!proxy::kachel_koordinate_gueltig(z, x, y)).then(|| StatusCode::NO_CONTENT.into_response())
}

/// `Cache-Control` einer Proxy-Antwort: immer `private`, `public` und `s-maxage` des Anbieters
/// fallen (LFH-1072). Nur Angemeldete bekommen die Antwort, ein geteilter Zwischenspeicher darf
/// sie also nicht an Fremde weitergeben; `max-age`, `no-cache` & Co. bleiben.
fn privates_cache_control(upstream: Option<&str>) -> String {
    let mut teile = vec!["private"];
    teile.extend(
        upstream
            .unwrap_or("")
            .split(',')
            .map(str::trim)
            .filter(|d| {
                let name = d
                    .split('=')
                    .next()
                    .unwrap_or("")
                    .trim()
                    .to_ascii_lowercase();
                !d.is_empty() && !matches!(name.as_str(), "public" | "private" | "s-maxage")
            }),
    );
    teile.join(", ")
}

/// JSON-Proxy-Antwort (style.json / tilejson): key-frei, nicht cachen.
fn json_proxy_antwort(json: String) -> Response {
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/json")
        .header(
            header::CACHE_CONTROL,
            privates_cache_control(Some("no-cache")),
        )
        .body(Body::from(json))
        .unwrap()
}

/// Binär-Asset-Antwort (Tiles/Sprite/Glyphs): hygienisierte Header + nosniff durchreichen,
/// `Cache-Control` privat.
fn asset_antwort(a: crate::karte::proxy::AssetAntwort) -> Response {
    // LLH-2199 (AUSG-01): Typ noch einmal klemmen (Cache-Einträge von vor der Klemme) und eine
    // `sandbox`-CSP wie bei Anhängen. MapLibre lädt per `fetch`, dort gilt die CSP der Antwort
    // nicht; wer die Adresse direkt öffnet, bekommt ein Dokument, das nichts ausführt.
    let mut b = Response::builder()
        .status(StatusCode::OK)
        .header(
            header::CONTENT_TYPE,
            proxy::sicherer_asset_typ(Some(&a.content_type)),
        )
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(
            header::CONTENT_SECURITY_POLICY,
            crate::routes::support::ANHANG_CSP,
        );
    if let Some(ce) = a.content_encoding {
        b = b.header(header::CONTENT_ENCODING, ce);
    }
    b = b.header(
        header::CACHE_CONTROL,
        privates_cache_control(a.cache_control.as_deref()),
    );
    if let Some(et) = a.etag {
        b = b.header(header::ETAG, et);
    }
    b.body(Body::from(a.bytes)).unwrap()
}

/// Löst einen Slot der Quelle auf (scoped auf `quelle_id` UND `art`) oder liefert `404`.
async fn slot_oder_nf(
    state: &AppState,
    id: i64,
    slot: i64,
    art: proxy::SlotArt,
) -> Result<String, AppError> {
    repo::slot_aufloesen(&state.pool, id, slot, art.as_str())
        .await?
        .ok_or(AppError::NotFound)
}

/// Holt ein Binär-Asset über den geteilten Proxy-Client (SSRF-gepinnt), **serverseitig gecacht**
/// (LFH-190, separate `tile-cache.db` im `karten_dir`), und baut die Antwort.
async fn proxy_asset(state: &AppState, u: reqwest::Url) -> Result<Response, AppError> {
    // Pool-Beschaffung + Fallback liegen in tile_cache (Modulvertrag „Cache-Fehler sind nie
    // fatal"): ist die Cache-DB nicht verfügbar, wird auf einen Direkt-Fetch ohne Cache degradiert
    // statt die Kachel-Auslieferung mit 500 abzuwürgen.
    let asset = tile_cache::hole_asset_via_cache_oder_direkt(
        &state.karten_dir,
        proxy::proxy_client(),
        proxy::proxy_abruf_grenze(),
        u,
        proxy::ASSET_BYTE_CAP,
        tile_cache::unix_now(),
    )
    .await
    .map_err(proxy_fehler)?;
    Ok(asset_antwort(asset))
}

/// GET /api/map/proxy/{id}/style.json — Vektor-Style serverseitig holen + key-frei umschreiben.
pub async fn proxy_style(
    _zugriff: KartenZugriff,
    State(state): State<AppState>,
    PfadParam(id): PfadParam<i64>,
) -> Result<Response, AppError> {
    let q = aktive_proxy_quelle(&state, id).await?;
    let u = ssrf_geprueft(&q.url)?;
    let _platz = proxy::abruf_platz(proxy::proxy_abruf_grenze()).map_err(proxy_fehler)?;
    let json = proxy::hole_style(
        proxy::proxy_client(),
        &state.pool,
        id,
        u,
        tile_cache::unix_now(),
    )
    .await
    .map_err(proxy_fehler)?;
    Ok(json_proxy_antwort(json))
}

/// GET /api/map/proxy/{id}/raster/{z}/{x}/{y} — Raster-Tile aus der gespeicherten Template-URL.
pub async fn proxy_raster(
    _zugriff: KartenZugriff,
    State(state): State<AppState>,
    PfadParam((id, z, x, y)): PfadParam<(i64, i64, i64, i64)>,
) -> Result<Response, AppError> {
    if let Some(leer) = keine_kachel(z, x, y) {
        return Ok(leer);
    }
    let q = aktive_proxy_quelle(&state, id).await?;
    let u = ssrf_geprueft(&proxy::subst_template(&q.url, z, x, y))?;
    proxy_asset(&state, u).await
}

/// GET /api/map/proxy/{id}/tile/{slot}/{z}/{x}/{y} — Vektor-/Raster-Tile aus einem Style-Slot.
pub async fn proxy_tile(
    _zugriff: KartenZugriff,
    State(state): State<AppState>,
    PfadParam((id, slot, z, x, y)): PfadParam<(i64, i64, i64, i64, i64)>,
) -> Result<Response, AppError> {
    if let Some(leer) = keine_kachel(z, x, y) {
        return Ok(leer);
    }
    aktive_proxy_quelle(&state, id).await?;
    let template = slot_oder_nf(&state, id, slot, proxy::SlotArt::Template).await?;
    let u = ssrf_geprueft(&proxy::subst_template(&template, z, x, y))?;
    proxy_asset(&state, u).await
}

/// GET /api/map/proxy/{id}/tilejson/{slot} — TileJSON-Indirektion holen + key-frei umschreiben.
pub async fn proxy_tilejson(
    _zugriff: KartenZugriff,
    State(state): State<AppState>,
    PfadParam((id, slot)): PfadParam<(i64, i64)>,
) -> Result<Response, AppError> {
    aktive_proxy_quelle(&state, id).await?;
    let upstream = slot_oder_nf(&state, id, slot, proxy::SlotArt::Tilejson).await?;
    let u = ssrf_geprueft(&upstream)?;
    let _platz = proxy::abruf_platz(proxy::proxy_abruf_grenze()).map_err(proxy_fehler)?;
    let json = proxy::hole_tilejson(
        proxy::proxy_client(),
        &state.pool,
        id,
        slot,
        u,
        tile_cache::unix_now(),
    )
    .await
    .map_err(proxy_fehler)?;
    Ok(json_proxy_antwort(json))
}

/// GET /api/map/proxy/{id}/sprite/{rest} — Sprite (`{rest}` = `{slot}.json|.png|@2x…`).
pub async fn proxy_sprite(
    _zugriff: KartenZugriff,
    State(state): State<AppState>,
    PfadParam((id, rest)): PfadParam<(i64, String)>,
) -> Result<Response, AppError> {
    aktive_proxy_quelle(&state, id).await?;
    let (slot, suffix) = proxy::split_slot_suffix(&rest).map_err(AppError::Validation)?;
    let base = slot_oder_nf(&state, id, slot, proxy::SlotArt::Sprite).await?;
    let u = ssrf_geprueft(&proxy::sprite_upstream(&base, &suffix))?;
    proxy_asset(&state, u).await
}

/// GET /api/map/proxy/{id}/glyphs/{slot}/{fontstack}/{range} — Glyphs aus einem Style-Slot.
pub async fn proxy_glyphs(
    _zugriff: KartenZugriff,
    State(state): State<AppState>,
    PfadParam((id, slot, fontstack, range)): PfadParam<(i64, i64, String, String)>,
) -> Result<Response, AppError> {
    aktive_proxy_quelle(&state, id).await?;
    proxy::validiere_fontstack(&fontstack).map_err(AppError::Validation)?;
    proxy::validiere_range(&range).map_err(AppError::Validation)?;
    let template = slot_oder_nf(&state, id, slot, proxy::SlotArt::Glyphs).await?;
    let u = ssrf_geprueft(&proxy::subst_glyphs(&template, &fontstack, &range))?;
    proxy_asset(&state, u).await
}

/// GET /api/map/proxy/{id}/asset/{slot} — statisches Asset aus einem Style-Slot, etwa die
/// `data`-URL einer GeoJSON-Quelle (LLH-2079).
pub async fn proxy_asset_slot(
    _zugriff: KartenZugriff,
    State(state): State<AppState>,
    PfadParam((id, slot)): PfadParam<(i64, i64)>,
) -> Result<Response, AppError> {
    aktive_proxy_quelle(&state, id).await?;
    let upstream = slot_oder_nf(&state, id, slot, proxy::SlotArt::Static).await?;
    let u = ssrf_geprueft(&upstream)?;
    proxy_asset(&state, u).await
}

#[cfg(test)]
mod proxy_antwort_tests {
    use super::*;

    #[test]
    fn asset_antwort_setzt_nosniff_und_reicht_header_durch() {
        let a = proxy::AssetAntwort {
            bytes: b"TILE".to_vec(),
            content_type: "application/x-protobuf".into(),
            content_encoding: Some("gzip".into()),
            cache_control: Some("public, max-age=60".into()),
            etag: Some("\"abc\"".into()),
        };
        let r = asset_antwort(a);
        assert_eq!(r.status(), StatusCode::OK);
        let h = r.headers();
        assert_eq!(
            h.get(header::CONTENT_TYPE).unwrap(),
            "application/x-protobuf"
        );
        assert_eq!(h.get(header::X_CONTENT_TYPE_OPTIONS).unwrap(), "nosniff");
        assert_eq!(h.get(header::CONTENT_ENCODING).unwrap(), "gzip");
        assert_eq!(h.get(header::CACHE_CONTROL).unwrap(), "private, max-age=60");
        assert_eq!(h.get(header::ETAG).unwrap(), "\"abc\"");
        assert_eq!(
            h.get(header::CONTENT_SECURITY_POLICY).unwrap(),
            crate::routes::support::ANHANG_CSP
        );
    }

    /// LLH-2199 (AUSG-01): ein SVG aus dem Kachel-Cache (Eintrag von vor der Klemme) geht als
    /// `application/octet-stream` mit `sandbox`-CSP hinaus.
    #[test]
    fn asset_antwort_klemmt_svg_und_setzt_sandbox_csp() {
        let r = asset_antwort(proxy::AssetAntwort {
            bytes: b"<svg><script>1</script></svg>".to_vec(),
            content_type: "image/svg+xml".into(),
            content_encoding: None,
            cache_control: None,
            etag: None,
        });
        let h = r.headers();
        assert_eq!(
            h.get(header::CONTENT_TYPE).unwrap(),
            "application/octet-stream"
        );
        let csp = h
            .get(header::CONTENT_SECURITY_POLICY)
            .unwrap()
            .to_str()
            .unwrap();
        assert!(csp.contains("sandbox"), "{csp}");
        assert!(csp.contains("default-src 'none'"), "{csp}");
    }

    /// LFH-1072: nur Angemeldete bekommen Proxy-Antworten, also darf sie kein geteilter
    /// Zwischenspeicher halten. `public` und `s-maxage` fallen, der Rest bleibt.
    #[test]
    fn proxy_cache_control_ist_privat() {
        for (upstream, erwartet) in [
            (Some("public, max-age=60"), "private, max-age=60"),
            (
                Some("max-age=60, s-maxage=600, PUBLIC"),
                "private, max-age=60",
            ),
            (Some("private, no-cache"), "private, no-cache"),
            (Some("no-store"), "private, no-store"),
            (Some(""), "private"),
            (None, "private"),
        ] {
            assert_eq!(privates_cache_control(upstream), erwartet, "{upstream:?}");
        }
    }

    #[test]
    fn asset_antwort_ohne_upstream_cache_control_ist_privat() {
        let r = asset_antwort(proxy::AssetAntwort {
            bytes: Vec::new(),
            content_type: "image/png".into(),
            content_encoding: None,
            cache_control: None,
            etag: None,
        });
        assert_eq!(r.headers().get(header::CACHE_CONTROL).unwrap(), "private");
    }

    #[test]
    fn json_proxy_antwort_ist_json_no_cache() {
        let r = json_proxy_antwort("{}".into());
        assert_eq!(r.status(), StatusCode::OK);
        assert_eq!(
            r.headers().get(header::CONTENT_TYPE).unwrap(),
            "application/json"
        );
        assert_eq!(
            r.headers().get(header::CACHE_CONTROL).unwrap(),
            "private, no-cache"
        );
    }

    #[test]
    fn proxy_ueberlast_ist_503_sonst_500() {
        assert_eq!(
            proxy_fehler(proxy::ProxyFehler::Ueberlast).status(),
            StatusCode::SERVICE_UNAVAILABLE
        );
        assert_eq!(
            proxy_fehler(proxy::ProxyFehler::Status(502)).status(),
            StatusCode::INTERNAL_SERVER_ERROR
        );
    }
}

#[cfg(test)]
mod finalisierung_tests {
    use super::*;

    fn dl(name: &str) -> repo::OfflineDownloadEingabe {
        repo::OfflineDownloadEingabe {
            name: name.into(),
            quell_url: format!("https://example.test/{name}.pmtiles"),
            lizenz: "© OpenStreetMap contributors (ODbL)".into(),
            kachel_schema: "shortbread".into(),
            format: "pbf".into(),
            sortier: 0,
        }
    }

    async fn bereite_karte(pool: &sqlx::SqlitePool, name: &str) -> i64 {
        let k = repo::neue_download_karte(pool, &dl(name)).await.unwrap();
        repo::markiere_bereit(pool, k.id, &format!("karte-{}.mbtiles", k.id), 10, "h")
            .await
            .unwrap();
        k.id
    }

    // Erst-Download: erste bereite Karte wird automatisch aktiviert.
    #[tokio::test]
    async fn finalisiere_erstdownload_aktiviert_erste_bereite() {
        let pool = crate::db::test_pool().await;
        let m = bereite_karte(&pool, "M").await;

        finalisiere_erfolgreichen_download(&pool, m).await;

        let liste = repo::liste_offline_karten(&pool).await.unwrap();
        assert!(
            liste.iter().find(|k| k.id == m).unwrap().aktiv_basemap,
            "erste bereite Karte automatisch aktiviert"
        );
    }

    // B3 (LFH-187): In-Place-Hot-Swap. Die aktive Zeile bleibt aktiv, ihre Datei wird atomar
    // getauscht und der Cache-Bust-Token (Version = sha256) wechselt.
    #[tokio::test]
    async fn in_place_swap_erhaelt_aktiv_bumpt_version_und_tauscht_datei() {
        let pool = crate::db::test_pool().await;
        let tmp = tempfile::tempdir().unwrap();
        let id = bereite_karte(&pool, "DE").await; // markiere_bereit(sha256="h")
        repo::aktiviere_offline_karte(&pool, id).await.unwrap();
        let vorher = repo::aktive_offline_karte(&pool).await.unwrap().unwrap();
        let ziel = tmp.path().join(format!("karte-{id}.mbtiles"));
        std::fs::write(&ziel, b"ALT").unwrap();
        std::fs::write(tmp.path().join(format!("karte-{id}.mbtiles.part")), b"NEU").unwrap();

        finalisiere_in_place_download(
            &pool,
            tmp.path(),
            id,
            3,
            "neuersha256",
            "https://example.test/de_neu_20260401.mbtiles",
        )
        .await
        .expect("Swap ok");

        assert_eq!(
            std::fs::read(&ziel).unwrap(),
            b"NEU",
            "Datei atomar getauscht"
        );
        assert!(
            !tmp.path().join(format!("karte-{id}.mbtiles.part")).exists(),
            ".part wurde umbenannt (kein Rest)"
        );
        let nachher = repo::aktive_offline_karte(&pool)
            .await
            .unwrap()
            .expect("weiter aktiv");
        assert_eq!(nachher.version, "neuersha256");
        assert_ne!(
            nachher.version, vorher.version,
            "Cache-Bust-Token gewechselt"
        );
        // quell_url auf die neue URL gesetzt → „Update verfügbar" verschwindet.
        let zeile = repo::finde_offline_karte(&pool, id).await.unwrap().unwrap();
        assert_eq!(
            zeile.quell_url.as_deref(),
            Some("https://example.test/de_neu_20260401.mbtiles"),
            "quell_url auf neue Katalog-URL aktualisiert"
        );
    }

    /// Schreibt eine MBTiles mit genau einer Kachel XYZ (1/0/0) = `daten`.
    async fn schreibe_mbtiles(pfad: &FsPath, daten: &[u8]) {
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect_with(
                sqlx::sqlite::SqliteConnectOptions::new()
                    .filename(pfad)
                    .create_if_missing(true),
            )
            .await
            .unwrap();
        sqlx::query(
            "CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB)",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query("INSERT INTO tiles VALUES (1, 0, 1, ?1)")
            .bind(daten)
            .execute(&pool)
            .await
            .unwrap();
        pool.close().await;
    }

    // LFH-934: Der Tausch verwirft den gecachten Pool des getauschten Pfads; danach liefert die
    // Auslieferung die neue Datei statt der alten Inode.
    #[tokio::test]
    async fn in_place_swap_verwirft_den_reader_des_pfads() {
        use crate::karte::mbtiles;
        let pool = crate::db::test_pool().await;
        let tmp = tempfile::tempdir().unwrap();
        let id = bereite_karte(&pool, "DE").await;
        let ziel = tmp.path().join(format!("karte-{id}.mbtiles"));
        schreibe_mbtiles(&ziel, &[0xAA]).await;
        schreibe_mbtiles(
            &tmp.path().join(format!("karte-{id}.mbtiles.part")),
            &[0xBB],
        )
        .await;
        let alt = mbtiles::reader()
            .reader_fuer(&ziel, &ziel, || mbtiles::oeffne_readonly(&ziel))
            .await
            .unwrap();
        assert_eq!(
            mbtiles::lies_tile(&alt, 1, 0, 0).await.unwrap(),
            Some(vec![0xAA])
        );

        finalisiere_in_place_download(&pool, tmp.path(), id, 1, "neu", "https://example.test/n")
            .await
            .expect("Swap ok");

        let neu = mbtiles::reader()
            .reader_fuer(&ziel, &ziel, || mbtiles::oeffne_readonly(&ziel))
            .await
            .unwrap();
        assert_eq!(
            mbtiles::lies_tile(&neu, 1, 0, 0).await.unwrap(),
            Some(vec![0xBB])
        );
    }

    // LFH-934: Läuft zwischen dem Lesen der Zeile und der Reservierung ein Löschen, startet der
    // Reload nicht (404) und gibt den Slot wieder frei.
    #[tokio::test]
    async fn in_place_start_fuer_geloeschte_karte_ist_404_und_gibt_slot_frei() {
        use crate::karte::auto_aktualisierung::{AutoAktualisierung, Einstellung};
        let pool = crate::db::test_pool().await;
        let tmp = tempfile::tempdir().unwrap();
        let id = bereite_karte(&pool, "DE").await;
        let karte = repo::finde_offline_karte(&pool, id).await.unwrap().unwrap();
        assert!(repo::loesche_offline_karte(&pool, id).await.unwrap());
        let state = AppState {
            pool,
            live: crate::live::LiveHub::new(),
            fachebenen: crate::karte::FachebenenState::neu(),
            karten_dir: tmp.path().into(),
            download_client: download::download_client(),
            download_fortschritt: download::neue_fortschritt_map(),
            karten_service_url: None,
            karten_service_token: None,
            auto_aktualisierung: AutoAktualisierung::neu(
                Einstellung::default(),
                reqwest::Client::new(),
            ),
            backup_download: Default::default(),
            einsatzakte_bau: Default::default(),
            backup_empfaenger: Default::default(),
            datentraeger: Default::default(),
            adapter: Default::default(),
            ausgang_wecker: Default::default(),
            fremdebene_abrufer: Default::default(),
            drohne: Default::default(),
            speicher: Default::default(),
            geocoder: Default::default(),
            review_zugang: Default::default(),
            passwort_leckpruefung: Default::default(),
            betreiber: Default::default(),
        };
        let url = reqwest::Url::parse("https://example.test/de.mbtiles").unwrap();

        let r = starte_in_place_reload(&state, &karte, url, None, None).await;

        assert!(matches!(r, Err(AppError::NotFound)));
        assert!(download::lies_fortschritt(&state.download_fortschritt).is_empty());
    }

    // B3-Fehlerpfad: schlägt der Reload-Download fehl, bleibt die alte Karte UNANGETASTET aktiv
    // (kein status='fehler'-Downgrade) und die .part wird aufgeräumt.
    #[tokio::test]
    async fn in_place_fehler_laesst_aktive_karte_unangetastet() {
        let pool = crate::db::test_pool().await;
        let tmp = tempfile::tempdir().unwrap();
        let id = bereite_karte(&pool, "DE").await;
        repo::aktiviere_offline_karte(&pool, id).await.unwrap();
        let vorher = repo::finde_offline_karte(&pool, id).await.unwrap().unwrap();
        // .part-Rest, den der Cleanup entfernen muss.
        std::fs::write(tmp.path().join(format!("karte-{id}.mbtiles.part")), b"halb").unwrap();

        let ausgang = verarbeite_in_place_ergebnis(
            &pool,
            tmp.path(),
            id,
            "https://example.test/neu.mbtiles",
            Err(download::DownloadFehler::Abgebrochen),
        )
        .await;
        assert_eq!(
            ausgang,
            Err(LadeFehler {
                text: "Download abgebrochen".into(),
                sperren: true
            }),
            "Abbruch sperrt die Kombination (LFH-993, D4)"
        );

        let nachher = repo::finde_offline_karte(&pool, id).await.unwrap().unwrap();
        assert_eq!(nachher.status, "bereit", "kein Status-Downgrade bei Fehler");
        assert!(nachher.aktiv_basemap, "alte Karte bleibt aktiv");
        assert_eq!(
            nachher.sha256, vorher.sha256,
            "Version/Datei-Metadaten unverändert"
        );
        assert_eq!(
            nachher.quell_url, vorher.quell_url,
            "quell_url unverändert bei Fehler"
        );
        assert!(
            !tmp.path().join(format!("karte-{id}.mbtiles.part")).exists(),
            ".part aufgeräumt"
        );
    }

    // B3: `fortschritt_werte` — gesamt=None ohne Content-Length (0), sonst Some.
    #[test]
    fn fortschritt_werte_gesamt_none_wenn_null() {
        let f = Fortschritt::default();
        f.geladen.store(500, Ordering::Relaxed);
        assert_eq!(
            fortschritt_werte(&f),
            (500, None),
            "ohne Content-Length gesamt=None"
        );
        f.gesamt.store(1000, Ordering::Relaxed);
        assert_eq!(fortschritt_werte(&f), (500, Some(1000)));
    }
}

/// LLH-2202: Antworten des karten-service liest der Hub gedeckelt; der Client entpackt gzip.
#[cfg(test)]
mod karten_service_deckel_tests {
    use super::*;
    use crate::http_begrenzt::{fixture, DECKEL_KARTEN_SERVICE};
    use axum::routing::{get, post};

    /// Gültiges JSON von vierfacher Deckelgröße, als gzip-Strom ohne Content-Length.
    fn bombe() -> axum::response::Response {
        let rumpf = fixture::aufgeblaehtes_json("[", 4 * DECKEL_KARTEN_SERVICE, "]");
        fixture::gzip_antwort(fixture::gzip(&rumpf))
    }

    #[tokio::test]
    async fn uebergrosse_liste_endet_am_deckel() {
        let basis =
            fixture::bediene(axum::Router::new().route("/builds", get(|| async { bombe() }))).await;
        let fehler = service_get_kurz::<Vec<BuildJob>>(&basis, "t", "/builds")
            .await
            .unwrap_err();
        assert!(
            fehler.contains(&format!("größer als {DECKEL_KARTEN_SERVICE}")),
            "{fehler}"
        );
    }

    #[tokio::test]
    async fn uebergrosser_bau_auftrag_endet_am_deckel() {
        let basis =
            fixture::bediene(axum::Router::new().route("/builds", post(|| async { bombe() })))
                .await;
        let fehler = bau_anstossen(&basis, "t", "bayern").await.unwrap_err();
        assert!(
            matches!(&fehler, AppError::BadGateway(t) if t.contains("ohne job_id")),
            "{fehler:?}"
        );
    }

    #[tokio::test]
    async fn liste_unter_dem_deckel_geht_durch() {
        let basis = fixture::bediene(axum::Router::new().route(
            "/builds",
            get(|| async { axum::Json(serde_json::json!([])) }),
        ))
        .await;
        let jobs = service_get_kurz::<Vec<BuildJob>>(&basis, "t", "/builds")
            .await
            .unwrap();
        assert_eq!(jobs.map(|j| j.len()), Some(0));
    }
}
