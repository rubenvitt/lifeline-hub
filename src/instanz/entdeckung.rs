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

use crate::error::AppError;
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
    fn suche(&self, dauer: Duration) -> Vec<InstanzGefunden>;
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

/// Führt Ankündigungen zusammen (LLH-1497, Review): gleiche Kennung, gleicher Fingerabdruck UND
/// gleiche Quelle ergeben einen Eintrag mit allen Adressen. Eine Ankündigung mit fremdem
/// Fingerabdruck unter derselben Kennung bleibt ein eigener Eintrag und verdrängt die echte nicht;
/// eine mit gleichem Fingerabdruck aus anderer Quelle auch, und beide tragen dann `mehrfach`
/// (LLH-2181: Kennung und Fingerabdruck stehen offen in der Ankündigung). Ohne die eigene Instanz,
/// mit Obergrenzen.
pub fn zusammenfuehren(roh: Vec<InstanzGefunden>, ich: &str) -> Vec<InstanzGefunden> {
    let mut aus: Vec<InstanzGefunden> = Vec::new();
    for mut g in roh {
        if g.kennung == ich
            || g.kennung.is_empty()
            || g.kennung.len() > TEXT_MAX
            || g.fingerabdruck.len() > TEXT_MAX
        {
            continue;
        }
        g.name = g.name.chars().take(TEXT_MAX).collect();
        let gleich = aus.iter().position(|a| {
            a.kennung == g.kennung && a.fingerabdruck == g.fingerabdruck && a.quelle == g.quelle
        });
        match gleich {
            Some(i) => {
                for adresse in g.adressen {
                    if !aus[i].adressen.contains(&adresse) {
                        aus[i].adressen.push(adresse);
                    }
                }
            }
            None if aus.len() < INSTANZEN_MAX => aus.push(g),
            None => {}
        }
    }
    let schluessel: Vec<(String, String)> = aus
        .iter()
        .map(|a| (a.kennung.clone(), a.fingerabdruck.clone()))
        .collect();
    for a in &mut aus {
        a.adressen.sort();
        a.adressen.truncate(ADRESSEN_MAX);
        a.mehrfach = schluessel
            .iter()
            .filter(|(k, f)| *k == a.kennung && *f == a.fingerabdruck)
            .count()
            > 1;
    }
    aus.sort_by(|a, b| a.name.cmp(&b.name).then(a.kennung.cmp(&b.kennung)));
    aus
}

/// Der Sucher dieser Instanz, falls einer registriert ist.
async fn registrierter_sucher(pool: &SqlitePool) -> Result<Option<Arc<dyn Sucher>>, AppError> {
    let ich: String = sqlx::query_scalar("SELECT kennung FROM instanz_identitaet")
        .fetch_one(pool)
        .await?;
    Ok(sucher_registry()
        .read()
        .ok()
        .and_then(|r| r.get(&ich).cloned()))
}

/// Sucht `dauer` lang und liefert die gefundenen Instanzen ohne die eigene. „Schon gekoppelt“
/// gilt nur für eine Kopplung mit gültiger Zuordnung der Org `org_id` (die anderer Orgs sieht ihr
/// Admin nicht). Leer, wenn die Entdeckung hier nicht läuft.
pub async fn suche(
    pool: &SqlitePool,
    dauer: Duration,
    org_id: Option<i64>,
) -> Result<Vec<InstanzGefunden>, AppError> {
    if !is_an(pool).await? {
        return Ok(Vec::new());
    }
    let ich: String = sqlx::query_scalar("SELECT kennung FROM instanz_identitaet")
        .fetch_one(pool)
        .await?;
    let Some(sucher) = registrierter_sucher(pool).await? else {
        return Ok(Vec::new());
    };
    let roh = tokio::task::spawn_blocking(move || sucher.suche(dauer))
        .await
        .map_err(|e| AppError::Internal(e.to_string()))?;
    let mut gefunden = zusammenfuehren(roh, &ich);
    if let Some(org_id) = org_id {
        for g in &mut gefunden {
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
    Ok(gefunden)
}

/// Adressen, unter denen die Instanz mit dieser Kennung und diesem Fingerabdruck gerade
/// angekündigt ist (Neuauflösen einer Direktkopplung, Spec „Eine Direktkopplung findet ihre
/// Gegenstelle neu“), nur die in den eigenen Netzen ([`is_erlaubt`], LLH-2181).
pub async fn suche_kennung(
    pool: &SqlitePool,
    kennung: &str,
    fingerabdruck: &str,
    dauer: Duration,
) -> Result<Vec<String>, AppError> {
    let netze = match registrierter_sucher(pool).await? {
        Some(s) => tokio::task::spawn_blocking(move || s.eigene_netze())
            .await
            .map_err(|e| AppError::Internal(e.to_string()))?,
        None => return Ok(Vec::new()),
    };
    Ok(suche(pool, dauer, None)
        .await?
        .into_iter()
        .filter(|g| g.kennung == kennung && g.fingerabdruck == fingerabdruck)
        .flat_map(|g| g.adressen)
        .filter(|a| is_erlaubt(a, &netze))
        .collect())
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
    fn suche(&self, dauer: Duration) -> Vec<InstanzGefunden> {
        let _riegel = self
            .eine_zur_zeit
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let Ok(empfang) = self.daemon.browse(DIENST) else {
            return Vec::new();
        };
        let ende = Instant::now() + dauer;
        let mut aus = Vec::new();
        while let Some(rest) = ende.checked_duration_since(Instant::now()) {
            match empfang.recv_timeout(rest) {
                Ok(mdns_sd::ServiceEvent::ServiceResolved(s)) => {
                    let wert = |k: &str| s.get_property_val_str(k).map(str::to_string);
                    let (Some(kennung), Some(fp)) = (wert("k"), wert("f")) else {
                        continue;
                    };
                    let ips: Vec<IpAddr> =
                        s.get_addresses().iter().map(|a| a.to_ip_addr()).collect();
                    aus.push(InstanzGefunden {
                        kennung,
                        name: wert("n").unwrap_or_default(),
                        fingerabdruck: fp,
                        protokoll: wert("pv").and_then(|p| p.parse().ok()).unwrap_or(0),
                        adressen: adressen(&ips, s.get_port()),
                        gekoppelt: false,
                        mehrfach: false,
                        quelle: format!("{}|{}", s.get_fullname(), s.get_hostname()),
                    });
                }
                Ok(_) => {}
                Err(_) => break,
            }
        }
        let _ = self.daemon.stop_browse(DIENST);
        aus
    }

    fn eigene_netze(&self) -> Vec<ipnet::IpNet> {
        netze_der_schnittstellen()
    }
}

/// Startet den Daemon, kündigt die Instanz an und registriert den Sucher. Fehler beim Start
/// halten den Server nicht auf (die Adresse von Hand geht immer).
pub async fn starte(pool: &SqlitePool, a: &Ankuendigung, port: u16) -> Result<(), AppError> {
    let daemon =
        mdns_sd::ServiceDaemon::new().map_err(|e| AppError::Internal(format!("mDNS: {e}")))?;
    let kurz: String = a.kennung.chars().take(8).collect();
    let instanzname = format!("{} ({kurz})", a.name.chars().take(40).collect::<String>());
    let txt: Vec<(&str, String)> = a.txt();
    let txt: Vec<(&str, &str)> = txt.iter().map(|(k, v)| (*k, v.as_str())).collect();
    let info = mdns_sd::ServiceInfo::new(
        DIENST,
        &instanzname,
        &format!("lifeline-{kurz}.local."),
        "",
        port,
        &txt[..],
    )
    .map_err(|e| AppError::Internal(format!("mDNS: {e}")))?
    .enable_addr_auto();
    daemon
        .register(info)
        .map_err(|e| AppError::Internal(format!("mDNS: {e}")))?;
    set_sucher(pool, &a.kennung, Arc::new(MdnsSucher::new(daemon))).await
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
        let gefunden = sucher.suche(Duration::from_secs(5));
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
        );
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
        );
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
        let aus = zusammenfuehren(roh, "ich");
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
        assert_eq!(zusammenfuehren(viele, "ich").len(), INSTANZEN_MAX);
        let adressen: Vec<InstanzGefunden> = (0..20)
            .map(|i| g("k-1", "F", &format!("https://10.0.0.{i}:1")))
            .collect();
        assert_eq!(
            zusammenfuehren(adressen, "ich")[0].adressen.len(),
            ADRESSEN_MAX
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
