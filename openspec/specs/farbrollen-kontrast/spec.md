# farbrollen-kontrast Specification

## Purpose
Legt fest, welche Kontrastböden die Farbrollen der Tag- und der Nachtpalette tragen müssen,
damit Text und Bedienflächen bei Tageslicht im Freien und im abgedunkelten Fahrzeug lesbar
bleiben (Kriterium 5 der Prüfliste Einsatztauglichkeit).

## Requirements

### Requirement: Beschriftung auf Bedienfläche hält den Textboden

Die Beschriftung eines Primärknopfs (Text auf satter Bedienfläche) SHALL den Textboden aus
Kriterium 5 halten: im Tagmodus mindestens 7 : 1, im Nachtmodus mindestens 5 : 1. Für diese
Beschriftung MUST es keinen eigenen, niedrigeren Boden geben, auch nicht wegen ihres
Schriftgewichts.

#### Scenario: Primärknopf am Tag in Ruhe
- **WHEN** im Tagmodus ein Primärknopf ohne Zeiger und ohne Fokus angezeigt wird
- **THEN** misst seine Beschriftung gegen die Knopffläche mindestens 7 : 1

#### Scenario: Primärknopf in der Nacht in Ruhe
- **WHEN** im Nachtmodus ein Primärknopf ohne Zeiger und ohne Fokus angezeigt wird
- **THEN** misst seine Beschriftung gegen die Knopffläche mindestens 5 : 1

#### Scenario: Kontrastnachweis einer Seite ohne Ausnahme
- **WHEN** ein Kontrastnachweis einer Seite oder eines Dialogs die Beschriftung eines
  Primärknopfs misst
- **THEN** prüft er sie gegen den vollen Textboden des Modus und führt sie unter keiner
  Ausnahme mit niedrigerer Schranke

### Requirement: Beschriftung auf Bedienfläche unter dem Zeiger

Die Beschriftung eines Primärknopfs unter dem Zeiger SHALL denselben Textboden halten wie in
Ruhe (Tag ≥ 7 : 1, Nacht ≥ 5 : 1). Die Knopffläche unter dem Zeiger MUST sich von der Fläche in
Ruhe unterscheiden, damit der Zeigerzustand sichtbar bleibt.

#### Scenario: Primärknopf am Tag unter dem Zeiger
- **WHEN** im Tagmodus der Zeiger über einem Primärknopf steht
- **THEN** misst seine Beschriftung gegen die Knopffläche mindestens 7 : 1
- **AND** die Knopffläche hat eine andere Farbe als in Ruhe

#### Scenario: Primärknopf in der Nacht unter dem Zeiger
- **WHEN** im Nachtmodus der Zeiger über einem Primärknopf steht
- **THEN** misst seine Beschriftung gegen die Knopffläche mindestens 5 : 1
- **AND** die Knopffläche hat eine andere Farbe als in Ruhe

### Requirement: Gefahrrot als Text hält den Textboden

Text, den die Anwendung als Gefahr rot zeichnet, SHALL im Tagmodus mindestens 7 : 1 und im
Nachtmodus mindestens 5 : 1 gegen den Grund halten, auf dem er steht. Das betrifft den roten
Eintrag eines Aktionsmenüs, die Beschriftung eines umrandeten Gefahrknopfs und die eines
Gefahrknopfs ohne Rahmen. Der Boden gilt in Ruhe, unter dem Zeiger und beim Drücken. Die Färbung
MUST app-weit aus einer Stelle kommen, kein Menü und kein Knopf MUST dafür eine eigene Farbe
setzen.

#### Scenario: Roter Menüeintrag am Tag in Ruhe
- **WHEN** im Tagmodus ein Aktionsmenü mit einem roten Eintrag „Löschen“ geöffnet ist und der
  Zeiger nicht über dem Eintrag steht
- **THEN** misst der Eintrag gegen die Menüfläche mindestens 7 : 1

#### Scenario: Roter Menüeintrag in der Nacht in Ruhe
- **WHEN** im Nachtmodus dasselbe Menü geöffnet ist
- **THEN** misst der Eintrag gegen die Menüfläche mindestens 5 : 1

#### Scenario: Umrandeter Gefahrknopf unter dem Zeiger
- **WHEN** der Zeiger über einem umrandeten Gefahrknopf steht, etwa „Deaktivieren“ in einem
  Katalog der Stammdaten
- **THEN** misst seine Beschriftung gegen die Knopffläche im Tag mindestens 7 : 1 und in der
  Nacht mindestens 5 : 1

#### Scenario: Gefahrknopf ohne Rahmen gedrückt
- **WHEN** ein Gefahrknopf ohne Rahmen gedrückt gehalten wird, etwa „abgelehnt – prüfen“ im
  Live-Banner oder „Dokument entfernen“ in der Dokumentenliste
- **THEN** misst seine Beschriftung gegen die rote Hinterlegung des gedrückten Knopfs im Tag
  mindestens 7 : 1 und in der Nacht mindestens 5 : 1
- **AND** die Hinterlegung unterscheidet sich vom Grund in Ruhe

### Requirement: Beschriftung auf Gefahrfläche hält den Textboden

Die Beschriftung eines gefüllten Gefahrknopfs (Text auf satter Gefahrfläche, etwa der
Bestätigungsknopf einer Rückfrage) und die Beschriftung des roten Menüeintrags unter dem Zeiger
SHALL im Tagmodus mindestens 7 : 1 und im Nachtmodus mindestens 5 : 1 halten, in Ruhe, unter dem
Zeiger und beim Drücken. Für diese Beschriftung MUST es keinen eigenen, niedrigeren Boden geben.
Die Gefahrfläche unter dem Zeiger MUST sich von der Fläche in Ruhe unterscheiden.

#### Scenario: Gefahrknopf am Tag in Ruhe
- **WHEN** im Tagmodus die Rückfrage „Löschen“ eines Zeitfensters der Verpflegung offen ist und
  der Zeiger nicht über ihrem roten Bestätigungsknopf steht
- **THEN** misst dessen Beschriftung gegen die Knopffläche mindestens 7 : 1

#### Scenario: Gefahrknopf unter dem Zeiger
- **WHEN** der Zeiger über dem roten Bestätigungsknopf steht, im Tag- oder im Nachtmodus
- **THEN** misst seine Beschriftung gegen die Knopffläche mindestens 7 : 1 (Tag) beziehungsweise
  5 : 1 (Nacht)
- **AND** die Knopffläche hat eine andere Farbe als in Ruhe

#### Scenario: Roter Menüeintrag unter dem Zeiger in der Nacht
- **WHEN** im Nachtmodus der Zeiger über dem roten Eintrag eines geöffneten Aktionsmenüs steht
- **THEN** misst seine Beschriftung gegen die rote Hinterlegung mindestens 5 : 1

#### Scenario: Kontrastnachweis einer Seite ohne Ausnahme
- **WHEN** ein Kontrastnachweis einer Seite oder eines Dialogs einen roten Menüeintrag oder die
  Beschriftung eines Gefahrknopfs misst
- **THEN** prüft er sie gegen den vollen Textboden des Modus und führt sie unter keiner
  Ausnahme mit niedrigerer Schranke

### Requirement: Rand eines Steuerelements auf einer Hinweisfläche

Der Rand eines Steuerelements, das auf einer Hinweisfläche steht (Info, Warnung, Fehler,
Erfolg), SHALL im Tag- und im Nachtmodus gegen diese Hinweisfläche mindestens 3 : 1 halten
(WCAG 1.4.11). Gegen die eigene Fläche des Steuerelements gilt derselbe Boden. Kein
Kontrastnachweis MUST diesen Rand unter einer Ausnahme mit niedrigerer Schranke führen.

#### Scenario: Knopf auf einem Info-Hinweis am Tag
- **WHEN** im Tagmodus die Einsatzliste den Hinweis „Demo-Daten nicht importiert“ mit dem Knopf „Zu den Demo-Daten“ zeigt
- **THEN** misst der Knopfrand gegen die Hinweisfläche mindestens 3 : 1
- **AND** gegen die Knopffläche mindestens 3 : 1

#### Scenario: Knopf auf einem Info-Hinweis in der Nacht
- **WHEN** im Nachtmodus derselbe Hinweis angezeigt wird
- **THEN** misst der Knopfrand gegen die Hinweisfläche und gegen die Knopffläche jeweils
  mindestens 3 : 1

#### Scenario: Knopf auf einem Fehlerhinweis
- **WHEN** eine Seite nach einem Ladefehler einen Fehlerhinweis mit dem Knopf „Erneut abrufen“
  oder „Erneut laden“ zeigt
- **THEN** misst der Knopfrand gegen die Hinweisfläche im Tag- und im Nachtmodus mindestens 3 : 1

#### Scenario: Warn- und Erfolgshinweis
- **WHEN** ein Steuerelement auf einem Warn- oder Erfolgshinweis steht
- **THEN** misst sein Rand gegen die Hinweisfläche im Tag- und im Nachtmodus mindestens 3 : 1

### Requirement: Hinweisflächen kommen aus den Statusflächen

Die Fläche eines Hinweises SHALL in beiden Modi die Statusfläche seiner Bedeutung tragen: Info
die Bedienfläche, Warnung die Achtungsfläche, Fehler die Alarmfläche, Erfolg die Normalfläche.
Die Zuordnung MUST app-weit aus einer Stelle kommen; kein Hinweis MUST dafür eine eigene Farbe
setzen. Text auf der Hinweisfläche hält dabei den Textboden (Tag ≥ 7 : 1, Nacht ≥ 5 : 1).

#### Scenario: Info-Hinweis trägt die Bedienfläche
- **WHEN** ein Info-Hinweis im Tag- oder im Nachtmodus angezeigt wird
- **THEN** ist seine Fläche dieselbe Farbe wie die Bedienfläche des Modus

#### Scenario: Text auf dem Hinweis
- **WHEN** ein Hinweis Titel und Beschreibung zeigt
- **THEN** misst der Text gegen die Hinweisfläche im Tag mindestens 7 : 1 und in der Nacht
  mindestens 5 : 1

### Requirement: Beschriftung auf Bedienfläche beim Drücken

Die Beschriftung eines gedrückten Primärknopfs SHALL denselben Textboden halten wie in Ruhe (Tag
≥ 7 : 1, Nacht ≥ 5 : 1). Beim Antippen ohne Zeiger ist das Drücken die einzige Rückmeldung des
Knopfs. Deshalb MUST sich die gedrückte Knopffläche von der Fläche in Ruhe unterscheiden, und es
MUST für diesen Zustand keinen eigenen, niedrigeren Boden geben.

#### Scenario: Primärknopf in der Nacht gedrückt
- **WHEN** im Nachtmodus ein Primärknopf gedrückt gehalten wird, etwa „Anmelden“ auf der
  Anmeldeseite
- **THEN** misst seine Beschriftung gegen die Knopffläche mindestens 5 : 1
- **AND** die Knopffläche hat eine andere Farbe als in Ruhe

#### Scenario: Primärknopf am Tag gedrückt
- **WHEN** im Tagmodus derselbe Primärknopf gedrückt gehalten wird
- **THEN** misst seine Beschriftung gegen die Knopffläche mindestens 7 : 1
- **AND** die Knopffläche hat eine andere Farbe als in Ruhe

### Requirement: Beschriftung einer Marke hält den Textboden

Die Beschriftung einer Marke, die auf einer eigenen deckenden Fläche steht (etwa „ad-hoc“ an
einer Kraft), SHALL gegen diese Fläche im Tagmodus mindestens 7 : 1 und im Nachtmodus
mindestens 5 : 1 halten. Kein Kontrastnachweis MUST eine solche Beschriftung unter einer
Ausnahme mit niedrigerer Schranke führen.

#### Scenario: Marke „ad-hoc“ am Tag
- **WHEN** im Tagmodus die Personalliste eines Einsatzes eine Ad-hoc-Kraft mit der Marke
  „ad-hoc“ zeigt
- **THEN** misst die Beschriftung der Marke gegen deren Fläche mindestens 7 : 1

#### Scenario: Marke „ad-hoc“ in der Nacht
- **WHEN** im Nachtmodus die Fahrzeugliste eines Einsatzes ein Ad-hoc-Fahrzeug mit der Marke
  „ad-hoc“ zeigt
- **THEN** misst die Beschriftung der Marke gegen deren Fläche mindestens 5 : 1

### Requirement: Eine Marke trägt nicht die Bedienfarbe

Eine Marke, die nichts bedient, MUST NOT in der Bedienfarbe Blau getönt sein. Eine Kennzeichnung
ohne Statusbedeutung (Herkunft, Rolle, Kennung) SHALL neutral erscheinen; ihr Wort trägt die
Bedeutung. Status-Marken bleiben davon unberührt und folgen den Statusrollen.

#### Scenario: Kennzeichnung einer Ad-hoc-Kraft
- **WHEN** eine Liste der Kräfte eine Ad-hoc-Kraft, ein Ad-hoc-Fahrzeug oder ein Ad-hoc-Material
  kennzeichnet
- **THEN** erscheint die Marke „ad-hoc“ neutral und nicht blau

#### Scenario: Rolle im Benutzermenü
- **WHEN** eine Führungskraft das Benutzermenü öffnet
- **THEN** erscheint die Marke „Führungskraft“ neutral und nicht blau

#### Scenario: Neue blaue Marke im Code
- **WHEN** eine Änderung eine Marke mit der Preset-Farbe Blau einführt
- **THEN** schlägt die Qualitätsprüfung fehl und nennt die Stelle

### Requirement: Text und Rand auf der Auswahlfläche halten den Boden

Die Fläche, die eine gewählte Option, einen gewählten Menüeintrag oder einen gewählten Knoten
hinterlegt, SHALL in beiden Modi jede Textstufe und die blaue Bedienschrift mit dem Textboden
tragen (Tag ≥ 7 : 1, Nacht ≥ 5 : 1) und den Rand eines Steuerelements mit mindestens 3 : 1. Das
gilt in Ruhe und unter dem Zeiger. Kein Kontrastnachweis MUST diese Paare unter einer Ausnahme
mit niedrigerer Schranke führen.

#### Scenario: Gewählter Eintrag der Statuswahl am Tag
- **WHEN** im Tagmodus die Statuswahl geöffnet ist und der aktuelle Status als gewählter Eintrag
  markiert ist
- **THEN** misst die Schrift des gewählten Eintrags gegen seine Fläche mindestens 7 : 1
- **AND** unter dem Zeiger ebenfalls mindestens 7 : 1

#### Scenario: Gewählter Eintrag der Statuswahl in der Nacht
- **WHEN** im Nachtmodus dieselbe Statuswahl geöffnet ist
- **THEN** misst die Schrift des gewählten Eintrags gegen seine Fläche in Ruhe und unter dem
  Zeiger mindestens 5 : 1

#### Scenario: Gewählte Option einer Auswahlliste
- **WHEN** eine Auswahlliste geöffnet ist und eine Option gewählt ist
- **THEN** misst die Schrift der gewählten Option gegen ihre Fläche im Tag mindestens 7 : 1 und
  in der Nacht mindestens 5 : 1

#### Scenario: Beschreibung und Rand auf der Auswahlfläche
- **WHEN** auf der Auswahlfläche Beschreibungstext, Tertiärtext oder der Rand eines
  Steuerelements steht
- **THEN** hält der Text den Textboden des Modus und der Rand mindestens 3 : 1

### Requirement: Auswahlfläche kommt aus einer Rolle

Die Auswahlfläche SHALL in beiden Modi app-weit aus einer Farbrolle kommen, für die Bausteine der
Oberflächenbibliothek wie für eigene Stellen, die eine Auswahl hinterlegen. Keine Stelle MUST
dafür eine eigene Farbe setzen oder die Ableitung der Bibliothek aus der Bedienfarbe übernehmen.

#### Scenario: Statuswahl und Auswahlliste tragen dieselbe Fläche
- **WHEN** im Tag- oder im Nachtmodus der gewählte Eintrag der Statuswahl und die gewählte Option
  einer Auswahlliste angezeigt werden
- **THEN** tragen beide dieselbe Farbe, die Auswahlfläche des Modus

### Requirement: Die Auswahl hebt sich von Ruhe und Zeiger ab

Die Auswahlfläche SHALL sich in beiden Modi von der Fläche eines Eintrags in Ruhe und unter dem
Zeiger sichtbar unterscheiden: Farbabstand ΔE (CIE76) mindestens 7 gegen jede der beiden, auf den
Gründen, auf denen Auswahllisten und Menüs stehen.

#### Scenario: Gewählter, ruhender und überfahrener Eintrag nebeneinander
- **WHEN** in einer geöffneten Auswahlliste eine Option gewählt ist und der Zeiger über einer
  anderen Option steht
- **THEN** liegt die Fläche der gewählten Option im Tag- und im Nachtmodus mindestens ΔE 7 von der
  ruhenden und von der überfahrenen Option entfernt

### Requirement: Rot steht nur für den abnormen Zustand

Die Rolle `alarm` SHALL nur einen abnormen Zustand oder eine destruktive Handlung tragen. Ein
planmäßiger Endzustand, ein nicht erfasster Wert und ein Knopf, der nichts löscht, MUST NOT rot
sein. Jede Statusfarbe MUST ein sichtbares Wort neben sich haben; ein Wort nur im `aria-label`
oder `title` reicht nicht.

#### Scenario: Fahrzeug ohne zugeordnete Besatzung

- **WHEN** einem disponierten Fahrzeug keine Kraft zugeordnet ist
- **THEN** steht neutral „Besatzung nicht erfasst“, und Rot erscheint nur, wenn zugeordnete Kräfte
  das Soll unterschreiten

#### Scenario: Aufgelöste Unfallhilfsstelle

- **WHEN** eine UHS oder ein Bereitstellungsraum aufgelöst ist
- **THEN** trägt das Etikett „aufgelöst“ die Rolle `neutral`

#### Scenario: Abschnitt ohne Leiter

- **WHEN** einem Abschnitt kein Leiter eingetragen ist
- **THEN** zeigt der Gliederungsbaum das Wort „ohne Leiter“, keinen reinen Farbpunkt

#### Scenario: Knöpfe an der Sofortmeldung

- **WHEN** eine Sofortmeldung vorbelegt oder bestätigt wird
- **THEN** trägt weder „Sofortmeldung“ noch „Bestätigen“ `danger`; „Bestätigen“ ist der
  Primärknopf

### Requirement: Sichtungsfläche hält den Textboden

Text auf einer gefüllten Fläche der Sichtungswahl (SK I, SK II, SK III, SK IV, tot) SHALL im
Tagmodus mindestens 7 : 1 und im Nachtmodus mindestens 5 : 1 gegen die Fläche halten. Das gilt
auch für die getönte Fläche einer nicht gewählten Kachel nach einer Wahl und für den Text auf der
Schraffur von „tot“. Die Kante jeder Fläche MUST im Tag- und im Nachtmodus gegen den Grund, auf
dem sie steht, mindestens 3 : 1 halten. Das betrifft insbesondere Gelb auf hellem und Rot, Blau,
Grün und Schwarz auf dunklem Grund. Die Flächentöne MUST aus einer Stelle kommen und den
BBK-Farbton eindeutig erkennen lassen. Für Sichtungsflächen MUST es keine Großschrift-Ausnahme mit
niedrigerem Boden geben.

#### Scenario: Rote Fläche am Tag
- **WHEN** im Tagmodus die Fläche „SK I“ gefüllt angezeigt wird
- **THEN** misst ihr Text gegen die Fläche mindestens 7 : 1

#### Scenario: Blaue Fläche in der Nacht
- **WHEN** im Nachtmodus die Fläche „SK IV“ auf dem Seitengrund steht
- **THEN** misst ihr Text gegen die Fläche mindestens 5 : 1
- **AND** ihre Kante misst gegen den Grund mindestens 3 : 1

#### Scenario: Gelbe Fläche auf hellem Grund
- **WHEN** im Tagmodus die Fläche „SK II“ auf einer weißen Fläche steht
- **THEN** misst ihre Kante gegen den Grund mindestens 3 : 1

#### Scenario: Getönte Kachel nach einer Wahl
- **WHEN** im Nachtmodus „SK II“ gewählt ist und „SK I“ als nicht gewählte Kachel getönt steht
- **THEN** misst der Text von „SK I“ gegen ihre getönte Fläche mindestens 5 : 1

### Requirement: Das gewählte Segment trägt eine Bedienkante

Das gewählte Segment einer Segmentleiste SHALL zusätzlich zu seiner Fläche (Auswahlfläche) eine
1 px starke Kante ringsum in der Bedienfarbe tragen, in beiden Modi (LLH-2401; vorher 2 px unten).
Die Kante MUST bei voller Helligkeit mindestens 3 : 1 gegen die Fläche des Segments halten. Sie
MUST sich vom Fokusring unterscheiden: der Fokusring ist 2 px stark und steht auch auf einem nicht
gewählten Segment ohne Auswahlfläche. Trägt ein Segment eine eigene Typkante, ersetzt diese die
Bedienkante (3 px unten, dazu die Steuerkante ringsum).

#### Scenario: Filter in der Nacht gewählt
- **WHEN** im Nachtmodus in einer Segmentleiste „Offen“ gewählt ist
- **THEN** trägt „Offen“ ringsum eine 1-px-Kante in der Bedienfarbe, die übrigen Segmente nicht
- **AND** die Kante misst gegen die Fläche des Segments mindestens 3 : 1

#### Scenario: Gedimmte Anzeige
- **WHEN** der Helligkeitsregler auf 20 % steht
- **THEN** ist das gewählte Segment weiterhin an der Kante erkennbar, nicht nur an der Fläche

#### Scenario: Gewählter ETB-Typ
- **WHEN** im ETB der Filter „Meldung“ gewählt ist
- **THEN** trägt das Segment unten seine Typkante und keine Bedienkante

### Requirement: Vier Flächenstufen mit Mindestabstand

Die Oberfläche SHALL je Modus höchstens vier verschiedene Flächenwerte für Seitengrund, Paneel,
Kopfband und hervorgehobene Fläche nutzen. Zwei benachbarte Stufen MUST bei voller Helligkeit
mindestens 1,10 : 1 auseinanderliegen, im Tag- und im Nachtmodus. Eine Qualitätsprüfung MUST
fehlschlagen, wenn ein fünfter Flächenwert hinzukommt oder ein Schritt den Abstand unterschreitet.

#### Scenario: Paneel-Kopf auf dem Paneel bei Nacht
- **WHEN** im Nachtmodus ein Paneel mit Kopfband angezeigt wird
- **THEN** hebt sich das Kopfband vom Paneel mit mindestens 1,10 : 1 ab

#### Scenario: Neue Flächenrolle
- **WHEN** eine Änderung eine Flächenrolle mit einem fünften Wert einführt
- **THEN** schlägt die Qualitätsprüfung fehl und nennt die Rolle

### Requirement: Die Ortsmarke im Rahmen trägt die Bedienfarbe

Die Marke, die im Rahmen die aktive Stelle zeigt (aktive Kategorie der Rail, offene Kategorie im
Navigations-Drawer, aktiver Reiter der Gerätehülle), SHALL die Bedienfarbe tragen, wie die Marke
des aktiven Moduls im Modulpanel. Sie MUST gegen ihre Fläche mindestens 3 : 1 halten und MUST NOT
rot sein.

#### Scenario: Aktive Rail-Kategorie
- **WHEN** im Einsatz die Kategorie „Kräfte“ aktiv ist
- **THEN** trägt ihr Rail-Ziel eine Marke in der Bedienfarbe mit mindestens 3 : 1 gegen die
  Fläche des Ziels

#### Scenario: Gerätehülle
- **WHEN** an einem gekoppelten Gerät der Reiter „Lage“ aktiv ist
- **THEN** ist seine Marke in der Bedienfarbe, nicht rot
