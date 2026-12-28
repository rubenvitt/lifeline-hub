//! `zeitachse::repo` über Fach A (LLH-2699, ADR-0204): gibt das Modul aus `lifeline-einsatz` weiter
//! (`pub use`) und ergänzt, was Module darüber braucht.

use crate::error::AppError;
use crate::zeitachse::perioden::{self, Verstoss};
use crate::zeitachse::{ZeitachseArt, ZeitachseMarke, ZeitachseQuelle};
pub use lifeline_einsatz::zeitachse::repo::*;
use sqlx::SqliteConnection;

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

pub async fn schreibe_einzeln_tx(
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
pub async fn kopien_tx(conn: &mut SqliteConnection, id: i64) -> Result<Vec<(i64, i64)>, AppError> {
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
pub async fn markiere_gestrichen_tx(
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
pub async fn person_verstoss_tx(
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
pub async fn geschrieben_tx(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    r: Schreibergebnis,
) -> Result<i64, AppError> {
    match r {
        Schreibergebnis::Geschrieben(id) => Ok(id),
        Schreibergebnis::Ausgelassen(v) => Err(verstoss_tx(conn, einsatz_id, &v).await?),
    }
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

pub async fn marke_tx(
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

pub async fn einheit_ereignis(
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

#[cfg(test)]
mod tests;

/// Ein Ereignis, das sich streichen oder berichtigen lässt (geprüft von [`lade_streichbar_tx`]).
struct Streichbar {
    art: ZeitachseArt,
    zeitpunkt_at: String,
    notiz: Option<String>,
}

/// Zeile für [`lade_streichbar_tx`]: art, zeitpunkt_at, gestrichen_at, quelle, notiz.
type StreichbarZeile = (String, String, Option<String>, String, Option<String>);
