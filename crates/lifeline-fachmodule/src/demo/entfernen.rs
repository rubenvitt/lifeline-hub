//! Der harte Löschweg der Demo-Daten (LFH-690).
//!
//! **Die sicherheitskritischste Stelle des Features.** Das ETB eines echten Einsatzes schützt in
//! der Datenbank nichts außer der WHERE-Bedingung, mit der hier gelöscht wird. Der Löschweg ist
//! deshalb strukturell an die Marke gebunden:
//!
//! - Die Einsatz-ID kommt **ausschließlich aus dem aktiven Kopf** der eigenen Organisation, nie
//!   aus der Anfrage, und die Org steht im WHERE von `demo_import` **und** von `einsatz`. Ein
//!   Kopf, der auf einen fremden Einsatz zeigt, löscht nichts.
//! - Stammdaten fallen nur mit einer Marke dieses Kopfes und in der eigenen Org. Ob eine Zeile
//!   noch verwiesen wird, entscheidet die Datenbank: je Zeile ein `SAVEPOINT`, und ein
//!   Fremdschlüsselfehler (787) heißt „behalten“. Das trägt nur, solange kein Fremdschlüssel auf
//!   `fahrzeug`/`personal`/`material`/`einheit_vorlage`/`schichtmodell`/`qualifikation`/
//!   `fahrzeug_status` kaskadiert (außer den Kindzeilen einer Vorlage und der Instanz-Kennung
//!   einer Qualifikation) oder aufgeschoben ist (Guard
//!   `kein_fk_kaskadiert_in_stammdaten` in `schema_tests.rs`) und die Verbindung Fremdschlüssel
//!   sofort prüft ([`crate::db::fk_pruefung_sicherstellen`]).
//!
//! Die Funktion committet nicht; der Aufrufer fährt sie in `write_retry!` (allein oder beim
//! Neu-Import vor `importieren_tx` in derselben Transaktion).

use sqlx::SqliteConnection;

use super::{DemoBericht, DemoBerichtZeile, DemoLage, DemoStammdatenArt, DemoVorgang};
use crate::error::AppError;

/// Wie eine Stammdatenart gelöscht wird. Alle Statements sind feste Literale je Tabelle, ohne
/// interpolierten Tabellennamen.
struct Loeschweg {
    art: DemoStammdatenArt,
    /// Liefert eine Zeile, wenn die markierte Zeile ohne Löschversuch stehen bleibt. Bindet
    /// `(id, org_id)`.
    behalten_wenn: Option<&'static str>,
    /// Läuft im selben Savepoint VOR dem Löschen der Zeile. Bindet `(id, org_id)`.
    vorlauf: Option<&'static str>,
    /// Löscht die Zeile, nur in der eigenen Org. Bindet `(id, org_id)`.
    loeschen: &'static str,
    /// Zeilen derselben Art verweisen aufeinander (Untereinheiten): eine noch verwiesene Zeile
    /// wird erneut versucht, solange eine Runde etwas gelöscht hat.
    mehrere_runden: bool,
}

/// Reihenfolge: Planungen zuerst (LLH-1585), dann Einheiten-Vorlagen (ihre Kindzeilen
/// kaskadieren; sonst hielte eine Demo-Vorlage die Demo-Fahrzeuge und -Personen fest, LLH-1042),
/// dann Personal (samt
/// Qualifikationen), Fahrzeug, Material, Schichtmodell und zuletzt die mitgebrachten
/// Katalogeinträge (LLH-2533), die die Zeilen davor nutzen. Die Reihenfolge der Berichtszeilen ist davon unabhängig
/// (s. [`bericht_zeilen`]).
const LOESCHWEGE: [Loeschweg; 10] = [
    // LLH-1585: Planungen zuerst, sie teilen Demo-Personal ein und zeigen auf Demo-Fahrzeuge
    // (ohne ON-DELETE-Aktion). Posten, Blöcke und Helfer kaskadieren mit der Planung.
    Loeschweg {
        art: DemoStammdatenArt::Planung,
        behalten_wenn: None,
        vorlauf: None,
        loeschen: "DELETE FROM planung WHERE id = ? AND org_id = ?",
        mehrere_runden: false,
    },
    Loeschweg {
        art: DemoStammdatenArt::EinheitVorlage,
        // Spec `demo-daten`, „Demo-Vorlagen vor den Fahrzeugen entfernen“: steht die Vorlage
        // unter einer nicht markierten, bleibt sie. Eine nicht markierte Untereinheit hält sie
        // über den Fremdschlüssel (`ueber_vorlage_id`, NO ACTION).
        behalten_wenn: Some(
            "SELECT 1 FROM einheit_vorlage v \
             JOIN einheit_vorlage o ON o.id = v.ueber_vorlage_id \
             WHERE v.id = ? AND v.org_id = ? \
               AND NOT EXISTS (SELECT 1 FROM demo_herkunft dh \
                               WHERE dh.tabelle = 'einheit_vorlage' AND dh.datensatz_id = o.id)",
        ),
        vorlauf: None,
        loeschen: "DELETE FROM einheit_vorlage WHERE id = ? AND org_id = ?",
        mehrere_runden: true,
    },
    Loeschweg {
        art: DemoStammdatenArt::Personal,
        behalten_wenn: None,
        // Die Qualifikationen fallen mit der Person, im selben Savepoint: scheitert die Person an
        // einer
        // Disposition, bringt `ROLLBACK TO` sie zurück. Die Org-Bedingung sitzt in der
        // Unterabfrage.
        vorlauf: Some(
            "DELETE FROM personal_qualifikation \
             WHERE personal_id = (SELECT id FROM personal WHERE id = ? AND org_id = ?)",
        ),
        loeschen: "DELETE FROM personal WHERE id = ? AND org_id = ?",
        mehrere_runden: false,
    },
    Loeschweg {
        art: DemoStammdatenArt::Fahrzeug,
        behalten_wenn: None,
        vorlauf: None,
        loeschen: "DELETE FROM fahrzeug WHERE id = ? AND org_id = ?",
        mehrere_runden: false,
    },
    Loeschweg {
        art: DemoStammdatenArt::Material,
        behalten_wenn: None,
        vorlauf: None,
        loeschen: "DELETE FROM material WHERE id = ? AND org_id = ?",
        mehrere_runden: false,
    },
    // LLH-1122: Einsätze halten eine Kopie, der Demo-Einsatz behält seine, bis er selbst fällt.
    // LLH-1313: Eine Einsatz-Vorlage, die das Modell vorgibt, hält es über den Fremdschlüssel
    // (ohne ON-DELETE-Aktion) fest; dann bleibt es stehen, statt die Vorlage still zu leeren.
    Loeschweg {
        art: DemoStammdatenArt::Schichtmodell,
        behalten_wenn: None,
        vorlauf: None,
        loeschen: "DELETE FROM schichtmodell WHERE id = ? AND org_id = ?",
        mehrere_runden: false,
    },
    // LLH-2533 (ADR-0174): mitgebrachte Qualifikationen nach Personal und Vorlagen, die sie
    // nutzen. Personen halten sie über `personal_qualifikation`, eine andere Qualifikation über
    // `schliesst_ein_id` (Fremdschlüssel, 787 = behalten). Ein Qualifikationssoll steht als JSON
    // ohne Fremdschlüssel; deshalb hält jedes Soll, das sie nennt, sie ausdrücklich fest.
    // Mehrere Runden: die Sparten fallen vor „Rettungshundeführer“, das sie einschließen.
    Loeschweg {
        art: DemoStammdatenArt::Qualifikation,
        behalten_wenn: Some(QUALIFIKATION_IM_SOLL),
        vorlauf: None,
        loeschen: "DELETE FROM qualifikation WHERE id = ? AND org_id = ?",
        mehrere_runden: true,
    },
    // LLH-2533 (ADR-0174): mitgebrachte Einheitenstatus. Der Demo-Einsatz ist schon gefallen;
    // ein echter Einsatz hält den Status über `status_id`/`status_vorher_id` fest.
    Loeschweg {
        art: DemoStammdatenArt::Einheitenstatus,
        behalten_wenn: None,
        vorlauf: None,
        loeschen: "DELETE FROM fahrzeug_status WHERE id = ? AND org_id = ?",
        mehrere_runden: false,
    },
    // LLH-2579: ein mitgebrachter Zeichenbegriff. Gesetzte Zeichen speichern ihr Zeichen selbst,
    // nichts hält den Begriff fest.
    Loeschweg {
        art: DemoStammdatenArt::ZeichenBegriff,
        behalten_wenn: None,
        vorlauf: None,
        loeschen: "DELETE FROM zeichen_begriff WHERE id = ? AND org_id = ?",
        mehrere_runden: false,
    },
    // LLH-2716: Beispiel-Drehbuch. Eine Übung trägt ihre eigene Abschrift, nichts hält das
    // Drehbuch fest.
    Loeschweg {
        art: DemoStammdatenArt::UebungDrehbuch,
        behalten_wenn: None,
        vorlauf: None,
        loeschen: "DELETE FROM uebung_drehbuch WHERE id = ? AND org_id = ?",
        mehrere_runden: false,
    },
];

/// Liefert eine Zeile, wenn ein Qualifikationssoll die Qualifikation `?1` (der Org `?2`) nennt:
/// an Einheitstyp, Einheiten-Vorlage, Einheit, UHS, Schichtplan-Block oder Planung. Die
/// Speicherform ist `[{"q": id, "n": anzahl}]` (`personal::quali_soll`).
const QUALIFIKATION_IM_SOLL: &str = "\
    SELECT 1 FROM qualifikation q WHERE q.id = ?1 AND q.org_id = ?2 AND ( \
       EXISTS (SELECT 1 FROM einheit_typ t, json_each(t.quali_soll) j \
               WHERE t.quali_soll IS NOT NULL AND j.value ->> 'q' = q.id) \
    OR EXISTS (SELECT 1 FROM einheit_vorlage t, json_each(t.quali_soll) j \
               WHERE t.quali_soll IS NOT NULL AND j.value ->> 'q' = q.id) \
    OR EXISTS (SELECT 1 FROM einsatz_einheit t, json_each(t.quali_soll) j \
               WHERE t.quali_soll IS NOT NULL AND j.value ->> 'q' = q.id) \
    OR EXISTS (SELECT 1 FROM uhs t, json_each(t.quali_soll) j \
               WHERE t.quali_soll IS NOT NULL AND j.value ->> 'q' = q.id) \
    OR EXISTS (SELECT 1 FROM einsatz_planschicht t, json_each(t.quali_soll) j \
               WHERE t.quali_soll IS NOT NULL AND j.value ->> 'q' = q.id) \
    OR EXISTS (SELECT 1 FROM planung_posten t, json_each(t.quali_soll) j \
               WHERE t.quali_soll IS NOT NULL AND j.value ->> 'q' = q.id) \
    OR EXISTS (SELECT 1 FROM planung_schicht t, json_each(t.quali_soll) j \
               WHERE t.quali_soll IS NOT NULL AND j.value ->> 'q' = q.id))";

/// Ausgang des Löschversuchs einer markierten Zeile.
enum Ausgang {
    Entfernt,
    /// Noch verwiesen; die Zeile bleibt.
    Behalten,
    /// Keine Zeile dieser ID in der eigenen Org. Zählt weder als entfernt noch als behalten.
    NichtVorhanden,
}

/// Entfernt die Demo-Lage `lage` der Organisation und liefert den Bericht.
///
/// 1. Aktiven Kopf der Org und Lage laden, sonst `Conflict` (409). Die andere Lage bleibt
///    unberührt (LLH-1576): ihr Kopf, ihr Einsatz und ihre Marken hängen an einem anderen Kopf.
/// 2. Den Einsatz des Kopfes löschen; die Kaskade räumt alles darunter, auch einen
///    soft-gelöschten oder geschwärzten Demo-Einsatz.
/// 3. Je markierter Stammdatenzeile `SAVEPOINT` → `DELETE` → `RELEASE`; bei einem
///    Fremdschlüsselfehler `ROLLBACK TO` und „behalten“. Jede Marke fällt.
/// 4. Kopf schließen (`entfernt_at`, Bericht). Er bleibt als Historie und ID-Sperre.
///
/// Kein `admin_id`: weder Kopf noch Bericht kennen einen Akteur; die Org reicht für jede
/// Bedingung.
pub async fn entfernen_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    lage: DemoLage,
) -> Result<DemoBericht, AppError> {
    Ok(entfernen_mit_konten_tx(conn, org_id, lage).await?.bericht)
}

/// Ein deaktiviertes Übungskonto; die Route meldet Sitzungsende und Spur nach dem Commit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeaktiviertesKonto {
    pub benutzer_id: i64,
    pub benutzername: String,
    pub sitzungen: Vec<String>,
    pub widerrufene_schluessel: Vec<String>,
}

/// Ergebnis von [`entfernen_mit_konten_tx`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EntfernenErgebnis {
    pub bericht: DemoBericht,
    /// Übungskonten, die dabei deaktiviert wurden (LLH-2316); leer ohne Übungskonten.
    pub deaktiviert: Vec<DeaktiviertesKonto>,
}

/// Wie [`entfernen_tx`], mit den deaktivierten Übungskonten (LLH-2316, ADR-0164): ein Konto
/// wird nie gelöscht, es wird deaktiviert (Sitzungen enden) und behält seine Marke, damit ein
/// späterer Import mit Häkchen es wieder nimmt.
pub async fn entfernen_mit_konten_tx(
    conn: &mut SqliteConnection,
    org_id: i64,
    lage: DemoLage,
) -> Result<EntfernenErgebnis, AppError> {
    let (kopf_id, einsatz_id): (i64, i64) = sqlx::query_as(
        "SELECT id, einsatz_id FROM demo_import \
         WHERE org_id = ? AND szenario = ? AND entfernt_at IS NULL",
    )
    .bind(org_id)
    .bind(lage.as_str())
    .fetch_optional(&mut *conn)
    .await?
    .ok_or_else(|| {
        AppError::Conflict("Diese Demo-Lage ist für die Organisation nicht importiert.".into())
    })?;

    // Der Savepoint erkennt „noch verwiesen“ nur, wenn die Verbindung Fremdschlüssel sofort
    // prüft; ohne Prüfung zeigten Dispositionen echter Einsätze ins Leere.
    crate::db::fk_pruefung_sicherstellen(conn, "Demo-Daten entfernen").await?;

    // Die ID kommt aus dem Kopf, und die Org steht in BEIDEN WHERE. Ohne die zweite Bedingung
    // löschte ein Kopf mit fremder `einsatz_id` einen echten Einsatz einer anderen Org samt ETB.
    let geloescht = sqlx::query(
        "DELETE FROM einsatz \
         WHERE id = (SELECT einsatz_id FROM demo_import \
                     WHERE id = ? AND org_id = ? AND entfernt_at IS NULL) \
           AND org_id = ?",
    )
    .bind(kopf_id)
    .bind(org_id)
    .bind(org_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if geloescht == 0 {
        // Kein Einsatz der eigenen Org unter dieser ID. Der Kopf wird trotzdem geschlossen, sonst
        // sperrte er den nächsten Import für immer.
        tracing::warn!(
            org_id,
            kopf_id,
            einsatz_id,
            "Demo-Daten entfernen: kein Einsatz der eigenen Org unter der ID des Kopfes"
        );
    }

    let mut zaehler: Vec<(DemoStammdatenArt, i64, i64)> = Vec::new();
    let deaktiviert = konten_deaktivieren(conn, kopf_id, org_id).await?;
    zaehler.push((DemoStammdatenArt::Konto, deaktiviert.len() as i64, 0));
    for weg in &LOESCHWEGE {
        let ids: Vec<i64> = sqlx::query_scalar(
            "SELECT datensatz_id FROM demo_herkunft \
             WHERE import_id = ? AND tabelle = ? ORDER BY datensatz_id",
        )
        .bind(kopf_id)
        .bind(weg.art.as_str())
        .fetch_all(&mut *conn)
        .await?;

        let (mut entfernt, mut behalten) = (0, 0);
        let mut offen = ids;
        // Entschiedene Zeilen verlieren ihre Marke erst, wenn alle Runden der Art gelaufen sind:
        // `behalten_wenn` liest die Marken der übrigen Vorlagen.
        let mut entschieden: Vec<i64> = Vec::new();
        loop {
            let mut noch_verwiesen = Vec::new();
            let mut fortschritt = false;
            for id in offen {
                match zeile_loeschen(conn, weg, id, org_id).await? {
                    Ausgang::Entfernt => {
                        entfernt += 1;
                        fortschritt = true;
                        entschieden.push(id);
                    }
                    Ausgang::Behalten => noch_verwiesen.push(id),
                    Ausgang::NichtVorhanden => {
                        tracing::warn!(
                            org_id,
                            kopf_id,
                            tabelle = weg.art.as_str(),
                            datensatz_id = id,
                            "Demo-Daten entfernen: Marke ohne Zeile der eigenen Org"
                        );
                        entschieden.push(id);
                    }
                }
            }
            if !(weg.mehrere_runden && fortschritt && !noch_verwiesen.is_empty()) {
                behalten += noch_verwiesen.len() as i64;
                entschieden.extend(noch_verwiesen);
                break;
            }
            offen = noch_verwiesen;
        }
        for id in entschieden {
            // Die Marke fällt in jedem Ausgang: eine behaltene Zeile ist ab jetzt Bestand.
            sqlx::query(
                "DELETE FROM demo_herkunft \
                 WHERE import_id = ? AND tabelle = ? AND datensatz_id = ?",
            )
            .bind(kopf_id)
            .bind(weg.art.as_str())
            .bind(id)
            .execute(&mut *conn)
            .await?;
        }
        zaehler.push((weg.art, entfernt, behalten));
    }

    let zeitpunkt: String = sqlx::query_scalar("SELECT datetime('now')")
        .fetch_one(&mut *conn)
        .await?;
    let bericht = DemoBericht {
        vorgang: DemoVorgang::Entfernt,
        zeitpunkt,
        je_art: bericht_zeilen(&zaehler),
    };
    let json = serde_json::to_string(&bericht)
        .map_err(|e| AppError::Internal(format!("Demo-Bericht serialisieren: {e}")))?;

    let geschlossen = sqlx::query(
        "UPDATE demo_import SET entfernt_at = ?, bericht = ? \
         WHERE id = ? AND org_id = ? AND entfernt_at IS NULL",
    )
    .bind(&bericht.zeitpunkt)
    .bind(&json)
    .bind(kopf_id)
    .bind(org_id)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if geschlossen != 1 {
        // Unter BEGIN IMMEDIATE kann der Kopf zwischen Laden und Schließen nicht fallen.
        return Err(AppError::Internal(format!(
            "Demo-Kopf {kopf_id} ließ sich nicht schließen ({geschlossen} Zeilen)"
        )));
    }
    Ok(EntfernenErgebnis {
        bericht,
        deaktiviert,
    })
}

/// Deaktiviert die aktiven Übungskonten des Kopfes; die Marken bleiben stehen. Im Bericht
/// zählt die Zeile `konto` sie als `entfernt` (= deaktiviert).
async fn konten_deaktivieren(
    conn: &mut SqliteConnection,
    kopf_id: i64,
    org_id: i64,
) -> Result<Vec<DeaktiviertesKonto>, AppError> {
    // Org im WHERE: eine Marke, die auf ein Konto einer anderen Org zeigt, fasst der Kopf nie an.
    let konten: Vec<(i64, String)> = sqlx::query_as(
        "SELECT b.id, b.benutzername FROM demo_herkunft h \
         JOIN benutzer b ON b.id = h.datensatz_id \
         WHERE h.import_id = ? AND h.tabelle = 'konto' AND b.org_id = ? AND b.aktiv = 1 \
         ORDER BY b.id",
    )
    .bind(kopf_id)
    .bind(org_id)
    .fetch_all(&mut *conn)
    .await?;
    let jetzt = crate::zeit::jetzt();
    let mut deaktiviert = Vec::with_capacity(konten.len());
    for (benutzer_id, benutzername) in konten {
        let crate::auth::konto::KontoDeaktiviert {
            sitzungen,
            widerrufene_schluessel,
        } = crate::auth::konto::deaktivieren_tx(conn, benutzer_id, &jetzt).await?;
        deaktiviert.push(DeaktiviertesKonto {
            benutzer_id,
            benutzername,
            sitzungen,
            widerrufene_schluessel,
        });
    }
    Ok(deaktiviert)
}

/// Versucht eine markierte Zeile in einem eigenen Savepoint zu löschen.
async fn zeile_loeschen(
    conn: &mut SqliteConnection,
    weg: &Loeschweg,
    id: i64,
    org_id: i64,
) -> Result<Ausgang, AppError> {
    if let Some(sperre) = weg.behalten_wenn {
        let gesperrt: Option<i64> = sqlx::query_scalar(sperre)
            .bind(id)
            .bind(org_id)
            .fetch_optional(&mut *conn)
            .await?;
        if gesperrt.is_some() {
            return Ok(Ausgang::Behalten);
        }
    }

    sqlx::query("SAVEPOINT demo_zeile")
        .execute(&mut *conn)
        .await?;

    let versuch: Result<u64, sqlx::Error> = async {
        if let Some(vorlauf) = weg.vorlauf {
            sqlx::query(vorlauf)
                .bind(id)
                .bind(org_id)
                .execute(&mut *conn)
                .await?;
        }
        Ok(sqlx::query(weg.loeschen)
            .bind(id)
            .bind(org_id)
            .execute(&mut *conn)
            .await?
            .rows_affected())
    }
    .await;

    match versuch {
        Ok(zeilen) => {
            sqlx::query("RELEASE demo_zeile")
                .execute(&mut *conn)
                .await?;
            Ok(if zeilen == 0 {
                Ausgang::NichtVorhanden
            } else {
                Ausgang::Entfernt
            })
        }
        // Eine Zeile vom Hub (LLH-1493) ist hier nur lesbar; sie bleibt wie eine verwiesene.
        Err(e) if ist_fk_verletzung(&e) || ist_vom_hub(&e) => {
            // Noch verwiesen: alles aus diesem Savepoint zurück, auch die Qualifikationen.
            sqlx::query("ROLLBACK TO demo_zeile")
                .execute(&mut *conn)
                .await?;
            sqlx::query("RELEASE demo_zeile")
                .execute(&mut *conn)
                .await?;
            Ok(Ausgang::Behalten)
        }
        // Jeder andere Fehler bricht den ganzen Vorgang ab; der Aufrufer rollt zurück.
        Err(e) => Err(e.into()),
    }
}

/// `true` bei einer Fremdschlüsselverletzung: sqlx 0.9 bildet den erweiterten Code
/// `SQLITE_CONSTRAINT_FOREIGNKEY` (787) auf `ErrorKind::ForeignKeyViolation` ab.
fn ist_vom_hub(fehler: &sqlx::Error) -> bool {
    matches!(fehler, sqlx::Error::Database(db)
        if db.message().contains(crate::instanz::stammdaten::SCHUTZ_NACHRICHT))
}

pub(crate) fn ist_fk_verletzung(fehler: &sqlx::Error) -> bool {
    matches!(fehler, sqlx::Error::Database(db) if db.is_foreign_key_violation())
}

/// Je Art eine Zeile, immer alle, in Enum-Reihenfolge, auch mit Nullen. `angelegt` und
/// `mitbenutzt` gehören zum Import-Bericht und stehen hier auf 0.
fn bericht_zeilen(zaehler: &[(DemoStammdatenArt, i64, i64)]) -> Vec<DemoBerichtZeile> {
    DemoStammdatenArt::ALLE
        .iter()
        .copied()
        .map(|art| {
            let (entfernt, behalten) = zaehler
                .iter()
                .find(|(a, _, _)| *a == art)
                .map(|(_, e, b)| (*e, *b))
                .unwrap_or((0, 0));
            DemoBerichtZeile {
                art,
                angelegt: 0,
                mitbenutzt: 0,
                entfernt,
                behalten,
            }
        })
        .collect()
}
