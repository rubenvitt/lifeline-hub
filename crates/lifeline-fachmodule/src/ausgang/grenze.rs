//! Mengen- und Ratengrenze des Ausgangskorbs (LLH-2201,
//! [ADR-0122](../../docs/architektur/entscheidungen/ADR-0122-der-ausgangskorb-sendet-eine-fassung-je-adresse-einmal-und-begrenzt-je-stunde.md)).
//!
//! - **Doppelversand:** dieselbe Fassung an dieselbe Adresse (Kanal und Adresse des
//!   Schnappschusses) ein zweites Mal ist 409 `doppelt`; der bewusste Weg ist „Erneut senden“.
//!   Bei Lagebericht und Befehl ist die Fassung die Quelle selbst (jede Freigabe ist eine eigene
//!   Zeile der Kette), bei der Nachforderung die Quelle mit Betreff und Text ohne Fuß.
//! - **Rate:** je Einsatz, Person und Kanal höchstens [`stundengrenze`] Versände in einem
//!   gleitenden Fenster von [`FENSTER_S`] Sekunden, gezählt je Empfänger (Zeile in `ausgang`);
//!   darüber 429 `sendegrenze` mit `Retry-After`.
//!
//! Beide Prüfungen laufen einmal vor dem teuren Teil des Anlegens und maßgeblich in der
//! Schreibtransaktion (`write_retry!`, `BEGIN IMMEDIATE`), damit zwei gleichzeitige Anfragen nicht
//! beide durchkommen.

use super::nachricht::{ohne_fuss, Schnappschuss};
use super::zustand::QuelleArt;
use crate::error::AppError;
use crate::externe_stelle::KanalArt;
use chrono::{DateTime, Duration, Utc};
use sqlx::SqliteConnection;

/// `grund` des 409 bei Doppelversand.
pub const GRUND_DOPPELT: &str = "doppelt";
/// `grund` des 429 über der Rate.
pub const GRUND_SENDEGRENZE: &str = "sendegrenze";
/// Länge des gleitenden Fensters der Rate in Sekunden.
pub const FENSTER_S: i64 = 3600;
/// Versände je Stunde, Einsatz und Person für E-Mail, Matrix und Threema (je Kanal).
pub const STUNDENGRENZE_NACHRICHT: usize = 60;
/// Versände je Stunde, Einsatz und Person für Fax: enger, weil jede Seite kostet.
pub const STUNDENGRENZE_FAX: usize = 20;

/// Höchstzahl der Versände eines Kanals je Stunde, Einsatz und Person.
pub fn stundengrenze(kanal: KanalArt) -> usize {
    match kanal {
        KanalArt::Fax => STUNDENGRENZE_FAX,
        KanalArt::Email | KanalArt::Matrix | KanalArt::Threema => STUNDENGRENZE_NACHRICHT,
    }
}

fn mehrzahl(kanal: KanalArt) -> &'static str {
    match kanal {
        KanalArt::Email => "E-Mails",
        KanalArt::Fax => "Faxe",
        KanalArt::Matrix => "Matrix-Nachrichten",
        KanalArt::Threema => "Threema-Nachrichten",
    }
}

/// Ein Empfänger, der gleich angelegt wird: Kanal und Adresse des Schnappschusses.
pub type Ziel<'a> = (KanalArt, &'a str);

/// 409 `doppelt`, wenn ein Ziel diese Fassung schon bekommen hat (in jedem Zustand) oder in
/// derselben Anfrage zweimal vorkommt.
pub async fn pruefe_doppelt(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    quelle: QuelleArt,
    quelle_id: i64,
    schnappschuss: &Schnappschuss,
    ziele: &[Ziel<'_>],
) -> Result<(), AppError> {
    let mut doppelt: Vec<&str> = Vec::new();
    for (i, (kanal, adresse)) in ziele.iter().enumerate() {
        if ziele[..i].iter().any(|(k, a)| k == kanal && a == adresse) && !doppelt.contains(adresse)
        {
            doppelt.push(adresse);
        }
    }
    if !doppelt.is_empty() {
        return Err(AppError::ConflictGrund {
            meldung: format!("Mehrfach gewählt: {}", doppelt.join(", ")),
            grund: GRUND_DOPPELT,
        });
    }

    let gesendet: Vec<(String, String, String, String)> = sqlx::query_as(
        "SELECT kanal, adresse, betreff, inhalt FROM ausgang \
         WHERE einsatz_id = ? AND quelle_art = ? AND quelle_id = ?",
    )
    .bind(einsatz_id)
    .bind(quelle.as_str())
    .bind(quelle_id)
    .fetch_all(&mut *conn)
    .await?;
    let gleiche_fassung = |betreff: &str, inhalt: &str| match quelle {
        // Jede Freigabe ist eine eigene Zeile: die Quelle ist die Fassung.
        QuelleArt::Lagebericht | QuelleArt::Befehl => true,
        // Ohne Freigabe zählt der Text; der Fuß trägt Absender und Sendezeit.
        QuelleArt::Nachforderung => {
            betreff == schnappschuss.betreff
                && ohne_fuss(inhalt) == ohne_fuss(&schnappschuss.inhalt)
        }
    };
    for (kanal, adresse) in ziele {
        let schon = gesendet
            .iter()
            .any(|(k, a, b, t)| k == kanal.as_str() && a == adresse && gleiche_fassung(b, t));
        if schon && !doppelt.contains(adresse) {
            doppelt.push(adresse);
        }
    }
    if doppelt.is_empty() {
        return Ok(());
    }
    Err(AppError::ConflictGrund {
        meldung: format!("Diese Fassung ging schon an {}", doppelt.join(", ")),
        grund: GRUND_DOPPELT,
    })
}

/// Sekunden, bis `neu` weitere Versände unter `grenze` passen, oder `None`, wenn sie jetzt
/// passen. `zeiten` sind die Versände im Fenster, älteste zuerst.
pub fn wartezeit(
    zeiten: &[DateTime<Utc>],
    neu: usize,
    grenze: usize,
    jetzt: DateTime<Utc>,
) -> Option<u64> {
    let gesamt = zeiten.len() + neu;
    if gesamt <= grenze {
        return None;
    }
    // So viele der ältesten müssen erst aus dem Fenster fallen.
    let raus = gesamt - grenze;
    let frei_ab = match zeiten.get(raus - 1) {
        Some(t) => *t + Duration::seconds(FENSTER_S),
        // Mehr neue als die Grenze: geht in keinem Fenster, ein ganzes Fenster warten.
        None => jetzt + Duration::seconds(FENSTER_S),
    };
    let sekunden = (frei_ab - jetzt).num_milliseconds().max(0);
    Some(((sekunden + 999) / 1000).max(1) as u64)
}

/// 429 `sendegrenze` mit `Retry-After`, wenn die neuen Ziele die Stundengrenze eines Kanals für
/// diese Person in diesem Einsatz überschreiten. Mehrere Kanäle über der Grenze stehen in einer
/// Meldung; `Retry-After` ist die längste Wartezeit.
pub async fn pruefe_rate(
    conn: &mut SqliteConnection,
    einsatz_id: i64,
    benutzer_id: i64,
    ziele: &[Ziel<'_>],
    jetzt: DateTime<Utc>,
) -> Result<(), AppError> {
    let ab = crate::zeit::formatiere_utc(jetzt - Duration::seconds(FENSTER_S));
    let mut meldungen: Vec<String> = Vec::new();
    let mut warte_max: u64 = 0;
    for kanal in KanalArt::ALLE {
        let neu = ziele.iter().filter(|(k, _)| *k == kanal).count();
        if neu == 0 {
            continue;
        }
        let zeiten: Vec<String> = sqlx::query_scalar(
            "SELECT erstellt_at FROM ausgang \
             WHERE einsatz_id = ? AND erstellt_von_id = ? AND kanal = ? AND erstellt_at > ? \
             ORDER BY erstellt_at",
        )
        .bind(einsatz_id)
        .bind(benutzer_id)
        .bind(kanal.as_str())
        .bind(&ab)
        .fetch_all(&mut *conn)
        .await?;
        let zeiten: Vec<DateTime<Utc>> = zeiten
            .iter()
            .filter_map(|z| crate::zeit::parse_utc(z))
            .collect();
        let grenze = stundengrenze(kanal);
        if let Some(sekunden) = wartezeit(&zeiten, neu, grenze, jetzt) {
            warte_max = warte_max.max(sekunden);
            let minuten = sekunden.div_ceil(60);
            meldungen.push(format!(
                "Höchstens {grenze} {} je Stunde; wieder möglich in {minuten} min",
                mehrzahl(kanal)
            ));
        }
    }
    if meldungen.is_empty() {
        return Ok(());
    }
    Err(AppError::TooManyRequestsGrund {
        meldung: format!("Sendegrenze erreicht. {}", meldungen.join("; ")),
        grund: GRUND_SENDEGRENZE,
        retry_after_s: warte_max,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn t(min: i64) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 11, 30, 12, 0, 0).unwrap() + Duration::minutes(min)
    }

    #[test]
    fn fax_ist_enger_als_die_uebrigen_kanaele() {
        assert_eq!(stundengrenze(KanalArt::Fax), 20);
        for k in [KanalArt::Email, KanalArt::Matrix, KanalArt::Threema] {
            assert_eq!(stundengrenze(k), 60);
        }
    }

    #[test]
    fn unter_der_grenze_wartet_niemand() {
        let zeiten: Vec<_> = (0..59).map(t).collect();
        assert_eq!(wartezeit(&zeiten, 1, 60, t(59)), None);
        assert_eq!(wartezeit(&[], 20, 20, t(0)), None);
    }

    #[test]
    fn ueber_der_grenze_bis_der_aelteste_herausfaellt() {
        // 60 Versände ab 12:00 im Minutentakt; um 12:59:30 ist der von 12:00 noch 30 s im Fenster.
        let zeiten: Vec<_> = (0..60).map(t).collect();
        let jetzt = t(59) + Duration::seconds(30);
        assert_eq!(wartezeit(&zeiten, 1, 60, jetzt), Some(30));
        // Drei neue brauchen, dass die drei ältesten (bis 12:02) herausfallen.
        assert_eq!(wartezeit(&zeiten, 3, 60, jetzt), Some(30 + 120));
    }

    #[test]
    fn wartezeit_ist_mindestens_eine_sekunde() {
        let zeiten = vec![t(0)];
        assert_eq!(wartezeit(&zeiten, 1, 1, t(60)), Some(1));
    }
}
