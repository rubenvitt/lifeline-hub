use super::{BerichtigungVerweis, EinheitVerweis, EtbEintragAnzeige, FolgeauftragVerweis};
use crate::einsatz::einstellungen::etb_startwert;
use crate::error::AppError;
use sqlx::{QueryBuilder, Sqlite, SqliteConnection, SqlitePool};
use std::collections::{HashMap, HashSet};

/// Eingabedaten für einen neuen ETB-Eintrag. Alle Werte sind bereits
/// validiert und normalisiert (Zeitformat, Pflichtfelder) — das ist Aufgabe
/// des Handlers. Das Repository vergibt `lfd_nr` und `received_at`.
#[derive(Debug)]
pub struct EintragDaten<'a> {
    pub typ: &'a str,
    pub inhalt: &'a str,
    pub von: Option<&'a str>,
    pub an: Option<&'a str>,
    pub meldeweg: Option<&'a str>,
    pub veranlassung: Option<&'a str>,
    /// `None` = Server vergibt `datetime('now')`.
    pub ereigniszeit: Option<&'a str>,
    pub erfasst_lokal_at: Option<&'a str>,
    pub berichtigt_eintrag_id: Option<i64>,
}

/// Legt einen ETB-Eintrag auf einer beliebigen Connection/Transaktion an und
/// liefert die neue `id`. Vergibt `lfd_nr` atomar (`COALESCE(MAX(lfd_nr)+1, ?startwert)`
/// über alle Einträge desselben Einsatzes — die erste Nummer ist `startwert`, danach
/// fortlaufend); `received_at` per Spalten-Default. Der `startwert` stammt aus den
/// Einsatz-Einstellungen (LFH-133); der pool-besitzende Aufrufer lädt ihn und reicht
/// `etb_startwert()` durch (Default 1 = altes Verhalten).
pub async fn anlegen_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    erfasser_id: i64,
    startwert: i64,
    daten: EintragDaten<'_>,
) -> Result<i64, AppError> {
    einfuegen(conn, einsatz_id, erfasser_id, startwert, None, &daten).await
}

/// Der EINE INSERT in `etb_eintrag` — für die Kopplungspfade ([`anlegen_tx`], ohne
/// `client_id`) und die Client-Erfassung ([`anlegen_idempotent`], mit). `client_id = NULL`
/// verhält sich für `UNIQUE(einsatz_id, client_id)` wie bisher: SQLite zählt NULLs als
/// verschieden, der Index greift nur bei gesetztem Schlüssel.
async fn einfuegen(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    erfasser_id: i64,
    startwert: i64,
    client_id: Option<&str>,
    daten: &EintragDaten<'_>,
) -> Result<i64, AppError> {
    // Funktions-Snapshot (LFH-615) HIER und nicht beim Aufrufer: jeder Kopplungspfad
    // (Meldung, Auftrag, Befehl, Stab …) läuft durch diese Funktion und kann ihn nicht
    // vergessen. Der Client liefert ihn nie — ein Nachweis, den der Absender setzt, wäre keiner.
    let funktion = crate::einsatz::funktion::kurz_fuer(&mut *conn, einsatz_id, erfasser_id).await?;
    // Von/An (LFH-894) ebenfalls HIER: jeder neue Eintrag hat beide Seiten. Ein Client-Eintrag
    // kommt nie in diesen Rückfall, die Route prüft die Pflicht vorher; ein Kopplungspfad
    // behält, was er kennt, und bekommt für die fehlende Seite die Systemkennung.
    let von = daten.von.unwrap_or(super::SYSTEM_RUFNAME);
    let an = daten.an.unwrap_or(super::SYSTEM_RUFNAME);
    // Zeitstellen-Beilage (LLH-2434): ein Systemtext, geschrieben mit `Zeitstil::mit_stellen`,
    // trägt Marken um seine Zeiten. Gespeichert wird der Wortlaut ohne Marken und die Stellen
    // daneben. Ein Eintrag vom Client trägt nie welche: dort fallen sie weg, ohne Beilage.
    let (inhalt, stellen) = crate::zeitstellen::ziehen(daten.inhalt);
    let stellen = if client_id.is_some() {
        Vec::new()
    } else {
        stellen
    };
    let id: i64 = sqlx::query_scalar(
        "INSERT INTO etb_eintrag \
            (einsatz_id, lfd_nr, typ, inhalt, von, an, meldeweg, veranlassung, \
             erfasser_id, erfasser_funktion, ereigniszeit, erfasst_lokal_at, \
             berichtigt_eintrag_id, client_id, zeitstellen) \
         SELECT ?, COALESCE(MAX(lfd_nr) + 1, ?), ?, ?, ?, ?, ?, ?, ?, ?, \
                COALESCE(?, datetime('now')), ?, ?, ?, ? \
         FROM etb_eintrag WHERE einsatz_id = ? \
         RETURNING id",
    )
    .bind(einsatz_id)
    .bind(startwert)
    .bind(daten.typ)
    .bind(&inhalt)
    .bind(von)
    .bind(an)
    .bind(daten.meldeweg)
    .bind(daten.veranlassung)
    .bind(erfasser_id)
    .bind(funktion)
    .bind(daten.ereigniszeit)
    .bind(daten.erfasst_lokal_at)
    .bind(daten.berichtigt_eintrag_id)
    .bind(client_id)
    .bind(crate::zeitstellen::als_spalte(&stellen))
    .bind(einsatz_id)
    .fetch_one(&mut *conn)
    .await?;
    super::nachlauf::geschrieben(id);
    Ok(id)
}

/// Legt einen ETB-Eintrag an und liefert ihn als Anzeige zurück.
/// Dünner Wrapper um `anlegen_tx` auf einer frischen Pool-Connection. Lädt den
/// ETB-Startwert (LFH-133) aus den Einsatz-Einstellungen (Default 1) und reicht ihn durch.
pub async fn anlegen(
    pool: &SqlitePool,
    einsatz_id: i64,
    erfasser_id: i64,
    daten: EintragDaten<'_>,
) -> Result<EtbEintragAnzeige, AppError> {
    let startwert = etb_startwert(pool, einsatz_id).await?;
    let id = {
        let mut conn = pool.acquire().await?;
        anlegen_tx(&mut *conn, einsatz_id, erfasser_id, startwert, daten).await?
        // conn fällt hier aus dem Scope → PoolConnection::drop gibt die Verbindung zurück
    };
    laden(pool, id).await
}

/// Wortlaut der 400 für einen unbekannten oder fremden Anhang (LFH-117, design.md D4). Er
/// nennt den Anhang als Ursache: ein Offline-Eintrag, dessen Datei nach der Karenz
/// weggeräumt wurde, steht damit verständlich unter „abgelehnt".
pub const ANHANG_UNBEKANNT: &str = "Anhang unbekannt oder nicht mehr vorhanden";

/// Wortlaut des 409, wenn eine `client_id` schon für einen Eintrag mit ANDEREM Inhalt steht
/// (Review C1): zwei Browser-Tabs mit demselben Entwurf. Er steht auch unter „abgelehnt"
/// der Offline-Queue, sagt deshalb, was mit dem Wortlaut ist und was „Erneut senden" tut.
pub const CLIENT_ID_KONFLIKT: &str = "client_id bereits für einen anderen Eintrag verwendet: \
     dieser Wortlaut ist nicht erfasst. Erneut senden legt ihn als eigenen Eintrag an.";

/// Stand eines Eintrags, gegen den eine Wiederholung derselben `client_id` geprüft wird
/// ([`ist_derselbe_eintrag`]): Typ, Inhalt, gebundene Anhänge und ob er eine Meldung angelegt hat.
#[derive(Debug, Clone, Copy)]
pub struct EintragStand<'a> {
    pub typ: &'a str,
    pub inhalt: &'a str,
    pub anhaenge: &'a [i64],
    /// Der Eintrag ist mit einer Meldung gekoppelt (LLH-1037, `in_meldungseingang`).
    pub mit_meldung: bool,
}

/// Ob ein Wiederholversuch derselben `client_id` wirklich DERSELBE Eintrag ist (Review C1):
/// gleicher Typ, gleicher Inhalt (getrimmt), dieselben Anhänge als Menge und dieselbe Kopplung
/// an eine Meldung (LLH-1037, design.md D5). Zeitstempel zählen nicht — `erfasst_lokal_at`
/// entsteht je Absenden neu. Die Anhänge zählen, weil ein zweiter Tab mit demselben Wortlaut,
/// aber weiteren Fotos sonst still seine Fotos verlöre; ein echter Wiederholversuch trägt immer
/// dieselben IDs (die Queue speichert sie, der Client hält hochgeladene Dateien je `File` fest).
/// Reihenfolge und Dubletten zählen nicht. Die Kopplung zählt, weil ein gewollter Vorgang sonst
/// still nicht im Meldungseingang stünde (oder ungewollt doch).
pub fn ist_derselbe_eintrag(bestand: EintragStand<'_>, neu: EintragStand<'_>) -> bool {
    let menge = |ids: &[i64]| {
        let mut v = ids.to_vec();
        v.sort_unstable();
        v.dedup();
        v
    };
    bestand.typ == neu.typ
        && bestand.inhalt.trim() == neu.inhalt.trim()
        && menge(bestand.anhaenge) == menge(neu.anhaenge)
        && bestand.mit_meldung == neu.mit_meldung
}

/// Legt einen client-erfassten ETB-Eintrag idempotent an (F03/LFH-261), optional mit
/// Anhängen (LFH-117). Der zweite Schreibpfad in `etb_eintrag_anhang` ist
/// [`anhaenge_kopieren_tx`] (Heraufstufen aus dem Chat, LFH-700): Er bindet Kopien, nie die
/// Chat-Datei.
///
/// Trägt der Aufrufer eine `client_id` (client-generierte UUID der Offline-/Direkterfassung),
/// dedupliziert diese Funktion gegen `UNIQUE(einsatz_id, client_id)`: ein erneutes Senden
/// desselben Eintrags — Retry nach verlorener Antwort, Doppel-Flush aus zwei Tabs — liefert
/// die BESTEHENDE Antwort zurück (samt ihren Anhängen), statt eine Dublette mit neuer
/// `lfd_nr` zu erzeugen. Rückgabe `(anzeige, war_neu)`; bei `war_neu = false` (idempotenter
/// Replay) unterdrückt der Aufrufer das Live-Event.
///
/// **Eine Transaktion, feste Reihenfolge** (design.md D3), in beiden Zweigen durch
/// `write_retry!` (`BEGIN IMMEDIATE`):
/// 1. mit `client_id`: bestehenden Eintrag suchen → Rückgabe ohne Anhangsprüfung (seine
///    Anhänge sind ja gebunden);
/// 2. Anhänge klassifizieren: nicht im Einsatz oder von einer anderen Person hochgeladen →
///    `Validation` (400), eigener an ETB, Chat oder Dokument gebunden → `UnprocessableEntity` (422);
/// 3. Eintrag einfügen; 4. Verknüpfungen einfügen.
///
/// `BEGIN IMMEDIATE` serialisiert die Schreiber — damit ist Schritt 1 gegen einen
/// gleichzeitigen Flush derselben `client_id` sicher, und der frühere Zweig auf die
/// UNIQUE-Verletzung entfällt. Der UNIQUE-Index bleibt als Netz. Scheitert Schritt 2, rollt
/// die Transaktion zurück: kein Eintrag, keine verbrauchte `lfd_nr`, kein Anhang gebunden.
///
/// Im Body steht ausschließlich Connection-Arbeit: der Test-Pool hat EINE Verbindung, ein
/// Pool-Aufruf in der offenen Transaktion wartete auf sich selbst.
///
/// Mit Meldung: [`anlegen_idempotent_mit_meldung`].
pub async fn anlegen_idempotent(
    pool: &SqlitePool,
    einsatz_id: i64,
    erfasser_id: i64,
    client_id: Option<&str>,
    anhang_ids: &[i64],
    daten: EintragDaten<'_>,
) -> Result<(EtbEintragAnzeige, bool), AppError> {
    anlegen_idempotent_mit_meldung(
        pool,
        einsatz_id,
        erfasser_id,
        client_id,
        anhang_ids,
        daten,
        None,
    )
    .await
}

/// [`anlegen_idempotent`] mit dem Weg in den Meldungseingang (LLH-1037, `in_meldungseingang`,
/// Spec `meldungseingang`): mit `meldung` legt Schritt 5 in DERSELBEN Transaktion die Meldung zum
/// Eintrag an ([`crate::meldung::repo::anlegen_zu_etb_tx`]: beidseitiger Backlink, kein zweiter
/// Eintrag, dieselbe `client_id`). Scheitert sie, entsteht auch der Eintrag nicht. Eine
/// Wiederholung mit anderer Kopplung ist 409 ([`ist_derselbe_eintrag`]).
pub async fn anlegen_idempotent_mit_meldung(
    pool: &SqlitePool,
    einsatz_id: i64,
    erfasser_id: i64,
    client_id: Option<&str>,
    anhang_ids: &[i64],
    daten: EintragDaten<'_>,
    meldung: Option<&crate::meldung::repo::MeldungDaten<'_>>,
) -> Result<(EtbEintragAnzeige, bool), AppError> {
    let startwert = etb_startwert(pool, einsatz_id).await?;
    let (id, war_neu) = crate::write_retry!(pool, |conn| {
        if let Some(cid) = client_id {
            if let Some(id) = bestehende_client_id(&mut *conn, einsatz_id, cid).await? {
                // Die Route prüft das schon vor der Transaktion; hier hält es das Rennen
                // zweier Tabs, die beide an der frühen Prüfung vorbeikamen.
                let (typ, inhalt, mit_meldung): (String, String, bool) = sqlx::query_as(
                    "SELECT typ, inhalt, meldung_id IS NOT NULL FROM etb_eintrag WHERE id = ?",
                )
                .bind(id)
                .fetch_one(&mut *conn)
                .await?;
                let gebunden: Vec<i64> = sqlx::query_scalar(
                    "SELECT anhang_id FROM etb_eintrag_anhang WHERE eintrag_id = ?",
                )
                .bind(id)
                .fetch_all(&mut *conn)
                .await?;
                if !ist_derselbe_eintrag(
                    EintragStand {
                        typ: &typ,
                        inhalt: &inhalt,
                        anhaenge: &gebunden,
                        mit_meldung,
                    },
                    EintragStand {
                        typ: daten.typ,
                        inhalt: daten.inhalt,
                        anhaenge: anhang_ids,
                        mit_meldung: meldung.is_some(),
                    },
                ) {
                    return Err(AppError::Conflict(CLIENT_ID_KONFLIKT.into()));
                }
                return Ok((id, false));
            }
        }
        pruefe_anhaenge(&mut *conn, einsatz_id, erfasser_id, anhang_ids).await?;
        let id = einfuegen(
            &mut *conn,
            einsatz_id,
            erfasser_id,
            startwert,
            client_id,
            &daten,
        )
        .await?;
        for &aid in anhang_ids {
            sqlx::query("INSERT INTO etb_eintrag_anhang (eintrag_id, anhang_id) VALUES (?, ?)")
                .bind(id)
                .bind(aid)
                .execute(&mut *conn)
                .await?;
        }
        if let Some(m) = meldung {
            crate::meldung::repo::anlegen_zu_etb_tx(
                &mut *conn,
                einsatz_id,
                erfasser_id,
                client_id,
                id,
                m,
            )
            .await?;
        }
        Ok((id, true))
    })?;
    Ok((laden(pool, id).await?, war_neu))
}

/// Schritt 2 aus [`anlegen_idempotent`]: jeder genannte Anhang muss im Einsatz existieren
/// (sonst 400) und darf an KEINEM Linker hängen — Chat oder Register (sonst 422) — „eine Datei, ein
/// Lebenszyklus". Erst alle prüfen, dann schreiben: so bindet ein Fehler hinten nichts vorn.
///
/// Ein Anhang, den eine ANDERE Person hochgeladen hat, gilt als unbekannt, frei wie gebunden
/// (Review C1, design.md D12 von LFH-117; LFH-748, D1): gleiche Antwort, gleicher Wortlaut. Sonst
/// holte man sich einen fremden freien Upload über den eigenen Eintrag, oder läse aus 400/201/422
/// ab, welche IDs frei herumliegen und welche woran hängen — auch hinter einem gesperrten Modul.
/// „Schon gebunden" (422) gibt es nur für die eigene Datei: nur dort ist es ein Zustand, den die
/// Person kennt (Statuscode-Konvention, `src/AGENTS.md`).
/// Der Replay (Schritt 1) prüft nichts, und die Offline-Queue sendet nur unter dem Benutzer,
/// unter dem sie entstand (`fordere_offline_queue_benutzer`) — also unter der Hochladenden.
async fn pruefe_anhaenge(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    erfasser_id: i64,
    anhang_ids: &[i64],
) -> Result<(), AppError> {
    for &aid in anhang_ids {
        // Die Bindung kommt aus dem Linker-Register `anhang::repo::MODUL_LINKER` (src/AGENTS.md
        // „ETB-Anhänge", LFH-21) plus dem Chat: ein neuer Linker braucht dort einen Eintrag,
        // sonst bände das ETB dessen Dateien ein zweites Mal — der Registerguard macht das rot.
        let stand: Option<(bool, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT EXISTS (SELECT 1 FROM chat_nachricht_anhang c WHERE c.anhang_id = a.id) \
                 OR {}, \
                    a.hochgeladen_von \
             FROM anhang a WHERE a.id = ? AND a.einsatz_id = ?",
            crate::anhang::repo::modul_gebunden_sql("a")
        )))
        .bind(aid)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?;
        let gebunden = match stand {
            Some((_, von)) if von != erfasser_id => None,
            anders => anders.map(|(gebunden, _)| gebunden),
        };
        match gebunden {
            None => return Err(AppError::Validation(ANHANG_UNBEKANNT.into())),
            Some(true) => {
                return Err(AppError::UnprocessableEntity(
                    crate::anhang::repo::gebunden_meldung(),
                ))
            }
            Some(false) => {}
        }
    }
    Ok(())
}

/// Kopiert Dateien des Einsatzes und bindet die Kopien an den Eintrag `eintrag_id` (LFH-700,
/// Heraufstufen aus dem Chat). Neben [`anlegen_idempotent`] der zweite Schreibpfad in
/// `etb_eintrag_anhang`. Die Quelle bleibt unberührt: Sie wird NICHT gebunden. Eine Chat-Datei
/// am ETB sperrte sonst den Chat-Download, und „eine Datei, ein Lebenszyklus" (LFH-117) gälte
/// nicht mehr. Die Kopie ist eine neue, freie Datei, braucht also kein [`pruefe_anhaenge`].
///
/// `INSERT … SELECT` kopiert den BLOB innerhalb von SQLite, die Bytes laufen nicht durch Rust.
/// Übernommen werden auch `hochgeladen_von` und `erstellt_at` (design.md D4): die Herkunft
/// der Datei. Wer heraufgestuft hat, steht am Eintrag.
///
/// Ob die Datei kopiert werden DARF (sie hängt an der heraufgestuften Nachricht), prüft der
/// Aufrufer. Als Netz kopiert der Baustein selbst nie eine modulgebundene Datei
/// (`anhang::repo::MODUL_LINKER`) und nie eine aus einem anderen Einsatz. Beides ergibt 400, und
/// der Aufrufer rollt die Transaktion zurück.
pub(crate) async fn anhaenge_kopieren_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    eintrag_id: i64,
    anhang_ids: &[i64],
) -> Result<(), AppError> {
    for &quelle in anhang_ids {
        let kopie: Option<i64> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "INSERT INTO anhang \
               (einsatz_id, dateiname, mime, groesse, sha256, daten, hochgeladen_von, erstellt_at) \
             SELECT a.einsatz_id, a.dateiname, a.mime, a.groesse, a.sha256, a.daten, \
                    a.hochgeladen_von, a.erstellt_at \
             FROM anhang a WHERE a.id = ? AND a.einsatz_id = ? AND NOT {} RETURNING id",
            crate::anhang::repo::modul_gebunden_sql("a")
        )))
        .bind(quelle)
        .bind(einsatz_id)
        .fetch_optional(&mut *conn)
        .await?;
        let kopie = kopie.ok_or_else(|| AppError::Validation(ANHANG_UNBEKANNT.into()))?;
        sqlx::query("INSERT INTO etb_eintrag_anhang (eintrag_id, anhang_id) VALUES (?, ?)")
            .bind(eintrag_id)
            .bind(kopie)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

/// id des Eintrags mit dieser `(einsatz_id, client_id)`, falls vorhanden.
async fn bestehende_client_id(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    client_id: &str,
) -> Result<Option<i64>, AppError> {
    sqlx::query_scalar("SELECT id FROM etb_eintrag WHERE einsatz_id = ? AND client_id = ?")
        .bind(einsatz_id)
        .bind(client_id)
        .fetch_optional(&mut *conn)
        .await
        .map_err(Into::into)
}

/// Lädt einen bereits committeten Offline-Eintrag anhand seines einsatzgebundenen
/// Idempotenzschlüssels. Die Einsatz-ID ist Teil des Lookups und verhindert, dass dieselbe
/// `client_id` Daten eines anderen Einsatzes offenlegt.
pub async fn laden_nach_client_id(
    pool: &SqlitePool,
    einsatz_id: i64,
    client_id: &str,
) -> Result<Option<EtbEintragAnzeige>, AppError> {
    let id = {
        let mut conn = pool.acquire().await?;
        bestehende_client_id(&mut conn, einsatz_id, client_id).await?
    };
    match id {
        Some(id) => laden(pool, id).await.map(Some),
        None => Ok(None),
    }
}

/// Lädt einen einzelnen Eintrag als Anzeige (inkl. Erfasser-Name).
/// `NotFound`, wenn der Eintrag nicht existiert.
pub async fn laden(pool: &SqlitePool, id: i64) -> Result<EtbEintragAnzeige, AppError> {
    let mut eintrag = sqlx::query_as::<_, EtbEintragAnzeige>(
        "SELECT e.id, e.lfd_nr, e.typ, e.inhalt, e.von, e.an, e.meldeweg, e.veranlassung, \
                e.erfasser_id, b.anzeigename AS erfasser_name, e.erfasser_funktion, e.ereigniszeit, e.received_at, \
                e.erfasst_lokal_at, e.berichtigt_eintrag_id, e.lagebericht_id, e.auftrag_id, \
                e.befehl_id, e.meldung_id, \
                (SELECT m.lfd_nr FROM meldung m WHERE m.id = e.meldung_id) AS meldung_lfd_nr, \
                e.nachforderung_id, e.client_id, e.zeitstellen \
         FROM etb_eintrag e JOIN benutzer b ON b.id = e.erfasser_id \
         WHERE e.id = ?",
    )
    .bind(id)
    .fetch_optional(pool)
    .await?
    .ok_or(AppError::NotFound)?;
    folgeauftraege_nachladen(pool, std::slice::from_mut(&mut eintrag)).await?;
    anhaenge_nachladen(pool, std::slice::from_mut(&mut eintrag)).await?;
    berichtigungen_nachladen(pool, std::slice::from_mut(&mut eintrag)).await?;
    load_einheiten(pool, std::slice::from_mut(&mut eintrag)).await?;
    meldung_in_lage_nachladen(pool, std::slice::from_mut(&mut eintrag)).await?;
    Ok(eintrag)
}

/// Füllt `einheiten` (LLH-1266) für alle übergebenen Einträge mit EINER Abfrage nach — das
/// Muster von [`folgeauftraege_nachladen`]. Die Einsatzgrenze hält die Abfrage selbst (Join auf
/// den Eintrag), wie [`berichtigungen_nachladen`]. Aufgelöste Einheiten zählen mit: der Verweis
/// führt auf ihre lesende Ansicht.
async fn load_einheiten(
    pool: &SqlitePool,
    eintraege: &mut [EtbEintragAnzeige],
) -> Result<(), AppError> {
    if eintraege.is_empty() {
        return Ok(());
    }
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(
        "SELECT ez.eintrag_id, ee.id, ee.name FROM etb_eintrag_einheit ez \
         JOIN etb_eintrag g ON g.id = ez.eintrag_id \
         JOIN einsatz_einheit ee ON ee.id = ez.einheit_id AND ee.einsatz_id = g.einsatz_id \
         WHERE ez.eintrag_id IN (",
    );
    let mut ids = qb.separated(", ");
    for e in eintraege.iter() {
        ids.push_bind(e.id);
    }
    qb.push(") ORDER BY ee.id");
    let zeilen: Vec<(i64, i64, String)> = qb.build_query_as().fetch_all(pool).await?;
    if zeilen.is_empty() {
        return Ok(());
    }
    let index: HashMap<i64, usize> = eintraege
        .iter()
        .enumerate()
        .map(|(i, e)| (e.id, i))
        .collect();
    for (eintrag, id, name) in zeilen {
        if let Some(&i) = index.get(&eintrag) {
            eintraege[i].einheiten.push(EinheitVerweis { id, name });
        }
    }
    Ok(())
}

/// Hält fest, dass ein Eintrag eine Einheit nennt (Tabelle `etb_eintrag_einheit`, LLH-1266):
/// der Systemeintrag der Auflösung, damit der Filter „betrifft Einheit“ ihn findet und die
/// Zeitachse auf die aufgelöste Einheit verweist. Die Verknüpfung ist eine Spur der Einheit
/// (`einheit::repo::SPUREN_EINHEIT`): nur an eine Einheit hängen, die stehen bleibt.
pub async fn link_einheit_tx(
    conn: &mut SqliteConnection,
    eintrag_id: i64,
    einheit_id: i64,
) -> Result<(), AppError> {
    sqlx::query("INSERT OR IGNORE INTO etb_eintrag_einheit (eintrag_id, einheit_id) VALUES (?, ?)")
        .bind(eintrag_id)
        .bind(einheit_id)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Füllt `folgeauftraege` (LFH-636) für alle übergebenen Einträge mit EINER Abfrage nach —
/// kein N+1 je Zeile. Die IN-Liste ist durch [`MAX_LIMIT`] begrenzt. Die Zuordnung braucht
/// keinen Einsatz-Filter: die Einträge sind bereits einsatzgefiltert, und
/// `quell_etb_eintrag_id` wird beim Erteilen gegen denselben Einsatz geprüft
/// (`routes::etb::auftrag_erteilen`). Aufsteigend nach `lfd_nr`, bei Altbeständen ohne
/// Nummer nach `id`.
async fn folgeauftraege_nachladen(
    pool: &SqlitePool,
    eintraege: &mut [EtbEintragAnzeige],
) -> Result<(), AppError> {
    if eintraege.is_empty() {
        return Ok(());
    }
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(
        "SELECT quell_etb_eintrag_id, id, lfd_nr FROM auftrag WHERE quell_etb_eintrag_id IN (",
    );
    let mut ids = qb.separated(", ");
    for e in eintraege.iter() {
        ids.push_bind(e.id);
    }
    qb.push(") ORDER BY lfd_nr IS NULL, lfd_nr, id");
    let zeilen: Vec<(i64, i64, Option<i64>)> = qb.build_query_as().fetch_all(pool).await?;
    if zeilen.is_empty() {
        return Ok(());
    }
    let index: HashMap<i64, usize> = eintraege
        .iter()
        .enumerate()
        .map(|(i, e)| (e.id, i))
        .collect();
    for (quelle, id, lfd_nr) in zeilen {
        if let Some(&i) = index.get(&quelle) {
            eintraege[i]
                .folgeauftraege
                .push(FolgeauftragVerweis { id, lfd_nr });
        }
    }
    Ok(())
}

/// Füllt `berichtigt_durch` (LFH-689) für alle übergebenen Einträge mit EINER Abfrage nach —
/// kein N+1 je Zeile, Index `idx_etb_berichtigt` (Migration 0131). Ohne Listenfilter und ohne
/// Cursor: eine Berichtigung zählt auch, wenn sie auf einer anderen Seite stünde oder nicht zum
/// Filter passt. Die Einsatzgrenze hält die Abfrage SELBST (Join auf den Grundeintrag): die
/// Schreiber prüfen sie heute (`routes::etb` mit `gehoert_zu_einsatz`, Betreuung und Ablösung
/// über einsatzgefilterte Zeilen), die Datenbank nicht — ein künftiger Schreiber ohne Prüfung
/// legte sonst id und Nummer eines fremden Einsatzes offen. `typ = 'berichtigung'` wie der
/// Client-Index (`etb/zeitachseModell.ts`, `berichtigungsindex`).
async fn berichtigungen_nachladen(
    pool: &SqlitePool,
    eintraege: &mut [EtbEintragAnzeige],
) -> Result<(), AppError> {
    if eintraege.is_empty() {
        return Ok(());
    }
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(
        "SELECT b.berichtigt_eintrag_id, b.id, b.lfd_nr FROM etb_eintrag b \
         JOIN etb_eintrag g ON g.id = b.berichtigt_eintrag_id AND g.einsatz_id = b.einsatz_id \
         WHERE b.typ = 'berichtigung' AND b.berichtigt_eintrag_id IN (",
    );
    let mut ids = qb.separated(", ");
    for e in eintraege.iter() {
        ids.push_bind(e.id);
    }
    qb.push(") ORDER BY b.lfd_nr");
    let zeilen: Vec<(i64, i64, i64)> = qb.build_query_as().fetch_all(pool).await?;
    if zeilen.is_empty() {
        return Ok(());
    }
    let index: HashMap<i64, usize> = eintraege
        .iter()
        .enumerate()
        .map(|(i, e)| (e.id, i))
        .collect();
    for (grund, id, lfd_nr) in zeilen {
        if let Some(&i) = index.get(&grund) {
            eintraege[i]
                .berichtigt_durch
                .push(BerichtigungVerweis { id, lfd_nr });
        }
    }
    Ok(())
}

/// Welche der Einträge `ids` zu einer Meldung in der Lage gehören (LLH-2008): der Eintrag selbst
/// oder ein Glied seiner Kette `berichtigt_eintrag_id` hängt an einer Meldung desselben Einsatzes,
/// die lagerelevant oder eine Lagemeldung ist. Gelesen wird nur `etb_eintrag.meldung_id`
/// (Primärschlüssel der Meldung): `meldung::repo::verlinke_tx` setzt beide Richtungen zugleich,
/// und auf `meldung.etb_meldung_id` liegt kein Index (ein OR über beide las je Glied alle
/// Meldungen des Einsatzes, LLH-2008: 500 Einträge bei 10.000 Meldungen über 800 ms). `CROSS JOIN`
/// hält die Reihenfolge Kette → Eintrag → Meldung, jeder Schritt über den Primärschlüssel; ohne
/// las SQLite je nach Statistik `etb_eintrag` ganz. Eine Abfrage für alle; die IN-Liste ist durch
/// [`MAX_LIMIT`] begrenzt.
pub async fn meldung_in_lage(pool: &SqlitePool, ids: &[i64]) -> Result<HashSet<i64>, AppError> {
    if ids.is_empty() {
        return Ok(HashSet::new());
    }
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(
        "WITH RECURSIVE kette(start, id, einsatz_id) AS ( \
           SELECT e.id, e.id, e.einsatz_id FROM etb_eintrag e WHERE e.id IN (",
    );
    let mut liste = qb.separated(", ");
    for &id in ids {
        liste.push_bind(id);
    }
    qb.push(
        ") UNION \
           SELECT k.start, e.berichtigt_eintrag_id, k.einsatz_id FROM kette k \
           JOIN etb_eintrag e ON e.id = k.id AND e.einsatz_id = k.einsatz_id \
           WHERE e.berichtigt_eintrag_id IS NOT NULL \
         ) \
         SELECT DISTINCT k.start FROM kette k \
         CROSS JOIN etb_eintrag e ON e.id = k.id \
         CROSS JOIN meldung m ON m.id = e.meldung_id AND m.einsatz_id = k.einsatz_id \
          AND (m.lagerelevant = 1 OR m.meldungsart = ",
    );
    qb.push_bind(crate::meldung::ART_LAGEMELDUNG);
    qb.push(")");
    let treffer: Vec<i64> = qb.build_query_scalar().fetch_all(pool).await?;
    Ok(treffer.into_iter().collect())
}

/// Füllt `meldung_in_lage` (LLH-2008) für alle übergebenen Einträge mit EINER Abfrage nach.
async fn meldung_in_lage_nachladen(
    pool: &SqlitePool,
    eintraege: &mut [EtbEintragAnzeige],
) -> Result<(), AppError> {
    let ids: Vec<i64> = eintraege.iter().map(|e| e.id).collect();
    let in_lage = meldung_in_lage(pool, &ids).await?;
    for e in eintraege.iter_mut() {
        e.meldung_in_lage = in_lage.contains(&e.id);
    }
    Ok(())
}

/// Füllt `anhaenge` (LFH-117) für alle übergebenen Einträge mit EINER Abfrage nach — das
/// Muster von [`folgeauftraege_nachladen`], kein N+1 je Zeile. Die IN-Liste ist durch
/// [`MAX_LIMIT`] begrenzt. Aufsteigend nach `anhang.id`. Die Bytes bleiben in der Tabelle.
async fn anhaenge_nachladen(
    pool: &SqlitePool,
    eintraege: &mut [EtbEintragAnzeige],
) -> Result<(), AppError> {
    if eintraege.is_empty() {
        return Ok(());
    }
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(
        "SELECT l.eintrag_id, a.id, a.einsatz_id, a.dateiname, a.mime, a.groesse, \
                a.hochgeladen_von, a.erstellt_at \
         FROM etb_eintrag_anhang l JOIN anhang a ON a.id = l.anhang_id \
         WHERE l.eintrag_id IN (",
    );
    let mut ids = qb.separated(", ");
    for e in eintraege.iter() {
        ids.push_bind(e.id);
    }
    qb.push(") ORDER BY a.id");
    #[allow(clippy::type_complexity)]
    let zeilen: Vec<(i64, i64, i64, String, String, i64, i64, String)> =
        qb.build_query_as().fetch_all(pool).await?;
    if zeilen.is_empty() {
        return Ok(());
    }
    let index: HashMap<i64, usize> = eintraege
        .iter()
        .enumerate()
        .map(|(i, e)| (e.id, i))
        .collect();
    for (eintrag_id, id, einsatz_id, dateiname, mime, groesse, hochgeladen_von, erstellt_at) in
        zeilen
    {
        if let Some(&i) = index.get(&eintrag_id) {
            eintraege[i].anhaenge.push(crate::anhang::AnhangAnzeige {
                id,
                einsatz_id,
                dateiname,
                mime,
                groesse,
                hochgeladen_von,
                erstellt_at,
            });
        }
    }
    Ok(())
}

/// Hängt `anhang_id` an genau diesem Eintrag dieses Einsatzes? Die EINE Zugriffsfrage des
/// ETB-Downloads (LFH-117, design.md D6): kein Treffer heißt 404, gleich ob Einsatz, Eintrag
/// oder Anhang nicht passt — die Antwort verrät nicht, welcher der drei.
pub async fn anhang_am_eintrag(
    pool: &SqlitePool,
    einsatz_id: i64,
    eintrag_id: i64,
    anhang_id: i64,
) -> Result<bool, AppError> {
    let treffer: Option<i64> = sqlx::query_scalar(
        "SELECT 1 FROM etb_eintrag_anhang l JOIN etb_eintrag e ON e.id = l.eintrag_id \
         WHERE l.anhang_id = ? AND l.eintrag_id = ? AND e.einsatz_id = ?",
    )
    .bind(anhang_id)
    .bind(eintrag_id)
    .bind(einsatz_id)
    .fetch_optional(pool)
    .await?;
    Ok(treffer.is_some())
}

/// Laufende Nummer eines Eintrags dieses Einsatzes (für den Vermerk eines Original-Abrufs,
/// LFH-747); unbekannt oder fremd → `NotFound`.
pub async fn lfd_nr(pool: &SqlitePool, einsatz_id: i64, eintrag_id: i64) -> Result<i64, AppError> {
    sqlx::query_scalar("SELECT lfd_nr FROM etb_eintrag WHERE id = ? AND einsatz_id = ?")
        .bind(eintrag_id)
        .bind(einsatz_id)
        .fetch_optional(pool)
        .await?
        .ok_or(AppError::NotFound)
}

/// Prüft, ob ein Eintrag mit `eintrag_id` zum angegebenen `einsatz_id` gehört.
/// Für die Validierung von Berichtigungs-Verweisen.
pub async fn gehoert_zu_einsatz(
    pool: &SqlitePool,
    eintrag_id: i64,
    einsatz_id: i64,
) -> Result<bool, AppError> {
    let treffer: Option<i64> =
        sqlx::query_scalar("SELECT 1 FROM etb_eintrag WHERE id = ? AND einsatz_id = ?")
            .bind(eintrag_id)
            .bind(einsatz_id)
            .fetch_optional(pool)
            .await?;
    Ok(treffer.is_some())
}

/// Standard-Seitengröße der ETB-Abfrage.
pub const STANDARD_LIMIT: i64 = 100;
/// Maximale Seitengröße (Schutz vor Riesen-Responses).
pub const MAX_LIMIT: i64 = 500;

/// Ordnung der ETB-Liste (LLH-2289): nach laufender Nummer (Vorgabe) oder nach Ereigniszeit.
/// Sie betrifft nur die Seitenfolge und den Cursor, nie die Menge: Zählungen kennen sie nicht.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub enum EtbOrdnung {
    #[default]
    Nr,
    Zeit,
}

impl EtbOrdnung {
    /// Wire-Wert (`?ordnung=`); `None` bei unbekanntem Wert.
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "nr" => Some(Self::Nr),
            "zeit" => Some(Self::Zeit),
            _ => None,
        }
    }
}

/// Cursor der Zeit-Ordnung: die Kennung (`etb_eintrag.id`) eines Eintrags desselben Einsatzes.
/// Verglichen wird das Paar `(ereigniszeit, lfd_nr)` dieses Eintrags, nicht die Kennung selbst.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ZeitCursor {
    /// Ältere Seite, ohne den Cursor-Eintrag (`<`).
    Before(i64),
    /// Ältere Seite, mit dem Cursor-Eintrag (`<=`).
    Bis(i64),
    /// Neuere Seite, ohne den Cursor-Eintrag (`>`).
    After(i64),
    /// Neuere Seite, mit dem Cursor-Eintrag (`>=`).
    Ab(i64),
}

impl ZeitCursor {
    fn eintrag_id(self) -> i64 {
        match self {
            Self::Before(id) | Self::Bis(id) | Self::After(id) | Self::Ab(id) => id,
        }
    }
}

/// Filter- und Pagination-Parameter für die ETB-Abfrage.
/// Alle Filter sind optional und werden mit UND verknüpft.
#[derive(Debug, Default)]
pub struct EtbFilter {
    /// Volltextsuche (FTS5) über Inhalt/Von/An/Veranlassung. Wird in Task 6 ausgewertet.
    pub q: Option<String>,
    /// Eintragstyp-Filter (z.B. "meldung").
    pub typ: Option<String>,
    /// Untere Grenze `ereigniszeit >=` (normalisiert).
    pub von_zeit: Option<String>,
    /// Obere Grenze `ereigniszeit <=` (normalisiert).
    pub bis_zeit: Option<String>,
    /// Filter nach Erfasser.
    pub erfasser_id: Option<i64>,
    /// Filter „betrifft Einheit" (LFH-616). Ein ETB-Eintrag hat keine Einheit-Spalte; er
    /// betrifft eine Einheit, wenn EINER von zwei Wegen trägt:
    /// 1. **Festgehalten beim Schreiben** (Tabelle `etb_eintrag_einheit`): der Eintrag hängt an
    ///    einem Auftrag, und die Einheit war Empfänger, als er geschrieben wurde (LLH-1175;
    ///    Anordnung und Vollzugsmeldung), oder er ist der Systemeintrag ihrer Auflösung
    ///    (LLH-1266). Nach einer Berichtigung bleibt die Erteilung beim alten Kreis, die
    ///    Anordnung „… geändert: Empfänger …“ steht unter altem und neuem.
    /// 2. **Name in von/an**: `von` oder `an` ist — getrimmt, ASCII-Groß/Klein egal — der
    ///    AKTUELLE Einheitsname. Das deckt den freien Funkverkehr ab, die Mehrheit im ETB.
    ///    Grenzen, bewusst: nach einer Umbenennung fallen ältere Einträge heraus; eine
    ///    Empfängerliste in `an` trifft nicht exakt (die fängt Weg 1); Funkrufnamen der
    ///    Fahrzeuge einer Einheit zählen nicht mit.
    ///
    /// Eine Einheit aus einem fremden Einsatz liefert über `ee.einsatz_id = e.einsatz_id`
    /// nichts statt fremder Treffer.
    pub einheit_id: Option<i64>,
    /// Systemeinträge ausschließen (LFH-958, Schalter „Systemeinträge zeigen“). Nie zusammen
    /// mit `typ = system` (der Handler weist das ab).
    pub ohne_system: bool,
    /// Cursor: nur Einträge mit `lfd_nr <` diesem Wert (für ältere Seiten).
    pub before_lfd_nr: Option<i64>,
    /// Cursor nach oben (LFH-947): die `limit` Einträge mit der kleinsten `lfd_nr >` diesem
    /// Wert, geliefert absteigend wie jede Seite. Nie zusammen mit `before_lfd_nr` (der Handler
    /// weist das ab).
    pub after_lfd_nr: Option<i64>,
    /// Ordnung der Seite (LLH-2289). Bei `Zeit` gilt der `zeit_cursor`, bei `Nr` die
    /// `*_lfd_nr`-Cursor; der Handler weist die Mischung ab.
    pub ordnung: EtbOrdnung,
    /// Cursor der Zeit-Ordnung (LLH-2289), nur mit `ordnung = Zeit`.
    pub zeit_cursor: Option<ZeitCursor>,
    /// Seitengröße (vom Handler auf [1, MAX_LIMIT] geklemmt).
    pub limit: i64,
}

impl EtbFilter {
    /// Die Filtermerkmale ohne Cursor und Limit — genau das, was auch die Zählungen
    /// ([`zaehle`], [`anzahl`]) bekommen.
    pub fn merkmale(&self) -> EtbZaehlFilter {
        EtbZaehlFilter {
            q: self.q.clone(),
            typ: self.typ.clone(),
            von_zeit: self.von_zeit.clone(),
            bis_zeit: self.bis_zeit.clone(),
            erfasser_id: self.erfasser_id,
            einheit_id: self.einheit_id,
            ohne_system: self.ohne_system,
        }
    }
}

/// Die Filtermerkmale der ETB-Abfrage OHNE Seitenparameter (LFH-612). Die Zählungen nehmen
/// bewusst diesen Typ und nicht [`EtbFilter`]: sie können damit gar keinen Cursor und kein
/// Limit bekommen, eine „Gesamtzahl" über eine Seite ist strukturell ausgeschlossen.
/// Die Bedeutung der Felder steht an [`EtbFilter`].
#[derive(Debug, Default, Clone)]
pub struct EtbZaehlFilter {
    pub q: Option<String>,
    pub typ: Option<String>,
    pub von_zeit: Option<String>,
    pub bis_zeit: Option<String>,
    pub erfasser_id: Option<i64>,
    pub einheit_id: Option<i64>,
    pub ohne_system: bool,
}

/// Schreibt FTS-Join und WHERE-Bedingung einer ETB-Abfrage (Einsatz + Filtermerkmale) in
/// `qb`. **Die eine Quelle** für Liste und beide Zählungen (LFH-612, LFH-619): zählte eine
/// Zählung mit einer eigenen Bedingung, liefen Kopf („n Treffer") und Liste bei der ersten
/// Abweichung still auseinander — ohne roten Test, ohne Fehlerbild.
///
/// Erwartet, dass `qb` bis zum `FROM etb_eintrag e …` gefüllt ist; der Aufrufer hängt danach
/// Cursor, `GROUP BY`, `ORDER BY`, `LIMIT` an.
fn filter_bedingung(qb: &mut QueryBuilder<Sqlite>, einsatz_id: i64, filter: &EtbZaehlFilter) {
    // FTS-Join nur, wenn ein Volltext-Query gesetzt ist.
    // Der Join verbindet nur per rowid; das MATCH gehört in die WHERE-Klausel
    // (FTS5 wertet MATCH nur als top-level AND-Term gegen die FTS-Tabelle aus).
    let fts: Option<String> = filter
        .q
        .as_deref()
        .filter(|s| !s.is_empty())
        .map(fts_query)
        // Falls die Eingabe nur Sonderzeichen war, ist die FTS-Query leer → kein Filter.
        .filter(|s| !s.is_empty());
    // FTS-Tabelle NICHT aliasen: das MATCH-Prädikat muss die FTS-Tabelle beim
    // Originalnamen ansprechen (`etb_eintrag_fts MATCH ?`). Eine Alias-Kurzform
    // wie `f MATCH ?` lehnt SQLite mit "no such column: f" ab.
    if fts.is_some() {
        qb.push(" JOIN etb_eintrag_fts ON etb_eintrag_fts.rowid = e.id");
    }

    qb.push(" WHERE e.einsatz_id = ");
    qb.push_bind(einsatz_id);

    if let Some(fts_q) = fts {
        qb.push(" AND etb_eintrag_fts MATCH ");
        qb.push_bind(fts_q);
    }

    if let Some(typ) = &filter.typ {
        qb.push(" AND e.typ = ");
        qb.push_bind(typ.clone());
    }
    if filter.ohne_system {
        qb.push(" AND e.typ <> 'system'");
    }
    if let Some(v) = &filter.von_zeit {
        qb.push(" AND e.ereigniszeit >= ");
        qb.push_bind(v.clone());
    }
    if let Some(b) = &filter.bis_zeit {
        qb.push(" AND e.ereigniszeit <= ");
        qb.push_bind(b.clone());
    }
    if let Some(eid) = filter.erfasser_id {
        qb.push(" AND e.erfasser_id = ");
        qb.push_bind(eid);
    }
    if let Some(einheit) = filter.einheit_id {
        qb.push(
            " AND (EXISTS (SELECT 1 FROM etb_eintrag_einheit ez \
                           WHERE ez.eintrag_id = e.id AND ez.einheit_id = ",
        );
        qb.push_bind(einheit);
        qb.push(
            ") OR EXISTS (SELECT 1 FROM einsatz_einheit ee \
                          WHERE ee.einsatz_id = e.einsatz_id AND ee.id = ",
        );
        qb.push_bind(einheit);
        qb.push(
            " AND (TRIM(e.von) = ee.name COLLATE NOCASE \
                               OR TRIM(e.an) = ee.name COLLATE NOCASE)))",
        );
    }
}

/// Fragt Einträge eines Einsatzes ab, in einer von zwei Ordnungen (LLH-2289); jede Seite
/// kommt absteigend, neueste zuerst.
///
/// - `EtbOrdnung::Nr`: `lfd_nr DESC`, Cursor über `before_lfd_nr` (ältere Seite) bzw.
///   `after_lfd_nr` (neuere Seite).
/// - `EtbOrdnung::Zeit`: `ereigniszeit DESC, lfd_nr DESC`. Der Cursor ist ein Eintrag; verglichen
///   wird dessen Paar `(ereigniszeit, lfd_nr)` als Row-Value, damit Einträge mit derselben
///   Sekunde nicht über die Seitengrenze fallen. `ereigniszeit` ist überall
///   `YYYY-MM-DD HH:MM:SS` (UTC), die Textordnung ist die Zeitordnung. Fehlt der Cursor-Eintrag im
///   Einsatz, ist das 422 (sonst täuschte eine leere Seite ein Listenende vor).
///
/// Aufsteigende Lesungen (`after`, `ab`) werden umgedreht, damit die Seite DIREKT am Cursor
/// beginnt (absteigend gelesen käme die neueste Seite, und der Weg zurück nach oben hätte eine
/// Lücke).
pub async fn abfrage(
    pool: &SqlitePool,
    einsatz_id: i64,
    filter: &EtbFilter,
) -> Result<Vec<EtbEintragAnzeige>, AppError> {
    // Der Join auf `benutzer` liefert nur `erfasser_name` und filtert nichts
    // (`erfasser_id` ist ein NOT-NULL-Fremdschlüssel) — deshalb steht er hier und nicht
    // in der gemeinsamen Bedingung, die die Zählungen ohne ihn fahren.
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new(
        "SELECT e.id, e.lfd_nr, e.typ, e.inhalt, e.von, e.an, e.meldeweg, e.veranlassung, \
                e.erfasser_id, b.anzeigename AS erfasser_name, e.erfasser_funktion, e.ereigniszeit, e.received_at, \
                e.erfasst_lokal_at, e.berichtigt_eintrag_id, e.lagebericht_id, e.auftrag_id, \
                e.befehl_id, e.meldung_id, \
                (SELECT m.lfd_nr FROM meldung m WHERE m.id = e.meldung_id) AS meldung_lfd_nr, \
                e.nachforderung_id, e.client_id, e.zeitstellen \
         FROM etb_eintrag e JOIN benutzer b ON b.id = e.erfasser_id",
    );
    filter_bedingung(&mut qb, einsatz_id, &filter.merkmale());

    let aufsteigend = match filter.ordnung {
        EtbOrdnung::Nr => {
            if let Some(cursor) = filter.before_lfd_nr {
                qb.push(" AND e.lfd_nr < ");
                qb.push_bind(cursor);
            }
            if let Some(cursor) = filter.after_lfd_nr {
                qb.push(" AND e.lfd_nr > ");
                qb.push_bind(cursor);
                qb.push(" ORDER BY e.lfd_nr ASC LIMIT ");
                true
            } else {
                qb.push(" ORDER BY e.lfd_nr DESC LIMIT ");
                false
            }
        }
        EtbOrdnung::Zeit => {
            let mut aufsteigend = false;
            if let Some(cursor) = filter.zeit_cursor {
                zeit_cursor_pruefen(pool, einsatz_id, cursor.eintrag_id()).await?;
                let (vergleich, auf) = match cursor {
                    ZeitCursor::Before(_) => ("<", false),
                    ZeitCursor::Bis(_) => ("<=", false),
                    ZeitCursor::After(_) => (">", true),
                    ZeitCursor::Ab(_) => (">=", true),
                };
                aufsteigend = auf;
                qb.push(" AND (e.ereigniszeit, e.lfd_nr) ");
                qb.push(vergleich);
                qb.push(
                    " (SELECT c.ereigniszeit, c.lfd_nr FROM etb_eintrag c \
                       WHERE c.id = ",
                );
                qb.push_bind(cursor.eintrag_id());
                qb.push(" AND c.einsatz_id = ");
                qb.push_bind(einsatz_id);
                qb.push(")");
            }
            qb.push(if aufsteigend {
                " ORDER BY e.ereigniszeit ASC, e.lfd_nr ASC LIMIT "
            } else {
                " ORDER BY e.ereigniszeit DESC, e.lfd_nr DESC LIMIT "
            });
            aufsteigend
        }
    };
    qb.push_bind(filter.limit);

    let mut eintraege = qb
        .build_query_as::<EtbEintragAnzeige>()
        .fetch_all(pool)
        .await?;
    // Jede Seite liefert dieselbe Ordnung: neueste zuerst.
    if aufsteigend {
        eintraege.reverse();
    }
    folgeauftraege_nachladen(pool, &mut eintraege).await?;
    anhaenge_nachladen(pool, &mut eintraege).await?;
    berichtigungen_nachladen(pool, &mut eintraege).await?;
    load_einheiten(pool, &mut eintraege).await?;
    meldung_in_lage_nachladen(pool, &mut eintraege).await?;
    Ok(eintraege)
}

/// Der Cursor-Eintrag der Zeit-Ordnung muss im Einsatz liegen: 422 sonst (ein Fremder oder
/// Unbekannter lieferte eine leere Seite, die wie das Listenende aussähe).
async fn zeit_cursor_pruefen(
    pool: &SqlitePool,
    einsatz_id: i64,
    eintrag_id: i64,
) -> Result<(), AppError> {
    if gehoert_zu_einsatz(pool, eintrag_id, einsatz_id).await? {
        Ok(())
    } else {
        Err(AppError::UnprocessableEntity(
            "Der Cursor-Eintrag liegt nicht in diesem Einsatz".into(),
        ))
    }
}

/// Zählt die Einträge, die [`abfrage`] mit denselben Filtermerkmalen liefern würde — OHNE
/// Seitendeckel (LFH-619, Sammeltreffer der Sprungpalette). Die Bedingung kommt aus
/// [`filter_bedingung`], derselben Funktion wie bei der Liste.
pub async fn anzahl(
    pool: &SqlitePool,
    einsatz_id: i64,
    filter: &EtbZaehlFilter,
) -> Result<i64, AppError> {
    let mut qb: QueryBuilder<Sqlite> = QueryBuilder::new("SELECT COUNT(*) FROM etb_eintrag e");
    filter_bedingung(&mut qb, einsatz_id, filter);
    qb.build_query_scalar::<i64>()
        .fetch_one(pool)
        .await
        .map_err(Into::into)
}

/// Zählt die Einträge eines Einsatzes je Typ über dieselbe Bedingung wie [`abfrage`]
/// (LFH-612). Liefert die Rohzeilen `(typ, anzahl)`; die Zuordnung zu den Feldern macht
/// [`super::zaehler::EtbZaehlerAnzeige::aus_zeilen`] mit einem vollständigen `match`.
pub async fn zaehle(
    pool: &SqlitePool,
    einsatz_id: i64,
    filter: &EtbZaehlFilter,
) -> Result<Vec<(String, i64)>, AppError> {
    let mut qb: QueryBuilder<Sqlite> =
        QueryBuilder::new("SELECT e.typ, COUNT(*) FROM etb_eintrag e");
    filter_bedingung(&mut qb, einsatz_id, filter);
    qb.push(" GROUP BY e.typ");
    qb.build_query_as::<(String, i64)>()
        .fetch_all(pool)
        .await
        .map_err(Into::into)
}

/// Zählt die Einträge mit `from <= ereigniszeit < to` je Abschnitt von `step_seconds` Sekunden
/// ab `from`, über dieselbe Bedingung wie [`abfrage`] ohne Filter. Liefert nur die belegten
/// Abschnitte als `(Nummer ab 0, Zahl)`. `from` und `to` stehen im Format der Spalte
/// (`crate::zeit::FORMAT`), der Bereich läuft als Textvergleich über den Index
/// `(einsatz_id, ereigniszeit, lfd_nr)`.
pub async fn timeline(
    pool: &SqlitePool,
    einsatz_id: i64,
    from: &str,
    to: &str,
    step_seconds: i64,
) -> Result<Vec<(i64, i64)>, AppError> {
    let mut qb: QueryBuilder<Sqlite> =
        QueryBuilder::new("SELECT (unixepoch(e.ereigniszeit) - unixepoch(");
    qb.push_bind(from);
    qb.push(")) / ");
    qb.push_bind(step_seconds);
    qb.push(" AS abschnitt, COUNT(*) FROM etb_eintrag e");
    filter_bedingung(&mut qb, einsatz_id, &EtbZaehlFilter::default());
    qb.push(" AND e.ereigniszeit >= ");
    qb.push_bind(from);
    qb.push(" AND e.ereigniszeit < ");
    qb.push_bind(to);
    qb.push(" GROUP BY abschnitt");
    qb.build_query_as::<(i64, i64)>()
        .fetch_all(pool)
        .await
        .map_err(Into::into)
}

/// Höchstens so viele Suchwörter gehen in die FTS-Abfrage des ETB (s. [`fts_query`]).
const SUCHE_WOERTER_MAX: usize = 10;

/// Wandelt eine Nutzereingabe in eine sichere FTS5-Query um: jedes Token wird
/// als Phrase in Anführungszeichen gesetzt (interne `"` verdoppelt), Tokens mit
/// Leerzeichen verbunden (FTS5 = implizites UND). Verhindert Syntaxfehler bei
/// Sonderzeichen wie `:`, `*`, `AND`.
///
/// Jede Phrase trägt ein Präfix-`*`: die Suche trifft Wortanfänge („Deich“ →
/// „Deichbruch“), keine Wortmitten (LFH-880, Spec `etb-volltextsuche`). FTS5 wendet
/// das `*` auf das letzte Token der Phrase an (`"B-1"*` → `b` gefolgt von `1…`).
///
/// Tokens ohne alphanumerische Zeichen (z.B. `*`, `:`) werden verworfen: sie
/// würden nach dem Quoten zu einer leeren Phrase, die FTS5 als Syntaxfehler
/// ablehnt. Enthält die Eingabe nur solche Tokens, ist das Ergebnis ein leerer
/// String (der Aufrufer behandelt leeres `q` als „kein Filter").
///
/// Höchstens [`SUCHE_WOERTER_MAX`] Wörter gehen in die Abfrage, weitere fallen still weg
/// (LLH-2196, QUER-02): jedes Präfix-Wort durchläuft seinen Begriffsbereich im Index aller
/// Einsätze, die Laufzeit wächst mit der Wortzahl. Gekappt statt abgelehnt, wie die Ortssuche
/// (`geocoding/offline.rs`): ein elftes Wort liefert höchstens mehr Treffer, keinen Fehler.
fn fts_query(eingabe: &str) -> String {
    eingabe
        .split_whitespace()
        .filter(|t| t.chars().any(|c| c.is_alphanumeric()))
        .take(SUCHE_WOERTER_MAX)
        .map(|t| format!("\"{}\"*", t.replace('"', "\"\"")))
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::etb::EtbTyp;

    /// Legt Org (id=1), einen Benutzer und einen Einsatz an;
    /// liefert (benutzer_id, einsatz_id).
    async fn setup(pool: &SqlitePool) -> (i64, i64) {
        sqlx::query("INSERT OR IGNORE INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT OR IGNORE INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Leitung', 'leit', 'h')",
        )
        .execute(pool)
        .await
        .unwrap();
        let benutzer_id: i64 =
            sqlx::query_scalar("SELECT id FROM benutzer WHERE benutzername = 'leit'")
                .fetch_one(pool)
                .await
                .unwrap();
        let einsatz_id: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        (benutzer_id, einsatz_id)
    }

    fn daten(inhalt: &str) -> EintragDaten<'_> {
        EintragDaten {
            typ: "meldung",
            inhalt,
            von: None,
            an: None,
            meldeweg: None,
            veranlassung: None,
            ereigniszeit: Some("2026-05-23 10:00:00"),
            erfasst_lokal_at: None,
            berichtigt_eintrag_id: None,
        }
    }

    #[tokio::test]
    async fn anlegen_idempotent_gleiche_client_id_ist_replay_ohne_dublette() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;

        let (e1, neu1) = anlegen_idempotent(
            &pool,
            einsatz,
            benutzer,
            Some("uuid-1"),
            &[],
            daten("Erste"),
        )
        .await
        .unwrap();
        assert!(neu1, "erster Insert ist neu");

        // Retry mit derselben client_id (verlorene Antwort / Doppel-Flush) → bestehender
        // Eintrag, KEINE Dublette, war_neu=false.
        let (e1_wieder, neu2) = anlegen_idempotent(
            &pool,
            einsatz,
            benutzer,
            Some("uuid-1"),
            &[],
            daten("Erste"),
        )
        .await
        .unwrap();
        assert!(!neu2, "Replay derselben client_id ist nicht neu");
        assert_eq!(e1.id, e1_wieder.id, "Replay liefert dieselbe id");
        assert_eq!(
            e1.lfd_nr, e1_wieder.lfd_nr,
            "Replay liefert dieselbe lfd_nr"
        );

        let count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ?")
                .bind(einsatz)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(count, 1, "kein doppelter Eintrag trotz zweitem Aufruf");
    }

    /// LLH-2434: ein Systemtext mit Marken wird ohne Marken gespeichert, die Stellen daneben;
    /// ein Eintrag vom Client trägt keine Beilage, auch wenn er Marken enthielte.
    #[tokio::test]
    async fn systemtext_speichert_wortlaut_und_zeitstellen() {
        use crate::einsatz::einstellungen::Zeitdarstellung;
        use crate::zeitdarstellung::Zeitstil;
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let stil = Zeitstil::new(
            crate::einsatz::nummer::ZEITZONE_VORGABE,
            Zeitdarstellung::Taktisch,
        )
        .mit_stellen();
        let text = format!("Frist {}.", stil.zeitpunkt_text("2026-12-03 14:11:00"));

        let (e, _) = anlegen_idempotent(&pool, einsatz, benutzer, None, &[], daten(&text))
            .await
            .unwrap();
        let e = laden(&pool, e.id).await.unwrap();
        assert_eq!(e.inhalt, "Frist 031511dez26.");
        let stellen = e.zeitstellen.expect("Systemtext trägt seine Zeitstellen");
        assert_eq!(stellen.len(), 1);
        assert_eq!((stellen[0].anfang, stellen[0].laenge), (6, 11));
        assert_eq!(stellen[0].wert, "2026-12-03 14:11:00");

        let (c, _) =
            anlegen_idempotent(&pool, einsatz, benutzer, Some("uuid-z"), &[], daten(&text))
                .await
                .unwrap();
        let c = laden(&pool, c.id).await.unwrap();
        assert_eq!(c.inhalt, "Frist 031511dez26.");
        assert!(c.zeitstellen.is_none(), "Eintrag vom Client ohne Beilage");

        let (h, _) = anlegen_idempotent(&pool, einsatz, benutzer, None, &[], daten("Ohne Zeit"))
            .await
            .unwrap();
        assert!(laden(&pool, h.id).await.unwrap().zeitstellen.is_none());
    }

    fn meldung_daten(art: &str) -> crate::meldung::repo::MeldungDaten<'_> {
        crate::meldung::repo::MeldungDaten {
            absender: "Florian 3",
            empfaenger: Some("ELW 1"),
            empfaenger_funktion: None,
            meldeweg: "funk",
            inhalt: "Lage",
            meldungsart: art,
            prioritaet: "normal",
            richtung: "intern",
            ereigniszeit: "2026-05-23 10:00:00",
            eingang_at: "2026-05-23 10:01:00",
            bestaetigung_pflicht: false,
            bestaetigung_frist_at: None,
            einheit_id: None,
            abschnitt_id: None,
            geo: None,
            lage_ort: None,
        }
    }

    async fn zahl(pool: &SqlitePool, tabelle: &str, einsatz: i64) -> i64 {
        sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT COUNT(*) FROM {tabelle} WHERE einsatz_id = ?"
        )))
        .bind(einsatz)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    #[tokio::test]
    async fn mit_meldung_entsteht_ein_eintrag_und_eine_verlinkte_lagemeldung() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let m = meldung_daten("lagemeldung");
        let (e, neu) = anlegen_idempotent_mit_meldung(
            &pool,
            einsatz,
            benutzer,
            Some("c-m"),
            &[],
            EintragDaten {
                typ: "lage",
                ..daten("Lage")
            },
            Some(&m),
        )
        .await
        .unwrap();
        assert!(neu);
        let mid = e.meldung_id.expect("Verweis auf die Meldung");
        let (etb_id, lagerelevant, cid): (i64, bool, String) = sqlx::query_as(
            "SELECT etb_meldung_id, lagerelevant, client_id FROM meldung WHERE id = ?",
        )
        .bind(mid)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(etb_id, e.id, "Backlink der Meldung");
        assert!(lagerelevant, "Invariante Art Lagemeldung ⇒ lagerelevant");
        assert_eq!(cid, "c-m", "dieselbe client_id");
        assert_eq!(
            zahl(&pool, "etb_eintrag", einsatz).await,
            1,
            "kein Auto-ETB"
        );
    }

    #[tokio::test]
    async fn scheitert_die_meldung_entsteht_auch_kein_eintrag() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let m = meldung_daten("brieftaube");
        let err = anlegen_idempotent_mit_meldung(
            &pool,
            einsatz,
            benutzer,
            None,
            &[],
            daten("x"),
            Some(&m),
        )
        .await
        .unwrap_err();
        assert!(matches!(err, AppError::Validation(_)), "{err:?}");
        assert_eq!(
            zahl(&pool, "etb_eintrag", einsatz).await,
            0,
            "eine Transaktion"
        );
        assert_eq!(zahl(&pool, "meldung", einsatz).await, 0);
    }

    #[tokio::test]
    async fn wiederholung_mit_anderer_kopplung_ist_konflikt() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        anlegen_idempotent(&pool, einsatz, benutzer, Some("c-k"), &[], daten("A"))
            .await
            .unwrap();
        let m = meldung_daten("sonstige");
        let err = anlegen_idempotent_mit_meldung(
            &pool,
            einsatz,
            benutzer,
            Some("c-k"),
            &[],
            daten("A"),
            Some(&m),
        )
        .await
        .unwrap_err();
        assert!(matches!(err, AppError::Conflict(_)), "{err:?}");
        assert_eq!(zahl(&pool, "meldung", einsatz).await, 0);
    }

    #[tokio::test]
    async fn anlegen_idempotent_ohne_client_id_immer_neu() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;

        let (_e1, neu1) = anlegen_idempotent(&pool, einsatz, benutzer, None, &[], daten("A"))
            .await
            .unwrap();
        let (_e2, neu2) = anlegen_idempotent(&pool, einsatz, benutzer, None, &[], daten("B"))
            .await
            .unwrap();
        assert!(neu1 && neu2, "ohne client_id ist jeder Insert neu");

        let count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ?")
                .bind(einsatz)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(count, 2, "ohne client_id kein Dedup");
    }

    /// Datei-DB mit WAL und mehreren Verbindungen: der Test-Pool hat EINE Verbindung und
    /// serialisierte zwei Aufrufe schon vor der Transaktion — die Nebenläufigkeit, um die es
    /// geht, entstünde gar nicht.
    async fn nebenlaeufiger_pool(dir: &tempfile::TempDir) -> SqlitePool {
        use std::time::Duration;
        let opts = sqlx::sqlite::SqliteConnectOptions::new()
            .filename(dir.path().join("race.db"))
            .create_if_missing(true)
            .foreign_keys(true)
            .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
            .busy_timeout(Duration::from_secs(5));
        let pool = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(4)
            .connect_with(opts)
            .await
            .unwrap();
        crate::db::migrate(&pool).await.unwrap();
        pool
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn anlegen_idempotent_ist_exactly_once_unter_nebenlaeufigkeit() {
        // Zwei Tabs flushen dieselbe client_id parallel. `write_retry!` öffnet die Transaktion
        // mit `BEGIN IMMEDIATE` und serialisiert damit die Schreiber: wer zweitens drankommt,
        // findet die client_id in Schritt 1 und bekommt den Bestand. Einen Zweig auf die
        // UNIQUE-Verletzung gibt es nicht mehr (design.md D3), der Index bleibt nur als Netz.
        // Das Ergebnis ist exactly-once: EIN Eintrag, beide Aufrufe liefern dieselbe id.
        let dir = tempfile::tempdir().unwrap();
        let pool = nebenlaeufiger_pool(&dir).await;
        let (benutzer, einsatz) = setup(&pool).await;

        let p1 = pool.clone();
        let p2 = pool.clone();
        let t1 = tokio::spawn(async move {
            anlegen_idempotent(&p1, einsatz, benutzer, Some("race-1"), &[], daten("A")).await
        });
        let t2 = tokio::spawn(async move {
            anlegen_idempotent(&p2, einsatz, benutzer, Some("race-1"), &[], daten("A")).await
        });
        let (r1, r2) = tokio::join!(t1, t2);
        let (e1, _) = r1.unwrap().expect("Task 1 idempotent OK");
        let (e2, _) = r2.unwrap().expect("Task 2 idempotent OK");
        assert_eq!(
            e1.id, e2.id,
            "beide parallelen Aufrufe liefern denselben Eintrag"
        );

        let count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ?")
                .bind(einsatz)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(
            count, 1,
            "exactly-once: kein Duplikat trotz Nebenlaeufigkeit"
        );
    }

    /// Zusage aus tasks.md 3.2 mit Anhang (Review C1): zwei gleichzeitige Anfragen derselben
    /// `client_id` tragen denselben freien Anhang. Die zweite darf NICHT an der Anhangsprüfung
    /// scheitern (422, weil `a` inzwischen gebunden ist) — sie ist ein Replay und bekommt den
    /// Bestand samt Anhang. Mehrere Durchläufe, damit beide Reihenfolgen vorkommen.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn gleichzeitiger_replay_mit_anhang_liefert_beiden_den_bestand() {
        let dir = tempfile::tempdir().unwrap();
        let pool = nebenlaeufiger_pool(&dir).await;
        let (benutzer, einsatz) = setup(&pool).await;

        for runde in 0..20 {
            let a = freier_anhang(&pool, einsatz, benutzer, "foto.jpg").await;
            let cid = format!("race-anhang-{runde}");
            let (p1, p2) = (pool.clone(), pool.clone());
            let (c1, c2) = (cid.clone(), cid.clone());
            let t1 = tokio::spawn(async move {
                anlegen_idempotent(&p1, einsatz, benutzer, Some(&c1), &[a], daten("Foto")).await
            });
            let t2 = tokio::spawn(async move {
                anlegen_idempotent(&p2, einsatz, benutzer, Some(&c2), &[a], daten("Foto")).await
            });
            let (r1, r2) = tokio::join!(t1, t2);
            let (e1, neu1) = r1.unwrap().expect("Aufruf 1 liefert den Eintrag");
            let (e2, neu2) = r2.unwrap().expect("Aufruf 2 liefert den Eintrag");
            assert_eq!(e1.id, e2.id, "Runde {runde}: derselbe Eintrag");
            assert!(neu1 ^ neu2, "Runde {runde}: genau einer legt an");
            assert_eq!(ids(&e1), vec![a], "Runde {runde}");
            assert_eq!(ids(&e2), vec![a], "Runde {runde}");

            let eintraege: i64 =
                sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag WHERE client_id = ?")
                    .bind(&cid)
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert_eq!(eintraege, 1, "Runde {runde}: genau ein Eintrag");
            let links: i64 =
                sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag_anhang WHERE anhang_id = ?")
                    .bind(a)
                    .fetch_one(&pool)
                    .await
                    .unwrap();
            assert_eq!(links, 1, "Runde {runde}: der Anhang hängt einmal");
        }
    }

    /// Review C1 (WICHTIG 1), Transaktionsebene: dieselbe client_id mit anderem Inhalt, Typ
    /// oder anderen Anhängen ist ein Konflikt (409), kein Replay — auch wenn die Route ihre
    /// frühe Prüfung übersprungen hätte (Rennen zweier Tabs).
    #[tokio::test]
    async fn gleiche_client_id_mit_anderem_inhalt_ist_konflikt() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let a = freier_anhang(&pool, einsatz, benutzer, "a.jpg").await;
        let b = freier_anhang(&pool, einsatz, benutzer, "b.jpg").await;
        let (erst, _) =
            anlegen_idempotent(&pool, einsatz, benutzer, Some("c-x"), &[a], daten("Tab 1"))
                .await
                .unwrap();

        for (anhaenge, d) in [
            (vec![a], daten("Tab 2")),
            (
                vec![a],
                EintragDaten {
                    typ: "lage",
                    ..daten("Tab 1")
                },
            ),
            (vec![a, b], daten("Tab 1")),
        ] {
            let r = anlegen_idempotent(&pool, einsatz, benutzer, Some("c-x"), &anhaenge, d).await;
            assert!(matches!(r, Err(AppError::Conflict(_))), "{r:?}");
        }
        assert_eq!(verknuepfte_anhaenge(&pool).await, 1, "b bleibt frei");
        let eintraege: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(eintraege, 1);

        // Gleicher Inhalt mit anderem Leerraum: Replay.
        let (wieder, neu) = anlegen_idempotent(
            &pool,
            einsatz,
            benutzer,
            Some("c-x"),
            &[a],
            daten("  Tab 1 "),
        )
        .await
        .unwrap();
        assert!(!neu);
        assert_eq!(wieder.id, erst.id);
    }

    #[tokio::test]
    async fn lfd_nr_startet_bei_eins_und_zaehlt_hoch() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;

        let e1 = anlegen(&pool, einsatz, benutzer, daten("Erste Meldung"))
            .await
            .unwrap();
        let e2 = anlegen(&pool, einsatz, benutzer, daten("Zweite Meldung"))
            .await
            .unwrap();
        assert_eq!(e1.lfd_nr, 1);
        assert_eq!(e2.lfd_nr, 2);
        assert_eq!(e1.erfasser_name, "Leitung");
        assert!(!e1.received_at.is_empty());
    }

    #[tokio::test]
    async fn startwert_aus_einstellungen_wirkt_auf_erste_nummer() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        // Nummernkreis-Startwert 100 konfigurieren (LFH-133).
        crate::einsatz::einstellungen::speichern(
            &pool,
            einsatz,
            benutzer,
            crate::einsatz::einstellungen::EinstellungenDaten {
                etb_nummer_start: Some(100),
                ..Default::default()
            },
        )
        .await
        .unwrap();

        let e1 = anlegen(&pool, einsatz, benutzer, daten("Erste"))
            .await
            .unwrap();
        let e2 = anlegen(&pool, einsatz, benutzer, daten("Zweite"))
            .await
            .unwrap();
        assert_eq!(e1.lfd_nr, 100, "erste Nummer = Startwert");
        assert_eq!(e2.lfd_nr, 101, "danach fortlaufend");
    }

    #[tokio::test]
    async fn ohne_einstellung_startet_lfd_nr_weiter_bei_eins() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        // Keine Einstellungen → Default-Startwert 1 (altes Verhalten unverändert).
        let e1 = anlegen(&pool, einsatz, benutzer, daten("Erste"))
            .await
            .unwrap();
        assert_eq!(e1.lfd_nr, 1);
    }

    #[tokio::test]
    async fn lfd_nr_ist_pro_einsatz_unabhaengig() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz_a) = setup(&pool).await;
        let einsatz_b: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage B') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();

        anlegen(&pool, einsatz_a, benutzer, daten("A1"))
            .await
            .unwrap();
        let b1 = anlegen(&pool, einsatz_b, benutzer, daten("B1"))
            .await
            .unwrap();
        assert_eq!(b1.lfd_nr, 1);
    }

    #[tokio::test]
    async fn ereigniszeit_default_wird_gesetzt_wenn_none() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let mut d = daten("Ohne Ereigniszeit");
        d.ereigniszeit = None;

        let e = anlegen(&pool, einsatz, benutzer, d).await.unwrap();
        // datetime('now') liefert das kanonische Format YYYY-MM-DD HH:MM:SS (19 Zeichen).
        assert_eq!(
            e.ereigniszeit.len(),
            19,
            "Server-Default muss kanonisches SQLite-Zeitformat sein"
        );
    }

    #[tokio::test]
    async fn berichtigung_verknuepft_originaleintrag() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let original = anlegen(&pool, einsatz, benutzer, daten("Tippfehler"))
            .await
            .unwrap();

        let mut korrektur = daten("Korrektur des Eintrags");
        korrektur.typ = "berichtigung";
        korrektur.berichtigt_eintrag_id = Some(original.id);
        let b = anlegen(&pool, einsatz, benutzer, korrektur).await.unwrap();

        assert_eq!(b.typ, EtbTyp::Berichtigung);
        assert_eq!(b.berichtigt_eintrag_id, Some(original.id));
        assert_eq!(b.lfd_nr, 2);
    }

    /// Eine Berichtigung von `grund` im Einsatz `einsatz` — ohne die Einsatzprüfung der Route.
    async fn berichtige(pool: &SqlitePool, einsatz: i64, benutzer: i64, grund: i64) -> i64 {
        let mut korrektur = daten("Korrektur");
        korrektur.typ = "berichtigung";
        korrektur.berichtigt_eintrag_id = Some(grund);
        anlegen(pool, einsatz, benutzer, korrektur)
            .await
            .unwrap()
            .id
    }

    #[tokio::test]
    async fn laden_traegt_die_berichtigungen_des_eintrags() {
        // LFH-689: auch das Einzelladen (Erfassen-Antwort, Replay über `client_id`) trägt die
        // Rückrichtung, nicht nur die Liste.
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let grund = anlegen(&pool, einsatz, benutzer, daten("Pegel 4,20 m"))
            .await
            .unwrap();
        let b = berichtige(&pool, einsatz, benutzer, grund.id).await;

        let geladen = laden(&pool, grund.id).await.unwrap();
        assert_eq!(
            geladen.berichtigt_durch,
            vec![BerichtigungVerweis { id: b, lfd_nr: 2 }]
        );
    }

    #[tokio::test]
    async fn berichtigung_aus_fremdem_einsatz_erscheint_nicht() {
        // LFH-689: die Routen prüfen die Einsatzgrenze beim Schreiben, die Datenbank nicht. Ein
        // künftiger Schreiber ohne Prüfung darf über `berichtigt_durch` keine id/Nummer eines
        // fremden Einsatzes offenlegen — die Nachlade-Abfrage hält die Grenze selbst.
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let fremd = zweiter_einsatz(&pool).await;
        let grund = anlegen(&pool, einsatz, benutzer, daten("Pegel 4,20 m"))
            .await
            .unwrap();
        berichtige(&pool, fremd, benutzer, grund.id).await;

        assert_eq!(
            laden(&pool, grund.id).await.unwrap().berichtigt_durch,
            vec![]
        );
        let liste = abfrage(&pool, einsatz, &filter()).await.unwrap();
        assert_eq!(liste[0].berichtigt_durch, vec![]);
    }

    #[tokio::test]
    async fn gehoert_zu_einsatz_prueft_zugehoerigkeit() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let e = anlegen(&pool, einsatz, benutzer, daten("X")).await.unwrap();

        assert!(gehoert_zu_einsatz(&pool, e.id, einsatz).await.unwrap());
        assert!(!gehoert_zu_einsatz(&pool, e.id, 999).await.unwrap());
        assert!(!gehoert_zu_einsatz(&pool, 12345, einsatz).await.unwrap());
    }

    #[tokio::test]
    async fn laden_unbekannt_ist_notfound() {
        let pool = crate::db::test_pool().await;
        setup(&pool).await;
        assert!(matches!(
            laden(&pool, 999).await.unwrap_err(),
            AppError::NotFound
        ));
    }

    fn filter() -> EtbFilter {
        EtbFilter {
            limit: STANDARD_LIMIT,
            ..Default::default()
        }
    }

    #[tokio::test]
    async fn abfrage_sortiert_neueste_zuerst() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        anlegen(&pool, einsatz, benutzer, daten("erst"))
            .await
            .unwrap();
        anlegen(&pool, einsatz, benutzer, daten("dann"))
            .await
            .unwrap();

        let liste = abfrage(&pool, einsatz, &filter()).await.unwrap();
        assert_eq!(liste.len(), 2);
        assert_eq!(liste[0].lfd_nr, 2, "neuester Eintrag zuerst");
        assert_eq!(liste[1].lfd_nr, 1);
    }

    #[tokio::test]
    async fn abfrage_filtert_nach_typ() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        anlegen(&pool, einsatz, benutzer, daten("eine meldung"))
            .await
            .unwrap();
        let mut anordnung = daten("eine anordnung");
        anordnung.typ = "anordnung";
        anlegen(&pool, einsatz, benutzer, anordnung).await.unwrap();

        let mut f = filter();
        f.typ = Some("anordnung".into());
        let liste = abfrage(&pool, einsatz, &f).await.unwrap();
        assert_eq!(liste.len(), 1);
        assert_eq!(liste[0].typ, EtbTyp::Anordnung);
    }

    #[tokio::test]
    async fn abfrage_filtert_nach_zeitraum() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let mut frueh = daten("frueh");
        frueh.ereigniszeit = Some("2026-05-23 08:00:00");
        anlegen(&pool, einsatz, benutzer, frueh).await.unwrap();
        let mut spaet = daten("spaet");
        spaet.ereigniszeit = Some("2026-05-23 18:00:00");
        anlegen(&pool, einsatz, benutzer, spaet).await.unwrap();

        let mut f = filter();
        f.von_zeit = Some("2026-05-23 12:00:00".into());
        let liste = abfrage(&pool, einsatz, &f).await.unwrap();
        assert_eq!(liste.len(), 1);
        assert_eq!(liste[0].inhalt, "spaet");
    }

    #[tokio::test]
    async fn abfrage_cursor_blaettert_zu_aelteren() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        for i in 1..=3 {
            anlegen(&pool, einsatz, benutzer, daten(&format!("e{i}")))
                .await
                .unwrap();
        }

        let mut f = filter();
        f.limit = 1;
        let seite1 = abfrage(&pool, einsatz, &f).await.unwrap();
        assert_eq!(seite1[0].lfd_nr, 3);

        f.before_lfd_nr = Some(seite1[0].lfd_nr);
        let seite2 = abfrage(&pool, einsatz, &f).await.unwrap();
        assert_eq!(seite2[0].lfd_nr, 2);
    }

    /// LFH-947: `after_lfd_nr` liefert die Einträge DIREKT über dem Cursor, absteigend wie jede
    /// Seite — nicht die neuesten. Sonst entstünde beim Weg zurück nach oben eine Lücke.
    #[tokio::test]
    async fn abfrage_cursor_blaettert_zu_neueren_ohne_luecke() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        for i in 1..=6 {
            anlegen(&pool, einsatz, benutzer, daten(&format!("e{i}")))
                .await
                .unwrap();
        }

        let mut f = filter();
        f.limit = 2;
        f.after_lfd_nr = Some(2);
        let nrn: Vec<i64> = abfrage(&pool, einsatz, &f)
            .await
            .unwrap()
            .iter()
            .map(|e| e.lfd_nr)
            .collect();
        assert_eq!(nrn, vec![4, 3], "direkt über dem Cursor, absteigend");

        f.after_lfd_nr = Some(5);
        let oben: Vec<i64> = abfrage(&pool, einsatz, &f)
            .await
            .unwrap()
            .iter()
            .map(|e| e.lfd_nr)
            .collect();
        assert_eq!(oben, vec![6], "am oberen Ende der Rest");
    }

    #[tokio::test]
    async fn abfrage_cursor_zu_neueren_folgt_dem_filter() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        for i in 1..=6 {
            let text = format!("e{i}");
            let mut d = daten(&text);
            if i % 2 == 0 {
                d.typ = "anordnung";
            }
            anlegen(&pool, einsatz, benutzer, d).await.unwrap();
        }
        let mut f = filter();
        f.typ = Some("anordnung".into());
        f.after_lfd_nr = Some(1);
        f.limit = 2;
        let nrn: Vec<i64> = abfrage(&pool, einsatz, &f)
            .await
            .unwrap()
            .iter()
            .map(|e| e.lfd_nr)
            .collect();
        assert_eq!(nrn, vec![4, 2]);
    }

    /// Grundlage des Sprungs mit Richtung (LFH-947, design.md D4): innerhalb eines Einsatzes
    /// wächst die Kennung mit der laufenden Nummer.
    #[tokio::test]
    async fn kennung_waechst_mit_lfd_nr() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let (_, anderer) = setup(&pool).await;
        for i in 1..=4 {
            anlegen(&pool, einsatz, benutzer, daten(&format!("a{i}")))
                .await
                .unwrap();
            anlegen(&pool, anderer, benutzer, daten(&format!("b{i}")))
                .await
                .unwrap();
        }
        let liste = abfrage(&pool, einsatz, &filter()).await.unwrap();
        for paar in liste.windows(2) {
            assert!(paar[0].lfd_nr > paar[1].lfd_nr && paar[0].id > paar[1].id);
        }
    }

    #[tokio::test]
    async fn abfrage_limit_begrenzt_anzahl() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        for i in 1..=5 {
            anlegen(&pool, einsatz, benutzer, daten(&format!("e{i}")))
                .await
                .unwrap();
        }
        let mut f = filter();
        f.limit = 2;
        assert_eq!(abfrage(&pool, einsatz, &f).await.unwrap().len(), 2);
    }

    #[tokio::test]
    async fn suche_findet_eintrag_per_volltext() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        anlegen(&pool, einsatz, benutzer, daten("Deich bei km 12 instabil"))
            .await
            .unwrap();
        anlegen(&pool, einsatz, benutzer, daten("Lagebesprechung 14 Uhr"))
            .await
            .unwrap();

        let mut f = filter();
        f.q = Some("Deich".into());
        let treffer = abfrage(&pool, einsatz, &f).await.unwrap();
        assert_eq!(treffer.len(), 1);
        assert!(treffer[0].inhalt.contains("Deich"));
    }

    #[tokio::test]
    async fn suche_kombiniert_mit_typ_filter() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        anlegen(&pool, einsatz, benutzer, daten("Hochwasser steigt"))
            .await
            .unwrap();
        let mut anordnung = daten("Hochwasser-Sperre einrichten");
        anordnung.typ = "anordnung";
        anlegen(&pool, einsatz, benutzer, anordnung).await.unwrap();

        let mut f = filter();
        f.q = Some("Hochwasser".into());
        f.typ = Some("anordnung".into());
        let treffer = abfrage(&pool, einsatz, &f).await.unwrap();
        assert_eq!(treffer.len(), 1);
        assert_eq!(treffer[0].typ, EtbTyp::Anordnung);
    }

    #[tokio::test]
    async fn suche_mit_sonderzeichen_wirft_keinen_fehler() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        anlegen(&pool, einsatz, benutzer, daten("Status: alles ruhig"))
            .await
            .unwrap();

        // FTS5-Sonderzeichen dürfen keinen Syntaxfehler auslösen (Escaping greift).
        let mut f = filter();
        f.q = Some("Status: \"alles\" AND *".into());
        let ergebnis = abfrage(&pool, einsatz, &f).await;
        assert!(
            ergebnis.is_ok(),
            "Sonderzeichen müssen sicher behandelt werden"
        );
    }

    /// LFH-894 D5: ein Kopplungspfad ohne Von/An bekommt auf beiden Seiten die Systemkennung.
    #[tokio::test]
    async fn fehlende_seiten_tragen_die_systemkennung() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let e = anlegen(&pool, einsatz, benutzer, daten("Ablösung vollzogen"))
            .await
            .unwrap();
        assert_eq!(e.von.as_deref(), Some(crate::etb::SYSTEM_RUFNAME));
        assert_eq!(e.an.as_deref(), Some(crate::etb::SYSTEM_RUFNAME));
        assert_eq!(crate::etb::SYSTEM_RUFNAME, "System");
    }

    /// Was der Kopplungspfad kennt, bleibt; nur die fehlende Seite wird „System".
    #[tokio::test]
    async fn bekannte_seite_bleibt_nur_die_fehlende_wird_system() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let mut d = daten("Auftrag an EA-Süd");
        d.an = Some("EA-Süd");
        let e = anlegen(&pool, einsatz, benutzer, d).await.unwrap();
        assert_eq!(e.von.as_deref(), Some("System"));
        assert_eq!(e.an.as_deref(), Some("EA-Süd"));

        let mut d = daten("Meldung von Florian 1");
        d.von = Some("Florian 1");
        let e = anlegen(&pool, einsatz, benutzer, d).await.unwrap();
        assert_eq!(e.von.as_deref(), Some("Florian 1"));
        assert_eq!(e.an.as_deref(), Some("System"));
    }

    /// LFH-880: Die Suche trifft Wortanfänge („Deich“ → „Deichbruch“), aber keine Wortmitte.
    #[tokio::test]
    async fn suche_trifft_wortanfaenge_nicht_wortmitten() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        for inhalt in ["Deichbruch gemeldet", "Deich hält", "Funkgerät defekt"] {
            anlegen(&pool, einsatz, benutzer, daten(inhalt))
                .await
                .unwrap();
        }
        let treffer = |q: &str| {
            let mut f = filter();
            f.q = Some(q.into());
            let pool = pool.clone();
            async move {
                let mut inhalte: Vec<String> = abfrage(&pool, einsatz, &f)
                    .await
                    .unwrap()
                    .into_iter()
                    .map(|e| e.inhalt)
                    .collect();
                inhalte.sort();
                inhalte
            }
        };

        assert_eq!(
            treffer("Deich").await,
            ["Deich hält", "Deichbruch gemeldet"]
        );
        assert_eq!(treffer("funk").await, ["Funkgerät defekt"]);
        assert_eq!(treffer("Deich gem").await, ["Deichbruch gemeldet"]);
        assert!(treffer("bruch").await.is_empty(), "Wortmitte trifft nicht");
    }

    /// LFH-880: Liste und beide Zählungen legen zur Wortanfangssuche dieselbe Menge zugrunde.
    #[tokio::test]
    async fn wortanfangssuche_liste_und_zaehlungen_deckungsgleich() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        for inhalt in [
            "Deichbruch gemeldet",
            "Deich hält",
            "Deichverteidigung",
            "Lage ruhig",
        ] {
            anlegen(&pool, einsatz, benutzer, daten(inhalt))
                .await
                .unwrap();
        }
        let mut f = filter();
        f.q = Some("Deich".into());

        let liste = abfrage(&pool, einsatz, &f).await.unwrap().len() as i64;
        let gesamt = anzahl(&pool, einsatz, &f.merkmale()).await.unwrap();
        let je_typ: i64 = zaehle(&pool, einsatz, &f.merkmale())
            .await
            .unwrap()
            .into_iter()
            .map(|(_, n)| n)
            .sum();
        assert_eq!((liste, gesamt, je_typ), (3, 3, 3));
    }

    /// Eine Eingabe nur aus Sonderzeichen filtert nichts — auch mit Präfixsuche nicht (LFH-880).
    #[tokio::test]
    async fn suche_nur_aus_sonderzeichen_filtert_nicht() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        for inhalt in ["eins", "zwei"] {
            anlegen(&pool, einsatz, benutzer, daten(inhalt))
                .await
                .unwrap();
        }
        let mut f = filter();
        f.q = Some("* : \"\"".into());
        assert_eq!(abfrage(&pool, einsatz, &f).await.unwrap().len(), 2);
    }

    #[test]
    fn fts_query_setzt_praefix_je_wort() {
        assert_eq!(fts_query("Deich Nord"), "\"Deich\"* \"Nord\"*");
        assert_eq!(fts_query("sag \"hi\""), "\"sag\"* \"\"\"hi\"\"\"*");
        assert_eq!(fts_query("* :"), "");
    }

    /// LLH-2196 (QUER-02): jedes Präfix-Wort kostet einen Durchlauf über den Begriffsbereich des
    /// ganzen Index; mehr als [`SUCHE_WOERTER_MAX`] Wörter werden gekappt, nicht abgelehnt.
    /// Wörter ohne alphanumerisches Zeichen zählen nicht mit, sie fallen vorher weg.
    #[test]
    fn fts_query_kappt_auf_zehn_woerter() {
        let elf = "a b c d e f g h i j k";
        assert_eq!(
            fts_query(elf),
            "\"a\"* \"b\"* \"c\"* \"d\"* \"e\"* \"f\"* \"g\"* \"h\"* \"i\"* \"j\"*"
        );
        assert_eq!(
            fts_query("* a : b c d e f g h i j k"),
            fts_query(elf),
            "Sonderzeichen-Tokens verbrauchen keinen Platz"
        );
    }

    #[tokio::test]
    async fn suche_findet_in_von_feld() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let mut d = daten("Routinemeldung");
        d.von = Some("Abschnitt Nord");
        anlegen(&pool, einsatz, benutzer, d).await.unwrap();

        let mut f = filter();
        f.q = Some("Nord".into());
        assert_eq!(abfrage(&pool, einsatz, &f).await.unwrap().len(), 1);
    }

    #[tokio::test]
    async fn abfrage_filtert_nach_bis_zeit() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let mut frueh = daten("frueh");
        frueh.ereigniszeit = Some("2026-05-23 08:00:00");
        anlegen(&pool, einsatz, benutzer, frueh).await.unwrap();
        let mut spaet = daten("spaet");
        spaet.ereigniszeit = Some("2026-05-23 18:00:00");
        anlegen(&pool, einsatz, benutzer, spaet).await.unwrap();

        let mut f = filter();
        f.bis_zeit = Some("2026-05-23 12:00:00".into());
        let liste = abfrage(&pool, einsatz, &f).await.unwrap();
        assert_eq!(liste.len(), 1);
        assert_eq!(liste[0].inhalt, "frueh");
    }

    #[tokio::test]
    async fn abfrage_filtert_nach_erfasser() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let zweiter: i64 = sqlx::query_scalar(
            "INSERT INTO benutzer (org_id, anzeigename, benutzername, passwort_hash) \
             VALUES (1, 'Zweiter', 'zwei', 'h') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        anlegen(&pool, einsatz, benutzer, daten("von leit"))
            .await
            .unwrap();
        anlegen(&pool, einsatz, zweiter, daten("von zwei"))
            .await
            .unwrap();

        let mut f = filter();
        f.erfasser_id = Some(zweiter);
        let liste = abfrage(&pool, einsatz, &f).await.unwrap();
        assert_eq!(liste.len(), 1);
        assert_eq!(liste[0].erfasser_id, zweiter);
    }

    #[tokio::test]
    async fn anlegen_setzt_lagebericht_id_auf_none() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;

        let a = anlegen(&pool, einsatz, benutzer, daten("Test"))
            .await
            .unwrap();

        assert_eq!(a.lagebericht_id, None);
        assert_eq!(a.auftrag_id, None);
        assert_eq!(a.meldung_id, None);
        assert_eq!(a.meldung_lfd_nr, None);
        assert_eq!(a.nachforderung_id, None);
        // Ehrlich optional (LFH-265): ohne Kopplung fehlen die Felder auf dem Draht.
        let json = serde_json::to_value(&a).unwrap();
        for feld in ["meldung_id", "meldung_lfd_nr", "nachforderung_id"] {
            assert!(!json.as_object().unwrap().contains_key(feld), "{feld}");
        }
    }

    /// LLH-1104 (D1): Liste und Einzelladen tragen den Verweis auf Meldung (mit ihrer Nummer)
    /// und Nachforderung, damit die Zeitachse dorthin springen kann.
    #[tokio::test]
    async fn eintrag_traegt_verweis_auf_meldung_und_nachforderung() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let meldung = crate::meldung::repo::anlegen(
            &pool,
            einsatz,
            benutzer,
            crate::meldung::repo::MeldungDaten {
                absender: "Florian Nord 1",
                empfaenger: Some("ELW 1"),
                empfaenger_funktion: None,
                meldeweg: "funk",
                inhalt: "Brücke gesperrt",
                meldungsart: crate::meldung::ART_SONSTIGE,
                prioritaet: crate::meldung::PRIO_NORMAL,
                richtung: "intern",
                ereigniszeit: "2026-05-23 10:00:00",
                eingang_at: "2026-05-23 10:00:00",
                bestaetigung_pflicht: false,
                bestaetigung_frist_at: None,
                einheit_id: None,
                abschnitt_id: None,
                geo: None,
                lage_ort: None,
            },
        )
        .await
        .unwrap();
        let etb_meldung = meldung.etb_meldung_id.expect("ETB-Eintrag der Meldung");
        let nf = crate::nachforderung::repo::create(
            &pool,
            einsatz,
            benutzer,
            crate::nachforderung::repo::NachforderungDaten {
                art: "RTW",
                bezeichnung: Some("2 RTW"),
                anzahl: Some(2),
                adressat_kategorie: crate::nachforderung::ADRESSAT_LEITSTELLE,
                adressat_bezeichnung: None,
                begruendung: None,
                prioritaet: crate::nachforderung::PRIO_NORMAL,
                angefordert_at: "2026-05-23 10:05:00",
                ..Default::default()
            },
        )
        .await
        .unwrap();
        let etb_nf = nf
            .etb_nachforderung_id
            .expect("ETB-Eintrag der Nachforderung");

        let einzeln = laden(&pool, etb_meldung).await.unwrap();
        assert_eq!(einzeln.meldung_id, Some(meldung.id));
        assert_eq!(einzeln.meldung_lfd_nr, Some(meldung.lfd_nr));
        assert_eq!(einzeln.nachforderung_id, None);

        let liste = abfrage(&pool, einsatz, &filter()).await.unwrap();
        let aus_liste = |id: i64| liste.iter().find(|e| e.id == id).unwrap();
        assert_eq!(aus_liste(etb_meldung).meldung_lfd_nr, Some(meldung.lfd_nr));
        assert_eq!(aus_liste(etb_nf).nachforderung_id, Some(nf.id));
        assert_eq!(aus_liste(etb_nf).meldung_id, None);
    }

    // ── Folgeaufträge (LFH-636) ─────────────────────────────────────────────────────

    /// Erteilt über den echten Weg (`erteile_aus_etb_tx`) einen Auftrag aus `quelle` —
    /// damit entsteht auch die eigene Anordnung, die selbst KEINEN Folgeauftrag tragen darf.
    async fn erteile(
        pool: &SqlitePool,
        einsatz: i64,
        benutzer: i64,
        quelle: i64,
        text: &str,
    ) -> i64 {
        crate::auftrag::repo::erteile_aus_etb_tx(
            pool,
            einsatz,
            quelle,
            benutzer,
            crate::auftrag::repo::AuftragDaten {
                auftrag_text: text,
                absicht: None,
                lage: None,
                ort: None,
                ort_punkt: None,
                zeit: None,
                mittel: None,
                verbindung: None,
                sicherheit: None,
                weg: None,
                prioritaet: crate::auftrag::PRIO_NORMAL,
                richtung: crate::auftrag::RICHTUNG_INTERN,
                frist_at: None,
                erteilt_at: "2026-05-23 10:05:00",
                empfaenger: vec![],
            },
        )
        .await
        .unwrap()
    }

    async fn lfd_nr_von(pool: &SqlitePool, auftrag_id: i64) -> i64 {
        sqlx::query_scalar("SELECT lfd_nr FROM auftrag WHERE id = ?")
            .bind(auftrag_id)
            .fetch_one(pool)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn eintrag_ohne_folgeauftrag_traegt_leere_liste() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let e = anlegen(&pool, einsatz, benutzer, daten("ruhig"))
            .await
            .unwrap();

        assert!(e.folgeauftraege.is_empty());
        assert!(laden(&pool, e.id).await.unwrap().folgeauftraege.is_empty());
        let liste = abfrage(&pool, einsatz, &filter()).await.unwrap();
        assert!(liste[0].folgeauftraege.is_empty());
    }

    #[tokio::test]
    async fn zwei_folgeauftraege_stehen_am_quell_eintrag_aufsteigend() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let quelle = anlegen(
            &pool,
            einsatz,
            benutzer,
            EintragDaten {
                typ: "entscheidung",
                ..daten("Evakuierung Ortsteil Nord")
            },
        )
        .await
        .unwrap();
        let a1 = erteile(&pool, einsatz, benutzer, quelle.id, "Betreuung").await;
        let a2 = erteile(&pool, einsatz, benutzer, quelle.id, "Transport").await;
        let erwartet = vec![
            FolgeauftragVerweis {
                id: a1,
                lfd_nr: Some(lfd_nr_von(&pool, a1).await),
            },
            FolgeauftragVerweis {
                id: a2,
                lfd_nr: Some(lfd_nr_von(&pool, a2).await),
            },
        ];
        assert!(
            erwartet[0].lfd_nr < erwartet[1].lfd_nr,
            "Vorbedingung: Nummern steigen"
        );

        assert_eq!(
            laden(&pool, quelle.id).await.unwrap().folgeauftraege,
            erwartet
        );

        let liste = abfrage(&pool, einsatz, &filter()).await.unwrap();
        // Quelle + zwei Anordnungen der Aufträge.
        assert_eq!(liste.len(), 3);
        for e in &liste {
            if e.id == quelle.id {
                assert_eq!(e.folgeauftraege, erwartet);
            } else {
                assert!(
                    e.folgeauftraege.is_empty(),
                    "die eigene Anordnung eines Auftrags ist nicht seine Quelle (Eintrag {})",
                    e.id
                );
            }
        }
    }

    /// Die Ordnung folgt der Auftragsnummer, nicht der Anlagereihenfolge: im Test oben
    /// fallen beide zusammen, und SQLite liefert über den Index ohnehin in rowid-Folge — ohne
    /// diesen Test bliebe ein gestrichenes `ORDER BY` unbemerkt (Review LFH-636).
    #[tokio::test]
    async fn folgeauftraege_ordnen_nach_nummer_nicht_nach_anlage() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let quelle = anlegen(&pool, einsatz, benutzer, daten("Lage"))
            .await
            .unwrap();
        let frueh = erteile(&pool, einsatz, benutzer, quelle.id, "zuerst angelegt").await;
        let spaet = erteile(&pool, einsatz, benutzer, quelle.id, "danach angelegt").await;
        let ohne = erteile(&pool, einsatz, benutzer, quelle.id, "Altbestand").await;
        // Nummer gegen die Anlagereihenfolge drehen; der Altbestand verliert seine Nummer.
        sqlx::query("UPDATE auftrag SET lfd_nr = 900 WHERE id = ?")
            .bind(frueh)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("UPDATE auftrag SET lfd_nr = NULL WHERE id = ?")
            .bind(ohne)
            .execute(&pool)
            .await
            .unwrap();

        let ids: Vec<i64> = laden(&pool, quelle.id)
            .await
            .unwrap()
            .folgeauftraege
            .iter()
            .map(|f| f.id)
            .collect();
        assert_eq!(
            ids,
            vec![spaet, frueh, ohne],
            "nach Nummer, ohne Nummer zuletzt"
        );
    }

    #[tokio::test]
    async fn abgenommener_folgeauftrag_zaehlt_weiter() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let quelle = anlegen(&pool, einsatz, benutzer, daten("Lage"))
            .await
            .unwrap();
        let a = erteile(&pool, einsatz, benutzer, quelle.id, "Sichern").await;
        sqlx::query("UPDATE auftrag SET abgenommen_at = '2026-05-23 11:00:00' WHERE id = ?")
            .bind(a)
            .execute(&pool)
            .await
            .unwrap();

        let geladen = laden(&pool, quelle.id).await.unwrap();
        assert_eq!(geladen.folgeauftraege.len(), 1);
        assert_eq!(geladen.folgeauftraege[0].id, a);
    }

    #[tokio::test]
    async fn cursor_seite_traegt_vollstaendige_folgeauftraege() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let quelle = anlegen(&pool, einsatz, benutzer, daten("alt"))
            .await
            .unwrap();
        // Die Aufträge (und ihre Anordnungen) entstehen NACH der Quelle, stehen also auf
        // einer neueren Seite als sie.
        erteile(&pool, einsatz, benutzer, quelle.id, "eins").await;
        erteile(&pool, einsatz, benutzer, quelle.id, "zwei").await;

        let mut f = filter();
        f.limit = 1;
        f.before_lfd_nr = Some(quelle.lfd_nr + 1);
        let seite = abfrage(&pool, einsatz, &f).await.unwrap();
        assert_eq!(seite.len(), 1);
        assert_eq!(seite[0].id, quelle.id);
        assert_eq!(seite[0].folgeauftraege.len(), 2);
    }

    // --- LFH-117: Anhänge an ETB-Einträgen ---

    /// Freier (ungebundener) Anhang im Einsatz, direkt eingefügt.
    async fn freier_anhang(pool: &SqlitePool, einsatz: i64, von: i64, name: &str) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO anhang (einsatz_id, dateiname, mime, groesse, sha256, daten, hochgeladen_von) \
             VALUES (?, ?, 'image/jpeg', 3, 'deadbeef', ?, ?) RETURNING id",
        )
        .bind(einsatz)
        .bind(name)
        .bind(b"ABC".as_slice())
        .bind(von)
        .fetch_one(pool)
        .await
        .unwrap()
    }

    async fn zweiter_einsatz(pool: &SqlitePool) -> i64 {
        sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Nachbar') RETURNING id",
        )
        .fetch_one(pool)
        .await
        .unwrap()
    }

    async fn verknuepfte_anhaenge(pool: &SqlitePool) -> i64 {
        sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag_anhang")
            .fetch_one(pool)
            .await
            .unwrap()
    }

    fn ids(e: &EtbEintragAnzeige) -> Vec<i64> {
        e.anhaenge.iter().map(|a| a.id).collect()
    }

    #[tokio::test]
    async fn anlegen_mit_zwei_anhaengen_bindet_beide() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let a = freier_anhang(&pool, einsatz, benutzer, "a.jpg").await;
        let b = freier_anhang(&pool, einsatz, benutzer, "b.jpg").await;

        let (e, neu) = anlegen_idempotent(
            &pool,
            einsatz,
            benutzer,
            Some("c-1"),
            &[a, b],
            daten("Foto"),
        )
        .await
        .unwrap();
        assert!(neu);
        assert_eq!(ids(&e), vec![a, b]);
        assert_eq!(e.anhaenge[0].dateiname, "a.jpg");
        assert_eq!(verknuepfte_anhaenge(&pool).await, 2);
    }

    #[tokio::test]
    async fn fremder_anhang_rollt_alles_zurueck() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let nachbar = zweiter_einsatz(&pool).await;
        let eigen = freier_anhang(&pool, einsatz, benutzer, "eigen.jpg").await;
        let fremd = freier_anhang(&pool, nachbar, benutzer, "fremd.jpg").await;

        // Der eigene steht VORN: ein Pfad, der je ID prüft und sofort verknüpft, hätte ihn
        // schon gebunden, bevor der fremde scheitert.
        let err = anlegen_idempotent(
            &pool,
            einsatz,
            benutzer,
            Some("c-2"),
            &[eigen, fremd],
            daten("Foto"),
        )
        .await
        .unwrap_err();
        assert!(matches!(err, AppError::Validation(_)), "{err:?}");
        let AppError::Validation(text) = err else {
            unreachable!()
        };
        assert!(
            text.contains("Anhang"),
            "der Wortlaut nennt den Anhang: {text}"
        );

        let eintraege: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ?")
                .bind(einsatz)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(eintraege, 0, "kein Eintrag");
        assert_eq!(
            verknuepfte_anhaenge(&pool).await,
            0,
            "der eigene bleibt frei"
        );

        let naechster = anlegen(&pool, einsatz, benutzer, daten("danach"))
            .await
            .unwrap();
        assert_eq!(naechster.lfd_nr, 1, "keine laufende Nummer verbraucht");
    }

    #[tokio::test]
    async fn unbekannter_anhang_ist_validation() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let err = anlegen_idempotent(&pool, einsatz, benutzer, None, &[4711], daten("x"))
            .await
            .unwrap_err();
        assert!(matches!(err, AppError::Validation(_)), "{err:?}");
    }

    #[tokio::test]
    async fn anhang_an_anderem_eintrag_ist_422() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let a = freier_anhang(&pool, einsatz, benutzer, "a.jpg").await;
        anlegen_idempotent(&pool, einsatz, benutzer, None, &[a], daten("erster"))
            .await
            .unwrap();

        let err = anlegen_idempotent(&pool, einsatz, benutzer, None, &[a], daten("zweiter"))
            .await
            .unwrap_err();
        assert!(matches!(err, AppError::UnprocessableEntity(_)), "{err:?}");
        let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag WHERE einsatz_id = ?")
            .bind(einsatz)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(n, 1, "kein zweiter Eintrag");
    }

    #[tokio::test]
    async fn chat_anhang_ist_422() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let a = freier_anhang(&pool, einsatz, benutzer, "chat.jpg").await;
        let kanal: i64 = sqlx::query_scalar(
            "INSERT INTO chat_kanal (einsatz_id, name, erstellt_von_id) VALUES (?, 'Allgemein', ?) RETURNING id",
        )
        .bind(einsatz)
        .bind(benutzer)
        .fetch_one(&pool)
        .await
        .unwrap();
        let nachricht: i64 = sqlx::query_scalar(
            "INSERT INTO chat_nachricht (einsatz_id, kanal_id, autor_id, inhalt) VALUES (?, ?, ?, 'x') RETURNING id",
        )
        .bind(einsatz)
        .bind(kanal)
        .bind(benutzer)
        .fetch_one(&pool)
        .await
        .unwrap();
        sqlx::query("INSERT INTO chat_nachricht_anhang (nachricht_id, anhang_id) VALUES (?, ?)")
            .bind(nachricht)
            .bind(a)
            .execute(&pool)
            .await
            .unwrap();

        let err = anlegen_idempotent(&pool, einsatz, benutzer, None, &[a], daten("x"))
            .await
            .unwrap_err();
        assert!(matches!(err, AppError::UnprocessableEntity(_)), "{err:?}");
    }

    #[tokio::test]
    async fn dokument_anhang_ist_422() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let a = freier_anhang(&pool, einsatz, benutzer, "plan.pdf").await;
        let nachweis = anlegen(&pool, einsatz, benutzer, daten("Dokument abgelegt"))
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO einsatz_dokument \
               (einsatz_id, anhang_id, kategorie, titel, etb_eintrag_id, abgelegt_von_id) \
             VALUES (?, ?, 'foto', 'Titel', ?, ?)",
        )
        .bind(einsatz)
        .bind(a)
        .bind(nachweis.id)
        .bind(benutzer)
        .execute(&pool)
        .await
        .unwrap();

        let err = anlegen_idempotent(&pool, einsatz, benutzer, None, &[a], daten("x"))
            .await
            .unwrap_err();
        assert!(matches!(err, AppError::UnprocessableEntity(_)), "{err:?}");
    }

    #[tokio::test]
    async fn replay_liefert_bestand_samt_anhaengen_ohne_anhangspruefung() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let a = freier_anhang(&pool, einsatz, benutzer, "a.jpg").await;
        let (erst, _) =
            anlegen_idempotent(&pool, einsatz, benutzer, Some("c-3"), &[a], daten("Foto"))
                .await
                .unwrap();

        // Derselbe Eintrag noch einmal: `a` ist inzwischen gebunden. Das darf den Replay nicht
        // stören — er prüft nicht, ob die Anhänge frei sind, nur ob es DIESELBEN sind (Review
        // C1; andere Anhänge wären ein Konflikt, `gleiche_client_id_mit_anderem_inhalt_…`).
        let (wieder, neu) =
            anlegen_idempotent(&pool, einsatz, benutzer, Some("c-3"), &[a], daten("Foto"))
                .await
                .unwrap();
        assert!(!neu);
        assert_eq!(wieder.id, erst.id);
        assert_eq!(ids(&wieder), vec![a]);
        assert_eq!(verknuepfte_anhaenge(&pool).await, 1);
    }

    #[tokio::test]
    async fn eintrag_ohne_anhang_traegt_leere_liste() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let e = anlegen(&pool, einsatz, benutzer, daten("ohne"))
            .await
            .unwrap();
        assert!(e.anhaenge.is_empty());
        let liste = abfrage(&pool, einsatz, &filter()).await.unwrap();
        assert!(liste[0].anhaenge.is_empty());
    }

    #[tokio::test]
    async fn anhaenge_stehen_aufsteigend_nach_id() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let a = freier_anhang(&pool, einsatz, benutzer, "a.jpg").await;
        let b = freier_anhang(&pool, einsatz, benutzer, "b.jpg").await;
        // Genannt in umgekehrter Reihenfolge — geliefert wird nach id.
        let (e, _) = anlegen_idempotent(&pool, einsatz, benutzer, None, &[b, a], daten("x"))
            .await
            .unwrap();
        assert_eq!(ids(&e), vec![a, b]);
        let liste = abfrage(&pool, einsatz, &filter()).await.unwrap();
        assert_eq!(ids(&liste[0]), vec![a, b]);
    }

    #[tokio::test]
    async fn cursor_seite_traegt_vollstaendige_anhaenge() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let a = freier_anhang(&pool, einsatz, benutzer, "a.jpg").await;
        let b = freier_anhang(&pool, einsatz, benutzer, "b.jpg").await;
        let c = freier_anhang(&pool, einsatz, benutzer, "c.jpg").await;
        let (alt, _) = anlegen_idempotent(&pool, einsatz, benutzer, None, &[a, b], daten("alt"))
            .await
            .unwrap();
        anlegen_idempotent(&pool, einsatz, benutzer, None, &[c], daten("neu"))
            .await
            .unwrap();

        let mut f = filter();
        f.limit = 1;
        f.before_lfd_nr = Some(alt.lfd_nr + 1);
        let seite = abfrage(&pool, einsatz, &f).await.unwrap();
        assert_eq!(seite.len(), 1);
        assert_eq!(ids(&seite[0]), vec![a, b]);
    }

    // --- LFH-700: Kopie beim Heraufstufen aus dem Chat ---

    #[tokio::test]
    async fn anhaenge_kopieren_bindet_eine_kopie_und_laesst_die_quelle_stehen() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let quelle = freier_anhang(&pool, einsatz, benutzer, "foto.jpg").await;
        let (e, _) = anlegen_idempotent(&pool, einsatz, benutzer, None, &[], daten("Foto"))
            .await
            .unwrap();

        let mut conn = pool.acquire().await.unwrap();
        anhaenge_kopieren_tx(&mut conn, einsatz, e.id, &[quelle])
            .await
            .unwrap();
        drop(conn);

        let e = laden(&pool, e.id).await.unwrap();
        assert_eq!(e.anhaenge.len(), 1);
        let kopie = &e.anhaenge[0];
        assert_ne!(kopie.id, quelle, "die Kopie ist eine neue Datei");
        assert_eq!(kopie.dateiname, "foto.jpg");
        assert_eq!(kopie.mime, "image/jpeg");
        assert_eq!(kopie.hochgeladen_von, benutzer);
        let (daten_kopie, sha_kopie): (Vec<u8>, String) =
            sqlx::query_as("SELECT daten, sha256 FROM anhang WHERE id = ?")
                .bind(kopie.id)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(daten_kopie, b"ABC");
        assert_eq!(sha_kopie, "deadbeef");
        // Die Quelle bleibt eine eigene, ungebundene Datei: nicht ans ETB gehängt.
        let quelle_am_etb: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM etb_eintrag_anhang WHERE anhang_id = ?")
                .bind(quelle)
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(quelle_am_etb, 0);
    }

    #[tokio::test]
    async fn anhaenge_kopieren_kopiert_keine_datei_eines_fremden_einsatzes() {
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let nachbar = zweiter_einsatz(&pool).await;
        let fremd = freier_anhang(&pool, nachbar, benutzer, "fremd.jpg").await;
        let (e, _) = anlegen_idempotent(&pool, einsatz, benutzer, None, &[], daten("x"))
            .await
            .unwrap();

        let mut conn = pool.acquire().await.unwrap();
        let err = anhaenge_kopieren_tx(&mut conn, einsatz, e.id, &[fremd])
            .await
            .unwrap_err();
        drop(conn);
        assert!(matches!(err, AppError::Validation(_)), "{err:?}");
        assert_eq!(verknuepfte_anhaenge(&pool).await, 0);
    }

    #[tokio::test]
    async fn anhaenge_kopieren_kopiert_keine_modulgebundene_datei() {
        // Schutz in der Tiefe (Review LFH-700 B4): die Prüfung „hängt an der Nachricht" steht
        // beim Aufrufer. Vergisst ein künftiger Aufrufer sie, kopiert der Baustein trotzdem
        // keine Datei, die einem Modul gehört (hier: einem anderen ETB-Eintrag).
        let pool = crate::db::test_pool().await;
        let (benutzer, einsatz) = setup(&pool).await;
        let gebunden = freier_anhang(&pool, einsatz, benutzer, "gebunden.jpg").await;
        anlegen_idempotent(&pool, einsatz, benutzer, None, &[gebunden], daten("alt"))
            .await
            .unwrap();
        let (neu, _) = anlegen_idempotent(&pool, einsatz, benutzer, None, &[], daten("neu"))
            .await
            .unwrap();

        let mut conn = pool.acquire().await.unwrap();
        let err = anhaenge_kopieren_tx(&mut conn, einsatz, neu.id, &[gebunden])
            .await
            .unwrap_err();
        drop(conn);
        assert!(matches!(err, AppError::Validation(_)), "{err:?}");
        assert_eq!(verknuepfte_anhaenge(&pool).await, 1, "nur die alte Bindung");
    }
}
