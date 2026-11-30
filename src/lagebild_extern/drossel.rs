//! Drossel der Abrufe je Link (LLH-2197, GER-06): höchstens [`ABRUFE_JE_MINUTE`] Abrufe je
//! [`FENSTER`] und Freigabe; darüber antwortet die Route mit 429 und vermerkt nichts.
//!
//! Die Seite fragt alle 30 Sekunden nach; die Grenze trägt also rund 60 gleichzeitig offene
//! Seiten eines Links. Gezählt wird je Schlüssel (sein SHA-256), nicht je Nummer der Freigabe:
//! die Nummer ist je Datenbank klein und gleich, der Zähler aber prozessweit.
//!
//! **Die Tabelle ist begrenzt:** Einträge entstehen nur für wirksame Freigaben, die allein die
//! Einsatzleitung anlegt; ein Fremder legt keine an. Ab [`AUFRAEUM_SCHWELLE`] Einträgen räumt ein
//! neuer die abgelaufenen Fenster weg (höchstens alle [`AUFRAEUM_PAUSE`]), wie in
//! `auth::start_drossel`.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use super::ABRUFE_JE_MINUTE;

/// Zählfenster.
pub const FENSTER: Duration = Duration::from_secs(60);

const AUFRAEUM_SCHWELLE: usize = 1_024;
const AUFRAEUM_PAUSE: Duration = Duration::from_secs(1);

struct Fenster {
    beginn: Instant,
    anzahl: u32,
}

impl Fenster {
    fn laeuft(&self, jetzt: Instant) -> bool {
        jetzt.saturating_duration_since(self.beginn) < FENSTER
    }
}

#[derive(Default)]
struct Tabelle {
    links: HashMap<String, Fenster>,
    naechste_raeumung: Option<Instant>,
}

impl Tabelle {
    /// Zählt einen Abruf des Links; `false`, wenn sein Fenster schon voll ist (dann zählt er
    /// nicht mit).
    fn abruf(&mut self, schluessel_hash: &str, jetzt: Instant) -> bool {
        if !self.links.contains_key(schluessel_hash)
            && self.links.len() >= AUFRAEUM_SCHWELLE
            && self.naechste_raeumung.is_none_or(|t| jetzt >= t)
        {
            self.links.retain(|_, f| f.laeuft(jetzt));
            self.naechste_raeumung = Some(jetzt + AUFRAEUM_PAUSE);
        }
        let fenster = self
            .links
            .entry(schluessel_hash.to_string())
            .or_insert(Fenster {
                beginn: jetzt,
                anzahl: 0,
            });
        if !fenster.laeuft(jetzt) {
            *fenster = Fenster {
                beginn: jetzt,
                anzahl: 0,
            };
        }
        if fenster.anzahl >= ABRUFE_JE_MINUTE {
            return false;
        }
        fenster.anzahl += 1;
        true
    }
}

/// Prozessweit statt in `AppState`, wie `auth::start_drossel`.
static ABRUFE: LazyLock<Mutex<Tabelle>> = LazyLock::new(|| Mutex::new(Tabelle::default()));

/// Zählt einen Abruf über den Link mit diesem Schlüssel-Hash; `false` heißt: abweisen (429).
///
/// Synchron: der `MutexGuard` darf kein `.await` überleben, sonst wird der Handler `!Send`.
pub fn abruf_erlaubt(schluessel_hash: &str) -> bool {
    ABRUFE
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .abruf(schluessel_hash, Instant::now())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn erlaubt_bis_zur_grenze_und_weist_dann_ab() {
        let mut t = Tabelle::default();
        let jetzt = Instant::now();
        for n in 0..ABRUFE_JE_MINUTE {
            assert!(t.abruf("a", jetzt), "Abruf {n}");
        }
        assert!(!t.abruf("a", jetzt));
        assert!(t.abruf("b", jetzt), "andere Links bleiben frei");
    }

    #[test]
    fn nach_dem_fenster_ist_der_link_wieder_frei() {
        let mut t = Tabelle::default();
        let jetzt = Instant::now();
        for _ in 0..=ABRUFE_JE_MINUTE {
            t.abruf("a", jetzt);
        }
        assert!(!t.abruf("a", jetzt + FENSTER - Duration::from_millis(1)));
        assert!(t.abruf("a", jetzt + FENSTER));
    }

    #[test]
    fn abgelaufene_fenster_werden_geraeumt() {
        let mut t = Tabelle::default();
        let start = Instant::now();
        for welle in 0..3u32 {
            let jetzt = start + FENSTER * welle;
            for n in 0..AUFRAEUM_SCHWELLE {
                t.abruf(&format!("{welle}-{n}"), jetzt);
            }
            assert!(t.links.len() <= AUFRAEUM_SCHWELLE, "Welle {welle}");
        }
    }
}
