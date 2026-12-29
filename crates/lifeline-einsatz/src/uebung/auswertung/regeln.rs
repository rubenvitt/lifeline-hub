//! Die Rechnung der Auswertung, ohne Datenbank: aus den gelesenen Zeilen ([`Daten`]) die
//! Einlagen, Ereignisse, Kandidaten und die Zusammenfassung.
//!
//! **Übende** heißt: angelegt von einem Konto, das nicht zum Trainingsmodus gehört (Stellen und
//! Regie, `Daten::training`). Was der Trainingsmodus selbst anlegt, zählt nie als Reaktion.
//! Einlagen werden in der Reihenfolge ihres Eingangs gerechnet; ein Treffer im Fenster gehört der
//! ersten Einlage, die ihn findet.

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Duration, Utc};

use super::*;

#[derive(sqlx::FromRow)]
pub(super) struct EinlageRoh {
    pub nr: i64,
    pub zeit_ms: i64,
    pub weg: String,
    pub absender_rolle: Option<String>,
    pub absender_name: Option<String>,
    pub empfaenger: Option<String>,
    pub wortlaut: String,
    pub erwartet: String,
    pub erwartet_notiz: Option<String>,
    pub zustand: String,
    pub erledigt_at: Option<String>,
    pub erledigt_uebungszeit_ms: Option<i64>,
    pub meldung_id: Option<i64>,
    pub erfasst_meldung_id: Option<i64>,
    pub erfasst_etb_id: Option<i64>,
    pub erfasst_zuordnung: Option<String>,
    pub reaktion_regie: Option<String>,
}

#[derive(sqlx::FromRow)]
pub(super) struct MeldungRoh {
    pub id: i64,
    pub lfd_nr: i64,
    pub absender: String,
    pub inhalt: String,
    pub erfasst_von_id: i64,
    pub erstellt_at: String,
    pub gesichtet_at: Option<String>,
    pub bearbeitung_at: Option<String>,
    pub erledigt_at: Option<String>,
    pub etb_meldung_id: Option<i64>,
    pub auftrag_id: Option<i64>,
    pub lage_uebergeben_at: Option<String>,
    pub lage_uebergeben_von_id: Option<i64>,
    pub mit_ort: bool,
}

#[derive(sqlx::FromRow)]
pub(super) struct EtbRoh {
    pub id: i64,
    pub lfd_nr: i64,
    pub von: Option<String>,
    pub inhalt: String,
    pub erfasser_id: i64,
    pub received_at: String,
    pub meldung_id: Option<i64>,
}

/// Auftrag, Nachforderung, Gefahr, Zone oder Zeichen: Kennung, Nummer, Ersteller, Anlage.
#[derive(sqlx::FromRow)]
pub(super) struct ObjektRoh {
    pub id: i64,
    pub nr: Option<i64>,
    pub von: Option<i64>,
    pub at: Option<String>,
}

pub(super) struct Daten {
    pub uhr: Uhrverlauf,
    pub start: Option<DateTime<Utc>>,
    pub ende: Option<DateTime<Utc>>,
    pub jetzt: DateTime<Utc>,
    pub beendet: bool,
    /// Konten des Trainingsmodus im Einsatz.
    pub training: HashSet<i64>,
    /// Konto einer Stelle dieser Übung → ihr Name.
    pub stellen: HashMap<i64, String>,
    /// Rolle dieser Übung → Name der zugeordneten Stelle (sonst die Rolle).
    pub rollen: HashMap<String, String>,
    pub einlagen: Vec<EinlageRoh>,
    pub meldungen: Vec<MeldungRoh>,
    pub etb: Vec<EtbRoh>,
    pub auftraege: Vec<ObjektRoh>,
    pub nachforderungen: Vec<ObjektRoh>,
    pub gefahren: Vec<ObjektRoh>,
    pub zonen: Vec<ObjektRoh>,
    pub zeichen: Vec<ObjektRoh>,
}

/// Groß/klein und Leerzeichen egal.
fn normal(s: &str) -> String {
    s.chars()
        .filter(|c| !c.is_whitespace())
        .flat_map(char::to_lowercase)
        .collect()
}

/// `t` liegt nicht vor `t0`; Zeiten ohne Millisekunden zählen in ihrer ganzen Sekunde.
fn ab(t: DateTime<Utc>, t0: DateTime<Utc>) -> bool {
    t + Duration::seconds(1) > t0
}

fn nachweis(kind: NachweisArt, id: i64, no: Option<i64>) -> Nachweis {
    Nachweis { kind, id, no }
}

/// Was schon einer Einlage gutgeschrieben ist.
#[derive(Default)]
struct Benutzt {
    meldungen: HashSet<i64>,
    etb: HashSet<i64>,
    objekte: HashSet<(NachweisArt, i64)>,
}

/// Ein möglicher Eintrag der Übenden für „erfasst“.
struct Kandidat<'a> {
    nachweis: Nachweis,
    von: &'a str,
    text: &'a str,
    t: DateTime<Utc>,
}

/// Erfasst einer Einlage, wie gerechnet: Herkunft und Verweis.
struct Erfassung {
    herkunft: AuswertungHerkunft,
    nachweis: Option<Nachweis>,
}

impl Daten {
    fn uebend(&self, konto: Option<i64>) -> bool {
        konto.is_some_and(|k| !self.training.contains(&k))
    }

    /// Zwischen Start und Ende (bzw. jetzt) der Übung.
    fn im_lauf(&self, t: DateTime<Utc>) -> bool {
        self.start.is_some_and(|s| ab(t, s)) && t <= self.ende.unwrap_or(self.jetzt)
    }

    fn schritt(&self, t: DateTime<Utc>, eingang_ms: Option<i64>) -> AuswertungSchritt {
        let ms = self.uhr.bei(t);
        AuswertungSchritt {
            at: rfc3339(t),
            exercise_time_ms: ms,
            after_ms: eingang_ms.zip(ms).map(|(e, m)| (m - e).max(0)),
        }
    }

    fn schritt_aus(&self, s: Option<&str>, eingang_ms: Option<i64>) -> Option<AuswertungSchritt> {
        s.and_then(parse_ms).map(|t| self.schritt(t, eingang_ms))
    }

    /// Gesichtet, in Bearbeitung und erledigt ab dem Eingang `t0`. Stempel ohne Millisekunden
    /// (`erledigt_at`, `erstellt_at`) zählen in ihrer ganzen Sekunde: liegt einer weniger als eine
    /// Sekunde vor dem Eingang oder einem früheren Schritt, gilt dessen Zeitpunkt. Sonst fiele er
    /// bei einem Sprung der Uhr in derselben Sekunde auf die Übungszeit vor dem Sprung.
    fn folge(
        &self,
        stempel: [Option<&str>; 3],
        t0: DateTime<Utc>,
        eingang_ms: Option<i64>,
    ) -> [Option<AuswertungSchritt>; 3] {
        let mut grenze = t0;
        stempel.map(|s| {
            let mut t = parse_ms(s?)?;
            if t < grenze && t + Duration::seconds(1) > grenze {
                t = grenze;
            }
            grenze = grenze.max(t);
            Some(self.schritt(t, eingang_ms))
        })
    }

    /// Übungszeit von `t`, wenn `t` im Fenster ab dem Eingang liegt.
    fn im_fenster(&self, t: DateTime<Utc>, t0: DateTime<Utc>, t0_ms: i64, fenster: i64) -> bool {
        ab(t, t0) && self.uhr.bei(t).is_some_and(|ms| ms - t0_ms <= fenster)
    }

    /// Anzeigename des Absenders und die Namen, unter denen die Übenden ihn erfassen könnten.
    fn absender(&self, e: &EinlageRoh) -> (String, Vec<String>) {
        match e.absender_rolle.as_deref() {
            Some(rolle) => {
                let stelle = self
                    .rollen
                    .get(rolle)
                    .cloned()
                    .unwrap_or_else(|| rolle.into());
                let namen = vec![normal(&stelle), normal(rolle)];
                (stelle, namen)
            }
            None => {
                let name = e.absender_name.clone().unwrap_or_default();
                let namen = vec![normal(&name)];
                (name, namen)
            }
        }
    }

    fn kandidaten(&self) -> Vec<Kandidat<'_>> {
        let mut alle: Vec<Kandidat> = self
            .meldungen
            .iter()
            .filter(|m| self.uebend(Some(m.erfasst_von_id)))
            .filter_map(|m| {
                let t = parse_ms(&m.erstellt_at)?;
                self.im_lauf(t).then(|| Kandidat {
                    nachweis: nachweis(NachweisArt::Meldung, m.id, Some(m.lfd_nr)),
                    von: &m.absender,
                    text: &m.inhalt,
                    t,
                })
            })
            .chain(
                self.etb
                    .iter()
                    .filter(|e| e.meldung_id.is_none() && self.uebend(Some(e.erfasser_id)))
                    .filter_map(|e| {
                        let t = parse_ms(&e.received_at)?;
                        self.im_lauf(t).then(|| Kandidat {
                            nachweis: nachweis(NachweisArt::Etb, e.id, Some(e.lfd_nr)),
                            von: e.von.as_deref().unwrap_or(""),
                            text: &e.inhalt,
                            t,
                        })
                    }),
            )
            .collect();
        alle.sort_by_key(|k| (k.t, k.nachweis.kind != NachweisArt::Meldung, k.nachweis.id));
        alle
    }

    fn meldung(&self, id: i64) -> Option<&MeldungRoh> {
        self.meldungen.iter().find(|m| m.id == id)
    }

    fn etb_eintrag(&self, id: i64) -> Option<&EtbRoh> {
        self.etb.iter().find(|e| e.id == id)
    }

    /// Erster Treffer der Übenden im Fenster, der noch keiner Einlage gehört.
    fn im_fenster_suchen(
        &self,
        listen: &[(NachweisArt, &[ObjektRoh])],
        t0: DateTime<Utc>,
        t0_ms: i64,
        benutzt: &mut Benutzt,
    ) -> Option<Nachweis> {
        let treffer = listen
            .iter()
            .flat_map(|(art, liste)| liste.iter().map(move |o| (*art, o)))
            .filter(|(art, o)| self.uebend(o.von) && !benutzt.objekte.contains(&(*art, o.id)))
            .filter_map(|(art, o)| {
                let t = parse_ms(o.at.as_deref()?)?;
                self.im_fenster(t, t0, t0_ms, REAKTION_FENSTER_MS)
                    .then_some((t, art, o))
            })
            .min_by_key(|(t, _, o)| (*t, o.id))?;
        let (_, art, o) = treffer;
        benutzt.objekte.insert((art, o.id));
        Some(nachweis(art, o.id, o.nr))
    }

    /// Die Regel einer Reaktion: Stand, Herkunft, Nachweis.
    #[allow(clippy::too_many_arguments)]
    fn regel(
        &self,
        art: Reaktion,
        digital: bool,
        bezug: Option<&MeldungRoh>,
        erfasst: Option<&Nachweis>,
        t0: DateTime<Utc>,
        t0_ms: i64,
        benutzt: &mut Benutzt,
    ) -> (ReaktionStand, AuswertungHerkunft, Option<Nachweis>) {
        let erfuellt = |n: Option<Nachweis>| match n {
            Some(n) => (ReaktionStand::Erfuellt, AuswertungHerkunft::Regel, Some(n)),
            None => (ReaktionStand::Offen, AuswertungHerkunft::Regel, None),
        };
        match art {
            Reaktion::Meldung => {
                if digital {
                    let n = bezug.map(|m| nachweis(NachweisArt::Meldung, m.id, Some(m.lfd_nr)));
                    return (ReaktionStand::Entfaellt, AuswertungHerkunft::Digital, n);
                }
                erfuellt(erfasst.filter(|n| n.kind == NachweisArt::Meldung).cloned())
            }
            Reaktion::Etb => {
                let an_meldung = bezug.and_then(|m| {
                    self.etb
                        .iter()
                        .filter(|e| {
                            (e.meldung_id == Some(m.id) || m.etb_meldung_id == Some(e.id))
                                && self.uebend(Some(e.erfasser_id))
                        })
                        .min_by_key(|e| (e.received_at.clone(), e.id))
                        .map(|e| nachweis(NachweisArt::Etb, e.id, Some(e.lfd_nr)))
                });
                erfuellt(
                    an_meldung.or_else(|| erfasst.filter(|n| n.kind == NachweisArt::Etb).cloned()),
                )
            }
            Reaktion::Auftrag => {
                let verknuepft = bezug
                    .and_then(|m| m.auftrag_id)
                    .and_then(|a| self.auftraege.iter().find(|o| o.id == a))
                    .filter(|o| self.uebend(o.von));
                if let Some(o) = verknuepft {
                    benutzt.objekte.insert((NachweisArt::Auftrag, o.id));
                    return erfuellt(Some(nachweis(NachweisArt::Auftrag, o.id, o.nr)));
                }
                erfuellt(self.im_fenster_suchen(
                    &[(NachweisArt::Auftrag, &self.auftraege)],
                    t0,
                    t0_ms,
                    benutzt,
                ))
            }
            Reaktion::Nachforderung => erfuellt(self.im_fenster_suchen(
                &[(NachweisArt::Nachforderung, &self.nachforderungen)],
                t0,
                t0_ms,
                benutzt,
            )),
            Reaktion::Lagekarte => {
                let an_meldung = bezug.filter(|m| {
                    (m.lage_uebergeben_at.is_some() && self.uebend(m.lage_uebergeben_von_id))
                        || (m.mit_ort && self.uebend(Some(m.erfasst_von_id)))
                });
                if let Some(m) = an_meldung {
                    return erfuellt(Some(nachweis(NachweisArt::Lage, m.id, Some(m.lfd_nr))));
                }
                erfuellt(self.im_fenster_suchen(
                    &[
                        (NachweisArt::Gefahr, &self.gefahren),
                        (NachweisArt::Zone, &self.zonen),
                        (NachweisArt::Zeichen, &self.zeichen),
                    ],
                    t0,
                    t0_ms,
                    benutzt,
                ))
            }
        }
    }
}

/// Eine eingespielte Einlage mit ihrem Eingang.
struct Eingang<'a> {
    e: &'a EinlageRoh,
    t0: DateTime<Utc>,
    t0_ms: i64,
}

fn median(werte: &mut [i64]) -> Option<i64> {
    if werte.is_empty() {
        return None;
    }
    werte.sort_unstable();
    let n = werte.len();
    Some(if n % 2 == 1 {
        werte[n / 2]
    } else {
        (werte[n / 2 - 1] + werte[n / 2]) / 2
    })
}

fn kennzahl(mut werte: Vec<AuswertungLaengste>) -> AuswertungKennzahl {
    let mut ms: Vec<i64> = werte.iter().map(|w| w.ms).collect();
    let median_ms = median(&mut ms);
    werte.sort_by(|a, b| {
        b.ms.cmp(&a.ms)
            .then(a.inject_nr.cmp(&b.inject_nr))
            .then(a.report_no.cmp(&b.report_no))
    });
    let count = werte.len() as i64;
    werte.truncate(LAENGSTE);
    AuswertungKennzahl {
        count,
        median_ms,
        longest: werte,
    }
}

pub(super) fn auswerten(d: &Daten, kopf: AuswertungUebung, editable: bool) -> UebungAuswertung {
    // Eingespielte Einlagen in der Reihenfolge ihres Eingangs.
    let mut eingaenge: Vec<Eingang> = d
        .einlagen
        .iter()
        .filter(|e| e.zustand == EinlageZustand::Eingespielt.as_str())
        .filter_map(|e| {
            let t0 = parse_ms(e.erledigt_at.as_deref()?)?;
            let t0_ms = e.erledigt_uebungszeit_ms.or_else(|| d.uhr.bei(t0))?;
            Some(Eingang { e, t0, t0_ms })
        })
        .collect();
    eingaenge.sort_by_key(|g| (g.t0, g.e.nr));

    // Was die Regie zugeordnet hat, steht für Vorschläge nicht mehr zur Wahl.
    let mut benutzt = Benutzt::default();
    for e in &d.einlagen {
        benutzt.meldungen.extend(e.meldung_id);
        if e.erfasst_zuordnung.as_deref() == Some("regie") {
            benutzt.meldungen.extend(e.erfasst_meldung_id);
            benutzt.etb.extend(e.erfasst_etb_id);
        }
    }
    let kandidaten = d.kandidaten();
    let mut zugeordnet: HashMap<(NachweisArt, i64), i64> = HashMap::new();

    // 1. Erfasst je Einlage.
    let mut erfassungen: HashMap<i64, Erfassung> = HashMap::new();
    for g in &eingaenge {
        let e = g.e;
        let erfassung = if let Some(m) = e.meldung_id {
            Erfassung {
                herkunft: AuswertungHerkunft::Digital,
                nachweis: d
                    .meldung(m)
                    .map(|m| nachweis(NachweisArt::Meldung, m.id, Some(m.lfd_nr))),
            }
        } else {
            match e.erfasst_zuordnung.as_deref() {
                Some("regie") => Erfassung {
                    herkunft: AuswertungHerkunft::Regie,
                    nachweis: e
                        .erfasst_meldung_id
                        .and_then(|id| d.meldung(id))
                        .map(|m| nachweis(NachweisArt::Meldung, m.id, Some(m.lfd_nr)))
                        .or_else(|| {
                            e.erfasst_etb_id
                                .and_then(|id| d.etb_eintrag(id))
                                .map(|x| nachweis(NachweisArt::Etb, x.id, Some(x.lfd_nr)))
                        }),
                },
                Some(_) => Erfassung {
                    herkunft: AuswertungHerkunft::Regie,
                    nachweis: None,
                },
                None => {
                    let (_, namen) = d.absender(e);
                    let treffer = kandidaten.iter().find(|k| {
                        let frei = match k.nachweis.kind {
                            NachweisArt::Meldung => !benutzt.meldungen.contains(&k.nachweis.id),
                            _ => !benutzt.etb.contains(&k.nachweis.id),
                        };
                        frei && namen.contains(&normal(k.von))
                            && d.im_fenster(k.t, g.t0, g.t0_ms, ERFASST_FENSTER_MS)
                    });
                    if let Some(k) = treffer {
                        match k.nachweis.kind {
                            NachweisArt::Meldung => benutzt.meldungen.insert(k.nachweis.id),
                            _ => benutzt.etb.insert(k.nachweis.id),
                        };
                    }
                    Erfassung {
                        herkunft: AuswertungHerkunft::Regel,
                        nachweis: treffer.map(|k| k.nachweis.clone()),
                    }
                }
            }
        };
        if let Some(n) = &erfassung.nachweis {
            zugeordnet.insert((n.kind, n.id), e.nr);
        }
        erfassungen.insert(e.nr, erfassung);
    }

    // 2. Schritte und Reaktionen je eingespielter Einlage, in der Reihenfolge des Eingangs.
    let mut gerechnet: HashMap<i64, AuswertungEinlage> = HashMap::new();
    for g in &eingaenge {
        let e = g.e;
        let erfassung = &erfassungen[&e.nr];
        let digital = e.meldung_id.is_some();
        let bezug = match &erfassung.nachweis {
            Some(n) if n.kind == NachweisArt::Meldung => d.meldung(n.id),
            Some(n) => d
                .etb_eintrag(n.id)
                .and_then(|x| x.meldung_id)
                .and_then(|m| d.meldung(m)),
            None => None,
        };
        let erfasst_schritt = (!digital)
            .then(|| match &erfassung.nachweis {
                Some(n) if n.kind == NachweisArt::Meldung => d
                    .meldung(n.id)
                    .and_then(|m| d.schritt_aus(Some(&m.erstellt_at), Some(g.t0_ms))),
                Some(n) => d
                    .etb_eintrag(n.id)
                    .and_then(|x| d.schritt_aus(Some(&x.received_at), Some(g.t0_ms))),
                None => None,
            })
            .flatten();
        let regie: HashMap<String, Handsetzung> = e
            .reaktion_regie
            .as_deref()
            .and_then(|r| serde_json::from_str(r).ok())
            .unwrap_or_default();
        let erwartet: Vec<String> = serde_json::from_str(&e.erwartet).unwrap_or_default();
        let reactions = erwartet
            .iter()
            .filter_map(|r| Reaktion::parse(r))
            .map(|art| {
                let (state, source, proof) = d.regel(
                    art,
                    digital,
                    bezug,
                    erfassung.nachweis.as_ref(),
                    g.t0,
                    g.t0_ms,
                    &mut benutzt,
                );
                match regie.get(art.as_str()) {
                    Some(h) => AuswertungReaktion {
                        kind: art,
                        state: if h.met {
                            ReaktionStand::Erfuellt
                        } else {
                            ReaktionStand::Offen
                        },
                        source: AuswertungHerkunft::Regie,
                        proof: proof.filter(|_| h.met),
                        note: h.note.clone(),
                    },
                    None => AuswertungReaktion {
                        kind: art,
                        state,
                        source,
                        proof,
                        note: None,
                    },
                }
            })
            .collect();
        let eingang = Some(g.t0_ms);
        let mut einlage = grundzeile(d, e);
        einlage.output = Some(if digital {
            EinlageAusgabe::Digital
        } else {
            EinlageAusgabe::Sprechzettel
        });
        einlage.received = Some(AuswertungSchritt {
            at: rfc3339(g.t0),
            exercise_time_ms: Some(g.t0_ms),
            after_ms: None,
        });
        einlage.captured = Some(AuswertungErfasst {
            source: erfassung.herkunft,
            record: erfassung.nachweis.clone(),
            step: erfasst_schritt,
        });
        einlage.report = bezug.map(|m| nachweis(NachweisArt::Meldung, m.id, Some(m.lfd_nr)));
        if let Some(m) = bezug {
            let [seen, in_progress, done] = d.folge(
                [
                    m.gesichtet_at.as_deref(),
                    m.bearbeitung_at.as_deref(),
                    m.erledigt_at.as_deref(),
                ],
                g.t0,
                eingang,
            );
            einlage.seen = seen;
            einlage.in_progress = in_progress;
            einlage.done = done;
        }
        einlage.reactions = reactions;
        gerechnet.insert(e.nr, einlage);
    }

    // 3. Alle Einlagen in Planreihenfolge; solange die Übung nicht beendet ist, ohne offene.
    let injects: Vec<AuswertungEinlage> = d
        .einlagen
        .iter()
        .filter(|e| d.beendet || e.zustand != EinlageZustand::Offen.as_str())
        .map(|e| {
            gerechnet.remove(&e.nr).unwrap_or_else(|| {
                let mut z = grundzeile(d, e);
                z.reactions = serde_json::from_str::<Vec<String>>(&e.erwartet)
                    .unwrap_or_default()
                    .iter()
                    .filter_map(|r| Reaktion::parse(r))
                    .map(|kind| AuswertungReaktion {
                        kind,
                        state: ReaktionStand::Entfaellt,
                        source: AuswertungHerkunft::Regel,
                        proof: None,
                        note: None,
                    })
                    .collect();
                z
            })
        })
        .collect();

    // 4. Ereignisse: Meldungen der gespielten Stellen, ohne Antworten auf Rückfragen.
    let events: Vec<AuswertungEreignis> = d
        .meldungen
        .iter()
        .filter(|m| !crate::uebung::spieler::rueckfrage::ist_antwort(&m.inhalt))
        .filter_map(|m| {
            let station = d.stellen.get(&m.erfasst_von_id)?;
            let t = parse_ms(&m.erstellt_at)?;
            if !d.im_lauf(t) {
                return None;
            }
            let received = d.schritt(t, None);
            let [seen, in_progress, done] = d.folge(
                [
                    m.gesichtet_at.as_deref(),
                    m.bearbeitung_at.as_deref(),
                    m.erledigt_at.as_deref(),
                ],
                t,
                received.exercise_time_ms,
            );
            Some(AuswertungEreignis {
                report: nachweis(NachweisArt::Meldung, m.id, Some(m.lfd_nr)),
                station: station.clone(),
                text: vorschau(&m.inhalt),
                received,
                seen,
                in_progress,
                done,
            })
        })
        .collect();

    // 5. Zusammenfassung.
    let zaehle = |z: &str| d.einlagen.iter().filter(|e| e.zustand == z).count() as i64;
    let eingespielt = d
        .einlagen
        .iter()
        .filter(|e| e.zustand == EinlageZustand::Eingespielt.as_str());
    let digital = eingespielt
        .clone()
        .filter(|e| e.meldung_id.is_some())
        .count() as i64;
    let gelaufen = || {
        injects
            .iter()
            .filter(|e| e.state == EinlageZustand::Eingespielt)
    };
    let reaktionen = || {
        gelaufen()
            .flat_map(|e| e.reactions.iter())
            .filter(|r| r.state != ReaktionStand::Entfaellt)
    };
    let laengste =
        |schritt: fn(&AuswertungEinlage) -> Option<&AuswertungSchritt>,
         ereignis: fn(&AuswertungEreignis) -> Option<&AuswertungSchritt>| {
            let mut werte: Vec<AuswertungLaengste> = gelaufen()
                .filter_map(|e| {
                    Some(AuswertungLaengste {
                        ms: schritt(e)?.after_ms?,
                        inject_nr: Some(e.nr),
                        station: None,
                        report_no: e.report.as_ref().and_then(|r| r.no),
                    })
                })
                .collect();
            werte.extend(events.iter().filter_map(|v| {
                Some(AuswertungLaengste {
                    ms: ereignis(v)?.after_ms?,
                    inject_nr: None,
                    station: Some(v.station.clone()),
                    report_no: v.report.no,
                })
            }));
            kennzahl(werte)
        };
    let summary = AuswertungZusammenfassung {
        injects: d.einlagen.len() as i64,
        digital,
        read_out: eingespielt.count() as i64 - digital,
        skipped: zaehle(EinlageZustand::Uebersprungen.as_str()),
        not_run: zaehle(EinlageZustand::Offen.as_str()),
        events: events.len() as i64,
        reactions_expected: reaktionen().count() as i64,
        reactions_met: reaktionen()
            .filter(|r| r.state == ReaktionStand::Erfuellt)
            .count() as i64,
        open_items: gelaufen().filter(|e| e.done.is_none()).count() as i64
            + events.iter().filter(|v| v.done.is_none()).count() as i64,
        to_seen: laengste(|e| e.seen.as_ref(), |v| v.seen.as_ref()),
        to_done: laengste(|e| e.done.as_ref(), |v| v.done.as_ref()),
    };

    let candidates = kandidaten
        .iter()
        .map(|k| AuswertungKandidat {
            record: k.nachweis.clone(),
            from: k.von.to_string(),
            text: vorschau(k.text),
            step: d.schritt(k.t, None),
            inject_nr: zugeordnet.get(&(k.nachweis.kind, k.nachweis.id)).copied(),
        })
        .collect();

    UebungAuswertung {
        exercise: kopf,
        editable,
        clock_exact: d.uhr.genau(),
        summary,
        injects,
        events,
        candidates,
    }
}

/// Planteil einer Einlage, ohne Schritte.
fn grundzeile(d: &Daten, e: &EinlageRoh) -> AuswertungEinlage {
    let (from, _) = d.absender(e);
    AuswertungEinlage {
        nr: e.nr,
        at_ms: e.zeit_ms,
        channel: Einlageweg::parse(&e.weg).unwrap_or(Einlageweg::Funk),
        from,
        to: e.empfaenger.clone(),
        text: e.wortlaut.clone(),
        expect_note: e.erwartet_notiz.clone(),
        state: EinlageZustand::parse(&e.zustand).unwrap_or(EinlageZustand::Offen),
        output: None,
        received: None,
        captured: None,
        report: None,
        seen: None,
        in_progress: None,
        done: None,
        reactions: Vec::new(),
    }
}
