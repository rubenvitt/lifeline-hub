# Druck, Bildmarke, Marketing-Seite, Handbuchbilder

## Kern

- Listen, Belege, Aushänge und Mappen gehen über eine Seite: links die Wahl, rechts das helle Blatt, eine helle Taste, die sagt, was gedruckt wird. Zwölf Ansichten drucken sich weiter selbst (Abschnitt 7).
- Listen mit Namen lädt erst der Druck. Wer nur nachsieht, was es gibt, löst keinen Protokolleintrag aus.
- Der Kopf des Blatts braucht drei Zeilen statt sieben. Unten steht, ob das Blatt vollständig ist und was fehlt.
- Papier, das weitergegeben wird, hat Platz für Name, Uhrzeit und Zeichen: Auftrag, Vordruck, Registrierliste, Schichtplan.
- Am Handy beginnt das Blatt weiter oben, die Taste liegt unten, nichts rollt quer.
- Die Bildmarke behält ihre Form. Hub und Helfer-App bekommen verschiedene Symbole. Die Website zeigt die echte Anwendung.

Belegpfade ohne Präfix liegen unter `frontend/src/`. Bilder „Rundgang“ liegen im Arbeitsordner dieses Durchgangs, „Handbuch“ unter `docs/anwender/bilder/`. Maße des Entwurfs sind Vorschläge, nichts davon wurde gedruckt oder am Gerät geprüft. In den Skizzen heißt `_Wert_` bedienbar, `[ Text ]` Taste, `[[ Text ]]` helle Haupttaste.

## Übersicht: heute und neu

| Heute | Blattart | Neu zu finden |
| --- | --- | --- |
| Tagebuch (`App.tsx:627`) | Protokoll | ETB, „Drucken“ (Paket 02) |
| Betroffenenliste, PASS, Anmeldeliste (`:636`, `:644`, `:653`) | Liste | Betroffene, „Ausgeben“ (Paket 07) |
| Personenblatt (`:731`) | Beleg | Akte der Person, „Ausgeben“ |
| Tiere, Schäden (`:661`, `:669`) | Liste | Tiere, Schäden, „Mehr“ (Paket 09) |
| Registrierliste, Stab und Gerät (`:744`, `:433`) | Liste | Betreuungsstelle (Paket 08, 13) |
| Einsatzbericht, Einsatzakte (`:679`, `:687`) | Mappe | „Ausgeben“ am Einsatz, eine Seite (Paket 03) |
| Einzelauftrag (`:602`) | Beleg | Auftrag, „Drucken“ (Paket 01) |
| Schichtplan, Planung (`:611`, `:505`) | Aushang | Ablösung, Planung, „Mehr“ (Paket 06, 03) |
| Zwölf Blätter ohne eigene Druckseite | siehe Abschnitt 7 | an ihrer Sache, wie heute |

Es gibt weiter keinen Menüpunkt „Drucken“. Gedruckt wird dort, wo die Sache steht. Alte Adressen öffnen dieselbe Seite mit derselben Wahl. „Ausgeben“ (Paket 03, 07) **ist** diese Seite mit der Auswahl links, keine Station davor: ein Griff, nicht zwei.

---

## 1. Die Seite „Drucken“ (gilt für alle)

**Form:** Dokument. **Aufgabe:** Ein Stück Papier oder ein PDF bekommen, das vollständig ist und sich später zuordnen lässt. S1, S2 und Einsatzleitung, meist zur Übergabe, zur Behörde oder am Ende; der Auftrag auch mitten im Einsatz.

**Was heute bricht**
- Das Blatt sieht nicht aus wie Papier: heller Text auf dunklem Grund, links 298 Punkte Navigation (Rundgang `fuekw/055` bis `058`, `080`). Was herauskommt, sieht man erst im Druckfenster.
- Drei Tasten im Kopf, bei der Akte vier. Zwei davon drucken nicht („Zurück zu …“, „Neu laden“), der Rückweg steht zusätzlich im Pfad.
- Am Handy brechen sie auf zwei bis drei Reihen um. Inhalt beginnt bei rund 290 bis 340 von 844 Punkten (Rundgang `handy/055` bis `059`, `080`).
- Personenliste und Akte sind am Handy 690 statt 390 Punkte breit, die Seite rollt quer (`rundgang/index.tsv`, `handy/056`, `handy/058`). Das verletzt HH8.
- „Zugriff wird protokolliert.“ erscheint, wenn der Zugriff schon protokolliert ist (Rundgang `056-e-personen-druck.png`).
- Ist nichts da, steht eine gesperrte Taste ohne nächsten Schritt (Rundgang `fuekw/059`).

**Entwurf, Rechner**

```
 ‹ Schäden   Schadensliste drucken         Stand 2205, _neu laden_      [[ 9 Schäden drucken oder als PDF ]]

 Umfang                    +------------------------------------------------------------+
 (•) offene, wie gefiltert | Ortsverein Musterstadt          Schadensliste       |ÜBUNG|
 ( ) alle 14               | Starkregen Musterstadt                                     |
                           | Stand 23.12. 2205   offene, 9 von 14   gedruckt von Meyer  |
 Zeiten                    |============================================================|
 _taktisch, wie Einsatz_   | Nr.  Typ         Ausmaß    Ort                  Status      |
                           | 1    Gebäude     schwer    Mühlgasse 4          offen       |
                           | ...                                                         |
                           | Ende der Liste. 9 von 14, 5 nicht gedruckt: Status erledigt |
                           +------------------------------------------------------------+
```

- **Kein Rahmen der App links**, sondern die Wahl. Das Blatt liegt hell auf dem dunklen Grund, in Papierbreite, bei Tag und Dämmerung gleich. Bei „Nacht“ würde es blenden, dort ist es am Schirm mattgrau. Gedruckt wird immer schwarz auf weiß.
- **Haupttaste:** eine, sie nennt Ding und Menge. Der Wortlaut ist überall gleich gebaut: „199 Einträge drucken oder als PDF“, „9 Schäden drucken oder als PDF“, „Auftrag drucken oder als PDF“. „Druckansicht“ als Wort entfällt, der Einstieg heißt „Drucken“.
- **Direkt an der Sache:** Umfang, Zeiten und bei Personen die Gesundheitsangaben. Jede Wahl steht in der Adresse, wie heute, und auf dem Blatt. Am Blatt selbst wird nichts bearbeitet.
- **Rückweg** steht einmal, am Titel. „Neu laden“ steht am Stand, weil es den Stand ändert.
- **Nach dem Druckfenster** meldet die Seite nichts. Der Browser sagt nicht, ob gedruckt oder abgebrochen wurde; „Gedruckt“ wäre geraten.

**Handy**

```
 ‹ Schäden            Drucken
 9 von 14, offene             _ändern_
 +----------------------------------+
 | Blatt auf Seitenbreite,          |
 | antippen vergrößert              |
 +----------------------------------+
 [[ 9 Schäden drucken oder als PDF ]]     unten fest, 48, mit Handschuh 72
```

Das Blatt wird als Ganzes verkleinert, nicht umgebrochen. Vergrößert rollt nur das Blatt in seinem Rahmen, nie die Seite. In den Hüllen für iOS und Android geht der Druck wie heute an das Betriebssystem (`huelle/iosHuelle.test.ts:209`, `huelle/androidHuelle.test.ts:138`).

**Personenbezogene Blätter: der Druck ist der Abruf**

Betroffenenliste, PASS, Anmeldeliste, Personenblatt, Registrierliste und Einsatzakte laden nicht beim Öffnen.

```
 Umfang  _alle 12_   Gesundheitsangaben  _ohne_      +-----------------------------------+
                                                     | Kopf des Blatts, wie gedruckt      |
 [[ 12 Personen drucken oder als PDF ]]              | Nr.  Name        Sichtung  ...      |
 [ Erst ansehen ]                                    | 12 Zeilen, Namen nach dem Abruf    |
 Beides wird mit deinem Namen protokolliert.         +-----------------------------------+
```

Ein Griff lädt, schreibt den Eintrag und öffnet das Druckfenster. „Erst ansehen“ lädt und protokolliert ebenso. Danach steht dort „abgerufen 2205, protokolliert“. Abmelden und Sitzungsende räumen das Blatt und sperren den Druck, wie heute (PD9, `druck/druck.css`). Eine geöffnete oder weitergeschickte Adresse allein ruft nichts mehr ab. Eine andere Wahl (Umfang, Gesundheitsangaben) ist ein neuer Abruf und sagt das vor dem Griff.

**Zustände**

| Zustand | Seite |
| --- | --- |
| Lädt | Blatt mit Kopf, darin „120 von 199 geladen“; Taste gesperrt mit demselben Satz |
| Teil fehlt | „Nicht vollständig, kein Druck. Betroffene nicht geladen.“ mit `[ Erneut laden ]`. Ein halbes Blatt gibt es nicht (BE11) |
| Netz weg | Offenes, vollständig geladenes Blatt bleibt druckbar und trägt „Stand 2205“. Sonst: „Drucken braucht Verbindung.“ Ob das Druckfenster in jeder Hülle ohne Netz aufgeht, ist nicht geprüft |
| Kein Recht | Der Einstieg steht mit Grund da, etwa „Nur die Einsatzleitung gibt die PASS-Liste aus.“ |
| Leer | Kein gesperrter Knopf, sondern ein Satz und ein Weg: „Keine offenen Schäden. `[ Alle 14 zeigen ]`“ |
| Organisation nicht geladen | „Ohne Namen der Organisation kein Druck.“ mit `[ Erneut laden ]`, wie heute (`components/druck/DruckKnopf.tsx`) |
| Viele Einträge | Taste nennt die Zahl. Eine Seitenzahl nennt die Seite nicht: Format und Skalierung stehen erst im Druckfenster fest (`druck/druck.css:247-250`) |
| Geschwärzt | Das Wort „geschwärzt“ in der Zelle, nicht leer (PD10) |

**Zeitlinie:** keine. Ein Blatt ist ein Stand, kein laufendes Bild. Ausnahme ist das Tagebuch: Dort zeigt sie den gedruckten Zeitraum als Klammer (Paket 02).

**Entfällt:** „Zurück zu …“ und „Neu laden“ als Tasten, der Winkel am Druckknopf (seine Schreibweise der Zeiten steht links als Wahl; auf Seiten ohne eigene Druckseite bleibt sie im Druckmenü), der Name „Druckansicht“.

---

## 2. Das Blatt

**Form:** Dokument auf Papier. **Aufgabe:** In der Hand, im Ordner und nach Jahren noch sagen, was es ist, von wann und ob etwas fehlt. Wer es liest, hat die Anwendung oft nicht.

**Was heute bricht**
- Der Kopf ist eine Liste mit bis zu sieben Zeilen untereinander (`components/druck/Druckkopf.tsx`), rund 200 Punkte hoch, bevor Inhalt kommt (Rundgang `fuekw/055`, `056`).
- „Stand“ und „Gedruckt am“ zeigen meist denselben Wert. Beim Tagebuch steht der Stand direkt darunter noch einmal in der Laufzeile (`pages/EtbDruckPage.tsx:193`, `:203`).
- Nur das Tagebuch hat eine Laufzeile. Ab Seite zwei ist eine Personen- oder Schadensliste nicht mehr zuzuordnen, wenn der Browser keine Randfelder druckt. Das können nur Chrome und Edge (`druck/druck.css:25`, `:38-42`).
- Dieselbe Übung steht im Namen, im Kasten daneben und im Band der App.
- Rot, Grün und Blau der Sichtung haben untereinander einen Kontrast von 1,08 bis 1,21 zu 1 (gerechnet aus den Farben des Prototyps). Auf einem Schwarzweißdrucker ist das dasselbe Grau.

**Der Entwurf**

```
 Ortsverein Musterstadt [Logo]                      Betroffenenliste            | ÜBUNG |
 Starkregen Musterstadt, Nr. 2026-014                                    personenbezogen
 Stand 23.12.2026 2205    alle, 12 von 12    gedruckt von Meyer, ELW 1
 ========================================================================================
 Betroffenenliste  Starkregen Musterstadt  Stand 23.12. 2205  ÜBUNG      Laufzeile, je Seite
 Nr.     Name              SK    ...                                      Spaltenkopf, je Seite
 ----------------------------------------------------------------------------------------
 R-009   Muster, Erika     |2|   ...
 ----------------------------------------------------------------------------------------
 Ende der Liste. 12 von 12.                                                  Seite 1 von 2
```

| Teil | Regel |
| --- | --- |
| Zeile 1 | Organisation mit Logo, Art des Blatts, „ÜBUNG“ im Rahmen. Das Logo gehört der Organisation; die Bildmarke der Anwendung steht auf keinem Blatt |
| Zeile 2 | Einsatz, rechts der Schutz: „personenbezogen“ oder die Zweckbindung der PASS-Liste im Wortlaut (`personen/passListe.ts`) |
| Zeile 3 | Stand, Umfang in Worten mit Zahl, gedruckt von. „Gedruckt am“ erscheint nur, wenn es um mehr als fünf Minuten vom Stand abweicht. Zeiten nach der Serveruhr, wie heute |
| Laufzeile | bei jeder Tabelle, nicht nur im Tagebuch; mit Einsatz, Stand und „ÜBUNG“ als Wort |
| Schluss | „Ende der Liste. 9 von 14, 5 nicht gedruckt: Status erledigt.“ Fehlt der Satz, fehlt das letzte Blatt. Ein Blatt aus der Mitte verrät er nur über die Zahl: Jede Zeile trägt deshalb links eine fortlaufende Zeilennummer, sobald gefiltert ist |
| Übung | Wort im Rahmen, einmal im Kopf und in jeder Laufzeile. Der Einsatzname steht auf Papier wörtlich, auch wenn er selbst mit „ÜBUNG“ beginnt: Ein Beleg kürzt keine Eingabe. Es entscheidet die Einsatzart, nie der Name (UE2) |
| Farbe | keine. Schwarz auf weiß, Linien statt Flächen, denn Hintergründe druckt der Browser oft nicht (`druck/druck.css`) |
| Sichtung | Ziffer im Rahmen, daneben das Wort, wo Platz ist: `|1|`, `|2|`, `|3|`, `|4|`, „tot“, „unverletzt“, „ungesichtet“ |
| Rot und Gelb der App | werden Worte: „überfällig“, „fehlt“, „gesperrt“. Der wichtigste Zustand steht zusätzlich fett |
| Nichts eingetragen | „offen“, wenn es jemand klären muss, sonst ein Strich. Nie eine leere Zelle |
| Schrift | DINish. Text 10 Punkt, Tabelle 9, Kopf 14, Aushang ab 14. Nummern und Zeiten mit gleich breiten Ziffern statt in einer eigenen Schreibmaschinenschrift |
| Vorläufig | „VORLÄUFIG, Einsatz läuft“ im Rahmen neben der Art des Blatts, bei Bericht und Akte |

**Sechs Blattarten** statt vieler Einzellösungen:

| Blattart | Ordnung | Handfelder | Bricht um |
| --- | --- | --- | --- |
| Liste | laufende Nummer | nur Registrierliste | je Zeile, Zeile bleibt ganz |
| Protokoll | laufende Nummer, Tag als Überschrift | keine | überlanger Eintrag bricht mit Nummer und „weiter“ |
| Beleg | Lesereihenfolge | Name, Uhrzeit, Zeichen | möglichst ein Blatt |
| Aushang | Zeit | Abhaken oder Name | je Posten oder Person ein Blatt |
| Mappe | feste Kapitel | keine | Kapitel beginnt neu |
| Planblatt, quer | Bild zuerst | keine | genau ein Blatt |

**Bleibt technisch wie heute**, weil es erkauft ist: Rand 15 mm, wiederholter Tabellenkopf, Zusammenhalt kurzer Tabellen in Firefox, Schriften ohne Webkit-Fehler bei der Seitenzählung (`druck/druck.css`, `druck/AGENTS.md`). Safari und die Apple-Hüllen wiederholen Laufzeile und Spaltenkopf nicht (`druck/druck.css:247-250`). Dort tragen nur Schlusssatz und Zeilennummer; welcher Einsatz es ist, steht ab Blatt zwei nirgends (Frage 1).

**Die Lebenslinie auf Papier:** nur wo Zeit die Aussage ist, also im Einsatzbericht (Abschnitt 4). Sonst wäre sie Zierde.

---

## 3. Listen: Betroffene, PASS, Anmeldung, Tiere, Schäden, Registrierliste

**Form:** Dokument, Blattart Liste. **Aufgabe:** Einen Bestand aus der Hand geben. Betroffene und PASS gehen an die Auskunft oder die nächste Stelle, die Anmeldeliste ans Telefon mit den Kliniken, Tiere und Schäden an Amt oder Ablösung. Die Registrierliste hängt an der Tür der Betreuungsstelle.

**Was heute bricht**
- Die Betroffenenliste übernimmt Statusfilter und „Nur Lücken“, aber nicht die Suche und die übrigen Spaltenfilter. Der Ausdruck kann also mehr zeigen als der Schirm. Bei Schäden gehen Typ, Ausmaß und Freitext bewusst nicht ein (`pages/SchaedenDruckPage.tsx:19-20`), Tiere kennen nur Sicht und Spezies.
- Dieselbe Sache heißt in der Liste „ohne Sichtung“ und auf dem Personenblatt „ungesichtet“ (`personen/PersonenDruckTabelle.tsx:31`, `personen/PersonDruckBlatt.tsx`). Das verletzt FS9. Neu überall „ungesichtet“.
- Tier- und Schadensliste nennen Halter und Geschädigte (`pages/tiere/TiereDruckTabelle.tsx`, `pages/schaeden/SchaedenDruckTabelle.tsx`), werden aber nicht protokolliert.

**Eine Form, diese Abweichungen**

| Liste | Umfang wählbar | Spalten | Besonderes | Abruf protokolliert |
| --- | --- | --- | --- | --- |
| Betroffene | wie angezeigt, alle, nur Lücken | Nr., Name, Geschlecht und Alter, Sichtung, Status, Fundort, Verbleib, erfasst | Gruppen nach Verbleib möglich | ja |
| PASS | wie heute, keine Wahl | zehn Spalten in heutiger Folge | nur Einsatzleitung; Zweckbindung vor dem Abruf und auf jedem Blatt; CSV daneben | ja, eigener Eintrag |
| Anmeldung | mit Transport ohne Verbleib, alle mit Transport | Nr., PZC, Klartext, Geschlecht, Rettungsmittel, Zielklinik | je Klinik gruppiert, Feld „angenommen von, Uhrzeit“ zum Mitschreiben; nennt die PZC-Liste, wie heute | ja |
| Tiere | wie angezeigt, alle | Nr., Status, Verbleib, Spezies, Rufname, Rasse, Halter, Fundort, erfasst | Uhrzeit der Übergabe kommt dazu (Paket 09) | neu, sobald Halter mitgedruckt werden |
| Schäden | wie angezeigt, alle | Nr., Typ, Ausmaß, Gefahr, Ort, Status, Geschädigt, erfasst | „übergeben an“ bleibt | neu, sobald Geschädigte mitgedruckt werden |
| Registrierliste | die Stelle | Nr., Name, Alter, Kostform, Abhakfeld | nach Haushalt gruppiert, Haushalte bleiben zusammen; Summen je Kostform, auch 0; Unverträglichkeiten nur auf Wunsch | ja, je Person |

- **„Wie angezeigt“ heißt wirklich so:** Suche und jeder Filter gehen mit. Der Umfang steht als Satz auf dem Blatt: „offene Schäden, Suche ‚Mühlgasse‘, 3 von 14“ (SF14). Bei Personen nennt das Blatt „nach Suche“ ohne den Text. Der Suchtext kommt dort nie in die Adresse (PD2); er reist im Speicher mit, und nach dem Neuladen steht die Wahl wieder auf „alle“. Das ändert die heutige Entscheidung, die Suche wegzulassen.
- **Tiere und Schäden ohne Namen** sind neu als Wahl „Halter und Geschädigte: ohne“ und Vorgabe. Das Blatt sagt es im Umfang („ohne Halter“), sonst wirkte es vollständig (BE11). Wer Tiere zurückgibt oder Schäden ans Amt meldet, wählt „mit Namen“. Das ändert Paket 09, das den Halter lässt wie heute. Das neue Protokoll braucht den Server.
- **Haupttaste:** „12 Personen drucken oder als PDF“, bei der Registrierliste „Liste mit 31 Personen drucken oder als PDF“.
- **Registrierliste am Gerät der Betreuungsstelle:** dieselbe Seite ohne Wahlspalte. Oben die Stelle und „31 Personen, 12 Haushalte“, darunter „Unverträglichkeiten: _ohne_“, dann der Satz zum Protokoll, unten die Taste mit 72 Punkten. Sie bleibt der einzige Personendruck am Gerät.
- **Leer:** „An dieser Stelle ist niemand registriert.“ mit `[ Person aufnehmen ]`. **Viele Einträge:** 300 Personen sind mehrere Blätter; deshalb Schlusssatz und Laufzeile.
- **Entfällt:** die Anmeldeliste als eigener Knopf in einer Unteransicht; sie steht in „Ausgeben“ (Paket 07) und an „Transport“.

---

## 4. Einsatzbericht und Einsatzakte

**Form:** Dokument, Blattart Mappe. Die gemeinsame Seite „Ausgeben“ hat Paket 03 entworfen, hier steht das Papier. **Aufgabe:** Nach dem Einsatz abrechnen, nachbereiten, ablegen. S2 oder Einsatzleitung, in Ruhe, aber Monate später muss es stimmen.

**Was heute bricht**
- Der Kasten mit bis zu zwölf Häkchen steht über dem Blatt (`druck/einsatzbericht/auswahl.ts`). Am Handy bleibt vom Blatt im ersten Bild nur der Titel (Rundgang `handy/057`).
- Die Akte beginnt mit dem Kapitel „Einsatzbericht“. Es gibt kein Deckblatt und keine Übersicht, was drin ist. Ob ein Kapitel leer oder nicht genutzt war, erfährt man erst beim Blättern (`druck/einsatzakte/quellen.ts:54`).
- Die Akte ist am Rechner 15 292 Punkte lang, am Handy 29 180 (`rundgang/index.tsv`). Es gibt keinen Sprung zu einem Kapitel.
- Kommen, Stärke, Lagemeldungen und Ende stehen in getrennten Tabellen. Den Verlauf muss man sich zusammensetzen.

**Der Bericht, erste Seite**

```
 Ortsverein Musterstadt                      Einsatzbericht     | VORLÄUFIG |  | ÜBUNG |
 Starkregen Musterstadt, Nr. 2026-014
 Stand 23.12.2026 2205    Standardumfang    gedruckt von Meyer
 =======================================================================================
 1530        1545              1632              1833                  2205
 Beginn      Einsatzleitung    erste Einheit     Evakuierung           Stand
 |-----------|-----------------|-----------------|-------------------- - - - - -
 Stärke                        1/2/9//12         2/6/31//39

 In Zahlen   12 Betroffene, davon 4 ohne Verbleib     14 Schäden, 9 offen     3 Unterkünfte
 Führung     Einsatzleitung Meyer ab 1545 ...
```

- **Ein Blatt für Eilige:** Verlauf als Linie, Zahlen als Satz, Führung. Danach die Blöcke in heutiger Folge: Stammdaten, Zeiten, Führung, Kräfte, Kräfteverlauf, Lage, Bilanz, Hilfeleistungen, Auszug aus dem Tagebuch, drei Anlagen. Kein Block entfällt, die Reihenfolge in der Adresse bleibt.
- Die Linie trägt Uhrzeit und Wort an jeder Marke. Ohne Linie bliebe derselbe Inhalt lesbar. Sie nimmt nur gesetzte Zeiten (Beginn, Ende, Einsatzleitung seit, Kräfteverlauf, Meldungen der Bezirke). Fehlt eine, fehlt die Marke.
- **Voreinstellungen statt Häkchen zuerst:** Kurzbericht, Einsatzbericht, Einsatzakte. Die Teile stehen links. „Personal je Kopf“ enthält Namen und trägt dort „mit Namen“.
- „In Zahlen“ nennt offene Punkte. Offenes gehört auf die erste Seite, sonst liest die Behörde den Bericht als Abschluss.

**Die Akte** beginnt neu mit einem Deckblatt:

```
 Einsatzakte                                                    | VORLÄUFIG |
 1  Einsatzbericht                Standardumfang
 2  Einsatztagebuch               199 Einträge, Nr. 1 bis 199
 3  Betroffene                    12 Personen                    personenbezogen
 4  Aufträge                      7
 5  Einsatzbefehle                1 freigegeben
 6  Lageberichte                  2 freigegeben, 1 Entwurf nicht enthalten
 7  Amtliche Wetterwarnungen      nicht genutzt
 Vollständig nach Rechten von: Meyer, Einsatzleitung            Unterschrift ____________
```

- Seitenzahlen stehen nicht im Deckblatt. Ob der Browser sie dort verlässlich einsetzen kann, ist nicht geprüft.
- Am Schirm stehen die Kapitel links als Sprungliste. Am Handy sind sie zugeklappt; gedruckt wird immer alles.
- **Alles oder nichts** bleibt: Sperrt ein Modul, nennt die Seite es und bietet keinen Druck. **Haupttaste:** „Einsatzakte drucken oder als PDF“. Daneben bleibt „Anhänge und Tabellen (ZIP)“, sie druckt nicht und ist deshalb nicht hell.
- **Zustände:** lädt mit Kapitel und Zahl („Tagebuch, 120 von 199“). Einsatz läuft: „VORLÄUFIG“. Netz weg und kein Recht wie Abschnitt 1. Frist abgelaufen: Kapitel 3 trägt „geschwärzt am …“ im Deckblatt.
- **Zeitlinie am Schirm:** zugeklappt; auf dem Blatt die Linie des Berichts.

---

## 5. Einzelauftrag und Personenblatt

**Form:** Dokument, Blattart Beleg. **Aufgabe:** Einem Menschen ein Blatt mitgeben: dem Melder den Auftrag, wenn Funk und Netz nicht reichen; dem Rettungsdienst oder der Klinik die Angaben zu einer Person.

**Was heute bricht**
- Das Auftragsblatt ist die ausgedruckte Bildschirmansicht. Es zeigt Phase und Vollzug (`auftraege/AuftragDruckBlatt.tsx:39-48`), aber kein Feld für die Hand. Die Seite ist fast leer (Rundgang `fuekw/080`).
- Das Personenblatt gibt es ohne Bild in diesem Durchgang. Im Code beginnt es mit den Personalien, die Sichtung folgt (`personen/PersonDruckBlatt.tsx`).

**Auftrag**

```
 Ortsverein Musterstadt                         Auftrag Nr. 14          | ÜBUNG |
 Starkregen Musterstadt          Stand 23.12. 2205          gedruckt von Meyer
 ================================================================================
 An            Sanitätsgruppe 2                         bis 2230, Priorität hoch
 Auftrag       Verletztensammelstelle an der Turnhalle einrichten.
 Lage          ...            Ort  Turnhalle, Schulstraße 3
 Von           Einsatzleitung, 23.12. 2158
 --------------------------------------------------------------------------------
 Empfangen     Name ________________   Uhrzeit ________   Zeichen ________
 Vollzogen     Uhrzeit ________        Vermerk _________________________________
 --------------------------------------------------------------------------------
 Bisher        2201 quittiert durch Sanitätsgruppe 2
```

- Empfänger, Auftrag und Frist stehen oben, in 14 Punkt. Der Verlauf steht klein am Ende. Leere Linien nur, solange der Schritt noch offen ist; ist er in der Anwendung quittiert, steht dort Name und Zeit.
- Das Papier quittiert nichts. Wer es zurückbekommt, trägt es am Auftrag nach, mit der Uhrzeit vom Blatt.
- Zurückgezogene oder aufgehobene Aufträge tragen „AUFGEHOBEN“ im Rahmen neben der Nummer.
- Mehrere Empfänger: Wahl „ein Blatt für alle“ oder „je Empfänger ein Blatt“ (neu).

**Personenblatt**
- Reihenfolge neu: Nummer und Sichtung groß, Zustand oder Verdacht, PZC, Transport und Ziel, Kontamination, dann Maßnahmen und Körperschema, zuletzt Personalien und Verbleib. Wer übernimmt, braucht zuerst den Zustand. Kein Feld entfällt, auch die Patientenanhängenummer bleibt.
- Das Körperschema bleibt schwarzweiß, mit Nummern an den Stellen.
- Unten neu „Übergeben an ____ Uhrzeit ____“. Die Übergabe in der Akte bleibt die gültige, und das Blatt ersetzt weiter keine Patientenanhängekarte (Kopfkommentar `personen/PersonDruckBlatt.tsx`).
- Wahl links: „mit Personalien“ (Vorgabe) oder „nur Nummer“. Der Abruf wird in beiden Fällen protokolliert.
- **Haupttaste:** „Auftrag drucken oder als PDF“, „Blatt R-009 drucken oder als PDF“, nie mit Namen (PD2). **Storniert:** „STORNIERT“ im Rahmen. **Zeitlinie:** keine. **Nicht gefunden:** wie heute ein Satz und der Rückweg.

---

## 6. Schichtplan und Planung

**Form:** Dokument, Blattart Aushang. **Aufgabe:** Am Posten hängt, wer wann kommt; jeder Helfer bekommt seinen Zettel. S1 vor der Schicht, Dienstplanung Tage vorher.

**Was heute bricht**
- Leerer Plan: gesperrte Taste, gesperrte Auswahl, ein Satz, kein Weg (Rundgang `fuekw/059`).
- Der gefüllte Plan ist nicht abgebildet; Bild fehlt.
- Jedes Blatt wiederholt den vollen Kopf (`abloesung/schichtplan/ausgabe/SchichtplanDruckInhalt.tsx`). Ein Aushang wird aus zwei Metern gelesen, da zählen Posten und Uhrzeit.
- Die Planung druckt aus dem Rahmen der Verwaltung, der Einsatz aus dem des Einsatzes. Dieselbe Aufgabe sieht zweimal verschieden aus.

```
 ‹ Ablösung   Schichtplan drucken        Stand 2205, _neu laden_        [[ 6 Aushänge drucken oder als PDF ]]
 (•) Je Posten, Aushang  6     +---------------------------------------------+
 ( ) Je Person, Zettel  24     |  UHS Turnhalle, Anmeldung                   |   Posten 28 Punkt
 Blätter  _alle_               |  Donnerstag 24.12.                          |
 Tage     _24.12. bis 25.12._  |  0600 bis 1400   Weber, Yilmaz              |
                               |  1400 bis 2200   Kraft, 1 OFFEN             |   offen im Rahmen
                               |  2200 bis 0600   2 OFFEN                    |
                               |  Einsatz, Stand, gedruckt von               |   Kopf klein unten
                               +---------------------------------------------+
```

- **Aushang:** Posten zuerst und groß, Kopfangaben klein an den Fuß. „OFFEN“ steht im Rahmen, mit leerer Linie zum Eintragen. Soll und Qualifikation bleiben. Telefonnummern stehen nie am Aushang.
- **Zettel je Person:** Name, eigenes Telefon und Organisation, Umfang in Stunden, je Schicht Zeit, Ort und „Mit“, wie heute (`SchichtplanBlaetter.tsx:174-205`). Neu eine Zeile „Rückfragen an“, wenn eine Stelle eingetragen ist. Vier Zettel auf ein Blatt sind neu und Wahl; Vorgabe bleibt einer.
- **Ohne Recht auf Personal** gibt es nur den Aushang, wie heute. „Je Person“ steht mit Grund da.
- **Leer:** „Noch keine Schichten geplant.“ `[ Schicht planen ]`. Kein leerer Vordruck.
- **Nur Lücken:** Die Taste zählt trotzdem alle Blätter. Ein Aushang ohne Lücken muss auch hängen.
- Planung und Einsatz benutzen dieselbe Seite. „Excel ausgeben“ bleibt daneben (Paket 06). **Zeitlinie:** keine.

---

## 7. Blätter ohne eigene Druckseite

Zwölf Ansichten drucken sich selbst. Das bleibt: Der Umfang ist, was man sieht. Sie bekommen denselben Kopf, dieselbe Laufzeile, denselben Schlusssatz und denselben Wortlaut der Taste. Wo sie steht, sagt das Paket der Ansicht (sichtbar bei Befehl und Führungsorganisation, sonst unter „Mehr“).

| Blatt | Blattart | Was sich am Papier ändert |
| --- | --- | --- |
| Kräfteübersicht mit Meldeblatt | Liste, quer | Status als Zahl und Wort. Summenzeile zuerst |
| Personal | Liste | Schlusssatz nennt Entlassene, die fehlen |
| Gefahrenbewertung | Beleg | erst „Was droht“, dann Matrix, „nicht beurteilt“ ausgeschrieben (Paket 09) |
| Kommunikationsplan | Planblatt | wie heute quer; Kennbuchstaben tragen die Kanäle, nicht die Farbe |
| Führungsorganisation | Planblatt | hängender Baum; zu breit: je Abschnitt ein Blatt statt Verkleinerung unter 9 Punkt |
| Einsatzbefehl | Beleg | Empfänger mit Zeile „Name, Uhrzeit, Zeichen“, je Bild ein Blatt (Paket 01) |
| Lagebericht, Pressemitteilung | Beleg | Pressemitteilung trägt kein „gedruckt von“, sie geht nach außen; „ÜBUNG“ bleibt |
| Funkplan, Fernmeldeskizze | Planblatt | wie heute A3 oder A4 quer, Funkplan als Anlage |
| Lageplan (Paket 10, „Karte ausgeben“) | Planblatt | siehe unten |
| Hilfe, Einweisungsmappe | Mappe | ohne Organisation, wie heute |
| Helfer anmelden, Helfergeräte anmelden | Aushang | siehe unten |
| Nachrichtenvordruck (neu, Paket 12) | Beleg, A5 | Handfelder wie Auftrag |

**Lageplan.** Die Karte bekommt heute höchstens 95 von 177 mm Höhe, egal wie wenig sonst dasteht (`pages/lagekarte/lageplan.ts:19`, `:25`). Im Handbuchbild füllt sie rund 18 Prozent des Blatts, die Beschriftung ist kaum lesbar (Handbuch `drucken-export/lageplan-druckblatt.png`). Neu: Die Karte nimmt links die ganze Höhe, rechts steht ein schmales Schriftfeld wie auf einer technischen Zeichnung.

```
 +--------------------------------------------------+------------------+
 |                                                  | Lageplan |ÜBUNG| |
 |                                                  | Starkregen Mu…   |
 |                   Karte                          | Stand 2205       |
 |              rund 200 x 177 mm                   | 1 : 5 000        |
 |                                                  | |____| 200 m   N |
 |                                                  | Legende ...      |
 +--------------------------------------------------+------------------+
```

Passt die Legende nicht, geht sie auf ein zweites Blatt. Sie verkleinert nie die Karte. Quellenangabe der Karte und Hinweis auf veraltete Ebenen bleiben. Maße sind gerechnet, nicht gedruckt.

**Blätter mit Code.** Heute druckt der Dialog „Helfer anmelden“ seinen Inhalt; der Code ist nur in diesem Moment bekannt (`pages/einstellungen/EinsatzHelfer.tsx:704-712`). Neu als Aushang: was zu tun ist in einem Satz, Code mindestens 60 mm, darunter die Adresse zum Abtippen und „Gültig bis“. Code immer schwarz auf weiß, ohne Zeichen in der Mitte. Der Satz am Schirm bleibt: Ohne Druck ist der Code nach „Fertig“ weg. Haupttaste dort ist deshalb „Aushang drucken“, nicht „Fertig“. „Dateien senden“ (Paket 11) und die Kopplung eines Geräts nutzen dasselbe Blatt, falls sie gedruckt werden.

**Bewusst ohne Druck** bleiben Einheiten, Fahrzeuge, Meldungsliste und Liste der Lageberichte. Fax und Mail gehen weiter über ein PDF vom Server (ADR-0110). Dieses PDF braucht denselben Kopf und die neue Schrift, sonst sehen Fax und Ausdruck desselben Befehls verschieden aus.

---

## 8. Bildmarke und App-Symbole

**Form:** keine Seite, Zeichen. **Aufgabe:** Unter dreißig Symbolen auf dem Tablet das richtige finden, mit einem Blick und ohne Lesen.

**Was heute da ist:** eine Pulslinie mit rotem Quadrat am Ende. Sie heißt im Code schon „Lebenslinie“ (`marke/bildmarkeGeometrie.ts`). Der neue Entwurf nimmt also die Marke ernst, statt eine neue zu erfinden: Aus dem Zeichen ist die Zeitlinie geworden, das Quadrat ist „jetzt“.

**Was bricht**
- Das Rot #a8071a hat auf dem heutigen Grund nur 2,49 zu 1, auf dem neuen Nachtblau #0b1628 sogar 2,34 (gerechnet). Es verschwindet.
- Im Reiter des Browsers mit 16 Punkten ist die Linie noch 1,7 Punkte dick, das Quadrat 2,3 (gerechnet aus `scripts/marke/symbol.svg`). Die gerenderte Probe zeigt einen Strich mit Zacke.
- Hub und Helfer-App haben dasselbe Symbol. Auf Android sind die Dateien gleich (gleiche Prüfsumme `ic_launcher_vordergrund.png` in `android/app` und `android/helfer`), auf iOS nennen beide Ziele „AppIcon“, und es gibt nur einen Satz (`ios/project.yml:92`, `:247`). Wer beide installiert hat, rät.
- Drei Schreibweisen: „lifeline-hub“ im Titel und auf der Website (`frontend/index.html:13`), „lifeline“ unter dem Symbol, „Lifeline Hub“ in Texten. Die Web-App beschreibt sich als „Elektronisches Einsatztagebuch“ (`marke/pwaManifest.json`), das war einmal.

**Neu**

| Ort | Zeichen | Grund |
| --- | --- | --- |
| App-Symbol Hub | Linie #f1f5fb auf Nachtblau #0b1628 (16,6 zu 1), Quadrat in hellerem Rot #e5392b (4,3 zu 1) | dunkel wie die Dämmerung |
| App-Symbol Helfer | dieselbe Form umgekehrt: Linie Nachtblau auf Weiß, Quadrat #a8071a (7,8 zu 1) | hell |
| 32 Punkte und kleiner | grobe Fassung: kurze Flanken, Linie um die Hälfte dicker, füllt fast die Breite | wie die App |
| Anmeldung, Kopf außerhalb des Einsatzes, Website | einfarbig, Quadrat gefüllt | erbt |
| Kopf im Einsatz | keine Marke. Dort steht der Einsatzname (Paket 15) | |
| Papier, Lagemonitor | keine Marke; Papier trägt das Logo der Organisation | |

- **Rot hat genau eine Ausnahme:** das App-Symbol. Es steht außerhalb der Anwendung, wo es keine Lage gibt. In der Anwendung bleibt Rot „handeln“.
- **Hell und dunkel unterscheiden Hub und Helfer auch ohne Farbe** und auch in den einfarbigen Symbolen der Betriebssysteme, sofern dort die Form reicht. Zusätzlich braucht der Helfer deshalb den Namen „Helfer“ darunter. Ein eigenes Vorzeichen in der Form ist nicht entworfen.
- **Ein Name:** „Lifeline Hub“ und „Lifeline Helfer“, unter dem Symbol „Lifeline“ und „Helfer“. Titel des Reiters: „Ansicht, Lifeline Hub“, nie der Name einer Person. Paketnamen, Adressen und Kennungen ändern sich nicht. Beschreibung: „Führungsunterstützung für Einsatzlagen“.
- **Übung** färbt das Symbol nicht. Ob Testfassungen eigene Symbole haben, ist nicht geprüft.
- **Umstellung in einem Zug:** drei Quellen (`symbol.svg`, `symbol-maskable.svg`, `symbol-macos.svg`), neu dazu die grobe Fassung und die des Helfers. Daraus erzeugt `scripts/marke/erzeuge-symbole.sh` Web, Desktop, iOS und Android. Der Wächter `marke/marke.guard.test.ts` prüft Grund und Rot und zieht mit, ebenso die Farbe der Browserleiste (`frontend/index.html:7`) und der Startschirm von iOS (`ios/AppTests/InfoPlistTests.swift:61`).
- **Alte installierte Symbole** wechselt erst das nächste Update. In der Einführung steht deshalb ein Satz mit Bild beider Symbole.

---

## 9. Marketing-Seite

**Form:** Dokument; `/helfer-app/` ist Zugang. **Aufgabe:** In zwei Minuten verstehen, was die Anwendung im Einsatz leistet und ob sie zur eigenen Einheit passt. Das wollen Führungskräfte einer Bereitschaft und die Person, die sie betreiben soll. Bilder der Website lagen nicht vor, sie wurde nicht gestartet. Alles Folgende ist aus dem Quelltext.

**Was heute bricht**
- Die Seite zeigt die alte Richtung und verspricht sie: „Drei Dichten“, „Zahlen, Zeiten und Funkrufnamen stehen immer in Mono“ (`website/src/pages/index.astro:30`), eine Probe mit Umschalter 30, 48, 72 (`:217-258`).
- Sie zeigt nirgends die Anwendung, sondern einen Nachbau von Hand mit erfundenen Zahlen (`:89-101`). Er muss bei jeder Änderung nachgezogen werden.
- Vier gleiche Kästen mit „Module, Kapitel, Dichten, Namen 0“ (`:118-121`) und acht gleiche Kästen mit Kennungen wie „ETB · STÄRKE · SICHTUNG“ (`:14-61`). Dazu Etiketten in Großbuchstaben über jeder Überschrift und ein Rasterhintergrund (`:75`, `:311-313`). Alles in der neuen Richtung verboten.
- Im Kopf läuft eine Uhr mit Sekunden ohne Nutzen (`website/src/layouts/Grundriss.astro`).

**Neuer Entwurf, Startseite**

```
 [Marke] Lifeline Hub      Im Einsatz   Module   Betrieb   Handbuch   [Suchen]   Tag / Dämmerung

 Die Lage im Blick. Auch wenn das Netz fehlt.
 Tagebuch, Karte, Kräfte, Betroffene und Aufträge in einer Anwendung.
 Beta, für eingewiesene Tester.
 [[ Einen Einsatz ansehen ]]     Handbuch lesen     Quelltext
 +--------------------------------------------------------------------------+
 |  echtes Bild: Überblick, Dämmerung, „ÜBUNG“ im Bild                       |
 +--------------------------------------------------------------------------+

 1530     1545      1632        1714         1833         1945        2130
 Alarm    Führung   Kräfte      Betroffene   Netz weg     Ablösung    Akte
 ----|--------|---------|------------|------------|-----------|----------|
 Alarm, 1530
 Einsatz anlegen, erste Einheit alarmieren.             [ Bild der Ansicht ]
 Netz weg, 1833
 Tagebuch, Kräfte und Aufträge bleiben lesbar.          [ Bild mit „Stand 1833“ ]
 Neue Einträge werden vorgemerkt und nachgereicht.
```

- **Ein Einsatz als roter Faden:** sieben Stationen auf der Zeitlinie, je zwei Sätze und ein Bild aus dem Bildlauf der Anwenderdoku. Handschuh, Nacht und Datenschutz kommen dort vor, wo sie zählen, statt in Kästen: Nacht bei der Ablösung, Handschuh bei der Unfallhilfsstelle, Schwärzung bei der Akte.
- Der Leitsatz der heutigen Seite bleibt, er stimmt.
- **Haupttaste:** „Einen Einsatz ansehen“, sie springt zur ersten Station. Es gibt keine Vorführung zum Anklicken und die Seite behauptet auch keine.
- **Danach** drei ruhige Abschnitte aus Text und Linien: Module nach fünf Bereichen als Liste mit Sprung ins Handbuch; Betrieb (Container oder Rechner vor Ort, Anmeldung, Rechte, Aufbewahrung); Stand (Beta, Lizenz, Mitwirken).
- **Handy:** die Linie steht senkrecht links, Bilder in Seitenbreite, Fassung vom Handy statt verkleinertem Rechnerbild. Navigation als vier Wörter unter dem Kopf, nichts versteckt.
- **Zustände:** Die Seite ist fertig gebaut, sie lädt nichts nach. Ohne Skript geht alles außer Suche und Lichtwahl. Zwei Lichter statt drei: Tag und Dämmerung; „Nacht“ gibt es nur in der Anwendung. Ohne eigene Wahl gilt die des Systems (heute immer Nacht).
- **Neu:** ein Vorschaubild für geteilte Links; heute gibt es keine Angaben dafür.

| Seite | Form | Änderung |
| --- | --- | --- |
| `/helfer-app/` | Zugang | Am Handy zuerst die eine Taste für dieses Gerät, das andere System darunter als Link. Am Rechner der Code, 60 mm, schwarz auf weiß. Kanäle und Kontakt bleiben. Adresse bleibt, die Läden verweisen darauf |
| `/datenschutz/helfer-app/` | Dokument | nur Schrift und Farben; Wortlaut und Adresse bleiben |
| Handbuch, Übersicht | Bestand | Suche zuerst, dann Bereiche als Listen statt Karten, wie die Hilfe in der Anwendung (Paket 15) |
| Handbuch, Kapitel | Dokument | Lesebreite, Gliederung links, Bild folgt dem Licht der Seite. Vor und Zurück bleiben |
| Architektur, Entscheidungen | Dokument | gleiche Lesefassung, eigene Suche bleibt |
| 404 | Dokument | ein Satz, Suche, Startseite |

**Entfällt:** Nachbau der Überblicksseite, Kennzahlkästen, Kästen der Leitsätze (Inhalt in Stationen und Betrieb), Dichte-Umschalter (Handschuhbild), laufende Uhr, Rasterhintergrund, Etiketten in Großbuchstaben, Schriften Archivo und JetBrains Mono samt Lizenzhinweis, dafür der von DINish.

**Bleibt:** keine fremden Dienste, keine Schriften von außen, nichts versprechen, was die Anwendung nicht kann. Der Wächter über die Modulliste bleibt.

---

## 10. Bilder der Anwenderdoku

**Form:** Bestand an Bildern, im Kapitel Dokument. **Aufgabe:** Wer das Kapitel liest, soll seine Ansicht wiedererkennen. Neue Leute vor der Übung, Erfahrene unter Zeitnot.

**Bestand, gezählt:** 664 Bilder in 71 Ordnern, je Motiv eine helle und eine dunkle Fassung. Von 332 Motiven sind 244 Ausschnitte, 47 ganze Seiten, 22 vom Handy, 15 vom Tablet, 4 vom Lagemonitor. 24 Bilder sind gezeichnete Skizzen. Alle übrigen macht ein Lauf (`pnpm doku:bilder`), keines entsteht von Hand.

**Was bricht:** Mit dem neuen Entwurf ist kein einziges dieser Bilder mehr richtig. Die zwölf Skizzenquellen tragen den alten Stil: Etiketten in Großbuchstaben, Schreibmaschinenschrift, Blau (`docs/anwender/skizzen/`).

| Frage | Entscheidung |
| --- | --- |
| Welche Lichter | Tag und Dämmerung. Die Fassung `.dunkel.png` zeigt künftig Dämmerung, der Dateiname bleibt. Nacht nur einmal, im Kapitel zur Bedienung |
| Welche Größe | die Handhabung, in der das Kapitel gebraucht wird: Geräte am Tablet mit Handschuh, Helfer und Einheit am Handy, Stab am Rechner |
| Ausschnitt oder Seite | je Kapitel ein Bild der ganzen Ansicht zum Wiederfinden, sonst Ausschnitte an der Handlung |
| Markierung im Bild | keine Pfeile und Kreise; der Text nennt das Wort auf der Taste |
| Daten | nur Übung, erkennbar an „ÜBUNG“ im Kopf, wenn der Kopf im Bild ist; erfundene Namen |
| Druck | neu je Blattart ein Bild des Papiers, nicht der Seite in der App |
| Skizzen | neu gezeichnet: DINish, Nachtblau und Weiß, Rot nur für Gefahr. Eine Farbtafel für alle zwölf |

- **Reihenfolge:** Ein Kapitel wandert mit seiner Ansicht, wie die Regel zur Mitänderung es verlangt. Ein Lauf über alles am Anfang wäre nach der nächsten Ansicht wieder falsch. In der Übergangszeit sind alte und neue Bilder gemischt; die Neuigkeiten sagen, welche Bereiche umgestellt sind.
- **Wortlaute im Text:** „Drucken / als PDF“ und „Druckansicht“ entfallen, betroffen ist zuerst `docs/anwender/kapitel/drucken-export.md`.
- **Umfang:** Weniger Bilder sind besser. Ausschnitte, die nur eine Taste zeigen, entfallen, wenn das Wort reicht. Wie viele das sind, ist nicht gezählt.
- **Website und Handbuch teilen den Bildlauf.** Die sieben Stationen aus Abschnitt 9 sind benannte Motive und werden so nie alt.
- **Bilder der Helfer-App** kommen aus eigenen Läufen (`scripts/helfer/doku-bilder.sh`) und ändern sich erst mit der Helfer-App. Ihr Symbol wechselt vorher.

---

## Ausdrücklich gestrichen oder verlegt

| Heute | Neu |
| --- | --- |
| „Zurück zu …“, „Neu laden“ als Tasten | Rückweg am Titel, „neu laden“ am Stand |
| Winkel am Druckknopf | Wahl „Zeiten“ links; ohne eigene Druckseite im Druckmenü |
| Laden personenbezogener Listen beim Öffnen | erst mit Druck oder „Erst ansehen“ |
| „Gedruckt am“ immer | nur bei Abweichung vom Stand |
| Häkchenkasten über dem Bericht | Teile links, am Handy hinter „ändern“ |
| Verlauf oben auf dem Auftragsblatt | unten, „Bisher“ |
| Halter und Geschädigte immer im Druck | Wahl, Vorgabe ohne Namen |
| Rot in der Marke innerhalb der Anwendung | nur im App-Symbol |
| Website: Nachbau, Kästen, Dichteprobe, Uhr, Raster | sieben Stationen mit echten Bildern |

Keine Ausgabe entfällt. CSV, ZIP, Excel, KMZ, GeoJSON und GPX bleiben an ihrer Stelle.

## Wo die Vorgaben nicht tragen

1. **Seitenumbruch in der Vorschau** (Skizze in Paket 02) geht nicht ehrlich: Format und Skalierung wählt man erst im Druckfenster. Die Vorschau zeigt deshalb ein durchlaufendes Blatt.
2. **„ÜBUNG“ auf jeder Fläche (UE1)** ist auf Papier nur in Chrome und Edge sicher. Firefox bekommt es bei Tabellen über die Laufzeile, Safari und die Apple-Hüllen nur auf Seite eins. Voll lösbar nur mit einem PDF vom Server.
3. **Zeitlinie auf jeder Seite** passt nicht zum Dokument. Ein Blatt ist ein fester Stand; eine laufende Linie daneben widerspricht ihm.
4. **Unterkante und helle Taste** gelten auf Papier nicht. Dort heißt eine Linie „hier schreiben“. Deshalb druckt keine Kante aus der Bedienung mit.
5. **„Farbe gehört der Lage“** verlöre im Symbol die Erkennbarkeit. Rot bleibt dort als einzige benannte Ausnahme.

## Offen für den Inhaber

1. Darf der Server Druckstücke als PDF bauen, nicht nur für Fax und Mail (ändert ADR-0110)? Empfehlung: ja, zuerst für Tagebuch, Akte und Personenlisten. Nur so stehen Seitenzahl, Laufzeile und „ÜBUNG“ in jedem Browser auf jeder Seite. Preis: ein zweiter Druckweg, der gepflegt werden muss.
2. Dürfen Hub und Helfer-App verschiedene Symbole bekommen? Empfehlung: ja, dunkel und hell. Preis: neue Fassungen in beiden Läden und ein Hinweis an alle, die sie schon haben.

## Nicht geprüft

- Ob das Druckfenster in jedem Browser und jeder Hülle aufgeht, wenn nach dem Griff erst geladen wird. Heute wartet es höchstens auf Organisation und Logo (`components/druck/useDrucken.ts`). Geht es nicht, sind es zwei Griffe: laden, dann drucken.
- Kein Blatt wurde ausgedruckt, auch nicht in Firefox, Safari oder aus den Hüllen für iOS, Android und Desktop. Alle Schriftgrade und Millimeter sind Entwurf.
- **Bilder fehlen** für PASS, Anmeldeliste, Tiere, Schäden, Personenblatt, Registrierliste (Stab und Gerät), Planungsdruck, gefüllten Schichtplan, die Website und die Blätter aus Abschnitt 7 außer dem Lageplan. Dort nur Code gelesen. Die Rundgangbilder von Bericht, Akte und Tagebuch zeigen nur den oberen Teil.
- DINish auf Papier und im Server-PDF: Unterscheidung von 0 und O, gleich breite Ziffern, Zeichen für erweiterte Namen. Der Teilschnitt des Prototyps deckt das erweiterte Latein nicht ab.
- Ob Rasterflächen, Körperschema und Kartenzeichen auf einem Schwarzweißdrucker und per Fax lesbar bleiben.
- Ob Suche und alle Filter einer Liste ohne Adresse an die Druckseite kommen, auch in einem neuen Reiter.
- Aussehen der neuen Symbole im einfarbigen Modus von iOS und Android sowie als Benachrichtigungszeichen; Bilder in den App-Läden.

## Gegenprüfung

- Geprüft: Druckkopf, Druckregeln, ETB-, Personen-, Schaden-, Tier-, Auftrags-, Schichtplan- und Aktendruck, Lageplan, Website-Quelltext, Symbole und Bilderzahl am Code; Kontraste nachgerechnet; Bilder fuekw 056, 059, 080, handy 056, 057, Handbuch Lageplan. Diese Belege stimmen.
- Falsch war: „alle Drucke über eine Seite“ (zwölf drucken sich selbst), das Blatt „in allen Lichtern gleich“ und zugleich nachts grau, Suchtext im Beispiel einer Personenliste.
- Falsch war auch: Marken im Bericht, für die es keine Zeit gibt („Führung steht“), und der Schlusssatz als Beweis für jedes fehlende Blatt.
- Verschärft: Der Einsatzname wird auf Papier nie gekürzt; weggelassene Halter nennt das Blatt; Abmelden räumt das Blatt.
- Gegen andere Pakete: 07 lädt Druckseiten beim Öffnen, hier erst der Griff. 02 und 03 nennen die Taste ohne Menge. 09 lässt den Halter im Druck.
- Offen: Safari und Apple-Hüllen tragen ab Blatt zwei weder Einsatz noch „ÜBUNG“. Das löst nur ein PDF vom Server.
