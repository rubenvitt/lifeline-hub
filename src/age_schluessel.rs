//! Klassische X25519-Schlüssel für age (Backups, Archive, Geheimnisse der Adapter).
//!
//! age 0.13 kündigt X25519-Empfänger und `Identity::generate` ab: sie sind nicht sicher gegen
//! künftige Quantenrechner, neue Empfänger sollen `age::pq` nutzen, bestehende bleiben aus
//! Kompatibilität. Die Schlüssel der Betreiber (`--backup-empfaenger`, Archiv-Empfänger der Orgs)
//! sind X25519; der Umstieg ist eine eigene Entscheidung (LLH-2638). Bis dahin laufen alle
//! Stellen über diesen Alias und diese Funktion, damit die Abkündigung genau hier steht und nicht
//! an jeder Fundstelle als Warnung.

/// Öffentlicher X25519-Empfänger (`age1…`).
#[allow(deprecated)]
pub type Empfaenger = age::x25519::Recipient;

/// Erzeugt eine neue X25519-Identität (`AGE-SECRET-KEY-1…`).
#[allow(deprecated)]
pub fn neue_identitaet() -> age::x25519::Identity {
    age::x25519::Identity::generate()
}
