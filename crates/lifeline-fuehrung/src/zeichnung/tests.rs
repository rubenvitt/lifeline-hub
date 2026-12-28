//! Prüfung des Zusammenhangs ohne Datenbank (aus `planung::karte`, LLH-2582).

use super::*;

fn zeile(typ: LageZoneTyp, geometrie_typ: &str, kreis: Option<Kreis>) -> ZonenZeile {
    ZonenZeile {
        id: 1,
        besitzer_id: 1,
        typ,
        geometrie_typ: geometrie_typ.into(),
        geometrie: r#"{"type":"Polygon","coordinates":[[[10,51],[10.1,51],[10,51.1],[10,51]]]}"#
            .into(),
        label: Some("Bühne".into()),
        farbe: Some("#ff0000".into()),
        notiz: None,
        kreis_mitte_lat: kreis.map(|k| k.mitte_lat),
        kreis_mitte_lon: kreis.map(|k| k.mitte_lon),
        kreis_radius_m: kreis.map(|k| k.radius_m),
        erstellt_at: String::new(),
        geaendert_at: String::new(),
    }
}

#[test]
fn nur_reine_zeichnung_gibt_es_ohne_einsatz() {
    assert!(pruefe_typ("freie_skizze").is_ok());
    assert!(pruefe_typ("absperrgrenze").is_ok());
    assert!(matches!(
        pruefe_typ("gefahrengebiet"),
        Err(AppError::UnprocessableEntity(_))
    ));
    assert!(matches!(
        pruefe_typ("evakuierungsbezirk"),
        Err(AppError::UnprocessableEntity(_))
    ));
    assert!(matches!(
        pruefe_typ("quatsch"),
        Err(AppError::Validation(_))
    ));
}

#[test]
fn typwechsel_weg_von_der_skizze_leert_die_farbe() {
    let v = zeile(LageZoneTyp::FreieSkizze, "Polygon", None);
    let s = wende_an(
        &v,
        &ZonenAenderung {
            typ: Some(LageZoneTyp::Sperrgebiet),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(s.farbe, None);
    assert_eq!(s.label.as_deref(), Some("Bühne"));
}

#[test]
fn linie_kann_kein_absperrbereich_werden() {
    let v = zeile(LageZoneTyp::Absperrgrenze, "LineString", None);
    let fehler = wende_an(
        &v,
        &ZonenAenderung {
            typ: Some(LageZoneTyp::Absperrbereich),
            ..Default::default()
        },
    );
    assert!(matches!(fehler, Err(AppError::UnprocessableEntity(_))));
}

#[test]
fn radius_nur_an_einem_kreis() {
    let v = zeile(LageZoneTyp::Sperrgebiet, "Polygon", None);
    let fehler = wende_an(
        &v,
        &ZonenAenderung {
            kreis_radius_m: Some(100.0),
            ..Default::default()
        },
    );
    assert!(matches!(fehler, Err(AppError::UnprocessableEntity(_))));
}

#[test]
fn neuer_radius_rechnet_die_flaeche_neu_und_punkte_nehmen_den_kreis() {
    let k = Kreis {
        mitte_lat: 51.0,
        mitte_lon: 10.0,
        radius_m: 100.0,
    };
    let v = zeile(LageZoneTyp::Sperrgebiet, "Polygon", Some(k));
    let s = wende_an(
        &v,
        &ZonenAenderung {
            kreis_radius_m: Some(250.0),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(s.kreis.map(|k| k.radius_m), Some(250.0));
    assert_eq!(s.geometrie, lage_zone::kreis_polygon(51.0, 10.0, 250.0));

    let frei = r#"{"type":"Polygon","coordinates":[[[10,51],[10.2,51],[10,51.2],[10,51]]]}"#;
    let s = wende_an(
        &v,
        &ZonenAenderung {
            geometrie: Some(frei.into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(s.kreis, None);
    assert_eq!(s.geometrie, frei);
}

#[test]
fn geometrie_bleibt_in_ihrer_klasse() {
    let v = zeile(LageZoneTyp::Sperrgebiet, "Polygon", None);
    let fehler = wende_an(
        &v,
        &ZonenAenderung {
            geometrie: Some(r#"{"type":"LineString","coordinates":[[10,51],[10,52]]}"#.into()),
            ..Default::default()
        },
    );
    assert!(matches!(fehler, Err(AppError::UnprocessableEntity(_))));
}
