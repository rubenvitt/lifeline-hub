//! Adapterart „HiOrg-Server (EFS)“ (LLH-1634): liest über die Schnittstelle für
//! Einsatz-Führungs-Software (EFS-API 2.0 des HiOrg-Servers) die **zum Abruf freigegebenen**
//! Einsätze einer Org und schreibt sie in dieselben Verträge wie die neutralen Arten:
//!
//! - je Veranstaltung eine Zeile in `veranstaltung_extern`, danach der Abgleich der
//!   Einsatzvorschläge (`alarmuebernahme::veranstaltung::abgleichen_tx`, LLH-1192 Teil 3);
//! - die eingeteilten Einsatzkräfte als Stammdaten-Schnappschuss, den ein Admin im
//!   Stammdaten-Eingang bestätigt (`stammdaten_eingang::schnappschuss`, G1).
//!
//! Die EFS-API ist ein `POST` mit Formularfeldern `apikey`, `version` und `action` an eine feste
//! Adresse; jede Antwort ist JSON mit `status` `OK` oder `FEHLER` (dann `fehler`), auch bei einem
//! falschen Schlüssel mit HTTP 200. `getveranstaltungen` liefert je Schicht eine Zeile,
//! `getveranstaltung` die Einzelheiten einer Schicht. Eine Veranstaltung fasst ihre Schichten
//! zusammen (`veranstaltung_id`). Zeiten kommen als Unix-Sekunden, als Text oder Zahl.
//!
//! Benannt nach der Anwendung, weil sie wirklich diese anbindet (Regel aus LLH-1589: HiOrg nur
//! dort, wo eine HiOrg-Anbindung gebaut wird).

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};

use age::secrecy::ExposeSecret;
use chrono::{DateTime, Utc};
use futures::future::BoxFuture;
use serde_json::{json, Map, Value};
use sqlx::SqliteConnection;

use crate::adapter::art::{AdapterArt, Fehlschlag, Feld, OhneUebernahme, Platz, Uebernahme};
use crate::adapter::repo::Adapter;
use crate::adapter::ziel::AbrufKontext;
use crate::adapter::zustand::AdapterFehler;
use crate::error::AppError;
use crate::stammdaten_eingang::json as stammdaten_json;
use crate::stammdaten_eingang::schnappschuss::{self, Anzahl};
use crate::veranstaltung_extern::vertrag::{
    Veranstaltung, VeranstaltungsArt, VeranstaltungsStatus, BEMERKUNG_MAX, ID_MAX, NAME_MAX,
    ORT_MAX,
};

/// Code der Art, wie er in `adapter.art` steht.
pub const CODE: &str = "hiorg_efs";

/// Die feste Adresse der EFS-API.
pub const ADRESSE: &str = "https://www.hiorg-server.de/api/efs/";

/// Herkunft der Kennungen im Stammdaten-Eingang (`hiorg_ek_id`).
pub const HERKUNFT: &str = "HiOrg-Server";

/// Höchstzahl der Schichten eines Laufs. Mehr ist ein sichtbarer Fehler, kein Abschneiden: was
/// fehlte, gälte sonst als entfernt und beendete offene Vorschläge.
pub const SCHICHTEN_MAX: usize = 100;

/// Antwortdeckel der Liste (100 Schichten zu je höchstens einigen hundert Byte).
const DECKEL_LISTE: usize = 256 * 1024;

/// Antwortdeckel einer Schicht (mit allen Einsatzkräften und -mitteln).
const DECKEL_SCHICHT: usize = 512 * 1024;

const PLATZ_SCHLUESSEL: &str = "apikey";

const PLAETZE: &[Platz] = &[Platz {
    name: PLATZ_SCHLUESSEL,
    bezeichnung: "API-Key",
    pflicht: true,
    intern: false,
}];

/// Der Weg zur EFS-API: eine Aktion senden, die rohe Antwort lesen (mit Deckel).
trait Efs: Sync {
    fn aktion<'a>(
        &'a self,
        aktion: &'a str,
        zusatz: &'a [(&'a str, &'a str)],
        deckel: usize,
    ) -> BoxFuture<'a, Result<Vec<u8>, Fehlschlag>>;
}

/// Der echte Weg: über den Abrufkontext (Zielschutz, Client, Deckel).
struct EfsUeberKontext<'a> {
    kontext: &'a AbrufKontext<'a>,
    apikey: &'a str,
}

/// Formularfelder einer Aktion (`application/x-www-form-urlencoded`).
fn formular(apikey: &str, aktion: &str, zusatz: &[(&str, &str)]) -> String {
    let mut s = form_urlencoded::Serializer::new(String::new());
    s.append_pair("apikey", apikey);
    s.append_pair("version", "2");
    s.append_pair("action", aktion);
    for (k, v) in zusatz {
        s.append_pair(k, v);
    }
    s.finish()
}

impl Efs for EfsUeberKontext<'_> {
    fn aktion<'a>(
        &'a self,
        aktion: &'a str,
        zusatz: &'a [(&'a str, &'a str)],
        deckel: usize,
    ) -> BoxFuture<'a, Result<Vec<u8>, Fehlschlag>> {
        Box::pin(async move {
            let anfrage = self
                .kontext
                .request(reqwest::Method::POST, ADRESSE)?
                .header(
                    reqwest::header::CONTENT_TYPE,
                    "application/x-www-form-urlencoded",
                )
                .header(reqwest::header::ACCEPT, "application/json")
                .body(formular(self.apikey, aktion, zusatz));
            let antwort = self.kontext.send(anfrage).await?;
            Ok(self.kontext.read_bytes(antwort, deckel).await?.to_vec())
        })
    }
}

/// Was eine Antwort mit `status: FEHLER` bedeutet.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EfsFehler {
    /// Der Schlüssel gilt nicht (`ungueltiger key`).
    Schluessel,
    /// Die Schicht gibt es nicht (mehr) (`einsatz nicht gefunden`).
    NichtGefunden,
    /// Unlesbar oder ein anderer Fehler.
    Sonst,
}

impl From<EfsFehler> for Fehlschlag {
    fn from(f: EfsFehler) -> Self {
        Fehlschlag::new(match f {
            EfsFehler::Schluessel => AdapterFehler::Abgelehnt,
            EfsFehler::NichtGefunden | EfsFehler::Sonst => AdapterFehler::AntwortUngueltig,
        })
    }
}

/// Liest eine Antwort: ein Objekt mit `status: OK`, sonst der eingeordnete Fehler. Den Text von
/// `fehler` gibt die Art nie weiter (nur einen Code).
fn auswerten(rumpf: &[u8]) -> Result<Map<String, Value>, EfsFehler> {
    let Ok(Value::Object(o)) = serde_json::from_slice::<Value>(rumpf) else {
        return Err(EfsFehler::Sonst);
    };
    match o.get("status").and_then(Value::as_str).map(str::trim) {
        Some(s) if s.eq_ignore_ascii_case("ok") => Ok(o),
        Some(s) if s.eq_ignore_ascii_case("fehler") => {
            let fehler = o
                .get("fehler")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_lowercase();
            if fehler.contains("key") {
                Err(EfsFehler::Schluessel)
            } else if fehler.contains("nicht gefunden") {
                Err(EfsFehler::NichtGefunden)
            } else {
                Err(EfsFehler::Sonst)
            }
        }
        _ => Err(EfsFehler::Sonst),
    }
}

/// Ein Wert als getrimmter Text; Zahlen gelten als Text, alles andere als leer.
fn text(o: &Map<String, Value>, feld: &str) -> String {
    match o.get(feld) {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

/// Höchstens `max` Zeichen; gekürzt endet der Text mit „…“.
fn kuerze(t: &str, max: usize) -> String {
    if t.chars().count() <= max {
        return t.to_string();
    }
    let mut aus: String = t.chars().take(max.saturating_sub(1)).collect();
    aus = aus.trim_end().to_string();
    aus.push('…');
    aus
}

/// Unix-Sekunden (Text oder Zahl) → UTC; leer oder unplausibel → `None`.
fn zeitpunkt(o: &Map<String, Value>, feld: &str) -> Option<DateTime<Utc>> {
    let s: i64 = text(o, feld).parse().ok()?;
    let t = DateTime::<Utc>::from_timestamp(s, 0)?;
    crate::zeit::JAHRE
        .contains(&chrono::Datelike::year(&t))
        .then_some(t)
}

/// Eine Zeile aus `getveranstaltungen`.
#[derive(Debug, Clone, PartialEq, Eq)]
struct SchichtKopf {
    id: String,
    veranstaltung_id: String,
    stichwort: String,
    zeitpunkt: Option<DateTime<Utc>>,
    bemerkung: String,
}

fn lies_liste(o: &Map<String, Value>) -> Result<Vec<SchichtKopf>, Fehlschlag> {
    let zeilen = match o.get("einsaetze") {
        None | Some(Value::Null) => return Ok(Vec::new()),
        Some(Value::Array(a)) => a,
        Some(_) => return Err(Fehlschlag::new(AdapterFehler::AntwortUngueltig)),
    };
    if zeilen.len() > SCHICHTEN_MAX {
        return Err(Fehlschlag::new(AdapterFehler::ZuGross));
    }
    let mut aus = Vec::with_capacity(zeilen.len());
    let mut gesehen = std::collections::HashSet::new();
    for z in zeilen {
        let Value::Object(z) = z else {
            return Err(Fehlschlag::new(AdapterFehler::AntwortUngueltig));
        };
        let id = text(z, "id");
        if id.is_empty() || id.chars().count() > ID_MAX || !gesehen.insert(id.clone()) {
            return Err(Fehlschlag::new(AdapterFehler::AntwortUngueltig));
        }
        let mut veranstaltung_id = text(z, "veranstaltung_id");
        if veranstaltung_id.is_empty() {
            veranstaltung_id = id.clone();
        }
        if veranstaltung_id.chars().count() > ID_MAX {
            return Err(Fehlschlag::new(AdapterFehler::AntwortUngueltig));
        }
        aus.push(SchichtKopf {
            id,
            veranstaltung_id,
            stichwort: text(z, "stichwort"),
            zeitpunkt: zeitpunkt(z, "zeitpunkt"),
            bemerkung: text(z, "zeitraum_bemerk"),
        });
    }
    Ok(aus)
}

/// Die Einzelheiten einer Schicht, so weit Lifeline sie liest.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Schicht {
    veranstaltung_id: String,
    stichwort: String,
    beginn: DateTime<Utc>,
    ende: DateTime<Utc>,
    zeitraum: String,
    ort: String,
    bemerkung: String,
    dienstnummer: String,
    kraefte: Vec<Kraft>,
}

/// Eine eingeteilte Einsatzkraft (nur, was der Stammdaten-Eingang liest).
#[derive(Debug, Clone, PartialEq, Eq)]
struct Kraft {
    kennung: String,
    name: String,
    telefon: String,
    qualifikationen: Vec<String>,
}

fn lies_kraft(o: &Map<String, Value>) -> Option<Kraft> {
    let nachname = text(o, "nachname");
    let vorname = text(o, "vorname");
    let name = match (nachname.is_empty(), vorname.is_empty()) {
        (true, true) => return None,
        (false, false) => format!("{nachname}, {vorname}"),
        (false, true) => nachname,
        (true, false) => vorname,
    };
    let mut qualifikationen: Vec<String> = Vec::new();
    for feld in ["fw_qual", "med_qual", "fuehr_qual", "bes_ausbild"] {
        for q in text(o, feld).split([',', ';']) {
            let q = q.trim();
            if !q.is_empty() && !qualifikationen.iter().any(|a| a.eq_ignore_ascii_case(q)) {
                qualifikationen.push(q.to_string());
            }
        }
    }
    Some(Kraft {
        kennung: text(o, "hiorg_ek_id"),
        name,
        telefon: text(o, "tel_mobil"),
        qualifikationen,
    })
}

fn lies_schicht(kopf: &SchichtKopf, o: &Map<String, Value>) -> Result<Schicht, Fehlschlag> {
    let beginn = zeitpunkt(o, "beginn")
        .or(kopf.zeitpunkt)
        .ok_or(Fehlschlag::new(AdapterFehler::AntwortUngueltig))?;
    let ende = zeitpunkt(o, "ende")
        .filter(|e| *e >= beginn)
        .unwrap_or(beginn);
    let ort = match o.get("eort") {
        Some(Value::Object(e)) => Some(text(e, "freitext"))
            .filter(|t| !t.is_empty())
            .unwrap_or_else(|| text(e, "objekt")),
        _ => String::new(),
    };
    let mut stichwort = text(o, "stichwort");
    if stichwort.is_empty() {
        stichwort = kopf.stichwort.clone();
    }
    let mut zeitraum = text(o, "zeitraum_bemerk");
    if zeitraum.is_empty() {
        zeitraum = kopf.bemerkung.clone();
    }
    let kraefte = match o.get("einsatzkraefte_imeinsatz") {
        Some(Value::Array(a)) => a
            .iter()
            .filter_map(|k| match k {
                Value::Object(k) => lies_kraft(k),
                _ => None,
            })
            .collect(),
        _ => Vec::new(),
    };
    Ok(Schicht {
        veranstaltung_id: kopf.veranstaltung_id.clone(),
        stichwort,
        beginn,
        ende,
        zeitraum,
        ort,
        bemerkung: text(o, "bemerkung"),
        dienstnummer: text(o, "dienstnummer"),
        kraefte,
    })
}

/// Uhrzeit einer Schicht, wie HiOrg sie zeigt (deutsche Zeit; HiOrg-Server gibt es nur im
/// deutschsprachigen Raum).
fn ortszeit(t: DateTime<Utc>) -> chrono::DateTime<chrono_tz::Tz> {
    t.with_timezone(&chrono_tz::Europe::Berlin)
}

/// „03.07. 16:00–23:00“ bzw. über Mitternacht „03.07. 22:00 – 04.07. 06:00“.
fn zeitspanne(beginn: DateTime<Utc>, ende: DateTime<Utc>) -> String {
    let (b, e) = (ortszeit(beginn), ortszeit(ende));
    if b.date_naive() == e.date_naive() {
        format!("{}–{}", b.format("%d.%m. %H:%M"), e.format("%H:%M"))
    } else {
        format!(
            "{} – {}",
            b.format("%d.%m. %H:%M"),
            e.format("%d.%m. %H:%M")
        )
    }
}

/// Fasst die Schichten einer Veranstaltung zusammen (nach Beginn sortiert).
fn veranstaltung(id: &str, schichten: &[Schicht]) -> Option<Veranstaltung> {
    let erste = schichten.first()?;
    let beginn = schichten.iter().map(|s| s.beginn).min()?;
    let ende = schichten.iter().map(|s| s.ende).max()?;
    let name = schichten
        .iter()
        .map(|s| s.stichwort.as_str())
        .find(|s| !s.is_empty())
        .unwrap_or("Veranstaltung");
    let ort = schichten
        .iter()
        .map(|s| s.ort.as_str())
        .find(|s| !s.is_empty())
        .unwrap_or_default();

    let mut absaetze: Vec<String> = Vec::new();
    if !erste.dienstnummer.is_empty() {
        absaetze.push(format!("Dienstnummer {}", erste.dienstnummer));
    }
    let mut zeilen = vec!["Schichten:".to_string()];
    for s in schichten {
        let spanne = zeitspanne(s.beginn, s.ende);
        zeilen.push(if s.zeitraum.is_empty() {
            format!("· {spanne}")
        } else {
            format!("· {spanne} {}", s.zeitraum)
        });
    }
    absaetze.push(zeilen.join("\n"));
    let mut bemerkungen: Vec<&str> = Vec::new();
    for s in schichten {
        if !s.bemerkung.is_empty() && !bemerkungen.contains(&s.bemerkung.as_str()) {
            bemerkungen.push(&s.bemerkung);
        }
    }
    absaetze.extend(bemerkungen.into_iter().map(str::to_string));

    Some(Veranstaltung {
        extern_id: id.to_string(),
        name: kuerze(name, NAME_MAX),
        art: VeranstaltungsArt::Sonstiges,
        status: VeranstaltungsStatus::Zugesagt,
        ort: kuerze(ort, ORT_MAX),
        veranstalter: String::new(),
        bemerkung: kuerze(&absaetze.join("\n\n"), BEMERKUNG_MAX),
        beginn_at: crate::zeit::formatiere_utc(beginn),
        ende_at: crate::zeit::formatiere_utc(ende),
    })
}

/// Die eingeteilten Kräfte aller Schichten als Körper im Vertrag „Stammdaten-Abruf“, einmal je
/// Kennung (die erste Nennung zählt). `None`, wenn niemand eingeteilt ist.
fn stammdaten_koerper(schichten: &[Schicht]) -> Option<String> {
    let mut je_kennung: BTreeMap<String, &Kraft> = BTreeMap::new();
    let mut ohne_kennung: Vec<&Kraft> = Vec::new();
    for k in schichten.iter().flat_map(|s| &s.kraefte) {
        if k.kennung.is_empty() {
            if !ohne_kennung.iter().any(|o| o.name == k.name) {
                ohne_kennung.push(k);
            }
        } else {
            je_kennung.entry(k.kennung.clone()).or_insert(k);
        }
    }
    let personal: Vec<Value> = je_kennung
        .into_values()
        .chain(ohne_kennung)
        .map(|k| {
            let mut e = Map::new();
            if !k.kennung.is_empty() {
                e.insert("kennung".into(), json!(k.kennung));
            }
            e.insert("herkunft".into(), json!(HERKUNFT));
            e.insert("name".into(), json!(k.name));
            if !k.telefon.is_empty() {
                e.insert("telefon".into(), json!(k.telefon));
            }
            if !k.qualifikationen.is_empty() {
                e.insert("qualifikationen".into(), json!(k.qualifikationen));
            }
            Value::Object(e)
        })
        .collect();
    (!personal.is_empty()).then(|| json!({ "personal": personal }).to_string())
}

/// Der Stammdaten-Teil der Übernahme.
struct Kraefte {
    koerper: String,
    fingerabdruck: String,
    anzahl: Anzahl,
}

fn kraefte(schichten: &[Schicht]) -> Result<Option<Kraefte>, Fehlschlag> {
    let Some(koerper) = stammdaten_koerper(schichten) else {
        return Ok(None);
    };
    let (paket, _, _) = stammdaten_json::lies_paket(koerper.as_bytes()).map_err(|f| {
        Fehlschlag::new(match f {
            stammdaten_json::JsonFehler::ZuGross => AdapterFehler::ZuGross,
            _ => AdapterFehler::AntwortUngueltig,
        })
    })?;
    Ok(Some(Kraefte {
        fingerabdruck: stammdaten_json::fingerabdruck(&paket),
        anzahl: Anzahl::von(&paket),
        koerper,
    }))
}

/// Was ein Lauf abgeholt hat, für die zweite Phase.
struct Abgeholt {
    veranstaltungen: Vec<Veranstaltung>,
    kraefte: Option<Kraefte>,
    vorschlaege_geaendert: AtomicBool,
}

/// Erste Phase ohne Netzdetails: Liste, dann jede Schicht einzeln, dann zusammenfassen.
async fn abholen(efs: &dyn Efs) -> Result<Abgeholt, Fehlschlag> {
    let liste = auswerten(&efs.aktion("getveranstaltungen", &[], DECKEL_LISTE).await?)?;
    let koepfe = lies_liste(&liste)?;
    let mut je_veranstaltung: BTreeMap<String, Vec<Schicht>> = BTreeMap::new();
    for kopf in &koepfe {
        let rumpf = efs
            .aktion(
                "getveranstaltung",
                &[("id", kopf.id.as_str())],
                DECKEL_SCHICHT,
            )
            .await?;
        let o = match auswerten(&rumpf) {
            Ok(o) => o,
            // Zwischen Liste und Abruf zurückgezogen: diese Schicht fehlt, der Lauf nicht.
            Err(EfsFehler::NichtGefunden) => continue,
            Err(f) => return Err(f.into()),
        };
        let s = lies_schicht(kopf, &o)?;
        je_veranstaltung
            .entry(s.veranstaltung_id.clone())
            .or_default()
            .push(s);
    }
    let mut veranstaltungen = Vec::with_capacity(je_veranstaltung.len());
    let mut alle = Vec::new();
    for (id, mut schichten) in je_veranstaltung {
        schichten.sort_by_key(|s| (s.beginn, s.ende));
        if let Some(v) = veranstaltung(&id, &schichten) {
            veranstaltungen.push(v);
        }
        alle.extend(schichten);
    }
    Ok(Abgeholt {
        veranstaltungen,
        kraefte: kraefte(&alle)?,
        vorschlaege_geaendert: AtomicBool::new(false),
    })
}

impl Uebernahme for Abgeholt {
    fn anzahl(&self) -> i64 {
        self.veranstaltungen.len() as i64 + self.kraefte.as_ref().map_or(0, |k| k.anzahl.personal)
    }

    fn uebernehmen<'a>(
        &'a self,
        conn: &'a mut SqliteConnection,
        adapter: &'a Adapter,
    ) -> BoxFuture<'a, Result<i64, AppError>> {
        Box::pin(async move {
            let jetzt = crate::zeit::jetzt();
            let n = crate::veranstaltung_extern::repo::uebernehmen(
                conn,
                adapter.org_id,
                &adapter.id,
                &self.veranstaltungen,
                &jetzt,
            )
            .await?;
            let vorschlaege = crate::alarmuebernahme::veranstaltung::abgleichen_tx(
                conn,
                adapter.org_id,
                &adapter.id,
                &adapter.name,
                &jetzt,
            )
            .await?;
            // Läuft bei belegter Datenbank womöglich mehrmals; es zählt der letzte Versuch.
            self.vorschlaege_geaendert
                .store(vorschlaege > 0, Ordering::Relaxed);
            let neu = match &self.kraefte {
                Some(k) => i64::from(
                    schnappschuss::ablegen(
                        conn,
                        &adapter.id,
                        adapter.org_id,
                        &k.koerper,
                        &k.fingerabdruck,
                        &k.anzahl,
                        &jetzt,
                    )
                    .await?,
                ),
                None => 0,
            };
            Ok(n + vorschlaege + neu)
        })
    }

    fn nach_commit<'a>(
        &'a self,
        _pool: &'a sqlx::SqlitePool,
        live: &'a crate::live::LiveHub,
        adapter: &'a Adapter,
    ) -> futures::future::BoxFuture<'a, ()> {
        Box::pin(async move {
            if self.vorschlaege_geaendert.load(Ordering::Relaxed) {
                live.publiziere_einsatzvorschlaege(adapter.org_id);
            }
        })
    }
}

/// Die Art „HiOrg-Server (EFS)“. Ohne Zustand.
#[derive(Debug, Default)]
pub struct HiorgEfsArt;

impl AdapterArt for HiorgEfsArt {
    fn code(&self) -> &'static str {
        CODE
    }
    fn bezeichnung(&self) -> &'static str {
        "HiOrg-Server (EFS)"
    }
    fn plaetze(&self) -> &'static [Platz] {
        PLAETZE
    }
    fn felder(&self) -> &'static [Feld] {
        &[]
    }
    /// Ein Lauf sind 1 + n Anfragen an den HiOrg-Server.
    fn intervall_min_s(&self) -> i64 {
        600
    }
    fn intervall_vorschlag_s(&self) -> i64 {
        1800
    }

    fn abrufen<'a>(
        &'a self,
        kontext: &'a AbrufKontext<'a>,
    ) -> BoxFuture<'a, Result<Box<dyn Uebernahme>, Fehlschlag>> {
        Box::pin(async move {
            let apikey = kontext
                .geheimnis(PLATZ_SCHLUESSEL)
                .ok_or(Fehlschlag::new(AdapterFehler::GeheimnisFehlt))?;
            let efs = EfsUeberKontext {
                kontext,
                apikey: apikey.expose_secret(),
            };
            if kontext.is_probe {
                // „Verbindung prüfen“: eine Anfrage, im Budget der Admin-Anfrage.
                auswerten(&efs.aktion("checkapikey", &[], DECKEL_LISTE).await?)?;
                return Ok(Box::new(OhneUebernahme(0)) as Box<dyn Uebernahme>);
            }
            Ok(Box::new(abholen(&efs).await?) as Box<dyn Uebernahme>)
        })
    }
}

#[cfg(test)]
#[path = "hiorg_efs/tests.rs"]
mod tests;
