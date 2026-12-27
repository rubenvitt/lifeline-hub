//! Inhalte auf Abruf (design.md D8): Ein Anhang kommt am Spiegel zuerst nur mit Größe und
//! Prüfsumme an. Seinen Inhalt holt der Spiegel in Stücken: angeforderte zuerst, dann im Leerlauf
//! die übrigen. Erst bei voller Länge und passender Prüfsumme gilt der Inhalt.

use super::liefern::zeile_im_einsatz;
use super::paket::{AnhangAbruf, AnhangTeil, BlobAngabe, ANHAENGE_MAX, TEIL_GROESSE};
use super::schema;
use super::uebernehmen::OffenerInhalt;
use crate::error::AppError;
use base64::Engine;
use futures::TryStreamExt;
use sha2::{Digest, Sha256};
use sqlx::{SqliteConnection, SqlitePool};

/// Antwort (409), solange der Inhalt eines Anhangs am Spiegel fehlt. Der Client zeigt dann
/// „wird geholt“.
pub const WIRD_GEHOLT: &str = "Der Anhang wird von der führenden Instanz geholt.";

/// Antwort (409) für einen Inhalt über [`INHALT_MAX`]: der Spiegel holt ihn nicht.
pub const ZU_GROSS: &str =
    "Der Anhang ist zu groß für den Abgleich; er liegt nur an der führenden Instanz.";

/// Antwort (409), wenn ein Inhalt nicht mehr ins Kontingent der Kopplung passt (LLH-2184): der
/// Spiegel holt ihn nicht. Kein Vertrag mit dem Frontend (es zeigt ihn wie [`ZU_GROSS`]).
pub const KONTINGENT: &str = "Das Kontingent der Kopplung für Anhänge ist erschöpft; der Anhang \
     liegt nur an der führenden Instanz.";

/// Höchstzahl Abrufe je Paket, die nur vorab laden (ohne Anforderung).
const VORAB_MAX: i64 = 4;

/// Größter Inhalt, den ein Spiegel holt (LLH-1630): die Upload-Grenze der Anhänge
/// (`anhang::MAX_GROESSE`, 25 MiB) mit Luft. Am Spiegel liegen alle Stücke bis zum Schluss in
/// `spiegel_anhang_teil` und der fertige Inhalt einmal im Speicher; ohne Grenze bestimmte die
/// Gegenseite, wie viel das ist.
pub const INHALT_MAX: i64 = 32 * 1024 * 1024;

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Merkt sich nach einer Übernahme, welche Inhalte fehlen. Eine geänderte Prüfsumme beginnt neu;
/// ein leerer Inhalt ist sofort fertig. Hat die eigene Zeile den Inhalt schon (sie stammt von
/// dieser Instanz, die den Einsatz vorher führte, LLH-1641 E7), fehlt nichts.
pub async fn merke_inhalte(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    inhalte: &[OffenerInhalt],
) -> Result<(), AppError> {
    let schema = schema::schema().await?;
    for i in inhalte {
        if let Some((t, b)) = schema
            .tabelle(&i.art)
            .and_then(|t| t.blob.as_deref().map(|b| (t, b)))
        {
            let lokal: Option<Option<Vec<u8>>> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "SELECT {} FROM {} WHERE {}",
                schema::angefuehrt(b),
                t.name,
                t.schluessel.gleich(t.name)
            )))
            .bind(&i.lokaler_schluessel)
            .fetch_optional(&mut *conn)
            .await?;
            if let Some(Some(lokal)) = lokal {
                if !lokal.is_empty()
                    && lokal.len() as i64 == i.angabe.groesse
                    && hex(&Sha256::digest(&lokal)) == i.angabe.sha256
                {
                    vergiss(conn, einsatz_id, &i.art, &i.lokaler_schluessel).await?;
                    continue;
                }
            }
        }
        // Nur ein Eintrag dieses Einsatzes gilt (LLH-2227); der eines anderen fällt unten weg.
        let bisher: Option<String> = sqlx::query_scalar(
            "SELECT sha256 FROM spiegel_anhang \
             WHERE einsatz_id = ? AND art = ? AND lokaler_schluessel = ?",
        )
        .bind(einsatz_id)
        .bind(&i.art)
        .bind(&i.lokaler_schluessel)
        .fetch_optional(&mut *conn)
        .await?;
        if bisher.as_deref() == Some(i.angabe.sha256.as_str()) {
            continue;
        }
        sqlx::query("DELETE FROM spiegel_anhang WHERE art = ? AND lokaler_schluessel = ?")
            .bind(&i.art)
            .bind(&i.lokaler_schluessel)
            .execute(&mut *conn)
            .await?;
        let fertig = (i.angabe.groesse == 0).then(crate::zeit::jetzt);
        sqlx::query(
            "INSERT INTO spiegel_anhang (einsatz_id, art, lokaler_schluessel, fremder_schluessel, \
             sha256, groesse, fertig_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(einsatz_id)
        .bind(&i.art)
        .bind(&i.lokaler_schluessel)
        .bind(&i.fremder_schluessel)
        .bind(&i.angabe.sha256)
        .bind(i.angabe.groesse)
        .bind(fertig)
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

/// Vergisst einen Inhalt des Einsatzes, dessen Zeile am Spiegel gelöscht wurde. Nur den Eintrag
/// dieses Einsatzes (LLH-2227): Unter dem Schlüssel kann inzwischen eine Zeile eines anderen
/// Einsatzes liegen.
pub async fn vergiss(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    art: &str,
    lokaler_schluessel: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "DELETE FROM spiegel_anhang WHERE einsatz_id = ? AND art = ? AND lokaler_schluessel = ?",
    )
    .bind(einsatz_id)
    .bind(art)
    .bind(lokaler_schluessel)
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Vergisst die Inhalte des Einsatzes, deren Zeile in ihm nicht mehr liegt (LLH-2227). Eine
/// Löschung per CASCADE (das Kartenbild nimmt seine Bytes mit) erreicht [`vergiss`] nicht: Die
/// Löschung der Bytes trifft danach keine Zeile mehr. Ein offener Eintrag hielte sonst die ID auf,
/// sobald SQLite sie in einem anderen Einsatz neu vergibt, und ein fertiger belegte weiter das
/// Kontingent der Kopplung (LLH-2184). Läuft am Spiegel bei jeder Übernahme, vor und nach dem
/// Anlegen, und für einen hier geführten Einsatz in [`offene_abrufe`] (LLH-2340); so heilen auch
/// alte Einträge.
pub async fn vergiss_verwaiste(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
) -> Result<(), AppError> {
    let schema = schema::schema().await?;
    let arten: Vec<String> =
        sqlx::query_scalar("SELECT DISTINCT art FROM spiegel_anhang WHERE einsatz_id = ?")
            .bind(einsatz_id)
            .fetch_all(&mut *conn)
            .await?;
    for art in arten {
        let Some(t) = schema.tabelle(&art).filter(|t| t.blob.is_some()) else {
            continue;
        };
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "DELETE FROM spiegel_anhang WHERE einsatz_id = ?1 AND art = ?2 AND NOT EXISTS ( \
             SELECT 1 FROM {} WHERE {} AND {} = ?1)",
            t.name,
            t.schluessel
                .gleich_wie(t.name, "spiegel_anhang.lokaler_schluessel"),
            super::art::einsatz_ausdruck(t.scoping, t.name)
        )))
        .bind(einsatz_id)
        .bind(t.name)
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

/// Größe und Prüfsumme eines Inhalts, den diese Instanz für den Einsatz selbst noch holt
/// (LLH-1641, E7): Wer einen Einsatz übernommen hat, liefert die Angabe des alten Führers weiter,
/// nicht die des leeren Platzhalters. Ein Abruf eines anderen Einsatzes unter demselben Schlüssel
/// zählt nicht (LLH-2227).
pub async fn offene_angabe(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    art: &str,
    lokaler_schluessel: &str,
) -> Result<Option<BlobAngabe>, AppError> {
    let zeile: Option<(i64, String)> = sqlx::query_as(
        "SELECT groesse, sha256 FROM spiegel_anhang \
         WHERE einsatz_id = ? AND art = ? AND lokaler_schluessel = ? AND fertig_at IS NULL",
    )
    .bind(einsatz_id)
    .bind(art)
    .bind(lokaler_schluessel)
    .fetch_optional(&mut *conn)
    .await?;
    Ok(zeile.map(|(groesse, sha256)| BlobAngabe { groesse, sha256 }))
}

/// Passt ein noch nicht begonnener Inhalt der Größe `groesse` ins Kontingent der Kopplung
/// (LLH-2184)? Begonnene laufen zu Ende; Inhalte eigener Einsätze zählen nicht.
async fn is_im_kontingent(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    groesse: i64,
    bytes_max: i64,
) -> Result<bool, AppError> {
    let belegt = super::kontingent::load_bytes_belegt(conn, kopplung_id).await?;
    Ok(belegt.saturating_add(groesse) <= bytes_max)
}

/// Prüft vor einer Auslieferung, ob der Inhalt am Spiegel schon da ist. Fehlt er, wird er
/// angefordert, der Abgleich geweckt, und die Antwort ist 409 [`WIRD_GEHOLT`]; passt er nicht
/// mehr ins Kontingent der Kopplung, 409 [`KONTINGENT`].
pub async fn pruefe_vorhanden(
    pool: &SqlitePool,
    art: &str,
    lokaler_schluessel: &str,
) -> Result<(), AppError> {
    let bytes_max = super::kontingent::aktuell().bytes;
    pruefe_vorhanden_mit(pool, art, lokaler_schluessel, bytes_max).await
}

/// Wie [`pruefe_vorhanden`] mit der Grenze als Parameter (Tests).
pub(crate) async fn pruefe_vorhanden_mit(
    pool: &SqlitePool,
    art: &str,
    lokaler_schluessel: &str,
    bytes_max: i64,
) -> Result<(), AppError> {
    let offen: Option<(Option<String>, i64, i64, Option<i64>, i64)> = sqlx::query_as(
        "SELECT a.angefordert_at, a.groesse, a.empfangen, o.kopplung_id, a.einsatz_id \
         FROM spiegel_anhang a \
         LEFT JOIN einsatz_spiegel s ON s.einsatz_id = a.einsatz_id \
         LEFT JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id \
         WHERE a.art = ? AND a.lokaler_schluessel = ? AND a.fertig_at IS NULL",
    )
    .bind(art)
    .bind(lokaler_schluessel)
    .fetch_optional(pool)
    .await?;
    let Some((angefordert, groesse, empfangen, kopplung, einsatz_id)) = offen else {
        return Ok(());
    };
    // Der Abruf gilt nur, wenn die Zeile unter dem Schlüssel in seinem Einsatz liegt (LLH-2227):
    // Ein Abruf eines anderen Einsatzes hielte sonst eine neu vergebene ID als „wird geholt“ auf.
    if let Some(t) = schema::schema().await?.tabelle(art) {
        let im_einsatz: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT EXISTS (SELECT 1 FROM {} WHERE {})",
            t.name,
            zeile_im_einsatz(t)
        )))
        .bind(lokaler_schluessel)
        .bind(einsatz_id)
        .fetch_one(pool)
        .await?;
        if !im_einsatz {
            return Ok(());
        }
    }
    if groesse > INHALT_MAX {
        return Err(AppError::Conflict(ZU_GROSS.into()));
    }
    if let (0, Some(k)) = (empfangen, kopplung) {
        let mut conn = pool.acquire().await?;
        if !is_im_kontingent(&mut conn, k, groesse, bytes_max).await? {
            return Err(AppError::Conflict(KONTINGENT.into()));
        }
    }
    if angefordert.is_none() {
        sqlx::query(
            "UPDATE spiegel_anhang SET angefordert_at = ? \
             WHERE art = ? AND lokaler_schluessel = ? AND angefordert_at IS NULL",
        )
        .bind(crate::zeit::jetzt())
        .bind(art)
        .bind(lokaler_schluessel)
        .execute(pool)
        .await?;
        super::takt::wecken();
    }
    Err(AppError::Conflict(WIRD_GEHOLT.into()))
}

/// Was der Spiegel bei einer Kopplung holen will: angeforderte Inhalte zuerst, dann wenige zum
/// Vorabladen. Dazu Inhalte, die ein neuer Führer vom alten noch holt (LLH-1641, E7). Einen
/// noch nicht begonnenen Inhalt eines Spiegels nur, solange er ins Kontingent passt (LLH-2184).
/// Verwaiste Einträge hier geführter Einsätze räumt es vorher (LLH-2340).
pub async fn offene_abrufe(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    bytes_max: i64,
) -> Result<Vec<AnhangAbruf>, AppError> {
    // Einen hier geführten Einsatz (E7) räumt keine Übernahme: Was dort lokal gelöscht wurde
    // (etwa ein Kartenbild, dessen Bytes per CASCADE gingen), fragte sonst bei jedem Abgleich
    // wieder an und belegte einen Platz beim Vorabladen (LLH-2340).
    let gefuehrt: Vec<i64> = sqlx::query_scalar(
        "SELECT DISTINCT a.einsatz_id FROM spiegel_anhang a JOIN einsatz e ON e.id = a.einsatz_id \
         WHERE a.fertig_at IS NULL AND e.spiegel = 0 AND EXISTS (SELECT 1 FROM einsatz_fuehrung f \
           WHERE f.einsatz_id = a.einsatz_id AND f.herkunft_kopplung_id = ?)",
    )
    .bind(kopplung_id)
    .fetch_all(&mut *conn)
    .await?;
    for einsatz_id in gefuehrt {
        vergiss_verwaiste(conn, einsatz_id).await?;
    }
    #[allow(clippy::type_complexity)]
    let zeilen: Vec<(
        String,
        String,
        String,
        String,
        i64,
        Option<String>,
        i64,
        bool,
        String,
    )> = sqlx::query_as(
        "SELECT e.kennung, a.art, a.fremder_schluessel, a.sha256, a.empfangen, \
         a.angefordert_at, a.groesse, e.spiegel = 1, a.lokaler_schluessel \
         FROM spiegel_anhang a JOIN einsatz e ON e.id = a.einsatz_id \
         WHERE a.fertig_at IS NULL AND a.groesse <= ? AND e.kennung IS NOT NULL AND ( \
           EXISTS (SELECT 1 FROM einsatz_spiegel s \
                   JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id \
                   WHERE s.einsatz_id = a.einsatz_id AND o.kopplung_id = ? \
                     AND o.widerrufen_at IS NULL AND s.beendet_at IS NULL) \
           OR (e.spiegel = 0 AND EXISTS (SELECT 1 FROM einsatz_fuehrung f \
                   WHERE f.einsatz_id = a.einsatz_id AND f.herkunft_kopplung_id = ?))) \
         ORDER BY a.angefordert_at IS NULL, a.angefordert_at, a.rowid LIMIT ?",
    )
    .bind(INHALT_MAX)
    .bind(kopplung_id)
    .bind(kopplung_id)
    .bind(ANHAENGE_MAX as i64)
    .fetch_all(&mut *conn)
    .await?;
    let mut belegt = super::kontingent::load_bytes_belegt(conn, kopplung_id).await?;
    let mut vorab = 0;
    let mut abrufe = Vec::new();
    for (kennung, art, schluessel, sha256, ab, angefordert, groesse, is_spiegel, lokal) in zeilen {
        if is_spiegel && ab == 0 {
            if belegt.saturating_add(groesse) > bytes_max {
                // Eine Anforderung, die nicht mehr passt, verfällt: sonst hielte sie die Kopplung
                // für immer im kurzen Takt (`takt::ist_aktiv`). Erneutes Anfordern antwortet
                // `KONTINGENT`.
                if angefordert.is_some() {
                    sqlx::query(
                        "UPDATE spiegel_anhang SET angefordert_at = NULL \
                         WHERE art = ? AND lokaler_schluessel = ?",
                    )
                    .bind(&art)
                    .bind(&lokal)
                    .execute(&mut *conn)
                    .await?;
                }
                continue;
            }
            belegt = belegt.saturating_add(groesse);
        }
        if angefordert.is_none() {
            vorab += 1;
            if vorab > VORAB_MAX {
                break;
            }
        }
        abrufe.push(AnhangAbruf {
            kennung,
            art,
            schluessel,
            sha256,
            ab,
        });
    }
    Ok(abrufe)
}

/// Liefert Stücke der abgerufenen Inhalte, bis `bytes` erschöpft ist. Ob der Inhalt sich
/// inzwischen geändert hat, prüft der Abrufer am Ende über die Prüfsumme. Liefern kann jede Seite,
/// die den Inhalt vollständig hat: der Führer an seinen Spiegel, und nach einem Wechsel der alte
/// Führer (jetzt Spiegel) an den neuen (LLH-1641, E7).
pub async fn liefere_teile(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    abrufe: &[AnhangAbruf],
    mut bytes: usize,
) -> Result<Vec<AnhangTeil>, AppError> {
    let schema = schema::schema().await?;
    let mut teile = Vec::new();
    for a in abrufe.iter().take(ANHAENGE_MAX) {
        // Base64 braucht vier Zeichen je drei Bytes.
        if bytes < TEIL_GROESSE / 3 * 4 + 1024 {
            break;
        }
        let Some(t) = schema.tabelle(&a.art) else {
            continue;
        };
        let Some(spalte) = &t.blob else { continue };
        // Nur Einsätze, die diese Kopplung bekommt: ein hier geführter, dessen Org ihr aktiv
        // zugeordnet ist, oder ein Spiegel genau dieser Kopplung (alter Führer, E7). Ein Spiegel
        // einer anderen Kopplung derselben Org bleibt außen vor.
        let gefuehrt: Option<i64> = sqlx::query_scalar(
            "SELECT e.id FROM einsatz e WHERE e.kennung = ?1 AND ( \
             (e.spiegel = 0 AND EXISTS (SELECT 1 FROM instanz_kopplung_org o \
               WHERE o.kopplung_id = ?2 AND o.org_id = e.org_id AND o.widerrufen_at IS NULL)) \
             OR EXISTS (SELECT 1 FROM einsatz_spiegel s JOIN instanz_kopplung_org o \
               ON o.id = s.kopplung_org_id WHERE s.einsatz_id = e.id AND o.kopplung_id = ?2 \
               AND o.widerrufen_at IS NULL))",
        )
        .bind(&a.kennung)
        .bind(kopplung_id)
        .fetch_optional(&mut *conn)
        .await?;
        let Some(einsatz_id) = gefuehrt else { continue };
        let besitzt: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM einsatz_aenderung WHERE einsatz_id = ? AND art = ? \
             AND schluessel = ?)",
        )
        .bind(einsatz_id)
        .bind(&a.art)
        .bind(&a.schluessel)
        .fetch_one(&mut *conn)
        .await?;
        if !besitzt
            || a.ab < 0
            || offene_angabe(conn, einsatz_id, &a.art, &a.schluessel)
                .await?
                .is_some()
        {
            continue;
        }
        // Jedes Stück nur aus der Zeile dieses Einsatzes und nur zur gemeldeten Prüfsumme
        // (LLH-2179): Unter einer alten Löschung im Log kann SQLite die ID in einem anderen
        // Einsatz neu vergeben haben.
        if !inhalt_passt(conn, t, spalte, einsatz_id, &a.schluessel, &a.sha256, a.ab).await? {
            continue;
        }
        let stueck: Option<Vec<u8>> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT substr({}, ?, ?) FROM {} WHERE {}",
            schema::angefuehrt(spalte),
            t.name,
            zeile_im_einsatz(t)
        )))
        .bind(a.ab.saturating_add(1))
        .bind(TEIL_GROESSE as i64)
        .bind(&a.schluessel)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?
        .flatten();
        let Some(stueck) = stueck else { continue };
        let daten = base64::engine::general_purpose::STANDARD.encode(&stueck);
        bytes = bytes.saturating_sub(daten.len() + 256);
        teile.push(AnhangTeil {
            kennung: a.kennung.clone(),
            art: a.art.clone(),
            schluessel: a.schluessel.clone(),
            sha256: a.sha256.clone(),
            ab: a.ab,
            daten,
        });
    }
    Ok(teile)
}

/// Wo die Zeile ihre Prüfsumme speichert (LLH-2179): die eigene Spalte `sha256` (`anhang`,
/// `uhs_plan`) oder die des Kartenbilds, dessen Bytes sie trägt.
fn gespeicherte_pruefsumme(t: &schema::Tabelle) -> Option<String> {
    if t.spalten.iter().any(|s| s.name == "sha256") {
        return Some(format!("{}.sha256", t.name));
    }
    (t.name == "karte_hintergrundbild_daten").then(|| {
        "(SELECT sha256 FROM karte_hintergrundbild \
         WHERE id = karte_hintergrundbild_daten.bild_id)"
            .to_string()
    })
}

/// Ob der Inhalt der Zeile im Einsatz die gemeldete Prüfsumme hat (LLH-2179). Ab dem zweiten
/// Stück genügt die gespeicherte Prüfsumme; das erste Stück und jede Abweichung rechnen sie aus
/// dem Inhalt nach, sonst hashte ein großer Inhalt sich je Stück ganz.
async fn inhalt_passt(
    conn: &mut SqliteConnection,
    t: &schema::Tabelle,
    spalte: &str,
    einsatz_id: i64,
    schluessel: &str,
    gemeldet: &str,
    ab: i64,
) -> Result<bool, AppError> {
    if ab > 0 {
        if let Some(ausdruck) = gespeicherte_pruefsumme(t) {
            let gespeichert: Option<Option<String>> =
                sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                    "SELECT {ausdruck} FROM {} WHERE {}",
                    t.name,
                    zeile_im_einsatz(t)
                )))
                .bind(schluessel)
                .bind(einsatz_id)
                .fetch_optional(&mut *conn)
                .await?;
            match gespeichert {
                None => return Ok(false),
                Some(Some(g)) if g.eq_ignore_ascii_case(gemeldet) => return Ok(true),
                Some(_) => {}
            }
        }
    }
    pruefsumme_stimmt(conn, t, spalte, einsatz_id, schluessel, gemeldet).await
}

/// Rechnet die Prüfsumme aus dem Inhalt der Zeile im Einsatz nach. Wurde sie aus der Spalte
/// `sha256` geliefert (LLH-1630) und stimmt nicht zum Inhalt (Altbestand), schreibt der Führer die
/// richtige nach. Das Änderungslog liefert sie mit dem nächsten Abgleich, und der Spiegel holt
/// neu, statt den Inhalt bei jedem Abruf zu verwerfen. Liefert `false`, wenn jetzt nichts
/// gesendet wird.
async fn pruefsumme_stimmt(
    conn: &mut SqliteConnection,
    t: &schema::Tabelle,
    spalte: &str,
    einsatz_id: i64,
    schluessel: &str,
    gemeldet: &str,
) -> Result<bool, AppError> {
    let eigene_spalte = t.spalten.iter().any(|s| s.name == "sha256");
    let zeile: Option<(Option<Vec<u8>>, Option<String>)> =
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {}, {} FROM {} WHERE {}",
            schema::angefuehrt(spalte),
            if eigene_spalte { "sha256" } else { "NULL" },
            t.name,
            zeile_im_einsatz(t)
        )))
        .bind(schluessel)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?;
    let Some((Some(inhalt), gespeichert)) = zeile else {
        return Ok(false);
    };
    let echt = hex(&Sha256::digest(&inhalt));
    if echt == gemeldet {
        return Ok(true);
    }
    // Nur eine falsche Spalte korrigieren; hat sich die Zeile seit der Meldung geändert, kommt
    // die neue Angabe ohnehin mit dem Log. Am Spiegel (alter Führer, E7) schreibt nur die
    // Übernahme; der Schutz-Trigger bräche sonst den ganzen Abgleich ab.
    let spiegel: bool = sqlx::query_scalar("SELECT spiegel FROM einsatz WHERE id = ?")
        .bind(einsatz_id)
        .fetch_one(&mut *conn)
        .await?;
    if !spiegel
        && gespeichert
            .as_deref()
            .is_some_and(|g| g.eq_ignore_ascii_case(gemeldet))
    {
        tracing::warn!(
            tabelle = t.name,
            schluessel,
            "Prüfsumme in der Spalte stimmt nicht zum Inhalt; nachgezogen"
        );
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE {} SET sha256 = ? WHERE {}",
            t.name,
            zeile_im_einsatz(t)
        )))
        .bind(&echt)
        .bind(schluessel)
        .bind(einsatz_id)
        .execute(&mut *conn)
        .await?;
    }
    Ok(false)
}

/// Übernimmt Stücke am Spiegel. Ist ein Inhalt vollständig und passt die Prüfsumme, wird er unter
/// dem Merker in seine Zeile geschrieben; sonst beginnt er neu. Liefert die Einsätze, deren
/// Inhalte fertig wurden.
pub async fn uebernehme_teile(
    conn: &mut SqliteConnection,
    kopplung_id: i64,
    teile: &[AnhangTeil],
    bytes_max: i64,
) -> Result<Vec<i64>, AppError> {
    let schema = schema::schema().await?;
    let mut fertig = Vec::new();
    for t in teile.iter().take(ANHAENGE_MAX) {
        let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(&t.daten) else {
            continue;
        };
        let offen: Option<(i64, String, i64, i64, bool)> = sqlx::query_as(
            "SELECT a.einsatz_id, a.lokaler_schluessel, a.groesse, a.empfangen, e.spiegel = 1 \
             FROM spiegel_anhang a JOIN einsatz e ON e.id = a.einsatz_id \
             WHERE e.kennung = ? AND a.art = ? AND a.fremder_schluessel = ? AND a.sha256 = ? \
             AND a.fertig_at IS NULL AND ( \
               EXISTS (SELECT 1 FROM einsatz_spiegel s \
                       JOIN instanz_kopplung_org o ON o.id = s.kopplung_org_id \
                       WHERE s.einsatz_id = a.einsatz_id AND o.kopplung_id = ?) \
               OR (e.spiegel = 0 AND EXISTS (SELECT 1 FROM einsatz_fuehrung f \
                       WHERE f.einsatz_id = a.einsatz_id AND f.herkunft_kopplung_id = ?)))",
        )
        .bind(&t.kennung)
        .bind(&t.art)
        .bind(&t.schluessel)
        .bind(&t.sha256)
        .bind(kopplung_id)
        .bind(kopplung_id)
        .fetch_optional(&mut *conn)
        .await?;
        let Some((einsatz_id, lokal, groesse, empfangen, is_spiegel)) = offen else {
            continue;
        };
        // Das erste Stück eines Spiegel-Inhalts nur, solange er ins Kontingent passt (LLH-2184),
        // auch wenn die Gegenstelle es ungefragt schickt.
        if is_spiegel
            && empfangen == 0
            && !is_im_kontingent(conn, kopplung_id, groesse, bytes_max).await?
        {
            continue;
        }
        if groesse > INHALT_MAX
            || t.ab != empfangen
            || bytes.is_empty()
            || empfangen + bytes.len() as i64 > groesse
        {
            continue;
        }
        sqlx::query(
            "INSERT OR IGNORE INTO spiegel_anhang_teil (einsatz_id, art, lokaler_schluessel, ab, daten) \
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(einsatz_id)
        .bind(&t.art)
        .bind(&lokal)
        .bind(t.ab)
        .bind(&bytes)
        .execute(&mut *conn)
        .await?;
        let jetzt_empfangen = empfangen + bytes.len() as i64;
        sqlx::query(
            "UPDATE spiegel_anhang SET empfangen = ? WHERE art = ? AND lokaler_schluessel = ?",
        )
        .bind(jetzt_empfangen)
        .bind(&t.art)
        .bind(&lokal)
        .execute(&mut *conn)
        .await?;
        if jetzt_empfangen < groesse {
            continue;
        }
        // Stück für Stück in einen Puffer fester Größe, mit der Prüfsumme nebenher: so liegt der
        // Inhalt nur einmal im Speicher, nicht noch einmal als Liste der Stücke (LLH-1630).
        let mut inhalt: Vec<u8> = Vec::with_capacity(groesse as usize);
        let mut pruefer = Sha256::new();
        {
            let mut stuecke = sqlx::query_scalar::<_, Vec<u8>>(
                "SELECT daten FROM spiegel_anhang_teil WHERE art = ? AND lokaler_schluessel = ? \
                 ORDER BY ab",
            )
            .bind(&t.art)
            .bind(&lokal)
            .fetch(&mut *conn);
            while let Some(stueck) = stuecke.try_next().await? {
                pruefer.update(&stueck);
                inhalt.extend_from_slice(&stueck);
            }
        }
        sqlx::query("DELETE FROM spiegel_anhang_teil WHERE art = ? AND lokaler_schluessel = ?")
            .bind(&t.art)
            .bind(&lokal)
            .execute(&mut *conn)
            .await?;
        if hex(&pruefer.finalize()) != t.sha256 {
            // Unterwegs geändert oder verfälscht: neu holen.
            sqlx::query(
                "UPDATE spiegel_anhang SET empfangen = 0 WHERE art = ? AND lokaler_schluessel = ?",
            )
            .bind(&t.art)
            .bind(&lokal)
            .execute(&mut *conn)
            .await?;
            continue;
        }
        let Some(tab) = schema.tabelle(&t.art) else {
            continue;
        };
        if tab.blob.is_none() {
            continue;
        }
        inhalt_einsetzen(conn, einsatz_id, tab, &t.art, &lokal, &inhalt).await?;
        fertig.push(einsatz_id);
    }
    Ok(fertig)
}

/// Schreibt einen geprüften Inhalt unter dem Merker in seine Zeile im Einsatz und hakt ihn in
/// `spiegel_anhang` ab, in der Transaktion des Aufrufers. Auch das Einspielen eines Archivblocks
/// (LLH-1494) schreibt so. Liefert, ob es die Zeile im Einsatz gab; abgehakt wird in jedem Fall.
/// Nur im Einsatz (LLH-2227): Unter dem Schlüssel kann eine Zeile eines anderen Einsatzes liegen.
pub async fn inhalt_einsetzen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    tab: &schema::Tabelle,
    art: &str,
    lokal: &str,
    inhalt: &[u8],
) -> Result<bool, AppError> {
    let spalte = tab
        .blob
        .as_deref()
        .ok_or_else(|| AppError::Internal(format!("{} hat keinen Inhalt", tab.name)))?;
    sqlx::query("INSERT OR IGNORE INTO spiegel_uebernahme (id) VALUES (1)")
        .execute(&mut *conn)
        .await?;
    let geschrieben = sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE {} SET {} = ? WHERE {}",
        tab.name,
        schema::angefuehrt(spalte),
        zeile_im_einsatz(tab)
    )))
    .bind(inhalt)
    .bind(lokal)
    .bind(einsatz_id)
    .execute(&mut *conn)
    .await;
    sqlx::query("DELETE FROM spiegel_uebernahme")
        .execute(&mut *conn)
        .await?;
    let zeilen = geschrieben?.rows_affected();
    sqlx::query(
        "UPDATE spiegel_anhang SET fertig_at = ? \
         WHERE einsatz_id = ? AND art = ? AND lokaler_schluessel = ?",
    )
    .bind(crate::zeit::jetzt())
    .bind(einsatz_id)
    .bind(art)
    .bind(lokal)
    .execute(&mut *conn)
    .await?;
    Ok(zeilen > 0)
}

#[cfg(test)]
mod tests {
    /// Das Frontend erkennt „wird geholt“ am Wortlaut der 409 (`{error}`-Kontrakt ohne Code,
    /// `frontend/src/api/anhangAbruf.ts`); ändert er sich hier, bräche die Anzeige still.
    #[test]
    fn das_frontend_kennt_den_wortlaut_von_wird_geholt() {
        let pfad = concat!(
            concat!(env!("CARGO_MANIFEST_DIR"), "/../.."),
            "/frontend/src/api/anhangAbruf.ts"
        );
        let ts = std::fs::read_to_string(pfad).expect("anhangAbruf.ts lesbar");
        assert!(
            ts.contains(&format!("'{}'", super::WIRD_GEHOLT)),
            "ANHANG_WIRD_GEHOLT_TEXT weicht von anhang::WIRD_GEHOLT ab"
        );
    }

    // ── Kontingent je Kopplung (LLH-2184) ─────────────────────────────────────────────────────

    use super::super::kontingent::testhilfe::{exec, inhalt, spiegel, zwei_kopplungen};
    use super::super::paket::AnhangTeil;
    use super::{offene_abrufe, pruefe_vorhanden_mit, uebernehme_teile, KONTINGENT, WIRD_GEHOLT};
    use crate::error::AppError;
    use base64::Engine;

    /// Spiegel an Kopplung 1 mit einem fertigen Inhalt (90 Byte) und einem angeforderten, nicht
    /// begonnenen (Schlüssel 2, 20 Byte).
    async fn fast_voll() -> (sqlx::SqlitePool, i64) {
        let pool = zwei_kopplungen().await;
        let a = spiegel(&pool, 11).await;
        inhalt(&pool, a, 1, 90, "fertig").await;
        inhalt(&pool, a, 2, 20, "offen").await;
        exec(
            &pool,
            "UPDATE spiegel_anhang SET angefordert_at = '2026-11-30 12:00:00' \
             WHERE lokaler_schluessel = '2'",
        )
        .await;
        (pool, a)
    }

    #[tokio::test]
    async fn ueber_dem_kontingent_wird_kein_neuer_inhalt_abgerufen() {
        let (pool, _) = fast_voll().await;
        let mut conn = pool.acquire().await.unwrap();
        assert!(offene_abrufe(&mut conn, 1, 100).await.unwrap().is_empty());
        // Die Anforderung verfällt, sonst hielte sie die Kopplung für immer im kurzen Takt
        // (`takt::ist_aktiv`); erneutes Anfordern antwortet `KONTINGENT`.
        let angefordert: Option<String> = sqlx::query_scalar(
            "SELECT angefordert_at FROM spiegel_anhang WHERE lokaler_schluessel = '2'",
        )
        .fetch_one(&mut *conn)
        .await
        .unwrap();
        assert_eq!(angefordert, None);
        let abrufe = offene_abrufe(&mut conn, 1, 110).await.unwrap();
        assert_eq!(abrufe.len(), 1);
        assert_eq!(abrufe[0].schluessel, "2");
    }

    #[tokio::test]
    async fn ein_begonnener_inhalt_laeuft_zu_ende() {
        let pool = zwei_kopplungen().await;
        let a = spiegel(&pool, 11).await;
        inhalt(&pool, a, 1, 200, "fertig").await;
        inhalt(&pool, a, 2, 50, "begonnen").await;
        let mut conn = pool.acquire().await.unwrap();
        let abrufe = offene_abrufe(&mut conn, 1, 100).await.unwrap();
        assert_eq!(abrufe.len(), 1);
        assert_eq!((abrufe[0].schluessel.as_str(), abrufe[0].ab), ("2", 1));
    }

    #[tokio::test]
    async fn das_erste_stueck_ueber_dem_kontingent_wird_verworfen() {
        let (pool, a) = fast_voll().await;
        let teil = AnhangTeil {
            kennung: format!("g/{a}"),
            art: "anhang".into(),
            schluessel: "2".into(),
            sha256: "x".into(),
            ab: 0,
            daten: base64::engine::general_purpose::STANDARD.encode(b"abc"),
        };
        let empfangen = |pool: sqlx::SqlitePool| async move {
            sqlx::query_scalar::<_, i64>(
                "SELECT empfangen FROM spiegel_anhang WHERE lokaler_schluessel = '2'",
            )
            .fetch_one(&pool)
            .await
            .unwrap()
        };
        let mut conn = pool.acquire().await.unwrap();
        uebernehme_teile(&mut conn, 1, std::slice::from_ref(&teil), 100)
            .await
            .unwrap();
        drop(conn);
        assert_eq!(empfangen(pool.clone()).await, 0);
        let mut conn = pool.acquire().await.unwrap();
        uebernehme_teile(&mut conn, 1, std::slice::from_ref(&teil), 110)
            .await
            .unwrap();
        drop(conn);
        assert_eq!(empfangen(pool.clone()).await, 3);
    }

    #[tokio::test]
    async fn anfordern_ueber_dem_kontingent_gibt_409_ohne_anforderung() {
        let pool = zwei_kopplungen().await;
        let a = spiegel(&pool, 11).await;
        inhalt(&pool, a, 1, 90, "fertig").await;
        inhalt(&pool, a, 2, 20, "offen").await;
        // Der Abruf gilt nur für eine Zeile im Einsatz (LLH-2227).
        exec(
            &pool,
            &format!(
                "INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash, \
                 system_rolle, aktiv, erstellt_at, org_rolle) VALUES (7, 1, 'E', 'e', 'x', \
                 'keiner', 1, '2026-11-30 00:00:00', 'keine'); \
                 INSERT INTO spiegel_uebernahme (id) VALUES (1); \
                 INSERT INTO anhang (id, einsatz_id, dateiname, mime, groesse, sha256, \
                 daten, hochgeladen_von) VALUES (2, {a}, 'f.jpg', 'image/jpeg', 20, 'x', x'', 7); \
                 DELETE FROM spiegel_uebernahme"
            ),
        )
        .await;
        let e = pruefe_vorhanden_mit(&pool, "anhang", "2", 100)
            .await
            .unwrap_err();
        assert!(
            matches!(e, AppError::Conflict(ref t) if t == KONTINGENT),
            "{e:?}"
        );
        let angefordert: Option<String> = sqlx::query_scalar(
            "SELECT angefordert_at FROM spiegel_anhang WHERE lokaler_schluessel = '2'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(angefordert, None);
        let e = pruefe_vorhanden_mit(&pool, "anhang", "2", 110)
            .await
            .unwrap_err();
        assert!(
            matches!(e, AppError::Conflict(ref t) if t == WIRD_GEHOLT),
            "{e:?}"
        );
    }

    // ── Verwaiste Einträge eines hier geführten Einsatzes (LLH-2340) ─────────────────────────

    /// Ein Einsatz, den diese Instanz über Kopplung 1 übernommen hat (E7), mit zwei Kartenbildern
    /// (5 und 6), deren Inhalte sie noch beim alten Führer holt.
    async fn uebernommen_mit_zwei_bildern() -> sqlx::SqlitePool {
        let pool = zwei_kopplungen().await;
        exec(
            &pool,
            "INSERT INTO einsatz (id, org_id, bezeichnung, kennung) VALUES (40, 1, 'Lage', 'n/1'); \
             INSERT INTO einsatz_fuehrung (kennung, einsatz_id, org_id, bezeichnung, status, \
             epoche_zaehler, epoche_instanz, fuehrer_kennung, fuehrer_name, art, stand, \
             geaendert_at, herkunft_kopplung_id, uebernommen_stand) VALUES ('n/1', 40, 1, 'Lage', \
             'aktiv', 2, 'gegen', 'eigen', 'Hub', 'uebergabe', 1, '2026-11-22 00:00:00', 1, 0); \
             INSERT INTO benutzer (id, org_id, anzeigename, benutzername, passwort_hash, \
             system_rolle, aktiv, erstellt_at, org_rolle) VALUES (7, 1, 'E', 'e', 'x', 'keiner', 1, \
             '2026-11-30 00:00:00', 'keine'); \
             INSERT INTO karte_hintergrundbild (id, einsatz_id, name, mime, groesse, sha256, \
             ecken_json, hochgeladen_von) VALUES (5, 40, 'a', 'image/png', 20, 'x', '[]', 7), \
             (6, 40, 'b', 'image/png', 20, 'y', '[]', 7); \
             INSERT INTO karte_hintergrundbild_daten (bild_id, daten) VALUES (5, x''), (6, x''); \
             INSERT INTO spiegel_anhang (einsatz_id, art, lokaler_schluessel, fremder_schluessel, \
             sha256, groesse) VALUES (40, 'karte_hintergrundbild_daten', '5', '15', 'x', 20), \
             (40, 'karte_hintergrundbild_daten', '6', '16', 'y', 20)",
        )
        .await;
        pool
    }

    #[tokio::test]
    async fn ein_lokal_geloeschtes_kartenbild_fragt_nach_dem_wechsel_nicht_mehr_an() {
        let pool = uebernommen_mit_zwei_bildern().await;
        // Löschen nimmt die Bytes per CASCADE mit; `vergiss` erreicht das nicht.
        exec(&pool, "DELETE FROM karte_hintergrundbild WHERE id = 5").await;
        let mut conn = pool.acquire().await.unwrap();
        let abrufe = offene_abrufe(&mut conn, 1, i64::MAX).await.unwrap();
        let schluessel: Vec<&str> = abrufe.iter().map(|a| a.schluessel.as_str()).collect();
        assert_eq!(schluessel, ["16"]);
        let eintraege: Vec<String> = sqlx::query_scalar(
            "SELECT lokaler_schluessel FROM spiegel_anhang ORDER BY lokaler_schluessel",
        )
        .fetch_all(&mut *conn)
        .await
        .unwrap();
        assert_eq!(eintraege, ["6"]);
    }

    #[tokio::test]
    async fn ein_vorhandenes_kartenbild_bleibt_in_den_offenen_abrufen() {
        let pool = uebernommen_mit_zwei_bildern().await;
        let mut conn = pool.acquire().await.unwrap();
        let abrufe = offene_abrufe(&mut conn, 1, i64::MAX).await.unwrap();
        let schluessel: Vec<&str> = abrufe.iter().map(|a| a.schluessel.as_str()).collect();
        assert_eq!(schluessel, ["15", "16"]);
    }

    #[tokio::test]
    async fn der_abruf_einer_anderen_kopplung_raeumt_nicht() {
        let pool = uebernommen_mit_zwei_bildern().await;
        exec(&pool, "DELETE FROM karte_hintergrundbild WHERE id = 5").await;
        let mut conn = pool.acquire().await.unwrap();
        // Den Einsatz führt diese Instanz nach einem Wechsel über Kopplung 1, nicht über 2.
        assert!(offene_abrufe(&mut conn, 2, i64::MAX)
            .await
            .unwrap()
            .is_empty());
        let eintraege: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM spiegel_anhang")
            .fetch_one(&mut *conn)
            .await
            .unwrap();
        assert_eq!(eintraege, 2);
    }
}
