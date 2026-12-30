# Druck — Regeln

Gilt für `frontend/src/druck/`, `components/druck/` und jede Seite mit Druckwurzel, ergänzt
`frontend/AGENTS.md`. Pfade relativ zu `frontend/src/`.

**Gedruckt wird über den Browser, nie auf dem Server** (Herleitung
`openspec/changes/archive/2026-09-29-lfh-22-druck-export/design.md`, Grundsatz aus
`docs/superpowers/specs/2026-06-02-lage-lageberichte-design.md`). Einzige Ausnahme: das PDF des
Ausgangs (Fax und Mail-Anhang) baut der Server, ADR-0110; es ersetzt keine Druckansicht.

- **Eine Druckwurzel je Seite** (`data-lfh="druckwurzel"`); Mechanik nur in `druck/druck.css`
  (global in `main.tsx`, nur unter `@media print`; `@page` ist die gepinnte Ausnahme; Rest `display: none`, **nie** `visibility: hidden` + `position: absolute`).
  **Zweite gepinnte Ausnahme: die Abdeckung „Sitzung beendet“** (LLH-2206,
  `html[data-lfh-verdeckt]`, gesetzt von `useSeiteVerdeckt`, `auth/AGENTS.md`): solange sie steht,
  druckt keine Wurzel und nichts von der App, nur der verdeckende Dialog; die Ausblende-Regel der
  Wurzel ruht dann, sonst verschwände auch er. Die Regeln dort tragen nur `display: none`. `*Print.css` tragen
  nur Eigenheiten. Beschreibung und Hinweis im Kopf von `EinsatzSeite` („Stand womöglich veraltet“)
  stehen nie auf Papier; `druck.css` blendet sie samt Hülle für jede Wurzel aus. Nachweis
  `druck/druck.test.ts` und die Specs aus `DRUCK_SPECS` (`playwright.config.ts`:
  `druck-fluss`, `etb-druck`, `fernmeldeskizze-druck`, `meldebild-druck`, `funkplan-druck`,
  `fuehrungsorganisation-druck`, `dokument-anlage-druck`, `hilfe-druck`,
  `einsatzbericht-deckel-druck`, `koerperschema-druck`, `gefahren-druck`, `schichtplan-druck`,
  `registrierliste-druck`, `einsatzakte-druck`, `kopfhinweis-druck`, `regieplan-druck`, `auswertung-druck`) in Chromium, Firefox und WebKit (LFH-729, LFH-915: Mechanik unter
  Druckmedium). Druck-Specs mit Lagekarte (`lagekarte-druck`) stehen in `KARTEN_DRUCK_SPECS`:
  Chromium und WebKit, denn der headless Firefox hat kein WebGL2 (LLH-1051).
  Seitenzählung und Logo belegt das Chromium-PDF (`e2e/pdf-kern.ts`). Den echten Umbruch in
  Firefox und Safari zeigt nur das Blatt (Handprüfung). Eine neue Druck-Spec gehört in
  `DRUCK_SPECS` der `playwright.config.ts`.
- **Druckkopf** `components/druck/Druckkopf.tsx` steht in der Wurzel. Druckknöpfe auf Druckseiten
  sind `DruckKnopf`, im Seitenkopf `useDruckNebenwege` (LFH-1079); beide über `useDrucken` (wartet auf Organisation und Logo, höchstens `LOGO_FRIST_MS`; bereit = Daten da,
  nicht „letzter Abruf gelungen"). **Kein
  `window.print()` direkt**, nie aus dem Passiv-Effekt. `useDrucken` druckt über
  `components/druck/druckDialog.ts`: bleibt `beforeprint` aus (Safari stellt den Druck bei offenem
  Live-Strom zurück, LFH-1105), schließt es den Strom in derselben Aufgabe und öffnet ihn danach
  neu (`pausiereLiveStroeme`, Vollabgleich). `components/druck/useDruckModus.ts`
  schaltet, was CSS nicht kann (`beforeprint`/`afterprint`).
- **Wortlaut und Platz der Druckeinstiege** (LLH-1836, Spec `druck-dokumente`, „Druckeinstiege
  heißen nach ihrer Wirkung“, „Druckeinstiege stehen im Kopf“, „Module ohne eigenen Druck“;
  Herleitung `openspec/changes/archive/2026-11-18-zqw0kax3-drucken-ein-name/design.md`):
  - **Zwei Wörter nach Wirkung.** „Drucken / als PDF“ öffnet sofort den Druckdialog,
    „Druckansicht“ öffnet eine eigene Druckseite; druckt diese ein anderes Dokument als die Seite des
    Einstiegs, steht es davor („Einsatzbericht – Druckansicht“, „Registrierliste – Druckansicht“).
    Die Wörter stehen nur in `components/druck/useDruckNebenwege.ts` (`DRUCKEN`, `DRUCKANSICHT`,
    `druckansichtVon`, `druckansichtNebenweg`) und am `DruckKnopf`; Wächter
    `druck/druckWortlaut.guard.test.ts`.
  - **Zwei Plätze.** Was die ganze Seite druckt, ist ein Nebenweg im Seitenkopf (`weitere` der
    `EinsatzSeite` bzw. `NebenwegeImKopf`), auch Kräfteübersicht, Funkplan, Kommunikationsplan,
    Organigramm, Schichtplan und Planung; wer vorher aufklappen muss, gibt `useDruckNebenwege` ein
    synchrones `vorDemDruck`. Was ein Objekt in der Seite druckt, steht über `NebenwegeImKopf` im
    `aktion` seines `Paneel` (Auftrag, Registrierung). Nie in einer Werkzeugzeile im Inhalt oder am
    Ende eines Paneels. Auf der Druckseite selbst ist `DruckKnopf` ihre Aktion.
  - **Bewusst ohne eigenen Druck:** Einheiten und Fahrzeuge (stehen samt Besatzung im Druck der
    Kräfteübersicht), Meldungen (im ETB), die Liste der Lageberichte (jeder Lagebericht druckt sich auf
    seiner Seite). Die Hilfe „Drucken und Export“ nennt diese Wege.
- **Übung im Druck** (LLH-1725, Regel: `frontend/AGENTS.md`, Rahmen, „Übung“): der Druckkopf zeigt
  „ÜBUNG“, sobald sein `einsatz` (`DruckEinsatz`) die Einsatzart `uebung` trägt. Wer ihn aufruft,
  reicht `einsatzart` mit durch. `druck.css` setzt eine solche Wurzel auf die benannte Seite
  `uebung` mit Randfeld je Blatt (Chromium). Ein Blatt mit eigener benannter Seite `X` braucht eine
  Variante `X-uebung` mit demselben Format und Randfeld bei seinem Blatt; die Wahl steht in
  `druck.css` (Wächter `druck/uebungSeiten.guard.test.ts`). Ein Blatt ohne Druckkopf trägt
  `DruckUebung` im Titel (Bild-Anlage). Firefox und WebKit kennen keine Randfelder (LLH-2634):
  dort trägt die Wurzel einer Übung links einen Streifen mit „ÜBUNG“ als Hintergrund (`repeat-y`,
  `print-color-adjust: exact`), der über jede Seite läuft; `position: fixed` wiederholt WebKit
  nicht. Er hängt nur unter den Weichen `-moz-appearance` / `hanging-punctuation`, nie am Lageplan
  (Wächter in `druck/druck.test.ts`). Seitenzahlen gibt es dort nur über die Fußzeile des
  Browsers. Belegt nur der echte Druck (Firefox über Puppeteer, WebKitGTK), wie der Umbruch.
- **Ohne Organisation druckt nur die Hilfe** (LFH-1096): `DruckKnopf ohneOrganisation` wartet
  nicht auf Kopf und Logo und fragt `/api/organization` gar nicht (die Hilfe ist ohne Anmeldung
  offen). Jedes Druckstück einer Organisation oder eines Einsatzes bleibt beim Druckkopf. Die
  Mappe der Hilfe beginnt jedes weitere Kapitel auf neuer Seite (`data-lfh="druck-kapitel"`),
  Nachweis `e2e/hilfe-druck.spec.ts`; dort auch die Bilder der Kapitel (LFH-1128): Breite und
  Umbruch nur über die `img`-Regeln der Druckwurzel hier, keine eigene Druckregel der Hilfe.
- **Schriften nur über die FontFace-API** (LFH-1108, `theme/schriften.ts`): WebKit baut
  `@font-face`-Schnitte beim Druckstart neu auf und lädt sie nach. Safari zählt die Seiten im
  ersten Durchlauf mit der Ersatzschrift und schneidet ab, was mit der Webschrift danach wächst.
  Kein `@font-face` im CSS der App (`theme/schriften.test.ts`); was der Bildschirm nicht braucht,
  lädt die App nach dem Laden im Leerlauf, damit der Druck es vorfindet.
- Ein Editor druckt nie seine `<textarea>` (`MarkdownEditor` `druckfassung`).
- **Abschnittstitel stehen im Titelblock** (LFH-1008): Firefox setzt `break-after: avoid` nicht
  um, ein Titel bliebe allein am Seitenende. Titel und erster Block teilen sich eine Hülle
  `data-lfh="titelblock"`, die `druck.css` nicht brechen lässt. Überschriften im Markdown fasst
  `components/markdownTitelbloecke.ts` zusammen; einen Abschnittstitel außerhalb des Textes gibt
  man `Markdown` als `titel` (Lesefassung) bzw. dem Editor als `druckTitel` (Entwurf: der Abschnittskopf
  des Bausteins `entwurf/DokumentEntwurf` weicht auf Papier, `entwurf/dokumentEntwurf.css`). Wirkung nur im echten Firefox-Druck sichtbar
  (Minimalprobe `docs/superpowers/specs/2026-09-25-lfh-22-belege/lfh-813/werkzeug/`).
  Im Einsatzbericht (LFH-1098, `druck/einsatzbericht/Bloecke.tsx`) reichen Block und Abschnitt
  ihre Titel an das erste Inhaltsstück weiter: eine Liste nimmt sie mit ihrer ersten Zeile auf
  (`druck/ZeilenListe.tsx`, auch für den Auftragsdruck; zwei Subgrids desselben Rasters, die
  Etikettspalte bleibt gleich breit), eine Tabelle bis
  `KURZE_TABELLE` Zeilen ganz, aber nur in Firefox (`titelblock-tabelle` unter
  `@supports (-moz-appearance: none)`): Chromium hält Titel, Kopf und erste Zeile selbst
  zusammen, eine Hülle rückte dort die ganze Tabelle weiter. Vor einer längeren steht der
  **Deckel** (LFH-1124, Herleitung
  `openspec/changes/archive/2026-10-10-lfh-1124-firefox-titel-lange-tabelle/design.md`): Titel
  und eine Kopie der Tabelle (`aria-hidden`), von der nur Kopf und erste Zeile Höhe haben, die
  übrigen Zeilen sind Maßzeilen der Höhe 0 und halten die Spalten beider Tabellen gleich. Im
  Firefox-Druck bricht er nicht, deckt weiß (`print-color-adjust: exact`) und liegt über der
  echten Tabelle, die um `--druck-kopfhoehe` hochgezogen ist und deren erste Zeile dort eine
  Maßzeile ist. Im Markup ist der Deckel `display: contents` und die Kopie `display: none` ohne
  eigene Hülle: jede Box zwischen Titel und Tabelle trennte in Chromium den Titel ab. Im
  Firefox-Druck brechen Spaltenköpfe am Deckel nicht um, sie müssen kurz bleiben. Nachweis
  `e2e/einsatzbericht-deckel-druck.spec.ts`, Umbruch mit der Verschiebeprobe im `werkzeug/` der
  Change.
- **Lageplan der Lagekarte** (LLH-1051, Spec `lagekarte-druck`): Nebenweg über
  `useDruckNebenwege({ vorbereiten })`; `vorbereiten` nimmt die Karte auf
  (`pages/lagekarte/kartenAufnahme.ts`: `once('render')` + `toBlob`, nie `preserveDrawingBuffer`)
  und meldet erst mit geladenem Bild `true`. Die Druckwurzel (`LageplanDruck.tsx`) hängt nur vom
  Knopf bis `afterprint` (`useLageplan.ts`): Strg+P ohne Knopf druckt nie ein altes Bild. A4 quer
  über `@page lageplan` (`lageplanDruck.css`, Muster `dokumentAnlagen.css`). **Ein Blatt, was auch
  darauf steht:** das Blatt vermisst sich beim Einhängen und bei `beforeprint` unsichtbar in
  Seitenbreite (`data-messen`, echte Schriften, Logo geladen) und gibt dem Bild den Rest
  (`lageplanBildHoehe`); Breite, Leiste und „Maßstab ca. 1 : N“ folgen. Ein festes Bildmaß kippte
  mit Logo im Kopf auf zwei Blätter. Keine Containerabfrage für Druckmaße: Chromium setzt beim
  Drucken jedes Element mit Größen-Eindämmung (`container-type: size`) auf die nächste Seite.
  Die Legende entsteht
  nur aus dem Gezeichneten (`lageplan.ts`), nie aus den Schaltern: eine gesperrte Ebene hat keine
  Daten und steht deshalb nirgends.
- **Tabellen im Druck** (LFH-548): Neutralisierer der `KatalogTabelle` stehen in `druck.css` für
  jede Druckwurzel, beide Hüllen (`.ant-table-body`/`-content`), antds Messzeile aus, Zellen
  brechen um. Nachweis immer mit ausgelöstem `beforeprint` (`e2e/funkplan-druck.spec.ts`), nicht nur
  `emulateMedia`: erst ohne `sticky` ragte eine Baumtabelle über A4.
- **„In Lagebericht übernehmen“ ist EIN Aufruf** (LFH-548): `POST …/situation-reports`/`…/orders`
  mit `abschnitte` als Startinhalt (`AnlegenBody<A>`, Schlüssel wie beim PATCH, doppelt → 400),
  kein POST + PATCH; Fehler an die Seite.
- **ETB-Druck** (`pages/EtbDruckPage.tsx`, `etb/EtbDruckTabelle.tsx`): schlichtes `<table>` nach
  `lfd_nr`, Vollabruf `etb/druckAbruf.ts` über die bestehende Liste, Drucken erst komplett;
  `einsatzKeys.etbDruck` nicht live, `refetchOnMount: 'always'`. Eine Zeile bricht nicht über
  den Rand, außer sie ist überlang (LFH-1009, `etb/druckUmbruch.ts`, Mechanik
  `tr[data-lfh='druck-ueberlang']` in `druck.css`): der freigegebene Lagebericht steht mit vollem
  Text im ETB und beginnt trotzdem auf Seite 1.
  **Laufzeile** (LLH-1837, Spec `etb-druck`, „Einsatz und Stand auf jeder Seite“): Einsatz und
  Stand stehen als erste Zeile im `thead` und wiederholen sich mit dem Tabellenkopf (Chromium,
  Firefox; WebKit nicht), nie als Text im `@page`-Randfeld. Den Einsatznamen bildet
  `druckEinsatzName` aus `Druckkopf.tsx` für Kopf und Laufzeile gleich. **Systemeinträge stehen
  verdichtet** an ihrer Nummer: Nr. und Zeit, dann eine Zelle über vier Spalten (`etb/etbDruckTabelle.css`),
  nie zusammengefasst und ohne Schalter.
- **Druckansichten am Handy** (LFH-956): Einsatzbericht und ETB-Druck bleiben bei 390 px im
  Layout-Viewport. Ihre Bildschirmregeln stehen in `druck/druckansichtSchmal.css`, nur unter
  `@media screen`, nie in `druck.css`; das Blatt bleibt unberührt. Gate im mobilen Kontext,
  auch nicht-privilegiert: `e2e/druckansicht-mobil-kern.ts`.
- **Modul-Listen-Druck** (LFH-727, Herleitung
  `openspec/changes/archive/2026-10-01-lfh-727-druck-modul-listen/design.md`): `/einsaetze/:id/{personen|tiere|schaeden}/druck`
  über den Rahmen `druck/ListenDruckSeite.tsx` und `druck/DruckTabelle.tsx` (schlichtes `<table>`,
  aufsteigend nach Registriernummer); Einstieg als Nebenweg `weitere` der `EinsatzSeite` im Kopf
  der Liste (LFH-963), auch ohne Schreibrecht. Der Seitenfilter reist in der Adresse (`personenDruckPfad` usw.), fehlend =
  „alle“; gefiltert wird mit der Funktion der Liste. Keys `personenDruck`/`tiereDruck`/`schaedenDruck`
  nicht live, außerhalb des Offline-Lagebilds. Query-Felder einzeln an den Rahmen geben, nie das
  Ergebnisobjekt (`useQuery` beobachtet nur, was die Seite liest).
- **Auftragsdruck** (LLH-1171, Herleitung `openspec/changes/archive/2026-10-12-ianaw5k1-auftrag-drucken/design.md`):
  `/einsaetze/:id/auftraege/:auftragId/druck` (`pages/AuftragDruckPage.tsx`, Pfad
  `auftragDruckPfad`), Einstieg nur als „Druckansicht“ im Kopf des Detailpaneels eines Auftrags,
  auch ohne Schreibrecht. Gedruckt wird nie aus dem Detailpaneel, wie der Befehl nur auf seiner
  Vollseite. Abruf über den bestehenden Einzelabruf unter dem nicht-live Key `auftragDruck`
  (Schnappschuss, „Neu laden“). Die Feldfolge des Blatts steht im Schemakern (`druckFelder` in
  `auftraege/auftragsschemaKern.ts`, auf `READ_ORDER` gebaut), nie als eigene Liste; das Blatt
  (`auftraege/AuftragDruckBlatt.tsx`) setzt sie über `druck/ZeilenListe.tsx`.
- **Schichtplan** (LLH-1557, Spec `kraefte-schichtplan`, „Schichtplan drucken“):
  `/einsaetze/:id/abloesung/schichtplan/druck` (`pages/SchichtplanDruckPage.tsx`, Pfad
  `schichtplanDruckPfad`, Wahl in der Adresse: `sicht=person` und `auswahl` mit dem Schlüssel
  von Posten oder Person), Einstieg „Druckansicht“ neben „Excel“ im Seitenkopf, solange die Ansicht
  Schichtplan steht (`abloesung/schichtplan/ausgabe/useSchichtplanAusgabe.tsx`; die Planung nimmt
  `useAusgabeNebenwege` beim Reiter „Plan“).
  Nicht-live Key `schichtplanDruck`, `DRUCK_ABFRAGE`, `gcTime: 0`. Die Blätter
  (`abloesung/schichtplan/ausgabe/SchichtplanBlaetter.tsx`) lesen nur den Ausgabeplan
  (`ausgabePlan.ts`, aus dem Einsatz über `ausEinsatzPlan.ts` mit den Zeilen der Ansicht, damit
  Aushang und Raster dieselbe Folge haben); eine spätere Quelle (Vorplanung) bekommt einen eigenen
  Adapter, die Blätter bleiben. Wahl, „Neu laden“, `DruckKnopf`, Hinweise und Blätter teilt die
  Seite mit `planung/PlanungDruckPage.tsx` über `abloesung/schichtplan/ausgabe/SchichtplanDruckInhalt.tsx`;
  Rahmen und Laden bleiben je Seite. Jedes Blatt ist ein `druck-kapitel` mit eigenem Druckkopf
  (`ebene={2}`). Nachweis `e2e/schichtplan-druck.spec.ts` (drei Engines, PDF in Chromium).
- **Personendruck nur über `GET …/persons/print`**: jeder Abruf schreibt einen `druck`-Eintrag in
  `person_zugriff_audit`, ohne Eintrag keine Daten. Nie über `listePersonen` oder deren Cache;
  Optionen aus `druck/abfrageOptionen.ts` (`retry: false`, `refetchOnMount: 'always'`,
  `networkMode: 'always'` — offline scheitern statt den alten Stand druckbar zeigen), `gcTime: 0`. Tiere und Schäden drucken über ihre Liste, ohne Protokoll.
- **Druckansicht einer Person** (LLH-1120, Spec `druck-dokumente`, „Druckansicht einer Person“,
  Muster Auftragsdruck): `/einsaetze/:id/personen/:pid/druck` (`pages/PersonDruckPage.tsx`, Pfad
  `personDruckPfad`), Einstieg als Nebenweg „Druckansicht“ des Personendetails, auch ohne
  Schreibrecht, nie am Gerät (`geraetDarf('person-druck')` ist überall falsch, die Route steht in
  keiner Routenliste; einzige Ausnahme beim Personendruck ist die Registrierliste, unten).
  Geladen nur über `GET …/persons/{pid}/print`, das jeden Abruf als `druck`
  mit `person_id` ins Zugriffsprotokoll schreibt; Optionen wie beim Listendruck
  (`DRUCK_ABFRAGE`, `gcTime: 0`), eigener nicht-live Key `personDruck`, „Neu laden“ holt neu.
  Eine unbekannte Person steht als solche da, ohne Druckknopf. Das Blatt
  (`personen/PersonDruckBlatt.tsx`) zeichnet das Körperschema mit `modus="druck"` ohne Fläche in
  `currentColor`: Sternchen und Liste unterscheiden sich durch Nummer und Form, nie durch Farbe
  (Nachweis `e2e/koerperschema-druck.spec.ts`, schwarz-weiß).
- **Registrierliste einer Betreuungsstelle** (LLH-1616, Spec `betreuung-registrierung`,
  Herleitung
  `openspec/changes/archive/2026-11-10-iw8hjb93-registrierliste-drucken/design.md`):
  `/einsaetze/:id/betreuung/:stelleId/registrierliste/druck` (`pages/RegistrierlisteDruckPage.tsx`)
  und am Gerät `/geraet/:id/betreuung/registrierliste/druck`, beide über
  `betreuung/registrierung/RegistrierlisteDruckSeite.tsx` und `EinsatzPfade.registrierlisteDruck`;
  Einstieg „Registrierliste – Druckansicht“ im Kopf des Paneels „Registrierung“, auch ohne
  Schreibrecht. Geladen nur
  über `GET …/positions/{sid}/registrations/print`, das in EINER Transaktion (`write_retry!`) je Person einen
  Eintrag der eigenen Art `registrierliste` schreibt (nie listenweit, nie `druck`: das Protokoll
  trennt ihn vom Personenblatt) und erst nach dem Commit liefert. Eine Bezugsperson, die nicht auf
  der Liste steht, fällt aus dem Haushaltskopf. Unverträglichkeiten
  nur mit `?unvertraeglichkeiten=1` (Schalter in der Adresse, im Key, im Druckkopf
  „Gesundheitsangaben“); ohne liefert der Server das Feld nicht. Nicht-live Key
  `registrierlisteDruck`, `DRUCK_ABFRAGE`, `gcTime: 0`. **Einzige Ausnahme zu „Personendruck nie am
  Gerät“:** die Betreuungsstelle druckt die Liste ihrer eigenen Stelle
  (`geraetDarf('registrierliste-druck')`, `geraet/AGENTS.md`). Ein Haushalt ist ein `tbody`, der
  nicht bricht (`registrierlisteDruck.css`). Nachweis `e2e/registrierliste-druck.spec.ts`.
- **Gefahrenseite** (LLH-1364, Spec `gefahrenmatrix`, „Die Gefahrenseite druckt das gewählte
  Gebiet“): die Seite druckt sich selbst (`gefahren-print-root`, Nebenweg
  „Drucken / als PDF“ erst mit geladener Matrix, auch ohne Schreibrecht), das gewählte Gebiet mit
  Legende, Matrix und Liste „Erläuterungen“. Gebiet, Warnstufe und Beurteilung stehen im
  Druckkopf; Gebietsliste, Gebietskopf, Beurteilungszeile und Hinweise tragen
  `gefahren-no-print`. Die Matrix lässt im Druck ihre stehende Kopfzeile fallen
  (`useDruckModus`). Stufen trägt auf Papier das Kürzel, die Marke „mit Erläuterung“ ist ein Rand
  in `currentColor` und steht damit schwarz ohne Hintergrunddruck; die Schraffur „nicht anwendbar“
  setzt `pages/gefahren/gefahrenPrint.css` schwarz mit `print-color-adjust: exact`. Nachweis
  `e2e/gefahren-druck.spec.ts`.
- **Einsatzbericht** (LFH-726, `pages/EinsatzberichtDruckPage.tsx`, `druck/einsatzbericht/`,
  `openspec/changes/archive/2026-10-01-lfh-726-einsatzbericht/design.md`): Route `einsatzdaten/bericht` (erbt die
  nie gesperrten Einsatzdaten), Einstieg „Einsatzbericht – Druckansicht“ im Kopf der
  Einsatzdaten-Seite und in der Palette.
  Vollständig oder gar nicht: `berichtFreigabe` entscheidet VOR dem Abruf (im Einsatz
  ausgeblendet → „nicht genutzt“, Rollensperre → Sackgasse mit den Modulen); ein 403 im Abruf ist
  „kein Zugriff“, nie ein leerer Bestand. Eine neue Quelle braucht ihre Zeile in `quellen.ts` mit
  dem Gate der Route. EIN nicht-live Schnappschuss-Key `einsatzKeys.einsatzberichtDruck`. Personen
  und Schäden gelangen nur als Zählung in `verdichtung.ts`; die Darstellung bildet nur deren
  Objekt ab.
- **Blöcke wählbar** (LFH-902, `druck/einsatzbericht/auswahl.ts`,
  `openspec/changes/archive/2026-10-05-lfh-902-einsatzbericht-bloecke-auswaehlen/design.md`): Positivliste
  `?bloecke=` über `einsatzberichtPfad`/`parseBerichtAuswahl`, ohne Parameter der Standardumfang
  (die sieben Blöcke aus LFH-726), Unbekanntes fällt weg. Weiche, Abruf und Verdichtung nur für
  gewählte Blöcke (`nicht-gewaehlt`), die Auswahl steht im Schnappschuss-Key und als „Umfang“ im
  Druckkopf. Eine Quelle nennt alle Blöcke, die aus ihr schöpfen. Anlagen stehen am Ende und sind
  aus; die Personal-Anlage nimmt nur Name, Funktion, Einheit und Zeiten (Feld-Whitelist) und setzt
  „Personenbezug“ in den Kopf.
- **Hilfeleistungen, Kurzbericht, Materialverbrauch** (LLH-1575, Spec `einsatzbericht`): Block
  `hilfeleistungen` im Standardumfang nach der Bilanz, zählt mit den Funktionen aus
  `personen/personenBilanz.ts` (`anlassbild`, `kontakteJeStunde`, `istTransportiert`,
  `kontakteJeEinheit`), nie mit einem zweiten Zähler. Rettungsmittel und Angaben „gegen Rat“
  liefert die eigene Quelle `personenVerbleibAngaben` (`GET …/persons/whereabouts-details`,
  jüngster Verbleib ohne Übergabe); die Kennung verlässt die Verdichtung nicht. Der Kurzbericht ist
  nur eine Voreinstellung der Auswahl (`KURZBERICHT` in `auswahl.ts`) mit eigenem Namen im Kopf,
  kein Dokument und kein Parameter. Die Anlage `materialverbrauch` liest aktives und
  herausgenommenes Material.
- **Einsatzakte** (LLH-1835, Spec `einsatzakte`, Change `hsdhm2ki-einsatzakte`):
  `einsatzdaten/akte` (`pages/EinsatzakteDruckPage.tsx`, `druck/einsatzakte/`), EINE Druckwurzel,
  je Kapitel ein `druck-kapitel` mit eigenem `Druckkopf` (`ebene={2}`). Die Kapitel bauen auf den
  Bausteinen der Einzeldrucke (`Bloecke`, `EtbDruckTabelle`, `PersonenDruckTabelle`,
  `AbschnittsText`/`LageberichtText`, `DokumentAnlagenBlaetter`), nie auf deren Seiten. Weiche
  `akteFreigabe` vor dem Abruf über `AKTE_MODULE` (gespiegelt in `crates/lifeline-fuehrung/src/einsatzakte/mod.rs`),
  `freigabeDesModuls` aus dem Bericht, alles oder nichts. Ein Abruf, nicht-live Key
  `einsatzakteDruck`, `DRUCK_ABFRAGE`, `gcTime: 0` (Betroffene über `…/persons/print`). Befehle
  und Lageberichte nur freigegeben, je Kette der Kopf (`kettenKoepfe`), wie das ZIP. Das ZIP ist
  ein Link mit `download`, kein Blob.
- **Org-Branding** (`PATCH /api/organization`, `…/organization/logo`, PNG/JPEG ≤ 1 MiB,
  Virenscan) liegt außerhalb der Schwärzung (`schwaerzung_registry.rs`).
