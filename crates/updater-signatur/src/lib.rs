//! Signatur der Update-Archive der Desktop-Hülle (LLH-2656, ADR-0191).
//!
//! Das Format ist das von tauri-cli, damit `tauri-plugin-updater` es unverändert liest: Schlüssel
//! und Signatur sind Base64 der minisign-Box (Text mit `untrusted comment:`), der vertraute
//! Kommentar trägt `timestamp:…\tfile:…\tversion:…`. Der Updater prüft `version` gegen das
//! Manifest (`requireSignedVersion`), damit kein älteres Archiv als neues durchgeht.
//!
//! Neue Schlüssel sind SLH-DSA-SHA2-128s (Minisign 2, nur SHA-256, gilt als quantensicher).
//! Ed25519 bleibt lesbar, damit das Zwischen-Release mit dem alten Schlüssel signiert werden kann.

use std::fmt;
use std::io::Cursor;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use minisign::{KeyAlgorithm, KeyPair, PublicKey, PublicKeyBox, SecretKey, SecretKeyBox};

pub use minisign::KeyAlgorithm as Algorithmus;

/// Untrusted comment der Signatur, wie tauri-cli ihn schreibt.
const SIGNATUR_KOMMENTAR: &str = "signature from tauri secret key";

#[derive(Debug)]
pub struct Fehler(String);

impl fmt::Display for Fehler {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Fehler {}

fn fehler(was: &str) -> impl Fn(minisign::PError) -> Fehler + '_ {
    move |e| Fehler(format!("{was}: {e}"))
}

fn box_text(b64: &str, was: &str) -> Result<String, Fehler> {
    let roh = STANDARD
        .decode(b64.trim())
        .map_err(|e| Fehler(format!("{was}: kein Base64 ({e})")))?;
    String::from_utf8(roh).map_err(|_| Fehler(format!("{was}: kein Text")))
}

/// Privater Schlüssel im Format von `TAURI_SIGNING_PRIVATE_KEY` (Base64 der Box) mit Passwort.
pub fn geheim_lesen(b64: &str, passwort: &str) -> Result<SecretKey, Fehler> {
    let text = box_text(b64, "privater Schlüssel")?;
    SecretKeyBox::from_string(&text)
        .and_then(|b| b.into_secret_key(Some(passwort.to_string())))
        .map_err(fehler("privater Schlüssel"))
}

/// Öffentlicher Schlüssel im Format von `plugins.updater.pubkey` (Base64 der Box).
pub fn oeffentlich_lesen(b64: &str) -> Result<PublicKey, Fehler> {
    let text = box_text(b64, "öffentlicher Schlüssel")?;
    PublicKeyBox::from_string(&text)
        .and_then(PublicKeyBox::into_public_key)
        .map_err(fehler("öffentlicher Schlüssel"))
}

/// Der öffentliche Schlüssel aus einer `.pub`-Datei mit `#`-Kommentaren: die erste Zeile, die
/// keiner ist. `None`, wenn keine dasteht.
pub fn schluesselzeile(datei: &str) -> Option<&str> {
    datei
        .lines()
        .map(str::trim)
        .find(|z| !z.is_empty() && !z.starts_with('#'))
}

/// Ein neues Paar (SLH-DSA), Base64 wie bei tauri-cli: `(öffentlich, privat)`.
pub fn paar_erzeugen(passwort: &str) -> Result<(String, String), Fehler> {
    let KeyPair { pk, sk } =
        KeyPair::generate_encrypted_keypair(KeyAlgorithm::SlhDsa, Some(passwort.to_string()))
            .map_err(fehler("Schlüssel erzeugen"))?;
    let pk = pk.to_box().map_err(fehler("öffentlicher Schlüssel"))?;
    let sk = sk.to_box(None).map_err(fehler("privater Schlüssel"))?;
    Ok((
        STANDARD.encode(pk.to_string()),
        STANDARD.encode(sk.to_string()),
    ))
}

/// Signiert `inhalt` (Dateiname `datei`, Release `version`) und gibt den Inhalt der `.sig`
/// zurück. Bricht ab, wenn der Schlüssel nicht zu `erwartet` passt: ein so signiertes Release
/// nähme keine Hülle an.
pub fn signiere(
    geheim: &SecretKey,
    erwartet: &PublicKey,
    datei: &str,
    version: &str,
    inhalt: &[u8],
) -> Result<String, Fehler> {
    if [datei, version]
        .iter()
        .any(|t| t.contains(['\t', '\r', '\n']))
    {
        return Err(Fehler(format!(
            "Dateiname {datei:?} oder Version {version:?} mit Tab oder Zeilenumbruch"
        )));
    }
    let eigen = PublicKey::from_secret_key(geheim).map_err(fehler("öffentlicher Teil"))?;
    if eigen.keynum() != erwartet.keynum() || eigen.algorithm() != erwartet.algorithm() {
        return Err(Fehler(
            "der private Schlüssel passt nicht zum öffentlichen der Hülle".into(),
        ));
    }
    let zeit = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or_default();
    let vertraut = format!("timestamp:{zeit}\tfile:{datei}\tversion:{version}");
    let sig = minisign::sign(
        Some(erwartet),
        geheim,
        Cursor::new(inhalt),
        Some(&vertraut),
        Some(SIGNATUR_KOMMENTAR),
    )
    .map_err(fehler("signieren"))?;
    Ok(STANDARD.encode(sig.to_string()))
}

/// Signiert die Datei unter `pfad` und schreibt `<pfad>.sig` (ersetzt die von tauri-cli).
pub fn signiere_datei(
    geheim: &SecretKey,
    erwartet: &PublicKey,
    pfad: &Path,
    version: &str,
) -> Result<(), Fehler> {
    let name = pfad
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| Fehler(format!("{}: kein Dateiname", pfad.display())))?;
    let inhalt = std::fs::read(pfad).map_err(|e| Fehler(format!("{}: {e}", pfad.display())))?;
    let sig = signiere(geheim, erwartet, name, version, &inhalt)?;
    let mut ziel = pfad.as_os_str().to_owned();
    ziel.push(".sig");
    std::fs::write(&ziel, sig).map_err(|e| Fehler(format!("{ziel:?}: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// So prüft `tauri-plugin-updater` 2.14 (`verify_signature`): beide Boxen aus Base64,
    /// `allow_legacy` an, dann die Version im vertrauten Kommentar.
    fn updater_prueft(pubkey: &str, sig: &str, daten: &[u8], version: &str) -> Result<(), String> {
        let pk = minisign_verify::PublicKey::decode(&box_text(pubkey, "pk").unwrap())
            .map_err(|e| e.to_string())?;
        let s = minisign_verify::Signature::decode(&box_text(sig, "sig").unwrap())
            .map_err(|e| e.to_string())?;
        pk.verify(daten, &s, true).map_err(|e| e.to_string())?;
        let v = s
            .trusted_comment()
            .split('\t')
            .find_map(|f| f.strip_prefix("version:"))
            .ok_or("keine Version")?;
        (v == version)
            .then_some(())
            .ok_or_else(|| format!("Version {v}"))
    }

    fn ed25519_paar() -> (String, SecretKey) {
        let KeyPair { pk, sk } =
            KeyPair::generate_encrypted_keypair(KeyAlgorithm::Ed25519, Some(String::new()))
                .unwrap();
        let sk = STANDARD.encode(sk.to_box(None).unwrap().to_string());
        (
            STANDARD.encode(pk.to_box().unwrap().to_string()),
            geheim_lesen(&sk, "").unwrap(),
        )
    }

    /// Probelauf LLH-2656: ein neues Paar signiert, der Updater nimmt es an.
    #[test]
    fn slh_dsa_signatur_besteht_die_pruefung_des_updaters() {
        let (pk, sk) = paar_erzeugen("pw").unwrap();
        let geheim = geheim_lesen(&sk, "pw").unwrap();
        assert_eq!(geheim.algorithm(), KeyAlgorithm::SlhDsa);
        let oeff = oeffentlich_lesen(&pk).unwrap();
        let sig = signiere(&geheim, &oeff, "a.app.tar.gz", "1.2.3", b"archiv").unwrap();
        assert_eq!(updater_prueft(&pk, &sig, b"archiv", "1.2.3"), Ok(()));
        assert!(updater_prueft(&pk, &sig, b"anderes", "1.2.3").is_err());
        assert!(updater_prueft(&pk, &sig, b"archiv", "1.2.4").is_err());
        // Größe in latest.json: die Box (7856 Byte Signatur) zweimal Base64, rund 14 KB.
        assert!((12_000..16_000).contains(&sig.len()), "{}", sig.len());
    }

    /// Akzeptanzkriterium LLH-2656: eine Hülle mit SLH-DSA-Schlüssel lehnt ein Ed25519-signiertes
    /// Update ab, auch ein echtes des bisherigen Schlüssels.
    #[test]
    fn slh_dsa_huelle_lehnt_ed25519_signatur_ab() {
        let (pk, _) = paar_erzeugen("").unwrap();
        let (ed_pk, ed_sk) = ed25519_paar();
        let ed_sig = signiere(
            &ed_sk,
            &oeffentlich_lesen(&ed_pk).unwrap(),
            "a",
            "1.0.0",
            b"x",
        )
        .unwrap();
        assert_eq!(updater_prueft(&ed_pk, &ed_sig, b"x", "1.0.0"), Ok(()));
        assert!(updater_prueft(&pk, &ed_sig, b"x", "1.0.0").is_err());
    }

    #[test]
    fn fremder_oder_falscher_schluessel_wird_nicht_benutzt() {
        let (pk, _) = paar_erzeugen("").unwrap();
        let (_, sk2) = paar_erzeugen("x").unwrap();
        let fremd = geheim_lesen(&sk2, "x").unwrap();
        assert!(signiere(&fremd, &oeffentlich_lesen(&pk).unwrap(), "a", "1", b"x").is_err());
        assert!(geheim_lesen(&sk2, "falsch").is_err());
        assert!(signiere(&fremd, &oeffentlich_lesen(&pk).unwrap(), "a\tb", "1", b"x").is_err());
    }

    #[test]
    fn schluesselzeile_ueberspringt_kommentare() {
        assert_eq!(schluesselzeile("# a\n\n  abc  \nxyz\n"), Some("abc"));
        assert_eq!(schluesselzeile("# nur Kommentar\n"), None);
    }
}
