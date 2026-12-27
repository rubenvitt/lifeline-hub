//! Schema-Zusicherungen der Demo-Daten (LFH-690) gegen die voll migrierte DB: was
//! `0123_demo_daten.sql` und das übrige Schema dem Import und Löschweg zusichern.

use sqlx::SqlitePool;

async fn org_anlegen(pool: &SqlitePool, id: i64) {
    sqlx::query("INSERT INTO organisation (id, name) VALUES (?, ?)")
        .bind(id)
        .bind(format!("Org {id}"))
        .execute(pool)
        .await
        .unwrap();
}

async fn kopf_anlegen(pool: &SqlitePool, org_id: i64, einsatz_id: i64) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO demo_import (org_id, einsatz_id, bericht) VALUES (?, ?, '{}') RETURNING id",
    )
    .bind(org_id)
    .bind(einsatz_id)
    .fetch_one(pool)
    .await
}

fn ist_unique_verletzung(fehler: &sqlx::Error) -> bool {
    matches!(fehler, sqlx::Error::Database(e) if e.is_unique_violation())
}

/// Höchstens ein aktiver Import je Organisation: der partielle UNIQUE-Index hält das Rennen
/// zweier gleichzeitiger Importe. Ein entfernter Kopf sperrt keinen neuen Import, und eine
/// zweite Organisation ist frei.
#[tokio::test]
async fn zweiter_aktiver_import_je_org_scheitert_am_partiellen_index() {
    let pool = crate::db::test_pool().await;
    org_anlegen(&pool, 1).await;
    org_anlegen(&pool, 2).await;

    let erster = kopf_anlegen(&pool, 1, 7).await.expect("erster Kopf");

    let zweiter = kopf_anlegen(&pool, 1, 8)
        .await
        .expect_err("zweiter aktiver Kopf derselben Org muss scheitern");
    assert!(
        ist_unique_verletzung(&zweiter),
        "erwartet: UNIQUE-Verletzung, bekommen: {zweiter:?}"
    );

    kopf_anlegen(&pool, 2, 9)
        .await
        .expect("eine andere Org darf gleichzeitig einen aktiven Kopf haben");

    sqlx::query("UPDATE demo_import SET entfernt_at = datetime('now') WHERE id = ?")
        .bind(erster)
        .execute(&pool)
        .await
        .unwrap();
    kopf_anlegen(&pool, 1, 10)
        .await
        .expect("nach dem Entfernen ist ein neuer aktiver Kopf zulässig");

    let historie: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM demo_import WHERE org_id = 1")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(historie, 2, "der entfernte Kopf bleibt als Historie stehen");
}

/// Ein Fremdschlüssel, der auf eine Stammdatentabelle zeigt.
#[derive(Debug, sqlx::FromRow)]
struct StammdatenFk {
    tabelle: String,
    spalte: String,
    ziel: String,
    on_delete: String,
}

/// Stammdatentabellen, die eine Demo-Marke tragen können (`demo::DemoStammdatenArt`).
const MARKIERBAR: [&str; 7] = [
    "fahrzeug",
    "personal",
    "material",
    "einheit_vorlage",
    "schichtmodell",
    "qualifikation",
    "fahrzeug_status",
];

/// Begründete Kaskaden auf eine markierbare Tabelle, `(tabelle, spalte, ziel)`: die Kindzeilen
/// einer Einheiten-Vorlage (LLH-1042, Spec `demo-daten`, „Demo-Vorlagen vor den Fahrzeugen
/// entfernen“) gehören ihr allein und fallen mit ihr. Jeder andere Verweis auf eine Vorlage, auch
/// der der Untereinheit, hält fest. Die Kennung einer Qualifikation über Instanzen
/// (`stammdaten_kennung`, LLH-1493) gehört ihr ebenso allein (LLH-2533).
const ERLAUBTE_KASKADEN: [(&str, &str, &str); 4] = [
    ("einheit_vorlage_fahrzeug", "vorlage_id", "einheit_vorlage"),
    ("einheit_vorlage_personal", "vorlage_id", "einheit_vorlage"),
    ("einheit_vorlage_material", "vorlage_id", "einheit_vorlage"),
    ("stammdaten_kennung", "qualifikation_id", "qualifikation"),
];

/// Alle Fremdschlüssel aller Tabellen, die auf eine markierbare Stammdatentabelle zeigen.
async fn eingehende_stammdaten_fks(pool: &SqlitePool) -> Vec<StammdatenFk> {
    sqlx::query_as(
        "SELECT m.name AS tabelle, f.\"from\" AS spalte, lower(f.\"table\") AS ziel, \
                f.on_delete AS on_delete \
         FROM sqlite_master m, pragma_foreign_key_list(m.name) f \
         WHERE m.type = 'table' \
           AND lower(f.\"table\") IN ('fahrzeug', 'personal', 'material', 'einheit_vorlage', \
                                      'schichtmodell', 'qualifikation', 'fahrzeug_status') \
         ORDER BY ziel, m.name, f.\"from\"",
    )
    .fetch_all(pool)
    .await
    .unwrap()
}

/// ON-DELETE-Aktionen, bei denen das Löschen einer noch verwiesenen Zeile scheitert. Nur darauf
/// baut der Savepoint-Löschweg (SQLite-Code 787 → „behalten“).
const LOESCHEN_SCHEITERT: [&str; 2] = ["NO ACTION", "RESTRICT"];

/// Was der Löschweg nicht verträgt: ein Fremdschlüssel auf eine Stammdatentabelle mit einer
/// anderen ON-DELETE-Aktion als `NO ACTION`/`RESTRICT` (dann löschte oder änderte das Entfernen
/// still Zeilen echter Einsätze) und ein aufgeschobener Fremdschlüssel irgendwo im Schema (dann
/// käme der Fehler erst beim COMMIT).
async fn loeschweg_verstoesse(pool: &SqlitePool) -> Vec<String> {
    let mut verstoesse: Vec<String> = eingehende_stammdaten_fks(pool)
        .await
        .into_iter()
        .filter(|fk| {
            !LOESCHEN_SCHEITERT
                .iter()
                .any(|aktion| fk.on_delete.eq_ignore_ascii_case(aktion))
        })
        .filter(|fk| {
            !(fk.on_delete.eq_ignore_ascii_case("CASCADE")
                && ERLAUBTE_KASKADEN.iter().any(|(tabelle, spalte, ziel)| {
                    fk.tabelle == *tabelle && fk.spalte == *spalte && fk.ziel == *ziel
                }))
        })
        .map(|fk| {
            format!(
                "{}.{} → {} ON DELETE {} (erlaubt: NO ACTION, RESTRICT)",
                fk.tabelle, fk.spalte, fk.ziel, fk.on_delete
            )
        })
        .collect();
    // LIKE ist für ASCII ohne Groß-/Kleinschreibung. Das Schlüsselwort darf deshalb auch in
    // keinem DDL-Kommentar stehen: `sqlite_master.sql` bewahrt Kommentare im CREATE auf.
    let aufgeschoben: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE sql LIKE '%deferrable%' ORDER BY name",
    )
    .fetch_all(pool)
    .await
    .unwrap();
    verstoesse.extend(
        aufgeschoben
            .into_iter()
            .map(|name| format!("{name}: aufgeschobener Fremdschlüssel im Schema")),
    );
    verstoesse
}

/// Jeder Fremdschlüssel auf `fahrzeug`/`personal`/`material`/`einheit_vorlage`/`schichtmodell` trägt
/// `ON DELETE NO ACTION` oder `RESTRICT` (Ausnahme: [`ERLAUBTE_KASKADEN`]), und keiner im Schema
/// ist aufgeschoben. Nur dann erkennt der Savepoint je Zeile
/// „wird noch verwiesen“ über Code 787, ohne handgepflegte Verweisliste.
///
/// Die Positivkontrolle hält den Guard ehrlich: fände die Abfrage gar keine eingehenden
/// Fremdschlüssel (Tippfehler, Quoting), bliebe er für immer grün.
#[tokio::test]
async fn kein_fk_kaskadiert_in_stammdaten() {
    let pool = crate::db::test_pool().await;

    let eingehend = eingehende_stammdaten_fks(&pool).await;
    for ziel in MARKIERBAR {
        assert!(
            eingehend.iter().any(|fk| fk.ziel == ziel),
            "Positivkontrolle: kein eingehender Fremdschlüssel auf {ziel} gefunden — \
             die Abfrage sieht das Schema nicht, der Guard prüfte ins Leere: {eingehend:?}"
        );
    }

    for (tabelle, spalte, ziel) in ERLAUBTE_KASKADEN {
        assert!(
            eingehend
                .iter()
                .any(|fk| fk.tabelle == tabelle && fk.spalte == spalte && fk.ziel == ziel),
            "Ausnahme ohne Fremdschlüssel: {tabelle}.{spalte} → {ziel}"
        );
    }

    let verstoesse = loeschweg_verstoesse(&pool).await;
    assert!(
        verstoesse.is_empty(),
        "Der Demo-Löschweg (D7) verträgt diese Fremdschlüssel nicht:\n  {}",
        verstoesse.join("\n  ")
    );
}
