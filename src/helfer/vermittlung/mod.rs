//! Vermittlung der Helfergeräte vom Hub an das ELW (LLH-2392, ADR-0153): Der Hub reicht Anmeldung,
//! Ziel, „Ich bin raus“ und Position über die Instanzkopplung an das ELW weiter, das den Einsatz
//! führt. Hier der Schalter der Fähigkeit `helfer_vermittlung`.

use std::sync::atomic::{AtomicBool, Ordering};

static AKTIV: AtomicBool = AtomicBool::new(true);

/// Ob diese Instanz die Fähigkeit `helfer_vermittlung` beim Melden nennt und verarbeitet: immer,
/// außer ein Test stellt eine ältere Version nach ([`helfer_vermittlung_fuer_tests`]).
pub fn is_aktiv() -> bool {
    AKTIV.load(Ordering::Relaxed)
}

/// Test-Hook: lässt diese Instanz wie eine ältere Version auftreten (`false`): sie nennt die
/// Fähigkeit nicht, verarbeitet keine Helferfelder und quittiert nichts. Prozessweit für jede
/// Instanz, also nur in einem Test-Binary mit nacheinander laufenden Tests aufrufen. Nicht
/// `cfg(test)`, kein Aufrufer im Produktcode.
#[doc(hidden)]
pub fn helfer_vermittlung_fuer_tests(an: bool) {
    AKTIV.store(an, Ordering::Relaxed);
}
