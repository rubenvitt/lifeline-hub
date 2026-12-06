//! Nachlieferung an der erreichten Seite (design.md D2, D6): die Zeilen der Org, deren Stand über
//! dem gemeldeten liegt, nach Stand, bis zum Budget; Zeilen, auf die sie verweisen und die die
//! Gegenseite noch nicht kennen kann, kommen mit. Gelöschte Zeilen kommen als Löschung.

use super::art::{self, ArtBeschreibung, Schluessel};
use super::geheimnis::{self, Geheimnis};
use super::{StammdatenArt, StammdatenLieferung, ABHAENGIGE_MAX, UNTERLISTE_MAX};
use crate::error::AppError;
use serde_json::Value;
use sqlx::SqliteConnection;
use std::collections::HashSet;

/// An wen geliefert wird: über diese Felder entscheidet sich, ob Geheimnisse mitgehen (D6).
#[derive(Debug, Clone, Copy)]
pub struct Empfaenger<'a> {
    pub kopplung_org_id: i64,
    /// age-Empfänger aus der letzten signierten Meldung.
    pub age: Option<&'a str>,
    /// Die Gegenseite hat die Datenträgerverschlüsselung bestätigt.
    pub datentraeger_bestaetigt: bool,
}

/// Ergebnis einer Nachlieferung für eine Org.
#[derive(Debug, Default)]
pub struct Nachlieferung {
    pub zeilen: Vec<StammdatenLieferung>,
    /// Höchster Stand der Zeilen innerhalb des Budgets: so weit darf die Gegenseite ihren Stand
    /// setzen. Mitgelieferte Abhängigkeiten zählen nicht.
    pub bis: i64,
}

/// Liest eine Zeile als JSON-Objekt samt Unterlisten; `None`, wenn es sie in dieser Org nicht
/// (mehr) gibt.
async fn load_daten(
    conn: &mut SqliteConnection,
    b: &ArtBeschreibung,
    org_id: i64,
    schluessel: &str,
) -> Result<Option<Value>, AppError> {
    let objekt = art::json_object_sql(b.spalten, "");
    // Stellvertreter fremder Konten (LLH-1492) gehören keiner Org dieser Instanz und gehen nie
    // hinaus; geliefert werden sie als gelöscht. Ebenso Platzhalter eines eingespielten Archivs
    // (LLH-1494).
    if b.art == super::StammdatenArt::Konto {
        let stellvertreter: bool = sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM spiegel_konto WHERE CAST(benutzer_id AS TEXT) = ?1) \
             OR EXISTS (SELECT 1 FROM archiv_konto WHERE CAST(benutzer_id AS TEXT) = ?1)",
        )
        .bind(schluessel)
        .fetch_one(&mut *conn)
        .await?;
        if stellvertreter {
            return Ok(None);
        }
    }
    // Eine Zeile außerhalb des Bereichs gilt als nicht vorhanden, also als Löschung (D2 der Change
    // `kjezbk06-stammdaten-kataloge`).
    let bereich = b
        .bereich
        .map(|bed| format!(" AND ({bed})"))
        .unwrap_or_default();
    let text: Option<String> = match b.schluessel {
        Schluessel::Id => {
            let Ok(id) = schluessel.parse::<i64>() else {
                return Ok(None);
            };
            sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "SELECT {objekt} FROM {} WHERE org_id = ? AND id = ?{bereich}",
                b.tabelle
            )))
            .bind(org_id)
            .bind(id)
            .fetch_optional(&mut *conn)
            .await?
        }
        Schluessel::Spalte(spalte) => {
            sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "SELECT {objekt} FROM {} WHERE org_id = ? AND {spalte} = ?{bereich}",
                b.tabelle
            )))
            .bind(org_id)
            .bind(schluessel)
            .fetch_optional(&mut *conn)
            .await?
        }
        Schluessel::Org => {
            sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
                "SELECT {objekt} FROM {} WHERE org_id = ?",
                b.tabelle
            )))
            .bind(org_id)
            .fetch_optional(&mut *conn)
            .await?
        }
    };
    let Some(text) = text else {
        return Ok(None);
    };
    let mut daten: Value = serde_json::from_str(&text)
        .map_err(|e| AppError::Internal(format!("Stammdaten unlesbar: {e}")))?;
    if !b.unterlisten.is_empty() {
        let mut listen = serde_json::Map::new();
        for u in b.unterlisten {
            let sql = format!(
                "SELECT json_group_array(json(o)) FROM (SELECT {} AS o FROM {} \
                 WHERE {} = ? ORDER BY rowid LIMIT {UNTERLISTE_MAX})",
                art::json_object_sql(u.spalten, ""),
                u.tabelle,
                u.eltern_spalte
            );
            let text: String = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
                .bind(schluessel.parse::<i64>().unwrap_or(-1))
                .fetch_one(&mut *conn)
                .await?;
            listen.insert(
                u.tabelle.to_string(),
                serde_json::from_str(&text).unwrap_or(Value::Array(Vec::new())),
            );
        }
        daten["unterlisten"] = Value::Object(listen);
    }
    Ok(Some(daten))
}

/// Ob die Geheimnisse eines Kontos an diesen Empfänger dürfen (D6, D7), und wenn ja, welche.
async fn load_geheimnis(
    conn: &mut SqliteConnection,
    empfaenger: &Empfaenger<'_>,
    konto_id: i64,
) -> Result<Option<String>, AppError> {
    let Some(age) = empfaenger.age else {
        return Ok(None);
    };
    if !empfaenger.datentraeger_bestaetigt {
        return Ok(None);
    }
    let zeile: Option<(String, Option<String>, bool, String, bool, bool)> = sqlx::query_as(
        "SELECT passwort_hash, totp_secret, totp_aktiviert, system_rolle, \
         EXISTS (SELECT 1 FROM webauthn_credential w WHERE w.benutzer_id = b.id), \
         passwort_wechsel_pflicht FROM benutzer b WHERE id = ?",
    )
    .bind(konto_id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((
        passwort_hash,
        totp_secret,
        totp_aktiviert,
        system_rolle,
        hat_passkey,
        passwort_wechsel_pflicht,
    )) = zeile
    else {
        return Ok(None);
    };
    // Ein Admin-Hash ohne Passkey bliebe am Hub ein Weg hinein (D7); ohne aktiven Passkey-Weg
    // ruht dort die Pflicht, der Hash gälte also auch (AUTH-06, ADR-0120).
    if system_rolle == crate::auth::ROLLE_ADMIN
        && !(hat_passkey && crate::auth::provider::registry::is_passkey_weg_aktiv(conn).await?)
    {
        return Ok(None);
    }
    let g = Geheimnis {
        passwort_hash,
        totp_secret,
        totp_aktiviert,
        passwort_wechsel_pflicht,
    };
    Ok(geheimnis::encrypt(age, &g))
}

/// Hält fest, dass die Geheimnisse eines Kontos an diese Zuordnung gingen. Erst, wenn die Zeile
/// in der Antwort steht: ein Paket, das nicht mehr ins Budget passt, gilt nicht als geliefert.
async fn save_lieferung(
    conn: &mut SqliteConnection,
    empfaenger: &Empfaenger<'_>,
    l: &StammdatenLieferung,
) -> Result<(), AppError> {
    if l.geheimnis.is_none() || StammdatenArt::parse(&l.art) != Some(StammdatenArt::Konto) {
        return Ok(());
    }
    let Ok(konto_id) = l.schluessel.parse::<i64>() else {
        return Ok(());
    };
    sqlx::query(
        "INSERT INTO instanz_geheimnis_lieferung (kopplung_org_id, benutzer_id, geliefert_at) \
         VALUES (?, ?, ?) ON CONFLICT (kopplung_org_id, benutzer_id) \
         DO UPDATE SET geliefert_at = excluded.geliefert_at",
    )
    .bind(empfaenger.kopplung_org_id)
    .bind(konto_id)
    .bind(crate::zeit::jetzt())
    .execute(&mut *conn)
    .await?;
    Ok(())
}

pub(super) async fn build_lieferung(
    conn: &mut SqliteConnection,
    org_id: i64,
    art: StammdatenArt,
    schluessel: &str,
    stand: i64,
    empfaenger: &Empfaenger<'_>,
) -> Result<StammdatenLieferung, AppError> {
    let b = art::beschreibung(art);
    // Gerätekonten (Lagemonitor, Funktionsansicht) hängen an einer Kopplung dieser Instanz und
    // gehören nicht an eine andere: sie gelten dort als nicht vorhanden. Ebenso Übungskonten aus
    // dem Demo-Import (LLH-2316, ADR-0164): die Übungslage bleibt am Hub.
    let geraetekonto = art == StammdatenArt::Konto
        && sqlx::query_scalar::<_, bool>(
            "SELECT EXISTS (SELECT 1 FROM geraet_kopplung WHERE benutzer_id = ?1) \
             OR EXISTS (SELECT 1 FROM demo_herkunft \
                        WHERE tabelle = 'konto' AND datensatz_id = ?1)",
        )
        .bind(schluessel.parse::<i64>().unwrap_or(-1))
        .fetch_one(&mut *conn)
        .await?;
    let daten = if geraetekonto {
        None
    } else {
        load_daten(conn, b, org_id, schluessel).await?
    };
    let geheimnis = match (art, &daten) {
        (StammdatenArt::Konto, Some(_)) => match schluessel.parse::<i64>() {
            Ok(id) => load_geheimnis(conn, empfaenger, id).await?,
            Err(_) => None,
        },
        _ => None,
    };
    let ursprung = Some(super::herkunft::ursprung(conn, org_id, art, schluessel).await?);
    Ok(StammdatenLieferung {
        art: art.as_str().to_string(),
        schluessel: schluessel.to_string(),
        stand,
        geloescht: daten.is_none(),
        daten,
        geheimnis,
        ursprung,
    })
}

/// Alle Verweise einer gelieferten Zeile als (Art, Schlüssel an der Quelle).
pub fn verweise(art: StammdatenArt, daten: &Value) -> Vec<(StammdatenArt, String)> {
    let b = art::beschreibung(art);
    let mut aus: Vec<(StammdatenArt, String)> = Vec::new();
    for v in b.verweise {
        if let Some(id) = daten[v.spalte].as_i64() {
            aus.push((v.ziel, id.to_string()));
        }
    }
    if let Some(spalte) = b.quali_soll {
        for (q, _) in parse_quali_soll(&daten[spalte]) {
            aus.push((StammdatenArt::Qualifikation, q.to_string()));
        }
    }
    for u in b.unterlisten {
        for eintrag in daten["unterlisten"][u.tabelle]
            .as_array()
            .into_iter()
            .flatten()
        {
            for v in u.verweise {
                if let Some(id) = eintrag[v.spalte].as_i64() {
                    aus.push((v.ziel, id.to_string()));
                }
            }
        }
    }
    aus
}

/// Liest ein Qualifikationssoll in gespeicherter Form (`[{"q": id, "n": anzahl}]`, als Text in
/// der Spalte) als Paare.
pub fn parse_quali_soll(wert: &Value) -> Vec<(i64, i64)> {
    let Some(text) = wert.as_str() else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<Value>>(text)
        .unwrap_or_default()
        .iter()
        .filter_map(|e| Some((e["q"].as_i64()?, e["n"].as_i64()?)))
        .collect()
}

/// Größe einer Lieferung auf der Leitung.
fn groesse(l: &StammdatenLieferung) -> usize {
    serde_json::to_vec(l).map(|v| v.len()).unwrap_or(usize::MAX)
}

/// Die Zeilen, auf die `paket` verweist und die die Gegenseite noch nicht haben kann (Stand über
/// `seit`, noch nicht geliefert). Ein Durchgang je Ebene; Verweise reichen höchstens drei Ebenen
/// tief (Vorlage → Personal → Konto/Qualifikation → Qualifikation).
async fn load_abhaengige(
    conn: &mut SqliteConnection,
    org_id: i64,
    seit: i64,
    arten: &HashSet<StammdatenArt>,
    empfaenger: &Empfaenger<'_>,
    paket: &[StammdatenLieferung],
    drin: &HashSet<(StammdatenArt, String)>,
) -> Result<Vec<StammdatenLieferung>, AppError> {
    let mut gesehen: HashSet<(StammdatenArt, String)> = paket
        .iter()
        .filter_map(|l| Some((StammdatenArt::parse(&l.art)?, l.schluessel.clone())))
        .collect();
    let mut aus = Vec::new();
    let mut offen: Vec<StammdatenLieferung> = paket.to_vec();
    for _ in 0..4 {
        let mut neu = Vec::new();
        for l in &offen {
            let (Some(art), Some(daten)) = (StammdatenArt::parse(&l.art), &l.daten) else {
                continue;
            };
            for (ziel, schluessel) in verweise(art, daten) {
                let k = (ziel, schluessel.clone());
                if !arten.contains(&ziel) || drin.contains(&k) || !gesehen.insert(k) {
                    continue;
                }
                let stand: Option<i64> = sqlx::query_scalar(
                    "SELECT stand FROM stammdaten_aenderung \
                     WHERE org_id = ? AND art = ? AND schluessel = ? AND stand > ?",
                )
                .bind(org_id)
                .bind(ziel.as_str())
                .bind(&schluessel)
                .bind(seit)
                .fetch_optional(&mut *conn)
                .await?;
                if let Some(stand) = stand {
                    neu.push(
                        build_lieferung(conn, org_id, ziel, &schluessel, stand, empfaenger).await?,
                    );
                }
            }
        }
        if neu.is_empty() {
            break;
        }
        aus.extend(neu.iter().cloned());
        offen = neu;
    }
    Ok(aus)
}

/// Was eine Antwort über alle Orgs hinweg noch an Stammdaten aufnehmen darf (D2).
#[derive(Debug, Clone, Copy)]
pub struct Budget {
    /// Zeilen ohne mitgelieferte Abhängigkeiten.
    pub zeilen: usize,
    pub bytes: usize,
    /// Abhängigkeiten.
    pub abhaengige: usize,
    /// Noch keine Stammdaten in dieser Antwort: die erste Zeile geht auch dann, wenn sie allein
    /// über `bytes` läge (ohne Abhängigkeiten, sie passt in die Reserve), sonst käme sie nie.
    pub leer: bool,
}

impl Budget {
    pub fn neu(bytes: usize) -> Self {
        Budget {
            zeilen: super::STAMMDATEN_MAX,
            bytes,
            abhaengige: ABHAENGIGE_MAX,
            leer: true,
        }
    }
}

/// Höchster Stand der Log-Zeilen der Org in den Arten `arten`, 0 ohne. Meldet die Gegenseite
/// mindestens diesen Stand, hat sie alle Änderungen, die sie übernehmen kann (LLH-1871, design.md
/// D5 der Change `n2ge2224-reste-nach-restore-abraeumen`).
pub async fn load_hoechster_stand(
    conn: &mut SqliteConnection,
    org_id: i64,
    arten: &HashSet<StammdatenArt>,
) -> Result<i64, AppError> {
    let arten_json = serde_json::to_string(&arten.iter().map(|a| a.as_str()).collect::<Vec<_>>())
        .expect("Arten sind serialisierbar");
    Ok(sqlx::query_scalar(
        "SELECT COALESCE(MAX(stand), 0) FROM stammdaten_aenderung \
         WHERE org_id = ? AND art IN (SELECT value FROM json_each(?))",
    )
    .bind(org_id)
    .bind(arten_json)
    .fetch_one(&mut *conn)
    .await?)
}

/// Nachlieferung der Org `org_id` seit `seit` innerhalb von `budget`, nur `arten` (D2). Jede
/// Zeile kommt mit den Zeilen, auf die sie verweist und die die Gegenseite noch nicht kennen kann;
/// passt das Paket nicht mehr, endet die Lieferung davor, und der Stand bleibt dort stehen.
pub async fn nachlieferung(
    conn: &mut SqliteConnection,
    org_id: i64,
    seit: i64,
    budget: &mut Budget,
    arten: &HashSet<StammdatenArt>,
    empfaenger: &Empfaenger<'_>,
) -> Result<Nachlieferung, AppError> {
    let mut aus = Nachlieferung {
        zeilen: Vec::new(),
        bis: seit,
    };
    if budget.zeilen == 0 || arten.is_empty() {
        return Ok(aus);
    }
    let arten_json = serde_json::to_string(&arten.iter().map(|a| a.as_str()).collect::<Vec<_>>())
        .expect("Arten sind serialisierbar");
    let log: Vec<(i64, String, String)> = sqlx::query_as(
        "SELECT stand, art, schluessel FROM stammdaten_aenderung \
         WHERE org_id = ? AND stand > ? AND art IN (SELECT value FROM json_each(?)) \
         ORDER BY stand LIMIT ?",
    )
    .bind(org_id)
    .bind(seit)
    .bind(&arten_json)
    .bind(budget.zeilen as i64)
    .fetch_all(&mut *conn)
    .await?;
    let mut drin: HashSet<(StammdatenArt, String)> = HashSet::new();
    for (stand, art_text, schluessel) in log {
        let Some(art) = StammdatenArt::parse(&art_text) else {
            aus.bis = stand;
            continue;
        };
        if drin.contains(&(art, schluessel.clone())) {
            // Schon als Abhängigkeit mitgekommen, mit dem jetzigen Inhalt.
            aus.bis = stand;
            continue;
        }
        let zeile = build_lieferung(conn, org_id, art, &schluessel, stand, empfaenger).await?;
        let mut paket = vec![zeile];
        let dazu = load_abhaengige(conn, org_id, seit, arten, empfaenger, &paket, &drin).await?;
        let mit: usize = paket.iter().chain(dazu.iter()).map(groesse).sum();
        if mit <= budget.bytes && dazu.len() <= budget.abhaengige {
            budget.abhaengige -= dazu.len();
            paket.extend(dazu);
        } else if !budget.leer || groesse(&paket[0]) > super::ANTWORT_RESERVE / 2 {
            break;
        }
        let g: usize = paket.iter().map(groesse).sum();
        budget.bytes = budget.bytes.saturating_sub(g);
        budget.zeilen = budget.zeilen.saturating_sub(1);
        budget.leer = false;
        for l in paket {
            if let Some(a) = StammdatenArt::parse(&l.art) {
                drin.insert((a, l.schluessel.clone()));
            }
            save_lieferung(conn, empfaenger, &l).await?;
            aus.zeilen.push(l);
        }
        aus.bis = stand;
        if budget.zeilen == 0 {
            break;
        }
    }
    Ok(aus)
}

/// Hebt den Zähler des Änderungslogs (`sqlite_sequence` von `stammdaten_aenderung`) auf mindestens
/// `auf`; senkt nie. Legt die Zeile an, wenn das Log noch nie geschrieben wurde.
async fn raise_log_zaehler(conn: &mut SqliteConnection, auf: i64) -> Result<(), AppError> {
    let n = sqlx::query(
        "UPDATE sqlite_sequence SET seq = MAX(seq, ?) WHERE name = 'stammdaten_aenderung'",
    )
    .bind(auf)
    .execute(&mut *conn)
    .await?
    .rows_affected();
    if n == 0 {
        sqlx::query("INSERT INTO sqlite_sequence (name, seq) VALUES ('stammdaten_aenderung', ?)")
            .bind(auf)
            .execute(&mut *conn)
            .await?;
    }
    Ok(())
}

/// Beim Start (LLH-1853, design.md D3 der Change `cz5332jn-unterschrift-stammdaten-nach-restore`):
/// Der Zähler des Änderungslogs springt auf mindestens die Unix-Sekunden `jetzt_s`. Nach dem
/// Zurückspielen einer Sicherung, das immer einen Neustart verlangt, liegt so jede neue Änderung
/// über dem, was eine meldende Seite vor dem Ausfall übernommen haben kann.
pub async fn raise_log_stand(pool: &sqlx::SqlitePool, jetzt_s: i64) -> Result<(), AppError> {
    let mut conn = pool.acquire().await?;
    raise_log_zaehler(&mut conn, jetzt_s).await
}

/// Netz nach einem Rückschritt (LLH-1853, design.md D4): hebt den Zähler des Logs auf mindestens
/// `gemeldet` und fügt die Log-Zeilen der Org in ihrer Reihenfolge neu ein. Jede bekommt so einen
/// Stand darüber, und die nächste Nachlieferung liefert die Org ganz. Liefert die Zahl der Zeilen.
pub async fn renew_log_der_org(
    conn: &mut SqliteConnection,
    org_id: i64,
    gemeldet: i64,
) -> Result<usize, AppError> {
    raise_log_zaehler(conn, gemeldet).await?;
    let zeilen: Vec<(String, String)> = sqlx::query_as(
        "SELECT art, schluessel FROM stammdaten_aenderung WHERE org_id = ? ORDER BY stand",
    )
    .bind(org_id)
    .fetch_all(&mut *conn)
    .await?;
    sqlx::query("DELETE FROM stammdaten_aenderung WHERE org_id = ?")
        .bind(org_id)
        .execute(&mut *conn)
        .await?;
    for (art, schluessel) in &zeilen {
        sqlx::query("INSERT INTO stammdaten_aenderung (org_id, art, schluessel) VALUES (?, ?, ?)")
            .bind(org_id)
            .bind(art)
            .bind(schluessel)
            .execute(&mut *conn)
            .await?;
    }
    Ok(zeilen.len())
}

/// Höchster Stand der Log-Zeilen einer Org, 0 ohne Zeilen.
pub async fn load_hoechster_log_stand(
    conn: &mut SqliteConnection,
    org_id: i64,
) -> Result<i64, AppError> {
    Ok(sqlx::query_scalar(
        "SELECT COALESCE(MAX(stand), 0) FROM stammdaten_aenderung WHERE org_id = ?",
    )
    .bind(org_id)
    .fetch_one(&mut *conn)
    .await?)
}

#[cfg(test)]
mod tests;
