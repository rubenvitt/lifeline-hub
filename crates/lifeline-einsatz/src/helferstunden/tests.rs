use serde::Deserialize;

use super::*;
use crate::zeitachse::ZeitachseArt;

fn periode(beginn: &str, ende: Option<&str>) -> Einsatzperiode {
    Einsatzperiode {
        beginn_at: beginn.into(),
        anker: ZeitachseArt::Alarmierung,
        eintreffen_at: None,
        ende_at: ende.map(Into::into),
        ende_art: ende.map(|_| ZeitachseArt::Entlassung),
    }
}

const ABSCHLUSS: &str = "2026-12-01 18:00:00";

#[test]
fn je_periode_eine_zeile_mit_beginn_ende_und_minuten() {
    let z = zeilen(
        &[
            periode("2026-12-01 08:00:00", Some("2026-12-01 10:00:00")),
            periode("2026-12-01 12:00:00", Some("2026-12-01 12:45:00")),
        ],
        ABSCHLUSS,
    );
    assert_eq!(
        z,
        vec![
            HelferstundenPeriode {
                start_at: "2026-12-01 08:00:00".into(),
                end_at: "2026-12-01 10:00:00".into(),
                minutes: 120,
                until_closure: false,
            },
            HelferstundenPeriode {
                start_at: "2026-12-01 12:00:00".into(),
                end_at: "2026-12-01 12:45:00".into(),
                minutes: 45,
                until_closure: false,
            },
        ]
    );
}

#[test]
fn offene_periode_endet_am_abschluss_und_traegt_die_marke() {
    let z = zeilen(&[periode("2026-12-01 16:30:00", None)], ABSCHLUSS);
    assert_eq!(z.len(), 1);
    assert_eq!(z[0].end_at, ABSCHLUSS);
    assert_eq!(z[0].minutes, 90);
    assert!(z[0].until_closure);
}

#[test]
fn ende_nach_dem_abschluss_wird_gekuerzt_ohne_marke() {
    let z = zeilen(
        &[periode("2026-12-01 17:00:00", Some("2026-12-01 19:00:00"))],
        ABSCHLUSS,
    );
    assert_eq!(z[0].end_at, ABSCHLUSS);
    assert_eq!(z[0].minutes, 60);
    assert!(!z[0].until_closure);
}

#[test]
fn periode_ab_dem_abschluss_entfaellt() {
    assert!(zeilen(&[periode(ABSCHLUSS, None)], ABSCHLUSS).is_empty());
    assert!(zeilen(&[periode("2026-12-01 19:00:00", None)], ABSCHLUSS).is_empty());
}

#[test]
fn unlesbarer_zeitpunkt_entfaellt_statt_zu_brechen() {
    assert!(zeilen(&[periode("kaputt", Some("2026-12-01 10:00:00"))], ABSCHLUSS).is_empty());
}

#[test]
fn stunden_mit_komma_und_zwei_stellen() {
    assert_eq!(stunden_text(0), "0,00");
    assert_eq!(stunden_text(270), "4,50");
    assert_eq!(stunden_text(1), "0,02");
    assert_eq!(stunden_text(10), "0,17");
    assert_eq!(stunden_text(59), "0,98");
    assert_eq!(stunden_text(600), "10,00");
}

#[test]
fn dauer_als_stunden_und_minuten() {
    assert_eq!(dauer_text(0), "0:00");
    assert_eq!(dauer_text(65), "1:05");
    assert_eq!(dauer_text(1500), "25:00");
}

#[derive(Deserialize)]
struct Vergleich {
    closed_at: String,
    faelle: Vec<Fall>,
}

#[derive(Deserialize)]
struct Fall {
    titel: String,
    perioden: Vec<VergleichPeriode>,
    minuten: Vec<i64>,
    summe: i64,
}

#[derive(Deserialize)]
struct VergleichPeriode {
    beginn_at: String,
    anker: String,
    eintreffen_at: Option<String>,
    ende_at: Option<String>,
    ende_art: Option<String>,
}

/// Dieselbe Vorlage prüft `frontend/src/kraefte/helferstunden.test.ts` gegen
/// `kraftDauern`: Server und Einsatzbericht kommen auf dieselbe Summe.
#[test]
fn server_rechnet_die_vorlage_wie_der_client() {
    let v: Vergleich = serde_json::from_str(include_str!(
        "../../../../frontend/src/kraefte/helferstunden.faelle.json"
    ))
    .unwrap();
    for f in v.faelle {
        let perioden: Vec<Einsatzperiode> = f
            .perioden
            .into_iter()
            .map(|p| Einsatzperiode {
                beginn_at: p.beginn_at,
                anker: ZeitachseArt::parse(&p.anker).unwrap(),
                eintreffen_at: p.eintreffen_at,
                ende_at: p.ende_at,
                ende_art: p.ende_art.map(|a| ZeitachseArt::parse(&a).unwrap()),
            })
            .collect();
        let z = zeilen(&perioden, &v.closed_at);
        let minuten: Vec<i64> = z.iter().map(|p| p.minutes).collect();
        assert_eq!(minuten, f.minuten, "{}", f.titel);
        assert_eq!(minuten.iter().sum::<i64>(), f.summe, "{}", f.titel);
    }
}
