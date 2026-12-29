# Regie-Ansicht (Trainingsmodus 3/11)

Zunder: LLH-2717, Teil 3 von 11 des Epics LLH-2714 „Trainingsmodus“. Baut auf Teil 1 (Übungsuhr,
LLH-2715, #2388) und Teil 2 (Drehbuch, LLH-2716, #2418) auf. Gleichzeitig entsteht Teil 4
(LLH-2718, Spieler-Rahmen für gespielte Stellen); der Schnitt zwischen beiden steht unten.

## Wozu

Bis jetzt bereitet die Übungsleitung eine Übung im Paneel „Übung“ auf den Einsatzdaten vor und
steuert dort die Uhr; die Einlagen des Drehbuchs liegen in der Übung, aber nichts spielt sie ein.
Dieser Teil gibt der Übungsleitung ihren Arbeitsplatz: eine Seite **Regie**, an der sie Uhr,
Einlagen und Stellen vor sich hat, Einlagen vorliest oder von der App einspielen lässt, und einen
gedruckten Regieplan. Ohne Übungsleitung (Selbstlauf) spielt der Server alle Einlagen zur Zeit
digital ein.

## Ziele

- Seite „Regie“ für alle mit „Übung leiten“: vorbereiten, starten, anhalten, fortsetzen,
  springen (auch „zur nächsten Einlage“), beenden.
- Zeitleiste der Einlagen: fällig, kommend, gelaufen (eingespielt oder übersprungen).
- Je Einlage „Jetzt einspielen“ bzw. „Vorgelesen“ und „Überspringen“.
- Ausgabeweg je Einlage: **digital** (die App legt eine eingegangene Meldung an) oder
  **Sprechzettel** (die Regie liest über echten Funk vor, die Übenden erfassen selbst).
- **Selbstlauf**: ohne Übungsleitung gehen alle Einlagen zu ihrer Zeit digital ein.
- **Regieplan** als Druckansicht mit „ÜBUNG“.
- Abschnitt „Stellen“ mit Rollen und zugeordneten Stellen (Zustand und gespielt/besetzt
  liefert Teil 4).

## Nichtziele

- Gespielte Stellen, ihr Takt, ihr Zustand und der Schalter gespielt/besetzt (Teil 4 ff.).
- Prüfen, ob die erwartete Reaktion erfüllt ist, und die Auswertung (Teil 10). Hier wird nur
  festgehalten, wann eine Einlage wie eingespielt wurde.
- Sprachausgabe (Ausbau).
- Einlagen während der Übung bearbeiten oder ergänzen. Die Übung spielt die Abschrift.

## Antiziele

- Übende sehen Wortlaut, Regie-Notiz oder kommende Einlagen (Spoiler).
- Eine Einlage geht zweimal ein (Doppelklick an zwei Geräten, Takt und Knopf gleichzeitig,
  Neustart).
- Eine digital eingespielte Meldung ist von einer echt erfassten nicht zu unterscheiden.
- Der Selbstlauf hängt an einem offenen Browser.

## Ansätze für das Einspielen zur Zeit

1. **Takt im Server, gewählt.** Ein eigener kurzer Takt (alle 2 s, nur Übungen im Zustand
   „läuft“) rechnet die Übungszeit aus Stand plus Startzeitpunkt (wie Teil 1) und spielt fällige
   digitale Einlagen ein. Läuft am ELW ohne Netz und ohne offenen Browser, übersteht Neustarts,
   weil er nichts im Speicher hält. Teil 4 hängt den Takt der gespielten Stellen in denselben
   Takt (abgestimmt mit LLH-2718).
2. **Browser der Regie spielt ein.** Ohne offenen Browser kein Selbstlauf, zwei offene Regien
   spielen doppelt. Verworfen.
3. **Erinnerungs-Takt (30 s) mitbenutzen.** Einlagen kämen bis zu 30 s zu spät; Funkverkehr in
   Übungen ist sekundengenau getaktet. Verworfen.

## Entwurf

### Zustand je Einlage (Migration 0494)

`uebung_einlage` bekommt:

| Spalte                    | Bedeutung                                                   |
| ------------------------- | ----------------------------------------------------------- |
| `zustand`                 | `offen` · `eingespielt` · `uebersprungen` (Vorgabe `offen`) |
| `ausgabe`                 | `digital` · `sprechzettel`, NULL = Vorgabe (unten)          |
| `erledigt_at`             | Serverzeit des Einspielens bzw. Überspringens               |
| `erledigt_uebungszeit_ms` | Übungszeit in dem Moment (für die Auswertung)               |
| `erledigt_von`            | Konto, NULL beim Takt                                       |
| `meldung_id`              | die angelegte Meldung (nur digital), `ON DELETE SET NULL`   |

`uebung` bekommt `selbstlauf INTEGER NOT NULL DEFAULT 0`.

„Fällig“ ist kein gespeicherter Zustand, sondern `offen` und `zeit_ms ≤ Übungszeit jetzt`;
„kommend“ ist `offen` und später. So stimmt es nach jedem Sprung und Neustart von selbst.

**Vorgabe des Ausgabewegs:** im Selbstlauf immer digital; mit Regie digital, wenn der Weg der
Einlage `digital` ist, sonst Sprechzettel. Die Regie kann je Einlage umstellen, solange sie offen
ist.

Jeder Wechsel ist `UPDATE … WHERE zustand = 'offen'` hinter `check_uebungseinsatz`: Wer zweiter
ist, ändert nichts (Knopf antwortet 422 „schon eingespielt“, der Takt schweigt). Übersprungene
Einlagen lassen sich „wieder aufnehmen“ (zurück auf offen), eingespielte nicht.

### Einspielen

- **Digital:** In derselben Transaktion eine eingegangene Meldung über den gewöhnlichen
  Anlegeweg der Meldungen (`meldung::repo::anlegen_tx`): Absender = Rolle bzw. freier Name,
  Empfänger = Empfänger der Einlage (sonst „Einsatzleitung“), Meldeweg aus dem Weg
  (Funk → Funk, Telefon → Telefon, Melder → persönlich, Fax und digital → sonstige), Inhalt =
  Wortlaut, Art „Lagemeldung“, Status neu, ohne Bearbeiter. Live-Ereignis wie jede neue Meldung,
  also auch Hinweis an die Empfängerfunktion. Die Meldung trägt die **Marke „gespielt“** aus
  Teil 4 (Absprache unten); bis Teil 4 da ist, trägt sie den Verweis `uebung_einlage.meldung_id`.
- **Sprechzettel:** Die Regie liest vor und drückt „Vorgelesen“; die App legt nichts an, die
  Übenden erfassen selbst. Festgehalten wird nur der Zeitpunkt.
- **Takt:** spielt nur digitale Einlagen von selbst ein. Fällige Sprechzettel warten auf die
  Regie und stehen oben, mit „fällig seit 2 min“.
- Nach einem Sprung über mehrere Einlagen spielt der Takt alle übersprungenen digitalen auf
  einmal ein, in Reihenfolge. „Zur nächsten Einlage“ springt genau auf die nächste offene.
- Nach einem langen Ausfall des Servers gilt dasselbe: Was fällig wurde, kommt beim nächsten
  Takt, keine Einlage geht verloren.

### Routen (Gate je Route „Übung leiten“, Geräte nie)

- `GET /api/incidents/{id}/exercise/injects`: Einlagen der offenen Übung mit Zustand, Ausgabe
  (wirksam und gewählt), Wortlaut, Regie-Notiz, erwarteter Reaktion, Meldung.
- `POST …/exercise/injects/{nr}/play` (digital jetzt einspielen bzw. „Vorgelesen“),
  `…/skip`, `…/reopen`, `PUT …/injects/{nr}/output` (`{ "output": "digital" | "sprechzettel" | null }`).
- `PUT …/exercise/self-run` (`{ "self_run": true }`), jederzeit umschaltbar.
- `POST …/exercise/jump` bekommt `{ "to": "next_inject" }` neben `exercise_time_ms`.
- Wörter ins Glossar `scripts/api-routen-woerter.tsv`, Einträge in `PFAD_KEY` und
  `LEITUNGS_HANDLER`.
- Aktualisierung der Regie: eigenes Live-Ereignis `uebung_einlagen` nur an Konten mit „Übung
  leiten“ im Einsatz, damit eine zweite Regie (Laptop plus Tablet) mitzieht und Übende nichts
  davon erfahren.

### Seite „Regie“

Pfad `/einsaetze/{id}/einsatzdaten/regie` (wie `…/bericht` und `…/akte`), Titel „Regie“,
nur in Übungen; ohne Recht „Nur Ansicht“-Hinweis statt Inhalt (Spoilerschutz). Aufbau:

```
Regie · Starkregen Musterstadt – Abend der Pegelspitze    [Regieplan – Druckansicht]
┌ Übungsuhr ───────────────────────────────────────────────────────────────────────┐
│ T+12:34  Läuft   [Anhalten] [Zur nächsten Einlage · T+15:00] [Springen …] [Beenden] │
│ ☐ Selbstlauf: alle Einlagen digital zur Zeit                                       │
└───────────────────────────────────────────────────────────────────────────────────┘
┌ Einlagen ───────────────────────────────────────────┐ ┌ Stellen ───────────────┐
│ FÄLLIG                                               │ │ UHS 1 · UHS Festplatz  │
│ ▌04  T+10:00  Funk  UHS 1 → Einsatzleitung  seit 2 min│ │ Einheit 1 · 1/83-1     │
│ ▌    „UHS 1 an Einsatzleitung: drei Verletzte …“     │ │ Leitstelle             │
│ ▌    Erwartet: ETB, Meldung · Regie: nur vorlesen, … │ │ (Zustand, gespielt/    │
│ ▌    [Vorgelesen] [Überspringen]   Ausgabe: Sprechz. ▾│ │  besetzt: Teil 4)      │
│ KOMMEND                                              │ └────────────────────────┘
│  05  T+15:00  Telefon  Polizei → EL    [Jetzt einspielen] [Überspringen] ▾        │
│  06  T+22:30  digital  Einheit 1 → EL  …                                          │
│ GELAUFEN (eingeklappt, Zahl)                         │
│  03  T+05:00  digital  eingespielt 21:36 · T+05:00 · Meldung 12 ↗                  │
│  02  T+03:00  übersprungen   [Wieder aufnehmen]                                    │
└──────────────────────────────────────────────────────┘
```

- Die fällige Einlage ist der **Sprechzettel**: voller Wortlaut groß und gut lesbar, Weg,
  Von → An, erwartete Reaktion, Regie-Notiz. Kommende zeigen den Wortlaut gekürzt, aufklappbar.
- Ohne offene Übung zeigt die Seite das Vorbereiten (Drehbuch wählen, Rollen zuordnen) aus
  Teil 2; vorbereitet zeigt sie die Zuordnung und „Starten“.
- Am Handy einspaltig, „Stellen“ unter den Einlagen.
- Gestaltung vor dem Bau als Entwurf auf dem Design System (wie Teil 2), Bild in den PR.

### Paneel „Übung“ auf den Einsatzdaten

Wird schmal: Zustand, Uhr und „Regie öffnen“. Vorbereiten und Steuern wandern in die Regie
(so war es in Teil 1 angekündigt). Dazu im Übungsband ein Verweis „Regie“, nur für Konten mit
„Übung leiten“ und nie an Geräten.

### Regieplan

Druckansicht `…/regie/druck` über die gewöhnliche Druckwurzel mit Druckkopf (zeigt „ÜBUNG“,
benannte Seite `uebung`). Tabelle in Übungszeit: Nr, T+, Weg, Von → An, Wortlaut (voll),
Erwartet und Regie-Notiz, Ausgabe, Kästchen zum Abhaken auf Papier. Kopf: Drehbuch, Startwert,
Besetzung mit zugeordneten Stellen. Geht schon im Zustand „vorbereitet“, damit die Regie ihn vor
der Übung drucken kann. Druck-Spec in `DRUCK_SPECS`.

### Instanzkopplung

Die neuen Spalten liegen in schon gespiegelten Tabellen; `meldung_id` übersetzt der Spiegel wie
andere Verweise. Der Takt läuft nur, wo die Übung geführt wird (`check_uebungseinsatz` lehnt am
Spiegel ab), am Spiegel sieht man die Regie lesend.

### Schnitt mit Teil 4 (LLH-2718), abgestimmt mit dessen Thread

- Den Takt baue ich (`uebung::takt`), mit einer Stelle, an der Teil 4 den Takt der gespielten
  Stellen je Übung einhängt.
- Die Marke „gespielt“ baut Teil 4; digital eingespielte Meldungen tragen sie. Wer zuerst
  merged, der andere zieht nach.
- Den Abschnitt „Stellen“ baue ich (Rolle, Art, Stelle); Teil 4 ergänzt Zustand und Schalter
  gespielt/besetzt darin.
- Migration 0494 hier, 0493 bei Teil 4.

## Tests (Akzeptanz)

- Takt: digitale Einlage zur Zeit eingespielt, genau eine Meldung, Marke bzw. Verweis gesetzt;
  angehaltene Uhr spielt nichts; Sprechzettel wartet; Sprung über drei Einlagen spielt drei in
  Reihenfolge; zweiter Takt und Knopf gleichzeitig ergeben eine Meldung.
- Selbstlauf: alle Einlagen digital, auch Funk.
- Routen: ohne Recht 403, Realeinsatz 422, Spiegel 409, „Vorgelesen“ legt keine Meldung an,
  Überspringen und Wieder aufnehmen, eingespielte nicht wieder aufnehmbar, Ausgabe nur bei offen.
- Neustart: Router auf derselben Datenbank neu, fällige Einlagen kommen beim nächsten Takt.
- Vitest: Gruppierung fällig/kommend/gelaufen an der Uhr, Knöpfe je Ausgabe, Selbstlauf-Schalter,
  „Nur Ansicht“ ohne Recht, Regieplan.
- e2e: Regie öffnen, starten, Einlage digital einspielen, Meldung erscheint in den Meldungen;
  Regieplan-Druck in drei Engines.

## Dem Umsetzenden überlassen

Taktlänge im Bereich 1–5 s, Wire-Namen im Detail, Wortlaut der Knöpfe und Rückfragen,
Aufteilung von Repo und Handlern, Testbündel.

## Abweichungen bei der Umsetzung

- **Kein eigenes Live-Ereignis.** Die Regie zieht über das bestehende Ereignis `einsatz` mit: es
  trägt keinen Inhalt, sondern lässt die Oberfläche neu fragen, und `einsatz` macht schon alle
  Keys der Übung (`EINSATZ_KEYS.uebung`, darunter die Einlagen) ungültig. Die Einlagen fragt nur,
  wer „Übung leiten“ hat; alle anderen bekommen sie nie (403), Übende erfahren also nichts. Ein
  eigenes, nach Recht gefiltertes Ereignis hätte nichts verborgen, was nicht schon verborgen ist.
- **Regieplan A4 hoch** statt quer: eine eigene benannte Seite (quer) gälte nur für das Blatt,
  nicht für den Druckkopf davor, und trennte beide auf zwei Seiten. Die Tabelle bricht um.
- **Takt ohne Router-Platz:** `main.rs` reicht dem Takt der Regie den fertigen Router wie dem Takt
  der Spiegel; Teil 4 (`uebung::spieler::takt`) bekommt ihn von dort.
