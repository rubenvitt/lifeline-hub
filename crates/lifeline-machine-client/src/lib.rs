//! Referenz-Client für den Maschinenzugang der öffentlichen API von Lifeline Hub (ADR-0193,
//! Doku `docs/api/maschinenzugang.md`).
//!
//! Ablauf:
//! 1. Ein Admin legt unter „Anbindungen“ einen Zugang an und gibt den Einmal-Code weiter.
//! 2. [`prepare_redeem`] erzeugt aus dem Code und einem neuen [`MachineKey`] (Ed25519 und
//!    ML-DSA-65, LLH-2654) die Anfrage an `POST /api/v1/access/redeem`. Der Code selbst geht nie
//!    über die Leitung.
//! 3. [`finish_redeem`] prüft die Antwort und liefert die [`Credentials`] (Schlüsseldatei).
//! 4. Jede Anfrage trägt `Authorization: Machine <jws>` aus [`Credentials::sign_request`].
//! 5. Eine Webhook-Zustellung prüft [`Credentials::verify_webhook`] (LLH-1656).
//!
//! Signiert wird hybrid (`alg` `EdDSA+ML-DSA-65`, ADR-0193): Ed25519 und ML-DSA-65 über
//! `"lifeline-hub/hybrid/v1\n" ‖ typ ‖ "\n" ‖ Kopf.Claims`, das dritte Segment ist
//! Ed25519-Signatur (64 Byte) ‖ ML-DSA-65-Signatur (3309 Byte). Eine Schlüsseldatei von vor
//! LLH-2654 (ohne ML-DSA-Teil) signiert weiter `EdDSA`, bis 1.0.0.
//!
//! Absichtlich unabhängig vom Server implementiert (ML-DSA über RustCrypto, der Server nimmt
//! aws-lc-rs): Die Testvektoren (`docs/api/machine-auth-testvektoren.json`) beweisen, dass eine
//! zweite Implementierung nach der Doku auf dasselbe JWS kommt.

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use ed25519_dalek::{Signature, Signer as _, SigningKey, VerifyingKey};
use hkdf::Hkdf;
use hmac::{Hmac, KeyInit, Mac};
use ml_dsa::{EncodedVerifyingKey, MlDsa65, Seed};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// `typ` einer Anfrage.
pub const TYP_REQUEST: &str = "lifeline-machine+jwt";
/// `typ` einer Antwort der Instanz.
pub const TYP_RESPONSE: &str = "lifeline-machine-response+jwt";
/// Schema im Kopf `Authorization`.
pub const SCHEME: &str = "Machine";
/// Kopf, der die Antwortsignatur trägt; ebenso die Signatur einer Webhook-Zustellung.
pub const RESPONSE_HEADER: &str = "Lifeline-Signature";
/// `typ` der Signatur einer Webhook-Zustellung (LLH-1656).
pub const TYP_EVENT: &str = "lifeline-event+jwt";
/// Höchste Lebensdauer der Signatur einer Webhook-Zustellung in Sekunden.
pub const EVENT_LIFETIME_S: i64 = 300;

/// `alg` eines hybrid signierten Tokens.
pub const ALG_HYBRID: &str = "EdDSA+ML-DSA-65";
/// `alg` eines Tokens mit Ed25519 allein (Schlüsseldateien von vor LLH-2654, bis 1.0.0).
pub const ALG_EDDSA: &str = "EdDSA";
/// `alg` des ML-DSA-JWK (`kty` `AKP`).
pub const ALG_MLDSA65: &str = "ML-DSA-65";
/// Präfix der hybrid signierten Nachricht, vor `typ` und `"\n"`.
pub const HYBRID_PREFIX: &[u8] = b"lifeline-hub/hybrid/v1\n";
const ED25519_SIG: usize = 64;
const MLDSA65_SIG: usize = 3309;
const MLDSA65_PUBLIC: usize = 1952;

/// Wert von `?karte=`, mit dem `GET /api/v1/situation` die Karte weglässt.
pub const KARTE_NONE: &str = "none";
/// Höchste Lebensdauer eines Tokens in Sekunden.
pub const LIFETIME_S: i64 = 60;
/// Erlaubte Abweichung der Uhren in Sekunden.
pub const CLOCK_TOLERANCE_S: i64 = 300;
/// Salz der Code-Ableitung.
pub const SALT: &[u8] = b"lifeline-machine-client/1";

const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/// Base64url ohne Auffüllung.
pub fn b64(bytes: &[u8]) -> String {
    URL_SAFE_NO_PAD.encode(bytes)
}

fn parse_b64(text: &str) -> Option<Vec<u8>> {
    URL_SAFE_NO_PAD.decode(text).ok()
}

fn sha256_b64(bytes: &[u8]) -> String {
    b64(&Sha256::digest(bytes))
}

/// Was schiefging. Der Server nennt nach außen keinen Grund (immer 401); diese Fehler entstehen
/// nur im Client.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    /// Code hat nicht 16 Zeichen Crockford-Base32.
    InvalidCode,
    /// Antwort aufs Einlösen trägt einen Prüfwert, der nicht passt: nicht diese Instanz oder
    /// verändert.
    InvalidProof,
    /// Schlüssel oder Token unlesbar.
    Malformed,
    /// Signatur, Ziel, Bezug, Status, Body oder Zeit der Antwort passen nicht.
    InvalidResponse(&'static str),
    /// Typ, Signatur, Absender, Ziel (`aud`), Body oder Zeit einer Webhook-Zustellung passen
    /// nicht.
    InvalidWebhook(&'static str),
    /// Die Instanz hat beim Einlösen keinen ML-DSA-Schlüssel genannt: Sie ist älter als
    /// LLH-2654 und kann nicht hybrid.
    NotHybrid,
    /// Fehler beim HTTP-Aufruf (Feature `http`).
    Http(String),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::InvalidCode => f.write_str("Code hat nicht 16 Zeichen"),
            Error::InvalidProof => f.write_str("Prüfwert der Instanz passt nicht"),
            Error::Malformed => f.write_str("Schlüssel oder Token unlesbar"),
            Error::InvalidResponse(w) => write!(f, "Antwortsignatur ungültig: {w}"),
            Error::InvalidWebhook(w) => write!(f, "Webhook-Signatur ungültig: {w}"),
            Error::NotHybrid => f.write_str("Instanz kann nicht hybrid signieren"),
            Error::Http(e) => write!(f, "HTTP: {e}"),
        }
    }
}

impl std::error::Error for Error {}

/// Normalform eines Codes: Großbuchstaben, ohne Leerzeichen und Bindestriche, `O` als `0`, `I`
/// und `L` als `1`. Genau 16 Zeichen.
pub fn normalize_code(input: &str) -> Result<String, Error> {
    let mut out = String::with_capacity(16);
    for c in input.chars() {
        let c = match c.to_ascii_uppercase() {
            ' ' | '-' => continue,
            'O' => '0',
            'I' | 'L' => '1',
            c => c,
        };
        if !c.is_ascii() || !ALPHABET.contains(&(c as u8)) {
            return Err(Error::InvalidCode);
        }
        out.push(c);
    }
    if out.len() == 16 {
        Ok(out)
    } else {
        Err(Error::InvalidCode)
    }
}

/// Die drei aus dem Code abgeleiteten Werte (HKDF-SHA256, Salz [`SALT`], Infos `suche`,
/// `einloeser`, `aussteller`, je 32 Byte).
#[derive(Clone)]
pub struct CodeDerivation {
    /// Geht als `lookup` über die Leitung.
    pub lookup: String,
    k_redeemer: [u8; 32],
    k_issuer: [u8; 32],
}

impl std::fmt::Debug for CodeDerivation {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("CodeDerivation")
            .field("lookup", &self.lookup)
            .finish_non_exhaustive()
    }
}

fn expand(hk: &Hkdf<Sha256>, info: &[u8]) -> [u8; 32] {
    let mut out = [0u8; 32];
    hk.expand(info, &mut out).expect("32 Byte passen");
    out
}

/// Leitet aus einem Code (beliebige Schreibweise) `lookup` und die Prüfschlüssel ab.
pub fn derive_code(code: &str) -> Result<CodeDerivation, Error> {
    let code = normalize_code(code)?;
    let hk = Hkdf::<Sha256>::new(Some(SALT), code.as_bytes());
    Ok(CodeDerivation {
        lookup: b64(&expand(&hk, b"suche")),
        k_redeemer: expand(&hk, b"einloeser"),
        k_issuer: expand(&hk, b"aussteller"),
    })
}

/// Kennung, dann je Teil seine Länge (u32, Big Endian) und seine Bytes.
fn transcript(label: &[u8], parts: &[&str]) -> Vec<u8> {
    let mut t = label.to_vec();
    for p in parts {
        t.extend_from_slice(&(p.len() as u32).to_be_bytes());
        t.extend_from_slice(p.as_bytes());
    }
    t
}

fn hmac_b64(key: &[u8; 32], data: &[u8]) -> String {
    let mut mac = <Hmac<Sha256> as KeyInit>::new_from_slice(key).expect("jede Länge");
    mac.update(data);
    b64(&mac.finalize().into_bytes())
}

fn hmac_valid(key: &[u8; 32], data: &[u8], received: &str) -> bool {
    let Some(bytes) = parse_b64(received) else {
        return false;
    };
    let mut mac = <Hmac<Sha256> as KeyInit>::new_from_slice(key).expect("jede Länge");
    mac.update(data);
    mac.verify_slice(&bytes).is_ok()
}

/// Öffentlicher Ed25519-Schlüssel als JWK (RFC 8037).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Jwk {
    pub kty: String,
    pub crv: String,
    pub x: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kid: Option<String>,
}

impl Jwk {
    pub fn ed25519(public_key: &[u8; 32]) -> Self {
        Jwk {
            kty: "OKP".into(),
            crv: "Ed25519".into(),
            x: b64(public_key),
            kid: None,
        }
    }

    fn verifying_key(&self) -> Result<VerifyingKey, Error> {
        if self.kty != "OKP" || self.crv != "Ed25519" {
            return Err(Error::Malformed);
        }
        let bytes: [u8; 32] = parse_b64(&self.x)
            .and_then(|b| b.try_into().ok())
            .ok_or(Error::Malformed)?;
        VerifyingKey::from_bytes(&bytes).map_err(|_| Error::Malformed)
    }
}

/// Öffentlicher ML-DSA-65-Schlüssel als JWK (`kty` `AKP`, draft-ietf-cose-dilithium).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JwkPq {
    pub kty: String,
    pub alg: String,
    #[serde(rename = "pub")]
    pub public: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kid: Option<String>,
}

impl JwkPq {
    pub fn ml_dsa_65(public_key: &[u8]) -> Self {
        JwkPq {
            kty: "AKP".into(),
            alg: ALG_MLDSA65.into(),
            public: b64(public_key),
            kid: None,
        }
    }

    fn checked(&self) -> Result<&str, Error> {
        if self.kty != "AKP" || self.alg != ALG_MLDSA65 {
            return Err(Error::Malformed);
        }
        mldsa_verifying_key(&self.public)?;
        Ok(&self.public)
    }
}

fn mldsa_verifying_key(text: &str) -> Result<ml_dsa::VerifyingKey<MlDsa65>, Error> {
    let bytes = parse_b64(text)
        .filter(|b| b.len() == MLDSA65_PUBLIC)
        .ok_or(Error::Malformed)?;
    let enc =
        EncodedVerifyingKey::<MlDsa65>::try_from(bytes.as_slice()).map_err(|_| Error::Malformed)?;
    Ok(ml_dsa::VerifyingKey::decode(&enc))
}

/// Das Schlüsselpaar eines Fremdsystems: Ed25519 und ML-DSA-65, beide aus 32-Byte-Seeds
/// (ML-DSA nach FIPS 204, `ML-DSA.KeyGen_internal` aus ξ).
#[derive(Clone)]
pub struct MachineKey {
    pub ed25519: SigningKey,
    mldsa_seed: [u8; 32],
}

impl std::fmt::Debug for MachineKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("MachineKey")
    }
}

impl MachineKey {
    /// Aus den beiden Seeds.
    pub fn from_seeds(ed25519: [u8; 32], mldsa: [u8; 32]) -> Self {
        MachineKey {
            ed25519: SigningKey::from_bytes(&ed25519),
            mldsa_seed: mldsa,
        }
    }

    fn mldsa(&self) -> ml_dsa::SigningKey<MlDsa65> {
        ml_dsa::SigningKey::<MlDsa65>::from_seed(&Seed::from(self.mldsa_seed))
    }

    /// Öffentlicher ML-DSA-65-Schlüssel (1952 Byte).
    pub fn mldsa_public(&self) -> Vec<u8> {
        use ml_dsa::Keypair;
        self.mldsa().verifying_key().encode().to_vec()
    }

    /// Hybride Signatur über `input` für `typ`: Ed25519 ‖ ML-DSA-65 über
    /// [`hybrid_message`]. ML-DSA hier deterministisch (FIPS 204, Algorithmus 2 mit leerem
    /// Kontext); ein Prüfer darf das nicht voraussetzen.
    pub fn sign_hybrid(&self, typ: &str, input: &[u8]) -> Vec<u8> {
        use ml_dsa::Signer as _;
        let m = hybrid_message(typ, input);
        let mut sig = self.ed25519.sign(&m).to_bytes().to_vec();
        sig.extend_from_slice(self.mldsa().sign(&m).encode().as_slice());
        sig
    }
}

/// Die Nachricht, die beide Teile einer Hybrid-Signatur signieren:
/// [`HYBRID_PREFIX`] ‖ `typ` ‖ `"\n"` ‖ `input`.
pub fn hybrid_message(typ: &str, input: &[u8]) -> Vec<u8> {
    let mut m = Vec::with_capacity(HYBRID_PREFIX.len() + typ.len() + 1 + input.len());
    m.extend_from_slice(HYBRID_PREFIX);
    m.extend_from_slice(typ.as_bytes());
    m.push(b'\n');
    m.extend_from_slice(input);
    m
}

/// Body von `POST /api/v1/access/redeem`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RedeemRequest {
    pub lookup: String,
    pub public_key: Jwk,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub public_key_pq: Option<JwkPq>,
    pub proof: String,
}

/// Antwort auf `POST /api/v1/access/redeem`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RedeemResponse {
    pub zugang_id: String,
    pub instanz_id: String,
    pub instanz_public_key: Jwk,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instanz_public_key_pq: Option<JwkPq>,
    pub proof: String,
}

/// Transkript, das das Fremdsystem beim Einlösen bindet; hybrid mit dem ML-DSA-Schlüssel als
/// drittem Teil.
pub fn transcript_redeemer(
    lookup: &str,
    public_key_b64: &str,
    public_key_pq_b64: Option<&str>,
) -> Vec<u8> {
    match public_key_pq_b64 {
        Some(pq) => transcript(b"machine-einloeser", &[lookup, public_key_b64, pq]),
        None => transcript(b"machine-einloeser", &[lookup, public_key_b64]),
    }
}

/// Transkript, das die Instanz in ihrer Antwort bindet; hybrid dahinter die ML-DSA-Schlüssel des
/// Fremdsystems und der Instanz.
pub fn transcript_issuer(
    lookup: &str,
    public_key_b64: &str,
    instanz_id: &str,
    instanz_public_key_b64: &str,
    zugang_id: &str,
    pq: Option<(&str, &str)>,
) -> Vec<u8> {
    let mut parts = vec![
        lookup,
        public_key_b64,
        instanz_id,
        instanz_public_key_b64,
        zugang_id,
    ];
    if let Some((client, instanz)) = pq {
        parts.extend([client, instanz]);
    }
    transcript(b"machine-aussteller", &parts)
}

/// Erzeugt ein neues Schlüsselpaar (zweimal 32 Zufallsbytes).
pub fn generate_key() -> MachineKey {
    let mut ed = [0u8; 32];
    let mut pq = [0u8; 32];
    getrandom::fill(&mut ed).expect("Zufall des Betriebssystems");
    getrandom::fill(&mut pq).expect("Zufall des Betriebssystems");
    MachineKey::from_seeds(ed, pq)
}

/// Baut die Anfrage zum Einlösen.
pub fn prepare_redeem(
    code: &str,
    key: &MachineKey,
) -> Result<(CodeDerivation, RedeemRequest), Error> {
    let d = derive_code(code)?;
    let public = key.ed25519.verifying_key().to_bytes();
    let public_pq = key.mldsa_public();
    let proof = hmac_b64(
        &d.k_redeemer,
        &transcript_redeemer(&d.lookup, &b64(&public), Some(&b64(&public_pq))),
    );
    let request = RedeemRequest {
        lookup: d.lookup.clone(),
        public_key: Jwk::ed25519(&public),
        public_key_pq: Some(JwkPq::ml_dsa_65(&public_pq)),
        proof,
    };
    Ok((d, request))
}

/// Prüft die Antwort aufs Einlösen und liefert die Zugangsdaten. Scheitert, wenn die Instanz den
/// Code nicht kennt (also nicht die ist, bei der der Admin ihn ausgestellt hat).
pub fn finish_redeem(
    derivation: &CodeDerivation,
    key: &MachineKey,
    base_url: &str,
    response: &RedeemResponse,
) -> Result<Credentials, Error> {
    let public = b64(&key.ed25519.verifying_key().to_bytes());
    let public_pq = b64(&key.mldsa_public());
    let instanz_pq = response
        .instanz_public_key_pq
        .as_ref()
        .ok_or(Error::NotHybrid)?;
    let t = transcript_issuer(
        &derivation.lookup,
        &public,
        &response.instanz_id,
        &response.instanz_public_key.x,
        &response.zugang_id,
        Some((&public_pq, &instanz_pq.public)),
    );
    if !hmac_valid(&derivation.k_issuer, &t, &response.proof) {
        return Err(Error::InvalidProof);
    }
    response.instanz_public_key.verifying_key()?;
    let instanz_pq = instanz_pq.checked()?.to_string();
    Ok(Credentials {
        zugang_id: response.zugang_id.clone(),
        instanz_id: response.instanz_id.clone(),
        base_url: base_url.trim_end_matches('/').to_string(),
        private_key: b64(&key.ed25519.to_bytes()),
        public_key: public,
        instanz_public_key: response.instanz_public_key.x.clone(),
        private_key_pq: Some(b64(&key.mldsa_seed)),
        public_key_pq: Some(public_pq),
        instanz_public_key_pq: Some(instanz_pq),
    })
}

/// Fingerabdruck eines öffentlichen Schlüssels, wie ihn die Seite „Anbindungen“ zeigt: die ersten
/// 20 Byte von SHA-256 in Crockford-Base32, Vierergruppen.
pub fn fingerprint(public_key: &[u8]) -> String {
    let hash = Sha256::digest(public_key);
    let mut text = String::new();
    let (mut buf, mut bits) = (0u32, 0);
    for b in &hash[..20] {
        buf = (buf << 8) | u32::from(*b);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            text.push(ALPHABET[((buf >> bits) & 0x1f) as usize] as char);
        }
    }
    text.as_bytes()
        .chunks(4)
        .map(|c| std::str::from_utf8(c).expect("ASCII"))
        .collect::<Vec<_>>()
        .join("-")
}

/// Kopf eines Tokens; die Reihenfolge der Felder ist die der Testvektoren.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Header {
    alg: String,
    typ: String,
    kid: String,
}

/// Claims einer Anfrage, in der Reihenfolge der Testvektoren.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RequestClaims {
    pub iss: String,
    pub aud: String,
    pub iat: i64,
    pub exp: i64,
    pub jti: String,
    pub htm: String,
    pub htu: String,
    pub bh: String,
}

/// Claims einer Antwort der Instanz.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResponseClaims {
    pub iss: String,
    pub aud: String,
    pub iat: i64,
    pub exp: i64,
    pub jti: String,
    pub req: String,
    pub status: u16,
    pub bh: String,
}

/// Claims der Signatur einer Webhook-Zustellung (Kopf [`RESPONSE_HEADER`], `typ`
/// [`TYP_EVENT`]).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WebhookClaims {
    pub iss: String,
    /// Kennung des Webhooks; die Seite „Anbindungen“ nennt sie.
    pub aud: String,
    pub iat: i64,
    pub exp: i64,
    pub jti: String,
    pub bh: String,
}

/// Wer signiert: Ed25519 allein (alte Schlüsseldatei) oder hybrid.
enum Signer<'a> {
    Ed25519(&'a SigningKey),
    Hybrid(&'a MachineKey),
}

fn sign_compact<C: Serialize>(key: Signer<'_>, typ: &str, kid: &str, claims: &C) -> String {
    let header = Header {
        alg: match key {
            Signer::Ed25519(_) => ALG_EDDSA,
            Signer::Hybrid(_) => ALG_HYBRID,
        }
        .into(),
        typ: typ.into(),
        kid: kid.into(),
    };
    let input = format!(
        "{}.{}",
        b64(&serde_json::to_vec(&header).expect("serialisierbar")),
        b64(&serde_json::to_vec(claims).expect("serialisierbar"))
    );
    let sig = match key {
        Signer::Ed25519(k) => {
            let sig: Signature = k.sign(input.as_bytes());
            sig.to_bytes().to_vec()
        }
        Signer::Hybrid(k) => k.sign_hybrid(typ, input.as_bytes()),
    };
    format!("{input}.{}", b64(&sig))
}

/// Prüft Kopf und Signatur eines Tokens gegen den Instanzschlüssel. Kennt der Client den
/// ML-DSA-Schlüssel der Instanz, gilt nur `EdDSA+ML-DSA-65` mit beiden Teilen (kein Rückfall);
/// sonst nur `EdDSA`. Liefert die Claims als Base64url-Segment.
fn verify_compact<'t>(
    token: &'t str,
    typ: &str,
    instanz_public_key: &str,
    instanz_public_key_pq: Option<&str>,
) -> Result<&'t str, &'static str> {
    let key = Jwk::ed25519(
        &parse_b64(instanz_public_key)
            .and_then(|b| b.try_into().ok())
            .ok_or("Schlüssel")?,
    )
    .verifying_key()
    .map_err(|_| "Schlüssel")?;
    let parts: Vec<&str> = token.split('.').collect();
    let [h, c, s] = parts.as_slice() else {
        return Err("Form");
    };
    let header: Header = parse_b64(h)
        .and_then(|b| serde_json::from_slice(&b).ok())
        .ok_or("Form")?;
    let erwartet = if instanz_public_key_pq.is_some() {
        ALG_HYBRID
    } else {
        ALG_EDDSA
    };
    if header.alg != erwartet || header.typ != typ {
        return Err("Typ");
    }
    let sig = parse_b64(s).ok_or("Form")?;
    let input = format!("{h}.{c}");
    match instanz_public_key_pq {
        None => {
            let sig: [u8; ED25519_SIG] = sig.try_into().map_err(|_| "Form")?;
            key.verify_strict(input.as_bytes(), &Signature::from_bytes(&sig))
                .map_err(|_| "Signatur")?;
        }
        Some(pq) => {
            use ml_dsa::Verifier as _;
            if sig.len() != ED25519_SIG + MLDSA65_SIG {
                return Err("Form");
            }
            let (ed, mldsa) = sig.split_at(ED25519_SIG);
            let m = hybrid_message(typ, input.as_bytes());
            let ed: [u8; ED25519_SIG] = ed.try_into().map_err(|_| "Form")?;
            key.verify_strict(&m, &Signature::from_bytes(&ed))
                .map_err(|_| "Signatur")?;
            let pq = mldsa_verifying_key(pq).map_err(|_| "Schlüssel")?;
            let mldsa = ml_dsa::Signature::<MlDsa65>::try_from(mldsa).map_err(|_| "Form")?;
            pq.verify(&m, &mldsa).map_err(|_| "Signatur")?;
        }
    }
    Ok(c)
}

/// Neue zufällige `jti` (128 Bit, Base64url).
pub fn new_jti() -> String {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).expect("Zufall des Betriebssystems");
    b64(&b)
}

/// Zugangsdaten eines Fremdsystems; als JSON die Schlüsseldatei. Der private Schlüssel steht
/// darin, die Datei gehört nur dem Besitzer lesbar abgelegt.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Credentials {
    pub zugang_id: String,
    pub instanz_id: String,
    pub base_url: String,
    /// Base64url der 32 Bytes des privaten Schlüssels.
    pub private_key: String,
    pub public_key: String,
    pub instanz_public_key: String,
    /// Base64url des 32-Byte-Seeds des ML-DSA-65-Schlüssels (LLH-2654). Fehlt in einer
    /// Schlüsseldatei von davor: dann signiert der Client `EdDSA` allein.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub private_key_pq: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub public_key_pq: Option<String>,
    /// ML-DSA-65-Schlüssel der Instanz aus dem Einlösen; mit ihm gilt nur noch hybrid.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instanz_public_key_pq: Option<String>,
}

impl std::fmt::Debug for Credentials {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Credentials")
            .field("zugang_id", &self.zugang_id)
            .field("instanz_id", &self.instanz_id)
            .field("base_url", &self.base_url)
            .finish_non_exhaustive()
    }
}

impl Credentials {
    fn signing_key(&self) -> Result<SigningKey, Error> {
        let bytes: [u8; 32] = parse_b64(&self.private_key)
            .and_then(|b| b.try_into().ok())
            .ok_or(Error::Malformed)?;
        Ok(SigningKey::from_bytes(&bytes))
    }

    fn machine_key(&self) -> Result<Option<MachineKey>, Error> {
        let Some(pq) = &self.private_key_pq else {
            return Ok(None);
        };
        let seed: [u8; 32] = parse_b64(pq)
            .and_then(|b| b.try_into().ok())
            .ok_or(Error::Malformed)?;
        Ok(Some(MachineKey {
            ed25519: self.signing_key()?,
            mldsa_seed: seed,
        }))
    }

    /// Fingerabdruck des eigenen Schlüssels, zum Vergleich mit der Seite „Anbindungen“.
    pub fn fingerprint(&self) -> Result<String, Error> {
        Ok(fingerprint(&self.signing_key()?.verifying_key().to_bytes()))
    }

    /// Signiert eine Anfrage. `path_and_query` ist der Pfad ab `/api/v1/` samt Abfrage, genau so,
    /// wie er gesendet wird. Liefert den Wert für `Authorization`.
    pub fn sign_request(
        &self,
        method: &str,
        path_and_query: &str,
        body: &[u8],
        now: i64,
        jti: &str,
    ) -> Result<String, Error> {
        let claims = RequestClaims {
            iss: self.zugang_id.clone(),
            aud: self.instanz_id.clone(),
            iat: now,
            exp: now + LIFETIME_S,
            jti: jti.into(),
            htm: method.to_ascii_uppercase(),
            htu: path_and_query.into(),
            bh: sha256_b64(body),
        };
        let ed = self.signing_key()?;
        let hybrid = self.machine_key()?;
        let key = match &hybrid {
            Some(k) => Signer::Hybrid(k),
            None => Signer::Ed25519(&ed),
        };
        let token = sign_compact(key, TYP_REQUEST, &self.zugang_id, &claims);
        Ok(format!("{SCHEME} {token}"))
    }

    /// Prüft die Antwortsignatur (Kopf [`RESPONSE_HEADER`]) gegen den Instanzschlüssel aus dem
    /// Einlösen. Freiwillig, aber empfohlen.
    pub fn verify_response(
        &self,
        token: &str,
        request_jti: &str,
        status: u16,
        body: &[u8],
        now: i64,
    ) -> Result<ResponseClaims, Error> {
        let c = verify_compact(
            token,
            TYP_RESPONSE,
            &self.instanz_public_key,
            self.instanz_public_key_pq.as_deref(),
        )
        .map_err(|w| match w {
            "Form" | "Schlüssel" => Error::Malformed,
            w => Error::InvalidResponse(w),
        })?;
        let claims: ResponseClaims = parse_b64(c)
            .and_then(|b| serde_json::from_slice(&b).ok())
            .ok_or(Error::Malformed)?;
        if claims.iss != self.instanz_id || claims.aud != self.zugang_id {
            return Err(Error::InvalidResponse("Ziel"));
        }
        if claims.req != request_jti {
            return Err(Error::InvalidResponse("Bezug"));
        }
        if claims.status != status {
            return Err(Error::InvalidResponse("Status"));
        }
        if claims.bh != sha256_b64(body) {
            return Err(Error::InvalidResponse("Body"));
        }
        let lebt = claims.exp > claims.iat
            && claims.exp.saturating_sub(claims.iat) <= LIFETIME_S
            && claims.iat <= now.saturating_add(CLOCK_TOLERANCE_S)
            && claims.exp >= now.saturating_sub(CLOCK_TOLERANCE_S);
        if !lebt {
            return Err(Error::InvalidResponse("Zeit"));
        }
        Ok(claims)
    }
}

impl Credentials {
    /// Prüft eine eingehende Webhook-Zustellung (LLH-1656): `token` ist der Kopf
    /// [`RESPONSE_HEADER`], `body` die empfangenen Bytes, `webhook_id` die Kennung des Webhooks
    /// von der Seite „Anbindungen“. Geprüft werden Typ, Signatur gegen den Instanzschlüssel aus dem
    /// Einlösen, Absender, Ziel, Body und Zeitfenster. Erst danach den Body parsen; doppelt
    /// zugestellte Ereignisse über `id` im Body erkennen.
    pub fn verify_webhook(
        &self,
        token: &str,
        webhook_id: &str,
        body: &[u8],
        now: i64,
    ) -> Result<WebhookClaims, Error> {
        verify_webhook(
            token,
            &self.instanz_public_key,
            self.instanz_public_key_pq.as_deref(),
            &self.instanz_id,
            webhook_id,
            body,
            now,
        )
    }
}

/// [`Credentials::verify_webhook`] ohne Schlüsseldatei: Instanzschlüssel (Base64url), ihr
/// ML-DSA-Schlüssel (mit ihm gilt nur hybrid) und Instanzkennung kommen aus dem Einlösen.
pub fn verify_webhook(
    token: &str,
    instanz_public_key: &str,
    instanz_public_key_pq: Option<&str>,
    instanz_id: &str,
    webhook_id: &str,
    body: &[u8],
    now: i64,
) -> Result<WebhookClaims, Error> {
    let c = verify_compact(token, TYP_EVENT, instanz_public_key, instanz_public_key_pq).map_err(
        |w| match w {
            "Form" | "Schlüssel" => Error::Malformed,
            w => Error::InvalidWebhook(w),
        },
    )?;
    let claims: WebhookClaims = parse_b64(c)
        .and_then(|b| serde_json::from_slice(&b).ok())
        .ok_or(Error::Malformed)?;
    if claims.iss != instanz_id {
        return Err(Error::InvalidWebhook("Absender"));
    }
    if claims.aud != webhook_id {
        return Err(Error::InvalidWebhook("Ziel"));
    }
    if claims.bh != sha256_b64(body) {
        return Err(Error::InvalidWebhook("Body"));
    }
    let lebt = claims.exp > claims.iat
        && claims.exp.saturating_sub(claims.iat) <= EVENT_LIFETIME_S
        && claims.iat <= now.saturating_add(CLOCK_TOLERANCE_S)
        && claims.exp >= now.saturating_sub(CLOCK_TOLERANCE_S);
    if !lebt {
        return Err(Error::InvalidWebhook("Zeit"));
    }
    Ok(claims)
}

#[cfg(feature = "http")]
mod http;
#[cfg(feature = "http")]
pub use http::{einsaetze_der_org, lage, me, redeem};

#[cfg(test)]
mod vektoren;
