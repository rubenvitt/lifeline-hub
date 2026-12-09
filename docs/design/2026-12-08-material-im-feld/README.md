# Material im Feld am Tablet (08.12.2026)

Entwurf zu LLH-2298 nach der Spec `docs/superpowers/specs/2026-12-08-poya35au-material-im-feld-design.md`
(von Ruben am 08.12.2026 freigegeben, alle zehn Entscheidungen ohne Änderung). Wer Material an der
eigenen UHS oder im eigenen Bereitstellungsraum ausgibt, bucht es am gekoppelten Gerät, mit
Handschuh und auch ohne Netz.

**Stand dieses Ordners:** die Zeichenflächen des Canvas
https://claude.ai/artifact/FowHfJ83N12UcrdUPbSfzm (Artifact-Typ „Design“, Design System „Lifeline
Hub“, Tablet 1280 × 800), Inline-Styles maßgeblich. `gen.py` erzeugt die Flächen aus den Farben von
`../design-system/project/tokens.json` (Ausgabe nach `project/`); Namen und Mengen aus der
Übungslage. Die Schriften lädt der Canvas als Upload; im Repo fallen die Flächen auf die
Systemschrift zurück.

| Datei                 | Zeichenfläche                                         |
| --------------------- | ----------------------------------------------------- |
| `Main.dc.html`        | UHS-Tablet, Reiter „Material“, komfortabel            |
| `Zaehlen.dc.html`     | „Entnehmen“ zählen, Handschuh, Nacht                  |
| `ZaehlenTag.dc.html`  | „Entnehmen“ zählen, Handschuh, Tag                    |
| `Geraet.dc.html`      | Gerät: Status setzen mit stehender Quittung           |
| `OhneNetz.dc.html`    | Ohne Netz: Entnahme vorgemerkt                        |
| `Weitergeben.dc.html` | BR-Tablet: an eine Einheit im Raum weitergeben        |
| `Nachschub.dc.html`   | „Nachschub melden“ mit vorgeschlagenen Posten         |

Umsetzung in Teilen (Unteraufgaben von LLH-2257): LLH-2535 Server-Route `movements` und
Desktop-Dialog, LLH-2536 UHS-Reiter, LLH-2537 BR-Tablet, LLH-2538 Meldungen, LLH-2539 Kapitel.
