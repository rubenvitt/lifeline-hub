//! Persistenz der Kräfte-Zeitachse (LFH-552).
//!
//! **Append-only:** außer der Streichung (die drei `gestrichen_*`-Spalten plus `streichgrund`,
//! einmalig per `WHERE gestrichen_at IS NULL`) schreibt dieses Repo kein UPDATE und kein
//! DELETE. Der Guard `repo_ist_append_only` liest diese Datei.
//!
//! **Alles läuft auf einer offenen Transaktion** (`…_tx`): Statuswechsel, Nachtrag, Vollzug der
//! Ablösung und Streichung schreiben die Zeitachse im selben Commit wie ihr Anlass. Ein
//! Ereignis an einer Einheit schreibt den Fan-out auf ihre Personen immer mit
//! ([`schreibe_tx`]), dazu die Kopplung an die Ablösung (LLH-1128, `abloesung::kopplung`):
//! Eintreffen beginnt, Entlassung beendet die Schicht, ihre Streichung öffnet sie wieder.

use crate::zeitdarstellung::Zeitstil;
use sqlx::{SqliteConnection, SqlitePool};

use super::perioden::{self, Ereignis, Verstoss};
use super::{
    EinheitPerioden, PersonPerioden, ZeitachseAnzeige, ZeitachseArt, ZeitachseEreignis,
    ZeitachseMarke, ZeitachseQuelle,
};
use crate::error::AppError;

/// Die Kraft, der ein Ereignis gehört.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kraft {
    /// `einsatz_einheit.id`
    Einheit(i64),
    /// `einsatz_personal.id`
    Person(i64),
}

impl Kraft {
    fn spalte(self) -> &'static str {
        match self {
            Kraft::Einheit(_) => "einheit_id",
            Kraft::Person(_) => "personal_id",
        }
    }

    fn id(self) -> i64 {
        match self {
            Kraft::Einheit(id) | Kraft::Person(id) => id,
        }
    }
}

/// Ergebnis eines Schreibversuchs. `Ausgelassen` trägt den Verstoß: der Statuswechsel
/// verschluckt ihn, der Nachtrag macht daraus eine 422.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Schreibergebnis {
    Geschrieben(i64),
    Ausgelassen(Verstoss),
}

/// Was ein Schreibvorgang außer der Kraft selbst noch berührt hat — für die Live-Events.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Beruehrt {
    pub personen: Vec<i64>,
    /// ETB-Einträge der Kopplung an die Ablösung (Schicht begonnen, beendet oder wieder
    /// laufend). Nicht leer → nach dem Commit Kurzruf und `LiveEvent::Abloesung`
    /// (`routes::abloesung::publish_kopplung`).
    pub abloesung: Vec<i64>,
    /// Anlässe der Hinweise zur ablösenden Einheit (LLH-1131, `abloesung::hinweis`); gemeldet
    /// nach dem Commit über `routes::abloesung::publish_kopplung`.
    pub hinweise: Vec<crate::benachrichtigung::Anlass>,
}

// ── Lesen innerhalb der Transaktion ─────────────────────────────────────────────────────────

/// Nicht gestrichene Ereignisse einer Kraft.
async fn bestand_tx(conn: &mut SqliteConnection, kraft: Kraft) -> Result<Vec<Ereignis>, AppError> {
    let zeilen: Vec<(i64, String, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT id, art, zeitpunkt_at FROM einsatz_kraft_zeitachse \
         WHERE {} = ? AND gestrichen_at IS NULL",
        kraft.spalte()
    )))
    .bind(kraft.id())
    .fetch_all(&mut *conn)
    .await?;
    Ok(zeilen
        .into_iter()
        .filter_map(|(id, art, zeitpunkt_at)| {
            ZeitachseArt::parse(&art).map(|art| Ereignis {
                id,
                art,
                zeitpunkt_at,
            })
        })
        .collect())
}

/// `NotFound`, wenn die Kraft nicht zum Einsatz gehört. Liefert ihren Namen für ETB-Texte.
pub async fn kraft_name_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    kraft: Kraft,
) -> Result<String, AppError> {
    let name: Option<String> = match kraft {
        Kraft::Einheit(id) => {
            sqlx::query_scalar("SELECT name FROM einsatz_einheit WHERE id = ? AND einsatz_id = ?")
                .bind(id)
                .bind(einsatz_id)
                .fetch_optional(&mut *conn)
                .await?
        }
        Kraft::Person(id) => {
            sqlx::query_scalar(
                "SELECT COALESCE(p.name, ep.snap_name) FROM einsatz_personal ep \
                 LEFT JOIN personal p ON p.id = ep.personal_id \
                 WHERE ep.id = ? AND ep.einsatz_id = ?",
            )
            .bind(id)
            .bind(einsatz_id)
            .fetch_optional(&mut *conn)
            .await?
        }
    };
    name.ok_or(AppError::NotFound)
}

// ── Schreiben ───────────────────────────────────────────────────────────────────────────────

/// Eingabe eines Ereignisses.
#[derive(Debug, Clone, Copy)]
pub struct Neu<'a> {
    pub art: ZeitachseArt,
    pub zeitpunkt_at: &'a str,
    pub quelle: ZeitachseQuelle,
    pub notiz: Option<&'a str>,
}

/// Schreibt ein Ereignis, wenn es die Perioden-Regeln der Kraft wahrt. An einer Einheit folgt
/// in derselben Transaktion der Fan-out auf die Personen, die ihr JETZT zugeordnet sind (Quelle
/// `einheit`, `ursprung_id`); für eine Person, deren Regeln es verletzen würde, wird es
/// ausgelassen. Die Kraft muss zum Einsatz gehören (sonst `NotFound`).
pub async fn schreibe_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    kraft: Kraft,
    neu: Neu<'_>,
) -> Result<(Schreibergebnis, Beruehrt), AppError> {
    kraft_name_tx(conn, einsatz_id, kraft).await?;
    let ergebnis = schreibe_einzeln_tx(conn, einsatz_id, benutzer_id, kraft, neu, None).await?;
    let mut beruehrt = Beruehrt::default();
    if let (Kraft::Einheit(einheit_id), Schreibergebnis::Geschrieben(ursprung)) = (kraft, &ergebnis)
    {
        let personen: Vec<i64> = sqlx::query_scalar(
            "SELECT id FROM einsatz_personal \
             WHERE einsatz_id = ? AND einheit_id = ? AND beendet_at IS NULL ORDER BY id",
        )
        .bind(einsatz_id)
        .bind(einheit_id)
        .fetch_all(&mut *conn)
        .await?;
        for person in personen {
            let kopie = Neu {
                quelle: ZeitachseQuelle::Einheit,
                notiz: None,
                ..neu
            };
            let r = schreibe_einzeln_tx(
                conn,
                einsatz_id,
                benutzer_id,
                Kraft::Person(person),
                kopie,
                Some(*ursprung),
            )
            .await?;
            if matches!(r, Schreibergebnis::Geschrieben(_)) {
                beruehrt.personen.push(person);
            }
        }
        let wirkung = crate::abloesung::kopplung::nach_ereignis_tx(
            conn,
            einsatz_id,
            benutzer_id,
            einheit_id,
            *ursprung,
            neu.art,
            neu.quelle,
            neu.zeitpunkt_at,
        )
        .await?;
        beruehrt.abloesung = wirkung.etb;
        beruehrt.hinweise = wirkung.anlaesse;
    }
    Ok((ergebnis, beruehrt))
}

async fn schreibe_einzeln_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    kraft: Kraft,
    neu: Neu<'_>,
    ursprung_id: Option<i64>,
) -> Result<Schreibergebnis, AppError> {
    let bestand = bestand_tx(conn, kraft).await?;
    if let Err(v) = perioden::pruefe_einfuegen(&bestand, neu.art, neu.zeitpunkt_at) {
        return Ok(Schreibergebnis::Ausgelassen(v));
    }
    insert_tx(conn, einsatz_id, benutzer_id, kraft, neu, ursprung_id)
        .await
        .map(Schreibergebnis::Geschrieben)
}

/// Der eine INSERT der Zeitachse (Guard `repo_ist_append_only`). Ohne Prüfung: der Aufrufer hat
/// die Perioden-Regeln schon geprüft, einzeln ([`schreibe_einzeln_tx`]) oder am Ergebnis
/// ([`trage_periode_nach_tx`]).
async fn insert_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    kraft: Kraft,
    neu: Neu<'_>,
    ursprung_id: Option<i64>,
) -> Result<i64, AppError> {
    let (einheit_id, personal_id) = match kraft {
        Kraft::Einheit(id) => (Some(id), None),
        Kraft::Person(id) => (None, Some(id)),
    };
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO einsatz_kraft_zeitachse \
            (einsatz_id, einheit_id, personal_id, art, zeitpunkt_at, quelle, ursprung_id, notiz, \
             erfasst_von) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(einsatz_id)
    .bind(einheit_id)
    .bind(personal_id)
    .bind(neu.art.as_str())
    .bind(neu.zeitpunkt_at)
    .bind(neu.quelle.as_str())
    .bind(ursprung_id)
    .bind(neu.notiz)
    .bind(benutzer_id)
    .fetch_one(&mut *conn)
    .await?;
    Ok(id)
}

/// Ein gestrichenes Ereignis samt Fan-out-Kette.
#[derive(Debug, Clone)]
pub struct Gestrichen {
    pub art: ZeitachseArt,
    pub zeitpunkt_at: String,
    pub beruehrt: Beruehrt,
}

/// Ein Ereignis, das sich streichen oder berichtigen lässt (geprüft von [`lade_streichbar_tx`]).
struct Streichbar {
    art: ZeitachseArt,
    zeitpunkt_at: String,
    notiz: Option<String>,
}

/// Zeile für [`lade_streichbar_tx`]: art, zeitpunkt_at, gestrichen_at, quelle, notiz.
type StreichbarZeile = (String, String, Option<String>, String, Option<String>);

/// Lädt das Ereignis `id` der Kraft für eine Streichung oder Berichtigung (Spec „Streichung“):
/// fremdes Ereignis → 404; schon gestrichen → 422; Art `abloesung` (auch die Fan-out-Kopie an
/// einer Person) oder Quelle `abloesung` (Besatzungswechsel, LLH-1150) ohne `durch_ruecknahme` →
/// 422.
async fn lade_streichbar_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    kraft: Kraft,
    id: i64,
    durch_ruecknahme: bool,
) -> Result<Streichbar, AppError> {
    let zeile: Option<StreichbarZeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT art, zeitpunkt_at, gestrichen_at, quelle, notiz FROM einsatz_kraft_zeitachse \
             WHERE id = ? AND einsatz_id = ? AND {} = ?",
        kraft.spalte()
    )))
    .bind(id)
    .bind(einsatz_id)
    .bind(kraft.id())
    .fetch_optional(&mut *conn)
    .await?;
    let (art, zeitpunkt_at, gestrichen_at, quelle, notiz) = zeile.ok_or(AppError::NotFound)?;
    let art = ZeitachseArt::parse(&art)
        .ok_or_else(|| AppError::Internal(format!("Unbekannte Zeitachsen-Art '{art}'")))?;
    if gestrichen_at.is_some() {
        return Err(AppError::UnprocessableEntity(
            "Das Ereignis ist bereits gestrichen".into(),
        ));
    }
    // Nach der ART, nicht nur der Quelle: die Fan-out-Kopie an einer Person trägt
    // `quelle = einheit` und dürfte sonst die Periode der Person öffnen, während die Einheit
    // abgelöst bleibt. Dazu nach der QUELLE: das Eintreffen der neuen Besatzung aus einem
    // Besatzungswechsel (LLH-1150) streicht ebenfalls nur dessen Rücknahme.
    let aus_vollzug =
        art == ZeitachseArt::Abloesung || quelle == ZeitachseQuelle::Abloesung.as_str();
    if aus_vollzug && !durch_ruecknahme {
        return Err(AppError::UnprocessableEntity(
            "Ein Ereignis aus dem Vollzug einer Ablösung lässt sich nur über die Rücknahme des Vollzugs streichen"
                .into(),
        ));
    }
    Ok(Streichbar {
        art,
        zeitpunkt_at,
        notiz,
    })
}

/// Die nicht gestrichenen Fan-out-Kopien des Ereignisses `id` an Personen, die noch im Einsatz
/// sind: `(kopie, person)`. Die Kopie an einer inzwischen beendeten Person bleibt bei Streichung
/// und Berichtigung stehen (LLH-1459): die Zeitachse der Entlassenen ist ihr eigener Nachweis,
/// und ohne die Kopie stünde sie entlassen mit offener Periode da. Berichtigt wird sie an der
/// Person selbst.
async fn kopien_tx(conn: &mut SqliteConnection, id: i64) -> Result<Vec<(i64, i64)>, AppError> {
    Ok(sqlx::query_as(
        "SELECT z.id, z.personal_id FROM einsatz_kraft_zeitachse z \
         JOIN einsatz_personal ep ON ep.id = z.personal_id AND ep.beendet_at IS NULL \
         WHERE z.ursprung_id = ? AND z.gestrichen_at IS NULL \
         ORDER BY z.id",
    )
    .bind(id)
    .fetch_all(&mut *conn)
    .await?)
}

/// Der eine Schreibweg der Streichung (Guard `repo_ist_append_only`).
async fn markiere_gestrichen_tx(
    conn: &mut SqliteConnection,
    benutzer_id: i64,
    grund: &str,
    ids: &[i64],
) -> Result<(), AppError> {
    for i in ids {
        sqlx::query(
            "UPDATE einsatz_kraft_zeitachse \
             SET gestrichen_at = datetime('now'), gestrichen_von = ?, streichgrund = ? \
             WHERE id = ? AND gestrichen_at IS NULL",
        )
        .bind(benutzer_id)
        .bind(grund)
        .bind(i)
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

/// 422 für eine Person der Fan-out-Kette, deren Folge bräche.
async fn person_verstoss_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    person: i64,
    v: Verstoss,
) -> Result<AppError, AppError> {
    let name = kraft_name_tx(conn, einsatz_id, Kraft::Person(person)).await?;
    let stil = crate::zeitdarstellung::zeitstil_laden(&mut *conn, einsatz_id).await?;
    Ok(AppError::UnprocessableEntity(format!(
        "Die Zeitachse von «{name}» verlöre ihre Ordnung: {}",
        v.text(&stil)
    )))
}

/// 422 aus einem Verstoß der Kraft selbst; der Zeitpunkt im Zeitstil des Einsatzes (LLH-1541).
/// Der Stil wird erst im Fehlerfall geladen, der Schreibweg bleibt ohne Zusatzabfrage.
async fn verstoss_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    v: &Verstoss,
) -> Result<AppError, AppError> {
    let stil = crate::zeitdarstellung::zeitstil_laden(&mut *conn, einsatz_id).await?;
    Ok(AppError::UnprocessableEntity(v.text(&stil)))
}

/// Streicht ein Ereignis der Kraft samt allen noch nicht gestrichenen Fan-out-Kopien an Personen,
/// die noch im Einsatz sind ([`kopien_tx`]). Prüfung
/// (Spec „Streichung"): wie [`lade_streichbar_tx`]; ein Rest, der die Perioden-Regeln der Kraft
/// oder einer betroffenen Person verletzt → 422 (mit Namen der Person).
pub async fn streiche_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    kraft: Kraft,
    id: i64,
    grund: &str,
    durch_ruecknahme: bool,
) -> Result<Gestrichen, AppError> {
    let Streichbar {
        art, zeitpunkt_at, ..
    } = lade_streichbar_tx(conn, einsatz_id, kraft, id, durch_ruecknahme).await?;

    let bestand = bestand_tx(conn, kraft).await?;
    if let Err(v) = perioden::pruefe_streichen(&bestand, &[id]) {
        return Err(verstoss_tx(conn, einsatz_id, &v).await?);
    }

    // Fan-out-Kopien: je Person einzeln prüfen, bevor irgendetwas geschrieben wird.
    let kopien = kopien_tx(conn, id).await?;
    for (kopie, person) in &kopien {
        let bestand = bestand_tx(conn, Kraft::Person(*person)).await?;
        if let Err(v) = perioden::pruefe_streichen(&bestand, &[*kopie]) {
            return Err(person_verstoss_tx(conn, einsatz_id, *person, v).await?);
        }
    }

    // Vor dem Schreiben: war es der Beginn der offenen Periode einer geplanten ablösenden
    // Einheit, meldet die Kopplung die Streichung (LLH-1425).
    let hinweis = match kraft {
        Kraft::Einheit(einheit_id) => {
            crate::abloesung::kopplung::vor_streichung_tx(conn, einheit_id, art, &zeitpunkt_at)
                .await
        }
        Kraft::Person(_) => None,
    };

    let mut ids = vec![id];
    ids.extend(kopien.iter().map(|(k, _)| *k));
    markiere_gestrichen_tx(conn, benutzer_id, grund, &ids).await?;
    let abloesung = match kraft {
        Kraft::Einheit(einheit_id) => {
            crate::abloesung::kopplung::nach_streichung_tx(
                conn,
                einsatz_id,
                benutzer_id,
                einheit_id,
                id,
                art,
                &zeitpunkt_at,
                hinweis,
                None,
            )
            .await?
        }
        Kraft::Person(_) => crate::abloesung::hinweis::Wirkung::default(),
    };
    Ok(Gestrichen {
        art,
        zeitpunkt_at,
        beruehrt: Beruehrt {
            personen: kopien.into_iter().map(|(_, p)| p).collect(),
            abloesung: abloesung.etb,
            hinweise: abloesung.anlaesse,
        },
    })
}

/// Eine Berichtigung des Zeitpunkts (LLH-1455).
#[derive(Debug, Clone)]
pub struct Berichtigt {
    pub art: ZeitachseArt,
    /// Zeitpunkt des alten, jetzt gestrichenen Ereignisses.
    pub alt_at: String,
    /// Das neue Ereignis an der Kraft.
    pub id: i64,
    pub beruehrt: Beruehrt,
}

/// Berichtigt den Zeitpunkt des Ereignisses `id` in einem Schritt (LLH-1455, Spec
/// `kraefte-zeitachse` „Zeitpunkt berichtigen“, design.md D2–D5 der Change
/// `t60jbya1-zeitpunkt-berichtigen`): streicht es mit `grund` und schreibt eines derselben Art
/// zum Zeitpunkt `zeitpunkt_at` (Quelle `nachtrag`, Notiz des alten).
///
/// - Prüfung wie [`lade_streichbar_tx`] (404/422), dazu 422 bei unverändertem Zeitpunkt.
/// - Die Perioden-Regeln gelten nur für das **Ergebnis** ([`perioden::ersetze`]), bei der Kraft
///   und bei jeder Person im Einsatz, die eine Kopie trägt (422 mit Namen).
/// - Fan-out: die Kopien folgen den Kopien, nicht der heutigen Zuordnung (D4); die Kopie an
///   einer inzwischen beendeten Person bleibt wie bei der Streichung stehen ([`kopien_tx`]).
/// - Kopplung an die Ablösung wie Streichung, dann Nachtrag (D5); nur eine mit dem Eintreffen
///   begonnene Schicht wird nicht gestrichen, sondern wandert mit (LLH-1508).
///
/// Geschrieben wird erst nach allen Prüfungen. Die Prüfung „keine offene Periode“ an der Kraft
/// selbst (entlassene Person) macht der Aufrufer, wie bei Nachtrag und Streichung.
pub async fn berichtige_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    kraft: Kraft,
    id: i64,
    zeitpunkt_at: &str,
    grund: &str,
) -> Result<Berichtigt, AppError> {
    let alt = lade_streichbar_tx(conn, einsatz_id, kraft, id, false).await?;
    if alt.zeitpunkt_at == zeitpunkt_at {
        return Err(AppError::UnprocessableEntity(
            "Der Zeitpunkt ist unverändert".into(),
        ));
    }
    let art = alt.art;

    let bestand = bestand_tx(conn, kraft).await?;
    if let Err(v) = perioden::ersetze(&bestand, id, art, zeitpunkt_at) {
        return Err(verstoss_tx(conn, einsatz_id, &v).await?);
    }

    let kopien = kopien_tx(conn, id).await?;
    for (kopie, person) in &kopien {
        let bestand = bestand_tx(conn, Kraft::Person(*person)).await?;
        if let Err(v) = perioden::ersetze(&bestand, *kopie, art, zeitpunkt_at) {
            return Err(person_verstoss_tx(conn, einsatz_id, *person, v).await?);
        }
    }

    let hinweis = match kraft {
        Kraft::Einheit(einheit_id) => {
            crate::abloesung::kopplung::vor_streichung_tx(conn, einheit_id, art, &alt.zeitpunkt_at)
                .await
        }
        Kraft::Person(_) => None,
    };
    let mut ids = vec![id];
    ids.extend(kopien.iter().map(|(k, _)| *k));
    markiere_gestrichen_tx(conn, benutzer_id, grund, &ids).await?;
    let mut beruehrt = Beruehrt::default();
    if let Kraft::Einheit(einheit_id) = kraft {
        let w = crate::abloesung::kopplung::nach_streichung_tx(
            conn,
            einsatz_id,
            benutzer_id,
            einheit_id,
            id,
            art,
            &alt.zeitpunkt_at,
            hinweis,
            Some(zeitpunkt_at),
        )
        .await?;
        beruehrt.abloesung.extend(w.etb);
        beruehrt.hinweise.extend(w.anlaesse);
    }

    let neu = Neu {
        art,
        zeitpunkt_at,
        quelle: ZeitachseQuelle::Nachtrag,
        notiz: alt.notiz.as_deref(),
    };
    let r = schreibe_einzeln_tx(conn, einsatz_id, benutzer_id, kraft, neu, None).await?;
    let neu_id = geschrieben_tx(conn, einsatz_id, r).await?;
    for (_, person) in &kopien {
        let kopie = Neu {
            quelle: ZeitachseQuelle::Einheit,
            notiz: None,
            ..neu
        };
        let r = schreibe_einzeln_tx(
            conn,
            einsatz_id,
            benutzer_id,
            Kraft::Person(*person),
            kopie,
            Some(neu_id),
        )
        .await?;
        geschrieben_tx(conn, einsatz_id, r).await?;
        beruehrt.personen.push(*person);
    }
    if let Kraft::Einheit(einheit_id) = kraft {
        let w = crate::abloesung::kopplung::nach_ereignis_tx(
            conn,
            einsatz_id,
            benutzer_id,
            einheit_id,
            neu_id,
            art,
            neu.quelle,
            zeitpunkt_at,
        )
        .await?;
        beruehrt.abloesung.extend(w.etb);
        beruehrt.hinweise.extend(w.anlaesse);
        if art == ZeitachseArt::Entlassung {
            crate::abloesung::hinweis::cancel_wiederhergestellt_entfallen(&mut beruehrt.hinweise);
        }
    }
    Ok(Berichtigt {
        art,
        alt_at: alt.zeitpunkt_at,
        id: neu_id,
        beruehrt,
    })
}

/// Nach der Prüfung am Ergebnis kann das Einfügen nicht mehr ausgelassen werden; geschieht es
/// doch, bricht die Berichtigung mit 422 statt still eine Kopie zu verlieren.
async fn geschrieben_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    r: Schreibergebnis,
) -> Result<i64, AppError> {
    match r {
        Schreibergebnis::Geschrieben(id) => Ok(id),
        Schreibergebnis::Ausgelassen(v) => Err(verstoss_tx(conn, einsatz_id, &v).await?),
    }
}

/// Eine nachgetragene Periode (LLH-1538).
#[derive(Debug, Clone)]
pub struct PeriodeNachgetragen {
    /// Die neuen Ereignisse an der Kraft in Zeitfolge.
    pub ids: Vec<i64>,
    pub beruehrt: Beruehrt,
}

/// Trägt eine abgeschlossene Periode in einem Schritt nach (LLH-1538, Spec `kraefte-zeitachse`
/// „Periode nachtragen“, design.md der Change `srlxd826-periode-nachtragen`): Alarmierung
/// und/oder Eintreffen und die Entlassung, Quelle `nachtrag`, die Notiz am Beginn.
///
/// - Die Perioden-Regeln gelten nur für das **Ergebnis**, und die Ereignisse müssen darin eine
///   eigene Periode bilden ([`perioden::fuege_periode_ein`], D2); sonst 422, nichts geschrieben.
/// - Fan-out an einer Einheit wie beim Nachtrag an die JETZT zugeordneten Personen, aber ganz
///   oder gar nicht (D3): eine Person, in deren Folge die Periode nicht passt, bekommt keine Kopie.
/// - Kopplung an die Ablösung erst nach allen Einfügungen, je Ereignis in Zeitfolge (D4): am
///   fertigen Stand tragen Alarmierung und Eintreffen nie die offene Periode und wirken nicht
///   (kein Hinweis, kein Schichtbeginn); die Entlassung beendet eine laufende Schicht nur, wenn
///   danach keine Periode offen ist.
///
/// Die Reihenfolge der Zeitpunkte und die Prüfung „keine offene Periode“ an einer entlassenen
/// Person macht der Aufrufer, wie beim Nachtrag.
pub async fn trage_periode_nach_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    kraft: Kraft,
    neu: &perioden::NeuePeriode,
    notiz: Option<&str>,
) -> Result<PeriodeNachgetragen, AppError> {
    kraft_name_tx(conn, einsatz_id, kraft).await?;
    let bestand = bestand_tx(conn, kraft).await?;
    if let Err(v) = perioden::fuege_periode_ein(&bestand, neu) {
        return Err(verstoss_tx(conn, einsatz_id, &v).await?);
    }

    // Fan-out: je Person am Ergebnis prüfen, bevor irgendetwas geschrieben wird.
    let mut personen = Vec::new();
    if let Kraft::Einheit(einheit_id) = kraft {
        let zugeordnet: Vec<i64> = sqlx::query_scalar(
            "SELECT id FROM einsatz_personal \
             WHERE einsatz_id = ? AND einheit_id = ? AND beendet_at IS NULL ORDER BY id",
        )
        .bind(einsatz_id)
        .bind(einheit_id)
        .fetch_all(&mut *conn)
        .await?;
        for person in zugeordnet {
            let bestand = bestand_tx(conn, Kraft::Person(person)).await?;
            if perioden::fuege_periode_ein(&bestand, neu).is_ok() {
                personen.push(person);
            }
        }
    }

    let mut ids = Vec::new();
    for (i, (art, zeitpunkt_at)) in neu.ereignisse().into_iter().enumerate() {
        let ereignis = Neu {
            art,
            zeitpunkt_at,
            quelle: ZeitachseQuelle::Nachtrag,
            notiz: if i == 0 { notiz } else { None },
        };
        let id = insert_tx(conn, einsatz_id, benutzer_id, kraft, ereignis, None).await?;
        for person in &personen {
            let kopie = Neu {
                quelle: ZeitachseQuelle::Einheit,
                notiz: None,
                ..ereignis
            };
            insert_tx(
                conn,
                einsatz_id,
                benutzer_id,
                Kraft::Person(*person),
                kopie,
                Some(id),
            )
            .await?;
        }
        ids.push(id);
    }

    let mut beruehrt = Beruehrt {
        personen,
        ..Beruehrt::default()
    };
    if let Kraft::Einheit(einheit_id) = kraft {
        for (&id, (art, zeitpunkt_at)) in ids.iter().zip(neu.ereignisse()) {
            let w = crate::abloesung::kopplung::nach_ereignis_tx(
                conn,
                einsatz_id,
                benutzer_id,
                einheit_id,
                id,
                art,
                ZeitachseQuelle::Nachtrag,
                zeitpunkt_at,
            )
            .await?;
            beruehrt.abloesung.extend(w.etb);
            beruehrt.hinweise.extend(w.anlaesse);
        }
    }
    Ok(PeriodeNachgetragen { ids, beruehrt })
}

// ── Aus Statuswechseln ──────────────────────────────────────────────────────────────────────

async fn marke_tx(
    conn: &mut SqliteConnection,
    tabelle: &str,
    status_id: i64,
) -> Result<Option<ZeitachseMarke>, AppError> {
    let marke: Option<Option<String>> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT zeitachse_marke FROM {tabelle} WHERE id = ?"
    )))
    .bind(status_id)
    .fetch_optional(&mut *conn)
    .await?;
    Ok(marke.flatten().as_deref().and_then(ZeitachseMarke::parse))
}

/// Eine Person hat auf `status_id` gewechselt (auch bei der Disposition). Trägt der Status eine
/// Marke, entsteht das Ereignis; ein Verstoß wird verschluckt — der Statuswechsel gelingt
/// immer (Spec „Ereignis aus einem Statuswechsel").
pub async fn aus_personalstatus_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    ep_id: i64,
    status_id: i64,
    jetzt: &str,
) -> Result<bool, AppError> {
    Ok(
        aus_personalstatus_id_tx(conn, einsatz_id, benutzer_id, ep_id, status_id, jetzt)
            .await?
            .is_some(),
    )
}

/// Wie [`aus_personalstatus_tx`], liefert aber die ID des geschriebenen Ereignisses, damit ein
/// Wechsel aus dem Schichtplan es bei seiner Rücknahme streichen kann (LLH-1555).
pub async fn aus_personalstatus_id_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    ep_id: i64,
    status_id: i64,
    jetzt: &str,
) -> Result<Option<i64>, AppError> {
    let Some(marke) = marke_tx(conn, "personal_status", status_id).await? else {
        return Ok(None);
    };
    let (r, _) = schreibe_tx(
        conn,
        einsatz_id,
        benutzer_id,
        Kraft::Person(ep_id),
        Neu {
            art: marke.art(),
            zeitpunkt_at: jetzt,
            quelle: ZeitachseQuelle::Status,
            notiz: None,
        },
    )
    .await?;
    Ok(match r {
        Schreibergebnis::Geschrieben(id) => Some(id),
        Schreibergebnis::Ausgelassen(_) => None,
    })
}

/// Ein Fahrzeug hat auf `status_id` gewechselt. Wirkt nur über seine Einheit: Alarmierung und
/// Eintreffen mit dem ersten Fahrzeug (die offene Periode trägt die Art dann schon, das zweite
/// wird ausgelassen), die Entlassung erst, wenn danach ALLE Fahrzeuge der Einheit einen Status
/// mit dieser Marke tragen. Ohne Einheit: nichts. Liefert Einheit, Ereignis (für die Rücknahme
/// eines Statuswechsels, LLH-1781) und die berührten Personen, wenn an der Einheit etwas
/// geschrieben wurde.
pub async fn aus_fahrzeugstatus_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    ef_id: i64,
    status_id: i64,
    jetzt: &str,
) -> Result<Option<(i64, i64, Beruehrt)>, AppError> {
    let Some(marke) = marke_tx(conn, "fahrzeug_status", status_id).await? else {
        return Ok(None);
    };
    let einheit_id: Option<i64> = sqlx::query_scalar(
        "SELECT einheit_id FROM einsatz_fahrzeug WHERE id = ? AND einsatz_id = ?",
    )
    .bind(ef_id)
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?
    .flatten();
    let Some(einheit_id) = einheit_id else {
        return Ok(None);
    };
    if marke == ZeitachseMarke::Entlassung {
        let offen: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM einsatz_fahrzeug f \
             LEFT JOIN fahrzeug_status s ON s.id = f.status_id \
             WHERE f.einheit_id = ? AND f.beendet_at IS NULL \
               AND s.zeitachse_marke IS NOT 'entlassung'",
        )
        .bind(einheit_id)
        .fetch_one(&mut *conn)
        .await?;
        if offen > 0 {
            return Ok(None);
        }
    }
    einheit_ereignis(conn, einsatz_id, benutzer_id, einheit_id, marke, jetzt).await
}

/// Handstatus einer Einheit ohne Fahrzeug: wirkt wie ein Wechsel an der Einheit selbst.
pub async fn aus_einheit_handstatus_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    einheit_id: i64,
    status_id: i64,
    jetzt: &str,
) -> Result<Option<(i64, i64, Beruehrt)>, AppError> {
    let Some(marke) = marke_tx(conn, "fahrzeug_status", status_id).await? else {
        return Ok(None);
    };
    einheit_ereignis(conn, einsatz_id, benutzer_id, einheit_id, marke, jetzt).await
}

async fn einheit_ereignis(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    einheit_id: i64,
    marke: ZeitachseMarke,
    jetzt: &str,
) -> Result<Option<(i64, i64, Beruehrt)>, AppError> {
    let (r, beruehrt) = schreibe_tx(
        conn,
        einsatz_id,
        benutzer_id,
        Kraft::Einheit(einheit_id),
        Neu {
            art: marke.art(),
            zeitpunkt_at: jetzt,
            quelle: ZeitachseQuelle::Status,
            notiz: None,
        },
    )
    .await?;
    Ok(match r {
        Schreibergebnis::Geschrieben(id) => Some((einheit_id, id, beruehrt)),
        Schreibergebnis::Ausgelassen(_) => None,
    })
}

// ── Kopplung an die Ablösung (LFH-635) ──────────────────────────────────────────────────────

/// Das nicht gestrichene Eintreffen der offenen Periode einer Einheit (Beginn einer neuen
/// Schicht ohne Beginn, MODIFIED `kraefte-abloesung`).
pub async fn offenes_eintreffen_tx(
    conn: &mut SqliteConnection,
    einheit_id: i64,
) -> Result<Option<String>, AppError> {
    let bestand = bestand_tx(conn, Kraft::Einheit(einheit_id)).await?;
    let p = perioden::bilde_nachsichtig(&bestand);
    Ok(perioden::offenes_eintreffen(&p).map(str::to_string))
}

/// Die nicht gestrichene Alarmierung, mit der die offene Periode einer Einheit beginnt (Hinweis
/// „ablösende Einheit alarmiert“, LLH-1131); `None` ohne offene Periode oder wenn sie mit dem
/// Eintreffen beginnt.
pub async fn offene_alarmierung_tx(
    conn: &mut SqliteConnection,
    einheit_id: i64,
) -> Result<Option<String>, AppError> {
    let bestand = bestand_tx(conn, Kraft::Einheit(einheit_id)).await?;
    let p = perioden::bilde_nachsichtig(&bestand);
    Ok(perioden::offene_alarmierung(&p).map(str::to_string))
}

/// Ob die Einheit eine offene Einsatzperiode hat (Ende der Schicht mit der Entlassung,
/// LLH-1128).
pub async fn has_offene_periode_tx(
    conn: &mut SqliteConnection,
    einheit_id: i64,
) -> Result<bool, AppError> {
    has_offene_periode_kraft_tx(conn, Kraft::Einheit(einheit_id)).await
}

/// Wie [`has_offene_periode_tx`] für jede Kraft, auch eine Person (LLH-1263: eine entlassene
/// Person bleibt nach einer Berichtigung ohne offene Periode).
pub async fn has_offene_periode_kraft_tx(
    conn: &mut SqliteConnection,
    kraft: Kraft,
) -> Result<bool, AppError> {
    let bestand = bestand_tx(conn, kraft).await?;
    Ok(perioden::bilde_nachsichtig(&bestand)
        .last()
        .is_some_and(|p| p.ende_at.is_none()))
}

/// Vollzug einer Ablösung: Ereignis `abloesung` an der abgelösten Einheit samt Fan-out. Ohne
/// offene Periode wird es ausgelassen (`None`), der Vollzug gelingt trotzdem. Sonst die
/// Einheit und die per Fan-out berührten Personen — für die Live-Events.
pub async fn abloesung_vollzogen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    einheit_id: i64,
    vollzogen_at: &str,
) -> Result<Option<(i64, Beruehrt)>, AppError> {
    vollzug_ende_tx(
        conn,
        einsatz_id,
        benutzer_id,
        einheit_id,
        ZeitachseArt::Abloesung,
        vollzogen_at,
    )
    .await
}

/// Das Ende-Ereignis eines Vollzugs (Quelle `abloesung`) an der Einheit samt Fan-out: `abloesung`
/// oder, mit dem Verbleib „entlassen“ (LLH-1308), `entlassung`. Ohne offene Periode ausgelassen
/// (`None`). Die Kopplung an die Ablösung (LLH-1128) läuft wie bei jedem Ereignis; der Vollzug
/// hat die Schicht da schon `abgeloest`, „Ende mit der Entlassung“ findet also keine laufende.
pub async fn vollzug_ende_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    einheit_id: i64,
    art: ZeitachseArt,
    vollzogen_at: &str,
) -> Result<Option<(i64, Beruehrt)>, AppError> {
    debug_assert!(art.ist_ende(), "der Vollzug schreibt nur ein Ende");
    let (r, beruehrt) = schreibe_tx(
        conn,
        einsatz_id,
        benutzer_id,
        Kraft::Einheit(einheit_id),
        Neu {
            art,
            zeitpunkt_at: vollzogen_at,
            quelle: ZeitachseQuelle::Abloesung,
            notiz: None,
        },
    )
    .await?;
    Ok(match r {
        Schreibergebnis::Geschrieben(_) => Some((einheit_id, beruehrt)),
        Schreibergebnis::Ausgelassen(_) => None,
    })
}

/// Grund der Streichung bei der Rücknahme eines Vollzugs.
pub const GRUND_ABLOESUNG_ZURUECK: &str = "Ablösung zurückgenommen";

/// Rücknahme eines Vollzugs: streicht das Ablösungsereignis zum Vollzugszeitpunkt samt
/// Fan-out. Gefunden wird es über Einheit, Quelle und Zeitpunkt — eindeutig, weil je Einheit
/// höchstens eine Schicht läuft (design.md D5). Gibt es keins (Vollzug ohne Periode), passiert
/// nichts (`None`). Sonst die Einheit und die Personen, deren Kopie gestrichen wurde.
pub async fn abloesung_zurueckgenommen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    einheit_id: i64,
    vollzogen_at: &str,
) -> Result<Option<(i64, Beruehrt)>, AppError> {
    vollzug_ende_zurueck_tx(
        conn,
        einsatz_id,
        benutzer_id,
        einheit_id,
        ZeitachseArt::Abloesung,
        vollzogen_at,
    )
    .await
}

/// Wie [`abloesung_zurueckgenommen_tx`] für das Ende-Ereignis der Art `art` (LLH-1308: die
/// Entlassung eines Vollzugs mit Verbleib „entlassen“). Die Streichung einer Entlassung läuft
/// durch die Kopplung; die Rücknahme hat die Schicht da schon wieder `laufend`, „Streichung
/// dieser Entlassung“ findet also keine mit ihr beendete.
pub async fn vollzug_ende_zurueck_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    einheit_id: i64,
    art: ZeitachseArt,
    vollzogen_at: &str,
) -> Result<Option<(i64, Beruehrt)>, AppError> {
    let id: Option<i64> = sqlx::query_scalar(
        "SELECT id FROM einsatz_kraft_zeitachse \
         WHERE einheit_id = ? AND quelle = 'abloesung' AND art = ? \
           AND zeitpunkt_at = ? AND gestrichen_at IS NULL \
         ORDER BY id DESC LIMIT 1",
    )
    .bind(einheit_id)
    .bind(art.as_str())
    .bind(vollzogen_at)
    .fetch_optional(&mut *conn)
    .await?;
    let Some(id) = id else {
        return Ok(None);
    };
    let g = streiche_tx(
        conn,
        einsatz_id,
        benutzer_id,
        Kraft::Einheit(einheit_id),
        id,
        GRUND_ABLOESUNG_ZURUECK,
        true,
    )
    .await?;
    Ok(Some((einheit_id, g.beruehrt)))
}

// ── Lesen ───────────────────────────────────────────────────────────────────────────────────

#[derive(sqlx::FromRow)]
struct Zeile {
    id: i64,
    #[sqlx(try_from = "String")]
    art: ZeitachseArt,
    zeitpunkt_at: String,
    #[sqlx(try_from = "String")]
    quelle: ZeitachseQuelle,
    ursprung_id: Option<i64>,
    ursprung_einheit_name: Option<String>,
    notiz: Option<String>,
    erfasst_von: i64,
    erfasst_at: String,
    gestrichen_at: Option<String>,
    gestrichen_von: Option<i64>,
    streichgrund: Option<String>,
}

/// Zeitachse einer Kraft: Ereignisse nach `(zeitpunkt, id)`, gestrichene eingeschlossen, und die
/// Perioden der nicht gestrichenen. `NotFound`, wenn die Kraft nicht zum Einsatz gehört.
pub async fn laden(
    pool: &SqlitePool,
    einsatz_id: i64,
    kraft: Kraft,
) -> Result<ZeitachseAnzeige, AppError> {
    let mut conn = pool.acquire().await?;
    kraft_name_tx(&mut conn, einsatz_id, kraft).await?;
    let zeilen: Vec<Zeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT z.id, z.art, z.zeitpunkt_at, z.quelle, z.ursprung_id, \
                ue.name AS ursprung_einheit_name, z.notiz, z.erfasst_von, z.erfasst_at, \
                z.gestrichen_at, z.gestrichen_von, z.streichgrund \
         FROM einsatz_kraft_zeitachse z \
         LEFT JOIN einsatz_kraft_zeitachse u ON u.id = z.ursprung_id \
         LEFT JOIN einsatz_einheit ue ON ue.id = u.einheit_id \
         WHERE z.einsatz_id = ? AND z.{} = ? \
         ORDER BY z.zeitpunkt_at, z.id",
        kraft.spalte()
    )))
    .bind(einsatz_id)
    .bind(kraft.id())
    .fetch_all(&mut *conn)
    .await?;
    let gueltig: Vec<Ereignis> = zeilen
        .iter()
        .filter(|z| z.gestrichen_at.is_none())
        .map(|z| Ereignis {
            id: z.id,
            art: z.art,
            zeitpunkt_at: z.zeitpunkt_at.clone(),
        })
        .collect();
    let perioden = perioden::bilde_nachsichtig(&gueltig);
    let ereignisse = zeilen
        .into_iter()
        .map(|z| ZeitachseEreignis {
            id: z.id,
            art: z.art,
            zeitpunkt_at: z.zeitpunkt_at,
            quelle: z.quelle,
            ursprung_id: z.ursprung_id,
            ursprung_einheit_name: z.ursprung_einheit_name,
            notiz: z.notiz,
            erfasst_von: z.erfasst_von,
            erfasst_at: z.erfasst_at,
            gestrichen_at: z.gestrichen_at,
            gestrichen_von: z.gestrichen_von,
            streichgrund: z.streichgrund,
        })
        .collect();
    Ok(ZeitachseAnzeige {
        ereignisse,
        perioden,
    })
}

/// Nicht gestrichene Ereignisse aller Kräfte einer Spalte, gruppiert nach Kraft-ID.
async fn gruppiert(
    pool: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    einsatz_id: i64,
    spalte: &str,
) -> Result<Vec<(i64, Vec<Ereignis>)>, AppError> {
    let zeilen: Vec<(i64, i64, String, String)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {spalte}, id, art, zeitpunkt_at FROM einsatz_kraft_zeitachse \
         WHERE einsatz_id = ? AND {spalte} IS NOT NULL AND gestrichen_at IS NULL \
         ORDER BY {spalte}, zeitpunkt_at, id"
    )))
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let mut gruppen: Vec<(i64, Vec<Ereignis>)> = Vec::new();
    for (kraft, id, art, zeitpunkt_at) in zeilen {
        let Some(art) = ZeitachseArt::parse(&art) else {
            continue;
        };
        let e = Ereignis {
            id,
            art,
            zeitpunkt_at,
        };
        match gruppen.last_mut() {
            Some((k, v)) if *k == kraft => v.push(e),
            _ => gruppen.push((kraft, vec![e])),
        }
    }
    Ok(gruppen)
}

/// Perioden je Einheit des Einsatzes (nur Einheiten mit Ereignissen) — für das Meldebild.
pub async fn perioden_einheiten(
    pool: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    einsatz_id: i64,
) -> Result<Vec<EinheitPerioden>, AppError> {
    Ok(gruppiert(pool, einsatz_id, "einheit_id")
        .await?
        .into_iter()
        .map(|(einheit_id, folge)| EinheitPerioden {
            einheit_id,
            perioden: perioden::bilde_nachsichtig(&folge),
        })
        .collect())
}

/// Perioden je Person des Einsatzes (nur Personen mit Ereignissen) — für die Personal-Seite.
pub async fn perioden_personal(
    pool: impl sqlx::Executor<'_, Database = sqlx::Sqlite>,
    einsatz_id: i64,
) -> Result<Vec<PersonPerioden>, AppError> {
    Ok(gruppiert(pool, einsatz_id, "personal_id")
        .await?
        .into_iter()
        .map(|(personal_id, folge)| PersonPerioden {
            personal_id,
            perioden: perioden::bilde_nachsichtig(&folge),
        })
        .collect())
}

// ── ETB-Texte ───────────────────────────────────────────────────────────────────────────────

/// Vermerk an einer entlassenen Person (LLH-1263, design.md D4).
const BERICHTIGT: &str = "berichtigt nach Entlassung";

/// „Zeitachse: Einheit «Florian 1» eingetroffen 300640sep26 (nachgetragen)" — die Zeit in der
/// Darstellung des Einsatzes ([`Zeitstil`], LLH-1061). An einer entlassenen Person
/// (`is_berichtigung`) „(nachgetragen, berichtigt nach Entlassung)".
pub fn etb_text_nachtrag(
    kraft: Kraft,
    name: &str,
    art: ZeitachseArt,
    zeitpunkt_at: &str,
    stil: Zeitstil,
    is_berichtigung: bool,
) -> String {
    let vermerk = if is_berichtigung {
        format!("nachgetragen, {BERICHTIGT}")
    } else {
        "nachgetragen".into()
    };
    format!(
        "Zeitachse: {} «{name}» {} {} ({vermerk})",
        kraft_wort(kraft),
        art.partizip(),
        stil.zeitpunkt_text(zeitpunkt_at)
    )
}

/// „Zeitachse: Einheit «Florian 1» eingetroffen 300640sep26 gestrichen — Grund: …", an einer
/// entlassenen Person (`is_berichtigung`) „… gestrichen (berichtigt nach Entlassung) — Grund: …".
pub fn etb_text_streichung(
    kraft: Kraft,
    name: &str,
    art: ZeitachseArt,
    zeitpunkt_at: &str,
    grund: &str,
    stil: Zeitstil,
    is_berichtigung: bool,
) -> String {
    let vermerk = if is_berichtigung {
        format!(" ({BERICHTIGT})")
    } else {
        String::new()
    };
    format!(
        "Zeitachse: {} «{name}» {} {} gestrichen{vermerk} — Grund: {grund}",
        kraft_wort(kraft),
        art.partizip(),
        stil.zeitpunkt_text(zeitpunkt_at)
    )
}

/// „Zeitachse: Einheit «Florian 1» eingetroffen berichtigt von 300640sep26 auf 300630sep26 —
/// Grund: …" (LLH-1455, design.md D6), an einer entlassenen Person (`is_nach_entlassung`)
/// „… auf … (nach Entlassung) — Grund: …".
#[allow(clippy::too_many_arguments)]
pub fn etb_text_berichtigung(
    kraft: Kraft,
    name: &str,
    art: ZeitachseArt,
    alt_at: &str,
    neu_at: &str,
    grund: &str,
    stil: Zeitstil,
    is_nach_entlassung: bool,
) -> String {
    let vermerk = if is_nach_entlassung {
        " (nach Entlassung)"
    } else {
        ""
    };
    format!(
        "Zeitachse: {} «{name}» {} berichtigt von {} auf {}{vermerk} — Grund: {grund}",
        kraft_wort(kraft),
        art.partizip(),
        stil.zeitpunkt_text(alt_at),
        stil.zeitpunkt_text(neu_at)
    )
}

/// „Zeitachse: Einheit «Florian 1» Einsatzperiode nachgetragen: alarmiert 300610sep26,
/// eingetroffen 300640sep26, entlassen 301400sep26“ (LLH-1538, design.md D5), an einer
/// entlassenen Person (`is_berichtigung`) mit „ (berichtigt nach Entlassung)“.
pub fn etb_text_periode(
    kraft: Kraft,
    name: &str,
    neu: &perioden::NeuePeriode,
    stil: Zeitstil,
    is_berichtigung: bool,
) -> String {
    let teile: Vec<String> = neu
        .ereignisse()
        .into_iter()
        .map(|(art, z)| format!("{} {}", art.partizip(), stil.zeitpunkt_text(z)))
        .collect();
    let vermerk = if is_berichtigung {
        format!(" ({BERICHTIGT})")
    } else {
        String::new()
    };
    format!(
        "Zeitachse: {} «{name}» Einsatzperiode nachgetragen: {}{vermerk}",
        kraft_wort(kraft),
        teile.join(", ")
    )
}

fn kraft_wort(kraft: Kraft) -> &'static str {
    match kraft {
        Kraft::Einheit(_) => "Einheit",
        Kraft::Person(_) => "Person",
    }
}

#[cfg(test)]
mod tests;
