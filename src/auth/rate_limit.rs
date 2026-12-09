//! Rate-Limit für fehlgeschlagene Anmeldeversuche (LFH-249, LFH-793).
//!
//! In-code statt Fremd-Crate, um keinen neuen Abhängigkeitsbaum hereinzuholen.
//!
//! Bewusst großzügig: eine ganze Wache kann hinter einer NAT-IP hängen, und ein Aussperren im
//! Einsatz ist ein echter Betriebsschaden. Deshalb zählen nur Fehlversuche, [`MAX_FEHLVERSUCHE`]
//! je [`FENSTER`] und Quelle, und die Sperre läuft von selbst aus. Die Spur der Fehlversuche
//! steht zusätzlich in `auth_audit`.
//!
//! **Ein Erfolg räumt nur die Fehlversuche gegen das eigene Konto** (LFH-793). Wer sich
//! vertippt und dann anmeldet, nimmt seine Versuche mit, damit eine NAT-Quelle nicht schneller
//! gesperrt wird. Versuche gegen andere Konten bleiben stehen: räumte der Erfolg die ganze
//! Quelle, setzte ein Innentäter die Sperre nach neun fremden Passwörtern mit dem eigenen Konto
//! zurück. Versuche ohne bekanntes Ziel (ein unbekannter Code der Mac-App) räumt kein Erfolg.
//! Bewusst **keine** Sperre je Konto über alle Quellen: sie sperrte das Konto für jeden, der
//! seinen Namen kennt.
//!
//! **Je Quelle bleiben die ältesten [`MAX_FEHLVERSUCHE`] Versuche.** Gleichzeitige Anfragen kommen
//! alle an der Sperrprüfung vorbei, bevor ihr Fehlversuch zählt. Behielte die Tabelle die
//! jüngsten, verdrängte ein Schwall eigener Fehlversuche die fremden, und der eigene Erfolg
//! räumte danach die ganze Quelle.
//!
//! **Die Sperre gehört den Anmeldewegen von Menschen** (Passwort, Passkey, zweiter Faktor,
//! Passwortprüfung in der Sitzung). Wege ohne Konto zählen je Weg in [`code`] (AUTH-12),
//! Maschinen in [`maschine`]; keiner von ihnen füllt diese Sperre oder fragt sie ab.
//!
//! **Eine Quelle ist bei IPv6 ein /64, bei IPv4 die Einzeladresse** (LFH-866). Ein Anschluss
//! bekommt ein /64 und wechselt darin die Adresse nach Belieben; je Einzeladresse gezählt, käme
//! er mit Rotation an der Sperre vorbei. IPv4-gemappte Adressen (`::ffff:a.b.c.d`) zählen als
//! IPv4, sonst teilten alle IPv4-Clients hinter einem Dual-Stack-Socket ein /64. Gekürzt wird nur
//! der Schlüssel der Sperre: Log und `auth_audit` behalten die volle Adresse.
//!
//! **Die Tabelle ist begrenzt:** ab [`AUFRAEUM_SCHWELLE`] Quellen räumt ein neuer Eintrag die
//! abgelaufenen weg (höchstens alle [`AUFRAEUM_PAUSE`]), bei [`OBERGRENZE`] verdrängt er die
//! Quellen mit dem ältesten letzten Versuch auf [`NACH_VERDRAENGUNG`]. Sonst wüchse sie mit vielen
//! einmaligen Quelladressen (IPv6, Botnetz) bis zum Neustart.
//!
//! **Die Sperre meldet sich als Sammelzeile je Weg, über alle Quellen zusammen** (LFH-925,
//! LLH-2320). Eine gesperrte Quelle kostet den Server kein Hashing, wohl aber eine Logzeile je
//! Anfrage; ohne Drossel flutete ein Fremder damit das Journal. Eine Drossel je Quelle reichte
//! nicht: wer viele Quellen hat (ein IPv6-/48 sind 65 536), sperrt jede und schreibt dann je
//! Quelle eine Zeile in der Minute. Der Weg zählt seine Abweisungen deshalb in einer
//! [`Sammelzeile`] und holt sich mit [`sperre_melden`] (bzw. `maschine::`, `instanz::`) die fällige
//! Zeile samt Zahl der gerade gesperrten Quellen. Die Sperre selbst bleibt je Quelle.

use std::collections::hash_map::RandomState;
use std::collections::HashMap;
use std::hash::BuildHasher;
use std::net::IpAddr;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use crate::log_drossel::Sammelzeile;

/// Erlaubte Fehlversuche je Quelle innerhalb von [`FENSTER`].
pub const MAX_FEHLVERSUCHE: usize = 10;

/// Beobachtungsfenster für Fehlversuche.
pub const FENSTER: Duration = Duration::from_secs(300);

/// Mindestabstand zweier gedrosselter Logzeilen je Kennung am Instanz-Eingang
/// (`instanz::extractor::reject`). Die Sperre einer Quelle meldet sich über eine [`Sammelzeile`]
/// (s. Modulkopf).
pub const MELDE_ABSTAND: Duration = Duration::from_secs(60);

/// Ab so vielen Quellen räumt ein neuer Eintrag die abgelaufenen weg.
const AUFRAEUM_SCHWELLE: usize = 1_024;

/// Mindestabstand zweier Aufräumläufe: ein Lauf geht über die ganze Tabelle, unter einer Flut
/// sonst bei jedem neuen Eintrag.
const AUFRAEUM_PAUSE: Duration = Duration::from_secs(1);

/// Harte Obergrenze der Quellen. Wer so viele Adressen hat, umgeht eine Sperre je Quelle
/// ohnehin; die Verdrängung schützt hier nur den Speicher.
const OBERGRENZE: usize = 10_000;

/// Auf so viele Quellen verdrängt ein Lauf, damit nicht jeder neue Eintrag die Tabelle absucht.
const NACH_VERDRAENGUNG: usize = OBERGRENZE - OBERGRENZE / 10;

/// Das Zielkonto eines Versuchs, als Hash des Benutzernamens: so belegt ein langer erfundener
/// Name keinen Speicher. Der Schlüssel ist je Prozess zufällig, also nicht vorab berechenbar.
type Konto = u64;

static KONTO_SCHLUESSEL: LazyLock<RandomState> = LazyLock::new(RandomState::new);

/// Gehasht wird kleingeschrieben (A–Z), wie die Suche vergleicht (`COLLATE NOCASE`, LFH-981):
/// sonst räumte ein Erfolg als `max` nicht die Fehlversuche derselben Quelle als `Max`.
fn konto(benutzername: &str) -> Konto {
    KONTO_SCHLUESSEL.hash_one(benutzername.to_ascii_lowercase())
}

struct Versuch {
    zeit: Instant,
    /// `None`: Ziel unbekannt, kein Erfolg räumt den Versuch.
    konto: Option<Konto>,
}

/// Der Schlüssel einer Quelle in der Tabelle (s. Modulkopf).
pub(crate) fn quelle(ip: IpAddr) -> IpAddr {
    match ip.to_canonical() {
        IpAddr::V6(v6) => IpAddr::V6((u128::from(v6) & !u128::from(u64::MAX)).into()),
        v4 => v4,
    }
}

/// Ein Eintrag der Tabelle: die Versuche einer Quelle.
#[derive(Default)]
struct Eintrag {
    versuche: Vec<Versuch>,
}

/// Eine fällige Sammelzeile über die Abweisungen gesperrter Quellen eines Wegs (LLH-2320).
#[derive(Debug, PartialEq, Eq)]
pub struct SperrMeldung {
    /// Abgewiesene Anfragen seit der letzten Zeile, über alle Quellen, einschließlich dieser.
    pub anzahl: u64,
    /// Sekunden seit der letzten Zeile (`0` bei der ersten).
    pub seit_s: u64,
    /// Gerade gesperrte Quellen der Tabelle des Wegs.
    pub quellen: usize,
}

/// Zählt eine Abweisung in `drossel`; ist die Zeile fällig, zählt `quellen` die gesperrten.
fn melden(drossel: &Sammelzeile, quellen: impl FnOnce() -> usize) -> Option<SperrMeldung> {
    let faellig = drossel.zaehlen()?;
    Some(SperrMeldung {
        anzahl: faellig.anzahl,
        seit_s: faellig.seit_s,
        quellen: quellen(),
    })
}

fn laeuft(v: &Versuch, jetzt: Instant, fenster: Duration) -> bool {
    jetzt.saturating_duration_since(v.zeit) < fenster
}

/// Fehlversuche je Quelle ([`quelle`]). Die Zeit kommt von außen, damit Tests das Fenster ohne
/// Warten überspringen.
struct Tabelle {
    quellen: HashMap<IpAddr, Eintrag>,
    /// Frühester Zeitpunkt des nächsten Aufräumlaufs.
    naechste_raeumung: Option<Instant>,
    /// Versuche je Quelle bis zur Sperre und ihr Fenster; die Anmeldesperre nimmt
    /// [`MAX_FEHLVERSUCHE`] je [`FENSTER`].
    max: usize,
    fenster: Duration,
}

impl Default for Tabelle {
    fn default() -> Self {
        Self::mit(MAX_FEHLVERSUCHE, FENSTER)
    }
}

impl Tabelle {
    fn mit(max: usize, fenster: Duration) -> Self {
        Self {
            quellen: HashMap::new(),
            naechste_raeumung: None,
            max,
            fenster,
        }
    }

    fn ist_gesperrt(&mut self, ip: IpAddr, jetzt: Instant) -> bool {
        let ip = quelle(ip);
        let Some(eintrag) = self.quellen.get_mut(&ip) else {
            return false;
        };
        let fenster = self.fenster;
        eintrag.versuche.retain(|v| laeuft(v, jetzt, fenster));
        if eintrag.versuche.is_empty() {
            self.quellen.remove(&ip);
            return false;
        }
        eintrag.versuche.len() >= self.max
    }

    /// Quellen, die gerade gesperrt sind. Geht über die ganze Tabelle (höchstens [`OBERGRENZE`]);
    /// deshalb nur, wenn eine Sammelzeile fällig ist.
    fn gesperrte_quellen(&self, jetzt: Instant) -> usize {
        self.quellen
            .values()
            .filter(|e| {
                e.versuche
                    .iter()
                    .filter(|v| laeuft(v, jetzt, self.fenster))
                    .count()
                    >= self.max
            })
            .count()
    }

    fn fehlversuch(&mut self, ip: IpAddr, konto: Option<Konto>, jetzt: Instant) {
        let ip = quelle(ip);
        let (max, fenster) = (self.max, self.fenster);
        if !self.quellen.contains_key(&ip) && self.quellen.len() >= AUFRAEUM_SCHWELLE {
            if self.naechste_raeumung.is_none_or(|t| jetzt >= t) {
                self.quellen.retain(|_, eintrag| {
                    eintrag.versuche.retain(|v| laeuft(v, jetzt, fenster));
                    !eintrag.versuche.is_empty()
                });
                self.naechste_raeumung = Some(jetzt + AUFRAEUM_PAUSE);
            }
            if self.quellen.len() >= OBERGRENZE {
                self.aelteste_verdraengen();
            }
        }
        let versuche = &mut self.quellen.entry(ip).or_default().versuche;
        versuche.retain(|v| laeuft(v, jetzt, fenster));
        // Über der Schwelle zählt nichts mehr dazu; die ältesten bleiben (s. Modulkopf).
        if versuche.len() < max {
            versuche.push(Versuch { zeit: jetzt, konto });
        }
    }

    /// Verdrängt die Quellen mit dem ältesten letzten Versuch, bis [`NACH_VERDRAENGUNG`] bleiben.
    fn aelteste_verdraengen(&mut self) {
        let zuviel = self.quellen.len().saturating_sub(NACH_VERDRAENGUNG);
        if zuviel == 0 {
            return;
        }
        let mut nach_alter: Vec<(Option<Instant>, IpAddr)> = self
            .quellen
            .iter()
            .map(|(ip, eintrag)| (eintrag.versuche.last().map(|v| v.zeit), *ip))
            .collect();
        nach_alter.select_nth_unstable_by_key(zuviel - 1, |(zeit, _)| *zeit);
        for (_, ip) in &nach_alter[..zuviel] {
            self.quellen.remove(ip);
        }
    }

    fn erfolg(&mut self, ip: IpAddr, konto: Konto) {
        let ip = quelle(ip);
        let Some(eintrag) = self.quellen.get_mut(&ip) else {
            return;
        };
        eintrag.versuche.retain(|v| v.konto != Some(konto));
        if eintrag.versuche.is_empty() {
            self.quellen.remove(&ip);
        }
    }
}

/// Prozessweit statt in `AppState`, damit Test-Konstruktionen unberührt bleiben.
static FEHLVERSUCHE: LazyLock<Mutex<Tabelle>> = LazyLock::new(|| Mutex::new(Tabelle::default()));

fn tabelle() -> std::sync::MutexGuard<'static, Tabelle> {
    FEHLVERSUCHE.lock().unwrap_or_else(|e| e.into_inner())
}

/// Ist diese Quelle aktuell gesperrt?
///
/// Synchron: der `MutexGuard` darf kein `.await` überleben, sonst wird der Handler `!Send`.
pub fn ist_gesperrt(ip: IpAddr) -> bool {
    tabelle().ist_gesperrt(ip, Instant::now())
}

/// Zählt die Abweisung einer gesperrten Quelle in der Sammelzeile des Wegs; `Some`, wenn der
/// Aufrufer jetzt die Zeile schreiben soll (s. Modulkopf).
pub fn sperre_melden(drossel: &Sammelzeile) -> Option<SperrMeldung> {
    melden(drossel, || tabelle().gesperrte_quellen(Instant::now()))
}

/// Vermerkt einen Fehlversuch der Quelle gegen `benutzername`; `None`, wenn das Ziel unbekannt
/// ist.
pub fn fehlversuch(ip: IpAddr, benutzername: Option<&str>) {
    tabelle().fehlversuch(ip, benutzername.map(konto), Instant::now());
}

/// Räumt nach erfolgreicher Anmeldung die Fehlversuche der Quelle gegen genau dieses Konto.
/// Versuche gegen andere Konten bleiben stehen (s. Modulkopf).
pub fn erfolg(ip: IpAddr, benutzername: &str) {
    tabelle().erfolg(ip, konto(benutzername));
}

/// Zähler für Maschinen (Maschinenzugang, ADR-0096): eine eigene Tabelle mit denselben Regeln
/// wie die Anmeldesperre, aber ohne Konto. Er zählt nur unbekannte Zugänge und gescheiterte
/// Einlösungen, nie eine falsche Uhr oder Signatur eines bekannten Zugangs. Sonst sperrte ein Gerät
/// mit falscher Uhr die ganze Wache hinter derselben NAT-Adresse aus. Er berührt die
/// Anmeldesperre nicht und sie ihn nicht (ADR-0120: die Sperre gehört den Anmeldewegen).
pub mod maschine {
    use super::{melden, Instant, IpAddr, LazyLock, Mutex, Sammelzeile, SperrMeldung, Tabelle};

    static FEHLVERSUCHE: LazyLock<Mutex<Tabelle>> =
        LazyLock::new(|| Mutex::new(Tabelle::default()));

    fn tabelle() -> std::sync::MutexGuard<'static, Tabelle> {
        FEHLVERSUCHE.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Ist diese Quelle auf den Maschinenwegen gesperrt?
    pub fn ist_gesperrt(ip: IpAddr) -> bool {
        tabelle().ist_gesperrt(ip, Instant::now())
    }

    /// Wie [`super::sperre_melden`], mit den gesperrten Quellen der Maschinenwege.
    pub fn sperre_melden(drossel: &Sammelzeile) -> Option<SperrMeldung> {
        melden(drossel, || tabelle().gesperrte_quellen(Instant::now()))
    }

    /// Vermerkt einen Fehlversuch der Quelle auf einem Maschinenweg.
    pub fn fehlversuch(ip: IpAddr) {
        tabelle().fehlversuch(ip, None, Instant::now());
    }
}

/// Zähler für Wege ohne Konto (AUTH-12): Codes und Links, die jemand einlöst oder aufruft, ohne
/// sich als Person anzumelden. Jeder Weg hat eine eigene Tabelle mit denselben Regeln wie die
/// Anmeldesperre ([`MAX_FEHLVERSUCHE`] je [`FENSTER`] und Quelle). Ein Weg prüft und zählt nur
/// seine eigene Tabelle: zehn erfundene Kopplungscodes sperren das Koppeln dieser Quelle, nicht
/// die Passwort-Anmeldung der Wache hinter derselben NAT-Adresse und nicht die anderen Wege. Die
/// Codes tragen 80 Bit und mehr; Durchprobieren bleibt mit einer Sperre je Weg aussichtslos.
pub mod code {
    use super::{Instant, IpAddr, LazyLock, Mutex, Tabelle};

    /// Ein Weg ohne Konto mit eigenem Fehlversuchszähler.
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum Weg {
        /// `POST /api/devices/pair` (Gerätekopplung).
        GeraetKoppeln,
        /// Einlösen einer Helfer-Einladung.
        HelferEinladung,
        /// `POST /api/instance/pair` (eine andere Instanz löst einen Kopplungscode ein).
        InstanzKoppeln,
        /// Einlösen des App-Codes der macOS-Hülle.
        AppCode,
        /// Abruf über einen Lagebild-Link (`/extern`).
        LagebildLink,
        /// Antrag eines Helfergeräts mit dem Org-QR (`POST /api/helper-devices/enroll`).
        HelferGeraet,
        /// Upload eines Externen über den QR-Code des Dokumenten-Eingangs (LLH-2292, ADR-0173).
        DokumentEingang,
    }

    impl Weg {
        /// Alle Wege, in der Reihenfolge ihrer Tabellen.
        pub const ALLE: [Weg; 7] = [
            Weg::GeraetKoppeln,
            Weg::HelferEinladung,
            Weg::InstanzKoppeln,
            Weg::AppCode,
            Weg::LagebildLink,
            Weg::HelferGeraet,
            Weg::DokumentEingang,
        ];
    }

    static FEHLVERSUCHE: LazyLock<[Mutex<Tabelle>; 7]> =
        LazyLock::new(|| std::array::from_fn(|_| Mutex::new(Tabelle::default())));

    fn tabelle(weg: Weg) -> std::sync::MutexGuard<'static, Tabelle> {
        FEHLVERSUCHE[weg as usize]
            .lock()
            .unwrap_or_else(|e| e.into_inner())
    }

    /// Ist diese Quelle auf diesem Weg gesperrt?
    pub fn ist_gesperrt(weg: Weg, ip: IpAddr) -> bool {
        tabelle(weg).ist_gesperrt(ip, Instant::now())
    }

    /// Vermerkt einen Fehlversuch der Quelle auf diesem Weg.
    pub fn fehlversuch(weg: Weg, ip: IpAddr) {
        tabelle(weg).fehlversuch(ip, None, Instant::now());
    }
}

/// Zähler für den Eingang gekoppelter Instanzen (LLH-2182, INST-05): eine eigene Tabelle mit
/// denselben Regeln wie die Anmeldesperre, aber ohne Konto. Er zählt nur Ablehnungen, bevor eine
/// gültige Signatur feststeht (ohne Token, unbekannte Kennung, Token unlesbar, Signatur falsch),
/// nie eine falsche Uhr, einen falschen Pfad oder eine Wiederholung der echten Gegenstelle: Sonst
/// sperrte eine Instanz mit falsch gehender Uhr ihre eigene Adresse aus. Er berührt die
/// Anmeldesperre nicht und sie ihn nicht.
pub mod instanz {
    use super::{melden, Instant, IpAddr, LazyLock, Mutex, Sammelzeile, SperrMeldung, Tabelle};

    static FEHLVERSUCHE: LazyLock<Mutex<Tabelle>> =
        LazyLock::new(|| Mutex::new(Tabelle::default()));

    fn tabelle() -> std::sync::MutexGuard<'static, Tabelle> {
        FEHLVERSUCHE.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Ist diese Quelle am Instanz-Eingang gesperrt?
    pub fn ist_gesperrt(ip: IpAddr) -> bool {
        tabelle().ist_gesperrt(ip, Instant::now())
    }

    /// Wie [`super::sperre_melden`], mit den gesperrten Quellen des Instanz-Eingangs.
    pub fn sperre_melden(drossel: &Sammelzeile) -> Option<SperrMeldung> {
        melden(drossel, || tabelle().gesperrte_quellen(Instant::now()))
    }

    /// Vermerkt einen Fehlversuch der Quelle am Instanz-Eingang.
    pub fn fehlversuch(ip: IpAddr) {
        tabelle().fehlversuch(ip, None, Instant::now());
    }
}

/// Zähler für **gelungene** Einlösungen einer Helfer-Einladung je Quelle (Spec Helfer-App,
/// „Einladung“): der Code hängt ausgedruckt am Einsatzort, und jede Einlösung legt Gerätekonto,
/// Kopplung und Sitzung an. Höchstens [`helfer_einloesung::MAX`] je
/// [`helfer_einloesung::FENSTER`] und Quelle; eine ganze Wache hinter einer NAT-Adresse kommt
/// damit aus. Eigene Tabelle: sie berührt die Anmeldesperre nicht und sie ihn nicht.
pub mod helfer_einloesung {
    use super::{Duration, Instant, IpAddr, LazyLock, Mutex, Tabelle};

    /// Einlösungen je Quelle innerhalb von [`FENSTER`].
    pub const MAX: usize = 20;
    /// Beobachtungsfenster der Einlösungen.
    pub const FENSTER: Duration = Duration::from_secs(600);

    static EINLOESUNGEN: LazyLock<Mutex<Tabelle>> =
        LazyLock::new(|| Mutex::new(Tabelle::mit(MAX, FENSTER)));

    fn tabelle() -> std::sync::MutexGuard<'static, Tabelle> {
        EINLOESUNGEN.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Hat diese Quelle ihre Einlösungen im Fenster aufgebraucht?
    pub fn ist_gesperrt(ip: IpAddr) -> bool {
        tabelle().ist_gesperrt(ip, Instant::now())
    }

    /// Vermerkt eine gelungene Einlösung der Quelle.
    pub fn vermerke(ip: IpAddr) {
        tabelle().fehlversuch(ip, None, Instant::now());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Die Anmeldesperre und der Zähler für Maschinen sind getrennt: zehn Fehlversuche auf dem
    /// einen Weg sperren den anderen nicht (Spec `maschinenzugang`, „Fehlversuche von Maschinen
    /// sperren nie die Anmeldung von Menschen“). Eigene Adressen, weil beide Tabellen
    /// prozessweit sind.
    #[test]
    fn maschinenzaehler_und_anmeldesperre_sind_getrennt() {
        let a = ip("198.51.100.71");
        for _ in 0..MAX_FEHLVERSUCHE {
            maschine::fehlversuch(a);
        }
        assert!(maschine::ist_gesperrt(a));
        assert!(!ist_gesperrt(a), "Anmeldung derselben Quelle bleibt frei");

        let b = ip("198.51.100.72");
        for _ in 0..MAX_FEHLVERSUCHE {
            fehlversuch(b, Some("max"));
        }
        assert!(ist_gesperrt(b));
        assert!(!maschine::ist_gesperrt(b), "Maschinenwege bleiben frei");
    }

    /// AUTH-12: jeder Weg ohne Konto hat seinen eigenen Zähler. Zehn falsche Codes auf einem Weg
    /// sperren weder die Anmeldung noch die anderen Code-Wege, und zehn falsche Passwörter sperren
    /// keinen Code-Weg. Mutationsprobe: teilen sich zwei Wege eine Tabelle, ist der zweite gesperrt.
    #[test]
    fn code_wege_und_anmeldesperre_sind_getrennt() {
        let a = ip("198.51.100.73");
        for _ in 0..MAX_FEHLVERSUCHE {
            code::fehlversuch(code::Weg::GeraetKoppeln, a);
        }
        assert!(code::ist_gesperrt(code::Weg::GeraetKoppeln, a));
        assert!(!ist_gesperrt(a), "Anmeldung derselben Quelle bleibt frei");
        for weg in code::Weg::ALLE {
            if weg != code::Weg::GeraetKoppeln {
                assert!(!code::ist_gesperrt(weg, a), "{weg:?} bleibt frei");
            }
        }

        let b = ip("198.51.100.74");
        for _ in 0..MAX_FEHLVERSUCHE {
            fehlversuch(b, Some("max"));
        }
        assert!(ist_gesperrt(b));
        for weg in code::Weg::ALLE {
            assert!(!code::ist_gesperrt(weg, b), "{weg:?} bleibt frei");
        }
    }

    fn ip(s: &str) -> IpAddr {
        s.parse().unwrap()
    }

    /// Eine Adresse im n-ten /64 aus 2001:db8::/32, für viele einmalige Quellen.
    fn ip6(n: usize) -> IpAddr {
        IpAddr::V6(std::net::Ipv6Addr::from(
            0x2001_0db8_u128 << 96 | (n as u128) << 64 | 1,
        ))
    }

    /// LLH-2320: die Sammelzeile nennt, wie viele Quellen gerade gesperrt sind. Es zählen nur
    /// Quellen mit vollen Versuchen im Fenster. Mutationsprobe: zählte jede Quelle der Tabelle,
    /// stünden 5 statt 3 da.
    #[test]
    fn gesperrte_quellen_zaehlt_nur_laufende_sperren() {
        let mut t = Tabelle::default();
        let start = Instant::now();
        for _ in 0..MAX_FEHLVERSUCHE {
            t.fehlversuch(ip("192.0.2.30"), None, start);
        }
        let jetzt = start + FENSTER;
        for n in 0..3 {
            for _ in 0..MAX_FEHLVERSUCHE {
                t.fehlversuch(ip6(300 + n), None, jetzt);
            }
        }
        for _ in 0..MAX_FEHLVERSUCHE - 1 {
            t.fehlversuch(ip("192.0.2.31"), None, jetzt);
        }
        assert_eq!(t.quellen.len(), 5);
        assert_eq!(
            t.gesperrte_quellen(jetzt),
            3,
            "abgelaufene und nicht volle Quellen zählen nicht"
        );
    }

    #[test]
    fn sperrt_erst_ab_der_schwelle() {
        let mut t = Tabelle::default();
        let jetzt = Instant::now();
        let quelle = ip("192.0.2.1");

        for _ in 0..MAX_FEHLVERSUCHE - 1 {
            t.fehlversuch(quelle, Some(konto("opfer")), jetzt);
            assert!(
                !t.ist_gesperrt(quelle, jetzt),
                "unterhalb der Schwelle nicht sperren"
            );
        }
        t.fehlversuch(quelle, Some(konto("opfer")), jetzt);
        assert!(t.ist_gesperrt(quelle, jetzt), "ab der Schwelle sperren");
    }

    #[test]
    fn sperre_laeuft_nach_dem_fenster_aus() {
        let mut t = Tabelle::default();
        let jetzt = Instant::now();
        let quelle = ip("192.0.2.5");
        for _ in 0..MAX_FEHLVERSUCHE {
            t.fehlversuch(quelle, Some(konto("opfer")), jetzt);
        }
        assert!(t.ist_gesperrt(quelle, jetzt));
        assert!(!t.ist_gesperrt(quelle, jetzt + FENSTER));
        assert!(t.quellen.is_empty(), "die abgelaufene Quelle ist geräumt");
    }

    #[test]
    fn erfolg_raeumt_die_eigenen_fehlversuche() {
        let mut t = Tabelle::default();
        let jetzt = Instant::now();
        let quelle = ip("192.0.2.2");

        for _ in 0..MAX_FEHLVERSUCHE - 1 {
            t.fehlversuch(quelle, Some(konto("max")), jetzt);
        }
        t.erfolg(quelle, konto("max"));
        t.fehlversuch(quelle, Some(konto("max")), jetzt);
        assert!(
            !t.ist_gesperrt(quelle, jetzt),
            "wer sich vertippt und dann anmeldet, bringt die Quelle (NAT) nicht näher an die Sperre"
        );
        assert_eq!(t.quellen[&quelle].versuche.len(), 1);
    }

    /// Die Suche vergleicht ohne Groß-/Kleinschreibung; die Zählung je Konto muss es auch.
    #[test]
    fn erfolg_raeumt_fehlversuche_in_anderer_schreibweise() {
        let mut t = Tabelle::default();
        let jetzt = Instant::now();
        let quelle = ip("192.0.2.9");

        t.fehlversuch(quelle, Some(konto("Max")), jetzt);
        t.fehlversuch(quelle, Some(konto("MAX")), jetzt);
        t.erfolg(quelle, konto("max"));
        assert!(
            !t.quellen.contains_key(&quelle),
            "`Max` und `max` sind dasselbe Konto (LFH-981)"
        );
    }

    #[test]
    fn erfolg_mit_eigenem_konto_laesst_fremde_fehlversuche_stehen() {
        let mut t = Tabelle::default();
        let jetzt = Instant::now();
        let quelle = ip("192.0.2.6");

        for _ in 0..MAX_FEHLVERSUCHE - 1 {
            t.fehlversuch(quelle, Some(konto("opfer")), jetzt);
        }
        t.erfolg(quelle, konto("innentaeter"));
        t.fehlversuch(quelle, Some(konto("opfer")), jetzt);
        assert!(
            t.ist_gesperrt(quelle, jetzt),
            "der eigene Login setzt die Sperre für das Fremdkonto nicht zurück"
        );
    }

    #[test]
    fn versuche_ohne_ziel_raeumt_kein_erfolg() {
        let mut t = Tabelle::default();
        let jetzt = Instant::now();
        let quelle = ip("192.0.2.7");

        for _ in 0..MAX_FEHLVERSUCHE - 1 {
            t.fehlversuch(quelle, None, jetzt);
        }
        t.erfolg(quelle, konto("admin"));
        t.fehlversuch(quelle, None, jetzt);
        assert!(t.ist_gesperrt(quelle, jetzt));
    }

    #[test]
    fn quellen_sind_unabhaengig() {
        let mut t = Tabelle::default();
        let jetzt = Instant::now();
        let angreifer = ip("192.0.2.3");
        let unbeteiligt = ip("192.0.2.4");

        for _ in 0..MAX_FEHLVERSUCHE {
            t.fehlversuch(angreifer, Some(konto("admin")), jetzt);
        }
        assert!(t.ist_gesperrt(angreifer, jetzt));
        assert!(
            !t.ist_gesperrt(unbeteiligt, jetzt),
            "andere Quellen bleiben frei"
        );
    }

    /// Ein Anschluss bekommt ein /64; wer darin die Adresse wechselt, bleibt dieselbe Quelle.
    #[test]
    fn wechselnde_adressen_eines_ipv6_64_sperren_gemeinsam() {
        let mut t = Tabelle::default();
        let jetzt = Instant::now();
        for n in 0..MAX_FEHLVERSUCHE {
            let rotiert = ip(&format!("2001:db8:1:2:{n:x}::{:x}", n * 7 + 1));
            assert!(!t.ist_gesperrt(rotiert, jetzt));
            t.fehlversuch(rotiert, Some(konto("opfer")), jetzt);
        }
        assert!(
            t.ist_gesperrt(ip("2001:db8:1:2:ffff:ffff:ffff:ffff"), jetzt),
            "jede Adresse desselben /64 ist gesperrt"
        );
        assert!(
            !t.ist_gesperrt(ip("2001:db8:1:3::1"), jetzt),
            "das Nachbar-/64 bleibt frei"
        );
        assert_eq!(
            t.quellen.len(),
            1,
            "Rotation im /64 legt keine neuen Einträge an"
        );
    }

    #[test]
    fn erfolg_raeumt_ueber_das_ganze_ipv6_64() {
        let mut t = Tabelle::default();
        let jetzt = Instant::now();
        for _ in 0..MAX_FEHLVERSUCHE - 1 {
            t.fehlversuch(ip("2001:db8:1:2::a"), Some(konto("max")), jetzt);
        }
        t.erfolg(ip("2001:db8:1:2::b"), konto("max"));
        assert!(t.quellen.is_empty());
    }

    /// IPv4 bleibt Einzeladresse: eine NAT-Wache neben der anderen sperrt nicht mit.
    #[test]
    fn ipv4_bleibt_einzeladresse() {
        let mut t = Tabelle::default();
        let jetzt = Instant::now();
        for _ in 0..MAX_FEHLVERSUCHE {
            t.fehlversuch(ip("192.0.2.10"), None, jetzt);
        }
        assert!(t.ist_gesperrt(ip("192.0.2.10"), jetzt));
        assert!(!t.ist_gesperrt(ip("192.0.2.11"), jetzt));
    }

    /// Ein Dual-Stack-Socket liefert IPv4-Clients als `::ffff:a.b.c.d`. Auf /64 gekürzt hätten
    /// alle denselben Schlüssel, und ein Angreifer sperrte jeden IPv4-Client mit.
    #[test]
    fn ipv4_gemappte_adressen_zaehlen_als_ipv4() {
        let mut t = Tabelle::default();
        let jetzt = Instant::now();
        for _ in 0..MAX_FEHLVERSUCHE {
            t.fehlversuch(ip("::ffff:192.0.2.12"), None, jetzt);
        }
        assert!(t.ist_gesperrt(ip("192.0.2.12"), jetzt));
        assert!(
            !t.ist_gesperrt(ip("::ffff:192.0.2.13"), jetzt),
            "ein anderer IPv4-Client hinter dem Dual-Stack-Socket bleibt frei"
        );
    }

    #[test]
    fn je_quelle_bleiben_hoechstens_die_schwelle_an_versuchen() {
        let mut t = Tabelle::default();
        let jetzt = Instant::now();
        let quelle = ip("192.0.2.8");
        for _ in 0..3 * MAX_FEHLVERSUCHE {
            t.fehlversuch(quelle, Some(konto("opfer")), jetzt);
        }
        assert_eq!(t.quellen[&quelle].versuche.len(), MAX_FEHLVERSUCHE);
        assert!(t.ist_gesperrt(quelle, jetzt));
    }

    /// Gleichzeitige Anfragen kommen alle an der Sperrprüfung vorbei, bevor ihr Fehlversuch
    /// zählt. Eigene Fehlversuche über die Schwelle dürfen die fremden nicht verdrängen, sonst
    /// räumt der eigene Erfolg danach die ganze Quelle.
    #[test]
    fn eigene_fehlversuche_verdraengen_keine_fremden() {
        let mut t = Tabelle::default();
        let jetzt = Instant::now();
        let quelle = ip("192.0.2.9");

        for _ in 0..MAX_FEHLVERSUCHE - 1 {
            t.fehlversuch(quelle, Some(konto("opfer")), jetzt);
        }
        for _ in 0..MAX_FEHLVERSUCHE {
            t.fehlversuch(quelle, Some(konto("innentaeter")), jetzt);
        }
        t.erfolg(quelle, konto("innentaeter"));
        t.fehlversuch(quelle, Some(konto("opfer")), jetzt);
        assert!(
            t.ist_gesperrt(quelle, jetzt),
            "die Fremdversuche überleben den Schwall eigener Fehlversuche"
        );
    }

    #[test]
    fn tabelle_bleibt_bei_vielen_einmaligen_quellen_unter_der_schwelle() {
        let mut t = Tabelle::default();
        let start = Instant::now();
        // Jede Quelle versucht es einmal; jede Welle liegt ein Fenster nach der vorigen.
        for welle in 0..5 {
            let jetzt = start + FENSTER * welle;
            for n in 0..AUFRAEUM_SCHWELLE {
                t.fehlversuch(ip6(welle as usize * AUFRAEUM_SCHWELLE + n), None, jetzt);
            }
            assert!(
                t.quellen.len() <= AUFRAEUM_SCHWELLE,
                "Welle {welle}: {} Quellen",
                t.quellen.len()
            );
        }
    }

    #[test]
    fn tabelle_bleibt_auch_innerhalb_eines_fensters_unter_der_obergrenze() {
        let mut t = Tabelle::default();
        let start = Instant::now();
        for n in 0..OBERGRENZE + 500 {
            t.fehlversuch(ip6(n), None, start + Duration::from_millis(n as u64));
        }
        assert!(t.quellen.len() <= OBERGRENZE, "{} Quellen", t.quellen.len());
        assert!(
            !t.quellen.contains_key(&quelle(ip6(0))),
            "verdrängt wird die Quelle mit dem ältesten letzten Versuch"
        );
        assert!(t.quellen.contains_key(&quelle(ip6(OBERGRENZE + 499))));
    }
}
