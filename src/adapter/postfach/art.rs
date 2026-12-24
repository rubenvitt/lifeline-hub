//! Adapterart `postfach` („Postfach (IMAP)“, LLH-1195, Design-Doc
//! `docs/superpowers/specs/2026-12-24-h102pt2t-postfach-alarme-design.md`).
//!
//! Der Lauf holt neue Depeschen ab ([`super::imap`]), die Übernahme liest und deutet sie
//! ([`super::mail`]) und legt sie wie jede Meldung des Alarm-Eingangs ab. Was die Anbindung
//! zwischen den Läufen behält (Cursor, vorgemerkte Mails, Zählung der Abgewiesenen), steht als
//! [`Stand`] in `adapter.art_stand`.

use std::sync::{Arc, LazyLock, Mutex, OnceLock};

use futures::future::BoxFuture;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::SqliteConnection;

use super::imap::{self, Abholung, Auftrag, Cursor, PostfachFehler, PostfachZiel};
use super::mail::{self, Absenderliste, MailProfil};
use crate::adapter::art::{
    AdapterArt, Fehlschlag, Feld, FeldTyp, OhneUebernahme, Platz, Uebernahme,
};
use crate::adapter::repo::Adapter;
use crate::adapter::ziel::AbrufKontext;
use crate::adapter::zustand::AdapterFehler;
use crate::alarmuebernahme::freitext::{self, Bezeichnungen};
use crate::alarmuebernahme::{Folge, Profil};
use crate::error::AppError;

/// Code der Art, wie er in `adapter.art` steht.
pub const CODE: &str = "postfach";

/// Vorgabe des Ordners.
pub const ORDNER_VORGABE: &str = "INBOX";

/// Vorgabe des Ports (IMAP über TLS).
pub const PORT_VORGABE: u16 = 993;

/// Höchstlänge eines Ordnernamens.
pub const ORDNER_MAX: usize = 200;

/// Was die Anbindung zwischen den Läufen behält (`adapter.art_stand`, JSON).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Stand {
    /// Server, Benutzer und Ordner, für die der Cursor gilt; ändert sich einer, beginnt er neu.
    #[serde(default)]
    pub schluessel: String,
    #[serde(default)]
    pub cursor: Option<Cursor>,
    /// UIDs, die übernommen sind: der nächste Lauf markiert sie als gelesen und legt sie ab.
    #[serde(default)]
    pub erledigt: Vec<u32>,
    #[serde(default)]
    pub abgewiesen: Abgewiesene,
}

/// Zählung der Mails, die liegen blieben (Absender nicht freigegeben, zu groß, unlesbar).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Abgewiesene {
    #[serde(default)]
    pub anzahl: i64,
    /// UTC in `zeit::FORMAT`.
    #[serde(default)]
    pub zuletzt_at: Option<String>,
    /// Absender der letzten (für die Absenderliste).
    #[serde(default)]
    pub absender: Option<String>,
}

impl Stand {
    /// Liest den gespeicherten Stand; Unlesbares gilt als kein Stand (dann setzt der nächste Lauf
    /// die Basis neu, holt also nichts nach).
    pub fn lesen(roh: Option<&str>) -> Stand {
        roh.and_then(|r| serde_json::from_str(r).ok())
            .unwrap_or_default()
    }
}

/// Wofür ein Cursor gilt.
fn schluessel(ziel: &PostfachZiel<'_>) -> String {
    format!(
        "{}:{}|{}|{}",
        ziel.host.to_ascii_lowercase(),
        ziel.port,
        ziel.benutzer,
        ziel.ordner
    )
}

/// Holt ab. Produktiv der echte Client, in Tests ein Skript.
pub trait Abholer: Send + Sync + 'static {
    fn abholen<'a>(
        &'a self,
        ziel: &'a PostfachZiel<'a>,
        auftrag: Auftrag<'a>,
    ) -> BoxFuture<'a, Result<Abholung, PostfachFehler>>;
}

struct EchterAbholer;

impl Abholer for EchterAbholer {
    fn abholen<'a>(
        &'a self,
        ziel: &'a PostfachZiel<'a>,
        auftrag: Auftrag<'a>,
    ) -> BoxFuture<'a, Result<Abholung, PostfachFehler>> {
        Box::pin(async move {
            match tls_config() {
                Some(tls) => imap::abholen(ziel, tls, auftrag).await,
                None => Err(PostfachFehler::Tls),
            }
        })
    }
}

/// Die TLS-Konfiguration des Prozesses; `None` ohne Vertrauensanker (dann scheitert jeder Abruf
/// mit `Tls`, nie ohne Prüfung).
fn tls_config() -> Option<Arc<rustls::ClientConfig>> {
    static TLS: OnceLock<Option<Arc<rustls::ClientConfig>>> = OnceLock::new();
    TLS.get_or_init(|| {
        crate::instanz::zertifikat::webpki_config()
            .map(Arc::new)
            .map_err(|e| tracing::warn!("Postfach: keine Vertrauensanker des Systems: {e}"))
            .ok()
    })
    .clone()
}

pub struct PostfachArt {
    abholer: Arc<dyn Abholer>,
}

impl PostfachArt {
    /// Die Art dieses Builds, mit dem echten Client.
    pub fn produktiv() -> Self {
        PostfachArt::new(Arc::new(EchterAbholer))
    }

    /// Mit einem anderen Abholer (Tests).
    pub fn new(abholer: Arc<dyn Abholer>) -> Self {
        PostfachArt { abholer }
    }
}

const PLAETZE: &[Platz] = &[Platz::new("passwort", "Passwort", true)];

/// Die Felder: Server, Anmeldung, Ordner, Absender, Profil und die Bezeichnungen des Freitexts.
static FELDER: LazyLock<Vec<Feld>> = LazyLock::new(|| {
    let mut felder = vec![
        Feld {
            name: "host",
            bezeichnung: "Server",
            typ: FeldTyp::Host,
            pflicht: true,
            max: 253,
        },
        Feld {
            name: "port",
            bezeichnung: "Port",
            typ: FeldTyp::Zahl,
            pflicht: false,
            max: 0,
        },
        Feld {
            name: "benutzer",
            bezeichnung: "Benutzer",
            typ: FeldTyp::Text,
            pflicht: true,
            max: 256,
        },
        Feld {
            name: "ordner",
            bezeichnung: "Ordner",
            typ: FeldTyp::Text,
            pflicht: false,
            max: ORDNER_MAX,
        },
        Feld {
            name: "ablage",
            bezeichnung: "Ablageordner",
            typ: FeldTyp::Text,
            pflicht: false,
            max: ORDNER_MAX,
        },
        Feld {
            name: "absender",
            bezeichnung: "Erlaubte Absender",
            typ: FeldTyp::Text,
            pflicht: true,
            max: 2048,
        },
        Feld {
            name: "profil",
            bezeichnung: "Profil",
            typ: FeldTyp::Text,
            pflicht: true,
            max: 20,
        },
    ];
    felder.extend(freitext::FELDER.iter().map(|f| Feld {
        name: f.einstellung,
        bezeichnung: f.bezeichnung,
        typ: FeldTyp::Text,
        pflicht: false,
        max: 500,
    }));
    felder
});

/// Das Ziel aus Einstellungen und Passwort; fehlt etwas (nach `check_einstellungen` nur bei
/// Altdaten), ist es `ZielUngueltig`.
pub fn postfach_ziel<'a>(
    einstellungen: &'a Map<String, Value>,
    passwort: Option<&'a age::secrecy::SecretString>,
    lan_erlaubt: bool,
) -> Result<PostfachZiel<'a>, AdapterFehler> {
    let text = |name: &str| einstellungen.get(name).and_then(Value::as_str);
    let port = match einstellungen.get("port").and_then(Value::as_i64) {
        None => PORT_VORGABE,
        Some(p) => u16::try_from(p)
            .ok()
            .filter(|p| *p != 0)
            .ok_or(AdapterFehler::ZielUngueltig)?,
    };
    Ok(PostfachZiel {
        host: text("host").ok_or(AdapterFehler::ZielUngueltig)?,
        port,
        lan_erlaubt,
        benutzer: text("benutzer").ok_or(AdapterFehler::ZielUngueltig)?,
        passwort: passwort.ok_or(AdapterFehler::GeheimnisFehlt)?,
        ordner: text("ordner").unwrap_or(ORDNER_VORGABE),
        ablage: text("ablage"),
    })
}

/// Das Profil der Anbindung.
pub fn profil(einstellungen: &Map<String, Value>) -> Option<MailProfil> {
    einstellungen
        .get("profil")
        .and_then(Value::as_str)
        .and_then(|p| MailProfil::parse(p))
}

fn check_ordner(name: &str, bezeichnung: &str) -> Result<(), String> {
    if name.chars().any(char::is_control) || name.contains('"') || name.contains('\\') {
        return Err(format!("{bezeichnung}: ungültiger Ordnername"));
    }
    Ok(())
}

impl AdapterArt for PostfachArt {
    fn code(&self) -> &'static str {
        CODE
    }
    fn bezeichnung(&self) -> &'static str {
        "Postfach (IMAP)"
    }
    fn plaetze(&self) -> &'static [Platz] {
        PLAETZE
    }
    fn felder(&self) -> &'static [Feld] {
        &FELDER
    }
    fn intervall_min_s(&self) -> i64 {
        15
    }
    fn intervall_vorschlag_s(&self) -> i64 {
        30
    }
    fn is_alarm(&self) -> bool {
        true
    }

    fn check_extra(&self, einstellungen: &Map<String, Value>) -> Result<(), String> {
        let text = |name: &str| einstellungen.get(name).and_then(Value::as_str);
        if let Some(port) = einstellungen.get("port").and_then(Value::as_i64) {
            if !(1..=65535).contains(&port) {
                return Err("Port: muss zwischen 1 und 65535 liegen".into());
            }
        }
        if profil(einstellungen).is_none() {
            return Err(
                "Profil: erlaubt sind „freitext“, „normalform“, „fireboard“ und „fe2“".into(),
            );
        }
        Absenderliste::lesen(text("absender").unwrap_or_default())?;
        let ordner = text("ordner").unwrap_or(ORDNER_VORGABE);
        check_ordner(ordner, "Ordner")?;
        if let Some(ablage) = text("ablage") {
            check_ordner(ablage, "Ablageordner")?;
            if ablage.eq_ignore_ascii_case(ordner) {
                return Err("Ablageordner: muss ein anderer Ordner sein".into());
            }
        }
        for f in freitext::FELDER {
            if let Some(liste) = text(f.einstellung) {
                if freitext::zerlege(liste).len() > freitext::BEZEICHNUNGEN_JE_FELD_MAX {
                    return Err(format!(
                        "{}: höchstens {} Bezeichnungen",
                        f.bezeichnung,
                        freitext::BEZEICHNUNGEN_JE_FELD_MAX
                    ));
                }
            }
        }
        Ok(())
    }

    fn abrufen<'a>(
        &'a self,
        kontext: &'a AbrufKontext<'a>,
    ) -> BoxFuture<'a, Result<Box<dyn Uebernahme>, Fehlschlag>> {
        Box::pin(async move {
            let e = kontext.einstellungen;
            let ziel = postfach_ziel(e, kontext.geheimnis("passwort"), kontext.lan_erlaubt())?;
            let profil = profil(e).ok_or(AdapterFehler::EinstellungUngueltig)?;
            let absender = Absenderliste::lesen(
                e.get("absender")
                    .and_then(Value::as_str)
                    .unwrap_or_default(),
            )
            .map_err(|_| AdapterFehler::EinstellungUngueltig)?;
            let stand = Stand::lesen(kontext.art_stand());
            let schluessel = schluessel(&ziel);
            let gilt = stand.schluessel == schluessel;
            let auftrag = Auftrag {
                probe: kontext.is_probe,
                cursor: stand.cursor.filter(|_| gilt),
                erledigt: if gilt { &stand.erledigt } else { &[] },
                absender: &absender,
            };
            let abholung = self
                .abholer
                .abholen(&ziel, auftrag)
                .await
                .map_err(|f| Fehlschlag::new(f.adapter_fehler()))?;
            if kontext.is_probe {
                let n = abholung.im_ordner.map_or(0, i64::from);
                return Ok(Box::new(OhneUebernahme(n)) as Box<dyn Uebernahme>);
            }
            Ok(Box::new(PostfachUebernahme {
                abholung,
                stand,
                schluessel,
                profil,
                bezeichnungen: Bezeichnungen::aus(e),
                folgen: Mutex::new(Vec::new()),
            }) as Box<dyn Uebernahme>)
        })
    }
}

/// Die zweite Phase: Mails lesen, deuten, ablegen; den Stand fortschreiben.
struct PostfachUebernahme {
    abholung: Abholung,
    stand: Stand,
    schluessel: String,
    profil: MailProfil,
    bezeichnungen: Bezeichnungen,
    /// Was die Ablage ausgelöst hat, für die Schritte nach dem Commit (der letzte Versuch zählt).
    folgen: Mutex<Vec<Folge>>,
}

impl PostfachUebernahme {
    /// Der Stand nach diesem Abruf.
    fn neuer_stand(&self, unlesbar: &[u32], jetzt: &str) -> Stand {
        let mut abgewiesen = self.stand.abgewiesen.clone();
        let anzahl = self.abholung.abgewiesen.len() + unlesbar.len();
        if anzahl > 0 {
            abgewiesen.anzahl += i64::try_from(anzahl).unwrap_or(i64::MAX);
            abgewiesen.zuletzt_at = Some(jetzt.to_string());
            if let Some(a) = self.abholung.abgewiesen.last() {
                abgewiesen.absender = a.absender.clone();
            }
        }
        Stand {
            schluessel: self.schluessel.clone(),
            cursor: self.abholung.cursor,
            // Unlesbare bleiben ungelesen liegen, wie Abgewiesene.
            erledigt: self
                .abholung
                .mails
                .iter()
                .map(|m| m.uid)
                .filter(|u| !unlesbar.contains(u))
                .collect(),
            abgewiesen,
        }
    }
}

impl Uebernahme for PostfachUebernahme {
    fn anzahl(&self) -> i64 {
        i64::try_from(self.abholung.mails.len()).unwrap_or(i64::MAX)
    }

    fn uebernehmen<'a>(
        &'a self,
        conn: &'a mut SqliteConnection,
        adapter: &'a Adapter,
    ) -> BoxFuture<'a, Result<i64, AppError>> {
        Box::pin(async move {
            let jetzt = crate::zeit::jetzt();
            let zone = org_zone(conn, adapter.org_id).await?;
            let mut folgen = Vec::new();
            let mut unlesbar = Vec::new();
            for m in &self.abholung.mails {
                let Some(depesche) = mail::lesen(&m.roh) else {
                    unlesbar.push(m.uid);
                    continue;
                };
                let gedeutet = mail::deuten(&depesche, self.profil, &self.bezeichnungen, zone);
                folgen.push(
                    crate::alarmuebernahme::adapter::melden_tx(
                        &mut *conn,
                        adapter,
                        Profil::Postfach,
                        &gedeutet.inhalt,
                        gedeutet.alarm.as_ref(),
                        &jetzt,
                    )
                    .await?,
                );
            }
            for a in &self.abholung.abgewiesen {
                tracing::info!(
                    adapter = %adapter.id,
                    domain = %a.absender.as_deref().map(mail::domain_von).unwrap_or(""),
                    grund = ?a.grund,
                    "Postfach: Mail abgewiesen"
                );
            }
            if !unlesbar.is_empty() {
                tracing::warn!(adapter = %adapter.id, anzahl = unlesbar.len(), "Postfach: Mail unlesbar");
            }
            let stand = self.neuer_stand(&unlesbar, &jetzt);
            sqlx::query("UPDATE adapter SET art_stand = ? WHERE id = ?")
                .bind(serde_json::to_string(&stand).map_err(|e| AppError::Internal(e.to_string()))?)
                .bind(&adapter.id)
                .execute(&mut *conn)
                .await?;
            let n = i64::try_from(folgen.len()).unwrap_or(i64::MAX);
            *self.folgen.lock().unwrap_or_else(|e| e.into_inner()) = folgen;
            Ok(n)
        })
    }

    fn nach_commit<'a>(
        &'a self,
        pool: &'a sqlx::SqlitePool,
        live: &'a crate::live::LiveHub,
        adapter: &'a Adapter,
    ) -> BoxFuture<'a, ()> {
        Box::pin(async move {
            let folgen = self.folgen.lock().map(|f| f.clone()).unwrap_or_default();
            for folge in &folgen {
                crate::alarmuebernahme::nach_commit(pool, live, adapter.org_id, folge).await;
            }
        })
    }
}

/// Zeitzone der Org (Zeiten ohne Versatz im Freitext).
pub(crate) async fn org_zone(
    conn: &mut SqliteConnection,
    org_id: i64,
) -> Result<chrono_tz::Tz, AppError> {
    let zone: Option<Option<String>> =
        sqlx::query_scalar("SELECT zeitzone FROM org_einstellungen WHERE org_id = ?")
            .bind(org_id)
            .fetch_optional(&mut *conn)
            .await?;
    Ok(crate::zeitdarstellung::wirksame_zone(
        None,
        zone.flatten().as_deref(),
    ))
}

#[cfg(test)]
mod tests;
