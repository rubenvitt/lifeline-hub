# Sechs Abläufe, durchgespielt

Stand 23.12.2026. Grundlage sind die 17 Entwürfe in `ansichten/`, der Code und die vorhandenen Bilder. Die App lief dafür nicht.

## Kern

- **Der Gewinn liegt im Sehen, kaum im Tippen.** Beim Patienten sind es zwei bis drei Tipps von über dreißig. Deutlich ist der Gewinn beim Vollzug mehrerer Ablösungen (5–6 statt 10–11) und bei der Evakuierung (17 statt 23–26).
- **An einer Stelle wird es langsamer.** Nachsichten aus der Liste der Hilfsstelle braucht vier Tipps statt drei, ausgerechnet mit Handschuh.
- **Zwischen den Ansichten reißt der Faden.** Jede Ansicht für sich ist schlüssig. Es fehlt der Übergang: von der Meldung zum Auftrag, vom Fundort zur Hilfsstelle, von der Vermisstenmeldung zur Suche, vom vorgemerkten Eintrag zum Auftrag.
- **Drei Wege enden im Nichts:** „Suche anordnen“ hat kein Ziel. Eine ohne Netz erfasste Person lässt sich nicht weiter versorgen. Eine Nachforderung geht ohne Netz gar nicht.
- **Dieselbe Sache heißt verschieden.** Am auffälligsten bei Kenntnis nehmen, Nachfordern, Eintreffen und Aufnehmen.

## Wie gezählt wird

- Ein Druck oder Klick ist 1. Ein Feld antippen ist 1, ein Feld mit vorgegebenem Cursor 0. Eine Klappliste ist 2 (öffnen, wählen).
- Text und Zahlen tippen zählt nicht, dort steht „+ Text“. Umschalten der Tastatur und Rollen sind nicht gezählt.
- Navigation zählt mit. Heute ist ein Modulwechsel 1 oder 2: Die Leiste führt ins zuletzt besuchte Modul der Kategorie (`einsatz/kategorieModul.ts:1-12`), sonst kommt die Wahl im Panel dazu.
- **„Heute“ ist aus dem Code gezählt, nicht gemessen.** Wo etwas geschätzt ist, steht es da. **„Neu“ ist aus den Skizzen gezählt.** Beides sagt nichts über Sekunden.
- Pfade ohne Präfix liegen unter `frontend/src/`. Zahlen wie „01“ oder „07 §4“ meinen die Dateien und Abschnitte in `ansichten/`.

| Ablauf | heute | neu | neu mit den Vorschlägen unten |
| --- | --- | --- | --- |
| 1 Sofortmeldung bis erledigter Auftrag | 23–26 | 20 | 16 |
| 2 Patient vom Fund bis zur Übergabe | 33–34 | 31 | 29 |
| 3 Drei Einheiten ablösen | 10–11 | 5–6 | 5–6 |
| 3 Stelle S3 übergeben | gibt es nicht | 14, zwei Personen | 14 |
| 4 Vermisst melden, suchen, abgleichen | 15–18 | 13–14 | 13–14, dafür mit Suchgebiet |
| 5 Ohne Netz erfassen, je Meldung | 4–5 | 2 | 2, dazu die Nachholliste |
| 6 Evakuieren, betreuen, nachfordern | 23–26 | 17 | 17 |

---

## 1. Sofortmeldung über Funk bis zum erledigten Auftrag

**Lage:** Die Rettungsstaffel meldet über Funk eine verletzte Person im Kellerabgang. Eine Person im Führungswagen schreibt mit, gibt den Auftrag und trägt alle Quittungen über Funk ein. Rechner mit Maus.

| # | Schritt | heute | neu | Beleg heute, Ort neu |
| --- | --- | --- | --- | --- |
| 1 | Zum Erfassen kommen | 1–2 + 1 | 0 | „Meldung erfassen“ `pages/MeldungenPage.tsx:1120-1124`; neu Schreibzeile (02 §2) |
| 2 | Sofortmeldung, Absender, Text, eintragen | 3 + Text | 3 + Text | Schnellwahl `meldungen/MeldungFormular.tsx:296-300`, Absender ist Pflicht `:468-476`; neu Von, „Sofort“, „Eintragen“ (12 §3) |
| 3 | Empfang bestätigen | 2 | 2 | Rückfrage `meldungen/MeldungKarte.tsx:578-587`; 12 §1 bleibt endgültig |
| 4 | In Arbeit nehmen | 1 | 1 | `MeldungKarte.tsx:246-248`; neu „Ich übernehme das“ |
| 5 | Auftrag daraus geben | 4 + Text | 4 + Text | ⋮, Eintrag, Empfänger, erteilen; neu Öffnen, „Auftrag geben“, An, erteilen (12 §2) |
| 6 | Zum Auftrag | 1–2 | 1 | neu über „Folgen“ in der Meldungsakte (12, Zeile 135) |
| 7 | Quittung über Funk eintragen | 2 | 2 | `auftraege/AuftragTeile.tsx:233`; neu Rückfrage, bis der Server die Rücknahme kann (01 §2) |
| 8 | Bearbeitung beginnen | 1 | 1 | `AuftragTeile.tsx:391` |
| 9 | Vollzug melden | 2 + Text | 2 + Text | Text ist Pflicht `auftraege/VollzugMeldenModal.tsx:75-140` |
| 10 | Abnehmen | 2 | 2 | `AuftragTeile.tsx:398-406` |
| 11 | Zurück zur Meldung, erledigen | 1–2 + 2 | 2 | Rückfrage `MeldungKarte.tsx:620-630`; neu ohne Rückfrage (12 §1) |
| | **Summe** | **23–26** | **20** | Frist und Dringlichkeit des Auftrags sind auf beiden Seiten nicht gezählt |

**Was besser wird:** Mitschreiben beginnt sofort, von jeder Seite aus. Die Meldung bleibt sichtbar, während der Auftrag entsteht. Die Rückfrage beim Erledigen fällt weg.

**Wo es hakt**
- **Der wichtigste Schritt fehlt an der Zeile.** Eine Sofortmeldung bietet im Überblick nur „Ich übernehme das“ und „Öffnen“ (01, Zeile 40–42). „Auftrag erteilen“ steht nur am kritischen Abschnitt. Gerade die Sofortmeldung führt aber fast immer zu einem Auftrag (Annahme, keine Zählung).
- **Übernehmen und Auftrag geben sind zwei Griffe.** Wer den Auftrag gibt, bearbeitet die Meldung schon.
- **Meldung und Auftrag schließen sich nicht.** Der Auftrag ist abgenommen, die Meldung steht weiter „in Arbeit“. Nach 15 Minuten ohne Fortschritt wird sie im Überblick wieder zur roten Fläche (01 §1). Das wäre ein falscher Alarm.
- **Der Meldeweg.** Heute ist er im Meldungsformular mit „Funk“ vorbelegt (`meldungen/MeldungFormular.tsx:63-77`). In der Schreibzeile ist er nie vorbelegt (02 §2). Wer ihn setzt, tippt bis zu zweimal mehr. In der Tabelle ist das nicht enthalten.
- **Am Handy** trägt die geöffnete Meldung unten „Weiter mit“ (12 §1). Dort kostet der Auftrag einen Griff mehr.

**Wo Entwürfe sich widersprechen**
- „Auftrag geben“ (12) und „Auftrag erteilen“ (01, 16).
- Der Auftrag klappt in der Zeile auf (01 §1, drei Felder), steht in der rechten Spalte (01 §2) und ist eine seitliche Fläche (16, Zeile 261).
- Vollzug: Text ist Pflicht (01, Zeile 340), am Gerät des Abschnitts freiwillig (13 §7).
- „Gesehen“ je Person (15 §5) neben „Empfang bestätigen“ (12), „Gelesen“ (12) und „Ich übernehme das“ je Stelle (01). 15 nennt das selbst als Zweifel (Zeile 624).
- Nach dem Eintragen steht zehn Sekunden lang „Zurücknehmen“ (15 §3) oder dauerhaft „Berichtigen“ (02 §2).

**Was fehlt:** „Auftrag erteilen“ an der Sofortmeldung; der gemeinsame Abschluss; eine Regel, wann ein übernommenes Rot mit laufendem Auftrag als „Fortschritt“ gilt.

**Mit den Vorschlägen 16:** Auftrag direkt an der Zeile (−1), er setzt „übernommen“ (−1), Quittung mit Rücknahme statt Rückfrage (−1), Abnahme bietet „Meldung Nr. 3 erledigt“ an (−1). Die Rücknahme der Quittung braucht den Server (01, Zeile 356). Bei den anderen drei ist das nicht geprüft.

---

## 2. Patient vom Fund bis zum Transport, mit Handschuh

**Lage:** Ein Trupp findet eine Person und schickt sie zur Hilfsstelle. Dort wird sie mit SK II aufgenommen, bekommt einen Platz, wird auf SK I nachgesichtet und fährt ins Krankenhaus. Trupp mit Handy, Hilfsstelle mit Tablet, beide mit Handschuh. Die Zielklinik trägt die Führungsstelle ein.

| # | Schritt | heute | neu | Beleg heute, Ort neu |
| --- | --- | --- | --- | --- |
| 1 | Trupp: Kontakt erfassen, „Zur Hilfsstelle“ | 3 | 3 | `geraet/GeraetKontaktePage.tsx`, `personen/LeichterFallModal.tsx`; 13 §8 |
| 2 | Tablet: aufnehmen mit Sichtung, Geschlecht, Alter | 6 + Zahl | 5 + Zahl | Klappliste Geschlecht `personen/AufnahmeFelder.tsx:298-309`; neu Flächen (13 §3) |
| 3 | Platz geben | 3 | 2 | Reiter Grundriss, Platz, „Zuweisen“; der Dringendste ist vorgewählt `pages/uhs/Grundriss.tsx:2230-2280`; 08 §2 |
| 4 | Nachsichten auf SK I | 1 + 3 | 4 | Reiter zurück, dann `personen/ZeilenSichtung.tsx`; neu Person, „Sichten“, Fläche, Haupttaste (13 §2, 07 §3) |
| 5 | Transportstand (Priorität, Art, Indikation) | 7 | 8 | `personen/PatientenkopfPaneele.tsx:227-275`; neu Person, „Akte öffnen“, dann wie heute (13 §4) |
| 6 | Führungsstelle: Zielklinik eintragen | 4–5 + Text | 3 + Text | Dialog mit einem Feld `personen/AnmeldeAnsicht.tsx:186-257`; neu Feld in der Zeile (07 §7) |
| 7 | Tablet: Verbleib Transport | 4 | 4 | `personen/VerbleibErfassung.tsx:165-258`; neu Art als Flächen (07 §5) |
| 8 | Übergabe quittieren | 2 | 2 | `personen/UebergabeQuittieren.tsx`; 08 §2 in der Spalte „Unterwegs“ |
| | **Summe** | **33–34** | **31** | Rettungsmittel anfordern ist nicht gezählt |

**Bilder:** Von der Hilfsstelle mit Handschuh gibt es kein Bild. `tablet-handschuh` zeigt nur die Ansichten 01, 02, 04, 06 und 07. Alles zur Größe der Tasten dort ist aus Maßen im Entwurf, nicht am Schirm geprüft.

**Was besser wird:** Wartende und Plätze stehen nebeneinander, das Umschalten entfällt. Die Sichtung ist überall dieselbe große Fläche. Die Zielklinik entsteht dort, wo vorgelesen wird.

**Wo es hakt**
- **Zwischen Trupp und Hilfsstelle fehlt ein Zustand.** „Zur UHS“ legt heute eine Person mit R-Nummer an, die sofort im Wartebereich steht (`geraet/GeraetPatientenPage.tsx:62-65`). Sie ist aber noch unterwegs. Damit stimmen drei Dinge nicht: Die Wartezeit läuft zu früh. Weil Ungesichtete vorn stehen (08 §2), liegt jemand oben, der nicht da ist. Und am Eingang wird die Person beim Eintreffen leicht ein zweites Mal aufgenommen.
- **Die Aussage „der Dialog hatte Karte, Auswahl und Zuweisen“ (08, Zeile 133) stimmt nur, wenn man jemand anderen wählt.** Im häufigsten Fall sind es heute im Grundriss schon zwei Tipps. Der Gewinn ist der gemeinsame Schirm.
- **Nachsichten wird länger als heute.** Wer schon in der Liste steht, braucht heute drei Tipps, neu vier. Nur der Reiterwechsel davor entfällt, deshalb ist die Tabelle hier gleichauf.
- **Zwei Sätze mit verschiedener Reihenfolge.** Die Liste stellt Ungesichtete zuerst (08 §2). Der Satz darüber nennt die dringendste Person, im Beispiel SK I (13 §2). Wer führt den Finger?
- **Handschuh und Text.** Name, Fundort und „Was fehlt der Person“ brauchen die Tastatur. Mit Handschuh liegen sie unter dem ersten Bild (13 §3). Das ist richtig so, aber die Nummer muss dann auf anderem Weg an die Person kommen, etwa über die Anhängekarte. Ein Feld dafür gibt es nur in der Akte („PAT-Nummer“, 07 §5).
- **Verbleib trägt nur bei bekanntem Ziel.** Fährt der RTW vor der Antwort der Leitstelle los, ist die Zielklinik leer. Der Entwurf sagt nicht, ob „Transport erfassen“ dann geht.
- **Ohne Netz** bekommt niemand am Tablet einen Platz (13 §2). Die Person liegt trotzdem dort. Der Plan ist dann falsch, bis jemand nachträgt.

**Wo Entwürfe sich widersprechen**
- **Nach dem Aufnehmen:** Eine Taste „Erfassen“, das Formular bleibt offen (07 §4). Drei Tasten „Aufnehmen“, „Aufnehmen, dann nächster“, „Versorgt und entlassen“ (13 §3). „Registrieren und zurück“ mit „Registrieren, nächster“ (08 §8).
- **Das Wort:** „Person erfassen“ (07), „Patient aufnehmen“ (08, 13), „Patient anlegen“ (12), „Person aufnehmen“ (13 §6), „in Hilfsstelle aufnehmen“ (07 §5).
- **Größe des Alters:** 13 hat „Kind, Jugendlicher, Erwachsen, Senior“ als Flächen, 07 nur das Zahlenfeld.

**Was fehlt**
- Zustand „angekündigt“ mit Zeit und Trupp, dazu eine Taste „Ist da“ mit Sichtung in einem Schritt.
- Hinweis auf mögliche Doppelte bei der Aufnahme am Gerät. 07 schließt den Abgleich dort aus, weil das Gerät nur seine Stelle kennt. Die Angekündigten der eigenen Stelle kennt es aber.
- „Platz nachtragen“ nach einer Netzlücke.

**Mit den Vorschlägen 29:** Die Fläche der gewählten Person zeigt die sechs Sichtungen direkt (−1). „Transport“ steht dort ohne Umweg über die Akte (−1). Zusätzlich entfällt bei angekündigten Personen die Neuaufnahme; das ist nicht eingerechnet.

---

## 3. Schichtwechsel mit Übergabe über Mitternacht

**Lage:** Um 0600 lösen drei Einheiten ab, zugleich gibt S3 die Stelle weiter. Seit 2350 ist etwas zurückgestellt. Beide Personen stehen am selben Rechner.

| # | Schritt | heute | neu | Beleg heute, Ort neu |
| --- | --- | --- | --- | --- |
| 1 | Zur Ablösung | 1–2 | 1–2 | heute Leiste und Panel |
| 2 | Drei Einheiten ablösen, Plan steht | 9 | 4 | je ⋮, „Ablösung vollziehen“, „Vollziehen“ `abloesung/AbloesungKarte.tsx:187`, `abloesung/AbloesungDialoge.tsx:600-640`; neu Akte öffnen, ablösen, danach kommt der nächste von selbst (06 §2) |
| | **Summe Einheiten** | **10–11** | **5–6** | |
| 3 | Übergabe vorbereiten, zwei Sätze schreiben | gibt es nicht | 2 + Text | neu 02 §5 |
| 4 | Übergabe öffnen, 9 Punkte einzeln übernehmen | gibt es nicht | 2 + 9 | Beispiel aus 02 §5 |
| 5 | „S3 übernehmen“ | gibt es nicht | 1 | ein Eintrag im ETB |
| | **Summe Stelle** | **nicht möglich** | **14** | heute liest man Überblick, ETB, Erinnerungen und Lagebesprechung nacheinander (02 §5) |

Die 14 Tipps sind gewollt. Jeder bestätigt etwas, das sonst liegen bliebe.

**Was besser wird:** Drei Wechsel sind ein Durchgang statt drei Fenster. Die Übergabe gibt es überhaupt. Nach Mitternacht nennt das Zeitfeld den Tag, und die Taste heißt „Eintragen als Mi 2350“ (02 §4). Das ist sauber gelöst.

**Wo es hakt**
- **Zwei Wechsel, kein Zusammenhang.** 06 löst Einheiten ab, 02 übergibt Stellen. Beides geschieht um 0600 und nennt sich nicht gegenseitig. Die Übergabe zeigt „0730 Ablösung“ nur als nächsten Termin. Wer Personal der Führungsstelle mitwechselt, hat keinen gemeinsamen Ort.
- **Tag am Zurückgestellten.** Um 2350 „30 min später“ gedrückt, steht die Sache um 0020 an. In der Übergabe steht nur „bis 0630“ und „um 0210“. Über Mitternacht braucht jede Zeit den Tag, wie im Zeitfeld.
- **Das gemeinsame Gerät.** Die Person ist dann „laut Angabe“ (02 §5). Wer übernommen hat, schreibt weiter unter der Anmeldung der abgelösten Person, bis diese sich abmeldet. Der Entwurf sagt nicht, dass nach „S3 übernehmen“ die Anmeldung wechseln soll.
- **Abmelden kostet Eingaben.** Angefangenes wird dabei geräumt (16 §4). Die Warteschlange bleibt, geht aber erst hinaus, wenn sich dieselbe Person wieder anmeldet (15 §7). Wer nach Hause fährt, nimmt damit Einträge der Nacht aus dem Umlauf.
- **Übernommenes wandert nicht.** „Ich übernehme das“ trägt Stelle und Uhrzeit (01 §1), an der Meldung aber eine Person (`crates/lifeline-fachmodule/src/meldung/mod.rs:150`). Nach der Übergabe steht dort noch der Name des Abgelösten.
- **Handy mit Handschuh:** Nach jedem Punkt ist die Taste zwei Sekunden gesperrt (02 §5). Bei neun Punkten sind das 18 Sekunden Warten.

**Wo Entwürfe sich widersprechen**
- „Übernehmen“ in der Übergabe heißt „gelesen und verstanden“, ausdrücklich nicht „quittiert“ (02 §5). „Übernehmen“ am Handy im Überblick heißt „ich bearbeite das“ (01, Handyskizze). In 05 heißt es „als Einheit anlegen“. Drei Bedeutungen, ein Wort, um sechs Uhr morgens.
- Sperre nach dem Druck: 400 ms (16 §3), eine Sekunde (11) oder zwei Sekunden (01, 02).

**Was fehlt**
- Druck der Übergabe. 17 kennt sie nicht, 02 friert ihren Stand nur ein.
- Prüfung vor dem Gehen: „2 Einträge warten auf Netz, 1 Entwurf liegt noch“, als eigener Punkt der Übergabe.
- Blick auf Anmeldungen und Kopplungen, die in der nächsten Schicht enden. 15 warnt erst eine Stunde vorher.

---

## 4. Vermisstensuche mit Bezug zu Betroffenen und Karte

**Lage:** Am Informationstelefon meldet ein Bruder seine Schwester vermisst. Die Führung lässt am Ufer suchen. Später liegt in der Hilfsstelle eine unbekannte Frau, die passt.

| # | Schritt | heute | neu | Beleg heute, Ort neu |
| --- | --- | --- | --- | --- |
| 1 | Anruf festhalten | 2 + Text | 2 + Text | Zeile am Fuß `infotelefon/AnrufErfassung.tsx:27`; Tipps geschätzt; 12 §6 |
| 2 | Vermisst melden | 1–2 + 1 + 1 + Text | 2 + Text | heute Modulwechsel, Knopf `pages/PersonenPage.tsx:1351`, Dialog; alles wird neu getippt. Neu vorbelegt (12 §6) |
| 3 | Suche als Auftrag geben | 1–2 + 3 + Text | 1 + 3 + Text | heute freier Auftragstext, im Demo „Flächensuche am Ostufer“ (`shots/fuekw-nacht/06-auftraege.txt`); neu „Suche anordnen“ (01, Zeile 72), Weg geschätzt |
| 4 | Suchgebiet auf der Karte | gibt es nicht | gibt es nicht | siehe unten |
| 5 | Kandidaten finden, Abgleich vorschlagen | 1–2 + 3 | 3–4 | Reiter, Klappliste, Wahl speichert sofort `personen/personenSpalten.tsx:962-993`; neu Betroffene, Vermisste, Kandidat, Vorschlag (07 §6) |
| 6 | Entscheiden | 2 | 2 | Akte öffnen, „Bestätigen“ `pages/PersonenDetailPage.tsx:536-600`; neu im selben Vergleich, Einstieg mitgezählt |
| | **Summe** | **15–18** | **13–14** | ohne die Karte |

**Was besser wird:** Die Vermisstenmeldung übernimmt, was im Anruf steht. Beide Personen stehen beim Abgleich nebeneinander, mit Gründen in Worten. Heute rät man R-Nummern aus einer Klappliste und öffnet zwei Akten, das sind zwei Zeilen im Zugriffsprotokoll (07 §6).

**Wo es hakt**
- **„Suche anordnen“ ist eine Taste ohne Ziel.** Sie steht nur in der Tabelle in 01 (Zeile 72). Kein anderer Entwurf sagt, was sie öffnet. Der Auftragsbogen (01 §2) kennt „Ziel“, aber keine Fläche und keinen Bezug zu einer Person.
- **Die Karte weiß nichts von der Suche.** 10 nennt das Wort „vermisst“ nicht. Es gibt weder ein Suchgebiet noch „abgesucht“ noch den Ort „zuletzt gesehen“. Im Code kommen Suchgebiete nur als Ebene aus der Drohnenquelle vor (`crates/lifeline-fachmodule/src/drohne/suchlage.rs`). „Westufer bis zum Wehr abgesucht“ ist im Vorführfall bloßer Text (`crates/lifeline-fachmodule/src/demo/szenario.rs:2499`).
- **Auch das Lagebild schweigt.** 03 erwähnt Vermisste nicht.
- **Entscheiden darf nur, wer das Datenschutzrecht hat** (07 §6). Nachts ist diese Person vielleicht nicht da. Der offene Vorschlag steht zwar im Überblick (07 §6), aber als Aufgabe für die Entscheidung, nicht als Hinweis für die Suche. Bis dahin sucht eine Einheit nach jemandem, der schon in der Hilfsstelle liegt. Das ist der teuerste Haken in diesem Ablauf.
- **Am Tablet der Hilfsstelle erfährt es niemand.** Die Aufnahme am Gerät vergleicht nicht, weil das Gerät nur seine Stelle kennt (07 §4).
- **Nach dem Fund endet die Suche nicht.** R-004 wird abgemeldet. Der Suchauftrag läuft weiter, niemand wird darauf hingewiesen.
- **Kein Bild, keine Daten:** Im Vorführfall ist niemand vermisst (07, Zeile 317).

**Wo Entwürfe sich widersprechen**
- Vermisst ist rot (01, Zeile 72). Nach „Ich übernehme das“ kommt Rot nach 15 Minuten ohne Fortschritt zurück (01 §1). Eine Suche dauert Stunden. Das wäre Dauerrot.
- **Der Name muss unterwegs wieder verschwinden.** 12 gibt Name und Nummer aus dem Anruf an „Vermisst melden“ weiter. Aufträge gehen ins ETB, und dort stehen nur R-Nummern (02 §5, 07). „Suche anordnen“ darf den Namen also nicht mitnehmen, nur „Suche nach R-004“. Kein Entwurf sagt das.

**Was fehlt**
- Der Bogen „Suche anordnen“: Auftrag mit Bezug R-004, Suchfläche auf der Karte, Trupp, Frist, Personenbeschreibung ohne Namen.
- Auf der Karte: Fläche „Suchgebiet“ mit offen, läuft, abgesucht und Uhrzeit. „Zuletzt gesehen“ nur für Berechtigte.
- Beim Vorschlag sofort ein Hinweis am Suchauftrag: „R-004 vielleicht gefunden, siehe R-009“. Er nennt nur Nummern. Ob ihn auch sehen darf, wer kein Datenschutzrecht hat, muss die Datenschutzregel klären.
- Nach der Bestätigung: „Auftrag 4 sucht noch nach R-004. Aufheben?“

---

## 5. Netz fällt 40 Minuten aus, drei Leute schreiben

**Lage:** Von 1432 bis 1512 kein Netz. **A** schreibt im Führungswagen Tagebuch und Meldungen. **B** sitzt am zweiten Rechner und hört denselben Funk. **C** steht am Tablet der Hilfsstelle und nimmt Patienten auf.

| Zeit | Wer | Schritt | heute | neu |
| --- | --- | --- | --- | --- |
| 1432 | alle | Ausfall bemerken | Streifen oben (`live/LiveStatusBanner.tsx`) | „Ohne Netz seit 1432“ an der Uhr (15 §6) |
| 1434 | A | Funkmeldung eintragen | 4–5 + Text, vorgemerkt | 2 + Text, Taste heißt „Vormerken“ |
| 1435 | B | trägt dieselbe Meldung ein | zwei Datensätze | zwei Datensätze |
| 1438 | A | Auftrag erteilen | geht nicht | gesperrt, Ausweg „Als Tagebucheintrag vormerken“ (01 §2) |
| 1441 | C | Patient aufnehmen, SK II | 3–6, vorgemerkt | 3–5, „vorgemerkt 1441“ |
| 1450 | C | denselben Patienten auf SK I nachsichten | geht nicht | **geht nicht** |
| 1452 | C | Platz geben | geht nicht | gesperrt mit Grund (13 §2) |
| 1455 | B | Sofortmeldung bestätigen | geht nicht | gesperrt, „bitte über Funk quittieren“ (12 §1) |
| 1500 | B | RTW nachfordern | geht nicht | gesperrt, „per Funk anfordern, später eintragen“ (05 §3) |
| 1512 | alle | Netz ist da, Einträge gehen hinaus | der Reihe nach je Gerät | wie heute |

**Was besser wird:** Man sieht vor dem Tippen, was geht. Die Taste sagt „Vormerken“. Das Blatt „Vorgemerkt (3)“ zeigt, was wartet und was abgelehnt wurde (15 §6).

**Wo es hakt**
- **Eine neue Person hängt fest.** Nachsichten, Maßnahme, Transport und Verbleib brauchen die Nummer des Servers (`offline/personEintrag.ts:77`). Eine um 1441 erfasste Person hat sie erst um 1512. 13 §2 schreibt „Aufnehmen, Sichten und Maßnahmen sind vormerkbar“ ohne diese Einschränkung. Für alle Neuen der 40 Minuten stimmt das nicht. Das ist die gefährlichste Lücke: Aus SK II wird SK I, und die App nimmt es nicht an.
- **Die Nummern folgen der Ankunft.** Die laufende Nummer entsteht am Server (`crates/lifeline-fachmodule/src/etb/repo.rs:71-80`), jedes Gerät sendet für sich nach Erfassungszeit (`offline/useOfflineSync.ts:83-100`). Bei drei Schreibern mischt sich die Folge: Nr. 201 kann 1450 sein, Nr. 202 dann 1434. Das ist als Beweis in Ordnung, liest sich aber falsch. Die Ordnung nach Zeit gibt es (`crates/lifeline-fachmodule/src/etb/repo.rs:936-938`).
- **Doppelte entstehen zwischen Geräten.** `client_id` schützt nur vor doppeltem Senden desselben Eintrags.
- **Was ausgewichen ist, geht verloren.** Der Auftrag von 1438 steht als Tagebucheintrag da. Um 1512 erinnert nichts daran, dass daraus noch ein Auftrag, eine Bestätigung und eine Nachforderung werden müssen.
- **Rot während der Lücke.** Fristen laufen am Gerät weiter, neue Alarme kommen nicht. Der Entwurf sagt es („Neue Alarme kommen erst mit Netz“, 15 §5). Um 1512 kommt dann alles auf einmal. Eine Regel für diesen Moment fehlt.

**Wo Entwürfe sich widersprechen**
- **Eintreffen:** Das Verbindungsblatt nennt es als vormerkbar (15, Zeile 335). 04 sperrt „Eintreffen eintragen“ an der Tafel, nur der Raum merkt es vor (`offline/schreiben.ts:315`). 05 sperrt es an der Nachforderung.
- **Berichtigen** ist ohne Netz vormerkbar (02 §3), „Zurücknehmen“ nach dem Eintragen (15 §3) ist dort nicht geklärt.
- **Tiere** sind ohne Netz weder lesbar noch erfassbar (09), Schäden schon. Bei einer Evakuierung kommt beides zusammen.
- **Farbe:** „Ohne Netz“ ist gelb (15 §6). In 06 steht der Verlust einer Buchung rot. Das passt zusammen, muss aber als Regel dastehen: gelb warten, rot abgelehnt.

**Was fehlt**
- Nachsichten und Versorgen an der vorgemerkten Person, verknüpft über ihre `client_id`. Das kostet Arbeit an Warteschlange und Server.
- **Nachholliste** nach Netzrückkehr: „Seit 1512 wieder Netz. Diese 3 Dinge gingen nur über Funk.“ Je Zeile die passende Taste, vorbelegt aus dem Eintrag. Dazu mögliche Doppelte, ein Mensch entscheidet.
- Ein Strich im ETB: „1432 bis 1512 ohne Netz erfasst, 9 Einträge nachgetragen“, als Anzeige und nicht als Eintrag.
- Eine Platztafel auf Papier. 17 sollte ein Blatt „Hilfsstelle ohne Netz“ haben (nicht geprüft, ob das jemand will).

---

## 6. Evakuierung mit Betreuungsstelle, Verpflegung und Nachforderung

**Lage:** Der Mühlbachweg wird geräumt. Eine Schule nimmt auf, die Menschen werden namentlich geführt. Abendessen fehlt für 51, Feldbetten fehlen auch.

| # | Schritt | heute | neu | Beleg heute, Ort neu |
| --- | --- | --- | --- | --- |
| 1 | Bezirk anlegen | 2 + Felder | 2 + Felder | 08 §4 |
| 2 | Räumung beginnen | 2–4 | 1 | Detailseite, oder Menü mit Dialog und „Speichern“ `betreuung/BetreuungDialoge.tsx:595-612`; neu Taste in der Zeile |
| 3 | Stand melden | 2 + Zahl | 2 + Zahl | Dialog `BetreuungDialoge.tsx:633`; neu in der Zeile (08 §3) |
| 4 | Betreuungsstelle anlegen | 2 + Felder | 2 + Felder | 08 §6 |
| 5 | Stelle in Betrieb nehmen | 2 | 1 | `pages/BetreuungsstelleDetailPage.tsx:556`; neu in der Zeile |
| 6 | Haushalt mit zwei Personen registrieren | 4 + Text | 3 + Text | `betreuung/registrierung/RegistrierMaske.tsx:168-300`; 08 §8 |
| 7 | Feldbetten nachfordern | 3–4 + Text | 2 + Text | `nachforderungen/NachforderungFormular.tsx:383-500`; neu aus der Stelle heraus (08 §7) |
| 8 | Zusage eintragen | 2 + Felder | 2 + Felder | `nachforderungen/ZusageFormular.tsx`; 05 §3 |
| 9 | Eintreffen eintragen und übernehmen | 4 | 2 | zwei Dialoge `nachforderungen/EintreffenModal.tsx:263`; neu ein Schritt „Wer ist da?“ (05 §3) |
| | **Summe** | **23–26** | **17** | ohne Wechsel zwischen Modulen und ohne Essen |

Die Ausgabe des Essens ist nicht vergleichbar gezählt. Neu sind es zwei Tipps je Einheit: „Ausgabe zählen“ in der Zeile, „alle 28“ (06 §4, §6).

**Was besser wird:** Zahlen meldet man in der Zeile, der alte Wert bleibt daneben. „Platz für 30 Personen“ beantwortet die eigentliche Frage. Fünf und sechs Kacheln (`rundgang/fuekw/039`, `/040`) fallen weg. Zustand und Stand werden abgeglichen, ohne dass die App selbst umschaltet.

**Wo es hakt**
- **Zwei Mengen, die niemand verbindet.** Im Vorführfall sind 96 evakuiert und 71 in der Schule (`rundgang/fuekw/039`, `/040`). Wo sind 25? Der Entwurf verrechnet bewusst nicht (08 §3). Dann muss er es sagen: „25 nicht in Betreuungsstellen, nicht erfasst wohin“. Sonst fragt um Mitternacht jemand danach, und keiner weiß es.
- **Zwischen Bus und Tür** fehlt wie in Ablauf 2 der Zustand „unterwegs“. Die Stelle weiß nicht, dass 40 Menschen kommen.
- **Essen für Betreute.** „Es fehlen 51“ zählt Kräfte und Betreute zusammen (06 §4). Die Zeilen darunter sind Einheiten. Die Betreuungsstelle ist als Empfänger wählbar, steht in der Skizze aber nicht unter „Noch nichts bekommen“. Ob die 51 Bewohner oder Helfer sind, sieht man nicht.
- **Die Tür ohne Netz:** Registrieren geht, „Schon hier?“ geht nicht (08 §8). Familien, die sich trennen, werden doppelt erfasst.
- **Das Gerät der Betreuungsstelle kann nichts melden** (13 §6). Wer dort arbeitet, sieht „Was fehlt“, kann aber nur über Funk anfordern.
- **Nachforderung ohne Netz** gar nicht. Gerade bei einem Starkregen trifft beides zusammen.

**Wo Entwürfe sich widersprechen**
- **Nachfordern hat acht Namen:** „Nachfordern“ (05), „Ersatz anfordern“ (01), „51 nachfordern“ (06), „Bedarf anfordern“ und „Posten anfordern“ (08), „Rettungsmittel anfordern“ (07, 08), „Fehlmenge melden“ (06, 08, 13), „RTW hierher anfordern“ (13).
- **Eintreffen hat drei:** „eintragen“ (04), „melden“ (05 §3), „buchen“ (05 §4, 13, 16).
- **Überfällige Nachforderung:** Im Überblick „Nachfragen“ (01), in der Liste „Eintreffen melden“ und „Neue Zeit“ (05).
- **Führungsarten der Stelle:** Zwei in 08 und im Code, drei in 13 §6.
- **Verlassen mit Eingabe:** Rückfrage in 08 §8, keine Rückfrage in 16 („Schließen verwirft nie“). Für Namen gilt nach 16 ohnehin eine Ausnahme, 08 sollte darauf verweisen.
- **Rot:** Überbelegte Stelle ist rot (08, Zeile 27; 13 §6), Wartende ohne freien Platz auch. Fehlendes Essen und überfällige Nachforderung sind gelb. Das ist vertretbar, muss aber eine Tabelle sein.

**Was fehlt:** „Unterwegs zur Stelle“ mit Zahl und Uhrzeit; die ehrliche Restzahl; Betreute als eigene Zeile bei der Verpflegung; „Nachfordern“ am Gerät der Betreuungsstelle, mindestens als Meldung an die Einsatzleitung.

---

## Was quer durch alle Abläufe auffällt

1. **Die Schreibzeile ist nicht überall.** 02 und 15 versprechen sie auf jeder Einsatzseite. 07 zeigt sie zugeklappt, 10 hat nur eine Taste, 12 lässt sie in Chat und Informationstelefon weg, 13 kennt sie am Gerät nicht. Wo sie zu ist, kostet das Mitschreiben einen Tipp mehr. Das ist vertretbar, wenn die Taste immer an derselben Stelle liegt und immer „Eintragen“ heißt.
2. **Rückgängig hat vier Fristen:** 6 s (12), 10 s (15), 10 min (04, 05, 07, 13, 16), ohne Frist im Verlauf (08). Niemand kann sich das merken.
3. **„Unterwegs“ fehlt zweimal:** beim Patienten zur Hilfsstelle und bei Bewohnern zur Betreuungsstelle. Nur die zugesagte Kraft hat diesen Zustand (05).
4. **Folgeschritte schließen ihren Anlass nicht:** Auftrag und Meldung, Fund und Suche, Nachforderung und Bedarf.
5. **Geräte erfahren zu wenig:** Angekündigte, Vermisste und eigene Nachforderungen kommen dort nicht an.

## Was der Entwurf auflösen muss

| # | Widerspruch | Vorschlag |
| --- | --- | --- |
| 1 | Kenntnis nehmen hat fünf Wörter: Gesehen, Gelesen, Empfang bestätigen, Ich übernehme das, Übernehmen | Drei Stufen. **Gelesen** (je Person, still). **Empfang bestätigen** (nur wo verlangt, schließt Gelesen ein). **Ich übernehme das** (je Stelle, schließt beides ein, wo keine Bestätigung verlangt ist). In der Übergabe heißt die Taste „Verstanden“, bei Kräften „Als Einheit anlegen“ |
| 2 | Anlass und Folge schließen sich nicht | Auftrag aus einer Meldung setzt sie auf übernommen und zählt als Fortschritt. Die Abnahme bietet „Meldung Nr. 3 erledigt“ an. Ein Mensch drückt, nichts schließt sich selbst |
| 3 | Fund und Hilfsstelle: sofort „wartend“ oder unterwegs | Neuer Zustand „angekündigt“ mit eigener Zeile über den Wartenden und der Taste „Ist da“. Zählt nicht als wartend. Dasselbe für die Betreuungsstelle als Menge |
| 4 | Sichten kostet am Tablet vier Tipps | Die Fläche der gewählten Person zeigt die sechs Sichtungen sofort. Die zweite Handlung bleibt |
| 5 | Aufnehmen: eine, zwei oder drei Tasten, fünf Wörter | Überall eine helle Taste, danach bleibt das Formular leer offen, „Schließen“ beendet. Daneben nur „Versorgt und entlassen“. Wort nach Ort: „Patient aufnehmen“ in der Hilfsstelle, „Haushalt registrieren“ in der Betreuungsstelle, sonst „Person erfassen“ |
| 6 | „Suche anordnen“ ohne Ziel, Abgleich nur mit Datenschutzrecht | Auftragsbogen mit Bezug auf die R-Nummer und Fläche „Suchgebiet“ auf der Karte. Ein Vorschlag zum Abgleich steht sofort am Suchauftrag, nur mit Nummern. Die Entscheidung bleibt beim Datenschutzrecht |
| 7 | Ohne Netz: neue Person lässt sich nicht versorgen, Ausgewichenes geht unter | Einträge an vorgemerkte Personen über `client_id` erlauben. Nach Netzrückkehr eine Nachholliste. Bis das gebaut ist, sagt das Tablet es an der Person: „Weitere Einträge auf Papier, bis Netz da ist“ |
| 8 | Nachfordern mit acht, Eintreffen mit drei Namen | Ein Verb „Nachfordern“ und ein Bogen aus 05, überall vorbelegt. Ein Verb „Eintreffen eintragen“. Im Überblick dieselben Tasten wie in der Liste. „Fehlmenge melden“ bleibt nur an Geräten ohne Recht dazu |
| 9 | Rückgängig und Sperrzeiten verschieden lang | Rückgängig immer 10 Minuten am Eintrag, wo der Server es kann, sonst zweite Handlung vorher. Im ETB heißt es immer „Berichtigen“. Sperre nach dem Druck überall 1 Sekunde, und es zählt nur ein neuer Druck nach dem Loslassen. Die Übergabe wartet dann 9 statt 18 Sekunden. Mit Handschuh zu erproben. Die 400 ms der Rückfrage bleiben als eigener Fall |
| 10 | Übergabe, Ablösung und Abmelden wissen nichts voneinander | Die Übergabe bekommt einen letzten Punkt „Vor dem Gehen“: Wartende Einträge, Entwürfe, Ablösungen dieser Stunde, endende Anmeldungen. Danach „Als Muster, Ida anmelden“. Übernommene Sachen gehen auf die Stelle über, nicht auf den Namen. Jede Zeit über Mitternacht mit Tag |

Kleiner, aber ebenso zu klären: Vollzugstext Pflicht oder freiwillig (Vorschlag: freiwillig, weil der Zeitpunkt der Beleg ist; heute ist er Pflicht). „Auftrag geben“ oder „Auftrag erteilen“ (Vorschlag: erteilen). Zwei oder drei Führungsarten (Vorschlag: zwei, „nach Haushalten“ ist namentlich). Eine Tabelle für Rot und Gelb über alle Pakete.

## Nicht geprüft

- Keine Zeiten gemessen, keine Skizze gebaut, kein Ablauf an der laufenden App nachgetippt.
- Kein Bild von der Hilfsstelle mit Handschuh, von Vermissten mit Einträgen und vom Kontakt der Einheit.
- Rechte je Rolle: Ob eine Person alle Schritte eines Ablaufs darf, ist nur beim Abgleich nachgesehen.
- Ob das Wiederholen einer vorgemerkten Person mit späteren Einträgen am Server ohne Umbau geht.
- Die Zahl der Tipps beim Anruf heute und bei „Suche anordnen“ neu ist geschätzt.
- Dass eine Sofortmeldung meist zu einem Auftrag führt und dass 25 Menschen gesucht würden, ist Annahme, kein Beleg aus dem Betrieb.
