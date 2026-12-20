//! Nachholen von Einträgen der Zugangsspuren (LLH-2629,
//! [ADR-0188](../../docs/architektur/entscheidungen/ADR-0188-ein-eintrag-der-zugangsspur-wird-nachgeholt-wenn-die-datenbank-beim-schreiben-klemmt.md)).
//!
//! Anmelde- und Admin-Spur schlagen nie nach außen durch: eine Anmeldung oder Kontosperre soll
//! nicht an einer klemmenden Tabelle scheitern. Bis LLH-2629 hieß das, dass der Eintrag fehlte,
//! sobald sein INSERT scheiterte. Jetzt übernimmt [`Nachholer`] den fertigen Eintrag und
//! versucht es im Hintergrund wieder, mit wachsendem Abstand bis zur Frist ([`TAKT`]). Der
//! Zeitpunkt steht schon im Eintrag: er ist der des Ereignisses, nicht der des Schreibens.
//!
//! Verloren geht ein Eintrag nur noch, wenn schon [`GRENZE`] Einträge warten, wenn die Frist
//! abläuft oder wenn der Server endet und auch der letzte Versuch scheitert. Jeder dieser Fälle
//! hinterlässt je Eintrag eine `error!`-Zeile „verloren“; still verschwindet keiner. Nur ein
//! Absturz des Prozesses (kein geordnetes Ende) nimmt wartende Einträge ohne diese Zeile mit; die
//! Warnung beim ersten Fehlschlag steht dann trotzdem im Log.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock};
use std::time::Duration;

use sqlx::SqlitePool;
use tokio::sync::watch;
use tokio::task::JoinHandle;

use crate::auth::admin_audit::AdminZeile;
use crate::auth::audit::AnmeldeZeile;

/// Abstand der Versuche und Frist.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Takt {
    /// Abstand vor dem ersten Nachholversuch; danach verdoppelt bis [`Takt::hoechster`].
    pub erster: Duration,
    pub hoechster: Duration,
    /// Wie lange nach dem ersten Fehlschlag noch versucht wird.
    pub frist: Duration,
}

/// Takt des Servers: 1 s, 2 s, 4 s … höchstens 60 s, bis 24 Stunden nach dem Fehlschlag. Wer die
/// Datenbank so lange nicht beschreiben kann, hat ein größeres Problem als die Spur.
pub(crate) const TAKT: Takt = Takt {
    erster: Duration::from_secs(1),
    hoechster: Duration::from_secs(60),
    frist: Duration::from_secs(24 * 60 * 60),
};

/// Höchstzahl gleichzeitig wartender Einträge. Ein Eintrag ist klein; die Grenze schützt den
/// Speicher, wenn die Datenbank lange klemmt und trotzdem viel geschieht.
pub(crate) const GRENZE: usize = 10_000;

/// Wie lange das Herunterfahren auf die letzten Versuche wartet: ein Versuch kann bis zum
/// `busy_timeout` (5 s) am Schreiben hängen.
pub const ENDE_FRIST: Duration = Duration::from_secs(10);

/// Ein Eintrag einer der beiden Spuren, fertig zum Einfügen.
#[derive(Debug, Clone)]
pub(crate) enum Zeile {
    Anmeldung(AnmeldeZeile),
    Admin(AdminZeile),
}

impl Zeile {
    async fn einfuegen(&self, pool: &SqlitePool) -> Result<(), sqlx::Error> {
        match self {
            Zeile::Anmeldung(z) => z.einfuegen(pool).await,
            Zeile::Admin(z) => z.einfuegen(pool).await,
        }
    }

    fn spur(&self) -> &'static str {
        match self {
            Zeile::Anmeldung(_) => "anmeldung",
            Zeile::Admin(_) => "admin",
        }
    }

    /// Ereignis bzw. Aktion.
    fn was(&self) -> &'static str {
        match self {
            Zeile::Anmeldung(z) => z.ereignis.as_str(),
            Zeile::Admin(z) => z.aktion.as_str(),
        }
    }

    fn zeitpunkt(&self) -> &str {
        match self {
            Zeile::Anmeldung(z) => &z.zeitpunkt,
            Zeile::Admin(z) => &z.zeitpunkt,
        }
    }

    /// Konto des Eintrags (angemeldetes bzw. handelndes), für die Logzeile; nie ein Name.
    fn konto_id(&self) -> Option<i64> {
        match self {
            Zeile::Anmeldung(z) => z.benutzer_id,
            Zeile::Admin(z) => z.akteur_id,
        }
    }
}

/// Wie ein übernommener Eintrag endet.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Ausgang {
    Nachgeholt,
    Verloren(Verlust),
}

/// Warum ein Eintrag verloren ging.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Verlust {
    /// Schon [`GRENZE`] Einträge warteten.
    Grenze,
    /// Die Frist ist abgelaufen.
    Frist,
    /// Der Server endet, und auch der letzte Versuch scheiterte.
    Ende,
}

impl Verlust {
    fn als_text(self) -> &'static str {
        match self {
            Verlust::Grenze => "zu viele wartende Einträge",
            Verlust::Frist => "Frist abgelaufen",
            Verlust::Ende => "Server beendet",
        }
    }
}

/// Hält die wartenden Einträge. Im Server gibt es einen ([`schreiben`]); Tests bauen sich einen
/// eigenen mit kurzem Takt, damit sich Läufe im selben Testprogramm nicht stören.
pub(crate) struct Nachholer {
    takt: Takt,
    grenze: usize,
    wartend: AtomicUsize,
    ende: watch::Sender<bool>,
}

static SERVER: LazyLock<Arc<Nachholer>> = LazyLock::new(|| Nachholer::neu(TAKT, GRENZE));

/// Schreibt `zeile`; scheitert das, holt der Server sie nach. Einziger Schreibweg der beiden
/// Spuren außerhalb einer Transaktion (`audit::schreibe`, `admin_audit::schreibe`,
/// `admin_audit::schreibe_ohne_akteur`).
pub(crate) async fn schreiben(pool: &SqlitePool, zeile: Zeile) {
    SERVER.schreiben(pool, zeile).await;
}

/// Beim Herunterfahren vor dem Schließen des Pools: jeder wartende Eintrag bekommt sofort einen
/// letzten Versuch; gewartet wird höchstens `frist`. Was danach noch wartet oder scheitert,
/// meldet sich als verloren.
pub async fn zum_ende(frist: Duration) {
    SERVER.zum_ende(frist).await;
}

impl Nachholer {
    pub(crate) fn neu(takt: Takt, grenze: usize) -> Arc<Nachholer> {
        Arc::new(Nachholer {
            takt,
            grenze,
            wartend: AtomicUsize::new(0),
            ende: watch::Sender::new(false),
        })
    }

    /// Wie viele Einträge gerade warten.
    pub(crate) fn wartend(&self) -> usize {
        self.wartend.load(Ordering::SeqCst)
    }

    /// Schreibt `zeile` sofort; scheitert das, übernimmt [`Nachholer::uebernehmen`]. Liefert den
    /// Lauf des Nachholens, falls es einen gibt (für Tests).
    pub(crate) async fn schreiben(
        self: &Arc<Self>,
        pool: &SqlitePool,
        zeile: Zeile,
    ) -> Option<JoinHandle<Ausgang>> {
        match zeile.einfuegen(pool).await {
            Ok(()) => None,
            Err(e) => self.uebernehmen(pool, zeile, &e),
        }
    }

    /// Übernimmt einen Eintrag, dessen erster Versuch mit `fehler` scheiterte.
    fn uebernehmen(
        self: &Arc<Self>,
        pool: &SqlitePool,
        zeile: Zeile,
        fehler: &sqlx::Error,
    ) -> Option<JoinHandle<Ausgang>> {
        if *self.ende.borrow() {
            verloren(&zeile, Verlust::Ende, Some(fehler));
            return None;
        }
        let angenommen = self
            .wartend
            .try_update(Ordering::SeqCst, Ordering::SeqCst, |n| {
                (n < self.grenze).then_some(n + 1)
            })
            .is_ok();
        if !angenommen {
            verloren(&zeile, Verlust::Grenze, Some(fehler));
            return None;
        }
        tracing::warn!(
            spur = zeile.spur(),
            was = zeile.was(),
            zeitpunkt = zeile.zeitpunkt(),
            konto_id = ?zeile.konto_id(),
            "Zugangsprotokoll-Eintrag konnte nicht geschrieben werden, wird nachgeholt: {fehler}"
        );
        // Die Wache entsteht vor dem Start: wird der Lauf abgebrochen, bevor er beginnt, meldet
        // sie den Eintrag trotzdem.
        let wache = Wache {
            nachholer: Arc::clone(self),
            zeile,
            erledigt: false,
        };
        let nachholer = Arc::clone(self);
        let pool = pool.clone();
        Some(tokio::spawn(
            async move { nachholer.lauf(&pool, wache).await },
        ))
    }

    async fn lauf(&self, pool: &SqlitePool, mut wache: Wache) -> Ausgang {
        let beginn = tokio::time::Instant::now();
        let mut abstand = self.takt.erster;
        let mut ende = self.ende.subscribe();
        loop {
            let letzter = tokio::select! {
                () = tokio::time::sleep(abstand) => false,
                _ = ende.wait_for(|e| *e) => true,
            };
            let ausgang = match wache.zeile.einfuegen(pool).await {
                Ok(()) => {
                    tracing::info!(
                        spur = wache.zeile.spur(),
                        was = wache.zeile.was(),
                        zeitpunkt = wache.zeile.zeitpunkt(),
                        "Zugangsprotokoll-Eintrag nachgeholt"
                    );
                    Some(Ausgang::Nachgeholt)
                }
                Err(e) => {
                    let verlust = if letzter || *ende.borrow() {
                        Some(Verlust::Ende)
                    } else if beginn.elapsed() >= self.takt.frist {
                        Some(Verlust::Frist)
                    } else {
                        None
                    };
                    verlust.map(|v| {
                        verloren(&wache.zeile, v, Some(&e));
                        Ausgang::Verloren(v)
                    })
                }
            };
            if let Some(ausgang) = ausgang {
                wache.erledigt = true;
                return ausgang;
            }
            abstand = (abstand * 2).min(self.takt.hoechster);
        }
    }

    pub(crate) async fn zum_ende(&self, frist: Duration) {
        self.ende.send_replace(true);
        let bis = tokio::time::Instant::now() + frist;
        while self.wartend() > 0 && tokio::time::Instant::now() < bis {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }
}

/// Zählt einen wartenden Eintrag und meldet ihn als verloren, wenn sein Lauf endet, ohne ihn
/// erledigt zu haben: etwa wenn die Laufzeit beim Herunterfahren den Lauf abbricht.
struct Wache {
    nachholer: Arc<Nachholer>,
    zeile: Zeile,
    erledigt: bool,
}

impl Drop for Wache {
    fn drop(&mut self) {
        if !self.erledigt {
            verloren(&self.zeile, Verlust::Ende, None);
        }
        self.nachholer.wartend.fetch_sub(1, Ordering::SeqCst);
    }
}

fn verloren(zeile: &Zeile, verlust: Verlust, fehler: Option<&sqlx::Error>) {
    tracing::error!(
        spur = zeile.spur(),
        was = zeile.was(),
        zeitpunkt = zeile.zeitpunkt(),
        konto_id = ?zeile.konto_id(),
        grund = verlust.als_text(),
        fehler = ?fehler.map(ToString::to_string),
        "Zugangsprotokoll-Eintrag verloren"
    );
}

#[cfg(test)]
mod tests;
