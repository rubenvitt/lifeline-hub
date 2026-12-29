//! Regeln der Auswertung ohne Datenbank: Fenster, kein doppelter Treffer, Vorschlag „erfasst“,
//! nur Übende zählen, Median und längste Zeiten.

use chrono::{Duration, TimeZone};

use super::regeln::{auswerten as rechnen, Daten, EinlageRoh, EtbRoh, MeldungRoh, ObjektRoh};
use super::*;

/// Konto der übenden Kraft und Konten des Trainingsmodus.
const KRAFT: i64 = 1;
const REGIE: i64 = 90;
const STELLE: i64 = 91;

fn t(min: i64) -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2026, 12, 29, 18, 0, 0).unwrap() + Duration::minutes(min)
}

fn zeit(min: i64) -> String {
    crate::zeit::formatiere_utc(t(min))
}

fn einlage(nr: i64, min: i64, erwartet: &[&str], digital: Option<i64>) -> EinlageRoh {
    EinlageRoh {
        nr,
        zeit_ms: min * 60_000,
        weg: if digital.is_some() { "digital" } else { "funk" }.into(),
        absender_rolle: Some("Sanitätszug".into()),
        absender_name: None,
        empfaenger: None,
        wortlaut: format!("Einlage {nr}"),
        erwartet: serde_json::to_string(erwartet).unwrap(),
        erwartet_notiz: None,
        zustand: "eingespielt".into(),
        erledigt_at: Some(format_ms(t(min))),
        erledigt_uebungszeit_ms: Some(min * 60_000),
        meldung_id: digital,
        erfasst_meldung_id: None,
        erfasst_etb_id: None,
        erfasst_zuordnung: None,
        reaktion_regie: None,
    }
}

fn meldung(id: i64, von: i64, absender: &str, min: i64) -> MeldungRoh {
    MeldungRoh {
        id,
        lfd_nr: id,
        absender: absender.into(),
        inhalt: format!("Meldung {id}"),
        erfasst_von_id: von,
        erstellt_at: zeit(min),
        gesichtet_at: None,
        bearbeitung_at: None,
        erledigt_at: None,
        etb_meldung_id: None,
        auftrag_id: None,
        lage_uebergeben_at: None,
        lage_uebergeben_von_id: None,
        mit_ort: false,
    }
}

fn objekt(id: i64, von: i64, min: i64) -> ObjektRoh {
    ObjektRoh {
        id,
        nr: Some(id),
        von: Some(von),
        at: Some(zeit(min)),
    }
}

fn daten() -> Daten {
    let verlauf = serde_json::to_string(&vec![super::super::uhr::UhrEintrag {
        at: format_ms(t(0)),
        ms: 0,
        laeuft: true,
    }])
    .unwrap();
    Daten {
        uhr: Uhrverlauf::aus_spalten(Some(&verlauf), None, None, 0),
        start: Some(t(0)),
        ende: Some(t(120)),
        jetzt: t(200),
        beendet: true,
        training: [REGIE, STELLE].into(),
        stellen: [(STELLE, "UHS Festplatz".to_string())].into(),
        rollen: [(
            "Sanitätszug".to_string(),
            "Sanitätszug Musterstadt".to_string(),
        )]
        .into(),
        einlagen: Vec::new(),
        meldungen: Vec::new(),
        etb: Vec::new(),
        auftraege: Vec::new(),
        nachforderungen: Vec::new(),
        gefahren: Vec::new(),
        zonen: Vec::new(),
        zeichen: Vec::new(),
    }
}

fn kopf() -> AuswertungUebung {
    AuswertungUebung {
        id: 1,
        state: UebungZustand::Beendet,
        title: None,
        started_at: None,
        ended_at: None,
        exercise_time_ms: 0,
    }
}

fn stand(a: &UebungAuswertung, nr: i64, art: Reaktion) -> (ReaktionStand, Option<Nachweis>) {
    let e = a.injects.iter().find(|e| e.nr == nr).unwrap();
    let r = e.reactions.iter().find(|r| r.kind == art).unwrap();
    (r.state, r.proof.clone())
}

#[test]
fn fenster_und_kein_doppelter_treffer() {
    let mut d = daten();
    d.einlagen = vec![
        einlage(1, 10, &["nachforderung"], None),
        einlage(2, 20, &["nachforderung"], None),
        einlage(3, 50, &["nachforderung"], None),
    ];
    // Eine Nachforderung der Übenden 5 min nach Einlage 1, eine des Trainingsmodus, eine
    // 31 min nach Einlage 3 (außerhalb).
    d.nachforderungen = vec![
        objekt(7, KRAFT, 15),
        objekt(8, STELLE, 25),
        objekt(9, KRAFT, 81),
    ];
    let a = rechnen(&d, kopf(), false);
    assert_eq!(
        stand(&a, 1, Reaktion::Nachforderung),
        (
            ReaktionStand::Erfuellt,
            Some(Nachweis {
                kind: NachweisArt::Nachforderung,
                id: 7,
                no: Some(7)
            })
        )
    );
    assert_eq!(
        stand(&a, 2, Reaktion::Nachforderung).0,
        ReaktionStand::Offen,
        "schon Einlage 1 gutgeschrieben, die zweite stammt vom Trainingsmodus"
    );
    assert_eq!(
        stand(&a, 3, Reaktion::Nachforderung).0,
        ReaktionStand::Offen
    );
    assert_eq!(a.summary.reactions_expected, 3);
    assert_eq!(a.summary.reactions_met, 1);
}

#[test]
fn auftrag_an_der_meldung_vor_dem_fenster_und_lagekarte() {
    let mut d = daten();
    d.einlagen = vec![einlage(1, 10, &["auftrag", "lagekarte", "etb"], None)];
    let mut m = meldung(5, KRAFT, "Sanitätszug", 11);
    m.auftrag_id = Some(3);
    m.mit_ort = true;
    d.meldungen = vec![m];
    // Der verknüpfte Auftrag zählt auch nach dem Fenster.
    d.auftraege = vec![objekt(3, KRAFT, 70)];
    d.etb = vec![EtbRoh {
        id: 40,
        lfd_nr: 34,
        von: Some("Sanitätszug".into()),
        inhalt: "Kellerweg".into(),
        erfasser_id: KRAFT,
        received_at: zeit(12),
        meldung_id: Some(5),
    }];
    let a = rechnen(&d, kopf(), false);
    let e = &a.injects[0];
    assert_eq!(
        e.captured.as_ref().unwrap().source,
        AuswertungHerkunft::Regel
    );
    assert_eq!(e.report.as_ref().unwrap().id, 5);
    assert_eq!(stand(&a, 1, Reaktion::Auftrag).1.unwrap().id, 3);
    assert_eq!(
        stand(&a, 1, Reaktion::Lagekarte).1.unwrap().kind,
        NachweisArt::Lage
    );
    assert_eq!(stand(&a, 1, Reaktion::Etb).1.unwrap().no, Some(34));
    assert_eq!(
        e.captured.as_ref().unwrap().step.as_ref().unwrap().after_ms,
        Some(60_000)
    );
}

#[test]
fn lagekarte_im_fenster_ueber_zone_und_zeichen() {
    let mut d = daten();
    d.einlagen = vec![
        einlage(1, 10, &["lagekarte"], None),
        einlage(2, 12, &["lagekarte"], None),
    ];
    d.zeichen = vec![objekt(4, KRAFT, 14)];
    d.zonen = vec![objekt(2, KRAFT, 13)];
    let a = rechnen(&d, kopf(), false);
    assert_eq!(
        stand(&a, 1, Reaktion::Lagekarte).1.unwrap().kind,
        NachweisArt::Zone
    );
    assert_eq!(
        stand(&a, 2, Reaktion::Lagekarte).1.unwrap().kind,
        NachweisArt::Zeichen
    );
}

#[test]
fn vorschlag_erfasst_absender_fenster_und_einmal() {
    let mut d = daten();
    d.einlagen = vec![
        einlage(1, 10, &["meldung"], None),
        einlage(2, 11, &["meldung"], None),
        einlage(3, 30, &["meldung"], None),
    ];
    d.meldungen = vec![
        // Falscher Absender.
        meldung(1, KRAFT, "Polizei", 10),
        // Passt (Stelle, Groß/klein und Leerzeichen egal) für Einlage 1.
        meldung(2, KRAFT, "sanitätszug  musterstadt", 12),
        // Passt (Rolle) für Einlage 2.
        meldung(3, KRAFT, "SANITÄTSZUG", 13),
        // Vom Trainingsmodus: nie ein Vorschlag.
        meldung(4, STELLE, "Sanitätszug", 31),
        // 16 min nach Einlage 3: außerhalb des Fensters.
        meldung(5, KRAFT, "Sanitätszug", 46),
    ];
    let a = rechnen(&d, kopf(), false);
    let erfasst = |nr: usize| {
        a.injects[nr - 1]
            .captured
            .as_ref()
            .unwrap()
            .record
            .as_ref()
            .map(|n| n.id)
    };
    assert_eq!(
        (erfasst(1), erfasst(2), erfasst(3)),
        (Some(2), Some(3), None)
    );
    assert_eq!(stand(&a, 3, Reaktion::Meldung).0, ReaktionStand::Offen);
    // Die Meldung der Stelle ist ein Ereignis, die der Übenden sind Kandidaten.
    assert_eq!(a.events.len(), 1);
    assert_eq!(a.events[0].station, "UHS Festplatz");
    assert_eq!(a.candidates.len(), 4);
    assert_eq!(a.candidates[1].inject_nr, Some(1));
}

#[test]
fn regie_zuordnung_geht_vor_und_handsetzung_ueberschreibt() {
    let mut d = daten();
    let mut e1 = einlage(1, 10, &["meldung", "auftrag"], None);
    e1.erfasst_zuordnung = Some("regie".into());
    e1.erfasst_meldung_id = Some(3);
    e1.reaktion_regie = Some(r#"{"auftrag":{"met":true,"note":"mündlich","at":"x"}}"#.into());
    let e2 = einlage(2, 10, &["meldung"], None);
    d.einlagen = vec![e1, e2];
    d.meldungen = vec![
        meldung(2, KRAFT, "Sanitätszug", 11),
        meldung(3, KRAFT, "Sanitätszug", 12),
    ];
    let a = rechnen(&d, kopf(), false);
    let erfasst = &a.injects[0].captured.as_ref().unwrap();
    assert_eq!(erfasst.source, AuswertungHerkunft::Regie);
    assert_eq!(erfasst.record.as_ref().unwrap().id, 3);
    // Die von der Regie vergebene Meldung steht für den Vorschlag nicht mehr zur Wahl.
    assert_eq!(
        a.injects[1]
            .captured
            .as_ref()
            .unwrap()
            .record
            .as_ref()
            .unwrap()
            .id,
        2
    );
    let auftrag = a.injects[0]
        .reactions
        .iter()
        .find(|r| r.kind == Reaktion::Auftrag)
        .unwrap();
    assert_eq!(auftrag.state, ReaktionStand::Erfuellt);
    assert_eq!(auftrag.source, AuswertungHerkunft::Regie);
    assert_eq!(auftrag.note.as_deref(), Some("mündlich"));
}

#[test]
fn digitale_meldung_zaehlt_nicht_als_leistung() {
    let mut d = daten();
    d.einlagen = vec![einlage(1, 10, &["meldung", "etb"], Some(9))];
    let mut m = meldung(9, REGIE, "UHS Festplatz", 10);
    m.etb_meldung_id = Some(50);
    m.gesichtet_at = Some(zeit(12));
    m.erledigt_at = Some(zeit(25));
    d.meldungen = vec![m];
    d.etb = vec![EtbRoh {
        id: 50,
        lfd_nr: 1,
        von: None,
        inhalt: "automatisch".into(),
        erfasser_id: REGIE,
        received_at: zeit(10),
        meldung_id: Some(9),
    }];
    let a = rechnen(&d, kopf(), false);
    assert_eq!(stand(&a, 1, Reaktion::Meldung).0, ReaktionStand::Entfaellt);
    assert_eq!(stand(&a, 1, Reaktion::Etb).0, ReaktionStand::Offen);
    assert_eq!(a.summary.reactions_expected, 1);
    assert_eq!(a.injects[0].seen.as_ref().unwrap().after_ms, Some(120_000));
    assert_eq!(a.injects[0].done.as_ref().unwrap().after_ms, Some(900_000));
    assert!(
        a.candidates.is_empty(),
        "Meldungen der Regie sind keine Kandidaten"
    );
}

#[test]
fn zusammenfassung_median_und_laengste() {
    let mut d = daten();
    for (i, gesichtet) in [2, 9, 4, 1].iter().enumerate() {
        let id = i as i64 + 1;
        let mut m = meldung(id, STELLE, "UHS", 10);
        m.gesichtet_at = Some(zeit(10 + gesichtet));
        d.meldungen.push(m);
    }
    // Eine Antwort auf eine Rückfrage (LLH-2722) ist kein Ereignis.
    let mut antwort = meldung(9, STELLE, "UHS", 20);
    antwort.inhalt = "UHS Festplatz: Zu Ihrer Anfrage Nr. 4: zwei Plätze frei".into();
    d.meldungen.push(antwort);
    let a = rechnen(&d, kopf(), false);
    assert_eq!(a.summary.events, 4);
    assert_eq!(a.summary.open_items, 4);
    let kz = &a.summary.to_seen;
    assert_eq!(kz.count, 4);
    assert_eq!(kz.median_ms, Some(180_000), "Mittel aus 2 und 4 min");
    assert_eq!(kz.longest[0].ms, 540_000);
    assert_eq!(kz.longest[0].report_no, Some(2));
    assert_eq!(a.summary.to_done.count, 0);
}

#[test]
fn laufende_uebung_zeigt_offene_einlagen_nicht() {
    let mut d = daten();
    d.beendet = false;
    let mut offen = einlage(2, 90, &["etb"], None);
    offen.zustand = "offen".into();
    offen.erledigt_at = None;
    offen.erledigt_uebungszeit_ms = None;
    d.einlagen = vec![einlage(1, 10, &["etb"], None), offen];
    let a = rechnen(&d, kopf(), false);
    assert_eq!(a.injects.len(), 1);
    assert_eq!(a.summary.not_run, 1);
    assert_eq!(a.summary.reactions_expected, 1);
}

#[test]
fn stempel_ohne_millisekunden_fallen_nicht_vor_den_sprung() {
    // Sprung der Uhr um 18:10:00.500 auf T+30; gesichtet mit Millisekunden danach, erledigt
    // ohne Millisekunden in derselben Sekunde (18:10:00).
    let sprung = t(10) + Duration::milliseconds(500);
    let verlauf = serde_json::to_string(&vec![
        super::super::uhr::UhrEintrag {
            at: format_ms(t(0)),
            ms: 0,
            laeuft: true,
        },
        super::super::uhr::UhrEintrag {
            at: format_ms(sprung),
            ms: 1_800_000,
            laeuft: true,
        },
    ])
    .unwrap();
    let mut d = daten();
    d.uhr = Uhrverlauf::aus_spalten(Some(&verlauf), None, None, 0);
    d.einlagen = vec![einlage(1, 5, &["meldung"], Some(9))];
    let mut m = meldung(9, REGIE, "UHS Festplatz", 5);
    m.gesichtet_at = Some(format_ms(sprung + Duration::milliseconds(20)));
    m.erledigt_at = Some(zeit(10));
    d.meldungen = vec![m];
    let a = rechnen(&d, kopf(), false);
    let e = &a.injects[0];
    let gesichtet = e.seen.as_ref().unwrap().exercise_time_ms.unwrap();
    let erledigt = e.done.as_ref().unwrap().exercise_time_ms.unwrap();
    assert_eq!(gesichtet, 1_800_020);
    assert_eq!(erledigt, gesichtet, "erledigt nicht vor gesichtet");
}
