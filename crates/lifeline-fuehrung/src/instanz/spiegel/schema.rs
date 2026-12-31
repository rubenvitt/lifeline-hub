//! Was Liefern und Übernehmen über eine gespiegelte Tabelle wissen (design.md D3, D5): Spalten,
//! Schlüssel, die Spalte mit Inhalt auf Abruf und wohin jede Verweisspalte zeigt.
//!
//! Gelesen wird das aus dem Schema (`pragma_table_info`, `pragma_foreign_key_list`), einmal je
//! Prozess. Verweise ohne Fremdschlüssel stehen in [`VERWEISE_OHNE_FK`]; der Test
//! `jede_id_spalte_ist_eingeordnet` findet jede Spalte, die wie ein Verweis heißt und weder das
//! eine noch das andere hat.

pub use super::art::angefuehrt;
use super::art::{self, Schluessel};
use super::SpiegelKategorie;
use crate::einsatz::schwaerzung_registry::Scoping;
use crate::instanz::stammdaten::{art as stammdaten_art, StammdatenArt};
use sqlx::SqliteConnection;
use std::collections::HashMap;

/// Spalten, die nur an dieser Instanz gelten und nie geliefert werden.
pub const LOKALE_SPALTEN: &[(&str, &str)] = &[
    ("einsatz", "spiegel"),
    // Helfer-Apps hängen an der Instanz, die zustellt (Helfer-App Stufe 2, 0389).
    ("auftrag_empfaenger", "helfer_gesendet"),
];

/// Wohin ein Verweis zeigt und wie die Gegenseite ihn abbildet (D5).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Ziel {
    /// Eine Zeile einer gespiegelten Tabelle; abgebildet über `spiegel_herkunft`.
    Einsatz(&'static str),
    /// Ein Konto; ohne Gegenstück ein Stellvertreter (D5, Nachtrag 10.11.2026).
    Konto,
    /// Eine verteilte Stammdatenart; ohne Gegenstück `NULL`.
    Stammdaten(StammdatenArt),
    /// Die Org; abgebildet über die Org-Zuordnung der Kopplung.
    Org,
    /// Je Zeile über eine Typspalte: `(Wert der Typspalte, Ziel)`; ein Wert, der nicht in der
    /// Liste steht, wird unverändert übernommen (kein Zeilenverweis, etwa ein Zeitpunkt).
    Polymorph {
        typ_spalte: &'static str,
        ziele: &'static [(&'static str, &'static str)],
    },
    /// Eine Liste von Qualifikationen im Format `[{"q": id, "n": anzahl}]`.
    QualiSoll,
    /// Eine Liste von Qualifikations-IDs (`[id, …]`).
    QualiListe,
    /// Ein Element der Fernmeldeskizze (`<präfix><id>`, [`SKIZZE_ELEMENTE`]).
    SkizzenElement,
    /// Ein eingefrorener Lagestand; nur `bilder[].id` (Kartenbild) wird live gelesen.
    SnapshotBilder,
}

/// Ein Verweis ohne Fremdschlüssel (D3).
#[derive(Debug, Clone, Copy)]
pub struct VerweisOhneFk {
    pub tabelle: &'static str,
    pub spalte: &'static str,
    pub ziel: ZielOhneFk,
}

/// Ziel eines Verweises ohne Fremdschlüssel.
#[derive(Debug, Clone, Copy)]
pub enum ZielOhneFk {
    Tabelle(&'static str),
    Polymorph {
        typ_spalte: &'static str,
        ziele: &'static [(&'static str, &'static str)],
    },
    QualiSoll,
    QualiListe,
    SkizzenElement,
    SnapshotBilder,
    /// Kein Zeilenverweis, auch wenn der Name danach klingt (mit Grund).
    Kein(&'static str),
}

/// Verweise ohne Fremdschlüssel in gespiegelten Tabellen (D3). Ergänzt aus der Aufnahme vom
/// 10.11.2026; der Test `jede_id_spalte_ist_eingeordnet` hält die Liste vollständig.
pub const VERWEISE_OHNE_FK: &[VerweisOhneFk] = &[
    v(
        "dokument_eingang",
        "eingang_anzeige_id",
        ZielOhneFk::Kein(
            "QR-Anzeige gilt nur an der Instanz, die sie zeigt (LLH-2292, ADR-0173); am Spiegel nur Nachweis",
        ),
    ),
    v(
        "erinnerung",
        "bezug_id",
        ZielOhneFk::Polymorph {
            typ_spalte: "bezug_typ",
            ziele: &[
                ("etb", "etb_eintrag"),
                ("meldung", "meldung"),
                ("auftrag", "auftrag"),
                ("auftrag_erledigung", "auftrag"),
                ("abloesung", "einsatz_abloesung"),
                ("abloesung_vorwarnung", "einsatz_abloesung"),
                ("abloesung_planung", "einsatz_abloesung"),
            ],
        },
    ),
    v(
        "uebernahme",
        "bezug_id",
        ZielOhneFk::Polymorph {
            typ_spalte: "bezug_typ",
            ziele: &[
                ("meldung", "meldung"),
                ("auftrag", "auftrag"),
                ("abloesung", "einsatz_abloesung"),
                ("person", "einsatz_person"),
            ],
        },
    ),
    v(
        "chat_nachricht",
        "bezug_id",
        ZielOhneFk::Polymorph {
            typ_spalte: "bezug_typ",
            ziele: &[
                ("schaden", "einsatz_schaden"),
                ("uhs", "uhs"),
                ("person", "einsatz_person"),
                ("lagebericht", "lagebericht"),
                ("meldung", "meldung"),
                ("auftrag", "auftrag"),
            ],
        },
    ),
    v(
        "kommunikation_status",
        "objekt_id",
        ZielOhneFk::Polymorph {
            typ_spalte: "objekt_typ",
            ziele: &[
                ("erinnerung", "erinnerung"),
                ("auftrag", "auftrag"),
                ("meldung", "meldung"),
                ("chat_nachricht", "chat_nachricht"),
            ],
        },
    ),
    v(
        "kommunikation_zustellung",
        "objekt_id",
        ZielOhneFk::Polymorph {
            typ_spalte: "objekt_typ",
            ziele: &[
                ("chat_nachricht", "chat_nachricht"),
                ("erinnerung", "erinnerung"),
                ("auftrag", "auftrag"),
                ("meldung", "meldung"),
            ],
        },
    ),
    v(
        "br_belegung",
        "objekt_id",
        ZielOhneFk::Polymorph {
            typ_spalte: "objekt_typ",
            ziele: &[
                ("einheit", "einsatz_einheit"),
                ("fahrzeug", "einsatz_fahrzeug"),
            ],
        },
    ),
    v(
        "br_belegung",
        "mit_abruf_id",
        ZielOhneFk::Tabelle("br_belegung"),
    ),
    v(
        "einsatz_einheit",
        "rueckmeldung_ueberfaellig_meldung_id",
        ZielOhneFk::Tabelle("meldung"),
    ),
    v(
        "fernmeldeskizze_verbindung",
        "von_id",
        ZielOhneFk::Polymorph {
            typ_spalte: "von_art",
            ziele: SKIZZE_ZIELE,
        },
    ),
    v(
        "fernmeldeskizze_verbindung",
        "nach_id",
        ZielOhneFk::Polymorph {
            typ_spalte: "nach_art",
            ziele: SKIZZE_ZIELE,
        },
    ),
    v(
        "fernmeldeskizze_lage",
        "element",
        ZielOhneFk::SkizzenElement,
    ),
    v("einsatz_einheit", "quali_soll", ZielOhneFk::QualiSoll),
    v("uhs", "quali_soll", ZielOhneFk::QualiSoll),
    v("einsatz_planschicht", "quali_soll", ZielOhneFk::QualiSoll),
    v(
        "einsatz_plan_helfer",
        "qualifikationen",
        ZielOhneFk::QualiListe,
    ),
    v("lage_snapshot", "daten", ZielOhneFk::SnapshotBilder),
    // Eigene Einsatzrolle beim Führer (LLH-2282, Entwurf §7): nur informativ, am Spiegel gibt es
    // die Rolle nicht; Name und Rechte reisen als Abzug in derselben Zeile.
    v(
        "einsatz_mitgliedschaft",
        "rolle_id",
        ZielOhneFk::Kein("Einsatzrolle der führenden Instanz, nur informativ"),
    ),
];

const fn v(tabelle: &'static str, spalte: &'static str, ziel: ZielOhneFk) -> VerweisOhneFk {
    VerweisOhneFk {
        tabelle,
        spalte,
        ziel,
    }
}

/// Bezüge einer Verbindung der Fernmeldeskizze (`SkizzenBezugArt`); `fuehrungsstelle` hat keine
/// Kennung.
const SKIZZE_ZIELE: &[(&str, &str)] = &[
    ("abschnitt", "einsatzabschnitt"),
    ("einheit", "einsatz_einheit"),
    ("stelle", "einsatz_kommunikation_stelle"),
    ("komponente", "fernmeldeskizze_komponente"),
];

/// Präfixe eines Elements der Fernmeldeskizze (`fernmeldeskizze_lage.element`, etwa `eh-12`);
/// `fs` trägt keine Kennung.
pub const SKIZZE_ELEMENTE: &[(&str, &str)] = &[
    ("ab-", "einsatzabschnitt"),
    ("eh-", "einsatz_einheit"),
    ("ks-", "einsatz_kommunikation_stelle"),
    ("ko-", "fernmeldeskizze_komponente"),
    ("sg-", "sprechgruppe"),
];

/// Eine Spalte einer gespiegelten Tabelle.
#[derive(Debug, Clone)]
pub struct Spalte {
    pub name: String,
    /// `NOT NULL` ohne Vorgabewert: ohne Wert lässt sich die Zeile nicht anlegen.
    pub pflicht: bool,
    pub verweis: Option<Ziel>,
    /// Hält einen Zeitpunkt ([`super::werte::ist_zeitspalte`], LLH-2339).
    pub zeitpunkt: bool,
    /// Darf `NULL` sein.
    pub nullbar: bool,
    /// Die Vorgabe ist `''` (Bestand vor der Spalte, etwa `einsatz.angelegt_at`).
    pub vorgabe_leer: bool,
}

/// Eine gespiegelte Tabelle, wie Liefern und Übernehmen sie brauchen.
#[derive(Debug, Clone)]
pub struct Tabelle {
    pub name: &'static str,
    pub kategorie: SpiegelKategorie,
    pub scoping: Scoping,
    pub schluessel: Schluessel,
    /// Gelieferte Spalten: alle außer [`LOKALE_SPALTEN`] und der Spalte auf Abruf.
    pub spalten: Vec<Spalte>,
    /// BLOB-Spalte, deren Inhalt auf Abruf kommt (D8).
    pub blob: Option<String>,
}

impl Tabelle {
    pub fn spalte(&self, name: &str) -> Option<&Spalte> {
        self.spalten.iter().find(|s| s.name == name)
    }
}

/// Die Beschreibung aller gespiegelten Tabellen.
#[derive(Debug)]
pub struct Schema {
    pub tabellen: HashMap<&'static str, Tabelle>,
}

impl Schema {
    pub fn tabelle(&self, name: &str) -> Option<&Tabelle> {
        self.tabellen.get(name)
    }
}

/// Was der Prozess einmal aus [`crate::db::referenz_pool`] liest.
struct Referenz {
    schema: Schema,
    master: Vec<MasterEintrag>,
}

/// Ein Eintrag aus `sqlite_master`: Art, Name, Tabelle und SQL.
type MasterEintrag = (String, String, String, Option<String>);

static REFERENZ: tokio::sync::OnceCell<Referenz> = tokio::sync::OnceCell::const_new();

async fn lies_referenz() -> Result<Referenz, sqlx::Error> {
    let pool = crate::db::referenz_pool().await?;
    let mut conn = pool.acquire().await?;
    let referenz = Referenz {
        schema: lies_schema(&mut conn).await?,
        master: lies_master(&mut conn).await?,
    };
    drop(conn);
    pool.close().await;
    Ok(referenz)
}

/// Die Referenz, beim ersten Aufruf gelesen. Das Lesen spielt alle Migrationen ein (im
/// Debug-Build rund zehn Sekunden) und läuft darum in einem eigenen Task (LLH-2351): Bricht der
/// Aufrufer ab, etwa eine Anfrage, deren Absender nicht mehr wartet, liest der Task trotzdem zu
/// Ende. Sonst finge jeder Aufruf von vorn an und käme unter Last nie durch.
async fn referenz() -> Result<&'static Referenz, sqlx::Error> {
    if let Some(r) = REFERENZ.get() {
        return Ok(r);
    }
    tokio::spawn(async { REFERENZ.get_or_try_init(lies_referenz).await.map(|_| ()) })
        .await
        .map_err(|e| sqlx::Error::Protocol(format!("Referenzschema nicht gelesen: {e}")))??;
    REFERENZ
        .get()
        .ok_or_else(|| sqlx::Error::Protocol("Referenzschema fehlt nach dem Lesen".into()))
}

/// Liest die Referenz im Hintergrund, damit sie beim ersten Abgleich schon bereitsteht
/// (LLH-2351). Ein Fehler hier ist nur ein Hinweis: der erste Aufruf von [`schema`] versucht es
/// erneut und meldet ihn dort.
pub fn vorwaermen() {
    tokio::spawn(async {
        if let Err(e) = referenz().await {
            tracing::warn!(error = %e, "Referenzschema beim Start nicht gelesen");
        }
    });
}

/// Die Beschreibung, beim ersten Aufruf aus dem Schema der eingebetteten Migrationen gelesen
/// ([`crate::db::referenz_pool`]), nie aus einer Verbindung des Aufrufers: Liefert die Datei
/// eines Archivblocks oder ein Gegenüber das erste Schema, setzte die Übernahme dessen Namen in
/// SQL gegen die Hauptdatenbank ein (LLH-2186).
pub async fn schema() -> Result<&'static Schema, sqlx::Error> {
    Ok(&referenz().await?.schema)
}

/// Ob das Schema der Datenbank an `conn` von dem dieser Version abweicht: dieselben Tabellen,
/// Indizes, Views und Trigger mit demselben SQL, nichts dazu (LLH-2186). Liefert die erste
/// Abweichung als Text.
///
/// Verglichen wird `sqlite_master` vollständig, auch Einträge mit `sqlite_`-Namen: eine Datei
/// kann ihr Schema an SQLite vorbei schreiben, ein reservierter Name schützt also nichts.
pub async fn abweichung(conn: &mut SqliteConnection) -> Result<Option<String>, sqlx::Error> {
    let eigen = &referenz().await?.master;
    let virtuell = virtuelle_tabellen(eigen);
    let fremd = lies_master(conn).await?;
    let gleich = |a: &MasterEintrag, b: &MasterEintrag| {
        a.0 == b.0 && a.1 == b.1 && a.2 == b.2 && (a.3 == b.3 || sql_von_aussen(&virtuell, b))
    };
    // Die Namen stammen aus der Datei: gekürzt und maskiert, damit weder Antwort noch Log sie
    // ungeprüft tragen.
    let nennen = |(art, name, ..): &MasterEintrag| {
        let kurz = |s: &str| s.chars().take(80).collect::<String>();
        format!("{:?} {:?}", kurz(art), kurz(name))
    };
    if let Some(e) = fremd.iter().find(|f| !eigen.iter().any(|e| gleich(f, e))) {
        return Ok(Some(format!(
            "{} gibt es so in dieser Version nicht",
            nennen(e)
        )));
    }
    if let Some(e) = eigen.iter().find(|e| !fremd.iter().any(|f| gleich(f, e))) {
        return Ok(Some(format!("{} fehlt", nennen(e))));
    }
    Ok(None)
}

/// Namen der virtuellen Tabellen (FTS5) eines Schemas.
fn virtuelle_tabellen(master: &[MasterEintrag]) -> Vec<&str> {
    master
        .iter()
        .filter(|(art, _, _, sql)| {
            art == "table"
                && sql
                    .as_deref()
                    .is_some_and(|s| s.starts_with("CREATE VIRTUAL TABLE"))
        })
        .map(|(_, name, ..)| name.as_str())
        .collect()
}

/// Tabellen, deren SQL nicht aus den Migrationen stammt, sondern von sqlx (`_sqlx_migrations`)
/// oder von FTS5 (Schattentabellen einer virtuellen Tabelle des eigenen Schemas). Ihr Text kann
/// sich mit einer neuen Version von sqlx oder SQLite ändern; ein Block lebt Jahre und darf daran
/// nicht scheitern. Für sie zählen Art und Name, nicht der Text. Views, Trigger und die
/// virtuelle Tabelle selbst vergleicht [`abweichung`] immer samt Text.
fn sql_von_aussen(virtuell: &[&str], (art, name, tabelle, _): &MasterEintrag) -> bool {
    const SCHATTEN: [&str; 5] = ["data", "idx", "content", "docsize", "config"];
    art == "table"
        && name == tabelle
        && (name == "_sqlx_migrations"
            || virtuell.iter().any(|v| {
                name.strip_prefix(v)
                    .and_then(|rest| rest.strip_prefix('_'))
                    .is_some_and(|rest| SCHATTEN.contains(&rest))
            }))
}

async fn lies_master(conn: &mut SqliteConnection) -> Result<Vec<MasterEintrag>, sqlx::Error> {
    sqlx::query_as("SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name")
        .fetch_all(conn)
        .await
}

/// Ordnet einen Fremdschlüssel auf `ziel_tabelle` ein; `None` = unbekannt (Wächter).
pub fn ziel_fuer_fk(ziel_tabelle: &str) -> Option<Ziel> {
    if let Some(g) = art::GESPIEGELT.iter().find(|g| g.tabelle == ziel_tabelle) {
        return Some(Ziel::Einsatz(g.tabelle));
    }
    match ziel_tabelle {
        "benutzer" => return Some(Ziel::Konto),
        "organisation" => return Some(Ziel::Org),
        _ => {}
    }
    stammdaten_art::BESCHREIBUNGEN
        .iter()
        .find(|b| b.tabelle == ziel_tabelle && b.art != StammdatenArt::Konto)
        .map(|b| Ziel::Stammdaten(b.art))
}

fn ziel_ohne_fk(z: ZielOhneFk) -> Option<Ziel> {
    match z {
        ZielOhneFk::Tabelle(t) => ziel_fuer_fk(t),
        ZielOhneFk::Polymorph { typ_spalte, ziele } => Some(Ziel::Polymorph { typ_spalte, ziele }),
        ZielOhneFk::QualiSoll => Some(Ziel::QualiSoll),
        ZielOhneFk::QualiListe => Some(Ziel::QualiListe),
        ZielOhneFk::SkizzenElement => Some(Ziel::SkizzenElement),
        ZielOhneFk::SnapshotBilder => Some(Ziel::SnapshotBilder),
        ZielOhneFk::Kein(_) => None,
    }
}

async fn lies_schema(conn: &mut SqliteConnection) -> Result<Schema, sqlx::Error> {
    let mut tabellen = HashMap::new();
    for g in art::GESPIEGELT {
        let t = g.tabelle;
        let info: Vec<(String, String, i64, Option<String>)> = sqlx::query_as(
            sqlx::AssertSqlSafe(format!(
                "SELECT name, type, \"notnull\", dflt_value FROM pragma_table_info('{t}') ORDER BY cid"
            )),
        )
        .fetch_all(&mut *conn)
        .await?;
        let fks: Vec<(String, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT \"from\", \"table\" FROM pragma_foreign_key_list('{t}')"
        )))
        .fetch_all(&mut *conn)
        .await?;
        let mut spalten = Vec::new();
        let mut blob = None;
        for (name, typ, notnull, vorgabe) in info {
            art::pruefe_bezeichner(t, &name)?;
            if LOKALE_SPALTEN.contains(&(t, name.as_str())) {
                continue;
            }
            if typ.eq_ignore_ascii_case("BLOB") {
                blob = Some(name);
                continue;
            }
            let verweis = match fks.iter().find(|(von, _)| *von == name) {
                Some((_, ziel)) => ziel_fuer_fk(ziel),
                None => VERWEISE_OHNE_FK
                    .iter()
                    .find(|v| v.tabelle == t && v.spalte == name)
                    .and_then(|v| ziel_ohne_fk(v.ziel)),
            };
            spalten.push(Spalte {
                pflicht: notnull != 0 && vorgabe.is_none(),
                zeitpunkt: super::werte::ist_zeitspalte(t, &name, &typ),
                nullbar: notnull == 0,
                vorgabe_leer: vorgabe.as_deref() == Some("''"),
                name,
                verweis,
            });
        }
        tabellen.insert(
            t,
            Tabelle {
                name: t,
                kategorie: g.kategorie,
                scoping: art::scoping(t),
                schluessel: art::schluessel(conn, t).await?,
                spalten,
                blob,
            },
        );
    }
    Ok(Schema { tabellen })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// LLH-2186: Der Cache ist das Schema der Migrationen, Tabelle für Tabelle so, wie
    /// `lies_schema` es aus einer migrierten Datenbank liest.
    #[tokio::test]
    async fn der_cache_ist_das_schema_der_migrationen() {
        let pool = crate::db::test_pool().await;
        let mut conn = pool.acquire().await.unwrap();
        let gelesen = lies_schema(&mut conn).await.unwrap();
        let cache = schema().await.unwrap();
        assert_eq!(cache.tabellen.len(), gelesen.tabellen.len());
        for (name, t) in &gelesen.tabellen {
            let c = cache.tabelle(name).unwrap();
            let namen = |t: &Tabelle| t.spalten.iter().map(|s| s.name.clone()).collect::<Vec<_>>();
            assert_eq!(namen(c), namen(t), "{name}");
            assert_eq!(c.blob, t.blob, "{name}");
            assert_eq!(c.schluessel, t.schluessel, "{name}");
        }
        assert_eq!(abweichung(&mut conn).await.unwrap(), None);
    }

    /// LLH-2186: Eine Spalte, deren Name kein Bezeichner ist, macht das Schema unlesbar, statt
    /// in SQL zu landen.
    #[tokio::test]
    async fn eine_spalte_mit_fremdem_namen_ist_ein_fehler() {
        let pool = crate::db::test_pool().await;
        let mut conn = pool.acquire().await.unwrap();
        sqlx::query(
            "ALTER TABLE etb_eintrag RENAME COLUMN veranlassung TO \"veranlassung\"\" = 1, \"\"x\"",
        )
        .execute(&mut *conn)
        .await
        .unwrap();
        let fehler = lies_schema(&mut conn).await.unwrap_err().to_string();
        assert!(fehler.contains("etb_eintrag"), "{fehler}");
    }

    /// LLH-2186 (Review): Den Text von `_sqlx_migrations` schreibt sqlx, nicht eine Migration;
    /// ändert ihn eine neue Version von sqlx, spielt ein alter Block trotzdem ein. Art und Name
    /// zählen weiter.
    #[tokio::test]
    async fn der_text_von_sqlx_zaehlt_nicht() {
        let pool = crate::db::test_pool().await;
        let mut conn = pool.acquire().await.unwrap();
        sqlx::query("ALTER TABLE _sqlx_migrations ADD COLUMN neu TEXT")
            .execute(&mut *conn)
            .await
            .unwrap();
        assert_eq!(abweichung(&mut conn).await.unwrap(), None);
        sqlx::query("ALTER TABLE etb_eintrag ADD COLUMN neu TEXT")
            .execute(&mut *conn)
            .await
            .unwrap();
        assert!(abweichung(&mut conn).await.unwrap().is_some());
    }

    /// LLH-2186: Jede Abweichung von `sqlite_master` zählt, auch eine View, ein Trigger oder ein
    /// Objekt mit `sqlite_`-Namen.
    #[tokio::test]
    async fn jede_abweichung_im_schema_wird_erkannt() {
        for (fall, sql) in [
            ("View", "CREATE VIEW v AS SELECT 1"),
            (
                "Trigger",
                "CREATE TRIGGER t AFTER INSERT ON einsatz_aenderung BEGIN SELECT 1; END",
            ),
            ("Index", "CREATE INDEX i ON etb_eintrag (inhalt)"),
            ("fehlender Trigger", "DROP TRIGGER etb_eintrag_spiegellog_i"),
        ] {
            let pool = crate::db::test_pool().await;
            let mut conn = pool.acquire().await.unwrap();
            sqlx::query(sqlx::AssertSqlSafe(sql))
                .execute(&mut *conn)
                .await
                .unwrap();
            assert!(abweichung(&mut conn).await.unwrap().is_some(), "{fall}");
        }
    }

    /// Jeder Fremdschlüssel einer gespiegelten Tabelle zeigt auf ein Ziel, das die Abbildung kennt
    /// (D5); sonst zeigte der Spiegel still auf eine falsche Zeile.
    #[tokio::test]
    async fn jeder_fremdschluessel_ist_eingeordnet() {
        let pool = crate::db::test_pool().await;
        let mut conn = pool.acquire().await.unwrap();
        let mut fehlend = Vec::new();
        for g in art::GESPIEGELT {
            let fks: Vec<(String, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
                "SELECT \"from\", \"table\" FROM pragma_foreign_key_list('{}')",
                g.tabelle
            )))
            .fetch_all(&mut *conn)
            .await
            .unwrap();
            for (von, ziel) in fks {
                if ziel_fuer_fk(&ziel).is_none() {
                    fehlend.push(format!("{}.{von} → {ziel}", g.tabelle));
                }
            }
        }
        assert!(
            fehlend.is_empty(),
            "Unbekannte Verweisziele:\n  {}",
            fehlend.join("\n  ")
        );
    }

    /// Jede Spalte, die wie ein Verweis heißt (`*_id`) und keinen Fremdschlüssel hat, steht in
    /// [`VERWEISE_OHNE_FK`] (D3).
    #[tokio::test]
    async fn jede_id_spalte_ist_eingeordnet() {
        let pool = crate::db::test_pool().await;
        let mut conn = pool.acquire().await.unwrap();
        let mut fehlend = Vec::new();
        for g in art::GESPIEGELT {
            let t = g.tabelle;
            let spalten: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "SELECT name FROM pragma_table_info('{t}') WHERE name LIKE '%\\_id' ESCAPE '\\' \
                 AND name NOT IN (SELECT \"from\" FROM pragma_foreign_key_list('{t}'))"
            )))
            .fetch_all(&mut *conn)
            .await
            .unwrap();
            for s in spalten {
                if s == "client_id" {
                    continue; // Idempotenzschlüssel des Clients, kein Verweis
                }
                if !VERWEISE_OHNE_FK
                    .iter()
                    .any(|v| v.tabelle == t && v.spalte == s)
                {
                    fehlend.push(format!("{t}.{s}"));
                }
            }
        }
        assert!(
            fehlend.is_empty(),
            "Spalten wie Verweise ohne Fremdschlüssel, nicht in VERWEISE_OHNE_FK:\n  {}",
            fehlend.join("\n  ")
        );
        for v in VERWEISE_OHNE_FK {
            if let ZielOhneFk::Tabelle(z) = v.ziel {
                assert!(
                    ziel_fuer_fk(z).is_some(),
                    "{}.{} → {z}",
                    v.tabelle,
                    v.spalte
                );
            }
        }
    }

    #[tokio::test]
    async fn schema_kennt_jede_gespiegelte_tabelle_und_die_spalten_auf_abruf() {
        let s = schema().await.unwrap();
        assert_eq!(s.tabellen.len(), art::GESPIEGELT.len());
        assert_eq!(s.tabelle("anhang").unwrap().blob.as_deref(), Some("daten"));
        assert!(s.tabelle("einsatz").unwrap().spalte("spiegel").is_none());
        assert_eq!(
            s.tabelle("etb_eintrag")
                .unwrap()
                .spalte("erfasser_id")
                .unwrap()
                .verweis,
            Some(Ziel::Konto)
        );
        assert_eq!(
            s.tabelle("uhs_platz")
                .unwrap()
                .spalte("uhs_id")
                .unwrap()
                .verweis,
            Some(Ziel::Einsatz("uhs"))
        );
    }
}
