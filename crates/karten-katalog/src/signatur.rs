//! Signiertes Manifest des Offline-Katalogs (LLH-2203, ADR-0121).
//!
//! Der karten-service legt neben dem alten Manifest (`offline-katalog-manifest.json`, nacktes Array
//! für ältere Hubs) eine Hülle ab: das Manifest als Text, der öffentliche Schlüssel und die
//! Ed25519-Signatur über [`KONTEXT`] und die Bytes des Manifests. Ein Objekt, ein Upload: Manifest
//! und Signatur können am CDN nicht auseinanderlaufen.
//!
//! Der Hub vertraut den Schlüsseln aus `manifest-schluessel.pub` (einkompiliert) und denen, die ein
//! Betreiber für einen eigenen karten-service konfiguriert. Ist keiner vertraut, gilt der Übergang:
//! das alte Manifest ungeprüft, wie vor LLH-2203.

use crate::OfflineKatalogEintrag;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use ed25519_dalek::{Signature, Signer as _, SigningKey, VerifyingKey};
use serde::{Deserialize, Serialize};

/// Objektname des alten, unsignierten Manifests im Bucket.
pub const MANIFEST_DATEI: &str = "offline-katalog-manifest.json";

/// Objektname der signierten Hülle im Bucket, neben [`MANIFEST_DATEI`].
pub const HUELLE_DATEI: &str = "offline-katalog-manifest.signiert.json";

/// Formatversion der Hülle. Ein Hub liest nur Hüllen seines Formats.
pub const HUELLE_FORMAT: u32 = 1;

/// Vorsatz vor den Bytes des Manifests, bevor sie signiert werden. Eine Signatur über ein Manifest
/// lässt sich so nicht als Signatur über etwas anderes ausgeben, das derselbe Schlüssel signiert.
pub const KONTEXT: &[u8] = b"lifeline-hub/offline-katalog/v1\n";

/// Inhalt von `manifest-schluessel.pub`: die Schlüssel, denen jeder Hub vertraut.
pub const EINKOMPILIERTE_SCHLUESSEL: &str = include_str!("../manifest-schluessel.pub");

/// Die signierte Hülle, wie sie im Bucket liegt.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct SignierterKatalog {
    pub format: u32,
    /// Das Manifest (JSON-Array der Einträge) als Text, genau die signierten Bytes.
    pub manifest: String,
    /// Öffentlicher Schlüssel des Signierers, Base64url ohne Auffüllung.
    pub schluessel: String,
    /// Ed25519-Signatur über [`KONTEXT`] und `manifest`, Base64url ohne Auffüllung.
    pub signatur: String,
}

/// Warum eine Hülle nicht angenommen wird.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SignaturFehler {
    /// Formatversion, die dieser Stand nicht kennt.
    Format(u32),
    /// Schlüssel oder Signatur nicht lesbar.
    Kodierung(String),
    /// Der Schlüssel der Hülle steht nicht unter den vertrauten.
    UnbekannterSchluessel,
    /// Die Signatur passt nicht zum Manifest.
    Ungueltig,
    /// Signatur gültig, das Manifest aber kein lesbarer Katalog.
    Manifest(String),
}

impl std::fmt::Display for SignaturFehler {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Format(v) => write!(f, "unbekanntes Format {v}"),
            Self::Kodierung(e) => write!(f, "nicht lesbar: {e}"),
            Self::UnbekannterSchluessel => f.write_str("Schlüssel nicht vertraut"),
            Self::Ungueltig => f.write_str("Signatur ungültig"),
            Self::Manifest(e) => write!(f, "Manifest nicht lesbar: {e}"),
        }
    }
}

impl std::error::Error for SignaturFehler {}

fn nachricht(manifest: &[u8]) -> Vec<u8> {
    let mut n = Vec::with_capacity(KONTEXT.len() + manifest.len());
    n.extend_from_slice(KONTEXT);
    n.extend_from_slice(manifest);
    n
}

fn bytes_lesen<const N: usize>(text: &str, was: &str) -> Result<[u8; N], String> {
    let roh = URL_SAFE_NO_PAD
        .decode(text.trim())
        .map_err(|e| format!("{was}: kein Base64url ({e})"))?;
    <[u8; N]>::try_from(roh.as_slice()).map_err(|_| format!("{was}: {} statt {N} Byte", roh.len()))
}

/// Liest einen öffentlichen Schlüssel (Base64url, 32 Byte).
pub fn oeffentlichen_schluessel_lesen(text: &str) -> Result<VerifyingKey, String> {
    let bytes = bytes_lesen::<32>(text, "öffentlicher Schlüssel")?;
    VerifyingKey::from_bytes(&bytes).map_err(|_| "öffentlicher Schlüssel ungültig".to_string())
}

/// Liest eine Liste öffentlicher Schlüssel: getrennt durch Zeilenumbruch oder Komma, Leerzeilen und
/// Zeilen ab `#` zählen nicht.
pub fn schluesselliste_lesen(text: &str) -> Result<Vec<VerifyingKey>, String> {
    text.lines()
        .map(|z| z.split('#').next().unwrap_or(""))
        .flat_map(|z| z.split(','))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(oeffentlichen_schluessel_lesen)
        .collect()
}

/// Die einkompilierten Schlüssel aus `manifest-schluessel.pub`. Eine unlesbare Datei hält schon der
/// Test `einkompilierte_schluessel_sind_lesbar` auf; zur Laufzeit zählt sie als leer.
pub fn einkompilierte_schluessel() -> Vec<VerifyingKey> {
    schluesselliste_lesen(EINKOMPILIERTE_SCHLUESSEL).unwrap_or_default()
}

/// Öffentlicher Schlüssel als Text, wie er in `manifest-schluessel.pub` und in der Hülle steht.
pub fn schluessel_text(schluessel: &VerifyingKey) -> String {
    URL_SAFE_NO_PAD.encode(schluessel.to_bytes())
}

/// Der private Schlüssel des karten-service.
pub struct Signierer(SigningKey);

impl std::fmt::Debug for Signierer {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_tuple("Signierer")
            .field(&schluessel_text(&self.oeffentlich()))
            .finish()
    }
}

impl Signierer {
    /// Aus 32 Byte Zufall (dem Seed des Schlüssels).
    pub fn aus_bytes(geheim: [u8; 32]) -> Self {
        Self(SigningKey::from_bytes(&geheim))
    }

    /// Aus dem Text, den [`Signierer::geheim_text`] liefert (Base64url, 32 Byte).
    pub fn aus_text(text: &str) -> Result<Self, String> {
        Ok(Self::aus_bytes(bytes_lesen::<32>(
            text,
            "privater Schlüssel",
        )?))
    }

    /// Der private Schlüssel als Text, für die Umgebung des karten-service.
    pub fn geheim_text(&self) -> String {
        URL_SAFE_NO_PAD.encode(self.0.to_bytes())
    }

    pub fn oeffentlich(&self) -> VerifyingKey {
        self.0.verifying_key()
    }

    /// Signiert ein Manifest (die JSON-Bytes, die so in die Hülle kommen).
    pub fn signiere(&self, manifest: String) -> SignierterKatalog {
        let signatur: Signature = self.0.sign(&nachricht(manifest.as_bytes()));
        SignierterKatalog {
            format: HUELLE_FORMAT,
            manifest,
            schluessel: schluessel_text(&self.oeffentlich()),
            signatur: URL_SAFE_NO_PAD.encode(signatur.to_bytes()),
        }
    }
}

impl SignierterKatalog {
    /// Prüft Format, Schlüssel und Signatur und liefert die Einträge des Manifests. Angenommen wird
    /// nur ein Schlüssel aus `vertraut`; `verify_strict` lehnt schwache Schlüssel und nicht
    /// kanonische Signaturen ab.
    pub fn pruefe(
        &self,
        vertraut: &[VerifyingKey],
    ) -> Result<Vec<OfflineKatalogEintrag>, SignaturFehler> {
        if self.format != HUELLE_FORMAT {
            return Err(SignaturFehler::Format(self.format));
        }
        let schluessel =
            oeffentlichen_schluessel_lesen(&self.schluessel).map_err(SignaturFehler::Kodierung)?;
        if !vertraut.contains(&schluessel) {
            return Err(SignaturFehler::UnbekannterSchluessel);
        }
        let signatur = Signature::from_bytes(
            &bytes_lesen::<64>(&self.signatur, "Signatur").map_err(SignaturFehler::Kodierung)?,
        );
        schluessel
            .verify_strict(&nachricht(self.manifest.as_bytes()), &signatur)
            .map_err(|_| SignaturFehler::Ungueltig)?;
        serde_json::from_str(&self.manifest).map_err(|e| SignaturFehler::Manifest(e.to_string()))
    }
}

/// Adresse der Hülle zu einer Manifest-Adresse: im letzten Pfadteil wird `.json` zu
/// `.signiert.json` (ohne `.json` wird es angehängt). Anfrageteil und Host bleiben.
/// `None` für eine unlesbare Adresse.
pub fn huellen_url(manifest_url: &str) -> Option<String> {
    let mut u = url::Url::parse(manifest_url).ok()?;
    let pfad = u.path().to_string();
    let neu = match pfad.strip_suffix(".json") {
        Some(stamm) => format!("{stamm}.signiert.json"),
        None => format!("{pfad}.signiert.json"),
    };
    u.set_path(&neu);
    Some(u.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn signierer(n: u8) -> Signierer {
        Signierer::aus_bytes([n; 32])
    }

    fn manifest() -> String {
        serde_json::json!([{
            "name": "Bremen", "url": "https://karten.example/bremen.20261101.shortbread.mbtiles",
            "region": "DE-HB", "groesse": 1, "lizenz": "ODbL", "kachel_schema": "shortbread",
            "quelle": "q", "sha256": "a".repeat(64), "gruppe": "Bundesländer"
        }])
        .to_string()
    }

    #[test]
    fn gueltige_huelle_liefert_die_eintraege() {
        let s = signierer(1);
        let h = s.signiere(manifest());
        let e = h.pruefe(&[s.oeffentlich()]).unwrap();
        assert_eq!(e.len(), 1);
        assert_eq!(e[0].name, "Bremen");
    }

    #[test]
    fn huelle_uebersteht_die_leitung() {
        let s = signierer(1);
        let js = serde_json::to_string(&s.signiere(manifest())).unwrap();
        let h: SignierterKatalog = serde_json::from_str(&js).unwrap();
        assert!(h.pruefe(&[s.oeffentlich()]).is_ok());
    }

    /// Akzeptanzkriterium LLH-2203: eine abweichende Prüfsumme (oder URL) im Manifest bricht die
    /// Signatur.
    #[test]
    fn geaendertes_manifest_wird_verworfen() {
        let s = signierer(1);
        let mut h = s.signiere(manifest());
        h.manifest = h.manifest.replace(&"a".repeat(64), &"b".repeat(64));
        assert_eq!(
            h.pruefe(&[s.oeffentlich()]).err(),
            Some(SignaturFehler::Ungueltig)
        );

        let mut h = s.signiere(manifest());
        h.manifest = h.manifest.replace("karten.example", "boese.example");
        assert_eq!(
            h.pruefe(&[s.oeffentlich()]).err(),
            Some(SignaturFehler::Ungueltig)
        );
    }

    /// Wer den Bucket schreibt, kann mit einem eigenen Schlüssel signieren und ihn in die Hülle
    /// schreiben; vertraut ist er nicht.
    #[test]
    fn fremder_schluessel_wird_verworfen() {
        let echt = signierer(1);
        let fremd = signierer(2);
        let h = fremd.signiere(manifest());
        assert_eq!(
            h.pruefe(&[echt.oeffentlich()]).err(),
            Some(SignaturFehler::UnbekannterSchluessel)
        );
        // Den echten Schlüssel eintragen und die fremde Signatur behalten hilft nicht.
        let mut h = h;
        h.schluessel = schluessel_text(&echt.oeffentlich());
        assert_eq!(
            h.pruefe(&[echt.oeffentlich()]).err(),
            Some(SignaturFehler::Ungueltig)
        );
    }

    #[test]
    fn ohne_vertraute_schluessel_gilt_keine_huelle() {
        let h = signierer(1).signiere(manifest());
        assert_eq!(
            h.pruefe(&[]).err(),
            Some(SignaturFehler::UnbekannterSchluessel)
        );
    }

    #[test]
    fn signatur_ohne_kontext_ist_ungueltig() {
        // Eine Signatur über die nackten Manifest-Bytes (ohne KONTEXT) zählt nicht.
        let s = signierer(1);
        let mut h = s.signiere(manifest());
        let nackt: Signature = s.0.sign(h.manifest.as_bytes());
        h.signatur = URL_SAFE_NO_PAD.encode(nackt.to_bytes());
        assert_eq!(
            h.pruefe(&[s.oeffentlich()]).err(),
            Some(SignaturFehler::Ungueltig)
        );
    }

    #[test]
    fn kaputte_kodierung_und_fremdes_format() {
        let s = signierer(1);
        let mut h = s.signiere(manifest());
        h.signatur = "kein-base64!".into();
        assert!(matches!(
            h.pruefe(&[s.oeffentlich()]),
            Err(SignaturFehler::Kodierung(_))
        ));
        let mut h = s.signiere(manifest());
        h.format = 2;
        assert_eq!(
            h.pruefe(&[s.oeffentlich()]).err(),
            Some(SignaturFehler::Format(2))
        );
    }

    #[test]
    fn signiertes_nicht_manifest_wird_verworfen() {
        let s = signierer(1);
        let h = s.signiere("{\"kein\":\"array\"}".into());
        assert!(matches!(
            h.pruefe(&[s.oeffentlich()]),
            Err(SignaturFehler::Manifest(_))
        ));
    }

    #[test]
    fn schluessel_round_trip_und_liste() {
        let s = signierer(7);
        let wieder = Signierer::aus_text(&s.geheim_text()).unwrap();
        assert_eq!(wieder.oeffentlich(), s.oeffentlich());

        let a = schluessel_text(&signierer(1).oeffentlich());
        let b = schluessel_text(&signierer(2).oeffentlich());
        let text = format!("# Kommentar\n\n{a}  # alter Schlüssel\n {b} \n");
        assert_eq!(schluesselliste_lesen(&text).unwrap().len(), 2);
        assert_eq!(schluesselliste_lesen(&format!("{a},{b}")).unwrap().len(), 2);
        assert!(schluesselliste_lesen("").unwrap().is_empty());
        assert!(schluesselliste_lesen("zu-kurz").is_err());
        assert!(Signierer::aus_text("zu-kurz").is_err());
    }

    /// `manifest-schluessel.pub` muss immer lesbar sein: ein Tippfehler darin hieße zur Laufzeit
    /// „kein Schlüssel“ und damit Übergang statt Pflicht.
    #[test]
    fn einkompilierte_schluessel_sind_lesbar() {
        schluesselliste_lesen(EINKOMPILIERTE_SCHLUESSEL)
            .expect("crates/karten-katalog/manifest-schluessel.pub ist lesbar");
    }

    #[test]
    fn debug_zeigt_nur_den_oeffentlichen_schluessel() {
        let s = signierer(3);
        let d = format!("{s:?}");
        assert!(!d.contains(&s.geheim_text()), "{d}");
        assert!(d.contains(&schluessel_text(&s.oeffentlich())), "{d}");
    }

    #[test]
    fn huellen_url_aus_manifest_url() {
        assert_eq!(
            huellen_url("https://karten.rubeen.dev/offline-katalog-manifest.json").as_deref(),
            Some("https://karten.rubeen.dev/offline-katalog-manifest.signiert.json")
        );
        assert_eq!(
            huellen_url("https://cdn.example/maps/katalog?v=2").as_deref(),
            Some("https://cdn.example/maps/katalog.signiert.json?v=2")
        );
        assert_eq!(huellen_url("kein url"), None);
        assert_eq!(
            huellen_url(&format!("https://karten.example/{MANIFEST_DATEI}")).as_deref(),
            Some(format!("https://karten.example/{HUELLE_DATEI}").as_str())
        );
    }
}
