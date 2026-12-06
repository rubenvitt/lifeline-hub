# LLH-2413 Verknüpfungen Funk: Sprechgruppe als zweites Ende – Design

Stand 05.12.2026, Basis alpha `00b9c81d`. Route `entwurf` (E1 Entfernen, E2 Regel „Kanalbelegung
schreibgeschützt“, E3 Backend und Frontend). Paket F aus LLH-2275
(`docs/superpowers/specs/2026-12-03-psktcfyq-verknuepfung-beide-enden-design.md`), gehört zu LLH-2254.
Zunder: https://zunder.rubeen.dev/#/aufgabe/b9q30pps5fox0sjtuvtdp80i

## Anlass und Ziel

Die Regel „Eine Verknüpfung steht an beiden Enden“ (`frontend/AGENTS.md`, Bedien-Leitlinie,
„Aktionen“) verlangt, dass eine Verknüpfung an beiden Enden sichtbar, verlinkt und änderbar ist.
Bei Sprechgruppen ist heute nur ein Ende bedienbar: Abschnitt, Einheit und Führungsstelle wählen
ihre Sprechgruppen im Feld „Sprechgruppen“ (`components/SprechgruppenPicker.tsx`). Von der
Sprechgruppe aus geht nichts: die Kanalbelegung ist schreibgeschützt, die Sammelschiene der Skizze
kann nur über ihre Stichleitungen lösen, und eine einsatzlokale Sprechgruppe lässt sich weder
umbenennen noch entfernen (API nur GET/POST, `src/app.rs:2982-2988`). Ein Tippfehler im Namen
bleibt also für den ganzen Einsatz stehen.

Ziel: Die Sprechgruppe wird ein vollwertiges Ende. Wer vor der Kanalbelegung oder der Skizze
sitzt, kann dort Teilnehmer hinzufügen und lösen, eine einsatzlokale Sprechgruppe bearbeiten und
entfernen und eine neue anlegen, ohne in ein anderes Modul zu springen.

## Abgestimmt (Ruben, 05.12.2026, Zunder-Rückfrage)

1. **Ort:** Kanalbelegung **und** Skizze werden bearbeitbar; Funkplan-Tabelle und
   Kommunikationsplan bleiben Leseflächen.
2. **Entfernen mit Teilnehmern:** Rückfrage nennt die Teilnehmer; „Lösen und entfernen“ löst jede
   Zuordnung über die vorhandenen Einzelwege, danach `DELETE`. Der Server lehnt `DELETE` mit
   verbliebenen Teilnehmern ab.
3. **Neu in der Skizze:** in der Palette („Anlegen › Sprechgruppe“) **und** in „Verbinden mit …“
   („„505“ als Sprechgruppe anlegen“).
4. **Live:** neues Live-Ereignis für Anlegen, Ändern und Entfernen einer einsatzlokalen
   Sprechgruppe.

## Ziele, Nicht-Ziele, Anti-Ziele

**Ziele**
- Kanalbelegung: je Sprechgruppe Teilnehmer hinzufügen, je Teilnehmer lösen; einsatzlokale
  bearbeiten und entfernen.
- Skizze, Sammelschiene: dasselbe; dazu eine neue Sprechgruppe aus Palette und „Verbinden mit …“.
- Backend: `PATCH` und `DELETE` für einsatzlokale Sprechgruppen, ein Live-Ereignis.
- Regeln nachziehen (Fernmeldewesen, Bedien-Leitlinie), Anwenderkapitel `funkplan` nachziehen.

**Nicht-Ziele**
- Katalog-Sprechgruppen bearbeiten oder deaktivieren außerhalb der Stammdaten.
- Funkplan-Tabelle oder Kommunikationsplan bearbeitbar machen.
- Sprechgruppen in Einheiten-Vorlagen (Org-Modell fehlt, LLH-2275 Paket I).
- Die fachliche Neuordnung von Funkplan, Skizze und Kommunikationsplan (LLH-2309). Diese Aufgabe
  ändert keine Darstellung, nur Bedienwege an bestehenden Stellen; LLH-2309 kann darauf aufbauen.

**Anti-Ziele** (wäre ein Fehlschlag, auch wenn es technisch läuft)
- Eine Zuordnung verschwindet anders als über ihren eigenen Weg: ohne den Tagebucheintrag, den
  dieser Weg schreibt (Abschnitt, Einheit, Führungsstelle), oder an einem Datensatz, an dem die
  Person kein Schreibrecht hat (darum löst der Server beim Entfernen nichts selbst). Externe Stellen
  und Komponenten schreiben heute keinen Eintrag; daran ändert diese Aufgabe nichts.
- Zwei Wege für dieselbe Zuordnung: geschrieben wird nur über `SkizzenAktionen.ordneZu`/`loese`
  (dieselben Endpunkte wie am anderen Ende).
- Ein Klick entfernt still Daten: Entfernen fragt immer zurück.

## Ansätze

**Ort der Bearbeitung**
- *a (gewählt):* Kanalbelegung und Skizze. Die Kanalbelegung ist die einzige Stelle, die eine
  Sprechgruppe als Zeile führt; sie ist damit die Ansicht des Endes „Sprechgruppe“, die die Regel
  verlangt. Die Skizze bedient dieselben Wege an der Schiene.
- *b (verworfen):* nur Skizze, Kanalbelegung bleibt lesend. Widerspricht dem freigegebenen Paket F;
  die Skizze ist am Handy nur lesbar, die Kanalbelegung als Liste auch schmal bedienbar.

**Entfernen mit Teilnehmern**
- *a (gewählt):* Rückfrage, dann löst der Client jede Zuordnung über die Einzelwege, danach
  `DELETE`; der Server lehnt mit Teilnehmern ab (409). Rechte je Datensatz, Tagebucheintrag und
  Live-Meldung kommen unverändert aus den bestehenden Wegen.
- *b (verworfen):* Server löst alles in einer Transaktion. Atomar, aber er müsste Rechteprüfung je
  Datensatz und Tagebuch nachbauen; sonst könnte jemand mit Fernmelde-Recht Einheiten ändern.
- *c (verworfen):* Entfernen nur ohne Teilnehmer. Sicher, aber der Bediener müsste jede Zuordnung
  selbst suchen und lösen.

**Neue Sprechgruppe in der Skizze**
- *a (gewählt):* Palette und „Verbinden mit …“. Die Palette ist der Ort zum Anlegen, „Verbinden mit
  …“ ist die Auswahl mit Suche, an der Punkt 4 der Regel („Fehlt das Ziel, lässt es sich in der
  Auswahl anlegen“) greift.
- *b (verworfen):* nur Palette; verfehlt Punkt 4 der Regel.

**Live**
- *a (gewählt):* eigenes Ereignis. Ohne Live sähe ein zweiter Arbeitsplatz eine umbenannte oder
  entfernte Sprechgruppe erst beim nächsten Abruf und könnte eine entfernte noch zuordnen wollen.
- *b (verworfen):* kein Ereignis (heute so, `queryKeys.ts` nennt sie „selten geändert“).

## Entwurf

### Backend

**`PATCH /api/incidents/{id}/talk-groups/{sg}`** (neu, `routes::sprechgruppe`; Parameternamen wie
 die übrigen Routen an dieser Stelle, sonst lehnt der Router ab; Eintrag in `src/einsatz/modul.rs`
 wie die Nachbarrouten)
- Zugriff wie das Anlegen: `EinsatzSchreibzugriff` ohne Modul, aktiver Einsatz. Gespiegelte
  Einsätze lehnt der bestehende Spiegelschutz ab (Trigger `sprechgruppe_spiegelschutz_u`), wie
  beim Anlegen.
- Nur eine einsatzlokale Sprechgruppe **dieses** Einsatzes; Katalog-ID oder fremder Einsatz → 404.
- Body wie `PatchKatalog` ohne `sortier` (neuer Typ, Tri-State): `bezeichnung`, `betriebsart`,
  `hinweis`, `netz`, `sicherheit`; dieselbe Normalisierung (leer → 400, unbekannte Betriebsart →
  400, `BEDINGUNG_MAX`).
- Konflikte in derselben Schreibtransaktion: gleicher Name (Betriebsart + Bezeichnung) im Einsatz
  → 409 „gibt es in diesem Einsatz schon“; Name einer Katalog-Sprechgruppe → 409 wie beim Anlegen
  (`katalog_gleichen_namens`, LLH-1645). Anders als das Anlegen ist der `PATCH` nicht idempotent
  auf einen vorhandenen Namen.
- Antwort: die `SprechgruppeAnzeige`. Wirkt die Änderung, Live-Ereignis (unten).

**`DELETE /api/incidents/{id}/talk-groups/{sg}`** (neu)
- Zugriff und 404 wie `PATCH`.
- In einer Schreibtransaktion: hat die Sprechgruppe noch Teilnehmer in einer der fünf
  Zuordnungstabellen (Führungsstelle, Abschnitt, Einheit, externe Stelle, Komponente), 409 ohne
  Zahl und ohne Namen („Die Sprechgruppe ist noch Stellen zugeordnet. Erst die Zuordnungen
  lösen.“): Zahl oder Namen verrieten Stellen, die die Person ohne Modulrecht nicht sieht. Sonst `vergiss(Element::Sprechgruppe(id))`
  (Skizzenlage `sg-<id>`, `src/AGENTS.md`/Fernmeldewesen: „jeder Löschpfad ruft `vergiss`“), dann
  die Zeile löschen. 204, Live-Ereignis.
- Die Zuordnungstabellen hängen per `ON DELETE CASCADE`; nach der Prüfung ist das nur ein Netz.

**Live-Ereignis `sprechgruppe`** (neu in `src/live/mod.rs`)
- Gesendet bei wirksamem Anlegen, Ändern und Entfernen einer einsatzlokalen Sprechgruppe. Der
  idempotente Treffer eines vorhandenen Namens sendet nichts: `anlegen_einsatz_lokal` meldet
  dafür, ob es eingefügt hat (`rows_affected` des `INSERT … ON CONFLICT DO NOTHING`). Die Antwort
  des `POST` bleibt unverändert (201 mit der Sprechgruppe).
- `modul_keys`: leer, denn die Liste `GET …/talk-groups` gehört keinem Modul (wie `Einsatz`).
  Begründung als Kommentar an der Stelle (Füll-Regel dort). Der gepinnte Test der ungegateten
  Ereignisse (`src/live/mod.rs`, `ungegatet_sind_nur_…`) wird bewusst nachgezogen.
- Client (`EINSATZ_STREAM_EVENTS`): das Ereignis frischt die Sprechgruppen-Liste des Einsatzes auf
  und alles, was ihren Namen trägt: Fernmeldewesen (Skizze, Kommunikationsplan), Einheiten,
  Abschnitte, Einsatzkopf (Führungsstelle). `sprechgruppen` fällt aus der Liste der Keys ohne
  Live-Ereignis (`queryKeys.ts`); der Wächter `queryKeys.guard.test.ts` hält das.

Wire-Felder des `PATCH`-Bodys: dieselben wie beim `POST` derselben Ressource (`bezeichnung`,
`betriebsart`, `hinweis`, `netz`, `sicherheit`), nicht englisch. Der Body ist der Teil-Patch des
bestehenden `EinsatzLokalBody` (wie `PatchKatalog` zu `KatalogBody`); englische Felder nur hier
hießen, dass dieselbe Sprechgruppe je Verb anders heißt (eigene Entscheidung 6). Keine
Response-Änderung; Typ-Codegen nur, falls Request-Typen generiert werden (`src/AGENTS.md`).

### Frontend: gemeinsame Bausteine

- **API** (`api/sprechgruppen.ts`): `aendereEinsatzSprechgruppe`, `entferneEinsatzSprechgruppe`.
- **`SkizzenAktionen`** bekommt `legeSprechgruppeAn`, `aendereSprechgruppe`,
  `entferneSprechgruppe` (umgesetzt in `useSkizzenAktionen.ts`). Damit schreibt jede Fläche des
  Fernmeldewesens über eine Schnittstelle, wie die Regel es für die Skizze schon verlangt.
- **Entfernen-Rückfrage** (neu, `fernmeldewesen/SprechgruppeEntfernenDialog.tsx`, Kern in
  `sprechgruppeZuordnen.ts` neben `ordneStellenZu`):
  - Titel „‹Zeichen› entfernen?“ (Zeichen wie am Bedingungszeichen, „DMO 505“).
  - Ohne Teilnehmer: Satz „Die Sprechgruppe wird aus dem Einsatz entfernt.“, Knopf „Entfernen“.
  - Mit Teilnehmern: Satz „‹Zeichen› ist n Stellen zugeordnet: A, B, C. Die Zuordnungen werden
    gelöst.“ (Namen verlinkt wie im Zuordnen-Dialog), Knopf „Lösen und entfernen“. Den
    Tagebucheintrag schreiben die Wege von Abschnitt, Einheit und Führungsstelle selbst; der Satz
    verspricht ihn nicht, weil externe Stellen und Komponenten keinen schreiben.
  - Ist die Teilnehmerliste nicht vollständig bekannt (`TeilnehmerAngabe` `unvollstaendig` oder
    `unbekannt`, etwa ohne Freigabe der Einheiten), ist „Entfernen“ schon im ⋮ bzw. Paneel gesperrt
    mit dem Grund aus `fehlendText` („Teilnehmer nicht vollständig bekannt: Einheiten nicht
    geladen“). Das `DELETE` wird dann nicht versucht.
  - Fehlt an einem Teilnehmer das Schreibrecht (`NetzStelle.schreibbar`), ist der Knopf gesperrt
    und der Satz nennt den Datensatz und den Grund (`rechtGrund`).
  - Ablauf: `loese` je Teilnehmer der Reihe nach, stoppt bei der ersten Ablehnung (Dialog bleibt
    offen, Grund über der Aktionszeile, Gelöstes bleibt gelöst), dann `entferneSprechgruppe`.
    Antwortet das `DELETE` mit 404 (gleichzeitig entfernt), gilt das als erledigt. Antwortet es
    mit 409 (inzwischen neu zugeordnet), steht der Grund im Dialog, der die neue Lage aus dem
    Netz zeigt.
  - Während der Folge ist Abbrechen gesperrt (wie `SprechgruppeZuordnenDialog`).
  - Kein Rückgängig nach dem Entfernen (Rückfrage ist die Sicherung). Verb „Entfernen“ wie
    „Stelle entfernen“ im Kommunikationsplan; Ort rot hinter dem Trenner im ⋮.
- **Bearbeiten-Dialog** (neu, `fernmeldewesen/SprechgruppeBearbeitenDialog.tsx`): Bezeichnung,
  Betriebsart (TMO/DMO), Netz, Sicherheit, Hinweis; `ErfassungsModal`, Ablehnung über der
  Aktionszeile (409-Text des Servers). Felder wie `stammdaten/SprechgruppeFormModal.tsx`, ohne
  Sortierung; ob die Felder als gemeinsamer Baustein herausgezogen werden, entscheidet der Plan.
- **Zuordnen-Dialog** bleibt `SprechgruppeZuordnenDialog` (LLH-2432), unverändert im Verhalten;
  er wird nur von zwei weiteren Stellen geöffnet.

### Frontend: Kanalbelegung (Funkplan › Sprechgruppen)

```
Sprechgruppe  Bedingung   Hinweis   Herkunft  Teilnehmer                              
TMO 311       TMO         Führung   Einsatz   Abschnitt Nord  Florian Nord 1   ⋮      [Teilnehmer hinzufügen …] ⋮
                                              Einheit 2. Zug  Rotkreuz 2/1     ⋮
DMO 505       DMO                   Katalog   keine                                   [Teilnehmer hinzufügen …]
```

- Primäraktion der Zeile: „Teilnehmer hinzufügen …“ öffnet `SprechgruppeZuordnenDialog`.
- Weitere (⋮ der Zeile), nur bei einsatzlokalen: „Bearbeiten …“, Trenner, „Entfernen“ (rot).
- Je Teilnehmer ein ⋮ mit „Aus ‹Zeichen› lösen“: ohne Rückfrage, mit Rückgängig. Die gelöste
  Zeile hält „Gelöst · Rückgängig“ (`components/useHoldGeloest.ts`); Rückgängig ordnet wieder zu
  (`ordneZu`). Ein `?nur_wenn_frei` braucht es nicht, eine Stelle kann viele Sprechgruppen tragen.
  Eine Komponente lässt sich hier ebenfalls lösen (ihr Weg ist `loese` wie bei allen).
- Ohne Schreibweg (ohne Verbindung, ohne Schreibrecht; `useSkizzenAktionen` liefert dann `null`):
  Aktionen gesperrt mit Grund, nicht ausgeblendet (`offline/AGENTS.md`, M16). Mobil bleibt die
  Kanalbelegung bedienbar: die Sperre für schmale Schirme sitzt nur in der Skizze.
- Ein Teilnehmer ohne Schreibrecht am Datensatz: sein „lösen“ ist gesperrt mit `rechtGrund`.
- Druck und Lagebericht: ohne Aktionen (wie heute).

### Frontend: Skizze

- **Schienen-Paneel** (`skizze/Eigenschaftspaneel.tsx`, Zweig `schiene`):
  - Knopf „Teilnehmer hinzufügen …“ unter den Teilnehmern (öffnet den Zuordnen-Dialog).
  - Bei einsatzlokaler Schiene mit Schreibweg: Bezeichnung, Betriebsart, Netz, Sicherheit und
    Hinweis als Inline-Angaben (`InlineAngabe`/`AuswahlAngabe`, das Muster des Paneels für
    Verbindung und Rufname) über `aendereSprechgruppe`; „Entfernen“ (danger) öffnet die
    Entfernen-Rückfrage. Katalog: Angaben lesend, wie heute.
  - Je Teilnehmer bleibt der Link; Lösen bleibt an der Stichleitung (heute schon da).
- **Palette:** unter „Anlegen“ ein vierter Knopf „Sprechgruppe“. Er öffnet einen kleinen Dialog
  (Bezeichnung, Betriebsart) als neue `AnlegenArt` `'sprechgruppe'` in `SkizzenDialoge.tsx`;
  danach steht die Schiene auf der Fläche (Weg wie „Auf die Fläche“) und ist gewählt. Rückgängig
  (`skizzenBefehle.ts`) gibt es nur, wenn der Name vorher nicht im Netz stand (sonst war das
  Anlegen der idempotente Treffer einer vorhandenen Sprechgruppe): es entfernt die Sprechgruppe
  wieder, solange sie keine Teilnehmer hat; sonst scheitert der Schritt mit dem Grund des Servers.
  Ein anderer Arbeitsplatz, der in denselben Sekunden denselben Namen anlegt, meint dieselbe
  Sprechgruppe; dieses Restfenster wird hingenommen.
- **„Verbinden mit …“:** findet die Suche keine Sprechgruppe und keine Stelle mit dem getippten
  Namen, steht als letzter Eintrag „„505“ als Sprechgruppe anlegen“ (`anlegenEintrag` aus
  `components/anlegenInAuswahl.tsx`; verglichen wird gegen die Bezeichnungen aller Sprechgruppen
  des Netzes). Wahl → zweiter Schritt wie die Artwahl: „Betriebsart“ mit zwei Knöpfen TMO und DMO
  → anlegen, dann `ordneZu(quelle, neu.id)`. Ein Fehler beim Zuordnen lässt die angelegte
  Sprechgruppe stehen (sie ist dann in der Palette), der Grund steht im Dialog. Rückgängig nimmt
  wie bei jedem Zuordnen nur die Zuordnung zurück; die Sprechgruppe bleibt.
- Recht und Sichtbarkeit wie die übrigen Skizzenwege: Palette nur mit Recht auf Skizzeneigenes und
  nicht mobil; das Anlegen der Sprechgruppe selbst braucht nur Schreibzugriff auf den Einsatz.

### Regeln und Doku

- `frontend/src/fernmeldewesen/AGENTS.md`:
  - Funkplan: „Die Tabellen bleiben schreibgeschützt.“ → „Die Funkplan-Tabelle bleibt
    schreibgeschützt.“
  - Sprechgruppen: „flach, schreibgeschützt“ ersetzen durch die Kanalbelegung als Ansicht der
    Sprechgruppe (LLH-2413): Teilnehmer hinzufügen über den Zuordnen-Dialog, lösen je Teilnehmer
    mit Rückgängig, einsatzlokale bearbeiten und entfernen (Rückfrage, Lösen über die Einzelwege,
    Server 409 mit Teilnehmern); geschrieben nur über `SkizzenAktionen`.
  - Fernmeldeskizze: Palette legt auch Sprechgruppen an; „Verbinden mit …“ bietet das Anlegen an.
  - Live: Ereignis `sprechgruppe`.
- `frontend/AGENTS.md`, Regel „Eine Verknüpfung steht an beiden Enden“, Punkt 3: in der Liste der
  Leseflächen „Funkplan“ → „Funkplan-Tabelle“ (die Kanalbelegung ist das Ende „Sprechgruppe“).
- `src/AGENTS.md`: falls dort Live-Ereignisse aufgezählt sind, `sprechgruppe` ergänzen (der Plan
  prüft es).
- Anwenderkapitel `docs/anwender/kapitel/funkplan.md` nach der Mitänderungsregel; Bilder, falls das
  Kapitel die Kanalbelegung zeigt.
- `scripts/adr-fuer.sh` vor der Umsetzung über die berührten Pfade; eine neue ADR ist nicht
  vorgesehen (die Regel steht in den Bereichsdateien).

## Eigene Entscheidungen (zum Abnicken)

1. Kein Tagebucheintrag für Bearbeiten und Entfernen der Sprechgruppe selbst; die gelösten
   Zuordnungen schreiben ihre Einträge wie bisher (Skizze: „kein ETB je Änderung“).
2. Rechte für `PATCH`/`DELETE` wie fürs Anlegen: Schreibzugriff auf den Einsatz, kein Modul.
3. Bearbeiten in der Kanalbelegung als Dialog, in der Skizze inline im Paneel (jeweils das Muster
   der Fläche).
4. `DELETE` auf eine schon entfernte Sprechgruppe ist 404; der Client nimmt es als erledigt.
5. Katalog-Sprechgruppen: in Kanalbelegung und Skizze nur Teilnehmer, kein Link in die Stammdaten
   (die sind Admin-Fläche).
6. Der `PATCH`-Body trägt die Feldnamen des `POST` (deutsch), als Teil-Patch eines bestehenden
   Typs; die Route selbst ist englisch (`/talk-groups/{sg}`).
7. Externe Stellen und Komponenten bekommen keinen Tagebucheintrag beim Lösen (wie heute); die
   Texte versprechen ihn nicht.
8. Entfernen ist gesperrt, solange die Teilnehmer nicht vollständig bekannt sind; die 409 des
   Servers nennt weder Zahl noch Namen.
9. Rückgängig nach „Anlegen › Sprechgruppe“ nur, wenn der Name vorher nicht im Netz stand; nach
   dem Anlegen in „Verbinden mit …“ nimmt Rückgängig nur die Zuordnung zurück.

## Dem Plan überlassen

- Ob die Formularfelder aus `SprechgruppeFormModal` als Baustein herausgezogen werden.
- Genaue Key-Liste des Live-Ereignisses im Client.
- Testschnitt: Rust-Integrationstests für `PATCH`/`DELETE` (404 fremd/Katalog, 409 Name, 409
  Teilnehmer, Lage geräumt, Live gesendet), Vitest für Rückfrage-Kern und Zuordnen-Folgen,
  Komponenten-Tests für Kanalbelegung und Paneel, e2e nur, wenn bestehende Funkplan-Specs die
  Kanalbelegung schon bedienen.
