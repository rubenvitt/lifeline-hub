//! age-Schlüssel für Sicherungen, Archive und Geheimnisse (LLH-2638, ADR-0190).
//!
//! Zwei Sorten: **pq** (`age1pq1…` / `AGE-SECRET-KEY-PQ-1…`, hybrid ML-KEM-768 + X25519, sicher
//! gegen künftige Quantenrechner, solange eines der beiden Verfahren hält) und **klassisch**
//! (`age1…` / `AGE-SECRET-KEY-1…`, X25519). Neue Schlüssel sind pq. Klassische nimmt der Hub bis
//! zur 1.0.0 weiter an und warnt; danach liest er sie nur noch (age-Feature `legacy-decrypt`).
//!
//! age verschlüsselt eine Datei nie an beide Sorten zugleich (sonst wäre der Quantenschutz
//! wertlos, `EncryptError::IncompatibleRecipients`); wer mehrere Empfänger nimmt, prüft mit
//! [`einheitlich`]. Alle Stellen laufen über diese Typen, damit die Abkündigung von X25519 in
//! age 0.13 genau hier steht und nicht an jeder Fundstelle.

// Die klassische Sorte ist in age 0.13 abgekündigt; hier, und nur hier, bewusst.
#![allow(deprecated)]

use std::collections::HashSet;
use std::fmt;
use std::str::FromStr;

use crate::wire_enum::wire_enum;
use age::secrecy::SecretString;
use age_core::format::{FileKey, Stanza};
use serde::Serialize;
use utoipa::ToSchema;

wire_enum! {
    /// Die Sorte eines Schlüssels. Wire == `as_str()`.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, ToSchema)]
    pub enum Sorte {
        /// Hybrid ML-KEM-768 + X25519 (`age1pq1…`).
        Pq => "pq",
        /// X25519 (`age1…`), nicht sicher gegen künftige Quantenrechner.
        Klassisch => "klassisch",
    }
}

/// Öffentlicher age-Schlüssel (`age1pq1…` oder `age1…`).
#[derive(Clone, PartialEq, Eq)]
pub enum Empfaenger {
    Pq(age::pq::Recipient),
    Klassisch(age::x25519::Recipient),
}

impl Empfaenger {
    pub fn sorte(&self) -> Sorte {
        match self {
            Empfaenger::Pq(_) => Sorte::Pq,
            Empfaenger::Klassisch(_) => Sorte::Klassisch,
        }
    }

    pub fn ist_pq(&self) -> bool {
        self.sorte() == Sorte::Pq
    }
}

impl FromStr for Empfaenger {
    type Err = &'static str;

    /// Liest beide Sorten; das Präfix entscheidet (`age1pq1` vor `age1`).
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        let s = s.trim();
        if s.to_ascii_lowercase().starts_with("age1pq1") {
            s.parse().map(Empfaenger::Pq)
        } else {
            s.parse().map(Empfaenger::Klassisch)
        }
    }
}

impl fmt::Display for Empfaenger {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Empfaenger::Pq(r) => r.fmt(f),
            Empfaenger::Klassisch(r) => r.fmt(f),
        }
    }
}

impl fmt::Debug for Empfaenger {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{self}")
    }
}

impl age::Recipient for Empfaenger {
    fn wrap_file_key(
        &self,
        file_key: &FileKey,
    ) -> Result<(Vec<Stanza>, HashSet<String>), age::EncryptError> {
        match self {
            Empfaenger::Pq(r) => r.wrap_file_key(file_key),
            Empfaenger::Klassisch(r) => r.wrap_file_key(file_key),
        }
    }
}

/// Privater age-Schlüssel (`AGE-SECRET-KEY-PQ-1…` oder `AGE-SECRET-KEY-1…`). `Debug` zeigt ihn
/// nie.
#[derive(Clone)]
pub enum Identitaet {
    Pq(age::pq::Identity),
    Klassisch(age::x25519::Identity),
}

impl Identitaet {
    pub fn sorte(&self) -> Sorte {
        match self {
            Identitaet::Pq(_) => Sorte::Pq,
            Identitaet::Klassisch(_) => Sorte::Klassisch,
        }
    }

    /// Der Schlüssel in der Form von `age-keygen` (Großbuchstaben).
    pub fn to_string(&self) -> SecretString {
        match self {
            Identitaet::Pq(i) => i.to_string(),
            Identitaet::Klassisch(i) => i.to_string(),
        }
    }

    /// Der öffentliche Schlüssel dazu.
    pub fn to_public(&self) -> Empfaenger {
        match self {
            Identitaet::Pq(i) => Empfaenger::Pq(i.to_public()),
            Identitaet::Klassisch(i) => Empfaenger::Klassisch(i.to_public()),
        }
    }
}

impl fmt::Debug for Identitaet {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Identitaet({}, ***)", self.sorte().as_str())
    }
}

impl FromStr for Identitaet {
    type Err = &'static str;

    /// Liest beide Sorten; das Präfix entscheidet (`AGE-SECRET-KEY-PQ-1` vor `AGE-SECRET-KEY-1`).
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        let s = s.trim();
        if s.to_ascii_uppercase().starts_with("AGE-SECRET-KEY-PQ-1") {
            s.parse().map(Identitaet::Pq)
        } else {
            s.parse().map(Identitaet::Klassisch)
        }
    }
}

impl age::Identity for Identitaet {
    fn unwrap_stanza(&self, stanza: &Stanza) -> Option<Result<FileKey, age::DecryptError>> {
        match self {
            Identitaet::Pq(i) => i.unwrap_stanza(stanza),
            Identitaet::Klassisch(i) => i.unwrap_stanza(stanza),
        }
    }

    fn unwrap_stanzas(&self, stanzas: &[Stanza]) -> Option<Result<FileKey, age::DecryptError>> {
        match self {
            Identitaet::Pq(i) => i.unwrap_stanzas(stanzas),
            Identitaet::Klassisch(i) => i.unwrap_stanzas(stanzas),
        }
    }
}

/// Zwei eigene Schlüssel im Übergang bis 1.0.0 (LLH-2638): der pq-Schlüssel und der klassische,
/// den heutige Gegenüber noch erwarten. Öffnet, was an einen der beiden ging; pq zuerst.
pub struct Schluesselpaar {
    pub pq: Identitaet,
    pub klassisch: Identitaet,
}

impl std::fmt::Debug for Schluesselpaar {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Schluesselpaar(***)")
    }
}

impl age::Identity for Schluesselpaar {
    fn unwrap_stanza(&self, stanza: &Stanza) -> Option<Result<FileKey, age::DecryptError>> {
        self.pq
            .unwrap_stanza(stanza)
            .or_else(|| self.klassisch.unwrap_stanza(stanza))
    }

    fn unwrap_stanzas(&self, stanzas: &[Stanza]) -> Option<Result<FileKey, age::DecryptError>> {
        self.pq
            .unwrap_stanzas(stanzas)
            .or_else(|| self.klassisch.unwrap_stanzas(stanzas))
    }
}

/// Erzeugt einen neuen pq-Schlüssel (`AGE-SECRET-KEY-PQ-1…`).
pub fn neue_identitaet() -> Identitaet {
    Identitaet::Pq(age::pq::Identity::generate())
}

/// Erzeugt einen klassischen X25519-Schlüssel. Nur für den Übergang bis 1.0.0: der
/// Instanzschlüssel für Kontogeheimnisse, den heutige Gegenüber noch erwarten, und Tests des
/// Übergangs.
pub fn neue_klassische_identitaet() -> Identitaet {
    Identitaet::Klassisch(age::x25519::Identity::generate())
}

/// age nimmt pq- und klassische Empfänger nie in einer Datei. Mischt die Liste beide Sorten,
/// kommt ein Fehlertext ohne die Schlüssel selbst; sonst die gemeinsame Sorte (`None`: leer).
pub fn einheitlich<'a>(
    empfaenger: impl IntoIterator<Item = &'a Empfaenger>,
) -> Result<Option<Sorte>, &'static str> {
    let mut sorte = None;
    for e in empfaenger {
        match sorte {
            None => sorte = Some(e.sorte()),
            Some(s) if s != e.sorte() => {
                return Err(
                    "pq-Schlüssel (age1pq1…) und klassische (age1…) lassen sich nicht \
                            mischen: age verschlüsselt eine Datei nur an eine Sorte. Alle \
                            Schlüssel als pq erzeugen (age-keygen -pq)",
                );
            }
            Some(_) => {}
        }
    }
    Ok(sorte)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Das Paar öffnet, was an einen der beiden ging, und nichts Fremdes.
    #[test]
    fn schluesselpaar_oeffnet_beide_sorten() {
        let paar = Schluesselpaar {
            pq: neue_identitaet(),
            klassisch: neue_klassische_identitaet(),
        };
        for an in [paar.pq.to_public(), paar.klassisch.to_public()] {
            let c = age::encrypt(&an, b"geheim").unwrap();
            assert_eq!(age::decrypt(&paar, &c).unwrap(), b"geheim");
        }
        let fremd = age::encrypt(&neue_identitaet().to_public(), b"x").unwrap();
        assert!(age::decrypt(&paar, &fremd).is_err());
        assert!(!format!("{paar:?}").contains("AGE-SECRET"));
    }
    use age::secrecy::ExposeSecret;

    #[test]
    fn neue_identitaet_ist_pq_und_liest_sich_zurueck() {
        let i = neue_identitaet();
        assert_eq!(i.sorte(), Sorte::Pq);
        let text = i.to_string();
        assert!(text.expose_secret().starts_with("AGE-SECRET-KEY-PQ-1"));
        let zurueck: Identitaet = text.expose_secret().parse().unwrap();
        assert_eq!(zurueck.to_public(), i.to_public());
        let oeffentlich = i.to_public().to_string();
        assert!(oeffentlich.starts_with("age1pq1"), "{oeffentlich}");
        assert!(
            oeffentlich.len() > 1900,
            "pq-Empfänger sind lang: {}",
            oeffentlich.len()
        );
        let e: Empfaenger = oeffentlich.parse().unwrap();
        assert!(e.ist_pq());
    }

    #[test]
    fn klassisch_liest_sich_weiter() {
        let i = neue_klassische_identitaet();
        let text = i.to_string();
        let zurueck: Identitaet = text.expose_secret().parse().unwrap();
        assert_eq!(zurueck.sorte(), Sorte::Klassisch);
        let e: Empfaenger = i.to_public().to_string().parse().unwrap();
        assert_eq!(e.sorte(), Sorte::Klassisch);
    }

    #[test]
    fn beide_sorten_ver_und_entschluesseln() {
        for i in [neue_identitaet(), neue_klassische_identitaet()] {
            let chiffrat = age::encrypt(&i.to_public(), b"geheim").unwrap();
            assert_eq!(age::decrypt(&i, &chiffrat).unwrap(), b"geheim");
        }
    }

    #[test]
    fn fremder_schluessel_oeffnet_nichts() {
        let a = neue_identitaet();
        let b = neue_identitaet();
        let chiffrat = age::encrypt(&a.to_public(), b"geheim").unwrap();
        assert!(age::decrypt(&b, &chiffrat).is_err());
    }

    #[test]
    fn mischen_ist_fehler() {
        let pq = neue_identitaet().to_public();
        let kl = neue_klassische_identitaet().to_public();
        assert_eq!(einheitlich([&pq, &pq]), Ok(Some(Sorte::Pq)));
        assert_eq!(einheitlich([&kl]), Ok(Some(Sorte::Klassisch)));
        assert_eq!(einheitlich(std::iter::empty()), Ok(None));
        assert!(einheitlich([&pq, &kl]).is_err());
        // age selbst lehnt es ebenso ab: die Regel oben ist kein Ersatz, nur der klare Text.
        let gemischt = [&pq as &dyn age::Recipient, &kl as &dyn age::Recipient];
        assert!(age::Encryptor::with_recipients(gemischt.into_iter()).is_err());
    }

    #[test]
    fn unsinn_ist_kein_schluessel() {
        assert!("age1kaputt".parse::<Empfaenger>().is_err());
        assert!("age1pq1kaputt".parse::<Empfaenger>().is_err());
        assert!("AGE-SECRET-KEY-PQ-1KAPUTT".parse::<Identitaet>().is_err());
        assert!(format!("{:?}", neue_identitaet()).contains("***"));
    }
}
