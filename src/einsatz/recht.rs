//! Rechtekatalog des Einsatzes (LLH-2282): welche Rechte es gibt, welche Rechte die mitgelieferten
//! Rollen tragen und wie eine Rechtemenge entscheidet. Reines Modul ohne Datenbank; die Gates in
//! `einsatz/kontext.rs` entscheiden über diese Mengen (Entwurf §5). Lesen ist kein Recht.
//!
//! Wire-Schlüssel: `module:<modul_key>:record`, `module:<modul_key>:write` und `incident:<recht>`.
//! `record` (erfassen) gibt es nur für `meldungen`, `chat`, `etb` und `dokumente` (Dokumenten-Eingang,
//! LLH-2292); `write` schließt `record` ein.

use std::collections::BTreeSet;

use super::modul::{ist_ausblendbar, MODUL_KEYS};
use super::EinsatzRolle;
use crate::wire_enum::wire_enum;

/// Stand des Katalogs; steigt, wenn ein Recht dazukommt (Grundlage der Nachpflege in Rollen).
pub const KATALOG_STAND: i64 = 2;

/// Module, in denen es neben `write` auch die Stufe `record` gibt. `dokumente` seit Stand 2
/// (LLH-2292): erfassen heißt dort, Dateien in den Dokumenten-Eingang zu legen.
const ERFASSBARE_MODULE: [&str; 4] = ["meldungen", "chat", "etb", "dokumente"];

wire_enum! {
    #[wire(ohne_serde)]
    /// Recht auf den Einsatz selbst (nicht auf ein einzelnes Modul).
    #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
    pub enum EinsatzRecht {
        Edit => "incident:edit",
        Modules => "incident:modules",
        Members => "incident:members",
        Devices => "incident:devices",
        Helpers => "incident:helpers",
        Sharing => "incident:sharing",
        Close => "incident:close",
        Retention => "incident:retention",
        ArchiveRead => "incident:archive_read",
        Privacy => "incident:privacy",
        Leadership => "incident:leadership",
        Command => "incident:command",
    }
}

/// Das Einzelrecht, das ein `EinsatzLeitungszugriff` fordert (Entwurf §5). Je Handler-Gruppe ein
/// Marker statt eines Gate-Typs je Recht; der Wächter `tests/einsatz_kontext_guard.rs` kennt die
/// Namen aus [`RECHT_MARKER`].
pub trait RechtMarker {
    const RECHT: EinsatzRecht;
}

macro_rules! recht_marker {
    ($($(#[$doc:meta])* $typ:ident => $recht:ident;)*) => {
        $(
            $(#[$doc])*
            pub struct $typ;
            impl RechtMarker for $typ {
                const RECHT: EinsatzRecht = EinsatzRecht::$recht;
            }
        )*
        /// (Markername, Recht) aller [`RechtMarker`], für den Gate-Wächter.
        pub const RECHT_MARKER: &[(&str, EinsatzRecht)] = &[$((stringify!($typ), EinsatzRecht::$recht)),*];
    };
}

recht_marker! {
    /// Mitglieder auswählen, setzen und entfernen (`incident:members`).
    ZugriffVerwalten => Members;
    /// Geräte koppeln, Codes ausstellen, verlängern und widerrufen (`incident:devices`).
    GeraeteKoppeln => Devices;
    /// Helfer einladen, bestätigen, ablehnen und entfernen (`incident:helpers`).
    HelferVerwalten => Helpers;
    /// Freigaben nach außen, etwa die Drohne (`incident:sharing`).
    FreigabenNachAussen => Sharing;
    /// Einsatz abschließen und die Abschlussprüfung (`incident:close`).
    EinsatzAbschliessen => Close;
    /// Personendaten-Abgleich und Protokolle (`incident:privacy`).
    Datenschutz => Privacy;
}

/// Ein einzelnes Recht. Modulschlüssel zeigen in [`MODUL_KEYS`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Recht {
    ModulErfassen(&'static str),
    ModulSchreiben(&'static str),
    Einsatz(EinsatzRecht),
}

/// Der Schlüssel aus [`MODUL_KEYS`] zu `modul`, wenn das Modul Rechte trägt (ausblendbar).
fn modul_schluessel(modul: &str) -> Option<&'static str> {
    MODUL_KEYS
        .iter()
        .copied()
        .find(|k| *k == modul && ist_ausblendbar(k))
}

/// Alle Module, für die es Modulrechte gibt, in Registry-Reihenfolge.
fn rechte_module() -> impl Iterator<Item = &'static str> {
    MODUL_KEYS.iter().copied().filter(|k| ist_ausblendbar(k))
}

impl Recht {
    /// Wire-Schlüssel des Rechts.
    pub fn key(&self) -> String {
        match self {
            Recht::ModulErfassen(m) => format!("module:{m}:record"),
            Recht::ModulSchreiben(m) => format!("module:{m}:write"),
            Recht::Einsatz(r) => r.as_str().to_string(),
        }
    }

    /// Liest einen Wire-Schlüssel; unbekannte Schlüssel und `record` außerhalb von
    /// `meldungen`/`chat`/`etb` ergeben `None`.
    pub fn parse(s: &str) -> Option<Recht> {
        if let Some(rest) = s.strip_prefix("module:") {
            let (modul, stufe) = rest.rsplit_once(':')?;
            let modul = modul_schluessel(modul)?;
            return match stufe {
                "write" => Some(Recht::ModulSchreiben(modul)),
                "record" if ERFASSBARE_MODULE.contains(&modul) => Some(Recht::ModulErfassen(modul)),
                _ => None,
            };
        }
        EinsatzRecht::parse(s).map(Recht::Einsatz)
    }
}

/// Menge von Rechten, über die ein Gate entscheidet.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Rechte(BTreeSet<Recht>);

impl Rechte {
    pub fn hat(&self, r: &Recht) -> bool {
        self.0.contains(r)
    }

    /// Ob das Modul geschrieben werden darf.
    pub fn darf_schreiben(&self, modul: &str) -> bool {
        modul_schluessel(modul).is_some_and(|m| self.hat(&Recht::ModulSchreiben(m)))
    }

    /// Ob im Modul erfasst werden darf; Schreiben schließt Erfassen ein.
    pub fn darf_erfassen(&self, modul: &str) -> bool {
        modul_schluessel(modul).is_some_and(|m| {
            self.hat(&Recht::ModulErfassen(m)) || self.hat(&Recht::ModulSchreiben(m))
        })
    }

    pub fn darf_irgendwo_schreiben(&self) -> bool {
        self.0.iter().any(|r| matches!(r, Recht::ModulSchreiben(_)))
    }

    pub fn darf_irgendwo_erfassen(&self) -> bool {
        self.0
            .iter()
            .any(|r| matches!(r, Recht::ModulErfassen(_) | Recht::ModulSchreiben(_)))
    }

    pub fn hat_einsatzrecht(&self, r: EinsatzRecht) -> bool {
        self.hat(&Recht::Einsatz(r))
    }

    /// Wire-Schlüssel aller Rechte, sortiert nach der Ordnung von [`Recht`].
    pub fn keys(&self) -> Vec<String> {
        self.0.iter().map(Recht::key).collect()
    }

    /// Baut die Menge aus Wire-Schlüsseln. Fehler: die unbekannten oder ungültigen Schlüssel
    /// in der Reihenfolge der Eingabe.
    pub fn aus_keys(keys: &[String]) -> Result<Rechte, Vec<String>> {
        let mut menge = BTreeSet::new();
        let mut fehler = Vec::new();
        for key in keys {
            match Recht::parse(key) {
                Some(r) => {
                    menge.insert(r);
                }
                None => fehler.push(key.clone()),
            }
        }
        if fehler.is_empty() {
            Ok(Rechte(menge))
        } else {
            Err(fehler)
        }
    }

    /// Ergänzt zu jedem `write` das zugehörige `record` (wo es `record` gibt).
    pub fn vervollstaendigt(mut self) -> Rechte {
        let ergaenzt: Vec<Recht> = self
            .0
            .iter()
            .filter_map(|r| match r {
                Recht::ModulSchreiben(m) if ERFASSBARE_MODULE.contains(m) => {
                    Some(Recht::ModulErfassen(m))
                }
                _ => None,
            })
            .collect();
        self.0.extend(ergaenzt);
        self
    }

    /// Die Menge ohne das Einsatzrecht `r` (gekoppelte Geräte tragen keine Führung).
    pub fn ohne_einsatzrecht(mut self, r: EinsatzRecht) -> Rechte {
        self.0.remove(&Recht::Einsatz(r));
        self
    }

    /// Ob jedes Recht dieser Menge auch in `andere` steht (Grenze beim Zuweisen, LLH-2282).
    pub fn ist_teilmenge_von(&self, andere: &Rechte) -> bool {
        self.0.is_subset(&andere.0)
    }
}

/// Rechte der mitgelieferten Rolle (Spec §2).
pub fn mitgeliefert(rolle: EinsatzRolle) -> Rechte {
    let schreiben = || {
        rechte_module()
            .map(Recht::ModulSchreiben)
            .chain(ERFASSBARE_MODULE.iter().copied().map(Recht::ModulErfassen))
    };
    let menge: BTreeSet<Recht> = match rolle {
        EinsatzRolle::Einsatzleitung => schreiben()
            .chain(EinsatzRecht::ALLE.iter().copied().map(Recht::Einsatz))
            .collect(),
        EinsatzRolle::Fuehrungspersonal => schreiben()
            .chain([
                Recht::Einsatz(EinsatzRecht::Edit),
                Recht::Einsatz(EinsatzRecht::Leadership),
            ])
            .collect(),
        EinsatzRolle::Mitarbeit => ERFASSBARE_MODULE
            .iter()
            .copied()
            .map(Recht::ModulErfassen)
            .collect(),
        EinsatzRolle::Beobachter => BTreeSet::new(),
    };
    Rechte(menge)
}

/// Höchste mitgelieferte Rolle, deren Rechte vollständig in `rechte` stecken, sonst
/// `Beobachter`. Sie bleibt als Grundstufe für die Spalte `einsatz_rolle` erhalten.
pub fn grundstufe(rechte: &Rechte) -> EinsatzRolle {
    [
        EinsatzRolle::Einsatzleitung,
        EinsatzRolle::Fuehrungspersonal,
        EinsatzRolle::Mitarbeit,
    ]
    .into_iter()
    .find(|r| mitgeliefert(*r).ist_teilmenge_von(rechte))
    .unwrap_or(EinsatzRolle::Beobachter)
}

/// Ein Recht im Katalog, so wie die Oberfläche es zeigt. Beschriftungen bleiben im Frontend.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KatalogRecht {
    pub key: String,
    /// Modulschlüssel bei Modulrechten.
    pub modul: Option<&'static str>,
    /// `record` oder `write` bei Modulrechten.
    pub stufe: Option<&'static str>,
}

/// Eine Gruppe des Katalogs: `module`, `incident_admin`, `closing_privacy`, `leadership`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RechteGruppe {
    pub key: &'static str,
    pub rechte: Vec<KatalogRecht>,
}

fn einsatz_eintrag(r: EinsatzRecht) -> KatalogRecht {
    KatalogRecht {
        key: r.as_str().to_string(),
        modul: None,
        stufe: None,
    }
}

/// Der Katalog in der Reihenfolge der Oberfläche (Spec §1).
pub fn katalog() -> Vec<RechteGruppe> {
    use EinsatzRecht::*;
    let mut module = Vec::new();
    for m in rechte_module() {
        if ERFASSBARE_MODULE.contains(&m) {
            module.push(KatalogRecht {
                key: Recht::ModulErfassen(m).key(),
                modul: Some(m),
                stufe: Some("record"),
            });
        }
        module.push(KatalogRecht {
            key: Recht::ModulSchreiben(m).key(),
            modul: Some(m),
            stufe: Some("write"),
        });
    }
    let gruppe = |key, rechte: &[EinsatzRecht]| RechteGruppe {
        key,
        rechte: rechte.iter().copied().map(einsatz_eintrag).collect(),
    };
    vec![
        RechteGruppe {
            key: "module",
            rechte: module,
        },
        gruppe(
            "incident_admin",
            &[Edit, Modules, Members, Devices, Helpers, Sharing],
        ),
        gruppe("closing_privacy", &[Close, Retention, ArchiveRead, Privacy]),
        gruppe("leadership", &[Leadership, Command]),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(strs: &[&str]) -> Vec<String> {
        strs.iter().map(|s| s.to_string()).collect()
    }

    fn zaehle(r: &Rechte) -> (usize, usize, usize) {
        let k = r.keys();
        (
            k.iter().filter(|s| s.ends_with(":write")).count(),
            k.iter().filter(|s| s.ends_with(":record")).count(),
            k.iter().filter(|s| s.starts_with("incident:")).count(),
        )
    }

    #[test]
    fn mitgelieferte_rollen_entsprechen_der_tabelle() {
        // Einsatzleitung: alles.
        let el = mitgeliefert(EinsatzRolle::Einsatzleitung);
        assert_eq!(zaehle(&el), (32, 4, 12));

        // Führungspersonal: alle Modul-write (+ record), Bearbeiten, Führung.
        let fp = mitgeliefert(EinsatzRolle::Fuehrungspersonal);
        assert_eq!(zaehle(&fp), (32, 4, 2));
        assert!(fp.hat_einsatzrecht(EinsatzRecht::Edit));
        assert!(fp.hat_einsatzrecht(EinsatzRecht::Leadership));
        assert!(!fp.hat_einsatzrecht(EinsatzRecht::Members));

        // Mitarbeit: nur erfassen in Meldungen, Chat, ETB und Dokumente (Eingang, LLH-2292).
        let ma = mitgeliefert(EinsatzRolle::Mitarbeit);
        assert_eq!(ma.keys(), {
            let mut k = keys(&[
                "module:meldungen:record",
                "module:chat:record",
                "module:etb:record",
                "module:dokumente:record",
            ]);
            k.sort_by_key(|s| Recht::parse(s));
            k
        });

        assert!(mitgeliefert(EinsatzRolle::Beobachter).keys().is_empty());
    }

    #[test]
    fn schreiben_schliesst_erfassen_ein() {
        let r = Rechte::aus_keys(&keys(&["module:lagekarte:write", "module:etb:record"])).unwrap();
        assert!(r.darf_schreiben("lagekarte"));
        assert!(r.darf_erfassen("lagekarte"));
        assert!(r.darf_erfassen("etb"));
        assert!(!r.darf_schreiben("etb"));
        assert!(!r.darf_erfassen("chat"));
        assert!(r.darf_irgendwo_schreiben());
        assert!(r.darf_irgendwo_erfassen());
        let nur_erfassen = Rechte::aus_keys(&keys(&["module:chat:record"])).unwrap();
        assert!(!nur_erfassen.darf_irgendwo_schreiben());
        assert!(nur_erfassen.darf_irgendwo_erfassen());
    }

    #[test]
    fn vervollstaendigt_ergaenzt_record_zu_write() {
        let r = Rechte::aus_keys(&keys(&["module:chat:write", "module:lagekarte:write"]))
            .unwrap()
            .vervollstaendigt();
        assert!(r.hat(&Recht::parse("module:chat:record").unwrap()));
        assert!(Recht::parse("module:lagekarte:record").is_none());
        assert_eq!(r.keys().len(), 3);
    }

    #[test]
    fn record_gibt_es_nur_bei_meldungen_chat_etb() {
        assert_eq!(Recht::parse("module:lagekarte:record"), None);
        assert_eq!(
            Recht::parse("module:etb:record"),
            Some(Recht::ModulErfassen("etb"))
        );
        // Nicht ausblendbare Module tragen keine Rechte.
        assert_eq!(Recht::parse("module:einsatzdaten:write"), None);
        assert_eq!(Recht::parse("module:etb:read"), None);
    }

    #[test]
    fn unbekannter_schluessel_wird_abgelehnt() {
        let fehler =
            Rechte::aus_keys(&keys(&["module:gibtsnicht:write", "incident:edit"])).unwrap_err();
        assert_eq!(fehler, vec!["module:gibtsnicht:write".to_string()]);
        let fehler =
            Rechte::aus_keys(&keys(&["incident:nix", "module:lagekarte:record"])).unwrap_err();
        assert_eq!(fehler, keys(&["incident:nix", "module:lagekarte:record"]));
    }

    #[test]
    fn schluessel_hin_und_zurueck() {
        for r in mitgeliefert(EinsatzRolle::Einsatzleitung).keys() {
            assert_eq!(Recht::parse(&r).map(|x| x.key()), Some(r));
        }
    }

    #[test]
    fn grundstufe_ist_die_hoechste_enthaltene_rolle() {
        for rolle in [
            EinsatzRolle::Einsatzleitung,
            EinsatzRolle::Fuehrungspersonal,
            EinsatzRolle::Mitarbeit,
            EinsatzRolle::Beobachter,
        ] {
            assert_eq!(grundstufe(&mitgeliefert(rolle)), rolle);
        }
        let mut fp = mitgeliefert(EinsatzRolle::Fuehrungspersonal).keys();
        fp.push("incident:members".into());
        assert_eq!(
            grundstufe(&Rechte::aus_keys(&fp).unwrap()),
            EinsatzRolle::Fuehrungspersonal
        );
        let nur_etb = Rechte::aus_keys(&keys(&["module:etb:write"])).unwrap();
        assert_eq!(grundstufe(&nur_etb), EinsatzRolle::Beobachter);
        let mut ma = mitgeliefert(EinsatzRolle::Mitarbeit).keys();
        ma.push("module:lagekarte:write".into());
        assert_eq!(
            grundstufe(&Rechte::aus_keys(&ma).unwrap()),
            EinsatzRolle::Mitarbeit
        );
    }

    #[test]
    fn katalog_enthaelt_jedes_recht_genau_einmal() {
        let gruppen = katalog();
        assert_eq!(
            gruppen.iter().map(|g| g.key).collect::<Vec<_>>(),
            ["module", "incident_admin", "closing_privacy", "leadership"]
        );
        let mut alle: Vec<String> = gruppen
            .iter()
            .flat_map(|g| g.rechte.iter().map(|r| r.key.clone()))
            .collect();
        let anzahl = alle.len();
        alle.sort();
        alle.dedup();
        assert_eq!(alle.len(), anzahl, "kein Recht doppelt");
        let mut erwartet = mitgeliefert(EinsatzRolle::Einsatzleitung).keys();
        erwartet.sort();
        assert_eq!(alle, erwartet);
        // Modulrechte tragen Modul und Stufe, Einsatzrechte nicht.
        for g in &gruppen {
            for r in &g.rechte {
                assert_eq!(r.modul.is_some(), g.key == "module");
                assert_eq!(r.stufe.is_some(), g.key == "module");
            }
        }
    }
}
