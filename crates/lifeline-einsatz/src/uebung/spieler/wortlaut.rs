//! Wortlaut gespielter Stellen per Sprachmodell (LLH-2723, Trainingsmodus 9/11, ADR-0207,
//! Entwurf `/mnt/project-files/LLH-2723/entwurf.md`).
//!
//! Das Ablaufmodell entscheidet, was passiert, und schreibt seinen Textbaustein wie bisher. Trägt
//! eine Handlung zusätzlich einen [`Wortlaut`], darf der Rahmen (`spieler::takt`) dieses eine Feld
//! kurz vor dem Senden durch eine Formulierung des Sprachmodells ersetzen ([`anwenden`]):
//!
//! - **Was ins Modell geht:** die feste [`anweisung`], die Stellenart und die [`Wortlaut::vorlage`]:
//!   der Baustein ohne den Anfang („UHS 1: “), jeder geschützte Wert (Namen, Freitext der Übenden,
//!   Stellennamen) als Platzhalter `{A}`, `{B}` … Nie der Wortlaut einer Rückfrage, nie Namen.
//! - **Prüfung** ([`Wortlaut::pruefen`]): gleiche Platzhalter gleich oft, gleiche Zahlen und
//!   Sichtungskategorien in gleicher Reihenfolge, eine Zeile, höchstens [`ZEICHEN_MAX`]. Sonst
//!   bleibt der Baustein. Den Anfang setzt immer der Rahmen.
//! - **Die Übung wartet nie:** je Ruf ein Zeitdeckel, je Takt ein Budget ([`Wahl`]); nach dem
//!   ersten Fehlschlag ruft dieser Takt nicht mehr, der Aufrufer pausiert die Org
//!   ([`Wortlautlauf::gescheitert`]).
//!
//! Das Modell sieht den formulierten Text nie: Seine Antwort bekommt die unveränderte Handlung.
//! Nichts aus Vorlage oder Antwort steht in einem Log.

use std::time::Duration;

use futures::future::BoxFuture;
use serde::{Deserialize, Serialize};

use super::modell::Handlung;
use crate::uebung::drehbuch::Rollenart;

/// Höchstlänge des formulierten Teils (ohne Anfang) in Zeichen.
pub const ZEICHEN_MAX: usize = 300;

/// Längste Vorlage, die ins Modell geht; längere behalten den Baustein.
const VORLAGE_MAX: usize = 1_500;

/// Zeitdeckel je Ruf und Budget je Takt und Übung im Betrieb.
pub const JE_RUF: Duration = Duration::from_secs(4);
pub const JE_TAKT: Duration = Duration::from_secs(8);

/// Feld, das der Wortlaut einer Handlung ersetzt. Heißt nicht `Feld`: der Wächter
/// `enum_wire_kontrakt` ordnet Typen nach Namen zu und hielte sonst das Struct
/// `adapter::art::Feld` für ein Enum.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WortlautFeld {
    /// `inhalt` einer Meldung.
    Inhalt,
    /// `grund` einer Ablehnung (Nachforderung, höchstens 200 Zeichen).
    Grund,
}

impl WortlautFeld {
    fn schluessel(self) -> &'static str {
        match self {
            WortlautFeld::Inhalt => "inhalt",
            WortlautFeld::Grund => "grund",
        }
    }
}

/// Was der Rahmen an einer Handlung neu formulieren lassen darf: Anfang (setzt immer der Rahmen),
/// Kern (der Baustein danach) und die Werte im Kern, die nie ins Modell gehen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Wortlaut {
    pub feld: WortlautFeld,
    pub anfang: String,
    pub kern: String,
    pub geschuetzt: Vec<String>,
    /// Höchstlänge des ganzen Felds in Zeichen.
    pub max: usize,
}

/// Ein Text mit dem Wortlaut, den das Sprachmodell an seiner Stelle formulieren darf.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Formuliert {
    pub text: String,
    pub wortlaut: Option<Wortlaut>,
}

impl From<String> for Formuliert {
    /// Ein Text ohne Wortlaut: bleibt immer, wie er ist.
    fn from(text: String) -> Self {
        Self {
            text,
            wortlaut: None,
        }
    }
}

impl Formuliert {
    /// Das Feld des Wortlauts (Vorgabe `inhalt`) und seine Höchstlänge.
    pub fn im_feld(mut self, feld: WortlautFeld, max: usize) -> Self {
        if let Some(w) = &mut self.wortlaut {
            w.feld = feld;
            w.max = max;
        }
        self
    }

    /// Weitere Werte im Kern, die nie ins Modell gehen (etwa die Art einer Nachforderung in einem
    /// Fakt).
    pub fn schuetze<'a>(mut self, werte: impl IntoIterator<Item = &'a String>) -> Self {
        if let Some(w) = &mut self.wortlaut {
            for v in werte {
                if !w.geschuetzt.contains(v) {
                    w.geschuetzt.push(v.clone());
                }
            }
        }
        self
    }
}

impl Wortlaut {
    /// Ein Wortlaut, dessen Feld genau `anfang` + `kern` ist; leerer Kern: keiner.
    pub fn neu(anfang: &str, kern: &str, geschuetzt: Vec<String>) -> Option<Self> {
        (!kern.trim().is_empty()).then(|| Self {
            feld: WortlautFeld::Inhalt,
            anfang: anfang.to_string(),
            kern: kern.to_string(),
            geschuetzt,
            max: crate::etb::INHALT_MAX,
        })
    }

    /// Die Vorlage für das Modell und die Platzhalter mit ihren Werten. Längere Werte zuerst,
    /// damit ein Name, der einen anderen enthält, ganz ersetzt wird.
    pub fn vorlage(&self) -> (String, Vec<(String, String)>) {
        let mut werte: Vec<&String> = self
            .geschuetzt
            .iter()
            .filter(|w| !w.trim().is_empty())
            .collect();
        werte.sort_by_key(|w| std::cmp::Reverse(w.chars().count()));
        werte.dedup();
        let mut vorlage = self.kern.clone();
        let mut platzhalter = Vec::new();
        for wert in werte {
            if !vorlage.contains(wert.as_str()) {
                continue;
            }
            let Some(buchstabe) = (b'A'..=b'Z').nth(platzhalter.len()) else {
                break;
            };
            let zeichen = format!("{{{}}}", buchstabe as char);
            vorlage = vorlage.replace(wert.as_str(), &zeichen);
            platzhalter.push((zeichen, wert.clone()));
        }
        (vorlage, platzhalter)
    }

    /// Prüft die Antwort des Modells zur Vorlage und liefert das ganze neue Feld, sonst `None`.
    pub fn pruefen(&self, antwort: &str) -> Option<String> {
        let (vorlage, platzhalter) = self.vorlage();
        let antwort = antwort
            .trim()
            .trim_matches(|c| matches!(c, '"' | '„' | '“' | '”' | '»' | '«'))
            .trim();
        if antwort.is_empty()
            || antwort.contains(['\n', '\r'])
            || antwort.chars().count() > ZEICHEN_MAX
            || antwort.contains(super::rueckfrage::ANTWORT_PRAEFIX.trim())
        {
            return None;
        }
        // Platzhalter: gleich oft wie in der Vorlage, keine anderen Klammern.
        let mut rest = antwort.to_string();
        for (zeichen, _) in &platzhalter {
            if antwort.matches(zeichen.as_str()).count()
                != vorlage.matches(zeichen.as_str()).count()
            {
                return None;
            }
            rest = rest.replace(zeichen.as_str(), " ");
        }
        if rest.contains(['{', '}']) {
            return None;
        }
        let mut ohne = vorlage.clone();
        for (zeichen, _) in &platzhalter {
            ohne = ohne.replace(zeichen.as_str(), " ");
        }
        if kennzahlen(&rest) != kennzahlen(&ohne) {
            return None;
        }
        let mut text = antwort.to_string();
        for (zeichen, wert) in &platzhalter {
            text = text.replace(zeichen.as_str(), wert);
        }
        let ganz = format!("{}{}", self.anfang, text);
        (ganz.chars().count() <= self.max).then_some(ganz)
    }
}

/// Zahlen und Sichtungskategorien eines Texts in Reihenfolge („3“, „SK II“, „01:30“ als „01“,
/// „30“). Daran prüft der Rahmen, dass das Modell keine Angabe ändert, ergänzt oder weglässt.
fn kennzahlen(text: &str) -> Vec<String> {
    let mut aus = Vec::new();
    let woerter: Vec<&str> = text
        .split(|c: char| !(c.is_alphanumeric()))
        .filter(|w| !w.is_empty())
        .collect();
    let mut i = 0;
    while i < woerter.len() {
        let w = woerter[i];
        if w.eq_ignore_ascii_case("sk") {
            // „SK II“, „SK2“ ist als Wort „SK2“ unten; hier die römische Folge danach.
            if let Some(n) = woerter.get(i + 1).filter(|n| ist_roemisch(n)) {
                aus.push(format!("SK {}", n.to_uppercase()));
                i += 2;
                continue;
            }
        }
        let mut ziffern = String::new();
        for c in w.chars() {
            if c.is_ascii_digit() {
                ziffern.push(c);
            } else if !ziffern.is_empty() {
                aus.push(std::mem::take(&mut ziffern));
            }
        }
        if !ziffern.is_empty() {
            aus.push(ziffern);
        }
        i += 1;
    }
    aus
}

fn ist_roemisch(w: &str) -> bool {
    !w.is_empty()
        && w.chars()
            .all(|c| matches!(c, 'I' | 'V' | 'X' | 'i' | 'v' | 'x'))
}

/// Die Stellenart, wie das Modell sie sieht.
pub fn stellenart(art: Rollenart) -> &'static str {
    match art {
        Rollenart::Uhs => "Unfallhilfsstelle",
        Rollenart::Einheit => "Einheit im Einsatz",
        Rollenart::Leitstelle => "Leitstelle",
    }
}

/// Die feste Anweisung an das Modell. Unter „Abschnitt“ steht die Stellenart, unter „Fakten“ die
/// Vorlage (Rumpf von `adapter::sprachmodell::build_body`).
pub fn anweisung() -> String {
    format!(
        "Du sprichst in einer Übung im Bevölkerungsschutz für die genannte Stelle und formulierst \
         den Wortlaut ihrer Meldung neu, wie sie ihn über Funk durchgeben würde. Unter „Abschnitt“ \
         steht, wer meldet, unter „Fakten“ die Meldung als Vorlage. Schreibe auf Deutsch, knapp, \
         sachlich, in einer Zeile mit höchstens {ZEICHEN_MAX} Zeichen, ohne Anrede, ohne den Namen \
         der Stelle und ohne Doppelpunkt am Anfang. Übernimm jede Zahl und jede \
         Sichtungskategorie (SK I, SK II, SK III) unverändert und in derselben Reihenfolge. \
         Übernimm jeden Platzhalter in geschweiften Klammern wie {{A}} unverändert und genau so \
         oft wie in der Vorlage. Füge keine Angaben hinzu und lass keine weg. Antworte nur mit \
         der Meldung."
    )
}

/// Fehlschlag eines Rufs. Der Code steht im Log, nie Text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Ruffehler {
    /// Die Org hat keine nutzbare Anbindung: kein Fehler, nur kein Modell.
    KeinModell,
    /// Ruf gescheitert (Netz, Fehler des Modells, Zeitdeckel), mit Code.
    Gescheitert(String),
}

/// Ein Ruf an das Sprachmodell: Stellenart und Vorlage hinein, Antworttext heraus. Produktiv über
/// die Anbindung der Org (`uebung::takt`), in Tests ein Doppel.
pub trait Formulierer: Send + Sync {
    fn formuliere<'a>(
        &'a self,
        stellenart: &'a str,
        vorlage: &'a str,
    ) -> BoxFuture<'a, Result<String, Ruffehler>>;
}

/// Ob und wie ein Takt formulieren lässt.
#[derive(Clone, Copy)]
pub struct Wahl<'f> {
    pub ruf: &'f dyn Formulierer,
    pub je_ruf: Duration,
    pub je_takt: Duration,
}

impl<'f> Wahl<'f> {
    /// Mit den Deckeln des Betriebs.
    pub fn neu(ruf: &'f dyn Formulierer) -> Self {
        Self {
            ruf,
            je_ruf: JE_RUF,
            je_takt: JE_TAKT,
        }
    }
}

/// Der Stand eines Takts: noch Budget, schon gescheitert.
pub struct Wortlautlauf<'f> {
    wahl: Option<Wahl<'f>>,
    ende: tokio::time::Instant,
    /// Ein Ruf ist gescheitert oder war ungültig: der Aufrufer pausiert das Modell der Org.
    pub gescheitert: bool,
}

impl<'f> Wortlautlauf<'f> {
    pub fn neu(wahl: Option<Wahl<'f>>) -> Self {
        let budget = wahl.map_or(Duration::ZERO, |w| w.je_takt);
        Self {
            wahl,
            ende: tokio::time::Instant::now() + budget,
            gescheitert: false,
        }
    }

    /// Ohne Modell (Tests, Schalter aus).
    pub fn ohne() -> Self {
        Self::neu(None)
    }
}

/// Wie die Stelle ihren Wortlaut bisher bekam, für die Regie (`lauf.wortlaut`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Zaehler {
    #[serde(default)]
    pub modell: u32,
    #[serde(default)]
    pub baustein: u32,
}

impl Zaehler {
    pub fn ist_leer(&self) -> bool {
        self.modell == 0 && self.baustein == 0
    }
}

/// Die Handlung, wie sie gesendet wird: mit Wortlaut des Modells, wenn es ihn rechtzeitig und
/// gültig liefert, sonst unverändert. Zählt, wie der Wortlaut entstand.
pub async fn anwenden(
    lauf: &mut Wortlautlauf<'_>,
    art: Rollenart,
    rolle: &str,
    h: &Handlung,
    zaehler: &mut Zaehler,
) -> Handlung {
    let Some(w) = &h.wortlaut else {
        return h.clone();
    };
    let feld = w.feld.schluessel();
    let passt = h
        .rumpf
        .as_ref()
        .and_then(|r| r[feld].as_str())
        .is_some_and(|t| *t == format!("{}{}", w.anfang, w.kern));
    let neu = match lauf.wahl {
        Some(wahl) if passt && !lauf.gescheitert => ruf(lauf, wahl, art, rolle, &h.anlass, w).await,
        _ => None,
    };
    let Some(neu) = neu else {
        zaehler.baustein = zaehler.baustein.saturating_add(1);
        return h.clone();
    };
    zaehler.modell = zaehler.modell.saturating_add(1);
    let mut gesendet = h.clone();
    if let Some(r) = gesendet.rumpf.as_mut() {
        r[feld] = serde_json::Value::String(neu);
    }
    gesendet
}

async fn ruf(
    lauf: &mut Wortlautlauf<'_>,
    wahl: Wahl<'_>,
    art: Rollenart,
    rolle: &str,
    anlass: &str,
    w: &Wortlaut,
) -> Option<String> {
    let (vorlage, _) = w.vorlage();
    if vorlage.chars().count() > VORLAGE_MAX {
        return None;
    }
    let jetzt = tokio::time::Instant::now();
    if jetzt >= lauf.ende {
        return None;
    }
    let deckel = wahl.je_ruf.min(lauf.ende - jetzt);
    let beginn = std::time::Instant::now();
    let antwort =
        tokio::time::timeout(deckel, wahl.ruf.formuliere(stellenart(art), &vorlage)).await;
    let ms = beginn.elapsed().as_millis() as u64;
    let code = match antwort {
        Ok(Ok(text)) => match w.pruefen(&text) {
            Some(neu) => return Some(neu),
            None => "antwort_ungueltig".to_string(),
        },
        Ok(Err(Ruffehler::KeinModell)) => {
            // Keine Anbindung: in diesem Takt nicht weiter fragen, aber keine Pause und kein Log.
            lauf.wahl = None;
            return None;
        }
        Ok(Err(Ruffehler::Gescheitert(code))) => code,
        Err(_) => "zeitueberschreitung".to_string(),
    };
    // Nur Code, Rolle, Anlass und Dauer, nie Vorlage oder Antwort (ADR-0207).
    tracing::info!(%rolle, %anlass, ms, code = %code, "Sprachmodell formuliert nicht, Textbaustein");
    lauf.gescheitert = true;
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wortlaut(kern: &str, geschuetzt: &[&str]) -> Wortlaut {
        Wortlaut::neu(
            "UHS 1: ",
            kern,
            geschuetzt.iter().map(|s| s.to_string()).collect(),
        )
        .unwrap()
    }

    #[test]
    fn vorlage_ersetzt_geschuetzte_werte_laengste_zuerst() {
        let w = wortlaut(
            "Mira Albers aufgenommen, 4 in Behandlung, Mira wartet.",
            &["Mira", "Mira Albers", ""],
        );
        let (v, p) = w.vorlage();
        assert_eq!(v, "{A} aufgenommen, 4 in Behandlung, {B} wartet.");
        assert_eq!(
            p,
            vec![
                ("{A}".to_string(), "Mira Albers".to_string()),
                ("{B}".to_string(), "Mira".to_string())
            ]
        );
    }

    #[test]
    fn gueltige_antwort_setzt_werte_und_anfang_ein() {
        let w = wortlaut(
            "Mira Albers aufgenommen, 4 in Behandlung.",
            &["Mira Albers"],
        );
        assert_eq!(
            w.pruefen("„Haben {A} übernommen, damit jetzt 4 Patienten bei uns in Behandlung.“")
                .as_deref(),
            Some("UHS 1: Haben Mira Albers übernommen, damit jetzt 4 Patienten bei uns in Behandlung.")
        );
    }

    #[test]
    fn ungueltige_antworten_behalten_den_baustein() {
        let w = wortlaut(
            "Benötigen Transport für Mira Albers, SK II, dringend, liegend. 2 von 8 frei.",
            &["Mira Albers", "liegend"],
        );
        for antwort in [
            "",
            "   ",
            // Platzhalter fehlt, doppelt, erfunden.
            "Transport für SK II, dringend, {B}. 2 von 8 frei.",
            "Transport für {A} und {A}, SK II, dringend, {B}. 2 von 8 frei.",
            "Transport für {A}, SK II, dringend, {B} {C}. 2 von 8 frei.",
            // Zahl geändert, ergänzt, weggelassen, vertauscht; Kategorie geändert.
            "Transport für {A}, SK II, dringend, {B}. 3 von 8 frei.",
            "Transport für {A}, SK II, dringend, {B}. 2 von 8 frei, 1 RTW.",
            "Transport für {A}, SK II, dringend, {B}. Plätze frei.",
            "Transport für {A}, SK II, dringend, {B}. 8 Plätze, davon 2 frei.",
            "Transport für {A}, SK III, dringend, {B}. 2 von 8 frei.",
            // Mehrzeilig, zu lang, mit Rückfrage-Kennzeichen.
            "Transport für {A}, SK II,\ndringend, {B}. 2 von 8 frei.",
            &format!(
                "Transport für {{A}}, SK II, dringend, {{B}}. 2 von 8 frei.{}",
                " x".repeat(200)
            ),
            "Zu Ihrer Anfrage Nr. 1: Transport für {A}, SK II, dringend, {B}. 2 von 8 frei.",
        ] {
            assert_eq!(w.pruefen(antwort), None, "{antwort:?}");
        }
        assert_eq!(
            w.pruefen("Für {A} (SK II, {B}) dringend Transport nötig, 2 von 8 Plätzen frei.")
                .as_deref(),
            Some("UHS 1: Für Mira Albers (SK II, liegend) dringend Transport nötig, 2 von 8 Plätzen frei.")
        );
    }

    #[test]
    fn feldgrenze_zaehlt_den_anfang_mit() {
        let mut w = wortlaut("Keine weiteren RTW verfügbar.", &["RTW"]);
        w.max = 20;
        assert_eq!(w.pruefen("Derzeit kein {A} mehr frei."), None);
        w.max = 200;
        assert_eq!(
            w.pruefen("Derzeit kein {A} mehr frei.").as_deref(),
            Some("UHS 1: Derzeit kein RTW mehr frei.")
        );
    }

    #[test]
    fn kennzahlen_in_reihenfolge() {
        assert_eq!(
            kennzahlen("5 Patienten (1 SK I, 3 SK II), T+01:30, SK2"),
            vec!["5", "1", "SK I", "3", "SK II", "01", "30", "2"]
        );
    }

    struct Doppel(Result<String, Ruffehler>, Duration);

    impl Formulierer for Doppel {
        fn formuliere<'a>(
            &'a self,
            _stellenart: &'a str,
            _vorlage: &'a str,
        ) -> BoxFuture<'a, Result<String, Ruffehler>> {
            Box::pin(async move {
                tokio::time::sleep(self.1).await;
                self.0.clone()
            })
        }
    }

    fn handlung(w: &Wortlaut) -> Handlung {
        Handlung::senden(
            axum::http::Method::POST,
            "/api/incidents/1/reports",
            serde_json::json!({ "inhalt": format!("{}{}", w.anfang, w.kern), "prioritaet": "normal" }),
            "patient_aufgenommen",
        )
        .mit_wortlaut(Some(w.clone()))
    }

    #[tokio::test]
    async fn anwenden_tauscht_nur_das_feld_und_zaehlt() {
        let w = wortlaut(
            "Mira Albers aufgenommen, 4 in Behandlung.",
            &["Mira Albers"],
        );
        let h = handlung(&w);
        let d = Doppel(
            Ok("{A} übernommen, 4 in Behandlung.".into()),
            Duration::ZERO,
        );
        let mut lauf = Wortlautlauf::neu(Some(Wahl::neu(&d)));
        let mut z = Zaehler::default();
        let g = anwenden(&mut lauf, Rollenart::Uhs, "UHS 1", &h, &mut z).await;
        assert_eq!(
            g.rumpf.as_ref().unwrap()["inhalt"],
            "UHS 1: Mira Albers übernommen, 4 in Behandlung."
        );
        assert_eq!(g.rumpf.as_ref().unwrap()["prioritaet"], "normal");
        assert_eq!(
            (g.methode.clone(), g.pfad.clone(), g.anlass.clone()),
            (h.methode.clone(), h.pfad.clone(), h.anlass.clone())
        );
        assert_eq!(
            z,
            Zaehler {
                modell: 1,
                baustein: 0
            }
        );

        // Ohne Modell: unverändert, als Baustein gezählt.
        let mut ohne = Wortlautlauf::ohne();
        assert_eq!(
            anwenden(&mut ohne, Rollenart::Uhs, "UHS 1", &h, &mut z).await,
            h
        );
        assert_eq!(
            z,
            Zaehler {
                modell: 1,
                baustein: 1
            }
        );
    }

    #[tokio::test]
    async fn feld_anders_als_wortlaut_bleibt() {
        let w = wortlaut("Mira Albers aufgenommen.", &["Mira Albers"]);
        let mut h = handlung(&w);
        h.rumpf.as_mut().unwrap()["inhalt"] = "UHS 1: gekürzt".into();
        let d = Doppel(Ok("{A} übernommen.".into()), Duration::ZERO);
        let mut lauf = Wortlautlauf::neu(Some(Wahl::neu(&d)));
        let mut z = Zaehler::default();
        assert_eq!(
            anwenden(&mut lauf, Rollenart::Uhs, "UHS 1", &h, &mut z).await,
            h
        );
    }

    #[tokio::test(start_paused = true)]
    async fn langsames_modell_haelt_nicht_auf_und_beendet_den_takt() {
        let w = wortlaut("Mira Albers aufgenommen.", &["Mira Albers"]);
        let h = handlung(&w);
        let d = Doppel(Ok("{A} übernommen.".into()), Duration::from_secs(60));
        let mut lauf = Wortlautlauf::neu(Some(Wahl::neu(&d)));
        let mut z = Zaehler::default();
        let start = tokio::time::Instant::now();
        assert_eq!(
            anwenden(&mut lauf, Rollenart::Uhs, "UHS 1", &h, &mut z).await,
            h
        );
        assert_eq!(tokio::time::Instant::now() - start, JE_RUF);
        assert!(lauf.gescheitert);
        // Nach dem Fehlschlag fragt der Takt nicht mehr.
        assert_eq!(
            anwenden(&mut lauf, Rollenart::Uhs, "UHS 1", &h, &mut z).await,
            h
        );
        assert_eq!(tokio::time::Instant::now() - start, JE_RUF);
        assert_eq!(
            z,
            Zaehler {
                modell: 0,
                baustein: 2
            }
        );
    }

    #[tokio::test(start_paused = true)]
    async fn budget_je_takt_deckelt_die_summe() {
        let w = wortlaut("Mira Albers aufgenommen.", &["Mira Albers"]);
        let h = handlung(&w);
        let d = Doppel(Ok("{A} übernommen.".into()), Duration::from_secs(3));
        let mut lauf = Wortlautlauf::neu(Some(Wahl::neu(&d)));
        let mut z = Zaehler::default();
        let start = tokio::time::Instant::now();
        for _ in 0..5 {
            anwenden(&mut lauf, Rollenart::Uhs, "UHS 1", &h, &mut z).await;
        }
        // Zwei Rufe à 3 s, der dritte bekommt nur noch 2 s und scheitert, danach keiner mehr.
        assert_eq!(tokio::time::Instant::now() - start, JE_TAKT);
        assert_eq!(
            z,
            Zaehler {
                modell: 2,
                baustein: 3
            }
        );
    }

    #[tokio::test]
    async fn kein_modell_ist_kein_fehlschlag() {
        let w = wortlaut("Mira Albers aufgenommen.", &["Mira Albers"]);
        let h = handlung(&w);
        let d = Doppel(Err(Ruffehler::KeinModell), Duration::ZERO);
        let mut lauf = Wortlautlauf::neu(Some(Wahl::neu(&d)));
        let mut z = Zaehler::default();
        assert_eq!(
            anwenden(&mut lauf, Rollenart::Uhs, "UHS 1", &h, &mut z).await,
            h
        );
        assert!(!lauf.gescheitert);
        assert!(lauf.wahl.is_none());
    }

    #[test]
    fn anweisung_verlangt_platzhalter_und_zahlen() {
        let a = anweisung();
        assert!(
            a.contains("{A}") && a.contains("Zahl") && a.contains("300"),
            "{a}"
        );
    }
}
