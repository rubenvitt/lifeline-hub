//! Identität der Instanz (design.md D1): Kennung und Ed25519-Schlüsselpaar, erzeugt beim ersten
//! Start, in der DB (`instanz_identitaet`), damit die Sicherung sie mitnimmt. Muster
//! `web_push::repo::schluessel_laden_oder_erzeugen`. Seit LLH-2653 dazu ein ML-DSA-65-Paar
//! (Spalte `mldsa_seed`) für die hybride Signatur (ADR-0191); einer Identität von davor wird es
//! beim Laden nachgetragen.

use super::basis32::{b64, fingerabdruck, parse_b64};
use super::hybrid::{self, MlDsa};
use ed25519_dalek::{Signer, SigningKey, VerifyingKey};
use sqlx::SqlitePool;

/// Die Identität dieser Instanz. Der private Schlüssel verlässt diese Struktur nie: kein
/// `Serialize`, und `Debug` zeigt nur Kennung und Fingerabdruck.
#[derive(Clone)]
pub struct Identitaet {
    pub kennung: String,
    schluessel: SigningKey,
    mldsa: MlDsa,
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
            mldsa: MlDsa::create(),
        }
    }

    /// Für Tests: eine Identität aus festen Bytes; der ML-DSA-Seed entsteht aus denselben Bytes.
    pub fn from_parts(kennung: &str, geheim: [u8; 32]) -> Self {
        Identitaet {
            kennung: kennung.to_string(),
            schluessel: SigningKey::from_bytes(&geheim),
            mldsa: MlDsa::from_seed(geheim),
        }
    }

    /// Für Tests und Testvektoren: eine Identität aus getrennten Seeds für Ed25519 und ML-DSA.
    pub fn from_seeds(kennung: &str, geheim: [u8; 32], seed_pq: [u8; 32]) -> Self {
        Identitaet {
            kennung: kennung.to_string(),
            schluessel: SigningKey::from_bytes(&geheim),
            mldsa: MlDsa::from_seed(seed_pq),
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

    /// Der öffentliche ML-DSA-65-Schlüssel als Base64url, so steht er in Meldung und Meldeantwort
    /// (LLH-2653).
    pub fn oeffentlich_pq_b64(&self) -> String {
        b64(&self.mldsa.oeffentlich())
    }

    /// Hybrid-Signatur (ADR-0191): Ed25519 ‖ ML-DSA-65, beide über
    /// [`hybrid::nachricht`]`(typ, eingabe)`.
    pub fn sign_hybrid(&self, typ: &str, eingabe: &[u8]) -> Vec<u8> {
        let m = hybrid::nachricht(typ, eingabe);
        let mut sig = self.sign(&m).to_vec();
        sig.extend_from_slice(&self.mldsa.sign(&m));
        sig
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
        "INSERT OR IGNORE INTO instanz_identitaet (id, kennung, privat, oeffentlich, mldsa_seed) \
         VALUES (1, ?, ?, ?, ?)",
    )
    .bind(&neu.kennung)
    .bind(b64(&neu.schluessel.to_bytes()))
    .bind(neu.oeffentlich_b64())
    .bind(b64(neu.mldsa.seed()))
    .execute(pool)
    .await?;
    load(pool)
        .await?
        .ok_or_else(|| anyhow::anyhow!("Instanzidentität nach dem Anlegen nicht lesbar"))
}

async fn load(pool: &SqlitePool) -> anyhow::Result<Option<Identitaet>> {
    let zeile: Option<(String, String, Option<String>)> =
        sqlx::query_as("SELECT kennung, privat, mldsa_seed FROM instanz_identitaet WHERE id = 1")
            .fetch_optional(pool)
            .await?;
    let Some((kennung, privat, mldsa_seed)) = zeile else {
        return Ok(None);
    };
    let mldsa = match mldsa_seed {
        Some(text) => {
            let seed: [u8; hybrid::SEED] = parse_b64(&text)
                .and_then(|b| b.try_into().ok())
                .ok_or_else(|| anyhow::anyhow!("gespeicherter ML-DSA-Seed ist unlesbar"))?;
            MlDsa::from_seed(seed)
        }
        None => nachtragen_mldsa(pool).await?,
    };
    let geheim: [u8; 32] = parse_b64(&privat)
        .and_then(|b| b.try_into().ok())
        .ok_or_else(|| {
            anyhow::anyhow!("gespeicherter Instanzschlüssel ist kein Ed25519-Schlüssel")
        })?;
    Ok(Some(Identitaet {
        kennung,
        schluessel: SigningKey::from_bytes(&geheim),
        mldsa,
    }))
}

/// Trägt einer Identität vor LLH-2653 das ML-DSA-Paar nach. Zwei gleichzeitige Aufrufe schreiben
/// nicht zwei: `UPDATE … WHERE mldsa_seed IS NULL`, danach gilt, was in der DB steht.
async fn nachtragen_mldsa(pool: &SqlitePool) -> anyhow::Result<MlDsa> {
    let neu = MlDsa::create();
    sqlx::query("UPDATE instanz_identitaet SET mldsa_seed = ? WHERE id = 1 AND mldsa_seed IS NULL")
        .bind(b64(neu.seed()))
        .execute(pool)
        .await?;
    let text: String = sqlx::query_scalar("SELECT mldsa_seed FROM instanz_identitaet WHERE id = 1")
        .fetch_one(pool)
        .await?;
    let seed: [u8; hybrid::SEED] = parse_b64(&text)
        .and_then(|b| b.try_into().ok())
        .ok_or_else(|| anyhow::anyhow!("gespeicherter ML-DSA-Seed ist unlesbar"))?;
    Ok(MlDsa::from_seed(seed))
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

/// Speicherkennung eines Kontos (LLH-2378, ADR-0179): wie [`speicher_kennung`], aber mit der
/// festen Kennung des Kontos (`benutzer.konto_kennung`) dahinter. `benutzer.id` wird
/// wiedervergeben (gelöschtes Archiv-Platzhalterkonto, ältere Sicherung zurückgespielt); die
/// Konto-Kennung nicht. So trennt der Browserspeicher, der (Benutzer-ID, Speicherkennung)
/// vergleicht, auch zwei Konten gleicher ID. Die ersten 32 Hex-Zeichen (klein) von
/// SHA-256(`"lifeline-speicher\0"` ‖ `instanz` ‖ `"\0"` ‖ `konto`).
pub fn speicher_kennung_konto(instanz: &str, konto: &str) -> String {
    use sha2::Digest;
    let mut h = sha2::Sha256::new();
    h.update(b"lifeline-speicher\0");
    h.update(instanz.as_bytes());
    h.update(b"\0");
    h.update(konto.as_bytes());
    h.finalize()
        .iter()
        .take(16)
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Ersetzt Kennung und Schlüsselpaar dieser Instanz durch neue (LLH-2378, Kommando
/// `instanz-identitaet-erneuern`): für eine Kopie der Datenbank, die als zweite Instanz läuft.
/// Alles andere in `instanz_identitaet` (Archiv-Schlüssel, Schalter) bleibt. Liefert die neue
/// Identität.
pub async fn erneuern(conn: &mut sqlx::SqliteConnection) -> anyhow::Result<Identitaet> {
    let neu = Identitaet::create();
    let n = sqlx::query(
        "UPDATE instanz_identitaet SET kennung = ?, privat = ?, oeffentlich = ?, mldsa_seed = ? \
         WHERE id = 1",
    )
    .bind(&neu.kennung)
    .bind(b64(&neu.schluessel.to_bytes()))
    .bind(neu.oeffentlich_b64())
    .bind(b64(neu.mldsa.seed()))
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if n != 1 {
        anyhow::bail!("diese Datenbank hat noch keine Instanzidentität; der Server legt sie beim ersten Start an");
    }
    Ok(neu)
}

/// Was [`erneuern_fuer_kopie`] getan hat, für die Ausgabe des Kommandos.
#[derive(Debug)]
pub struct Erneuert {
    pub fingerabdruck_vorher: String,
    pub fingerabdruck: String,
    /// Beendete Sitzungen (Personen und gekoppelte Geräte).
    pub sitzungen_beendet: i64,
    /// Kopplungen zu anderen Instanzen, die stehen bleiben und neu gekoppelt werden müssen.
    pub kopplungen: i64,
}

/// Kommando `instanz-identitaet-erneuern` (LLH-2378, ADR-0179): Eine Kopie der Datenbank, die
/// als zweite Instanz laufen soll, bekommt eine eigene Identität. In einer Transaktion: neue
/// Kennung und neues Schlüsselpaar ([`erneuern`]), alle Sitzungen beendet (die Kopie trägt sonst
/// die Sitzungen des Originals), je Organisation ein Eintrag in der Admin-Spur. Kopplungen zu
/// anderen Instanzen bleiben stehen (an ihnen hängen Spiegel und Führung); die Gegenstellen
/// kennen nur den alten Schlüssel, also neu koppeln.
pub async fn erneuern_fuer_kopie(pool: &SqlitePool) -> anyhow::Result<Erneuert> {
    use crate::auth::admin_audit::{self, AdminAktion, Ziel, ZugangsAngaben};
    let vorher = load(pool).await?.ok_or_else(|| {
        anyhow::anyhow!(
            "diese Datenbank hat noch keine Instanzidentität; der Server legt sie beim ersten Start an"
        )
    })?;
    let mut tx = pool.begin_with("BEGIN IMMEDIATE").await?;
    let neu = erneuern(&mut tx).await?;
    let sitzungen_beendet = i64::try_from(
        sqlx::query("DELETE FROM session")
            .execute(&mut *tx)
            .await?
            .rows_affected(),
    )?;
    let kopplungen: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM instanz_kopplung")
        .fetch_one(&mut *tx)
        .await?;
    let orgs: Vec<i64> = sqlx::query_scalar("SELECT id FROM organisation ORDER BY id")
        .fetch_all(&mut *tx)
        .await?;
    let angaben = ZugangsAngaben {
        fingerabdruck: Some(neu.fingerabdruck()),
        sitzungen_beendet: Some(sitzungen_beendet),
        ..Default::default()
    };
    for org in orgs {
        admin_audit::schreibe_ohne_akteur_tx_mit_angaben(
            &mut tx,
            AdminAktion::InstanzIdentitaetErneuert,
            org,
            crate::auth::admin_rolle::AKTEUR,
            Ziel::Instanz(DIESE_INSTANZ),
            angaben.clone(),
        )
        .await?;
    }
    tx.commit().await?;
    Ok(Erneuert {
        fingerabdruck_vorher: vorher.fingerabdruck(),
        fingerabdruck: neu.fingerabdruck(),
        sitzungen_beendet,
        kopplungen,
    })
}

/// Ziel des Spur-Eintrags von [`erneuern_fuer_kopie`].
pub const DIESE_INSTANZ: &str = "diese Instanz";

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

    /// LLH-2378: fester Vektor, einmal mit
    /// `printf 'lifeline-speicher\0%s\0%s' <instanz> <konto> | sha256sum | cut -c1-32` bestimmt.
    #[test]
    fn speicher_kennung_konto_trennt_konten_derselben_instanz() {
        let instanz = "00000000-0000-4000-8000-000000000000";
        let konto = "11111111-1111-4111-8111-111111111111";
        let s = speicher_kennung_konto(instanz, konto);
        assert_eq!(s, "79ae114fead54fdef9b1507696578121");
        assert_ne!(s, speicher_kennung(instanz));
        assert_ne!(
            s,
            speicher_kennung_konto(instanz, "22222222-2222-4222-8222-222222222222")
        );
        assert_ne!(
            s,
            speicher_kennung_konto("00000000-0000-4000-8000-000000000001", konto)
        );
    }

    #[tokio::test]
    async fn erneuern_ersetzt_kennung_und_schluessel_und_behaelt_den_rest() {
        let pool = crate::db::test_pool().await;
        let alt = load_or_create(&pool).await.unwrap();
        sqlx::query("UPDATE instanz_identitaet SET age_privat = 'AGE-SECRET-KEY-1TEST'")
            .execute(&pool)
            .await
            .unwrap();
        let mut conn = pool.acquire().await.unwrap();
        let neu = erneuern(&mut conn).await.unwrap();
        drop(conn);
        assert_ne!(neu.kennung, alt.kennung);
        assert_ne!(neu.oeffentlich(), alt.oeffentlich());
        let gelesen = load_or_create(&pool).await.unwrap();
        assert_eq!(gelesen.kennung, neu.kennung);
        assert_eq!(gelesen.oeffentlich(), neu.oeffentlich());
        let age: Option<String> = sqlx::query_scalar("SELECT age_privat FROM instanz_identitaet")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(age.as_deref(), Some("AGE-SECRET-KEY-1TEST"));
    }

    #[tokio::test]
    async fn erneuern_ohne_identitaet_scheitert() {
        let pool = crate::db::test_pool().await;
        let mut conn = pool.acquire().await.unwrap();
        assert!(erneuern(&mut conn).await.is_err());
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
