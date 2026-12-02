//! Identität der Instanz (design.md D1): Kennung und Ed25519-Schlüsselpaar, erzeugt beim ersten
//! Start, in der DB (`instanz_identitaet`), damit die Sicherung sie mitnimmt. Muster
//! `web_push::repo::schluessel_laden_oder_erzeugen`.

use super::basis32::{b64, fingerabdruck, parse_b64};
use ed25519_dalek::{Signer, SigningKey, VerifyingKey};
use sqlx::SqlitePool;

/// Die Identität dieser Instanz. Der private Schlüssel verlässt diese Struktur nie: kein
/// `Serialize`, und `Debug` zeigt nur Kennung und Fingerabdruck.
#[derive(Clone)]
pub struct Identitaet {
    pub kennung: String,
    schluessel: SigningKey,
}

impl std::fmt::Debug for Identitaet {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Identitaet")
            .field("kennung", &self.kennung)
            .field("fingerabdruck", &self.fingerabdruck())
            .finish_non_exhaustive()
    }
}

impl Identitaet {
    /// Neue Identität aus dem Zufall des Betriebssystems.
    pub fn create() -> Self {
        let mut geheim = [0u8; 32];
        getrandom::fill(&mut geheim).expect("Zufallsquelle des Systems");
        Identitaet {
            kennung: uuid::Uuid::new_v4().to_string(),
            schluessel: SigningKey::from_bytes(&geheim),
        }
    }

    /// Für Tests: eine Identität aus festen Bytes.
    pub fn from_parts(kennung: &str, geheim: [u8; 32]) -> Self {
        Identitaet {
            kennung: kennung.to_string(),
            schluessel: SigningKey::from_bytes(&geheim),
        }
    }

    /// Der öffentliche Schlüssel (32 Byte).
    pub fn oeffentlich(&self) -> [u8; 32] {
        self.schluessel.verifying_key().to_bytes()
    }

    /// Der öffentliche Schlüssel als Base64url, so steht er auf der Leitung und in der DB.
    pub fn oeffentlich_b64(&self) -> String {
        b64(&self.oeffentlich())
    }

    pub fn fingerabdruck(&self) -> String {
        fingerabdruck(&self.oeffentlich())
    }

    /// Ed25519-Signatur über `nachricht`.
    pub fn sign(&self, nachricht: &[u8]) -> [u8; 64] {
        self.schluessel.sign(nachricht).to_bytes()
    }
}

/// Liest einen öffentlichen Ed25519-Schlüssel aus Base64url; `None`, wenn er kein gültiger Punkt
/// ist.
pub fn parse_oeffentlich(text: &str) -> Option<VerifyingKey> {
    let bytes: [u8; 32] = parse_b64(text)?.try_into().ok()?;
    VerifyingKey::from_bytes(&bytes).ok()
}

/// Liest die Identität oder erzeugt sie beim ersten Aufruf. Zwei gleichzeitige Erstaufrufe
/// schreiben nicht zwei: `INSERT OR IGNORE` auf die eine Zeile, danach liest jeder, was gewonnen
/// hat.
pub async fn load_or_create(pool: &SqlitePool) -> anyhow::Result<Identitaet> {
    if let Some(i) = load(pool).await? {
        return Ok(i);
    }
    let neu = Identitaet::create();
    sqlx::query(
        "INSERT OR IGNORE INTO instanz_identitaet (id, kennung, privat, oeffentlich) VALUES (1, ?, ?, ?)",
    )
    .bind(&neu.kennung)
    .bind(b64(&neu.schluessel.to_bytes()))
    .bind(neu.oeffentlich_b64())
    .execute(pool)
    .await?;
    load(pool)
        .await?
        .ok_or_else(|| anyhow::anyhow!("Instanzidentität nach dem Anlegen nicht lesbar"))
}

async fn load(pool: &SqlitePool) -> anyhow::Result<Option<Identitaet>> {
    let zeile: Option<(String, String)> =
        sqlx::query_as("SELECT kennung, privat FROM instanz_identitaet WHERE id = 1")
            .fetch_optional(pool)
            .await?;
    let Some((kennung, privat)) = zeile else {
        return Ok(None);
    };
    let geheim: [u8; 32] = parse_b64(&privat)
        .and_then(|b| b.try_into().ok())
        .ok_or_else(|| {
            anyhow::anyhow!("gespeicherter Instanzschlüssel ist kein Ed25519-Schlüssel")
        })?;
    Ok(Some(Identitaet {
        kennung,
        schluessel: SigningKey::from_bytes(&geheim),
    }))
}

/// Speicherkennung der Instanz (LLH-2205, ADR-0128): bindet jeden Satz im Browserspeicher an die
/// Instanz, die ihn erzeugt hat. Abgeleitet aus [`Identitaet::kennung`], damit eine
/// Wiederherstellung aus der Sicherung sie behält (Tablets senden danach nach) und die
/// Kopplungsidentität selbst nicht ohne Not hinausgeht: die ersten 32 Hex-Zeichen (klein) von
/// SHA-256(`"lifeline-speicher\0"` ‖ `kennung`).
pub fn speicher_kennung(kennung: &str) -> String {
    use sha2::Digest;
    let mut h = sha2::Sha256::new();
    h.update(b"lifeline-speicher\0");
    h.update(kennung.as_bytes());
    h.finalize()
        .iter()
        .take(16)
        .map(|b| format!("{b:02x}"))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::Verifier;

    #[tokio::test]
    async fn zweiter_aufruf_liefert_dieselbe_identitaet() {
        let pool = crate::db::test_pool().await;
        let a = load_or_create(&pool).await.unwrap();
        let b = load_or_create(&pool).await.unwrap();
        assert_eq!(a.kennung, b.kennung);
        assert_eq!(a.oeffentlich(), b.oeffentlich());
    }

    #[tokio::test]
    async fn gleichzeitige_erstaufrufe_ergeben_eine_zeile() {
        let pool = crate::db::test_pool().await;
        let (a, b) = tokio::join!(load_or_create(&pool), load_or_create(&pool));
        assert_eq!(a.unwrap().kennung, b.unwrap().kennung);
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM instanz_identitaet")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(n, 1);
    }

    #[test]
    fn debug_zeigt_den_privaten_schluessel_nicht() {
        let i = Identitaet::from_parts("k", [9u8; 32]);
        let text = format!("{i:?}");
        assert!(text.contains("fingerabdruck"));
        assert!(!text.contains(&b64(&[9u8; 32])));
        assert!(!text.contains("SigningKey"));
    }

    /// LLH-2205: fester Vektor, einmal mit
    /// `printf 'lifeline-speicher\0%s' <kennung> | sha256sum | cut -c1-32` bestimmt.
    #[test]
    fn speicher_kennung_ist_der_gekuerzte_hash_der_kennung() {
        let kennung = "00000000-0000-4000-8000-000000000000";
        let s = speicher_kennung(kennung);
        assert_eq!(s, "d8b428ca96141cdaddfc1ae64af2ba98");
        assert_eq!(s.len(), 32);
        assert!(s
            .chars()
            .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c)));
        assert_eq!(s, speicher_kennung(kennung));
        assert_ne!(s, kennung);
        assert_ne!(s, speicher_kennung("00000000-0000-4000-8000-000000000001"));
    }

    #[test]
    fn signatur_prueft_gegen_den_oeffentlichen_schluessel() {
        let i = Identitaet::from_parts("k", [3u8; 32]);
        let sig = ed25519_dalek::Signature::from_bytes(&i.sign(b"hallo"));
        let pk = parse_oeffentlich(&i.oeffentlich_b64()).unwrap();
        assert!(pk.verify(b"hallo", &sig).is_ok());
        assert!(pk.verify(b"hallo!", &sig).is_err());
    }
}

/// Fingerabdruck eines TLS-Endzertifikats (LLH-1497, design.md D3): SHA-256 über das DER, hex
/// klein. Dieselbe Form vergleicht der Verifier der Direktkopplung.
pub fn tls_fingerabdruck(der: &[u8]) -> String {
    use sha2::Digest;
    sha2::Sha256::digest(der)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Fingerabdruck des ersten Zertifikats einer PEM-Datei (das Endzertifikat, das der Server
/// ausliefert).
pub fn tls_fingerabdruck_pem(pem: &[u8]) -> Option<String> {
    use rustls_pki_types::pem::PemObject;
    rustls_pki_types::CertificateDer::pem_slice_iter(pem)
        .next()?
        .ok()
        .map(|der| tls_fingerabdruck(der.as_ref()))
}

/// Schreibt beim Start den Fingerabdruck des eigenen TLS-Zertifikats; `None` ohne `--tls`. In der
/// DB statt im Prozess, weil Tests mehrere Instanzen in einem Prozess betreiben.
pub async fn save_tls_zertifikat(
    pool: &SqlitePool,
    fingerabdruck: Option<&str>,
) -> anyhow::Result<()> {
    load_or_create(pool).await?;
    sqlx::query("UPDATE instanz_identitaet SET tls_zertifikat = ?")
        .bind(fingerabdruck)
        .execute(pool)
        .await?;
    Ok(())
}

/// Fingerabdruck des eigenen TLS-Zertifikats, falls diese Instanz selbst TLS spricht.
pub async fn load_tls_zertifikat(pool: &SqlitePool) -> Result<Option<String>, sqlx::Error> {
    Ok(
        sqlx::query_scalar::<_, Option<String>>("SELECT tls_zertifikat FROM instanz_identitaet")
            .fetch_optional(pool)
            .await?
            .flatten(),
    )
}
