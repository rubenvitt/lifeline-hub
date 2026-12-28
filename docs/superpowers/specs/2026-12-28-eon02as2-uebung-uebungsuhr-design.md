# Übung und Übungsuhr (Trainingsmodus 1/11)

Zunder: LLH-2715, Teil 1 von 11 des Epics LLH-2714 „Trainingsmodus“. Der Ansatz des Epics
(Regie im Server, gespielte Stelle als interne Gerätekopplung, Sperre auf Einsatzart Übung) ist
am 28.12.2026 freigegeben; dieses Dokument legt nur den ersten Teil fest.

## Wozu

Alle späteren Teile (Drehbuch, Regie, gespielte Stellen, Auswertung) brauchen dasselbe
Fundament: eine Übung als Gegenstand am Einsatz, eine Übungszeit, die alle gleich sehen und die
einen Neustart des Servers übersteht, ein Recht, wer sie steuert, und eine einzige Stelle, die
dafür sorgt, dass der Trainingsmodus nie in einem echten Einsatz schreibt. Sichtbar wird in
diesem Teil nur die Übungsuhr im Übungsband.

## Ziele

- Übung an genau einem Einsatz der Art Übung, Zustände vorbereitet, läuft, pausiert, beendet.
- Übungsuhr T+mm:ss (ab einer Stunde T+h:mm:ss) mit Pause und Sprung, nach Neustart richtig.
- Einsatzrecht „Übung leiten“, mitgeliefert für die Rolle Einsatzverwaltung.
- Org-Schalter „Trainingsmodus“, Vorgabe an.
- Ein Prüfpunkt für jeden Schreibweg des Trainingsmodus; Wechsel der Einsatzart beendet die Übung.
- Übungsuhr im Übungsband für alle Übenden, auch an gekoppelten Geräten.
- ADR „Übungsregie im Server“.

## Nichtziele

- Drehbuch, Einlagen, Regie-Ansicht, gespielte Stellen, Auswertung (Teile 2–10).
- Sprung „zur nächsten Einlage“ (es gibt noch keine Einlagen; kommt mit Teil 3).
- Zeitraffer. Die Übungszeit läuft in Echtzeit, die App rechnet weiter mit der Serveruhr.

## Antiziele

- Ein Schreibweg des Trainingsmodus, der an der Sperre vorbeikommt.
- Eine Uhr, die nach Neustart, Neuladen oder an einem zweiten Gerät anders steht.
- Eine Uhr, die einen Takt im Server braucht, um weiterzulaufen.

## Ansätze für die Uhr

1. **Stand plus Startzeitpunkt (gewählt).** Gespeichert sind die Übungszeit beim letzten Wechsel
   (`uebungszeit_ms`) und, solange die Übung läuft, der Serverzeitpunkt seit dem sie läuft
   (`laeuft_seit`). Übungszeit = `uebungszeit_ms + (jetzt − laeuft_seit)`. Kein Takt, kein
   Schreiben je Sekunde; ein Neustart ändert nichts, weil nichts im Speicher liegt. Pause
   schreibt den aufgelaufenen Stand fest und leert `laeuft_seit`, Sprung setzt den Stand.
2. **Takt im Server, der die Übungszeit hochzählt.** Läuft bei Neustart und Ausfall des Takts
   falsch, schreibt dauernd. Verworfen.
3. **Nur Ereignisliste (gestartet, angehalten …), Zeit daraus berechnet.** Gleich robust wie 1,
   aber jede Anzeige rechnet die Liste nach. Für die Auswertung (Teil 10) reicht der Zeitpunkt der
   Wechsel als Verlauf neben 1. Verworfen als Hauptform.

## Entwurf

### Datenmodell

Neue Tabelle `uebung` (Migration ab 0490):

| Spalte | Bedeutung |
|---|---|
| `id`, `einsatz_id` | Übung gehört zu genau einem Einsatz |
| `zustand` | `vorbereitet` · `laeuft` · `pausiert` · `beendet` (CHECK) |
| `uebungszeit_ms` | Übungszeit beim letzten Wechsel |
| `laeuft_seit` | Serverzeitpunkt, nur bei `laeuft` gesetzt (CHECK) |
| `gestartet_am`, `beendet_am` | erste Start- und Endzeit (Serverzeit) |
| `beendet_grund` | `manuell` · `einsatzart` · `einsatz_abgeschlossen` |
| `angelegt_von`, `angelegt_am`, `geaendert_am` | wie üblich |

Höchstens eine nicht beendete Übung je Einsatz (partieller eindeutiger Index). Nach dem Ende darf
eine neue vorbereitet werden (zweiter Durchgang). `beendet` ist endgültig.

Übergänge: vorbereiten → vorbereitet; vorbereitet → läuft (Start); läuft ⇄ pausiert;
vorbereitet/läuft/pausiert → beendet. Sprung in läuft oder pausiert, nur vorwärts. Jeder andere
Übergang 422.

### Ablage und Routen

- Modul `crates/lifeline-fachmodule/src/uebung/` (Repo, Zustandsautomat, Prüfpunkt), Handler in
  `src/routes/uebung.rs`. Zieht der Crate-Schnitt (LLH-2700) das Modul später um, wandert es mit.
- Routen unter `/api/incidents/{id}/exercise` (Wort „exercise“ ins Glossar
  `scripts/api-routen-woerter.tsv`): `POST …/exercise` (vorbereiten), `POST …/start`,
  `…/pause`, `…/resume`, `…/jump` (`{ exercise_time_ms }`), `…/end`. Gelesen wird über den
  Einsatzkopf (unten), eine eigene Leseroute braucht es nicht.
- Gate je Route: `EinsatzLeitungszugriff<UebungLeiten>`; Geräte stehen nicht in der
  Routenliste (`darf_route`), steuern also nie.

### Der eine Prüfpunkt

`uebung::pruefe_uebungseinsatz(tx, einsatz_id)` prüft in der Schreibtransaktion: Einsatz aktiv,
an dieser Instanz geführt (kein Spiegel), Einsatzart `uebung`, Org-Schalter an. Sie gibt ein
Merkmal `Uebungseinsatz` zurück, das nur sie bauen kann. **Jede schreibende Funktion des Moduls
nimmt `&Uebungseinsatz`**; so ist der Prüfpunkt im Typ festgehalten, auch für die späteren Teile
(Drehbuch-Start, Regie, Spieler-Rahmen). Antworten: keine Übung als Einsatzart 422,
Org-Schalter aus 403, Spiegel 409 wie bei anderen Schreibwegen am Spiegel.

Ausnahme: **Beenden** geht immer, auch bei ausgeschaltetem Schalter oder geänderter Art, damit
nie eine Übung stehen bleibt, die keiner mehr beenden kann. Beenden schreibt nichts außer den
eigenen Zustand.

### Artwechsel und Abschluss

- `PATCH /api/incidents/{id}` beendet in derselben Transaktion eine nicht beendete Übung, wenn
  die Art von `uebung` weg wechselt (`beendet_grund = einsatzart`).
- Abschließen des Einsatzes beendet sie ebenso (`einsatz_abgeschlossen`).
- An einem Spiegel kommt der Wechsel schon mit beendeter Übung an, weil die führende Instanz
  beides in einer Transaktion schreibt.

### Instanzkopplung

`uebung` ist **gespiegelt** (Eintrag in `instanz/spiegel/art.rs`, Schutz- und Protokoll-Trigger
in derselben Migration) und in der Schwärzungsliste als ohne Personenbezug geführt. Geschrieben
wird nur an der führenden Instanz; die andere Seite sieht die Uhr.

### Anzeige: Einsatzkopf statt eigenem Ereignis

Der Einsatzkopf (`EinsatzAnzeige`) bekommt ein Feld `exercise` mit `state`,
`exercise_time_ms` und `running_since` (oder `null`). Jeder Wechsel meldet `kopf_geaendert`.
So erreicht die Uhr ohne neue Route, neues Live-Ereignis und neuen Query-Key jede Fläche, die den
Kopf schon hat: alter und neuer Rahmen, gekoppelte Geräte, Lagemonitor.

Die Uhr tickt im Browser: `useUhr(1000)` (Serveruhr) und ein neuer Formatierer
`uebungszeit(ms)` in `anzeige/dauer.ts` („T+12:34“, „T+1:02:03“).

### Übungsband

Im alten System (`components/instrument/Uebung.tsx`), damit es Geräte und neuer Rahmen
gleichermaßen tragen; passt in das flache 24-px-Band.

```
läuft:        ÜBUNG · T+12:34
pausiert:     ÜBUNG · T+12:34 · angehalten
vorbereitet:  ÜBUNG
beendet:      ÜBUNG
```

Die Zeit in Mono mit `tabular-nums`, Worte in der Textschrift. Lagemonitor: T+ in der
Statusleiste neben der Übungsmarke. Externes Lagebild (öffentlicher Link): keine Uhr.

### Steuerung in diesem Teil

Bis die Regie-Ansicht (Teil 3) kommt, ein kleines Paneel „Übung“ auf der Seite Einsatzdaten, nur
in Übungen und nur mit „Übung leiten“: Vorbereiten, Starten, Anhalten/Fortsetzen, Springen auf
eine Übungszeit, Beenden (mit Rückfrage). Ohne Recht Hinweis „Nur Ansicht“ nach M16. Teil 3 zieht
die Steuerung in die Regie um.

### Recht

`EinsatzRecht::Exercise => "incident:exercise"`, Name „Übung leiten“, Marker `UebungLeiten`,
`KATALOG_STAND = 4`, `NEUE_RECHTE` um `(4, "incident:exercise")`. Die mitgelieferte
Einsatzverwaltung (Rolle `einsatzleitung`) hat es über `EinsatzRecht::ALLE`; eigene Rollen
bekommen es nicht von selbst und zeigen es unter „Neue Rechte“. Frontend: `einsatz/rechte.ts`,
`rollenVokabular.ts`, Rechtebaum-Gruppe „Einsatz“.

### Org-Schalter

`org_einstellungen.trainingsmodus INTEGER NOT NULL DEFAULT 1`, Schalter „Trainingsmodus“ auf
der Seite Einstellungen → Einsatz-Vorgaben. Er ist **vom Hub verteilt** (Organisationsentscheidung
gilt auch am ELW): Eintrag in `instanz/stammdaten/art.rs` und Schutz-Trigger neu. Aus heißt:
alle Schreibwege des Trainingsmodus außer Beenden 403; eine laufende Uhr zeigt weiter, bis jemand
beendet. Für Mitglieder lesbar über `org_defaults` der Einsatz-Einstellungen, damit das Paneel
die Knöpfe sperren kann.

### ADR-0205 „Übungsregie im Server“ (Status vorgeschlagen)

Hält fest: Regie, Uhr und Auswertung im Server; Uhrmodell Stand plus Startzeitpunkt; ein
Prüfpunkt als Typ-Merkmal; gespielte Stelle als interne Gerätekopplung mit genau den Rechten
ihrer Funktionsansicht; Leitstelle als einzige Stelle ohne echtes Gerät mit einer eigenen,
eng geschnittenen Routenliste (nur Stand einer Nachforderung: zusagen, ablehnen, unterwegs,
eingetroffen); Marke „gespielt“ als Herkunft der Stelle an jedem erzeugten Datensatz
(Ausgestaltung Teil 4).

## Tests (Akzeptanz)

- Schreibversuch (vorbereiten, starten, springen) in einem Realeinsatz: 422, nichts geschrieben.
- Neustart mitten in der laufenden Übung: Router auf derselben Datenbank neu bauen, Uhr steht
  auf Stand plus vergangene Zeit; pausierte Uhr steht still.
- Artwechsel weg von Übung beendet die Übung; Abschluss ebenso.
- Ohne Recht 403; Org-Schalter aus 403, Beenden geht.
- Zustandsübergänge, Sprung rückwärts 422, zweite nicht beendete Übung 409.
- Vitest: Formatierer, Band in allen vier Zuständen, Paneel mit und ohne Recht.

## Dem Umsetzenden überlassen

Namen der Wire-Felder im Detail, Aufteilung von Repo und Handlern, Texte der Rückfragen,
Testaufteilung auf Bündel.
