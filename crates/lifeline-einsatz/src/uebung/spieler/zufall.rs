//! Zufall der gespielten Stellen (LLH-2718, ADR-0205): ein kleiner, wiederholbarer Generator
//! (SplitMix64). Einzige Zufallsquelle des Moduls; `rand`, `getrandom` und die Uhr kommen hier
//! nicht vor. Startwert je Stelle = Startwert des Drehbuchs, gemischt mit dem Rollennamen. Der
//! Stand geht nach jedem Takt in `uebung_rolle.zufall`, also setzt ein Neustart fort, statt
//! neu zu beginnen.

/// Der Generator einer Stelle. Gleicher Stand, gleiche Folge.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Zufall {
    stand: u64,
}

/// Mischt 64 Bit (die Endstufe von SplitMix64).
fn mischen(mut z: u64) -> u64 {
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

/// FNV-1a über den Rollennamen in Kleinbuchstaben: Groß/klein macht keinen anderen Ablauf, so
/// wie die Rolle auch sonst ohne Rücksicht darauf gefunden wird.
fn name_hash(rolle: &str) -> u64 {
    rolle
        .trim()
        .to_lowercase()
        .bytes()
        .fold(0xcbf2_9ce4_8422_2325, |h, b| {
            (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3)
        })
}

impl Zufall {
    /// Erster Stand einer Stelle aus dem Startwert des Drehbuchs und ihrem Rollennamen.
    pub fn fuer_rolle(startwert: u64, rolle: &str) -> Self {
        Self {
            stand: mischen(startwert ^ name_hash(rolle)),
        }
    }

    /// Setzt bei einem gespeicherten Stand fort (`uebung_rolle.zufall`).
    pub fn aus_stand(stand: i64) -> Self {
        Self {
            stand: stand as u64,
        }
    }

    /// Der Stand zum Speichern; dieselben 64 Bit als INTEGER.
    pub fn stand(&self) -> i64 {
        self.stand as i64
    }

    /// Die nächsten 64 Bit.
    pub fn naechste(&mut self) -> u64 {
        self.stand = self.stand.wrapping_add(0x9e37_79b9_7f4a_7c15);
        mischen(self.stand)
    }

    /// Eine Zahl in `0..n`; `n = 0` gibt 0. Multiplizieren statt Rest: ohne Schieflage der
    /// kleinen Werte, die bei so kleinen `n` ohnehin kaum zählte.
    pub fn bis(&mut self, n: u64) -> u64 {
        if n == 0 {
            return 0;
        }
        ((u128::from(self.naechste()) * u128::from(n)) >> 64) as u64
    }

    /// Eine Zahl in `von..=bis` (vertauschte Grenzen werden getauscht).
    pub fn zwischen(&mut self, von: i64, bis: i64) -> i64 {
        let (a, b) = if von <= bis { (von, bis) } else { (bis, von) };
        let breite = (b - a) as u64 + 1;
        a + self.bis(breite) as i64
    }

    /// Wahr mit `prozent` Prozent (0 nie, ab 100 immer).
    pub fn chance(&mut self, prozent: u8) -> bool {
        self.bis(100) < u64::from(prozent)
    }

    /// Ein Element der Liste; `None` nur bei leerer Liste.
    pub fn wahl<'a, T>(&mut self, liste: &'a [T]) -> Option<&'a T> {
        if liste.is_empty() {
            return None;
        }
        liste.get(self.bis(liste.len() as u64) as usize)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gleicher_startwert_gleiche_folge() {
        let mut a = Zufall::fuer_rolle(4711, "UHS 1");
        let mut b = Zufall::fuer_rolle(4711, "uhs 1 ");
        let fa: Vec<u64> = (0..20).map(|_| a.naechste()).collect();
        let fb: Vec<u64> = (0..20).map(|_| b.naechste()).collect();
        assert_eq!(fa, fb, "Groß/klein und Rand ändern den Ablauf nicht");
    }

    #[test]
    fn andere_rolle_oder_startwert_andere_folge() {
        let mut a = Zufall::fuer_rolle(4711, "UHS 1");
        let mut b = Zufall::fuer_rolle(4711, "UHS 2");
        let mut c = Zufall::fuer_rolle(4712, "UHS 1");
        let x = a.naechste();
        assert_ne!(x, b.naechste());
        assert_ne!(x, c.naechste());
    }

    #[test]
    fn stand_setzt_fort() {
        let mut a = Zufall::fuer_rolle(1, "Streife 1");
        a.naechste();
        let mut b = Zufall::aus_stand(a.stand());
        assert_eq!(a.naechste(), b.naechste());
    }

    #[test]
    fn grenzen_halten() {
        let mut z = Zufall::fuer_rolle(9, "Leitstelle");
        for _ in 0..1000 {
            assert!(z.bis(7) < 7);
            let w = z.zwischen(3, 5);
            assert!((3..=5).contains(&w));
        }
        assert_eq!(z.bis(0), 0);
        assert!(!z.chance(0));
        assert!(z.chance(100));
        assert_eq!(z.wahl::<u8>(&[]), None);
    }

    /// Festgehaltene Werte: ändert sich der Generator, ändern sich alle gespeicherten Abläufe.
    #[test]
    fn folge_ist_festgehalten() {
        let mut z = Zufall::aus_stand(0);
        assert_eq!(z.naechste(), 0xe220_a839_7b1d_cdaf);
        assert_eq!(z.naechste(), 0x6e78_9e6a_a1b9_65f4);
    }
}
