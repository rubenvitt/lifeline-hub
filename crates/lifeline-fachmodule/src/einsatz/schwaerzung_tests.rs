//! Die Schwärzung eines Einsatzes (`einsatz::repo` in Fach A) trifft auch Daten der Module hier:
//! Chat und UHS (früher in den Tests des Einsatz-Repos, LLH-2699).

use crate::einsatz::repo::*;
use crate::einsatz::Einsatz;
use crate::error::AppError;
use sqlx::SqlitePool;

/// Kurzform für die Testfälle dieser Datei: legt einen Einsatz mit den beiden
/// Pflichtangaben an. Einsatzart und Alarmzeit spielen hier nirgends eine Rolle —
/// die deckt `tests/einsatz.rs` über die Route ab, wo sie auch validiert werden.
async fn test_anlegen(
    pool: &SqlitePool,
    bezeichnung: &str,
    stichwort: Option<&str>,
    ersteller_id: i64,
) -> Result<Einsatz, AppError> {
    anlegen(
        pool,
        NeuerEinsatzDaten {
            bezeichnung,
            stichwort,
            einsatzart: None,
            begonnen_at: None,
            ort: Default::default(),
            vorlage_id: None,
        },
        ersteller_id,
    )
    .await
}

/// Legt Org (id=1) + einen Benutzer an und liefert dessen id.
async fn benutzer_anlegen(pool: &SqlitePool, name: &str) -> i64 {
    sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
        .execute(pool)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, ?, ?, 'h')",
    )
    .bind(name)
    .bind(name)
    .execute(pool)
    .await
    .unwrap();
    sqlx::query_scalar::<_, i64>("SELECT id FROM benutzer WHERE benutzername = ?")
        .bind(name)
        .fetch_one(pool)
        .await
        .unwrap()
}

#[tokio::test]
async fn schwaerzung_loescht_den_uhs_plan_und_haelt_die_plaetze() {
    // LFH-999: `uhs_plan` ist ZeileLoeschen (Bild samt Bytes geht), das Platz-Layout und die
    // Bezeichnung der UHS bleiben.
    let pool = crate::db::test_pool().await;
    let leit = benutzer_anlegen(&pool, "leit").await;
    let einsatz = test_anlegen(&pool, "Lage", None, leit).await.unwrap();
    let uhs = crate::uhs::repo::anlegen(
        &pool,
        einsatz.id,
        leit,
        crate::uhs::repo::NeueDaten {
            lat: None,
            lon: None,
            typ: "behandlungsplatz",
            bezeichnung: "BHP 50",
            abschnitt_id: None,
            standort: None,
            notiz: None,
        },
    )
    .await
    .unwrap();
    crate::uhs::platz_repo::anlegen_bulk(&pool, uhs.id, "behandlungsplatz", "P", 3)
        .await
        .unwrap();
    let positionen = |pool: sqlx::SqlitePool| async move {
        sqlx::query_as::<_, (Option<f64>, Option<f64>)>(
            "SELECT pos_x, pos_y FROM uhs_platz WHERE uhs_id = ? ORDER BY id",
        )
        .bind(uhs.id)
        .fetch_all(&pool)
        .await
        .unwrap()
    };
    let vorher = positionen(pool.clone()).await;
    let bild = crate::uhs::plan::pruefe_bild(&crate::uhs::plan::testbild::png(16, 16)).unwrap();
    let mut conn = pool.acquire().await.unwrap();
    crate::uhs::plan::repo::hinterlegen_tx(&mut conn, einsatz.id, uhs.id, leit, &bild)
        .await
        .unwrap();
    drop(conn);
    abschliessen(&pool, einsatz.id, leit).await.unwrap();
    sqlx::query("UPDATE einsatz SET geloescht_at = ? WHERE id = ?")
        .bind("2026-01-01 00:00:00")
        .bind(einsatz.id)
        .execute(&pool)
        .await
        .unwrap();

    assert!(schwaerze_einsatz(&pool, einsatz.id, "2026-02-01 00:00:00")
        .await
        .unwrap());

    let plaene: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM uhs_plan WHERE einsatz_id = ?")
        .bind(einsatz.id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(plaene, 0, "der Plan ist weg");
    assert_eq!(positionen(pool.clone()).await, vorher, "die Plätze stehen");
    let bez: String = sqlx::query_scalar("SELECT bezeichnung FROM uhs WHERE id = ?")
        .bind(uhs.id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(bez, "BHP 50");
}

#[tokio::test]
async fn schwaerzung_loescht_uhs_anhaenge_und_haelt_etb_und_audit() {
    // LFH-758: `uhs_anhang` ist ZeileLoeschen (Datei und Linker gehen, auch entfernte), die
    // pseudonymen Nachweise „UHS BHP 50: …“ und das Lese-Audit `anhang_zugriff_audit`
    // bleiben — Letzteres mit `ablage`, obwohl `anhang_id` danach ins Leere zeigt.
    use crate::anhang::audit_repo::{self, ZugriffFassung};
    use crate::anhang::erfassung::Ablage;
    use crate::uhs::anhang as ua;
    let pool = crate::db::test_pool().await;
    let leit = benutzer_anlegen(&pool, "leit").await;
    let einsatz = test_anlegen(&pool, "Lage", None, leit).await.unwrap();
    let uhs = crate::uhs::repo::anlegen(
        &pool,
        einsatz.id,
        leit,
        crate::uhs::repo::NeueDaten {
            lat: None,
            lon: None,
            typ: "behandlungsplatz",
            bezeichnung: "BHP 50",
            abschnitt_id: None,
            standort: Some("Turnhalle Nord"),
            notiz: None,
        },
    )
    .await
    .unwrap();
    let startwert = crate::einsatz::einstellungen::laden_oder_default(&pool, einsatz.id)
        .await
        .unwrap()
        .etb_startwert();
    let mut etb_ids = Vec::new();
    let mut linker_ids = Vec::new();
    for (name, mime) in [
        ("Patient_Liege3.jpg", "image/jpeg"),
        ("plan.pdf", "application/pdf"),
    ] {
        let (id, etb) = ua::ablegen(
            &pool,
            einsatz.id,
            uhs.id,
            leit,
            startwert,
            &Ablage {
                dateiname: name,
                mime,
                daten: b"ABC",
            },
        )
        .await
        .unwrap();
        linker_ids.push(id);
        etb_ids.push(etb);
    }
    let aid = ua::anhang_id_fuer_download(&pool, einsatz.id, uhs.id, linker_ids[0])
        .await
        .unwrap();
    audit_repo::anlegen(
        &pool,
        einsatz.id,
        aid,
        "UHS BHP 50",
        leit,
        ZugriffFassung::Bereinigt,
    )
    .await
    .unwrap();
    etb_ids.push(
        ua::entfernen(&pool, einsatz.id, uhs.id, linker_ids[1], leit, startwert)
            .await
            .unwrap(),
    );
    abschliessen(&pool, einsatz.id, leit).await.unwrap();
    sqlx::query("UPDATE einsatz SET geloescht_at = ? WHERE id = ?")
        .bind("2026-01-01 00:00:00")
        .bind(einsatz.id)
        .execute(&pool)
        .await
        .unwrap();

    assert!(schwaerze_einsatz(&pool, einsatz.id, "2026-02-01 00:00:00")
        .await
        .unwrap());

    for sql in [
        "SELECT COUNT(*) FROM anhang WHERE einsatz_id = ?",
        "SELECT COUNT(*) FROM uhs_anhang WHERE einsatz_id = ?",
    ] {
        let n: i64 = sqlx::query_scalar(sql)
            .bind(einsatz.id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(n, 0, "{sql}");
    }
    let protokoll: Vec<(i64, String, String)> = sqlx::query_as(
        "SELECT anhang_id, ablage, fassung FROM anhang_zugriff_audit WHERE einsatz_id = ?",
    )
    .bind(einsatz.id)
    .fetch_all(&pool)
    .await
    .unwrap();
    assert_eq!(
        protokoll,
        vec![(aid, "UHS BHP 50".to_string(), "bereinigt".to_string())],
        "das Lese-Audit bleibt"
    );
    let mut inhalte = Vec::new();
    for id in etb_ids {
        let inhalt: String = sqlx::query_scalar("SELECT inhalt FROM etb_eintrag WHERE id = ?")
            .bind(id)
            .fetch_one(&pool)
            .await
            .unwrap();
        inhalte.push(inhalt);
    }
    assert_eq!(
        inhalte,
        vec![
            "UHS BHP 50: Foto abgelegt",
            "UHS BHP 50: PDF abgelegt",
            "UHS BHP 50: PDF entfernt",
        ]
    );
}

#[tokio::test]
async fn schwaerzung_loescht_heraufgestufte_kopie_samt_chat_quelle_und_haelt_den_eintrag() {
    // LFH-700, design.md D1: Die Kopie beim Heraufstufen ist eine gewöhnliche
    // `anhang`-Zeile des Einsatzes. Die Schwärzung räumt sie wie die Chat-Quelle, der
    // Eintrag bleibt mit Inhalt (G_ETB).
    let pool = crate::db::test_pool().await;
    let leit = benutzer_anlegen(&pool, "leit").await;
    let einsatz = test_anlegen(&pool, "Lage", None, leit).await.unwrap();
    let foto = crate::anhang::repo::anlegen(
        &pool,
        einsatz.id,
        leit,
        "Familie Müller.jpg",
        "image/jpeg",
        b"JPEG",
    )
    .await
    .unwrap();
    let kanal = crate::chat::repo::kanal_anlegen(&pool, einsatz.id, leit, "K", None)
        .await
        .unwrap();
    let m = crate::chat::repo::anlegen_mit_anhaengen(
        &pool,
        einsatz.id,
        leit,
        kanal.id,
        "Lage am Deich",
        &[foto.id],
    )
    .await
    .unwrap();
    let etb_id = crate::chat::repo::heraufstufen_zu_etb(
        &pool,
        einsatz.id,
        m.id,
        leit,
        "meldung",
        "Lage am Deich",
        &m.erstellt_at,
        &[foto.id],
        None,
    )
    .await
    .unwrap()
    .0;
    let kopie = crate::etb::repo::laden(&pool, etb_id)
        .await
        .unwrap()
        .anhaenge[0]
        .id;
    abschliessen(&pool, einsatz.id, leit).await.unwrap();
    sqlx::query("UPDATE einsatz SET geloescht_at = ? WHERE id = ?")
        .bind("2026-01-01 00:00:00")
        .bind(einsatz.id)
        .execute(&pool)
        .await
        .unwrap();

    assert!(schwaerze_einsatz(&pool, einsatz.id, "2026-02-01 00:00:00")
        .await
        .unwrap());

    let (dateien, links): (i64, i64) = sqlx::query_as(
        "SELECT (SELECT COUNT(*) FROM anhang WHERE id IN (?1, ?2)), \
                    (SELECT COUNT(*) FROM etb_eintrag_anhang WHERE anhang_id = ?2)",
    )
    .bind(foto.id)
    .bind(kopie)
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(
        (dateien, links),
        (0, 0),
        "Quelle, Kopie und Verknüpfung weg"
    );
    let inhalt: String = sqlx::query_scalar("SELECT inhalt FROM etb_eintrag WHERE id = ?")
        .bind(etb_id)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(inhalt, "Lage am Deich", "Eintrag bleibt (G_ETB)");
}
