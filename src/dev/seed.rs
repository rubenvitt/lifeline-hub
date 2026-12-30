use crate::auth::{password, ORG_ROLLE_FUEHRUNGSKRAFT, ORG_ROLLE_KEINE, ROLLE_ADMIN, ROLLE_KEINER};
use crate::error::AppError;
use sqlx::SqlitePool;

/// Ein Seed-Benutzer. Intern und bewusst nicht `Serialize`: `system_rolle`/`org_rolle` dürfen
/// nicht über den Dev-Endpoint hinaus; dafür gibt es `DevBenutzerResponse`.
pub struct DevBenutzer {
    pub benutzername: &'static str,
    /// Einheitliches Klartext-Dev-Passwort (siehe SEED_PASSWORT).
    pub passwort: &'static str,
    pub anzeigename: &'static str,
    pub system_rolle: &'static str,
    pub org_rolle: &'static str,
    /// Menschenlesbares Rollen-Label, nur für die Anzeige im Login-Picker.
    pub rolle_anzeige: &'static str,
    pub aktiv: bool,
}

/// Einheitliches Dev-Passwort für alle Seed-Benutzer.
pub const SEED_PASSWORT: &str = "dev";

/// Source of Truth für Seeding UND /api/dev/users. Nur hier gepflegt.
pub const SEED_BENUTZER: &[DevBenutzer] = &[
    DevBenutzer {
        benutzername: "admin",
        passwort: SEED_PASSWORT,
        anzeigename: "Administrator",
        system_rolle: ROLLE_ADMIN,
        org_rolle: ORG_ROLLE_KEINE,
        rolle_anzeige: "Admin",
        aktiv: true,
    },
    DevBenutzer {
        benutzername: "leitung",
        passwort: SEED_PASSWORT,
        anzeigename: "Führungskraft",
        system_rolle: ROLLE_KEINER,
        org_rolle: ORG_ROLLE_FUEHRUNGSKRAFT,
        rolle_anzeige: "Führungskraft",
        aktiv: true,
    },
    DevBenutzer {
        benutzername: "mitglied",
        passwort: SEED_PASSWORT,
        anzeigename: "Einsatzkraft",
        system_rolle: ROLLE_KEINER,
        org_rolle: ORG_ROLLE_KEINE,
        rolle_anzeige: "Benutzer",
        aktiv: true,
    },
    DevBenutzer {
        benutzername: "inaktiv",
        passwort: SEED_PASSWORT,
        anzeigename: "Gesperrtes Konto",
        system_rolle: ROLLE_KEINER,
        org_rolle: ORG_ROLLE_KEINE,
        rolle_anzeige: "Benutzer",
        aktiv: false,
    },
];

/// Fester Name der Dev-Organisation; `config.org_name` wird ignoriert, damit Dev-Daten
/// reproduzierbar sind.
const SEED_ORG_NAME: &str = "Entwicklung";

/// Wer die Seed-Einsätze anlegt und den abgeschlossenen abschließt. Über ihn bestimmt
/// `einsatz::repo::anlegen` die Organisation der Einsätze (LFH-232), und er wird dort
/// Einsatzleitung — wie beim Anlegen im Betrieb.
const SEED_ERSTELLER: &str = "leitung";

/// Seed-Einsätze: (bezeichnung, stichwort, status). `bezeichnung` ist der
/// natürliche Schlüssel für die Idempotenz.
const SEED_EINSAETZE: &[(&str, &str, &str)] = &[
    ("Übung Hochwasser", "THW-Übung", "aktiv"),
    ("Verkehrsunfall B27", "VU/Person", "aktiv"),
    ("Sturmtief Abschluss", "Unwetter", "abgeschlossen"),
];

/// Legt reproduzierbare Dev-Testdaten an, idempotent. Läuft in `main` NACH `bootstrap_admin` und
/// nutzt die Organisation des Admins `admin_benutzername`; die Seed-Benutzer werden per Upsert
/// auf den Dev-Stand gesetzt. Einsätze und ETB-Einträge entstehen über die Repo-Wege des
/// Betriebs (LFH-736), nicht über rohes SQL.
pub async fn dev_seed(pool: &SqlitePool, admin_benutzername: &str) -> Result<(), AppError> {
    let org_id = organisation_bestimmen(pool, admin_benutzername).await?;
    benutzer_seeden(pool, org_id).await?;
    einsaetze_seeden(pool, org_id).await?;
    mitgliedschaften_seeden(pool, org_id).await?;
    etb_seeden(pool, org_id).await?;
    Ok(())
}

/// Liefert die Organisation des Admins aus `bootstrap_admin`, ohne ihn die des Seed-Erstellers
/// aus einem früheren Lauf (anderer `admin_benutzername` an derselben DB); erst wenn es beide
/// nicht gibt (Tests ohne Bootstrap), wird die Dev-Organisation angelegt. Nicht
/// `ORDER BY id LIMIT 1` (LFH-736): mit einer zweiten Organisation landeten die Seed-Benutzer
/// und ihre Einsätze in einer fremden.
async fn organisation_bestimmen(
    pool: &SqlitePool,
    admin_benutzername: &str,
) -> Result<i64, AppError> {
    for benutzername in [admin_benutzername, SEED_ERSTELLER] {
        if let Some(id) =
            sqlx::query_scalar::<_, i64>("SELECT org_id FROM benutzer WHERE benutzername = ?")
                .bind(benutzername)
                .fetch_optional(pool)
                .await?
        {
            return Ok(id);
        }
    }
    let id =
        sqlx::query_scalar::<_, i64>("INSERT INTO organisation (name) VALUES (?) RETURNING id")
            .bind(SEED_ORG_NAME)
            .fetch_one(pool)
            .await?;
    Ok(id)
}

/// Seedet `SEED_BENUTZER` per Upsert über `benutzername`. Ein vorhandenes Konto — auch der
/// Admin aus `bootstrap_admin` — wird inklusive Passwort-Hash auf den Dev-Stand gesetzt und vom
/// Änderungszwang des Startpassworts befreit (AUTH-09), damit der Login-Picker funktioniert. Argon2 läuft dadurch bei jedem Start (im Dev-Build
/// akzeptabel).
async fn benutzer_seeden(pool: &SqlitePool, org_id: i64) -> Result<(), AppError> {
    for b in SEED_BENUTZER {
        let hash = password::hash(b.passwort)?;
        sqlx::query(
            "INSERT INTO benutzer \
                (org_id, anzeigename, benutzername, passwort_hash, system_rolle, org_rolle, aktiv) \
             VALUES (?, ?, ?, ?, ?, ?, ?) \
             ON CONFLICT(benutzername) DO UPDATE SET \
                org_id = excluded.org_id, anzeigename = excluded.anzeigename, \
                passwort_hash = excluded.passwort_hash, system_rolle = excluded.system_rolle, \
                org_rolle = excluded.org_rolle, aktiv = excluded.aktiv, \
                passwort_wechsel_pflicht = 0",
        )
        .bind(org_id)
        .bind(b.anzeigename)
        .bind(b.benutzername)
        .bind(&hash)
        .bind(b.system_rolle)
        .bind(b.org_rolle)
        .bind(b.aktiv)
        .execute(pool)
        .await?;
    }
    Ok(())
}

/// Seed-Mitgliedschaften: (einsatz_bezeichnung, benutzername, einsatz_rolle).
/// einsatz_rolle ∈ {einsatzleitung, fuehrungspersonal, beobachter}.
const SEED_MITGLIEDSCHAFTEN: &[(&str, &str, &str)] = &[
    ("Übung Hochwasser", "leitung", "einsatzleitung"),
    ("Übung Hochwasser", "mitglied", "beobachter"),
    ("Übung Hochwasser", "admin", "fuehrungspersonal"),
    ("Verkehrsunfall B27", "leitung", "einsatzleitung"),
    ("Verkehrsunfall B27", "mitglied", "fuehrungspersonal"),
];

/// Die id eines Seed-Einsatzes in der Seed-Organisation. `bezeichnung` ist nur innerhalb
/// einer Organisation eindeutig.
async fn seed_einsatz_id(
    pool: &SqlitePool,
    org_id: i64,
    bezeichnung: &str,
) -> Result<Option<i64>, AppError> {
    Ok(
        sqlx::query_scalar("SELECT id FROM einsatz WHERE bezeichnung = ? AND org_id = ?")
            .bind(bezeichnung)
            .bind(org_id)
            .fetch_optional(pool)
            .await?,
    )
}

/// Die id eines Seed-Benutzers; er existiert, weil `benutzer_seeden` vorher läuft.
async fn seed_benutzer_id(pool: &SqlitePool, benutzername: &str) -> Result<i64, AppError> {
    Ok(
        sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = ?")
            .bind(benutzername)
            .fetch_one(pool)
            .await?,
    )
}

/// Seedet die `SEED_EINSAETZE` über `einsatz::repo::anlegen` (LFH-736): Einsatznummer
/// (LFH-617), ID oberhalb der Demo-Sperre (LFH-690), Organisation des Erstellers (LFH-232).
/// Idempotent: nur fehlende `bezeichnung`en anlegen. Das Abschließen läuft auch für einen
/// vorhandenen Einsatz: Anlegen und Abschließen sind zwei Transaktionen, und `abschliessen`
/// schreibt nur an einem aktiven Einsatz.
async fn einsaetze_seeden(pool: &SqlitePool, org_id: i64) -> Result<(), AppError> {
    let ersteller_id = seed_benutzer_id(pool, SEED_ERSTELLER).await?;
    for &(bezeichnung, stichwort, status) in SEED_EINSAETZE {
        let einsatz_id = match seed_einsatz_id(pool, org_id, bezeichnung).await? {
            Some(id) => id,
            None => {
                crate::einsatz::repo::anlegen(
                    pool,
                    crate::einsatz::repo::NeuerEinsatzDaten {
                        bezeichnung,
                        stichwort: Some(stichwort),
                        einsatzart: None,
                        begonnen_at: None,
                        ort: Default::default(),
                        vorlage_id: None,
                    },
                    ersteller_id,
                )
                .await?
                .id
            }
        };
        if status == crate::einsatz::STATUS_ABGESCHLOSSEN {
            crate::einsatz::repo::abschliessen(pool, einsatz_id, ersteller_id).await?;
        }
    }
    Ok(())
}

/// Seed-ETB-Einträge: (einsatz_bezeichnung, typ, inhalt, erfasser_benutzername,
/// ereigniszeit). typ ∈ {meldung, anordnung, lage, ...}. Reihenfolge bestimmt
/// die lfd_nr innerhalb eines Einsatzes (ab dem ETB-Startwert, lückenlos).
const SEED_ETB: &[(&str, &str, &str, &str, &str)] = &[
    (
        "Übung Hochwasser",
        "lage",
        "Deich bei km 12 wird beobachtet, Pegel steigt langsam.",
        "leitung",
        "2026-05-25 08:00:00",
    ),
    (
        "Übung Hochwasser",
        "meldung",
        "Sandsackfüllstelle am Bauhof eingerichtet.",
        "mitglied",
        "2026-05-25 08:15:00",
    ),
    (
        "Übung Hochwasser",
        "anordnung",
        "Trupp 1 zur Deichsicherung an km 12 entsenden.",
        "leitung",
        "2026-05-25 08:20:00",
    ),
    (
        "Verkehrsunfall B27",
        "meldung",
        "PKW gegen Baum, eine Person eingeklemmt.",
        "leitung",
        "2026-05-25 09:30:00",
    ),
    (
        "Verkehrsunfall B27",
        "lage",
        "Rettungsdienst und Feuerwehr vor Ort, Bergung läuft.",
        "mitglied",
        "2026-05-25 09:35:00",
    ),
];

/// Seedet die `SEED_MITGLIEDSCHAFTEN`. Idempotent über den Primärschlüssel
/// `(einsatz_id, benutzer_id)` via `ON CONFLICT DO NOTHING`.
async fn mitgliedschaften_seeden(pool: &SqlitePool, org_id: i64) -> Result<(), AppError> {
    for &(einsatz_bez, benutzername, rolle) in SEED_MITGLIEDSCHAFTEN {
        let einsatz_id = seed_einsatz_id(pool, org_id, einsatz_bez).await?;
        let benutzer_id: Option<i64> =
            sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = ?")
                .bind(benutzername)
                .fetch_optional(pool)
                .await?;
        let (Some(einsatz_id), Some(benutzer_id)) = (einsatz_id, benutzer_id) else {
            continue;
        };
        sqlx::query(
            "INSERT INTO einsatz_mitgliedschaft (einsatz_id, benutzer_id, einsatz_rolle) \
             VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
        )
        .bind(einsatz_id)
        .bind(benutzer_id)
        .bind(rolle)
        .execute(pool)
        .await?;
    }
    Ok(())
}

/// Seedet die `SEED_ETB` über `etb::repo::anlegen` (LFH-736): `lfd_nr` ab dem ETB-Startwert
/// des Einsatzes (LFH-133) und Funktions-Snapshot des Verfassers (LFH-615). Idempotent pro
/// Einsatz: nur anlegen, wenn der Einsatz noch KEINE Einträge hat (so bleibt `lfd_nr`
/// lückenlos).
async fn etb_seeden(pool: &SqlitePool, org_id: i64) -> Result<(), AppError> {
    for &(einsatz_bez, _, _) in SEED_EINSAETZE {
        let Some(einsatz_id) = seed_einsatz_id(pool, org_id, einsatz_bez).await? else {
            continue;
        };

        let vorhandene: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ?")
                .bind(einsatz_id)
                .fetch_one(pool)
                .await?;
        if vorhandene > 0 {
            continue;
        }

        for &(bez, typ, inhalt, erfasser, ereigniszeit) in SEED_ETB {
            if bez != einsatz_bez {
                continue;
            }
            let erfasser_id = seed_benutzer_id(pool, erfasser).await?;
            crate::etb::repo::anlegen(
                pool,
                einsatz_id,
                erfasser_id,
                crate::etb::repo::EintragDaten {
                    typ,
                    inhalt,
                    // Hand-Einträge der Leitung: Vermerk mit eigenem Rufnamen in Von und An
                    // (LFH-894), damit sie nicht wie Systemeinträge aussehen.
                    von: Some("Einsatzleitung"),
                    an: Some("Einsatzleitung"),
                    meldeweg: None,
                    veranlassung: None,
                    ereigniszeit: Some(ereigniszeit),
                    erfasst_lokal_at: None,
                    berichtigt_eintrag_id: None,
                },
            )
            .await?;
        }
    }
    Ok(())
}
