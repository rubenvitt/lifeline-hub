//! Rückmeldungen und Verfügbarkeit aus Divera 24/7 als Zahl (LLH-2739).
//!
//! Divera nennt am Alarm, wer wie geantwortet hat (`ucr_answered`), und über `pull/all` die
//! Personalverfügbarkeit der Einheit (`monitor`). Lifeline Hub übernimmt davon nur Zahlen: je
//! Rückmeldestatus, wie viele geantwortet haben, und je Verfügbarkeitsstatus, wie viele ihn gesetzt
//! haben. Benutzer-IDs, Zeitpunkte und Notizen werden hier nur gezählt und gleich verworfen; sie
//! verlassen diese Datei nicht (Entwurf LLH-2739, Variante B).
//!
//! Der Swagger (Fassung 4.1.1) ist bei beiden Formen ungenau: `ucr_answered` heißt dort „Array von
//! Integer“, im Betrieb kommt ein Objekt je Status-ID; `monitor.1` heißt „string“. Die Zähler
//! nehmen jede bekannte Form an und zählen im Zweifel nichts, statt falsch zu zählen.

use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use utoipa::ToSchema;

use crate::alarmuebernahme::normalform::{wert_text, wert_zahl};

/// Höchstlänge eines Status- oder Qualifikationsnamens aus Divera.
pub const NAME_MAX: usize = 60;

/// Höchstzahl der Einträge einer Zählung (Status oder Qualifikationen).
pub const EINTRAEGE_MAX: usize = 30;

/// Eine Zahl mit ihrem Namen, etwa „Komme · 8“.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[schema(as = DiveraZahl)]
pub struct Zahl {
    pub name: String,
    pub anzahl: i64,
}

/// Die Rückmeldungen eines Divera-Alarms als Zahl (LLH-2739).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[schema(as = DiveraRueckmeldungen)]
pub struct Rueckmeldungen {
    /// Je Rückmeldestatus in der Reihenfolge der Einheit; die Status der Einsatzrückmeldung
    /// stehen auch mit 0 da.
    pub status: Vec<Zahl>,
    /// Wie viele überhaupt geantwortet haben, auch ohne erkennbaren Status.
    pub beantwortet: i64,
    /// Wie viele alarmiert wurden (`count_recipients`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alarmiert: Option<i64>,
    /// Wann sich die Zahlen zuletzt geändert haben (UTC); setzt der Lauf.
    #[serde(default)]
    pub geaendert_at: String,
}

impl Rueckmeldungen {
    /// Dieselben Zahlen, gleich welcher Zeitpunkt.
    pub fn gleiche_zahlen(&self, andere: &Rueckmeldungen) -> bool {
        self.status == andere.status
            && self.beantwortet == andere.beantwortet
            && self.alarmiert == andere.alarmiert
    }
}

/// Die Personalverfügbarkeit einer Divera-Einheit als Zahl (LLH-2739).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[schema(as = DiveraVerfuegbarkeit)]
pub struct Personalverfuegbarkeit {
    /// Je Verfügbarkeitsstatus in der Reihenfolge der Einheit.
    pub status: Vec<Zahl>,
    /// Aufschlüsselung des ersten Status nach Qualifikation, nur Einträge über 0. Für die übrigen
    /// Status gibt es sie bewusst nicht: in kleinen Gruppen verriete „1 NotSan nicht verfügbar“
    /// eine Person.
    pub qualifikationen: Vec<Zahl>,
    /// Wann sich die Zahlen zuletzt geändert haben (UTC); setzt der Lauf.
    #[serde(default)]
    pub geaendert_at: String,
}

impl Personalverfuegbarkeit {
    /// Dieselben Zahlen, gleich welcher Zeitpunkt.
    pub fn gleiche_zahlen(&self, andere: &Personalverfuegbarkeit) -> bool {
        self.status == andere.status && self.qualifikationen == andere.qualifikationen
    }
}

/// Namen und Reihenfolgen der Einheit aus `cluster` (`pull/all`): Status und Qualifikationen.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Namen {
    #[serde(default)]
    status: HashMap<i64, String>,
    /// `statussorting`: Reihenfolge der Status nach Zeit (Verfügbarkeit).
    #[serde(default)]
    reihenfolge: Vec<i64>,
    /// `statussorting_alarm`: die Status der Einsatzrückmeldung.
    #[serde(default)]
    alarm: Vec<i64>,
    #[serde(default)]
    qualifikationen: HashMap<i64, String>,
    #[serde(default)]
    quali_reihenfolge: Vec<i64>,
}

fn kennung(v: &Value) -> Option<i64> {
    wert_zahl(v)
        .filter(|z| z.fract() == 0.0 && *z >= 0.0 && *z < 1e15)
        .map(|z| z as i64)
}

fn kennung_text(k: &str) -> Option<i64> {
    k.trim().parse::<i64>().ok().filter(|z| *z >= 0)
}

fn anzahl(v: &Value) -> Option<i64> {
    wert_zahl(v)
        .filter(|z| z.fract() == 0.0 && *z >= 0.0 && *z < 1e9)
        .map(|z| z as i64)
}

fn kurz(name: String) -> String {
    name.chars().take(NAME_MAX).collect()
}

/// Liest `id → {name}` (oder `id → "Name"`) aus einem Katalog der Einheit.
fn katalog(wert: Option<&Value>) -> HashMap<i64, String> {
    let mut namen = HashMap::new();
    let Some(Value::Object(o)) = wert else {
        return namen;
    };
    for (k, v) in o {
        let Some(id) = kennung_text(k).or_else(|| v.get("id").and_then(kennung)) else {
            continue;
        };
        let name = match v {
            Value::String(_) => wert_text(v),
            Value::Object(e) => ["name", "title", "shortname"]
                .iter()
                .find_map(|f| e.get(*f).and_then(wert_text)),
            _ => None,
        };
        if let Some(name) = name {
            namen.insert(id, kurz(name));
        }
    }
    namen
}

fn reihe(wert: Option<&Value>) -> Vec<i64> {
    match wert {
        Some(Value::Array(l)) => l.iter().filter_map(kennung).collect(),
        _ => Vec::new(),
    }
}

impl Namen {
    /// Aus `data.cluster` einer `pull/all`-Antwort.
    pub fn aus_cluster(cluster: &Value) -> Namen {
        Namen {
            status: katalog(cluster.get("status")),
            reihenfolge: reihe(cluster.get("statussorting")),
            alarm: reihe(cluster.get("statussorting_alarm")),
            qualifikationen: katalog(cluster.get("qualification")),
            quali_reihenfolge: reihe(cluster.get("qualificationsorting")),
        }
    }

    fn status_name(&self, id: i64) -> String {
        self.status
            .get(&id)
            .cloned()
            .unwrap_or_else(|| format!("Status {id}"))
    }

    fn quali_name(&self, id: i64) -> String {
        self.qualifikationen
            .get(&id)
            .cloned()
            .unwrap_or_else(|| format!("Qualifikation {id}"))
    }
}

/// Ordnet `zahlen` nach `reihenfolge`, danach die übrigen nach Kennung. Mit `auch_null` stehen die
/// Kennungen der Reihenfolge auch ohne Eintrag (0) da.
fn geordnet(
    zahlen: &BTreeMap<i64, i64>,
    reihenfolge: &[i64],
    auch_null: bool,
    name: impl Fn(i64) -> String,
) -> Vec<Zahl> {
    let mut liste = Vec::new();
    for id in reihenfolge {
        if liste.iter().any(|(i, _)| i == id) {
            continue;
        }
        match zahlen.get(id) {
            Some(n) => liste.push((*id, *n)),
            None if auch_null => liste.push((*id, 0)),
            None => {}
        }
    }
    for (id, n) in zahlen {
        if !reihenfolge.contains(id) {
            liste.push((*id, *n));
        }
    }
    liste
        .into_iter()
        .take(EINTRAEGE_MAX)
        .map(|(id, anzahl)| Zahl {
            name: name(id),
            anzahl,
        })
        .collect()
}

/// Ob alle Schlüssel eines Objekts Kennungen sind (eine Liste je Benutzer), nicht Felder einer
/// einzelnen Rückmeldung wie `ts` oder `note`.
fn nur_kennungen(o: &Map<String, Value>) -> bool {
    o.keys().all(|k| kennung_text(k).is_some())
}

/// Zählt die Rückmeldungen eines Divera-Alarms. `None`, wenn der Alarm keine trägt oder ihre Form
/// unbekannt ist. Die Namen der Status kommen aus `namen`; ohne sie heißt ein Status „Status n“.
pub fn rueckmeldungen(alarm: &Value, namen: &Namen) -> Option<Rueckmeldungen> {
    let o = alarm.as_object()?;
    let mut je_status: BTreeMap<i64, i64> = BTreeMap::new();
    let mut ohne_status = 0_i64;
    match o.get("ucr_answered")? {
        // Im Betrieb: je Status-ID die Antwortenden, als Objekt je Benutzer oder als Liste.
        // Ein Eintrag, dessen Schlüssel kein Status ist (`{"ts": …}`), ist eine einzelne Antwort.
        Value::Object(gruppen) => {
            for (k, v) in gruppen {
                let status = kennung_text(k)?;
                match v {
                    Value::Object(e) if nur_kennungen(e) => {
                        *je_status.entry(status).or_default() += e.len() as i64;
                    }
                    Value::Array(l) => {
                        *je_status.entry(status).or_default() += l.len() as i64;
                    }
                    Value::Object(_) | Value::Number(_) | Value::Bool(_) | Value::String(_) => {
                        ohne_status += 1;
                    }
                    Value::Null => {}
                }
            }
        }
        // Laut Swagger: eine Liste. Einträge mit `status_id` zählen je Status, sonst nur insgesamt.
        Value::Array(liste) => {
            for e in liste {
                match e.get("status_id").and_then(kennung) {
                    Some(status) => *je_status.entry(status).or_default() += 1,
                    None => ohne_status += 1,
                }
            }
        }
        Value::Null => {}
        _ => return None,
    }
    let beantwortet = je_status.values().sum::<i64>() + ohne_status;
    Some(Rueckmeldungen {
        status: geordnet(&je_status, &namen.alarm, true, |id| namen.status_name(id)),
        beantwortet,
        alarmiert: o.get("count_recipients").and_then(anzahl),
        geaendert_at: String::new(),
    })
}

/// Eine Gesamtzahl aus einem Eintrag des Monitors: die Zahl selbst oder ein Feld `all`, `total`,
/// `count`.
fn gesamt(v: &Value) -> Option<i64> {
    match v {
        Value::Number(_) | Value::String(_) => anzahl(v),
        Value::Object(o) => ["all", "total", "count"]
            .iter()
            .find_map(|f| o.get(*f).and_then(anzahl)),
        _ => None,
    }
}

fn quali_zahlen(v: &Value) -> BTreeMap<i64, i64> {
    let mut zahlen = BTreeMap::new();
    let Some(o) = v.as_object() else {
        return zahlen;
    };
    let Some(Value::Object(q)) = ["qualification", "qualifications"]
        .iter()
        .find_map(|f| o.get(*f))
    else {
        return zahlen;
    };
    for (k, w) in q {
        if let (Some(id), Some(n)) = (kennung_text(k), gesamt(w)) {
            if n > 0 {
                zahlen.insert(id, n);
            }
        }
    }
    zahlen
}

/// Liest die anonyme Personalverfügbarkeit (`monitor.1`, „Anzahl eingetragener Nutzer, getrennt
/// nach Status-ID, wiederum getrennt nach Qualifikation“) aus `data.monitor` einer
/// `pull/all`-Antwort. `monitor.2` und `monitor.3` (IDs und Namen) liest es nie. `None`, wenn
/// nichts Zählbares darin steht.
pub fn verfuegbarkeit(monitor: &Value, namen: &Namen) -> Option<Personalverfuegbarkeit> {
    let roh = monitor.get("1")?;
    // Der Swagger nennt `monitor.1` einen Text; dann steht das Objekt als JSON darin.
    let geparst;
    let anonym = match roh {
        Value::String(s) => {
            geparst = serde_json::from_str::<Value>(s).ok()?;
            &geparst
        }
        v => v,
    };
    let eintraege = anonym.as_object()?;
    let mut je_status: BTreeMap<i64, i64> = BTreeMap::new();
    let mut qualis: BTreeMap<i64, BTreeMap<i64, i64>> = BTreeMap::new();
    for (k, v) in eintraege {
        let Some(status) = kennung_text(k) else {
            continue;
        };
        let Some(n) = gesamt(v) else {
            continue;
        };
        je_status.insert(status, n);
        qualis.insert(status, quali_zahlen(v));
    }
    if je_status.is_empty() {
        return None;
    }
    let status = geordnet(&je_status, &namen.reihenfolge, false, |id| {
        namen.status_name(id)
    });
    // Der erste Status der Reihenfolge (meist „verfügbar“), auch wenn er gerade 0 hat.
    let erster = namen
        .reihenfolge
        .iter()
        .find(|id| je_status.contains_key(id))
        .or_else(|| je_status.keys().next())
        .copied();
    let qualifikationen = erster
        .and_then(|id| qualis.get(&id))
        .map(|q| {
            geordnet(q, &namen.quali_reihenfolge, false, |id| {
                namen.quali_name(id)
            })
        })
        .unwrap_or_default();
    Some(Personalverfuegbarkeit {
        status,
        qualifikationen,
        geaendert_at: String::new(),
    })
}

/// Die Antwort von `pull/all` passt nicht.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PullUngueltig;

/// Liest aus einer `pull/all`-Antwort nur `cluster` (Namen) und `monitor` (Verfügbarkeit); alles
/// andere bleibt ungelesen.
pub fn aus_pull(antwort: &[u8]) -> Result<(Namen, Option<Personalverfuegbarkeit>), PullUngueltig> {
    let wurzel: Value = serde_json::from_slice(antwort).map_err(|_| PullUngueltig)?;
    if wurzel.get("success").and_then(Value::as_bool) != Some(true) {
        return Err(PullUngueltig);
    }
    let data = wurzel.get("data").ok_or(PullUngueltig)?;
    let namen = data
        .get("cluster")
        .map(Namen::aus_cluster)
        .unwrap_or_default();
    let verfuegbarkeit = data.get("monitor").and_then(|m| verfuegbarkeit(m, &namen));
    Ok((namen, verfuegbarkeit))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn cluster() -> Value {
        json!({
            "status": {
                "11": {"id": 11, "name": "Komme"},
                "12": {"id": 12, "name": "Komme später"},
                "13": {"id": 13, "name": "Komme nicht"},
                "21": {"id": 21, "name": "Verfügbar"},
                "22": {"id": 22, "name": "Bedingt verfügbar"},
                "23": {"id": 23, "name": "Nicht verfügbar"}
            },
            "statussorting": [21, 22, 23],
            "statussorting_alarm": [11, 12, 13],
            "qualification": {
                "5": {"id": 5, "name": "Notfallsanitäter"},
                "6": {"id": 6, "name": "Rettungssanitäter"},
                "7": {"id": 7, "name": "Gruppenführer"}
            },
            "qualificationsorting": [5, 6, 7]
        })
    }

    fn namen() -> Namen {
        Namen::aus_cluster(&cluster())
    }

    fn z(name: &str, anzahl: i64) -> Zahl {
        Zahl {
            name: name.into(),
            anzahl,
        }
    }

    #[test]
    fn rueckmeldungen_je_status_als_objekt() {
        let alarm = json!({
            "ucr_answered": {
                "11": {"101": {"ts": 1, "note": "mit Rad"}, "102": {"ts": 2, "note": ""}},
                "13": {"103": {"ts": 3, "note": "krank"}}
            },
            "count_recipients": 21
        });
        let r = rueckmeldungen(&alarm, &namen()).unwrap();
        assert_eq!(
            r.status,
            vec![z("Komme", 2), z("Komme später", 0), z("Komme nicht", 1)]
        );
        assert_eq!(r.beantwortet, 3);
        assert_eq!(r.alarmiert, Some(21));
        // Nichts von den Einträgen geht mit: keine Kennung, keine Notiz.
        let text = serde_json::to_string(&r).unwrap();
        assert!(!text.contains("101") && !text.contains("Rad") && !text.contains("krank"));
    }

    #[test]
    fn rueckmeldungen_als_listen_je_status() {
        let alarm = json!({"ucr_answered": {"12": [101, 102], "11": []}});
        let r = rueckmeldungen(&alarm, &namen()).unwrap();
        assert_eq!(
            r.status,
            vec![z("Komme", 0), z("Komme später", 2), z("Komme nicht", 0)]
        );
        assert_eq!(r.beantwortet, 2);
        assert_eq!(r.alarmiert, None);
    }

    #[test]
    fn rueckmeldungen_als_liste_laut_swagger() {
        let alarm = json!({"ucr_answered": [101, 102, 103]});
        let r = rueckmeldungen(&alarm, &Namen::default()).unwrap();
        assert!(r.status.is_empty());
        assert_eq!(r.beantwortet, 3);
        let mit_status = json!({"ucr_answered": [{"status_id": 11}, {"status_id": 11}, {}]});
        let r = rueckmeldungen(&mit_status, &namen()).unwrap();
        assert_eq!(r.status[0], z("Komme", 2));
        assert_eq!(r.beantwortet, 3);
    }

    #[test]
    fn einzelne_antwort_ohne_status_zaehlt_nur_insgesamt() {
        // Form des e2e-Doppels von LLH-1193: je Benutzer ein Eintrag.
        let alarm = json!({"ucr_answered": {"1": {"ts": 1}}});
        let r = rueckmeldungen(&alarm, &Namen::default()).unwrap();
        assert!(r.status.is_empty());
        assert_eq!(r.beantwortet, 1);
    }

    #[test]
    fn unbekannte_form_zaehlt_nichts() {
        assert_eq!(rueckmeldungen(&json!({}), &namen()), None);
        assert_eq!(
            rueckmeldungen(&json!({"ucr_answered": "x"}), &namen()),
            None
        );
        assert_eq!(
            rueckmeldungen(&json!({"ucr_answered": {"komme": [1]}}), &namen()),
            None
        );
    }

    #[test]
    fn ohne_namen_heisst_der_status_nach_seiner_kennung() {
        let alarm = json!({"ucr_answered": {"11": {"101": {}}}});
        let r = rueckmeldungen(&alarm, &Namen::default()).unwrap();
        assert_eq!(r.status, vec![z("Status 11", 1)]);
    }

    #[test]
    fn verfuegbarkeit_mit_qualifikationen_nur_fuer_den_ersten_status() {
        let monitor = json!({
            "1": {
                "23": {"all": 9, "qualification": {"5": 1, "6": 4}},
                "21": {"all": 14, "qualification": {"5": 3, "6": 6, "7": 2, "8": 0}},
                "22": {"all": 5, "qualification": {"5": 1}}
            },
            "2": {"21": {"5": [101, 102, 103]}},
            "3": {"101": {"status": 21, "note": "bis 18 Uhr"}}
        });
        let v = verfuegbarkeit(&monitor, &namen()).unwrap();
        assert_eq!(
            v.status,
            vec![
                z("Verfügbar", 14),
                z("Bedingt verfügbar", 5),
                z("Nicht verfügbar", 9)
            ]
        );
        assert_eq!(
            v.qualifikationen,
            vec![
                z("Notfallsanitäter", 3),
                z("Rettungssanitäter", 6),
                z("Gruppenführer", 2)
            ]
        );
        let text = serde_json::to_string(&v).unwrap();
        assert!(!text.contains("101") && !text.contains("18 Uhr"));
    }

    #[test]
    fn verfuegbarkeit_als_text_und_als_reine_zahl() {
        let monitor = json!({"1": "{\"21\": 4, \"23\": 2}"});
        let v = verfuegbarkeit(&monitor, &namen()).unwrap();
        assert_eq!(v.status, vec![z("Verfügbar", 4), z("Nicht verfügbar", 2)]);
        assert!(v.qualifikationen.is_empty());
    }

    #[test]
    fn verfuegbarkeit_ohne_zahlen_ist_keine() {
        assert_eq!(verfuegbarkeit(&json!({}), &namen()), None);
        assert_eq!(verfuegbarkeit(&json!({"1": {}}), &namen()), None);
        assert_eq!(
            verfuegbarkeit(&json!({"1": {"21": {"x": 1}}}), &namen()),
            None
        );
    }

    #[test]
    fn pull_liest_nur_cluster_und_monitor() {
        let antwort = json!({
            "success": true,
            "data": {
                "user": {"firstname": "Erika", "lastname": "Muster"},
                "cluster": cluster(),
                "monitor": {"1": {"21": {"all": 2}}}
            }
        });
        let (namen, v) = aus_pull(antwort.to_string().as_bytes()).unwrap();
        assert_eq!(namen.status_name(11), "Komme");
        assert_eq!(v.unwrap().status, vec![z("Verfügbar", 2)]);
        assert_eq!(
            aus_pull(br#"{"success": false}"#).err(),
            Some(PullUngueltig)
        );
        assert_eq!(aus_pull(b"kein json").err(), Some(PullUngueltig));
    }

    #[test]
    fn gleiche_zahlen_sehen_vom_zeitpunkt_ab() {
        let a = rueckmeldungen(&json!({"ucr_answered": {"11": [1]}}), &namen()).unwrap();
        let mut b = a.clone();
        b.geaendert_at = "2026-12-30T16:00:00Z".into();
        assert!(a.gleiche_zahlen(&b));
        b.beantwortet = 2;
        assert!(!a.gleiche_zahlen(&b));
    }
}
