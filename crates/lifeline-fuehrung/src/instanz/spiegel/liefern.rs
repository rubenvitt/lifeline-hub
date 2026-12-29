//! Liefern an der führenden Seite (design.md D5, D6): je Einsatz die Zeilen, deren Stand über dem
//! der spiegelnden Seite liegt, nach Stand und bis zum Budget, mit ihrem aktuellen Inhalt.
//! Verweist eine Zeile auf eine Zeile, die die Gegenseite noch nicht kennen kann, kommt diese mit.
//! Inhalte auf Abruf gehen nur als Größe und Prüfsumme hinaus (D8).

use super::abbildung;
use super::art;
use super::katalog;
use super::paket::{BlobAngabe, EinsatzLieferung, KontoAngabe, Zeile, ABHAENGIGE_MAX, ZEILE_MAX};
use super::schema::{self, Schema, Tabelle, Ziel, SKIZZE_ELEMENTE};
use crate::einsatz::EinsatzRolle;
use crate::error::AppError;
use crate::instanz::stammdaten::StammdatenArt;
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use sqlx::SqliteConnection;
use std::collections::{BTreeSet, HashMap, HashSet};

/// Wer liefert.
#[derive(Debug, Clone, Copy)]
pub struct Absender<'a> {
    /// Eigene Instanzkennung.
    pub kennung: &'a str,
    pub kopplung_id: i64,
    pub kopplung_org_id: i64,
    /// Diese Instanz meldet sich; dann übersetzt sie Stammdaten lokal → fremd (D5).
    pub meldend: bool,
    /// Das Gegenüber kennt die Einsatzrolle `mitarbeit` (Kopplung `gegenueber_rolle_mitarbeit`,
    /// LLH-1817, design.md D7); sonst geht sie als `beobachter` hinaus.
    pub gegenueber_mitarbeit: bool,
    /// Das Gegenüber kennt eigene Einsatzrollen (Kopplung `gegenueber_rollen_rechte`, LLH-2282,
    /// Entwurf §7); sonst geht eine Mitgliedschaft ohne ihre Rechtespalten hinaus.
    pub gegenueber_rollen_rechte: bool,
    /// Das Gegenüber kennt abwählbares Lesen je Modul (Kopplung `gegenueber_rollen_lesen`,
    /// LLH-2526, Entwurf §5); sonst geht eine Mitgliedschaft, die nicht alle Module liest, als
    /// Löschung hinaus ([`liest_zu_wenig_fuer`]).
    pub gegenueber_rollen_lesen: bool,
}

/// Platz für Zeilen in einem Paket.
#[derive(Debug, Clone)]
pub struct Budget {
    pub bytes: usize,
    pub zeilen: usize,
    pub abhaengige: usize,
}

impl Budget {
    pub fn neu(bytes: usize) -> Self {
        Budget {
            bytes,
            zeilen: super::paket::ZEILEN_MAX,
            abhaengige: ABHAENGIGE_MAX,
        }
    }
}

/// Wie tief mitgelieferte Abhängigkeiten reichen (D6).
const TIEFE_MAX: usize = 4;

/// Ein Einsatz, den diese Instanz führt und an die Org-Zuordnung liefert.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Gefuehrt {
    pub id: i64,
    pub kennung: Option<String>,
    pub freigabestufe: String,
    pub status: String,
    pub org_id: i64,
}

/// Die Einsätze der Org, die diese Instanz führt und liefert (D6): aktive, und abgeschlossene,
/// solange die Gegenseite den Stand des Abschlusses noch nicht hat. Ohne Demo- und Review-Einsätze
/// (`einsatz::verlaesst_instanz_sql!`) und ohne
/// Einsätze, die gerade abgeräumt werden. Ein soft-gelöschter oder geschwärzter Einsatz geht weiter
/// hinaus (LLH-1494, D2): so kommen Sperre, Wiederherstellung und Schwärzung beim Spiegel an.
pub async fn list_gefuehrt(
    conn: &mut SqliteConnection,
    org_id: i64,
    staende: &HashMap<String, i64>,
) -> Result<Vec<Gefuehrt>, AppError> {
    let alle: Vec<Gefuehrt> = sqlx::query_as(concat!(
        "SELECT e.id, e.kennung, e.freigabestufe, e.status, e.org_id FROM einsatz e \
         WHERE e.org_id = ? AND e.spiegel = 0 AND ",
        crate::einsatz::verlaesst_instanz_sql!(),
        " AND NOT EXISTS (SELECT 1 FROM einsatz_abraeumen m WHERE m.einsatz_id = e.id) \
         ORDER BY e.id",
    ))
    .bind(org_id)
    .fetch_all(&mut *conn)
    .await?;
    let mut ergebnis = Vec::new();
    for e in alle {
        if e.status == "aktiv" {
            ergebnis.push(e);
            continue;
        }
        let Some(stand) = e.kennung.as_ref().and_then(|k| staende.get(k)) else {
            continue;
        };
        let hoechster: Option<i64> =
            sqlx::query_scalar("SELECT MAX(stand) FROM einsatz_aenderung WHERE einsatz_id = ?")
                .bind(e.id)
                .fetch_one(&mut *conn)
                .await?;
        if hoechster.unwrap_or(0) > *stand {
            ergebnis.push(e);
        }
    }
    Ok(ergebnis)
}

/// Setzt die Kennung eines geführten Einsatzes beim ersten Liefern (D2).
pub async fn ensure_kennung(
    conn: &mut SqliteConnection,
    eigene_kennung: &str,
    e: &Gefuehrt,
) -> Result<String, AppError> {
    if let Some(k) = &e.kennung {
        return Ok(k.clone());
    }
    // Mit Zufallsteil, damit eine neu aufgesetzte Instanz keine Kennung eines früheren Einsatzes
    // wiederholt, die beim Gegenüber noch als Spiegel steht (LLH-1641, E2).
    let zufall = uuid::Uuid::new_v4().simple().to_string();
    let k = format!("{eigene_kennung}/{}-{}", e.id, &zufall[..8]);
    sqlx::query("UPDATE einsatz SET kennung = ? WHERE id = ? AND kennung IS NULL")
        .bind(&k)
        .bind(e.id)
        .execute(&mut *conn)
        .await?;
    Ok(k)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// `<schlüssel> = ? AND <einsatz> = ?`: die Zeile mit diesem Schlüssel, nur in diesem Einsatz.
/// Das Log eines Einsatzes behält eine Löschung unter der alten ID; vergibt SQLite sie in einem
/// anderen Einsatz neu, ist diese Zeile für ihn gelöscht (LLH-2179). Eine Katalogzeile
/// (`einsatz_id IS NULL`, [`katalog`]) steht im Log jedes nutzenden Einsatzes und gilt für ihn,
/// wenn sie zu seiner Org gehört.
pub(super) fn zeile_im_einsatz(t: &Tabelle) -> String {
    let einsatz = art::einsatz_ausdruck(t.scoping, t.name);
    let schluessel = t.schluessel.gleich(t.name);
    if katalog::ist_katalog_tabelle(t.name) {
        format!(
            "{schluessel} AND EXISTS (SELECT 1 FROM einsatz e WHERE e.id = ? AND ({einsatz} = e.id \
             OR ({0}.einsatz_id IS NULL AND {0}.org_id = e.org_id)))",
            t.name
        )
    } else {
        format!("{schluessel} AND {einsatz} = ?")
    }
}

/// `SELECT json_object(…) FROM <t> WHERE <schlüssel> = ? AND <einsatz> = ?` über die gelieferten
/// Spalten.
fn select_sql(t: &Tabelle) -> String {
    let teile: Vec<String> = t
        .spalten
        .iter()
        .map(|s| format!("'{}', {}", s.name, schema::angefuehrt(&s.name)))
        .collect();
    format!(
        "SELECT json_object({}) FROM {} WHERE {}",
        teile.join(", "),
        t.name,
        zeile_im_einsatz(t)
    )
}

/// Lädt eine Zeile des Einsatzes; `None`, wenn es sie dort nicht (mehr) gibt.
pub(super) async fn load_zeile(
    conn: &mut SqliteConnection,
    t: &Tabelle,
    einsatz_id: i64,
    schluessel: &str,
) -> Result<Option<(Map<String, Value>, Option<BlobAngabe>)>, AppError> {
    let text: Option<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(select_sql(t)))
        .bind(schluessel)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?;
    let Some(text) = text else {
        return Ok(None);
    };
    let Value::Object(daten) = serde_json::from_str(&text)
        .map_err(|e| AppError::Internal(format!("Zeile {} unlesbar: {e}", t.name)))?
    else {
        return Err(AppError::Internal(format!(
            "Zeile {} ist kein Objekt",
            t.name
        )));
    };
    let blob = match &t.blob {
        // Trägt die Zeile ihre Prüfsumme selbst (`anhang`, `uhs_plan`), liest die Lieferung den
        // Inhalt nicht (LLH-1630): Größe per `length()`, Prüfsumme aus der Spalte. Stimmt die
        // Spalte nicht, merkt es der Führer beim ersten Stück (`anhang::liefere_teile`).
        Some(spalte) => match daten.get("sha256").and_then(Value::as_str) {
            Some(sha256) if !sha256.is_empty() => {
                let groesse: Option<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                    "SELECT length({}) FROM {} WHERE {}",
                    schema::angefuehrt(spalte),
                    t.name,
                    zeile_im_einsatz(t)
                )))
                .bind(schluessel)
                .bind(einsatz_id)
                .fetch_one(&mut *conn)
                .await?;
                groesse.map(|groesse| BlobAngabe {
                    groesse,
                    sha256: sha256.to_ascii_lowercase(),
                })
            }
            _ => {
                let bytes: Option<Vec<u8>> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                    "SELECT {} FROM {} WHERE {}",
                    schema::angefuehrt(spalte),
                    t.name,
                    zeile_im_einsatz(t)
                )))
                .bind(schluessel)
                .bind(einsatz_id)
                .fetch_one(&mut *conn)
                .await?;
                bytes.map(|b| BlobAngabe {
                    groesse: b.len() as i64,
                    sha256: hex(&Sha256::digest(&b)),
                })
            }
        },
        None => None,
    };
    Ok(Some((daten, blob)))
}

/// Die Einsatzzeile, auf die eine Spalte verweist: `(Tabelle, Schlüssel)`.
pub fn einsatz_verweis(
    ziel: &Ziel,
    daten: &Map<String, Value>,
    wert: &Value,
) -> Option<(&'static str, String)> {
    let id = wert.as_i64()?;
    match ziel {
        Ziel::Einsatz(t) => Some((t, id.to_string())),
        Ziel::Polymorph { typ_spalte, ziele } => {
            let typ = daten.get(*typ_spalte)?.as_str()?;
            ziele
                .iter()
                .find(|(w, _)| *w == typ)
                .map(|(_, t)| (*t, id.to_string()))
        }
        _ => None,
    }
}

/// Wie [`einsatz_verweis`], dazu Elemente der Fernmeldeskizze (`sg-12`), deren Kennung im Text
/// steht.
fn verweis_mit_skizze(
    ziel: &Ziel,
    daten: &Map<String, Value>,
    wert: &Value,
) -> Option<(&'static str, String)> {
    if *ziel != Ziel::SkizzenElement {
        return einsatz_verweis(ziel, daten, wert);
    }
    let text = wert.as_str()?;
    let (praefix, t) = SKIZZE_ELEMENTE.iter().find(|(p, _)| text.starts_with(p))?;
    let id: i64 = text[praefix.len()..].parse().ok()?;
    Some((t, id.to_string()))
}

/// Übersetzt an der meldenden Seite Stammdaten lokal → fremd (D5); ohne Gegenstück `NULL` bzw.
/// der Eintrag entfällt.
async fn stammdaten_hinaus(
    conn: &mut SqliteConnection,
    a: &Absender<'_>,
    t: &Tabelle,
    daten: &mut Map<String, Value>,
) -> Result<(), AppError> {
    for s in &t.spalten {
        let Some(ziel) = &s.verweis else { continue };
        let Some(wert) = daten.get(&s.name).cloned() else {
            continue;
        };
        let neu = match ziel {
            Ziel::Stammdaten(art) => match wert.as_i64() {
                Some(id) => abbildung::stammdaten_fremd(conn, a.kopplung_org_id, *art, id)
                    .await?
                    .map_or(Value::Null, Value::from),
                None => wert,
            },
            Ziel::QualiSoll | Ziel::QualiListe => {
                let mut abbildung = HashMap::new();
                for q in quali_ids(&wert) {
                    let f = abbildung::stammdaten_fremd(
                        conn,
                        a.kopplung_org_id,
                        StammdatenArt::Qualifikation,
                        q,
                    )
                    .await?;
                    abbildung.insert(q, f);
                }
                quali_ersetzen(&wert, &abbildung)
            }
            _ => continue,
        };
        daten.insert(s.name.clone(), neu);
    }
    Ok(())
}

/// Die Qualifikationen in `quali_soll` (`[{"q": id, "n": anzahl}]`) oder einer Liste (`[id, …]`),
/// als JSON-Text oder Wert.
pub fn quali_ids(wert: &Value) -> Vec<i64> {
    let liste = match wert {
        Value::String(s) => serde_json::from_str::<Value>(s).unwrap_or(Value::Null),
        w => w.clone(),
    };
    let Value::Array(liste) = liste else {
        return Vec::new();
    };
    liste
        .iter()
        .filter_map(|e| match e {
            Value::Number(n) => n.as_i64(),
            Value::Object(o) => o.get("q").and_then(Value::as_i64),
            _ => None,
        })
        .collect()
}

/// Ersetzt die Qualifikationen nach `abbildung`; Einträge ohne Gegenstück entfallen. Ergebnis ist
/// JSON-Text wie in der Spalte; ein Wert, der keine Liste ist, bleibt.
pub fn quali_ersetzen(wert: &Value, abbildung: &HashMap<i64, Option<i64>>) -> Value {
    let liste = match wert {
        Value::String(s) => serde_json::from_str::<Value>(s).unwrap_or(Value::Null),
        w => w.clone(),
    };
    let Value::Array(liste) = liste else {
        return wert.clone();
    };
    let neu: Vec<Value> = liste
        .into_iter()
        .filter_map(|e| match e {
            Value::Number(n) => n
                .as_i64()
                .and_then(|q| abbildung.get(&q).copied().flatten())
                .map(Value::from),
            Value::Object(mut o) => {
                let q = o.get("q").and_then(Value::as_i64)?;
                let z = abbildung.get(&q).copied().flatten()?;
                o.insert("q".into(), Value::from(z));
                Some(Value::Object(o))
            }
            _ => None,
        })
        .collect();
    Value::String(Value::Array(neu).to_string())
}

/// Die Konten, auf die die Zeilen verweisen, mit Anzeigename und, an der meldenden Seite, der
/// Kennung beim Gegenüber (D5).
async fn konten(
    conn: &mut SqliteConnection,
    schema: &Schema,
    a: &Absender<'_>,
    zeilen: &[Zeile],
) -> Result<Vec<KontoAngabe>, AppError> {
    let mut ids = BTreeSet::new();
    for z in zeilen {
        let (Some(t), Some(Value::Object(d))) = (schema.tabelle(&z.art), &z.daten) else {
            continue;
        };
        for s in &t.spalten {
            if s.verweis == Some(Ziel::Konto) {
                if let Some(id) = d.get(&s.name).and_then(Value::as_i64) {
                    ids.insert(id);
                }
            }
        }
    }
    let mut ergebnis = Vec::with_capacity(ids.len());
    for id in ids {
        let name: Option<String> =
            sqlx::query_scalar("SELECT anzeigename FROM benutzer WHERE id = ?")
                .bind(id)
                .fetch_optional(&mut *conn)
                .await?;
        let gegen_id = if a.meldend {
            abbildung::stammdaten_fremd(conn, a.kopplung_org_id, StammdatenArt::Konto, id).await?
        } else {
            None
        };
        let gegen_id = match gegen_id {
            Some(g) => Some(g),
            None => abbildung::stellvertreter_fremd(conn, a.kopplung_id, id).await?,
        };
        ergebnis.push(KontoAngabe {
            id,
            anzeigename: name.unwrap_or_default(),
            gegen_id,
            ursprung: abbildung::konto_ursprung(conn, id).await?,
        });
    }
    Ok(ergebnis)
}

/// Das Gegenüber einer Kopplung kennt die Einsatzrolle `mitarbeit` neu (LLH-1817, design.md D7):
/// Bis eben bekam es jede Mitarbeit als `beobachter`, und der Abgleich liefert nur, was sich nach
/// seinem Stand ändert. Ohne Nachlieferung bliebe dort `beobachter` stehen und käme nach einer
/// Übernahme mit der Fähigkeit als echte Herabstufung zurück.
///
/// Wie beim Sprung auf Protokoll 3 (`melden`, `stammdaten_stand = 0`) einmal nachholen, aber
/// enger: kein Stand der Kopplung auf 0 (das liefe den ganzen Einsatz neu), sondern nur die
/// Mitgliedschaften `mitarbeit` der Einsätze, die diese Instanz für die aktiven Orgs der Kopplung
/// führt, neu ins Log. Wie im Log-Trigger (`art::trigger_sql`): alte Logzeile weg, neue mit
/// frischem Stand; so gehen sie im nächsten Abgleich mit dem echten Wert hinaus. Andere Tabellen
/// und Rollen bleiben unberührt. Der Aufrufer ruft das nur beim Wechsel 0 → 1, also einmal.
pub async fn resend_mitarbeit(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<(), AppError> {
    let tabelle = "einsatz_mitgliedschaft";
    let Some(t) = schema::schema().await?.tabelle(tabelle) else {
        return Ok(());
    };
    let auswahl = format!(
        "SELECT m.einsatz_id, {} FROM einsatz_mitgliedschaft m JOIN einsatz e ON e.id = m.einsatz_id \
         WHERE m.einsatz_rolle = ? AND e.spiegel = 0 AND e.org_id IN (SELECT org_id FROM \
         instanz_kopplung_org WHERE kopplung_id = ? AND widerrufen_at IS NULL)",
        t.schluessel.ausdruck("m")
    );
    let zeilen: Vec<(i64, String)> = sqlx::query_as(sqlx::AssertSqlSafe(auswahl))
        .bind(EinsatzRolle::Mitarbeit.as_str())
        .bind(kopplung_id)
        .fetch_all(&mut *conn)
        .await?;
    for (einsatz_id, schluessel) in zeilen {
        super::nachtrag::relog_mitgliedschaft(conn, einsatz_id, &schluessel).await?;
    }
    Ok(())
}

/// Spalten einer Mitgliedschaft, die eine eigene Einsatzrolle tragen (LLH-2282, Entwurf §4).
pub(super) const ROLLEN_RECHTE_SPALTEN: [&str; 3] = ["rolle_id", "rolle_name", "rechte"];

/// Das Gegenüber kennt eigene Einsatzrollen neu (LLH-2282, Entwurf §7; Muster
/// [`resend_mitarbeit`]): Bis eben bekam es Mitgliedschaften mit eigener Rolle ohne ihre Rechte,
/// nur mit der Grundstufe. Ihre Zeilen gehen einmal neu ins Log, damit sie im nächsten Abgleich
/// mit `rolle_id`, `rolle_name` und `rechte` hinausgehen. Nur Einsätze, die diese Instanz für die
/// aktiven Orgs der Kopplung führt; der Aufrufer ruft das nur beim Wechsel 0 → 1.
pub async fn resend_rollen_rechte(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<(), AppError> {
    let tabelle = "einsatz_mitgliedschaft";
    let Some(t) = schema::schema().await?.tabelle(tabelle) else {
        return Ok(());
    };
    let auswahl = format!(
        "SELECT m.einsatz_id, {} FROM einsatz_mitgliedschaft m JOIN einsatz e ON e.id = m.einsatz_id \
         WHERE (m.rolle_id IS NOT NULL OR m.rechte IS NOT NULL) AND e.spiegel = 0 \
         AND e.org_id IN (SELECT org_id FROM instanz_kopplung_org WHERE kopplung_id = ? \
         AND widerrufen_at IS NULL)",
        t.schluessel.ausdruck("m")
    );
    let zeilen: Vec<(i64, String)> = sqlx::query_as(sqlx::AssertSqlSafe(auswahl))
        .bind(kopplung_id)
        .fetch_all(&mut *conn)
        .await?;
    for (einsatz_id, schluessel) in zeilen {
        super::nachtrag::relog_mitgliedschaft(conn, einsatz_id, &schluessel).await?;
    }
    Ok(())
}

/// Ein Gegenüber ohne eigene Einsatzrollen bekommt eine Mitgliedschaft ohne `rolle_id`,
/// `rolle_name` und `rechte` (LLH-2282, Entwurf §7): Dort gilt die Grundstufe in
/// `einsatz_rolle`, die nie mehr Rechte hat als die eigene Rolle (fail-closed). Ein älteres
/// Gegenüber verwürfe die unbekannten Spalten ohnehin; ein neueres, das die Fähigkeit hier nur
/// noch nicht gemeldet hat, setzt sie beim Empfang leer. Wie bei [`herabstufen_fuer`] ändert sich
/// nur der Inhalt, der hinausgeht.
pub(super) fn ohne_rollen_rechte_fuer(
    a: &Absender<'_>,
    t: &Tabelle,
    daten: &mut Map<String, Value>,
) {
    if t.name != "einsatz_mitgliedschaft" || a.gegenueber_rollen_rechte {
        return;
    }
    for spalte in ROLLEN_RECHTE_SPALTEN {
        daten.remove(spalte);
    }
}

/// Ein Gegenüber ohne abwählbares Lesen je Modul (LLH-2526, LLH-2527, Entwurf §5) kennt keine
/// Mitgliedschaft, die weniger liest als „Beobachter“: Dort gälte die Grundstufe, und die liest
/// alle Module. Eine solche Mitgliedschaft geht ihm deshalb als **Löschung** zu; die Person ist
/// dort kein Mitglied. Maßgeblich ist der Rechte-Abzug der Zeile; ohne ihn (mitgelieferte Rolle)
/// liest sie alles.
pub(super) fn liest_zu_wenig_fuer(
    a: &Absender<'_>,
    t: &Tabelle,
    daten: &Map<String, Value>,
) -> bool {
    if t.name != "einsatz_mitgliedschaft" || a.gegenueber_rollen_lesen {
        return false;
    }
    match daten.get("rechte").and_then(Value::as_str) {
        Some(rechte) => !crate::einsatzrolle::rechte_aus_spalte(rechte).liest_alle_module(),
        None => false,
    }
}

/// Ein Gegenüber ohne die Einsatzrolle `mitarbeit` lehnt sie an seinem CHECK ab: Eine
/// Mitgliedschaft geht ihm als `beobachter` zu (LLH-1817, design.md D7). Nur der Inhalt, der
/// hinausgeht, ändert sich; die Zeile hier und ihr Log bleiben `mitarbeit`.
fn herabstufen_fuer(a: &Absender<'_>, t: &Tabelle, daten: &mut Map<String, Value>) {
    if t.name != "einsatz_mitgliedschaft" || a.gegenueber_mitarbeit {
        return;
    }
    if let Some(rolle) = daten.get_mut("einsatz_rolle") {
        if rolle.as_str() == Some(EinsatzRolle::Mitarbeit.as_str()) {
            *rolle = Value::from(EinsatzRolle::Beobachter.as_str());
        }
    }
}

/// Eine Zeile als [`Zeile`], gelöscht oder mit Inhalt.
async fn baue_zeile(
    conn: &mut SqliteConnection,
    a: &Absender<'_>,
    einsatz_id: i64,
    t: &Tabelle,
    schluessel: &str,
    stand: i64,
) -> Result<Zeile, AppError> {
    let geladen = load_zeile(conn, t, einsatz_id, schluessel).await?;
    let mut gegen = None;
    let mut katalogzeile = false;
    let mut ursprung = std::collections::BTreeMap::new();
    let geladen = geladen.filter(|(daten, _)| !liest_zu_wenig_fuer(a, t, daten));
    let (daten, blob, geloescht) = match geladen {
        Some((mut daten, blob)) => {
            herabstufen_fuer(a, t, &mut daten);
            ohne_rollen_rechte_fuer(a, t, &mut daten);
            ursprung = ursprung_hinaus(conn, t, &daten).await?;
            if a.meldend {
                stammdaten_hinaus(conn, a, t, &mut daten).await?;
                if katalog::ist_katalog_daten(t.name, &daten) {
                    katalogzeile = true;
                    gegen =
                        katalog::gegen_hinaus(conn, a.kopplung_org_id, t.name, schluessel).await?;
                }
            }
            // Ein Inhalt, den diese Instanz selbst noch abruft, ist unvollständig: Die Angabe
            // kommt aus dem Abruf, damit der Empfänger auf den richtigen Inhalt wartet (E7).
            let blob = match blob {
                Some(b) if t.blob.is_some() => Some(
                    super::anhang::offene_angabe(conn, einsatz_id, t.name, schluessel)
                        .await?
                        .unwrap_or(b),
                ),
                b => b,
            };
            (Some(Value::Object(daten)), blob, false)
        }
        None => (None, None, true),
    };
    // Eine Zeile, die diese Instanz als Spiegel vom Empfänger bekam, trägt dessen Schlüssel mit
    // (LLH-1641, E3); so ersetzt sie dort die eigene Zeile, statt eine zweite anzulegen.
    if !katalogzeile {
        gegen = super::fuehrung::gegen_hinaus(conn, einsatz_id, a.kopplung_id, t.name, schluessel)
            .await?;
    }
    Ok(Zeile {
        art: t.name.to_string(),
        schluessel: schluessel.to_string(),
        stand,
        kategorie: t.kategorie.as_str().to_string(),
        geloescht,
        daten,
        blob,
        gegen,
        zu_gross: false,
        ursprung,
    })
}

/// Ursprungskennungen der Verweise einer Zeile auf Stammdaten, aus den eigenen Kennungen
/// (LLH-1497, design.md D5).
async fn ursprung_hinaus(
    conn: &mut SqliteConnection,
    t: &Tabelle,
    daten: &Map<String, Value>,
) -> Result<std::collections::BTreeMap<String, Value>, AppError> {
    let mut aus = std::collections::BTreeMap::new();
    for s in &t.spalten {
        let Some(ziel) = &s.verweis else { continue };
        let Some(wert) = daten.get(&s.name) else {
            continue;
        };
        match ziel {
            Ziel::Stammdaten(art) => {
                if let Some(id) = wert.as_i64() {
                    if let Some(u) = abbildung::ursprung(conn, *art, id).await? {
                        aus.insert(s.name.clone(), Value::from(u));
                    }
                }
            }
            Ziel::QualiSoll | Ziel::QualiListe => {
                let mut je = Map::new();
                for q in quali_ids(wert) {
                    if let Some(u) =
                        abbildung::ursprung(conn, StammdatenArt::Qualifikation, q).await?
                    {
                        je.insert(q.to_string(), Value::from(u));
                    }
                }
                if !je.is_empty() {
                    aus.insert(s.name.clone(), Value::Object(je));
                }
            }
            _ => {}
        }
    }
    Ok(aus)
}

/// Bytes einer Zeile im Paket.
fn groesse(z: &Zeile) -> usize {
    serde_json::to_vec(z).map(|v| v.len()).unwrap_or(0)
}

/// Eine Zeile über [`ZEILE_MAX`] geht ohne Daten und mit [`Zeile::zu_gross`] (LLH-1630): sonst
/// wüchse das Paket über `SPIEGEL_MAX`, die Gegenseite lehnte es ab, und der Abgleich der ganzen
/// Kopplung stünde. Der Stand rückt trotzdem vor; die nächste Änderung der Zeile versucht es neu.
fn begrenzt(mut z: Zeile) -> Zeile {
    if !z.geloescht && groesse(&z) > ZEILE_MAX {
        tracing::warn!(art = %z.art, schluessel = %z.schluessel, "Spiegel: Zeile zu groß für den Abgleich");
        z.daten = None;
        z.blob = None;
        z.zu_gross = true;
    }
    z
}

/// Liefert einen Einsatz seit `seit` (D6). `None`, wenn es nichts Neues gibt oder das Budget
/// erschöpft ist.
pub async fn liefere_einsatz(
    conn: &mut SqliteConnection,
    a: &Absender<'_>,
    e: &Gefuehrt,
    kennung: &str,
    org_wire: &str,
    seit: i64,
    budget: &mut Budget,
) -> Result<Option<EinsatzLieferung>, AppError> {
    if budget.zeilen == 0 || budget.bytes == 0 {
        return Ok(None);
    }
    let schema = schema::schema().await?;
    // Liegt der genannte Stand über allem, was das Log dieses Einsatzes kennt, ist die führende
    // Seite aus einer Sicherung zurückgekehrt: ab 0 neu liefern, der Spiegel übernimmt den Stand.
    let hoechster: Option<i64> =
        sqlx::query_scalar("SELECT MAX(stand) FROM einsatz_aenderung WHERE einsatz_id = ?")
            .bind(e.id)
            .fetch_one(&mut *conn)
            .await?;
    let seit = if seit > hoechster.unwrap_or(0) {
        0
    } else {
        seit
    };
    let log: Vec<(String, String, i64)> = sqlx::query_as(
        "SELECT art, schluessel, stand FROM einsatz_aenderung \
         WHERE einsatz_id = ? AND stand > ? ORDER BY stand LIMIT ?",
    )
    .bind(e.id)
    .bind(seit)
    .bind(budget.zeilen as i64)
    .fetch_all(&mut *conn)
    .await?;
    if log.is_empty() {
        return Ok(None);
    }
    let mut zeilen = Vec::new();
    // Größe jeder Zeile aus dem Log, um sie zurückzugeben, wenn die Abhängigkeiten nicht passen.
    let mut groessen = Vec::new();
    let mut bis = seit;
    let mut drin: HashSet<(String, String)> = HashSet::new();
    for (art, schluessel, stand) in log {
        let Some(t) = schema.tabelle(&art) else {
            bis = stand;
            continue;
        };
        let z = begrenzt(baue_zeile(conn, a, e.id, t, &schluessel, stand).await?);
        let bytes = groesse(&z);
        // Eine einzelne Zeile über dem Rest des Budgets geht, wenn sie die erste des Pakets ist;
        // dort ist das Budget nie kleiner als `ZEILE_MAX`.
        if bytes > budget.bytes && !(zeilen.is_empty() && budget.zeilen == super::paket::ZEILEN_MAX)
        {
            break;
        }
        budget.bytes = budget.bytes.saturating_sub(bytes);
        budget.zeilen -= 1;
        drin.insert((art, schluessel));
        zeilen.push(z);
        groessen.push(bytes);
        bis = stand;
        if budget.zeilen == 0 || budget.bytes == 0 {
            break;
        }
    }
    if zeilen.is_empty() {
        if bis > seit {
            // Nur Zeilen unbekannter Tabellen: der Stand rückt trotzdem vor.
            return Ok(Some(leere_lieferung(e, kennung, org_wire, seit, bis)));
        }
        return Ok(None);
    }
    // Die Abhängigkeiten zählen ins Byte-Budget. Passen sie nicht, liefert der Einsatz weniger
    // Zeilen aus dem Log (halbiert, bis es passt oder nur eine bleibt): `bis` rückt dann weniger
    // weit vor, und die Abhängigkeiten werden für den kürzeren Ausschnitt neu bestimmt.
    let mut anzahl = zeilen.len();
    loop {
        let mut versuch = zeilen[..anzahl].to_vec();
        let mut versuch_drin: HashSet<(String, String)> = versuch
            .iter()
            .map(|z| (z.art.clone(), z.schluessel.clone()))
            .collect();
        let mut versuch_budget = budget.clone();
        abhaengige(
            conn,
            schema,
            a,
            e.id,
            bis,
            &mut versuch,
            &mut versuch_drin,
            &mut versuch_budget,
        )
        .await?;
        let mehr: usize = versuch[anzahl..].iter().map(groesse).sum();
        if mehr <= budget.bytes {
            versuch_budget.bytes = budget.bytes.saturating_sub(mehr);
            *budget = versuch_budget;
            zeilen = versuch;
            break;
        }
        // Eine einzelne Zeile, deren Abhängigkeiten nicht einmal in ein leeres Paket passen, geht
        // als zu groß (LLH-1630), statt das Paket über `SPIEGEL_MAX` zu treiben. Nach einer
        // früheren Lieferung wartet der Einsatz auf den nächsten Abgleich.
        let erste_des_pakets = budget.zeilen + anzahl == super::paket::ZEILEN_MAX;
        if anzahl == 1 && erste_des_pakets {
            let mut z = zeilen[0].clone();
            z.daten = None;
            z.blob = None;
            z.zu_gross = true;
            tracing::warn!(art = %z.art, schluessel = %z.schluessel, "Spiegel: Zeile mit Bezügen zu groß für den Abgleich");
            budget.bytes = (budget.bytes + groessen[0]).saturating_sub(groesse(&z));
            zeilen = vec![z];
            break;
        }
        if anzahl == 1 {
            budget.bytes += groessen[0];
            budget.zeilen += 1;
            return Ok(None);
        }
        let neu = anzahl / 2;
        budget.bytes += groessen[neu..anzahl].iter().sum::<usize>();
        budget.zeilen += anzahl - neu;
        anzahl = neu;
        bis = zeilen[anzahl - 1].stand;
    }
    let konten = konten(conn, schema, a, &zeilen).await?;
    Ok(Some(EinsatzLieferung {
        kennung: kennung.to_string(),
        org: org_wire.to_string(),
        org_id: e.org_id,
        freigabestufe: e.freigabestufe.clone(),
        seit,
        bis,
        zeilen,
        konten,
        katalog: true,
    }))
}

fn leere_lieferung(
    e: &Gefuehrt,
    kennung: &str,
    org_wire: &str,
    seit: i64,
    bis: i64,
) -> EinsatzLieferung {
    EinsatzLieferung {
        kennung: kennung.to_string(),
        org: org_wire.to_string(),
        org_id: e.org_id,
        freigabestufe: e.freigabestufe.clone(),
        seit,
        bis,
        katalog: true,
        ..Default::default()
    }
}

/// Liefert Zeilen mit, auf die gelieferte Zeilen verweisen und deren Stand über `bis` liegt: die
/// Gegenseite kennt sie noch nicht (D6). Höchstens [`TIEFE_MAX`] Ebenen.
#[allow(clippy::too_many_arguments)]
async fn abhaengige(
    conn: &mut SqliteConnection,
    schema: &Schema,
    a: &Absender<'_>,
    einsatz_id: i64,
    bis: i64,
    zeilen: &mut Vec<Zeile>,
    drin: &mut HashSet<(String, String)>,
    budget: &mut Budget,
) -> Result<(), AppError> {
    let mut von = 0;
    for _ in 0..TIEFE_MAX {
        let bis_jetzt = zeilen.len();
        let mut neu = Vec::new();
        for z in &zeilen[von..] {
            let (Some(t), Some(Value::Object(d))) = (schema.tabelle(&z.art), &z.daten) else {
                continue;
            };
            for s in &t.spalten {
                let (Some(ziel), Some(w)) = (&s.verweis, d.get(&s.name)) else {
                    continue;
                };
                if let Some(v) = verweis_mit_skizze(ziel, d, w) {
                    neu.push(v);
                }
            }
        }
        for (art, schluessel) in neu {
            if budget.abhaengige == 0 || drin.contains(&(art.to_string(), schluessel.clone())) {
                continue;
            }
            let stand: Option<i64> = sqlx::query_scalar(
                "SELECT stand FROM einsatz_aenderung WHERE einsatz_id = ? AND art = ? AND schluessel = ?",
            )
            .bind(einsatz_id)
            .bind(art)
            .bind(&schluessel)
            .fetch_optional(&mut *conn)
            .await?;
            // Eine Katalogzeile steht in keinem Log des Einsatzes und geht immer mit (LLH-1629);
            // der Spiegel nimmt sie als Gegenstück oder Kopie.
            let stand = match stand.filter(|s| *s > bis) {
                Some(s) => s,
                None if katalog::ist_katalogzeile(conn, art, &schluessel).await? => bis,
                None => continue,
            };
            let Some(t) = schema.tabelle(art) else {
                continue;
            };
            let z = begrenzt(baue_zeile(conn, a, einsatz_id, t, &schluessel, stand).await?);
            if z.geloescht {
                continue;
            }
            budget.abhaengige -= 1;
            drin.insert((art.to_string(), schluessel));
            zeilen.push(z);
        }
        if zeilen.len() == bis_jetzt {
            break;
        }
        von = bis_jetzt;
    }
    Ok(())
}
