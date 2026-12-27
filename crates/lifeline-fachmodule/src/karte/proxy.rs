//! Server-Proxy für Style/Tile (LFH-182): reine Bausteine (URL-Bauer, Template-/Glyphs-
//! Substitution, Validatoren, Rewrite-Walker, `contains_secret`) plus eine nicht-validierende
//! Service-Schicht (`proxy_client`, pinnender SSRF-Resolver, `hole_asset`/`hole_style`/
//! `hole_tilejson`). Die reinen Teile sind unit-getestet; die Service-Schicht ist gegen einen
//! Loopback-Fixture testbar (sie validiert NICHT selbst — das SSRF-Gate sitzt im Handler).

use crate::config::OnlineStyleTyp;
use crate::wire_enum::wire_enum;
use percent_encoding::{utf8_percent_encode, AsciiSet, CONTROLS};

wire_enum! {
    #[wire(ohne_serde)]
    /// Art eines Proxy-Assets — bestimmt Endpunkt-Form und bindet einen Slot an seinen Abruf-Pfad
    /// (Defense-in-Depth: ein Sprite-Slot darf nicht als Tile geladen werden).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
    pub enum SlotArt {
        Static => "static",
        Template => "template",
        Tilejson => "tilejson",
        Sprite => "sprite",
        Glyphs => "glyphs",
    }
}

/// Client-URL, die `/api/map/config` für eine proxied Quelle ausgibt (statt der Upstream-URL).
/// Vektor → Style-JSON-Endpunkt; Raster → XYZ-Tile-Template, das MapLibre clientseitig füllt.
pub fn proxy_config_url(id: i64, typ: &OnlineStyleTyp) -> String {
    match typ {
        OnlineStyleTyp::Vektor => format!("/api/map/proxy/{id}/style.json"),
        OnlineStyleTyp::Raster => format!("/api/map/proxy/{id}/raster/{{z}}/{{x}}/{{y}}"),
    }
}

/// Client-URL für einen gemnteten Slot, je nach Asset-Art. Template-/Glyphs-Formen tragen die
/// MapLibre-Platzhalter, die der Client einsetzt; Sprite trägt nur die Basis (MapLibre hängt
/// `.json`/`.png`/`@2x` an).
pub fn proxy_url(id: i64, art: SlotArt, slot: i64) -> String {
    match art {
        SlotArt::Template => format!("/api/map/proxy/{id}/tile/{slot}/{{z}}/{{x}}/{{y}}"),
        SlotArt::Tilejson => format!("/api/map/proxy/{id}/tilejson/{slot}"),
        SlotArt::Sprite => format!("/api/map/proxy/{id}/sprite/{slot}"),
        SlotArt::Glyphs => format!("/api/map/proxy/{id}/glyphs/{slot}/{{fontstack}}/{{range}}"),
        SlotArt::Static => format!("/api/map/proxy/{id}/asset/{slot}"),
    }
}

/// True für absolute http(s)- und protokoll-relative (`//host/…`) URLs. Lehnt relative Pfade,
/// `pmtiles://`, `mapbox://`, `data:` etc. ab — nur fetchbare http-Ressourcen werden geproxyt.
pub fn ist_absolute_http_url(s: &str) -> bool {
    let l = s.trim().to_ascii_lowercase();
    l.starts_with("http://") || l.starts_with("https://") || l.starts_with("//")
}

/// Größter Zoom einer XYZ-Kachel, den Proxy und Offline-Auslieferung annehmen. Kein Anbieter und
/// keine MBTiles-Datei reicht darüber hinaus.
pub const MAX_KACHEL_ZOOM: i64 = 24;

/// Ob `z/x/y` eine existierende XYZ-Kachel bezeichnet: `0 <= z <= 24` und `0 <= x, y < 2^z`. Die
/// Werte kommen roh aus dem Pfad (LFH-930; Sitzung oder Lagebild-Link genügen, LFH-1072); alles
/// andere ist keine Kachel und darf weder den Upstream noch den Kachel-Cache erreichen.
pub fn kachel_koordinate_gueltig(z: i64, x: i64, y: i64) -> bool {
    if !(0..=MAX_KACHEL_ZOOM).contains(&z) {
        return false;
    }
    let Some(anzahl) = u32::try_from(z).ok().and_then(|z| 1i64.checked_shl(z)) else {
        return false;
    };
    (0..anzahl).contains(&x) && (0..anzahl).contains(&y)
}

/// Ersetzt die MapLibre-Tile-Platzhalter `{z}/{x}/{y}` (namensbasiert, Reihenfolge-unabhängig)
/// und `{-y}` (TMS-Flip = `2^z - 1 - y`) **rein textuell** im rohen Template (kein Url-Roundtrip,
/// damit `{}` nicht percent-kodiert wird). Ein Template ohne Platzhalter bleibt unverändert.
/// Die Aufrufer prüfen vorher [`kachel_koordinate_gueltig`]; der Flip rechnet trotzdem geprüft
/// und setzt bei einem absurden `z` 0 ein, statt zu paniken (LFH-930).
pub fn subst_template(template: &str, z: i64, x: i64, y: i64) -> String {
    let flip = u32::try_from(z)
        .ok()
        .filter(|&z| z < 63)
        .map(|z| 1i64 << z)
        .and_then(|anzahl| (anzahl - 1).checked_sub(y))
        .unwrap_or(0);
    template
        .replace("{-y}", &flip.to_string())
        .replace("{z}", &z.to_string())
        .replace("{x}", &x.to_string())
        .replace("{y}", &y.to_string())
}

/// Zeichen, die in einem `{fontstack}`-Pfadsegment percent-kodiert werden müssen. Nicht-ASCII
/// wird von `utf8_percent_encode` ohnehin immer kodiert.
const FONTSTACK_SET: &AsciiSet = &CONTROLS
    .add(b' ')
    .add(b',')
    .add(b'"')
    .add(b'#')
    .add(b'%')
    .add(b'/')
    .add(b'<')
    .add(b'>')
    .add(b'?')
    .add(b'\\')
    .add(b'^')
    .add(b'`')
    .add(b'{')
    .add(b'|')
    .add(b'}');

/// Ersetzt `{fontstack}` (percent-kodiert) und `{range}` im rohen Glyphs-Template.
pub fn subst_glyphs(template: &str, fontstack: &str, range: &str) -> String {
    let fs = utf8_percent_encode(fontstack, FONTSTACK_SET).to_string();
    template
        .replace("{fontstack}", &fs)
        .replace("{range}", range)
}

/// Glyphs-`range` muss strikt `\d+-\d+` sein (z.B. `0-255`) — verhindert Pfad-/Query-Injection.
pub fn validiere_range(range: &str) -> Result<(), String> {
    let (a, b) = range
        .split_once('-')
        .ok_or_else(|| format!("ungültiger range: {range}"))?;
    let ok = |s: &str| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit());
    if ok(a) && ok(b) {
        Ok(())
    } else {
        Err(format!("ungültiger range: {range}"))
    }
}

/// `{fontstack}` darf nur Buchstaben/Ziffern/Leerzeichen/Komma/Bindestrich enthalten — lehnt
/// `/`, `.` (und damit `..`), `#`, `?`, `%`, `\` ab. (Unicode-Fontnamen sind v1 nicht unterstützt.)
pub fn validiere_fontstack(fontstack: &str) -> Result<(), String> {
    if fontstack.is_empty() {
        return Err("leerer fontstack".into());
    }
    let ok = fontstack
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == ' ' || c == ',' || c == '-');
    if ok {
        Ok(())
    } else {
        Err(format!("ungültiger fontstack: {fontstack}"))
    }
}

/// Erlaubte Sprite-Suffixe (MapLibre hängt sie an die Sprite-Basis an), längste zuerst.
const SPRITE_SUFFIXE: [&str; 4] = ["@2x.json", "@2x.png", ".json", ".png"];

/// Schiebt einen Sprite-Suffix (`.json`/`.png`/`@2x…`) **vor** den Upstream-Query
/// (`…/sprite?key=K` + `.png` → `…/sprite.png?key=K`).
pub fn sprite_upstream(base: &str, suffix: &str) -> String {
    match base.split_once('?') {
        Some((pfad, query)) => format!("{pfad}{suffix}?{query}"),
        None => format!("{base}{suffix}"),
    }
}

/// Zerlegt das `{rest}`-Segment des Sprite-Endpunkts (`7.png`, `7@2x.json`) in (slot, suffix).
/// Suffix nur aus der Allowlist; sonst Fehler (kein beliebiges Anhängsel in die Upstream-URL).
pub fn split_slot_suffix(rest: &str) -> Result<(i64, String), String> {
    for suf in SPRITE_SUFFIXE {
        if let Some(prefix) = rest.strip_suffix(suf) {
            if let Ok(slot) = prefix.parse::<i64>() {
                return Ok((slot, suf.to_string()));
            }
        }
    }
    Err(format!("ungültiges Sprite-Segment: {rest}"))
}

/// Die clientseitig vom Server unterstützten Template-Platzhalter (v1).
const BEKANNTE_PLATZHALTER: [&str; 6] = ["{z}", "{x}", "{y}", "{-y}", "{fontstack}", "{range}"];

/// Liefert alle `{…}`-Platzhalter eines Templates, die NICHT zur unterstützten Menge gehören
/// (z.B. `{quadkey}`, `{ratio}`, `{bbox-epsg-3857}`) — fürs Fail-fast beim Speichern.
pub fn unbekannte_platzhalter(template: &str) -> Vec<String> {
    let mut out = Vec::new();
    let bytes = template.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'{' {
            if let Some(rel) = template[i..].find('}') {
                let token = &template[i..=i + rel];
                if !BEKANNTE_PLATZHALTER.contains(&token) {
                    out.push(token.to_string());
                }
                i += rel + 1;
                continue;
            }
        }
        i += 1;
    }
    out
}

// ===== Rewrite-Walker (Task 2): strukturell-zuerst + neutralize =====

use reqwest::Url;
use serde_json::Value;

/// Fehler beim Rewrite eines Style-/TileJSON-Dokuments.
#[derive(Debug, PartialEq, Eq)]
pub enum RewriteFehler {
    /// Mehr umzuschreibende URLs als die Obergrenze erlaubt (DoS-Schutz / fehlerhafte Quelle).
    ZuVieleSlots,
}

impl std::fmt::Display for RewriteFehler {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            RewriteFehler::ZuVieleSlots => write!(f, "Style referenziert zu viele Assets"),
        }
    }
}

/// Löst eine (relative oder absolute) Asset-Referenz gegen die Style-Basis auf — **brace-sicher**
/// (kein `Url::join`, das `{}` percent-kodieren würde). Absolute http(s)-URLs bleiben unverändert;
/// `//host/…` bekommt das Basis-Schema; relative Pfade werden gegen Host+Verzeichnis der Basis
/// aufgelöst. `None`, wenn die Basis keinen Host hat.
fn absolutiere(basis: &Url, referenz: &str) -> Option<String> {
    let r = referenz.trim();
    let rl = r.to_ascii_lowercase();
    if rl.starts_with("http://") || rl.starts_with("https://") {
        return Some(r.to_string());
    }
    let scheme = basis.scheme();
    if let Some(rest) = r.strip_prefix("//") {
        return Some(format!("{scheme}://{rest}"));
    }
    let host = basis.host_str()?;
    let port = basis.port().map(|p| format!(":{p}")).unwrap_or_default();
    if let Some(rest) = r.strip_prefix('/') {
        return Some(format!("{scheme}://{host}{port}/{rest}"));
    }
    // Relativ zum Verzeichnis der Basis (alles bis zum letzten '/').
    let pfad = basis.path();
    let dir_ende = pfad.rfind('/').map(|i| i + 1).unwrap_or(0);
    Some(format!("{scheme}://{host}{port}{}{r}", &pfad[..dir_ende]))
}

/// True, wenn eine Style-Referenz geproxyt werden soll: absolute http(s)-URL, protokoll-relativ
/// (`//host/…`) oder relativer Pfad. Nicht-http-Schemata (`mapbox:`, `pmtiles:`, `data:`) bleiben
/// **unangetastet** (würden sonst gegen die Style-Basis absolutiert → verstümmelt).
fn ist_proxybar(referenz: &str) -> bool {
    let r = referenz.trim();
    ist_absolute_http_url(r) || !hat_fremdes_schema(r)
}

/// True, wenn die Referenz mit einem URI-Schema (`xyz:`) beginnt, das nicht http(s) ist — also
/// `mapbox:`, `pmtiles:`, `data:` etc. Schema = `^[A-Za-z][A-Za-z0-9+.-]*:` VOR dem ersten `/`
/// (so wird ein relativer Pfad mit Doppelpunkt nach einem `/` nicht fälschlich als Schema gewertet).
fn hat_fremdes_schema(referenz: &str) -> bool {
    let vor_slash = referenz.split('/').next().unwrap_or(referenz);
    match vor_slash.find(':') {
        Some(pos) if pos > 0 => {
            let s = &vor_slash[..pos];
            s.as_bytes()[0].is_ascii_alphabetic()
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'-' | b'.'))
        }
        _ => false,
    }
}

/// Hilfsfunktion mit Slot-Obergrenze: zählt jede Slot-Vergabe, bricht über `max` ab.
fn mint_mit_cap(
    zaehler: &mut usize,
    max: usize,
    mint: &mut dyn FnMut(&str, SlotArt) -> String,
    url: &str,
    art: SlotArt,
) -> Result<String, RewriteFehler> {
    *zaehler += 1;
    if *zaehler > max {
        return Err(RewriteFehler::ZuVieleSlots);
    }
    Ok(mint(url, art))
}

/// Entfernt/neutralisiert verbleibende absolute http-URLs an **unbekannten** Positionen (nach dem
/// strukturellen Rewrite): Objekt-Schlüssel werden gelöscht, Array-Elemente auf `null` gesetzt.
/// Verhindert, dass beliebige (ggf. key-tragende) URLs als fetchbare Slots oder im Klartext im
/// Client-Dokument landen. Strings, in denen eine URL nur *eingebettet* ist (z.B. attribution-HTML),
/// werden NICHT angefasst — die fängt der `contains_secret`-Backstop.
fn neutralisiere_unbekannte(v: &mut Value) {
    match v {
        Value::Object(map) => {
            let zu_entfernen: Vec<String> = map
                .iter()
                .filter(|(_, val)| val.as_str().is_some_and(ist_absolute_http_url))
                .map(|(k, _)| k.clone())
                .collect();
            for k in zu_entfernen {
                map.remove(&k);
            }
            for val in map.values_mut() {
                neutralisiere_unbekannte(val);
            }
        }
        Value::Array(arr) => {
            for el in arr.iter_mut() {
                if el.as_str().is_some_and(ist_absolute_http_url) {
                    *el = Value::Null;
                } else {
                    neutralisiere_unbekannte(el);
                }
            }
        }
        _ => {}
    }
}

/// Schreibt einen MapLibre-Style **in place** um: bekannte Asset-Positionen → Proxy-Slot-URLs
/// (`mint(upstream_url, art)` liefert die fertige Client-URL), unbekannte absolute URLs werden
/// neutralisiert. `mint` wird synchron aufgerufen (im Handler: zweiphasig um den async Slot-Upsert,
/// siehe `hole_style`). Bricht über `max_slots` mit `ZuVieleSlots` ab.
pub fn rewrite_style(
    style: &mut Value,
    basis: &Url,
    mint: &mut dyn FnMut(&str, SlotArt) -> String,
    max_slots: usize,
) -> Result<(), RewriteFehler> {
    let mut n = 0usize;
    if let Some(sources) = style.get_mut("sources").and_then(Value::as_object_mut) {
        for src in sources.values_mut() {
            let Some(obj) = src.as_object_mut() else {
                continue;
            };
            if let Some(tiles) = obj.get_mut("tiles").and_then(Value::as_array_mut) {
                for t in tiles.iter_mut() {
                    if let Some(s) = t.as_str().filter(|s| ist_proxybar(s)) {
                        if let Some(abs) = absolutiere(basis, s) {
                            let pu =
                                mint_mit_cap(&mut n, max_slots, mint, &abs, SlotArt::Template)?;
                            *t = Value::String(pu);
                        }
                    }
                }
            }
            if let Some(u) = obj
                .get("url")
                .and_then(Value::as_str)
                .filter(|u| ist_proxybar(u))
            {
                if let Some(abs) = absolutiere(basis, u) {
                    let pu = mint_mit_cap(&mut n, max_slots, mint, &abs, SlotArt::Tilejson)?;
                    obj.insert("url".into(), Value::String(pu));
                }
            }
            if let Some(d) = obj
                .get("data")
                .and_then(Value::as_str)
                .filter(|d| ist_proxybar(d))
            {
                if let Some(abs) = absolutiere(basis, d) {
                    let pu = mint_mit_cap(&mut n, max_slots, mint, &abs, SlotArt::Static)?;
                    obj.insert("data".into(), Value::String(pu));
                }
            }
        }
    }
    match style.get_mut("sprite") {
        Some(Value::String(s)) => {
            if ist_proxybar(s) {
                if let Some(abs) = absolutiere(basis, s) {
                    let pu = mint_mit_cap(&mut n, max_slots, mint, &abs, SlotArt::Sprite)?;
                    *style.get_mut("sprite").unwrap() = Value::String(pu);
                }
            }
        }
        Some(Value::Array(arr)) => {
            for entry in arr.iter_mut() {
                if let Some(u) = entry
                    .get("url")
                    .and_then(Value::as_str)
                    .filter(|u| ist_proxybar(u))
                {
                    if let Some(abs) = absolutiere(basis, u) {
                        let pu = mint_mit_cap(&mut n, max_slots, mint, &abs, SlotArt::Sprite)?;
                        entry
                            .as_object_mut()
                            .unwrap()
                            .insert("url".into(), Value::String(pu));
                    }
                }
            }
        }
        _ => {}
    }
    if let Some(g) = style
        .get("glyphs")
        .and_then(Value::as_str)
        .filter(|g| ist_proxybar(g))
    {
        if let Some(abs) = absolutiere(basis, g) {
            let pu = mint_mit_cap(&mut n, max_slots, mint, &abs, SlotArt::Glyphs)?;
            style
                .as_object_mut()
                .unwrap()
                .insert("glyphs".into(), Value::String(pu));
        }
    }
    neutralisiere_unbekannte(style);
    Ok(())
}

/// Schreibt ein TileJSON-Dokument um: top-level `tiles[]` → Template-Slots. Bei `scheme: "tms"`
/// wird `{y}`→`{-y}` in der gespeicherten Upstream-URL ersetzt (Server flippt) und `scheme` auf
/// `xyz` normalisiert, damit MapLibre nicht ein zweites Mal flippt (kein Doppel-Flip).
pub fn rewrite_tilejson(
    tj: &mut Value,
    basis: &Url,
    mint: &mut dyn FnMut(&str, SlotArt) -> String,
    max_slots: usize,
) -> Result<(), RewriteFehler> {
    let mut n = 0usize;
    let ist_tms = tj.get("scheme").and_then(Value::as_str) == Some("tms");
    if let Some(tiles) = tj.get_mut("tiles").and_then(Value::as_array_mut) {
        for t in tiles.iter_mut() {
            if let Some(s) = t.as_str() {
                if let Some(mut abs) = absolutiere(basis, s) {
                    if ist_tms {
                        abs = abs.replace("{y}", "{-y}");
                    }
                    let pu = mint_mit_cap(&mut n, max_slots, mint, &abs, SlotArt::Template)?;
                    *t = Value::String(pu);
                }
            }
        }
    }
    if ist_tms {
        if let Some(obj) = tj.as_object_mut() {
            obj.insert("scheme".into(), Value::String("xyz".into()));
        }
    }
    neutralisiere_unbekannte(tj);
    Ok(())
}

/// Mindestlänge eines Query-Werts, der als möglicher Key gescannt wird. Kurze, benigne Params
/// (`v=1`, `language=de`, `format=png`, Cache-Buster) würden sonst praktisch immer irgendwo im
/// Style-Body matchen → False-Positive-fail-closed, der die Quelle bei jedem Abruf hart 500t.
/// Echte Anbieter-Keys (MapTiler/Stadia) sind ≥32 Zeichen.
const MIN_SECRET_LEN: usize = 12;

/// Backstop: true, wenn ein hinreichend langer Query-Param-**Wert** der Upstream-URL als Substring
/// im serialisierten Dokument vorkommt (Key wäre durchgerutscht → fail-closed im Aufrufer).
/// Ehrliche Grenze: Keys in Pfadsegmenten/Subdomains werden so nicht erkannt.
pub fn contains_secret(serialisiert: &str, upstream: &Url) -> bool {
    upstream
        .query_pairs()
        .any(|(_, val)| val.len() >= MIN_SECRET_LEN && serialisiert.contains(val.as_ref()))
}

// ===== Service-Schicht (Task 5+): pinnender SSRF-Resolver + dedizierter Client =====

use crate::karte::registry::repo;
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

/// Filtert aufgelöste Adressen: liefert sie nur, wenn **keine** intern ist (fail-closed). Sobald
/// eine Adresse intern/nicht-routbar ist (auch bei gemischtem Ergebnis), kommt nichts zurück —
/// das schließt DNS-Rebinding (Name→intern) als SSRF-Vektor. Reine Funktion (unit-getestet).
pub fn nur_public(addrs: Vec<SocketAddr>) -> Vec<SocketAddr> {
    if addrs
        .iter()
        .any(|a| crate::karte::download::ip_ist_intern(&a.ip()))
    {
        Vec::new()
    } else {
        addrs
    }
}

/// Auflösender, **pinnender** DNS-Resolver: löst den Host selbst auf, filtert über `nur_public`
/// und gibt nur public IPs an reqwest — reqwest connectet exakt auf diese Adressen, es gibt also
/// kein Re-Resolve-/Rebind-Fenster zwischen Prüfung und Connect. `url_ist_sicher` (Schema/Literal)
/// bleibt zusätzlich als Pre-Check im Handler.
pub struct SichererResolver;

impl Resolve for SichererResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let host = name.as_str().to_string();
        Box::pin(async move {
            // Port 0: reqwest/hyper überschreibt ihn mit dem Ziel-Port aus der URL.
            let addrs: Vec<SocketAddr> = tokio::net::lookup_host((host.as_str(), 0))
                .await
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error + Send + Sync>)?
                .collect();
            Ok(Box::new(nur_public(addrs).into_iter()) as Addrs)
        })
    }
}

/// Prozess-globaler Proxy-Client (lazy): moderate Timeouts inkl. **Gesamt-Timeout** (Proxy-Assets
/// sind klein — anders als der GB-Download-Client ohne Globaltimeout), geteilte SSRF-Redirect-Policy
/// und der pinnende Resolver. Bewusst KEIN `AppState`-Feld (würde ~45 Konstruktionsstellen berühren)
/// — reqwest-Clients sind für Wiederverwendung gedacht, ein Prozess-Singleton genügt.
pub fn proxy_client() -> &'static reqwest::Client {
    static CLIENT: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        crate::ausgehend::client_builder(crate::ausgehend::Zweck::Kartenproxy)
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(30))
            .dns_resolver(Arc::new(SichererResolver))
            .redirect(crate::karte::download::ssrf_redirect_policy())
            // Content-Encoding wird verbatim durchgereicht (`AssetAntwort`, Kachel-Cache):
            // entpackte reqwest, fiele der Kopf weg und Proxy wie Cache lieferten andere Bytes
            // als die Quelle (LFH-599).
            .no_gzip()
            .build()
            .expect("Proxy-Client baubar")
    })
}

/// Obergrenze gleichzeitiger Upstream-Abrufe aller Proxy-Routen zusammen (LFH-930). Die Routen
/// stehen auch jedem Lagebild-Link offen (LFH-1072), und jeder hängende Abruf hielte bis zum
/// 30-s-Timeout von [`proxy_client`] einen globalen Zulassungsplatz (`zulassung::MAX_GLEICHZEITIGE_REQUESTS`). Darüber wird sofort
/// abgewiesen ([`ProxyFehler::Ueberlast`] → 503), nicht gestaut: ein wartender Abruf hielte den
/// globalen Platz genauso. Cache-Hits und Wartende auf einen gebündelten Abruf belegen keinen
/// Platz (`tile_cache::hole_asset_cached`).
pub const MAX_GLEICHZEITIGE_PROXY_ABRUFE: usize = 32;

/// Prozessweite Grenze nach [`MAX_GLEICHZEITIGE_PROXY_ABRUFE`]. Wie [`proxy_client`] bewusst kein
/// `AppState`-Feld; Tests reichen eine eigene, enge Grenze durch.
pub fn proxy_abruf_grenze() -> &'static Arc<Semaphore> {
    static GRENZE: std::sync::OnceLock<Arc<Semaphore>> = std::sync::OnceLock::new();
    GRENZE.get_or_init(|| Arc::new(Semaphore::new(MAX_GLEICHZEITIGE_PROXY_ABRUFE)))
}

/// Belegt einen Platz für einen Upstream-Abruf oder gibt sofort [`ProxyFehler::Ueberlast`].
pub fn abruf_platz(grenze: &Arc<Semaphore>) -> Result<OwnedSemaphorePermit, ProxyFehler> {
    grenze.clone().try_acquire_owned().map_err(|_| {
        tracing::warn!("Kartenproxy: Grenze gleichzeitiger Upstream-Abrufe erreicht (503)");
        ProxyFehler::Ueberlast
    })
}

/// Obergrenze pro geproxytem Asset (Tiles/Sprite/Glyphs sind klein). Content-Length wird NICHT
/// vertraut — beim Streamen hart gekappt.
pub const ASSET_BYTE_CAP: usize = 8 * 1024 * 1024;

/// Typen, die der Kartenproxy unverändert ausliefert (LLH-2199, AUSG-01): Vektor-Kacheln und
/// Glyphen, Rasterbilder und JSON (Sprite-Index, TileJSON, GeoJSON). Keiner davon führt beim
/// direkten Aufruf Skript aus. Eine Liste für alle Slot-Arten, weil MapLibre die Bytes nach
/// Slot-Art deutet und nicht nach dem Typ; eine engere Liste je Art bräche nur Quellen, die etwa
/// Kacheln als `application/octet-stream` liefern.
const ERLAUBTE_ASSET_TYPEN: &[&str] = &[
    "application/x-protobuf",
    "application/vnd.mapbox-vector-tile",
    "image/png",
    "image/jpeg",
    "image/webp",
    "application/json",
    "application/geo+json",
    "application/octet-stream",
];

/// Klemmt den `Content-Type` eines geproxyten Assets auf [`ERLAUBTE_ASSET_TYPEN`] (LLH-2199,
/// AUSG-01). Parameter (`; charset=…`) fallen weg, Groß-/Kleinschreibung zählt nicht; alles
/// andere, auch `image/svg+xml`, `application/xhtml+xml` und `text/*`, wird
/// `application/octet-stream`. Gilt beim Abruf und noch einmal beim Ausliefern, damit auch
/// Einträge aus dem Kachel-Cache von vor der Klemme geklemmt ankommen.
pub fn sicherer_asset_typ(roh: Option<&str>) -> String {
    let essenz = roh
        .and_then(|ct| ct.split(';').next())
        .map(|ct| ct.trim().to_ascii_lowercase())
        .unwrap_or_default();
    match ERLAUBTE_ASSET_TYPEN.iter().find(|t| **t == essenz) {
        Some(t) => (*t).to_string(),
        None => "application/octet-stream".to_string(),
    }
}

/// Ergebnis eines geproxyten Assets: Bytes + hygienisierte, durchgereichte Header. `Clone`, weil
/// ein gebündelter Abruf sein Ergebnis an jeden Wartenden ausgibt (`tile_cache`).
#[derive(Debug, Clone)]
pub struct AssetAntwort {
    pub bytes: Vec<u8>,
    /// Content-Type, auf [`ERLAUBTE_ASSET_TYPEN`] geklemmt ([`sicherer_asset_typ`]; Handler setzt
    /// zusätzlich `nosniff` und eine `sandbox`-CSP).
    pub content_type: String,
    /// Verbatim durchgereicht (kein serverseitiges Dekomprimieren — `proxy_client` läuft mit
    /// `.no_gzip()`).
    pub content_encoding: Option<String>,
    pub cache_control: Option<String>,
    pub etag: Option<String>,
}

/// Fehlerursachen der Proxy-Service-Schicht.
#[derive(Debug, Clone)]
pub enum ProxyFehler {
    /// Upstream-Nicht-Erfolgs-Status (Body wird NICHT weitergereicht).
    Status(u16),
    /// Netzwerk-/reqwest-Fehler.
    Http(String),
    /// Asset überschreitet `ASSET_BYTE_CAP`.
    ZuGross,
    /// Backstop: ein Key war nach dem Rewrite noch im Dokument → fail-closed (Task 7).
    Secret,
    /// Die Grenze gleichzeitiger Upstream-Abrufe ist erschöpft ([`abruf_platz`]); der Handler
    /// antwortet 503.
    Ueberlast,
}

impl std::fmt::Display for ProxyFehler {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ProxyFehler::Status(c) => write!(f, "Upstream antwortete mit HTTP {c}"),
            ProxyFehler::Http(e) => write!(f, "Netzwerkfehler: {e}"),
            ProxyFehler::ZuGross => write!(f, "Asset überschreitet die Größengrenze"),
            ProxyFehler::Secret => write!(f, "Key nach Rewrite nicht entfernt (fail-closed)"),
            ProxyFehler::Ueberlast => write!(f, "Kartenproxy ausgelastet"),
        }
    }
}

fn kopf(h: &reqwest::header::HeaderMap, name: reqwest::header::HeaderName) -> Option<String> {
    h.get(name)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string)
}

/// Verarbeitet eine erfolgreiche Upstream-Antwort: Status-Check, Header-Allowlist (Content-Type
/// auf eine Positivliste geklemmt, Content-Encoding/Cache-Control/ETag durchgereicht — alle anderen, insb.
/// `Location`/`Set-Cookie`, fallen weg) und Byte-Cap-Streaming. Geteilt von `hole_asset` +
/// `hole_asset_revalidiert`.
async fn verarbeite_antwort(
    mut resp: reqwest::Response,
    byte_cap: usize,
) -> Result<AssetAntwort, ProxyFehler> {
    use reqwest::header::{CACHE_CONTROL, CONTENT_ENCODING, CONTENT_TYPE, ETAG};
    if !resp.status().is_success() {
        return Err(ProxyFehler::Status(resp.status().as_u16()));
    }
    let h = resp.headers();
    let roh_ct = kopf(h, CONTENT_TYPE);
    let content_encoding = kopf(h, CONTENT_ENCODING);
    let cache_control = kopf(h, CACHE_CONTROL);
    let etag = kopf(h, ETAG);
    let content_type = sicherer_asset_typ(roh_ct.as_deref());

    let mut bytes: Vec<u8> = Vec::new();
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| ProxyFehler::Http(e.without_url().to_string()))?
    {
        if bytes.len() + chunk.len() > byte_cap {
            return Err(ProxyFehler::ZuGross);
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(AssetAntwort {
        bytes,
        content_type,
        content_encoding,
        cache_control,
        etag,
    })
}

/// Holt ein Upstream-Asset und streamt es bis `byte_cap`. **Validiert NICHT** selbst
/// (Loopback-testbar) — das SSRF-Gate sitzt im Handler.
pub async fn hole_asset(
    client: &reqwest::Client,
    url: Url,
    byte_cap: usize,
) -> Result<AssetAntwort, ProxyFehler> {
    // `without_url()`: reqwest hängt im Error-Display die volle URL inkl. `?key=…` an — die darf
    // NICHT in die (geloggte) Fehlermeldung gelangen (Key-Konfinierung, Spec §5).
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| ProxyFehler::Http(e.without_url().to_string()))?;
    verarbeite_antwort(resp, byte_cap).await
}

/// Ergebnis einer bedingten Revalidierung (`If-None-Match`).
pub enum Revalidiert {
    /// `304 Not Modified` — der Cache-Eintrag ist weiter gültig; `cache_control` aus der 304-Antwort
    /// (für neue TTL).
    NichtVeraendert { cache_control: Option<String> },
    /// `200` mit frischem Body (ETag passte nicht mehr).
    Frisch(AssetAntwort),
}

/// Wie `hole_asset`, aber mit `If-None-Match: <etag>`. `304` → `NichtVeraendert` (kein Body),
/// sonst `Frisch`. Für den Tile-Cache (LFH-190).
pub async fn hole_asset_revalidiert(
    client: &reqwest::Client,
    url: Url,
    byte_cap: usize,
    etag: &str,
) -> Result<Revalidiert, ProxyFehler> {
    use reqwest::header::{CACHE_CONTROL, IF_NONE_MATCH};
    let resp = client
        .get(url)
        .header(IF_NONE_MATCH, etag)
        .send()
        .await
        .map_err(|e| ProxyFehler::Http(e.without_url().to_string()))?;
    if resp.status() == reqwest::StatusCode::NOT_MODIFIED {
        let cache_control = kopf(resp.headers(), CACHE_CONTROL);
        return Ok(Revalidiert::NichtVeraendert { cache_control });
    }
    Ok(Revalidiert::Frisch(
        verarbeite_antwort(resp, byte_cap).await?,
    ))
}

/// Obergrenze umgeschriebener URLs/Slots pro Style/TileJSON (DoS-Schutz gegen riesige Dokumente).
const MAX_SLOTS: usize = 500;

/// Signatur der in-place-Rewrite-Funktionen (`rewrite_style`/`rewrite_tilejson`).
type Rewriter = fn(
    &mut Value,
    &Url,
    &mut dyn FnMut(&str, SlotArt) -> String,
    usize,
) -> Result<(), RewriteFehler>;

/// Karenz, bevor ein Slot, den sein Dokument nicht mehr nennt, gelöscht wird (LFH-932): offene
/// Karten (Lagemonitore halten ihren Style tagelang) laufen mit dem alten Dokument weiter.
pub const WAISEN_KARENZ_SEK: i64 = 7 * 24 * 3600;

/// Holt ein JSON-Dokument, schreibt es mit `rewriter` um und liefert den key-freien String.
/// Zweiphasig, damit der Walker rein/synchron bleibt: (1) auf einem Klon die `(url, art)`-Paare
/// sammeln, (2) die genannten Slots sichern, (3) auf dem Original anwenden.
///
/// Der Abgleich (LFH-932) liest zuerst den Bestand der Quelle und schreibt nur, wenn etwas fehlt,
/// umzuhängen oder wiedergefunden ist; ein unverändertes Dokument schreibt nicht in die
/// operative DB. `herkunft` ist `None` für das Style-Dokument, sonst die Slot-id des
/// TileJSON-Dokuments. Slots derselben Herkunft, die das Dokument nicht mehr nennt, werden erst
/// nach dem Secret-Check und nur bei einem Dokument, das überhaupt etwas nennt, als verwaist
/// markiert und nach [`WAISEN_KARENZ_SEK`] gelöscht: ein leeres oder fehlerhaftes Upstream-Dokument
/// räumt nichts ab.
///
/// **fail-closed:** taucht nach dem Rewrite noch ein Query-Key der Upstream-URL im Ergebnis auf →
/// `Secret` (nicht ausliefern).
async fn hole_und_rewrite(
    client: &reqwest::Client,
    pool: &sqlx::SqlitePool,
    quelle_id: i64,
    herkunft: Option<i64>,
    url: Url,
    rewriter: Rewriter,
    jetzt: i64,
) -> Result<String, ProxyFehler> {
    let asset = hole_asset(client, url.clone(), ASSET_BYTE_CAP).await?;
    let text = String::from_utf8(asset.bytes)
        .map_err(|_| ProxyFehler::Http("Antwort nicht UTF-8".into()))?;
    let mut v: Value = serde_json::from_str(&text)
        .map_err(|e| ProxyFehler::Http(format!("JSON nicht parsebar: {e}")))?;
    let basis = url.clone();

    // (1) Sammeln auf einem Klon (Ergebnis verworfen).
    let mut paare: Vec<(String, SlotArt)> = Vec::new();
    {
        let mut klon = v.clone();
        let mut sammeln = |u: &str, a: SlotArt| {
            paare.push((u.to_string(), a));
            String::new()
        };
        rewriter(&mut klon, &basis, &mut sammeln, MAX_SLOTS)
            .map_err(|e| ProxyFehler::Http(e.to_string()))?;
        // Ein Dokument, das den Key außerhalb der umgeschriebenen URLs trägt, wird nie
        // ausgeliefert: dann auch keinen Slot anlegen, übernehmen oder entmarkieren.
        let ohne_urls =
            serde_json::to_string(&klon).map_err(|e| ProxyFehler::Http(e.to_string()))?;
        if contains_secret(&ohne_urls, &url) {
            return Err(ProxyFehler::Secret);
        }
    }

    // (2) Genannte Slots sichern → Map (url, art) → Proxy-URL, dazu die Waisen der Herkunft.
    let plan = slots_planen(pool, quelle_id, herkunft, paare, jetzt)
        .await
        .map_err(proxy_fehler_aus_db)?;

    // (3) Anwenden auf dem Original.
    {
        let mut anwenden = |u: &str, a: SlotArt| {
            plan.map
                .get(&(u.to_string(), a))
                .cloned()
                .unwrap_or_default()
        };
        rewriter(&mut v, &basis, &mut anwenden, MAX_SLOTS)
            .map_err(|e| ProxyFehler::Http(e.to_string()))?;
    }

    let s = serde_json::to_string(&v).map_err(|e| ProxyFehler::Http(e.to_string()))?;
    if contains_secret(&s, &url) {
        return Err(ProxyFehler::Secret);
    }
    // (4) Waisen pflegen: erst jetzt, da das Dokument gültig ist, und nur, wenn es etwas nennt.
    if !plan.map.is_empty() && !(plan.verwaisen.is_empty() && plan.loeschen.is_empty()) {
        repo::waisen_pflegen(
            pool,
            quelle_id,
            herkunft,
            &plan.verwaisen,
            &plan.loeschen,
            jetzt,
            jetzt - WAISEN_KARENZ_SEK,
        )
        .await
        .map_err(proxy_fehler_aus_db)?;
    }
    Ok(s)
}

/// Ein Fehler der Slot-Map: Schreibdruck (`write_retry!` gibt bei `busy` auf, der Pool läuft
/// in den Timeout) bleibt ein 503 wie überall (`AppError::status`), alles andere wird ein
/// Upstream-/Proxyfehler.
fn proxy_fehler_aus_db(e: crate::error::AppError) -> ProxyFehler {
    if e.status() == axum::http::StatusCode::SERVICE_UNAVAILABLE {
        ProxyFehler::Ueberlast
    } else {
        ProxyFehler::Http(e.to_string())
    }
}

type SlotMap = std::collections::HashMap<(String, SlotArt), String>;

/// Ergebnis von Phase (2): die Proxy-URLs der genannten Slots und die Waisen der Herkunft.
struct SlotPlan {
    map: SlotMap,
    /// Nicht mehr genannt, noch nicht markiert.
    verwaisen: Vec<i64>,
    /// Nicht mehr genannt und seit mindestens der Karenz markiert.
    loeschen: Vec<i64>,
}

/// Phase (2) von [`hole_und_rewrite`]: liest den Bestand, sichert die genannten Slots (schreibt
/// nur bei Bedarf) und plant die Waisen, ohne sie anzufassen.
async fn slots_planen(
    pool: &sqlx::SqlitePool,
    quelle_id: i64,
    herkunft: Option<i64>,
    paare: Vec<(String, SlotArt)>,
    jetzt: i64,
) -> Result<SlotPlan, crate::error::AppError> {
    use std::collections::{HashMap, HashSet};
    let bestand = repo::slots_der_quelle(pool, quelle_id).await?;
    let nach_paar: HashMap<(&str, &str), &repo::SlotZeile> = bestand
        .iter()
        .map(|z| ((z.upstream_url.as_str(), z.art.as_str()), z))
        .collect();

    let mut map = SlotMap::new();
    let mut genannt: HashSet<i64> = HashSet::new();
    let mut neu: Vec<(String, SlotArt)> = Vec::new();
    let mut umhaengen: Vec<i64> = Vec::new();
    let mut wiedergefunden: Vec<repo::Wiedergefunden> = Vec::new();
    let mut wieder_paare: Vec<(String, SlotArt)> = Vec::new();
    let mut gesehen: HashSet<(String, SlotArt)> = HashSet::new();
    for (u, a) in paare {
        if !gesehen.insert((u.clone(), a)) {
            continue;
        }
        let treffer = nach_paar.get(&(u.as_str(), a.as_str())).copied();
        match treffer {
            Some(z) => {
                genannt.insert(z.id);
                if z.verwaist_seit.is_some() {
                    // Verwaist, aber wieder genannt (auch von einem anderen Dokument derselben
                    // Quelle): Markierung weg, das nennende Dokument übernimmt ihn.
                    wiedergefunden.push((z.id, u.clone(), a.as_str().to_string()));
                    wieder_paare.push((u.clone(), a));
                } else if herkunft.is_some() && z.herkunft_id.is_none() {
                    // Bestandszeile ohne Herkunft (vor LFH-932 oder aus dem Style): ein TileJSON,
                    // das sie nennt, übernimmt sie einmalig.
                    umhaengen.push(z.id);
                }
                map.insert((u, a), proxy_url(quelle_id, a, z.id));
            }
            None => neu.push((u, a)),
        }
    }

    if !(neu.is_empty() && umhaengen.is_empty() && wiedergefunden.is_empty()) {
        let neu_db: Vec<(String, String)> = neu
            .iter()
            .map(|(u, a)| (u.clone(), a.as_str().to_string()))
            .collect();
        let (ids, wieder_ids) = repo::slots_sichern(
            pool,
            quelle_id,
            herkunft,
            &neu_db,
            &umhaengen,
            &wiedergefunden,
        )
        .await?;
        for ((u, a), id) in neu
            .into_iter()
            .chain(wieder_paare)
            .zip(ids.into_iter().chain(wieder_ids))
        {
            map.insert((u, a), proxy_url(quelle_id, a, id));
        }
    }

    let grenze = jetzt - WAISEN_KARENZ_SEK;
    let mut verwaisen = Vec::new();
    let mut loeschen = Vec::new();
    for z in bestand
        .iter()
        .filter(|z| z.herkunft_id == herkunft && !genannt.contains(&z.id))
    {
        match z.verwaist_seit {
            None => verwaisen.push(z.id),
            Some(seit) if seit <= grenze => loeschen.push(z.id),
            Some(_) => {}
        }
    }
    Ok(SlotPlan {
        map,
        verwaisen,
        loeschen,
    })
}

/// Holt + rewrited einen Vektor-Style (`style.json`). Siehe `hole_und_rewrite`.
pub async fn hole_style(
    client: &reqwest::Client,
    pool: &sqlx::SqlitePool,
    quelle_id: i64,
    url: Url,
    jetzt: i64,
) -> Result<String, ProxyFehler> {
    hole_und_rewrite(client, pool, quelle_id, None, url, rewrite_style, jetzt).await
}

/// Holt + rewrited ein TileJSON-Dokument (`source.url`-Indirektion) aus dem Slot `slot`, der
/// Herkunft seiner Kachel-Slots. Siehe `hole_und_rewrite`.
pub async fn hole_tilejson(
    client: &reqwest::Client,
    pool: &sqlx::SqlitePool,
    quelle_id: i64,
    slot: i64,
    url: Url,
    jetzt: i64,
) -> Result<String, ProxyFehler> {
    hole_und_rewrite(
        client,
        pool,
        quelle_id,
        Some(slot),
        url,
        rewrite_tilejson,
        jetzt,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::OnlineStyleTyp;

    #[test]
    fn proxy_config_url_je_typ() {
        assert_eq!(
            proxy_config_url(7, &OnlineStyleTyp::Vektor),
            "/api/map/proxy/7/style.json"
        );
        assert_eq!(
            proxy_config_url(7, &OnlineStyleTyp::Raster),
            "/api/map/proxy/7/raster/{z}/{x}/{y}"
        );
    }

    #[test]
    fn proxy_url_fuenf_formen() {
        assert_eq!(
            proxy_url(3, SlotArt::Template, 9),
            "/api/map/proxy/3/tile/9/{z}/{x}/{y}"
        );
        assert_eq!(
            proxy_url(3, SlotArt::Tilejson, 9),
            "/api/map/proxy/3/tilejson/9"
        );
        assert_eq!(
            proxy_url(3, SlotArt::Sprite, 9),
            "/api/map/proxy/3/sprite/9"
        );
        assert_eq!(
            proxy_url(3, SlotArt::Glyphs, 9),
            "/api/map/proxy/3/glyphs/9/{fontstack}/{range}"
        );
        assert_eq!(proxy_url(3, SlotArt::Static, 9), "/api/map/proxy/3/asset/9");
    }

    #[test]
    fn slot_art_round_trip() {
        for a in SlotArt::ALLE {
            assert_eq!(SlotArt::parse(a.as_str()), Some(a));
        }
        assert_eq!(SlotArt::parse("quatsch"), None);
    }

    #[test]
    fn subst_template_namensbasiert_und_tms() {
        // Reihenfolge {z}/{y}/{x}: z=3, x=5, y=1 → 3/1/5
        assert_eq!(
            subst_template("https://h/{z}/{y}/{x}.pbf?key=K", 3, 5, 1),
            "https://h/3/1/5.pbf?key=K"
        );
        // {-y} TMS: z=3, y=1 → 2^3-1-1 = 6
        assert_eq!(
            subst_template("https://h/{z}/{x}/{-y}", 3, 2, 1),
            "https://h/3/2/6"
        );
        // Ohne Platzhalter unverändert.
        assert_eq!(
            subst_template("https://h/static.png", 3, 2, 1),
            "https://h/static.png"
        );
    }

    #[test]
    fn kachel_koordinate_gueltig_grenzen() {
        // Zoom: 0..=24.
        assert!(kachel_koordinate_gueltig(0, 0, 0));
        assert!(kachel_koordinate_gueltig(24, 0, 0));
        assert!(!kachel_koordinate_gueltig(-1, 0, 0));
        assert!(!kachel_koordinate_gueltig(25, 0, 0));
        assert!(!kachel_koordinate_gueltig(64, 0, 0));
        assert!(!kachel_koordinate_gueltig(i64::MAX, 0, 0));
        assert!(!kachel_koordinate_gueltig(i64::MIN, 0, 0));
        // x/y: 0..2^z.
        assert!(kachel_koordinate_gueltig(3, 7, 7));
        assert!(!kachel_koordinate_gueltig(3, 8, 0), "x = 2^z");
        assert!(!kachel_koordinate_gueltig(3, 0, 8), "y = 2^z");
        assert!(
            !kachel_koordinate_gueltig(0, 1, 0),
            "z 0 hat genau eine Kachel"
        );
        assert!(kachel_koordinate_gueltig(24, (1 << 24) - 1, (1 << 24) - 1));
        assert!(!kachel_koordinate_gueltig(24, 1 << 24, 0));
        assert!(!kachel_koordinate_gueltig(5, -1, 0));
        assert!(!kachel_koordinate_gueltig(5, 0, -1));
    }

    #[test]
    fn subst_template_panikt_nicht_bei_absurdem_zoom() {
        // Defense-in-Depth hinter dem Guard: ohne geprüftes Schieben panikt das im Debug-Build.
        for z in [-1, 63, 64, i64::MAX, i64::MIN] {
            let s = subst_template("https://h/{z}/{x}/{-y}", z, 0, i64::MIN);
            assert!(s.starts_with(&format!("https://h/{z}/0/")), "{s}");
        }
    }

    #[test]
    fn subst_glyphs_encodet_fontstack() {
        assert_eq!(
            subst_glyphs(
                "https://h/fonts/{fontstack}/{range}.pbf?key=K",
                "Noto Sans,Arial",
                "0-255"
            ),
            "https://h/fonts/Noto%20Sans%2CArial/0-255.pbf?key=K"
        );
    }

    #[test]
    fn validiere_range_und_fontstack() {
        assert!(validiere_range("0-255").is_ok());
        assert!(validiere_range("0-255?x=").is_err());
        assert!(validiere_range("0-255.pbf").is_err());
        assert!(validiere_range("255").is_err());
        assert!(validiere_fontstack("Noto Sans,Arial").is_ok());
        for bad in ["a/b", "..", "a#b", "a?b", "a%b", ""] {
            assert!(validiere_fontstack(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn sprite_upstream_suffix_vor_query() {
        assert_eq!(
            sprite_upstream("https://h/sprite?key=K", ".png"),
            "https://h/sprite.png?key=K"
        );
        assert_eq!(
            sprite_upstream("https://h/sprite?key=K", "@2x.json"),
            "https://h/sprite@2x.json?key=K"
        );
        assert_eq!(
            sprite_upstream("https://h/sprite", ".png"),
            "https://h/sprite.png"
        );
    }

    #[test]
    fn split_slot_suffix_allowlist() {
        assert_eq!(split_slot_suffix("7.png").unwrap(), (7, ".png".into()));
        assert_eq!(
            split_slot_suffix("7@2x.png").unwrap(),
            (7, "@2x.png".into())
        );
        assert_eq!(split_slot_suffix("7.json").unwrap(), (7, ".json".into()));
        assert_eq!(
            split_slot_suffix("7@2x.json").unwrap(),
            (7, "@2x.json".into())
        );
        assert!(split_slot_suffix("7.exe").is_err());
        assert!(split_slot_suffix("7").is_err());
        assert!(split_slot_suffix("abc.png").is_err());
    }

    #[test]
    fn ist_absolute_http_url_erkennung() {
        for ok in ["https://h/a", "HTTPS://h/a", "http://h/a", "//h/a"] {
            assert!(ist_absolute_http_url(ok), "{ok}");
        }
        for no in ["/a/b", "a/b", "pmtiles://x", "mapbox://x", "data:foo"] {
            assert!(!ist_absolute_http_url(no), "{no}");
        }
    }

    #[test]
    fn unbekannte_platzhalter_findet_nur_unbekannte() {
        assert!(unbekannte_platzhalter("https://h/{z}/{x}/{y}").is_empty());
        assert!(unbekannte_platzhalter("https://h/fonts/{fontstack}/{range}.pbf").is_empty());
        assert_eq!(
            unbekannte_platzhalter("https://h/{z}/{quadkey}/{ratio}"),
            vec!["{quadkey}".to_string(), "{ratio}".to_string()]
        );
    }
}

#[cfg(test)]
mod rewrite_tests {
    use super::*;
    use reqwest::Url;
    use serde_json::json;

    /// Deterministischer Fake-`mint`, der die (url, art)-Aufrufe protokolliert und eine
    /// relative Proxy-URL zurückgibt (key-frei, nicht-absolut → vom Sweep unangetastet).
    fn fake_mint(log: &mut Vec<(String, SlotArt)>) -> impl FnMut(&str, SlotArt) -> String + '_ {
        move |u, a| {
            log.push((u.to_string(), a));
            format!("/api/map/proxy/1/{}/{}", a.as_str(), log.len())
        }
    }

    #[test]
    fn rewrite_style_mintet_strukturell_und_ist_keyfrei() {
        let basis = Url::parse("https://api.host/maps/x/style.json?key=K").unwrap();
        let mut style = json!({
            "version": 8,
            "sources": {
                "v": { "type": "vector", "url": "https://api.host/maps/x/tiles.json?key=K" },
                "r": { "type": "raster", "tiles": ["https://api.host/t/{z}/{x}/{y}.png?key=K"] },
                "g": { "type": "geojson", "data": "https://api.host/d.geojson?key=K" }
            },
            "sprite": "https://api.host/maps/x/sprite?key=K",
            "glyphs": "https://api.host/fonts/{fontstack}/{range}.pbf?key=K"
        });
        let mut log = vec![];
        let mut m = fake_mint(&mut log);
        rewrite_style(&mut style, &basis, &mut m, 500).unwrap();
        drop(m); // Borrow von log freigeben, bevor wir es lesen
        let s = serde_json::to_string(&style).unwrap();
        assert!(!s.contains("key=K"), "kein Key im Ergebnis: {s}");
        assert!(!s.contains("api.host"), "kein Upstream-Host: {s}");
        let arten: Vec<&str> = log.iter().map(|(_, a)| a.as_str()).collect();
        for a in ["tilejson", "template", "static", "sprite", "glyphs"] {
            assert!(arten.contains(&a), "Art {a} gemintet");
        }
    }

    #[test]
    fn rewrite_style_absolutiert_relative_refs() {
        let basis = Url::parse("https://h/maps/x/style.json?key=K").unwrap();
        let mut style = json!({
            "version": 8, "sources": {},
            "sprite": "sprite",
            "glyphs": "fonts/{fontstack}/{range}.pbf"
        });
        let mut log = vec![];
        let mut m = fake_mint(&mut log);
        rewrite_style(&mut style, &basis, &mut m, 500).unwrap();
        drop(m); // Borrow von log freigeben, bevor wir es lesen
        assert!(
            log.iter()
                .any(|(u, a)| u == "https://h/maps/x/sprite" && *a == SlotArt::Sprite),
            "relative 'sprite' gegen Basis absolutiert: {log:?}"
        );
        assert!(
            log.iter().any(
                |(u, a)| u == "https://h/maps/x/fonts/{fontstack}/{range}.pbf"
                    && *a == SlotArt::Glyphs
            ),
            "relative glyphs absolutiert, braces erhalten: {log:?}"
        );
    }

    #[test]
    fn rewrite_style_neutralisiert_unbekannte_absolute_url() {
        let basis = Url::parse("https://h/s.json?key=K").unwrap();
        let mut style = json!({"version":8,"sources":{},"x_evil":"https://api.host/secret?key=K"});
        let mut log = vec![];
        let mut m = fake_mint(&mut log);
        rewrite_style(&mut style, &basis, &mut m, 500).unwrap();
        drop(m); // Borrow von log freigeben, bevor wir es lesen
        let s = serde_json::to_string(&style).unwrap();
        assert!(
            !s.contains("api.host") && !s.contains("key=K"),
            "neutralisiert: {s}"
        );
        assert!(
            log.is_empty(),
            "unbekannte Position wird NICHT zum fetchbaren Slot"
        );
    }

    #[test]
    fn rewrite_style_laesst_attribution_html_unangetastet() {
        // URL ist nur EINGEBETTET (kein bare-URL-String) → Sweep fasst sie nicht an,
        // contains_secret fängt den Key später.
        let basis = Url::parse("https://h/s.json?key=KEYTOKEN123456").unwrap();
        let mut style = json!({"version":8,"sources":{},"metadata":{"attribution":"<a href=\"https://h/x?key=KEYTOKEN123456\">©</a>"}});
        let mut log = vec![];
        let mut m = fake_mint(&mut log);
        rewrite_style(&mut style, &basis, &mut m, 500).unwrap();
        drop(m); // Borrow von log freigeben, bevor wir es lesen
        let s = serde_json::to_string(&style).unwrap();
        assert!(
            s.contains("key=KEYTOKEN123456"),
            "eingebettete URL bleibt (Backstop-Fall): {s}"
        );
        assert!(
            contains_secret(&s, &basis),
            "contains_secret erkennt den Rest-Key"
        );
    }

    #[test]
    fn rewrite_style_slot_obergrenze() {
        let basis = Url::parse("https://h/s.json").unwrap();
        let tiles: Vec<String> = (0..10)
            .map(|i| format!("https://h/{i}/{{z}}/{{x}}/{{y}}"))
            .collect();
        let mut style = json!({"version":8,"sources":{"r":{"type":"raster","tiles": tiles}}});
        let mut log = vec![];
        let mut m = fake_mint(&mut log);
        assert_eq!(
            rewrite_style(&mut style, &basis, &mut m, 3),
            Err(RewriteFehler::ZuVieleSlots)
        );
    }

    #[test]
    fn ist_proxybar_gating() {
        for ja in [
            "https://h/a",
            "HTTP://h/a",
            "//h/a",
            "tiles.json",
            "fonts/{fontstack}/{range}.pbf",
            "/abs/path",
            "sprite",
        ] {
            assert!(ist_proxybar(ja), "proxybar: {ja}");
        }
        for nein in [
            "mapbox://mapbox.streets",
            "pmtiles://x.pmtiles",
            "data:image/png;base64,AAA",
            "foo:bar",
        ] {
            assert!(!ist_proxybar(nein), "nicht proxybar: {nein}");
        }
    }

    #[test]
    fn rewrite_style_laesst_fremde_schemata_unangetastet() {
        let basis = Url::parse("https://h/s.json").unwrap();
        let mut style = json!({"version":8,"sources":{
            "m":{"type":"vector","url":"mapbox://mapbox.streets"},
            "p":{"type":"vector","url":"pmtiles://https://h/x.pmtiles"}
        }});
        let mut log = vec![];
        let mut m = fake_mint(&mut log);
        rewrite_style(&mut style, &basis, &mut m, 500).unwrap();
        drop(m);
        assert!(log.is_empty(), "nicht-http-Schemata werden nicht gemintet");
        let s = serde_json::to_string(&style).unwrap();
        assert!(
            s.contains("mapbox://mapbox.streets"),
            "mapbox: bleibt unangetastet: {s}"
        );
        assert!(
            s.contains("pmtiles://"),
            "pmtiles: bleibt unangetastet: {s}"
        );
    }

    #[test]
    fn rewrite_tilejson_normalisiert_tms() {
        let basis = Url::parse("https://h/tiles.json?key=K").unwrap();
        let mut tj = json!({"tiles":["https://h/{z}/{x}/{y}.pbf?key=K"], "scheme":"tms"});
        let mut log = vec![];
        let mut m = fake_mint(&mut log);
        rewrite_tilejson(&mut tj, &basis, &mut m, 500).unwrap();
        drop(m); // Borrow von log freigeben, bevor wir es lesen
        let s = serde_json::to_string(&tj).unwrap();
        assert!(!s.contains("key=K"), "key-frei: {s}");
        assert_eq!(
            tj.get("scheme").and_then(Value::as_str),
            Some("xyz"),
            "tms→xyz"
        );
        // Upstream-Template trägt {-y} (Server flippt), nicht {y}.
        assert!(
            log[0].0.contains("{-y}"),
            "tms-Flip server-seitig: {:?}",
            log[0].0
        );
    }

    #[test]
    fn contains_secret_findet_langen_key_ignoriert_kurze_params() {
        let up = Url::parse("https://h/x?key=SECRETTOKEN1234&v=1&language=de").unwrap();
        assert!(
            contains_secret("…key=SECRETTOKEN1234…", &up),
            "langer Key erkannt"
        );
        assert!(!contains_secret("nichts geheimes", &up));
        // Kurze, benigne Params (v=1, language=de) lösen KEINEN False-Positive-fail-closed aus,
        // auch wenn sie im Style-Body vorkommen.
        assert!(
            !contains_secret(r#"{"layers":[{"maxzoom":1}],"name":"name:de"}"#, &up),
            "kurze Param-Werte triggern fail-closed nicht"
        );
    }

    #[test]
    fn nur_public_filtert_interne_fail_closed() {
        use std::net::SocketAddr;
        let pub1: SocketAddr = "8.8.8.8:0".parse().unwrap();
        let pub2: SocketAddr = "1.1.1.1:0".parse().unwrap();
        let intern: SocketAddr = "10.0.0.5:0".parse().unwrap();
        let loopback: SocketAddr = "127.0.0.1:0".parse().unwrap();
        assert_eq!(
            nur_public(vec![pub1, pub2]),
            vec![pub1, pub2],
            "alle public → durch"
        );
        assert!(
            nur_public(vec![pub1, intern]).is_empty(),
            "gemischt → fail-closed leer"
        );
        assert!(nur_public(vec![loopback]).is_empty(), "loopback raus");
        assert!(nur_public(vec![]).is_empty());
        // LLH-1873: Multicast, reserviert, Benchmark und IPv6-Multicast lösen nie auf.
        for s in ["224.0.0.1:0", "240.0.0.1:0", "198.18.0.1:0", "[ff02::1]:0"] {
            let a: SocketAddr = s.parse().unwrap();
            assert!(nur_public(vec![a]).is_empty(), "{s} raus");
            assert!(nur_public(vec![pub1, a]).is_empty(), "{s} gemischt raus");
        }
    }

    #[test]
    fn proxy_client_baut() {
        // Smoke: Client baubar (Gesamt-Timeout + pinnender Resolver + Redirect-Policy gesetzt).
        let _ = proxy_client();
    }
}

#[cfg(test)]
mod service_tests {
    use super::*;
    use axum::http::StatusCode;
    use reqwest::Url;

    /// Loopback-Fixture mit konfigurierbarem Status/Headern/Body unter `/a`. Liefert die URL.
    async fn spawn_response(
        status: StatusCode,
        headers: Vec<(&'static str, String)>,
        body: Vec<u8>,
    ) -> String {
        use axum::{response::Response, routing::get, Router};
        let app = Router::new().route(
            "/a",
            get(move || {
                let body = body.clone();
                let headers = headers.clone();
                async move {
                    let mut b = Response::builder().status(status);
                    for (k, v) in headers {
                        b = b.header(k, v);
                    }
                    b.body(axum::body::Body::from(body)).unwrap()
                }
            }),
        );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        format!("http://127.0.0.1:{}/a", addr.port())
    }

    /// Plain-Client (ohne pinnenden Resolver) — der würde Loopback blocken. In Prod nutzt der
    /// Handler `proxy_client`; die Service-Schicht selbst ist client-agnostisch. `.no_gzip()` wie
    /// dort, sonst entpackte der Test-Client, was der Proxy durchreicht.
    fn plain() -> reqwest::Client {
        reqwest::Client::builder().no_gzip().build().unwrap()
    }

    #[tokio::test]
    async fn hole_asset_liefert_bytes_und_content_type() {
        let url = spawn_response(
            StatusCode::OK,
            vec![("content-type", "application/x-protobuf".into())],
            b"TILEBYTES".to_vec(),
        )
        .await;
        let a = hole_asset(&plain(), Url::parse(&url).unwrap(), 1024)
            .await
            .unwrap();
        assert_eq!(a.bytes, b"TILEBYTES");
        assert_eq!(a.content_type, "application/x-protobuf");
    }

    #[tokio::test]
    async fn hole_asset_byte_cap_greift() {
        let url = spawn_response(
            StatusCode::OK,
            vec![("content-type", "application/octet-stream".into())],
            vec![b'x'; 5000],
        )
        .await;
        let err = hole_asset(&plain(), Url::parse(&url).unwrap(), 1024)
            .await
            .unwrap_err();
        assert!(matches!(err, ProxyFehler::ZuGross));
    }

    #[tokio::test]
    async fn hole_asset_reicht_content_encoding_durch() {
        let url = spawn_response(
            StatusCode::OK,
            vec![
                ("content-type", "application/x-protobuf".into()),
                ("content-encoding", "gzip".into()),
            ],
            b"ROHGZIP".to_vec(),
        )
        .await;
        let a = hole_asset(&plain(), Url::parse(&url).unwrap(), 1024)
            .await
            .unwrap();
        assert_eq!(a.content_encoding.as_deref(), Some("gzip"));
        assert_eq!(
            a.bytes, b"ROHGZIP",
            "Bytes unverändert (kein serverseitiges Dekomprimieren)"
        );
    }

    // LFH-599: der Proxy reicht Content-Encoding verbatim durch, also darf sein Client weder
    // gzip anbieten noch entpacken — sonst lieferte er andere Bytes als die Quelle.
    #[tokio::test]
    async fn proxy_client_reicht_gzip_byte_gleich_durch() {
        use crate::karte::gzip_fixture;
        let (url, mitschrift) = gzip_fixture::spawn().await;
        let a = hole_asset(proxy_client(), Url::parse(&url).unwrap(), 1024)
            .await
            .unwrap();
        assert_eq!(a.bytes, gzip_fixture::GZIP, "Bytes unverändert");
        assert_eq!(a.content_encoding.as_deref(), Some("gzip"));
        assert_eq!(
            *mitschrift.lock().unwrap(),
            None,
            "kein Accept-Encoding vom Proxy-Client"
        );
    }

    #[tokio::test]
    async fn hole_asset_klemmt_text_html() {
        let url = spawn_response(
            StatusCode::OK,
            vec![("content-type", "text/html; charset=utf-8".into())],
            b"<script>".to_vec(),
        )
        .await;
        let a = hole_asset(&plain(), Url::parse(&url).unwrap(), 1024)
            .await
            .unwrap();
        assert_eq!(a.content_type, "application/octet-stream", "Anti-XSS clamp");
    }

    /// LLH-2199 (AUSG-01): SVG, XHTML und XML führen beim direkten Aufruf Skript aus und dürfen
    /// nicht mit ihrem Typ durch.
    #[tokio::test]
    async fn hole_asset_klemmt_skriptfaehige_typen() {
        for ct in [
            "image/svg+xml",
            "application/xhtml+xml",
            "application/xml",
            "IMAGE/SVG+XML; charset=utf-8",
        ] {
            let url = spawn_response(
                StatusCode::OK,
                vec![("content-type", ct.into())],
                b"<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>".to_vec(),
            )
            .await;
            let a = hole_asset(&plain(), Url::parse(&url).unwrap(), 1024)
                .await
                .unwrap();
            assert_eq!(a.content_type, "application/octet-stream", "{ct}");
        }
    }

    #[test]
    fn sicherer_asset_typ_laesst_kartentypen_durch() {
        for (roh, erwartet) in [
            (Some("application/x-protobuf"), "application/x-protobuf"),
            (
                Some("application/vnd.mapbox-vector-tile"),
                "application/vnd.mapbox-vector-tile",
            ),
            (Some("image/png"), "image/png"),
            (Some("Image/JPEG"), "image/jpeg"),
            (Some("image/webp"), "image/webp"),
            (Some("application/json; charset=utf-8"), "application/json"),
            (Some("application/geo+json"), "application/geo+json"),
            (Some("application/octet-stream"), "application/octet-stream"),
            (Some("image/svg+xml"), "application/octet-stream"),
            (Some("text/html"), "application/octet-stream"),
            (Some("application/javascript"), "application/octet-stream"),
            (Some(""), "application/octet-stream"),
            (None, "application/octet-stream"),
        ] {
            assert_eq!(sicherer_asset_typ(roh), erwartet, "{roh:?}");
        }
    }

    #[tokio::test]
    async fn hole_asset_non_2xx_ohne_body() {
        let url = spawn_response(StatusCode::NOT_FOUND, vec![], b"upstream detail".to_vec()).await;
        let err = hole_asset(&plain(), Url::parse(&url).unwrap(), 1024)
            .await
            .unwrap_err();
        assert!(matches!(err, ProxyFehler::Status(404)));
    }

    // --- hole_style / hole_tilejson (Loopback + test_pool für echte Slots) ---

    use crate::db::test_pool;
    use crate::karte::registry::repo;

    /// Bindet einen Loopback-Server, der unter `pfad` ein festes JSON liefert (Body kennt den
    /// eigenen Port). Liefert (voll-url-inkl-query, port).
    async fn spawn_json(
        pfad: &'static str,
        baue_body: impl FnOnce(u16) -> String,
        query: &str,
    ) -> (String, u16) {
        use axum::{routing::get, Router};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let body = baue_body(port);
        let app = Router::new().route(
            pfad,
            get(move || {
                let b = body.clone();
                async move { ([("content-type", "application/json")], b) }
            }),
        );
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        let url = if query.is_empty() {
            format!("http://127.0.0.1:{port}{pfad}")
        } else {
            format!("http://127.0.0.1:{port}{pfad}?{query}")
        };
        (url, port)
    }

    async fn proxy_quelle(pool: &sqlx::SqlitePool, url: &str) -> i64 {
        repo::anlegen_online_quelle(
            pool,
            &repo::OnlineQuelleEingabe {
                name: "T".into(),
                url: url.into(),
                typ: "vektor".into(),
                attribution: Some("© T".into()),
                sortier: 0,
                aktiv: true,
                proxy: true,
                dunkel: false,
            },
        )
        .await
        .unwrap()
        .id
    }

    #[tokio::test]
    async fn hole_style_voll_kette_keyfrei_und_slots_aufloesbar() {
        // Style mit allen Asset-Arten, Key in style-url-query UND in den Sub-URLs.
        let (url, port) = spawn_json(
            "/style.json",
            |p| {
                format!(
                    r#"{{"version":8,"sources":{{
                        "v":{{"type":"vector","url":"http://127.0.0.1:{p}/tiles.json?key=GEHEIMTOKEN12345"}},
                        "r":{{"type":"raster","tiles":["http://127.0.0.1:{p}/t/{{z}}/{{x}}/{{y}}.png?key=GEHEIMTOKEN12345"]}},
                        "g":{{"type":"geojson","data":"http://127.0.0.1:{p}/d.geojson?key=GEHEIMTOKEN12345"}}
                    }},
                    "sprite":"http://127.0.0.1:{p}/sprite?key=GEHEIMTOKEN12345",
                    "glyphs":"http://127.0.0.1:{p}/fonts/{{fontstack}}/{{range}}.pbf?key=GEHEIMTOKEN12345"}}"#
                )
            },
            "key=GEHEIMTOKEN12345",
        )
        .await;
        let pool = test_pool().await;
        let qid = proxy_quelle(&pool, &url).await;

        let s = hole_style(&plain(), &pool, qid, Url::parse(&url).unwrap(), T0)
            .await
            .unwrap();
        assert!(!s.contains("GEHEIMTOKEN12345"), "kein Key im Ergebnis: {s}");
        assert!(
            !s.contains(&format!("127.0.0.1:{port}")),
            "kein Upstream-Host: {s}"
        );

        // Der TileJSON-Slot löst auf die Upstream-URL (mit Key) auf.
        let v: serde_json::Value = serde_json::from_str(&s).unwrap();
        let tj = v["sources"]["v"]["url"].as_str().unwrap();
        assert!(
            tj.starts_with(&format!("/api/map/proxy/{qid}/tilejson/")),
            "tilejson-Proxy-URL: {tj}"
        );
        let slot: i64 = tj.rsplit('/').next().unwrap().parse().unwrap();
        let upstream = repo::slot_aufloesen(&pool, qid, slot, "tilejson")
            .await
            .unwrap()
            .unwrap();
        assert!(
            upstream.contains("tiles.json?key=GEHEIMTOKEN12345"),
            "Slot → Upstream mit Key: {upstream}"
        );
    }

    #[tokio::test]
    async fn hole_style_fail_closed_bei_rest_key() {
        // Key NUR in attribution-HTML (kein rewritebarer URL-Slot) → bleibt → contains_secret fängt
        // ihn (style-url trägt key=GEHEIMTOKEN12345 als Query) → Secret.
        let (url, _port) = spawn_json(
            "/style.json",
            |p| {
                format!(
                    r#"{{"version":8,"sources":{{}},"metadata":{{"attribution":"<a href=\"http://127.0.0.1:{p}/x?key=GEHEIMTOKEN12345\">©</a>"}}}}"#
                )
            },
            "key=GEHEIMTOKEN12345",
        )
        .await;
        let pool = test_pool().await;
        let qid = proxy_quelle(&pool, &url).await;
        let err = hole_style(&plain(), &pool, qid, Url::parse(&url).unwrap(), T0)
            .await
            .unwrap_err();
        assert!(
            matches!(err, ProxyFehler::Secret),
            "fail-closed bei Rest-Key"
        );
    }

    async fn tilejson_slot(pool: &sqlx::SqlitePool, qid: i64, url: &str) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO karte_proxy_asset (quelle_id, upstream_url, art) \
             VALUES (?, ?, 'tilejson') RETURNING id",
        )
        .bind(qid)
        .bind(url)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    /// Loopback-Upstream, dessen Dokumente der Test zwischen zwei Abrufen tauscht (Pfad → Body).
    async fn spawn_dokumente() -> (
        u16,
        Arc<std::sync::Mutex<std::collections::HashMap<String, String>>>,
    ) {
        use axum::{http::Uri, response::IntoResponse, Router};
        let docs = Arc::new(std::sync::Mutex::new(std::collections::HashMap::<
            String,
            String,
        >::new()));
        let d = docs.clone();
        let app = Router::new().fallback(move |uri: Uri| {
            let body = d
                .lock()
                .unwrap()
                .get(uri.path())
                .cloned()
                .unwrap_or_default();
            async move { ([("content-type", "application/json")], body).into_response() }
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });
        (port, docs)
    }

    async fn total_changes(pool: &sqlx::SqlitePool) -> i64 {
        // Der Test-Pool hat genau eine Verbindung: total_changes() zählt alles, was er schrieb.
        sqlx::query_scalar("SELECT total_changes()")
            .fetch_one(pool)
            .await
            .unwrap()
    }

    /// Testuhr: ein fester Zeitpunkt, damit die Karenz deterministisch ist.
    const T0: i64 = 1_800_000_000;

    /// `(upstream_url, art, herkunft_id, verwaist_seit)`, sortiert.
    type Slot = (String, String, Option<i64>, Option<i64>);

    async fn slots(pool: &sqlx::SqlitePool, qid: i64) -> Vec<Slot> {
        let mut z: Vec<Slot> = sqlx::query_as(
            "SELECT upstream_url, art, herkunft_id, verwaist_seit \
             FROM karte_proxy_asset WHERE quelle_id = ?",
        )
        .bind(qid)
        .fetch_all(pool)
        .await
        .unwrap();
        z.sort();
        z
    }

    async fn slot_von(pool: &sqlx::SqlitePool, qid: i64, url: &str) -> Slot {
        slots(pool, qid)
            .await
            .into_iter()
            .find(|z| z.0 == url)
            .unwrap_or_else(|| panic!("kein Slot für {url}"))
    }

    /// Die Slot-id am Ende einer Proxy-URL.
    fn slot_id(proxy_url: &str) -> i64 {
        proxy_url.rsplit('/').next().unwrap().parse().unwrap()
    }

    async fn style(pool: &sqlx::SqlitePool, qid: i64, url: &str, jetzt: i64) -> String {
        hole_style(&plain(), pool, qid, Url::parse(url).unwrap(), jetzt)
            .await
            .unwrap()
    }

    async fn tilejson(pool: &sqlx::SqlitePool, qid: i64, slot: i64, url: &str, jetzt: i64) {
        hole_tilejson(&plain(), pool, qid, slot, Url::parse(url).unwrap(), jetzt)
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn unveraendertes_dokument_schreibt_nicht() {
        let (url, _port) = spawn_json(
            "/style.json",
            |p| {
                format!(
                    r#"{{"version":8,"sources":{{"v":{{"type":"vector","url":"http://127.0.0.1:{p}/tiles.json?key=GEHEIMTOKEN12345"}}}},
                    "sprite":"http://127.0.0.1:{p}/sprite?key=GEHEIMTOKEN12345"}}"#
                )
            },
            "key=GEHEIMTOKEN12345",
        )
        .await;
        let pool = test_pool().await;
        let qid = proxy_quelle(&pool, &url).await;
        let erster = style(&pool, qid, &url, T0).await;
        let vorher = total_changes(&pool).await;
        let zweiter = style(&pool, qid, &url, T0 + 1).await;
        assert_eq!(erster, zweiter, "dieselben Slots");
        assert_eq!(
            total_changes(&pool).await,
            vorher,
            "zweiter Abruf mit identischem Dokument schreibt nicht"
        );
    }

    /// Style, dessen Sprite-URL `v` trägt.
    fn sprite_style(port: u16, v: u32) -> String {
        format!(
            r#"{{"version":8,"sources":{{}},"sprite":"http://127.0.0.1:{port}/sprite?v={v}&key=GEHEIMTOKEN12345"}}"#
        )
    }

    #[tokio::test]
    async fn gewechselte_asset_url_verwaist_den_alten_slot_bis_zur_karenz() {
        let (port, docs) = spawn_dokumente().await;
        docs.lock()
            .unwrap()
            .insert("/style.json".into(), sprite_style(port, 1));
        let url = format!("http://127.0.0.1:{port}/style.json?key=GEHEIMTOKEN12345");
        let pool = test_pool().await;
        let qid = proxy_quelle(&pool, &url).await;

        let s1 = style(&pool, qid, &url, T0).await;
        let alt = slot_id(
            serde_json::from_str::<Value>(&s1).unwrap()["sprite"]
                .as_str()
                .unwrap(),
        );
        let v1 = format!("http://127.0.0.1:{port}/sprite?v=1&key=GEHEIMTOKEN12345");

        docs.lock()
            .unwrap()
            .insert("/style.json".into(), sprite_style(port, 2));
        let t1 = T0 + 10;
        style(&pool, qid, &url, t1).await;
        assert_eq!(slots(&pool, qid).await.len(), 2);
        assert_eq!(
            slot_von(&pool, qid, &v1).await.3,
            Some(t1),
            "alter Slot verwaist"
        );
        assert_eq!(
            repo::slot_aufloesen(&pool, qid, alt, "sprite")
                .await
                .unwrap(),
            Some(v1.clone()),
            "offene Karten mit dem alten Style laufen weiter"
        );

        // Kurz vor Ablauf der Karenz: nichts zu tun, kein Schreibvorgang.
        let vorher = total_changes(&pool).await;
        style(&pool, qid, &url, t1 + WAISEN_KARENZ_SEK - 1).await;
        assert_eq!(total_changes(&pool).await, vorher);
        assert_eq!(slots(&pool, qid).await.len(), 2);

        style(&pool, qid, &url, t1 + WAISEN_KARENZ_SEK).await;
        let bestand = slots(&pool, qid).await;
        assert_eq!(bestand.len(), 1, "{bestand:?}");
        assert!(bestand[0].0.contains("v=2"), "{bestand:?}");
        assert_eq!(
            repo::slot_aufloesen(&pool, qid, alt, "sprite")
                .await
                .unwrap(),
            None,
            "nach der Karenz nicht mehr auflösbar"
        );
    }

    #[tokio::test]
    async fn wieder_genannter_slot_verliert_die_markierung() {
        let (port, docs) = spawn_dokumente().await;
        docs.lock()
            .unwrap()
            .insert("/style.json".into(), sprite_style(port, 1));
        let url = format!("http://127.0.0.1:{port}/style.json?key=GEHEIMTOKEN12345");
        let pool = test_pool().await;
        let qid = proxy_quelle(&pool, &url).await;
        let s1 = style(&pool, qid, &url, T0).await;

        docs.lock()
            .unwrap()
            .insert("/style.json".into(), sprite_style(port, 2));
        style(&pool, qid, &url, T0 + 10).await;
        docs.lock()
            .unwrap()
            .insert("/style.json".into(), sprite_style(port, 1));
        let s3 = style(&pool, qid, &url, T0 + 20).await;
        assert_eq!(s1, s3, "derselbe Slot wie beim ersten Abruf");

        let v1 = format!("http://127.0.0.1:{port}/sprite?v=1&key=GEHEIMTOKEN12345");
        let v2 = format!("http://127.0.0.1:{port}/sprite?v=2&key=GEHEIMTOKEN12345");
        assert_eq!(slot_von(&pool, qid, &v1).await.3, None);
        assert_eq!(slot_von(&pool, qid, &v2).await.3, Some(T0 + 20));
        // Die alte Markierung zählt nicht weiter: v1 überlebt jede Karenz ab T0 + 10.
        style(&pool, qid, &url, T0 + 10 + 2 * WAISEN_KARENZ_SEK).await;
        assert_eq!(slots(&pool, qid).await.len(), 1);
        assert_eq!(slot_von(&pool, qid, &v1).await.3, None);
    }

    #[tokio::test]
    async fn wiedergefundener_slot_nach_parallelem_loeschen_zeigt_auf_den_neuen_slot() {
        let (port, docs) = spawn_dokumente().await;
        docs.lock()
            .unwrap()
            .insert("/style.json".into(), sprite_style(port, 1));
        let url = format!("http://127.0.0.1:{port}/style.json?key=GEHEIMTOKEN12345");
        let pool = test_pool().await;
        let qid = proxy_quelle(&pool, &url).await;
        let sprite = |s: &str| {
            slot_id(
                serde_json::from_str::<Value>(s).unwrap()["sprite"]
                    .as_str()
                    .unwrap(),
            )
        };
        let alt = sprite(&style(&pool, qid, &url, T0).await);
        docs.lock()
            .unwrap()
            .insert("/style.json".into(), sprite_style(port, 2));
        style(&pool, qid, &url, T0 + 10).await;

        // Ein paralleler Abruf löscht den verwaisten Slot zwischen Lesen und Entmarkieren.
        sqlx::query(
            "CREATE TEMP TRIGGER parallel_geloescht BEFORE UPDATE OF verwaist_seit \
             ON karte_proxy_asset WHEN NEW.verwaist_seit IS NULL \
             BEGIN DELETE FROM karte_proxy_asset WHERE id = OLD.id; SELECT RAISE(IGNORE); END",
        )
        .execute(&pool)
        .await
        .unwrap();
        docs.lock()
            .unwrap()
            .insert("/style.json".into(), sprite_style(port, 1));
        let neu = sprite(&style(&pool, qid, &url, T0 + 20).await);

        assert_ne!(neu, alt);
        assert_eq!(
            repo::slot_aufloesen(&pool, qid, neu, "sprite")
                .await
                .unwrap(),
            Some(format!(
                "http://127.0.0.1:{port}/sprite?v=1&key=GEHEIMTOKEN12345"
            )),
            "das ausgelieferte Dokument zeigt auf den lebenden Slot"
        );
    }

    #[tokio::test]
    async fn leeres_fehlerhaftes_oder_geheimes_dokument_raeumt_nichts_ab() {
        let (port, docs) = spawn_dokumente().await;
        docs.lock()
            .unwrap()
            .insert("/style.json".into(), sprite_style(port, 1));
        let url = format!("http://127.0.0.1:{port}/style.json?key=GEHEIMTOKEN12345");
        let pool = test_pool().await;
        let qid = proxy_quelle(&pool, &url).await;
        style(&pool, qid, &url, T0).await;
        let v1 = format!("http://127.0.0.1:{port}/sprite?v=1&key=GEHEIMTOKEN12345");
        let spaet = T0 + 2 * WAISEN_KARENZ_SEK;

        // Fehlerseite des Anbieters als gültiges JSON: nennt nichts.
        docs.lock()
            .unwrap()
            .insert("/style.json".into(), r#"{"message":"invalid key"}"#.into());
        hole_style(&plain(), &pool, qid, Url::parse(&url).unwrap(), spaet)
            .await
            .unwrap();
        // Kein JSON.
        docs.lock()
            .unwrap()
            .insert("/style.json".into(), "<html>Wartung</html>".into());
        assert!(
            hole_style(&plain(), &pool, qid, Url::parse(&url).unwrap(), spaet)
                .await
                .is_err()
        );
        // Nennt eine neue URL, trägt aber den Key im Klartext: wird nicht ausgeliefert.
        docs.lock().unwrap().insert(
            "/style.json".into(),
            format!(
                r#"{{"version":8,"sources":{{}},"name":"GEHEIMTOKEN12345","sprite":"http://127.0.0.1:{port}/sprite?v=2&key=GEHEIMTOKEN12345"}}"#
            ),
        );
        assert!(matches!(
            hole_style(&plain(), &pool, qid, Url::parse(&url).unwrap(), spaet).await,
            Err(ProxyFehler::Secret)
        ));

        assert_eq!(
            slot_von(&pool, qid, &v1).await.3,
            None,
            "der Slot des letzten gültigen Dokuments bleibt unmarkiert"
        );
        assert_eq!(
            slots(&pool, qid).await.len(),
            1,
            "das abgelehnte Dokument legt keinen Slot an"
        );
    }

    #[tokio::test]
    async fn tilejson_slots_haengen_an_ihrem_dokument() {
        let (port, docs) = spawn_dokumente().await;
        let tj_url = format!("http://127.0.0.1:{port}/tiles.json?key=GEHEIMTOKEN12345");
        let tj = |v: u32| {
            format!(
                r#"{{"tiles":["http://127.0.0.1:{port}/{{z}}/{{x}}/{{y}}.pbf?v={v}&key=GEHEIMTOKEN12345"]}}"#
            )
        };
        let kachel = |v: u32| {
            format!("http://127.0.0.1:{port}/{{z}}/{{x}}/{{y}}.pbf?v={v}&key=GEHEIMTOKEN12345")
        };
        docs.lock().unwrap().insert(
            "/style.json".into(),
            format!(
                r#"{{"version":8,"sources":{{"v":{{"type":"vector","url":"{tj_url}"}}}},"sprite":"http://127.0.0.1:{port}/sprite?key=GEHEIMTOKEN12345"}}"#
            ),
        );
        docs.lock().unwrap().insert("/tiles.json".into(), tj(1));
        let url = format!("http://127.0.0.1:{port}/style.json?key=GEHEIMTOKEN12345");
        let pool = test_pool().await;
        let qid = proxy_quelle(&pool, &url).await;

        // Bestand aus der Zeit vor der Herkunft: TileJSON- und Kachel-Slot ohne herkunft_id.
        let tj_slot = tilejson_slot(&pool, qid, &tj_url).await;
        sqlx::query(
            "INSERT INTO karte_proxy_asset (quelle_id, upstream_url, art) VALUES (?, ?, 'template')",
        )
        .bind(qid)
        .bind(kachel(1))
        .execute(&pool)
        .await
        .unwrap();

        // Das TileJSON übernimmt die Bestandszeile, die es nennt.
        tilejson(&pool, qid, tj_slot, &tj_url, T0).await;
        assert_eq!(slot_von(&pool, qid, &kachel(1)).await.2, Some(tj_slot));

        // Der Style nennt die Kachel nicht, verwaist sie aber auch nicht: sie gehört dem TileJSON.
        let s = style(&pool, qid, &url, T0).await;
        let v: Value = serde_json::from_str(&s).unwrap();
        assert_eq!(slot_id(v["sources"]["v"]["url"].as_str().unwrap()), tj_slot);
        let vorher = slots(&pool, qid).await;
        assert!(vorher.iter().all(|z| z.3.is_none()), "{vorher:?}");
        let geschrieben = total_changes(&pool).await;
        style(&pool, qid, &url, T0 + 1).await;
        assert_eq!(total_changes(&pool).await, geschrieben);

        // TileJSON wechselt die Kachel-URL → die alte verwaist und geht nach der Karenz.
        docs.lock().unwrap().insert("/tiles.json".into(), tj(2));
        tilejson(&pool, qid, tj_slot, &tj_url, T0 + 2).await;
        assert_eq!(slot_von(&pool, qid, &kachel(1)).await.3, Some(T0 + 2));
        tilejson(&pool, qid, tj_slot, &tj_url, T0 + 2 + WAISEN_KARENZ_SEK).await;
        let kacheln: Vec<_> = slots(&pool, qid)
            .await
            .into_iter()
            .filter(|z| z.1 == "template")
            .collect();
        assert_eq!(kacheln.len(), 1, "{kacheln:?}");
        assert_eq!(kacheln[0].0, kachel(2));

        // Der Style nennt das TileJSON nicht mehr → nach der Karenz geht es; seine Kacheln gehen
        // verwaist an den Style und nach einer weiteren Karenz.
        docs.lock()
            .unwrap()
            .insert("/style.json".into(), sprite_style(port, 1));
        let t = T0 + 10 * WAISEN_KARENZ_SEK;
        style(&pool, qid, &url, t).await;
        assert_eq!(slot_von(&pool, qid, &tj_url).await.3, Some(t));
        assert_eq!(
            slot_von(&pool, qid, &kachel(2)).await.3,
            None,
            "nicht markiert"
        );
        let t2 = t + WAISEN_KARENZ_SEK;
        style(&pool, qid, &url, t2).await;
        assert!(!slots(&pool, qid).await.iter().any(|z| z.0 == tj_url));
        assert_eq!(
            slot_von(&pool, qid, &kachel(2)).await,
            (kachel(2), "template".into(), None, Some(t2)),
            "Kachel-Slot freigegeben statt mitgelöscht"
        );
        style(&pool, qid, &url, t2 + WAISEN_KARENZ_SEK).await;
        let rest = slots(&pool, qid).await;
        assert!(
            rest.iter().all(|z| z.1 == "sprite"),
            "nur Sprites: {rest:?}"
        );
    }

    #[tokio::test]
    async fn vom_style_verwaiste_bestandszeile_holt_das_tilejson_zurueck() {
        let (port, docs) = spawn_dokumente().await;
        let tj_url = format!("http://127.0.0.1:{port}/tiles.json?key=GEHEIMTOKEN12345");
        let kachel = format!("http://127.0.0.1:{port}/{{z}}/{{x}}/{{y}}.pbf?key=GEHEIMTOKEN12345");
        docs.lock().unwrap().insert(
            "/style.json".into(),
            format!(r#"{{"version":8,"sources":{{"v":{{"type":"vector","url":"{tj_url}"}}}}}}"#),
        );
        docs.lock()
            .unwrap()
            .insert("/tiles.json".into(), format!(r#"{{"tiles":["{kachel}"]}}"#));
        let url = format!("http://127.0.0.1:{port}/style.json?key=GEHEIMTOKEN12345");
        let pool = test_pool().await;
        let qid = proxy_quelle(&pool, &url).await;
        let tj_slot = tilejson_slot(&pool, qid, &tj_url).await;
        let alt: i64 = sqlx::query_scalar(
            "INSERT INTO karte_proxy_asset (quelle_id, upstream_url, art) \
             VALUES (?, ?, 'template') RETURNING id",
        )
        .bind(qid)
        .bind(&kachel)
        .fetch_one(&pool)
        .await
        .unwrap();

        // Erster Abruf nach dem Update: der Style hält die Bestandszeile für seine Waise.
        style(&pool, qid, &url, T0).await;
        assert_eq!(slot_von(&pool, qid, &kachel).await.3, Some(T0));

        // Das TileJSON nennt sie: Markierung weg, gleiche id, jetzt seine.
        tilejson(&pool, qid, tj_slot, &tj_url, T0 + 1).await;
        assert_eq!(
            slot_von(&pool, qid, &kachel).await,
            (kachel.clone(), "template".into(), Some(tj_slot), None)
        );
        assert_eq!(
            repo::slot_aufloesen(&pool, qid, alt, "template")
                .await
                .unwrap(),
            Some(kachel.clone()),
            "offene Karten behalten ihre Kachel-URL"
        );
        style(&pool, qid, &url, T0 + 2 * WAISEN_KARENZ_SEK).await;
        assert_eq!(slot_von(&pool, qid, &kachel).await.3, None);
    }

    #[tokio::test]
    async fn neue_tilejson_url_uebernimmt_die_kacheln_der_alten_ohne_luecke() {
        let (port, docs) = spawn_dokumente().await;
        let tj = |v: u32| format!("http://127.0.0.1:{port}/tiles.json?v={v}&key=GEHEIMTOKEN12345");
        let kachel = format!("http://127.0.0.1:{port}/{{z}}/{{x}}/{{y}}.pbf?key=GEHEIMTOKEN12345");
        let style_mit = |u: &str| {
            format!(r#"{{"version":8,"sources":{{"v":{{"type":"vector","url":"{u}"}}}}}}"#)
        };
        docs.lock()
            .unwrap()
            .insert("/style.json".into(), style_mit(&tj(1)));
        docs.lock()
            .unwrap()
            .insert("/tiles.json".into(), format!(r#"{{"tiles":["{kachel}"]}}"#));
        let url = format!("http://127.0.0.1:{port}/style.json?key=GEHEIMTOKEN12345");
        let pool = test_pool().await;
        let qid = proxy_quelle(&pool, &url).await;
        let tj_slot = |s: &str| {
            slot_id(
                serde_json::from_str::<Value>(s).unwrap()["sources"]["v"]["url"]
                    .as_str()
                    .unwrap(),
            )
        };

        let j1 = tj_slot(&style(&pool, qid, &url, T0).await);
        tilejson(&pool, qid, j1, &tj(1), T0).await;
        let k = slot_von_id(&pool, qid, &kachel).await;

        // Der Anbieter versioniert die TileJSON-URL, die Kachel-URL bleibt.
        docs.lock()
            .unwrap()
            .insert("/style.json".into(), style_mit(&tj(2)));
        let j2 = tj_slot(&style(&pool, qid, &url, T0 + 1).await);
        tilejson(&pool, qid, j2, &tj(2), T0 + 1).await;

        // Nach der Karenz geht das alte TileJSON; die Kachel bleibt, gleiche id.
        let t = T0 + 1 + WAISEN_KARENZ_SEK;
        style(&pool, qid, &url, t).await;
        assert!(!slots(&pool, qid).await.iter().any(|z| z.0 == tj(1)));
        assert_eq!(slot_von_id(&pool, qid, &kachel).await, k);
        tilejson(&pool, qid, j2, &tj(2), t + 1).await;
        assert_eq!(
            slot_von(&pool, qid, &kachel).await,
            (kachel.clone(), "template".into(), Some(j2), None),
            "das neue TileJSON übernimmt die Kachel"
        );
        style(&pool, qid, &url, t + 2 * WAISEN_KARENZ_SEK).await;
        assert_eq!(slot_von_id(&pool, qid, &kachel).await, k);
    }

    async fn slot_von_id(pool: &sqlx::SqlitePool, qid: i64, url: &str) -> i64 {
        sqlx::query_scalar(
            "SELECT id FROM karte_proxy_asset WHERE quelle_id = ? AND upstream_url = ?",
        )
        .bind(qid)
        .bind(url)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    #[test]
    fn schreibdruck_auf_der_slot_map_bleibt_503() {
        use crate::error::AppError;
        assert!(matches!(
            proxy_fehler_aus_db(AppError::Database(sqlx::Error::PoolTimedOut)),
            ProxyFehler::Ueberlast
        ));
        assert!(matches!(
            proxy_fehler_aus_db(AppError::Database(sqlx::Error::RowNotFound)),
            ProxyFehler::Http(_)
        ));
    }

    #[tokio::test]
    async fn geteilte_kachel_url_gehoert_dem_dokument_das_sie_noch_nennt() {
        let (port, docs) = spawn_dokumente().await;
        let tj1 = format!("http://127.0.0.1:{port}/a.json?key=GEHEIMTOKEN12345");
        let tj2 = format!("http://127.0.0.1:{port}/b.json?key=GEHEIMTOKEN12345");
        let geteilt = format!("http://127.0.0.1:{port}/{{z}}/{{x}}/{{y}}.pbf?key=GEHEIMTOKEN12345");
        let andere = format!("http://127.0.0.1:{port}/{{z}}/{{x}}/{{y}}.mvt?key=GEHEIMTOKEN12345");
        let doc = |u: &str| format!(r#"{{"tiles":["{u}"]}}"#);
        docs.lock().unwrap().insert("/a.json".into(), doc(&geteilt));
        docs.lock().unwrap().insert("/b.json".into(), doc(&geteilt));
        let pool = test_pool().await;
        let qid = proxy_quelle(&pool, &tj1).await;
        let s1 = tilejson_slot(&pool, qid, &tj1).await;
        let s2 = tilejson_slot(&pool, qid, &tj2).await;

        tilejson(&pool, qid, s1, &tj1, T0).await;
        tilejson(&pool, qid, s2, &tj2, T0).await;
        assert_eq!(slot_von(&pool, qid, &geteilt).await.2, Some(s1));

        // A nennt die Kachel nicht mehr und verwaist sie; B nennt sie und übernimmt sie.
        docs.lock().unwrap().insert("/a.json".into(), doc(&andere));
        tilejson(&pool, qid, s1, &tj1, T0 + 1).await;
        tilejson(&pool, qid, s2, &tj2, T0 + 2).await;
        assert_eq!(slot_von(&pool, qid, &geteilt).await.2, Some(s2));
        // A räumt nach der Karenz nur noch, was ihm gehört.
        tilejson(&pool, qid, s1, &tj1, T0 + 1 + 2 * WAISEN_KARENZ_SEK).await;
        assert_eq!(
            slot_von(&pool, qid, &geteilt).await,
            (geteilt.clone(), "template".into(), Some(s2), None)
        );
    }

    #[tokio::test]
    async fn hole_tilejson_keyfrei_und_tms_normalisiert() {
        let (url, _port) = spawn_json(
            "/tiles.json",
            |p| {
                format!(
                    r#"{{"tiles":["http://127.0.0.1:{p}/{{z}}/{{x}}/{{y}}.pbf?key=GEHEIMTOKEN12345"],"scheme":"tms"}}"#
                )
            },
            "key=GEHEIMTOKEN12345",
        )
        .await;
        let pool = test_pool().await;
        let qid = proxy_quelle(&pool, &url).await;
        let tj = tilejson_slot(&pool, qid, &url).await;
        let s = hole_tilejson(&plain(), &pool, qid, tj, Url::parse(&url).unwrap(), T0)
            .await
            .unwrap();
        assert!(!s.contains("GEHEIMTOKEN12345"), "key-frei: {s}");
        let v: serde_json::Value = serde_json::from_str(&s).unwrap();
        assert_eq!(v["scheme"].as_str(), Some("xyz"), "tms→xyz");
        // Der Tile-Slot trägt {-y} (Server-Flip). Pfad: /api/map/proxy/{id}/tile/{slot}/{z}/{x}/{y}
        let tile = v["tiles"][0].as_str().unwrap();
        let slot: i64 = tile.split('/').nth(6).unwrap().parse().unwrap();
        let upstream = repo::slot_aufloesen(&pool, qid, slot, "template")
            .await
            .unwrap()
            .unwrap();
        assert!(
            upstream.contains("{-y}"),
            "TMS-Flip im Upstream-Template: {upstream}"
        );
    }

    #[tokio::test]
    async fn ssrf_redirect_policy_lehnt_redirect_auf_intern_ab() {
        // 302 → interne Adresse: die geteilte Redirect-Policy (download_client + proxy_client)
        // verweigert das Folgen. Über download_client getestet: die Loopback-Fixture nutzt ein
        // IP-Literal (127.0.0.1), das den pinnenden Resolver umgeht (nur Hostnamen werden
        // aufgelöst/gepinnt) → der initiale Request geht durch; geprüft wird der Redirect-Hop.
        let url = spawn_response(
            StatusCode::FOUND, // 302
            vec![("location", "https://10.0.0.5/x".into())],
            Vec::new(),
        )
        .await;
        let client = crate::karte::download::download_client();
        let res = client.get(&url).send().await;
        assert!(
            res.is_err(),
            "Redirect auf interne Adresse muss abgebrochen werden"
        );
    }
}
