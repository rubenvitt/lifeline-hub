//! Entdeckung von Instanzen im lokalen Netz per mDNS/DNS-SD (LLH-1497, Change
//! `t10a7luh-elw-lan-direktkopplung`, design.md D6, Spec `instanz-entdeckung`).
//!
//! - Nur mit `--lan-entdeckung` und `--tls`, nie auf einem Loopback-Bind ([`startbedingung`]).
//!   Ohne Schalter sendet die Instanz kein Multicast.
//! - Die Ankündigung trägt nur Kennung, Name, Fingerabdruck des Instanzschlüssels und
//!   Protokollversion ([`Ankuendigung::txt`]), keine Daten einer Org, eines Kontos oder Einsatzes.
//! - Eine Ankündigung ist ein unbestätigter Hinweis: Vertrauen entsteht nur über Kopplungscode,
//!   Prüfwert und signierte Aussagen. Eine neu gefundene Adresse gilt erst nach einer signierten
//!   Antwort der Gegenstelle ([`crate::instanz::melden`]).
//! - Gesucht wird über die Naht [`Sucher`], damit Tests ohne Multicast auskommen; der Daemon
//!   läuft in einem eigenen Thread von `mdns-sd`.
//! - Die Instanz unterschreibt in der Ankündigung ihre Adressen und den Zeitpunkt (LLH-2341,
//!   ADR-0138, [`signiere`]). Das Neuauflösen probt gültig signierte Adressen zuerst, die neueste
//!   Ankündigung zuerst; ein Störer kann keine eigene Adresse unterschieben und eine echte
//!   Ankündigung nur wiederholen.

use crate::error::AppError;
use crate::instanz::identitaet::Identitaet;
use serde::Serialize;
use sqlx::SqlitePool;
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, OnceLock, RwLock};
use std::time::{Duration, Instant};
use utoipa::ToSchema;

/// Dienstname der Ankündigung.
pub const DIENST: &str = "_lifeline-hub._tcp.local.";

/// So lange sucht die Liste „Im Netz gefunden“.
pub const SUCHDAUER: Duration = Duration::from_secs(3);

/// Höchstens so viele Instanzen zeigt die Liste, höchstens so viele Adressen je Instanz; eine
/// Ankündigung ist eine Eingabe von außen (Review LLH-1497).
pub const INSTANZEN_MAX: usize = 32;
pub const ADRESSEN_MAX: usize = 8;
/// Längste Kennung, Name oder Fingerabdruck, die aus einer Ankündigung übernommen werden.
const TEXT_MAX: usize = 120;

/// Was eine Instanz über sich ankündigt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ankuendigung {
    pub kennung: String,
    pub name: String,
    /// Fingerabdruck des Instanzschlüssels, wie ihn die Seite „Instanzkopplung“ zeigt.
    pub fingerabdruck: String,
    pub protokoll: u32,
}

impl Ankuendigung {
    /// TXT-Einträge: `k` Kennung, `n` Name (gekürzt), `f` Fingerabdruck, `pv` Protokoll.
    pub fn txt(&self) -> Vec<(&'static str, String)> {
        vec![
            ("k", self.kennung.clone()),
            ("n", self.name.chars().take(60).collect()),
            ("f", self.fingerabdruck.clone()),
            ("pv", self.protokoll.to_string()),
        ]
    }

    /// Wie [`Self::txt`], dazu die signierten Angaben (LLH-2341): `pk` Schlüssel, `t` Zeitpunkt,
    /// `a` Adressen, `sig` Signatur. Ältere Instanzen lesen die neuen Schlüssel nicht.
    pub fn txt_signiert(&self, s: &Signatur) -> Vec<(&'static str, String)> {
        let mut txt = self.txt();
        txt.extend([
            ("pk", s.pk.clone()),
            ("t", s.t.clone()),
            ("a", s.a.clone()),
            ("sig", s.sig.clone()),
        ]);
        txt
    }
}

/// Die signierten Angaben einer Ankündigung, roh aus dem TXT-Eintrag (LLH-2341): `pk`
/// öffentlicher Schlüssel (Base64url), `t` Zeitpunkt in Unix-Sekunden der ankündigenden Instanz,
/// `a` Adressen ohne `https://`, kommagetrennt, `sig` Ed25519-Signatur (Base64url) über
/// [`nachricht`]. Geprüft wird mit [`pruefe`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Signatur {
    pub pk: String,
    pub t: String,
    pub a: String,
    pub sig: String,
}

/// Präfix der signierten Nachricht; trennt sie von allen JWS-Typen in `signatur.rs`.
const NACHRICHT_PRAEFIX: &str = "lifeline-ankuendigung/1";

/// Längster Wert von `a`: ein TXT-String hält höchstens 255 Byte samt `a=` (RFC 6763 §6.1).
const A_MAX: usize = 240;

/// Der Text, über den die Instanz signiert: Präfix, Kennung, Fingerabdruck, `t` und `a`, je eine
/// Zeile.
fn nachricht(kennung: &str, fingerabdruck: &str, t: &str, a: &str) -> String {
    format!("{NACHRICHT_PRAEFIX}\n{kennung}\n{fingerabdruck}\n{t}\n{a}")
}

/// Signiert die Adressen der Instanz zum Zeitpunkt `t` (LLH-2341). `adressen` wie
/// [`adressen`] sie baut (IPv4 zuerst); höchstens [`ADRESSEN_MAX`], und nur so viele, wie in einen
/// TXT-String passen: IPv6-Adressen fallen zuerst weg.
pub fn signiere(identitaet: &Identitaet, adressen: &[String], t: i64) -> Signatur {
    let mut a = String::new();
    for adresse in adressen.iter().take(ADRESSEN_MAX) {
        let ohne = adresse.trim_start_matches("https://");
        if a.len() + ohne.len() + 1 > A_MAX {
            break;
        }
        if !a.is_empty() {
            a.push(',');
        }
        a.push_str(ohne);
    }
    let t = t.to_string();
    let sig = identitaet
        .sign(nachricht(&identitaet.kennung, &identitaet.fingerabdruck(), &t, &a).as_bytes());
    Signatur {
        pk: identitaet.oeffentlich_b64(),
        t,
        a,
        sig: super::basis32::b64(&sig),
    }
}

/// Eine gültig signierte Ankündigung: Schlüssel, Zeitpunkt und die signierten Adressen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Gueltig {
    pub pk: [u8; 32],
    pub t: i64,
    pub adressen: Vec<String>,
}

/// Prüft die signierten Angaben einer Ankündigung mit Kennung `kennung` und Fingerabdruck
/// `fingerabdruck` (LLH-2341): `pk` muss zum Fingerabdruck passen, die Signatur zu `pk`, jede
/// Adresse in `a` eine IP mit Port sein. `None` bei jeder Abweichung.
pub fn pruefe(kennung: &str, fingerabdruck: &str, s: &Signatur) -> Option<Gueltig> {
    if s.a.len() > A_MAX
        || s.t.is_empty()
        || s.t.len() > 19
        || !s.t.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let schluessel = crate::instanz::identitaet::parse_oeffentlich(&s.pk)?;
    let pk = schluessel.to_bytes();
    if super::basis32::fingerabdruck(&pk) != fingerabdruck {
        return None;
    }
    let sig: [u8; 64] = super::basis32::parse_b64(&s.sig)?.try_into().ok()?;
    schluessel
        .verify_strict(
            nachricht(kennung, fingerabdruck, &s.t, &s.a).as_bytes(),
            &ed25519_dalek::Signature::from_bytes(&sig),
        )
        .ok()?;
    let adressen = if s.a.is_empty() {
        Vec::new()
    } else {
        s.a.split(',')
            .take(ADRESSEN_MAX)
            .map(|a| {
                a.parse::<SocketAddr>()
                    .ok()
                    .map(|sa| format!("https://{sa}"))
            })
            .collect::<Option<Vec<String>>>()?
    };
    Some(Gueltig {
        pk,
        t: s.t.parse().ok()?,
        adressen,
    })
}

/// Eine im lokalen Netz gefundene Instanz.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
pub struct InstanzGefunden {
    pub kennung: String,
    pub name: String,
    pub fingerabdruck: String,
    pub protokoll: u32,
    /// Adressen zum Einlösen, bevorzugt IPv4, etwa `https://192.168.1.20:8443`.
    pub adressen: Vec<String>,
    /// Mit dieser Instanz besteht schon eine Kopplung.
    pub gekoppelt: bool,
    /// Dieselbe Kennung mit demselben Fingerabdruck kam auch aus einer anderen Quelle: eine davon
    /// kann gefälscht sein (LLH-2181, INST-03). Die Adresse vor dem Übernehmen prüfen.
    pub mehrfach: bool,
    /// Woher die Ankündigung kam (mDNS-Dienstname und Host); nur zum Trennen, nicht auf dem Wire.
    #[serde(skip)]
    #[schema(ignore)]
    pub quelle: String,
    /// Die signierten Angaben der Ankündigung (LLH-2341), ungeprüft; nur zum Prüfen, nicht auf dem
    /// Wire.
    #[serde(skip)]
    #[schema(ignore)]
    pub signatur: Option<Signatur>,
}

/// Warum die Entdeckung nicht startet.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NichtGestartet {
    Aus,
    OhneTls,
    Loopback,
}

impl NichtGestartet {
    pub fn text(self) -> &'static str {
        match self {
            Self::Aus => "LAN-Entdeckung aus",
            Self::OhneTls => "LAN-Entdeckung braucht --tls",
            Self::Loopback => "LAN-Entdeckung: der Server lauscht nur auf Loopback",
        }
    }
}

/// Ob die Entdeckung startet (Spec `instanz-entdeckung`, „Entdeckung nur mit Schalter“).
pub fn startbedingung(an: bool, tls: bool, bind: &str) -> Result<u16, NichtGestartet> {
    if !an {
        return Err(NichtGestartet::Aus);
    }
    if !tls {
        return Err(NichtGestartet::OhneTls);
    }
    let addr: SocketAddr = bind.parse().map_err(|_| NichtGestartet::Loopback)?;
    if addr.ip().is_loopback() {
        return Err(NichtGestartet::Loopback);
    }
    Ok(addr.port())
}

/// Adressen zum Einlösen aus IP und Port: IPv4 zuerst, Link-Local-IPv6 nie.
pub fn adressen(ips: &[IpAddr], port: u16) -> Vec<String> {
    let mut v4: Vec<String> = ips
        .iter()
        .filter_map(|ip| match ip {
            IpAddr::V4(a) if !a.is_loopback() => Some(format!("https://{a}:{port}")),
            _ => None,
        })
        .collect();
    v4.sort();
    let mut v6: Vec<String> = ips
        .iter()
        .filter_map(|ip| match ip {
            IpAddr::V6(a) if !a.is_loopback() && (a.segments()[0] & 0xffc0) != 0xfe80 => {
                Some(format!("https://[{a}]:{port}"))
            }
            _ => None,
        })
        .collect();
    v6.sort();
    v4.extend(v6);
    v4
}

/// Die Naht für die Suche: echtes mDNS im Betrieb, eine Attrappe im Test. Blockiert bis zu
/// `dauer`.
pub trait Sucher: Send + Sync {
    /// `vorrang`: die Schlüssel der gekoppelten Instanzen (LLH-2341). Gültig mit einem davon
    /// signierte Ankündigungen sammelt der echte Sucher außerhalb von [`ROH_MAX`], damit eine Flut
    /// sie nicht verdrängt.
    fn suche(&self, dauer: Duration, vorrang: &[[u8; 32]]) -> Vec<InstanzGefunden>;
    /// Die Netze, in denen eine Direktkopplung ihre Gegenstelle neu suchen darf (LLH-2181): im
    /// Betrieb die der eigenen Schnittstellen ohne Loopback und Link-Local.
    fn eigene_netze(&self) -> Vec<ipnet::IpNet>;
}

/// Ob das Neuauflösen eine angekündigte Adresse anfragen darf (LLH-2181, INST-03): nur eine IP in
/// einem der `netze`, nie Link-Local, Multicast oder unbestimmt, nie ein Hostname.
pub fn is_erlaubt(adresse: &str, netze: &[ipnet::IpNet]) -> bool {
    let Ok(url) = reqwest::Url::parse(adresse) else {
        return false;
    };
    let Some(Ok(ip)) = url.host_str().map(|h| {
        h.trim_start_matches('[')
            .trim_end_matches(']')
            .parse::<IpAddr>()
    }) else {
        return false;
    };
    let link_local = match ip {
        IpAddr::V4(a) => a.is_link_local(),
        IpAddr::V6(a) => (a.segments()[0] & 0xffc0) == 0xfe80,
    };
    !link_local
        && !ip.is_multicast()
        && !ip.is_unspecified()
        && netze.iter().any(|n| n.contains(&ip))
}

/// Netze der eigenen Schnittstellen ohne Loopback und Link-Local.
fn netze_der_schnittstellen() -> Vec<ipnet::IpNet> {
    if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter(|i| !i.is_loopback())
        .filter_map(|i| match i.addr {
            if_addrs::IfAddr::V4(a) if !a.ip.is_link_local() => {
                ipnet::Ipv4Net::new(a.ip, a.prefixlen)
                    .ok()
                    .map(ipnet::IpNet::V4)
            }
            if_addrs::IfAddr::V6(a) if (a.ip.segments()[0] & 0xffc0) != 0xfe80 => {
                ipnet::Ipv6Net::new(a.ip, a.prefixlen)
                    .ok()
                    .map(ipnet::IpNet::V6)
            }
            _ => None,
        })
        .map(|n| n.trunc())
        .collect()
}

/// Sucher je Instanz (Kennung), weil Tests mehrere Instanzen in einem Prozess betreiben.
fn sucher_registry() -> &'static RwLock<HashMap<String, Arc<dyn Sucher>>> {
    static R: OnceLock<RwLock<HashMap<String, Arc<dyn Sucher>>>> = OnceLock::new();
    R.get_or_init(|| RwLock::new(HashMap::new()))
}

/// Setzt den Sucher der Instanz `kennung` und schaltet die Entdeckung dort an.
pub async fn set_sucher(
    pool: &SqlitePool,
    kennung: &str,
    sucher: Arc<dyn Sucher>,
) -> Result<(), AppError> {
    if let Ok(mut r) = sucher_registry().write() {
        r.insert(kennung.to_string(), sucher);
    }
    save_an(pool, true).await
}

/// Schreibt beim Start, ob die Entdeckung läuft.
pub async fn save_an(pool: &SqlitePool, an: bool) -> Result<(), AppError> {
    crate::instanz::identitaet::load_or_create(pool)
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?;
    sqlx::query("UPDATE instanz_identitaet SET lan_entdeckung_an = ?")
        .bind(an)
        .execute(pool)
        .await?;
    Ok(())
}

/// Ob die LAN-Entdeckung an dieser Instanz läuft (beim Start gesetzt).
pub async fn is_an(pool: &SqlitePool) -> Result<bool, AppError> {
    Ok(
        sqlx::query_scalar::<_, i64>("SELECT lan_entdeckung_an FROM instanz_identitaet")
            .fetch_optional(pool)
            .await?
            .unwrap_or(0)
            == 1,
    )
}

/// Ergebnis der Liste „Im Netz gefunden“.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Fund {
    pub gefunden: Vec<InstanzGefunden>,
    /// Es kamen mehr als [`INSTANZEN_MAX`] Instanzen; nicht alle stehen in `gefunden` (LLH-2341).
    pub gekuerzt: bool,
}

/// Ob Kennung und Fingerabdruck einer Ankündigung in den Grenzen liegen; vor jedem Vergleich und
/// jeder Signaturprüfung.
fn is_lesbar(g: &InstanzGefunden) -> bool {
    !g.kennung.is_empty() && g.kennung.len() <= TEXT_MAX && g.fingerabdruck.len() <= TEXT_MAX
}

/// Eine gültig signierte Ankündigung samt Prüfergebnis.
type Signiert = (InstanzGefunden, Gueltig);

/// Teilt Ankündigungen nach ihrer Signatur (LLH-2341): gültig signierte tragen danach ihre
/// signierten Adressen statt der der mDNS-Antwort, jede Signatur einmal (eine Wiederholung aus
/// anderer Quelle ist derselbe Eintrag); unsignierte bleiben, wie sie kamen; falsch signierte
/// fallen weg. Höchstens [`QUELLEN_MAX`] signierte.
fn nach_signatur(roh: Vec<InstanzGefunden>) -> (Vec<Signiert>, Vec<InstanzGefunden>) {
    let mut signiert: Vec<Signiert> = Vec::new();
    let mut unsigniert = Vec::new();
    for mut g in roh.into_iter().filter(is_lesbar) {
        let Some(s) = g.signatur.as_ref() else {
            unsigniert.push(g);
            continue;
        };
        // Eine Wiederholung derselben Signatur wird nicht noch einmal geprüft.
        if signiert.len() >= QUELLEN_MAX
            || signiert
                .iter()
                .any(|(a, _)| a.signatur.as_ref().is_some_and(|x| x.sig == s.sig))
        {
            continue;
        }
        let Some(gueltig) = pruefe(&g.kennung, &g.fingerabdruck, s) else {
            continue;
        };
        g.adressen = gueltig.adressen.clone();
        signiert.push((g, gueltig));
    }
    (signiert, unsigniert)
}

/// Führt Ankündigungen zusammen (LLH-1497, Review): gleiche Kennung, gleicher Fingerabdruck UND
/// gleiche Quelle ergeben einen Eintrag mit allen Adressen. Eine Ankündigung mit fremdem
/// Fingerabdruck unter derselben Kennung bleibt ein eigener Eintrag und verdrängt die echte nicht;
/// eine mit gleichem Fingerabdruck aus anderer Quelle auch, und beide tragen dann `mehrfach`
/// (LLH-2181: Kennung und Fingerabdruck stehen offen in der Ankündigung). Ohne die eigene Instanz,
/// mit Obergrenzen; `mehrfach` zählt auch Einträge hinter der Obergrenze (LLH-2235).
///
/// Signiert eine Instanz ihre Ankündigung (LLH-2341), steht sie einmal da, mit den Adressen ihrer
/// neuesten gültigen Signatur und ohne `mehrfach`: unsignierte Ankündigungen mit ihrer Kennung und
/// ihrem Fingerabdruck sind Kopien und fallen weg, Wiederholungen tragen nur ihre eigenen Adressen.
/// Signierte stehen vor unsignierten, bevor die Obergrenze kürzt.
pub fn zusammenfuehren(roh: Vec<InstanzGefunden>, ich: &str) -> Fund {
    let (mut signiert, unsigniert) =
        nach_signatur(roh.into_iter().filter(|g| g.kennung != ich).collect());
    // Die neueste zuerst; je Kennung und Fingerabdruck nur sie.
    signiert.sort_by_key(|(_, g)| std::cmp::Reverse(g.t));
    let mut aus: Vec<InstanzGefunden> = Vec::new();
    for (g, _) in signiert {
        if !aus
            .iter()
            .any(|a| a.kennung == g.kennung && a.fingerabdruck == g.fingerabdruck)
        {
            aus.push(g);
        }
    }
    let unsigniert: Vec<InstanzGefunden> = unsigniert
        .into_iter()
        .filter(|u| {
            !aus.iter()
                .any(|a| a.kennung == u.kennung && a.fingerabdruck == u.fingerabdruck)
        })
        .collect();
    let mut ohne = je_quelle(unsigniert, ich);
    let mut zaehler: HashMap<(String, String), usize> = HashMap::new();
    for a in &ohne {
        *zaehler
            .entry((a.kennung.clone(), a.fingerabdruck.clone()))
            .or_default() += 1;
    }
    for a in &mut ohne {
        a.mehrfach = zaehler
            .get(&(a.kennung.clone(), a.fingerabdruck.clone()))
            .is_some_and(|n| *n > 1);
    }
    aus.extend(ohne);
    let gekuerzt = aus.len() > INSTANZEN_MAX;
    aus.truncate(INSTANZEN_MAX);
    for a in &mut aus {
        a.adressen.sort();
        a.adressen.truncate(ADRESSEN_MAX);
    }
    aus.sort_by(|a, b| a.name.cmp(&b.name).then(a.kennung.cmp(&b.kennung)));
    Fund {
        gefunden: aus,
        gekuerzt,
    }
}

/// Höchstens so viele Quellen und Adressen je Quelle merkt sich eine Suche, bevor sie kürzt;
/// schützt Speicher und Rechenzeit (die Vergleiche laufen auf dem Laufzeit-Thread), nicht die
/// Auswahl (LLH-2235).
const QUELLEN_MAX: usize = 256;
const ADRESSEN_ROH_MAX: usize = 64;
/// Höchstens so viele Ankündigungen sammelt der echte Sucher je Suche.
const ROH_MAX: usize = 1024;

/// Ankündigungen je Quelle in der Reihenfolge ihres Eintreffens: gleiche Kennung, gleicher
/// Fingerabdruck UND gleiche Quelle ergeben einen Eintrag mit allen Adressen, jede einmal (bis
/// [`ADRESSEN_ROH_MAX`], noch ohne [`ADRESSEN_MAX`]). Ohne die eigene Instanz und ohne übergroße
/// Texte, höchstens [`QUELLEN_MAX`] Einträge.
fn je_quelle(roh: Vec<InstanzGefunden>, ich: &str) -> Vec<InstanzGefunden> {
    let mut aus: Vec<InstanzGefunden> = Vec::new();
    for mut g in roh {
        if g.kennung == ich || !is_lesbar(&g) {
            continue;
        }
        g.name = g.name.chars().take(TEXT_MAX).collect();
        let adressen = std::mem::take(&mut g.adressen);
        let gleich = aus.iter().position(|a| {
            a.kennung == g.kennung && a.fingerabdruck == g.fingerabdruck && a.quelle == g.quelle
        });
        let i = match gleich {
            Some(i) => i,
            None if aus.len() < QUELLEN_MAX => {
                aus.push(g);
                aus.len() - 1
            }
            None => continue,
        };
        for adresse in adressen {
            if aus[i].adressen.len() < ADRESSEN_ROH_MAX && !aus[i].adressen.contains(&adresse) {
                aus[i].adressen.push(adresse);
            }
        }
    }
    aus
}

/// Höchstens so viele Adressen probt ein Neuauflösen (LLH-2235).
pub const PROBEN_MAX: usize = 16;

/// Adressen zum Neuauflösen der Instanz `kennung` mit dem Schlüssel `schluessel` (LLH-2235,
/// LLH-2341): erst nach Kennung und Fingerabdruck filtern. Zuerst kommen die signierten Adressen
/// der Ankündigungen, die mit `schluessel` gültig signiert sind, die neueste Ankündigung zuerst;
/// die Adressen der mDNS-Antwort zählen dort nicht, eine wiederholte Ankündigung unter fremder
/// Adresse bringt diese also nie in die Proben. Danach unsignierte Ankündigungen (Gegenstellen mit
/// älterem Stand): je Quelle nur erlaubte Adressen ([`is_erlaubt`]) und davon höchstens
/// [`ADRESSEN_MAX`], die Quellen in der Reihenfolge ihres Eintreffens abwechselnd. Falsch
/// signierte fallen weg. Jede Adresse einmal, insgesamt höchstens [`PROBEN_MAX`]. So drängen weder
/// Störer mit eigenen Kennungen noch Kopien der Ankündigung die echte Adresse hinaus.
pub fn adressen_fuer(
    roh: Vec<InstanzGefunden>,
    kennung: &str,
    schluessel: &[u8; 32],
    netze: &[ipnet::IpNet],
) -> Vec<String> {
    let fingerabdruck = super::basis32::fingerabdruck(schluessel);
    let roh: Vec<InstanzGefunden> = roh
        .into_iter()
        .filter(|g| g.kennung == kennung && g.fingerabdruck == fingerabdruck)
        .collect();
    let (mut signiert, unsigniert) = nach_signatur(roh);
    signiert.retain(|(_, g)| &g.pk == schluessel);
    signiert.sort_by_key(|(_, g)| std::cmp::Reverse(g.t));
    let erlaubt = |adressen: Vec<String>, sortiert: bool| {
        let mut erlaubt: Vec<String> = adressen
            .into_iter()
            .filter(|a| is_erlaubt(a, &netze))
            .collect();
        if sortiert {
            erlaubt.sort();
        }
        erlaubt.truncate(ADRESSEN_MAX);
        erlaubt
    };
    let mut aus: Vec<String> = Vec::new();
    // Signierte in der Reihenfolge, in der die Instanz sie nennt (IPv4 zuerst).
    for adresse in signiert
        .into_iter()
        .flat_map(|(_, g)| erlaubt(g.adressen, false))
    {
        if aus.len() == PROBEN_MAX {
            return aus;
        }
        if !aus.contains(&adresse) {
            aus.push(adresse);
        }
    }
    let quellen: Vec<Vec<String>> = je_quelle(unsigniert, "")
        .into_iter()
        .map(|g| erlaubt(g.adressen, true))
        .collect();
    for runde in 0..ADRESSEN_MAX {
        for adresse in quellen.iter().filter_map(|q| q.get(runde)) {
            if aus.len() == PROBEN_MAX {
                return aus;
            }
            if !aus.contains(adresse) {
                aus.push(adresse.clone());
            }
        }
    }
    aus
}

/// Die eigene Kennung und der Sucher dieser Instanz, falls einer registriert ist.
async fn registrierter_sucher(
    pool: &SqlitePool,
) -> Result<Option<(String, Arc<dyn Sucher>)>, AppError> {
    let ich: String = sqlx::query_scalar("SELECT kennung FROM instanz_identitaet")
        .fetch_one(pool)
        .await?;
    let sucher = sucher_registry()
        .read()
        .ok()
        .and_then(|r| r.get(&ich).cloned());
    Ok(sucher.map(|s| (ich, s)))
}

/// Höchstens so viele Schlüssel gekoppelter Instanzen bekommen beim Sammeln Vorrang (LLH-2341).
const VORRANG_MAX: usize = 64;

/// Die Schlüssel der gekoppelten Instanzen (aktiv oder angebahnt), deren Ankündigungen der Sucher
/// vorrangig sammelt (LLH-2341).
async fn vorrang(pool: &SqlitePool) -> Result<Vec<[u8; 32]>, AppError> {
    let schluessel: Vec<String> = sqlx::query_scalar(
        "SELECT DISTINCT gegenueber_schluessel FROM instanz_kopplung \
         WHERE zustand IN ('aktiv', 'angebahnt') ORDER BY id DESC LIMIT ?",
    )
    .bind(VORRANG_MAX as i64)
    .fetch_all(pool)
    .await?;
    Ok(schluessel
        .iter()
        .filter_map(|s| super::basis32::parse_b64(s)?.try_into().ok())
        .collect())
}

/// Sucht `dauer` lang und liefert die gefundenen Instanzen ohne die eigene. „Schon gekoppelt“
/// gilt nur für eine Kopplung mit gültiger Zuordnung der Org `org_id` (die anderer Orgs sieht ihr
/// Admin nicht). Leer, wenn die Entdeckung hier nicht läuft.
pub async fn suche(
    pool: &SqlitePool,
    dauer: Duration,
    org_id: Option<i64>,
) -> Result<Fund, AppError> {
    if !is_an(pool).await? {
        return Ok(Fund::default());
    }
    let Some((ich, sucher)) = registrierter_sucher(pool).await? else {
        return Ok(Fund::default());
    };
    let vorrang = vorrang(pool).await?;
    let roh = suche_roh(&ich, sucher, dauer, vorrang).await;
    let mut fund = zusammenfuehren(roh, &ich);
    if let Some(org_id) = org_id {
        for g in &mut fund.gefunden {
            g.gekoppelt = sqlx::query_scalar(
                "SELECT EXISTS (SELECT 1 FROM instanz_kopplung k \
                 JOIN instanz_kopplung_org o ON o.kopplung_id = k.id \
                 WHERE k.gegenueber_kennung = ? AND k.zustand IN ('aktiv', 'angebahnt') \
                 AND o.org_id = ? AND o.widerrufen_at IS NULL)",
            )
            .bind(&g.kennung)
            .bind(org_id)
            .fetch_one(pool)
            .await?;
        }
    }
    Ok(fund)
}

/// Adressen, unter denen die Instanz mit dieser Kennung und diesem Schlüssel gerade angekündigt
/// ist (Neuauflösen einer Direktkopplung, Spec „Eine Direktkopplung findet ihre Gegenstelle neu“),
/// nur die in den eigenen Netzen ([`is_erlaubt`], LLH-2181), ausgewählt nach [`adressen_fuer`]
/// (LLH-2235, LLH-2341).
pub async fn suche_kennung(
    pool: &SqlitePool,
    kennung: &str,
    schluessel: &[u8; 32],
    dauer: Duration,
) -> Result<Vec<String>, AppError> {
    if !is_an(pool).await? {
        return Ok(Vec::new());
    }
    let Some((ich, sucher)) = registrierter_sucher(pool).await? else {
        return Ok(Vec::new());
    };
    let s = sucher.clone();
    let netze = tokio::task::spawn_blocking(move || s.eigene_netze())
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let vorrang = vorrang(pool).await?;
    let roh = suche_roh(&ich, sucher, dauer, vorrang).await;
    Ok(adressen_fuer(roh, kennung, schluessel, &netze))
}

type GeteilteSuche =
    futures::future::Shared<futures::future::BoxFuture<'static, Arc<Vec<InstanzGefunden>>>>;

/// Laufende Suchen je Instanz (Kennung), weil Tests mehrere Instanzen in einem Prozess fahren.
fn laufende_suchen() -> &'static std::sync::Mutex<HashMap<String, GeteilteSuche>> {
    static L: OnceLock<std::sync::Mutex<HashMap<String, GeteilteSuche>>> = OnceLock::new();
    L.get_or_init(Default::default)
}

/// Die Rohliste einer Suche über `sucher` (LLH-2235): läuft für die Instanz `ich` schon eine,
/// bekommt der Aufrufer deren Ergebnis, statt einen weiteren Blocking-Thread zu starten. Die Suche
/// läuft als eigener Task zu Ende, auch wenn alle Wartenden aufgeben (etwa nach der Frist des
/// Neuauflösens); höchstens ein Suchthread je Instanz. `vorrang` gilt nur für die Suche, die
/// startet; ihre Teilhaber lesen dieselben Kopplungen.
async fn suche_roh(
    ich: &str,
    sucher: Arc<dyn Sucher>,
    dauer: Duration,
    vorrang: Vec<[u8; 32]>,
) -> Vec<InstanzGefunden> {
    use futures::FutureExt;
    let suche = {
        let mut laufend = laufende_suchen()
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        match laufend.get(ich) {
            Some(s) => s.clone(),
            None => {
                let schluessel = ich.to_string();
                let s = async move {
                    let roh = tokio::task::spawn_blocking(move || sucher.suche(dauer, &vorrang))
                        .await
                        .unwrap_or_else(|e| {
                            tracing::warn!(fehler = %e, "LAN-Suche abgebrochen");
                            Vec::new()
                        });
                    laufende_suchen()
                        .lock()
                        .unwrap_or_else(std::sync::PoisonError::into_inner)
                        .remove(&schluessel);
                    Arc::new(roh)
                }
                .boxed()
                .shared();
                laufend.insert(ich.to_string(), s.clone());
                tokio::spawn(s.clone());
                s
            }
        }
    };
    suche.await.as_ref().clone()
}

/// Der echte Sucher über einen laufenden mDNS-Daemon. Eine Suche zur Zeit: ein zweites `browse`
/// desselben Diensts ersetzte den Empfang der ersten, `stop_browse` beendete beide (Review).
pub struct MdnsSucher {
    daemon: mdns_sd::ServiceDaemon,
    eine_zur_zeit: std::sync::Mutex<()>,
}

impl MdnsSucher {
    pub fn new(daemon: mdns_sd::ServiceDaemon) -> Self {
        Self {
            daemon,
            eine_zur_zeit: std::sync::Mutex::new(()),
        }
    }
}

impl Sucher for MdnsSucher {
    fn suche(&self, dauer: Duration, vorrang: &[[u8; 32]]) -> Vec<InstanzGefunden> {
        let _riegel = self
            .eine_zur_zeit
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let Ok(empfang) = self.daemon.browse(DIENST) else {
            return Vec::new();
        };
        let ende = Instant::now() + dauer;
        let mut aus = Vec::new();
        let mut bekannt = Vorrang::default();
        while let Some(rest) = ende.checked_duration_since(Instant::now()) {
            match empfang.recv_timeout(rest) {
                Ok(mdns_sd::ServiceEvent::ServiceResolved(s)) => {
                    let wert = |k: &str| s.get_property_val_str(k).map(str::to_string);
                    let (Some(kennung), Some(fp)) = (wert("k"), wert("f")) else {
                        continue;
                    };
                    let signatur = match (wert("pk"), wert("t"), wert("a"), wert("sig")) {
                        (Some(pk), Some(t), Some(a), Some(sig)) => Some(Signatur { pk, t, a, sig }),
                        _ => None,
                    };
                    let ips: Vec<IpAddr> =
                        s.get_addresses().iter().map(|a| a.to_ip_addr()).collect();
                    let g = InstanzGefunden {
                        kennung,
                        name: wert("n").unwrap_or_default(),
                        fingerabdruck: fp,
                        protokoll: wert("pv").and_then(|p| p.parse().ok()).unwrap_or(0),
                        adressen: adressen(&ips, s.get_port()),
                        gekoppelt: false,
                        mehrfach: false,
                        quelle: format!("{}|{}", s.get_fullname(), s.get_hostname()),
                        signatur,
                    };
                    // Gekoppelte Instanzen außerhalb der Grenze (LLH-2341); eine Flut weiter
                    // empfangen, aber nicht ohne Ende sammeln (LLH-2235).
                    let Some(g) = bekannt.nimm(g, vorrang) else {
                        continue;
                    };
                    if aus.len() < ROH_MAX {
                        aus.push(g);
                    }
                }
                Ok(_) => {}
                Err(_) => break,
            }
        }
        let _ = self.daemon.stop_browse(DIENST);
        let mut alle = bekannt.alle();
        alle.extend(aus);
        alle
    }

    fn eigene_netze(&self) -> Vec<ipnet::IpNet> {
        netze_der_schnittstellen()
    }
}

/// Die gültig signierten Ankündigungen gekoppelter Instanzen einer Suche (LLH-2341): je
/// Signatur einmal, je Schlüssel die [`ADRESSEN_MAX`] neuesten. Gültig signieren kann nur der
/// Besitzer des Schlüssels; Wiederholungen derselben Signatur zählen einmal, ältere weichen
/// neueren. Eine Flut füllt so nie den Platz der echten Ankündigung.
#[derive(Default)]
struct Vorrang {
    je_schluessel: HashMap<[u8; 32], Vec<(i64, InstanzGefunden)>>,
}

impl Vorrang {
    /// Nimmt `g`, wenn es gültig mit einem Schlüssel aus `vorrang` signiert ist (`None`), sonst
    /// gibt es `g` zurück.
    fn nimm(&mut self, g: InstanzGefunden, vorrang: &[[u8; 32]]) -> Option<InstanzGefunden> {
        let gueltig = g
            .signatur
            .as_ref()
            .filter(|_| is_lesbar(&g))
            .filter(|s| {
                super::basis32::parse_b64(&s.pk)
                    .and_then(|b| <[u8; 32]>::try_from(b).ok())
                    .is_some_and(|pk| vorrang.contains(&pk))
            })
            .and_then(|s| pruefe(&g.kennung, &g.fingerabdruck, s));
        let Some(gueltig) = gueltig else {
            return Some(g);
        };
        let sig = g.signatur.as_ref().map(|s| s.sig.clone());
        let liste = self.je_schluessel.entry(gueltig.pk).or_default();
        if liste
            .iter()
            .any(|(_, a)| a.signatur.as_ref().map(|s| &s.sig) == sig.as_ref())
        {
            return None;
        }
        liste.push((gueltig.t, g));
        liste.sort_by_key(|(t, _)| std::cmp::Reverse(*t));
        liste.truncate(ADRESSEN_MAX);
        None
    }

    fn alle(self) -> Vec<InstanzGefunden> {
        self.je_schluessel
            .into_values()
            .flatten()
            .map(|(_, g)| g)
            .collect()
    }
}

/// Die eigenen Adressen zum Signieren: die der Schnittstellen wie [`adressen`] (IPv4 zuerst, ohne
/// Loopback und Link-Local).
fn eigene_adressen(port: u16) -> Vec<String> {
    let ips: Vec<IpAddr> = if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter(|i| !i.is_loopback())
        .map(|i| i.ip())
        .collect();
    adressen(&ips, port)
}

/// Unix-Sekunden für die nächste Signatur: nie kleiner als die vorige + 1, auch wenn die Uhr
/// zurückspringt (LLH-2341).
fn naechster_zeitpunkt(vorher: i64) -> i64 {
    let jetzt = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| i64::try_from(d.as_secs()).unwrap_or(i64::MAX))
        .unwrap_or(0);
    jetzt.max(vorher.saturating_add(1))
}

/// Der Dienst mit signiertem TXT-Eintrag über die aktuellen Adressen.
fn dienst(
    a: &Ankuendigung,
    identitaet: &Identitaet,
    port: u16,
    t: i64,
) -> Result<mdns_sd::ServiceInfo, AppError> {
    let kurz: String = a.kennung.chars().take(8).collect();
    let instanzname = format!("{} ({kurz})", a.name.chars().take(40).collect::<String>());
    let signatur = signiere(identitaet, &eigene_adressen(port), t);
    let txt: Vec<(&str, String)> = a.txt_signiert(&signatur);
    let txt: Vec<(&str, &str)> = txt.iter().map(|(k, v)| (*k, v.as_str())).collect();
    Ok(mdns_sd::ServiceInfo::new(
        DIENST,
        &instanzname,
        &format!("lifeline-{kurz}.local."),
        "",
        port,
        &txt[..],
    )
    .map_err(|e| AppError::Internal(format!("mDNS: {e}")))?
    .enable_addr_auto())
}

/// So lange sammelt die Instanz Adresswechsel, bevor sie neu signiert (LLH-2341).
const NEU_SIGNIEREN_NACH: Duration = Duration::from_millis(500);

/// Startet den Daemon, kündigt die Instanz an und registriert den Sucher. Fehler beim Start
/// halten den Server nicht auf (die Adresse von Hand geht immer). Ändern sich die Adressen der
/// Schnittstellen, signiert die Instanz neu und kündigt sich mit den neuen an (LLH-2341).
pub async fn starte(
    pool: &SqlitePool,
    a: &Ankuendigung,
    identitaet: Identitaet,
    port: u16,
) -> Result<(), AppError> {
    let daemon =
        mdns_sd::ServiceDaemon::new().map_err(|e| AppError::Internal(format!("mDNS: {e}")))?;
    let ereignisse = daemon
        .monitor()
        .map_err(|e| AppError::Internal(format!("mDNS: {e}")))?;
    let mut t = naechster_zeitpunkt(0);
    daemon
        .register(dienst(a, &identitaet, port, t)?)
        .map_err(|e| AppError::Internal(format!("mDNS: {e}")))?;
    let neu = daemon.clone();
    let kennung = a.kennung.clone();
    let a = a.clone();
    std::thread::Builder::new()
        .name("lan-ankuendigung".into())
        .spawn(move || {
            while let Ok(e) = ereignisse.recv() {
                if !matches!(
                    e,
                    mdns_sd::DaemonEvent::IpAdd(_) | mdns_sd::DaemonEvent::IpDel(_)
                ) {
                    continue;
                }
                // Mehrere Wechsel kurz hintereinander ergeben eine Signatur; andere Ereignisse
                // (Antworten im Takt der Anfragen) verzögern sie nicht über die Frist hinaus.
                let bis = Instant::now() + NEU_SIGNIEREN_NACH;
                while let Some(rest) = bis.checked_duration_since(Instant::now()) {
                    if ereignisse.recv_timeout(rest).is_err() {
                        break;
                    }
                }
                t = naechster_zeitpunkt(t);
                match dienst(&a, &identitaet, port, t).map(|d| neu.register(d)) {
                    Ok(Ok(())) => tracing::info!("LAN-Ankündigung mit neuen Adressen signiert"),
                    Ok(Err(e)) => tracing::warn!(fehler = %e, "LAN-Ankündigung nicht erneuert"),
                    Err(e) => tracing::warn!(fehler = %e, "LAN-Ankündigung nicht erneuert"),
                }
            }
        })
        .map_err(|e| AppError::Internal(format!("mDNS: {e}")))?;
    set_sucher(pool, &kennung, Arc::new(MdnsSucher::new(daemon))).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn startbedingung_braucht_schalter_tls_und_kein_loopback() {
        assert_eq!(
            startbedingung(false, true, "0.0.0.0:8443"),
            Err(NichtGestartet::Aus)
        );
        assert_eq!(
            startbedingung(true, false, "0.0.0.0:8443"),
            Err(NichtGestartet::OhneTls)
        );
        assert_eq!(
            startbedingung(true, true, "127.0.0.1:8443"),
            Err(NichtGestartet::Loopback)
        );
        assert_eq!(
            startbedingung(true, true, "[::1]:8443"),
            Err(NichtGestartet::Loopback)
        );
        assert_eq!(startbedingung(true, true, "0.0.0.0:8443"), Ok(8443));
        assert_eq!(startbedingung(true, true, "192.168.1.20:443"), Ok(443));
        assert_eq!(
            NichtGestartet::OhneTls.text(),
            "LAN-Entdeckung braucht --tls"
        );
    }

    #[test]
    fn die_ankuendigung_traegt_nur_kennung_name_fingerabdruck_und_protokoll() {
        let a = Ankuendigung {
            kennung: "k-1".into(),
            name: "ELW 1".into(),
            fingerabdruck: "AB12".into(),
            protokoll: 3,
        };
        let schluessel: Vec<&str> = a.txt().iter().map(|(k, _)| *k).collect();
        assert_eq!(schluessel, ["k", "n", "f", "pv"]);
        assert_eq!(a.txt()[3].1, "3");
    }

    /// Zwei echte Daemons auf derselben Maschine: der eine kündigt an, der andere findet. Braucht
    /// Multicast auf einer Schnittstelle; in Containern ohne Host-Netz fehlt es oft.
    #[test]
    #[ignore = "braucht Multicast auf der Maschine; lokal mit `cargo test -- --ignored`"]
    fn zwei_daemons_finden_einander() {
        let a = Ankuendigung {
            kennung: format!("test-{}", std::process::id()),
            name: "ELW Test".into(),
            fingerabdruck: "AB12".into(),
            protokoll: 3,
        };
        let anbieter = mdns_sd::ServiceDaemon::new().unwrap();
        let txt = a.txt();
        let txt: Vec<(&str, &str)> = txt.iter().map(|(k, v)| (*k, v.as_str())).collect();
        let info = mdns_sd::ServiceInfo::new(
            DIENST,
            "ELW Test",
            "lifeline-test.local.",
            "",
            8443,
            &txt[..],
        )
        .unwrap()
        .enable_addr_auto();
        anbieter.register(info).unwrap();
        let sucher = MdnsSucher::new(mdns_sd::ServiceDaemon::new().unwrap());
        let gefunden = sucher.suche(Duration::from_secs(5), &[]);
        let _ = anbieter.shutdown();
        assert!(
            gefunden
                .iter()
                .any(|g| g.kennung == a.kennung && g.fingerabdruck == "AB12"),
            "{gefunden:?}"
        );
    }

    fn roh(kennung: &str, fp: &str, quelle: &str, adresse: &str) -> InstanzGefunden {
        InstanzGefunden {
            kennung: kennung.into(),
            name: "ELW 1".into(),
            fingerabdruck: fp.into(),
            protokoll: 3,
            adressen: vec![adresse.into()],
            gekoppelt: false,
            mehrfach: false,
            quelle: quelle.into(),
            signatur: None,
        }
    }

    #[test]
    fn eine_faelschung_aus_anderer_quelle_ist_ein_eigener_eintrag() {
        let aus = zusammenfuehren(
            vec![
                roh("k-1", "ECHT", "echt", "https://10.0.0.2:8443"),
                roh("k-1", "ECHT", "falsch", "https://10.0.0.66:8443"),
            ],
            "ich",
        )
        .gefunden;
        assert_eq!(aus.len(), 2, "{aus:?}");
        assert!(aus.iter().all(|a| a.mehrfach), "{aus:?}");
        let adressen: Vec<&[String]> = aus.iter().map(|a| a.adressen.as_slice()).collect();
        assert!(adressen.contains(&&["https://10.0.0.2:8443".to_string()][..]));
        assert!(adressen.contains(&&["https://10.0.0.66:8443".to_string()][..]));
    }

    #[test]
    fn eine_quelle_bleibt_ein_eintrag_ohne_mehrfach() {
        let aus = zusammenfuehren(
            vec![
                roh("k-1", "ECHT", "echt", "https://10.0.0.2:8443"),
                roh("k-1", "ECHT", "echt", "https://[2001:db8::5]:8443"),
            ],
            "ich",
        )
        .gefunden;
        assert_eq!(aus.len(), 1, "{aus:?}");
        assert!(!aus[0].mehrfach);
        assert_eq!(
            aus[0].adressen,
            ["https://10.0.0.2:8443", "https://[2001:db8::5]:8443"]
        );
    }

    #[test]
    fn zusammenfuehren_haelt_eine_faelschung_neben_der_echten_und_begrenzt() {
        let g = |kennung: &str, fp: &str, adresse: &str| roh(kennung, fp, "q", adresse);
        let roh = vec![
            g("k-1", "ECHT", "https://10.0.0.2:8443"),
            g("k-1", "FALSCH", "https://10.0.0.66:8443"),
            g("k-1", "ECHT", "https://10.0.1.2:8443"),
            g("ich", "EIGEN", "https://10.0.0.9:8443"),
        ];
        let aus = zusammenfuehren(roh, "ich").gefunden;
        assert_eq!(aus.len(), 2, "{aus:?}");
        let echt = aus.iter().find(|a| a.fingerabdruck == "ECHT").unwrap();
        assert_eq!(
            echt.adressen,
            ["https://10.0.0.2:8443", "https://10.0.1.2:8443"]
        );
        assert!(aus.iter().any(|a| a.fingerabdruck == "FALSCH"));
        // Ein fremder Fingerabdruck ist keine Mehrfach-Ankündigung derselben Instanz.
        assert!(aus.iter().all(|a| !a.mehrfach), "{aus:?}");
        let viele: Vec<InstanzGefunden> = (0..100)
            .map(|i| g(&format!("k-{i}"), "F", &format!("https://10.0.0.{i}:1")))
            .collect();
        assert_eq!(zusammenfuehren(viele, "ich").gefunden.len(), INSTANZEN_MAX);
        let adressen: Vec<InstanzGefunden> = (0..20)
            .map(|i| g("k-1", "F", &format!("https://10.0.0.{i}:1")))
            .collect();
        assert_eq!(
            zusammenfuehren(adressen, "ich").gefunden[0].adressen.len(),
            ADRESSEN_MAX
        );
    }

    /// 40 Störer mit eigenen Kennungen vor der Ankündigung (LLH-2235): der Eintrag der echten
    /// Instanz trägt `mehrfach`, auch wenn ihr Duplikat hinter der Obergrenze liegt.
    #[test]
    fn mehrfach_gilt_auch_wenn_das_duplikat_hinter_der_obergrenze_liegt() {
        let mut liste = vec![roh("k-1", "ECHT", "echt", "https://10.0.0.2:8443")];
        liste.extend((0..40).map(|i| {
            roh(
                &format!("stoer-{i}"),
                "F",
                &format!("q{i}"),
                &format!("https://10.0.0.{i}:1"),
            )
        }));
        liste.push(roh("k-1", "ECHT", "falsch", "https://10.0.0.66:8443"));
        let aus = zusammenfuehren(liste, "ich").gefunden;
        assert_eq!(aus.len(), INSTANZEN_MAX);
        let echt = aus
            .iter()
            .find(|a| a.quelle == "echt")
            .expect("echt bleibt");
        assert!(echt.mehrfach, "{echt:?}");
    }

    /// Eine Flut von Quellen oder Adressen bleibt beim Einsammeln begrenzt: die Vergleiche laufen
    /// auf dem Laufzeit-Thread (LLH-2235, Review).
    #[test]
    fn je_quelle_begrenzt_quellen_und_adressen() {
        let quellen: Vec<InstanzGefunden> = (0..1000)
            .map(|i| roh("k-1", "F", &format!("q{i}"), "https://10.0.0.1:1"))
            .collect();
        assert_eq!(je_quelle(quellen, "ich").len(), QUELLEN_MAX);
        let mut eine = roh("k-1", "F", "q", "https://10.0.0.1:1");
        eine.adressen = (0..1000).map(|i| format!("https://10.0.{i}.1:1")).collect();
        assert_eq!(
            je_quelle(vec![eine], "ich")[0].adressen.len(),
            ADRESSEN_ROH_MAX
        );
        assert!(QUELLEN_MAX <= 256 && ADRESSEN_ROH_MAX <= 64);
    }

    fn echt() -> Identitaet {
        Identitaet::from_parts("k-1", [7u8; 32])
    }

    fn fp_echt() -> String {
        echt().fingerabdruck()
    }

    /// Eine Ankündigung von `i` aus `quelle`, die mDNS unter `mdns_adresse` liefert und die
    /// `adressen` zum Zeitpunkt `t` signiert.
    fn signiert(
        i: &Identitaet,
        quelle: &str,
        mdns_adresse: &str,
        adressen: &[&str],
        t: i64,
    ) -> InstanzGefunden {
        let mut g = roh(&i.kennung, &i.fingerabdruck(), quelle, mdns_adresse);
        let adressen: Vec<String> = adressen.iter().map(|a| a.to_string()).collect();
        g.signatur = Some(signiere(i, &adressen, t));
        g
    }

    #[test]
    fn eine_signierte_ankuendigung_prueft_und_jede_aenderung_scheitert() {
        let i = echt();
        let s = signiere(
            &i,
            &[
                "https://10.0.9.5:8443".into(),
                "https://[2001:db8::5]:8443".into(),
            ],
            1_700_000_000,
        );
        assert_eq!(s.a, "10.0.9.5:8443,[2001:db8::5]:8443");
        let g = pruefe("k-1", &fp_echt(), &s).expect("gültig");
        assert_eq!(g.pk, i.oeffentlich());
        assert_eq!(g.t, 1_700_000_000);
        assert_eq!(
            g.adressen,
            ["https://10.0.9.5:8443", "https://[2001:db8::5]:8443"]
        );
        let anders = |f: &dyn Fn(&mut Signatur)| {
            let mut x = s.clone();
            f(&mut x);
            x
        };
        // Fremde Adresse, anderer Zeitpunkt, andere Signatur: ungültig.
        for falsch in [
            anders(&|x| x.a = "10.0.9.66:8443".into()),
            anders(&|x| x.t = "1700000001".into()),
            anders(&|x| x.t = "-1".into()),
            anders(&|x| x.sig = signiere(&i, &[], 1).sig),
            anders(&|x| x.sig = "kaputt".into()),
        ] {
            assert_eq!(pruefe("k-1", &fp_echt(), &falsch), None, "{falsch:?}");
        }
        // Andere Kennung, oder ein anderer Schlüssel unter dem echten Fingerabdruck.
        assert_eq!(pruefe("k-2", &fp_echt(), &s), None);
        let fremd = Identitaet::from_parts("k-1", [9u8; 32]);
        let mit_fremdem = signiere(&fremd, &["https://10.0.9.66:8443".into()], 1);
        assert_eq!(pruefe("k-1", &fp_echt(), &mit_fremdem), None);
        assert!(pruefe("k-1", &fremd.fingerabdruck(), &mit_fremdem).is_some());
        // Ohne Adressen bleibt die Ankündigung gültig, nur leer.
        assert_eq!(
            pruefe("k-1", &fp_echt(), &signiere(&i, &[], 5))
                .unwrap()
                .adressen,
            Vec::<String>::new()
        );
    }

    /// Ein TXT-String hält höchstens 255 Byte: bei vielen Adressen fallen IPv6-Adressen zuerst
    /// weg, der ganze Eintrag bleibt klein (RFC 6763 §6.2).
    #[test]
    fn der_txt_eintrag_bleibt_in_den_grenzen_von_mdns() {
        let i = Identitaet::from_parts(&uuid::Uuid::nil().to_string(), [7u8; 32]);
        let mut adressen: Vec<String> = (1..=4)
            .map(|n| format!("https://192.168.100.{n}:65535"))
            .collect();
        adressen.extend(
            (1..=6).map(|n| format!("https://[2001:db8:1234:5678:9abc:def0:1234:{n:04x}]:65535")),
        );
        let s = signiere(&i, &adressen, i64::from(u32::MAX));
        assert!(s.a.len() <= A_MAX, "{}", s.a.len());
        assert!(s.a.starts_with("192.168.100.1:65535,"), "{}", s.a);
        let g = pruefe(&i.kennung, &i.fingerabdruck(), &s).unwrap();
        assert!(
            g.adressen.len() < adressen.len() && g.adressen.len() >= 4,
            "{:?}",
            g.adressen
        );
        let a = Ankuendigung {
            kennung: i.kennung.clone(),
            name: "x".repeat(200),
            fingerabdruck: i.fingerabdruck(),
            protokoll: crate::instanz::PROTOKOLL,
        };
        let txt = a.txt_signiert(&s);
        let schluessel: Vec<&str> = txt.iter().map(|(k, _)| *k).collect();
        assert_eq!(schluessel, ["k", "n", "f", "pv", "pk", "t", "a", "sig"]);
        for (k, v) in &txt {
            assert!(k.len() + 1 + v.len() <= 255, "{k}");
        }
        let gesamt: usize = txt.iter().map(|(k, v)| 1 + k.len() + 1 + v.len()).sum();
        assert!(gesamt <= 600, "{gesamt}");
    }

    /// Mehr als `PROBEN_MAX` Störquellen mit kopierter Kennung und kopiertem Fingerabdruck,
    /// unsigniert oder falsch signiert, vor der echten Ankündigung: die echte Adresse wird zuerst
    /// geprobt (LLH-2341).
    #[test]
    fn stoerquellen_mit_kopierter_kennung_verdraengen_die_signierte_nicht() {
        let i = echt();
        let mut liste: Vec<InstanzGefunden> = (0..40)
            .map(|n| {
                roh(
                    "k-1",
                    &fp_echt(),
                    &format!("q{n}"),
                    &format!("https://10.0.9.{n}:1"),
                )
            })
            .collect();
        for n in 40..60 {
            let mut g = signiert(
                &i,
                &format!("q{n}"),
                &format!("https://10.0.9.{n}:1"),
                &[],
                1,
            );
            g.signatur.as_mut().unwrap().a = format!("10.0.9.{n}:1");
            liste.push(g);
        }
        liste.push(signiert(
            &i,
            "echt",
            "https://10.0.9.200:8443",
            &["https://10.0.9.200:8443"],
            10,
        ));
        let aus = adressen_fuer(liste, "k-1", &i.oeffentlich(), &netz_10_0_9());
        assert_eq!(aus[0], "https://10.0.9.200:8443", "{aus:?}");
        assert_eq!(aus.len(), PROBEN_MAX);
        // Falsch signierte kommen gar nicht in die Proben.
        assert!(
            (40..60).all(|n| !aus.contains(&format!("https://10.0.9.{n}:1"))),
            "{aus:?}"
        );
    }

    /// Eine wiederholte Ankündigung aus fremder Quelle unter fremder Adresse bringt nur die
    /// signierten Adressen, nie die fremde (LLH-2341).
    #[test]
    fn ein_replay_unter_fremder_adresse_bringt_die_fremde_nicht_in_die_proben() {
        let i = echt();
        let echt = signiert(
            &i,
            "echt",
            "https://10.0.9.5:8443",
            &["https://10.0.9.5:8443"],
            10,
        );
        let mut replay = echt.clone();
        replay.quelle = "fremd".into();
        replay.adressen = vec!["https://10.0.9.66:8443".into()];
        assert_eq!(
            adressen_fuer(
                vec![replay.clone()],
                "k-1",
                &i.oeffentlich(),
                &netz_10_0_9()
            ),
            ["https://10.0.9.5:8443"]
        );
        assert_eq!(
            adressen_fuer(vec![replay, echt], "k-1", &i.oeffentlich(), &netz_10_0_9()),
            ["https://10.0.9.5:8443"]
        );
    }

    /// Die neueste Ankündigung zuerst, auch wenn eine ältere früher kam; danach unsignierte.
    #[test]
    fn die_neueste_signierte_zuerst_dann_unsignierte() {
        let i = echt();
        let alt = signiert(&i, "a", "https://10.0.9.1:1", &["https://10.0.9.1:1"], 100);
        let neu = signiert(&i, "b", "https://10.0.9.2:1", &["https://10.0.9.2:1"], 200);
        let ohne = roh("k-1", &fp_echt(), "c", "https://10.0.9.3:1");
        assert_eq!(
            adressen_fuer(
                vec![ohne, alt, neu],
                "k-1",
                &i.oeffentlich(),
                &netz_10_0_9()
            ),
            [
                "https://10.0.9.2:1",
                "https://10.0.9.1:1",
                "https://10.0.9.3:1"
            ]
        );
    }

    /// In der Liste steht eine signierende Instanz einmal: Kopien ohne Signatur fallen weg,
    /// Wiederholungen tragen nur die signierten Adressen, kein `mehrfach` (LLH-2341).
    #[test]
    fn eine_signierende_instanz_steht_einmal_in_der_liste() {
        let i = echt();
        let echt = signiert(
            &i,
            "echt",
            "https://10.0.0.2:8443",
            &["https://10.0.0.2:8443"],
            10,
        );
        let mut replay = echt.clone();
        replay.quelle = "fremd".into();
        replay.adressen = vec!["https://10.0.0.66:8443".into()];
        let alt = signiert(
            &i,
            "echt",
            "https://10.0.0.1:8443",
            &["https://10.0.0.1:8443"],
            5,
        );
        let kopie = roh("k-1", &fp_echt(), "kopie", "https://10.0.0.77:8443");
        let fund = zusammenfuehren(vec![kopie, replay, alt, echt], "ich");
        assert_eq!(fund.gefunden.len(), 1, "{fund:?}");
        assert_eq!(fund.gefunden[0].adressen, ["https://10.0.0.2:8443"]);
        assert!(!fund.gefunden[0].mehrfach);
        assert!(!fund.gekuerzt);
    }

    #[test]
    fn eine_gekuerzte_liste_sagt_es() {
        let viele = |n: usize| -> Vec<InstanzGefunden> {
            (0..n)
                .map(|i| {
                    roh(
                        &format!("k-{i}"),
                        "F",
                        "q",
                        &format!("https://10.0.0.{i}:1"),
                    )
                })
                .collect()
        };
        assert!(!zusammenfuehren(viele(INSTANZEN_MAX), "ich").gekuerzt);
        let fund = zusammenfuehren(viele(INSTANZEN_MAX + 1), "ich");
        assert!(fund.gekuerzt);
        assert_eq!(fund.gefunden.len(), INSTANZEN_MAX);
    }

    /// Beim Sammeln haben gültig signierte Ankündigungen gekoppelter Instanzen Vorrang: je
    /// Signatur einmal, je Schlüssel die neuesten (LLH-2341).
    #[test]
    fn der_vorrang_haelt_die_neuesten_je_schluessel_und_gibt_den_rest_zurueck() {
        let i = echt();
        let vorrang = [i.oeffentlich()];
        let mut v = Vorrang::default();
        // Unsigniert, ein unbekannter Schlüssel, eine kaputte Signatur: zurück an den Aufrufer.
        assert!(v
            .nimm(roh("k-1", &fp_echt(), "q", "https://10.0.0.1:1"), &vorrang)
            .is_some());
        let fremd = Identitaet::from_parts("k-9", [9u8; 32]);
        assert!(v
            .nimm(
                signiert(&fremd, "q", "https://10.0.0.1:1", &[], 1),
                &vorrang
            )
            .is_some());
        let mut kaputt = signiert(&i, "q", "https://10.0.0.1:1", &[], 1);
        kaputt.signatur.as_mut().unwrap().t = "2".into();
        assert!(v.nimm(kaputt, &vorrang).is_some());
        // 100 Wiederholungen derselben Signatur zählen einmal.
        let echt = signiert(
            &i,
            "echt",
            "https://10.0.0.2:1",
            &["https://10.0.0.2:1"],
            50,
        );
        assert!(v.nimm(echt.clone(), &vorrang).is_none());
        for n in 0..100 {
            let mut r = echt.clone();
            r.quelle = format!("r{n}");
            assert!(v.nimm(r, &vorrang).is_none());
        }
        // Ältere weichen neueren, höchstens ADRESSEN_MAX je Schlüssel.
        for t in 0..20 {
            assert!(v
                .nimm(signiert(&i, "alt", "https://10.0.0.3:1", &[], t), &vorrang)
                .is_none());
        }
        let alle = v.alle();
        assert_eq!(alle.len(), ADRESSEN_MAX);
        assert!(
            alle.iter().any(|g| g.quelle == "echt"),
            "die neueste bleibt"
        );
    }

    fn netz_10_0_9() -> Vec<ipnet::IpNet> {
        vec!["10.0.9.0/24".parse().unwrap()]
    }

    /// Störer mit eigenen Kennungen drängen die gesuchte Instanz nicht aus dem Neuauflösen
    /// (LLH-2235): erst nach Kennung und Fingerabdruck filtern, dann begrenzen.
    #[test]
    fn stoerer_mit_eigenen_kennungen_verdraengen_die_gesuchte_nicht() {
        let mut liste: Vec<InstanzGefunden> = (0..40)
            .map(|i| {
                roh(
                    &format!("stoer-{i}"),
                    "F",
                    &format!("q{i}"),
                    &format!("https://10.0.9.{i}:1"),
                )
            })
            .collect();
        liste.push(roh("k-1", "FALSCH", "x", "https://10.0.9.77:8443"));
        liste.push(roh("k-1", &fp_echt(), "echt", "https://10.0.9.200:8443"));
        assert_eq!(
            adressen_fuer(liste, "k-1", &echt().oeffentlich(), &netz_10_0_9()),
            ["https://10.0.9.200:8443"]
        );
    }

    /// Fremde Adressen in derselben Quelle drängen eine erlaubte nicht aus `ADRESSEN_MAX`.
    #[test]
    fn fremde_adressen_einer_quelle_verdraengen_die_erlaubte_nicht() {
        let mut eintrag = roh("k-1", &fp_echt(), "echt", "https://10.0.9.5:8443");
        eintrag.adressen = (0..20)
            .map(|i| format!("https://10.0.1.{i}:8443"))
            .chain(["https://10.0.9.5:8443".to_string()])
            .collect();
        assert_eq!(
            adressen_fuer(vec![eintrag], "k-1", &echt().oeffentlich(), &netz_10_0_9()),
            ["https://10.0.9.5:8443"]
        );
    }

    /// Die Quellen kommen abwechselnd dran, doppelte Adressen einmal, höchstens `PROBEN_MAX`.
    #[test]
    fn adressen_fuer_wechselt_die_quellen_ab_und_begrenzt() {
        let mut viel = roh("k-1", &fp_echt(), "a", "https://10.0.9.1:1");
        viel.adressen = (1..=8).map(|i| format!("https://10.0.9.{i}:1")).collect();
        let wenig = roh("k-1", &fp_echt(), "b", "https://10.0.9.100:1");
        let doppelt = roh("k-1", &fp_echt(), "c", "https://10.0.9.1:1");
        let aus = adressen_fuer(
            vec![viel, wenig, doppelt],
            "k-1",
            &echt().oeffentlich(),
            &netz_10_0_9(),
        );
        assert_eq!(
            aus[..3],
            [
                "https://10.0.9.1:1",
                "https://10.0.9.100:1",
                "https://10.0.9.2:1"
            ]
        );
        assert_eq!(aus.len(), 9, "{aus:?}");
        let quellen: Vec<InstanzGefunden> = (0..40)
            .map(|i| {
                roh(
                    "k-1",
                    &fp_echt(),
                    &format!("q{i}"),
                    &format!("https://10.0.9.{i}:1"),
                )
            })
            .collect();
        assert_eq!(
            adressen_fuer(quellen, "k-1", &echt().oeffentlich(), &netz_10_0_9()).len(),
            PROBEN_MAX
        );
    }

    #[test]
    fn nur_adressen_in_eigenen_netzen_sind_erlaubt() {
        let netze: Vec<ipnet::IpNet> = ["10.0.0.0/24", "2001:db8::/64", "169.254.0.0/16"]
            .iter()
            .map(|n| n.parse().unwrap())
            .collect();
        for gut in ["https://10.0.0.2:8443", "https://[2001:db8::5]:1"] {
            assert!(is_erlaubt(gut, &netze), "{gut}");
        }
        for schlecht in [
            "https://10.0.1.2:8443",
            // Link-Local nie, auch wenn ein eigenes Netz es enthielte.
            "https://169.254.1.1:8443",
            "https://[fe80::1]:8443",
            "https://224.0.0.251:5353",
            "https://0.0.0.0:1",
            "https://elw.local:8443",
            "kaputt",
        ] {
            assert!(!is_erlaubt(schlecht, &netze), "{schlecht}");
        }
    }

    #[test]
    fn adressen_ipv4_zuerst_ohne_loopback_und_link_local() {
        let ips: Vec<IpAddr> = [
            "fe80::1",
            "2001:db8::5",
            "192.168.1.20",
            "127.0.0.1",
            "10.0.0.2",
        ]
        .iter()
        .map(|s| s.parse().unwrap())
        .collect();
        assert_eq!(
            adressen(&ips, 8443),
            [
                "https://10.0.0.2:8443",
                "https://192.168.1.20:8443",
                "https://[2001:db8::5]:8443"
            ]
        );
    }
}
