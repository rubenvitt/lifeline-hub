# Lebenslinie, Etappen 1 und 2: Plan

> **Für ausführende Agenten:** Pflicht ist `superpowers:subagent-driven-development` oder
> `superpowers:executing-plans`, Aufgabe für Aufgabe. Schritte tragen Kästchen (`- [ ]`).

**Ziel:** Ein neuer Rahmen und eine neue Kräfteseite, je Benutzer zuschaltbar und nur in Übungen
wirksam, damit sich entscheiden lässt, ob das neue Design System trägt.

**Aufbau:** Alles Neue liegt in `frontend/src/lebenslinie/` und benutzt die vorhandenen Abrufe,
Schreibwege und Rechenkerne weiter. Der Server bekommt vorher fünf kleine Fähigkeiten. Ohne
Schalter sieht niemand einen Unterschied und lädt nichts Neues.

**Technik:** React, TanStack Query, antd nur versteckt in Bausteinen, Rust/axum/sqlx/SQLite, Vitest,
Playwright. Keine neue Abhängigkeit.

**Spec:** `docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md` (freigegeben
24.12.2026). Aussehen und Verhalten im Zweifel: Prototyp
`docs/design/2026-12-23-neues-design-system/` (`app.css`, `proto/`), Kräfte: `ansichten/04-kraefte.md`,
Rahmen: `ansichten/15-rahmen.md`. Bei Widerspruch gilt die Spec.

## Feste Vorgaben

- Regeln 1 bis 33 der Spec gelten für jede Aufgabe. Hier nur die Werte, an denen gemessen wird.
- Kontrast: Text ≥ 7:1, nachts ≥ 5:1, Rahmen von Taste, Feld und Wahl ≥ 3:1.
- Maus 16 px Schrift, 36 Ziel, 8 Abstand. Hand 18, 48, 10. Handschuh 20, 72, 16. Keine Schrift < 14 px.
- Ecken hart, kein Schatten, kein Verlauf, kein farbiger Balken am Rand, kein Kasten im Kasten.
- Höchstens eine blau gefüllte Taste zur Zeit. Rot bedient nie.
- Die Seite rollt nie quer; nur Zeitplan und Tafel in ihrer eigenen Fläche.
- Oberfläche ohne Du und Sie, Ziffern statt Zahlwörter, Kennungen nie gekürzt.
- Fachwörter deutsch, Technik englisch, Routen und neue Wire-Felder englisch (`AGENTS.md`).
- Vor jeder Änderung `scripts/adr-fuer.sh <pfad>…` und die `AGENTS.md` auf dem Weg lesen.
- Jede Aufgabe test-first; vor jedem PR `./scripts/check-all.sh --geaendert --ohne-e2e`.

## Was schiefgehen kann und kein Beispiel der Spec zeigt

1. **Schalter aus, während jemand im neuen Rahmen arbeitet.** Der Rahmen wechselt erst beim nächsten
   Seitenaufruf, ein angefangener Text bleibt (Aufgabe 11).
2. **Zwei drücken gleichzeitig „Ich übernehme das“.** Genau einer gewinnt, der andere liest, wer und
   seit wann (Aufgabe 8).
3. **Das Netz geht weg, während eine Akte offen ist.** Die Rückmeldung wird vorgemerkt, alles andere
   ist vorher gesperrt und nennt den Grund (Aufgabe 21).
4. **Eine alte Seite öffnet im neuen Rahmen ein Fenster oder klebt eine Leiste.** Sie liegt nie unter
   Kopf, Zeitlinie oder Schreibzeile (Aufgabe 13 und 17).
5. **Über 50 Einheiten oder ein sehr langer Einheitenname.** Nichts läuft über, die Kennung bleibt
   ganz (Aufgabe 18).

## Festlegungen beim Lesen des Codes

- **F1 ADRs werden nicht geändert.** Angenommene ADRs sind unveränderlich (`docs/architektur/AGENTS.md`).
  Statt dessen eine neue ADR: Im Ordner `frontend/src/lebenslinie/` gehen die Regeln der Spec den
  ADR-0054, 0056, 0057, 0061, 0067, 0070 und 0094 vor. Für alte Seiten gelten diese weiter und werden
  in Etappe 5 abgelöst. 0061 fehlte in der Spec.
- **F2 Schrift wächst nur im neuen Ordner mit der Hand.** Am 17.11. brachen rund 30 Layouttests, weil
  sie überall wuchs. Alte Seiten behalten im neuen Rahmen ihre Größen.
- **F3 Hand und Licht nutzen die vorhandenen Speicher.** `kompakt` = Maus, `komfortabel` = Hand,
  `handschuh` = Handschuh; `light` = Tag, `dark` = Dämmerung. Neu ist nur `lifeline-hub.nacht`.
  Hat niemand gewählt, gilt der heutige Startwert (grober Zeiger = Hand); danach ändert sich nichts von
  selbst.
- **F4 „Gesehen“ und „erledigt“ werden getrennt.** Heute setzt beides `quittiert_at`. Regel 22 braucht
  den Unterschied, also kommt `erledigt_at` dazu.
- **F5 Übernehmen gilt in Etappe 2 für vier Sachen:** Meldung, Auftrag, Ablösung, vermisste Person.
  Unwetter und „Führung ungültig“ bekommen die Taste noch nicht. Nachforderung und Erinnerung folgen
  mit dem Überblick in Etappe 3.
- **F6 Eine Meldung hat weiter einen Bearbeiter.** Übernehmen setzt ihn mit, Zurückgeben leert ihn. Eine
  Zuweisung auf der alten Seite beendet die Übernahme. So zeigen Alt und Neu dasselbe.
- **F7 „Ruft wieder“ kommt im offenen Browser, nicht als neuer Push.**
- **F8 DINish lädt erst mit dem neuen Rahmen.** Mit ihr läge die App über dem dokumentierten
  Schriftbudget von 200 KB. JetBrains Mono ist schon da, der Teilschnitt des Prototyps entfällt.
- **F9 Kein „Zurücknehmen“ bei Rückmeldung, Eintreffen und „Einheit bilden“**, weil der Server keinen
  Rückweg hat. Regel 16 gilt: Die Folge steht vorher an der Taste.
- **F10 Der Stand gehört dem Fahrzeug.** Nur eine Einheit ohne Fahrzeuge hat einen eigenen Stand; der
  Server lehnt es sonst mit 422 ab. Der Prototyp zeigt das falsch.

## Vier PRs

| PR | Aufgaben | Sichtbar |
| --- | --- | --- |
| 1 Fundament (mit Spec und Plan) | 1 bis 5 | nichts |
| 2 Server | 6 bis 10 | Rückfrage bei fremdem Statuswechsel, Schalter in der Verwaltung |
| 3 Rahmen | 11 bis 17 | nur mit Schalter, nur in Übungen |
| 4 Kräfte | 18 bis 24 | nur mit Schalter, nur in Übungen |

Jeder PR trägt das Label `voll`. Der nächste beginnt, wenn der vorige auf `alpha` ist.
Einzeltests: Frontend in `frontend/` mit `mise exec -- pnpm exec vitest run <datei>`, e2e mit
`mise exec -- pnpm exec playwright test <datei> --project=chromium`, Server mit
`cargo test --test <bündel> <filter>`. „Rot“ und „Grün“ unten meinen diese Befehle.

---

## PR 1: Fundament

### Aufgabe 1: Eine Quelle für Farbe, Schrift und Maß

**Dateien:** neu `docs/architektur/entscheidungen/ADR-0196-lebenslinie-gilt-im-eigenen-ordner.md`
(Nummer vorher prüfen), `frontend/src/lebenslinie/grund.css`, `frontend/src/lebenslinie/AGENTS.md`,
`frontend/src/lebenslinie/kontrast.test.ts`; ändern: `theme/cssFarbquelle.guard.test.ts`,
`theme/schriftgroesse.guard.test.ts`, `theme/abstandsraster.guard.test.ts` (je ein begründeter Eintrag nur
für `grund.css`), `AGENTS.md` (Tabelle), Kapitel 5 der Architektur.

**Liefert:** Klasse `ll` mit `data-licht="tag|daemmerung|nacht"` und `data-hand="maus|hand|handschuh"`.
Variablen `--ll-raum, -blatt, -hoch, -tief, -rahmen, -wahl, -text, -neben, -rand, -fuge, -taste,
-auftaste, -bedien, -rot, -rotf, -aufrot, -rottext, -gelb, -aufgelb, -gelbtext`, dazu `--ll-b`,
`--ll-ziel`, `--ll-a`, `--ll-t1` bis `--ll-t5`. Werte wörtlich aus `app.css` des Prototyps, Abschnitte 1
bis 3. Komponenten-CSS liegt neben der Komponente, Präfix `ll-`, ohne eigene Farbe und px-Schrift.

- [x] Test schreiben, er liest `grund.css` mit `node:fs` und rechnet mit `test/farbmass.ts`:

```ts
const TEXT = [['text','raum'],['text','blatt'],['text','hoch'],['neben','blatt'],['bedien','blatt'],
  ['rottext','blatt'],['gelbtext','blatt'],['aufrot','rotf'],['auftaste','taste'],['text','wahl']];
test.each(LICHTER)('%s: Text hält sein Maß', (licht) => {
  const min = licht === 'nacht' ? 5 : 7;
  for (const [v, h] of TEXT) expect(kontrast(licht, v, h), `${v} auf ${h}`).toBeGreaterThanOrEqual(min);
});
test.each(LICHTER)('%s: Rahmen hebt sich ab', (licht) => {
  for (const h of ['raum','blatt','tief']) expect(kontrast(licht, 'rand', h)).toBeGreaterThanOrEqual(3);
});
test('drei Hände tragen die Maße der Spec', () => {
  expect(hand('maus')).toEqual({ b: 16, ziel: 36, a: 8 });
  expect(hand('hand')).toEqual({ b: 18, ziel: 48, a: 10 });
  expect(hand('handschuh')).toEqual({ b: 20, ziel: 72, a: 16 });
});
```

- [x] Rot. Dann `grund.css` anlegen, Wächter-Einträge ergänzen, ganze Vitest-Suite grün.
- [x] ADR nach `VORLAGE.md` mit F1 und F2; `## Prüfung`: `verlange 'data-licht' 'frontend/src/lebenslinie/grund.css'`.
  `scripts/check-architektur.sh` grün. Commit.

**Nachtrag beim Umsetzen:** Vier Farbwerte weichen von `app.css` ab, damit jede Schrift auf jeder Fläche ihr
Maß hält (Tag `bedien`, `rottext` in allen Lichtern); es gilt `grund.css`. Die Einträge in den Wächtern für
Schriftgröße und Abstand entfallen, weil sie nichts träfen; nötig war dafür `gate5.guard.test.ts`.

### Aufgabe 2: DINish

**Dateien:** neu `frontend/src/assets/fonts/dinish.woff2` und OFL-Text unter `assets/fonts/lizenzen/`
(beides aus dem Entwurfsordner), `frontend/src/lebenslinie/schrift.ts` mit Test; ändern
`assets/fonts/LIESMICH.md` (Größe, F8).

**Liefert:** `loadLebenslinieSchrift(): Promise<void>`, meldet `DINish` per FontFace-API an
(`weight: '400 700'`, `stretch: '75% 100%'`), genau einmal je Dokument, wirft nie.

- [x] Tests: `lädt nur einmal` (zwei Aufrufe, ein `FontFace`), `scheitert still` (FontFace lehnt ab, Promise
  löst auf, Ersatzschrift aus `grund.css` gilt), `Startbündel meldet DINish nicht an` (`SCHRIFTSCHNITTE`
  enthält sie nicht). Rot, umsetzen, grün, Commit.

### Aufgabe 3: Importgrenze

**Dateien:** ändern `frontend/.oxlintrc.json`; neu `frontend/src/lebenslinie/grenze.guard.test.ts`.

- [x] Wächter schreiben. Er prüft jede `.tsx` unter `lebenslinie/`:
  Import aus `antd` nur in `lebenslinie/bausteine/**`; kein Import aus `components/**`, `pages/**` und
  `theme/tokens`, außer der namentlichen Liste `UEBERGANG` (Aufgabe 13: Suche, Benutzermenü, SyncAnzeige);
  kein `style=` außerhalb von `bausteine/`; kein Baustein nimmt `style`, `className`, `color` oder `size`
  als Prop. Je Verbot ein Gegenbeispiel als Text, das der Prüfer melden muss.
- [x] Dieselbe antd-Grenze als `overrides` in oxlint; die Sperren für `Select` und `Tag` dort wiederholen.
  Mutationsprobe: ein `import { Button } from 'antd'` in `lebenslinie/probe.tsx` macht Lint und Wächter rot,
  danach löschen. Grün, Commit.

### Aufgabe 4: Bausteine zum Bedienen und Benennen

**Dateien:** neu je Baustein `frontend/src/lebenslinie/bausteine/<Name>.tsx`, `.css`, `.test.tsx`; `index.ts`.

**Liefert:**

```ts
Taste({ haupt?, gesperrt?: string, laeuft?, kuerzel?, onClick, children })
Wahl<T>({ name, wert: T | null, optionen: { wert: T; text: string; gesperrt?: string }[], onWahl })
Feld({ name, wert, onWert, onUebernehmen?, fehler?, mehrzeilig?, art?: 'text' | 'zahl' | 'zeit' })
Stand({ art: 'handeln' | 'beachten' | 'ruhig' | 'fehlt', inArbeit?, children })
Kennung({ children: string })
Zahl({ wert: number | null, einheit, ziel?: string, von?: number })
Verweis({ ziel: string, children })
```

- [x] Tests, je Baustein die Regel, die er trägt:

```tsx
test('gesperrte Taste nennt den Grund und bleibt mit Tab erreichbar', async () => {
  const klick = vi.fn();
  render(<Taste gesperrt="Kein Schreibrecht für Einheiten" onClick={klick}>Verschieben</Taste>);
  await userEvent.tab();
  const t = screen.getByRole('button', { name: /Verschieben/ });
  expect(t).toHaveFocus(); expect(t).toHaveAttribute('aria-disabled', 'true');
  expect(t).toHaveAccessibleDescription('Kein Schreibrecht für Einheiten');
  await userEvent.click(t); expect(klick).not.toHaveBeenCalled();
});
```

  Dazu: `Pfeiltasten bewegen nur den Fokus, Enter wählt` (Wahl); `Enter übernimmt, Tab und Klick daneben
  nicht` (Feld); `unbekannt ist „—“, nie 0` (Zahl); `handeln mit inArbeit ist umrandet, das Wort bleibt`
  (Stand); `Doppelklick löst einmal aus` (Taste, vorhandenen Riegel aus `components/` als Kern benutzen).
- [x] Rot, umsetzen nach `app.css` Abschnitt 4, grün. Commit je Baustein.

### Aufgabe 5: Bausteine der Kräfteseite

**Liefert** (gleicher Ordner):

```ts
Angabe({ name, wert: string | null, gesperrt?, onUebernehmen: (neu, gesehen) => Promise<void>, optionen? })
Rueckfrage({ taste, frage, folge, onJa })         // „Behalten“ am alten Platz, 400 ms gesperrt
QuittungProvider / useQuittung(): (q: { text: string; zuruecknehmen?: () => Promise<void> }) => void  // 10 s
Zustandszeile({ zustand: 'laedt' | 'leer' | 'gefiltertLeer' | 'nichtGeladen' | 'keineFreigabe' | 'alt', text })
Zuerst({ zeilen: { stand, text, seit?, taste }[] })      // 3 Zeilen, Handy und Handschuh 1, Rest als Zahl
Fragenleiste({ fragen: { key, text, zahl: number | null, gesperrt? }[], aktiv, onFrage, suche })
Tafel({ spalten: { key, titel, summe, lage?, leer }[], block: (key) => ReactNode })
Akte({ titel, kopf, onSchliessen, children, fuss })
Menue({ punkte: { text, onWahl, gesperrt? }[] })
Klappe({ titel, zahl?, offen?, children })
```

- [x] Tests: `Angabe schickt neuen und gesehenen Wert`; `Angabe: bei 409 steht „Von Meyer um 1412 geändert:
  Logistik“ am Feld und das Getippte bleibt`; `Rueckfrage nimmt 400 ms nichts an` (falsche Uhr);
  `Quittung verschwindet nach 10 s, eine zweite ersetzt die erste`; `Zurücknehmen scheitert: Grund steht am
  Platz der Quittung`; `Zuerst zeigt höchstens drei und nennt den Rest`; `Frage ohne Daten ist gesperrt, nicht
  0`; `Akte: Esc schließt, der Fokus kehrt zum Auslöser zurück`; `leer, nicht geladen und keine Freigabe sind
  drei verschiedene Texte`.
- [x] Rot, umsetzen, grün, Commit je Baustein. `git grep -n "lebenslinie" frontend/src/App.tsx` ist leer:
  kein sichtbarer Unterschied. PR 1.

---

## PR 2: Server

### Aufgabe 6: Fahrzeugstatus fragt bei fremder Änderung

**Dateien:** `src/routes/einsatz_fahrzeug.rs` (`DispoErwartet`, `pruefe_felder`, Kommentar an :303),
`src/AGENTS.md`, `frontend/src/api/einsatzFahrzeuge.ts`, `frontend/src/kraefte/useFahrzeugStatusWechsel.ts`,
`tests/einsatz_fahrzeug.rs`.

**Liefert:** `DispoErwartet.status_id`, dreiwertig (fehlt, `null`, Zahl). Abweichung = 409 `veraltet` über das
vorhandene `feld_cas`. Ohne Angabe kein Vergleich (ältere Clients). `status_setzen_intern` bleibt ohne Vergleich.

- [x] Tests nach dem Muster ab `tests/einsatz_fahrzeug.rs:2588`: gesehen 3, inzwischen 4, gesetzt 7 → 409,
  Status bleibt 4, kein ETB-Eintrag; passender Wert → 200; ohne `erwartet` → 200; `null` gesehen und `null`
  vorhanden → 200. Client: der Wechsel schickt den gesehenen Status, 409 zeigt „Zwischenzeitlich geändert“.
- [x] Rot, umsetzen, grün (`buendel_einsatz einsatz_fahrzeug::`), `scripts/check-typ-codegen.sh`, Commit.

### Aufgabe 7: Schalter je Benutzer

**Dateien:** neue Migration (nächste freie Nummer nach 0479), `src/auth/mod.rs` (`Benutzer`,
`BenutzerAnzeige`), `src/routes/benutzer.rs` (`PatchBenutzer`, `ANZEIGE_SPALTEN`),
`frontend/src/api/benutzer.ts`, `frontend/src/pages/BenutzerPage.tsx`, `docs/anwender/kapitel/benutzer.md`.

**Liefert:** Spalte `benutzer.neue_oberflaeche INTEGER NOT NULL DEFAULT 0 CHECK (neue_oberflaeche IN (0,1))`,
Wire-Feld `neue_oberflaeche: bool` in Anzeige und Patch, dadurch auch in `GET /api/auth/me`.
Der Wert bleibt auf dieser Instanz und reist nicht in den Stammdaten mit.

- [x] Tests in `buendel_zugang`: Vorgabe `false`; Admin setzt `true`, `/me` der Person zeigt es; ohne
  Adminrecht 403; Stammdaten-Export enthält das Feld nicht. `BenutzerPage`: Schalter „Neue Oberfläche in
  Übungen“ schreibt genau dieses Feld.
- [x] Rot, umsetzen, grün, `scripts/check-migrationen.sh`, Typ-Codegen, Kapitel und Bild, Commit.

### Aufgabe 8: „Ich übernehme das“

**Dateien:** neue Migration, `src/uebernahme/{mod,repo}.rs`, `src/routes/uebernahme.rs`, `src/app.rs`,
`src/meldung/repo.rs` (`weise_bearbeiter`), `scripts/api-routen-woerter.tsv` (`takeovers` Übernahmen, `return`
zurückgeben), `src/einsatz/schwaerzung_registry.rs`, `src/instanz/spiegel/{art,schema}.rs`, Kapitel 5 und 12;
Test `tests/uebernahme.rs` im `buendel_benachrichtigung`.

**Liefert:**

```sql
uebernahme(id, einsatz_id → einsatz ON DELETE CASCADE, bezug_typ CHECK IN ('meldung','auftrag','abloesung','person'),
  bezug_id, benutzer_id, stelle, uebernommen_at, frist_at, beendet_at)
UNIQUE (einsatz_id, bezug_typ, bezug_id) WHERE beendet_at IS NULL
```

| Route unter `/api/incidents/{einsatz_id}` | Wirkung |
| --- | --- |
| `GET /takeovers` | laufende, je Eintrag `reference_type`, `reference_id`, `role`, `user_name`, `since`, `until`, `mine`; nur Bezüge, die der Aufrufer lesen darf |
| `POST /takeovers` `{reference_type, reference_id}` | übernimmt für 15 min; läuft schon eine → 409 mit Stelle und Zeit |
| `POST /takeovers/{id}/extend` `{minutes}` | 15, 30 oder 60 ab jetzt, sonst 400; nur wer übernommen hat |
| `POST /takeovers/{id}/return` | beendet; wer übernommen hat oder die Einsatzleitung |

`repo::touch_tx(conn, einsatz_id, BezugTyp, bezug_id, jetzt)` setzt die Frist einer laufenden Übernahme auf
mindestens jetzt + 15 min und verkürzt sie nie. `stelle` ist die Kurzform aus `einsatz::funktion::kurz_fuer`,
ohne Funktion „ohne Stelle“. Recht: Schreibrecht am Modul des Bezugs, sonst 403; fremder Bezug 404.
Jeder Schritt schreibt einen ETB-Eintrag in derselben Transaktion („S3 übernimmt Auftrag 6“, nur Nummern) und
sendet das vorhandene Live-Ereignis des Bezugs, kein neues.

- [x] Tests: `der_erste_gewinnt` (zwei parallele POST: einmal 201, einmal 409 mit „S3“ und Uhrzeit, ein
  ETB-Eintrag); `verlaengern_nur_15_30_60`; `ohne_leserecht_fehlt_der_eintrag`; `ohne_schreibrecht_403`;
  `meldung_traegt_den_bearbeiter_mit` (F6, auch beim Zurückgeben); `alte_zuweisung_beendet_die_uebernahme`;
  `spiegel_lehnt_ab`; `schwaerzung_behaelt_nummern_und_zeiten`.
- [x] Rot, umsetzen nach dem Vorbild `src/material/bewegung.rs`, grün, `scripts/check-api-routen.sh`,
  Codegen, Commit.

### Aufgabe 9: Gesehen, erledigt, ruft wieder

**Dateien:** neue Migration (`benachrichtigung.erledigt_at TEXT`), `src/benachrichtigung/{mod,repo}.rs`,
`src/uebernahme/ablauf.rs`, `src/erinnerung/scheduler.rs`; Aufrufe von `touch_tx`.

**Liefert:** `BenachrichtigungAnzeige.erledigt_at`. Es wird gesetzt, wo der Anlass für alle endet
(`quittieren_fuer_bezug`, `quittieren_fuer_bezug_ausser`), nie bei „Gesehen“.
`ablauf::rufe_wieder(pool, live, jetzt)` im 30-Sekunden-Takt: Übernahmen mit `frist_at <= jetzt` enden, ihre
nicht erledigten Alarmzeilen werden wieder ungesehen (`quittiert_at = NULL`) und je Empfänger zugestellt.
Kein ETB-Eintrag (Regel 18).

`touch_tx` rufen diese Schreibwege: Meldung `setze_status`, `bestaetige_tx`, `erteile_auftrag_tx`,
`verknuepfe_auftrag_tx`, `als_lagerelevant`; Auftrag `quittiere_empfaenger`, `set_in_arbeit`, `set_offen`,
`melde_vollzug_tx`, `nimm_ab`, `berichtigen_tx`, `aufheben_tx`; Ablösung `aendern_tx`, `vollziehen_tx`; Person
`aktualisiere`, `wechsle_status_tx`. Nicht `setze_eskaliert`, das ist der Server selbst.

- [x] Tests: `gesehen_ist_nicht_erledigt`; je Alarmart (Sofortmeldung, Auftrag überfällig, Ablösung fällig,
  Vermisstenmeldung) `ursache_weg_setzt_erledigt_at` und, wo `erledigen` heute fehlt, den Aufruf ergänzen;
  `nach_15_minuten_ruft_es_wieder` und `nach_14_nicht`; `erledigtes_ruft_nie`; `zweiter_takt_ruft_nicht_noch_einmal`;
  tabellengetrieben über alle Schreibwege oben: `handlung_setzt_die_frist_neu`; `touch_verkuerzt_60_minuten_nicht`.
- [x] Rot, umsetzen, grün (`buendel_benachrichtigung`, `buendel_kommunikation`), Kapitel 6 (Ablauf), Commit.

### Aufgabe 10: Einträge je fünf Minuten

**Dateien:** `src/etb/repo.rs`, `src/routes/etb.rs` und `src/app.rs` (neben `etb/counts`), `frontend/src/api/etb.ts`,
`frontend/src/api/queryKeys.ts` (`etbTimeline(id, von, bis)`, unter dem Präfix der ETB-Liste, damit das
Live-Ereignis ihn mit entwertet).

**Liefert:** `GET /api/incidents/{id}/etb/timeline?from&to` → `{ from, step_minutes: 5, counts: number[] }`
nach `ereigniszeit`; Spanne höchstens 24 h, sonst 400. Gleiches Leserecht wie die ETB-Liste.

- [x] Tests: drei Einträge 1801, 1804, 1805 ab 1800 → `[2, 1]`; leere Abschnitte sind 0; mehr als 100 Einträge
  zählen alle; ohne Leserecht 403; 25 h → 400. Rot, umsetzen, grün, Codegen, Commit. PR 2.

---

## PR 3: Rahmen

### Aufgabe 11: Gemeinsamer Kern und Schalter

**Dateien:** neu `frontend/src/einsatz/useEinsatzRahmen.ts`, `frontend/src/einsatz/EinsatzRahmenWahl.tsx`;
ändern `frontend/src/einsatz/EinsatzLayout.tsx`, `frontend/src/App.tsx`.

**Liefert:** `useEinsatzRahmen(einsatzId)` → `{ einsatz, einsatzQuery, freigaben, modul, bereich, modulZaehler,
benutzer, nichtGefundenMarke, arbeitsmodus }`. Dorthin ziehen Live-Strom, Tab-Titel, App-Badge, letzter Ort,
Kategorie-Gedächtnis, Rundgang und Warnsperre, unverändert. `EinsatzRahmenWahl` ersetzt `EinsatzLayout` in der
Route und lädt `lebenslinie/rahmen/Rahmen` per `lazy`.
`isNeueOberflaeche(benutzer, einsatz): boolean` = Schalter an **und** `isUebung(einsatz)`.

- [x] Zuerst nur verschieben, eigener `refactor`-Commit; `EinsatzLayout`-Tests und e2e `kopfzeile-schmal`,
  `rahmen-stehen-bleiben`, `rahmen-cls-dichte` ohne Änderung grün.
- [x] Tests der Wahl: Schalter aus → alt; an im echten Einsatz → alt; an in Übung → neu; Einsatz lädt noch →
  weder alt noch neu, sondern das Gerippe; Wert wechselt im Betrieb → bleibt bis zum nächsten Seitenaufruf.
  Bündelprüfung: der Startchunk enthält kein `lebenslinie/rahmen`. Rot, umsetzen, grün, Commit.

### Aufgabe 12: Umstände

**Dateien:** neu `frontend/src/lebenslinie/rahmen/{useUmstaende.ts,Umstaende.tsx}` mit Tests; ändern
`theme/ThemeModeProvider.tsx` (Nacht), `vorlauf/vorlauf.js`, `offline/geraetRaeumung.ts` falls nötig.

**Liefert:** `useUmstaende(): { licht, hand, helligkeit, setLicht, setHand, setHelligkeit }`. Nacht setzt das
Theme auf `dark` und merkt `lifeline-hub.nacht = '1'`. `isAlteSeite` macht aus Nacht Dämmerung.

- [x] Tests: Zuordnung nach F3 in beide Richtungen; auf einer alten Seite zeigt der Rahmen Dämmerung und das
  Blatt sagt „Nacht gilt hier noch nicht“; Tasten im Blatt sind in jeder Hand 72 px; Helligkeit in Stufen
  20 bis 100, bei offenem Alarm mindestens 80. Rot, umsetzen, grün, Commit.

### Aufgabe 13: Kopf, Bereiche, Ortszeile

**Dateien:** neu `frontend/src/lebenslinie/rahmen/{Rahmen,Kopf,Bereiche,Ortszeile,Modulblatt}.tsx`,
`SeiteContext.ts`, je `.css` und Test; e2e `frontend/e2e/lebenslinie-rahmen.spec.ts`.

**Liefert:** `<Rahmen />` mit `<Outlet />`. `useSeite({ titel, haupt?, mehr?, form })` meldet eine neue Seite an;
ohne Anmeldung gilt die Seite als alt. Bei alten Seiten zeigt die Ortszeile nur die Module, denn sie bringen
Titel und Tasten selbst mit. Bereiche und Module aus `modulRegistry` (`navigationsModule`), Zähler und Sperren wie
heute; „Zugang und Einrichtung“ liegt unter „Mehr“ des Bereichs Führung. Der Kopf meldet seine Höhe über
`useRahmenObenStapel`, damit alte klebende Köpfe darunter stehen. Suche, Benutzermenü und Verbindung sind die
alten Teile (Liste `UEBERGANG`).

- [x] Tests: Kopf zeigt in jeder Breite Einsatz, ÜBUNG, Verbindung, Alarme, Uhr, gekürzt wird nur der Name;
  Module alle oder keins (Container zu schmal → Titel mit ▾); gesperrtes Modul mit Grund; zweiter Klick auf den
  Bereich öffnet das Blatt; unter 1366 px Bereiche unten; Handy mit Handschuh: „Überblick“ und „Bereiche“.
- [x] e2e bei 1440×900 Maus, 1280×800 Handschuh, 390×844 Hand und Handschuh: kein Querrollen, Festes ≤ 25 % der
  Höhe; eine alte Seite mit klebendem Kopf (`etb`) und ein altes Fenster (`auftraege`, anlegen) sind ganz sichtbar;
  der Rückweg des Browsers stimmt. Rot, umsetzen, grün, Commit je Teil.

### Aufgabe 14: Alarme und Übernehmen

**Dateien:** neu `frontend/src/api/uebernahmen.ts`, `frontend/src/lebenslinie/rahmen/{Alarmzeile,AlarmPlatz}.tsx`,
`useAlarme.ts`, Tests; `queryKeys.ts` (`uebernahmen(id)`), Live-Zuordnung in `EINSATZ_STREAM_EVENTS`.

**Liefert:** `useAlarme(einsatzId): { offen: Alarm[]; ungesehen: Alarm[] }`, `Alarm = { id, text, seit, pfad,
uebernahme?: { stelle, seit, bis, meine } }`. Offen heißt `erledigt_at` leer. Gesehen läuft über das vorhandene
`useQuittiereNachNutzer`, also auch ohne Netz.

- [x] Tests: zwei offene, einer gesehen → Kopf zählt 2 und ist gefüllt, die Zeile zeigt den ungesehenen;
  übernommen → umrandet mit „S3 seit 1902“; Übernehmen verliert gegen einen anderen → dessen Stelle und Zeit
  stehen an der Taste; „Noch dran“ bietet 15, 30, 60; kein „Übernehmen“ bei Unwetter (F5); nach „Gesehen“
  nimmt die nachgerückte Taste 400 ms nichts an; nicht abrufbar ist nie „Kein Alarm“; am Spiegel gesperrt mit
  Grund. Ton und Browserhinweis bleiben aus `alarm/`. Rot, umsetzen, grün, Commit.

### Aufgabe 15: Zeitlinie

**Dateien:** neu `frontend/src/lebenslinie/rahmen/Zeitlinie.tsx`, `zeitlinieKern.ts`, Tests.

**Liefert:** `baueZeitlinie({ counts, from, marken, jetzt, breite }): { balken, striche, jetztX, naechste }`, rein.
Rechts die vorhandenen `naechsteMarken` aus `pages/fuehrung/ueberblickDaten.ts` (Kern vorher nach
`frontend/src/fuehrung/` verschieben, eigener Commit). Flach 48 px, Handy eine Zeile, Tablet mit Handschuh keine.

- [x] Tests: Einträge werden Balken, keine Kurve; Marken unter 8 px Abstand werden eine mit Zahl; Überfälliges
  rot, Zukunft gestrichelt; der Vorlesetext lautet „Zuletzt 1855. Jetzt 1858. Als Nächstes 1918 Lagebesprechung.“;
  ein Halt mit Tab, Pfeile von Marke zu Marke; ohne Netz endet sie bei „Stand 1432“; kein Personenname, auch nicht
  bei einer Erinnerung mit Namen im Text (dann „Erinnerung“). Rot, umsetzen, grün, Commit.

### Aufgabe 16: Schreibzeile und Quittung

**Dateien:** neu `frontend/src/lebenslinie/rahmen/Schreibzeile.tsx`, Test.

**Liefert:** Zeit, Art, Von oder An, Text; schreibt mit `useEtbErfassung` und `baueEintrag`, Entwurf mit
`useEtbEntwuerfe`. Sie ist der Ort von `QuittungProvider`.

- [x] Tests: Enter trägt nur mit Fokus in der Zeile ein; mit Text wird „Eintragen“ blau und die Taste der Seite
  ruhig, es ist nie mehr als eine blau; ohne Netz „vorgemerkt“; abgelehnt: der Text bleibt, der Grund steht dort;
  der Entwurf übersteht Seitenwechsel und Neuladen; zu auf `personen`, `chat`, `infotelefon`, fehlt ohne
  Schreibrecht; auf der alten ETB-Seite fehlt sie, dort steht die alte. Rot, umsetzen, grün, Commit.

### Aufgabe 17: Seitenplatz und Messung

**Dateien:** neu `frontend/src/lebenslinie/bausteine/Seite.tsx`, Test; neu
`frontend/e2e/lebenslinie-kern.ts` mit `STAFFEL_LL` und `messeSeite(page, { hand, licht, breite })`.

**Liefert:** `Seite({ inhalt, platz?, onPlatzZu })`: daneben, wenn dem Inhalt ≥ 580 px bleiben (Platz 420 px), sonst
an seiner Stelle mit „‹ zurück“; per Container Query. `messeSeite` nutzt `trefflaeche-kern`, `ueberstand-kern`,
`kontrast-kern`, `fokus-kern`, `cls-kern` und prüft Ziele, Abstände, Überlauf, Kontrast, verdeckten Fokus,
Verschiebung.

- [x] Tests: der Platz steht in der Adresse, Zurück schließt; nie zwei zugleich, Alarme ersetzen die Akte und geben
  sie danach zurück; Entwurf in der Akte überlebt das Schließen. `messeSeite` über den Rahmen bei 390, 1280 und
  1440 px, drei Hände, drei Lichter, als Admin und als Führungskraft.
- [x] Mutationsprobe: ein Ziel auf 35 px gesetzt macht die Messung rot. Grün, Kapitel 5 und 8, Commit. PR 3.

---

## PR 4: Kräfte

### Aufgabe 18: Tafel

**Dateien:** neu `frontend/src/lebenslinie/kraefte/{KraefteSeite,EinheitBlock}.tsx`, `kraefteText.ts`, Tests;
ändern `frontend/src/App.tsx` (`kraefteuebersicht` und `einheiten/:einheitId` wählen über `isNeueOberflaeche`).

**Verbraucht:** `useKraefteLage`, `baueTafel`, `halteTafel`, `EinheitZeichen`, `rueckmeldungZustand`.
`?ansicht=personen` und Verlauf bleiben die alten Seiten und stehen unter „Mehr“.

- [ ] Tests: Kopf „19 im Einsatz, 11 vor Ort“, vor Ort ohne Zeitachse „—“; Block mit vier Zeilen (Name und Stärke;
  Stand und Auftrag; Fahrzeuge mit Status; „1815, fällig 2015“); „Neu / ohne Abschnitt“ zuerst; erwartete
  Nachforderung gestrichelt mit „kommt 1945“; ohne Leserecht „Fahrzeuge: keine Freigabe“, nie „ohne Fahrzeug“;
  ladend nie 0; fremde Änderung während einer Zielwahl wartet als „3 Änderungen übernehmen“; alte Adressen und
  Deeplinks (`frage`, `einheit`, `erwartet`, `filter_abschnitt`, `reiter`, `feld`) treffen; 60 Einheiten: kurze
  Blöcke, Handlungsbedürftige voll; ein Name mit 80 Zeichen läuft nicht über.
- [ ] Rot, umsetzen, grün, Commit.

### Aufgabe 19: Offenes und Fragen

- [ ] Tests, dann `KraefteZuerst.tsx` und die Fragenleiste mit `werteFragen` und `useFrageAdresse`: überfällige
  Rückmeldung → „Rückmeldung eintragen“, erwartetes Eintreffen → „Eintreffen eintragen“, Ausfall gelb → „Ansehen“;
  Reihenfolge überfällig vor bald; „ohne Auftrag“ nur mit Leserecht an Aufträgen, sonst gesperrt; eine Frage dämpft
  die anderen und sagt „Zeigt 1 von 11, alle zeigen“, nichts springt; die Suche findet Einheit, Fahrzeug, Person
  und springt hin. Rückmeldung und Eintreffen öffnen im Seitenplatz und nennen die Folge (F9). Commit.

### Aufgabe 20: Verschieben und Fahrzeugstatus

**Dateien:** neu `lebenslinie/kraefte/{EinheitZiel,FahrzeugStatus}.tsx`; `kraefte/useStatusQuittung.ts` so teilen, dass
der Rückweg ohne antd-Toast nutzbar ist (`buildStatusRuecknahme`, eigener `refactor`-Commit).

- [ ] Tests: Block antippen, „Verschieben“, Ziel antippen, fertig, mit Tastatur ebenso (Pfeil bewegt, Enter setzt);
  ungültiges Ziel nennt den Grund; Esc bricht ab; Quittung mit „Zurücknehmen“, danach am Eintrag noch 10 min;
  409 fragt am Block; Fahrzeugstatus gilt mit dem Antippen, schickt den gesehenen Wert (Aufgabe 6), Quittung im
  Rahmen, kein Toast; Sperre bei Fahrzeug außer Dienst; Entlassen zeigt die Folge aus `ladeEinheitEntlassung` und
  braucht die zweite Handlung; Ziehen mit der Maus geht weiter. Rot, umsetzen, grün, Commit.

### Aufgabe 21: Akte der Einheit

**Dateien:** neu `lebenslinie/kraefte/EinheitAkte.tsx` und je Block eine Datei; Daten aus `useArbeitsplatzLage`,
`useArbeitsplatzPersonen`, Rechte aus `buildEinheitRechte`.

- [ ] Tests: Reihenfolge Rückmeldung, Auftrag, Hinweis, Dienst, Fahrzeuge und Besatzung, Untereinheiten, dann
  Klappen (Material, Funk, Zeitachse, Angaben); Haupttaste „Rückmeldung eintragen“, bei nicht übernommener Einheit
  „Übernehmen“; „Lage unverändert“ füllt nur; Angaben schicken genau ein Feld mit gesehenem Wert; Zuordnen ist ein
  Suchfeld, Person wechselt Einheit und Fahrzeug über `platzierePerson` in einem Aufruf; Stand der Einheit nur ohne
  Fahrzeuge (F10); aufgelöst: nur lesen mit „Aufgelöst um 1822“; Netz weg bei offener Akte: Rückmeldung
  „vorgemerkt“, alles andere sofort gesperrt mit „Ohne Verbindung“. Verweise zu Personal, Verlauf, Helfer alarmieren
  führen auf die alten Seiten. Rot, umsetzen, grün, Commit je Block.

### Aufgabe 22: Einheit bilden

- [ ] Tests, dann `lebenslinie/kraefte/EinheitBilden.tsx` im Seitenplatz mit `ausVorlageKern`: mit und ohne Vorlage
  dieselbe Fläche; Gruppen „Kommt mit“, „Schon woanders eingesetzt“ (nie vorgewählt), „Geht nicht“; Personen
  ungewählt, „alle 6 übernehmen“; die Taste nennt, was entsteht („Zug mit 2 Untereinheiten, 3 Fahrzeugen und 6
  Kräften bilden“); bei Vorlage ist die Obereinheit gesperrt mit Grund, weil der Server sie dort nicht annimmt;
  scheitert es, entsteht nichts und der Fokus steht an der Zeile; danach öffnet die Akte der neuen Einheit; ohne
  Netz vorher gesperrt; ein ETB-Eintrag. Rot, umsetzen, grün, Commit.

### Aufgabe 23: Handy, Tablet, Messung

- [ ] e2e `lebenslinie-kraefte.spec.ts`: Abschnitte als Klappen am Handy, zwei Zeilen je Einheit; Akte ersetzt die
  Liste; Tafel rollt nur in sich; der nächste Schritt steht im ersten Bild bei 1440×900 Maus, 1280×800 Handschuh,
  390×844 Hand. `messeSeite` für Tafel, Akte und „Einheit bilden“ über Hände und Lichter.
- [ ] Die Abläufe aus `kraefte-abschnitte`, `-umgliedern`, `-rueckmeldung`, `-entlassen`, `statusmenue`,
  `einheit-aus-vorlage`, `nachforderung-einheit`, `feld-konflikt` und `lagebild-offline` laufen auch mit Schalter;
  die alten Specs bleiben unverändert grün. Commit.

### Aufgabe 24: Abnahme vorbereiten

- [ ] Anwenderkapitel `einsatz-oberflaeche.md`, `einheiten.md`, `fahrzeuge.md`: je ein Abschnitt „Mit neuer
  Oberfläche“, Bilder der Vorgabe bleiben. Architektur Kapitel 6 und 12.
- [ ] `docs/anwender/` bekommt keinen Probebogen; er liegt unter
  `docs/design/2026-12-23-neues-design-system/probe-etappe-2.md`: fünf Aufgaben (überfällige Rückmeldung eintragen;
  Einheit in anderen Abschnitt; Status eines Fahrzeugs ändern und zurücknehmen; Zug aus Vorlage bilden; Alarm
  übernehmen und verlängern), je Griffe heute und neu, einmal mit Handschuh, einmal im Dunkeln. Maßstab: alle fünf
  ohne Hilfe, keine mit mehr Griffen als heute.
- [ ] `/verify` mit Bildern alt und neu in den PR. PR 4. **Danach entscheidet Ruben, ob es trägt.** Etappe 3 bekommt
  einen eigenen Plan und beginnt nicht vorher.

## Nicht in diesem Plan

- Falsche Belegung im Lagemonitor (Spec 8, Nr. 1) ist ein Fehler im heutigen Produkt und braucht eine eigene Aufgabe.
- Übergabe einer Stelle, neue Suche, neues Benutzermenü, Überblick: Etappe 3. Personal, Verlauf, Helfer
  alarmieren: Etappe 4.
- Offen und erst am Gerät zu sehen: Lesbarkeit in Sonne und Dunkelheit, Bedienung mit echtem Handschuh.
