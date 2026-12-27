# 05 Mittel: Fahrzeuge, FMS-Tableau, Material, Nachforderungen, Bereitstellungsräume

## Kern

1. Fahrzeugliste und FMS-Tableau sind eine Seite: Der Status steht als Ziffer in jeder Zeile und wird dort gesetzt.
2. Eine Nachforderung ist eine Zeile auf der Zeit, geordnet nach Dringlichkeit, mit genau einer nächsten Taste.
3. Bereitstellungsräume stehen nebeneinander. Man sieht zuerst, wer da ist und wie lange er wartet, nicht die Raumdaten.
4. Material steht unter seinem Ort. Ausgeben ist ein Zähler in der Akte, kein Dialog.
5. Einzelheiten stehen rechts in der Akte neben der Liste. Nichts klappt mehr zwischen den Zeilen auf.
6. Rot bleibt dem, was sofort eine Handlung braucht. „Unterbesetzt“ ist gelb, „verbraucht“ ohne Farbe.

Grundlage: Bilder eines Rundgangs durch die laufende App (118 Seiten, je Führungswagen und Handy; nicht im Repo), `docs/anwender/bilder/`, `bilder/heute-fms.png`, dazu
der Code. Pfade ohne Präfix liegen unter `frontend/src/`. Im Handschuh und auf dem Tablet gibt es kein Bild dieser
Ansichten; vom FMS-Tableau am Handy auch nicht. Namen und Zahlen in den Skizzen sind Beispiele.
Lesart der Skizzen: `[[Taste]]` ist die eine Haupttaste, `[Taste]` jede andere, `_Wert_` lässt sich am Ort ändern.

## Was für alle vier Seiten gilt

**Platz im Bereich.** Alle Seiten liegen im Bereich Kräfte und stehen in der zweiten Ebene der Navigation, im Prototyp als Reiter der Ortszeile, in der Reihenfolge aus `15-rahmen.md`:
Kräfte, Fahrzeuge, Material, Verpflegung, Bereitstellungsräume, Nachforderungen, Ablösung. Passen nicht alle, steht nur
der Titel mit ▾ und öffnet das Modulblatt; am Handy immer. Nichts rollt quer (HH8). Die Skizzen kürzen die Zeile mit „…“.
Gesperrte Module bleiben stehen und nennen den Grund. Der Zähler offener Nachforderungen steht am Reiter.

**Aufbau.** Fragenleiste (Zahl plus Wort, ein Druck filtert), Liste, Akte rechts. Ein Suchfeld nimmt auch die Filter
auf: „ktw nord“ findet Typ und Abschnitt, gesetzte Filter stehen als löschbares Wort im Feld. Aus der Leiste
„Filter“ erreichbar bleiben alle heutigen Filterfelder. Sicht, Filter und offene Akte stehen in der Adresse;
über die Navigation öffnet die Seite ungefiltert.

**Akte.** Derselbe Baustein wie in Paket 04 und 16 (Richtwert 420 px); er rechnet das Maß einmal. Die Liste bleibt bedienbar und
behält ihre Stelle. Reicht der Platz nicht, und am Handy immer, ist sie eine eigene Seite mit „zurück“. Letzter Abschnitt ist immer „Beenden“: dort stehen Entlassen
(sofort, mit Rückgängig) sowie Stornieren und Auflösen (mit Folge und Rückfrage). Das ⋮-Menü entfällt auf allen vier Seiten.

**Zustände, soweit unten nichts anderes steht**

| Zustand | Verhalten |
| --- | --- |
| lädt | Reiter, Fragenleiste und Kopf stehen, Zahlen als „—“, Zeilen als ruhige Platzhalter ohne Bewegung |
| leer | Ein Satz und die Wege hinein, mit Zahl aus dem Stamm |
| Filter ohne Treffer | „Kein Fahrzeug passt zu ‚ktw nord‘“ und [Filter lösen], nie „keine Fahrzeuge“ |
| Netz weg | Stand mit Uhrzeit im Kopf. Fahrzeuge, Material und Räume sind lesbar (`api/queryKeys.ts:1843 ff.`), Ändern ist gesperrt, der Grund steht vor dem Druck an der Taste |
| kein Recht | Werte ohne Unterkante, keine Tasten, ein Satz oben „Du liest mit.“ Ist nur ein Teil gesperrt (etwa Personal), nennt genau dieser Teil seinen Grund |
| Jemand war schneller | Ein fester Wert geht mit dem Wert, den man sah: „Inzwischen 7, S2, 1916. Trotzdem 4?“ Heute fragt der FMS-Status nicht nach (Kapitel `fahrzeuge`); braucht den Server. Ausgaben zählen Mengen, nie einen neuen Stand: Reicht der Rest nicht, wird nichts gebucht und er steht da („Nur noch 3 von 50 übrig“) |
| Neues von anderen | Unter Zeiger oder Fokus springt nichts. Oben wartet „2 neue Fahrzeuge zeigen“ |
| viele Einträge | Gruppenköpfe kleben oben und tragen die Summe; ab 100 Zeilen wird nur das Sichtbare gezeichnet |

**Quittung.** Umkehrbares wirkt sofort. Die Zeile sagt „4 seit 1916, Rückgängig“, zehn Minuten lang für dieselbe Person wie heute
(`kraefte/AGENTS.md:100–114`). Wird abgelehnt, bleibt der Grund an der Zeile stehen.

---

## 1 Fahrzeuge (mit FMS-Tableau)

**Seitenform:** Bestand mit Akte. **Dringlichkeit:** ständig, im Funkverkehr sekündlich.

**Aufgabe:** Der Funker setzt den Status, während er das Gespräch noch hört; der S1 sucht ein freies Fahrzeug; der
Abschnittsleiter prüft, wer noch fehlt.

**Was heute bricht**
- Im Tableau fehlt genau die unterscheidende Nummer: „Musterstadt 83…“ (`bilder/heute-fms.png`; Kürzung in
  `kraefte/FmsTableau.tsx:241`). Zwei RTW sehen gleich aus.
- Dieselben Fahrzeuge gibt es zweimal, mit unterschiedlichem Können: Zifferntaste nur im Tableau, Besatzung nur in der Liste.
- „Unterbesetzt“ steht rot an vier von acht Fahrzeugen (`fuekw/028-e-fahrzeuge.png`, `theme/statusFarben.ts:375`).
  Das war Absicht: ein unterbesetzt ausrückendes Fahrzeug gilt dort als Gefahr (`:385–391`). Im Bild trifft es aber auch
  Fahrzeuge, die schon arbeiten, und die Hälfte der Liste ist rot. Echtes Rot geht darin unter.
- „Details“ klappt Besatzung und Beladung zwischen den Zeilen auf und schiebt alles darunter weg.
- Am Handy braucht ein Fahrzeug rund 230 px, zwei passen ins Bild (`handy/028-e-fahrzeuge.png`).

**Entwurf, Rechner**

```
Kräfte   … [Fahrzeuge] …                                                   [[Fahrzeuge holen]]
8 alle   1 frei   6 gebunden   1 Ausfall   4 unterbesetzt   2 erwartet     Suche: Rufname, Typ, Ort …  [Filter]
Stärke 1/4/14//19
----------------------------------------------------------------+-------------------------------------------
Nord  4 Fahrzeuge                                               | 83-1                       RTW, Musterstadt
  1. SEG Transport                                              | 4 Am Einsatzort seit 1916  vor 26 min
  83-1   RTW   [4] Am Einsatzort    seit 1916    2 von 2        |
  83-2   RTW   [7] Patient an Bord  seit 1931    2 von 2        | [1] Frei auf Funk    [2] Frei auf Wache
  85-1   KTW   [3] Auf Anfahrt      seit 1938    1 von 2        | [3] Auf Anfahrt      [4] Am Einsatzort   <
  Ohne Einheit                                                  | [5] Sprechwunsch     [6] Nicht einsatzber.
  11-1   ELW   [5] Sprechwunsch     seit 1941    3 von 3        | [7] Patient an Bord  [8] Am Transportziel
Süd  4 Fahrzeuge                                                | Taste 1 bis 8. Wird im ETB vermerkt.
  …                                                             |
Erwartet                                                        | Einheit    _1. SEG Transport_
  LF 20  Florian Nachbarstadt 44-1   Zusage 1945  [Eintreffen]  | Besatzung  2 von 2   Meier, Yilmaz [Zuordnen]
Entlassen 3                                                     | Beladung   3 Posten  [Zuordnen]
                                                                | Bemerkung  _hinzufügen_
                                                                | Angaben    Kennzeichen, Träger, Ortung
                                                                | Beenden    Entlassen, Stornieren
================================ Zeitlinie =================================================================
```

- **Nummer groß, Ort leise.** Die Kennung („83-1“) steht in 20 px vorn, der volle Rufname in der Akte und für Vorleser.
  Kommen zwei gleiche Kennungen vor, steht der Ort an beiden davor. Gekürzt wird zuerst der Typ, nie die Kennung.
- **Reihenfolge fest:** Abschnitt, Einheit, Rufname; nie nach Status. So springt beim Setzen nichts, wie heute im Tableau.
  Wer vergleichen will, wählt im Suchfeld „längste Zeit im Status zuerst“ oder „Rufname“.
- **Status setzen** geht auf drei Wegen: Ziffer in der Zeile drücken und wählen; Zeile markieren und 0 bis 9 tippen; Statusfeld
  der Akte. Die Zifferntaste gilt nur mit Fokus auf einer Fahrzeugzeile, nie im Suchfeld und nie mit Strg, ⌘ oder Alt: Jeder
  Wechsel steht im ETB (BE5). Die Tasten kommen aus dem Statuskatalog der Organisation. Status ohne Ziffer oder mit doppelt
  belegter Ziffer stehen als Worttaste darunter; die Zifferntaste setzt bei Doppelbelegung nichts und sagt es.
- **Breite statt Umschalter:** Ohne offene Akte und ab 1 200 px stehen die Gruppen in zwei bis drei Spalten. Das ist
  das frühere Tableau, mit vollständiger Nummer. Auf dem Funkplatz bleibt es so stehen.
- **Farbe:** 0 (priorisierter Sprechwunsch) rot, 5 und 6 gelb, alles andere ohne Farbe. Frei ist nicht grün, sondern das Wort „frei“
  und eine helle Ziffer. „1 von 2, unterbesetzt“ steht gelb umrandet, sobald das Fahrzeug gebunden ist, sonst nur in Worten.
- **Ein Weg hinein:** „Fahrzeuge holen“ öffnet die Erfassung (dasselbe Wort wie „Personal holen“ in `04-kraefte.md`) mit einem Suchfeld. Treffer aus dem Stamm lassen sich mehrfach
  wählen und einer Einheit geben; „‚44-1‘ gibt es nicht, neu erfassen“ ist der Ad-hoc-Weg am selben Ort; Vorlagen stehen darunter.

**Handy und Handschuh**

```
Handy                                   Handschuh, Tablet (Ziel 72 px)
83-1  RTW                    [4]        +------------------+------------------+
2 von 2, seit 1916                      | 83-1        [4]  | 83-2        [7]  |
85-1  KTW                    [3]        | RTW   seit 1916  | RTW   seit 1931  |
1 von 2, seit 1938                      +------------------+------------------+
-----------------------------           Druck auf die Ziffer: acht Tasten zu 72 px von unten,
[[Fahrzeuge holen]]                     oben steht „83-1, jetzt 4“. Danach Rückgängig am Ort.
```

Am Handy stehen damit geschätzt sieben bis acht Fahrzeuge im Bild statt zwei (72 px je Zeile, nicht gemessen).

**Haupttaste:** Fahrzeuge holen (heute „Fahrzeuge disponieren“ und „Ad-hoc-Fahrzeug“). **Direkt an der Sache:** Status, Einheit, Besatzung, Beladung, Bemerkung; bei Ad-hoc-Fahrzeugen
alle Angaben, bei Stammfahrzeugen steht „aus dem Stamm“ mit Weg dorthin.

**Zustände:** Leer: „Noch kein Fahrzeug im Einsatz“ mit „Aus dem Bestand, 24 frei“, „Einheit aus Vorlage“, „Neu erfassen“, dazu Erwartetes.
Statuskatalog nicht geladen: Ziffern lesbar, Setzen gesperrt mit Grund und [Erneut laden]. Ohne Freigabe Einheiten: eine Gruppe
„Alle Fahrzeuge“. Status setzen ohne Netz ist gesperrt; einen Vormerkweg dafür habe ich nicht gefunden (`offline/schreiben.ts`).

**Zeitlinie:** links Statuswechsel, je Minute gebündelt („1938: 3 Wechsel“); rechts erwartete Eintreffen und fällige Ablösungen.
Mit offener Akte hebt sie die Wechsel dieses Fahrzeugs hervor.

**Entfällt oder zieht um**

| Heute | Künftig |
| --- | --- |
| Umschalter „Liste / FMS-Tableau“, `?ansicht=tableau` | eine Seite; die alte Adresse und „Fahrzeugstatus setzen“ in der Palette führen hierher, Fokus auf der ersten Zeile |
| Spaltenschalter, Sortieren je Spalte | entfällt; Kennzeichen, Träger, Bemerkung stehen in der Akte und sind suchbar, Ordnung im Suchfeld |
| Aufklappung „Details“ | Akte: Besatzung (zuordnen, neu erfassen, lösen, „Personal der Einheit übernehmen“), Beladung |
| ⋮ Angaben, Eigene Einheit, Ortung koppeln und trennen, Im Stamm ändern | Akte, Abschnitt „Angaben“ |
| ⋮ Entlassen, Stornieren | Akte, Abschnitt „Beenden“; Stornieren nur 15 Minuten lang und nur ohne jede Spur im Einsatz, danach steht der Grund |
| OPTA, Marken „doppelt“ und „aus Nachforderung“ | Akte, Abschnitt „Angaben“; „doppelt“ auch in der Zeile |
| Block „Entlassen“ | bleibt eingeklappt am Ende, mit Rückgängig und „Erneut disponieren“ |

---

## 2 Material

**Seitenform:** Bestand mit Akte, nach Ort gegliedert. **Dringlichkeit:** mehrmals am Tag, beim Ausgeben in Eile.

**Aufgabe:** Der S4 oder Materialwart weiß, was wo liegt, wie viel übrig ist und was ausgefallen ist, und gibt aus.

**Was heute bricht**
- Zwei Posten füllen eine Tabelle über 1 440 px; in jeder Zeile steht „Bemerkung hinzufügen“ (`fuekw/029-e-material.png`).
- Am Handy kommen vier Filterfelder und zwei Knöpfe vor dem ersten Posten, der bei etwa 500 von 844 px beginnt (`handy/029-e-material.png`).
- Ausgeben, Menge ändern, Zurücknehmen und Aufteilen sind vier Dialoge für dieselbe Zahl
  (`kraefte/MaterialAusgabeModal.tsx`, `MaterialMengeModal.tsx`, `MaterialAufteilenModal.tsx`).
- Der Ort ist die Hauptfrage, aber nur eine von zwei Gruppierungen (`pages/MaterialPage.tsx:228`).
- „Verbraucht“ ist rot (`theme/statusFarben.ts:336`), obwohl aufgebrauchtes Verbandmaterial der Normalfall ist.

**Entwurf, Rechner**

```
Kräfte   … [Material] …                                                      [[Material holen]]
12 alle   7 einsatzbereit   3 im Einsatz   1 Ausfall   1 aufgebraucht   2 ohne Ort      Suche …  [Filter]
----------------------------------------------------------------+-------------------------------------------
UHS Marktplatz   4 Posten                                       | Verbandpäckchen           UHS Marktplatz
  Verbandpäckchen      30 von 50   ######----   einsatzbereit   |
  Sauerstoffflasche     2 von 2                 im Einsatz      | 30 von 50 übrig      ############--------
  Vakuummatratze        1          Desinfektion nötig           |
RTW 83-1   3 Posten                                             |      [ - ]    10    [ + ]
  …                                                             |      [Ausgeben]  [Zurücknehmen]
Ohne Ort   2 Posten                                             |      danach 20 von 50 übrig
  Stromerzeuger         1          defekt                       |
Aus dem Einsatz genommen 1                                      | Ort      _UHS Marktplatz_   [Teil abgeben]
                                                                | Status   _einsatzbereit_
                                                                | Letzte Bewegungen
                                                                |   1912  20 ausgegeben
                                                                | Angaben  Art, Kategorie, Träger, Bestandsnr.
                                                                | Beenden  Aus dem Einsatz nehmen, Stornieren
```

- **Der Balken** steht nur bei Verbrauchsgut mit bekannter Ausgangsmenge. Er ist eine echte Grenze, kein Schmuck.
- **Teil abgeben** ersetzt „Aufteilen“: Menge am selben Zähler, Ort wählen, Satz „20 nach RTW 83-1, 30 bleiben hier“.
- **Menge berichtigen** ist ein eigenes Wort am Bestand („50“ ändern), weil es keine Ausgabe ist und anders protokolliert wird.
- **Ort wechseln:** am Ort in der Akte. Ziehen auf einen Gruppenkopf ist nur der zweite Weg.
- **Desinfektion eintragen** steht in der Akte am Status, solange sie nötig ist.
- **Farbe:** defekt und Desinfektion nötig gelb, mit Wort. Verbraucht ohne Farbe. Rot kommt hier nicht vor.
- **Ein Weg hinein:** ein Feld sucht im Stamm; was es nicht findet, wird als Ad-hoc-Posten mit Menge, Art und Ort erfasst.

**Handy und Handschuh:** Die Liste zeigt Name, Menge und Status in einer Zeile, der Ort klebt als Kopf. In der Akte steht der Zähler
im unteren Drittel: Minus und Plus zu 72 px, „Ausgeben“ über die volle Breite darunter.

**Haupttaste:** Material holen (heute „Material disponieren“ und „Ad-hoc-Material“). In der Akte ist „Ausgeben“ eine gewöhnliche Taste, am Handy ist es dort die Haupttaste, weil
die Akte dann die ganze Ansicht ist. **Direkt an der Sache:** Menge, Ort, Status, Bemerkung.

**Zustände:** Leer wie Fahrzeuge. Ausgeben über den Bestand hinaus: Plus endet bei 30, der Grund steht daneben. Ohne Netz ist die Seite lesbar;
letzte Bewegungen nennen „ohne Netz nicht geladen“, weil sie Namen tragen und nicht auf die Platte gehen (`api/queryKeys.ts:35`).
Ausgeben ist hier ohne Netz gesperrt: Den Vormerkweg (`offline/schreiben.ts:449`) nutzt nur das gekoppelte Gerät
(`geraet/material/useMaterialSammlung.ts`).

**Zeitlinie:** links Ausgaben und Ausfälle, rechts Materiallieferungen aus Nachforderungen.

**Entfällt oder zieht um:** „Nach Ort / Nach Status“ entfällt, der Status ist die Fragenleiste. Spaltenschalter entfällt. „Als Gerät“ und
„Als Verbrauchsgut führen“, „Von Nachforderung lösen“ und Angaben stehen in der Akte unter „Angaben“, mit ihren Sperrgründen.
„Aus dem Einsatz genommen“ bleibt am Ende, mit „Erneut disponieren“. Stornieren bleibt gesperrt, solange der Posten zugeordnet ist.

---

## 3 Nachforderungen

**Seitenform:** Handlung, jede Zeile mit eingebautem Plan. **Dringlichkeit:** hoch; eine ausgebliebene Zusage kostet Zeit, die niemand sieht.

**Aufgabe:** Der S4 oder Einsatzleiter fordert an und hakt nach: Was fehlt, wer hat zugesagt, was ist überfällig?

**Was heute bricht**
- Das Brett ordnet nach Stufe, nicht nach Dringlichkeit. „Unterwegs“ steht als leere Spalte da, während die Karte „Eingetroffen“ rund 410 px
  hoch ist (`fuekw/033-e-nachforderungen.png`). Erledigtes ist lauter als Offenes.
- Die Zeit steht zweimal: vier Zeitzeilen je Karte und ein eigener Reiter „Verlauf“ (`pages/NachforderungenPage.tsx:1232`).
- Am Handy verteilt sich Offenes auf mehrere von sechs Stufenreitern (`handy/033-e-nachforderungen.png`).
- Eintreffen melden und als Einheit übernehmen sind mehrere Dialoge (`nachforderungen/EintreffenModal.tsx`,
  `EinheitUebernahmeModal.tsx`, `MaterialUebernahmeModal.tsx`, `PostenZuordnenModal.tsx`).

**Entwurf, Rechner**

```
Kräfte   … [Nachforderungen 3] …                                                       [[Nachfordern]]
3 offen   1 überfällig   1 zu übernehmen   4 erledigt   1 abgelehnt   0 zurückgezogen    Suche …  [Filter]
------------------------------------------------------------------------------------------------------------
                                      1800      1830      1900   jetzt 1942    2000
Offen
! 2 RTW          sofort               =====zugesagt=======>----fehlt----|                [Eintreffen melden]
  nach Nord      Leitstelle           erwartet 1925, 17 min überfällig                   [Neue Zeit]
  1 Betreuungs-  dringend                    ===angefordert=====........|                [Zusage erfassen]
  gruppe         Kreisverband         seit 34 min ohne Antwort
  50 Feldbetten  normal                        ==zugesagt==//unterwegs//|-----> 2015      [Eintreffen melden]
  Turnhalle Süd  Nachbarabschnitt
Eingetroffen, noch nicht übernommen
  1 NEF          eingetroffen 1931                                                       [Übernehmen]
Erledigt in den letzten 12 h   4   [zeigen]
```

- **Reihenfolge:** überfällig, sofort, dringend, normal; darin die älteste zuerst. Umsortiert wird nicht unter Zeiger oder Fokus.
- **Die Zeile ist der Verlauf.** Durchgezogen heißt geschehen, gepunktet heißt offen, ein Pfeil zeigt die zugesagte Ankunft. Daneben
  steht derselbe Stand in Worten. Damit ersetzt sie Brett und Verlauf.
- **Eine nächste Taste je Zeile:** angefordert → „Zusage erfassen“; zugesagt oder unterwegs → „Eintreffen melden“. „Abfahrt melden“
  steht in der Akte, denn viele Zusagen kommen ohne Abfahrtsmeldung an. Überfällig bekommt zusätzlich „Neue Zeit“.
- **Zusage** füllt sich in der Zeile aus: Anzahl, wer, wann. „1 von 2“ teilt die Nachforderung wie heute und sagt es vorher: „1 RTW
  zugesagt, 1 RTW bleibt offen.“ Bei einer Person kommt die Einsatznummer der Leitstelle dazu.
- **Eintreffen und Übernehmen sind ein Schritt:** „Wer ist da?“ mit den zugesagten Rufnamen vorgefüllt, dazu einmal für
  alle: Einheiten, Material oder „Nur melden“. Einheiten und Material schließen sich an einer Nachforderung aus (Kapitel
  `nachforderung`). Bei „Nur melden“ steht die Zeile unter „noch nicht übernommen“. War jemand schneller, steht da, wer und wann.
- **Nachfordern** ist ein Satz statt eines Formulars: „_2_ _RTW_ nach _Nord_, bei _Leitstelle_, _sofort_, bis _2000_.“ Darüber die
  häufigen Arten als Tasten, darunter „Zweck und Begründung“. Mit [Senden und nächste] bleiben Ziel und Adressat stehen.
- **Akte:** alle Angaben, die Zeiten mit Namen, übernommene Einheiten und Posten, „Weitere übernehmen“, „Erfassten Posten zuordnen“,
  Versand per E-Mail oder Matrix, Bearbeiten am Ort. Unter „Beenden“: Zurückziehen, Ablehnung eintragen (Grund freiwillig), Eintreffen zurücknehmen.
  Gesperrte Schritte nennen den Grund, etwa „Einheit ist schon übernommen“.
- **Farbe:** überfällig gelb gefüllt, bis jemand „Neue Zeit“ einträgt; „sofort“ ohne Antwort halbfett, nicht rot.

**Handy**

```
3 offen   1 überfällig   1 zu übernehmen
! 2 RTW nach Nord                 sofort
  erwartet 1925, 17 min überfällig
  ====zugesagt=====>--fehlt--|
  [Eintreffen melden]        [Neue Zeit]
  1 Betreuungsgruppe           dringend
  seit 34 min ohne Antwort
  [Zusage erfassen]
-----------------------------------------
[[Nachfordern]]
```

**Haupttaste:** Nachfordern. **Direkt an der Sache:** Anzahl, Ziel, Priorität, erwartete Zeit, solange nicht eingetroffen.

**Zustände:** Leer: „Nichts angefordert“ und die häufigen Arten als Tasten. Ohne Netz: „Nachforderungen sind ohne Netz nicht geladen“, denn sie
fehlen im Lagebild auf der Platte (`api/queryKeys.ts:1843 ff.`), auch „Nachfordern“ ist dann gesperrt mit dem Satz „per Funk anfordern, später
eintragen“. Ohne Freigabe Einheiten oder Material bleibt „Nur melden“, der Grund steht daneben.

**Zeitlinie:** zugesagte Eintreffen rechts, überfällige als gelbe Marke an ihrer Sollzeit. Bezieht sich eine Nachforderung auf eine Person,
steht dort nur Mittel und Ziel.

**Entfällt oder zieht um:** Brettspalten und Reiter „Verlauf“ (`?sicht=verlauf`) entfallen, beide Adressen führen auf die Liste.
`?nur=ueberfaellig` bleibt und setzt die Frage „überfällig“; `?neu`, `?ziel_br`, `?stelle` öffnen wie heute die vorbelegte Erfassung.
Älteres als 12 h steht hinter „Erledigt“, „alle zeigen“. Der Filter „Für Stelle“ liegt im Suchfeld.

---

## 4 Bereitstellungsräume

**Seitenform:** Tafel, jeder Raum eine Spalte; der Raum hat eine Akte. **Dringlichkeit:** in Wellen; bei Ankunft einer Kolonne im Minutentakt.

**Aufgabe:** Der Leiter des Raums bucht, wer ankommt und ausrückt; die Führung sieht, was sie abrufen kann und wer zu lange wartet.

**Was heute bricht**
- Ein leerer Raum zeigt fünf leere Abschnitte über die ganze Höhe, die selten gebrauchten Raumdaten zuerst
  (`fuekw/031-e-bereitstellungsraeume.png`, `pages/bereitstellungsraum/BrDetailPage.tsx:909–915`).
- Zwei ähnliche Wege mit verschiedener Folge: „Eintreffen buchen“ (`EintreffenDialog.tsx`) trägt das Eintreffen in die Zeitachse ein,
  „zuweisen“ (`KraefteOhneBrSidebar.tsx`) nicht. Am Knopf sieht man das nicht.
- Der Vergleich der Räume ist eine zweite Seite und rollt schon bei 1 440 px quer; „Erwartet“ ist abgeschnitten
  (`fuekw/032-e-bereitstellungsraeume-liste.png`).
- Am Handy stehen Kennzahlen und Raumdaten vor der ersten Kraft (`handy/031-e-bereitstellungsraeume.png`).

**Entwurf, Rechner**

```
Kräfte   … [Bereitstellungsräume] …                                             [[Eintreffen buchen]]
2 in Betrieb   1 geplant   14 Kräfte bereit   1 wartet lange   2 abgerufen           [Raum anlegen]
------------------------------------------------------------------------------------------------------
Stadion Nord            in Betrieb  | Festplatz              in Betrieb  | Schulhof Ost         geplant
0/3/17//20, 6 Fahrzeuge             | 0/1/5//6, 2 Fahrzeuge              | noch niemand da
                                    |                                    | [In Betrieb nehmen]
Abgerufen                           | Bereit                             |
  2. SEG San  nach Süd   [Ausrücken]|   1. TrSp Wasser   45 min [Abrufen]|
Bereit                              | Erwartet                           |
  Betreuungsgr.  2 h 10  [Abrufen]  |   1 KTW-Gruppe   2010 [Eintreffen] |
   wartet lange  =======|==         |                                    |
  RTW 83-4       25 min  [Abrufen]  |                                    |
Material  4 Posten                  |                                    |
```

- **Eine Zeile für jede Kraft,** ob Einheit oder einzelnes Fahrzeug: Name, Stärke, Fahrzeuge, Wartezeit. Reihenfolge: abgerufen, bereit (wer am
  längsten wartet zuerst), erwartet. Leere Abschnitte erscheinen nicht.
- **Wartezeit** mit Strich nur gegen die eingestellte Schwelle (Vorgabe 120 min, `crates/lifeline-fachmodule/src/einsatz/effektiv.rs:36`). Darüber gelb mit „wartet lange“.
- **Ein Raum** füllt die Fläche: links die Kräfte, rechts seine Akte. Bis drei Räume stehen nebeneinander; ab vier werden geplante
  und leere zu schmalen Köpfen, die Seite rollt nie quer.
- **Eintreffen buchen** öffnet ein Feld „Wer ist da?“ neben der Spalte. Ohne Eingabe stehen dort die Erwarteten, dann die Kräfte im Einsatz ohne
  Raum, dann passende Vorlagen aus dem Stamm. Kraft wählen, dann [„2. SEG San“ Eintreffen buchen]: zwei Griffe, weil es in ETB und
  Zeitachse schreibt. Die Liste bleibt offen für die nächste Kraft. „Nur in den Raum stellen, ohne Eintreffen“ steht daneben und
  ersetzt „zuweisen“. Unbekannt: „‚Florian 44-1‘ als unangemeldet buchen“ mit Typ, Stärke,
  Bemerkung, weiteren Fahrzeugen; die Prüfung „schon im Einsatz“ bleibt mit „Diese buchen“ und „Trotzdem neu anlegen“.
  Solche Kräfte tragen „unangemeldet“ und „nicht übernommen“. Bei mehreren Räumen steht der Raum zum Ändern im Satz oben.
- **Abrufen** fragt in der Zeile: „nach _Süd_, Auftrag _…_“ und [Abrufen]. Der Satz darunter nennt, wer mitgeht. Die Kraft steht dann unter
  „Abgerufen“ mit „Ausrücken buchen“ und „Zurücknehmen“; neue Abrufe sind gefüllt, bis jemand sie antippt (so schon heute am Tablet des Raums).
- **Ausrücken** hat wie heute kein Rückgängig; die Taste nennt deshalb die Kraft, und mit Handschuh liegt sie nicht neben „Abrufen“.
- **Verlegen** in der Akte der Kraft oder durch Ziehen auf den Kopf eines anderen Raums; ein Satz nennt vorher Kraft und Ziel. Zurück geht es
  durch erneutes Verlegen, das Austragen hat wie heute ein Rückgängig (`BrDetailPage.tsx:393`). Eine abgerufene Kraft lässt sich erst
  nach „Abruf zurücknehmen“ verlegen.
  „Abrufen und austragen“ und „Austragen“ stehen in derselben Akte.
- **Akte des Raums:** Bezeichnung, Standort mit „Auf Karte verorten“, Abschnitt und Notiz am Ort änderbar; Material am Ort; „Nachforderung für
  diesen Raum“; Verlauf; Beenden mit Auflösen (gesperrt, solange jemand da ist) oder Stornieren (nur geplant).

**Handy und Handschuh**

```
[Stadion Nord v]                0/3/17//20
Abgerufen
  2. SEG San nach Süd
  [Ausrücken buchen]
Bereit
  Betreuungsgruppe     2 h 10, wartet lange
  RTW 83-4             25 min
----------------------------------------
[[Eintreffen buchen]]
```

Ein Raum je Bild, Wechsel über den Namen. „Abrufen“ steht in der Akte der Kraft, damit im Handschuh niemand aus Versehen abruft.

**Haupttaste:** Eintreffen buchen. Gibt es nur geplante Räume, ist es „In Betrieb nehmen“; ohne Raum „Raum anlegen“.

**Zustände:** Leer: „Noch kein Raum“, [[Raum anlegen]] mit Bezeichnung und Ort in einem Satz. Leerer Raum: eine Zeile „Noch niemand da“ und die Erwarteten.
Ohne Netz: Räume und Kräfte lesbar, Eintreffen lässt sich vormerken (`offline/schreiben.ts:315`) und steht als „vorgemerkt“ in der Spalte;
Abrufen, Ausrücken und Verlegen sind gesperrt mit Grund. Erwartetes und Verlauf: „ohne Netz nicht geladen“. Am Gerät des Raums gilt dieselbe Spalte
ohne Abrufen, Verlegen und Verwalten, nur für den eigenen Raum. Aufgelöste und stornierte Räume stehen hinter der Frage „aufgelöst“.

**Zeitlinie:** links Eintreffen und Ausrücken, rechts Erwartetes und der Zeitpunkt, ab dem eine Kraft lange wartet.

**Entfällt oder zieht um**

| Heute | Künftig |
| --- | --- |
| Liste `/bereitstellungsraeume/liste` | Köpfe der Tafel tragen Stärke, Fahrzeuge, Wartezeit, Erwartet; die Adresse leitet um |
| Sprung auf den zuletzt genutzten Raum | die Tafel; am Handy öffnet weiter der zuletzt genutzte Raum |
| Detailadresse eines Raums | bleibt gültig, öffnet die Tafel mit der Akte dieses Raums |
| Seitenleiste „Kräfte ohne BR“ mit „zuweisen“ | im Feld „Wer ist da?“, dort auch als Liste ohne Eingabe; „ohne Eintreffen“ bleibt wählbar |
| Abkürzung „BR“ in Tasten und Titeln | „Raum“; das volle Wort steht im Seitentitel |

---

## Wohin die Dialoge gehen

Alle heutigen Dialoge dieses Pakets haben einen neuen Ort. „Am Ort“ heißt: Felder erscheinen in der Zeile oder Akte, die Liste bleibt sichtbar.

| Dialog heute | Künftig |
| --- | --- |
| Fahrzeuge disponieren, Ad-hoc-Fahrzeug | eine Erfassung, ein Suchfeld |
| Besatzung, Person neu erfassen, Personal der Einheit übernehmen | Fahrzeugakte, Abschnitt „Besatzung“ |
| Angaben ändern, eigene Einheit, Ortung koppeln | Fahrzeugakte, Abschnitt „Angaben“ |
| Material disponieren, Ad-hoc-Material | eine Erfassung, ein Suchfeld |
| Ausgeben, Ausgabe zurücknehmen, Menge ändern, Aufteilen | Zähler in der Materialakte |
| Zusage, Bearbeiten | in der Zeile und der Akte der Nachforderung |
| Eintreffen melden, als Einheit oder Material übernehmen, Posten zuordnen | ein Schritt „Wer ist da?“ in der Akte |
| Abrufen, Verlegen, Eintreffen, Raum anlegen | am Ort in der Tafel |
| Stornieren, Auflösen, Ablehnen, Zurückziehen | bleiben Rückfrage, Folge im Text |
| Entlassen | in der Akte, sofort, mit Rückgängig zehn Minuten lang wie heute |

## Wo Richtung und Seitenformen nicht tragen

1. **Bestand reicht für Nachforderungen nicht.** Sie sind Vorgänge mit Stufen und Frist. Die Form „Handlung“ braucht dafür eine Zeile mit Zeitachse.
2. **„Eine Haupttaste“** gilt für die Seite, nicht für die Zeile. Im Raum sind Abrufen und Ausrücken gleich häufig wie Eintreffen; sie bleiben gewöhnliche Tasten an der Zeile.
3. **„Rot heißt handeln“** widerspricht zwei bewussten Regeln von heute: Ausfall (Status 6) und unterbesetztes Fahrzeug sind rot, der priorisierte
   Sprechwunsch (0) nur gelb (`theme/statusFarben.ts:239–249`, `:375`). Der Entwurf dreht das; es ist eine Frage der Sicherheit, nicht des Geschmacks.
4. **„Ins ETB nur, was ein Mensch eingab“** trifft hier so nicht zu: Statuswechsel und Stufen schreiben Systemeinträge (`crates/lifeline-fachmodule/src/fahrzeug/mod.rs:431`,
   `crates/lifeline-fachmodule/src/nachforderung/repo.rs:60–95`). Ein Mensch löst sie aus, also bleiben sie. Die Regel sollte „was ein Mensch auslöste“ heißen.
5. **Bearbeiten an der Sache** braucht Netz. Nur das Eintreffen im Bereitstellungsraum ist auf diesen Seiten vormerkbar; alles andere muss seine Sperre vor dem Druck zeigen.

## Nicht geprüft

- Handschuh und Tablet am echten Gerät; Bilder dieser Ansichten fehlen dort.
- Verhalten mit mehr als acht Fahrzeugen, zwei Materialposten und einem Raum; die Beispieldaten geben nicht mehr her.
- Ob sich aus jedem Rufnamen eine kurze Kennung lösen lässt. Wo nicht, steht der volle Name.
- Ob ein Verlegen am Server zurücknehmbar ist; der Entwurf setzt es nicht voraus.
- Kontraste der Balken und Marken in allen drei Lichtern.

## Gegenprüfung

- Geprüft: 12 Codestellen, 7 Bilder. Die Codestellen stimmen.
- Falsch: „zuweisen“ überdeckt keine Namen und ist nicht dasselbe wie „Eintreffen buchen“. Berichtigt, die Wahl bleibt erhalten.
- Falsch: Einheit oder Material je Zeile. Beides schließt sich an einer Nachforderung aus.
- Gefehlt hat der zweite Bearbeiter. Jetzt fragt jeder feste Wert nach; für den Status fehlt das am Server.
- Handschuh: Ein einziger Druck buchte ein Eintreffen ins ETB. Jetzt sind es zwei Griffe.
- Die quer rollende Reiterzeile verstieß gegen HH8. Navigation wie in 15.
- Offen: Ausfall und „unterbesetzt“ von Rot auf Gelb, Sprechwunsch 0 auf Rot. Das entscheidet der Inhaber.
