# Vorbereitung, Lagebericht, Lagemeldung: Begriffe entwirren (LLH-2293)

Zunder: https://zunder.rubeen.dev/#/aufgabe/j1sp1mu0s2b7rlx5jjxwjesm
Größe: kleine Änderung (Frontend-Texte und ein Anlegeweg, Doku, eine Bereichsregel).
Lösungsweg am 07.12.2026 mit Ruben abgestimmt (Zunder-Rückfrage, alle Empfehlungen gewählt).

## Absicht

Ruben am Kapitel „Lagebild“: Der Knopf der Vorbereitung erzeugt einen „Lagebericht“, obwohl
er nur der Vorbereitung dient; das vermischt beides und degradiert den eigentlichen
Lagebericht. Bestätigt: gemeint ist auf der Seite Lagebesprechung im Paneel „Vorbereitung“ der
Knopf „In Lagebericht übernehmen“.

Heute legt er einen *Freien Bericht* „Vorbereitung Lagebesprechung 1410“ an. Der steht sofort
im Lagebild unter der Kennzahl „Lagebericht“ (jüngster nach Anlage, auch als Entwurf), in der
Vorbereitung unter „Letzter Lagebericht“ und nach Freigabe als „Aktueller Lagevortrag“ der
Übersicht. Dazu nennt das Lagebild für Externe die Zusammenfassung des freigegebenen
Lagevortrags „Lagemeldung“, obwohl eine Lagemeldung eine eingehende Meldung ist.

## Begriffe (gelten danach überall)

- **Lagemeldung:** eine Meldung der Art „Lagemeldung“, eingehend oder nach außen; Modul
  Lagemeldungen. (Bei der Umsetzung berichtigt: „eingehend“ allein war zu eng, das Kapitel
  `lagemeldungen` kennt beide Richtungen.)
- **Lagebericht:** Dokument der eigenen Führung, das die Lage zu einem Zeitstand festhält; mit
  der Freigabe gilt er und steht im ETB. Modul Lageberichte.
- **Lagevortrag:** ein Lagebericht nach der Vorlage für die Lagebesprechung (zur Information
  oder zur Entscheidung).
- **Vorbereitung:** der laufende Stand der Kennzahlen zur nächsten Lagebesprechung auf der
  Seite Lagebesprechung; kein Dokument, nichts wird gespeichert.

## Ziele

1. Kein Schirm nennt die Vorbereitung „Lagebericht“; die Vorbereitung erzeugt keinen eigenen
   Bericht mehr.
2. Die vier Begriffe sind in der Doku genau einmal erklärt und überall gleich verwendet.
3. Das Lagebild für Externe nennt den Lagebericht „Lagebericht“.

## Nicht-Ziele

- Freie Berichte aus Kräfteübersicht, Funkplan, Führungsorganisation und Meldebild zählen
  weiter als „aktueller Lagebericht“ bzw. „Aktueller Lagevortrag“ (Nachzug-Aufgabe, Rubens
  Wahl). Ihre Knöpfe „In Lagebericht übernehmen“ bleiben.
- Keine Umbenennung von Wire-Feldern, Vorlagen-Schlüsseln, Routen oder Modul-Keys
  (`lagemeldung` im Extern-DTO, Vorlage `lagebericht` bleiben; `AGENTS.md`, „Grenzwerte
  bleiben“).
- Kein Umbau der Vorbereitung selbst (Zeilen, Quellen, Großbild).

## Anti-Ziele

- Ein zweiter Weg, einen Lagevortrag zu füllen: der Knopf darf keinen eigenen Wortlaut bauen,
  sondern nimmt genau den Startinhalt von „Neuer Lagevortrag“ (`lageberichte/startinhalt.ts`,
  `frontend/src/entwurf/AGENTS.md`, „Mehrere Abschnitte in einem Schritt“).

## Ansätze

- **a — „Lagevortrag anlegen“ (gewählt):** Der Knopf legt einen Lagevortrag zur Information mit
  Startinhalt aus den Modulen an und öffnet ihn, wie „Neuer Lagevortrag“ in den Lageberichten.
  Die Vorbereitung führt in das eigentliche Dokument. Preis: die Kennzahlenliste der
  Vorbereitung wird nicht mehr als eigener Text festgehalten; der Lagevortrag bringt seine
  eigenen Übernahmen (Gefahren-/Schadenlage, Eigene Lage, Lageentwicklung, Probleme).
- b — Knopf umbenennen, Freier Bericht bleibt: löst die Vermischung nicht, der Bericht zählt
  weiter als Lagebericht.
- c — Knopf streichen: verliert den kurzen Weg von der Besprechung zum Vortrag.

## Entwurf

**Gemeinsamer Anlegeweg.** Die Mutation der Lageberichte-Seite (`titelVorschlag` +
`loadStartinhalt` + `legeLageberichtAn`) wandert in eine Funktion unter `lageberichte/`, etwa
`legeLagevortragAn(qc, einsatzId, vorlage, ausLagebild, konventionen)`; die Seite und das
Paneel rufen nur sie (ein Wortlaut, ein Titel). Der Titel folgt `titelVorschlag`
(„Lageüberblick 1410“), nicht mehr „Vorbereitung Lagebesprechung …“.

**Paneel Vorbereitung** (`lagebesprechung/VorbereitungPaneel.tsx`):
- Knopf „Lagevortrag anlegen“; sichtbar wie bisher nur mit Schreibrecht im Einsatz und Modul
  Lageberichte frei. Ein Klick ist ein POST, danach öffnet der Entwurf.
- Er sperrt nicht mehr, solange Zeilen der Vorbereitung laden (der Startinhalt lädt selbst);
  gegen Doppelklick bleibt `loading`/`isPending`.
- Fehlerhinweis „Lagevortrag nicht angelegt“.
- `vorbereitungMarkdown` entfällt samt Tests, falls sonst ungenutzt.

**Lagebild für Externe:** Paneel-Titel und Fehlwort („nicht übertragen“) „Lagebericht“
(`extern/LagebildExternPage.tsx`); Stufeninhalt in den Einsatz-Einstellungen
„Zahlen, Unfallhilfsstellen, Karte, Lagebericht“ (`pages/einstellungen/EinsatzLagebildExtern.tsx`);
der Rust-Doku-Kommentar in `src/lagebild_extern/mod.rs` zieht mit.

**Doku:**
- `lageberichte.md`, Überblick: ein Abschnitt „Lagemeldung, Lagebericht, Lagevortrag,
  Vorbereitung“ mit den vier Erklärungen oben. Das ist die eine Stelle.
- `lagebesprechung.md`: Ablauf „Lagevortrag anlegen“ statt „In Lagebericht übernehmen“, Rechte
  und „Vorbereitung“-Abschnitt nachziehen, Verweis auf die Begriffe.
- `lagebild.md`, `lagebild-extern.md`, `lagemeldungen.md`: eigene Begriffserklärungen durch
  Verweis ersetzen; `lagebild-extern.md` spricht vom Paneel „Lagebericht“.
- Bilder: `lagebesprechung/vorbereitung.png` und das Extern-Bild neu aus dem Bildlauf, sofern
  sie den Knopf bzw. das Paneel zeigen (`docs/anwender/AGENTS.md`).

**Regeln:** `frontend/src/lagebesprechung/AGENTS.md`, „Vorbereitung der Lagebesprechung“: statt
„ein fester Stand nur über ‚In Lagebericht übernehmen‘“ gilt „die Vorbereitung speichert
nichts; ‚Lagevortrag anlegen‘ legt über den gemeinsamen Anlegeweg der Lageberichte einen
Lagevortrag zur Information an“. `frontend/src/druck/AGENTS.md` (LFH-548) bleibt für die übrigen
Knöpfe gültig; prüfen, ob die Vorbereitung dort genannt ist.

**Tests:** `LagebesprechungPage.test.tsx` (ein POST mit Vorlage `lagebericht` und Startinhalt,
Navigation in den Entwurf, kein Knopf ohne Recht/Modul), `LagebildExternPage.test.tsx`,
e2e `lagebesprechung.spec.ts`, `lagebesprechung-vorbereitung.spec.ts` und die Doku-Bildläufe
auf die neuen Namen.

## Dem Bauenden überlassen

Name und genaue Signatur des gemeinsamen Anlegewegs; ob `vorbereitungMarkdown` ganz entfällt
(nur wenn keine andere Stelle ihn nutzt); Wortlaut der Doku innerhalb der Begriffe oben.
