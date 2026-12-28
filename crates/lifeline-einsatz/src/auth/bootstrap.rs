use crate::auth::{password, ROLLE_ADMIN};
use crate::einheit::EINHEIT_TYP_STARTLISTE;
use crate::error::AppError;
use crate::etb_baustein::ETB_BAUSTEIN_STARTLISTE;
use crate::fahrzeug::STATUS_STARTLISTE;
use crate::personal::{
    PERSONAL_STATUS_STARTLISTE, PERSONAL_STATUS_STARTMARKEN, PERSONAL_STATUS_STARTPAUSE,
    QUALIFIKATION_EINSCHLUSS_STARTLISTE, QUALIFIKATION_STARTLISTE,
};
use sqlx::SqlitePool;

/// Start-Stichworte je neu angelegter Organisation (Reihenfolge = sortier), jeweils mit dem
/// Namen der Einsatz-Vorlage, die das Stichwort im Anlegedialog einstellt. Die Kopplung ab Werk
/// gilt seit LLH-1816 (`docs/superpowers/specs/2026-11-19-q4svbkq9-vorlage-oberstes-feld-design.md`,
/// D1) und löst die Regel „keine mitgelieferte Kopplung“ der eingefrorenen Spec `einsatz-vorlagen`
/// ab. Bestehende Organisationen koppelt Migration `0357` mit derselben Zuordnung.
/// Combobox erlaubt unabhängig davon Freitext.
const STICHWORT_STARTLISTE: [(&str, Option<&str>); 12] = [
    ("B2", Some("Kleinlage")),
    ("B2Y", Some("Kleinlage")),
    ("B3", Some("Kleinlage")),
    ("B3Y", Some("Kleinlage")),
    ("B4", Some("Evakuierung und Betreuung")),
    ("B4Y", Some("Evakuierung und Betreuung")),
    ("MANV", Some("MANV")),
    ("MANV7", Some("MANV")),
    ("MANV15", Some("MANV")),
    ("MANV50", Some("MANV")),
    ("Sonderlage", None),
    ("Übung", None),
];

/// Ergebnis des Bootstraps: ob ein Admin neu angelegt wurde und mit welchem
/// Passwort (nur gesetzt, wenn der Bootstrap ein Zufalls-Passwort erzeugt hat).
#[derive(Debug, Default)]
pub struct BootstrapErgebnis {
    pub admin_angelegt: bool,
    /// Generiertes Zufalls-Passwort, falls keines vorgegeben war.
    pub generiertes_passwort: Option<String>,
}

/// Erzeugt ein gut lesbares Zufalls-Passwort (Hex, 24 Zeichen).
fn zufalls_passwort() -> String {
    let mut bytes = [0u8; 12];
    getrandom::fill(&mut bytes).expect("Zufallsquelle des Systems");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Legt beim ersten Start eine Organisation und ein Admin-Konto an, sofern noch kein Benutzer
/// existiert (idempotent). `admin_passwort = None` erzeugt ein Zufalls-Passwort, das im
/// Ergebnis zurückkommt.
/// Ob die Datenbank noch leer ist, der Start also die Installation ist: dann legt
/// [`bootstrap_admin`] Organisation und Admin an.
pub async fn ist_erster_start(pool: &SqlitePool) -> Result<bool, AppError> {
    let anzahl: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benutzer")
        .fetch_one(pool)
        .await?;
    Ok(anzahl == 0)
}

pub async fn bootstrap_admin(
    pool: &SqlitePool,
    org_name: &str,
    admin_benutzername: &str,
    admin_passwort: Option<&str>,
) -> Result<BootstrapErgebnis, AppError> {
    if !ist_erster_start(pool).await? {
        return Ok(BootstrapErgebnis::default());
    }
    // Derselbe Weg wie Login und Anlage (LFH-921, LFH-981): sonst entstünde aus
    // `LIFELINE_ADMIN_USER=" admin"` ein Admin, der sich nie anmelden kann.
    let admin_benutzername = crate::auth::benutzername::normalisiere(admin_benutzername)?;
    if admin_benutzername.is_empty() {
        return Err(AppError::Validation(
            "Benutzername des Admin-Kontos darf nicht leer sein".into(),
        ));
    }

    // AUTH-09: dieselben Grenzen wie jedes andere neue Passwort (8–128 Zeichen).
    if let Some(p) = admin_passwort {
        crate::auth::passwort_pruefung::pruefe_passwort_laenge(p)?;
    }
    let (passwort, generiert) = match admin_passwort {
        Some(p) => (p.to_string(), None),
        None => {
            let p = zufalls_passwort();
            (p.clone(), Some(p))
        }
    };
    let hash = password::hash(&passwort)?;

    let mut tx = pool.begin().await?;
    // Organisation anlegen (oder vorhandene id=1 nutzen, falls schon vorhanden).
    let org_id: i64 = sqlx::query_scalar(
        "INSERT INTO organisation (name, tz_organisation) VALUES (?, 'hilfsorganisation') RETURNING id",
    )
    .bind(org_name)
    .fetch_one(&mut *tx)
    .await?;

    // AUTH-09: das Startpasswort steht im Log oder in der Umgebung; es gilt nur für die erste
    // Anmeldung, die über `POST /api/auth/password/set` ein eigenes festlegt (wie LFH-1121).
    sqlx::query(
        "INSERT INTO benutzer \
            (org_id, anzeigename, benutzername, passwort_hash, system_rolle, passwort_wechsel_pflicht) \
         VALUES (?, ?, ?, ?, ?, 1)",
    )
    .bind(org_id)
    .bind("Administrator")
    .bind(admin_benutzername)
    .bind(&hash)
    .bind(ROLLE_ADMIN)
    .execute(&mut *tx)
    .await?;

    // LLH-1375: Startliste der Einsatz-Vorlagen (gleiche Werte wie Migration 0238). Vor den
    // Stichworten, weil diese ihre Vorlage über den Namen finden (LLH-1816).
    crate::einsatz_vorlage::repo::seed_startliste_tx(&mut tx, org_id).await?;

    for (i, (text, vorlage)) in STICHWORT_STARTLISTE.iter().enumerate() {
        let vorlage_id = match vorlage {
            Some(name) => {
                crate::einsatz_vorlage::repo::find_id_by_bezeichnung_tx(&mut tx, org_id, name)
                    .await?
            }
            None => None,
        };
        sqlx::query(
            "INSERT INTO einsatz_stichwort_vorschlag (org_id, text, sortier, vorlage_id) \
             VALUES (?, ?, ?, ?)",
        )
        .bind(org_id)
        .bind(text)
        .bind(i as i64)
        .bind(vorlage_id)
        .execute(&mut *tx)
        .await?;
    }

    for (label, kategorie, fms_anker, sortier) in STATUS_STARTLISTE {
        sqlx::query(
            "INSERT INTO fahrzeug_status (org_id, label, kategorie, fms_anker, sortier) \
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(org_id)
        .bind(label)
        .bind(kategorie)
        .bind(fms_anker)
        .bind(sortier)
        .execute(&mut *tx)
        .await?;
    }

    for (label, sortier) in QUALIFIKATION_STARTLISTE {
        sqlx::query("INSERT INTO qualifikation (org_id, label, sortier) VALUES (?, ?, ?)")
            .bind(org_id)
            .bind(label)
            .bind(sortier)
            .execute(&mut *tx)
            .await?;
    }
    // Ketten der Startliste (LLH-1553, design.md D2): wie das Bestands-Update in 0276.
    for (label, schliesst_ein) in QUALIFIKATION_EINSCHLUSS_STARTLISTE {
        sqlx::query(
            "UPDATE qualifikation SET schliesst_ein_id = \
                (SELECT z.id FROM qualifikation z WHERE z.org_id = ?1 AND z.label = ?3) \
             WHERE org_id = ?1 AND label = ?2",
        )
        .bind(org_id)
        .bind(label)
        .bind(schliesst_ein)
        .execute(&mut *tx)
        .await?;
    }

    for (label, kategorie, sortier) in PERSONAL_STATUS_STARTLISTE {
        let marke = PERSONAL_STATUS_STARTMARKEN
            .iter()
            .find(|(l, _)| *l == label)
            .map(|(_, m)| *m);
        sqlx::query(
            "INSERT INTO personal_status \
                (org_id, label, kategorie, sortier, zeitachse_marke, pause) \
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(org_id)
        .bind(label)
        .bind(kategorie)
        .bind(sortier)
        .bind(marke)
        .bind(label == PERSONAL_STATUS_STARTPAUSE)
        .execute(&mut *tx)
        .await?;
    }

    for (label, f, u, m, sortier) in EINHEIT_TYP_STARTLISTE {
        sqlx::query(
            "INSERT INTO einheit_typ (org_id, label, soll_fuehrer, soll_unterfuehrer, soll_mannschaft, sortier) \
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(org_id)
        .bind(label)
        .bind(f)
        .bind(u)
        .bind(m)
        .bind(sortier)
        .execute(&mut *tx)
        .await?;
    }

    for (label, typ, inhalt, sortier) in ETB_BAUSTEIN_STARTLISTE {
        sqlx::query(
            "INSERT INTO etb_baustein (org_id, label, typ, inhalt, sortier) \
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(org_id)
        .bind(label)
        .bind(typ)
        .bind(inhalt)
        .bind(sortier)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;

    Ok(BootstrapErgebnis {
        admin_angelegt: true,
        generiertes_passwort: generiert,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::password;

    #[tokio::test]
    async fn legt_org_und_admin_an_wenn_leer() {
        let pool = crate::db::test_pool().await;
        let erg = bootstrap_admin(&pool, "Meine Orga", "admin", Some("startpw12"))
            .await
            .unwrap();
        assert!(erg.admin_angelegt);
        assert!(erg.generiertes_passwort.is_none());

        let (rolle, hash): (String, String) = sqlx::query_as(
            "SELECT system_rolle, passwort_hash FROM benutzer WHERE benutzername = 'admin'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(rolle, "admin");
        assert!(password::verifizieren("startpw12", &hash));

        let org_name: String = sqlx::query_scalar("SELECT name FROM organisation LIMIT 1")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(org_name, "Meine Orga");
    }

    /// Der Admin-Name aus der Umgebung geht durch dieselbe Normalisierung wie Login und Anlage.
    #[tokio::test]
    async fn admin_name_wird_getrimmt_und_begrenzt() {
        let pool = crate::db::test_pool().await;
        bootstrap_admin(&pool, "Orga", " admin ", Some("startpw12"))
            .await
            .unwrap();
        let name: String = sqlx::query_scalar("SELECT benutzername FROM benutzer")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(name, "admin");

        for falsch in ["   ".to_string(), "a".repeat(129)] {
            let leer = crate::db::test_pool().await;
            let err = bootstrap_admin(&leer, "Orga", &falsch, Some("startpw12"))
                .await
                .unwrap_err();
            assert!(matches!(err, AppError::Validation(_)), "{err:?}");
        }
    }

    /// AUTH-09: das Startpasswort, erzeugt (steht im Log) oder vorgegeben (steht in der
    /// Umgebung), gilt nur für die erste Anmeldung. Mutationsprobe: ohne die Spalte im `INSERT`
    /// steht der Zwang auf 0.
    #[tokio::test]
    async fn start_admin_steht_unter_aenderungszwang() {
        for vorgabe in [None, Some("startpw12")] {
            let pool = crate::db::test_pool().await;
            bootstrap_admin(&pool, "Orga", "admin", vorgabe)
                .await
                .unwrap();
            let zwang: bool = sqlx::query_scalar(
                "SELECT passwort_wechsel_pflicht FROM benutzer WHERE benutzername = 'admin'",
            )
            .fetch_one(&pool)
            .await
            .unwrap();
            assert!(zwang, "Vorgabe {vorgabe:?}");
        }
    }

    /// AUTH-09: ein vorgegebenes Startpasswort braucht dieselbe Länge wie jedes andere (8–128
    /// Zeichen); sonst bricht der erste Start ab, statt ein schwaches Konto anzulegen.
    #[tokio::test]
    async fn vorgegebenes_startpasswort_braucht_die_mindestlaenge() {
        let pool = crate::db::test_pool().await;
        let err = bootstrap_admin(&pool, "Orga", "admin", Some("kurz"))
            .await
            .unwrap_err();
        assert!(matches!(err, AppError::Validation(_)), "{err:?}");
        let benutzer: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benutzer")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(benutzer, 0);
    }

    #[tokio::test]
    async fn generiert_passwort_wenn_keines_vorgegeben() {
        let pool = crate::db::test_pool().await;
        let erg = bootstrap_admin(&pool, "Orga", "admin", None).await.unwrap();
        let pw = erg
            .generiertes_passwort
            .expect("Passwort muss generiert sein");

        let hash: String =
            sqlx::query_scalar("SELECT passwort_hash FROM benutzer WHERE benutzername = 'admin'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert!(password::verifizieren(&pw, &hash));
    }

    /// LLH-1553: die Startliste bringt die Ketten mit, Notarzt schließt nichts ein.
    #[tokio::test]
    async fn seedet_qualifikations_ketten_fuer_neue_org() {
        let pool = crate::db::test_pool().await;
        bootstrap_admin(&pool, "Orga", "admin", Some("startpw12"))
            .await
            .unwrap();
        let ketten: Vec<(String, Option<String>)> = sqlx::query_as(
            "SELECT q.label, z.label FROM qualifikation q \
             LEFT JOIN qualifikation z ON z.id = q.schliesst_ein_id ORDER BY q.sortier",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        let ein = |l: &str| ketten.iter().find(|(q, _)| q == l).unwrap().1.clone();
        assert_eq!(
            ein("Notfallsanitäter").as_deref(),
            Some("Rettungssanitäter")
        );
        assert_eq!(ein("Rettungssanitäter").as_deref(), Some("Sanitäter"));
        assert_eq!(ein("Zugführer").as_deref(), Some("Gruppenführer"));
        assert_eq!(ein("Gruppenführer").as_deref(), Some("Truppführer"));
        assert_eq!(ein("Notarzt"), None);
        assert_eq!(ein("Sanitäter"), None);
        assert_eq!(
            ketten.iter().filter(|(_, z)| z.is_some()).count(),
            QUALIFIKATION_EINSCHLUSS_STARTLISTE.len()
        );
    }

    #[tokio::test]
    async fn seedet_stichwort_startliste_fuer_neue_org() {
        let pool = crate::db::test_pool().await;
        bootstrap_admin(&pool, "Orga", "admin", Some("startpw12"))
            .await
            .unwrap();

        let texte: Vec<String> = sqlx::query_scalar(
            "SELECT text FROM einsatz_stichwort_vorschlag ORDER BY sortier, text",
        )
        .fetch_all(&pool)
        .await
        .unwrap();

        assert!(texte.contains(&"B2".to_string()));
        assert!(texte.contains(&"MANV".to_string()));
        assert_eq!(texte.len(), 12, "zwölf Start-Stichworte erwartet");
    }

    #[tokio::test]
    async fn seedet_status_katalog_fuer_neue_org() {
        let pool = crate::db::test_pool().await;
        bootstrap_admin(&pool, "Orga", "admin", Some("startpw12"))
            .await
            .unwrap();

        let labels: Vec<String> =
            sqlx::query_scalar("SELECT label FROM fahrzeug_status ORDER BY sortier")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(labels.len(), 10, "zehn FMS-Default-Status erwartet");
        assert_eq!(
            labels.first().map(String::as_str),
            Some("1 – Frei auf Funk")
        );

        // '3 – Auf Anfahrt' ist als 'gebunden' geseedet (erster Initial-Status der Disposition).
        let kat: String = sqlx::query_scalar(
            "SELECT kategorie FROM fahrzeug_status WHERE label = '3 – Auf Anfahrt'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(kat, "gebunden");
        // LFH-552: nur die drei eindeutigen Status tragen eine Zeitachsen-Marke.
        let marken: Vec<(String, Option<String>)> =
            sqlx::query_as("SELECT label, zeitachse_marke FROM personal_status ORDER BY sortier")
                .fetch_all(&pool)
                .await
                .unwrap();
        let erwartet: Vec<(String, Option<String>)> = [
            ("verfügbar", None),
            ("alarmiert", Some("alarmierung")),
            ("auf Anfahrt", None),
            ("im Einsatz", Some("eintreffen")),
            ("Pause", None),
            ("abgemeldet", Some("entlassung")),
        ]
        .into_iter()
        .map(|(l, m)| (l.to_string(), m.map(str::to_string)))
        .collect();
        assert_eq!(marken, erwartet);
    }

    #[tokio::test]
    async fn seedet_qualifikations_startliste_fuer_neue_org() {
        let pool = crate::db::test_pool().await;
        bootstrap_admin(&pool, "Orga", "admin", Some("startpw12"))
            .await
            .unwrap();
        let labels: Vec<String> =
            sqlx::query_scalar("SELECT label FROM qualifikation ORDER BY sortier")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(labels.len(), 9, "neun Default-Qualifikationen erwartet");
        assert_eq!(labels.first().map(String::as_str), Some("Sanitäter"));
        assert!(labels.contains(&"Notarzt".to_string()));
    }

    #[tokio::test]
    async fn seedet_personal_status_startliste_fuer_neue_org() {
        let pool = crate::db::test_pool().await;
        bootstrap_admin(&pool, "Orga", "admin", Some("startpw12"))
            .await
            .unwrap();
        let labels: Vec<String> =
            sqlx::query_scalar("SELECT label FROM personal_status ORDER BY sortier")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(labels.len(), 6, "sechs Default-Personal-Status erwartet");
        // 'alarmiert' ist als 'gebunden' geseedet (erster Initial-Status der Disposition).
        let kat: String =
            sqlx::query_scalar("SELECT kategorie FROM personal_status WHERE label = 'alarmiert'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(kat, "gebunden");
        // LLH-1555: genau „Pause“ trägt das Kennzeichen für den Schichtplan.
        let pause: Vec<String> =
            sqlx::query_scalar("SELECT label FROM personal_status WHERE pause = 1")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(pause, ["Pause"]);
    }

    #[tokio::test]
    async fn seedet_einheit_typ_startliste_fuer_neue_org() {
        let pool = crate::db::test_pool().await;
        bootstrap_admin(&pool, "Orga", "admin", Some("startpw12"))
            .await
            .unwrap();
        let labels: Vec<String> =
            sqlx::query_scalar("SELECT label FROM einheit_typ ORDER BY sortier")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(labels.len(), 5, "fünf Default-Einheitstypen erwartet");
        assert_eq!(labels.first().map(String::as_str), Some("Trupp"));
        assert!(labels.contains(&"Zug".to_string()));

        // Zug hat die Soll-Stärke 1/3/18; Sonstige hat keine.
        let (zf, zu, zm): (Option<i64>, Option<i64>, Option<i64>) = sqlx::query_as(
            "SELECT soll_fuehrer, soll_unterfuehrer, soll_mannschaft FROM einheit_typ WHERE label = 'Zug'",
        ).fetch_one(&pool).await.unwrap();
        assert_eq!((zf, zu, zm), (Some(1), Some(3), Some(18)));
        let sonstige: (Option<i64>,) =
            sqlx::query_as("SELECT soll_fuehrer FROM einheit_typ WHERE label = 'Sonstige'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(sonstige.0, None);
    }

    #[tokio::test]
    async fn seedet_etb_baustein_startliste_fuer_neue_org() {
        let pool = crate::db::test_pool().await;
        bootstrap_admin(&pool, "Test-Orga", "admin", Some("startpw12"))
            .await
            .unwrap();
        let labels: Vec<String> =
            sqlx::query_scalar("SELECT label FROM etb_baustein ORDER BY sortier")
                .fetch_all(&pool)
                .await
                .unwrap();
        assert_eq!(labels.len(), 5, "fünf Default-Bausteine erwartet");
        assert_eq!(labels.first().map(String::as_str), Some("Lage unverändert"));
    }

    #[tokio::test]
    async fn seedet_einsatz_vorlagen_und_koppelt_die_start_stichworte() {
        let pool = crate::db::test_pool().await;
        bootstrap_admin(&pool, "Test-Orga", "admin", Some("startpw12"))
            .await
            .unwrap();
        let org_id: i64 = sqlx::query_scalar("SELECT id FROM organisation")
            .fetch_one(&pool)
            .await
            .unwrap();
        let liste = crate::einsatz_vorlage::repo::list(&pool, org_id)
            .await
            .unwrap();
        let bezeichnungen: Vec<&str> = liste.iter().map(|v| v.bezeichnung.as_str()).collect();
        assert_eq!(
            bezeichnungen,
            [
                "Kleinlage",
                "Sanitätsdienst",
                "MANV",
                "Personensuche",
                "Evakuierung und Betreuung",
                "Unwetter"
            ]
        );
        let manv = liste.iter().find(|v| v.bezeichnung == "MANV").unwrap();
        assert!(manv.ausgeblendet.iter().any(|k| k == "infotelefon"));
        assert!(manv.ausgeblendet.iter().any(|k| k == "tiere"));
        // LLH-1816 (Design-Doc D1): die Start-Stichworte kommen an Vorlagen gekoppelt.
        let paare: Vec<(String, Option<String>)> = sqlx::query_as(
            "SELECT s.text, v.bezeichnung FROM einsatz_stichwort_vorschlag s \
             LEFT JOIN einsatz_vorlage v ON v.id = s.vorlage_id ORDER BY s.sortier",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        let erwartet: Vec<(String, Option<String>)> = [
            ("B2", Some("Kleinlage")),
            ("B2Y", Some("Kleinlage")),
            ("B3", Some("Kleinlage")),
            ("B3Y", Some("Kleinlage")),
            ("B4", Some("Evakuierung und Betreuung")),
            ("B4Y", Some("Evakuierung und Betreuung")),
            ("MANV", Some("MANV")),
            ("MANV7", Some("MANV")),
            ("MANV15", Some("MANV")),
            ("MANV50", Some("MANV")),
            ("Sonderlage", None),
            ("Übung", None),
        ]
        .into_iter()
        .map(|(t, v)| (t.to_owned(), v.map(str::to_owned)))
        .collect();
        assert_eq!(paare, erwartet);
    }

    #[tokio::test]
    async fn ist_idempotent_bei_vorhandenen_benutzern() {
        let pool = crate::db::test_pool().await;
        bootstrap_admin(&pool, "Orga", "admin", Some("startpw12"))
            .await
            .unwrap();

        // Zu kurz, aber kein erster Start: eine bestehende Installation mit kurzem
        // `LIFELINE_ADMIN_PASSWORD` startet weiter (AUTH-09 prüft nur beim Anlegen).
        let erg2 = bootstrap_admin(&pool, "Orga", "admin2", Some("pw2"))
            .await
            .unwrap();
        assert!(
            !erg2.admin_angelegt,
            "zweiter Bootstrap darf nichts anlegen"
        );

        let anzahl: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM benutzer")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(anzahl, 1);
    }
}
