//! Koordinaten der Absender nach WGS 84 (Design-Doc D14).
//!
//! Leitstellen und Alarmserver liefern neben WGS 84 auch UTM (Fireboard: `zone` „32U“) und
//! Gauß-Krüger (Rechtswert mit Kennziffer der Zone, Fireboard `type="gk"`). Die Oberfläche rechnet
//! mit proj4 (`frontend/src/anzeige/koordinaten.ts`); der Server braucht dieselbe Umrechnung ohne
//! Bibliothek: transversale Mercator-Abbildung rückwärts (Snyder, „Map Projections“, S. 63f.) und
//! für Gauß-Krüger der Übergang DHDN → WGS 84 mit den sieben Parametern, die auch proj4 nutzt
//! (`+towgs84=598.1,73.7,418.2,0.202,0.045,-2.455,6.7`, EPSG:1777). Genau auf wenige Meter.

/// Ein Punkt in WGS 84.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Wgs84 {
    pub lat: f64,
    pub lon: f64,
}

impl Wgs84 {
    /// Ein Punkt nur mit Breite und Länge im gültigen Bereich; `(0, 0)` ist kein Ort, sondern ein
    /// leeres Feld des Absenders.
    pub fn neu(lat: f64, lon: f64) -> Option<Self> {
        let gueltig = lat.is_finite()
            && lon.is_finite()
            && (-90.0..=90.0).contains(&lat)
            && (-180.0..=180.0).contains(&lon)
            && !(lat == 0.0 && lon == 0.0);
        gueltig.then_some(Wgs84 { lat, lon })
    }
}

/// Große Halbachse und Abplattung.
#[derive(Clone, Copy)]
struct Ellipsoid {
    a: f64,
    f: f64,
}

const WGS84: Ellipsoid = Ellipsoid {
    a: 6_378_137.0,
    f: 1.0 / 298.257_223_563,
};
const BESSEL: Ellipsoid = Ellipsoid {
    a: 6_377_397.155,
    f: 1.0 / 299.152_812_8,
};

impl Ellipsoid {
    fn e2(self) -> f64 {
        self.f * (2.0 - self.f)
    }
}

/// Transversale Mercator-Abbildung rückwärts: Rechts- und Hochwert ohne falschen Ostwert bzw.
/// Nordwert, Mittelmeridian `lon0` in Grad, Maßstab `k0`. Ergebnis in Grad.
fn tm_rueckwaerts(el: Ellipsoid, x: f64, y: f64, lon0: f64, k0: f64) -> (f64, f64) {
    let a = el.a;
    let e2 = el.e2();
    let ep2 = e2 / (1.0 - e2);
    let m = y / k0;
    let mu = m / (a * (1.0 - e2 / 4.0 - 3.0 * e2 * e2 / 64.0 - 5.0 * e2.powi(3) / 256.0));
    let s = (1.0 - e2).sqrt();
    let e1 = (1.0 - s) / (1.0 + s);
    let phi1 = mu
        + (3.0 * e1 / 2.0 - 27.0 * e1.powi(3) / 32.0) * (2.0 * mu).sin()
        + (21.0 * e1 * e1 / 16.0 - 55.0 * e1.powi(4) / 32.0) * (4.0 * mu).sin()
        + (151.0 * e1.powi(3) / 96.0) * (6.0 * mu).sin()
        + (1097.0 * e1.powi(4) / 512.0) * (8.0 * mu).sin();
    let (sin1, cos1) = phi1.sin_cos();
    let tan1 = sin1 / cos1;
    let c1 = ep2 * cos1 * cos1;
    let t1 = tan1 * tan1;
    let w = 1.0 - e2 * sin1 * sin1;
    let n1 = a / w.sqrt();
    let r1 = a * (1.0 - e2) / w.powf(1.5);
    let d = x / (n1 * k0);
    let phi = phi1
        - (n1 * tan1 / r1)
            * (d * d / 2.0
                - (5.0 + 3.0 * t1 + 10.0 * c1 - 4.0 * c1 * c1 - 9.0 * ep2) * d.powi(4) / 24.0
                + (61.0 + 90.0 * t1 + 298.0 * c1 + 45.0 * t1 * t1 - 252.0 * ep2 - 3.0 * c1 * c1)
                    * d.powi(6)
                    / 720.0);
    let lam = (d - (1.0 + 2.0 * t1 + c1) * d.powi(3) / 6.0
        + (5.0 - 2.0 * c1 + 28.0 * t1 - 3.0 * c1 * c1 + 8.0 * ep2 + 24.0 * t1 * t1) * d.powi(5)
            / 120.0)
        / cos1;
    (phi.to_degrees(), lon0 + lam.to_degrees())
}

/// UTM (WGS 84) nach WGS 84. `zone` wie „32U“, „32“ oder „33N“: Zahl 1–60, danach optional der
/// Breitenband-Buchstabe (C–M Süd, N–X Nord; ohne Buchstaben Nord). Fireboard liefert „32U“.
pub fn utm(zone: &str, easting: f64, northing: f64) -> Option<Wgs84> {
    let zone = zone.trim();
    let ziffern: String = zone.chars().take_while(char::is_ascii_digit).collect();
    let nummer: u8 = ziffern.parse().ok().filter(|z| (1..=60).contains(z))?;
    let band = zone[ziffern.len()..].trim();
    let sued = match band.to_ascii_uppercase().as_str() {
        "" => false,
        b if b.len() == 1 && ("C"..="M").contains(&b) && b != "I" => true,
        b if b.len() == 1 && ("N"..="X").contains(&b) && b != "O" => false,
        _ => return None,
    };
    if !(100_000.0..=900_000.0).contains(&easting) || !(0.0..=10_000_000.0).contains(&northing) {
        return None;
    }
    let y = if sued {
        northing - 10_000_000.0
    } else {
        northing
    };
    let lon0 = f64::from(nummer) * 6.0 - 183.0;
    let (lat, lon) = tm_rueckwaerts(WGS84, easting - 500_000.0, y, lon0, 0.9996);
    Wgs84::neu(lat, lon)
}

/// Gauß-Krüger (DHDN, Bessel) nach WGS 84. Der Rechtswert trägt die Kennziffer der Zone als
/// Millionenstelle (3 601 603 = Zone 3, Mittelmeridian 9° Ost); ohne sie (unter einer Million)
/// ist er nicht eindeutig und wird abgelehnt.
pub fn gauss_krueger(rechtswert: f64, hochwert: f64) -> Option<Wgs84> {
    if !rechtswert.is_finite() || !hochwert.is_finite() {
        return None;
    }
    let zone = (rechtswert / 1_000_000.0).floor();
    if !(1.0..=9.0).contains(&zone) || !(0.0..=10_000_000.0).contains(&hochwert) {
        return None;
    }
    let x = rechtswert - zone * 1_000_000.0 - 500_000.0;
    if x.abs() > 400_000.0 {
        return None;
    }
    let (lat, lon) = tm_rueckwaerts(BESSEL, x, hochwert, zone * 3.0, 1.0);
    let (lat, lon) = dhdn_nach_wgs84(lat, lon);
    Wgs84::neu(lat, lon)
}

/// Geodätisch → geozentrisch (Höhe 0).
fn geozentrisch(el: Ellipsoid, lat: f64, lon: f64) -> [f64; 3] {
    let (sp, cp) = lat.to_radians().sin_cos();
    let (sl, cl) = lon.to_radians().sin_cos();
    let n = el.a / (1.0 - el.e2() * sp * sp).sqrt();
    [n * cp * cl, n * cp * sl, n * (1.0 - el.e2()) * sp]
}

/// Geozentrisch → geodätisch (Iteration nach Bowring genügt hier).
fn geodaetisch(el: Ellipsoid, p: [f64; 3]) -> (f64, f64) {
    let [x, y, z] = p;
    let e2 = el.e2();
    let r = x.hypot(y);
    let lon = y.atan2(x);
    let mut lat = (z / (r * (1.0 - e2))).atan();
    for _ in 0..8 {
        let s = lat.sin();
        let n = el.a / (1.0 - e2 * s * s).sqrt();
        lat = ((z + e2 * n * s) / r).atan();
    }
    (lat.to_degrees(), lon.to_degrees())
}

/// DHDN (Bessel) → WGS 84 mit Helmert wie proj4 (`pj_geocentric_to_wgs84`, Position-Vector):
/// Verschiebung in m, Drehung in Bogensekunden, Maßstab in ppm.
fn dhdn_nach_wgs84(lat: f64, lon: f64) -> (f64, f64) {
    const DX: f64 = 598.1;
    const DY: f64 = 73.7;
    const DZ: f64 = 418.2;
    const SEK: f64 = std::f64::consts::PI / (180.0 * 3600.0);
    let (rx, ry, rz) = (0.202 * SEK, 0.045 * SEK, -2.455 * SEK);
    let m = 1.0 + 6.7e-6;
    let [x, y, z] = geozentrisch(BESSEL, lat, lon);
    let p = [
        m * (x - rz * y + ry * z) + DX,
        m * (rz * x + y - rx * z) + DY,
        m * (-ry * x + rx * y + z) + DZ,
    ];
    geodaetisch(WGS84, p)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Abstand in Metern (Näherung, genügt für Prüfungen auf wenige Meter).
    fn abstand(a: Wgs84, lat: f64, lon: f64) -> f64 {
        let dy = (a.lat - lat) * 111_320.0;
        let dx = (a.lon - lon) * 111_320.0 * a.lat.to_radians().cos();
        dx.hypot(dy)
    }

    // Referenzwerte: proj4 2.x im Frontend (`EPSG:32632`, `EPSG:32633`, `EPSG:31467`,
    // `EPSG:31468` mit towgs84), gerechnet am 24.12.2026.
    #[test]
    fn utm_wie_proj4() {
        let p = utm("32U", 601_487.0, 5_669_252.0).unwrap();
        assert!(abstand(p, 51.165_690_21, 10.451_518_88) < 0.5, "{p:?}");
        let p = utm("33", 389_000.0, 5_820_000.0).unwrap();
        assert!(abstand(p, 52.518_792_56, 13.364_080_20) < 0.5, "{p:?}");
    }

    #[test]
    fn gauss_krueger_wie_proj4() {
        // Beispiel aus dem Fireboard-Handbuch (Zone 3).
        let p = gauss_krueger(3_601_603.680, 5_671_080.682).unwrap();
        assert!(abstand(p, 51.165_680_82, 10.451_555_72) < 1.0, "{p:?}");
        let p = gauss_krueger(3_550_000.0, 5_800_000.0).unwrap();
        assert!(abstand(p, 52.331_113_73, 9.732_403_40) < 1.0, "{p:?}");
        let p = gauss_krueger(4_468_000.0, 5_800_000.0).unwrap();
        assert!(abstand(p, 52.332_468_32, 11.529_048_20) < 1.0, "{p:?}");
    }

    #[test]
    fn unsinnige_werte_fallen_weg() {
        assert!(utm("61U", 500_000.0, 5_000_000.0).is_none());
        assert!(utm("32Ä", 500_000.0, 5_000_000.0).is_none());
        assert!(utm("32U", 5_000.0, 5_000_000.0).is_none());
        assert!(utm("", 500_000.0, 5_000_000.0).is_none());
        // Ohne Kennziffer der Zone (das JSON-Beispiel des Handbuchs) ist GK nicht eindeutig.
        assert!(gauss_krueger(601_487.0, 5_669_252.0).is_none());
        assert!(gauss_krueger(f64::NAN, 5_669_252.0).is_none());
        assert!(Wgs84::neu(0.0, 0.0).is_none());
        assert!(Wgs84::neu(91.0, 9.0).is_none());
        assert!(Wgs84::neu(52.0, 9.0).is_some());
    }

    #[test]
    fn suedhalbkugel_ueber_das_band() {
        // Kapstadt etwa: Zone 34H, Ost 261 000, Nord 6 243 000 → ca. −33,9° / 18,4°.
        let p = utm("34H", 261_000.0, 6_243_000.0).unwrap();
        assert!(
            (p.lat + 33.93).abs() < 0.05 && (p.lon - 18.43).abs() < 0.05,
            "{p:?}"
        );
    }
}
