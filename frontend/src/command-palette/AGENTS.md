# Sprungpalette — Regeln

Gilt für `frontend/src/command-palette/`, ergänzt `frontend/AGENTS.md`. Pfade relativ zu
`frontend/src/`.

- ↵ öffnet, **Strg/⌘+↵** oder Strg/⌘+Klick im anderen Fenster des Arbeitsplatzes (LLH-2729,
  `arbeitsplatz/fensterZiele.ts`; ohne eins entsteht ein neues), **→** am Textende zeigt die
  Lese-Vorschau in der Palette (Esc/← zurück; Esc **muss** `preventDefault` rufen). Tippziel
  (Chevron) an jeder Zeile mit Vorschau: kein `Button`, `aria-hidden`, `mousedown` abgefangen,
  Maße aus `vorschauZielStil` (`zeilenStil.ts`).
- `Befehl.ziel` ist die Marke, `ausfuehren(oeffnung?)` reicht `'anderesFenster'` durch;
  Navigationszeilen nur über `sprungZu` (`command-palette/typen.ts`; Guards `befehle.test.ts`, `datensaetze.test.ts`). Ohne
  Ziel kein Rückfall auf ↵.
- Neue Vorschausorte: `VorschauZiel` + Zweig in `command-palette/Vorschau.tsx` (exhaustiv), Ziel
  in der Quellentabelle von `datensaetze.ts` (nicht in `befehlFuer`), Inhalt als wiederverwendbares Lese-Bauteil
  (`personen/PersonVorschau.tsx`). Vorschau liest das Listenfach per `select` über
  `command-palette/datensatzAbfrage.ts` (gleicher Schlüssel, `queryFn`, `FRISCH_MS`), kein
  Detailfach — außer beim Lagebericht, dessen Liste nur Kopfdaten trägt (LFH-931,
  `lageberichtAbfrage`, ebenfalls mit `FRISCH_MS`); ETB über `lfdNr` nur bei gleicher `id`; fehlt der Satz, sagt `VorschauZustand` es.
  Verweise in der Vorschau schließen die Palette.
- **Zeiger** (LFH-1055): eine Zeile markiert sich nur bei **bewegtem** Zeiger (`onMouseMove`
  mit Positionsvergleich, nie `onMouseEnter`); sonst stiehlt ein ruhender Zeiger beim Öffnen und
  Tippen die Markierung, und ↵ öffnet nicht den besten Treffer. Bei offener Palette gehören
  Bearbeitungstasten dem Suchfeld: der Provider ruft für `filter-zuruecksetzen`
  (Strg/⌘+Rücktaste) kein `preventDefault`.
- **Startansicht** (LFH-1055): jeder Befehl steht einmal, in der obersten Gruppe, die ihn führt
  (Kernschlüssel `kernId` in `CommandPalette.tsx`: `ausgefuehrt:<id>` → `<id>`,
  `zuletzt:<modul>` → `modul:<modul>`). Bei aktiver Suche gilt `ohneOrdnungsdubletten`.
- **Fußzeile** einzeilig in jeder Dichte: feste Maße (`tasteStil`), keine Dichte-Polsterung;
  Präfixe mit Kurzwort aus `PALETTE_MODI.kurz`, kein erklärender `title` (LFH-1078).
- **Zeigerart** (LFH-982): Tasten- oder Tippwege entscheidet allein `useViewport().istBeruehrung`
  (primärer Zeiger), nie die Breite; ein Fükw mit schmalem Fenster behält die Tastenhinweise. Bei
  grobem Zeiger: im Kopf der Knopf „Sprungpalette schließen“ statt der Esc-Marke (Kante
  `schliessKnopfMass`, Boden 48, wächst mit der Staffel), keine Tastenmarke (`kbd`) in Fußzeile
  und Zeilen, in der Fußzeile der Liste die Präfixe aus `modiMitPraefix()` als Chips (antd-`Button`,
  `aria-pressed`, Zeichen `aria-hidden`, `mousedown` abgefangen, aktiver Chip nimmt das Präfix weg),
  in der Vorschau „Öffnen“. Die Touch-Fußzeile bricht nie um. Der Tastaturvertrag gilt auf beiden
  Wegen unverändert.
- **Fokuszeile** (LFH-507): „Status setzen“ öffnet das `StatusWahl`-Menü der Zeile, die den Fokus
  hat. Die Ebene hängt am Primitiv, ihre Wurzel ist die Zeile (`[data-row-key]` bzw.
  `datensicht-karte`), kein eigener Auswahlzustand. `nurMitFokus` hält zeilengebundene Aktionen aus
  dem Anzeige-Fallback; der Leerfall ist die tragende Aussage (`StatusWahl.palette.test.tsx`).
- **Adresszeile** (LFH-638, `adressSprung.ts`): „Adresse auf Lagekarte suchen“ steht im
  Vorgabemodus immer zuletzt und nie vorausgewählt, auch allein nicht (Stufe 3, Score hinter
  jedem Treffer, Gruppe `ortssuche` zuletzt; Vorgabe -1 in `CommandPalette.tsx`). Sie **springt nur** (`lagekartePfad(id, { ort })`); die Palette fragt den
  Geocoder nie. Rechte wie der Koordinatensprung über `useLagekarteZugang`.
- **Ansichten** (LLH-1127): jede Sprungmarke des Modulmenüs (`einsatz/sprungmarken.ts`, Regel
  LFH-620 in `frontend/AGENTS.md`) steht als Zeile der Gruppe „Ansichten“ direkt unter „Module“,
  Id `ansicht:<key>`, Icon und Name des Zielmoduls als Kontext, Suche über `schlagworte` und
  `hinweis` der Marke. Angeboten nur bei `istModulFreigegeben(zielModul)`, gesperrt nie (im Menü
  steht sie dann mit Schloss). Merkbar wie `navigation`, nicht im Modul-Gedächtnis. Eine neue
  Marke ist ein Eintrag in der Tabelle, keine Palette-Zeile von Hand.
- **Treffer** (y3zh5ymv D1, `fuzzy.ts`): kein Fuzzy-Abgleich. Jedes Suchwort trifft einen
  Wortanfang in Label oder Schlagwort oder ab `TEILWORT_MIN` (3) Zeichen ein Teilwort; verglichen
  wird in `normalisiere`-Form (klein, Umlaute als Umschrift). Datensätze tragen weitere Merkmale
  (`merkmale` in der Quellentabelle, Fahrzeugtyp, Kennzeichen, Funktion); trifft nur ein Merkmal,
  steht es mit „ · “ an der Zeile. Module tragen Synonyme in der Registry (`ModulEintrag.schlagworte`).
- **Schnellaktionen** (`SCHNELLAKTIONEN` in `befehle.ts`, Guard `schnellaktionen.guard.test.ts`):
  das Ziel liegt unter dem Modulpfad des **eigenen** Trägers, und eine Seite dieses Moduls liest
  den deklarierten `parameter` als Literal (`X.get('neu')`, `X.get('zeichnen')`, `X.has('ansicht')`).
  `neu` ist die Erfassung (`?neu=1`), `zeichnen` der Zeichenmodus der Lagekarte (LFH-825, Träger
  `lagekarte`, `?zeichnen=<zonentyp>`), `ansicht` eine Ansicht des Moduls (y3zh5ymv D4,
  „Fahrzeugstatus setzen“ → `?ansicht=tableau`; Parser in `routing/deeplinks.ts` zählen nicht als
  Leser). Eine Zeile ohne Leser gibt es nicht. Die Reihenfolge der Tabelle ist die **feste Folge**;
  angezeigt wird nach der **gezählten Nutzung je Benutzer** (`schnellaktionZaehler.ts`, Schlüssel
  `schnellaktionen_zaehler` am Server, Standbild beim Öffnen wie das Gedächtnis), die feste Folge
  gilt bei Gleichstand (Spec `sprungpalette`, „Schnellaktionen nach Nutzung geordnet“; Pins in
  `befehle.test.ts`, `befehle.modulstatus.test.ts`). Bestandszeilen ohne `kennung`, neue mit;
  braucht eine Zeile ein zweites Modul, trägt sie `braucht`. Die Zeile
  trägt Icon und Namen des Trägermoduls (`kontext`), die Beschriftung heißt Objekt + Verb
  („Person erfassen“); wer eine Beschriftung ändert, legt die alte als Schlagwort ab (LFH-1055).
  Jede Zeile fragt das Recht ihres eigenen Moduls (LLH-2282, `darfSchreibenIn(modul)` im
  Kontext), ein anderes Modul trägt sie als `rechtIn` („Lagemeldung erfassen“ schreibt in den
  Meldungen). Ein abweichendes Recht trägt die Zeile selbst: `recht: 'zugriff'` zeigt sie nur,
  wer den Zugriff eines laufenden Einsatzes verwaltet (`darfZugriffVerwalten`, „Mitglied
  aufnehmen“, LFH-1170); `recht: 'erfassen'` zeigt sie schon mit `darfErfassungBeantragen` im
  Modul (Erfassungsrecht, Antrag am Spiegel; LLH-2006), nur an ETB-Eintrag und Meldung, den
  Erfassungen hinter dem Erfassungs-Gate des Servers. Liegt das Ziel in einer Sektion der Einstellungen, liest das Layout
  `EinsatzEinstellungenPage.tsx` den Parameter (Zuordnung über den Dateinamen) und reicht ihn per
  `Outlet`-Context weiter.
  Funkplan und Kommunikationsplan gehören zum Fernmeldewesen (LLH-1180, `SEITE_MODUL` im Guard).
  „Anruf erfassen“ trägt seit i6k6mzed das eigene Modul `infotelefon` (`InfotelefonPage.tsx`).
- **Dialogzeilen** (`DIALOG_SCHNELLAKTIONEN` in `befehle.ts`, LLH-2312): eine Schnellaktion, die
  nicht springt, sondern einen Dialog über der aktuellen Seite öffnet („Erinnerung anlegen“). Eigene
  Tabelle ohne `pfad` und `parameter`, also außerhalb des Guards; sie steht in derselben Gruppe und
  derselben Ordnung nach Nutzung, die feste Folge setzt sie hinter `SCHNELLAKTIONEN`. Die Palette
  lebt über dem Einsatzrahmen und ruft den Dialog über `oeffneDialog` im Kontext, das `useBefehle`
  als Fensterereignis mit `einsatzId` schickt (`erinnerung/ereignis.ts`); ohne Öffner (außerhalb
  eines Einsatzes, Gerät) fehlt die Zeile. Sie trägt die Marke des Tastenkürzels, das denselben
  Dialog öffnet, und keine `ziel` (Strg/⌘+↵ bleibt wirkungslos).
