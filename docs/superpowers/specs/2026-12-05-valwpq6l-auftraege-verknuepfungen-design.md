# LLH-2411 Verknüpfungen der Aufträge – Design

Stand 05.12.2026, Basis alpha `4b78745b`. Paket D aus LLH-2275 (Regel „Eine Verknüpfung steht an
beiden Enden“, `frontend/AGENTS.md`, Bedien-Leitlinie, Abschnitt „Aktionen“; Bestandsaufnahme
`2026-12-03-psktcfyq-verknuepfung-beide-enden-design.md`, Tabellen 8 und 9). Route `entwurf`
(E1, E2, E3).
Zunder: https://zunder.rubeen.dev/#/aufgabe/valwpq6lgwikiop40l6qzl7y

## Absicht

Ein Auftrag hängt an zwei Dingen: an seinen Empfängern (Einheit, Abschnitt …) und, wenn er aus
einer Meldung kam, an dieser Meldung. Heute sieht man beides nur vom Auftrag bzw. von der Meldung
aus. Die Einheit weiß nicht, welche Aufträge sie hat, der Abschnitt auch nicht, und der Auftrag
weiß nicht, aus welcher Meldung er stammt. Eine Meldung, zu der schon ein Auftrag läuft (per Funk
erteilt, Meldung später erfasst), lässt sich nicht mit ihm verbinden. Nach dieser Aufgabe steht
jede dieser Verknüpfungen an beiden Enden, wie die Regel es verlangt.

## Entscheidungen (Ruben, 05.12.2026, Scope-Checkpoint)

- Die Aufträge am Abschnitt baut D, nicht C (Kommentar an LLH-2410 ist geschrieben).
- Meldung ↔ Auftrag: verknüpfen **und** lösen, lösen aber **nur** bei einer nachträglichen
  Verknüpfung. Ein aus der Meldung erteilter Auftrag bleibt fest (der Fachvorgang schreibt ihn
  fest); die Regel bekommt dazu einen Halbsatz.
- Am Block „Aufträge“ kein „Auftrag an diese Einheit erteilen“: nur zeigen und springen.
- Abgenickt: gemeinsamer Baustein für Einheit und Abschnitt über den bestehenden Serverfilter;
  am Abschnitt nur Aufträge mit dem Abschnitt selbst als Empfänger; Auftrag bekommt
  `meldung_id`/`meldung_lfd_nr` und einen Index; Verknüpfen schreibt keinen ETB-Eintrag.

## Ziele

1. Die Einheit-Ansicht zeigt die offenen Aufträge an die Einheit und springt auf die gefilterte
   Auftragsliste.
2. Das Abschnitt-Detail zeigt dasselbe für Aufträge an den Abschnitt.
3. Ein Auftrag nennt seine Meldung als Link.
4. Eine Meldung ohne geltenden Auftrag lässt sich mit einem bestehenden Auftrag verknüpfen; eine
   so verknüpfte lässt sich wieder lösen (mit Rückgängig).

## Nicht-Ziele

- Fahrzeug und Person als Empfänger im Formular (Fachfrage, eigene Aufgabe).
- „Auftrag an diese Einheit/diesen Abschnitt erteilen“ mit Vorbelegung.
- Aufträge an Einheiten **innerhalb** eines Abschnitts am Abschnitt zeigen (der Filter
  `?empf=abschnitt:` meint nur direkte Empfänger; Block und Sprung müssen dasselbe zeigen).
- Verknüpfen vom Auftrag aus: dort bleibt die Herkunft lesend (Regel Punkt 3).
- Eine Meldung mit mehreren Aufträgen oder ein Auftrag aus mehreren Meldungen.

## Anti-Ziele

- Ein geltender (nicht aufgehobener) erteilter Auftrag darf sich nie von seiner Meldung lösen
  lassen, auch nicht über einen Umweg (DELETE, Rückgängig, erneutes Verknüpfen).
- Verknüpfen darf nie eine geltende Verknüpfung still überschreiben (weder an der Meldung noch
  am Auftrag).
- Der Block an Einheit und Abschnitt darf nichts anderes zählen als die Liste, auf die sein Sprung
  führt.

**Ausnahme aufgehobener Auftrag** (wie LLH-1177 beim Erteilen): Ist der Auftrag einer Meldung
aufgehoben, darf die Meldung einen neuen bekommen, erteilt oder verknüpft. Der Verweis
`meldung.auftrag_id` wandert dann auf den neuen, und der aufgehobene nennt seine Meldung nicht
mehr; er bleibt über seine ETB-Anordnung und die Abgeschlossen-Ansicht nachvollziehbar. Ein Test
hält das fest. (Vorbehalt der Freigabe: Frage „Herkunft eines aufgehobenen Auftrags“.)

## Ansätze

**Auftrag nennt seine Meldung**

- **a) Backend-Feld (gewählt).** `AuftragAnzeige` bekommt `meldung_id` und `meldung_lfd_nr`, per
  Subquery über `meldung.auftrag_id` gelesen, dazu ein Index. Eine Abfrage, überall dieselbe
  Antwort (Liste, Detail, Druck, Gerät).
- b) Rücksuche im Client über die Meldungsliste. Braucht das Modul Meldungen zum Lesen, lädt die
  ganze Liste für einen Link und versagt in der Auftragsansicht ohne Meldungsrecht. Verworfen.

**Meldung ↔ bestehender Auftrag**

- **a) Verknüpfen und lösen, lösen nur bei Nachträglichem (gewählt).** Neue Spalte
  `meldung.auftrag_verknuepft_at` unterscheidet erteilt (leer) von verknüpft (gesetzt).
- b) Nur verknüpfen, nie lösen. Keine Spalte, aber ein Fehlgriff bliebe für immer.
- c) Eigene Aufgabe. Verworfen, die Lücke steht in dieser Aufgabe.

**Aufträge am Empfänger**

- **a) Gemeinsamer Baustein über den Serverfilter (gewählt).** `listeOffeneAuftraege` mit `empf`
  wie die Auftragsliste: dieselbe Antwort wie die Zielseite des Sprungs.
- b) Aus der ungefilterten offenen Liste im Client filtern (`offeneAuftraegeJeEinheit`). Spart eine
  Abfrage, wenn die Kräfteübersicht offen ist, rechnet aber eine zweite Wahrheit nach. Verworfen.

## Entwurf

### 1. Backend: Herkunft am Auftrag

- Migration `0427_meldung_auftrag_verknuepfung.sql` (Nummer beim Bauen gegen `origin/alpha`
  prüfen, `scripts/check-migrationen.sh`):
  ```sql
  ALTER TABLE meldung ADD COLUMN auftrag_verknuepft_at TEXT;
  CREATE INDEX IF NOT EXISTS idx_meldung_auftrag_id ON meldung(auftrag_id);
  ```
  Kein Tabellenumbau, kein `-- no-transaction`. Bestand: alle vorhandenen Verknüpfungen sind
  erteilt, also bleibt die Spalte leer.
- `AuftragAnzeige` (`src/auftrag/mod.rs`) bekommt
  `meldung_id: Option<i64>` und `meldung_lfd_nr: Option<i64>` mit
  `skip_serializing_if = "Option::is_none"`. Feldnamen deutsch, weil der Typ deutsch ist
  (Wurzel-`AGENTS.md`, „Bezeichner-Sprache“).
- `ANZEIGE_SELECT` (`src/auftrag/repo.rs`) liest beide per korrelierter Subquery
  `SELECT m.id, m.lfd_nr FROM meldung m WHERE m.auftrag_id = a.id ORDER BY m.id LIMIT 1`
  (zwei Subqueries oder ein `LEFT JOIN` auf die erste Meldung, wie es der Bauende am lesbarsten
  findet). Gilt für Liste, Detail und alle Wege, die `ANZEIGE_SELECT` nutzen.
- Typen neu erzeugen (`scripts/check-typ-codegen.sh`), beide Dateien mitcommitten.

### 2. Backend: Meldung verknüpfen und lösen

Routen an der bestehenden Unterressource `…/reports/{mid}/task` (keine neuen Wörter fürs Glossar):

| Methode | Route | Wirkung |
|---|---|---|
| `POST` | `/api/incidents/{id}/reports/{mid}/task` | wie bisher: neuen Auftrag erteilen |
| `PUT` | `/api/incidents/{id}/reports/{mid}/task` | bestehenden Auftrag verknüpfen, Body `{ "task_id": <i64> }` |
| `DELETE` | `/api/incidents/{id}/reports/{mid}/task` | nachträgliche Verknüpfung lösen; der Auftrag bleibt |

- **Request-DTO** neu, also englisches Wire-Feld (Rust-Feld = Wire-Feld):
  `AuftragVerknuepfung { task_id: i64 }`, `deny_unknown_fields`; im Frontend handgepflegt in
  `api/types.ts`.
- **Rechte** wie `auftrag_erteilen`: `EinsatzSchreibzugriff<Meldungen>`,
  `ctx.fordere_zielmodul::<Auftraege>` (403 vor 404), `gehoert_pruefen` für die Meldung; der
  Auftrag muss zum selben Einsatz gehören, sonst 404.
- **PUT, in einem `write_retry!`** (`meldung::repo::verknuepfe_auftrag_tx`):
  1. Meldung hat schon einen geltenden Auftrag (nicht aufgehoben) → **409** mit derselben
     Meldung wie beim Erteilen. Ein aufgehobener sperrt nicht (wie LLH-1177).
  2. Auftrag ist aufgehoben → **422** („Ein aufgehobener Auftrag lässt sich nicht verknüpfen“).
  3. Auftrag hat schon eine Meldung (irgendeine Meldung mit `auftrag_id` = dieser Auftrag) →
     **409** („Auftrag ist schon mit Meldung #n verknüpft“). Hält die Herkunft eindeutig, damit
     `meldung_id` am Auftrag eine Antwort hat.
  4. `UPDATE meldung SET auftrag_id = ?, auftrag_verknuepft_at = ? WHERE id = ?`.
  Antwort 200 mit `MeldungAnzeige`. Der Status der Meldung bleibt, wie er ist (Erteilen setzt
  im Client `in_bearbeitung`; ein Verweis ist keine Bearbeitung).
- **DELETE**: Meldung ohne Auftrag → **422**; Verknüpfung erteilt
  (`auftrag_verknuepft_at IS NULL`) → **422** („Ein aus der Meldung erteilter Auftrag bleibt mit
  ihr verbunden“); sonst `auftrag_id = NULL, auftrag_verknuepft_at = NULL`. Antwort 200 mit
  `MeldungAnzeige`.
- **Erteilen** (`erteile_auftrag_tx`) setzt künftig ausdrücklich `auftrag_verknuepft_at = NULL`,
  denn nach einem aufgehobenen verknüpften Auftrag kann eine Meldung neu erteilt werden.
- **Rückgängig** nach dem Lösen ist ein erneutes PUT. Es überschreibt nie (Schritte 1 und 3), hat
  also das Verhalten von `?nur_wenn_frei=1` schon eingebaut; ein Schalter entfällt.
- **Nach dem Commit**: `state.live.publiziere_einsatz(einsatz_id, LiveEvent::Auftrag)` (die
  Auftragsseite zeigt die Herkunft) und `crate::meldung::sse(&state, einsatz_id)`. Kein
  ETB-Eintrag, keine Benachrichtigung, kein Pager.
- `MeldungAnzeige` bekommt `is_auftrag_verknuepft: bool` (`auftrag_verknuepft_at IS NOT NULL`),
  damit der Client „Vom Auftrag lösen“ nur dort anbietet.
- Tests (`tests/`, Satz-Namen): PUT setzt und liefert die Meldung; PUT auf belegte Meldung 409;
  PUT eines Auftrags mit Meldung 409; PUT eines aufgehobenen Auftrags 422; PUT eines fremden
  Einsatzes 404; ohne Freigabe Aufträge 403; DELETE einer verknüpften löst und der Auftrag
  besteht weiter; DELETE einer erteilten 422; Erteilen nach aufgehobenem verknüpftem Auftrag
  setzt `auftrag_verknuepft_at` zurück; `AuftragAnzeige` trägt `meldung_id`/`meldung_lfd_nr`
  nach Erteilen und nach Verknüpfen, nach Lösen nicht mehr; Verknüpfen nach aufgehobenem
  erteiltem Auftrag gelingt, und der aufgehobene trägt danach keine `meldung_id` mehr
  (Ausnahme oben).

### 3. Frontend: Block „Aufträge“ an Einheit und Abschnitt

- `routing/deeplinks.ts`: `auftraegePfad` bekommt `empf?: EmpfaengerFilter` (Typ aus
  `auftraege/EmpfaengerFilter.tsx`, Format `einheit:<id>` / `abschnitt:<id>`), nur im Reiter
  Aufträge wie `nur`. Test in der Deeplink-Suite.
- Neuer Baustein `auftraege/AuftraegeDesEmpfaengers.tsx` mit
  `{ einsatzId, empf, ... }`:
  - Daten: dieselbe Abfrage wie die offene Auftragsliste mit diesem Filter
    (`einsatzKeys.auftraegePhase(e, 'offen', 'alle', empf, …)`, `listeOffeneAuftraege`), live
    über den bestehenden Key. `enabled` nur mit Leserecht auf Aufträge; ohne Freigabe eine Zeile
    mit dem Grund (wie `betreuung/StelleBedarf.tsx`).
  - Reine, getestete Hilfe zum Sortieren: `bearbeitungsstatus` `offen`/`in_arbeit`, überfällige
    zuerst, dann jüngste `erteilt_at`, Gleichstand höhere `id` (wie `offeneAuftraegeJeEinheit`).
  - Zeile: `KennungsLink` „#lfd Auftragstext“ auf `auftraegePfad(e, { auftrag })`, dahinter
    Status bzw. „überfällig“/Frist. Kopf-Meta „N offen“. Leer: „Keine offenen Aufträge.“
  - Fuß: Sprung „Alle Aufträge dieser Einheit ›“ bzw. „… dieses Abschnitts ›“ auf
    `auftraegePfad(e, { empf })`, als eigene Sprungzeile (Ein Sprung ist keine Handlung).
  - Keine ändernden Aktionen.
- Einheit-Ansicht (`pages/EinheitDetailPage.tsx`): eigener Block im Stapel mit `Sprungziel` und
  Eintrag „Aufträge“ in `pages/einheit/EinheitGliederung.tsx`, direkt nach dem Kopf (meine
  Wahl: Aufträge sind Führungsinformation und gehören vor Zeitachse und Material).
- Abschnitt-Detail (`pages/EinsatzabschnittePage.tsx`): eine Zeile nach `{einheitenListe}` im
  Paneel „Abschnitt: …“, der Baustein in der Form von „Zugeordnete Einheiten“ (Augenbraue und
  Liste). LLH-2410 ändert dieselbe Datei; mehr als diese Zeile und den Import nicht anfassen.

### 4. Frontend: Auftrag nennt seine Meldung

- `AuftragKopf` (`auftraege/AuftragTeile.tsx`): neben „› ETB-Eintrag“ der Link „› Meldung #n“
  auf `meldungenPfad(e, { meldung })`, nur wenn `meldung_id` gesetzt und das Modul Meldungen
  lesbar ist (sonst Text „aus Meldung #n“ ohne Link). Abschaltbar wie `mitEtbSprung`, wo der Kopf
  in einer Lesefläche steht, die keine Sprünge zeigt.
- `AuftragDetail.tsx`: zweiter `DetailSprung` „Meldung #n“ neben „ETB-Eintrag“.
- Druckansicht des Auftrags: „aus Meldung #n“ als Text, wenn sie die ETB-Herkunft schon nennt;
  sonst nichts (der Bauende prüft das).

### 5. Frontend: Meldung verknüpfen und lösen

- API (`api/meldungen.ts`): `verknuepfeAuftrag(e, mid, taskId)` (PUT),
  `loeseAuftrag(e, mid)` (DELETE).
- `MeldungKarte`: im Menü neben „Auftrag erteilen“ der Eintrag **„Mit Auftrag verknüpfen …“**,
  unter denselben Bedingungen und Sperrgründen (kein geltender Auftrag, Schreibrecht, Freigabe
  Aufträge).
- Modal `meldungen/AuftragVerknuepfenModal.tsx`: Auswahl mit Suche über die nicht aufgehobenen
  Aufträge des Einsatzes ohne Meldung (`meldung_id` leer), offene zuerst; Eintrag „#lfd Text ·
  Empfänger“. Knopf „Verknüpfen“. Ein 409/422 steht als Grund im Modal.
- Ist die Verknüpfung nachträglich (`is_auftrag_verknuepft`), steht im Menü **„Vom Auftrag
  lösen“** (Tabelle „Beenden“: Zuordnung lösen, ⋮, ohne Rückfrage, Rückgängig). Rückgängig
  schickt das PUT mit derselben `task_id`; scheitert es mit 409, nennt der Hinweis den Grund.
  Ein erteilter Auftrag zeigt den Eintrag nicht. Ist der Auftrag aufgehoben, stehen „Auftrag
  erteilen“ und „Mit Auftrag verknüpfen …“ wieder im Menü, „Vom Auftrag lösen“ nur, wenn er
  nachträglich verknüpft war (meine Wahl: Lösen räumt dann nur den Verweis).
- Nach Erfolg: `invalidateQueries` für Meldungen und `einsatzKeys.auftraege` (wie
  `auftragMutation` in `pages/MeldungenPage.tsx`); die Live-Ereignisse tun den Rest.
- Die Anzeige „› Auftrag“ an der Meldung bleibt, wie sie ist.

### 6. Regel

`frontend/AGENTS.md`, Punkt 3 der Regel: aus „Herkunft eines Auftrags aus einer Meldung“ wird
„Herkunft eines aus einer Meldung erteilten Auftrags; eine nachträglich verknüpfte Meldung lässt
sich an der Meldung lösen (LLH-2411)“. Die Bestandsaufnahme im Design-Doc von LLH-2275 bleibt
unverändert (Stand 03.12.).

## Rahmen

- Statuscodes nach `src/AGENTS.md`; Typ-Codegen nach jeder DTO-Änderung.
- Deeplinks nur über `routing/deeplinks.ts`, Query-Keys nur über `api/queryKeys.ts` (keine neuen
  Keys geplant).
- Prettier, rustfmt, `./scripts/check-all.sh --geaendert --ohne-e2e` vor dem PR.
- Anwenderdoku: das Kapitel zu Aufträgen und Meldungen prüft der Bauende nach der
  Mitänderungsregel in `docs/anwender/AGENTS.md`.

## Dem Bauenden überlassen

- Form der Subquery (zwei Skalare oder Join).
- Name und Ort der Sortierhilfe; Text der Leerzeile.
- Ob die Einheit-Ansicht den Block als `Paneel` oder in der Form der Nachbarblöcke zeigt (der
  Form der Nachbarn folgen).
