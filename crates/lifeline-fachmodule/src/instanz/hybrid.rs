//! ML-DSA-65-Teil der hybriden Instanzsignatur (LLH-2653, ADR-0191): Ed25519 **und** ML-DSA-65
//! über dieselbe Nachricht, gültig nur, wenn beide gelten. Der Ed25519-Teil bleibt in
//! [`super::identitaet`]; hier stehen Schlüssel, Signatur und Prüfung von ML-DSA-65 und das
//! gemeinsame Format.
//!
//! ML-DSA kommt nur aus `aws_lc_rs::signature` (dem Crypto-Provider von rustls). Ohne das Feature
//! `unstable` gibt es dort keinen `ctx` (FIPS 204, 5.2); die Domänentrennung trägt darum ein
//! Präfix vor der Nachricht: [`PRAEFIX`] ‖ `typ` ‖ `\n`. Beide Teilsignaturen laufen über
//! dieselben Bytes (Muster draft-ietf-lamps-pq-composite-sigs), damit keine aus dem Paar gelöst
//! und anderswo vorgelegt werden kann.

use aws_lc_rs::signature::{
    KeyPair, PqdsaKeyPair, UnparsedPublicKey, ML_DSA_65, ML_DSA_65_SIGNING,
};

/// `alg` eines JWS mit Hybrid-Signatur (eigener Name, nicht bei IANA).
pub const ALG_HYBRID: &str = "EdDSA+ML-DSA-65";
/// `alg` eines JWS mit Ed25519 allein (Gegenüber vor LLH-2653, Zugänge mit Ed25519-Schlüssel bis 1.0.0).
pub const ALG_EDDSA: &str = "EdDSA";
/// Name des ML-DSA-Teils, als `alg` eines ML-DSA-JWK (`kty` `AKP`, LLH-2654).
pub const ALG_MLDSA65: &str = "ML-DSA-65";
/// Präfix der signierten Nachricht; trennt die Hybrid-Signatur von jeder anderen Verwendung der
/// Schlüssel.
pub const PRAEFIX: &[u8] = b"lifeline-hub/hybrid/v1\n";
/// Länge einer Ed25519-Signatur.
pub const ED25519_SIG: usize = 64;
/// Länge einer ML-DSA-65-Signatur (FIPS 204, Tabelle 2).
pub const MLDSA65_SIG: usize = 3309;
/// Länge eines öffentlichen ML-DSA-65-Schlüssels.
pub const MLDSA65_OEFFENTLICH: usize = 1952;
/// Länge eines öffentlichen ML-DSA-65-Schlüssels in Base64url ohne Auffüllung.
pub const MLDSA65_OEFFENTLICH_B64: usize = MLDSA65_OEFFENTLICH.div_ceil(3) * 4 - 1;
/// Länge des Seeds, aus dem der ML-DSA-65-Schlüssel entsteht (ξ, FIPS 204, Algorithmus 1).
pub const SEED: usize = 32;

/// Die Bytes, über die beide Teilsignaturen laufen.
pub fn nachricht(typ: &str, eingabe: &[u8]) -> Vec<u8> {
    let mut m = Vec::with_capacity(PRAEFIX.len() + typ.len() + 1 + eingabe.len());
    m.extend_from_slice(PRAEFIX);
    m.extend_from_slice(typ.as_bytes());
    m.push(b'\n');
    m.extend_from_slice(eingabe);
    m
}

/// Ein ML-DSA-65-Schlüsselpaar, gespeichert als Seed. Wie [`super::identitaet::Identitaet`]
/// ohne `Serialize`, `Debug` zeigt nichts Geheimes.
pub struct MlDsa {
    seed: [u8; SEED],
    paar: PqdsaKeyPair,
}

impl Clone for MlDsa {
    fn clone(&self) -> Self {
        MlDsa::from_seed(self.seed)
    }
}

impl std::fmt::Debug for MlDsa {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("MlDsa").finish_non_exhaustive()
    }
}

impl MlDsa {
    /// Neues Paar aus dem Zufall des Betriebssystems.
    pub fn create() -> Self {
        let mut seed = [0u8; SEED];
        getrandom::fill(&mut seed).expect("Zufallsquelle des Systems");
        MlDsa::from_seed(seed)
    }

    /// Paar aus einem gespeicherten Seed; deterministisch.
    pub fn from_seed(seed: [u8; SEED]) -> Self {
        let paar = PqdsaKeyPair::from_seed(&ML_DSA_65_SIGNING, &seed)
            .expect("ML-DSA-65 aus einem 32-Byte-Seed");
        MlDsa { seed, paar }
    }

    /// Der Seed, so steht er in der DB.
    pub fn seed(&self) -> &[u8; SEED] {
        &self.seed
    }

    /// Der öffentliche Schlüssel ([`MLDSA65_OEFFENTLICH`] Byte).
    pub fn oeffentlich(&self) -> Vec<u8> {
        self.paar.public_key().as_ref().to_vec()
    }

    /// ML-DSA-65-Signatur über `nachricht` (schon mit Präfix, [`nachricht`]).
    pub fn sign(&self, nachricht: &[u8]) -> Vec<u8> {
        let mut sig = vec![0u8; MLDSA65_SIG];
        let n = self
            .paar
            .sign(nachricht, &mut sig)
            .expect("ML-DSA-65 signiert");
        sig.truncate(n);
        sig
    }
}

/// Prüft eine ML-DSA-65-Signatur gegen einen öffentlichen Schlüssel (Rohbytes).
pub fn verify(oeffentlich: &[u8], nachricht: &[u8], sig: &[u8]) -> bool {
    oeffentlich.len() == MLDSA65_OEFFENTLICH
        && sig.len() == MLDSA65_SIG
        && UnparsedPublicKey::new(&ML_DSA_65, oeffentlich)
            .verify(nachricht, sig)
            .is_ok()
}

/// Ob `text` (Base64url) ein öffentlicher ML-DSA-65-Schlüssel der richtigen Länge ist.
pub fn parse_oeffentlich(text: &str) -> Option<Vec<u8>> {
    super::basis32::parse_b64(text).filter(|b| b.len() == MLDSA65_OEFFENTLICH)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signatur_rund_und_deterministischer_schluessel() {
        let a = MlDsa::from_seed([7; SEED]);
        let b = MlDsa::from_seed([7; SEED]);
        assert_eq!(a.oeffentlich(), b.oeffentlich());
        assert_eq!(a.oeffentlich().len(), MLDSA65_OEFFENTLICH);
        let m = nachricht("lifeline-instanz+jwt", b"kopf.claims");
        let sig = a.sign(&m);
        assert_eq!(sig.len(), MLDSA65_SIG);
        assert!(verify(&a.oeffentlich(), &m, &sig));
    }

    #[test]
    fn anderer_typ_anderer_schluessel_oder_andere_bytes_scheitern() {
        let a = MlDsa::from_seed([7; SEED]);
        let sig = a.sign(&nachricht("lifeline-instanz+jwt", b"x"));
        assert!(!verify(
            &a.oeffentlich(),
            &nachricht("lifeline-instanz-antwort+jwt", b"x"),
            &sig
        ));
        assert!(!verify(
            &a.oeffentlich(),
            &nachricht("lifeline-instanz+jwt", b"y"),
            &sig
        ));
        let fremd = MlDsa::from_seed([8; SEED]);
        assert!(!verify(
            &fremd.oeffentlich(),
            &nachricht("lifeline-instanz+jwt", b"x"),
            &sig
        ));
        assert!(!verify(&a.oeffentlich(), b"x", &sig[..100]));
    }
}
