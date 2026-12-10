# Taktische Zeichen setzen (10.12.2026)

Entwurf zu LLH-2304 nach der Spec
`docs/superpowers/specs/2026-12-10-o7ixajm2-zeichen-setzen-design.md`. Drei Abläufe zum Setzen
freier taktischer Zeichen an der Lagekarte, ein gemeinsamer Wortkatalog, Stempel bis „Fertig“.

**Stand dieses Ordners:** die Zeichenflächen des Canvas https://claude.ai/artifact/LMihRAnYDxM18v1WJJr3mf im Format des Artifact-Typs „Design“ (Design System
„Lifeline Hub“), Inline-Styles maßgeblich. `gen.mjs` erzeugt sie mit den Farben aus
`../design-system/project/tokens.json` nach `project/`; die Zeichen in `zeichen.json` sind echte
Zeichnungen von `@einsatzzeichen` 7.0.0 über `fachobjektZeichen` (`renderSvg`). `bilder/` hält
die PNG-Aufnahmen der Flächen (Chromium, Faktor 1).

| Datei                     | Zeichenfläche                                               |
| ------------------------- | ----------------------------------------------------------- |
| `A1-Schnellwahl`          | A · Schnellwahl am Kartenknopf, Suche „rtw“, Fükw, Nacht     |
| `A2-Stempel`              | A · Stempel aktiv, zwei RTW gesetzt, Fükw, Nacht             |
| `A3-Eigenschaften`        | A · Danach beschreiben in „Auswahl“, Fükw, Nacht             |
| `A4-SchnellwahlTag`       | A · Schnellwahl ohne Begriff (Zuletzt, Angeheftet), Tag      |
| `B1-OrtZuerst`            | B · Langer Druck, Schnellwahl am Punkt, Tablet, Handschuh    |
| `B2-Handy`                | B · Blatt von unten, Handy 390 × 844                         |
| `C1-Stempelleiste`        | C · Feste Stempelleiste am Kartenrand, Tablet, Handschuh     |
| `K1-Baukasten`            | Allen gemeinsam · „Eigenes Zeichen“ in Wörtern               |
| `V-Griffe`                | Vergleich der Griffe je Fall und Variante                    |

Die gelben Notizen auf den Flächen sind Erläuterung, nicht Oberfläche.
