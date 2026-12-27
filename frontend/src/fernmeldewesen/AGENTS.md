# Fernmeldewesen — Regeln

Gilt für `frontend/src/fernmeldewesen/`, `pages/FunkplanPage.tsx`, `pages/KommunikationsplanPage.tsx`,
`einsatz/einsatzleiter.ts`, `einsatz/fuehrungsstelle.ts` und `crates/lifeline-fachmodule/src/fernmeldewesen/kommunikation.rs`,
`crates/lifeline-fachmodule/src/fernmeldewesen/fernmeldeskizze.rs`; ergänzt `frontend/AGENTS.md`. Pfade relativ zu `frontend/src/`.

**Fernmeldewesen** (LLH-1180, `openspec/changes/archive/2026-10-13-nrptfg8r-fernmeldewesen-modul/design.md`): eigenes
Modul `fernmeldewesen` (Kategorie Kommunikation) mit Funkplan, Fernmeldeskizze, Sprechgruppen und
Kommunikationsplan; die Dateien liegen unter `fernmeldewesen/` (umgezogen mit LLH-1602).
Die Besetzung (Sachgebiete im Kasten „Einsatzleitung“ von Skizze und Kommunikationsplan) kommt aus
den Mitgliedern (`GET …/members`, ohne eigenes Modulrecht, über
`fuehrung/besetzungAusMitgliedern.ts`; i6k6mzed D7) und ist eine eigene Quelle mit Weiche
(`fernmeldewesen/useNetzQuellen.ts`, Quelle „Mitglieder“): fehlt sie, steht „—“ mit Grund bzw.
„Mitglieder: nicht geladen“, nie die ganze Seite.
Seiten prüfen `useModulFreigabe(einsatzId, 'fernmeldewesen')` fail-closed (der Rahmen rendert bei
gescheitertem Freigabeabruf). Die API-Pfade liegen unter `…/staff/comms-plan…` und
`…/staff/comms-sketch…` (Marker `Fernmeldewesen`, `PFAD_KEY`), live über `fernmeldewesen`, Keys
unter `einsatzKeys.fernmeldewesen*`. Reiter nur über `fernmeldewesen/FernmeldewesenReiter.tsx`, in
der Folge Kommunikationsplan · Funkplan · Fernmeldeskizze (LLH-2601). **Adressen** (LLH-2601): die
Modulroute `fernmeldewesen` ist der Kommunikationsplan (`kommunikationsplanPfad`, Startseite), der
Funkplan die Unterroute `fernmeldewesen/funkplan` (`funkplanPfad`); die Darstellung des Funkplans
ist Zustand der Adresse (`?ansicht=`, per `replace`, Vorgabe „Funkplan“ ohne Parameter, wie
`?reiter=` der Aufträge, LLH-1432), Zurück landet im selben Reiter. Alte Adressen leiten um:
`fernmeldewesen?ansicht=…` auf den Funkplan (`fernmeldewesen/FernmeldewesenStart.tsx`, alle
Parameter bleiben), `fernmeldewesen/kommunikationsplan` auf die Modulroute. Die
Altadressen `stab/funkplan` und `stab/kommunikationsplan` leiten dauerhaft um und gehören über
`ALTPFAD_MODUL` (`einsatz/modulRegistry.ts`) dem Fernmeldewesen; Sprungmarken und Palette prüfen
dessen Freigabe (`istSprungGesperrt('fernmeldewesen')`).

**Funkplan S6** (LFH-548; seit LLH-2602 Tabelle je Sprechgruppe nach DV 810.3 Anl. 7):
Unterroute `fernmeldewesen/funkplan` des Moduls (`funkplanPfad`, bis LLH-2601 Startseite); die Seite prüft
die Freigabe des Fernmeldewesens selbst (ihre Listen hängen an anderen Modulen). Abgeleitet im Client
(`fernmeldewesen/funkplanTabelle.ts`, Ansicht `FunkplanTabelleAnsicht.tsx`), kein Endpunkt: je Sprechgruppe ein
Block (laufende Nummer, Langsechseck nur aus `skizzenZeichen.tsx`, Zweck, Bedingung), Zeilen Lfd a, b, …
mit Stelle, Rufname, Rolle (leitet: Führungsstelle, sonst der eindeutig oberste Abschnitt), Telefon,
Bemerkung („auch in n“, „geplant“, „über ‹Abschnitt›“); am Ende „ohne Sprechgruppe“. Menge und Folge der
Blöcke wie die Kanalbelegung (`sprechgruppenplan.ts`). Fahrzeuge sind keine Zeilen. Eigene `<table>` mit
einem `tbody` je Block, nicht `Datensicht`: kein Sortieren, Filtern, Aufklappen. Jede Liste mit eigener
Weiche (`api/abrufZustand.ts`), fehlend = „—“ mit Grund. Lücken nur, was `fernmeldewesen/luecken.ts`
zählt, am Ort über `eingabeAmOrt/` (`AmOrt`, `LueckeAmOrt`) und je Stelle nur am ersten Vorkommen, jede mit
`data-luecke="<stelle>:<art>"` für ‹ › im Plankopf (`PlanKopf.tsx`); Ausschnitt und „Nur Lücken“ nur über
`funkplanTabelleSicht`, Nummern bleiben die des ganzen Plans. Telefon (Festnetz/Mobil aus `verbindungen`,
LLH-1134): Schirm ab `xl`, Druck immer (`useDruckModus`), Lagebericht nie; unter `xl` steht die Lücke
„+ Telefon“ in der Bemerkung, unter `md` rücken Rufname und Bemerkung unter die Stelle. Druck A4 hoch, Kopf wiederholt, ein Block bricht nicht unter
seinem Kopf (`pages/funkplanPrint.css`); die Anlage der Skizze druckt dieselbe Tabelle. Die eigene
Führungsstelle (LFH-849, `einsatz/fuehrungsstelle.ts`): erfasst (`fuehrungsstelleErfasst`, die eine
Regel) ist sie erste Zeile ihrer Sprechgruppen und Gegenstelle der obersten Abschnitte in
`verbindungsurteil`; sonst nennt `gegenstelleHinweis` sie als Hinweis (nicht gezählt) an der Wurzel
des Plans (`PlanWurzel` in `pages/FunkplanPage.tsx`), dort auch die Leitstelle ohne Verbindung oder
ohne Stelle („+ Leitstelle“ öffnet „Externe Stelle anlegen“ mit Art Leitstelle). Ein Paneel „Lücken“
gibt es nicht mehr (LLH-2603): jede Lücke trägt ihren Ausweg am Ort (Eingabe am Ort, Dialog
„zuordnen“ nach LLH-2432); ohne Recht bleibt sie fokussierbares Ziel ohne Knopf, den Grund nennt der
Kopf einmal.

**Eingabe am Ort** (LLH-2600, Entwurf LLH-2309 Bild K2): Funkrufname, Sprechgruppen, Festnetz,
Mobil und E-Mail einer Stelle (`fs`, `ab-`, `eh-`, `ks-`) ändern Organigramm, Funkplan-Tabelle und
Skizze nur über `fernmeldewesen/eingabeAmOrt/EingabeAmOrt.tsx` (`EingabeAmOrtBereich` einmal je Seite,
`AmOrt`, `LueckeAmOrt`, `useEingabeAmOrt`), nie über ein eigenes Formular. Geschrieben wird in den
Datensatz der Stelle (keine Kopie im Plan) über `SkizzenAktionen` (`setzeRufname`,
`setzeVerbindungen`, `ordneZu`/`loese`, `legeSprechgruppeAn`), je Teil nur das Geänderte mit Feld-CAS;
Festnetz, Mobil und E-Mail sind die je ERSTE Angabe ihres Mittels, weitere bleiben. Rufname-Vorschläge
nur aus Fahrzeugen (`rufnameVorschlaegeFuerStelle`), externe Stellen tragen keinen Funkrufnamen und
bekommen eine neue Zuordnung als „bestehend“. Ab `md` Popover am Auslöser, darunter Blatt von unten;
gespeichert wird nie beim Verlassen, ein Klick daneben schließt nur eine unveränderte Eingabe. Eine
Lücke trägt `data-luecke="<stelle>:<art>"` mit den Arten von `countLuecken` und bleibt ohne Recht
fokussierbar.

**Kopf der Pläne** (LLH-2603, Entwurf LLH-2309): Kommunikationsplan, Funkplan und Skizze tragen
denselben Kopf `fernmeldewesen/PlanKopf.tsx` (links Fassung aus LLH-2604, rechts Lückenzähler mit
‹ ›, „Nur Lücken“, Ausschnitt). **Eine Zahl:** `countLuecken`, im Ausschnitt über
`ausschnitt.ts:lueckenImAusschnitt`; „Nur Lücken“ (`?luecken=1`) und Ausschnitt (`?ausschnitt=ab-<id>`)
nur über `usePlanSicht`. Jede gezählte Lücke steht in genau einem fokussierbaren Element mit
`data-luecke="<element>:<art>"` (`lueckenFolge.ts`, Elementschlüssel der Skizze, auch ohne
Schreibrecht); ‹ › springt über `useLueckenFolge` (DOM-Folge oder Liste mit eigenem Sprung, etwa
zugeklappte Zeilen oder die Skizze). Ein Ausschnitt umfasst Abschnitt mit Unterabschnitten, ihre
Einheiten, Führungsstelle, externe Stellen und deren Sprechgruppen; Tabelle und Organigramm zeigen
nur ihn, in der Skizze tritt der Rest zurück. Die Lücke „Leitstelle“ gehört der Führungsstelle und
zählt in jedem Ausschnitt.
**Lückenfelder der Skizze** (LLH-2603 Teil B): jede Lücke steht am Element als gestricheltes Feld
(`SkizzenElemente.tsx:LueckenFeld`, auch im Druck gestrichelt), die Einheit trägt „kein Rufname“ im
Feld des Rufnamens und stapelt höchstens `EINHEIT_LUECKEN_ZEILEN` weitere. Bedienung nur über
`SkizzenLueckenKontext` (gesetzt von `FernmeldeskizzeBild`, im Druck `null`): Rufname, Sprechgruppe
und Telefon öffnen die Eingabe am Ort, `sg-`-Lücken „zuordnen“, „keine Leitstelle“ am Kasten
Einsatzleitung „Externe Stelle anlegen“. Das Feld ist `tabIndex -1` (Tab wandert über Elemente, ‹ ›
fokussiert das Feld); der Tastaturweg ohne ‹ › ist die Liste „Lücken“ im Eigenschaftspaneel, deren
Einträge dieselbe Eingabe öffnen. Gesperrt ist das Feld kein Knopf: der Klick wählt das Element, der
Grund steht als `<title>`.

**Einsatzleiter** (LFH-1199, `openspec/changes/archive/2026-10-11-lfh-1199-einsatzleiter-angabe/design.md`):
eine Angabe der eigenen Führungsstelle (Person aus dem disponierten Personal oder Freitext, dazu
„seit“), gepflegt in deren Paneel auf Einsatzdaten; ein Wechsel schreibt der Server als Übergabe
ins ETB. Dargestellt wird er nur über `einsatz/einsatzleiter.ts` (`einsatzleiterDarstellung`):
Kopfleiste der Einsatzdaten, Wurzel des Organigramms, Spalte Leiter/Führer der Zeile `fs`, die
Lagebericht-Übernahmen, der Einsatzbericht, der Nebentext der Zeile `fs` im Kommunikationsplan und
die Einsatzkachel („EL …“, aus `EinsatzAnzeige.einsatzleiter` über `einsatzleiterAusAngabe`;
LLH-1168,
`openspec/changes/archive/2026-10-12-b1tfx66d-einsatzleiter-kommplan-einsatzliste/design.md`).
**Nie aus der App-Rolle `einsatzleitung` oder den Führungsfunktionen der Mitglieder ableiten**; fehlt er, steht „nicht erfasst“, fehlt die Quelle, ihr Grund. In der
Fernmeldeskizze steht kein Name (Regel unten).

**Fernmeldeskizze** (LFH-893, `openspec/changes/archive/2026-10-05-lfh-893-taktische-fernmeldeskizze/design.md`;
Vorgänger LFH-625): taktische Skizze nach BBK-Anhang J.5 als zweite Darstellung des Funkplans
(Reiter „Fernmeldeskizze“ des Fernmeldewesens, `?ansicht=skizze`), keine eigene Route. **Ein Modell:** `fernmeldewesen/fernmeldeskizze.ts:
baueFernmeldenetz` (Stellen `fs`/`ab-`/`eh-`/`ks-`/`ko-`, Schienen `sg-` aus
`luecken.ts:kanalbelegung`, Verbindungen, Bereiche, Lücken je Element) speist Bild, Plankopf,
Druck und Übernahme; Lücken nur über `fernmeldewesen/luecken.ts` (Bild zählt wie der Kopf). Je
Sprechgruppe **eine Sammelschiene**, keine Kante je Eltern-Kind-Paar; die Führungsorganisation ist
nur Vorlage für Auto-Layout (`fernmeldewesen/fernmeldeskizzeLayout.ts`) und Fokusfolge. Zeichen nur aus
`fernmeldewesen/skizzenZeichen.tsx`, und dort nur aus `@einsatzzeichen/core` (Katalog J.1–J.4 und
Kommunikationsskizze `sketch.*`, LFH-1033), keine eigene Geometrie; 1 mm des Pakets sind
`SKIZZE_EINHEITEN_JE_MM` = 3 Einheiten, Text in den Zeichen in Einsatzzeichen Sans aus dem Paket.
„geplant“ immer Strichmuster **und** Wort. **Eine Wahrheit:** Zuordnungen schreibt die Fläche über
die Einzel-Endpunkte in die Datensätze (Abschnitt, Einheit, Führungsstelle, Kommunikationsstelle),
externe Stellen sind die des Kommunikationsplans; die Skizze speichert nur Lage, Komponenten,
Verbindungen, Bereiche, Schriftfeld (`crates/lifeline-fachmodule/src/fernmeldewesen/fernmeldeskizze.rs`, Bezüge polymorph, jeder
Löschpfad ruft `vergiss`); Recht am Skizzeneigenen ist `fernmeldewesen` (`Rechtsquelle`). Schreibwege der Fläche nur über `fernmeldewesen/skizzenAktionen.ts`
(umgesetzt in `fernmeldewesen/useSkizzenAktionen.ts`), Rückgängig über `fernmeldewesen/skizzenBefehle.ts`; Lage mit
`version` (409 statt stillem Überschreiben). Rechte je Element nach dem Datensatz, mobil und ohne
Schreibrecht nur lesen. Keine Verbindungen, keine Rufnummern, keine Personennamen, kein Fahrzeug
als Element, kein ETB je Änderung (auch nicht für das Anlegen, Ändern und Entfernen der
Sprechgruppe selbst; die gelösten Zuordnungen schreiben ihre Einträge wie bisher); Druck A3/A4 quer mit Funkplan-Anlage (`fernmeldewesen/skizze/druckformat.ts`), Übernahme nur über
den Funkplan (Abschnitt „Kommunikationsskizze“).
**Sprechgruppen anlegen** (LLH-2413): die Palette („Anlegen › Sprechgruppe“, Bezeichnung und
Betriebsart) und „Verbinden mit …“ („„‹Text›“ als Sprechgruppe anlegen“, dann der Schritt
Betriebsart) legen eine einsatzlokale Sprechgruppe an; das Schienen-Paneel ändert sie inline (mit
Rückgängig) und entfernt sie wie die Kanalbelegung. Rückgängig nimmt das Anlegen nur zurück, wenn
der Name vorher nicht im Netz stand; nach „Verbinden mit …“ nur die Zuordnung. Der Server meldet
das wirksame Anlegen, Ändern und Entfernen als Live-Ereignis `sprechgruppe` (ohne Modul, Nutzlast
nur Kennungen), das die Sprechgruppen-Listen auffrischt.
**Ruhige Fläche** (LFH-1037): Zeiger (ohne Touch) oder Fokus in der Fläche halten, was ein anderer
Arbeitsplatz bewegt: auto-gelegte Plätze, gespeicherte Lagen und Bereiche
(`fernmeldewesen/skizze/ruhigeFlaeche.ts`, geschrieben wird mit der gehaltenen Version, also 409 statt
stillem Überschreiben), den Maßstab der eingepassten Ansicht und den Ort der Fläche am Schirm
(`fernmeldewesen/skizze/useAmSchirmHalten.ts`, Bildlauf gleicht aus, was darüber wächst).
Eigenes Schreiben gibt das Element frei. Nachweis am Schirm, nie nur in SVG-Koordinaten.
**Treffläche der Fläche** (LFH-1038): Elemente sind nur über dem Mindestmaßstab der Stufe
Zeigerziel (`fernmeldewesen/skizze/ansicht.ts:mindestMassstab`, gerechnet aus den Plätzen des Layouts; Boden
über `trefferboden` aus dem Token: 24 px, Handschuh 72 px und 16 px Abstand). Darunter ist die
Fläche Übersicht (`data-uebersicht`): das erste Tippen zoomt um den Punkt, Tastatur, Paneel und
der Sprung ‹ › im Plankopf wählen immer; keine Erklärung im UI. Abstand je Achse ohne das Band der Schiene,
Paare mit Stichleitung zählen nicht. Komponenten mindestens `KOMPONENTE_HOEHE` hoch, ihre gezeichnete
Höhe nur über `komponentenBildHoehe`. Linienziele (Verbindung, Stichleitung) halten den Boden in der
Breite, nicht im Abstand. Nachweis e2e „Prüfliste 1 und 2“; e2e wählen Elemente per Zeiger über `tippe`
(`e2e/fernmeldeskizze-kern.ts`).
**Ausstattung im Kasten** (LFH-1029): Führungsstelle und Abschnitt tragen `ausstattung`, kleine
Zeichen mit Wort darunter, keine Elemente (keine Lage, Stichleitung, Lücke, kein Fokus). Ein
Führungsfahrzeug (Fachaufgabe `fuehrung` aus `baueTzProps`, dieselbe Regel wie die Lagekarte) steht
im Kasten des nächsten Abschnitts über seiner Einheit im Baum; „EAL“/„UEAL“ nur mit eingetragener
Leitung; im Kasten „Einsatzleitung“ je Sachgebiet S1–S6, das mindestens ein Mitglied führt, ein
Zeichen (aus `sachgebietZeilen`, ohne Namen), danach die der Führungsstelle zugeordneten Fahrzeuge (`fahrzeug_ids`, LFH-1106, jede Fachaufgabe).
Ein zugeordnetes Fahrzeug steht nur dort, im Funkplan unter der Zeile `fs`; die Führungsstelle
liefert nur IDs, Namen kommen aus der Fahrzeug-Quelle (mit deren Freigabe).
Zeichen der Funktionen nur über `zeichen/fachobjektZeichen.ts:funktionsZeichen`; Höhe und Plätze nur
über `fernmeldewesen/fernmeldeskizzeLayout.ts:ausstattungsZeilen` (Bild und Layout rechnen dieselbe Zahl).
**Netz und Sicherheit** (LFH-1030, J.5): kurzer Freitext an der Sprechgruppe (Katalog und
einsatzlokal, `SPRECHGRUPPE_BEDINGUNG_MAX`). Das Langsechseck bleibt „Betriebsart Bezeichnung“;
Netz, Sicherheit und Hinweis stehen in dieser Reihenfolge in der Zeile darunter, nur über
`skizzenZeichen.tsx:bedingungszeichenZusatz`, und verbreitern Zeichen und Schiene nie. In Tabellen
heißt dieselbe Angabe „Bedingung“ (`kanalBedingung`, „TMO · Gateway · E2E“).
**Zurücktreten** (LFH-1039): zurückgenommen (Hervorheben, Filter) ist nicht gesperrt; der Text hält
das Ziel der Textstufen (Tag ≥ 7 : 1, Nacht ≥ 5 : 1), nicht nur den Boden 4,5. Das Bild tritt mit
`skizze/SkizzenElemente.tsx:ZURUECK_DECKKRAFT` zurück (0,72: hell 7,36, dunkel 8,43 : 1), Lücken- und
Meldungszeile nie (`zurueckDeckkraft`); gerechnet in `skizze/zurueckKontrast.test.ts`, gemessen in
beiden Modi im e2e „Prüfliste 5“. Die Hervorhebung trägt die Strichstärke, nicht die Deckkraft.

**Skizze als Anlage** (LFH-1028): Lagebericht und Befehl fügen die Skizze als PNG an
(`entwurf/DokumentAnlagen.tsx`). Aufgenommen wird nur über `fernmeldewesen/SkizzenAufnahme.tsx`: dieselben
Quellen wie der Funkplan (`fernmeldewesen/useNetzQuellen.ts`, eine Weiche je Quelle; eine neue Quelle des
Netzes kommt dorthin, nie in eine Seite), Druckform außerhalb des Sichtbereichs, hell wie Papier,
„Stand“ im Schriftfeld ist der Zeitpunkt der Aufnahme. Gerastert wird in
`fernmeldewesen/skizze/skizzeAlsBild.ts` (Stile inline aufgelöst, Schriften als Daten-URL eingebettet).

**Kanalbelegung** (LFH-848 D8, LLH-2413; bis LLH-2602 eigener Reiter „Sprechgruppen“, die alte Adresse
`?ansicht=sprechgruppen` führt auf den Funkplan): das Ende „Sprechgruppe“ der Verknüpfung
(`frontend/AGENTS.md`, „Eine Verknüpfung steht an beiden Enden“) steht am Funkplan. ⋮ am Blockkopf:
„Teilnehmer hinzufügen …“ (Zuordnen-Dialog), bei einsatzlokalen „Bearbeiten …“ und „Entfernen“
(`kanalWeitere`); ⋮ an der Zeile: „Aus ‹Zeichen› lösen“, die Stelle hält ihren Platz (gedämpft, ohne
Link) mit „Rückgängig“ (`useKanalTeilnehmer`). Katalogzeilen nur Teilnehmer, die Stammdaten sind Admin-Fläche.
„Entfernen“ fragt zurück, löst die Zuordnungen über die Einzelwege (`fernmeldewesen/sprechgruppeEntfernen.ts`)
und ist gesperrt, solange die Teilnehmer nicht vollständig bekannt sind oder ein Recht fehlt; der
Server antwortet 409 ohne Zahl und Namen, wenn inzwischen jemand zugeordnet hat, der Dialog bleibt
offen. Geschrieben wird nur über `SkizzenAktionen` (`fernmeldewesen/skizzenAktionen.ts`); ohne
Schreibweg stehen die Aktionen gesperrt da, der Grund steht einmal im Plankopf; im Druck entfallen sie.
Menge und Teilnehmer nur über `fernmeldewesen/sprechgruppenplan.ts` aus denselben `FunkplanQuellen` (dazu
externe Stellen mit Status und Komponenten der Skizze, LFH-893): zugeordnete plus einsatzlokale
Sprechgruppen, nach `id` entdoppelt, TMO vor DMO. Die eigene Führungsstelle ist erster Teilnehmer ihrer
Sprechgruppen und Strukturquelle (LFH-1018). Fehlt eine Strukturquelle, steht „unvollständig“ mit
Grund, nie „keine“.

**Kommunikationsplan S6** (LFH-848,
`openspec/changes/archive/2026-10-04-lfh-848-kommunikationsplan/design.md`): Modulroute
`fernmeldewesen` und Startseite (`kommunikationsplanPfad`, LLH-2601), erster Reiter des Moduls,
`useModulFreigabe('fernmeldewesen')` fail-closed. Gepflegt werden nur Stellen ohne eigenes Heim (Führungsfunktion aus
dem Katalog, Leitstelle, Behörde, Verbindungsperson, sonstige) mit Verbindungen (`crates/lifeline-fachmodule/src/fernmeldewesen/kommunikation.rs`,
zwei Tabellen, eine Funktion je Einsatz, FHP/FB je Bezeichnung); **Abschnitte und Einheiten werden
abgeleitet** (alle `verbindungen` des Datensatzes, LLH-1134; Zeile führt zum Datensatz, keine zweite
Datenhaltung). Die Besetzung steht nur als Sachgebiete unter „Stab“ (seit LLH-2601 ohne Namen der
Mitglieder), **Kontaktangaben des Personals kommen nie vor**.
Kern `fernmeldewesen/kommunikationsplan.ts`, Lücke „Leitstelle“ nur über `fernmeldewesen/luecken.ts`. `tel:` nur
Festnetz/Mobil, `mailto:` nur mit `@`. **Kein Lagebericht**, Druck ja (alles aufgeklappt, ohne
Bedienung). **Offline lesbar** als Unter-Key des Fernmeldewesens in `LAGEBILD_OFFLINE`, neben der Skizze (LLH-2491); ohne Netz Bedienung gesperrt, nicht versteckt; die Mitglieder liegen ohne Benutzernamen auf der Platte (LLH-2492), fehlen sie, steht die Besetzung „—“ mit Grund. Schreibantworten tragen den ganzen
Plan (`setQueryData`). **Die eigene Führungsstelle** (LFH-849, D7; LFH-1148) ist abgeleitet wie
Abschnitte und Einheiten: erfasst (`fuehrungsstelleErfasst`, die eine Regel) trägt sie den Kasten
„Einsatzleitung“ (Rufname, alle ihre `verbindungen`, Einsatzleiter, LLH-1168); fehlt ihre Quelle,
steht der Kasten mit Grund. Ohne Netz liegt sie gekürzt auf der Platte (LLH-2492): ihre
Verbindungen und ihr Telefon im Funkplan heißen dann „nicht geladen“, nie „—“.

**Kommunikationsplan als Organigramm** (LLH-2601, Entwurf LLH-2309 Bild K1/H1): die Tabelle ist
weg. Modell nur über `fernmeldewesen/organigramm.ts` (`baueOrganigramm` aus dem Netz von
`baueFernmeldenetz` und denselben Quellen), Ansicht `fernmeldewesen/OrganigrammAnsicht.tsx` mit
`organigramm.css` (Klassen `lfh-org__…`, Umbruch per Container-Abfrage, nie per Media Query).
Oben die Einsatzleitung (Leiter, Fahrzeug, Rufname, Festnetz/Mobil/E-Mail, darunter „Stab“ mit den
Sachgebieten der Mitglieder und den gepflegten Führungsfunktionen) mit ihrer Sprechgruppe als
Langsechseck; rechts gestrichelt nur echte externe Stellen. Darunter je oberstem Abschnitt eine
Spalte (Leitung, Telefon, Einheiten mit Rufname, Sprechgruppen darunter, Unterabschnitte innen),
Einheiten ohne Abschnitt im eigenen Kasten „Ohne Abschnitt“ am Ende der Reihe, Sprechgruppen ohne
Platz in „Weitere Sprechgruppen“. Am Handy (`useViewport`, unter `md`) stehen die Kästen
untereinander, Abschnitte, externe Stellen und „Ohne Abschnitt“ klappen auf.
**Lücken am Ort:** jede gezählte Lücke steht genau einmal als Marke mit
`data-luecke="<element>:<art>"` (`lueckenSchluessel`), ihre Zahl gleich `countLuecken` über
`lueckenImAusschnitt`; Test-Eigenschaft in `organigramm.test.ts`. Ausschnitt und „Nur Lücken“
über `sichtAuf`, die Folge für ‹ › über `lueckenZiele` (Kopf `PlanKopf`, LLH-2603). Fehlende
Leitstelle ist `fs:leitstelle` im Kasten der externen Stellen. Leere Felder ohne Lückenart
(„+ Mobil“) zählen nicht und stehen nur mit Schreibrecht (`AmOrt`, LLH-2600). Geschrieben wird
über „Stelle hinzufügen ▾“ (Abschnitt, Einheit, externe Stelle), die Eingabe am Ort und die ⋮
an Stelle und Einheit; Umgliedern nur über `useUmgliedern` (Weg der Kräfte, LLH-2541), kein Ziehen.

**Fassungen** (LLH-2604, [ADR-0183](../../../docs/architektur/entscheidungen/ADR-0183-eine-fassung-der-fernmeldeplaene-friert-ihre-quellen-auf-dem-server-ein.md)):
„Ausgeben …“ friert am Server ALLE Quellen des ganzen Einsatzes ein (`…/staff/comms-editions`,
`crates/lifeline-fachmodule/src/fernmeldewesen/fassung.rs`); der Ausschnitt ist nur eine Kennung (`ab-<id>`) und wird beim
Ansehen angewandt. Eine Fassung ändert sich nie und wird nie gelöscht; eine Korrektur ist die
nächste Fassung. Angesehen wird sie mit dem heutigen Code: `fassungQuellen.ts` macht aus `daten`
dieselben `NetzQuellen` wie `useNetzQuellen` (ausgeblendetes Modul = `gesperrt`, geschwärzte oder
neuere Version = alles `gesperrt`). „Änderungen seit“ rechnet nur `fassungVergleich.ts` (je Stelle
`fs`/`ab-`/`eh-`/`ks-`; fehlt eine Quelle, kein Vergleich statt „alle weg“), „gilt“ und die
Vergleichsbasis nur `fassungStand.ts` (je Ausschnitt die höchste erreichte Nummer; Basis ist die
letzte desselben Ausschnitts, sonst die letzte Gesamtfassung). Die Zeilen gehen gekürzt
(`zeilenFuerDieFassung`, Grenzen des Servers) mit der Fassung zum Server, der sie ins ETB schreibt.
Am Spiegel (Hub) tragen die Dokumente die IDs des ELW: ein Vergleich mit dem Live-Stand stimmt
nur an der ausgebenden Instanz.
An den Seiten: zuerst `useFassungsSicht` (`?fassung=<n>` tauscht die Quellen; solange das
Dokument lädt oder scheitert, stehen alle Quellen in diesem Zustand, nie der Arbeitsstand an
seiner Stelle), dann rechnet die Seite wie gewohnt, zuletzt `useFassungAmPlan` (Kopfangabe für
`PlanKopf.fassung`, Knöpfe „Fassungen“ und „Ausgeben …“, Dialog, Druck nach dem Ausgeben). Beim
Ansehen ist die Seite lesend: keine Handlungen, keine Kanalbedienung, keine Übernahme,
`EingabeAmOrtBereich` mit `nurLesen`; der Druckkopf trägt den Stand der Fassung. Der
Kommunikationsplan druckt quer auf der benannten Seite `kommunikationsplan` (Papier wählt der
Druckdialog), der Funkplan hoch.
Ohne Netz (LLH-2606): Die Planseiten laden die Dokumente aller geltenden und kommenden Fassungen
nach (`useFassungenVorhalten`), damit sie auf der Platte liegen (Regeln in `offline/AGENTS.md`).
Ein angehaltenes Dokument ohne Stand ist ein Ladefehler (`angehaltenOhneStand`), kein ewiges
Laden. Ohne Verbindung trägt die Liste bei einer Fassung ohne Dokument im Cache statt „Ansehen“
`FASSUNG_OHNE_NETZ` (`data-lfh="fassung-nicht-geladen"`).
