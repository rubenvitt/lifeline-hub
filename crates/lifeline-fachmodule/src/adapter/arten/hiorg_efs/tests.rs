//! Tests der Art „HiOrg-Server (EFS)“ (LLH-1634). Die Antworten folgen der EFS-API 2.0
//! (Beispiele der Beschreibung vom 23.02.2017); Personen und Orte aus der Übungslage.

use std::collections::HashMap;
use std::sync::Mutex;

use serde_json::json;

use super::*;

/// Ein HiOrg-Server im Speicher: Antwort je `action` bzw. `getveranstaltung:<id>`, dazu die
/// Liste der gestellten Anfragen.
struct Nachbau {
    antworten: HashMap<String, Value>,
    gestellt: Mutex<Vec<String>>,
}

impl Nachbau {
    fn new(antworten: Vec<(&str, Value)>) -> Self {
        Nachbau {
            antworten: antworten
                .into_iter()
                .map(|(k, v)| (k.to_string(), v))
                .collect(),
            gestellt: Mutex::new(Vec::new()),
        }
    }
}

impl Efs for Nachbau {
    fn aktion<'a>(
        &'a self,
        aktion: &'a str,
        zusatz: &'a [(&'a str, &'a str)],
        _deckel: usize,
    ) -> BoxFuture<'a, Result<Vec<u8>, Fehlschlag>> {
        Box::pin(async move {
            let schluessel = match zusatz.iter().find(|(k, _)| *k == "id") {
                Some((_, id)) => format!("{aktion}:{id}"),
                None => aktion.to_string(),
            };
            self.gestellt.lock().unwrap().push(schluessel.clone());
            let wert =
                self.antworten.get(&schluessel).cloned().unwrap_or_else(
                    || json!({"status": "FEHLER", "fehler": "einsatz nicht gefunden"}),
                );
            Ok(serde_json::to_vec(&wert).unwrap())
        })
    }
}

/// 28.12.2026 08:00 MEZ = 07:00 UTC.
const BEGINN_AUFBAU: i64 = 1_798_441_200;
const STUNDE: i64 = 3600;

fn liste(b: i64) -> Value {
    json!({"status": "OK", "einsaetze": [
        {"id": "23452354", "veranstaltung_id": "3665432", "stichwort": "Stadtfest",
         "zeitpunkt": (b + 2 * STUNDE).to_string(), "zeitraum_bemerk": "Dienst"},
        {"id": "23452353", "veranstaltung_id": "3665432", "stichwort": "Stadtfest",
         "zeitpunkt": b.to_string(), "zeitraum_bemerk": "Aufbau"},
        {"id": "9001", "veranstaltung_id": "77", "stichwort": "Blutspende",
         "zeitpunkt": b, "zeitraum_bemerk": ""}
    ]})
}

fn kraft(id: &str, nachname: &str, vorname: &str, med: &str, fuehr: &str) -> Value {
    json!({"nachname": nachname, "vorname": vorname, "beschraenk": "", "fw_qual": "",
           "med_qual": med, "fuehr_qual": fuehr, "bes_ausbild": "", "tel_mobil": "0151 000000",
           "melder_nr": "12345", "bemerk_einteilung": "", "start": "", "ende": "",
           "hiorg_epos_id": "1", "hiorg_ek_id": id, "hiorg_org_id": "11001"})
}

fn schicht(beginn: i64, ende: i64, bemerk: &str, kraefte: Vec<Value>) -> Value {
    json!({
        "status": "OK",
        "stichwort": "Sanitätsdienst Stadtfest Musterstadt",
        "beginn": beginn.to_string(),
        "ende": ende.to_string(),
        "zeitraum_bemerk": bemerk,
        "verastaltung_id": "3665432",
        "eort": {"freitext": "Marktplatz, 12345 Musterstadt", "objekt": "Marktplatz",
                 "gemeinde": "12345 Musterstadt", "strasse": "Marktplatz", "hausnummer": "1"},
        "ansprech_name": "Ansprechpartner", "ansprech_telnummer": "0151 111111",
        "bemerkung": "ÜBUNG – zwei Trupps",
        "dienstnummer": "23/2026",
        "hiorg_einsatz_id": "23452353",
        "timestamp": "1798400000",
        "apiversion": "2.0",
        "einsatzmittel_imeinsatz": [],
        "einsatzkraefte_imeinsatz": kraefte,
        "einsatzpositionen": []
    })
}

fn nachbau() -> Nachbau {
    nachbau_ab(BEGINN_AUFBAU)
}

/// Der Nachbau mit dem Stadtfest ab `b` (Unix-Sekunden) und der Blutspende zur selben Zeit.
fn nachbau_ab(b: i64) -> Nachbau {
    Nachbau::new(vec![
        ("getveranstaltungen", liste(b)),
        (
            "getveranstaltung:23452353",
            schicht(
                b,
                b + 2 * STUNDE,
                "Aufbau",
                vec![kraft("42", "Muster", "Max", "RS", "GF")],
            ),
        ),
        (
            "getveranstaltung:23452354",
            schicht(
                b + 2 * STUNDE,
                b + 12 * STUNDE,
                "Dienst",
                vec![
                    kraft("42", "Muster", "Max", "RS", "GF"),
                    kraft("43", "Beispiel", "Erika", "SanH", ""),
                ],
            ),
        ),
        (
            "getveranstaltung:9001",
            json!({"status": "OK", "stichwort": "Blutspende",
                   "beginn": b, "ende": b + 5 * STUNDE,
                   "eort": {"freitext": "", "objekt": "Gemeindehaus"},
                   "einsatzkraefte_imeinsatz": []}),
        ),
    ])
}

#[test]
fn antworten_werden_eingeordnet() {
    let ok = auswerten(br#"{"status":"OK","orga":"KatS Musterhausen"}"#).unwrap();
    assert_eq!(ok["orga"], "KatS Musterhausen");
    assert_eq!(
        auswerten(br#"{"status":"FEHLER","fehler":"ungueltiger key"}"#),
        Err(EfsFehler::Schluessel)
    );
    assert_eq!(
        auswerten(br#"{"status":"FEHLER","fehler":"einsatz nicht gefunden"}"#),
        Err(EfsFehler::NichtGefunden)
    );
    assert_eq!(
        auswerten(br#"{"status":"FEHLER","fehler":"irgendwas"}"#),
        Err(EfsFehler::Sonst)
    );
    assert_eq!(auswerten(b"<html>"), Err(EfsFehler::Sonst));
    assert_eq!(auswerten(b"[]"), Err(EfsFehler::Sonst));
    assert_eq!(auswerten(br#"{"einsaetze":[]}"#), Err(EfsFehler::Sonst));

    assert_eq!(
        Fehlschlag::from(EfsFehler::Schluessel).art,
        AdapterFehler::Abgelehnt
    );
    assert_eq!(
        Fehlschlag::from(EfsFehler::Sonst).art,
        AdapterFehler::AntwortUngueltig
    );
}

#[test]
fn formular_traegt_schluessel_fassung_und_aktion() {
    let f = formular("Pac0 test&x", "getveranstaltung", &[("id", "23452353")]);
    let paare: HashMap<String, String> =
        form_urlencoded::parse(f.as_bytes()).into_owned().collect();
    assert_eq!(paare["apikey"], "Pac0 test&x");
    assert_eq!(paare["version"], "2");
    assert_eq!(paare["action"], "getveranstaltung");
    assert_eq!(paare["id"], "23452353");
}

#[tokio::test]
async fn schichten_einer_veranstaltung_werden_ein_eintrag() {
    let efs = nachbau();
    let a = abholen(&efs).await.unwrap();
    assert_eq!(a.veranstaltungen.len(), 2);

    let blut = &a.veranstaltungen[1];
    assert_eq!(blut.extern_id, "77");
    assert_eq!(blut.ort, "Gemeindehaus", "ohne Freitext zählt das Objekt");

    let fest = &a.veranstaltungen[0];
    assert_eq!(
        fest,
        &Veranstaltung {
            extern_id: "3665432".into(),
            name: "Sanitätsdienst Stadtfest Musterstadt".into(),
            art: VeranstaltungsArt::Sonstiges,
            status: VeranstaltungsStatus::Zugesagt,
            ort: "Marktplatz, 12345 Musterstadt".into(),
            veranstalter: String::new(),
            bemerkung: "Dienstnummer 23/2026\n\nSchichten:\n· 28.12. 08:00–10:00 Aufbau\n\
                        · 28.12. 10:00–20:00 Dienst\n\nÜBUNG – zwei Trupps"
                .into(),
            beginn_at: "2026-12-28 07:00:00".into(),
            ende_at: "2026-12-28 19:00:00".into(),
        }
    );
    // Keine Personendaten des Ansprechpartners in der Veranstaltung.
    assert!(!format!("{fest:?}").contains("0151"));
    assert_eq!(a.anzahl(), 4, "zwei Veranstaltungen, zwei Personen");
}

#[tokio::test]
async fn eingeteilte_kraefte_werden_ein_schnappschuss() {
    let a = abholen(&nachbau()).await.unwrap();
    let k = a.kraefte.expect("es sind Kräfte eingeteilt");
    assert_eq!(
        k.anzahl,
        Anzahl {
            fahrzeuge: 0,
            personal: 2,
            qualifikationen: 0
        }
    );
    let koerper: Value = serde_json::from_str(&k.koerper).unwrap();
    assert_eq!(
        koerper,
        json!({"personal": [
            {"kennung": "42", "herkunft": "HiOrg-Server", "name": "Muster, Max",
             "telefon": "0151 000000", "qualifikationen": ["RS", "GF"]},
            {"kennung": "43", "herkunft": "HiOrg-Server", "name": "Beispiel, Erika",
             "telefon": "0151 000000", "qualifikationen": ["SanH"]}
        ]})
    );
    // Was Lifeline nicht liest, steht nicht im Körper.
    for wort in ["12345", "11001", "melder", "beschraenk"] {
        assert!(!k.koerper.contains(wort), "{wort}");
    }
    assert_eq!(k.fingerabdruck.len(), 64);
}

#[test]
fn qualifikationen_aus_allen_feldern_ohne_doppelte() {
    let k = lies_kraft(
        json!({"nachname": "Muster", "vorname": "", "fw_qual": "TM", "med_qual": "rs",
               "fuehr_qual": "", "bes_ausbild": "Desinfektor, RS; Sprechfunker"})
        .as_object()
        .unwrap(),
    )
    .unwrap();
    assert_eq!(k.name, "Muster");
    assert_eq!(k.kennung, "");
    assert_eq!(
        k.qualifikationen,
        ["TM", "rs", "Desinfektor", "Sprechfunker"]
    );
    assert!(lies_kraft(json!({"nachname": " ", "vorname": ""}).as_object().unwrap()).is_none());
}

#[tokio::test]
async fn ohne_eingeteilte_kraefte_kein_schnappschuss() {
    let efs = Nachbau::new(vec![
        (
            "getveranstaltungen",
            json!({"status": "OK", "einsaetze": [{"id": "1", "veranstaltung_id": "1",
                   "stichwort": "Übung", "zeitpunkt": BEGINN_AUFBAU}]}),
        ),
        (
            "getveranstaltung:1",
            schicht(BEGINN_AUFBAU, BEGINN_AUFBAU + STUNDE, "", vec![]),
        ),
    ]);
    let a = abholen(&efs).await.unwrap();
    assert_eq!(a.veranstaltungen.len(), 1);
    assert!(a.kraefte.is_none());
}

#[tokio::test]
async fn leere_liste_ist_ein_gueltiger_lauf() {
    for liste in [
        json!({"status": "OK", "einsaetze": []}),
        json!({"status": "OK"}),
    ] {
        let a = abholen(&Nachbau::new(vec![("getveranstaltungen", liste)]))
            .await
            .unwrap();
        assert!(a.veranstaltungen.is_empty());
        assert!(a.kraefte.is_none());
    }
}

#[tokio::test]
async fn zurueckgezogene_schicht_wird_uebergangen() {
    let mut efs = nachbau();
    efs.antworten.remove("getveranstaltung:9001");
    let a = abholen(&efs).await.unwrap();
    assert_eq!(a.veranstaltungen.len(), 1);
    assert_eq!(a.veranstaltungen[0].extern_id, "3665432");
}

#[tokio::test]
async fn fehler_beenden_den_lauf() {
    let schluessel = Nachbau::new(vec![(
        "getveranstaltungen",
        json!({"status": "FEHLER", "fehler": "ungueltiger key"}),
    )]);
    assert_eq!(
        abholen(&schluessel).await.err().unwrap().art,
        AdapterFehler::Abgelehnt
    );

    let mut kaputt = nachbau();
    kaputt.antworten.insert(
        "getveranstaltung:9001".into(),
        json!({"status": "FEHLER", "fehler": "datenbank"}),
    );
    assert_eq!(
        abholen(&kaputt).await.err().unwrap().art,
        AdapterFehler::AntwortUngueltig
    );

    let mut ohne_zeit = nachbau();
    ohne_zeit.antworten.insert(
        "getveranstaltungen".into(),
        json!({"status": "OK", "einsaetze": [{"id": "1", "veranstaltung_id": "1"}]}),
    );
    ohne_zeit
        .antworten
        .insert("getveranstaltung:1".into(), json!({"status": "OK"}));
    assert_eq!(
        abholen(&ohne_zeit).await.err().unwrap().art,
        AdapterFehler::AntwortUngueltig
    );

    let doppelt = Nachbau::new(vec![(
        "getveranstaltungen",
        json!({"status": "OK", "einsaetze": [{"id": "1"}, {"id": "1"}]}),
    )]);
    assert_eq!(
        abholen(&doppelt).await.err().unwrap().art,
        AdapterFehler::AntwortUngueltig
    );
}

#[tokio::test]
async fn zu_viele_schichten_sind_ein_sichtbarer_fehler() {
    let zeilen: Vec<Value> = (0..=SCHICHTEN_MAX)
        .map(|i| json!({"id": i.to_string(), "veranstaltung_id": "1", "zeitpunkt": BEGINN_AUFBAU}))
        .collect();
    let efs = Nachbau::new(vec![(
        "getveranstaltungen",
        json!({"status": "OK", "einsaetze": zeilen}),
    )]);
    assert_eq!(
        abholen(&efs).await.err().unwrap().art,
        AdapterFehler::ZuGross
    );
    assert_eq!(
        *efs.gestellt.lock().unwrap(),
        ["getveranstaltungen"],
        "keine Einzelabrufe"
    );
}

#[tokio::test]
async fn ohne_ende_endet_die_schicht_mit_ihrem_beginn() {
    let efs = Nachbau::new(vec![
        (
            "getveranstaltungen",
            json!({"status": "OK", "einsaetze": [{"id": "1", "zeitpunkt": BEGINN_AUFBAU,
                   "stichwort": "Übung"}]}),
        ),
        ("getveranstaltung:1", json!({"status": "OK", "ende": "0"})),
    ]);
    let a = abholen(&efs).await.unwrap();
    let v = &a.veranstaltungen[0];
    assert_eq!(v.extern_id, "1", "ohne veranstaltung_id zählt die Schicht");
    assert_eq!(v.name, "Übung", "Stichwort aus der Liste");
    assert_eq!(v.beginn_at, v.ende_at);
    assert!(v.bemerkung.starts_with("Schichten:\n· 28.12. 08:00–08:00"));
}

#[test]
fn lange_texte_werden_gekuerzt() {
    assert_eq!(kuerze("Marktplatz", 120), "Marktplatz");
    let k = kuerze(&"x".repeat(200), 120);
    assert_eq!(k.chars().count(), 120);
    assert!(k.ends_with('…'));
}

#[test]
fn spanne_ueber_mitternacht_nennt_beide_tage() {
    let b = DateTime::<Utc>::from_timestamp(BEGINN_AUFBAU + 14 * STUNDE, 0).unwrap();
    let e = DateTime::<Utc>::from_timestamp(BEGINN_AUFBAU + 22 * STUNDE, 0).unwrap();
    assert_eq!(zeitspanne(b, e), "28.12. 22:00 – 29.12. 06:00");
}

#[tokio::test]
async fn probe_und_abruf_brauchen_den_schluessel() {
    let art = HiorgEfsArt;
    let leer = Map::new();
    let ohne = HashMap::new();
    for probe in [true, false] {
        let k = AbrufKontext::new("h1", 1, &leer, &ohne, false, probe);
        assert_eq!(
            art.abrufen(&k).await.err().unwrap().art,
            AdapterFehler::GeheimnisFehlt
        );
    }
}

#[test]
fn kenndaten_der_art() {
    let art = HiorgEfsArt;
    assert_eq!(art.code(), "hiorg_efs");
    assert_eq!(art.bezeichnung(), "HiOrg-Server (EFS)");
    assert_eq!(art.plaetze().len(), 1);
    assert_eq!(art.plaetze()[0].name, "apikey");
    assert!(art.plaetze()[0].pflicht);
    assert!(art.felder().is_empty());
    assert_eq!(
        (art.intervall_min_s(), art.intervall_vorschlag_s()),
        (600, 1800)
    );
    assert!(!art.fluechtig());
    assert!(ADRESSE.starts_with("https://"));
}

// --- Übernahme in die Datenbank ---

async fn pool_mit_adapter() -> (sqlx::SqlitePool, Adapter) {
    let pool = crate::db::test_pool().await;
    sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(&pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO adapter (id, org_id, art, name, intervall_s) \
         VALUES ('h1', 1, 'hiorg_efs', 'HiOrg', 1800)",
    )
    .execute(&pool)
    .await
    .unwrap();
    let adapter = crate::adapter::repo::load_by_id(&pool, "h1")
        .await
        .unwrap()
        .unwrap();
    (pool, adapter)
}

async fn zahl(pool: &sqlx::SqlitePool, sql: &'static str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(pool).await.unwrap()
}

/// Ein Stadtfest übermorgen (die Vorschläge entstehen nur, solange das Ende nicht vorbei ist).
fn nachbau_kuenftig() -> Nachbau {
    nachbau_ab(Utc::now().timestamp() / 3600 * 3600 + 48 * STUNDE)
}

#[tokio::test]
async fn uebernahme_legt_vorschlaege_und_schnappschuss_an() {
    let (pool, adapter) = pool_mit_adapter().await;
    let efs = nachbau_kuenftig();
    let a = abholen(&efs).await.unwrap();
    let mut conn = pool.acquire().await.unwrap();
    let n = a.uebernehmen(&mut conn, &adapter).await.unwrap();
    drop(conn);
    assert!(n > 0);
    assert!(a.vorschlaege_geaendert.load(Ordering::Relaxed));
    assert_eq!(
        zahl(
            &pool,
            "SELECT COUNT(*) FROM veranstaltung_extern WHERE adapter_id = 'h1'"
        )
        .await,
        2
    );
    let zustaende: Vec<(String, String, String)> = sqlx::query_as(
        "SELECT external_id, zustand, quelle_name FROM einsatzvorschlag ORDER BY external_id",
    )
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        zustaende,
        [
            ("3665432".into(), "offen".into(), "HiOrg".into()),
            ("77".into(), "offen".into(), "HiOrg".into())
        ]
    );
    assert_eq!(
        zahl(
            &pool,
            "SELECT COUNT(*) FROM stammdaten_schnappschuss WHERE adapter_id = 'h1' AND status = 'offen'"
        )
        .await,
        1
    );

    // Derselbe Stand ein zweites Mal: nichts Neues.
    let b = abholen(&efs).await.unwrap();
    let mut conn = pool.acquire().await.unwrap();
    assert_eq!(b.uebernehmen(&mut conn, &adapter).await.unwrap(), 0);
    assert!(!b.vorschlaege_geaendert.load(Ordering::Relaxed));
}

#[tokio::test]
async fn offener_schnappschuss_ist_im_stammdaten_eingang_lesbar() {
    let (pool, adapter) = pool_mit_adapter().await;
    let a = abholen(&nachbau()).await.unwrap();
    let mut conn = pool.acquire().await.unwrap();
    a.uebernehmen(&mut conn, &adapter).await.unwrap();
    drop(conn);
    let offen = schnappschuss::liste_offen(&pool, 1).await.unwrap();
    assert_eq!(offen.len(), 1);
    assert_eq!(offen[0].herkunft, HERKUNFT);
    assert_eq!(offen[0].anzahl.personal, 2);
    let vorschau = schnappschuss::vorschau(&pool, 1, &offen[0].id, &Default::default())
        .await
        .unwrap();
    let json = serde_json::to_string(&vorschau).unwrap();
    assert!(json.contains("Muster"), "{json}");
}
