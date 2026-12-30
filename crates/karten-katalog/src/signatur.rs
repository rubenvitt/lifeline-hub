//! Signiertes Manifest des Offline-Katalogs (LLH-2203, LLH-2655, ADR-0194).
//!
//! Der karten-service legt neben dem alten Manifest (`offline-katalog-manifest.json`, nacktes Array
//! für ältere Hubs) eine Hülle ab: das Manifest als Text, der öffentliche Schlüssel und die
//! Ed25519-Signatur über [`KONTEXT`] und die Bytes des Manifests. Ein Objekt, ein Upload: Manifest
//! und Signatur können am CDN nicht auseinanderlaufen.
//!
//! Der Hub vertraut den Schlüsseln aus `manifest-schluessel.pub` (einkompiliert) und denen, die ein
//! Betreiber für einen eigenen karten-service konfiguriert. Ist keiner vertraut, gilt der Übergang:
//! das alte Manifest ungeprüft, wie vor LLH-2203.
//!
//! Seit LLH-2655 (ADR-0194) gibt es die Hülle `format` 2 ([`HUELLE_HYBRID_DATEI`]): Ed25519 und
//! ML-DSA-65 über dieselbe Nachricht (ADR-0191), gültig nur, wenn beide gelten. Ein vertrauter
//! Schlüssel ist dann ein Paar (`h1.<ed25519>.<ml-dsa-65>`); vertraut ein Hub einem Paar, nimmt er
//! keine Hülle `format` 1 mehr an. Der karten-service legt beide ab, solange Hubs vor LLH-2655
//! laufen.

use crate::OfflineKatalogEintrag;
use aws_lc_rs::signature::{
    KeyPair as _, PqdsaKeyPair, UnparsedPublicKey, ML_DSA_65, ML_DSA_65_SIGNING,
};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use ed25519_dalek::{Signature, Signer as _, SigningKey, VerifyingKey};
use serde::{Deserialize, Serialize};

/// Objektname des alten, unsignierten Manifests im Bucket.
pub const MANIFEST_DATEI: &str = "offline-katalog-manifest.json";

/// Objektname der signierten Hülle im Bucket, neben [`MANIFEST_DATEI`].
pub const HUELLE_DATEI: &str = "offline-katalog-manifest.signiert.json";

/// Objektname der hybriden Hülle (`format` 2, LLH-2655), neben [`HUELLE_DATEI`].
pub const HUELLE_HYBRID_DATEI: &str = "offline-katalog-manifest.hybrid.json";

/// Formatversion der Hülle mit Ed25519 allein. Ein Hub vor LLH-2655 liest nur diese.
pub const HUELLE_FORMAT: u32 = 1;

/// Formatversion der hybriden Hülle (Ed25519 und ML-DSA-65).
pub const HUELLE_FORMAT_HYBRID: u32 = 2;

/// Präfix der hybriden Nachricht, wie bei allen hybriden Signaturen (ADR-0191).
pub const HYBRID_PRAEFIX: &[u8] = b"lifeline-hub/hybrid/v1\n";

/// `typ` der hybriden Nachricht: [`HYBRID_PRAEFIX`] ‖ `typ` ‖ `\n` ‖ Manifest.
pub const HYBRID_TYP: &str = "lifeline-offline-katalog";

/// Vorsatz eines hybriden Schlüsselpaars in `manifest-schluessel.pub`: `h1.<ed25519>.<ml-dsa-65>`.
pub const HYBRID_VORSATZ: &str = "h1.";

const ED25519_SIG: usize = 64;
const MLDSA65_SIG: usize = 3309;
const MLDSA65_OEFFENTLICH: usize = 1952;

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
    /// Öffentlicher Ed25519-Schlüssel des Signierers, Base64url ohne Auffüllung.
    pub schluessel: String,
    /// Nur `format` 2: öffentlicher ML-DSA-65-Schlüssel des Signierers, Base64url.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub schluessel_pq: Option<String>,
    /// `format` 1: Ed25519-Signatur über [`KONTEXT`] und `manifest`. `format` 2: Ed25519 (64 Byte)
    /// ‖ ML-DSA-65 (3309 Byte) über die hybride Nachricht ([`HYBRID_TYP`]). Base64url.
    pub signatur: String,
}

/// Ein Schlüssel, dem der Hub vertraut: Ed25519 allein oder ein hybrides Paar.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Vertraut {
    Ed25519(VerifyingKey),
    /// Ed25519 und der öffentliche ML-DSA-65-Schlüssel (1952 Byte).
    Hybrid(VerifyingKey, Vec<u8>),
}

impl Vertraut {
    fn ed(&self) -> &VerifyingKey {
        match self {
            Vertraut::Ed25519(k) | Vertraut::Hybrid(k, _) => k,
        }
    }

    /// Wie in `manifest-schluessel.pub`: der Ed25519-Schlüssel oder `h1.<ed25519>.<ml-dsa-65>`.
    pub fn text(&self) -> String {
        match self {
            Vertraut::Ed25519(k) => schluessel_text(k),
            Vertraut::Hybrid(k, pq) => {
                format!(
                    "{HYBRID_VORSATZ}{}.{}",
                    schluessel_text(k),
                    URL_SAFE_NO_PAD.encode(pq)
                )
            }
        }
    }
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
    /// Hülle `format` 1, obwohl der Hub einem hybriden Schlüssel vertraut (kein Rückfall).
    HybridVerlangt,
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
            Self::HybridVerlangt => f.write_str("nur Ed25519, der Hub verlangt hybrid"),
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

fn hybrid_nachricht(manifest: &[u8]) -> Vec<u8> {
    let mut n = Vec::with_capacity(HYBRID_PRAEFIX.len() + HYBRID_TYP.len() + 1 + manifest.len());
    n.extend_from_slice(HYBRID_PRAEFIX);
    n.extend_from_slice(HYBRID_TYP.as_bytes());
    n.push(b'\n');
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

/// Liest einen vertrauten Schlüssel: Ed25519 (Base64url, 32 Byte) oder ein hybrides Paar
/// `h1.<ed25519>.<ml-dsa-65>`.
pub fn vertraut_lesen(text: &str) -> Result<Vertraut, String> {
    let text = text.trim();
    let Some(paar) = text.strip_prefix(HYBRID_VORSATZ) else {
        return oeffentlichen_schluessel_lesen(text).map(Vertraut::Ed25519);
    };
    let (ed, pq) = paar
        .split_once('.')
        .ok_or_else(|| "hybrider Schlüssel: h1.<ed25519>.<ml-dsa-65> erwartet".to_string())?;
    let pq = bytes_lesen::<MLDSA65_OEFFENTLICH>(pq, "öffentlicher ML-DSA-65-Schlüssel")?;
    Ok(Vertraut::Hybrid(
        oeffentlichen_schluessel_lesen(ed)?,
        pq.to_vec(),
    ))
}

/// Liest eine Liste vertrauter Schlüssel: getrennt durch Zeilenumbruch oder Komma, Leerzeilen und
/// Zeilen ab `#` zählen nicht.
pub fn schluesselliste_lesen(text: &str) -> Result<Vec<Vertraut>, String> {
    text.lines()
        .map(|z| z.split('#').next().unwrap_or(""))
        .flat_map(|z| z.split(','))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(vertraut_lesen)
        .collect()
}

/// Ob unter `vertraut` ein hybrides Paar ist: dann gilt nur die Hülle `format` 2.
pub fn verlangt_hybrid(vertraut: &[Vertraut]) -> bool {
    vertraut.iter().any(|v| matches!(v, Vertraut::Hybrid(..)))
}

/// Die einkompilierten Schlüssel aus `manifest-schluessel.pub`. Eine unlesbare Datei hält schon der
/// Test `einkompilierte_schluessel_sind_lesbar` auf; zur Laufzeit zählt sie als leer.
pub fn einkompilierte_schluessel() -> Vec<Vertraut> {
    schluesselliste_lesen(EINKOMPILIERTE_SCHLUESSEL).unwrap_or_default()
}

/// Öffentlicher Schlüssel als Text, wie er in `manifest-schluessel.pub` und in der Hülle steht.
pub fn schluessel_text(schluessel: &VerifyingKey) -> String {
    URL_SAFE_NO_PAD.encode(schluessel.to_bytes())
}

/// Der private Schlüssel des karten-service: Ed25519, mit [`Signierer::mit_pq`] dazu ML-DSA-65.
pub struct Signierer(SigningKey, Option<([u8; 32], PqdsaKeyPair)>);

impl std::fmt::Debug for Signierer {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_tuple("Signierer")
            .field(&self.vertraut().text())
            .finish()
    }
}

impl Signierer {
    /// Aus 32 Byte Zufall (dem Seed des Schlüssels).
    pub fn aus_bytes(geheim: [u8; 32]) -> Self {
        Self(SigningKey::from_bytes(&geheim), None)
    }

    /// Dazu ein ML-DSA-65-Schlüssel aus seinem 32-Byte-Seed (FIPS 204, ξ): dann signiert der
    /// Signierer auch die hybride Hülle ([`Signierer::signiere_hybrid`]).
    pub fn mit_pq(mut self, seed: [u8; 32]) -> Self {
        let paar = PqdsaKeyPair::from_seed(&ML_DSA_65_SIGNING, &seed)
            .expect("ML-DSA-65 aus einem 32-Byte-Seed");
        self.1 = Some((seed, paar));
        self
    }

    /// Den ML-DSA-Seed aus dem Text, den [`Signierer::geheim_text_pq`] liefert.
    pub fn mit_pq_text(self, text: &str) -> Result<Self, String> {
        Ok(self.mit_pq(bytes_lesen::<32>(text, "privater ML-DSA-65-Schlüssel")?))
    }

    /// Der ML-DSA-Seed als Text, für `KS_MANIFEST_SCHLUESSEL_PQ`; `None` ohne ML-DSA.
    pub fn geheim_text_pq(&self) -> Option<String> {
        self.1
            .as_ref()
            .map(|(seed, _)| URL_SAFE_NO_PAD.encode(seed))
    }

    /// Der Schlüssel, wie ihn ein Hub vertraut: hybrid, sobald ML-DSA dazugehört.
    pub fn vertraut(&self) -> Vertraut {
        match &self.1 {
            Some((_, paar)) => {
                Vertraut::Hybrid(self.oeffentlich(), paar.public_key().as_ref().to_vec())
            }
            None => Vertraut::Ed25519(self.oeffentlich()),
        }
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
            schluessel_pq: None,
            signatur: URL_SAFE_NO_PAD.encode(signatur.to_bytes()),
        }
    }

    /// Signiert ein Manifest hybrid (Hülle `format` 2); `None` ohne ML-DSA-Schlüssel.
    pub fn signiere_hybrid(&self, manifest: String) -> Option<SignierterKatalog> {
        let (_, paar) = self.1.as_ref()?;
        let n = hybrid_nachricht(manifest.as_bytes());
        let mut sig = self.0.sign(&n).to_bytes().to_vec();
        let mut pq = vec![0u8; MLDSA65_SIG];
        let laenge = paar.sign(&n, &mut pq).expect("ML-DSA-65 signiert");
        sig.extend_from_slice(&pq[..laenge]);
        Some(SignierterKatalog {
            format: HUELLE_FORMAT_HYBRID,
            manifest,
            schluessel: schluessel_text(&self.oeffentlich()),
            schluessel_pq: Some(URL_SAFE_NO_PAD.encode(paar.public_key().as_ref())),
            signatur: URL_SAFE_NO_PAD.encode(sig),
        })
    }
}

impl SignierterKatalog {
    /// Prüft Format, Schlüssel und Signatur und liefert die Einträge des Manifests. Angenommen wird
    /// nur ein Schlüssel aus `vertraut`; `verify_strict` lehnt schwache Schlüssel und nicht
    /// kanonische Signaturen ab. Eine Hülle `format` 1 gilt nur, solange unter `vertraut` kein
    /// hybrides Paar ist; eine Hülle `format` 2 nur mit einem vertrauten Paar, dessen beide Teile
    /// gelten.
    pub fn pruefe(
        &self,
        vertraut: &[Vertraut],
    ) -> Result<Vec<OfflineKatalogEintrag>, SignaturFehler> {
        let schluessel =
            oeffentlichen_schluessel_lesen(&self.schluessel).map_err(SignaturFehler::Kodierung)?;
        match self.format {
            HUELLE_FORMAT => self.pruefe_ed25519(&schluessel, vertraut)?,
            HUELLE_FORMAT_HYBRID => self.pruefe_hybrid(&schluessel, vertraut)?,
            anders => return Err(SignaturFehler::Format(anders)),
        }
        serde_json::from_str(&self.manifest).map_err(|e| SignaturFehler::Manifest(e.to_string()))
    }

    fn pruefe_ed25519(
        &self,
        schluessel: &VerifyingKey,
        vertraut: &[Vertraut],
    ) -> Result<(), SignaturFehler> {
        if verlangt_hybrid(vertraut) {
            return Err(SignaturFehler::HybridVerlangt);
        }
        if !vertraut.iter().any(|v| v.ed() == schluessel) {
            return Err(SignaturFehler::UnbekannterSchluessel);
        }
        let signatur = Signature::from_bytes(
            &bytes_lesen::<64>(&self.signatur, "Signatur").map_err(SignaturFehler::Kodierung)?,
        );
        schluessel
            .verify_strict(&nachricht(self.manifest.as_bytes()), &signatur)
            .map_err(|_| SignaturFehler::Ungueltig)
    }

    fn pruefe_hybrid(
        &self,
        schluessel: &VerifyingKey,
        vertraut: &[Vertraut],
    ) -> Result<(), SignaturFehler> {
        let pq = bytes_lesen::<MLDSA65_OEFFENTLICH>(
            self.schluessel_pq.as_deref().unwrap_or_default(),
            "öffentlicher ML-DSA-65-Schlüssel",
        )
        .map_err(SignaturFehler::Kodierung)?;
        let gesucht = Vertraut::Hybrid(*schluessel, pq.to_vec());
        if !vertraut.contains(&gesucht) {
            return Err(SignaturFehler::UnbekannterSchluessel);
        }
        let sig = bytes_lesen::<{ ED25519_SIG + MLDSA65_SIG }>(&self.signatur, "Signatur")
            .map_err(SignaturFehler::Kodierung)?;
        let n = hybrid_nachricht(self.manifest.as_bytes());
        let ed = Signature::from_bytes(sig[..ED25519_SIG].try_into().expect("64 Byte"));
        let ed_gilt = schluessel.verify_strict(&n, &ed).is_ok();
        let pq_gilt = UnparsedPublicKey::new(&ML_DSA_65, &pq[..])
            .verify(&n, &sig[ED25519_SIG..])
            .is_ok();
        if ed_gilt && pq_gilt {
            Ok(())
        } else {
            Err(SignaturFehler::Ungueltig)
        }
    }
}

/// Adresse der Hülle zu einer Manifest-Adresse: im letzten Pfadteil wird `.json` zu
/// `.signiert.json` (ohne `.json` wird es angehängt). Anfrageteil und Host bleiben.
/// `None` für eine unlesbare Adresse.
pub fn huellen_url(manifest_url: &str) -> Option<String> {
    url_mit_endung(manifest_url, ".signiert.json")
}

fn url_mit_endung(manifest_url: &str, endung: &str) -> Option<String> {
    let mut u = url::Url::parse(manifest_url).ok()?;
    let pfad = u.path().to_string();
    let neu = match pfad.strip_suffix(".json") {
        Some(stamm) => format!("{stamm}{endung}"),
        None => format!("{pfad}{endung}"),
    };
    u.set_path(&neu);
    Some(u.into())
}

/// Adresse der hybriden Hülle (`format` 2) zu einer Manifest-Adresse: wie [`huellen_url`], mit
/// `.hybrid.json`.
pub fn hybrid_huellen_url(manifest_url: &str) -> Option<String> {
    url_mit_endung(manifest_url, ".hybrid.json")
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
        let e = h.pruefe(&[s.vertraut()]).unwrap();
        assert_eq!(e.len(), 1);
        assert_eq!(e[0].name, "Bremen");
    }

    #[test]
    fn huelle_uebersteht_die_leitung() {
        let s = signierer(1);
        let js = serde_json::to_string(&s.signiere(manifest())).unwrap();
        let h: SignierterKatalog = serde_json::from_str(&js).unwrap();
        assert!(h.pruefe(&[s.vertraut()]).is_ok());
    }

    /// Akzeptanzkriterium LLH-2203: eine abweichende Prüfsumme (oder URL) im Manifest bricht die
    /// Signatur.
    #[test]
    fn geaendertes_manifest_wird_verworfen() {
        let s = signierer(1);
        let mut h = s.signiere(manifest());
        h.manifest = h.manifest.replace(&"a".repeat(64), &"b".repeat(64));
        assert_eq!(
            h.pruefe(&[s.vertraut()]).err(),
            Some(SignaturFehler::Ungueltig)
        );

        let mut h = s.signiere(manifest());
        h.manifest = h.manifest.replace("karten.example", "boese.example");
        assert_eq!(
            h.pruefe(&[s.vertraut()]).err(),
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
            h.pruefe(&[echt.vertraut()]).err(),
            Some(SignaturFehler::UnbekannterSchluessel)
        );
        // Den echten Schlüssel eintragen und die fremde Signatur behalten hilft nicht.
        let mut h = h;
        h.schluessel = schluessel_text(&echt.oeffentlich());
        assert_eq!(
            h.pruefe(&[echt.vertraut()]).err(),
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
            h.pruefe(&[s.vertraut()]).err(),
            Some(SignaturFehler::Ungueltig)
        );
    }

    #[test]
    fn kaputte_kodierung_und_fremdes_format() {
        let s = signierer(1);
        let mut h = s.signiere(manifest());
        h.signatur = "kein-base64!".into();
        assert!(matches!(
            h.pruefe(&[s.vertraut()]),
            Err(SignaturFehler::Kodierung(_))
        ));
        let mut h = s.signiere(manifest());
        h.format = 3;
        assert_eq!(
            h.pruefe(&[s.vertraut()]).err(),
            Some(SignaturFehler::Format(3))
        );
    }

    #[test]
    fn signiertes_nicht_manifest_wird_verworfen() {
        let s = signierer(1);
        let h = s.signiere("{\"kein\":\"array\"}".into());
        assert!(matches!(
            h.pruefe(&[s.vertraut()]),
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

    fn hybrid(n: u8) -> Signierer {
        Signierer::aus_bytes([n; 32]).mit_pq([n ^ 0x5A; 32])
    }

    /// LLH-2655: die hybride Hülle gilt mit dem vertrauten Paar.
    #[test]
    fn hybride_huelle_gilt_mit_dem_vertrauten_paar() {
        let s = hybrid(1);
        let js = serde_json::to_string(&s.signiere_hybrid(manifest()).unwrap()).unwrap();
        let h: SignierterKatalog = serde_json::from_str(&js).unwrap();
        assert_eq!(h.format, HUELLE_FORMAT_HYBRID);
        assert_eq!(h.pruefe(&[s.vertraut()]).unwrap().len(), 1);
        // Ohne ML-DSA gibt es keine hybride Hülle.
        assert!(signierer(1).signiere_hybrid(manifest()).is_none());
        // Der Text des Paars übersteht `manifest-schluessel.pub`.
        let liste = schluesselliste_lesen(&format!("# x\n{}\n", s.vertraut().text())).unwrap();
        assert_eq!(liste, vec![s.vertraut()]);
        assert!(verlangt_hybrid(&liste));
    }

    /// Akzeptanzkriterium LLH-2655: vertraut der Hub einem Paar, gilt keine Hülle `format` 1 mehr,
    /// auch keine gültige mit demselben Ed25519-Schlüssel.
    #[test]
    fn mit_vertrautem_paar_gilt_format_1_nicht() {
        let s = hybrid(1);
        let alt = s.signiere(manifest());
        assert!(alt.pruefe(&[signierer(1).vertraut()]).is_ok());
        assert_eq!(
            alt.pruefe(&[s.vertraut()]).err(),
            Some(SignaturFehler::HybridVerlangt)
        );
        assert_eq!(
            alt.pruefe(&[signierer(1).vertraut(), s.vertraut()]).err(),
            Some(SignaturFehler::HybridVerlangt)
        );
    }

    /// Beide Teile zählen: ein fremder ML-DSA-Teil, ein fremder ML-DSA-Schlüssel oder ein
    /// fehlender Teil scheitern. Nur Ed25519 vertraut nimmt keine hybride Hülle.
    #[test]
    fn hybrid_verlangt_beide_teile_und_das_paar() {
        let s = hybrid(1);
        let echt = s.signiere_hybrid(manifest()).unwrap();
        let fremd = hybrid(2).signiere_hybrid(manifest()).unwrap();
        let sig = |h: &SignierterKatalog| URL_SAFE_NO_PAD.decode(&h.signatur).unwrap();

        let mut h = echt.clone();
        let mut misch = sig(&echt)[..ED25519_SIG].to_vec();
        misch.extend_from_slice(&sig(&fremd)[ED25519_SIG..]);
        h.signatur = URL_SAFE_NO_PAD.encode(&misch);
        assert_eq!(
            h.pruefe(&[s.vertraut()]).err(),
            Some(SignaturFehler::Ungueltig)
        );

        let mut h = echt.clone();
        h.schluessel_pq = fremd.schluessel_pq.clone();
        assert_eq!(
            h.pruefe(&[s.vertraut()]).err(),
            Some(SignaturFehler::UnbekannterSchluessel)
        );

        let mut h = echt.clone();
        h.signatur = URL_SAFE_NO_PAD.encode(&sig(&echt)[..ED25519_SIG]);
        assert!(matches!(
            h.pruefe(&[s.vertraut()]),
            Err(SignaturFehler::Kodierung(_))
        ));

        let mut h = echt.clone();
        h.manifest = h.manifest.replace("karten.example", "boese.example");
        assert_eq!(
            h.pruefe(&[s.vertraut()]).err(),
            Some(SignaturFehler::Ungueltig)
        );

        assert_eq!(
            echt.pruefe(&[signierer(1).vertraut()]).err(),
            Some(SignaturFehler::UnbekannterSchluessel)
        );
    }

    #[test]
    fn hybrider_schluessel_round_trip() {
        let s = hybrid(4);
        let wieder = Signierer::aus_text(&s.geheim_text())
            .unwrap()
            .mit_pq_text(&s.geheim_text_pq().unwrap())
            .unwrap();
        assert_eq!(wieder.vertraut(), s.vertraut());
        assert_eq!(vertraut_lesen(&s.vertraut().text()).unwrap(), s.vertraut());
        assert!(vertraut_lesen("h1.zu-kurz").is_err());
        let d = format!("{s:?}");
        assert!(!d.contains(&s.geheim_text_pq().unwrap()), "{d}");
    }

    #[test]
    fn huellen_url_aus_manifest_url() {
        assert_eq!(
            hybrid_huellen_url("https://karten.rubeen.dev/offline-katalog-manifest.json")
                .as_deref(),
            Some("https://karten.rubeen.dev/offline-katalog-manifest.hybrid.json")
        );
        assert_eq!(
            hybrid_huellen_url(&format!("https://karten.example/{MANIFEST_DATEI}")).as_deref(),
            Some(format!("https://karten.example/{HUELLE_HYBRID_DATEI}").as_str())
        );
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
