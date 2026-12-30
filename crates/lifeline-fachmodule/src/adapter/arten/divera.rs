//! Adapterart „divera“ (LLH-1193): ruft die offenen Alarme von Divera 24/7 ab
//! (`GET /api/v2/alarms`, persönlicher Accesskey) und gibt sie in den Alarm-Eingang
//! (`alarmuebernahme::divera`, `alarmuebernahme::adapter`). Ohne vermerkte Freigabe des
//! Aufgabenträgers am Adapter werden die Alarme nur abgelegt (G2).
//!
//! Der Accesskey steht in der Abfrage (so verlangt es die API); er geht nie in ein Log, denn der
//! Rahmen meldet nur Fehlercodes.
//!
//! Mit der Einstellung „Rückmeldungen und Verfügbarkeit“ = `an` (LLH-2739) zählt der Adapter
//! zusätzlich die Rückmeldungen jedes offenen Alarms und holt über `GET /api/v2/pull/all` die
//! Namen der Status und die anonyme Personalverfügbarkeit (`monitor.1`). Gespeichert werden nur
//! Zahlen: am Vorschlag (`einsatzvorschlag.rueckmeldungen`) und am Adapter (`art_stand`,
//! [`DiveraStand`]). Ein gescheiterter `pull/all` hält den Alarmabruf nicht auf; der alte Stand
//! bleibt dann stehen.

use std::sync::Mutex;

use age::secrecy::ExposeSecret;
use futures::future::BoxFuture;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::SqliteConnection;

use crate::adapter::art::{
    AdapterArt, Fehlschlag, Feld, FeldTyp, OhneUebernahme, Platz, Uebernahme,
};
use crate::adapter::repo::Adapter;
use crate::adapter::ziel::AbrufKontext;
use crate::adapter::zustand::AdapterFehler;
use crate::alarmuebernahme::adapter::AlarmUebernahme;
use crate::alarmuebernahme::divera::zaehlung::{
    self, Namen, Personalverfuegbarkeit, Rueckmeldungen,
};
use crate::alarmuebernahme::normalform::{wert_bool, wert_text};
use crate::alarmuebernahme::repo::{rueckmeldungen_setzen_tx, RueckmeldungenGeaendert};
use crate::alarmuebernahme::{divera, Profil};
use crate::error::AppError;

/// Code der Art, wie er in `adapter.art` steht.
pub const CODE: &str = "divera";

/// Adresse von Divera 24/7.
pub const BASIS: &str = "https://app.divera247.com";

const PFAD: &str = "/api/v2/alarms";

/// Deckel der Antwort: Divera liefert alle nicht archivierten Alarme samt Empfängern.
pub const DECKEL: usize = 4 * 1024 * 1024;

const PULL: &str = "/api/v2/pull/all";

/// Deckel der Antwort von `pull/all`: nur Cluster und Monitor kommen mit, der Rest ist abbestellt.
pub const PULL_DECKEL: usize = 1024 * 1024;

const PLAETZE: &[Platz] = &[Platz::new("accesskey", "Accesskey", true)];

/// Einstellung „Rückmeldungen und Verfügbarkeit“ (LLH-2739): `an` oder `aus` (Vorgabe).
pub const ZAEHLEN: &str = "zaehlen";

const FELDER: &[Feld] = &[Feld {
    name: ZAEHLEN,
    bezeichnung: "Rückmeldungen und Verfügbarkeit",
    typ: FeldTyp::Text,
    pflicht: false,
    max: 3,
}];

/// Teile von `pull/all`, die der Adapter nicht braucht: ihr Zeitstempel „jetzt“ bestellt sie ab
/// (Divera schickt ein Objekt nur, wenn es jünger ist). Cluster und Monitor kommen immer.
const ABBESTELLT: &[&str] = &[
    "ts_user",
    "ts_alarm",
    "ts_news",
    "ts_event",
    "ts_status",
    "ts_statusplan",
    "ts_localmonitor",
];

/// Ob die Zählung eingeschaltet ist.
pub fn zaehlt(einstellungen: &Map<String, Value>) -> bool {
    einstellungen.get(ZAEHLEN).and_then(Value::as_str) == Some("an")
}

/// Was der Adapter zwischen seinen Läufen behält (`adapter.art_stand`, LLH-2739): Namen der Status
/// und Qualifikationen und die letzte Verfügbarkeit. Nur Zahlen und Namen von Katalogeinträgen.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiveraStand {
    #[serde(default)]
    pub namen: Namen,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub verfuegbarkeit: Option<Personalverfuegbarkeit>,
}

impl DiveraStand {
    pub fn lesen(art_stand: Option<&str>) -> DiveraStand {
        art_stand
            .and_then(|j| serde_json::from_str(j).ok())
            .unwrap_or_default()
    }
}

/// Die Art „divera“.
#[derive(Debug, Clone)]
pub struct DiveraArt {
    basis: String,
}

impl DiveraArt {
    /// Die Art dieses Builds, gegen Divera 24/7.
    pub fn produktiv() -> Self {
        DiveraArt {
            basis: BASIS.to_string(),
        }
    }

    /// Gegen eine andere Adresse (e2e-Doppel).
    pub fn mit_basis(basis: &str) -> Self {
        DiveraArt {
            basis: basis.trim_end_matches('/').to_string(),
        }
    }
}

impl AdapterArt for DiveraArt {
    fn code(&self) -> &'static str {
        CODE
    }
    fn bezeichnung(&self) -> &'static str {
        "Divera 24/7"
    }
    fn plaetze(&self) -> &'static [Platz] {
        PLAETZE
    }
    fn felder(&self) -> &'static [Feld] {
        FELDER
    }
    fn intervall_min_s(&self) -> i64 {
        30
    }
    fn intervall_vorschlag_s(&self) -> i64 {
        60
    }
    fn is_alarm(&self) -> bool {
        true
    }
    /// Divera schickt bei „Erstellung“ und „Aktualisierung“ einen Webhook (LLH-2669).
    fn nimmt_ausloeser(&self) -> bool {
        true
    }

    fn check_extra(&self, einstellungen: &Map<String, Value>) -> Result<(), String> {
        match einstellungen.get(ZAEHLEN).and_then(Value::as_str) {
            None | Some("an" | "aus") => Ok(()),
            Some(_) => Err("Rückmeldungen und Verfügbarkeit: erlaubt sind „an“ und „aus“".into()),
        }
    }

    fn abrufen<'a>(
        &'a self,
        kontext: &'a AbrufKontext<'a>,
    ) -> BoxFuture<'a, Result<Box<dyn Uebernahme>, Fehlschlag>> {
        Box::pin(async move {
            let accesskey = kontext
                .geheimnis("accesskey")
                .ok_or(Fehlschlag::new(AdapterFehler::GeheimnisFehlt))?;
            // Der Accesskey steht in der Abfrage, wie Divera es verlangt; die Fehlerarten des
            // Rahmens tragen nie die Adresse, er landet also in keinem Verlauf.
            let abfrage = form_urlencoded::Serializer::new(String::new())
                .append_pair("accesskey", accesskey.expose_secret())
                .finish();
            let anfrage = kontext
                .get(&format!("{}{PFAD}?{abfrage}", self.basis))?
                .header(reqwest::header::ACCEPT, "application/json");
            let antwort = kontext.send(anfrage).await?;
            let rumpf = kontext.read_bytes(antwort, DECKEL).await?;
            let alarme = divera::alarme_aus(&rumpf)
                .map_err(|_| Fehlschlag::new(AdapterFehler::AntwortUngueltig))?;
            let zaehlen = zaehlt(kontext.einstellungen);
            if kontext.is_probe {
                // Mit Zählung prüft „Verbindung prüfen“ auch `pull/all`: ein Schlüssel ohne das
                // Recht dazu fällt hier auf, nicht erst still im Betrieb.
                if zaehlen {
                    self.pull(kontext, accesskey.expose_secret()).await?;
                }
                return Ok(Box::new(OhneUebernahme(alarme.len() as i64)) as Box<dyn Uebernahme>);
            }
            let jetzt = chrono::Utc::now();
            let meldungen = alarme
                .iter()
                .filter_map(|a| divera::abbilden(a, jetzt))
                .collect();
            let alarme_uebernahme = AlarmUebernahme::new(Profil::Divera, meldungen);
            let zaehlung = if zaehlen {
                let bisher = DiveraStand::lesen(kontext.art_stand());
                // Scheitert `pull/all`, zählt der Lauf mit den Namen des letzten Stands, und die
                // Verfügbarkeit bleibt, wie sie war.
                let (namen, verfuegbarkeit) = match self
                    .pull(kontext, accesskey.expose_secret())
                    .await
                {
                    Ok((namen, v)) => (namen, Some(v)),
                    Err(f) => {
                        tracing::warn!(fehler = ?f.art, status = ?f.status, "Divera: pull/all gescheitert");
                        (bisher.namen, None)
                    }
                };
                Some(Zaehlung {
                    rueckmeldungen: alarme
                        .iter()
                        .filter_map(|a| offene_rueckmeldungen(a, &namen))
                        .collect(),
                    stand: verfuegbarkeit.map(|verfuegbarkeit| DiveraStand {
                        namen,
                        verfuegbarkeit,
                    }),
                })
            } else {
                None
            };
            Ok(Box::new(DiveraUebernahme {
                alarme: alarme_uebernahme,
                zaehlung,
                folgen: Mutex::new(ZaehlFolgen::default()),
            }) as Box<dyn Uebernahme>)
        })
    }
}

impl DiveraArt {
    /// Holt `pull/all` und liest daraus nur Namen und anonyme Verfügbarkeit.
    async fn pull(
        &self,
        kontext: &AbrufKontext<'_>,
        accesskey: &str,
    ) -> Result<(Namen, Option<Personalverfuegbarkeit>), Fehlschlag> {
        let jetzt = chrono::Utc::now().timestamp().to_string();
        // Der Serializer ist nicht `Sync`: fertig bauen, bevor etwas wartet.
        let abfrage = {
            let mut abfrage = form_urlencoded::Serializer::new(String::new());
            abfrage.append_pair("accesskey", accesskey);
            for ts in ABBESTELLT {
                abfrage.append_pair(ts, &jetzt);
            }
            abfrage.finish()
        };
        let anfrage = kontext
            .get(&format!("{}{PULL}?{abfrage}", self.basis))?
            .header(reqwest::header::ACCEPT, "application/json");
        let antwort = kontext.send(anfrage).await?;
        let rumpf = kontext.read_bytes(antwort, PULL_DECKEL).await?;
        zaehlung::aus_pull(&rumpf).map_err(|_| Fehlschlag::new(AdapterFehler::AntwortUngueltig))
    }
}

/// Die Zählung eines offenen, sichtbaren Alarms mit Kennung. Ein in Divera beendeter Alarm zählt
/// nicht mehr: seine letzte Zählung bleibt stehen.
fn offene_rueckmeldungen(alarm: &Value, namen: &Namen) -> Option<(String, Rueckmeldungen)> {
    let o = alarm.as_object()?;
    let flag = |name: &str| o.get(name).and_then(wert_bool).unwrap_or(false);
    if flag("closed") || flag("hidden") || flag("deleted") {
        return None;
    }
    let id = o.get("id").and_then(wert_text)?;
    Some((id, zaehlung::rueckmeldungen(alarm, namen)?))
}

/// Was der Lauf zählt, wenn die Zählung eingeschaltet ist.
struct Zaehlung {
    /// Je Alarm (Divera-ID) seine Rückmeldungen.
    rueckmeldungen: Vec<(String, Rueckmeldungen)>,
    /// Der neue Stand aus `pull/all`; `None`, wenn er nicht kam.
    stand: Option<DiveraStand>,
}

/// Was die Zählung in der Transaktion geändert hat, für die Live-Meldungen danach.
#[derive(Debug, Clone, Default)]
struct ZaehlFolgen {
    vorschlaege: Vec<RueckmeldungenGeaendert>,
    verfuegbarkeit: bool,
}

/// Die Übernahme der Art: die Alarme wie jede Alarm-Art, dazu die Zählung (LLH-2739).
struct DiveraUebernahme {
    alarme: AlarmUebernahme,
    /// `None`: Zählung aus; ein alter Stand am Adapter wird dann geräumt.
    zaehlung: Option<Zaehlung>,
    folgen: Mutex<ZaehlFolgen>,
}

/// Schreibt den Stand an den Adapter, wenn sich Namen oder Zahlen geändert haben. Liefert, ob sich
/// die gezeigte Verfügbarkeit geändert hat.
async fn stand_setzen_tx(
    conn: &mut SqliteConnection,
    adapter: &Adapter,
    neu: &DiveraStand,
    jetzt: &str,
) -> Result<bool, AppError> {
    let bisher_text: Option<String> =
        sqlx::query_scalar("SELECT art_stand FROM adapter WHERE id = ?")
            .bind(&adapter.id)
            .fetch_optional(&mut *conn)
            .await?
            .flatten();
    let bisher = DiveraStand::lesen(bisher_text.as_deref());
    let gleich_verfuegbar = match (&bisher.verfuegbarkeit, &neu.verfuegbarkeit) {
        (Some(a), Some(b)) => a.gleiche_zahlen(b),
        (None, None) => true,
        _ => false,
    };
    if gleich_verfuegbar && bisher.namen == neu.namen && bisher_text.is_some() {
        return Ok(false);
    }
    let mut stand = neu.clone();
    match (&mut stand.verfuegbarkeit, &bisher.verfuegbarkeit) {
        (Some(v), Some(alt)) if gleich_verfuegbar => v.geaendert_at = alt.geaendert_at.clone(),
        (Some(v), _) => v.geaendert_at = jetzt.to_string(),
        (None, _) => {}
    }
    sqlx::query("UPDATE adapter SET art_stand = ? WHERE id = ?")
        .bind(serde_json::to_string(&stand).map_err(|e| AppError::Internal(e.to_string()))?)
        .bind(&adapter.id)
        .execute(&mut *conn)
        .await?;
    Ok(!gleich_verfuegbar)
}

impl Uebernahme for DiveraUebernahme {
    fn anzahl(&self) -> i64 {
        self.alarme.anzahl()
    }

    fn uebernehmen<'a>(
        &'a self,
        conn: &'a mut SqliteConnection,
        adapter: &'a Adapter,
    ) -> BoxFuture<'a, Result<i64, AppError>> {
        Box::pin(async move {
            let n = self.alarme.uebernehmen(&mut *conn, adapter).await?;
            let jetzt = crate::zeit::jetzt();
            let mut folgen = ZaehlFolgen::default();
            match &self.zaehlung {
                Some(z) => {
                    for (external_id, r) in &z.rueckmeldungen {
                        if let Some(g) = rueckmeldungen_setzen_tx(
                            &mut *conn,
                            &adapter.id,
                            external_id,
                            r,
                            &jetzt,
                        )
                        .await?
                        {
                            folgen.vorschlaege.push(g);
                        }
                    }
                    if let Some(stand) = &z.stand {
                        folgen.verfuegbarkeit =
                            stand_setzen_tx(&mut *conn, adapter, stand, &jetzt).await?;
                    }
                }
                None => {
                    // Ausgeschaltet: die Verfügbarkeit verschwindet; die Zählungen an den
                    // Vorschlägen bleiben eingefroren stehen.
                    let geraeumt = sqlx::query(
                        "UPDATE adapter SET art_stand = NULL WHERE id = ? AND art_stand IS NOT NULL",
                    )
                    .bind(&adapter.id)
                    .execute(&mut *conn)
                    .await?
                    .rows_affected();
                    folgen.verfuegbarkeit = geraeumt > 0;
                }
            }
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
            self.alarme.nach_commit(pool, live, adapter).await;
            let folgen = self.folgen.lock().map(|f| f.clone()).unwrap_or_default();
            if folgen.verfuegbarkeit || !folgen.vorschlaege.is_empty() {
                live.publiziere_einsatzvorschlaege(adapter.org_id);
            }
            let mut einsaetze: Vec<i64> = folgen
                .vorschlaege
                .iter()
                .filter_map(|g| g.einsatz_id)
                .collect();
            einsaetze.sort_unstable();
            einsaetze.dedup();
            for einsatz_id in einsaetze {
                live.publiziere_einsatz(einsatz_id, crate::live::LiveEvent::Einsatz);
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use age::secrecy::SecretString;
    use serde_json::Map;

    use super::*;
    use crate::adapter::art::Verzeichnis;

    #[test]
    fn kenndaten_der_art() {
        let art = DiveraArt::produktiv();
        assert_eq!(art.code(), "divera");
        assert_eq!(art.bezeichnung(), "Divera 24/7");
        assert!(art.is_alarm());
        assert!(art.nimmt_ausloeser());
        assert!(!art.fluechtig());
        assert_eq!(
            (art.intervall_min_s(), art.intervall_vorschlag_s()),
            (30, 60)
        );
        assert_eq!(art.plaetze()[0].name, "accesskey");
        assert!(art.plaetze()[0].pflicht);
        assert_eq!(art.felder().len(), 1);
        assert_eq!(art.felder()[0].name, ZAEHLEN);
    }

    #[test]
    fn zaehlen_nimmt_nur_an_und_aus() {
        let art = DiveraArt::produktiv();
        let mit = |w: &str| {
            let mut m = Map::new();
            m.insert(ZAEHLEN.into(), Value::from(w));
            m
        };
        assert!(art.check_extra(&Map::new()).is_ok());
        assert!(art.check_extra(&mit("an")).is_ok());
        assert!(art.check_extra(&mit("aus")).is_ok());
        assert!(art.check_extra(&mit("ja")).is_err());
        assert!(zaehlt(&mit("an")));
        assert!(!zaehlt(&mit("aus")));
        assert!(!zaehlt(&Map::new()));
    }

    #[test]
    fn beendeter_alarm_zaehlt_nicht_mehr() {
        let offen = serde_json::json!({"id": 1, "ucr_answered": {"11": [1, 2]}});
        let zu = serde_json::json!({"id": 2, "closed": true, "ucr_answered": {"11": [1]}});
        let namen = Namen::default();
        let (id, r) = offene_rueckmeldungen(&offen, &namen).unwrap();
        assert_eq!((id.as_str(), r.beantwortet), ("1", 2));
        assert!(offene_rueckmeldungen(&zu, &namen).is_none());
    }

    #[test]
    fn stand_liest_sich_zurueck_und_vertraegt_muell() {
        let stand = DiveraStand {
            namen: Namen::default(),
            verfuegbarkeit: Some(Personalverfuegbarkeit {
                status: vec![zaehlung::Zahl {
                    name: "Verfügbar".into(),
                    anzahl: 4,
                }],
                qualifikationen: vec![],
                geaendert_at: "2026-12-30T16:00:00Z".into(),
            }),
        };
        let text = serde_json::to_string(&stand).unwrap();
        assert_eq!(DiveraStand::lesen(Some(&text)), stand);
        assert_eq!(DiveraStand::lesen(Some("kaputt")), DiveraStand::default());
        assert_eq!(DiveraStand::lesen(None), DiveraStand::default());
    }

    #[test]
    fn verzeichnis_enthaelt_die_art() {
        let v = Verzeichnis::produktiv(
            std::sync::Arc::new(crate::drohne::Store::new()),
            Default::default(),
        );
        assert!(v.find(CODE).is_some_and(|a| a.is_alarm()));
    }

    #[tokio::test]
    async fn ohne_accesskey_geht_keine_anfrage_hinaus() {
        let leer = Map::new();
        let ohne = HashMap::new();
        let k = AbrufKontext::new("a", 1, &leer, &ohne, false, false);
        let f = DiveraArt::produktiv().abrufen(&k).await.err().unwrap();
        assert_eq!(f.art, AdapterFehler::GeheimnisFehlt);
    }

    #[tokio::test]
    async fn abruf_geht_durch_den_zielschutz() {
        let leer = Map::new();
        let mut geheimnisse = HashMap::new();
        geheimnisse.insert("accesskey".to_string(), SecretString::from("k"));
        let k = AbrufKontext::new("a", 1, &leer, &geheimnisse, true, false);
        let f = DiveraArt::mit_basis("https://127.0.0.1")
            .abrufen(&k)
            .await
            .err()
            .expect("Loopback ist gesperrt");
        assert_eq!(f.art, AdapterFehler::ZielIntern);
    }

    // ── Übernahme mit Zählung (LLH-2739) ─────────────────────────────────────────────────

    async fn zaehl_pool() -> sqlx::SqlitePool {
        let pool = crate::db::test_pool().await;
        sqlx::raw_sql(
            "INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga'); \
             INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash) \
                 VALUES (7, 1, 'Admin', 'admin', 'h'); \
             INSERT INTO adapter (id, org_id, art, name, intervall_s, einstellungen) \
                 VALUES ('d1', 1, 'divera', 'Divera Musterstadt', 60, '{\"zaehlen\":\"an\"}');",
        )
        .execute(&pool)
        .await
        .unwrap();
        let mut conn = pool.acquire().await.unwrap();
        assert!(crate::adapter::repo::freigabe_setzen(
            &mut conn,
            1,
            "d1",
            Some(("Leitstelle Musterkreis", "2026-12-01")),
            7,
            "2026-12-24 10:00:00",
        )
        .await
        .unwrap());
        pool
    }

    async fn zaehl_adapter(pool: &sqlx::SqlitePool) -> Adapter {
        let mut conn = pool.acquire().await.unwrap();
        crate::adapter::repo::load_in_org(&mut conn, 1, "d1")
            .await
            .unwrap()
            .unwrap()
    }

    fn zahl(name: &str, anzahl: i64) -> zaehlung::Zahl {
        zaehlung::Zahl {
            name: name.into(),
            anzahl,
        }
    }

    fn rueck(komme: i64) -> Rueckmeldungen {
        Rueckmeldungen {
            status: vec![zahl("Komme", komme), zahl("Später", 1)],
            beantwortet: komme + 1,
            alarmiert: Some(20),
            geaendert_at: String::new(),
        }
    }

    fn stand(verfuegbar: i64) -> DiveraStand {
        DiveraStand {
            namen: Namen::default(),
            verfuegbarkeit: Some(Personalverfuegbarkeit {
                status: vec![zahl("Verfügbar", verfuegbar), zahl("Nicht verfügbar", 2)],
                qualifikationen: vec![zahl("Sanitäter", 3)],
                geaendert_at: String::new(),
            }),
        }
    }

    /// Ein Lauf wie im Adapterrahmen: Alarm „4711“ und, wenn gegeben, die Zählung.
    async fn zaehl_lauf(pool: &sqlx::SqlitePool, zaehlung: Option<Zaehlung>) -> ZaehlFolgen {
        let a = zaehl_adapter(pool).await;
        // Frisch, sonst wäre der Alarm abgelaufen und es entstünde kein Vorschlag.
        let jetzt = chrono::Utc::now();
        let ts = jetzt.timestamp() - 60;
        let roh = serde_json::json!({
            "id": 4711, "title": "TH 1", "date": ts, "ts_create": ts, "ts_update": ts
        });
        let meldungen = divera::abbilden(&roh, jetzt).into_iter().collect();
        let u = DiveraUebernahme {
            alarme: AlarmUebernahme::new(Profil::Divera, meldungen),
            zaehlung,
            folgen: Mutex::new(ZaehlFolgen::default()),
        };
        let mut conn = pool.acquire().await.unwrap();
        u.uebernehmen(&mut conn, &a).await.unwrap();
        let folgen = u.folgen.lock().unwrap().clone();
        folgen
    }

    async fn vorschlag_rueckmeldungen(pool: &sqlx::SqlitePool) -> Option<Rueckmeldungen> {
        let j: Option<String> = sqlx::query_scalar(
            "SELECT rueckmeldungen FROM einsatzvorschlag WHERE external_id = '4711'",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        j.map(|j| serde_json::from_str(&j).unwrap())
    }

    #[tokio::test]
    async fn zaehlung_steht_am_vorschlag_und_am_adapter_nur_bei_aenderung() {
        let pool = zaehl_pool().await;
        let mit = |komme, verfuegbar| Zaehlung {
            rueckmeldungen: vec![("4711".into(), rueck(komme))],
            stand: Some(stand(verfuegbar)),
        };
        let f = zaehl_lauf(&pool, Some(mit(4, 6))).await;
        assert_eq!(f.vorschlaege.len(), 1);
        assert!(f.verfuegbarkeit);
        let erste = vorschlag_rueckmeldungen(&pool).await.unwrap();
        assert_eq!(erste.beantwortet, 5);
        assert!(!erste.geaendert_at.is_empty());
        let a = zaehl_adapter(&pool).await;
        let s = DiveraStand::lesen(a.art_stand.as_deref());
        assert_eq!(s.verfuegbarkeit.as_ref().unwrap().status[0].anzahl, 6);

        // Dieselben Zahlen: nichts zu melden.
        let f = zaehl_lauf(&pool, Some(mit(4, 6))).await;
        assert!(f.vorschlaege.is_empty());
        assert!(!f.verfuegbarkeit);

        // Eine neue Rückmeldung meldet nur den Vorschlag.
        let f = zaehl_lauf(&pool, Some(mit(5, 6))).await;
        assert_eq!(f.vorschlaege.len(), 1);
        assert!(!f.verfuegbarkeit);
        assert_eq!(
            vorschlag_rueckmeldungen(&pool).await.unwrap().beantwortet,
            6
        );

        // Ein gescheiterter `pull/all`: die Verfügbarkeit bleibt stehen.
        let f = zaehl_lauf(
            &pool,
            Some(Zaehlung {
                rueckmeldungen: vec![("4711".into(), rueck(5))],
                stand: None,
            }),
        )
        .await;
        assert!(!f.verfuegbarkeit);
        assert!(zaehl_adapter(&pool).await.art_stand.is_some());
    }

    #[tokio::test]
    async fn ausgeschaltet_raeumt_die_verfuegbarkeit_und_friert_die_zaehlung_ein() {
        let pool = zaehl_pool().await;
        let mit = Zaehlung {
            rueckmeldungen: vec![("4711".into(), rueck(4))],
            stand: Some(stand(6)),
        };
        zaehl_lauf(&pool, Some(mit)).await;
        let f = zaehl_lauf(&pool, None).await;
        assert!(f.verfuegbarkeit);
        assert!(zaehl_adapter(&pool).await.art_stand.is_none());
        assert_eq!(
            vorschlag_rueckmeldungen(&pool).await.unwrap().beantwortet,
            5
        );
        // Schon geräumt: kein zweites Mal melden.
        assert!(!zaehl_lauf(&pool, None).await.verfuegbarkeit);
    }
}
