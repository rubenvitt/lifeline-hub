//! Verlauf der amtlichen Warnungen je Einsatz (LLH-2509, Tabelle `einsatz_wetterwarnung`).
//!
//! Herleitung: `docs/superpowers/specs/2026-12-19-wti025a7-wetterwarnungen-verlauf-design.md`.
//!
//! - [`festhalten`] schreibt einen Warnstand fort, den die Wetter-Route gerade ausliefert: neue
//!   Warnungen anlegen, verschwundene als aufgehoben markieren, wieder aufgetauchte zurücknehmen.
//!   Geschrieben wird nur bei einem Wechsel, sonst bliebe das Änderungslog des Spiegels alle
//!   5 min in Bewegung.
//! - [`abgelaufene`] liest, was unter „Abgelaufen“ steht: Ende verstrichen oder aufgehoben,
//!   ohne die Fassungen, die eine neuere desselben Ereignisses ersetzt hat.
//!
//! Zeiten stehen in der Tabelle im kanonischen Format (`crate::zeit`), auf dem Draht als RFC 3339
//! in UTC wie die übrigen Wetterzeiten.

use chrono::{DateTime, SecondsFormat, Utc};
use sqlx::SqlitePool;

use super::abruf::Warnstand;
use super::{WetterWarnstufe, WetterWarnung};

/// Höchstlänge der Kennung (CHECK der Migration).
const KENNUNG_MAX: usize = 300;

/// RFC 3339 (Draht) → kanonisch (Tabelle). `None` bei unlesbarem Wert.
fn kanonisch(rfc: &str) -> Option<String> {
    DateTime::parse_from_rfc3339(rfc)
        .ok()
        .map(|t| crate::zeit::formatiere_utc(t.with_timezone(&Utc)))
}

/// Kanonisch (Tabelle) → RFC 3339 in UTC (Draht).
fn draht(kanonisch: &str) -> Option<String> {
    crate::zeit::parse_utc(kanonisch).map(|t| t.to_rfc3339_opts(SecondsFormat::Secs, true))
}

/// Kennung einer Warnung: die der Quelle, sonst ein Schlüssel aus dem Inhalt.
pub fn kennung(w: &WetterWarnung) -> String {
    let k = match &w.kennung {
        Some(k) => k.clone(),
        None => format!(
            "inhalt:{}|{}|{}|{}",
            w.stufe.as_str(),
            w.ereignis,
            w.beginn.as_deref().unwrap_or(""),
            w.ende.as_deref().unwrap_or("")
        ),
    };
    k.chars().take(KENNUNG_MAX).collect()
}

/// Schreibt den Warnstand `stand` für den Einsatz fort (Moduldoku). `jetzt` ist die Uhr der
/// Anfrage: neu angelegt wird nur, was jetzt gilt oder angekündigt ist; der Stand selbst kann bis
/// zur Obergrenze älter sein und Warnungen tragen, die vor dem Einsatz endeten.
pub async fn festhalten(
    pool: &SqlitePool,
    einsatz_id: i64,
    stand: &Warnstand,
    jetzt: DateTime<Utc>,
) -> Result<(), sqlx::Error> {
    let stand_at = crate::zeit::formatiere_utc(stand.abgerufen);
    let jetzt_k = crate::zeit::formatiere_utc(jetzt);
    let warnzelle = stand.lage.ort.as_ref().map(|o| o.name.clone());
    let vorhanden: Vec<String> = stand.lage.warnungen.iter().map(kennung).collect();
    let mut tx = pool.begin().await?;
    for w in &stand.lage.warnungen {
        let ende = w.ende.as_deref().and_then(kanonisch);
        if ende.as_deref().is_some_and(|e| e <= jetzt_k.as_str()) {
            continue;
        }
        // Neu: anlegen. Bekannt und aufgehoben von einem älteren Stand: wieder da.
        sqlx::query(
            "INSERT INTO einsatz_wetterwarnung (einsatz_id, kennung, stufe, ereignis, ueberschrift, \
             beschreibung, handlungsempfehlung, beginn_at, ende_at, ausgegeben_at, warnzelle, \
             gesehen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) \
             ON CONFLICT (einsatz_id, kennung) DO UPDATE SET aufgehoben_at = NULL \
             WHERE aufgehoben_at IS NOT NULL AND aufgehoben_at < excluded.gesehen_at",
        )
        .bind(einsatz_id)
        .bind(kennung(w))
        .bind(w.stufe.as_str())
        .bind(&w.ereignis)
        .bind(&w.ueberschrift)
        .bind(&w.beschreibung)
        .bind(&w.handlungsempfehlung)
        .bind(w.beginn.as_deref().and_then(kanonisch))
        .bind(&ende)
        .bind(w.ausgegeben.as_deref().and_then(kanonisch))
        .bind(&warnzelle)
        .bind(&stand_at)
        .execute(&mut *tx)
        .await?;
    }
    // Ein jüngerer Stand ohne sie, und ihr Ende war noch nicht erreicht: aufgehoben.
    sqlx::query(
        "UPDATE einsatz_wetterwarnung SET aufgehoben_at = ?1 \
         WHERE einsatz_id = ?2 AND aufgehoben_at IS NULL AND gesehen_at < ?1 \
         AND (ende_at IS NULL OR ende_at > ?1) \
         AND kennung NOT IN (SELECT value FROM json_each(?3))",
    )
    .bind(&stand_at)
    .bind(einsatz_id)
    .bind(serde_json::to_string(&vorhanden).unwrap_or_else(|_| "[]".into()))
    .execute(&mut *tx)
    .await?;
    tx.commit().await
}

/// Eine Zeile des Verlaufs.
#[derive(Debug, Clone, sqlx::FromRow)]
struct Zeile {
    id: i64,
    kennung: String,
    stufe: String,
    ereignis: String,
    ueberschrift: String,
    beschreibung: Option<String>,
    handlungsempfehlung: Option<String>,
    beginn_at: Option<String>,
    ende_at: Option<String>,
    ausgegeben_at: Option<String>,
    warnzelle: Option<String>,
    gesehen_at: String,
    aufgehoben_at: Option<String>,
}

/// Überlappen oder berühren sich die Zeiträume? Fehlender Beginn = schon immer, fehlendes Ende
/// = offen. Kanonische Zeiten sortieren als Text.
fn ueberlappen(a: &Zeile, b: &Zeile) -> bool {
    let vor = |beginn: &Option<String>, ende: &Option<String>| match (beginn, ende) {
        (Some(beginn), Some(ende)) => beginn <= ende,
        _ => true,
    };
    vor(&b.beginn_at, &a.ende_at) && vor(&a.beginn_at, &b.ende_at)
}

/// Ersetzt eine neuere Fassung desselben Ereignisses in derselben Warnzelle die aufgehobene `a`?
fn ersetzt(a: &Zeile, alle: &[Zeile]) -> bool {
    a.aufgehoben_at.is_some()
        && alle.iter().any(|b| {
            b.id != a.id
                && b.ereignis == a.ereignis
                && b.warnzelle == a.warnzelle
                && (b.gesehen_at.as_str(), b.id) > (a.gesehen_at.as_str(), a.id)
                && ueberlappen(a, b)
        })
}

/// Was unter „Abgelaufen“ steht (Moduldoku), die zuletzt beendete zuerst. `aktuell` sind die
/// Warnungen, die die Antwort als gültig führt; eine davon steht nie zugleich im Verlauf.
pub async fn abgelaufene(
    pool: &SqlitePool,
    einsatz_id: i64,
    aktuell: &[WetterWarnung],
    jetzt: DateTime<Utc>,
) -> Result<Vec<WetterWarnung>, sqlx::Error> {
    let zeilen: Vec<Zeile> = sqlx::query_as(
        "SELECT id, kennung, stufe, ereignis, ueberschrift, beschreibung, handlungsempfehlung, \
         beginn_at, ende_at, ausgegeben_at, warnzelle, gesehen_at, aufgehoben_at \
         FROM einsatz_wetterwarnung WHERE einsatz_id = ?",
    )
    .bind(einsatz_id)
    .fetch_all(pool)
    .await?;
    let jetzt_k = crate::zeit::formatiere_utc(jetzt);
    let aktuell: Vec<String> = aktuell.iter().map(kennung).collect();
    let mut liste: Vec<(String, &Zeile)> = zeilen
        .iter()
        .filter(|z| !aktuell.contains(&z.kennung) && !ersetzt(z, &zeilen))
        .filter_map(|z| {
            let beendet = z.aufgehoben_at.clone().or_else(|| {
                z.ende_at
                    .clone()
                    .filter(|ende| ende.as_str() <= jetzt_k.as_str())
            })?;
            Some((beendet, z))
        })
        .collect();
    liste.sort_by(|a, b| b.0.cmp(&a.0).then(b.1.id.cmp(&a.1.id)));
    Ok(liste
        .into_iter()
        .filter_map(|(_, z)| {
            Some(WetterWarnung {
                stufe: WetterWarnstufe::parse(&z.stufe)?,
                ereignis: z.ereignis.clone(),
                ueberschrift: z.ueberschrift.clone(),
                beschreibung: z.beschreibung.clone(),
                handlungsempfehlung: z.handlungsempfehlung.clone(),
                beginn: z.beginn_at.as_deref().and_then(draht),
                ende: z.ende_at.as_deref().and_then(draht),
                ausgegeben: z.ausgegeben_at.as_deref().and_then(draht),
                kennung: Some(z.kennung.clone()),
                aufgehoben_at: z.aufgehoben_at.as_deref().and_then(draht),
                warnzelle: z.warnzelle.clone(),
            })
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::wetter::abruf::Warnlage;
    use crate::wetter::WetterOrt;

    async fn grundlage() -> (SqlitePool, i64) {
        let pool = crate::db::test_pool().await;
        sqlx::query("INSERT INTO organisation (id, name) VALUES (1, 'Orga')")
            .execute(&pool)
            .await
            .unwrap();
        let e: i64 = sqlx::query_scalar(
            "INSERT INTO einsatz (org_id, bezeichnung) VALUES (1, 'Lage') RETURNING id",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        (pool, e)
    }

    fn t(s: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(s).unwrap().with_timezone(&Utc)
    }

    fn w(kennung: &str, ereignis: &str, beginn: &str, ende: &str) -> WetterWarnung {
        WetterWarnung {
            stufe: WetterWarnstufe::Maessig,
            ereignis: ereignis.into(),
            ueberschrift: format!("Amtliche WARNUNG vor {ereignis}"),
            beschreibung: Some("Es treten Sturmböen auf.".into()),
            handlungsempfehlung: None,
            beginn: Some(beginn.into()),
            ende: Some(ende.into()),
            ausgegeben: None,
            kennung: Some(kennung.into()),
            aufgehoben_at: None,
            warnzelle: None,
        }
    }

    fn stand(zelle: &str, abgerufen: &str, warnungen: Vec<WetterWarnung>) -> Warnstand {
        Warnstand {
            lage: Warnlage {
                ort: Some(WetterOrt {
                    name: zelle.into(),
                    kreis: None,
                    land: None,
                }),
                warnungen,
            },
            abgerufen: t(abgerufen),
        }
    }

    fn kennungen(l: &[WetterWarnung]) -> Vec<&str> {
        l.iter().filter_map(|w| w.kennung.as_deref()).collect()
    }

    async fn anzahl(pool: &SqlitePool) -> i64 {
        sqlx::query_scalar("SELECT COUNT(*) FROM einsatz_wetterwarnung")
            .fetch_one(pool)
            .await
            .unwrap()
    }

    /// Kernfall der Akzeptanz: gesehen, Ende verstrichen, steht unter „Abgelaufen“ — mit allen
    /// Angaben und auch, wenn der nächste Stand sie nicht mehr trägt.
    #[tokio::test]
    async fn abgelaufene_warnung_bleibt_im_verlauf() {
        let (pool, e) = grundlage().await;
        let sturm = w(
            "a",
            "STURMBÖEN",
            "2026-12-19T06:00:00Z",
            "2026-12-19T09:00:00Z",
        );
        let s1 = stand("Musterstadt", "2026-12-19T07:00:00Z", vec![sturm.clone()]);
        festhalten(&pool, e, &s1, t("2026-12-19T07:01:00Z"))
            .await
            .unwrap();
        assert!(abgelaufene(
            &pool,
            e,
            std::slice::from_ref(&sturm),
            t("2026-12-19T07:01:00Z")
        )
        .await
        .unwrap()
        .is_empty());

        let s2 = stand("Musterstadt", "2026-12-19T10:00:00Z", vec![]);
        festhalten(&pool, e, &s2, t("2026-12-19T10:01:00Z"))
            .await
            .unwrap();
        let l = abgelaufene(&pool, e, &[], t("2026-12-19T10:01:00Z"))
            .await
            .unwrap();
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].ereignis, "STURMBÖEN");
        assert_eq!(l[0].ende.as_deref(), Some("2026-12-19T09:00:00Z"));
        assert_eq!(l[0].beginn.as_deref(), Some("2026-12-19T06:00:00Z"));
        assert_eq!(l[0].aufgehoben_at, None, "Ende erreicht, nicht aufgehoben");
        assert_eq!(l[0].warnzelle.as_deref(), Some("Musterstadt"));
        assert_eq!(
            l[0].beschreibung.as_deref(),
            Some("Es treten Sturmböen auf.")
        );
    }

    /// Ein Stand schreibt nur bei einem Wechsel: dieselbe Warnung zweimal gesehen ist eine Zeile,
    /// und das Änderungslog des Spiegels bewegt sich nicht.
    #[tokio::test]
    async fn gleicher_stand_schreibt_nichts() {
        let (pool, e) = grundlage().await;
        let sturm = w(
            "a",
            "STURMBÖEN",
            "2026-12-19T06:00:00Z",
            "2026-12-19T12:00:00Z",
        );
        let s = stand("Musterstadt", "2026-12-19T07:00:00Z", vec![sturm.clone()]);
        festhalten(&pool, e, &s, t("2026-12-19T07:01:00Z"))
            .await
            .unwrap();
        let log = || async {
            sqlx::query_scalar::<_, i64>(
                "SELECT COUNT(*) FROM einsatz_aenderung WHERE art = 'einsatz_wetterwarnung'",
            )
            .fetch_one(&pool)
            .await
            .unwrap()
        };
        let vorher = log().await;
        sqlx::query("DELETE FROM einsatz_aenderung")
            .execute(&pool)
            .await
            .unwrap();
        let s = stand("Musterstadt", "2026-12-19T07:05:00Z", vec![sturm]);
        festhalten(&pool, e, &s, t("2026-12-19T07:06:00Z"))
            .await
            .unwrap();
        assert_eq!(vorher, 1);
        assert_eq!(log().await, 0, "kein Schreiben ohne Wechsel");
        assert_eq!(anzahl(&pool).await, 1);
    }

    /// Schon abgelaufene Warnungen eines alten Stands kommen nicht neu in den Verlauf: sie
    /// endeten womöglich vor dem Einsatz.
    #[tokio::test]
    async fn schon_abgelaufene_kommt_nicht_neu_hinein() {
        let (pool, e) = grundlage().await;
        let alt = w("a", "FROST", "2026-12-19T00:00:00Z", "2026-12-19T06:00:00Z");
        let s = stand("Musterstadt", "2026-12-19T05:00:00Z", vec![alt]);
        festhalten(&pool, e, &s, t("2026-12-19T07:00:00Z"))
            .await
            .unwrap();
        assert_eq!(anzahl(&pool).await, 0);
    }

    /// Verschwindet eine Warnung vor ihrem Ende, steht sie als aufgehoben mit dem Zeitpunkt des
    /// ersten Stands ohne sie; taucht sie wieder auf, gilt sie wieder.
    #[tokio::test]
    async fn verschwundene_ist_aufgehoben_und_kann_zurueckkommen() {
        let (pool, e) = grundlage().await;
        let gewitter = w(
            "a",
            "GEWITTER",
            "2026-12-19T06:00:00Z",
            "2026-12-19T18:00:00Z",
        );
        let s1 = stand(
            "Musterstadt",
            "2026-12-19T07:00:00Z",
            vec![gewitter.clone()],
        );
        festhalten(&pool, e, &s1, t("2026-12-19T07:01:00Z"))
            .await
            .unwrap();
        let s2 = stand("Musterstadt", "2026-12-19T08:00:00Z", vec![]);
        festhalten(&pool, e, &s2, t("2026-12-19T08:01:00Z"))
            .await
            .unwrap();
        let l = abgelaufene(&pool, e, &[], t("2026-12-19T08:01:00Z"))
            .await
            .unwrap();
        assert_eq!(kennungen(&l), vec!["a"]);
        assert_eq!(l[0].aufgehoben_at.as_deref(), Some("2026-12-19T08:00:00Z"));

        // Ein älterer Stand (stale-while-revalidate) holt sie nicht zurück.
        festhalten(&pool, e, &s1, t("2026-12-19T08:02:00Z"))
            .await
            .unwrap();
        assert_eq!(
            kennungen(
                &abgelaufene(&pool, e, &[], t("2026-12-19T08:02:00Z"))
                    .await
                    .unwrap()
            ),
            vec!["a"]
        );

        let s3 = stand(
            "Musterstadt",
            "2026-12-19T08:05:00Z",
            vec![gewitter.clone()],
        );
        festhalten(&pool, e, &s3, t("2026-12-19T08:06:00Z"))
            .await
            .unwrap();
        assert!(
            abgelaufene(&pool, e, &[gewitter], t("2026-12-19T08:06:00Z"))
                .await
                .unwrap()
                .is_empty()
        );
    }

    /// Ersetzt eine neuere Fassung desselben Ereignisses die aufgehobene, steht nur die neuere da;
    /// ein anderes Ereignis oder ein Zeitraum ohne Berührung ersetzt nichts.
    #[tokio::test]
    async fn ersetzte_fassung_faellt_weg() {
        let (pool, e) = grundlage().await;
        let alt = w(
            "a1",
            "STURMBÖEN",
            "2026-12-19T06:00:00Z",
            "2026-12-19T12:00:00Z",
        );
        let anders = w(
            "b",
            "GEWITTER",
            "2026-12-19T06:00:00Z",
            "2026-12-19T12:00:00Z",
        );
        let s1 = stand("Musterstadt", "2026-12-19T07:00:00Z", vec![alt, anders]);
        festhalten(&pool, e, &s1, t("2026-12-19T07:01:00Z"))
            .await
            .unwrap();
        // Neue Fassung, länger, und ein neues Sturmereignis am nächsten Tag.
        let neu = w(
            "a2",
            "STURMBÖEN",
            "2026-12-19T06:00:00Z",
            "2026-12-19T15:00:00Z",
        );
        let morgen = w(
            "c",
            "STURMBÖEN",
            "2026-12-20T06:00:00Z",
            "2026-12-20T09:00:00Z",
        );
        let s2 = stand(
            "Musterstadt",
            "2026-12-19T08:00:00Z",
            vec![neu.clone(), morgen.clone()],
        );
        festhalten(&pool, e, &s2, t("2026-12-19T08:01:00Z"))
            .await
            .unwrap();
        let aktuell = [neu.clone(), morgen];
        let l = abgelaufene(&pool, e, &aktuell, t("2026-12-19T08:01:00Z"))
            .await
            .unwrap();
        assert_eq!(kennungen(&l), vec!["b"], "a1 ersetzt, Gewitter aufgehoben");

        // Nach dem Ende der neuen Fassung steht nur sie im Verlauf.
        let s3 = stand("Musterstadt", "2026-12-19T16:00:00Z", vec![]);
        festhalten(&pool, e, &s3, t("2026-12-19T16:01:00Z"))
            .await
            .unwrap();
        let l = abgelaufene(&pool, e, &[], t("2026-12-19T16:01:00Z"))
            .await
            .unwrap();
        assert!(kennungen(&l).contains(&"a2"));
        assert!(!kennungen(&l).contains(&"a1"));
    }

    /// Nach einem Ortswechsel bleibt der Verlauf; die Warnzelle steht an der Warnung, und eine
    /// Fassung in einer anderen Zelle ersetzt nichts.
    #[tokio::test]
    async fn ortswechsel_behaelt_den_verlauf() {
        let (pool, e) = grundlage().await;
        let hier = w(
            "a",
            "STURMBÖEN",
            "2026-12-19T06:00:00Z",
            "2026-12-19T12:00:00Z",
        );
        let s1 = stand("Musterstadt", "2026-12-19T07:00:00Z", vec![hier]);
        festhalten(&pool, e, &s1, t("2026-12-19T07:01:00Z"))
            .await
            .unwrap();
        let dort = w(
            "b",
            "STURMBÖEN",
            "2026-12-19T06:00:00Z",
            "2026-12-19T12:00:00Z",
        );
        let s2 = stand("Beispielheim", "2026-12-19T08:00:00Z", vec![dort.clone()]);
        festhalten(&pool, e, &s2, t("2026-12-19T08:01:00Z"))
            .await
            .unwrap();
        let l = abgelaufene(&pool, e, &[dort], t("2026-12-19T08:01:00Z"))
            .await
            .unwrap();
        assert_eq!(kennungen(&l), vec!["a"]);
        assert_eq!(l[0].warnzelle.as_deref(), Some("Musterstadt"));
        assert!(l[0].aufgehoben_at.is_some());
    }

    /// Die zuletzt beendete steht vorn: aufgehoben zählt mit dem Zeitpunkt der Aufhebung.
    #[tokio::test]
    async fn zuletzt_beendete_zuerst() {
        let (pool, e) = grundlage().await;
        let frueh = w("a", "FROST", "2026-12-19T00:00:00Z", "2026-12-19T08:00:00Z");
        let spaet = w(
            "b",
            "GLÄTTE",
            "2026-12-19T00:00:00Z",
            "2026-12-19T10:00:00Z",
        );
        let lang = w("c", "NEBEL", "2026-12-19T00:00:00Z", "2026-12-19T20:00:00Z");
        let s1 = stand(
            "Musterstadt",
            "2026-12-19T07:00:00Z",
            vec![frueh, spaet, lang],
        );
        festhalten(&pool, e, &s1, t("2026-12-19T07:01:00Z"))
            .await
            .unwrap();
        let s2 = stand("Musterstadt", "2026-12-19T09:00:00Z", vec![]);
        festhalten(&pool, e, &s2, t("2026-12-19T09:01:00Z"))
            .await
            .unwrap();
        let l = abgelaufene(&pool, e, &[], t("2026-12-19T11:00:00Z"))
            .await
            .unwrap();
        // b: aufgehoben 09:00 (Ende 10:00 noch nicht erreicht), c: aufgehoben 09:00, a: Ende 08:00.
        assert_eq!(kennungen(&l), vec!["c", "b", "a"]);
    }

    /// Ohne Kennung der Quelle trägt der Inhalt die Warnung.
    #[test]
    fn kennung_ohne_quelle_aus_dem_inhalt() {
        let mut x = w("a", "FROST", "2026-12-19T00:00:00Z", "2026-12-19T08:00:00Z");
        x.kennung = None;
        assert_eq!(
            kennung(&x),
            "inhalt:maessig|FROST|2026-12-19T00:00:00Z|2026-12-19T08:00:00Z"
        );
    }
}
