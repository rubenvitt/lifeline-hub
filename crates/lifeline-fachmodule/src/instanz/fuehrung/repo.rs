//! Speicher der Führung je Einsatz (design.md D1, D4; `migrations/0316_einsatz_fuehrung.sql`).
//!
//! Jede gespeicherte Akte richtet ihren Einsatz aus ([`save`] →
//! `instanz::spiegel::fuehrung::richte_aus`, in der Transaktion des Wechsels): Führt eine andere
//! Instanz, ist er hier ein Spiegel, und nur der Spiegel sperrt (LLH-1641; ADR-0018, ADR-0044).

use super::{Epoche, FuehrungWechselArt};
use crate::error::AppError;
use crate::instanz::InstanzKopplungRichtung;
use serde::Serialize;
use sqlx::SqliteConnection;
use utoipa::ToSchema;

/// Eine Akte, wie sie in der DB steht.
#[derive(Debug, Clone, PartialEq, sqlx::FromRow)]
pub struct AkteZeile {
    pub id: i64,
    pub kennung: String,
    pub einsatz_id: Option<i64>,
    pub org_id: i64,
    pub nummer: Option<String>,
    pub bezeichnung: String,
    pub stichwort: Option<String>,
    pub status: String,
    pub epoche_zaehler: i64,
    pub epoche_instanz: String,
    pub fuehrer_kennung: String,
    pub fuehrer_name: String,
    pub art: String,
    pub erklaerung: Option<String>,
    pub beweis: Option<String>,
    pub offen: Option<String>,
    pub offen_bruch_at: Option<String>,
    pub abgabe_schluessel: Option<String>,
    pub anfrage_at: Option<String>,
    pub bruch_at: Option<String>,
    pub stand: i64,
    pub geaendert_at: String,
    /// Abgelehnte Anfrage vor Ort (LLH-1678, design.md D4): am Führer die Kennung der
    /// Gegenstelle, deren Anfrage abgelehnt ist; am Anfragenden die eigene Kennung.
    pub anfrage_abgelehnt: Option<String>,
    /// Am Führer: die Kennung der abgelehnten Anfrage.
    pub anfrage_abgelehnt_kennung: Option<String>,
    /// Am Anfragenden: Kennung der laufenden Anfrage vor Ort (Zufallswert, LLH-1678, D4).
    pub anfrage_kennung: Option<String>,
}

const SPALTEN: &str = "id, kennung, einsatz_id, org_id, nummer, bezeichnung, stichwort, status, \
     epoche_zaehler, epoche_instanz, fuehrer_kennung, fuehrer_name, art, erklaerung, beweis, \
     offen, offen_bruch_at, abgabe_schluessel, anfrage_at, bruch_at, stand, geaendert_at, \
     anfrage_abgelehnt, anfrage_abgelehnt_kennung, anfrage_kennung";

impl AkteZeile {
    pub fn epoche(&self) -> Epoche {
        Epoche::neu(self.epoche_zaehler, &self.epoche_instanz)
    }

    pub fn set_epoche(&mut self, e: &Epoche) {
        self.epoche_zaehler = e.zaehler;
        self.epoche_instanz = e.instanz.clone();
    }

    pub fn art(&self) -> FuehrungWechselArt {
        FuehrungWechselArt::parse(&self.art).unwrap_or(FuehrungWechselArt::Angelegt)
    }

    pub fn set_art(&mut self, art: FuehrungWechselArt) {
        self.art = art.as_str().to_string();
    }

    /// Diese Akte als [`AkteRef`]: Wer sie in einer späteren Transaktion neu lädt, trifft dieselbe.
    pub fn as_akte_ref(&self) -> AkteRef<'_> {
        AkteRef {
            id: self.id,
            kennung: &self.kennung,
        }
    }
}

/// Die Akte, die ein Aufrufer meint (LLH-1862): ID samt Kennung als Gegenprobe. Die ID allein
/// trägt nicht, weil `einsatz_fuehrung.id` ein `INTEGER PRIMARY KEY` ohne `AUTOINCREMENT` ist und
/// SQLite die größte ID nach dem Löschen neu vergibt; die Kennung ist `UNIQUE` und bleibt.
#[derive(Debug, Clone, Copy)]
pub struct AkteRef<'a> {
    pub id: i64,
    pub kennung: &'a str,
}

/// Text der 409, wenn unter der ID inzwischen ein anderer Einsatz liegt.
pub const AKTE_GEWECHSELT: &str =
    "Unter dieser Akte liegt inzwischen ein anderer Einsatz. Die Liste neu laden und die Akte \
     erneut wählen.";

/// Prüft, ob `a` die gemeinte Akte ist; sonst 409 [`AKTE_GEWECHSELT`].
pub fn check_kennung(a: &AkteZeile, kennung: &str) -> Result<(), AppError> {
    if a.kennung == kennung {
        Ok(())
    } else {
        Err(AppError::Conflict(AKTE_GEWECHSELT.into()))
    }
}

/// Eigene Kennung und Name dieser Instanz.
#[derive(Debug, Clone)]
pub struct Ich {
    pub kennung: String,
    pub name: String,
}

pub async fn ich(conn: &mut SqliteConnection) -> Result<Ich, AppError> {
    let kennung: String = sqlx::query_scalar("SELECT kennung FROM instanz_identitaet")
        .fetch_optional(&mut *conn)
        .await?
        .ok_or_else(|| AppError::Internal("Instanzidentität fehlt".into()))?;
    Ok(Ich {
        kennung,
        name: crate::instanz::name().to_string(),
    })
}

/// Eigene Instanzkennung, nur lesend: `None`, solange die Identität nie angelegt wurde. Legt
/// nichts an (anders als `identitaet::load_or_create`).
pub async fn load_kennung(pool: &sqlx::SqlitePool) -> Result<Option<String>, AppError> {
    Ok(sqlx::query_scalar("SELECT kennung FROM instanz_identitaet")
        .fetch_optional(pool)
        .await?)
}

/// Ob die Führung an ist, auf der Verbindung des Aufrufers.
pub async fn is_enabled_tx(conn: &mut SqliteConnection) -> Result<bool, AppError> {
    Ok(
        sqlx::query_scalar::<_, i64>("SELECT fuehrung_an FROM instanz_identitaet")
            .fetch_optional(&mut *conn)
            .await?
            .unwrap_or(0)
            == 1,
    )
}

/// Nächster Stand dieser Instanz (streng monoton, Zähler an `instanz_identitaet`). Er folgt der
/// Uhr in Unix-Sekunden: Nach dem Zurückspielen einer Sicherung springt er so über alles, was das
/// Gegenüber vor dem Ausfall quittiert haben kann (LLH-1708, design.md D1 der Change
/// `xi5ugyt8-fuehrung-stand-nach-restore`).
pub async fn next_stand(conn: &mut SqliteConnection) -> Result<i64, AppError> {
    next_stand_um(conn, chrono::Utc::now().timestamp()).await
}

/// [`next_stand`] mit gesetzter Uhr: `MAX(Zähler + 1, uhr_s)`.
async fn next_stand_um(conn: &mut SqliteConnection, uhr_s: i64) -> Result<i64, AppError> {
    Ok(sqlx::query_scalar(
        "UPDATE instanz_identitaet SET fuehrung_stand = MAX(fuehrung_stand + 1, ?) \
         RETURNING fuehrung_stand",
    )
    .bind(uhr_s)
    .fetch_one(&mut *conn)
    .await?)
}

/// Hebt den Zähler auf mindestens `auf`; senkt nie (LLH-1708, design.md D3).
pub async fn raise_stand(conn: &mut SqliteConnection, auf: i64) -> Result<(), AppError> {
    sqlx::query("UPDATE instanz_identitaet SET fuehrung_stand = ? WHERE fuehrung_stand < ?")
        .bind(auf)
        .bind(auf)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Eigener Zähler dieser Instanz.
pub async fn load_stand(conn: &mut SqliteConnection) -> Result<i64, AppError> {
    Ok(
        sqlx::query_scalar("SELECT fuehrung_stand FROM instanz_identitaet")
            .fetch_optional(&mut *conn)
            .await?
            .unwrap_or(0),
    )
}

pub async fn load(conn: &mut SqliteConnection, id: i64) -> Result<AkteZeile, AppError> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {SPALTEN} FROM einsatz_fuehrung WHERE id = ?"
    )))
    .bind(id)
    .fetch_optional(&mut *conn)
    .await?
    .ok_or(AppError::NotFound)
}

/// [`load`] mit Gegenprobe der Kennung (LLH-1862): 404 ohne Zeile, 409, wenn unter der ID ein
/// anderer Einsatz liegt.
pub async fn load_ref(conn: &mut SqliteConnection, r: AkteRef<'_>) -> Result<AkteZeile, AppError> {
    let a = load(conn, r.id).await?;
    check_kennung(&a, r.kennung)?;
    Ok(a)
}

pub async fn find_by_einsatz(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<Option<AkteZeile>, AppError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {SPALTEN} FROM einsatz_fuehrung WHERE einsatz_id = ?"
    )))
    .bind(einsatz_id)
    .fetch_optional(&mut *conn)
    .await?)
}

pub async fn find_by_kennung(
    conn: &mut SqliteConnection,
    kennung: &str,
) -> Result<Option<AkteZeile>, AppError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {SPALTEN} FROM einsatz_fuehrung WHERE kennung = ?"
    )))
    .bind(kennung)
    .fetch_optional(&mut *conn)
    .await?)
}

/// Akten einer Org, deren Einsatz beim Gegenüber liegt: ohne lokalen Einsatz oder hier nur als
/// Spiegel (LLH-1641, E2), und nur, solange die Org in einer aktiven Kopplung zugeordnet ist —
/// dieselbe Bedingung, unter der [`ensure_akten`] eigene Akten anlegt (LLH-1675). Über welche
/// Kopplung eine Akte kam, ist nicht gespeichert; das Präfix der Kennung nennt nur den Ursprung,
/// nicht den Führer oder den Lieferweg. Eine Akte ohne Spiegel endet mit dem Löschsignal des
/// Gegenübers ([`list_ohne_spiegel`], [`delete_ohne_spiegel`]) oder mit dem Widerruf ihres Führers
/// ([`release_nach_widerruf`]). Stehen bleibt nur die Akte eines Dritten, die über einen
/// widerrufenen Hub kam, solange die Org an einem anderen Hub hängt.
pub async fn list_fremde_der_org(
    conn: &mut SqliteConnection,
    org_id: i64,
) -> Result<Vec<AkteZeile>, AppError> {
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {SPALTEN} FROM einsatz_fuehrung f WHERE f.org_id = ? AND (f.einsatz_id IS NULL \
           OR f.einsatz_id IN (SELECT id FROM einsatz WHERE spiegel = 1)) \
         AND EXISTS (SELECT 1 FROM instanz_kopplung_org o \
                     JOIN instanz_kopplung k ON k.id = o.kopplung_id \
                     WHERE o.org_id = f.org_id AND o.widerrufen_at IS NULL \
                       AND k.zustand IN ('angebahnt', 'aktiv')) \
         ORDER BY f.status, f.geaendert_at DESC, f.id DESC"
    )))
    .bind(org_id)
    .fetch_all(&mut *conn)
    .await?)
}

/// Kennungen der Akten ohne lokalen Einsatz, nach deren Ende diese Instanz das Gegenüber einer
/// Kopplung fragt (LLH-1699, Change `h7shm5au-loeschsignal-spiegellose-akten`, D2): nur bei
/// eingeschalteter Führung und nur Akten einer Org, die der Kopplung aktiv zugeordnet ist. Welche
/// davon, sagt [`is_gegenueber_zustaendig`]: dieselbe Regel, nach der `spiegel::lebensende` die
/// Antwort annimmt. Kennungen, die `paket::is_kennung_nennbar` nicht bestehen (überlang oder nicht
/// druckbares ASCII), bleiben ungenannt: Sie kämen nur von einer fehlerhaften Instanz und
/// sprengten das Paket.
pub async fn list_ohne_spiegel(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    richtung: InstanzKopplungRichtung,
    gegenueber_kennung: &str,
) -> Result<Vec<String>, AppError> {
    if !is_enabled_tx(conn).await? {
        return Ok(Vec::new());
    }
    let akten: Vec<(String, i64, String)> = sqlx::query_as(
        "SELECT f.kennung, f.org_id, f.fuehrer_kennung FROM einsatz_fuehrung f \
         WHERE f.einsatz_id IS NULL \
           AND f.org_id IN (SELECT o.org_id FROM instanz_kopplung_org o \
                            WHERE o.kopplung_id = ?1 AND o.widerrufen_at IS NULL) \
         ORDER BY f.id",
    )
    .bind(kopplung_id)
    .fetch_all(&mut *conn)
    .await?;
    let mut je_org: std::collections::HashMap<i64, Vec<FuehrungGegenueber>> =
        std::collections::HashMap::new();
    let mut kennungen = Vec::new();
    for (kennung, org_id, fuehrer) in akten {
        if !crate::instanz::spiegel::paket::is_kennung_nennbar(&kennung) {
            continue;
        }
        if !je_org.contains_key(&org_id) {
            let g = list_gegenueber(conn, org_id).await?;
            je_org.insert(org_id, g);
        }
        if is_gegenueber_zustaendig(richtung, &fuehrer, gegenueber_kennung, &je_org[&org_id]) {
            kennungen.push(kennung);
        }
    }
    Ok(kennungen)
}

/// Ob das Gegenüber einer Kopplung über das Ende einer Akte ohne Spiegel entscheidet, die
/// `fuehrer` führt (LLH-1699, D2, D3); `gegenueber_der_org` aus [`list_gegenueber`]. Gefragt und
/// geglaubt wird immer der Führer der Akte selbst. Darüber hinaus glaubt nur die meldende Seite
/// ihrer erreichten auch für Akten Dritter, die diese weiterreicht, und nur, solange sie den
/// Einsatz auf keinem anderen Weg erreicht: Die Org hängt an keinem zweiten Hub, und der Führer
/// ist nicht selbst ein Gegenüber der Org. Sonst nähme ihr ein Hub mit seinem Vermerk (etwa nach
/// seinem Widerruf gegen den Führer) eine Akte, die sie weiter erreicht. Die erreichte Seite glaubt
/// einer meldenden nie für die Akte einer anderen.
pub fn is_gegenueber_zustaendig(
    richtung: InstanzKopplungRichtung,
    fuehrer: &str,
    gegenueber_kennung: &str,
    gegenueber_der_org: &[FuehrungGegenueber],
) -> bool {
    if fuehrer == gegenueber_kennung {
        return true;
    }
    let hubs = gegenueber_der_org
        .iter()
        .filter(|g| g.richtung == InstanzKopplungRichtung::MeldetSich)
        .count();
    let fuehrer_gekoppelt = gegenueber_der_org.iter().any(|g| g.kennung == fuehrer);
    richtung == InstanzKopplungRichtung::MeldetSich && hubs <= 1 && !fuehrer_gekoppelt
}

/// Löscht eine Akte ohne lokalen Einsatz samt Verlauf (Kaskade) und vermerkt ihr Ende
/// ([`super::loeschvermerk`]), in der Transaktion des Aufrufers. Eine Akte mit Einsatz bleibt:
/// Sie endet nur mit ihm. Liefert, ob gelöscht wurde.
pub async fn delete_ohne_spiegel(
    conn: &mut SqliteConnection,
    a: &AkteZeile,
) -> Result<bool, AppError> {
    let n = sqlx::query("DELETE FROM einsatz_fuehrung WHERE id = ? AND einsatz_id IS NULL")
        .bind(a.id)
        .execute(&mut *conn)
        .await?
        .rows_affected();
    if n == 0 {
        return Ok(false);
    }
    super::loeschvermerk::vermerken(conn, &a.kennung, a.org_id).await?;
    Ok(true)
}

/// Schreibt alle veränderlichen Felder zurück und richtet den Einsatz nach der Akte aus (Führer
/// oder Spiegel, LLH-1641). `bump`:
/// neuer Stand, damit die Änderung an die Gegenüber geht.
pub async fn save(
    conn: &mut SqliteConnection,
    a: &mut AkteZeile,
    bump: bool,
) -> Result<(), AppError> {
    if bump {
        a.stand = next_stand(conn).await?;
    }
    a.geaendert_at = crate::zeit::jetzt();
    // Eine Anfrage gilt nur dem Stand, den sie sah (LLH-1673): Mit einer neuen Epoche fallen die
    // wartende Anfrage (`anfrage_von`) und eine abgelehnte (`anfrage_abgelehnt`) weg (LLH-1678,
    // design.md D4). Rechts stehen die alten Werte der Zeile.
    (a.anfrage_abgelehnt, a.anfrage_abgelehnt_kennung) = sqlx::query_as(
        "UPDATE einsatz_fuehrung SET \
         anfrage_von = CASE WHEN epoche_zaehler = ?1 AND epoche_instanz = ?2 THEN anfrage_von END, \
         anfrage_von_kennung = CASE WHEN epoche_zaehler = ?1 AND epoche_instanz = ?2 THEN anfrage_von_kennung END, \
         anfrage_abgelehnt = CASE WHEN epoche_zaehler = ?1 AND epoche_instanz = ?2 THEN ?3 END, \
         anfrage_abgelehnt_kennung = \
             CASE WHEN epoche_zaehler = ?1 AND epoche_instanz = ?2 THEN ?21 END, \
         nummer = ?4, bezeichnung = ?5, stichwort = ?6, status = ?7, \
         epoche_zaehler = ?1, epoche_instanz = ?2, fuehrer_kennung = ?8, fuehrer_name = ?9, \
         art = ?10, erklaerung = ?11, beweis = ?12, offen = ?13, offen_bruch_at = ?14, \
         abgabe_schluessel = ?15, anfrage_at = ?16, bruch_at = ?17, stand = ?18, \
         geaendert_at = ?19, anfrage_kennung = ?22 WHERE id = ?20 RETURNING anfrage_abgelehnt, anfrage_abgelehnt_kennung",
    )
    .bind(a.epoche_zaehler)
    .bind(&a.epoche_instanz)
    .bind(&a.anfrage_abgelehnt)
    .bind(&a.nummer)
    .bind(&a.bezeichnung)
    .bind(&a.stichwort)
    .bind(&a.status)
    .bind(&a.fuehrer_kennung)
    .bind(&a.fuehrer_name)
    .bind(&a.art)
    .bind(&a.erklaerung)
    .bind(&a.beweis)
    .bind(&a.offen)
    .bind(&a.offen_bruch_at)
    .bind(&a.abgabe_schluessel)
    .bind(&a.anfrage_at)
    .bind(&a.bruch_at)
    .bind(a.stand)
    .bind(&a.geaendert_at)
    .bind(a.id)
    .bind(&a.anfrage_abgelehnt_kennung)
    .bind(&a.anfrage_kennung)
    .fetch_one(&mut *conn)
    .await?;
    if let Some(einsatz_id) = a.einsatz_id {
        crate::instanz::spiegel::fuehrung::richte_aus(conn, einsatz_id).await?;
        refresh_nummer(conn, a).await?;
    }
    Ok(())
}

/// Die wartende Anfrage einer Akte: Kennung der anfragenden Gegenstelle und, vor Ort, der
/// Zeitpunkt der Anfrage dort (LLH-1641 E4; vor Ort LLH-1678, design.md D4).
pub async fn load_anfrage_von(
    conn: &mut SqliteConnection,
    akte_id: i64,
) -> Result<(Option<String>, Option<String>), AppError> {
    Ok(
        sqlx::query_as(
            "SELECT anfrage_von, anfrage_von_kennung FROM einsatz_fuehrung WHERE id = ?",
        )
        .bind(akte_id)
        .fetch_one(&mut *conn)
        .await?,
    )
}

/// Setzt oder löscht die wartende Anfrage vor Ort einer Akte, ohne neuen Stand.
pub async fn save_anfrage_von(
    conn: &mut SqliteConnection,
    akte_id: i64,
    von: Option<&str>,
    seit: Option<&str>,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE einsatz_fuehrung SET anfrage_von = ?, anfrage_von_kennung = ? WHERE id = ?",
    )
    .bind(von)
    .bind(seit)
    .bind(akte_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Liest die Nummer der Akte nach dem Ausrichten neu: Wird der Spiegel dabei zum eigenen Einsatz
/// und ist seine Nummer hier belegt, hat `spiegel::fuehrung::werde_fuehrer` ihn umnummeriert und
/// die Zeile nachgezogen (LLH-1703). Der Aufrufer arbeitet mit `a` weiter (Antwort, Admin-Spur).
async fn refresh_nummer(conn: &mut SqliteConnection, a: &mut AkteZeile) -> Result<(), AppError> {
    a.nummer = sqlx::query_scalar("SELECT nummer FROM einsatz_fuehrung WHERE id = ?")
        .bind(a.id)
        .fetch_one(&mut *conn)
        .await?;
    Ok(())
}

/// Legt eine vom Gegenüber gelieferte Akte an. Liegt der Einsatz hier schon als Spiegel (gleiche
/// Kennung), hängt sie an ihm (LLH-1641, E2); sonst ohne lokalen Einsatz, bis der Spiegel kommt.
/// `stand` neu, damit sie an weitere Gegenüber derselben Org geht.
pub async fn insert_fremd(conn: &mut SqliteConnection, a: &mut AkteZeile) -> Result<(), AppError> {
    a.stand = next_stand(conn).await?;
    a.geaendert_at = crate::zeit::jetzt();
    a.einsatz_id = sqlx::query_scalar(
        "SELECT id FROM einsatz WHERE kennung = ? AND org_id = ? AND spiegel = 1 \
         AND NOT EXISTS (SELECT 1 FROM einsatz_fuehrung f WHERE f.einsatz_id = einsatz.id)",
    )
    .bind(&a.kennung)
    .bind(a.org_id)
    .fetch_optional(&mut *conn)
    .await?;
    a.id = sqlx::query_scalar(
        "INSERT INTO einsatz_fuehrung (kennung, einsatz_id, org_id, nummer, bezeichnung, \
         stichwort, status, epoche_zaehler, epoche_instanz, fuehrer_kennung, fuehrer_name, art, \
         erklaerung, beweis, stand, geaendert_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
    )
    .bind(&a.kennung)
    .bind(a.einsatz_id)
    .bind(a.org_id)
    .bind(&a.nummer)
    .bind(&a.bezeichnung)
    .bind(&a.stichwort)
    .bind(&a.status)
    .bind(a.epoche_zaehler)
    .bind(&a.epoche_instanz)
    .bind(&a.fuehrer_kennung)
    .bind(&a.fuehrer_name)
    .bind(&a.art)
    .bind(&a.erklaerung)
    .bind(&a.beweis)
    .bind(a.stand)
    .bind(&a.geaendert_at)
    .fetch_one(&mut *conn)
    .await?;
    if let Some(einsatz_id) = a.einsatz_id {
        crate::instanz::spiegel::fuehrung::richte_aus(conn, einsatz_id).await?;
        refresh_nummer(conn, a).await?;
    }
    Ok(())
}

/// Ein neuer Eintrag im Verlauf.
#[derive(Debug, Clone, Default)]
pub struct VerlaufNeu<'a> {
    /// Ohne Angabe die Art der Akte.
    pub art: Option<FuehrungWechselArt>,
    pub von_name: Option<&'a str>,
    pub nach_name: &'a str,
    pub wer: Option<&'a str>,
    pub grund: Option<&'a str>,
    pub unterzeichner: Option<&'a str>,
    pub bruch_at: Option<&'a str>,
}

/// Schreibt einen Eintrag in den Verlauf, mit der Epoche der Akte.
pub async fn add_verlauf(
    conn: &mut SqliteConnection,
    a: &AkteZeile,
    v: VerlaufNeu<'_>,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO einsatz_fuehrung_verlauf (fuehrung_id, epoche_zaehler, epoche_instanz, art, \
         von_name, nach_name, wer, grund, unterzeichner, bruch_at, at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(a.id)
    .bind(a.epoche_zaehler)
    .bind(&a.epoche_instanz)
    .bind(v.art.unwrap_or(a.art()).as_str())
    .bind(v.von_name)
    .bind(v.nach_name)
    .bind(v.wer)
    .bind(v.grund)
    .bind(v.unterzeichner)
    .bind(v.bruch_at)
    .bind(crate::zeit::jetzt())
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Ein Eintrag des Verlaufs, wie die Oberfläche ihn zeigt.
#[derive(Debug, Clone, Serialize, ToSchema, sqlx::FromRow)]
pub struct FuehrungVerlaufEintrag {
    pub epoche_zaehler: i64,
    #[sqlx(try_from = "String")]
    pub art: FuehrungWechselArt,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub von_name: Option<String>,
    pub nach_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grund: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unterzeichner: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bruch_at: Option<String>,
    pub at: String,
}

pub async fn list_verlauf(
    conn: &mut SqliteConnection,
    fuehrung_id: i64,
) -> Result<Vec<FuehrungVerlaufEintrag>, AppError> {
    Ok(sqlx::query_as(
        "SELECT epoche_zaehler, art, von_name, nach_name, wer, grund, unterzeichner, bruch_at, at \
         FROM einsatz_fuehrung_verlauf WHERE fuehrung_id = ? ORDER BY id",
    )
    .bind(fuehrung_id)
    .fetch_all(&mut *conn)
    .await?)
}

// ── Akten anlegen und nachführen ─────────────────────────────────────────────────────────────

/// Legt für jeden nicht gelöschten eigenen Einsatz einer Org mit aktiver Kopplung eine Akte an
/// (Epoche 1, diese Instanz führt) und führt den Kopf lokaler Akten nach (Spec „Jeder Einsatz
/// einer gekoppelten Org hat eine Führungsakte“). Die Akte trägt die Kennung des Einsatzes, unter
/// der er auch gespiegelt wird (LLH-1641, E2); ein Spiegel bekommt keine eigene Akte, an ihm hängt
/// die des Führers. Ohne Schalter: nichts. Läuft beim Start, vor jeder Meldung und vor jedem Lesen
/// der Führung.
pub async fn ensure_akten(conn: &mut SqliteConnection) -> Result<(), AppError> {
    if !is_enabled_tx(conn).await? {
        return Ok(());
    }
    let ich = ich(conn).await?;
    let jetzt = crate::zeit::jetzt();
    // Ohne Demo- und Review-Einsätze: sie verlassen die Instanz nie (ADR-0158).
    const OHNE_AKTE: &str = concat!(
        "(e.geloescht_at IS NULL OR e.geloescht_at = '') AND e.spiegel = 0 AND ",
        crate::einsatz::verlaesst_instanz_sql!(),
        " AND NOT EXISTS (SELECT 1 FROM einsatz_fuehrung f WHERE f.einsatz_id = e.id) \
           AND EXISTS (SELECT 1 FROM instanz_kopplung_org o \
                       JOIN instanz_kopplung k ON k.id = o.kopplung_id \
                       WHERE o.org_id = e.org_id AND o.widerrufen_at IS NULL \
                         AND k.zustand IN ('angebahnt', 'aktiv'))"
    );
    // Kennung wie beim ersten Liefern (`spiegel::liefern::ensure_kennung`): mit Zufallsteil.
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE einsatz SET kennung = ? || '/' || id || '-' || lower(hex(randomblob(4))) \
         WHERE kennung IS NULL AND id IN (SELECT e.id FROM einsatz e WHERE {OHNE_AKTE})"
    )))
    .bind(&ich.kennung)
    .execute(&mut *conn)
    .await?;
    let neu: Vec<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "INSERT INTO einsatz_fuehrung (kennung, einsatz_id, org_id, nummer, bezeichnung, \
         stichwort, status, epoche_zaehler, epoche_instanz, fuehrer_kennung, fuehrer_name, art, \
         stand, geaendert_at) \
         SELECT e.kennung, e.id, e.org_id, e.einsatznummer_intern, e.bezeichnung, \
                e.stichwort, e.status, 1, ?, ?, ?, \
                CASE WHEN EXISTS (SELECT 1 FROM verwahrung_angenommen v WHERE v.einsatz_id = e.id) \
                     THEN 'verwahrung' ELSE 'angelegt' END, 0, ? \
         FROM einsatz e \
         WHERE {OHNE_AKTE} AND e.kennung IS NOT NULL \
           AND NOT EXISTS (SELECT 1 FROM einsatz_fuehrung f WHERE f.kennung = e.kennung) \
         RETURNING id"
    )))
    .bind(&ich.kennung)
    .bind(&ich.kennung)
    .bind(&ich.name)
    .bind(&jetzt)
    .fetch_all(&mut *conn)
    .await?;
    // Ein schon verwahrter Einsatz (Schalter erst danach eingeschaltet) bekommt die Art
    // `verwahrung` statt `angelegt` (LLH-1647, E1); den Verlauf davor kennt diese Instanz nicht.
    for id in neu {
        let mut a = load(conn, id).await?;
        save(conn, &mut a, true).await?;
        add_verlauf(
            conn,
            &a,
            VerlaufNeu {
                nach_name: &ich.name,
                ..VerlaufNeu::default()
            },
        )
        .await?;
    }
    // Kopf lokaler Akten nachführen: Den eigenen Einsatz bestimmt diese Instanz, und die Akte geht
    // mit neuem Stand hinaus; an einem Spiegel kommt der Kopf vom Führer und bleibt hier.
    #[allow(clippy::type_complexity)]
    let geaendert: Vec<(i64, Option<String>, String, Option<String>, String, bool)> =
        sqlx::query_as(
            "SELECT f.id, e.einsatznummer_intern, e.bezeichnung, e.stichwort, e.status, \
             e.spiegel = 0 FROM einsatz_fuehrung f JOIN einsatz e ON e.id = f.einsatz_id \
             WHERE f.nummer IS NOT e.einsatznummer_intern OR f.bezeichnung <> e.bezeichnung \
                OR f.stichwort IS NOT e.stichwort OR f.status <> e.status",
        )
        .fetch_all(&mut *conn)
        .await?;
    for (id, nummer, bezeichnung, stichwort, status, eigen) in geaendert {
        let mut a = load(conn, id).await?;
        a.nummer = nummer;
        a.bezeichnung = bezeichnung;
        a.stichwort = stichwort;
        a.status = status;
        save(conn, &mut a, eigen).await?;
    }
    Ok(())
}

/// Verwahrung (LLH-1647, E1): Diese Instanz hat den Spiegel `einsatz_id` zur Verwahrung
/// angenommen und führt ihn ab jetzt, mit der nächsten Epoche und der Art `verwahrung`. Läuft in
/// der Transaktion von `spiegel::lebensende::umwandeln`, solange der Spiegel noch steht: `save`
/// richtet ihn aus (`werde_fuehrer`, die Herkunft der Zeilen bleibt für einen Rückfall, E3).
/// Ohne Schalter, ohne Akte oder wenn diese Instanz schon führt: nichts (eine fehlende Akte legt
/// [`ensure_akten`] später mit der Art `verwahrung` an). Liefert, ob die Akte gewechselt hat.
pub async fn verwahren(conn: &mut SqliteConnection, einsatz_id: i64) -> Result<bool, AppError> {
    if !is_enabled_tx(conn).await? {
        return Ok(false);
    }
    let Some(mut a) = find_by_einsatz(conn, einsatz_id).await? else {
        return Ok(false);
    };
    let ich = ich(conn).await?;
    if a.fuehrer_kennung == ich.kennung {
        return Ok(false);
    }
    let mut bekannte = vec![a.epoche()];
    if let Some(offen) = a
        .offen
        .as_deref()
        .and_then(|o| serde_json::from_str::<super::austausch::AkteMeldung>(o).ok())
    {
        bekannte.push(offen.epoche);
    }
    let von = a.fuehrer_name.clone();
    a.set_epoche(&Epoche::naechste(&bekannte, &ich.kennung));
    a.fuehrer_kennung = ich.kennung.clone();
    a.fuehrer_name = ich.name.clone();
    a.set_art(FuehrungWechselArt::Verwahrung);
    a.erklaerung = None;
    a.beweis = None;
    a.offen = None;
    a.offen_bruch_at = None;
    a.abgabe_schluessel = None;
    a.anfrage_at = None;
    a.bruch_at = None;
    save(conn, &mut a, true).await?;
    add_verlauf(
        conn,
        &a,
        VerlaufNeu {
            von_name: Some(&von),
            nach_name: &ich.name,
            ..VerlaufNeu::default()
        },
    )
    .await?;
    Ok(true)
}

/// Grund einer Führung, die der Widerruf einer Kopplung zurückholt.
const GRUND_WIDERRUF: &str = "Kopplung widerrufen";

/// SQL-Ausdruck „Führung beendet“ über die Akte mit dem Alias `ef` (LLH-1850, Change
/// `cdel60wv-fuehrung-rueckholen-nach-widerruf`, D2): Der Einsatz liegt hier als Spiegel, und
/// zwar über eine widerrufene Zuordnung einer Standardkopplung zu der Instanz, die die Akte als
/// Führer nennt; eine geltende Zuordnung der Org zu ihr gibt es nicht. So bleibt ein Spiegel
/// stehen, wenn der Widerruf bei ausgeschaltetem Schalter kam (LLH-1704); ein Mensch holt ihn
/// zurück ([`zurueckholen`]). An die Zuordnung des Spiegels gebunden, damit eine alte, fremde
/// Kopplung zum Führer nicht zählt, wenn der Einsatz über einen Hub kommt (Review LLH-1850). Den
/// Verweis lässt `spiegel::fuehrung::richte_aus` dafür stehen. Der Einsatzkopf (`einsatz::repo`,
/// `fuehrung_spalten!`) und [`find_fuehrung_beendet`] lesen denselben Ausdruck. Eine unbekannte
/// Art zählt nicht (wie `KopplungZeile::art`: vor Ort).
macro_rules! fuehrung_beendet_sql {
    () => {
        "(ef.fuehrer_kennung <> (SELECT kennung FROM instanz_identitaet) \
          AND EXISTS (SELECT 1 FROM einsatz_spiegel bsp \
              JOIN instanz_kopplung_org bo ON bo.id = bsp.kopplung_org_id \
              JOIN instanz_kopplung bk ON bk.id = bo.kopplung_id \
              WHERE bsp.einsatz_id = ef.einsatz_id AND bk.gegenueber_kennung = ef.fuehrer_kennung \
              AND bo.widerrufen_at IS NOT NULL AND bk.art = 'standard') \
          AND NOT EXISTS (SELECT 1 FROM instanz_kopplung_org bo \
              JOIN instanz_kopplung bk ON bk.id = bo.kopplung_id \
              WHERE bo.org_id = ef.org_id AND bk.gegenueber_kennung = ef.fuehrer_kennung \
              AND bo.widerrufen_at IS NULL))"
    };
}
pub(crate) use fuehrung_beendet_sql;

/// Die beendete Kopplung zur Führung einer Akte ([`fuehrung_beendet_sql`]).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FuehrungBeendet {
    /// Org-Schlüssel der widerrufenen Zuordnung des Spiegels, wie [`list_orgs_der_kopplung`] ihn
    /// bildet; er steht in der Erklärung des Zurückholens.
    pub org_schluessel: String,
    /// Ihr Widerruf (UTC): die Bruchstelle des Zurückholens (D5).
    pub widerrufen_at: String,
}

/// Die beendete Kopplung zur Führung der Akte `akte_id`, oder `None`, wenn die Akte diese Instanz
/// nennt, ihr Führer noch zugeordnet ist oder der Einsatz nicht über eine widerrufene
/// Standard-Zuordnung zu ihm gespiegelt wurde.
pub async fn find_fuehrung_beendet(
    conn: &mut SqliteConnection,
    akte_id: i64,
) -> Result<Option<FuehrungBeendet>, AppError> {
    let zeile: Option<(String, String)> = sqlx::query_as(concat!(
        "SELECT CASE WHEN k.richtung = 'meldet_sich' THEN o.fremde_org_kennung \
                ELSE (SELECT kennung FROM instanz_identitaet) || '/' || o.org_id END, \
                o.widerrufen_at \
         FROM einsatz_fuehrung ef \
         JOIN einsatz_spiegel sp ON sp.einsatz_id = ef.einsatz_id \
         JOIN instanz_kopplung_org o ON o.id = sp.kopplung_org_id \
         JOIN instanz_kopplung k ON k.id = o.kopplung_id \
         WHERE ef.id = ? AND ",
        fuehrung_beendet_sql!()
    ))
    .bind(akte_id)
    .fetch_optional(&mut *conn)
    .await?;
    Ok(
        zeile.map(|(org_schluessel, widerrufen_at)| FuehrungBeendet {
            org_schluessel,
            widerrufen_at,
        }),
    )
}

/// Ob die Org eine geltende Zuordnung zur Instanz `kennung` hat, gleich welcher Kopplung.
pub async fn is_zugeordnet(
    conn: &mut SqliteConnection,
    org_id: i64,
    kennung: &str,
) -> Result<bool, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM instanz_kopplung_org o \
         JOIN instanz_kopplung k ON k.id = o.kopplung_id \
         WHERE o.org_id = ? AND k.gegenueber_kennung = ? AND o.widerrufen_at IS NULL)",
    )
    .bind(org_id)
    .bind(kennung)
    .fetch_one(&mut *conn)
    .await?)
}

/// Die Erklärung ohne Beweis, mit der diese Instanz eine Akte von ihrem Führer zurückholt (beim
/// Widerruf oder durch einen Menschen, D3): Andere meldende Seiten sehen daran, dass sich die
/// Übernahme nicht gegen sie richtet, und halten sie ohne Alarm offen (Change
/// `d12cmcx1-hub-epoche-gegen-dritten`, D2).
pub fn erklaerung_zurueck(
    a: &AkteZeile,
    ich: &Ich,
    org_schluessel: &str,
    grund: &str,
    unterzeichner: &str,
) -> super::erklaerung::NotuebernahmeErklaerung {
    let alt = a.epoche();
    super::erklaerung::NotuebernahmeErklaerung {
        typ: super::erklaerung::TYP_NOTUEBERNAHME.into(),
        einsatz: a.kennung.clone(),
        org: org_schluessel.to_string(),
        epoche_neu: Epoche::naechste([&alt], &ich.kennung),
        epoche_alt: alt,
        fuehrer_alt: a.fuehrer_kennung.clone(),
        fuehrer_neu: ich.kennung.clone(),
        grund: grund.to_string(),
        zeitpunkt: crate::zeit::jetzt(),
        unterzeichner: unterzeichner.to_string(),
    }
}

/// Wie diese Instanz eine Akte zurückholt ([`zurueckholen`]).
pub struct Rueckholung<'a> {
    /// Aus [`erklaerung_zurueck`]; ihre neue Epoche gilt.
    pub erklaerung: &'a super::erklaerung::NotuebernahmeErklaerung,
    /// Der Text der Erklärung, wie er in die Akte geht.
    pub text: String,
    /// Wer zurückholt (Verlauf); `None` beim Widerruf.
    pub wer: Option<&'a str>,
    pub bruch_at: String,
}

/// Diese Instanz führt die Akte ab jetzt selbst (Art Notübernahme, Erklärung ohne Beweis), räumt
/// Offenes ab, speichert (der Spiegel wird schreibbar) und schreibt den Verlauf. Gemeinsamer Weg
/// von [`release_nach_widerruf`] und `dienst::zurueckholen` (LLH-1850, D3).
pub async fn zurueckholen(
    conn: &mut SqliteConnection,
    a: &mut AkteZeile,
    ich: &Ich,
    r: Rueckholung<'_>,
) -> Result<(), AppError> {
    let von = a.fuehrer_name.clone();
    a.set_epoche(&r.erklaerung.epoche_neu);
    a.fuehrer_kennung = ich.kennung.clone();
    a.fuehrer_name = ich.name.clone();
    a.set_art(FuehrungWechselArt::Notuebernahme);
    a.erklaerung = Some(r.text);
    a.beweis = None;
    a.offen = None;
    a.offen_bruch_at = None;
    a.abgabe_schluessel = None;
    a.anfrage_at = None;
    a.bruch_at = Some(r.bruch_at);
    save(conn, a, true).await?;
    add_verlauf(
        conn,
        a,
        VerlaufNeu {
            von_name: Some(&von),
            nach_name: &ich.name,
            wer: r.wer,
            grund: Some(&r.erklaerung.grund),
            bruch_at: a.bruch_at.as_deref(),
            ..VerlaufNeu::default()
        },
    )
    .await
}

/// Nach dem Widerruf einer Org-Zuordnung (hier oder vom Gegenüber): lokale Einsätze der Org, die
/// dieses Gegenüber führt, holt diese Instanz mit der nächsten Epoche zurück. Sonst bliebe ein Einsatz
/// gesperrt, ohne dass ihn jemand übergeben oder zurückholen kann (Review LLH-1491). Gibt die
/// Einsätze zurück, deren Akte sich geändert hat; der Aufrufer meldet ihren Kopf nach dem Commit.
/// Ohne Schalter holt sie nichts zurück (LLH-1704): Die Führung ist dann eingefroren
/// (`src/AGENTS.md`, „Backend — Instanzkopplung (LLH-1490)“; LLH-1641, E8). `save` richtete den
/// Spiegel nicht aus, die Akte widerspräche dem Einsatz, und das nächste Einschalten machte ihn
/// beim Start schreibbar; solche Einsätze bleiben Spiegel, bis ein Mensch sie zurückholt
/// (`dienst::zurueckholen`, LLH-1850, ADR-0043). Offene Übernahmen verfallen auch ohne Schalter:
/// Dort führt diese Instanz ohnehin, und nach dem Einschalten stünden sie als Konflikt da, dem
/// niemand mehr widersprechen kann.
///
/// Akten ohne lokalen Einsatz, die dieses Gegenüber führt, löscht sie und vermerkt ihr Ende
/// (LLH-1699, D5): Über das Gegenüber ist der Einsatz nicht mehr zu erreichen, und weitere
/// meldende Seiten der Org erfahren es über den Vermerk. Eine neue Zuordnung bringt die Akten
/// zurück ([`renew_stand_der_org`] beim Gegenüber). Auch das nur mit Schalter: Ohne ihn bleibt
/// der Stand der Akten, wie er ist.
///
/// `org_schluessel` ist der Schlüssel der Org an der widerrufenen Kopplung, wie
/// [`list_orgs_der_kopplung`] ihn bildet; er steht in der Erklärung, die die Akte danach trägt.
pub async fn release_nach_widerruf(
    conn: &mut SqliteConnection,
    org_id: i64,
    org_schluessel: &str,
    gegenueber_kennung: &str,
) -> Result<Vec<i64>, AppError> {
    let mut einsaetze = Vec::new();
    let enabled = is_enabled_tx(conn).await?;
    if enabled {
        let ohne_spiegel: Vec<AkteZeile> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {SPALTEN} FROM einsatz_fuehrung WHERE org_id = ? AND fuehrer_kennung = ? \
             AND einsatz_id IS NULL ORDER BY id"
        )))
        .bind(org_id)
        .bind(gegenueber_kennung)
        .fetch_all(&mut *conn)
        .await?;
        for a in &ohne_spiegel {
            delete_ohne_spiegel(conn, a).await?;
        }
    }
    let ids: Vec<i64> = sqlx::query_scalar(
        "SELECT id FROM einsatz_fuehrung WHERE org_id = ? AND fuehrer_kennung = ? \
         AND einsatz_id IS NOT NULL",
    )
    .bind(org_id)
    .bind(gegenueber_kennung)
    .fetch_all(&mut *conn)
    .await?;
    // Offene Übernahmen dieses Gegenübers verfallen mit der Kopplung. Ein Konflikt (die Akte eines
    // Hubs nennt einen Dritten) verfällt, wenn ein Hub widerrufen wird und kein verbleibender Hub
    // den Dritten ist: Ohne den Hub kommt keine Akte mehr, die ihn ersetzen oder abräumen ließe
    // (Change `faq7l7m4-zwei-elw-unterlegene-seite`, D6).
    let war_hub: bool = sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM instanz_kopplung WHERE gegenueber_kennung = ? \
         AND richtung = 'meldet_sich')",
    )
    .bind(gegenueber_kennung)
    .fetch_one(&mut *conn)
    .await?;
    let hubs = list_hubs(conn, org_id).await?;
    let kandidaten: Vec<(i64, Option<String>)> = sqlx::query_as(
        "SELECT id, json_extract(offen, '$.fuehrer') FROM einsatz_fuehrung \
         WHERE org_id = ? AND offen IS NOT NULL",
    )
    .bind(org_id)
    .fetch_all(&mut *conn)
    .await?;
    // Eine offene Übernahme kommt immer von einem Hub: nur sein Widerruf räumt sie ab. Die Liste
    // steht fest, bevor geschrieben wird (kein Iterator mit Leihgaben über ein `await`).
    let mut offene: Vec<i64> = Vec::new();
    for (id, fuehrer) in kandidaten {
        let fuehrer = fuehrer.unwrap_or_default();
        if war_hub && (fuehrer == gegenueber_kennung || !hubs.contains(&fuehrer)) {
            offene.push(id);
        }
    }
    for id in offene {
        let mut a = load(conn, id).await?;
        a.offen = None;
        a.offen_bruch_at = None;
        save(conn, &mut a, true).await?;
        einsaetze.extend(a.einsatz_id);
    }
    if ids.is_empty() || !enabled {
        return Ok(einsaetze);
    }
    let ich = ich(conn).await?;
    for id in ids {
        let mut a = load(conn, id).await?;
        // Unterschrieben hat niemand.
        let erklaerung = erklaerung_zurueck(&a, &ich, org_schluessel, GRUND_WIDERRUF, "");
        zurueckholen(
            conn,
            &mut a,
            &ich,
            Rueckholung {
                text: erklaerung.to_text(),
                erklaerung: &erklaerung,
                wer: None,
                bruch_at: crate::zeit::jetzt(),
            },
        )
        .await?;
        einsaetze.extend(a.einsatz_id);
    }
    einsaetze.sort_unstable();
    einsaetze.dedup();
    Ok(einsaetze)
}

/// Neue Org-Zuordnung an einer Kopplung: die vorhandenen Akten der Org bekommen einen frischen
/// Stand. Der Stand der Kopplung (`fuehrung_gesendet_bis`) kann schon über ihnen liegen, etwa nach
/// Widerruf und erneuter Zuordnung oder wenn die Org schon an einer anderen Kopplung hängt; dann
/// gingen sie nie hinaus (CodeRabbit-Review LLH-1491). Ein frischer Stand schickt sie auch an
/// andere Kopplungen erneut, was dort nichts ändert.
pub async fn renew_stand_der_org(conn: &mut SqliteConnection, org_id: i64) -> Result<(), AppError> {
    let ids: Vec<i64> =
        sqlx::query_scalar("SELECT id FROM einsatz_fuehrung WHERE org_id = ? ORDER BY stand, id")
            .bind(org_id)
            .fetch_all(&mut *conn)
            .await?;
    for id in ids {
        let stand = next_stand(conn).await?;
        sqlx::query("UPDATE einsatz_fuehrung SET stand = ? WHERE id = ?")
            .bind(stand)
            .bind(id)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

// ── Gegenüber ────────────────────────────────────────────────────────────────────────────────

/// Ein Gegenüber, an das die Führung einer Akte gehen kann: eine aktive Kopplung, in der die Org
/// der Akte zugeordnet ist.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub struct FuehrungGegenueber {
    pub kopplung_id: i64,
    pub kennung: String,
    pub name: String,
    pub richtung: InstanzKopplungRichtung,
    /// Art der Kopplung (LLH-1497).
    pub art: crate::instanz::InstanzKopplungArt,
    /// Nach welcher Regel die Führung zu diesem Gegenüber wechselt (LLH-1678, design.md D1).
    pub wechsel: crate::instanz::Wechselregel,
    /// Warum die Führung zu diesem Gegenüber nicht wechselt: bei `gesperrt` braucht die
    /// Gegenstelle ein Update, sonst hat sie die Führung je Einsatz aus (LLH-2487).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wechsel_grund: Option<String>,
    /// Schalterstand der Führung je Einsatz beim Gegenüber aus seiner letzten Meldung (LLH-2487).
    /// Fehlt = unbekannt (ein älterer Stand nennt ihn nicht); sperrt dann nichts.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fuehrung_an: Option<bool>,
    /// Org-Schlüssel der Akte auf der Leitung (die Org der erreichten Seite).
    #[serde(skip)]
    pub org_schluessel: String,
}

/// Die Hubs einer Org: Gegenüber, bei denen sich diese Instanz meldet, und gleichrangige
/// Gegenstellen einer Direktkopplung (LLH-1678, design.md D1). Nur von ihnen kommt eine Akte, die
/// eine offene Übernahme auslöst; ob sie ein Konflikt ist, misst `austausch::ist_konflikt` an
/// ihnen.
pub async fn list_hubs(conn: &mut SqliteConnection, org_id: i64) -> Result<Vec<String>, AppError> {
    Ok(list_gegenueber(conn, org_id)
        .await?
        .into_iter()
        .filter(FuehrungGegenueber::is_hub)
        .map(|g| g.kennung)
        .collect())
}

impl FuehrungGegenueber {
    /// Ob eine Übernahme durch dieses Gegenüber hier ein Mensch entscheidet (siehe [`list_hubs`]).
    pub fn is_hub(&self) -> bool {
        self.richtung == InstanzKopplungRichtung::MeldetSich
            || self.wechsel == crate::instanz::Wechselregel::Gleichrangig
    }
}

/// Die Gegenüber einer Org (aktive Kopplungen mit gültiger Zuordnung).
pub async fn list_gegenueber(
    conn: &mut SqliteConnection,
    org_id: i64,
) -> Result<Vec<FuehrungGegenueber>, AppError> {
    let ich = ich(conn).await?;
    #[allow(clippy::type_complexity)]
    let rows: Vec<(
        i64,
        String,
        String,
        String,
        String,
        String,
        Option<i64>,
        Option<bool>,
    )> = sqlx::query_as(
        "SELECT k.id, k.gegenueber_kennung, k.gegenueber_name, k.richtung, \
                CASE WHEN k.richtung = 'meldet_sich' THEN o.fremde_org_kennung \
                     ELSE ? || '/' || o.org_id END, k.art, k.gegenueber_protokoll, \
                k.gegenueber_fuehrung_an \
         FROM instanz_kopplung_org o JOIN instanz_kopplung k ON k.id = o.kopplung_id \
         WHERE o.org_id = ? AND o.widerrufen_at IS NULL AND k.zustand = 'aktiv' \
         ORDER BY k.id",
    )
    .bind(&ich.kennung)
    .bind(org_id)
    .fetch_all(&mut *conn)
    .await?;
    Ok(rows
        .into_iter()
        .filter_map(
            |(
                kopplung_id,
                kennung,
                name,
                richtung,
                org_schluessel,
                art,
                protokoll,
                fuehrung_an,
            )| {
                let art = crate::instanz::InstanzKopplungArt::parse(&art)
                    .unwrap_or(crate::instanz::InstanzKopplungArt::VorOrt);
                let wechsel = crate::instanz::wechselregel(art, protokoll);
                let wechsel_grund = if wechsel == crate::instanz::Wechselregel::Gesperrt {
                    Some(crate::instanz::update_hinweis(&name))
                } else if fuehrung_an == Some(false) {
                    Some(crate::instanz::fuehrung_aus_hinweis(&name))
                } else {
                    None
                };
                Some(FuehrungGegenueber {
                    kopplung_id,
                    richtung: InstanzKopplungRichtung::parse(&richtung)?,
                    art,
                    wechsel,
                    wechsel_grund,
                    fuehrung_an,
                    kennung,
                    name,
                    org_schluessel,
                })
            },
        )
        .collect())
}

/// Org-Zuordnungen einer Kopplung: lokale Org und Org-Schlüssel auf der Leitung (immer der der
/// erreichten Seite, wie bei den Orgs der Meldung).
pub async fn list_orgs_der_kopplung(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    richtung: InstanzKopplungRichtung,
) -> Result<Vec<(i64, String)>, AppError> {
    let ich = ich(conn).await?;
    Ok(sqlx::query_as(
        "SELECT org_id, CASE WHEN ? THEN fremde_org_kennung ELSE ? || '/' || org_id END \
         FROM instanz_kopplung_org WHERE kopplung_id = ? AND widerrufen_at IS NULL ORDER BY id",
    )
    .bind(richtung == InstanzKopplungRichtung::MeldetSich)
    .bind(&ich.kennung)
    .bind(kopplung_id)
    .fetch_all(&mut *conn)
    .await?)
}

/// Akten der Orgs `org_ids` mit Stand über `ab`, nach Stand.
pub async fn list_zu_senden(
    conn: &mut SqliteConnection,
    org_ids: &[i64],
    ab: i64,
    max: usize,
) -> Result<Vec<AkteZeile>, AppError> {
    if org_ids.is_empty() {
        return Ok(Vec::new());
    }
    let platz = vec!["?"; org_ids.len()].join(", ");
    let sql = format!(
        "SELECT {SPALTEN} FROM einsatz_fuehrung WHERE org_id IN ({platz}) AND stand > ? \
         ORDER BY stand LIMIT ?"
    );
    let mut q = sqlx::query_as::<_, AkteZeile>(sqlx::AssertSqlSafe(sql));
    for id in org_ids {
        q = q.bind(id);
    }
    Ok(q.bind(ab).bind(max as i64).fetch_all(&mut *conn).await?)
}

/// Stände des Austauschs an der Kopplung; jeder wandert nur vorwärts.
pub async fn save_kopplung_staende(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    gesendet_bis: Option<i64>,
    empfangen_bis: Option<i64>,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE instanz_kopplung SET \
         fuehrung_gesendet_bis = MAX(fuehrung_gesendet_bis, COALESCE(?, fuehrung_gesendet_bis)), \
         fuehrung_empfangen_bis = MAX(fuehrung_empfangen_bis, COALESCE(?, fuehrung_empfangen_bis)) \
         WHERE id = ?",
    )
    .bind(gesendet_bis)
    .bind(empfangen_bis)
    .bind(kopplung_id)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Setzt `fuehrung_gesendet_bis` auch nach unten: Die Quittung des Gegenübers liegt unter dem,
/// was es schon bestätigt hatte, es wurde also zurückgespielt und hat Akten verloren
/// (LLH-1708, design.md D2). Alles darüber geht mit der nächsten Meldung erneut.
pub async fn reset_gesendet_bis(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    bis: i64,
) -> Result<(), AppError> {
    sqlx::query("UPDATE instanz_kopplung SET fuehrung_gesendet_bis = ? WHERE id = ?")
        .bind(bis)
        .bind(kopplung_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Akten der Orgs `org_ids` mit Stand über `ab` bekommen einen frischen Stand, in der Reihenfolge
/// ihres Stands (LLH-1708, design.md D3). Wie bei [`renew_stand_der_org`] gehen sie damit auch an
/// andere Kopplungen erneut, was dort nichts ändert.
pub async fn renew_stand_ueber(
    conn: &mut SqliteConnection,
    org_ids: &[i64],
    ab: i64,
) -> Result<(), AppError> {
    if org_ids.is_empty() {
        return Ok(());
    }
    let platz = vec!["?"; org_ids.len()].join(", ");
    let sql = format!(
        "SELECT id FROM einsatz_fuehrung WHERE org_id IN ({platz}) AND stand > ? ORDER BY stand, id"
    );
    let mut q = sqlx::query_scalar::<_, i64>(sqlx::AssertSqlSafe(sql));
    for id in org_ids {
        q = q.bind(id);
    }
    let ids = q.bind(ab).fetch_all(&mut *conn).await?;
    for id in ids {
        let stand = next_stand(conn).await?;
        sqlx::query("UPDATE einsatz_fuehrung SET stand = ? WHERE id = ?")
            .bind(stand)
            .bind(id)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

/// `(gesendet_bis, empfangen_bis)` einer Kopplung.
pub async fn load_kopplung_staende(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
) -> Result<(i64, i64), AppError> {
    Ok(sqlx::query_as(
        "SELECT fuehrung_gesendet_bis, fuehrung_empfangen_bis FROM instanz_kopplung WHERE id = ?",
    )
    .bind(kopplung_id)
    .fetch_one(&mut *conn)
    .await?)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Diese Instanz meldet sich bei „Hub Nord“ (Kennung `hub`), Org 1 ↔ `hub/1`.
    pub(crate) async fn gekoppelt(pool: &sqlx::SqlitePool) {
        org(pool).await;
        crate::instanz::identitaet::load_or_create(pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
             gegenueber_name, richtung, gegenueber_adresse, zustand) \
             VALUES (1, 'hub', 's', 'Hub Nord', 'meldet_sich', 'http://127.0.0.1:1', 'aktiv')",
        )
        .execute(pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, \
             fremde_org_name) VALUES (1, 1, 'hub/1', 'Hub-Org')",
        )
        .execute(pool)
        .await
        .unwrap();
    }

    async fn org(pool: &sqlx::SqlitePool) {
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(pool)
            .await
            .unwrap();
    }

    pub(crate) async fn einsatz(pool: &sqlx::SqlitePool, bezeichnung: &str) -> i64 {
        org(pool).await;
        sqlx::query_scalar("INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, ?) RETURNING id")
            .bind(bezeichnung)
            .fetch_one(pool)
            .await
            .unwrap()
    }

    async fn akten(pool: &sqlx::SqlitePool) -> Vec<AkteZeile> {
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {SPALTEN} FROM einsatz_fuehrung ORDER BY id"
        )))
        .fetch_all(pool)
        .await
        .unwrap()
    }

    pub(crate) async fn ensure(pool: &sqlx::SqlitePool) {
        let mut conn = pool.acquire().await.unwrap();
        ensure_akten(&mut conn).await.unwrap();
    }

    async fn ist_spiegel(pool: &sqlx::SqlitePool, id: i64) -> bool {
        sqlx::query_scalar("SELECT spiegel FROM einsatz WHERE id = ?")
            .bind(id)
            .fetch_one(pool)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn schalter_aus_legt_nichts_an() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        einsatz(&pool, "Lage").await;
        ensure(&pool).await;
        assert!(akten(&pool).await.is_empty());
    }

    #[tokio::test]
    async fn einsatz_einer_gekoppelten_org_bekommt_eine_akte_mit_epoche_eins() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        super::super::save_schalter(&pool, true).await.unwrap();
        let id = einsatz(&pool, "Lage").await;
        let geloescht = einsatz(&pool, "Weg").await;
        sqlx::query("UPDATE einsatz SET geloescht_at = '2026-11-01 00:00:00' WHERE id = ?")
            .bind(geloescht)
            .execute(&pool)
            .await
            .unwrap();
        ensure(&pool).await;
        let a = akten(&pool).await;
        assert_eq!(a.len(), 1, "gelöschter Einsatz ohne Akte");
        let mut conn = pool.acquire().await.unwrap();
        let ich = ich(&mut conn).await.unwrap();
        assert_eq!(a[0].einsatz_id, Some(id));
        assert!(
            a[0].kennung.starts_with(&format!("{}/{id}-", ich.kennung)),
            "Kennung mit Zufallsteil, damit eine wieder vergebene Einsatz-ID keine alte Akte trifft"
        );
        assert_eq!(a[0].epoche(), Epoche::neu(1, &ich.kennung));
        assert_eq!(a[0].fuehrer_kennung, ich.kennung);
        assert!(a[0].stand > 0);
        assert_eq!(list_verlauf(&mut conn, a[0].id).await.unwrap().len(), 1);
        drop(conn);
        ensure(&pool).await;
        assert_eq!(akten(&pool).await.len(), 1, "kein zweites Mal");
    }

    #[tokio::test]
    async fn einsatz_ohne_kopplung_bekommt_keine_akte() {
        let pool = crate::db::test_pool().await;
        super::super::save_schalter(&pool, true).await.unwrap();
        einsatz(&pool, "Lage").await;
        ensure(&pool).await;
        assert!(akten(&pool).await.is_empty());
    }

    #[tokio::test]
    async fn kopf_wird_nachgefuehrt_und_der_stand_steigt() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        super::super::save_schalter(&pool, true).await.unwrap();
        let id = einsatz(&pool, "Lage").await;
        ensure(&pool).await;
        let vorher = akten(&pool).await[0].stand;
        ensure(&pool).await;
        assert_eq!(
            akten(&pool).await[0].stand,
            vorher,
            "unverändert, kein Stand"
        );
        sqlx::query("UPDATE einsatz SET status = 'abgeschlossen' WHERE id = ?")
            .bind(id)
            .execute(&pool)
            .await
            .unwrap();
        ensure(&pool).await;
        let a = &akten(&pool).await[0];
        assert_eq!(a.status, "abgeschlossen");
        assert!(a.stand > vorher);
    }

    /// LLH-1641 (E1, E8): Die Akte entscheidet, der Spiegel folgt und sperrt; ohne Schalter bleibt
    /// der Stand eingefroren.
    #[tokio::test]
    async fn spiegel_folgt_der_akte_und_der_schalter_friert_ein() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        super::super::save_schalter(&pool, true).await.unwrap();
        let id = einsatz(&pool, "Lage").await;
        ensure(&pool).await;
        assert!(!ist_spiegel(&pool, id).await);
        let mut conn = pool.acquire().await.unwrap();
        let mut a = find_by_einsatz(&mut conn, id).await.unwrap().unwrap();
        a.fuehrer_kennung = "hub".into();
        a.fuehrer_name = "Hub Nord".into();
        save(&mut conn, &mut a, true).await.unwrap();
        drop(conn);
        assert!(ist_spiegel(&pool, id).await, "die Akte nennt den Hub");
        let (fremd, stand): (String, i64) = sqlx::query_as(
            "SELECT fremde_kennung, stand FROM einsatz_spiegel WHERE einsatz_id = ?",
        )
        .bind(id)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(fremd, a.kennung, "eine Kennung für Akte und Spiegel");
        assert_eq!(stand, 0, "der neue Führer liefert alles");
        let f = sqlx::query("UPDATE einsatz SET bezeichnung = 'anders' WHERE id = ?")
            .bind(id)
            .execute(&pool)
            .await
            .unwrap_err();
        assert!(
            f.to_string()
                .contains(crate::instanz::spiegel::SCHUTZ_NACHRICHT),
            "{f}"
        );
        let geladen = crate::einsatz::repo::laden(&pool, id).await.unwrap();
        assert_eq!(
            geladen.fuehrung.anzeige().map(|f| (f.fuehrend, f.bei)),
            Some((false, "Hub Nord".to_string()))
        );
        super::super::save_schalter(&pool, false).await.unwrap();
        assert!(ist_spiegel(&pool, id).await, "Schalter aus friert ein");
        assert_eq!(
            crate::einsatz::repo::laden(&pool, id)
                .await
                .unwrap()
                .fuehrung
                .anzeige(),
            None,
            "ohne Schalter keine Anzeige"
        );
        sqlx::query("UPDATE einsatz_fuehrung SET fuehrer_kennung = (SELECT kennung FROM instanz_identitaet)")
            .execute(&pool)
            .await
            .unwrap();
        super::super::save_schalter(&pool, true).await.unwrap();
        assert!(
            !ist_spiegel(&pool, id).await,
            "die Akte nennt wieder diese Instanz"
        );
    }

    #[tokio::test]
    async fn neue_zuordnung_schickt_vorhandene_akten_der_org_erneut() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        super::super::save_schalter(&pool, true).await.unwrap();
        einsatz(&pool, "Lage").await;
        ensure(&pool).await;
        let mut conn = pool.acquire().await.unwrap();
        // Alles bis zum jetzigen Stand ist gesendet; dann Widerruf und neue Zuordnung der Org.
        let bis: i64 = sqlx::query_scalar("SELECT fuehrung_stand FROM instanz_identitaet")
            .fetch_one(&mut *conn)
            .await
            .unwrap();
        save_kopplung_staende(&mut conn, 1, Some(bis), None)
            .await
            .unwrap();
        let alt: i64 = sqlx::query_scalar("SELECT id FROM instanz_kopplung_org")
            .fetch_one(&mut *conn)
            .await
            .unwrap();
        crate::instanz::repo::org_widerrufen(&mut conn, alt, None, "2026-11-10 10:00:00", true)
            .await
            .unwrap();
        assert!(list_zu_senden(&mut conn, &[1], bis, 50)
            .await
            .unwrap()
            .is_empty());
        crate::instanz::repo::create_org_zuordnung(&mut conn, 1, 1, "hub/1", "Hub-Org", None, true)
            .await
            .unwrap();
        assert_eq!(
            list_zu_senden(&mut conn, &[1], bis, 50)
                .await
                .unwrap()
                .len(),
            1,
            "die Akte der wieder zugeordneten Org geht hinaus"
        );
    }

    #[tokio::test]
    async fn widerruf_nennt_die_einsaetze_die_er_freigibt() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        super::super::save_schalter(&pool, true).await.unwrap();
        let gefuehrt = einsatz(&pool, "Beim Hub").await;
        einsatz(&pool, "Hier").await;
        ensure(&pool).await;
        let mut conn = pool.acquire().await.unwrap();
        let mut a = find_by_einsatz(&mut conn, gefuehrt).await.unwrap().unwrap();
        a.fuehrer_kennung = "hub".into();
        a.fuehrer_name = "Hub Nord".into();
        save(&mut conn, &mut a, true).await.unwrap();
        let zeile: i64 = sqlx::query_scalar("SELECT id FROM instanz_kopplung_org")
            .fetch_one(&mut *conn)
            .await
            .unwrap();
        let w = crate::instanz::repo::org_widerrufen(
            &mut conn,
            zeile,
            None,
            "2026-11-10 10:00:00",
            true,
        )
        .await
        .unwrap();
        assert_eq!(w, Some(vec![gefuehrt]), "nur der freigegebene Einsatz");
        let noch_mal = crate::instanz::repo::org_widerrufen(
            &mut conn,
            zeile,
            None,
            "2026-11-10 10:00:00",
            true,
        )
        .await
        .unwrap();
        assert_eq!(noch_mal, None, "schon widerrufen");
    }

    /// LLH-1704 (LLH-1641, E8): Ohne Schalter bleibt die Führung eingefroren, auch wenn die
    /// Kopplung widerrufen wird. Sonst nennte die Akte diese Instanz, während der Einsatz Spiegel
    /// bleibt, und das nächste Einschalten machte ihn beim Start schreibbar. Eine offene Übernahme
    /// des widerrufenen Hubs verfällt trotzdem: Sie stünde nach dem Einschalten als Konflikt da,
    /// dem niemand mehr widersprechen kann (ADR-0028).
    #[tokio::test]
    async fn widerruf_ohne_schalter_laesst_die_fuehrung_stehen_und_raeumt_offene_uebernahmen() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        super::super::save_schalter(&pool, true).await.unwrap();
        let gefuehrt = einsatz(&pool, "Beim Hub").await;
        let eigen = einsatz(&pool, "Hier").await;
        ensure(&pool).await;
        let mut conn = pool.acquire().await.unwrap();
        let mut a = find_by_einsatz(&mut conn, gefuehrt).await.unwrap().unwrap();
        a.fuehrer_kennung = "hub".into();
        a.fuehrer_name = "Hub Nord".into();
        save(&mut conn, &mut a, true).await.unwrap();
        // Am eigenen Einsatz wartet eine Übernahme des Hubs auf die Entscheidung.
        let mut b = find_by_einsatz(&mut conn, eigen).await.unwrap().unwrap();
        b.offen = Some(
            serde_json::to_string(&super::super::austausch::AkteMeldung {
                kennung: b.kennung.clone(),
                org: "hub/1".into(),
                nummer: None,
                bezeichnung: b.bezeichnung.clone(),
                stichwort: None,
                status: b.status.clone(),
                epoche: Epoche::neu(2, "hub"),
                fuehrer: "hub".into(),
                fuehrer_name: "Hub Nord".into(),
                art: "notuebernahme".into(),
                erklaerung: None,
                beweis: None,
                anfrage: false,
                offen: false,
                stand: 1,
                anfrage_abgelehnt: None,
                anfrage_abgelehnt_kennung: None,
                anfrage_kennung: None,
            })
            .unwrap(),
        );
        b.offen_bruch_at = Some("2026-11-10 09:00:00".into());
        save(&mut conn, &mut b, true).await.unwrap();
        drop(conn);
        assert!(ist_spiegel(&pool, gefuehrt).await);

        super::super::save_schalter(&pool, false).await.unwrap();
        let mut conn = pool.acquire().await.unwrap();
        let beim_hub = find_by_einsatz(&mut conn, gefuehrt).await.unwrap().unwrap();
        let hier = find_by_einsatz(&mut conn, eigen).await.unwrap().unwrap();
        let verlauf_vorher: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_fuehrung_verlauf")
                .fetch_one(&mut *conn)
                .await
                .unwrap();
        let zeile: i64 = sqlx::query_scalar("SELECT id FROM instanz_kopplung_org")
            .fetch_one(&mut *conn)
            .await
            .unwrap();
        let w = crate::instanz::repo::org_widerrufen(
            &mut conn,
            zeile,
            None,
            "2026-11-10 10:00:00",
            true,
        )
        .await
        .unwrap();
        assert_eq!(
            w,
            Some(vec![eigen]),
            "nur die offene Übernahme fällt, der Einsatz beim Hub wird nicht freigegeben"
        );
        assert_eq!(
            find_by_einsatz(&mut conn, gefuehrt).await.unwrap().unwrap(),
            beim_hub,
            "die Akte nennt weiter den Hub"
        );
        let hier_danach = find_by_einsatz(&mut conn, eigen).await.unwrap().unwrap();
        assert_eq!(
            (&hier_danach.offen, &hier_danach.offen_bruch_at),
            (&None, &None),
            "die offene Übernahme ist verfallen"
        );
        assert_eq!(
            (hier_danach.epoche(), &hier_danach.fuehrer_kennung),
            (hier.epoche(), &hier.fuehrer_kennung),
            "diese Instanz führt mit derselben Epoche weiter"
        );
        let verlauf: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_fuehrung_verlauf")
            .fetch_one(&mut *conn)
            .await
            .unwrap();
        assert_eq!(verlauf, verlauf_vorher, "kein Eintrag im Verlauf");
        drop(conn);

        super::super::save_schalter(&pool, true).await.unwrap();
        assert!(
            ist_spiegel(&pool, gefuehrt).await,
            "Einschalten macht den Spiegel nicht schreibbar"
        );
        assert!(!ist_spiegel(&pool, eigen).await);
        let mut conn = pool.acquire().await.unwrap();
        assert_eq!(
            find_by_einsatz(&mut conn, gefuehrt).await.unwrap().unwrap(),
            beim_hub,
            "auch das Einschalten ändert die Akte nicht"
        );
    }

    #[tokio::test]
    async fn der_stand_folgt_der_uhr_und_steigt_streng() {
        // LLH-1708, design.md D1: Nach dem Zurückspielen springt der Zähler über alles, was das
        // Gegenüber vor dem Ausfall quittiert haben kann.
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        let mut conn = pool.acquire().await.unwrap();
        let uhr = 1_800_000_000;
        assert_eq!(next_stand_um(&mut conn, uhr).await.unwrap(), uhr);
        assert_eq!(
            next_stand_um(&mut conn, uhr).await.unwrap(),
            uhr + 1,
            "zwei Vergaben in derselben Sekunde"
        );
        assert_eq!(
            next_stand_um(&mut conn, uhr + 100).await.unwrap(),
            uhr + 100
        );
        assert_eq!(
            next_stand_um(&mut conn, 5).await.unwrap(),
            uhr + 101,
            "eine Uhr, die zurückgeht, senkt nie"
        );
        let jetzt = chrono::Utc::now().timestamp();
        assert!(next_stand(&mut conn).await.unwrap() >= jetzt);
    }

    #[tokio::test]
    async fn gesendet_bis_laesst_sich_senken_der_rest_bleibt_monoton() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        let mut conn = pool.acquire().await.unwrap();
        save_kopplung_staende(&mut conn, 1, Some(50), Some(70))
            .await
            .unwrap();
        reset_gesendet_bis(&mut conn, 1, 20).await.unwrap();
        assert_eq!(load_kopplung_staende(&mut conn, 1).await.unwrap(), (20, 70));
        save_kopplung_staende(&mut conn, 1, Some(10), Some(30))
            .await
            .unwrap();
        assert_eq!(
            load_kopplung_staende(&mut conn, 1).await.unwrap(),
            (20, 70),
            "das gewöhnliche Speichern senkt nie"
        );
    }

    #[tokio::test]
    async fn raise_stand_hebt_und_senkt_nie() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        let mut conn = pool.acquire().await.unwrap();
        raise_stand(&mut conn, 500).await.unwrap();
        assert_eq!(load_stand(&mut conn).await.unwrap(), 500);
        raise_stand(&mut conn, 100).await.unwrap();
        assert_eq!(load_stand(&mut conn).await.unwrap(), 500);
    }

    #[tokio::test]
    async fn renew_stand_ueber_stempelt_nur_ueber_der_grenze_und_nur_die_genannten_orgs() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        super::super::save_schalter(&pool, true).await.unwrap();
        for b in ["A", "B", "C"] {
            einsatz(&pool, b).await;
        }
        ensure(&pool).await;
        let vorher = akten(&pool).await;
        let grenze = vorher[0].stand;
        let renew = |org: i64, ab: i64| {
            let pool = pool.clone();
            async move {
                let mut conn = pool.acquire().await.unwrap();
                renew_stand_ueber(&mut conn, &[org], ab).await.unwrap();
            }
        };
        renew(2, 0).await;
        assert_eq!(akten(&pool).await, vorher, "andere Org: nichts");
        renew(1, grenze).await;
        let nachher = akten(&pool).await;
        assert_eq!(nachher[0].stand, grenze, "bis zur Grenze bleibt");
        assert!(nachher[1].stand > vorher[2].stand);
        assert!(
            nachher[2].stand > nachher[1].stand,
            "die Reihenfolge der Stände bleibt"
        );
    }

    #[tokio::test]
    async fn stand_bleibt_monoton_wenn_die_juengste_akte_verschwindet() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        super::super::save_schalter(&pool, true).await.unwrap();
        let id = einsatz(&pool, "Lage").await;
        ensure(&pool).await;
        let alt = akten(&pool).await[0].stand;
        sqlx::query("DELETE FROM einsatz WHERE id = ?")
            .bind(id)
            .execute(&pool)
            .await
            .unwrap();
        einsatz(&pool, "Neu").await;
        ensure(&pool).await;
        assert!(akten(&pool).await[0].stand > alt);
    }

    /// Legt eine Akte an, die ein Gegenüber geliefert hat, ohne lokalen Spiegel.
    async fn fremde_akte(pool: &sqlx::SqlitePool, kennung: &str) -> i64 {
        org(pool).await;
        let ursprung = kennung.split('/').next().unwrap().to_string();
        let mut a = AkteZeile {
            id: 0,
            kennung: kennung.into(),
            einsatz_id: None,
            org_id: 1,
            nummer: None,
            bezeichnung: format!("Einsatz {kennung}"),
            stichwort: None,
            status: "abgeschlossen".into(),
            epoche_zaehler: 1,
            epoche_instanz: ursprung.clone(),
            fuehrer_kennung: ursprung.clone(),
            fuehrer_name: ursprung,
            art: "angelegt".into(),
            erklaerung: None,
            beweis: None,
            offen: None,
            offen_bruch_at: None,
            abgabe_schluessel: None,
            anfrage_at: None,
            bruch_at: None,
            stand: 0,
            geaendert_at: String::new(),
            anfrage_abgelehnt: None,
            anfrage_abgelehnt_kennung: None,
            anfrage_kennung: None,
        };
        let mut conn = pool.acquire().await.unwrap();
        insert_fremd(&mut conn, &mut a).await.unwrap();
        a.id
    }

    async fn gelistet(pool: &sqlx::SqlitePool) -> Vec<String> {
        let mut conn = pool.acquire().await.unwrap();
        list_fremde_der_org(&mut conn, 1)
            .await
            .unwrap()
            .into_iter()
            .map(|a| a.kennung)
            .collect()
    }

    // LLH-1675: Eine Akte steht unter „Einsätze beim Gegenüber“ nur, solange ihre Org in einer
    // aktiven Kopplung zugeordnet ist.
    #[tokio::test]
    async fn widerrufene_zuordnung_nimmt_die_akten_des_gegenuebers_aus_der_liste() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        fremde_akte(&pool, "hub/5-aa").await;
        assert_eq!(gelistet(&pool).await, vec!["hub/5-aa"]);
        sqlx::query("UPDATE instanz_kopplung_org SET widerrufen_at = '2026-11-10 10:00:00'")
            .execute(&pool)
            .await
            .unwrap();
        assert!(gelistet(&pool).await.is_empty(), "Zuordnung widerrufen");
    }

    #[tokio::test]
    async fn widerrufene_kopplung_nimmt_die_akten_des_gegenuebers_aus_der_liste() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        fremde_akte(&pool, "hub/5-aa").await;
        for zustand in ["widerrufen", "vom_gegenueber_widerrufen"] {
            sqlx::query("UPDATE instanz_kopplung SET zustand = ?")
                .bind(zustand)
                .execute(&pool)
                .await
                .unwrap();
            assert!(gelistet(&pool).await.is_empty(), "{zustand}");
        }
    }

    #[tokio::test]
    async fn akte_einer_dritten_instanz_bleibt_solange_die_org_gekoppelt_ist() {
        // Mehrere ELW an einem Hub: Die Akte von ELW 2 kommt über den Hub, ELW 2 ist hier nicht
        // gekoppelt. Sie zählt, solange die Org überhaupt aktiv zugeordnet ist.
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        fremde_akte(&pool, "elw2/9-bb").await;
        assert_eq!(gelistet(&pool).await, vec!["elw2/9-bb"]);
        sqlx::query("UPDATE instanz_kopplung_org SET widerrufen_at = '2026-11-10 10:00:00'")
            .execute(&pool)
            .await
            .unwrap();
        assert!(gelistet(&pool).await.is_empty());
    }

    #[tokio::test]
    async fn andere_kopplung_zum_ursprung_versteckt_keine_akte_der_gekoppelten_org() {
        // Review LLH-1675: Eine alte oder nur andere Orgs tragende Kopplung zur Ursprungs-Instanz
        // sagt nichts darüber, über welche Kopplung die Akte kam (die Herkunft ist nicht
        // gespeichert). Es zählt die Zuordnung der Org, wie beim Anlegen eigener Akten.
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        sqlx::query(
            "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
             gegenueber_name, richtung, gegenueber_adresse, zustand) \
             VALUES (2, 'elw2', 's2', 'ELW 2', 'meldet_sich', 'http://127.0.0.1:2', 'widerrufen')",
        )
        .execute(&pool)
        .await
        .unwrap();
        fremde_akte(&pool, "hub/5-aa").await;
        fremde_akte(&pool, "elw2/9-bb").await;
        let mut liste = gelistet(&pool).await;
        liste.sort();
        assert_eq!(liste, vec!["elw2/9-bb", "hub/5-aa"]);
    }
    // ── Akten ohne Spiegel (LLH-1699, Change `h7shm5au-loeschsignal-spiegellose-akten`) ──────

    async fn genannt(pool: &sqlx::SqlitePool, richtung: InstanzKopplungRichtung) -> Vec<String> {
        let mut conn = pool.acquire().await.unwrap();
        list_ohne_spiegel(&mut conn, 1, richtung, "hub")
            .await
            .unwrap()
    }

    async fn vermerke(pool: &sqlx::SqlitePool) -> Vec<String> {
        sqlx::query_scalar("SELECT kennung FROM fuehrung_loeschvermerk ORDER BY kennung")
            .fetch_all(pool)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn genannt_werden_akten_ohne_einsatz_einer_zugeordneten_org() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        fremde_akte(&pool, "hub/5-aa").await;
        fremde_akte(&pool, "elw2/9-bb").await;
        // Eine Akte mit lokalem Einsatz wird nie genannt: Ihr Ende kommt über den Spiegel.
        let e = einsatz(&pool, "Hier").await;
        sqlx::query("UPDATE einsatz SET kennung = 'hub/6-cc', spiegel = 1 WHERE id = ?")
            .bind(e)
            .execute(&pool)
            .await
            .unwrap();
        fremde_akte(&pool, "hub/6-cc").await;
        // Org 2 hängt an keiner Kopplung.
        sqlx::query("INSERT INTO organisation (id, name) VALUES (2, 'Andere')")
            .execute(&pool)
            .await
            .unwrap();
        let fremd = fremde_akte(&pool, "hub/7-dd").await;
        sqlx::query("UPDATE einsatz_fuehrung SET org_id = 2 WHERE id = ?")
            .bind(fremd)
            .execute(&pool)
            .await
            .unwrap();

        assert!(
            genannt(&pool, InstanzKopplungRichtung::MeldetSich)
                .await
                .is_empty(),
            "ohne Schalter nennt die Instanz nichts"
        );
        super::super::save_schalter(&pool, true).await.unwrap();
        assert_eq!(
            genannt(&pool, InstanzKopplungRichtung::MeldetSich).await,
            vec!["hub/5-aa", "elw2/9-bb"],
            "die meldende Seite nennt auch Akten Dritter"
        );
        assert_eq!(
            genannt(&pool, InstanzKopplungRichtung::WirdGemeldet).await,
            vec!["hub/5-aa"],
            "die erreichte Seite nennt nur Akten, die das Gegenüber führt"
        );
        // Eine überlange Kennung (nur von einer fehlerhaften Instanz) bleibt ungenannt: Sie
        // sprengte das Paket.
        let lang = format!("hub/{}", "ä".repeat(120));
        fremde_akte(&pool, &lang).await;
        assert_eq!(
            genannt(&pool, InstanzKopplungRichtung::MeldetSich).await,
            vec!["hub/5-aa", "elw2/9-bb"]
        );
        // Hängt die Org an einem zweiten Hub, nennt die meldende Seite einem Hub nur noch die
        // Akten, die er selbst führt.
        sqlx::query(
            "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
             gegenueber_name, richtung, gegenueber_adresse, zustand) \
             VALUES (2, 'hub2', 's2', 'Hub 2', 'meldet_sich', 'http://127.0.0.1:2', 'aktiv')",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, \
             fremde_org_name) VALUES (2, 1, 'hub2/1', 'Hub-2-Org')",
        )
        .execute(&pool)
        .await
        .unwrap();
        assert_eq!(
            genannt(&pool, InstanzKopplungRichtung::MeldetSich).await,
            vec!["hub/5-aa"],
            "an zwei Hubs nur die Akten des gefragten Hubs"
        );
        sqlx::query("DELETE FROM instanz_kopplung WHERE id = 2")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("UPDATE instanz_kopplung_org SET widerrufen_at = '2026-11-10 10:00:00'")
            .execute(&pool)
            .await
            .unwrap();
        assert!(
            genannt(&pool, InstanzKopplungRichtung::MeldetSich)
                .await
                .is_empty(),
            "widerrufene Zuordnung"
        );
    }

    fn gegenueber(kennung: &str, richtung: InstanzKopplungRichtung) -> FuehrungGegenueber {
        FuehrungGegenueber {
            kopplung_id: 0,
            kennung: kennung.into(),
            name: kennung.into(),
            richtung,
            art: crate::instanz::InstanzKopplungArt::Standard,
            wechsel: crate::instanz::Wechselregel::NachRichtung,
            wechsel_grund: None,
            fuehrung_an: None,
            org_schluessel: String::new(),
        }
    }

    #[test]
    fn ueber_das_ende_einer_akte_entscheidet_ihr_fuehrer_oder_der_einzige_hub() {
        use InstanzKopplungRichtung::{MeldetSich, WirdGemeldet};
        let ein_hub = [gegenueber("hub", MeldetSich)];
        let zwei_hubs = [
            gegenueber("hub", MeldetSich),
            gegenueber("hub2", MeldetSich),
        ];
        let elw = [
            gegenueber("elw1", WirdGemeldet),
            gegenueber("elw2", WirdGemeldet),
        ];
        // Der Führer selbst, in jeder Richtung und bei jeder Zahl von Hubs.
        assert!(is_gegenueber_zustaendig(WirdGemeldet, "elw1", "elw1", &elw));
        assert!(is_gegenueber_zustaendig(
            MeldetSich, "hub", "hub", &zwei_hubs
        ));
        // Akte eines Dritten: nur die meldende Seite, nur mit einem Hub.
        assert!(is_gegenueber_zustaendig(
            MeldetSich, "elw2", "hub", &ein_hub
        ));
        assert!(!is_gegenueber_zustaendig(
            MeldetSich, "elw2", "hub", &zwei_hubs
        ));
        assert!(!is_gegenueber_zustaendig(
            WirdGemeldet,
            "elw2",
            "elw1",
            &elw
        ));
        // Der Führer ist selbst ein Gegenüber der Org (diese Instanz meldet sich beim Hub und wird
        // von ihm erreicht): Über seine Akte entscheidet nur er, nicht der Hub.
        let hub_und_fuehrer = [gegenueber("hub", MeldetSich), gegenueber("x", WirdGemeldet)];
        assert!(!is_gegenueber_zustaendig(
            MeldetSich,
            "x",
            "hub",
            &hub_und_fuehrer
        ));
        assert!(is_gegenueber_zustaendig(
            WirdGemeldet,
            "x",
            "x",
            &hub_und_fuehrer
        ));
        assert!(is_gegenueber_zustaendig(
            MeldetSich,
            "elw9",
            "hub",
            &hub_und_fuehrer
        ));
    }

    #[tokio::test]
    async fn widerruf_loescht_und_vermerkt_die_akten_ohne_spiegel_des_gegenuebers() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        super::super::save_schalter(&pool, true).await.unwrap();
        let weg = fremde_akte(&pool, "hub/5-aa").await;
        // Die Akte eines Dritten, die über den Hub kam, bleibt.
        fremde_akte(&pool, "elw2/9-bb").await;
        // Eine Akte mit lokalem Einsatz, die das Gegenüber führt, holt der Widerruf zurück.
        let gefuehrt = einsatz(&pool, "Beim Hub").await;
        ensure(&pool).await;
        let mut conn = pool.acquire().await.unwrap();
        let mut a = find_by_einsatz(&mut conn, gefuehrt).await.unwrap().unwrap();
        let mit_einsatz = a.kennung.clone();
        a.fuehrer_kennung = "hub".into();
        a.fuehrer_name = "Hub Nord".into();
        save(&mut conn, &mut a, true).await.unwrap();
        sqlx::query(
            "INSERT INTO einsatz_fuehrung_verlauf (fuehrung_id, epoche_zaehler, epoche_instanz, \
             art, nach_name, at) VALUES (?, 1, 'hub', 'angelegt', 'Hub Nord', '2026-11-01 00:00:00')",
        )
        .bind(weg)
        .execute(&mut *conn)
        .await
        .unwrap();

        let einsaetze = release_nach_widerruf(&mut conn, 1, "hub/1", "hub")
            .await
            .unwrap();

        assert_eq!(einsaetze, vec![gefuehrt]);
        drop(conn);
        let rest: Vec<String> = akten(&pool).await.into_iter().map(|a| a.kennung).collect();
        assert_eq!(rest, vec!["elw2/9-bb".to_string(), mit_einsatz]);
        assert_eq!(vermerke(&pool).await, vec!["hub/5-aa"]);
        let verlauf: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM einsatz_fuehrung_verlauf WHERE fuehrung_id = ?",
        )
        .bind(weg)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(verlauf, 0, "der Verlauf geht mit der Akte");
    }

    /// LLH-1704: Ohne Schalter ist die Führung eingefroren; der Widerruf lässt auch die Akten
    /// ohne Spiegel stehen und vermerkt nichts.
    #[tokio::test]
    async fn widerruf_ohne_schalter_laesst_die_akten_ohne_spiegel_stehen() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        fremde_akte(&pool, "hub/5-aa").await;
        let mut conn = pool.acquire().await.unwrap();
        release_nach_widerruf(&mut conn, 1, "hub/1", "hub")
            .await
            .unwrap();
        drop(conn);
        let rest: Vec<String> = akten(&pool).await.into_iter().map(|a| a.kennung).collect();
        assert_eq!(rest, vec!["hub/5-aa".to_string()]);
        assert!(vermerke(&pool).await.is_empty());
    }

    #[tokio::test]
    async fn eine_akte_mit_einsatz_loescht_delete_ohne_spiegel_nicht() {
        let pool = crate::db::test_pool().await;
        gekoppelt(&pool).await;
        super::super::save_schalter(&pool, true).await.unwrap();
        let e = einsatz(&pool, "Hier").await;
        ensure(&pool).await;
        let mut conn = pool.acquire().await.unwrap();
        let a = find_by_einsatz(&mut conn, e).await.unwrap().unwrap();
        assert!(!delete_ohne_spiegel(&mut conn, &a).await.unwrap());
        drop(conn);
        assert_eq!(akten(&pool).await.len(), 1);
        assert!(vermerke(&pool).await.is_empty());
    }

    // ── Führung beendet (LLH-1850) ──────────────────────────────────────────────────────────

    /// Die Lage aus LLH-1850: Der Hub führt einen Einsatz, den diese Instanz spiegelt; bei
    /// ausgeschaltetem Schalter wird die Zuordnung um 10:00 widerrufen, dann wird der Schalter
    /// wieder eingeschaltet. Liefert Einsatz und Akte.
    pub(crate) async fn spiegel_ohne_kopplung(pool: &sqlx::SqlitePool) -> (i64, i64) {
        gekoppelt(pool).await;
        super::super::save_schalter(pool, true).await.unwrap();
        let e = einsatz(pool, "Beim Hub").await;
        ensure(pool).await;
        let mut conn = pool.acquire().await.unwrap();
        let mut a = find_by_einsatz(&mut conn, e).await.unwrap().unwrap();
        a.set_epoche(&Epoche::neu(3, "hub"));
        a.fuehrer_kennung = "hub".into();
        a.fuehrer_name = "Hub Nord".into();
        save(&mut conn, &mut a, true).await.unwrap();
        drop(conn);
        assert!(ist_spiegel(pool, e).await);
        super::super::save_schalter(pool, false).await.unwrap();
        widerrufen(pool, "2026-11-10 10:00:00").await;
        super::super::save_schalter(pool, true).await.unwrap();
        (e, a.id)
    }

    /// Widerruft alle geltenden Zuordnungen (durch das Gegenüber).
    pub(crate) async fn widerrufen(pool: &sqlx::SqlitePool, at: &str) {
        let mut conn = pool.acquire().await.unwrap();
        let zeilen: Vec<i64> =
            sqlx::query_scalar("SELECT id FROM instanz_kopplung_org WHERE widerrufen_at IS NULL")
                .fetch_all(&mut *conn)
                .await
                .unwrap();
        for z in zeilen {
            crate::instanz::repo::org_widerrufen(&mut conn, z, None, at, true)
                .await
                .unwrap();
        }
    }

    async fn beendet(pool: &sqlx::SqlitePool, akte: i64) -> Option<FuehrungBeendet> {
        let mut conn = pool.acquire().await.unwrap();
        find_fuehrung_beendet(&mut conn, akte).await.unwrap()
    }

    #[tokio::test]
    async fn widerruf_ohne_schalter_hinterlaesst_eine_beendete_fuehrung_mit_dem_widerruf() {
        let pool = crate::db::test_pool().await;
        let (e, akte) = spiegel_ohne_kopplung(&pool).await;
        assert!(
            ist_spiegel(&pool, e).await,
            "ohne Menschen bleibt der Spiegel"
        );
        assert_eq!(
            beendet(&pool, akte).await,
            Some(FuehrungBeendet {
                org_schluessel: "hub/1".into(),
                widerrufen_at: "2026-11-10 10:00:00".into(),
            })
        );
    }

    #[tokio::test]
    async fn eine_geltende_zuordnung_ist_keine_beendete_fuehrung() {
        let pool = crate::db::test_pool().await;
        let (_, akte) = spiegel_ohne_kopplung(&pool).await;
        // Neu gekoppelt: die alte Zuordnung bleibt widerrufen, eine neue gilt.
        sqlx::query(
            "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, \
             fremde_org_name) VALUES (1, 1, 'hub/1', 'Hub-Org')",
        )
        .execute(&pool)
        .await
        .unwrap();
        assert_eq!(beendet(&pool, akte).await, None);
        let mut conn = pool.acquire().await.unwrap();
        assert!(is_zugeordnet(&mut conn, 1, "hub").await.unwrap());
        assert!(!is_zugeordnet(&mut conn, 1, "elw").await.unwrap());
    }

    #[tokio::test]
    async fn eine_kopplung_vor_ort_ist_keine_beendete_fuehrung() {
        let pool = crate::db::test_pool().await;
        let (_, akte) = spiegel_ohne_kopplung(&pool).await;
        sqlx::query("UPDATE instanz_kopplung SET art = 'vor_ort'")
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(beendet(&pool, akte).await, None);
    }

    #[tokio::test]
    async fn ein_nie_gekoppelter_fuehrer_und_die_eigene_fuehrung_sind_nicht_beendet() {
        let pool = crate::db::test_pool().await;
        let (_, akte) = spiegel_ohne_kopplung(&pool).await;
        let mut conn = pool.acquire().await.unwrap();
        let mut a = load(&mut conn, akte).await.unwrap();
        a.fuehrer_kennung = "elw-dritter".into();
        save(&mut conn, &mut a, false).await.unwrap();
        assert_eq!(find_fuehrung_beendet(&mut conn, akte).await.unwrap(), None);
        a.fuehrer_kennung = ich(&mut conn).await.unwrap().kennung;
        save(&mut conn, &mut a, false).await.unwrap();
        assert_eq!(find_fuehrung_beendet(&mut conn, akte).await.unwrap(), None);
    }

    /// Review LLH-1850: Es zählt die Zuordnung, über die der Einsatz gespiegelt wurde, nicht eine
    /// spätere zum selben Führer.
    #[tokio::test]
    async fn es_zaehlt_die_zuordnung_des_spiegels() {
        let pool = crate::db::test_pool().await;
        let (_, akte) = spiegel_ohne_kopplung(&pool).await;
        // Erneut zugeordnet (mit anderem Schlüssel am Hub) und ohne Schalter wieder widerrufen.
        sqlx::query(
            "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, \
             fremde_org_name) VALUES (1, 1, 'hub/7', 'Hub-Org')",
        )
        .execute(&pool)
        .await
        .unwrap();
        super::super::save_schalter(&pool, false).await.unwrap();
        widerrufen(&pool, "2026-11-11 08:00:00").await;
        super::super::save_schalter(&pool, true).await.unwrap();
        assert_eq!(
            beendet(&pool, akte).await,
            Some(FuehrungBeendet {
                org_schluessel: "hub/1".into(),
                widerrufen_at: "2026-11-10 10:00:00".into(),
            })
        );
    }

    /// Review LLH-1850: Kommt der Spiegel über einen Hub (oder hängt er an keiner Zuordnung), zählt
    /// eine alte, widerrufene Standardkopplung zum Führer nicht.
    #[tokio::test]
    async fn eine_fremde_alte_zuordnung_zum_fuehrer_zaehlt_nicht() {
        let pool = crate::db::test_pool().await;
        let (e, akte) = spiegel_ohne_kopplung(&pool).await;
        sqlx::query("UPDATE einsatz_spiegel SET kopplung_org_id = NULL WHERE einsatz_id = ?")
            .bind(e)
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(beendet(&pool, akte).await, None);
        // Ein Hub, über den der Spiegel heute kommt: der Führer ist dort nicht zugeordnet.
        sqlx::query(
            "INSERT INTO instanz_kopplung (id, gegenueber_kennung, gegenueber_schluessel, \
             gegenueber_name, richtung, gegenueber_adresse, zustand) \
             VALUES (2, 'hub2', 's2', 'Hub Süd', 'meldet_sich', 'http://127.0.0.1:2', 'aktiv')",
        )
        .execute(&pool)
        .await
        .unwrap();
        let zeile: i64 = sqlx::query_scalar(
            "INSERT INTO instanz_kopplung_org (kopplung_id, org_id, fremde_org_kennung, \
             fremde_org_name) VALUES (2, 1, 'hub2/1', 'Hub-Org') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        sqlx::query("UPDATE einsatz_spiegel SET kopplung_org_id = ? WHERE einsatz_id = ?")
            .bind(zeile)
            .bind(e)
            .execute(&pool)
            .await
            .unwrap();
        assert_eq!(beendet(&pool, akte).await, None);
    }

    /// Das Einschalten lässt die widerrufene Zuordnung am Spiegel stehen (Review LLH-1850): Sie
    /// nennt die Gegenstelle im Hinweisband.
    #[tokio::test]
    async fn einschalten_laesst_die_widerrufene_zuordnung_am_spiegel() {
        let pool = crate::db::test_pool().await;
        let (e, _) = spiegel_ohne_kopplung(&pool).await;
        let (ko, beendet_at): (Option<i64>, Option<String>) = sqlx::query_as(
            "SELECT kopplung_org_id, beendet_at FROM einsatz_spiegel WHERE einsatz_id = ?",
        )
        .bind(e)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert!(ko.is_some(), "Verweis bleibt");
        assert!(beendet_at.is_some(), "Abgleich beendet");
    }
}
