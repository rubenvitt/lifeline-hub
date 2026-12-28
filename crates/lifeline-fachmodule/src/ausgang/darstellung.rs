//! Darstellung des Schnappschusses je Kanal (LLH-2665).
//!
//! Der Schnappschuss von Lagebericht und Befehl ist Markdown: die Gliederung baut der Hub
//! (`vorlagendokument::render_snapshot`: `# Titel`, `_Zeitstand_`, `## Abschnitt`,
//! `_(keine Angabe)_`, Anlagen, Verteiler), die Abschnittstexte schreibt man im Editor als
//! Markdown, und die App zeigt beides so. Hinaus geht er deshalb nie als Quelltext:
//!
//! - [`html`] für Matrix (`formatted_body`): nur die Auszeichnung des Markdowns selbst
//!   (Überschrift, Absatz, Fett, Kursiv, Durchgestrichen, Liste, Tabelle, Code, Zitat,
//!   Trennlinie, Umbruch). Roh-HTML aus dem Text steht als Text da (wie in der App), ein Bild als
//!   „Bild: Alt-Text“ (wie in der App), ein Link als „Text (Adresse)“: das Ziel ist sichtbar,
//!   nie hinter einem anderen Text verborgen, und kein `<a>` und kein `<img>` entsteht.
//! - [`klartext`] für Matrix `body`, die Mail (`text/plain`) und Threema: derselbe Inhalt ohne
//!   Markdown-Zeichen.
//! - [`bloecke`] für das PDF (Mail-Anhang, Fax; LLH-2736): dieselbe Lesart als Blöcke mit fetten
//!   und normalen Läufen, die `pdf` setzt.
//!
//! Die Nachforderung ist reiner Text, den der Hub Zeile für Zeile baut ([`ist_markdown`]); sie
//! geht weiter, wie sie ist. Der Fuß ([`nachricht::ohne_fuss`]: Signaturtrenner, Einsatz,
//! Absender, Sendezeit) ist ebenso reiner Text und wird nie als Markdown gelesen. Zeilen bleiben
//! in beiden Formen Zeilen (ein weicher Umbruch wird hart), wie im Klartext der Mail.

use pulldown_cmark::{CowStr, Event, Options, Parser, Tag, TagEnd};

use super::nachricht;
use super::QuelleArt;

/// Ob der Inhalt eines Versands dieser Quelle Markdown ist.
pub fn ist_markdown(quelle: QuelleArt) -> bool {
    match quelle {
        QuelleArt::Lagebericht | QuelleArt::Befehl => true,
        QuelleArt::Nachforderung => false,
    }
}

/// Der Inhalt ohne Markdown-Zeichen, samt Fuß; bei einer Quelle ohne Markdown der Inhalt selbst.
pub fn klartext(quelle: QuelleArt, inhalt: &str) -> String {
    if !ist_markdown(quelle) {
        return inhalt.to_string();
    }
    let (text, fuss) = teile(inhalt);
    let mut out = klartext_aus(text);
    if let Some(fuss) = fuss {
        out.push_str("\n\n");
        out.push_str(fuss);
        out.push('\n');
    }
    out
}

/// Das HTML eines Markdown-Inhalts samt Fuß (Fuß als maskierter Text mit Zeilenumbrüchen).
pub fn html(inhalt: &str) -> String {
    let (text, fuss) = teile(inhalt);
    let mut out = String::new();
    pulldown_cmark::html::push_html(&mut out, gefiltert(text).into_iter());
    if let Some(fuss) = fuss {
        let zeilen: Vec<String> = fuss.lines().map(maskiert).collect();
        out.push_str("<p>");
        out.push_str(&zeilen.join("<br>"));
        out.push_str("</p>\n");
    }
    out
}

/// Maskiert die Zeichen mit Bedeutung in HTML.
pub fn maskiert(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            c => out.push(c),
        }
    }
    out
}

/// Text und Fuß (ohne die Leerzeile davor, ohne Zeilenende danach).
fn teile(inhalt: &str) -> (&str, Option<&str>) {
    let text = nachricht::ohne_fuss(inhalt);
    let fuss = inhalt[text.len()..].trim_matches('\n');
    (text, (!fuss.is_empty()).then_some(fuss))
}

/// GFM wie in der App (`remark-gfm`): Tabellen, Durchgestrichen, Aufgabenlisten.
fn optionen() -> Options {
    Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH | Options::ENABLE_TASKLISTS
}

/// Die Ereignisse des Markdowns ohne Link, Bild und Roh-HTML (siehe Moduldoku): was übrig
/// bleibt, ist Auszeichnung des Markdowns selbst und Text, den `push_html` maskiert.
fn gefiltert(md: &str) -> Vec<Event<'_>> {
    let mut out: Vec<Event<'_>> = Vec::new();
    // Ziel und bisheriger Text des offenen Links.
    let mut link: Option<(CowStr<'_>, String)> = None;
    // Alt-Text des offenen Bildes (alles darin ist Alt-Text).
    let mut bild: Option<String> = None;
    let mut html_zeilen = 0_usize;
    for ev in Parser::new_ext(md, optionen()) {
        if let Some(alt) = bild.as_mut() {
            match ev {
                Event::End(TagEnd::Image) => {
                    let alt = bild.take().unwrap_or_default();
                    let alt = alt.trim();
                    if !alt.is_empty() {
                        let t = format!("Bild: {alt}");
                        if let Some((_, linktext)) = link.as_mut() {
                            linktext.push_str(&t);
                        }
                        out.push(Event::Text(t.into()));
                    }
                }
                Event::Text(t) | Event::Code(t) | Event::InlineHtml(t) | Event::Html(t) => {
                    alt.push_str(&t)
                }
                Event::SoftBreak | Event::HardBreak => alt.push(' '),
                _ => {}
            }
            continue;
        }
        match ev {
            Event::Start(Tag::Link { dest_url, .. }) => link = Some((dest_url, String::new())),
            Event::End(TagEnd::Link) => {
                if let Some((ziel, text)) = link.take() {
                    let ziel = ziel.trim();
                    let text = text.trim();
                    if text.is_empty() {
                        out.push(Event::Text(ziel.to_string().into()));
                    } else if text != ziel && !ziel.is_empty() {
                        out.push(Event::Text(format!(" ({ziel})").into()));
                    }
                }
            }
            Event::Start(Tag::Image { .. }) => bild = Some(String::new()),
            Event::Start(Tag::HtmlBlock) => {
                html_zeilen = 0;
                out.push(Event::Start(Tag::Paragraph));
            }
            Event::End(TagEnd::HtmlBlock) => out.push(Event::End(TagEnd::Paragraph)),
            Event::Html(t) => {
                if html_zeilen > 0 {
                    out.push(Event::HardBreak);
                }
                html_zeilen += 1;
                out.push(Event::Text(
                    t.trim_end_matches(['\n', '\r']).to_string().into(),
                ));
            }
            Event::InlineHtml(t) => {
                if let Some((_, linktext)) = link.as_mut() {
                    linktext.push_str(&t);
                }
                out.push(Event::Text(t));
            }
            Event::Text(t) => {
                if let Some((_, linktext)) = link.as_mut() {
                    linktext.push_str(&t);
                }
                out.push(Event::Text(t));
            }
            Event::Code(t) => {
                if let Some((_, linktext)) = link.as_mut() {
                    linktext.push_str(&t);
                }
                out.push(Event::Code(t));
            }
            Event::SoftBreak => out.push(Event::HardBreak),
            Event::TaskListMarker(erledigt) => {
                out.push(Event::Text(if erledigt { "[x] " } else { "[ ] " }.into()))
            }
            // Fußnoten, Formeln, Metadaten und Definitionslisten sind nicht eingeschaltet; käme
            // trotzdem etwas, bliebe sein Text (ein unbekanntes Ereignis fällt nicht still weg).
            Event::FootnoteReference(t) | Event::InlineMath(t) | Event::DisplayMath(t) => {
                out.push(Event::Text(t))
            }
            anders => out.push(anders),
        }
    }
    out
}

/// Klartext aus Markdown: Blöcke durch Leerzeilen getrennt, Listenpunkte mit „–“ bzw. Nummer,
/// Tabellenzellen mit „ | “, Hervorhebungen ohne Zeichen.
fn klartext_aus(md: &str) -> String {
    let mut out = String::new();
    // Je offener Liste der nächste Zähler (`None`: ungeordnet).
    let mut listen: Vec<Option<u64>> = Vec::new();
    let mut zeile: Vec<String> = Vec::new();
    let mut zelle: Option<String> = None;
    let schreibe = |out: &mut String, zelle: &mut Option<String>, t: &str| match zelle {
        Some(z) => z.push_str(t),
        None => out.push_str(t),
    };
    for ev in gefiltert(md) {
        match ev {
            Event::Text(t) | Event::Code(t) => schreibe(&mut out, &mut zelle, &t),
            Event::HardBreak => {
                if zelle.is_some() {
                    schreibe(&mut out, &mut zelle, " ");
                } else {
                    out.push('\n');
                    out.push_str(&"  ".repeat(listen.len()));
                }
            }
            Event::Rule => {
                absatz_ende(&mut out);
                out.push_str("———\n\n");
            }
            Event::Start(Tag::List(start)) => {
                if !listen.is_empty() && !out.ends_with('\n') {
                    out.push('\n');
                }
                listen.push(start);
            }
            Event::End(TagEnd::List(_)) => {
                listen.pop();
                if listen.is_empty() {
                    absatz_ende(&mut out);
                }
            }
            Event::Start(Tag::Item) => {
                let tiefe = listen.len().saturating_sub(1);
                out.push_str(&"  ".repeat(tiefe));
                match listen.last_mut() {
                    Some(Some(n)) => {
                        out.push_str(&format!("{n}. "));
                        *n += 1;
                    }
                    _ => out.push_str("– "),
                }
            }
            Event::End(TagEnd::Item) => {
                if !out.ends_with('\n') {
                    out.push('\n');
                }
            }
            Event::End(TagEnd::Paragraph) => {
                if listen.is_empty() {
                    absatz_ende(&mut out);
                } else if !out.ends_with('\n') {
                    out.push('\n');
                }
            }
            Event::End(
                TagEnd::Heading(_) | TagEnd::CodeBlock | TagEnd::BlockQuote(_) | TagEnd::Table,
            ) => absatz_ende(&mut out),
            Event::Start(Tag::TableCell) => zelle = Some(String::new()),
            Event::End(TagEnd::TableCell) => zeile.push(zelle.take().unwrap_or_default()),
            Event::End(TagEnd::TableHead | TagEnd::TableRow) => {
                out.push_str(&zeile.join(" | "));
                out.push('\n');
                zeile.clear();
            }
            _ => {}
        }
    }
    let zeilen: Vec<&str> = out.lines().map(str::trim_end).collect();
    let mut text = zeilen.join("\n");
    while text.contains("\n\n\n") {
        text = text.replace("\n\n\n", "\n\n");
    }
    text.trim().to_string()
}

/// Schließt einen Block mit einer Leerzeile ab.
fn absatz_ende(out: &mut String) {
    if out.is_empty() {
        return;
    }
    while !out.ends_with("\n\n") {
        out.push('\n');
    }
}

/// Ein Stück Text in einer Schrift (für den Satz des PDFs).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Lauf {
    pub text: String,
    pub fett: bool,
}

/// Wie ein Block im PDF steht.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BlockArt {
    /// Überschrift der Ebene 1 bis 6.
    Ueberschrift(u8),
    /// Absatz, um `einzug` Stufen eingerückt (Absatz in einem Listenpunkt, Zitat).
    Absatz { einzug: usize },
    /// Listenpunkt mit Marke („–“ oder „3.“) auf Stufe `einzug`; der Text hängt hinter der Marke.
    Punkt { einzug: usize, marke: String },
    /// Eine Tabellenzeile, Zellen getrennt mit „ | “ wie im Klartext.
    Tabellenzeile,
    /// Trennlinie.
    Linie,
    /// Der Fuß des Schnappschusses: reiner Text, nie als Markdown gelesen.
    Fuss,
}

/// Ein Block des Satzes: seine Art und seine Zeilen (harte Umbrüche), jede aus Läufen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Block {
    pub art: BlockArt,
    pub zeilen: Vec<Vec<Lauf>>,
}

impl Block {
    fn neu(art: BlockArt) -> Self {
        Block {
            art,
            zeilen: vec![Vec::new()],
        }
    }

    fn schreibe(&mut self, text: &str, fett: bool) {
        if text.is_empty() {
            return;
        }
        let zeile = self.zeilen.last_mut().expect("eine Zeile");
        match zeile.last_mut() {
            Some(l) if l.fett == fett => l.text.push_str(text),
            _ => zeile.push(Lauf {
                text: text.to_string(),
                fett,
            }),
        }
    }

    fn ist_leer(&self) -> bool {
        self.zeilen
            .iter()
            .all(|z| z.iter().all(|l| l.text.is_empty()))
    }
}

/// Die Blöcke eines Markdown-Inhalts samt Fuß für den Satz des PDFs (LLH-2736): dieselbe Lesart
/// wie [`html`] und [`klartext`] (Links „Text (Adresse)“, Bilder „Bild: Alt-Text“, Roh-HTML als
/// Text), Überschriften und `**fett**` als fette Läufe, Kursiv und Durchgestrichen ohne Zeichen.
pub fn bloecke(inhalt: &str) -> Vec<Block> {
    let (text, fuss) = teile(inhalt);
    let mut out: Vec<Block> = Vec::new();
    let mut offen: Option<Block> = None;
    let abschliessen = |out: &mut Vec<Block>, offen: &mut Option<Block>| {
        if let Some(b) = offen.take() {
            if !b.ist_leer() {
                let mut b = b;
                // Ein Umbruch am Ende eines Blocks ergäbe eine leere Zeile.
                while b.zeilen.len() > 1 && b.zeilen.last().is_some_and(Vec::is_empty) {
                    b.zeilen.pop();
                }
                out.push(b);
            }
        }
    };
    // Je offener Liste der nächste Zähler (`None`: ungeordnet).
    let mut listen: Vec<Option<u64>> = Vec::new();
    let mut zitate = 0_usize;
    let mut fett = 0_usize;
    let mut ueberschrift = false;
    let mut tabellenkopf = false;
    let mut erste_zelle = true;
    // Ob der offene Block der eben begonnene Listenpunkt ist, der seinen ersten Text noch erwartet.
    let mut punkt_wartet = false;
    for ev in gefiltert(text) {
        let einzug = listen.len() + zitate;
        match ev {
            Event::Start(Tag::Heading { level, .. }) => {
                abschliessen(&mut out, &mut offen);
                offen = Some(Block::neu(BlockArt::Ueberschrift(level as u8)));
                ueberschrift = true;
            }
            Event::End(TagEnd::Heading(_)) => {
                ueberschrift = false;
                abschliessen(&mut out, &mut offen);
            }
            Event::Start(Tag::Paragraph | Tag::CodeBlock(_)) => {
                if punkt_wartet {
                    punkt_wartet = false;
                } else {
                    abschliessen(&mut out, &mut offen);
                    offen = Some(Block::neu(BlockArt::Absatz { einzug }));
                }
            }
            Event::End(TagEnd::Paragraph | TagEnd::CodeBlock) => abschliessen(&mut out, &mut offen),
            Event::Start(Tag::BlockQuote(_)) => {
                abschliessen(&mut out, &mut offen);
                zitate += 1;
            }
            Event::End(TagEnd::BlockQuote(_)) => {
                abschliessen(&mut out, &mut offen);
                zitate = zitate.saturating_sub(1);
            }
            Event::Start(Tag::List(start)) => {
                abschliessen(&mut out, &mut offen);
                punkt_wartet = false;
                listen.push(start);
            }
            Event::End(TagEnd::List(_)) => {
                abschliessen(&mut out, &mut offen);
                listen.pop();
            }
            Event::Start(Tag::Item) => {
                abschliessen(&mut out, &mut offen);
                let marke = match listen.last_mut() {
                    Some(Some(n)) => {
                        let m = format!("{n}.");
                        *n += 1;
                        m
                    }
                    _ => "–".to_string(),
                };
                offen = Some(Block::neu(BlockArt::Punkt {
                    einzug: einzug.saturating_sub(1),
                    marke,
                }));
                punkt_wartet = true;
            }
            Event::End(TagEnd::Item) => {
                punkt_wartet = false;
                abschliessen(&mut out, &mut offen);
            }
            Event::Start(Tag::Strong) => fett += 1,
            Event::End(TagEnd::Strong) => fett = fett.saturating_sub(1),
            Event::Start(Tag::TableHead) => {
                abschliessen(&mut out, &mut offen);
                tabellenkopf = true;
                erste_zelle = true;
                offen = Some(Block::neu(BlockArt::Tabellenzeile));
            }
            Event::Start(Tag::TableRow) => {
                abschliessen(&mut out, &mut offen);
                erste_zelle = true;
                offen = Some(Block::neu(BlockArt::Tabellenzeile));
            }
            Event::Start(Tag::TableCell) => {
                if !erste_zelle {
                    if let Some(b) = offen.as_mut() {
                        b.schreibe(" | ", tabellenkopf);
                    }
                }
                erste_zelle = false;
            }
            Event::End(TagEnd::TableHead) => {
                tabellenkopf = false;
                abschliessen(&mut out, &mut offen);
            }
            Event::End(TagEnd::TableRow) => abschliessen(&mut out, &mut offen),
            Event::Rule => {
                abschliessen(&mut out, &mut offen);
                out.push(Block {
                    art: BlockArt::Linie,
                    zeilen: Vec::new(),
                });
            }
            Event::HardBreak => {
                if let Some(b) = offen.as_mut() {
                    b.zeilen.push(Vec::new());
                }
            }
            Event::Text(t) | Event::Code(t) => {
                punkt_wartet = false;
                let b = offen.get_or_insert_with(|| Block::neu(BlockArt::Absatz { einzug }));
                let dick = ueberschrift || tabellenkopf || fett > 0;
                // Ein Codeblock bringt seine Zeilen als Text mit Zeilenende.
                let mut teile = t.split('\n').peekable();
                while let Some(teil) = teile.next() {
                    b.schreibe(teil, dick);
                    if teile.peek().is_some() {
                        b.zeilen.push(Vec::new());
                    }
                }
            }
            _ => {}
        }
    }
    abschliessen(&mut out, &mut offen);
    if let Some(fuss) = fuss {
        out.push(Block {
            art: BlockArt::Fuss,
            zeilen: fuss
                .lines()
                .map(|z| {
                    vec![Lauf {
                        text: z.to_string(),
                        fett: false,
                    }]
                })
                .collect(),
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Ein Lagebericht, wie `render_snapshot` ihn baut, mit Fuß aus `nachricht::mit_fuss`.
    const LAGEBERICHT: &str = "# Lagebericht\n\n_Zeitstand: 28.12.2026 18:00_\n\n\
        ## Lageentwicklung\n**Stand:** Pegel steigt\n- Damm hält\n- Keller *voll*\n\n\
        ## Maßnahmen\n_(keine Angabe)_\n\n## Verteiler\n- Leitstelle\n- Stab\n\n\
        -- \nÜBUNG – Starkregen Musterstadt\nS2 (Lage)\nGesendet mit Lifeline Hub, 28.12.2026 18:05\n";

    #[test]
    fn lagebericht_als_html_mit_ueberschriften_und_fett() {
        let h = html(LAGEBERICHT);
        assert!(h.contains("<h1>Lagebericht</h1>"), "{h}");
        assert!(h.contains("<h2>Lageentwicklung</h2>"), "{h}");
        assert!(h.contains("<strong>Stand:</strong> Pegel steigt"), "{h}");
        assert!(h.contains("<li>Keller <em>voll</em></li>"), "{h}");
        assert!(h.contains("<em>(keine Angabe)</em>"), "{h}");
        assert!(h.contains("<em>Zeitstand: 28.12.2026 18:00</em>"), "{h}");
        for zeichen in ["##", "**", "_(", "\n- "] {
            assert!(!h.contains(zeichen), "{zeichen} in {h}");
        }
        assert!(
            h.ends_with(
                "<p>-- <br>ÜBUNG – Starkregen Musterstadt<br>S2 (Lage)<br>\
                 Gesendet mit Lifeline Hub, 28.12.2026 18:05</p>\n"
            ),
            "{h}"
        );
    }

    #[test]
    fn lagebericht_als_klartext_ohne_markdown_zeichen() {
        let k = klartext(QuelleArt::Lagebericht, LAGEBERICHT);
        assert_eq!(
            k,
            "Lagebericht\n\nZeitstand: 28.12.2026 18:00\n\nLageentwicklung\n\n\
             Stand: Pegel steigt\n\n– Damm hält\n– Keller voll\n\nMaßnahmen\n\n(keine Angabe)\n\n\
             Verteiler\n\n– Leitstelle\n– Stab\n\n-- \nÜBUNG – Starkregen Musterstadt\nS2 (Lage)\n\
             Gesendet mit Lifeline Hub, 28.12.2026 18:05\n"
        );
    }

    #[test]
    fn nachforderung_bleibt_wie_sie_ist() {
        let text = "Nachforderung: 2 × RTW\nBegründung: **eilig** <b>\n";
        assert_eq!(klartext(QuelleArt::Nachforderung, text), text);
        assert!(ist_markdown(QuelleArt::Befehl));
        assert!(!ist_markdown(QuelleArt::Nachforderung));
    }

    #[test]
    fn freitext_schleust_kein_html_keinen_link_und_kein_bild_ein() {
        let md = "<script>alert(1)</script>\n\n\
            Text <b>fett</b> <img src=x onerror=alert(1)> <a href=\"https://boese.example\">hier</a>\n\
            [Lagekarte](https://example.org/karte) und [x](javascript:alert(1))\n\
            ![Skizze](https://example.org/s.png) ![](mxc://a/b) <https://example.org/direkt>\n\
            [![Logo](https://e.org/l.png)](https://e.org)\n\n\
            <div onclick=\"x\">\nBlock\n</div>\n";
        let h = html(md);
        for verboten in ["<a", "<img", "<script", "<b>", "<div"] {
            assert!(!h.contains(verboten), "{verboten} in {h}");
        }
        assert!(h.contains("&lt;script&gt;alert(1)&lt;/script&gt;"), "{h}");
        assert!(h.contains("&lt;b&gt;fett&lt;/b&gt;"), "{h}");
        assert!(h.contains("Lagekarte (https://example.org/karte)"), "{h}");
        assert!(h.contains("x (javascript:alert(1))"), "{h}");
        assert!(h.contains("Bild: Skizze"), "{h}");
        assert!(h.contains("https://example.org/direkt"), "{h}");
        assert!(!h.contains("https://example.org/direkt (https"), "{h}");
        assert!(h.contains("Bild: Logo (https://e.org)"), "{h}");
        assert!(!h.contains("mxc://"), "{h}");
        let k = klartext(QuelleArt::Befehl, md);
        assert!(k.contains("Lagekarte (https://example.org/karte)"), "{k}");
        assert!(k.contains("Bild: Skizze"), "{k}");
        assert!(
            k.contains("<b>fett</b>"),
            "Roh-HTML bleibt im Klartext Text: {k}"
        );
    }

    fn lauf(text: &str, fett: bool) -> Lauf {
        Lauf {
            text: text.into(),
            fett,
        }
    }

    /// LLH-2736: die Blöcke fürs PDF.
    #[test]
    fn bloecke_eines_lageberichts() {
        let b = bloecke(LAGEBERICHT);
        let arten: Vec<&BlockArt> = b.iter().map(|b| &b.art).collect();
        assert_eq!(
            arten,
            vec![
                &BlockArt::Ueberschrift(1),
                &BlockArt::Absatz { einzug: 0 },
                &BlockArt::Ueberschrift(2),
                &BlockArt::Absatz { einzug: 0 },
                &BlockArt::Punkt {
                    einzug: 0,
                    marke: "–".into()
                },
                &BlockArt::Punkt {
                    einzug: 0,
                    marke: "–".into()
                },
                &BlockArt::Ueberschrift(2),
                &BlockArt::Absatz { einzug: 0 },
                &BlockArt::Ueberschrift(2),
                &BlockArt::Punkt {
                    einzug: 0,
                    marke: "–".into()
                },
                &BlockArt::Punkt {
                    einzug: 0,
                    marke: "–".into()
                },
                &BlockArt::Fuss,
            ]
        );
        assert_eq!(b[0].zeilen, vec![vec![lauf("Lagebericht", true)]]);
        assert_eq!(
            b[1].zeilen,
            vec![vec![lauf("Zeitstand: 28.12.2026 18:00", false)]]
        );
        assert_eq!(
            b[3].zeilen,
            vec![vec![lauf("Stand:", true), lauf(" Pegel steigt", false)]]
        );
        assert_eq!(b[5].zeilen, vec![vec![lauf("Keller voll", false)]]);
        assert_eq!(b[7].zeilen, vec![vec![lauf("(keine Angabe)", false)]]);
        assert_eq!(
            b[11].zeilen,
            vec![
                vec![lauf("-- ", false)],
                vec![lauf("ÜBUNG – Starkregen Musterstadt", false)],
                vec![lauf("S2 (Lage)", false)],
                vec![lauf("Gesendet mit Lifeline Hub, 28.12.2026 18:05", false)],
            ]
        );
    }

    #[test]
    fn bloecke_mit_nummern_verschachtelung_tabelle_und_umbruch() {
        let md = "1. Erkunden\n2. Sichern\n   - Damm\n\n\
                  | Einheit | Stärke |\n|---|---|\n| 1. Zug | 0/3/12 |\n\n\
                  ---\n\nPegel steigt\nDamm hält\n\n> Zitat\n\n```\na\nb\n```\n";
        let b = bloecke(md);
        let arten: Vec<&BlockArt> = b.iter().map(|b| &b.art).collect();
        assert_eq!(
            arten,
            vec![
                &BlockArt::Punkt {
                    einzug: 0,
                    marke: "1.".into()
                },
                &BlockArt::Punkt {
                    einzug: 0,
                    marke: "2.".into()
                },
                &BlockArt::Punkt {
                    einzug: 1,
                    marke: "–".into()
                },
                &BlockArt::Tabellenzeile,
                &BlockArt::Tabellenzeile,
                &BlockArt::Linie,
                &BlockArt::Absatz { einzug: 0 },
                &BlockArt::Absatz { einzug: 1 },
                &BlockArt::Absatz { einzug: 0 },
            ]
        );
        assert_eq!(
            b[3].zeilen,
            vec![vec![lauf("Einheit | Stärke", true)]],
            "Kopfzeile fett, Trenner in der Kopfschrift"
        );
        assert_eq!(b[4].zeilen, vec![vec![lauf("1. Zug | 0/3/12", false)]]);
        assert_eq!(
            b[6].zeilen,
            vec![
                vec![lauf("Pegel steigt", false)],
                vec![lauf("Damm hält", false)]
            ]
        );
        assert_eq!(
            b[8].zeilen,
            vec![vec![lauf("a", false)], vec![lauf("b", false)]]
        );
    }

    #[test]
    fn bloecke_lockere_liste_mit_zweitem_absatz_haengt_unter_dem_text() {
        let b = bloecke("- Erster\n\n  Zweiter Absatz\n- Nächster\n");
        let arten: Vec<&BlockArt> = b.iter().map(|b| &b.art).collect();
        assert_eq!(
            arten,
            vec![
                &BlockArt::Punkt {
                    einzug: 0,
                    marke: "–".into()
                },
                &BlockArt::Absatz { einzug: 1 },
                &BlockArt::Punkt {
                    einzug: 0,
                    marke: "–".into()
                },
            ]
        );
        assert_eq!(b[0].zeilen, vec![vec![lauf("Erster", false)]]);
    }

    #[test]
    fn zeilen_bleiben_zeilen() {
        let h = html("Pegel steigt\nDamm hält");
        assert_eq!(h, "<p>Pegel steigt<br />\nDamm hält</p>\n");
        assert_eq!(
            klartext(QuelleArt::Lagebericht, "Pegel steigt\nDamm hält"),
            "Pegel steigt\nDamm hält"
        );
    }

    #[test]
    fn tabelle_nummern_und_verschachtelung_im_klartext() {
        let md = "| Einheit | Stärke |\n|---|---|\n| 1. Zug | 0/3/12 |\n\n\
                  1. Erkunden\n2. Sichern\n   - Damm\n- [x] erledigt\n";
        let k = klartext(QuelleArt::Lagebericht, md);
        assert!(k.contains("Einheit | Stärke\n1. Zug | 0/3/12"), "{k}");
        assert!(k.contains("1. Erkunden\n2. Sichern\n  – Damm"), "{k}");
        assert!(k.contains("– [x] erledigt"), "{k}");
        let h = html(md);
        assert!(h.contains("<table>"), "{h}");
        assert!(h.contains("<ol>"), "{h}");
        assert!(!h.contains("<input"), "{h}");
    }
}
