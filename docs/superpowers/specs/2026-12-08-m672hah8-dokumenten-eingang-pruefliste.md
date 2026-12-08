# LLH-2292 · Prüfliste Einsatztauglichkeit — Dokumenten-Eingang

| Angabe | Wert |
| --- | --- |
| Routen | `/einsaetze/:id/dokumente` (Fläche „Eingang“, „In den Eingang legen“, „Meine Eingänge“, Vollbild „QR-Code für Externe“) · `/eingang#<code>` (Seite für Externe, neu) |
| Stand | Branch `claude/project-thread-uj7t0o` |
| Zielkontext | Fükw für Eingang und QR-Anzeige (die Anzeige auf einem Bildschirm, den Externe sehen); mobil (~390 px) für `/eingang` |
| Nicht enthalten | Vorschau mehrerer Seiten eines PDFs im Eingang; Übernehmen mehrerer Eingänge auf einmal |

## Nachweise

| Nachweis | Ergebnis |
| --- | --- |
| `e2e/dokument-eingang.spec.ts` | QR-Anzeige öffnen, Code aus der Antwort, Externer ohne Sitzung sendet ein Foto, die Anzeige zeigt „Eingegangen (1)“, nach „Schließen“ Übernehmen als Foto; unbekannter Code zeigt den Hinweis |
| Vitest | `DokumentEingang.test.tsx`, `QrAnzeige.test.tsx`, `DokumentEingangPage.test.tsx`, `dokumentEingang.test.ts`, `dauer.test.ts` (`restMinSek`) und alle Wächter grün |
| Skill `verify` | Führung, Übernehmen, QR-Anzeige, Mitarbeit und `/eingang` am Handy angesehen, ohne Konsolenfehler und ohne 5xx |
| Doku-Bilder | `dokumente/eingang.png`, `dateien-von-externen/qr-anzeige.png`, `extern-senden.png`, hell und dunkel |

## Kriterien

| Nr. | Kriterium | Verdikt | Beleg / Begründung | Zielticket |
| --- | --- | --- | --- | --- |
| 1 | **Treffläche** | **erfüllt** | Nur antd-`Button`; `/eingang` in `size="large"` für Daumen und Handschuh | — |
| 2 | **Handschuh-Modus** | **erfüllt** | Die Knöpfe folgen der Dichtestufe der App; `/eingang` hat keine Dichtestufe, alle Knöpfe sind dort groß | — |
| 3 | **Rückmeldung vor der Serverantwort** | **erfüllt** | Upload je Datei mit Fortschritt; Übernehmen, Verwerfen, Schließen und Sperren zeigen `loading` | — |
| 4 | **Kritische Aktion hat eine zweite Handlung** | **erfüllt** | „Verwerfen“ fragt nach („Eingang verwerfen?“); „Sperren“ ist eine eigene, rote Handlung neben „Schließen“ | — |
| 5 | **Kontrast in beiden Modi** | **erfüllt** `[abgeleitet]` | Farben nur aus den Rollen (Wächter `rollen`/`cssFarbquelle`); der QR-Code steht in beiden Modi auf weißer Ruhezone (`marginSize 4`). Nicht im Browser gemessen | — |
| 6 | **Kein Status allein über Farbe** | **erfüllt** | Stand der eigenen Eingänge als Wort („offen“, „übernommen“, „verworfen“); gesperrter QR-Knopf mit sichtbarem Grund daneben („nur über HTTPS“), ausführlich im `title` und in der Anwenderdoku | — |
| 7 | **Eine Farbe = eine Bedeutung** | **erfüllt** | Blau für „Übernehmen“, Rot nur für „Verwerfen“ und „Sperren“ | — |
| 8 | **Helligkeits-/Kontrastregler** | **offen → LFH-397** | App-weite Lücke, unverändert | LFH-397 |
| 9 | **Kritische Anzeigen im Blickfeld** | **erfüllt** | Offene Eingänge stehen über der Liste, mit Zahl im Titel; die QR-Anzeige zeigt die Restzeit und das Ende („Anzeige beendet“) groß | — |
| 10 | **Alarmbudget** | **nicht anwendbar** | Keine Alarme | — |
| 11 | **Warnverhalten** | **nicht anwendbar** | Kein Blinken, kein Ton | — |
| 12 | **Kein Sprung unter dem Cursor** | **erfüllt** `[benannt]` | Die Knöpfe des Eingangs selbst bewegen sich nur durch eigene Handlungen. **Benannt:** ein live eingehender Eingang schiebt die Dokumentenliste darunter um eine Zeile, beim ersten offenen Eingang erscheint die ganze Fläche. Nicht gemessen | — |
| 13 | **Fokus nie verdeckt** | **erfüllt** | Keine schwebenden Elemente; die QR-Anzeige ist ein Dialog mit eigenem Fuß | — |
| 14 | **Tabellenseite vollständig** | **nicht anwendbar** | Der Eingang ist eine Liste von Zeilen, die Tabelle der Dokumente ist unverändert | — |
| 15 | **Erfassungsmaske vollständig** | **erfüllt** | „In den Eingang legen“ über `ErfassungsModal` (Verb im Wächter `erfassungsVerb`); `/eingang` mit Pflichtfeldern Name und Stelle (`pflicht`), Grenzen 80/500 Zeichen wie der Server | — |

**Bilanz:** 11 erfüllt · 1 offen · 3 nicht anwendbar.
