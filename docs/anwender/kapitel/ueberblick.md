---
titel: Überblick
gruppen: [fuehrung]
reihenfolge: 100
quellen: [frontend/src/pages/fuehrung/UeberblickPage.tsx, frontend/src/components/instrument/, frontend/src/lage/alarmZeile.ts, frontend/src/lage/useAlarmZeile.ts, frontend/src/lage/alarmZiel.ts, frontend/src/routing/deeplinks.ts, frontend/src/pages/fuehrung/OffeneVorgaengePaneel.tsx, frontend/src/pages/fuehrung/offeneVorgaenge.ts, frontend/src/pages/fuehrung/ueberblickDaten.ts, frontend/src/fuehrung/naechsteMarken.ts, frontend/src/pages/fuehrung/startliste.ts, frontend/src/pages/fuehrung/StartlistePaneel.tsx, frontend/src/pages/fuehrung/startlisteSpeicher.ts, frontend/src/pages/EinsatzdatenPage.tsx, frontend/src/kraefte/meldebildRaster.ts, frontend/src/meldungen/rueckmeldung.ts, frontend/src/erinnerung/erinnerungZustand.ts, frontend/src/pages/gefahren/beurteilung.ts, frontend/src/einsatz/schreibrecht.ts, frontend/src/wetter/unwetter.ts, frontend/src/pages/EtbPage.tsx, frontend/src/lebenslinie/ueberblick/UeberblickSeite.tsx, frontend/src/lebenslinie/ueberblick/sachen.ts, frontend/src/lebenslinie/ueberblick/useSachen.ts, frontend/src/lebenslinie/ueberblick/useSacheTasten.tsx, frontend/src/lebenslinie/ueberblick/LageSpalte.tsx, frontend/src/lebenslinie/ueberblick/ziel.ts, crates/lifeline-einsatz/src/einsatz/funktion.rs, crates/lifeline-fachmodule/src/einsatz/mod.rs]
---

## Überblick

Der Überblick ist die Startseite eines Einsatzes im Bereich „Führung“. Er fasst auf einer Seite
zusammen, was zu tun ist: der akute Handlungsbedarf, bei einem neuen Einsatz die Startliste „Einsatz
starten“, die nächsten Fristen, die offenen Vorgänge, den Stand der Einsatzabschnitte und die
Entscheidungen der letzten Stunde. Was los ist (Betroffene, Kräfte,
Gefahren, Einsatzdauer), zeigt das [Lagebild](lagebild.md). Der Überblick rechnet nur aus Daten, die in den Modulen schon erfasst
sind; erfasst wird in den Modulen selbst.

## Abläufe

### Die Lage auf einen Blick lesen

1. Im Bereich „Führung“ „Überblick“ öffnen.
2. Im Seitenkopf neben dem Datenstand lesen: Ab „Warnstufe mittel“ steht dort die höchste
   Warnstufe der Gefahrengebiete, daneben, wie viele Gebiete „unbestätigt“ sind, und der
   Stand eines festgelegten Pegels.
3. Ganz oben die Zeile „Handlungsbedarf“ lesen: Sie nennt in Rot offene Sofortmeldungen ab Eingang,
   überfällige Bestätigungen, Vermisste, kritische Abschnitte, überfällige Rückmeldungen, Ausfälle
   und überfällige Aufträge, danach in Gelb ungesichtete dringende Meldungen, fällige Erinnerungen,
   überfällige Nachforderungen und Einheiten, die „zu lang“ im Dienst sind oder deren „Ruhe zu
   kurz“ war. Ein Eintrag führt in sein Modul und zeigt dort nur die Betroffenen: über der Liste
   steht „Gefiltert“ mit dem Merkmal, etwa „überfällig“, und „Filter zurücksetzen“. Ist es genau
   einer, ist er hervorgehoben. Passt nicht alles in die Zeile,
   zeigt „+n“ die ganze Liste. Ist nichts davon da, steht dort „Kein akuter Handlungsbedarf“.
4. Darunter „Nächste Marken“ lesen: die anstehenden Fristen aus Aufträgen, Erinnerungen,
   Lagebesprechung, Ablösungen, Pegel, Unwetter und Programm, das Überfällige zuerst.

   ![Überblick mit der Zeile „Handlungsbedarf“, den nächsten Marken mit Lagebesprechung und zwei Ablösungen und den offenen Vorgängen mit Meldungen, Aufträgen, Nachforderungen und Erinnerungen](../bilder/ueberblick/ueberblick.png)

5. Daneben (am Handy darunter) „Offene Vorgänge“ lesen: Meldungen, Aufträge, Nachforderungen,
   Erinnerungen und Ablösungen, je mit ihrer Zahl und den drei dringendsten. Die Zahlen sind
   dieselben wie in den Modulen.
6. Darunter im Paneel „Einsatzabschnitte“ je Abschnitt den Lagezustand („planmäßig“, „angespannt“,
   „kritisch“), den festen Auftrag, bei Aufträgen an den Abschnitt die Zahl der erledigten, die
   letzte Rückmeldung und die Einheiten nach Status („bereit“, „gebunden“, „nicht verfügbar“ mit
   Zahl und Balken) lesen. Akuter Handlungsbedarf im Abschnitt steht als rotes Etikett direkt neben dem
   Lagezustand, gezählt wie im Druck der Seite „Kräfte“: „Rückmeldung überfällig seit 47 min“
   (bei mehreren Einheiten „3 Einheiten Rückmeldung überfällig, längste seit 47 min“), „keine
   Rückmeldung“, „1 Ausfall“ (Personen und Fahrzeuge in einem Status der Kategorie „nicht verfügbar“, etwa
   „abgemeldet“ oder „6 – Nicht einsatzbereit“; eine Pause zählt nicht) und „1 Ausfall Material“
   (defekte, verbrauchte, aufgebrauchte oder zu desinfizierende Posten). Die Regel steht im Kapitel
   [Kräfte und Kräfte-Zeitachse](meldebild.md), „Ausfall“. Der Lagezustand bleibt dabei,
   wie die Führung ihn beurteilt hat; ein „planmäßig“ mit rotem Etikett daneben heißt: die Beurteilung ist zu prüfen.
   Die roten Etiketten einer Zeile wählen: Die Tafel der Seite „Kräfte“ öffnet sich mit den Fragen
   „Ohne Rückmeldung“, „Ablösung fällig“ und „Ausfall“ gewählt und rollt zur Spalte des
   Abschnitts; dort trägt die Karte der Einheit den Ausweg, etwa „Rückmeldung erfassen“. Bei
   „Ohne Abschnitt“ wählt sie nur die Fragen. Die Zeile sonst wählen: Der Abschnitt öffnet sich.
7. Daneben im Paneel „Entscheidungen der letzten Stunde“ „ETB ›“ wählen: Das Einsatztagebuch
   zeigt alle Entscheidungen. Jedes Paneel führt so über den Verweis oben rechts in sein Modul.

### Einen neuen Einsatz arbeitsfähig machen

Für die Einsatzverwaltung und das Führungspersonal:

1. Den Überblick des neuen Einsatzes öffnen: Unter „Handlungsbedarf“ steht das Paneel „Einsatz
   starten“ mit fünf Punkten: „Einsatzort“, „Einsatzleiter“, „Einsatzabschnitte“, „Kräfte“ und
   „Erste Lagefeststellung“. Ein erledigter Punkt trägt einen Haken, beim Einsatzort und beim
   Einsatzleiter mit dem erfassten Wert; ein offener einen leeren Kreis.

   ![Paneel „Einsatz starten“ mit erledigtem Einsatzort „Deich West · nicht verortet“, erledigtem Einsatzleiter und drei offenen Punkten](../bilder/ueberblick/startliste.png)

2. Einen offenen Punkt wählen: Er führt dorthin, wo er erfasst wird. „Einsatzort“ und
   „Einsatzleiter“ öffnen die [Einsatzdaten](einsatzdaten.md) beim Paneel „Einsatzort“ bzw.
   „Eigene Führungsstelle“, „Einsatzabschnitte“ den Dialog „Abschnitt anlegen“, „Kräfte“ die
   Einheiten und „Erste Lagefeststellung“ die Erfassung im
   [Einsatztagebuch](einsatztagebuch.md).
3. Erfassen und zum Überblick zurückkehren: Der Punkt trägt jetzt einen Haken.
4. Sind alle Punkte erledigt, fehlt das Paneel. Wer es vorher nicht mehr braucht, wählt im
   Paneelkopf „Ausblenden“.

### Nur die eigenen Vorgänge sehen

1. Im Paneel „Offene Vorgänge“ oben rechts „meine Stelle“ wählen: Es bleiben die Vorgänge, die an
   eine eigene Funktion gehen oder selbst angelegt wurden. Die Zahl bleibt die des Einsatzes
   und heißt jetzt „im Einsatz“.
2. Einen Eintrag wählen: Das Modul öffnet sich und hebt den Vorgang hervor.
3. „alle“ wählen, um wieder alle Vorgänge zu sehen.

### Vom Überblick weiterarbeiten

1. „Eintrag“ im Seitenkopf wählen: Das Einsatztagebuch öffnet sich mit der Erfassung, bereit für
   einen neuen Eintrag.
2. Zurück im Überblick „Lagebericht“ wählen: Die Liste der Lageberichte öffnet sich (Kapitel
   [Lageberichte](lageberichte.md)).
3. „Lagebild“ im Seitenkopf wählen: Das Lagebild desselben Einsatzes öffnet sich.

### Mit neuer Oberfläche

In Übungen und nur, wo sie eingeschaltet ist (Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)). Der Überblick ist hier eine Liste: was
jemand tun muss, und ob sich schon jemand kümmert.

1. „Überblick“ öffnen. Unter „Offen“ steht jede Sache einmal, Rotes zuerst und immer ganz. Von den
   gelben und farblosen stehen sieben da, die übrigen hinter „… weitere zeigen“.
2. Den nächsten Schritt gleich an der Zeile tun: etwa „Empfang bestätigen“ (fragt an derselben Stelle
   nach), „Ich übernehme das“, „Quittung eintragen“, „Erledigt“, an einem kritischen Abschnitt „Auftrag
   erteilen“, bei einem Ausfall „Ersatz anfordern“. Ein Druck auf die Zeile selbst öffnet die Sache in
   ihrem Modul, bei einer vermissten Person die Angaben neben der Liste, nicht die Akte.
3. Was jemand übernommen hat, steht unter „In Arbeit“, mit der Stelle und seit wann. „Abgeben“ gibt das
   Eigene zurück. Sind zwei zugleich dran, liest die zweite Person, wer es hat. Übernehmen lassen sich
   Meldungen, Aufträge, Ablösungen und vermisste Personen.
4. „Nächste Termine“ zeigt, was noch kommt. Was überfällig ist, steht schon unter „Offen“; nur eine
   verstrichene Lagebesprechung bleibt bei den Terminen.
5. Am Rechner daneben, sonst darunter: Warnstufe und Pegel, die Abschnitte mit Stärke und letzter Rückmeldung und die
   letzten Entscheidungen.
6. „Meine Stelle“ über der Liste zeigt nur, was an die eigene Stelle geht oder selbst angelegt wurde.
   Dazu bleibt stehen, was keinen Stellenbezug hat, etwa ein kritischer Abschnitt oder eine Ablösung, und
   jede rote Meldung und jeder überfällige Auftrag, die an keine Stelle gerichtet sind.

In einem neuen Einsatz steht „Einsatz starten“ zuoberst, sobald etwas offen ist, darunter. „Lagebild“ und „Lagebericht“ stehen unter „Mehr“.

„Nichts wartet“ steht nur, wenn alles geladen und aktuell ist. Fehlt etwas, nennt die Seite es mit „Erneut
laden“. Module, die für die Person gesperrt sind, stehen am Ende unter „Nicht freigegeben“. Ohne Netz zeigt
die Seite den letzten Stand mit Uhrzeit; die Schritte sind dann gesperrt. Ein Ausfall ist hier gelb, nicht rot.

## Hintergrund

### Was die Zahlen bedeuten

- **Handlungsbedarf** zeigt Zustände, solange sie bestehen; anders als die Meldungen der Alarmzone
  verschwindet ein Eintrag erst, wenn der Grund weg ist. Dieselbe Zeile steht im Lagebild und
  auf dem Lagemonitor. Die Zahlen sind dieselben wie in den Modulen: Sofortmeldungen,
  Bestätigungen, Aufträge, Erinnerungen und Nachforderungen aus deren Zählung, Rückmeldung,
  Ausfall, „zu lang“ und „Ruhe zu kurz“ wie auf der Seite „Kräfte“, Vermisste wie bei den
  Betroffenen. Überfällig ist auch eine Einheit ohne jede Rückmeldung, sobald die Rückmeldefrist ab
  ihrem Eintreffen abgelaufen ist. Einheiten mit Ausfall, „zu lang“ und „Ruhe zu kurz“ stehen in der
  Reihenfolge der Einheitenliste; „zu lang“ und „Ruhe zu kurz“ nennen keine aufgelöste Einheit und
  brauchen das Modul Einheiten, als Quelle heißen sie „Dienstzeiten“. Eine Rückmeldung, die ohne
  neue Daten überfällig wird, steht spätestens nach einer halben Minute in der Zeile. Ein
  Abschnitt im Lagezustand „angespannt“ steht nicht darin. Ist eine Quelle nicht abrufbar,
  steht „Stand unvollständig“ mit ihrem Namen, nie „Kein akuter Handlungsbedarf“. Reicht der Platz nicht,
  etwa am Handy, steht nur „Stand unvollständig“ da; Antippen nennt die Quellen. Ein Modul, das die Person
  nicht sehen darf, zählt nicht als unvollständig; am Ende der Zeile steht dann gedämpft „ohne“
  mit seinem Namen, etwa „ohne Meldungen“ neben „Kein akuter Handlungsbedarf“. Am Lagemonitor steht das nicht, dort
  sind Quellen bewusst ausgeblendet.
- **Warnstufe** ist die höchste Stufe aller Gefahrengebiete; sie steht wie im Lagebild im
  Seitenkopf, nur ab „mittel“, und daneben, falls es welche gibt, wie viele Gebiete
  „unbestätigt“ sind (Kapitel [Gefahren](gefahren.md)). Ist ein Pegel festgelegt, steht dort auch sein
  Stand (Kapitel [Wetter und Pegel](wetter-pegel.md)).
- **Aufträge und Meldungen** stehen mit ihrer Zahl im Paneel „Offene Vorgänge“ (unten), die Zahl
  der Abschnitte und Einheiten im Kopf des Paneels „Einsatzabschnitte“. Eine eigene Zahlenleiste
  hat der Überblick nicht; Zahlen zur Lage zeigt das [Lagebild](lagebild.md).
- **Entscheidungen der letzten Stunde:** Gab es in der letzten Stunde keine, heißt das Paneel
  „Letzte Entscheidungen“ und zeigt die jüngsten fünf mit dem Hinweis „keine in der letzten
  Stunde“. Eine berichtigte Entscheidung trägt wie im Einsatztagebuch die Marke „berichtigt“ und
  den Sprung „→ Nr. …“ auf die jüngste Berichtigung.
- Die Zahlen eines Abschnitts schließen seine Unterabschnitte ein; zusammen ergeben die Zeilen
  die Einsatzstärke. Kräfte ohne Abschnitt stehen in der Zeile „Ohne Abschnitt“ am Ende.

### Startliste „Einsatz starten“

Ein Punkt gilt als erledigt:

- **Einsatzort**, sobald eine Adresse eingetragen ist. Fehlt die Koordinate, steht dahinter
  „nicht verortet“; der Einsatzort erscheint dann nicht auf der Lagekarte.
- **Einsatzleiter**, sobald an der eigenen Führungsstelle einer eingetragen ist.
- **Einsatzabschnitte**, sobald es einen Abschnitt gibt.
- **Kräfte**, sobald der Einsatz eine Einheit oder eine Einsatzkraft führt.
- **Erste Lagefeststellung**, sobald das Einsatztagebuch einen Eintrag vom Typ „Lage“ hat. Eine
  Entscheidung oder Meldung zählt nicht.

Die Liste zeigt Haken, keine Zahlen. Sie steht nur für die Einsatzverwaltung und das
Führungspersonal eines laufenden Einsatzes, bei jeder Einsatzart gleich, nicht für Leser und
nicht an einem Einsatz, den eine andere Instanz führt. Ist ein Modul für die Person nicht
freigegeben, steht sein Punkt als „—“ mit „nicht freigegeben“ und ohne Sprung; er gilt nicht als
offen. Kann eine Liste nicht geladen werden, steht der Punkt als „—“ mit „nicht geladen“, und das
Paneel bleibt stehen. Sind alle Punkte erledigt oder nicht freigegeben, fehlt das Paneel auf
jedem Bildschirm, auch ohne Neuladen.

„Ausblenden“ wirkt nur in diesem Browser und nur für diesen Einsatz; andere Geräte zeigen die
Liste weiter. Lässt der Browser nichts speichern, bleibt sie bis zum Neuladen weg. Nach dem
Abmelden steht sie wieder da, solange Punkte offen sind.

### Offene Vorgänge

Das Paneel hat fünf Abschnitte, immer in dieser Folge: Meldungen, Aufträge, Nachforderungen,
Erinnerungen und Ablösungen. Die Zahl jedes Abschnitts ist dieselbe wie im Modul:

- **Meldungen**: die offenen, daneben die neuen, wie viele auf eine Bestätigung warten (in Rot)
  und wie viele Lagemeldungen neu sind.
- **Aufträge**: die offenen, daneben die überfälligen (in Rot) und die in Arbeit.
- **Nachforderungen**: die offenen, daneben die überfälligen und die unterwegs. Überfällig ist eine
  zugesagte oder unterwegs gemeldete Nachforderung, deren erwartetes Eintreffen verstrichen ist
  (Kapitel [Nachforderungen](nachforderung.md)).
- **Erinnerungen**: die fälligen; aufgeführt sind die fälligen und die in den nächsten 30 Minuten.
  Eine automatische Erinnerung einer Meldung, eines Auftrags oder einer Ablösung steht hier nicht,
  sondern im Abschnitt ihres Anlasses, etwa als „Bestätigung überfällig“ an der Meldung; sie zählt
  auch nur dort. Ist das Modul des Anlasses für die Person nicht freigegeben, bleibt sie hier.
- **Ablösungen**: die überfälligen und die bald fälligen Schichten.

Jeder Abschnitt zeigt höchstens drei Einträge, das Überfällige zuerst; ein überfälliger Eintrag
trägt dazu einen roten Rand links und das Wort „überfällig“. Bei den Meldungen folgen danach die
Sofortmeldungen mit dem roten Wort „SOFORT“ und die dringenden mit dem gelben Wort „DRINGEND“, je
die zuletzt eingegangene zuerst, und zwar ab Eingang, nicht erst, wenn die Bestätigung überfällig
ist. Eine fällige Erinnerung heißt „fällig“ in Gelb, hier und in den Nächsten Marken. Ein Klick auf einen Eintrag öffnet
ihn im Modul, hervorgehoben. Alle weiteren erreicht „alle ›“. Steht „keine“, gibt es nichts Offenes. Steht „ohne Netz nicht geladen“, war
die Liste ohne Verbindung noch nie geladen; das heißt nicht, dass nichts offen ist.

„meine Stelle“ zeigt die Vorgänge, die an die eigene Funktion gehen oder selbst angelegt wurden;
bei Nachforderungen nur die selbst angelegten. Die eigene Funktion ist die Funktion der
Mitgliedschaft im Einsatz (gepflegt im Reiter „Zugriff“, Spalte „Führungsstelle“: EL, S1 bis S7,
Führungshilfspersonal oder Fachberater); ohne Funktion gilt „EL“, wenn die Person die Rolle Einsatzverwaltung trägt. Bei
Fachberater und Führungshilfspersonal muss auch die Bezeichnung passen: Der Fachberater THW sieht
den Auftrag an „Fachberater: THW“, nicht den an „Fachberater: Polizei“. Ablösungen gehören zu
keiner Stelle und bleiben vollständig stehen („alle Stellen“).

### Nächste Marken

Die Marken kommen aus sieben Quellen: Aufträge mit Frist, offene Erinnerungen, die nächste
Lagebesprechung, der erwartete Höchststand an einem maßgeblichen Pegel, fällige Ablösungen, der
Beginn angekündigter Unwetterwarnungen der Stufen schwer und extrem und die Programmpunkte der
Veranstaltung aus dem Paneel „Ablauf“ der [Einsatzdaten](einsatzdaten.md). Eine verstrichene Frist
steht als „überfällig“ in Rot ganz oben, eine Frist in weniger als 30 Minuten ist hervorgehoben.
Zwei Ausnahmen: Eine Erinnerung ist ein Wecker, keine Frist; verstrichen heißt sie „fällig“ in
Gelb, wie im Abschnitt „Erinnerungen“ der Offenen Vorgänge. Eine verstrichene Lagebesprechung
steht wie auf der Seite Lagebesprechung als „jetzt fällig“ bzw. „seit … überfällig“ in Gelb.
Pegelprognose, Unwetterbeginn und Programmpunkte sind keine Fristen: Verstrichen fallen sie
heraus. Pegelprognose und Unwetterbeginn sind unter 30 Minuten ebenso hervorgehoben, Programmpunkte
nie. Es stehen höchstens sechs Marken da, der Rest als „+… weitere“. Ein
Klick auf die Marke eines Auftrags oder einer Erinnerung öffnet den Auftrag oder die Erinnerung
hervorgehoben im Modul, ein Klick auf einen Programmpunkt die Einsatzdaten.

Jede Frist steht nur einmal: Die Quittierfrist eines Auftrags steht als Marke des Auftrags, nicht
zusätzlich als Erinnerung. Die Bestätigungsfrist einer Meldung, etwa „Sofortmeldung #3
unbestätigt“, ist eine Frist und kein Wecker: Verstrichen heißt sie „überfällig“ in Rot, und ein
Klick öffnet die Meldung.

### Rechte und gesperrte Module

Den Überblick lesen alle, die den Einsatz sehen. „Eintrag“ ist für alle wählbar, die im
Einsatztagebuch erfassen: Einsatzverwaltung, Führungspersonal und Mitarbeit eines laufenden Einsatzes
(Kapitel [Rechte im Einsatz](rechte-im-einsatz.md)). Ist ein Modul für die Person nicht
freigegeben, steht seine Zahl als „—“ mit „nicht freigegeben“, nie als 0.
