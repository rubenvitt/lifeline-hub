//! Kern der Bibliothek (LLH-2692, ADR-0204): Fehler, Datenbank, Transaktionen, Zeit und die
//! Grundbausteine, auf denen jedes Fachmodul steht. Unterste Schicht: kein Modul hier verweist
//! auf ein Modul darüber, Cargo erzwingt das. Das Paket `lifeline-hub` gibt jedes Modul unter
//! seinem alten Namen weiter (`pub use lifeline_kern::error;`).

pub mod age_schluessel;
pub mod ausgehend;
pub mod basis32;
pub mod cache_db;
pub mod db;
pub mod error;
pub mod extract;
pub mod feld_cas;
pub mod http_begrenzt;
pub mod katalog;
pub mod log_drossel;
pub mod owner_only;
#[cfg(any(test, feature = "testhilfen"))]
pub mod quellwurzeln;
pub mod storno;
#[cfg(any(test, feature = "testhilfen"))]
pub mod test_log;
pub mod tx;
pub mod uhrzeit;
pub mod wire_enum;
pub mod zeit;
