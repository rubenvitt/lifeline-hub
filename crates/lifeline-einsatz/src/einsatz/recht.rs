//! Rechtekatalog des Einsatzes (LLH-2282): welche Rechte es gibt, welche Rechte die mitgelieferten
//! Rollen tragen und wie eine Rechtemenge entscheidet. Reines Modul ohne Datenbank; die Gates in
//! `einsatz/kontext.rs` entscheiden über diese Mengen (Entwurf §5). Seit LLH-2526 ist auch Lesen
//! je Modul ein Recht (Entwurf `docs/superpowers/specs/2026-12-08-ssymsi7f-lesen-je-modul-design.md`).
//!
//! Wire-Schlüssel: `module:<modul_key>:read`, `module:<modul_key>:record`,
//! `module:<modul_key>:write` und `incident:<recht>`. `record` (erfassen) gibt es nur für
//! `meldungen`, `chat`, `etb` und `dokumente` (Dokumenten-Eingang, LLH-2292); `write` schließt
//! `record` ein, beide schließen `read` ein.

use std::collections::BTreeSet;

use super::modul::{ist_ausblendbar, MODUL_KEYS};
use super::EinsatzRolle;
use crate::wire_enum::wire_enum;

/// Stand des Katalogs; steigt, wenn ein Recht dazukommt (Grundlage der Nachpflege in Rollen).
/// Stand 2: `module:<m>:read` (LLH-2526). Stand 3: `module:dokumente:record` (LLH-2292).
/// Stand 4: `incident:exercise` „Übung leiten“ (LLH-2715).
/// Wer ihn hebt, trägt die neuen Rechte in [`NEUE_RECHTE`] ein (LLH-2528).
pub const KATALOG_STAND: i64 = 4;

/// Rechte, die nach Stand 1 in den Katalog kamen (LLH-2528): `(Stand, Schlüsselmuster)`. Ein `*`
/// im Muster steht für genau ein Segment zwischen `:` (etwa `module:*:read` für jedes Modul).
/// Alles, was hier nicht steht, gibt es seit Stand 1. Daraus liefert eine eigene Rolle ihre
/// neuen Rechte (`new_permissions`), und die Seite markiert sie. Der Wächter
/// `tests::katalog_waechst_nur_mit_stand` hält die Schlüssel von Stand 1 fest: ein neuer
/// Schlüssel ohne Eintrag hier bricht ihn.
pub const NEUE_RECHTE: &[(i64, &str)] = &[
    (2, "module:*:read"),
    (3, "module:dokumente:record"),
    (4, "incident:exercise"),
];

/// Module, in denen es neben `write` auch die Stufe `record` gibt. `dokumente` seit Stand 3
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
        /// Übung leiten (LLH-2715, ADR-0205): Übung vorbereiten, starten, anhalten, springen,
        /// beenden. Nur in Einsätzen der Art Übung wirksam (`uebung::check_uebungseinsatz`).
        Exercise => "incident:exercise",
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
    /// Übung vorbereiten, starten, anhalten, springen, beenden (`incident:exercise`, LLH-2715).
    UebungLeiten => Exercise;
}

/// Ein einzelnes Recht. Modulschlüssel zeigen in [`MODUL_KEYS`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Recht {
    ModulLesen(&'static str),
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
            Recht::ModulLesen(m) => format!("module:{m}:read"),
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
                "read" => Some(Recht::ModulLesen(modul)),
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

    /// Ob das Modul gelesen werden darf (LLH-2526). Nicht ausblendbare Module (Einsatzdaten,
    /// Einstellungen) tragen keine Rechte und sind immer lesbar.
    pub fn darf_lesen(&self, modul: &str) -> bool {
        match modul_schluessel(modul) {
            Some(m) => {
                self.hat(&Recht::ModulLesen(m))
                    || self.hat(&Recht::ModulErfassen(m))
                    || self.hat(&Recht::ModulSchreiben(m))
            }
            None => true,
        }
    }

    /// Ob die Menge jedes Modul lesen darf, also mindestens so viel liest wie „Beobachter“
    /// (LLH-2526). Eine Mitgliedschaft, die das nicht tut, fehlt an einem Gegenüber, das Lesen
    /// je Modul nicht kennt (LLH-2527).
    pub fn liest_alle_module(&self) -> bool {
        rechte_module().all(|m| self.darf_lesen(m))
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

    /// Ergänzt zu jedem `write` das zugehörige `record` (wo es `record` gibt) und zu jedem
    /// `write` und `record` das `read` desselben Moduls (LLH-2526).
    pub fn vervollstaendigt(mut self) -> Rechte {
        let ergaenzt: Vec<Recht> = self
            .0
            .iter()
            .flat_map(|r| match r {
                Recht::ModulSchreiben(m) if ERFASSBARE_MODULE.contains(m) => {
                    vec![Recht::ModulErfassen(m), Recht::ModulLesen(m)]
                }
                Recht::ModulSchreiben(m) | Recht::ModulErfassen(m) => vec![Recht::ModulLesen(m)],
                _ => Vec::new(),
            })
            .collect();
        self.0.extend(ergaenzt);
        self
    }

    /// Nur Schreiben (samt Erfassen und Lesen) im Modul `modul`, sonst nichts: die gespielte
    /// Leitstelle des Trainingsmodus (LLH-2721). Ein Modul ohne Rechte ergibt die leere Menge.
    pub fn nur_modul_schreiben(modul: &str) -> Rechte {
        let mut menge = BTreeSet::new();
        if let Some(m) = modul_schluessel(modul) {
            menge.insert(Recht::ModulSchreiben(m));
        }
        Rechte(menge).vervollstaendigt()
    }

    /// Die Menge mit Erfassen (samt Lesen) im Modul `modul` dazu: die gespielte Leitstelle meldet
    /// ihre Antworten auf Rückfragen (LLH-2722). Ein Modul ohne Erfassen bleibt außen vor.
    pub fn mit_modul_erfassen(mut self, modul: &str) -> Rechte {
        if let Some(m) = modul_schluessel(modul).filter(|m| ERFASSBARE_MODULE.contains(m)) {
            self.0.insert(Recht::ModulErfassen(m));
        }
        self.vervollstaendigt()
    }

    /// Die Menge ohne das Einsatzrecht `r` (gekoppelte Geräte tragen keine Führung).
    pub fn ohne_einsatzrecht(mut self, r: EinsatzRecht) -> Rechte {
        self.0.remove(&Recht::Einsatz(r));
        self
    }

    /// Die Menge mit `read` für jedes Modul (LLH-2526): so lasen alle Rollen vor Katalogstand 2,
    /// und so liest eine Mitgliedschaft, die ein Führer ohne Lesen je Modul schickt.
    pub fn mit_lesen_aller_module(mut self) -> Rechte {
        self.0.extend(rechte_module().map(Recht::ModulLesen));
        self
    }

    /// Ob jedes Recht dieser Menge auch in `andere` steht (Grenze beim Zuweisen, LLH-2282).
    pub fn ist_teilmenge_von(&self, andere: &Rechte) -> bool {
        self.0.is_subset(&andere.0)
    }
}

/// Rechte der mitgelieferten Rolle (Spec §2). Jede liest alle Module (LLH-2526).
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
    Rechte(menge).mit_lesen_aller_module()
}

/// Höchste mitgelieferte Rolle, deren Rechte vollständig in `rechte` stecken, sonst
/// `Beobachter`. Sie bleibt als Grundstufe für die Spalte `einsatz_rolle` erhalten. Liest die
/// Menge nicht alle Module, ist sie selbst unter `Beobachter` ([`Rechte::liest_alle_module`]); die
/// Spalte trägt dann trotzdem `beobachter`, und die Kopplung liefert die Zeile einem Gegenüber
/// ohne Lesen je Modul nicht (LLH-2527).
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
    /// `read`, `record` oder `write` bei Modulrechten.
    pub stufe: Option<&'static str>,
    /// Katalogstand, seit dem es das Recht gibt ([`NEUE_RECHTE`]).
    pub seit: i64,
}

/// Ob der Schlüssel `key` auf das Muster `muster` passt (`*` = genau ein Segment).
fn passt(muster: &str, key: &str) -> bool {
    let (mut m, mut k) = (muster.split(':'), key.split(':'));
    loop {
        match (m.next(), k.next()) {
            (None, None) => return true,
            (Some(a), Some(b)) if a == "*" || a == b => {}
            _ => return false,
        }
    }
}

/// Stand, seit dem es das Recht `key` gibt, nach der Tabelle `neue` (Muster wie [`NEUE_RECHTE`]).
fn seit_nach(neue: &[(i64, &str)], key: &str) -> i64 {
    neue.iter()
        .filter(|(_, m)| passt(m, key))
        .map(|(s, _)| *s)
        .max()
        .unwrap_or(1)
}

/// Katalogstand, seit dem es das Recht `key` gibt (LLH-2528).
pub fn seit(key: &str) -> i64 {
    seit_nach(NEUE_RECHTE, key)
}

/// Die Rechte des Katalogs, die nach dem Stand `stand` dazukamen, in Katalogfolge (LLH-2528).
/// Eine eigene Rolle zeigt sie als neu, bis sie gespeichert oder bestätigt ist.
pub fn neu_seit(stand: i64) -> Vec<String> {
    katalog()
        .into_iter()
        .flat_map(|g| g.rechte)
        .filter(|r| r.seit > stand)
        .map(|r| r.key)
        .collect()
}

/// Eine Gruppe des Katalogs: `module`, `incident_admin`, `closing_privacy`, `leadership`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RechteGruppe {
    pub key: &'static str,
    pub rechte: Vec<KatalogRecht>,
}

fn einsatz_eintrag(r: EinsatzRecht) -> KatalogRecht {
    KatalogRecht {
        seit: seit(r.as_str()),
        key: r.as_str().to_string(),
        modul: None,
        stufe: None,
    }
}

fn modul_eintrag(r: Recht, modul: &'static str, stufe: &'static str) -> KatalogRecht {
    let key = r.key();
    KatalogRecht {
        seit: seit(&key),
        key,
        modul: Some(modul),
        stufe: Some(stufe),
    }
}

/// Der Katalog in der Reihenfolge der Oberfläche (Spec §1).
pub fn katalog() -> Vec<RechteGruppe> {
    use EinsatzRecht::*;
    let mut module = Vec::new();
    for m in rechte_module() {
        module.push(modul_eintrag(Recht::ModulLesen(m), m, "read"));
        if ERFASSBARE_MODULE.contains(&m) {
            module.push(modul_eintrag(Recht::ModulErfassen(m), m, "record"));
        }
        module.push(modul_eintrag(Recht::ModulSchreiben(m), m, "write"));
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
        gruppe("exercise", &[Exercise]),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(strs: &[&str]) -> Vec<String> {
        strs.iter().map(|s| s.to_string()).collect()
    }

    fn zaehle(r: &Rechte) -> (usize, usize, usize, usize) {
        let k = r.keys();
        (
            k.iter().filter(|s| s.ends_with(":read")).count(),
            k.iter().filter(|s| s.ends_with(":write")).count(),
            k.iter().filter(|s| s.ends_with(":record")).count(),
            k.iter().filter(|s| s.starts_with("incident:")).count(),
        )
    }

    #[test]
    fn mitgelieferte_rollen_entsprechen_der_tabelle() {
        // Einsatzleitung: alles.
        let el = mitgeliefert(EinsatzRolle::Einsatzleitung);
        assert_eq!(zaehle(&el), (32, 32, 4, 13));

        // Führungspersonal: alle Modul-write (+ record), Bearbeiten, Führung.
        let fp = mitgeliefert(EinsatzRolle::Fuehrungspersonal);
        assert_eq!(zaehle(&fp), (32, 32, 4, 2));
        assert!(fp.hat_einsatzrecht(EinsatzRecht::Edit));
        assert!(fp.hat_einsatzrecht(EinsatzRecht::Leadership));
        assert!(!fp.hat_einsatzrecht(EinsatzRecht::Members));

        // Mitarbeit: liest alles, erfasst in Meldungen, Chat, ETB und Dokumente (Eingang, LLH-2292).
        let ma = mitgeliefert(EinsatzRolle::Mitarbeit);
        assert_eq!(zaehle(&ma), (32, 0, 4, 0));
        for m in ["meldungen", "chat", "etb", "dokumente"] {
            assert!(ma.darf_erfassen(m) && !ma.darf_schreiben(m));
        }

        // Beobachter: liest alles, sonst nichts (LLH-2526).
        let be = mitgeliefert(EinsatzRolle::Beobachter);
        assert_eq!(zaehle(&be), (32, 0, 0, 0));
        assert!(be.liest_alle_module());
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
    fn vervollstaendigt_ergaenzt_record_und_read() {
        let r = Rechte::aus_keys(&keys(&["module:chat:write", "module:lagekarte:write"]))
            .unwrap()
            .vervollstaendigt();
        assert!(r.hat(&Recht::parse("module:chat:record").unwrap()));
        assert!(r.hat(&Recht::parse("module:chat:read").unwrap()));
        assert!(r.hat(&Recht::parse("module:lagekarte:read").unwrap()));
        assert!(Recht::parse("module:lagekarte:record").is_none());
        assert_eq!(r.keys().len(), 5);
        let r = Rechte::aus_keys(&keys(&["module:etb:record"]))
            .unwrap()
            .vervollstaendigt();
        assert_eq!(r.keys(), keys(&["module:etb:read", "module:etb:record"]));
    }

    #[test]
    fn lesen_je_modul() {
        let r = Rechte::aus_keys(&keys(&["module:lagekarte:read", "module:etb:record"])).unwrap();
        assert!(r.darf_lesen("lagekarte"));
        assert!(r.darf_lesen("etb"), "Erfassen schließt Lesen ein");
        assert!(!r.darf_lesen("personal"));
        // Nicht ausblendbare Module sind immer lesbar.
        assert!(r.darf_lesen("einsatzdaten"));
        assert!(!r.liest_alle_module());
        assert!(Rechte::default()
            .mit_lesen_aller_module()
            .liest_alle_module());
        assert!(!Rechte::default().liest_alle_module());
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
        assert_eq!(
            Recht::parse("module:etb:read"),
            Some(Recht::ModulLesen("etb"))
        );
        assert_eq!(Recht::parse("module:einsatzdaten:read"), None);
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

    /// Module mit Rechten auf Stand 1 (LLH-2528). Nur ergänzen zusammen mit einem Eintrag in
    /// [`NEUE_RECHTE`] und einem höheren [`KATALOG_STAND`], nie stillschweigend.
    const MODULE_STAND_1: [&str; 32] = [
        "ueberblick",
        "etb",
        "einsatzabschnitte",
        "auftraege",
        "lagebesprechung",
        "dokumente",
        "kraefteuebersicht",
        "einheiten",
        "personal",
        "fahrzeuge",
        "material",
        "verpflegung",
        "bereitstellungsraeume",
        "nachforderungen",
        "abloesung",
        "personen",
        "unfallhilfsstellen",
        "evakuierung",
        "betreuung",
        "tiere",
        "schaeden",
        "lage-dashboard",
        "lagekarte",
        "lageberichte",
        "gefahrenzonen",
        "wetter-pegel",
        "lagemeldungen",
        "chat",
        "erinnerungen",
        "meldungen",
        "fernmeldewesen",
        "infotelefon",
    ];

    /// Module mit `record` auf Stand 1; `dokumente` kam mit Stand 3 (LLH-2292).
    const ERFASSBAR_STAND_1: [&str; 3] = ["meldungen", "chat", "etb"];

    /// Einsatzrechte auf Stand 1 (LLH-2528).
    const EINSATZRECHTE_STAND_1: [&str; 12] = [
        "incident:edit",
        "incident:modules",
        "incident:members",
        "incident:devices",
        "incident:helpers",
        "incident:sharing",
        "incident:close",
        "incident:retention",
        "incident:archive_read",
        "incident:privacy",
        "incident:leadership",
        "incident:command",
    ];

    /// Wächter (LLH-2528): Jedes Recht des Katalogs ist entweder ein Schlüssel von Stand 1 oder
    /// steht mit seinem Stand in [`NEUE_RECHTE`]. Ein neues Modul oder Recht ohne Eintrag wäre in
    /// eigenen Rollen nie als neu markiert.
    #[test]
    fn katalog_waechst_nur_mit_stand() {
        let mut stand_1: Vec<String> = MODULE_STAND_1
            .iter()
            .flat_map(|m| {
                let mut k = vec![format!("module:{m}:write")];
                if ERFASSBAR_STAND_1.contains(m) {
                    k.push(format!("module:{m}:record"));
                }
                k
            })
            .chain(EINSATZRECHTE_STAND_1.iter().map(|k| k.to_string()))
            .collect();
        stand_1.sort();
        let mut im_katalog: Vec<String> = katalog()
            .into_iter()
            .flat_map(|g| g.rechte)
            .filter(|r| r.seit == 1)
            .map(|r| r.key)
            .collect();
        im_katalog.sort();
        assert_eq!(
            im_katalog, stand_1,
            "Neues Recht ohne Eintrag in NEUE_RECHTE (LLH-2528): KATALOG_STAND heben und das \
             Recht mit dem neuen Stand eintragen, damit eigene Rollen es als neu zeigen."
        );
        for (stand, muster) in NEUE_RECHTE {
            assert!(
                (2..=KATALOG_STAND).contains(stand),
                "{muster}: Stand {stand} liegt nicht in 2..={KATALOG_STAND}"
            );
            assert!(
                katalog()
                    .iter()
                    .flat_map(|g| &g.rechte)
                    .any(|r| passt(muster, &r.key)),
                "{muster}: trifft kein Recht des Katalogs"
            );
        }
        for stand in 2..=KATALOG_STAND {
            assert!(
                NEUE_RECHTE.iter().any(|(s, _)| *s == stand),
                "Stand {stand} ohne neues Recht in NEUE_RECHTE"
            );
        }
    }

    #[test]
    fn muster_trifft_genau_ein_segment() {
        assert!(passt("module:*:read", "module:etb:read"));
        assert!(!passt("module:*:read", "module:etb:write"));
        assert!(!passt("module:*", "module:etb:read"));
        assert!(passt("incident:edit", "incident:edit"));
        assert!(!passt("incident:edit", "incident:edit:x"));
    }

    #[test]
    fn seit_nimmt_den_hoechsten_passenden_stand() {
        let neue = [(2, "module:*:read"), (3, "module:pegel:*")];
        assert_eq!(seit_nach(&neue, "module:etb:write"), 1);
        assert_eq!(seit_nach(&neue, "module:etb:read"), 2);
        assert_eq!(seit_nach(&neue, "module:pegel:read"), 3);
        assert_eq!(seit_nach(&neue, "module:pegel:write"), 3);
        assert_eq!(seit_nach(&neue, "incident:edit"), 1);
    }

    #[test]
    fn neu_seit_aktuellem_stand_ist_leer() {
        assert!(neu_seit(KATALOG_STAND).is_empty());
        // Ein Stand vor jedem Katalog kennt nichts: alles ist neu, in Katalogfolge.
        let alles: Vec<String> = katalog()
            .into_iter()
            .flat_map(|g| g.rechte)
            .map(|r| r.key)
            .collect();
        assert_eq!(neu_seit(0), alles);
    }

    #[test]
    fn stand_2_bringt_lesen_in_jedem_modul() {
        // LLH-2526: Eine Rolle auf Stand 1 sieht genau die Lese-Rechte als neu.
        let lesen: Vec<String> = rechte_module()
            .into_iter()
            .map(|m| Recht::ModulLesen(m).key())
            .collect();
        // Ab Stand 3 kommt das Erfassen in den Dokumenten dazu (LLH-2292), ab Stand 4 „Übung
        // leiten“ (LLH-2715), in Katalogfolge.
        let mut seit_1: Vec<String> = neu_seit(1);
        seit_1.retain(|k| k != "module:dokumente:record" && k != "incident:exercise");
        assert_eq!(seit_1, lesen);
        assert!(neu_seit(1).contains(&"module:dokumente:record".to_string()));
    }

    #[test]
    fn stand_3_bringt_erfassen_in_den_dokumenten() {
        // LLH-2292: Dateien in den Dokumenten-Eingang legen.
        assert_eq!(
            neu_seit(2),
            ["module:dokumente:record", "incident:exercise"]
        );
    }

    #[test]
    fn stand_4_bringt_uebung_leiten() {
        // LLH-2715: Eine Rolle auf Stand 3 sieht nur „Übung leiten“ als neu.
        assert_eq!(neu_seit(3), ["incident:exercise"]);
        let uebung = Recht::Einsatz(EinsatzRecht::Exercise);
        assert!(mitgeliefert(EinsatzRolle::Einsatzleitung).hat(&uebung));
        for rolle in [
            EinsatzRolle::Fuehrungspersonal,
            EinsatzRolle::Mitarbeit,
            EinsatzRolle::Beobachter,
        ] {
            assert!(!mitgeliefert(rolle).hat(&uebung), "{rolle:?}");
        }
    }

    #[test]
    fn katalog_enthaelt_jedes_recht_genau_einmal() {
        let gruppen = katalog();
        assert_eq!(
            gruppen.iter().map(|g| g.key).collect::<Vec<_>>(),
            [
                "module",
                "incident_admin",
                "closing_privacy",
                "leadership",
                "exercise"
            ]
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
