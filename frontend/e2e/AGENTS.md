# e2e — Regeln

Gilt für `frontend/e2e/`, ergänzt `frontend/AGENTS.md`. Pfade relativ zu `frontend/`.

- **e2e prüft nur, was nur der Browser oder ein Ablauf zeigt** (LLH-1665, Spec `e2e-zuschnitt`):
  Abläufe über mehrere Seiten und Geometrie, Überlauf, Trefffläche, Kontrast, Fokus, Gesten,
  Druck, Kartengrafik, Service Worker, mehrere Tabs. Logik einer einzelnen Seite (Filter,
  Sortierung, Validierung, Text aus einer gemockten Antwort) gehört nach Vitest, Serververhalten
  nach `tests/`. Wer einen Fall streicht oder verschiebt, hält eine Mutationsprobe am
  übernehmenden Test fest. Herleitung:
  `openspec/changes/archive/2026-11-12-teqsdpas-e2e-testpyramide/design.md`.
- **Layout-Gates laufen in jedem Lauf vollständig** (LLH-1665, D1): keine Auswahl der Seiten
  nach dem Diff, auf `alpha` wie im PR mit Label `voll`. Gespart wird im Gate selbst.
- **Angemeldet wird über die API** (LLH-1665): `anmeldenPerApi` aus `e2e/anmelde-kern.ts`, dahinter
  `anmelden`, `anmeldenAls`, `anmeldenAlsAdmin`, `wechsleZu…`. `{ startseite: false }`, wenn der
  nächste Schritt ohnehin ein `goto` ist. Das Formular füllen nur die Specs, die die Anmeldung
  selbst prüfen; Riegel `lfh/e2e-anmeldeformular` (`frontend/lint/riegel-plugin.js`) mit Ausnahmeliste in
  `frontend/.oxlintrc.json`.
  Wer die Kanalmeldung an andere Tabs braucht (Konfliktdialog, LFH-387), meldet im zweiten Tab
  über die Anmeldeseite an (`anmeldenImFormular`): die API-Anmeldung meldet nichts an andere Tabs.
  Einen Einsatz, dessen Dialog der Fall nicht prüft, legt `einsatzPerApi` aus `e2e/einsatz-kern.ts`
  an.
- **Wenige Ladungen je Test** (LLH-2734): ein voller Seitenaufruf kostet im CI 4–8 s
  (Vite-Dev-Server, drei Worker). Eine Schleife über Breiten, Stufen oder Datensätze mit je eigenem
  `goto` wird ein Test je Fall (`for (…) test(…)`), statt am Budget entlangzulaufen; Vorbild
  `datensicht-schmal.spec.ts` (LFH-464) und `etb-chronologie.spec.ts` (S4). `test.setTimeout` nie
  unter die CI-Vorgabe von 90 s setzen: `test.setTimeout(60_000)` hebt lokal die 30 s an, KÜRZT
  aber unter `CI` das Budget.
- **Eine Ladung je Dichtestufe** (LLH-1665): `ladeInDichte(page, pfad, dichte)` aus
  `e2e/trefflaeche-kern.ts` statt `goto` und danach `stelleDichte` (das lud jede Seite zweimal).
  `stelleDichte` bleibt für einen Stufenwechsel auf einer schon offenen Seite.
- **Eine neue Seite der Lebenslinie misst `e2e/lebenslinie-kern.ts`** (Vorbild
  `lebenslinie-messung.spec.ts`), kein eigenes Gate je Seite:
  - `bereiteMessungVor(page)` einmal vor dem ersten `goto`, dann
    `ladeInUmstaenden(page, pfad, { hand, licht, breite })` (390, 1280 oder 1440; für den Rahmen auch
    820, 844 quer und 1600) statt `ladeInDichte`:
    Es stellt auch das Licht. Nacht gibt es nur auf neuen Seiten.
  - `messeSeite(page, umstaende, name)` misst die frisch geladene Seite ganz: Ziele, Abstände,
    Schrift, Kontrast, Überstand, blaue Tasten, Festes, Verschiebung und den Fokus mit Tab und
    Umschalt+Tab. Vorher auf den Inhalt warten, sonst misst es das Gerippe.
  - `messeStand(page, umstaende, name)` misst dasselbe ohne Verschiebung und Fokus, für jeden Zustand
    danach: offene Akte, offenes Blatt, Alarm (`stelleAlarme`). Zustände nacheinander auf einer
    Ladung, neun Fälle aus Breite und Hand mit wechselndem Licht statt aller 27; kein Fall über 15 s.
  - Gemessen wird nur in `.ll`. Ein Mangel wird behoben, nicht ausgenommen; was der Kern auslässt
    (`ALTE_TEILE`, `QUER_ERLAUBT`, `GRUPPEN_TEILE`, `SCHWEBEND`), steht dort mit Grund. Abstände zählen
    auch zwischen Kopf, Seite, Platz und unterem Rand, solange nichts gerollt ist: nicht vorher rollen.
  - Ob etwas am unteren Rand ganz im Bild steht, prüft `expectGanzImBild`, nicht `ratio: 1`: Ab
    Chromium 161 (CI) sitzt Klebendes bis zu ein halbes Pixel tiefer. Die Cloud-Sitzung prüft mit
    einem älteren Chromium und zeigt das nicht.
  - Ein zweiter System-Admin kommt aus der Vorbereitung des Laufs (`LL_ADMIN`), nicht aus der Spec:
    Hat eine andere Spec eine zweite Org angelegt, antwortet die Anlage mit 403 (ADR-0134).
  - Wer den Kern ändert, ergänzt `lebenslinie-kern.spec.ts`: kleine stehende Seiten, je Fall genau
    der Befund, den er nennen muss.

- **`toBeVisible()` ist kein Beleg für Klickbarkeit** (LFH-355) — klicken. Ein Test, der eine
  Überdeckung umgeht, testet den Nutzerzustand nicht.
- **Ein Layout-Gate misst jeden rollenabhängigen Zustand auch nicht-privilegiert** (LFH-435):
  Beobachter, Org-Führungskraft bzw. Führungspersonal über `e2e/rollen-kern.ts` (Seeding als
  Admin, Wechsel im selben Kontext). Der Rollenzweig ist VOR der Messung Vorbedingung
  (Hinweis steht, Aktion gesperrt oder abwesend), die Mutationsprobe macht nur den
  Nicht-Admin rot. Freistellungen in Gate 1 nennen die Rolle. Inventar:
  `openspec/changes/archive/2026-09-30-lfh-435-e2e-gates-nicht-privilegiert/pruefliste.md`.
  **Die Modulsperre per Override ist eine eigene Achse** (LFH-820): der Admin ist nie gesperrt,
  deshalb sät der Admin die Sperre per Einsatz-Override (`benoetigte_rolle: 'admin'`, nie
  `sichtbar: false`, keine Org-Vorgabe) und der Beobachter misst; Vorbedingung „gesperrte Zeile
  bzw. ‚—‘ mit Grund steht“. Träger `nav-schmal`, `lage-dashboard-schmal`; Inventar:
  `openspec/changes/archive/2026-10-03-lfh-820-layout-gates-modulsperre-override/pruefliste.md`.
  Kräfte-Seiten (LLH-1270): Gate 3 und `fokus-verdeckung` messen die Einheit-Ansicht mit
  gesperrtem Personal („Ohne Besatzung“, `seedEinheitPersonalGesperrt` in `e2e/einheit-fixture.ts`),
  dort zusätzlich als Führungspersonal, weil die Sperre auch Schreibziele ändert. Ebenso den
  Sperrzweig der Seite Kräfte, von Fahrzeugen, FMS-Tableau, Bereitstellungsräumen und Ablösung
  (LLH-1462, `SPERR_SZENARIEN` in `e2e/kraefte-sperre-fixture.ts`): Vorbedingung je Seite ist
  der sichtbare Grund und keine 403 beim Laden.
- **Warten auf einen Zustand, nie auf die Uhr; ein Wackler wird behoben oder gestrichen**
  (LLH-2090): kein `waitForTimeout`, auf einen Zustand warten (`expect(…)`, `expect.poll`,
  `toPass`). Ist das Abwarten selbst der Prüfgegenstand (Doppeltipp-Fenster, „bleibt stehen“),
  steht der Grund an der Zeile: `// oxlint-disable-next-line lfh/e2e-wartezeit -- <Grund>`.
  Riegel `lfh/e2e-wartezeit`, Bestand vom 24.11.2026 in `frontend/.oxlintrc.json`; die Liste
  wird nur kürzer. Ein Test, der erst im Wiederholversuch grün wird, steht in der Zusammenfassung
  des Jobs „e2e-Bericht“ (`scripts/e2e-wackler.mjs`). Wer ihn anfasst, sucht die Ursache; kein
  zusätzlicher Wiederholversuch, keine Wartezeit, kein `test.skip`/`fixme`, um ihn grün zu
  bekommen. Ist die Ursache nicht zu finden, wird der Test gestrichen und der Grund steht im
  Commit, mit einer Aufgabe für die Lücke. `retries` in `playwright.config.ts` bleibt bei 1.
- **Keine Grenze in Millisekunden:** Sie misst die Maschine, nicht die Seite. Soll etwas flüssig
  bleiben, zählt der Test die Arbeit: neu gestaltete Elemente, gezeichnete Zeilen, Messungen je Bild
  (`zaehleArbeit` in `lebenslinie-strom.spec.ts`). Läuft in der App eine Frist, die hier niemand
  prüft, stellt der Test sie weit (`ROLL_FRIST_MS` in `lebenslinie-seite.spec.ts`) oder hält die Uhr
  der Seite an (`rueckweg.spec.ts`).
- **e2e wartet nie auf `networkidle`** (LFH-385): der SSE-Strom der Einsatzrouten lässt das Netz
  nie ruhen (parallel rot, `--workers=1` grün). Gewartet wird auf einen Inhaltsanker; Riegel
  `lfh/e2e-riegel` für `e2e/**` (`frontend/lint/riegel-plugin.js`).
- **Ein Umweg über `route.fetch` geht durch `durchreichen(route)`** aus `e2e/netz-kern.ts`, sobald
  die Route schreibende Anfragen treffen kann (LLH-2190, ADR-0141): Playwright reicht `Origin`
  weiter, aber kein `Sec-Fetch-Site`, und hinter dem Vite-Proxy weist die Herkunftsprüfung den
  Umweg mit 403 ab.
- **Die echte Antwort eines Umwegs geht mit ihrem Körper raus** (`body: await antwort.body()`
  bzw. `json`), nie allein als `fulfill({ response })` (LLH-2519): sonst liest Playwright den
  Körper erst beim Ausliefern aus `context.request`, und den leert `context.close()` am Testende
  vor dem Schließen der Seite. Ein Handler, der genau dann ausliefert, macht den grünen Test mit
  „Fetch response has been disposed“ rot.
- **Der Admin ist Betreiber** (LLH-2222, ADR-0135): das e2e-Backend startet mit
  `--betreiber admin`. Ohne die Angabe verlöre der Admin Datenträger, Anmeldewege und
  Karten-Registry, sobald eine Spec eine zweite Org anlegt (`e2e/einsatz-spiegel.spec.ts`).
- e2e ist selbsttragend, braucht aber das Debug-Binary; Schritt 7 baut bei Bedarf den Prod-Bundle
  (`prod_bundle_bereitstellen`; Service Worker für `e2e/lagekarte-offline-precache.spec.ts`,
  ausgeliefert vom e2e-Backend über `src/static_files.rs`).
- **Kontrast misst eingeschwungen** (LFH-702): jede Messung in `e2e/kontrast-kern.ts` (`pruefe`,
  `kontrast`, `randKontrast`) wartet zuerst die endlichen Animationen an Element und Vorfahren ab;
  ein Übergang braucht keine eigene Wartezeit, ein Wert unter dem Boden ist in jedem Lauf rot.
  Einen Zustand, den erst JavaScript setzt (antds Zeilen-Hover: `td.ant-table-cell-row-hover`),
  sichert der Test vor der Messung als Vorbedingung zu.
- **Ein ausgehängtes Ziel misst neu, nie leer** (LFH-1035): `locator.evaluate` löst und wertet in
  zwei Schritten aus; hängt die Seite das Element dazwischen neu ein, liefert `getComputedStyle`
  leere Werte. Der Kern prüft `isConnected` und liest neu (`amEingehaengten`), nur bei diesem
  Fehler. Ein sichtbarer Hinweis ist kein stehender: der erste Abgleich des Org-Stroms ruft eine
  Liste ohne Daten neu ab, und ihr Fehlerzweig wird ersetzt und neu eingehängt.
- **Der Admin schreibt mit dem Standard-Rufnamen „ELW 1“** (LFH-894): `e2e/globale-vorbereitung.ts`
  setzt ihn einmal je Lauf (je Shard eigenes Backend). Ohne ihn hielte die Von/An-Pflicht jeden
  Eintrag über die Oberfläche auf. Wer die Rufname-Abfrage prüft, nimmt eine frisch angelegte
  Person (`etb-standard-rufname.spec.ts`); ein per API gesäter ETB-Eintrag trägt `von` und `an`.
- **Einen Einsatz über die Oberfläche legt nur `e2e/einsatz-kern.ts` an** (LFH-1114):
  `einsatzDialogOeffnen` wartet, bis der Dialog „Neuen Einsatz anlegen“ ausgezoomt ist; ein
  früherer Klick fiel unter Last neben „Anlegen“ (kein POST, Dialog offen). Wer die Oberfläche
  nicht prüft, legt über die API an. Riegel `lfh/e2e-riegel` für `e2e/**`. Allgemein gilt
  der nächste Punkt.
- **Erst klicken, wenn der Dialog steht** (LLH-2067, nach LFH-1114 und LLH-2065): in ein
  antd-Modal, ein Popconfirm oder ein Popover erst klicken, tippen oder messen, wenn
  `dialogSteht(page, name)` bzw. `eingeblendet(locator)` aus `e2e/dialog-kern.ts` ihn als
  stehend meldet. Während der Einblendung (`ant-zoom-appear`, `ant-zoom-big-appear`) nimmt er
  unter Last keinen Klick sicher an, und jeder Kasten ist skaliert. Geprüft wird am Ziel und
  seinen Vorfahren, nie seitenweit. Riegel `lfh/e2e-einblendung`: kein Literal mit `ant-zoom`
  in `e2e/**` außer `dialog-kern.ts` und `doku-bilder/` (eigener Kern mit angehaltener Uhr).
  Specs, die heute ohne Wartezeit klicken, stellt um, wer sie ohnehin ändert. Herleitung:
  `docs/superpowers/specs/2026-11-22-djjc6x03-dialog-erst-eingeblendet-design.md`.
- **Der Bildlauf der Anwenderdoku ist kein e2e-Lauf** (LFH-1128): `e2e/doku-bilder/*.bilder.ts`
  laufen nur über `playwright.doku.config.ts` (`pnpm doku:bilder`, Backend mit Demo-Daten,
  eigene Temp-DB); `playwright.config.ts` schließt den Ordner aus. Regeln:
  `docs/anwender/AGENTS.md`, „Bilder“. Backend-Binary, Ports, Env-Hygiene und Vite-Start teilen
  beide Konfigurationen über `e2e/lauf-kern.ts`.
- **Ein Lauf räumt sein Temp-Verzeichnis selbst** (LLH-1666, Spec `e2e-lauf-aufraeumen`): DB und
  `karten/` des Backends legen beide Konfigurationen nur über `createRunDir` aus `e2e/run-dir.ts`
  an, mit `deleteOnExit` im Hauptprozess: er löscht es bei seinem Ende, auch nach roten Tests oder
  einem Webserver, der nicht startet (ein `globalTeardown` liefe dort nicht). Verwaiste
  Verzeichnisse älter als 24 h räumt der nächste Lauf. Kein `mkdtemp` an anderer Stelle: auf dem
  eigenen CI-Runner und jedem Laptop bliebe es liegen. Selbsttest
  `scripts/e2e-run-dir.test.mjs` (Schritt 11 des Gates).
- **In der Cloud-Sitzung startet ein Ersatz-Chromium aus `/opt/pw-browsers`** (LLH-1439): fehlt
  der Build, den das Playwright des Repos erwartet, nehmen beide Konfigurationen und Schritt 7 des
  Gates den dort vorinstallierten (`fallbackChromiumPath` in `e2e/lauf-kern.ts`);
  `playwright install` ist dort gesperrt. Mit installiertem Browser ändert sich nichts. Firefox
  und WebKit bringt das Abbild nicht mit: dort `PW_PROJEKTE=chromium`.
- **Wer sich mit einem per API angelegten Konto anmeldet, legt es über `e2e/konto-anlegen.ts` an**
  (LFH-1121): die Anlage stellt jedes Konto unter Änderungszwang, der erste Passwort-Login endete
  sonst in „Neues Passwort festlegen“ statt auf `/einsaetze`. Der Helfer erledigt den Erstwechsel
  in einem eigenen API-Kontext. Konten nur für Listenzeilen brauchen ihn nicht.
- **Wer den Wortlaut eines Systemeintrags im ETB prüft, blendet sie ein und klappt die Bündel auf**
  (kwc2yszv D6, LLH-1106): in der Vorgabe sind Systemeinträge ausgeblendet, das ETB öffnet er
  über `etbMitSystem(einsatzId)` (`system=an`). Drei und mehr aufeinanderfolgende stehen als eine
  Bündelzeile, ihr Text ist nicht im DOM: nach dem Laden `systemBuendelAufklappen(page)`. Beide
  aus `e2e/etb-kern.ts`; sonst bestünde auch eine `toHaveCount(0)`-Prüfung nur, weil der Text
  ausgeblendet oder zugeklappt ist.
- **Wer in WebKit Seitenfehler sammelt, navigiert nicht über laufende Abrufe** (LLH-1051): ein
  `goto`, das eine noch ladende Seite verlässt (Einsatzliste direkt nach der Anmeldung über das
  Formular, Org-Strom, Sitzungsprobe), bricht deren Abrufe ab. WebKit meldet jeden davon als
  Konsolenfehler „… due to access control checks.“, und Playwright reicht ihn in WebKit als
  `pageerror` weiter; die App hat keinen Fehler. Anmelden über die API und als erste Seite die
  geprüfte laden (`anmeldenOhneStartseite` in `e2e/lageplan-kern.ts`), nicht die Meldung filtern.
- **Specs mit Lagekarte laufen nicht in Firefox** (LLH-1051): der headless Firefox hat hier und in
  der CI kein WebGL2, die Karte (maplibre) entsteht nicht. Druck-Specs mit Karte stehen deshalb in
  `KARTEN_DRUCK_SPECS` (`playwright.config.ts`, Chromium und WebKit), nicht in `DRUCK_SPECS`.
  Umgekehrt prüfen Specs in `OHNE_WEBGL_SPECS` die Karten OHNE Kartengrafik (LLH-1353,
  LLH-1370, Lagemonitor LLH-1377): in Firefox wie sie sind, in Chromium mit dem Init-Skript `ohneWebgl2`
  (`e2e/kartenFixture.ts`), das `getContext('webgl2')` `null` liefern lässt.
- **Wer eine Fremdänderung über den Live-Strom erwartet, wartet vorher auf `/live`** (LLH-1317):
  der Server abonniert erst mit der Antwort auf `GET /api/incidents/<id>/live`, und die Seite
  ruft beim Verbindungsaufbau nicht nach. Schreibt der „andere Schirm“ früher, bleibt das Banner
  unter Last aus (Gate 1, Sammelbanner 390 px). Je Seitenaufbau (`goto`, `reload`) eigens warten:
  `waitForResponse` vor dem Schritt anlegen, danach abwarten.
- **Zurück zum Admin über `wechsleZuAdmin`** (LLH-1317): ein Objekt `{ …, passwort: ADMIN_PW }`
  im Spec meldet GitGuardian als echtes Passwort.
- **Der e2e-Server stellt weder Mail über SMTP noch Fax über sipgate noch Nachrichten an einen
  Homeserver zu** (LLH-2093, LLH-2095, LLH-2094): `playwright.config.ts` startet ihn mit
  `--ausgang-testzusteller` (nur Debug-Build, nimmt Mail und Matrix an, Faxe über das Fax-Doppel)
  und einem frischen `LIFELINE_GEHEIMNIS_SCHLUESSEL` (`e2eGeheimnisSchluessel` in
  `e2e/lauf-kern.ts`), damit sich Passwort, Token und Access-Token der Anbindungen speichern
  lassen. Anbindungen und Stellen legt der Spec über die API an (`e2e/ausgang.spec.ts`); die
  Verbindungsprüfung der Matrix-Anbindung erreicht keinen Homeserver, eine gestörte Anbindung hält
  den Versand nicht auf. Das Fax-Doppel meldet ein Fax bei der ersten Abfrage (30 s nach der
  Übergabe) als gesendet.
- **Der e2e-Server fragt kein echtes Wetter** (LLH-2523): `playwright.config.ts` startet ihn mit
  `--wetter-doppel` (nur Debug-Build, `crates/lifeline-fachmodule/src/wetter/doppel.rs`). Jeder verortete Einsatz bekommt
  dann dasselbe ruhige Wetter: Warnzelle „Musterstadt“, **keine Warnung**, trockene Vorhersage,
  Messung von vor zehn Minuten. Ohne das ging der Server an Bright Sky, und eine amtliche Warnung
  des Tages stand als Alarm „Unwetterwarnung“ in Alarmzone und Handy-Leiste. Ein Spec stellt das
  Wetter also nicht mehr nur, um eine Warnung loszuwerden. Braucht er eine Warnung oder andere
  Werte, stellt er sie selbst über `page.route` auf `/api/incidents/{id}/weather`
  (`e2e/wetter-pegel.spec.ts`, `wetterStub` in `e2e/gate1-ueberlauf.spec.ts`).
- **Der e2e-Server geht nicht nach draußen** (LLH-2616): `playwright.config.ts` startet ihn mit
  `--ohne-aussennetz` (nur Debug-Build, `crates/lifeline-kern/src/ausgehend.rs`). Jeder Abruf des Servers an ein
  nicht-lokales Ziel scheitert sofort wie ohne Netz, Loopback bleibt erreichbar (zweite Instanz,
  Attrappen auf `127.0.0.1`). Gemessen am 19.12.2026 ging ein Lauf sonst an Pegelonline
  (Zeitreihen, sobald ein Spec Pegel über die echte API festlegt) und je Start an das
  Katalog-Manifest der Offline-Karten; NINA und die übrigen Fachebenen nur, wenn ein Spec sie
  zuschaltet. Braucht ein Spec Werte einer Außenquelle, stellt er die Antwort des Servers im
  Browser über `page.route` (`/api/map/overlays/…`, `/api/incidents/{id}/gauges`), nie über
  das echte Netz. Der Browser selbst lädt nichts von draußen; Karten und Fachebenen gehen über
  den Server.
- **Ein Mauszug lässt erst nach dem festgehaltenen Zielstand los** (LLH-2588, LLH-2617): nach der
  letzten Bewegung nie direkt `page.mouse.up()`, sondern `lasseLosUeber(page, ziel)` (Ziel
  markiert) bzw. `lasseLosVersetzt` (freier Zug, Element am Ziel) aus `e2e/zug-kern.ts`. dnd-kit
  hält Ziel und Versatz erst im Render nach der Bewegung fest; kommt das Loslassen unter Last
  vorher an, endet der Zug über keinem Ziel oder am alten Versatz. Ein neues dnd-kit-Ziel trägt
  dafür `data-darueber={isOver ? 'ja' : undefined}`. Gegenprobe: letzte Bewegung und Loslassen
  ohne Pause per CDP (`Input.dispatchMouseEvent`).
