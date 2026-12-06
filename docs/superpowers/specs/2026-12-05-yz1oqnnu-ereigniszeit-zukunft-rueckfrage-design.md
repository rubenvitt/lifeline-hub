# Ereigniszeit in der Zukunft: Rückfrage in den übrigen Formularen (LLH-2468)

Zunder: https://zunder.rubeen.dev/#/aufgabe/yz1oqnnubxl160galrqp573r
Route: `entwurf` (E1: Sonderfälle Lagebericht, Alarmzeit, Klappteile; E2: Regel in
`frontend/AGENTS.md`). Lösungsweg abgestimmt am 05.12.2026 (Rückfrage in Zunder, alle vier
Empfehlungen gewählt).

## Warum

Seit LLH-2426 bleibt eine Uhrzeit im Ereignisfeld, die bis 60 min voraus liegt, heute; das Feld
nennt die Zukunft in Achtung („in 10 min“). Speichern geht in den meisten Formularen aber ohne
Nachfrage durch. Wer „1830“ meint und „1930“ tippt, legt eine Meldung, einen Auftrag oder eine
Alarmzeit mit einer Zeit an, die es noch nicht gab, und merkt es erst in der Zeitachse. Im ETB und
beim Einsatzleiter „seit“ fragt die App schon einmal nach (LLH-2276, Sorte „Ungewöhnlich“). Diese
Aufgabe zieht die übrigen Formulare nach.

## Ziele

- Jedes Formular mit einem Ereignis-Zeitfeld ohne harte Grenze fragt bei einer Zeit mehr als
  60 s nach der Serveruhr (`zukunftGrund`, `ZUKUNFT_TOLERANZ_S`) **einmal** nach: Grund am Feld
  in Achtung, erster Druck sendet nicht und setzt den Fokus aufs Feld, Knopf „Trotzdem <Verb>“,
  zweiter Druck sendet. Die Bestätigung gilt nur für diesen Wert.
- Die Zukunft steht nicht doppelt: wo das Formular den Grund nennt, trägt das Zeitfeld
  `ohneZukunftHinweis`.
- Der Grund ist sichtbar, wenn der erste Druck nicht sendet, auch wenn das Feld in einem
  zugeklappten Bereich liegt.
- Der Hauptknopf rutscht nicht weg, wenn man vom Zeitfeld direkt auf ihn klickt.

## Nicht-Ziele

- Keine neue Sperre und keine gelockerte: Betreuung (`keineZukunftstage`, Server
  `meldezeitpunkt`), Personendaten „vermisst seit“ und Lagedaten (harte 5-min-Grenze wie der
  Server), Kräfte-Zeitachse und Übergabe bleiben, wie sie sind.
- Nichts am Backend: keins der betroffenen Formulare wird dort auf die Zukunft geprüft, und die
  Rückfrage ist reine Bedienung.
- Fristfelder und Felder ohne Art (Planung, „Gültig ab“) fragen nicht.
- LLH-2469 (Spiegelfall im Fristfeld) ist eigene Aufgabe.

## Anti-Ziele

- Kein Rot, kein Modal für die Rückfrage (außer dem schon bestehenden Freigabe-Dialog des
  Lageberichts), keine Sperre.
- Kein zweites Nachfragen für denselben Wert, kein Nachfragen bei unverändertem Wert in
  Bearbeiten-Formularen (`InlineAngabe` fragt nur beim Speichern eines geänderten Werts).

## Ansätze

Abgestimmt am Phase-1-Checkpoint; je offener Punkt die gewählte Variante zuerst.

1. **Lagebericht „Zeitstand“** — das Feld speichert beim Verlassen automatisch (Verlustschutz).
   - **Gewählt: beim Freigeben fragen.** Der Hinweis „in 25 min“ am Feld bleibt (das Feld ist
     die einzige Stelle, die die Zukunft im Entwurf nennt, also kein `ohneZukunftHinweis`). Der
     vorhandene Freigabe-Dialog nennt zusätzlich den Grund in Achtung und sein Knopf heißt
     „Trotzdem freigeben“. Endgültig wird der Zeitstand erst mit der Freigabe; dort lohnt die
     Rückfrage, und der Dialog ist schon der zweite Druck.
   - Verworfen: nur Hinweis als Ausnahme (lässt das Endgültige unbefragt); Autosave
     zurückhalten (greift in den Verlustschutz ein, ein liegengebliebener Entwurf wäre die
     Folge).
2. **Alarmzeit in der Zukunft** (Einsatz anlegen, Einsatzdaten).
   - **Gewählt: nachfragen.** Vorab geplant wird im Planungsmodul; eine künftige Alarmzeit ist
     eher ein Versehen, bleibt aber möglich.
   - Verworfen: Feld ohne Art (verlöre auch die Deutung „knapp voraus bleibt heute“).
3. **Zeitfeld in zugeklapptem Bereich** (Meldung „Weitere Angaben“, Lagebesprechung, Anruf
   „Anrufer und Uhrzeit“).
   - **Gewählt: Bereich aufklappen.** `ErfassungsFormular` meldet das ungewöhnliche Feld beim
     zurückgehaltenen Druck über denselben Weg wie ein Prüffehler (`onPruefungGescheitert`), das
     Formular klappt auf, gerollt und fokussiert wird nach dem Commit (Mechanik von LLH-1759).
   - Verworfen: Grund zusätzlich über dem Knopf (zweite Stelle für denselben Grund).
4. **Knopf rutscht weg** — `Feld` blendet die Hinweiszeile erst mit dem Grund ein; das Zeitfeld
   übernimmt beim Verlassen, also im Mausdruck auf den Knopf.
   - **Gewählt: Zeile freihalten.** Ein Feld, für das die Hülle eine Prüfung hat, rendert die
     Hinweiszeile immer (wie `PatientenkopfPaneele`, LLH-2423).
   - Verworfen: hinnehmen (der erste Klick ginge verloren, ohne dass man den Grund sieht).

Für die Formulare selbst gibt es keinen konkurrierenden Weg: die Hüllen bringen die Rückfrage als
Angabe je Feld mit (LLH-2425), `InlineAngabe` als Prop `ungewoehnlich` (LLH-2276). Von Hand mit
`useUngewoehnlich` nur dort, wo keine Hülle trägt.

## Entwurf

### Gemeinsamer Baustein

`ereignisZukunft` (neu, `components/ungewoehnlich.tsx` oder `anzeige/zukunftGrund.ts`): die
Prüfung eines Ereignisfelds für `ungewoehnlich.felder`,
`(wert: Dayjs | null | undefined) => zukunftGrund(wert ?? null, serverJetzt())`. Sie verträgt
einen fehlenden Wert. So schreibt kein Formular die Serveruhr-Prüfung selbst.

### Hüllen (`components/Erfassung.tsx`, `components/ungewoehnlich.tsx`, `components/instrument/Feld.tsx`)

- **Aufklappen:** Wird ein Druck zurückgehalten, ruft die Hülle `onPruefungGescheitert` mit dem
  ersten ungewöhnlichen Feld, bevor sie rollt. Der Doc-Kommentar der Prop nennt beide Anlässe.
  Formulare, die damit nur Fehler zählen, prüfen ihre Nutzung (grep).
- **Zeile freihalten:** Der Kontext (`UngewoehnlichFelderProvider`) kennt zusätzlich die Felder
  mit Prüfung. `Feld` (und `DatenfeldEingabe`) rendert für ein solches Feld den Hinweis in einem
  stets vorhandenen Behälter (`data-lfh="hinweis-zeile"`), auch ohne Grund; antds
  `Form.Item`-`extra` hält dann die Zeilenhöhe. Felder ohne Prüfung bleiben unverändert.

### Je Formular

| Formular | Datei | Feld | Weg | Verb |
|---|---|---|---|---|
| Meldung | `meldungen/MeldungFormular.tsx` | `ereigniszeit` | `ungewoehnlich` an der gemeinsamen Hülle (Formular und Modal); `onPruefungGescheitert` öffnet „Weitere Angaben“ schon | erfassen |
| Auftrag | `auftraege/AuftragFormular.tsx` | `erteiltAm` | `ungewoehnlich` nur ohne Berichtigung (dort ist das Feld gesperrt) | erteilen |
| Einsatz anlegen | `pages/EinsaetzePage.tsx` | `begonnen_at` | `ungewoehnlich` am ErfassungsModal | anlegen |
| Einsatzdaten | `pages/EinsatzdatenPage.tsx` (`ZeitpunktAngabe`, Alarmzeit) | — | `InlineAngabe ungewoehnlich` + `ohneZukunftHinweis`, wie `EinsatzleiterAngabe` | speichern (eingebaut) |
| Lagebesprechung | `lagebesprechung/LagebesprechungModal.tsx` | `abgehalten` | `ungewoehnlich`; Collapse „Weitere Angaben“ wird kontrolliert und über `onPruefungGescheitert` geöffnet | abschließen |
| Verpflegung | `verpflegung/VerpflegungDialoge.tsx` (Ausgabe nachtragen) | `zeitpunkt` | `ungewoehnlich` | nachtragen |
| Ablösung: Schicht beginnen | `abloesung/AbloesungDialoge.tsx` | `beginn` | `ungewoehnlich` | beginnen |
| Ablösung: Vollzug | `abloesung/AbloesungDialoge.tsx` | `zeitpunkt` | `ungewoehnlich`, Verb folgt dem Knopf | vollziehen / abziehen |
| Infotelefon | `infotelefon/AnrufErfassung.tsx` | `eingang` | rohes `Form`: `useUngewoehnlich` von Hand im `absenden`; Grund als `extra` am `Feld` in stets vorhandener Zeile; Collapse „Anrufer und Uhrzeit“ kontrolliert, beim zurückgehaltenen Druck auf; Fokus aufs Feld; Knopf `trotzdemText`; nach dem Senden und beim Leeren `zuruecksetzen` | erfassen |
| Fernmeldeskizze | `fernmeldewesen/skizze/Eigenschaftspaneel.tsx` (`ZeitAngabe`, „gez. DTG“) | — | `InlineAngabe ungewoehnlich` + `ohneZukunftHinweis` nur bei `art="ereignis"`; „Gültig ab“ bleibt ohne | speichern (eingebaut) |
| Lagebericht | `pages/LageberichtDetailPage.tsx`, `entwurf/FreigabeDialog.tsx` | `zeitstand` | Freigabe-Dialog bekommt optional `ungewoehnlich` (Grund); steht einer, zeigt der Dialog ihn als `UngewoehnlichHinweis` unter der Warnung und der Knopf heißt „Trotzdem freigeben“. Grund aus den validierten Werten des Freigabe-Versuchs (`freigabe.dialog`), nicht aus dem Render. Befehl (ohne Zeitstand) bleibt unverändert. | freigeben |

Alle Hüllen-Felder bekommen `ohneZukunftHinweis`: den Grund nennt die Hülle unter dem Feld; beim
Tippen zeigt das Feld weiter „= … · in 10 min“ (gewollt, LLH-2426).

### Regel

`frontend/AGENTS.md`, „Knapp voraus bleibt heute“, letzter Satz: statt „die stellt das Formular
mit `useUngewoehnlich`“ steht, dass jedes Formular mit Ereignisfeld ohne harte Grenze nachfragt
(Hülle: `ungewoehnlich` mit `ereignisZukunft` und `ohneZukunftHinweis`; `InlineAngabe` ebenso;
Lagebericht beim Freigeben) und dass ein neues Ereignisfeld das mitbringt. „Drei Sorten Grenze“
bekommt die zwei Hüllen-Regeln: zurückgehaltener Druck öffnet den Klappteil
(`onPruefungGescheitert`), ein Feld mit Prüfung hält seine Hinweiszeile frei.

### Tests

- Je Formular ein Test im vorhandenen Testfile: Zeit in der Zukunft tippen (`test/zeitEingabe.ts`,
  Serveruhr festgesetzt), erster Druck sendet nicht, Grund in `[data-ungewoehnlich]`, Knopf
  „Trotzdem <Verb>“, zweiter Druck sendet; eine Zeit in der Vergangenheit sendet beim ersten
  Druck. Wo ein Klappteil liegt: er ist nach dem ersten Druck offen.
- Hülle: `Erfassung`-Test für `onPruefungGescheitert` beim zurückgehaltenen Druck; `Feld`-Test,
  dass die Hinweiszeile ohne Grund steht, wenn eine Prüfung da ist, und ohne Prüfung nicht.
- `FreigabeDialog`: Grund und „Trotzdem freigeben“ mit, nichts davon ohne `ungewoehnlich`.
- Einen Wächter, der jedes `art="ereignis"` ohne `keineZukunftstage` auf eine Rückfrage prüft,
  gibt es nicht: die Formen sind zu verschieden (Hülle, InlineAngabe, von Hand). Die Regel steht
  in `frontend/AGENTS.md`.

## Dem Bauenden überlassen

- Wo `ereignisZukunft` liegt und wie die Felderliste in den Kontext kommt.
- Ob `DatenfeldEingabe` die freigehaltene Zeile braucht (kein Zeitfeld nutzt es heute; der
  Gleichlauf mit `Feld` spricht dafür).
- Die genaue Art, wie Lagebesprechung und Anruf ihren Collapse kontrollieren.
