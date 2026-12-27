# Personen und Sichtung — Regeln

Gilt für `frontend/src/personen/`, `pages/personen/`, `pages/PersonenPage.tsx` und
`pages/PersonenDetailPage.tsx`, ergänzt `frontend/AGENTS.md`. Pfade relativ zu `frontend/src/`.

- **Registriernummer nie aus einer ID** (LLH-2303): `R-…` kommt aus `registrier_nr`, je Einsatz
  gezählt; die ID zählt über alle Einsätze und fällt in einem frischen Einsatz nicht auf. Braucht
  eine Seite die Nummer einer anderen Person, liefert der Server sie mit (wie
  `gefunden_registrier_nr` am Abgleich). Wächter: `anzeige/registrierNummer.guard.test.ts`.
- **Sichtung geht mit dem Anlegen mit** (`POST …/persons` mit `sichtung`, eine Transaktion,
  unter `war_neu`) — kein nachgeschobener Request (Offline-Idempotenz). Mit `vermisst` 422,
  unbekannte Kategorie 400.
- **Eine Sichtungswahl für jeden Ort** (LLH-1083, Spec `sichtungswahl`): `personen/SichtungsWahl.tsx`
  in der Erfassung (`abwaehlbar`, eine zurückgenommene Wahl heißt „ohne Sichtung“), in der
  Nachsichtung (`SichtungFelder` in `SichtungDialog.tsx`, Fläche + „Übernehmen“) und überall, wo
  später gewählt wird. Reihenfolge `SK_REIHE` (`personMeta.ts`), kein `Select` für die Sichtung.
- **Eine Erfassungsmaske ist ein Bauteil, kein Ort:** `personen/AufnahmeFelder.tsx` (ohne
  `<Form>`) für Modal und `/einsaetze/:id/personen/aufnahme`; Budget verschieben, nicht dehnen.
- **Eine Maske „Betroffene erfassen“, ein Wort „erfasst“** (LFH-963, Spec `betroffene-erfassung`,
  Entscheidung 9): Kopfknopf, `?neu=1` und Aufnahme-Route öffnen dieselbe Maske
  (`AufnahmeModus` `erfassen | vermisst`), neben ihr nur „Vermisst melden“ und der leichte
  Fall „Versorgt und entlassen“ (eigener Dialog, siehe unten). Angelegt wird mit
  Status `erfasst`; die Maske sagt es (`FOLGESTATUS_HINWEIS`: „mit Sichtung → betroffen“).
  Filter, Tabelle und Dialog nennen den Status gleich („Erfasst“, nie „Neu“). Summen heißen
  „gesamt“, weil „erfasst“ ein Status ist. Unter `xl` steht die `Sichtungszeile` über dem
  Statusfilter (die Seitenleiste rutscht unter die Liste).
- **Ein Erfassungsweg je Kontext** (LLH-2420, Entwurf
  `docs/superpowers/specs/2026-12-03-jpx6d525-betroffene-uebersichtlicher-design.md`, B5): mit
  Maus und Tastatur (Stufe `kompakt` ab `md`, `!useNebenwegeImMenue()`) ist die Kurzeingabe
  (`BetroffeneZeile`) die erste Zeile im Rahmen der Liste (`Datensicht.vorDenZeilen`, ein
  Freiraum der Zuflussschleuse: Fokus dort hält nicht, die neue Person erscheint als Zeile), im
  Raster und in der Karte über der Ansicht; „Maske“ in ihr öffnet die Maske mit dem Getippten
  (`befehlZuVorbelegung`). Am Touch (unter `md`, Stufe 48/72) gibt es nur die Maske. Der Kopf ist
  eine Zeile: „Betroffene erfassen“, ab `md` „Vermisst melden“, alle übrigen Wege hinter
  „Weitere“ (`weitere.gebuendelt`).
- **Spalten je Statusreiter** (LLH-2420, B3): Vorgabe `SPALTEN_AUS_JE_REITER`, die Wahl über
  „Spalten“ merkt sich je Reiter (`mitSpaltenJeKontext`, Schlüssel `lfh:spalten:personen:<reiter>`).
  Keine Spalte „Status“ in der Vorgabe: ein Status ungleich „betroffen“ steht als Marke am Namen.
  „Zustand / Verdacht“ einzeilig mit Auslassung. Kein getönter Zeilengrund für Lücken: das Wort in
  der Personenzelle und die Zelle („offen“) sagen es, die Seitenleiste zählt.
- **Personen-Detail** (LLH-1094, Spec `personen-detail`): eine Spalte in fester Folge —
  Patientenkopf, Verlauf, Personendaten, eingeklappt Bezüge, Fotos und Dateien,
  Zugriffsprotokoll; ein Baum. Der Seitentitel nennt „Name, Vorname“ und klein die Kennung
  (`data-lfh="titel-kennung"`), ohne Namen „Person R-…“; Breadcrumb und Tab-Titel bleiben ohne
  Namen (LLH-1769). Den Aufenthalt (UHS- und Platzname, seit) liefert der Detail-GET
  (`aufenthalt`), ebenso Transporte, Maßnahmen und Verletzungen: kein zweiter Abruf beim Öffnen.
  Personendaten im `Datenraster`, leere Angaben in EINER Zeile „Ohne Angabe: …“ (mit
  Schreibrecht als Knöpfe „+ Etikett“, Name „Etikett eintragen“, siehe nächster Punkt), kein
  `Descriptions`; das Geschlecht als Wort (`GESCHLECHT_WORT`), auch im Druckblatt, nie als
  Wire-Wert. Nachweis: `e2e/betroffene-handy.spec.ts`.
- **Personendaten nur feldweise** (LLH-1103, Spec `personendaten-bearbeiten`,
  `personen/Personendaten.tsx`): jede Angabe ist eine `InlineAngabe` in der Ansicht, ein PATCH
  je Feld über `savePersonFeld` mit Feld-CAS (`erwartet` = Serverstand beim Öffnen, festgehalten
  in `onOeffnen`), Toast „{Feld} gespeichert“. Ein 409 lädt das Detail neu: hat sich genau dieses
  Feld geändert, fragt „Zwischenzeitlich geändert“ mit dem aktuellen Wert („Meine Änderung übernehmen“ ohne
  Altwert, „Verwerfen und neu laden“), sonst steht der Grund am Feld; Escape oder Schließen der
  Rückfrage entscheidet nichts, das Feld bleibt mit dem Entwurf offen (`OFFEN_LASSEN`). Kein
  Sammelformular, keine Kopfaktion „Bearbeiten“, auch nicht am Gerät; „Zustand / Verdacht“,
  PAT-Nummer und Kontamination nur im Patientenkopf. Das Geburtsdatum ist ein Kalenderdatum
  (`anzeige/kalenderdatum.ts`), überall als „TT.MM.JJJJ“ angezeigt, Altbestand roh. Eine offene
  Bearbeitung zur Zeit über den Merker `components/offeneBearbeitung.tsx` (Rückfrage beim
  Verlassen, Sperre der übrigen Felder). **Jeder Sperrgrund der Personendaten (Merker, ohne Netz)
  steht EINMAL am Kopf des Abschnitts**, die gesperrten Felder verweisen per `aria-describedby`
  darauf. **Ein offenes Feld bleibt an seinem Ort**, bis es gespeichert oder abgebrochen ist: seine
  Einordnung (Raster oder Zeile „Ohne Angabe“) gilt vom Stand beim Öffnen (`onOeffnen`/
  `onSchliessen`), auch während der Rückfrage; ein neuer Stand hängt es nicht aus.
- **Patientenkopf mit vollem PAT-Kern** (`personen/Patientenkopf.tsx`, Change
  `y18v58dt-pat-kern`, D14; LLH-2420 B4): Kopfzeile mit gesetzter PAT-Nummer und Marke
  „kontaminiert“ (`personen/PatKennzeichen.tsx`), darunter ab `lg` zwei Spalten, jede so hoch wie
  ihr Inhalt — links Sichtung (DTG, „vor n min“, „bestätigt: Name“), „Anlass“, „Zustand /
  Verdacht“, „Versorgt von“, Transport, Rettungsmittel; rechts Aufenthalt bzw. Verbleib, Maßnahmen,
  Verletzungen (Liste, ab `md` Mini-Figur) und letzte Notiz. Sichtung, Zustand und Aufenthalt
  stehen immer, alles andere nur mit Inhalt: **leere Angaben stehen in EINER Zeile „Ohne Angabe“**
  am Fuß des Kopfs (`personen/ohneAngabe.tsx`, wie bei den Personendaten), bedienbar als „+ Anlass
  · + Versorgt von · + Transport · + Maßnahme · + Verletzung · + PAT-Nummer · + Kontamination“
  (Name „… festlegen/erfassen/markieren/eintragen“), ohne Bedienung als Satz; kein Kasten mit
  „keine“. Ein aus der Zeile geöffnetes Feld bleibt dort, bis es schließt (`useAngabeOrte`).
  Maßnahmen und Verletzungen mit Uhrzeit, die jüngsten zuerst, höchstens drei, dann „+ n weitere“:
  bei 1280 × 800 und 1440 × 900 steht alles ohne Bildlauf (Nachweis `e2e/personen-detail.spec.ts`).
  Sichten, Verbleib, Transport, Maßnahme und Verletzung haben je ein Paneel, die Notiz eine Zeile;
  kein Dialog, Grund am Ort. Alle Mutationen liegen im Kopf: immer nur ein Paneel offen, der
  Wechsel ist gesperrt, solange eines speichert; ein Paneel räumt beim Öffnen die Gründe seiner
  Mutationen (LFH-1077). **Ein Aktionsstil** (LLH-1769, LLH-2420): ein gesetzter Stand (Anlass,
  Transport) wird am Wert mit Stift geändert („… bearbeiten“, `StandAngabe`), ein weiterer Eintrag
  entsteht über den Textknopf „+ Etikett“ unter seiner Liste, die Handlungen am Aufenthalt
  („Verlegen“, „Austragen“, „In UHS aufnehmen“, „Verbleib erfassen“) sind Textknöpfe in einer
  Reihe; nur „Übergabe quittieren“ ist primär. „Austragen“ ist nicht rot (umkehrbar, LLH-1924), Rot
  bleibt dem Storno. Das Aufheben einer Maßnahme fragt nach („Maßnahme aufheben“, LFH-363), am
  Sternchen ist der zweite Tipp die Rückfrage. Die Sperren ohne Netz fragen `useOhneVerbindung`,
  nie `navigator.onLine` allein. Transport, Maßnahme und Verletzung nur mit `darfBehandeln` (am
  Gerät `geraetDarf('person-behandlung')`, nur UHS). Die Lesefassung (`modus="lesen"`) dient den
  Schnellansichten.
- **Ein Schreibweg für die medizinischen Einträge** (`personen/personEintragSpeichern.ts`,
  `useSavePersonEintrag`): Sichtung, Anlass, Verbleib, Notiz, Transport, Maßnahme und Verletzung gehen an
  jeder Ansatzstelle (Kopf, Zeilen-Sichtung, Sichtungs- und Verbleib-Dialog, Grundriss) über ihn,
  nie direkt über die POSTs aus `api/einsatzPerson.ts`. Ohne Netz merkt er vor (Regeln in
  `frontend/src/offline/AGENTS.md`, „Schreiben ohne Netz“); vorgemerkt gibt es keinen neuen
  Serverstand, die Quittung „Offline vorgemerkt“ steht am Ort.
- **Verlauf: jüngster Stand gewinnt** (Spec `personen-verlauf`): jeder Eintrag trägt seine
  Erfassungszeit, der aktuelle Stand (Sichtung, Verbleib, Transport) folgt der jüngsten
  Erfassungszeit, nicht der Ankunft. Ein nachgereichter älterer Eintrag steht im Verlauf
  (`personen/PersonVerlauf.tsx`) zu seiner Zeit mit „nachgetragen …“ (Ankunft mehr als
  `NACHTRAG_SPIELRAUM_MS` nach der Erfassungszeit, `istNachgetragen` in `personMeta.ts`) und
  ändert den Kopf nicht. Aufgehobene Maßnahmen und
  Verletzungen bleiben im Verlauf, mit Zeit des Aufhebens.
- **Anlass der Hilfeleistung** (LLH-1566, Spec `personen-anlass`): fester Katalog
  (`ANLASS_WORT`/`ANLASS_REIHE` in `personMeta.ts`), ein Stand je Person wie der Transport (leer
  hebt auf, jüngster Zeitpunkt gewinnt), Wahl über `personen/AnlassWahl.tsx` (Tipp auf die
  gewählte Fläche nimmt zurück). Rechte wie Sichten (`darfSichten`, Betreuungsstelle 403). Drei
  Wege: Maske („Weitere Angaben“), Kopf-Paneel, Kurzeingabe `!kürzel` (`ANLASS_KUERZEL` in
  `personBefehl.ts`, Hinweiszeile aus derselben Quelle). Nie im ETB; Zählung `anlassbild` in
  `personenBilanz.ts` für Lagebild und Bericht.
- **Leichter Fall „Versorgt und entlassen“** (LLH-1572, Spec `betroffene-erfassung`):
  `personen/LeichterFallModal.tsx` auf `ErfassungsModal` (Anlass Pflicht, ≤ 3 Maßnahmen über
  `FlaechenMehrfachWahl`, Kurzliste `LEICHTE_MASSNAHMEN`), in der Liste als Nebenweg des Kopfes
  (`weitere`: ab `md` Knopf, unter `md` hinter „Weitere“, damit die erste Person bei 390 px im
  ersten Bild bleibt) und am UHS-Gerät (`stelle` = eigene UHS). EIN `POST …/persons` mit `massnahmen` und `entlassen: true`, Status
  `betroffen`, ohne Sichtung, offlinefähig wie jede Anlage; der Server schreibt Maßnahmen,
  Verbleib und UHS-Ein-/Austritt zur Erfassungszeit und EINEN ETB-Eintrag. Kurzeingabe `+kürzel`
  (`MASSNAHME_KUERZEL`) und `>entl` (`ENTLASSEN_KUERZEL`) in `personBefehl.ts`, Hinweiszeile aus
  derselben Quelle. „Versorgt von“ belegt den Fundort vor und bleibt als Sitzungswert stehen.
- **Vermisst per Kurzeingabe** (LLH-2302): `>verm` (`VERMISST_KUERZEL` in `personBefehl.ts`) legt
  mit `status: vermisst` über denselben POST wie „Vermisst melden“ an (Alarm am Server). Sichtung,
  Anlass, Maßnahme, `>entl` und `@UHS` dazu sind Probleme (sonst 422), ohne jede Angabe zur Person
  wie in der Maske ebenso. „Maske“ öffnet dann „Vermisst melden“ (`befehlModus`). Eine
  Vorbelegung unter „Weitere Angaben“ öffnet den Bereich: antd sendet nur eingehängte Felder.
- **Transport, Maßnahme, Verletzung** (Specs `personen-transport`, `personen-massnahmen`,
  `personen-verletzungen`): Transport ist ein voller Stand (Priorität, Art, Fachrichtung, alles
  leer hebt auf), Maßnahme und Verletzung werden angehängt und genau einmal aufgehoben (zweites
  Aufheben 409, am Ort). Kataloge und Wörter nur aus `personMeta.ts` (`MASSNAHME_WORT`,
  `VERLETZUNG_ART_WORT`, `transportText` …), Wahl über `personen/FlaechenWahl.tsx`. Die
  Transportpriorität ist ein neutraler Tag mit Wort (`personen/PrioritaetMarke.tsx`): die Sichtung
  bleibt die einzige Farbachse an der Person. Sie sortiert nach der Sichtungskategorie
  (`pages/uhs/dringlichkeit.ts`, D10), nie davor. „Durchgeführt“ einer Maßnahme hat nur nach oben
  eine Sperre (Zukunft, `keineZukunftstage`). Eine Zeit vor dem Einsatzbeginn ist ungewöhnlich,
  nicht verboten (LLH-2423, Design-Doc
  `docs/superpowers/specs/2026-12-04-f5o10p0y-massnahme-vor-einsatzbeginn-design.md`): das Paneel
  fragt einmal nach („liegt 20 min vor der Alarmzeit (13:30)“, `vorBeginnGrund`, „Trotzdem
  erfassen“), der Server nimmt sie an (`support::durchfuehrungszeitpunkt`). Kennt das Gerät den
  Beginn nicht, fragt es nicht. Die Zeile des Hinweises steht immer (`data-lfh="hinweis-zeile"`):
  das Feld übernimmt erst mit dem Mausdruck auf „Erfassen“, und ein rutschender Knopf verlöre den
  Klick (`e2e/personen-detail.spec.ts`). Das Szenario „Uhrzeit vor dem Einsatzbeginn“ der eingefrorenen
  Spec `personen-massnahmen` ist damit überholt. Mit „Bestätigt von“ schickt `massnahmeEingabe`
  auch `erfasst_at` (Erfassung am Gerät, nach der Serveruhr): `zeitpunkt_at` ist bei der Maßnahme
  die Durchführung, und eine bis zum Nachsenden entlassene Person bestätigt, wenn sie zu einer der
  beiden Zeiten eingesetzt war (LLH-2466, `geraet::bestaetigung::aufloesen`).
- **Kostform, Unverträglichkeiten, Haushalt** (LLH-1612): Kostform und Unverträglichkeiten sind
  Personendaten wie die übrigen (feldweise `InlineAngabe`, Feld-CAS), der Haushalt eine Lesezeile;
  angelegt werden sie an der Registrierstelle (`frontend/src/betreuung/AGENTS.md`,
  „Registrierstelle“).
- **PAT-Nummer und Kontamination** (LLH-1326): Stammdaten der Person, je einzeln inline über den
  PATCH, nie ohne Netz (gesperrt mit Grund). „kontaminiert“ kommt aus dem Statusvertrag
  (`theme/statusFarben.ts`, Rolle `achtung`, nie `alarm`); „nicht kontaminiert“ trägt keine Marke.
  Die Suche der Liste hängt die PAT-Nummer an die Spalte `reg`, die Palette trifft sie exakt
  (`command-palette/datensaetze.ts`).
- **Körperschema** (LLH-1120, Spec `koerperschema`, D13): ein Baustein
  `personen/koerperschema/Koerperschema.tsx` für Lesen, Markieren und Druck; Geometrie nur in
  `personen/koerperschema/geometrie.ts` (normiert 0..1 je Ansicht, drei Umrisse, eine
  Regionskarte; Guard `geometrie.test.ts`: jeder Mittelpunkt in jedem Umriss), Figur nach
  Geschlecht, Name, Nummer und Layout in `koerperschemaKern.ts`. Markieren in zwei Tipps (Region,
  dann Art; Schwere vorher optional, je Region neu, sichtbar beschriftet), Aufheben am Sternchen;
  vorn und hinten nebeneinander nur, wenn die Spalte daneben mitpasst (`schemaLayout`, gemessen),
  sonst Umschaltung; das Paneel im Kopf rollt beim Öffnen ins Bild, beim Markieren ist jede Region
  gestrichelt in `kontur` umrandet, Fokus und Wahl durchgezogen in `bedien` (LLH-1769); die Wahl klebt neben der Figur unter dem Rahmen und steht nach dem Tipp ohne
  Bildlauf im Bild (Nachweis `e2e/personen-detail.spec.ts`); beim Markieren schrumpft die Figur
  nie, sie rollt. Der Fokus kehrt nach Speichern, Aufheben und Abbrechen an Region bzw. Sternchen
  zurück; ohne Netz merkt das Markieren vor, das
  Aufheben ist gesperrt mit Grund (die Route trägt weder `client_id` noch Erfassungszeit). Die
  Nummer folgt fest der Erfassungsfolge, auch über aufgehobene (Lücken bleiben). Sternchen in der
  Textfarbe mit Nummer, nie in der Alarmfarbe; Farben nur aus `koerperschemaFarben`
  (`theme/tokens.ts`, Kontrast in `theme/koerperschemaKontrast.test.ts`). Trefferzonen
  mindestens Steuerhöhe, im Handschuh 72 × 72 px auch für Hand, Fuß und Hals
  (`figurMassstab`), ebenso die Trefferfläche eines Sternchens (`sternTrefferPx`); Nachweis in
  allen drei Stufen `e2e/trefflaeche-pruefflaechen.spec.ts`.
- **Bezüge** (LLH-1129): Tier und Schaden als EINE Liste in Einsatzsprache
  (`personen/PersonBezuege.tsx`), „Bezug hinzufügen“ über eine gemeinsame Suche freier Tiere und
  Schäden (`BezugHinzufuegenDialog`, XOR-Leerung im selben PATCH), „Bezug lösen“ mit Grund an der
  Zeile; lädt erst aufgeklappt. Der Aufenthalt in einer UHS ist kein Bezug, er steht im Kopf
  („In UHS aufnehmen“, „Verlegen“, „Austragen“; nicht am Gerät).
- **In UHS aufnehmen und verlegen** (LLH-2414, `frontend/AGENTS.md`, „Eine Verknüpfung steht an
  beiden Enden“): EIN Dialog für Patientenkopf und Betroffenenliste (`UhsZuweisenDialog`, Kern
  `personen/uhsAufnahmeKern.ts`). Er bietet aktive UHS und danach geplante mit „· geplant“;
  Aufnehmen in eine geplante aktiviert sie zuerst („Aktivieren und aufnehmen“). Die Platzwahl
  beginnt mit dem Wartebereich und zeigt nicht belegbare Plätze gesperrt mit Grund („belegt“,
  „derzeit hier“, Verfügbarkeit); ein für die Person reservierter Platz ist wählbar und
  vorgewählt. Eine Wahl ohne Bewegung lehnt das Feld ab. „UHS anlegen“ in der Auswahl springt in
  die UHS-Erfassung (`?neu=1&bezeichnung=…&aufnahme=<id>&aufnahme_von=person|liste`) und kehrt mit
  `?aufnahme_uhs=` zurück, der Dialog öffnet mit der neuen UHS vorgewählt; Abbrechen kehrt ohne
  Auftrag zurück. „Austragen“ geht in Patientenkopf und Liste über `useUhsAustragen` (mit
  „Rückgängig“); der Grundriss der UHS hat seinen eigenen Weg. Ist das Modul Unfallhilfsstellen
  gesperrt, stehen die Einträge im Zeilenmenü gesperrt mit Grund, Stift und Rückweg entfallen.
  Ein Ladefehler steht am Feld, nie als „keine UHS“ mit „UHS anlegen“; scheitert die Belegung
  nach dem Aktivieren, sagt ein Hinweis, dass die UHS jetzt aktiv ist.
- **Sortieren und Filtern der Betroffenenliste** (LLH-1096, Spec `tabellen-sortieren-filtern`):
  Sichtung, Status, Verbleib (nach `verbleibKlasse`) und Abschnitt (der der aktuellen UHS, nur mit
  freien Einsatzabschnitten) filtern im Spaltenkopf, im Kartenzweig ohne Auswahlfeld
  (`ohneKartenfeld`). Der Suchbegriff steht NIE in der Adresse (`sucheInAdresse: false`): er trägt
  Namen, die Adresse landet in Verlauf, Lesezeichen und Links. Die Gerätestartseiten
  (`geraet/GeraetPatientenPage.tsx`, `GeraetBetroffenePage.tsx`) streichen die Filter des Registers.
- **Zeilenaktionen der Betroffenenliste** (LLH-1130, Spec `betroffene-lagedaten`): die
  Sichtungszelle ist der Auslöser (`personen/ZeilenSichtung.tsx`, Popover mit `SichtungsWahl` und
  „Übernehmen“, Grund an der Zeile), die leere Verbleib-Zelle bietet „Verbleib erfassen“, das
  Zeilenmenü „Sichten“, im Eigentransport „Übergabe quittieren“, „Verbleib erfassen“, ohne UHS
  und Verbleib „In UHS aufnehmen“, in einer UHS „Verlegen“ und „Austragen“ (LLH-2414; dazu der
  Stift „UHS zu … bearbeiten“ an der Verbleib-Zelle), „Auf Lagekarte verorten“ (mit `zurueck`). Alles über
  `bedienung` von `personenSpalten`; das Gerät gibt nur `darfSichten`, kein Menü. Unter „Nur
  Lücken zeigen“ bleibt eine aus der Zeile geschlossene Lücke stehen, bis sich die Sicht ändert.
  Ein Wort „Fundort“ für `antreff_ort` (Wächter `personen/fundortWort.guard.test.ts`).
- **Wer fährt, Übergabe und Versorgungszustand** (LLH-1332, Spec `patienten-uebergabe`, Change
  `y4l621ih-patientenverbleib-uebergabe`): ein Transport nennt sein Rettungsmittel in EINEM Feld
  (`personen/RettungsmittelFeld.tsx`, Pflicht): eine Wahl aus „Im Einsatz“ setzt
  `einsatz_fahrzeug_id` und heißt Eigentransport, jede Texteingabe heißt fremd; die Marke am Feld
  (`transportDurch` im Statusvertrag) sagt den Ausgang. Vorschläge nur über
  `einsatzKeys.personenTransportmittel` (Route am Modul Personen, auch am UHS-Gerät). Den Body
  bauen nur `verbleibBody` und `uebergabeBody` (`verbleibErfassungKern.ts`). Ein Eigentransport
  endet mit „Übergabe quittieren“ (`personen/UebergabeQuittieren.tsx`: Paneel im Kopf, Dialog in
  Liste und Grundriss), einem Verbleib mit Status `uebergeben` über denselben Schreibweg. Ob eine
  Person `offen`, `unterwegs` oder `abgeschlossen` ist, leitet NUR der Server ab (`versorgung`);
  der Client rechnet nicht nach. Eine Verbleib-Maske für alle Orte (`useVerbleibFelder`, der
  Grundriss nimmt `VerbleibErfassung` mit `vorbelegung`).
- **Angaben am Verbleib** (LLH-1568, Spec `verbleib-angaben`): Einsatznummer der Leitstelle
  (fremder Transport), „Entlassen an“ (Entlassung), „Gegen Rat“ und „Unterschrift“ (Entlassung,
  Transport) gehören zum Ereignis, nicht zur Person; welche zur Art passen, sagt nur
  `sichtbareVerbleibAngaben`, den Body baut `verbleibBody`. „Entlassen an“ ist das dritte
  sichtbare Feld, die übrigen stehen unter „Weitere Angaben“. Wörter nur aus `personMeta.ts`
  (`ENTLASSEN_AN_WORT`, `GEGEN_RAT_WORT`, `UNTERSCHRIFT_WORT`), die Kurzform aus `kurzVerbleib`;
  das ETB nennt keine der Angaben.
- **Abgeschlossene stehen nicht in den Standardansichten** (LLH-1332, Spec
  `betroffene-lagedaten`): Zeilen, Board und Kartenansicht folgen `PersonenSicht.abgeschlossen`
  (Schalter „Abgeschlossene zeigen (n)“, nur bei n > 0 oder eingeschaltet; Auftrag
  `?abgeschlossen=1`), Lagekarte und Lagezahlen
  lassen sie immer weg (`ohneAbgeschlossene`, `versorgungsBilanz`); Druck, CSV, Einsatzbericht,
  Sprungpalette und Detailseite bleiben vollständig. Sichtungszeile und Sichtungsbild zählen ohne
  Abgeschlossene, die Verbleib-Zählung mit.
- **Sichtungsboard** (LLH-1332, Spec `sichtungsboard`, `personen/Sichtungsboard.tsx`; LLH-2420
  Raster A „Bahnen“): die Ansicht `raster` ist ein Board, keine `Datensicht`. Eine waagrechte Bahn
  je Kategorie in der Folge `SICHTUNGSBILD_REIHE`, immer, auch leer (dann eine schmale Zeile);
  ab `md` der Bahnkopf links (Kürzel, Wort, Zahl auf `sichtungsflaechen`), die Karten rechts mit
  fester Mindestbreite 232 px, die in der Bahn umbrechen; unter `md` der Kopf über den Karten.
  Nichts klappt ein. Die Karte ist kein Klickziel im Klickziel: Kennung und Name (ganz, bis zwei
  Zeilen) sind der Link zur Detailseite, die Sichtungsmarke rechts oben ist `ZeilenSichtung`;
  darunter Zustand einzeilig, „gesichtet vor …“ und Aufenthalt. Die Zuflussschleuse hält Bahn
  (`gruppeVon`) und Folge.
- **`SK_META`** führt Schlüssel von `sichtungsfarben` oder `null`, keine CSS-Werte.
- **Verortungsauftrag** per `lagekartePfad(…, { platzieren })` → `?platzieren=<typ>:<id>`;
  `parsePlatzierenAuftrag` verwirft Unbrauchbares ganz; die Karte räumt den Parameter und betritt
  den Modus nur mit Schreibrecht, bei `person` zusätzlich nur mit freigegebenem Modul „Personen“
  (`personenZugriff === 'frei'`, LFH-670). Einstiege von einer Datensatzseite setzen `zurueck: true`;
  danach zeichnet die Karte die Ebene „Betroffene“, ohne den Schalter umzustellen, und bietet
  „Zurück zu R-…“ an (LLH-1125, `frontend/src/pages/lagekarte/AGENTS.md`, „Verortungsauftrag von
  außen“). Koordinaten in der Schadens-Erfassung: LFH-453.
- **Die Kartenansicht hat eine Schleuse** (LFH-668,
  `openspec/changes/archive/2026-10-01-lfh-668-betroffenen-karte-schleuse/design.md`): solange Maus/Stift über der
  Ansicht, der Fokus darin oder ein Bündel aufgefächert ist, halten die Marker Menge, Folge und Lage
  (`personen/kartenSchleuse.ts`); Sichtung und Beschriftung fließen, neu/verlegt/entfallen wartet
  im Sammelbanner der Standzeile (feste Höhe). Entfallene bleiben bis dahin stehen. Touch zählt nur
  über `onSpiderOffen`; Fokus zählt nur von der Tastatur (ein Fokus bis 1 s nach Druck oder Loslassen
  im Bereich räumt die Bedingung, der Canvas ist fokussierbar), ein Druck außerhalb klappt das Bündel ein. Nachweis: `e2e/betroffene-karte-schleuse.spec.ts`.
- **Fotos und Dateien** (LFH-757, Spec `personen-anhaenge`): aufklappbarer Abschnitt der
  Detailseite (`pages/personen/PersonAnhaenge.tsx` über den geteilten Block
  `components/erfassungsAnhaenge/ErfassungsAnhaenge`, `huelle="abschnitt"`, `vorschau={false}`);
  die Liste lädt erst mit dem Abschnitt. Jeder Download steht serverseitig im Zugriffsprotokoll, deshalb nur als bewusster
  Verweis, nie als Vorschau. `personAnhaenge` hängt am `person`-Ereignis, das Detail (`person`)
  bleibt nicht live, und die Anhangliste steht nicht im Lagebild offline.
- **Detail nicht live, Stand schon** (LLH-1832, Spec `storno-sperre`): jeder Detailabruf schreibt
  eine Zeile ins Zugriffsprotokoll. Das Detail lädt deshalb weder live noch beim Fenster- oder
  Netzwechsel noch nach einer Störung neu (`refetchOnWindowFocus: false`, kein Retry;
  `offline/AGENTS.md`, „Was nur die Person auslöst“). Ob die Person inzwischen storniert ist, sagt der
  protokollfreie Stand (`GET …/persons/{pid}/state`, `einsatzKeys.personStand`), live über das
  `person`-Ereignis; beim Öffnen trägt das Detail ihn schon (`initialData`). Meldet er einen
  Storno, führt die Seite ihn mit dem Detail zusammen; eine Notiz in Arbeit bleibt lesbar.
- **Zugriffsprotokoll** (LFH-916, Spec `personen-zugriffsprotokoll`): nur die Einsatzleitung sieht
  es, die Einsicht selbst ist unprotokolliert und nicht live. Die Listenzugriffe (Export, Druck)
  öffnet der Nebenweg „Listenzugriffe“ der Personenliste (hinter „Weitere“) als Schnellansicht
  (`personen/ListenzugriffeDrawer.tsx`, lädt erst offen); das Zugriffs-Audit der Detailseite zeigt
  zusätzlich die Listenzugriffe aus dem Erfassungsfenster der Person (Server:
  `person/audit_repo.rs`, `liste_je_person`).
- **PASS-Liste** (LLH-1198, Entwurf
  `docs/superpowers/specs/2026-11-24-sco62ku3-pass-liste-design.md`): die Betroffenen für die
  Personenauskunftsstelle, als CSV (`…/persons/export?profile=pass`) und als Druckansicht
  (`pages/PassListeDruckPage.tsx`, `…/persons/print?profile=pass`). Spalten, Reihenfolge und die
  Ableitung der Art der Betroffenheit stehen nur im Server (`crates/lifeline-fachmodule/src/person/pass.rs`), er liefert je
  Spalte fertigen Text; der Client zeigt ihn an und ordnet nichts zu (`personen/passListe.ts`
  trägt nur Kopfwörter und den Wortlaut der Zweckbindung). Nur die Einsatzleitung, serverseitig
  geprüft. EIN Kopf-Eintrag „PASS-Liste“ (Entscheidung 25.11.2026, der Kopf war voll); sein
  Dialog `personen/PassListeDialog.tsx` nennt die Zweckbindung und bietet Druckansicht und CSV,
  abgerufen wird erst mit der Wahl. Protokollarten
  `pass_export` und `pass_druck`, getrennt von `export` und `druck`.
