# Gekoppelte Geräte, Weichen und Helfer-Apps

Entwurf vom 23.12.2026. Kein Produktcode. Code-Belege ohne Pfad liegen unter `frontend/src/geraet/`. „Doku“ sind Bilder unter `docs/anwender/bilder/`, „Rundgang“ die Aufnahmen dieses Durchgangs. Skizzen zeigen Lage und Wortlaut, keine Maße.

## Kern

1. Jedes Gerät öffnet mit dem, was an seiner Stelle jetzt zu tun ist, und sagt immer, in welchem Einsatz es steht.
2. Die Haupttaste liegt unten beim Daumen und heißt nach der Sache: „Patient aufnehmen“, „Eintreffen buchen“, „Ausgabe zählen“.
3. In der Hilfsstelle stehen Wartende und Plätze auf einem Schirm. Person antippen, Platz antippen, fertig.
4. Die Einheit am Handy hat Status und Auftrag auf einer Seite. Der nächste Status ist eine große Taste.
5. Der Lagemonitor sagt in Sätzen, was offen ist, und zeigt je Stelle dieselbe Zahl wie die Seite der Stelle.
6. Nach dem Koppeln sagt das Gerät, was es jetzt ist. Endet die Kopplung, sagt es, welches Gerät es war und was noch nicht übertragen ist.

## Übersicht: heute und neu

| Gerät, Ansicht | Form | Urteil |
| --- | --- | --- |
| Hülle | keine, Rahmen für alle | umgebaut |
| UHS-Tablet: Patienten, Grundriss | Tafel | zu „Hilfsstelle“ zusammengelegt |
| UHS-Tablet: Aufnahme; Betreuungsstelle: Aufnahme | Erfassung | kein Ort mehr, Haupttaste |
| UHS-Laptop: UHS mit fünf Reitern | Akte | „Stelle“ mit drei Teilen |
| Person am Gerät | Akte | umgebaut, vier Handlungen |
| Material: Liste, Zählen, Nachschub, Weitergeben | Bestand, Erfassung | umgebaut |
| Betreuungsstelle: Betroffene, Stelle | Bestand mit Meldezeile | Belegung zieht nach oben |
| Einsatzabschnitt: Abschnitt, Aufträge | Handlung | zusammengelegt |
| Einsatzabschnitt: Karte | Karte | ganze Fläche |
| Einheit: Aufträge, Status | Handlung | zusammengelegt |
| Einheit: Kontakte | Erfassung mit Liste | umgebaut |
| Bereitstellungsraum: Raum | Tafel | umgebaut |
| Verpflegung | Handlung, Zählfläche | umgebaut |
| Melden (fünf Geräte) | Erfassung | Bogen der Hülle, kein Reiter |
| Lagemonitor | Anzeige | umgebaut |
| Koppeln, Kopplung beendet, Helfer-Weichen | Zugang | umgebaut |

---

## 1. Hülle

**Aufgabe:** Wer an ein Gerät tritt, erkennt in einer Sekunde Stelle, Einsatz und Verbindung. Das sind wechselnde Menschen ohne Konto, oft mit Handschuh.

**Was heute bricht**
- Der Einsatzname fehlt im Kopf. Dort stehen Stelle, Gerät und Restzeit (`GeraeteKopf.tsx:177-193`, Doku `geraet-uhs/patienten.dunkel.png`). Das verletzt SF8.
- Am Handy bricht der Name zu „Erkundu…“ ab, während „Kopplung noch 23 h“ ausgeschrieben steht (Doku `geraet-einheit/auftraege.dunkel.png`).
- Mit Handschuh bleiben von 800 px Höhe drei Patientenzeilen. Kopf, Band, Titel, Suche und Tabellenkopf nehmen rund die Hälfte (Doku `geraet-bedienen/handschuh.dunkel.png`, am Bild abgelesen). Die Schrift wächst dort nicht mit.
- Die Haupttaste sitzt oben rechts, am weitesten vom Daumen. Zugleich liegt „Aufnahme“ noch einmal unten als Reiter (`GeraeteLayout.tsx`).
- „Verbunden“ ist nur ein Bildzeichen.

**Tablet**

```
UHS Turnhalle                                                     verbunden   1842   [ Gerät ]
Starkregen Musterstadt  ÜBUNG
==== Streifen, solange es eine Übung ist ====================================================


   (Inhalt, nur dieser Teil rollt)


Zuletzt 1838 R-011 an RTW 83-1 übergeben            Als Nächstes 1900 Abendessen          >
---------------------------------------------------------------------------------------------
 Hilfsstelle  |  Personen  |  Material                 Melden     [[ Patient aufnehmen ]]
```

**Handy und Handschuh**

```
Betreuungsgruppe 1  verbunden   1842
Starkregen Musterstadt  ÜBUNG   Gerät
─────────────────────────────────────
 (Inhalt)
─────────────────────────────────────
[[ Haupttaste, volle Breite          ]]
 Auftrag   |   Melden   |  Kontakte
```

- **Kopf:** oben die Stelle in 20, darunter der Einsatzname. Beide dürfen auf zwei Zeilen umbrechen, statt zu kürzen. Der Gerätename steht im Bogen „Gerät“, denn er hilft nur der Führungsstelle.
- **Verbindung** ist immer ein Wort. „verbunden“ ist ruhig. Ohne Netz: „ohne Netz, Stand 1829, 3 vorgemerkt“ in Gelb.
- **Kopplungsende** steht erst in der letzten Stunde im Kopf, gelb: „Kopplung endet 1757. Die Einsatzleitung verlängert.“ Davor im Bogen „Gerät“.
- **Navigation** trägt nur Orte, höchstens vier. Vorgänge wie Aufnehmen und Melden sind Tasten.
- **Haupttaste** immer an derselben Stelle: Tablet unten rechts, Handy volle Breite über der Navigation. Bei offener Bildschirmtastatur steht sie direkt darüber.
- **Bogen „Gerät“** ersetzt das Menü:
  - Umstände: Licht (Tag, Dämmerung, Nacht, wie das System), Größe (Maus, Hand, Handschuh), Helligkeit. Größe wird gewählt, nie geraten (HH5).
  - „Tablet Eingang, gekoppelt bis 14.10. 1757“.
  - Was wartet: „3 vorgemerkt“, „Aus früherer Kopplung 2“ mit Ansehen und Verwerfen. Verwerfen fragt an derselben Stelle nach.
  - Hilfe und „Gerät abmelden“ als zweite Handlung. Der Satz nennt, was dann noch nicht übertragen ist.
- **Zeitlinie:** nur Ereignisse der eigenen Stelle (PD6), ohne Namen (PD2). Am Tablet eine Zeile, Antippen klappt sie auf. Handy, Handschuh, Zählfläche und Aufnahme haben keine; dort gehört unten die Taste hin. Eine Schnellerfassung ins ETB gibt es an keinem Gerät, das ist heute so und bleibt.
- **Kein Ton.** Ausnahmen wie im Code: Vibration der Einheit bei neuem Auftrag (`auftragsVibration.ts`), am Bereitstellungsraum Vibration und kurzer Ton bei neuem Abruf (`abrufHinweis.ts`). Die Geräteregel nennt den Abruf noch „ohne Ton“ (`AGENTS.md:278`). Code und Regel widersprechen sich.
- **Fremde Führung:** Führt eine andere Stelle den Einsatz, steht über dem Inhalt „Wird beantragt, nicht direkt geschrieben“ und die Haupttaste heißt „… beantragen“ (NW7, heute `SpiegelBand`).

**Zustände, die für alle Geräteseiten gelten**

| Zustand | Verhalten |
| --- | --- |
| lädt | Kopf, Navigation und Haupttaste stehen sofort. Zahlen erscheinen als „…“, Zeilenplätze sind reserviert. |
| Netz weg | Inhalt bleibt aus dem eigenen Stand lesbar, höchstens 24 h oder bis zum Kopplungsende. Erfassen heißt „vormerken“. Gesperrtes nennt den Grund, bevor jemand tippt. |
| kein Recht | Die Ansicht gibt es für dieses Gerät nicht. Alte Adressen führen auf die Startseite. |
| Modul ausgeblendet | Der Ort fehlt in der Navigation. |
| anderes Gerät war schneller | Der Server lehnt ab, etwa „Platz ist bereits belegt“ (`crates/lifeline-fachmodule/src/uhs/belegung_repo.rs:624, 652`). Der Grund steht am Platz, die Person bleibt gewählt, die freien Plätze sind neu. Ebenso bei „schon quittiert 1841“ und „schon eingetroffen“. |
| Person oder Auftrag inzwischen storniert | Tasten sofort gesperrt mit Grund, Getipptes bleibt lesbar (MP5) |
| Stelle aufgelöst | Seite bleibt lesbar, oben „Aufgelöst 1810. Neue Aufgabe gibt die Einsatzleitung.“ |
| viele Einträge | Der Inhalt rollt, Kopf und Haupttaste bleiben. Neues sammelt sich hinter „2 neu“. |

**Entfällt:** Markenzelle, eigener Seitentitel, wenn er den Navigationspunkt wiederholt, Reiter „Aufnahme“ und „Melden“. **Bleibt fehlend wie heute:** Benutzermenü, Sprungpalette, Modulleiste, einsatzweite Zähler.

**Taste, die weiterwandert.** An mehreren Geräten wechselt eine Taste nach dem Druck ihre Bedeutung („Quittieren“, dann „Beginnen“). Ein doppelter Tipp mit Handschuh würde sonst zwei Schritte auslösen. Deshalb gilt überall: Nach dem Druck steht am Platz der Taste zwei Sekunden lang nur die Quittung, „Quittiert 1842“, ohne Wirkung. Wo es einen Rückweg gibt, steht „Rückgängig“ daneben, nie an derselben Stelle. Die zwei Sekunden sind gesetzt, nicht erprobt.

---

## 2. Hilfsstelle (Tablet Patienten und Grundriss, Laptop)

**Seitenform:** Tafel, dieselbe wie in Paket Stellen, Ansicht 2.

**Aufgabe:** Die Hilfsstelle bringt den dringendsten Wartenden auf einen Platz. Das tun Helfende am Eingang und an den Plätzen, im Stehen.

**Was heute bricht**
- Patientenliste und Grundriss sind zwei Reiter. In der Liste steht in allen acht Zeilen „Wartebereich“, die Dauer fehlt, dort steht eine Uhrzeit (Doku `geraet-uhs/patienten.dunkel.png`).
- Im Grundriss sind leere grüne Plätze größer als die Wartenden, und am Wartebereich steht „frei“ (Doku `geraet-uhs/grundriss`).
- Die Sichtung ist ein kleines Farbquadrat in einem Ausklappfeld, obwohl sie die Reihenfolge bestimmt.

**Tablet, 1280 px**

```
8 in der Stelle   SK I 1   SK II 3   SK III 3   SK IV 1
! R-009, SK I, wartet seit 1 h 50. Platz 3 ist frei.

Warten 8                         | Plätze 5 von 5 frei          | Unterwegs 0
[SK I  ] R-009 Muster, w 41      | [ Behandlungsplatz 1 ]       |  niemand
         1 h 50, Bewusstlos      | [ Behandlungsplatz 2 ]       |
[SK II ] R-005 Exempel, m 67     | [ Behandlungsplatz 3 ]       |
         3 h 10                  | [ Trage 1 ]  [ Transport 1 ] |
[SK II ] R-010 Beispiel          | nicht nutzbar: Trage 2       |
---------------------------------------------------------------------------------
 Hilfsstelle | Personen | Material          Melden      [[ Patient aufnehmen ]]
```

**Handschuh und unter 1280 px:** Warten und Plätze untereinander, „Unterwegs“ als letzte Zeile. Antippen einer Person öffnet eine Fläche in der unteren Hälfte: Name, Sichtung, freie Plätze als volle Zeilen von 72 px, darunter „Sichten“, „Verbleib“ und „Akte öffnen“.

- **Haupttaste:** „Patient aufnehmen“. Sie bleibt, auch wenn jemand ausgewählt ist.
- **Direkt an der Sache:** Platz zuweisen durch zwei Tipps, zurück in den Wartebereich, sichten (Paket Betroffene, Ansicht 3), Verfügbarkeit eines Platzes, soweit das Gerät sie heute ändern darf (für das Tablet nicht geprüft). Auswählen lädt keine Akte (PD1).
- **Der Satz oben** nennt nur Handlungen: wer am dringendsten wartet und ob ein Platz frei ist. Mit freiem Platz gelb, ohne freien Platz rot.
- **Personen** ist die Liste für die Suche nach Name oder Nummer, mit den Gruppen „hier“ und „ausgetreten“. Die zweite ist zugeklappt.
- **Plan:** Der gezeichnete Grundriss bleibt als Darstellung hinter „Liste / Plan“. „Plätze einrichten“ hat wie heute nur der Laptop (`geraetSicht.ts:98-102`).
- **Leer:** „Niemand hier. 5 Plätze frei.“ **Netz weg:** Aufnehmen, Sichten und Maßnahmen sind vormerkbar. Platz zuweisen geht nicht über die Warteschlange (`offline/schreiben.ts` kennt es nicht) und ist gesperrt: „Platz zuweisen braucht Netz.“ **Viele:** ab etwa 20 Wartenden eine Zeile je Person.
- **Zeitlinie:** Aufnahmen, Übergaben und Transporte dieser Stelle, nur mit Registriernummer.

**Laptop der Hilfsstelle, zusätzlicher Ort „Stelle“** (Akte)

Heute liegen dort fünf Reiter: Plätze, Kräfte, Material, Meldungen, Dateien (`GeraetStellePage.tsx`). Plätze steht doppelt, Material ist dort nur lesbar und im eigenen Reiter buchbar. An jeder Kraft hängt ein roter Knopf „Abziehen“ (Doku `laptop-uhs`).

| Teil | Inhalt | Tasten |
| --- | --- | --- |
| Kräfte | Stärke als Zahl, darunter Einheiten und Personen | „Kraft zuordnen“, „Kraft erfassen“, „Abziehen“ in der geöffneten Zeile, farblos, mit Rückgängig |
| Meldungen | gesendete Meldungen und ihr Stand | „Melden“ aus der Hülle |
| Angaben und Dateien | Standort, Notiz, Lageplan, Anhänge | Feld antippen, ändern |

**Entfällt:** Reiter Plätze (jetzt Startseite) und der Lesereiter Material (jetzt Ort „Material“).

---

## 3. Aufnahme (Hilfsstelle und Betreuungsstelle)

**Seitenform:** Erfassung, ganzer Schirm.

**Aufgabe:** Jemand steht vor dem Tisch und muss in unter 20 Sekunden erfasst sein. Danach kommt der Nächste.

**Was heute bricht**
- Die rechte Hälfte bleibt leer, „Erfassen“ steht mitten im Schirm, dazu ein Satz über interne Zustände (Doku `geraet-uhs/aufnahme`).
- In der Betreuungsstelle liegt der Name hinter „Weitere Angaben“, obwohl er dort das Erste ist (Doku `geraet-betreuungsstelle/aufnahme`).

**Tablet der Hilfsstelle**

```
Patient aufnehmen, UHS Turnhalle                                          Schließen
[ SK I   ][ SK II  ][ SK III ][ SK IV     ][ tot        ][ unverletzt      ]
[ akut   ][ schwer ][ leicht ][ abwartend ][ verstorben ][ ohne Verletzung ]
 noch nicht gesichtet

Etwa  [Kind][Jugendl.][Erwachsen][Senior]  Alter ___    [w][m][d][unbekannt]
Name (wenn bekannt) ______________________    Fundort  Turnhalle, ändern
Was fehlt der Person  ________________________________    Bestätigt von __________
---------------------------------------------------------------------------------
 Versorgt und entlassen            Aufnehmen, dann nächster     [[ Aufnehmen ]]
```

- **Keine Sichtung ist vorgewählt** (FS3). „Noch nicht gesichtet“ ist erlaubt und steht als Wort da.
- **Haupttaste** trägt die Wahl mit: „Aufnehmen, SK II“. Danach steht oben „R-012 aufgenommen. Rückgängig“, solange die Rücknahme heute möglich ist, sonst „R-012 öffnen“.
- **„Aufnehmen, dann nächster“** ersetzt „Werte behalten“. Behalten werden nur die Felder von heute, das Feld nennt es: „Turnhalle bleibt stehen“.
- **„Versorgt und entlassen“** führt auf denselben Bogen mit Anlass (Pflicht) und bis zu drei Maßnahmen als Flächen (`personen/LeichterFallModal.tsx`). Es bleibt bei drei Griffen und wird kein Fenster mehr.
- **Handy, Handschuh:** Sichtung zwei Spalten, drei Reihen, je 72 px mit 16 px Abstand. Alles Weitere darunter, Tasten kleben unten.
- **Netz weg:** Taste heißt „Vormerken“. Die Nummer entsteht erst beim Übertragen, bis dahin steht „vorgemerkt 1842“.
- **Abbruch:** Getipptes bleibt im Arbeitsspeicher des Geräts, nie auf der Platte (Paket 16, Abschnitt 4). An der Haupttaste steht „Angefangen 1842. Weiter oder verwerfen“, ohne Namen. Es verfällt nicht still (SF4). Ein Neuladen übersteht es nicht; davor warnt die Seite.
- **Keine Zeitlinie.**

**Betreuungsstelle, Abweichung:** Reihenfolge Name, Alter, Geschlecht, Kostform, Haushalt („allein“, „mit H-004“, „neuer Haushalt“). Keine Sichtung, kein Anlass, kein Fundort. Führt die Stelle nach Haushalten, ist die Maske die Registrierung aus Paket Stellen, Ansicht 8.

---

## 4. Person am Gerät

**Seitenform:** Akte, dieselben Teile wie Paket Betroffene, Ansicht 5, nur mit den Rechten des Geräts.

**Aufgabe:** Nachsehen, was mit einer Person geschehen ist, und das Nächste eintragen.

**Was heute bricht:** „Übernehmen“ der Nachsichtung und „Erfassen“ der Notiz sind zwei gleich helle Tasten übereinander (Doku `geraet-uhs/sichtung.dunkel.png`).

```
‹ Hilfsstelle
[SK II] R-005 Exempel, Max   m 67     Wartebereich, seit 3 h 10
Zugriff wird protokolliert.

[ Sichten ] [ Platz ] [ Maßnahme ] [ Verletzung ] [ Transport ] [ Verbleib ]

1838  Maßnahme: Sauerstoff      bestätigt von Muster, erfasst Tablet Eingang
1532  Gesichtet SK II
---------------------------------------------------------------------------------
 Notiz ______________________________________________________   [[ Notiz eintragen ]]
```

- **Haupttaste** wandert zur begonnenen Handlung. Wer „Sichten“ öffnet, sieht unten „R-005 auf SK I sichten“, die Notiz rückt weg.
- **„Bestätigt von“** steht direkt über der Haupttaste, freiwillig, ohne Vorauswahl. In der Akte steht getrennt, wer bestätigt und welches Gerät erfasst hat (BE9).
- **Betreuungsstelle:** nur Angaben, Haushalt und „Weitergezogen nach …“.
- **Netz weg:** Sichtung, Anlass, Maßnahme, Verletzung, Notiz, Transport und Verbleib sind vormerkbar (`offline/AGENTS.md`, „Schreiben ohne Netz“). Gesperrt mit Grund sind Platz, Zustand, Personendaten und das Aufheben einer Maßnahme.
- **Fehlt wie heute:** Storno, Status, Abgleich, Ausgeben, Meldungen korrigieren.
- **Zeitlinie:** Die Akte ist selbst die Zeit. Unten steht keine zweite.

---

## 5. Material (Hilfsstelle und Bereitstellungsraum)

**Seitenform:** Liste Bestand, Zählen Erfassung.

**Aufgabe:** Beim Griff in die Kiste mitzählen, Knappes melden, Defektes aus dem Verkehr ziehen. Eine Hand hält das Material.

**Was heute bricht**
- Nur „+1“ hat 72 px. „−1“, „Menge“, „+5“, „+10“ und „Buchen“ sind viel kleiner, die obere Hälfte bleibt leer (Doku `geraet-uhs/material-entnehmen`, `material/MaterialZaehlSeite.tsx:146, 291-318`).
- In der Liste hängt an jeder Zeile eine helle Taste (Doku `geraet-bereitstellungsraum/material-reiter`).
- Das Nachschubformular passt mit Handschuh nicht auf den Schirm, und die Taste heißt „Erfassen“, obwohl sie sendet (Doku `material-nachschub`).

**Liste**

```
( Alle 24 ) ( Knapp 3 ) ( Nicht einsatzbereit 1 )                Suchen ________
  Verbandpäckchen     8 von 40  |=|-------|   knapp                         >
  Einmalhandschuhe  120 von 200 |=====|---|                                 >
  Beatmungsgerät 2    defekt, gemeldet 1610                                 >
---------------------------------------------------------------------------------
 Hilfsstelle | Personen | Material                      [[ Nachschub melden ]]
```

Die ganze Zeile öffnet das Zählen. Knapp und defekt sind gelb, Rot kommt nicht vor. „Knapp“ heißt wie heute: Rest höchstens 20 %. Knappe stehen oben, die Reihenfolge ändert sich nur beim Öffnen.

**Zählen** ist dieselbe Fläche wie bei der Verpflegung (Paket Zeitpläne, Ansicht 6):

```
‹ Material      Verbandpäckchen
                 8  da                     von 40
 3 entnommen, bucht in 3 s     Jetzt buchen
─────────────────────────────────────────────
 Entnehmen (gewählt)   |   Zurücklegen
   − 1    |   + 5    |   + 10   |  Menge
                 + 1
```

- **Alle Zähltasten mindestens 72 px in der unteren Hälfte** (HH7). Haupttaste ist „+1“. Die Sammelregel bleibt: 3 s Ruhe, höchstens 15 s, „Jetzt buchen“ sofort.
- **Umschalten auf Zurücklegen** bucht vorher und färbt nichts um. Das Wort in der großen Zeile wechselt: „3 zurückgelegt“.
- **Gerätestatus** (einsatzbereit, defekt, Desinfektion, verbraucht) sind vier Zeilen in der Akte des Geräts. Danach steht zehn Minuten „Defekt gemeldet 1819. Rückgängig bis 1829“. Das gibt es heute und bleibt.
- **Weitergeben** (nur Bereitstellungsraum): Ziel, Menge, dann „Danach: hier 12, UHS Turnhalle 20“. Taste „8 weitergeben an UHS Turnhalle“. Heutiges Bild ist gut, nur die Taste wird konkreter.
- **Nachschub melden:** links Ankreuzliste, nur Knappes und Aufgebrauchtes angekreuzt, der Rest hinter „weiteres Material“. Rechts der fertige Satz: „UHS Turnhalle braucht 32 Verbandpäckchen, dringend“. Taste „Nachschub melden“. Am Handschuh-Gerät zwei Schritte: wählen, dann Satz prüfen.
- **Netz weg:** Entnehmen, Zurücklegen und Nachschub vormerkbar, Gerätestatus und Weitergeben gesperrt mit Grund. **Leer:** „Dieser Stelle ist kein Material zugewiesen.“ mit „Nachschub melden“.
- **Zeitlinie:** in der Liste letzte Bewegungen, beim Zählen keine.

---

## 6. Betreuungsstelle

**Seitenform:** Bestand, darüber eine Meldezeile.

**Aufgabe:** Wissen, wer da ist, Neue aufnehmen, die Belegung melden. Das macht eine Person am Eingang.

**Was heute bricht:** An jeder Zeile steht gelb „Fundort offen“, obwohl alle hier sind. Belegung und Registrierung liegen hinter zwei weiteren Reitern unter „Stelle“ (Doku `geraet-betreuungsstelle/betroffene.dunkel.png`, `GeraetBetreuungsstellePage.tsx`).

```
Belegung  84 von 120  |=======|---|   aus der Liste gezählt
   (nach Anzahl geführt:  gemeldet 1815     Jetzt [ 87 ]  [ Melden ])

Hier 84                          Suchen ________        ( Personen ) ( Haushalte )
  R-041  Beispiel, Eva     vegetarisch   H-004     hier seit 2 h 10
  R-044  Exempel, Paul                             hier seit 1 h 55
Weitergezogen 5                                                              >
---------------------------------------------------------------------------------
 Betreuungsstelle | Verlauf                                [[ Person aufnehmen ]]
```

| | nach Anzahl geführt | namentlich geführt | nach Haushalten |
| --- | --- | --- | --- |
| Meldezeile | Zahl eintippen, „Melden“ | gezählt, nicht änderbar: „84, aus der Liste gezählt“ | wie namentlich |
| Haupttaste | „Belegung melden“ | „Person aufnehmen“ | „Haushalt registrieren“ |
| Liste | letzte Meldungen | Personen | Haushalte, aufklappbar |

- Die Meldung schlägt die letzte Zahl vor, sendet aber erst nach dem Eintippen. Über der Kapazität steht „7 mehr als Plätze“ in Rot, das Senden bleibt möglich.
- **Bleibt:** Haushalt umbauen, Weitergezogen, Registrierliste drucken und bisherige Belegungsmeldungen mit Rücknahme (im Teil „Verlauf“). Eine freie Meldung an die Einsatzleitung hat dieses Gerät heute nicht.
- **Netz weg:** Aufnehmen und Belegung melden sind vormerkbar (`GeraetBetreuungsstellePage.tsx:101-106`). Haushalt umbauen: nicht geprüft, im Zweifel gesperrt. **Leer:** „Noch niemand registriert. Belegung zuletzt: noch keine Meldung.“
- **Zeitlinie:** Belegungsmeldungen als Zahlen, nie Namen.
- **Entfällt:** Reiter Belegung, Registrierung, Meldungen; „Fundort offen“.

---

## 7. Einsatzabschnitt

**Seitenform:** Handlung. Die Karte ist eine eigene Ansicht der Form Karte.

**Aufgabe:** Die Abschnittsleitung sieht neue Aufträge, bringt sie an ihre Einheiten und meldet Vollzug.

**Was heute bricht**
- Die Startseite beginnt mit Stammdaten in einer Spalte (`GeraetAbschnittPage.tsx:151`). Die Einheiten liegen darunter außer Sicht, offene Aufträge nennt die Seite nicht (Doku `geraet-einsatzabschnitt/abschnitt`).
- Jeder Auftrag trägt drei gleich starke Tasten und „0/1 quittiert“, obwohl dieses Gerät der einzige Empfänger ist (Doku `auftraege`).

```
Abschnitt Süd     Leitung Muster, Funkrufname Leitung Süd, Kanal 31        Angaben

Offen 2                                    | Einheiten 3        0/3/14//17
■ Befehl 3 der Einsatzleitung      1838    |  1. Betreuungszug   am Einsatzort
  Neuer Grenzverlauf an der Mühlstraße     |  Techn. Zug         auf Anfahrt
  [ Lesen und quittieren ]                 |  SEG San            am Einsatzort
■ Keller Schulstraße 4 leerpumpen   1831   |
  sofort, bis 1930                         |  2 auf der Karte ohne Ort
  [ Quittieren ]        Vollzug melden     |
□ Sandsäcke Mühlstraße    quittiert 1802   |
  [ Beginnen ]          Vollzug melden     |
Erledigt 4                             >   |
---------------------------------------------------------------------------------
 Abschnitt | Karte                                             [[ Melden ]]
```

- **Eine Taste je Auftrag**, sie wandert: „Quittieren“, „Beginnen“, „Vollzug melden“. „Vollzug melden“ steht zusätzlich immer als stiller zweiter Weg da, denn vieles ist beim ersten Hinsehen schon erledigt.
- **Unquittiert gefüllt, quittiert umrandet.** Offenes zuerst, dann nach Frist. „0/1 quittiert“ entfällt.
- **Quittieren eines Auftrags hat heute keinen Rückweg** und fragt deshalb nach; der Befehl hat einen und quittiert mit einem Druck (`auftraege/EmpfaengerQuittung.tsx:15-18`). Ziel ist ein Rückweg für beide, dann entfällt die Rückfrage. Bis dahin steht sie in der Zeile: „Für den Abschnitt Süd quittieren? Das bleibt so.“ mit „Empfang quittieren“ an anderer Stelle als „Quittieren“.
- **Vollzug melden** öffnet sich in der Zeile: Text freiwillig, Taste „Vollzug melden an die Einsatzleitung“. Damit ist es schon eine zweite Handlung.
- **Voller Text und Schema** stehen nach dem Antippen der Zeile. „Auftragsdetails (Schema)“ als eigene Taste entfällt.
- **Haupttaste** ist „Melden“, denn quittiert wird in der Zeile.
- **Angaben** (Auftrag, Grenzen, Bemerkung, Fernmeldemittel) klappen aus der Kopfzeile auf. Nichts davon fällt weg.
- **Karte:** füllt den Schirm statt `min(70dvh, 760px)` (`GeraetAbschnittKarte.tsx:200`). Unten eine Leiste „3 Einheiten, 2 Aufträge mit Ort“; Antippen einer Zeile fliegt dorthin. Liegen mehrere Dinge unter dem Finger, wählt der Mensch (HH9). Ohne Karte bleibt die Liste (NW6). Keine Haupttaste außer „Melden“.
- **Handschuh:** Einheiten rutschen unter die Aufträge. Eine Zeile zeigt dann „3 Einheiten, 0/3/14//17“.
- **Leer:** „Kein offener Auftrag.“ Die Einheiten rücken nach oben. **Netz weg:** Aufträge lesbar, Quittieren gesperrt: „Quittieren braucht Netz. Über Funk bestätigen.“ Melden vormerkbar.
- **Zeitlinie:** links Aufträge und Meldungen des Abschnitts, rechts Fristen.

---

## 8. Einheit am Handy

**Seitenform:** Handlung. Zwei Seiten werden eine.

**Aufgabe:** Unterwegs mit einem Daumen: Status setzen, Auftrag lesen, quittieren. Die andere Hand hält das Funkgerät.

**Was heute bricht**
- Der Status hat zwölf gleich große Felder in der Reihenfolge der Ziffern. Die Wechsel, die am häufigsten vorkommen dürften, stechen nicht heraus (Doku `geraet-einheit/status`). Sprechwünsche stehen dort neben Zuständen.
- Status und Auftrag liegen auf zwei Seiten. Auf der Auftragsseite passen kaum zwei Aufträge ins Bild (Doku `geraet-einheit/auftraege.dunkel.png`).

```
Betreuungsgruppe 1         verbunden   1842
Starkregen Musterstadt  ÜBUNG         Gerät
────────────────────────────────────────────
Status 3, auf Anfahrt       seit 1835
[[ 4   Am Einsatzort                      ]]
[ anderer Status ]

■ Keller Schulstraße 4 leerpumpen
  sofort, bis 1930, Abschnitt Süd
  [ Quittieren ]             Vollzug melden
□ Sandsäcke Mühlstraße       quittiert 1802
────────────────────────────────────────────
 Auftrag   |   Melden   |   Kontakte
```

- **Haupttaste** ist der wahrscheinlich nächste Status. Angeboten wird: von 1 oder 2 die 3, von 3 die 4, von 4 die 7 oder die 1, von 7 die 1 oder die 2. Bei zwei Angeboten sind beide Tasten gleich groß, keine ist heller. **Sonst gibt es kein Angebot**, dann ist die Auswahl offen: 8 heißt im Katalog „Bedingt einsatzbereit“, nicht „am Krankenhaus“ (`migrations/0008_fahrzeug_status.sql:25-34`), und die Organisation führt eigene Einträge ohne Ziffer wie „Suche“ und „Pause“ (Doku `geraet-einheit/status`). Hat sie einen Eintrag umgedeutet, muss sie das Angebot im Katalog abschalten können. Gesetzt wird nur durch Tippen.
- **Anderer Status** öffnet alle Einträge des Katalogs der Organisation, mit Ziffer und Wort. Sprechwünsche stehen getrennt darunter mit „über Funk drücken“, wenn der Katalog sie als Status führt. Nichts aus dem Katalog verschwindet.
- **Rücknahme:** „Status 4 um 1842. Rückgängig“ bleibt über der Taste stehen. Den Rückweg gibt es heute (LLH-1986, `GeraetStatusPage.tsx`), neu ist der feste Platz.
- **Einheit mit Fahrzeug:** Status ist nur Anzeige, der Satz nennt den Grund: „Den Status setzt das Fahrzeug.“ Dann ist „Quittieren“ des obersten Auftrags die Haupttaste.
- **Kein Status gesetzt:** „Noch kein Status“, alle Einträge offen, keiner hervorgehoben.
- **Mein Standort** bleibt Teil des Meldens (`StandortFeld.tsx:15-17`): eine Taste „Mein Standort dazu“, danach „auf 12 m genau, entfernen“. Einmal ermittelt, keine dauernde Ortung.
- **Netz weg:** Status und Quittieren gesperrt mit „Bitte über Funk melden“. Der Auftrag bleibt lesbar. Melden und Kontakte sind vormerkbar.
- **Leer:** „Kein Auftrag. Status 1, frei.“ **Neuer Auftrag:** kurze Vibration, Zeile oben, gefüllt.
- **Keine Zeitlinie.** Der Platz gehört Status und Auftrag.

**Kontakte** (Erfassung, darunter Liste)

```
Kontakt erfassen
Anlass   [Kreislauf][Wunde][Sturz][Hitze][…]
Maßnahme [Verband][Kühlen][Beobachten][…]
Ort      hier, auf 12 m genau    Text ______
────────────────────────────────────────────
[ RTW nötig ]   [ Zur Hilfsstelle Turnhalle ]
[[ Versorgt und entlassen                 ]]
```

- Drei Ausgänge, einer schließt ab. „RTW nötig“ ist nicht rot, denn Rot bedient nichts (LL6). Die Taste fragt an derselben Stelle einmal nach: „RTW hierher anfordern“.
- **RTW nie über die Warteschlange.** Ohne Netz ist die Taste gesperrt: „Ohne Netz: RTW über Funk anfordern.“ Die anderen zwei Ausgänge werden vorgemerkt.
- Liste darunter, Stände wie heute (`GeraetKontaktePage.tsx:46-66`): „1838 Wunde, entlassen“; „RTW offen bis 1830“ gelb; „RTW bestätigt 1826“ ruhig; nach der Frist rot und zuoberst **„Keine Bestätigung. RTW über Funk anfordern.“** Führt eine andere Stelle, steht das vom ersten Moment an da. Keine Namen, kein Alter (PD6).
- Der Standort kommt wie heute sofort beim Öffnen; misslingt er, bleibt das Textfeld.

---

## 9. Bereitstellungsraum

**Seitenform:** Tafel, dieselbe Spalte wie Paket Mittel, Ansicht 4, nur für den eigenen Raum.

**Aufgabe:** Wer kommt an, wer steht hier, wer muss los? Die Leitung des Raums steht am Eingang und bucht im Vorbeifahren.

**Was heute bricht:** Raumdaten und vier Kacheln stehen zuerst. „Keine Kraft abgerufen“ füllt eine große leere Fläche. Rechts liegt „Kräfte ohne BR“, obwohl dort selten jemand ankommt (Doku `geraet-bereitstellungsraum/raum`, `abgerufen.dunkel.png`).

```
Stadion Nord    0/3/17//20, 6 Fahrzeuge                                 Angaben

! Abgerufen: 2. SEG San nach Süd, Auftrag Erkundung      [ Ausrücken buchen ]

Steht hier 5                                 | Erwartet 2
  Betreuungsgruppe  2 h 10, wartet lange     |  KTW-Gruppe   2010
  RTW 83-4          25 min                   |  Techn. Zug   2045
---------------------------------------------------------------------------------
 Raum | Material                           Melden        [[ Eintreffen buchen ]]
```

- **Eintreffen buchen** (Erfassung): Feld „Wer ist da?“, darunter Erwartete, dann Kräfte ohne Raum, dann „‚Florian 44-1‘ unangemeldet buchen“. Ein Tipp bucht, die Liste bleibt offen für den Nächsten. Angaben zur Einheit und offene Nachforderungen bleiben in diesem Weg.
- **Neuer Abruf** ist gefüllt, bis jemand ihn antippt. Ohne Abruf entfällt der Teil ganz.
- **Austragen** ohne Abruf steht in der geöffneten Zeile, mit Rückgängig wie heute.
- **Geplanter Raum:** Haupttaste „In Betrieb nehmen“, danach „Eintreffen buchen“.
- **Fehlt am Gerät wie heute, mit Satz in der geöffneten Zeile:** „Abrufen, Verlegen und Stammdaten macht die Einsatzleitung.“
- **Netz weg:** Eintreffen vormerkbar, Ausrücken gesperrt mit Grund. **Leer:** „Noch niemand da. Erwartet: 2.“
- **Zeitlinie:** links Eintreffen und Ausrücken, rechts Erwartete. Der Verlauf klappt daraus auf.

---

## 10. Verpflegung

**Seitenform:** Handlung für die laufende Mahlzeit, danach die Zählfläche.

**Was heute bricht:** Drei gleiche Kacheln Bedarf, Ausgegeben, Fehlt. „Unterdeckung“ ist rot, auch wenn die Ausgabe gerade erst läuft. Je Mahlzeit stehen drei Tasten gleich stark (Doku `geraet-verpflegung/zeitfenster`).

```
Abendessen, läuft bis 2000
  39 von 81 ausgegeben   |=====|-----|     Sonderkost 4 von 9
  Noch ohne Ausgabe: 1. Betreuungszug 28, SEG San 6

Frühstück, 0700 bis 0900, 74 Portionen                                        >
Vergangene 3                                                                  >
---------------------------------------------------------------------------------
 Nachtragen     Fehlmenge melden                        [[ Ausgabe zählen ]]
```

- **Farbe wie Paket 06:** solange die Mahlzeit läuft neutral, danach gelb mit „51 nicht ausgegeben“, rot nur bei gemeldeter Fehlmenge.
- **Ausgabe zählen** öffnet die Fläche aus Paket Zeitpläne, Ansicht 6. Die Stelle steht fest.
- **Nachtragen** und **Fehlmenge melden** bleiben. Die Fehlmenge ist ein fertiger Satz mit Zahl.
- **Netz weg:** Zählen vormerkbar. Vorgemerktes zählt nicht in „39“. **Leer:** „Keine Mahlzeit geplant. Planung macht die Einsatzleitung.“
- **Zeitlinie:** auf dieser Seite die Mahlzeiten, auf der Zählfläche keine.

---

## 11. Melden (Abschnitt, Einheit, Bereitstellungsraum, Verpflegung, UHS-Laptop)

**Seitenform:** Erfassung als Bogen von unten, aus jeder Seite des Geräts erreichbar. Bei der Einheit bleibt es ein Ort in der Navigation, weil unten kein Platz für eine dritte Taste ist.

**Was heute bricht:** Art (Meldung, Lagemeldung) und Priorität (normal, dringend, sofort) sind zwei kleine Leisten, ihre Folge steht nirgends (`GeraetMeldungen.tsx:22-35`). Die Taste heißt „Erfassen“, die Meldung geht aber hinaus (`GeraetMeldungen.tsx:216-220`).

```
Melden an die Einsatzleitung                                        Schließen
Text ____________________________________________________________________
[ normal ] [ dringend ] [ sofort ]     sofort: löst in der Führung Alarm aus
[ ] als Lagemeldung, steht ab dem Senden in der Lage
------------------------------------------------------------------------
Zuletzt: 1815 „Wasser steigt an der Brücke“, gesendet             [[ Senden ]]
```

- **Die Folge der Priorität steht daneben**, bevor jemand sendet. Die Taste heißt „Als Sofortmeldung senden“, wenn sofort gewählt ist. Es bleiben die zwei Arten und drei Prioritäten von heute.
- **Eigene Meldungen** mit Nummer, Zeit und Stand „gesendet“ oder „vorgemerkt“ stehen im selben Bogen. Ein „bestätigt 1817“ wäre die wichtigste Rückmeldung; ob das Gerät diesen Stand bekommt, ist nicht geprüft. Zu ändern sind sie am Gerät nicht, eine Berichtigung ist eine neue Meldung.
- **Entwurf** bleibt beim Schließen. **Netz weg:** Taste heißt „Vormerken“; bei „sofort“ steht daneben „Dringendes zusätzlich über Funk“.
- **UHS-Tablet** meldet weiter nur über Nachschub und Ausfall am Material, die **Betreuungsstelle** nur ihre Belegung (siehe Frage im Schlussteil).

---

## 12. Lagemonitor

**Seitenform:** Anzeige.

**Aufgabe:** Wer im Raum aufblickt, weiß aus fünf Metern: Was ist offen, wo ist es, wie viele sind betroffen? Niemand bedient ihn.

**Was heute bricht**
- Die Alarme stehen in einer Zeile mit „+1“. Der verdeckte ist nicht zu erfahren, denn der Monitor hat keine Bedienung (Doku `lagemonitor/livebild.dunkel.png`).
- „8 / 5, überbelegt“ in Rot, während an derselben Stelle alle Plätze frei sind und acht warten (`crates/lifeline-fachmodule/src/lagemonitor.rs:850`, `lagemonitorFlaechen.ts:87-94`).
- SK I ist nur Rot, SK II bis IV sind farblos (`LagemonitorPage.tsx:399-409`). Die Fachfarbe fehlt, und Rot heißt zugleich Alarm.
- „Meldungen“ hat eine eigene breite Kachel, auch bei null. Die Fußzeile der Karte ist viel kleiner als die geforderten 28 px (`LagemonitorKarte.tsx:70-73`, am Bild abgelesen).
- Uhr und Datenstand stehen gleich groß nebeneinander und zeigen meist dieselbe Ziffernfolge.
- Der Prototyp (`app.js:195`) hat keine Karte. Das ist zu wenig, siehe Widerspruch.

**1920 × 1080**

```
Starkregen Musterstadt   ÜBUNG                                                    1842
=======================================================================================
■ Hilfsstelle Turnhalle: 8 warten, längste 3 h 10        |  Betroffene
■ 2 Sofortmeldungen offen                                |   37      davon 2 vermisst
■ 1 Bestätigung überfällig                               |  [SK I 3][SK II 9][SK III 14][SK IV 1]
und 1 weiterer Punkt                                     |  ungesichtet 4, unverletzt 3, tot 1, abgeschlossen 2
---------------------------------------------------------|
                                                         |  Kräfte
                                                         |   0/12/64//76    18 Einheiten
                     K A R T E                           |
                                                         |  Hilfsstellen
                                                         |  Turnhalle     0 von 5   8 warten
                                                         |  Marktplatz    4 von 6
---------------------------------------------------------------------------------------
1700 ─────────────── 1842 ●─────────── 1900 Lagebesprechung ────── 2000 Ablösung ──────
Stand 1842, verbunden                                                    Monitor ELW 1
```

- **Kein Kasten um etwas.** Eine Fuge trennt links und rechts, Abstand ordnet den Rest. Das schafft Platz für größere Schrift.
- **Oben links Sätze, höchstens drei**, in 40 px. Danach „und 1 weiterer Punkt“. Reihenfolge wie die Alarmzeile von Überblick und Lagebild, ein Kern für alle (ADR-0057). Ist nichts offen, steht dort „Nichts offen“ klein, und die Karte wächst nach oben.
- **Kein Satz ohne Quelle** (SF12). Heute liefert der Server die Zahlen der offenen und überfälligen Dinge (`crates/lifeline-fachmodule/src/lagemonitor.rs:295-316`), aber keine Wartezeit, kein Alter einer Sofortmeldung und keinen Pegelstand. Bis er Wartende liefert, heißt der erste Satz „Hilfsstelle Turnhalle: 8 vor Ort, 5 Plätze“.
- **Die Teile ergeben die Summe:** SK I bis IV, ungesichtet, unverletzt, tot und abgeschlossen, null fällt weg.
- **Gefüllt heißt unquittiert, umrandet quittiert.** Den Quittungsstand je Alarm liefert der Server dem Monitor heute nach der Durchsicht von `crates/lifeline-fachmodule/src/lagemonitor.rs` nicht; bis dahin sind alle Zeichen gefüllt.
- **Karte links groß**, ohne Zeile „Karte ohne …“. Stattdessen steht in der Karte in 28 px nur, was fehlt und wichtig ist: „Zeichen nicht geladen“.
- **Zahlen rechts** mindestens 72 px, Text mindestens 28 px (LL11). SK-Felder tragen die Fachfarben mit Wort und Ziffer und sind immer gefüllt.
- **Belegung mit derselben Rechnung wie die Seite der Stelle:** belegte Plätze, Plätze, Wartende getrennt. „Überbelegt“ steht erst da, wenn mehr Menschen auf Plätzen liegen als es Plätze gibt. Der Server muss dafür Wartende getrennt liefern.
- **Anstieg** bei SK I oder Sofortmeldungen: 60 s lang ein dicker heller Rand und „neu“, kein Blinken.
- **Linie:** links nur Zahlenereignisse (Anstieg SK I, Pegel, Stelle in Betrieb), rechts die nächsten drei Programmpunkte. ETB-Texte kommen nie hin, sie können Namen enthalten. Für die linke Seite fehlt heute die Serverangabe; bis dahin zeigt die Linie nur rechts und „jetzt“.
- **Stand älter als zwei Minuten:** Der ganze Schirm bekommt einen gelben Rand, und oben steht statt der Sätze zuerst „Stand 1829, seit 13 min keine neuen Daten“. Die Uhr läuft weiter. Heute wird nur ein Feld unten rot.
- **Umstände:** Menü nach 3 s Drücken auf die unterste Zeile, zu nach 30 s, mit Vollbild, Neu laden, Licht, Helligkeit, Gerät abmelden. „Anzeige starten“ bleibt, weil Vollbild einen Tipp braucht.

| Fall | Was sich ändert |
| --- | --- |
| Drohnenbild läuft | Livebild in 16 : 9 unter der Karte, mindestens 440 px hoch; Karte wird flacher |
| Sanitätsdienst | rechts oben „Hilfeleistungen“ statt „Betroffene“, mit denselben Zahlen wie heute |
| Modul ausgeblendet | der Teil fehlt, die übrigen rücken auf |
| ein Teil fällt aus | Name des Teils und „nicht verfügbar“, die anderen laufen weiter |
| mehr als sechs Hilfsstellen | sechs Zeilen, überbelegte und wartende zuerst, dann „und 3 weitere, niemand wartet“ |
| Bildschirm bleibt nicht wach | Satz in 28 px wie heute |
| noch keine Daten | „—“, nie 0 |

**Haupttaste:** keine, außer beim Start „Anzeige starten“. **Entfällt:** Kachelrahmen, Kachel „Meldungen“ (steht als Satz oben, bei null gar nicht), Kachel „Ablauf“ (jetzt Linie), Kartenfußzeile, doppelte Uhrzeit.

---

## 13. Zugang: Koppeln, Kopplung beendet, Helfer-Weichen

**Seitenform:** Zugang. Ganzer Schirm, eine Sache, große Schrift.

**Was heute bricht**
- Nach dem Koppeln sagt nichts, was das Gerät jetzt ist (`KoppelnPage.tsx`).
- „Kopplung beendet“ nennt weder Gerät noch Stelle noch Zeitpunkt (`KopplungBeendetPage.tsx:56-68`, Doku `kopplung-beendet`).
- Ohne Netz bietet dieselbe Seite „Neuen Code eingeben“ als Haupttaste an, obwohl die Kopplung vielleicht noch gilt (`:59-75`).
- Die Weiche zeigt immer iPhone und Android, auch wenn klar ist, welches Handy es ist (Rundgang `handy/010-helfer.png`).

**Koppeln**

```
Gerät koppeln                         Dieses Gerät ist jetzt
Code aus der Einsatzleitung            Tablet Eingang, UHS Turnhalle
                                       Starkregen Musterstadt  ÜBUNG
   [ A B C D ] – [ 1 2 3 4 ]           bis morgen 0600
                                       Wie wird es bedient?
Den Code zeigt die Einsatzleitung      [ Maus ] [ Hand ] [ Handschuh ]
unter „Zugang zum Einsatz“.            [ Tag ] [ Dämmerung ] [ Nacht ]
[[ Koppeln ]]                          [[ Loslegen ]]
```

- Der Code gilt einmal und zehn Minuten. Groß- und Kleinschreibung ist egal, Einfügen und QR-Adresse füllen beide Felder. Nach dem achten Zeichen springt der Fokus auf „Koppeln“, gesendet wird nicht von selbst.
- **Angemeldete Person:** ein Satz und eine Taste: „Du bist als S2 angemeldet. Abmelden und koppeln“. Heute sind das zwei Schritte. Abgemeldet wird weiterhin zuerst, damit keine Personensitzung zur Gerätesitzung wird. Liegt noch Nichtübertragenes da, nennt der Satz die Zahl und fragt nach.
- **Bestehende Kopplung:** „Ist jetzt Tablet Eingang. Ein neuer Code ersetzt das.“
- **Falscher Code:** Grund am Feld, die Eingabe bleibt stehen. Der Satz unterscheidet nicht zwischen falsch, benutzt und abgelaufen. Das ist Absicht, sonst ließe sich raten.
- **Netz weg:** „Koppeln braucht Verbindung zum Server“, Taste gesperrt.
- **Lagemonitor:** zweiter Schirm fragt keine Größe, nur Licht, dann „Anzeige starten“.

**Kopplung beendet**

```
Tablet Eingang, UHS Turnhalle
Die Kopplung ist beendet, seit 1757.
! 3 Einträge sind noch nicht übertragen. Sie bleiben auf diesem Gerät
  und lassen sich nach dem nächsten Koppeln ansehen.
[[ Neuen Code eingeben ]]        Erneut prüfen
```

- Name und Stelle müsste sich das Gerät dafür merken. Nach einem Widerruf sind das keine Personendaten, aber Angaben zum Einsatz; Einsatzname deshalb nicht zeigen. „Seit“ ist der Zeitpunkt, zu dem das Gerät es bemerkt hat. Der Grund (abgelaufen, widerrufen) kommt nur dazu, wenn der Server ihn nennt.
- **Ohne Netz** eigene Überschrift „Keine Verbindung“, Haupttaste „Erneut prüfen“, der Code ist der zweite Weg. Geprüft wird weiter von selbst.

**Helfer-Weichen** (`/helfer`, `/helfer-org`)

```
Als Helfer dabei sein
[[ In Lifeline Helfer öffnen ]]
Code  K7M2-94QX     kopieren
Noch keine App?   App für dieses iPhone laden,  danach den QR-Code noch einmal scannen
                  Android          Anleitung
```

- Das eigene System steht zuerst, das andere bleibt als Verweis. Ist das System nicht sicher, stehen beide gleich da.
- Ohne Code: „Hier fehlt der Code. Den QR-Code noch einmal scannen.“ Keine Taste, die ins Leere führt.
- Organisationsweiche: dieselbe Form, zusätzlich Serveradresse und Organisationscode zum Kopieren wie heute.

---

## 14. Was die nativen Helfer-Apps übernehmen

Die Apps `ios/Helfer` und `android/helfer` bleiben eigene Apps mit eigenem Aufbau. Übernommen werden Bedeutung und Gesicht, nicht die Führungsansichten.

**Was heute abweicht**
- Bedienung und Lage teilen sich Farben: Ein Hauptknopf kann blau, grün oder rot sein (`ios/Helfer/App/Gestaltung/Bausteine.swift:14-31`). „Komme“ ist grün (`AlarmSeite.swift:110`), „Abbrechen“ und „Ich bin raus“ sind rot (`WartetSeite.swift:75`, `AngemeldetSeite.swift:117`), obwohl nichts brennt.
- Grün steht außerdem für „Ortung an“ und „übermittelt“ (`HelferAktivitaet.swift:86-90`, `SichtungSeiten.swift:765`). Auf einer Seite mit SK III ist das zweideutig.
- Etiketten in Großbuchstaben, ein Raster im Hintergrund, Systemglas ab iOS 26 (`Bausteine.swift:78-131, 134-150`).
- „ÜBUNG“ steht nur im Namen des Einsatzes, nicht als eigene Marke (Doku `helfer-anmelden`).

**Farbe**

| Rolle | Tag | Dunkel (Dämmerung) | wofür in der App |
| --- | --- | --- | --- |
| Raum, Blatt | `#ffffff`, `#edf1f8` | `#101d33`, `#1a2b47` | Grund, Flächen; Raster entfällt |
| Text, Nebentext | `#0e1b30`, `#36445b` | `#f1f5fb`, `#b9c7dc` | |
| Taste, Schrift darauf | `#173058`, `#ffffff` | `#f1f5fb`, `#101d33` | „Ich bin dabei“, „Annehmen“, „Komme“, „Patient sichten“ |
| Rot | `#a31c13` | `#ff7a6b` | Alarm, sofort, „nicht zugestellt“, „Ortung unterbrochen“ |
| Gelb | `#ffcf40`, Text `#664600` | `#f0c24a` | wartet, vorgemerkt, Hinweis zu Rechten |
| SK I bis IV, tot | feste Werte der Tokens | gleich | nur Sichtung |

- **Grün fällt außer für SK III weg.** „Ortung an“ ist ein ruhiger Zustand mit Zeichen und Wort. „Komme“ ist die helle Haupttaste, „Komme später“ und „Komme nicht“ haben nur eine Unterkante.
- **Rot fällt an Tasten weg.** „Ich bin raus“, „Ablehnen“ und „Abmelden“ sind stille Tasten mit Rückfrage, wie heute.
- **Drei Lichter:** Beide Systeme kennen nur hell und dunkel. Hell wird Tag, dunkel wird Dämmerung. Nacht ist ein Schalter in der App, „Dunkler für die Nacht“. Die Tokenquelle erzeugt heute nur Paare (`scripts/design/tokens-nativ.mjs`) und braucht einen dritten Satz Werte.

**Form**
- Unterkante von 2 pt an allem, was man drücken kann. Genau eine helle Haupttaste je Seite, unten über dem Rand des Systems.
- Radius bleibt 0. Systemglas fällt für Tasten und Karten weg, weil der Kontrast darauf vom Hintergrund abhängt. Leisten und Blätter des Systems bleiben, wie das System sie zeichnet.
- Haupttaste mindestens 60 pt, Sichtungsflächen und Alarmantworten mindestens 72 pt mit 16 pt Abstand. Eine Stufe „Handschuh“ gibt es in der App nicht; diese Seiten sind immer so groß.
- „ÜBUNG“ als Marke neben dem Einsatz, auf jeder Seite, im Sperrbildschirm und in der Live-Aktivität. Die Helfer-Routen liefern dafür heute kein erkennbares Feld (Suche in `src/routes/helfer.rs`, `helfer_geraet.rs`, `helfer_alarm.rs`), der Server müsste es ergänzen.

**Schrift**
- DINish wird in beide Apps gebündelt, mit Lizenzdatei. Heute zeigen sie Systemschrift, es liegt keine Schriftdatei in den Apps (`ios/Helfer/Gemeinsam/Thema.swift:117-121`, `android/helfer/…/ui/Thema.kt:153-155`). Die Größen folgen weiter der Einstellung des Systems (Dynamic Type, `sp`).
- Stufen 14, 16, 20, 28, 44 statt sieben eigener. Großbuchstaben-Etiketten werden Überschriften in 16 halbfett. Zahlen stehen in Ziffern gleicher Breite derselben Schrift, die Schreibmaschinenschrift entfällt außer beim Code.
- Mitteilungen, Sperrbildschirm und Dynamic Island behalten die Systemschrift, wo das System sie vorgibt.

**Aufbau, zwei Änderungen**
- **Zuhause:** „Patient sichten“ rückt über die Alarmierung, wenn ein Einsatz läuft. Heute steht es darunter (Doku `sichtung-helfer-app`).
- **Zeiten** erscheinen in der App als 18:42, in der Führungssicht als 1842. Vorschlag: Helfende behalten den Doppelpunkt, weil sie die Schreibweise der Stäbe nicht üben. Das ist eine bewusste Abweichung.

**Was die Hauptanwendung von den Apps lernt:** große Sichtungsflächen in voller Farbe mit Wort, das Ergebnis als Zähler je Kategorie, und die Alarmseite mit drei Antworten ohne weiteres Beiwerk.

**Bleibt unberührt:** Ortung und ihre Rechte, Empfang, Pagerton, kritische Mitteilungen, Texte im gemeinsamen Kern, Reihenfolge der Seiten bis zum Beitritt, Seite über dem Sperrbildschirm ohne Inhalt, Du-Ansprache. Der Wechsel trifft alle Testbilder und die Bilder der Kapitel `helfer-*`; sie müssen neu entstehen. Die beiden Hüllen-Apps mit ihren wenigen eigenen Seiten sollten im selben Zug folgen, sonst wechselt das Gesicht beim Öffnen.

---

## Ausdrücklich entfallen oder verlegt

| Heute | Künftig |
| --- | --- |
| Reiter „Aufnahme“ (UHS, Betreuungsstelle) | Haupttaste; `/geraet/:id/aufnahme` und `/betroffene/aufnahme` öffnen die Erfassung |
| Reiter „Grundriss“ | Teil von „Hilfsstelle“, Darstellung „Plan“; Adresse bleibt |
| Reiter „Melden“ (außer Einheit) | Taste der Hülle; `/melden` öffnet den Bogen |
| UHS-Laptop: Plätze, Material (lesend) | Startseite, Ort „Material“ |
| Betreuungsstelle: Belegung, Registrierung | Meldezeile und Liste der Startseite |
| Abschnitt: eigene Seite Aufträge | Startseite des Abschnitts; Adresse bleibt |
| Einheit: eigene Seite Status | Startseite der Einheit; Adresse bleibt |
| „Auftragsdetails (Schema)“, „0/1 quittiert“ | Zeile antippen; entfällt |
| „Kräfte ohne BR“ als Dauerspalte | erscheint in „Eintreffen buchen“ |
| Gerätemenü | Bogen „Gerät“ mit allen Einträgen |
| Restzeit der Kopplung im Kopf | Bogen „Gerät“, im Kopf erst in der letzten Stunde |
| „Werte behalten“ | „Aufnehmen, dann nächster“ |
| Monitor: Kacheln Meldungen und Ablauf | Satz oben links, Linie unten |

## Was der Server dafür können müsste

1. Lagemonitor: belegte Plätze und Wartende getrennt, längste Wartezeit, je Alarm der Quittungsstand, Zahlenereignisse für die Linie.
2. Zeitlinie am Gerät: Ereignisse nur der eigenen Stelle, ohne Namen. Jede neue Fähigkeit braucht einen Eintrag in der Routenliste der Geräte und einen Test (`crates/lifeline-fachmodule/src/geraet/mod.rs`).
3. Kopplung: Grund des Endes, falls er gezeigt werden soll.
4. Helfer-Apps: Einsatzart für die Marke „ÜBUNG“.
5. Aufträge: Quittung zurücknehmen, wie beim Befehl.

## Wo Richtung und Seitenformen nicht tragen

1. **„Zeitlinie auf jeder Einsatzseite“** trägt am Handy, am Handschuh, beim Zählen und beim Aufnehmen nicht. Unten gehört dort die Taste hin. Am Gerät entfällt auch die Schnellerfassung ins ETB, weil Geräte kein ETB schreiben.
2. **„Gefüllt unquittiert, umrandet quittiert“** gilt nicht für Sichtung und nicht für Plätze. SK ist immer gefüllt.
3. **Der Lagemonitor im Prototyp** ohne Karte verliert die Antwort auf „Wo ist es?“, die alle im Raum gemeinsam brauchen. Handlung oben, Karte darunter.
4. **Eine Taste, die weiterwandert**, ist mit Handschuh gefährlich. Sie braucht eine kurze Sperre nach dem Druck. Das fehlt in der Richtung.
5. **Drei Lichter** passen nicht zu den Systemen der Handys, die nur zwei kennen. Und „Suche als erster Weg“ gilt am Gerät nicht: Es hat keine Sprungpalette und sieht nur die eigene Stelle.

## Offene Fragen an den Inhaber

1. Sollen UHS-Tablet und Betreuungsstelle frei an die Einsatzleitung melden dürfen? Heute gehen dort nur Nachschub und Ausfall beziehungsweise die Belegung. Vorschlag: ja, mit demselben Bogen wie am Laptop, weil am Eingang oft nur das Tablet steht. Bis zur Antwort fehlt „Melden“ dort; die Skizzen in 1 und 2 zeigen den Vorschlag.
2. Bekommt die Helfer-App dieselbe Schrift und dieselbe Dämmerung wie die Führungssicht, oder soll sie bewusst wie eine gewöhnliche App des Handys aussehen? Vorschlag: dieselbe.

## Nicht geprüft

- Kein Bild vorhanden: Kontakte der Einheit, Karte des Abschnitts, „Melden“ der Einheit, Registrierung und Druck am Gerät der Betreuungsstelle, Suche beim Eintreffen, frühere Kopplung, Geräte ohne Netz, Monitor mit Ablauf, als Sanitätsdienst und mit veraltetem Stand. Dort nur Code gelesen.
- Handschuh nur an Patientenliste und Nachschub gesehen. Alle Maße und Zeitgrenzen dieses Entwurfs sind gesetzt, kein Gerät hat sie gezeigt.
- Welche Vorgänge am Gerät ohne Netz im Einzelnen vormerkbar sind, ist für Material, Eintreffen, Ausgabe, Meldung, Kontakt, Aufnahme, Belegung und medizinische Einträge belegt, für den Rest nicht.
- Angebot der Status bei der Einheit: aus der Startliste des Katalogs abgeleitet, nicht gemessen und nicht mit Einsatzkräften besprochen.
- Der Aufbau des Monitors ist nicht auf den Pixel gerechnet. Ob 40 px für die Sätze und sechs Hilfsstellen zusammen passen, muss ein Bild zeigen.
- DINish: Unterscheidung von 0 und O, 1 und l im Kopplungscode, Lesbarkeit aus der Ferne.
- Scannen des QR-Codes mit der Kamera im Browser wurde nicht geprüft und deshalb nicht entworfen; es bleibt bei der Kamera des Handys.
- Die Bilder der Helfer-Apps stammen aus der Anwenderdoku; beide Apps wurden nicht gestartet.

## Gegenprüfung

- Geprüft: 25 Belege am Code, 4 Bilder (`livebild`, `patienten`, `status`, `handschuh`). Alle stimmen bis auf „Meldungen 0“ (das Bild zeigt 2).
- Berichtigt: Statusangebot (7 nach 8 war falsch), rote Taste „RTW nötig“, fehlender Stand „RTW über Funk“, stiller Verfall der Aufnahme nach 30 Minuten.
- Berichtigt: Sätze am Lagemonitor ohne Quelle im Server, Zahlen ohne „tot“ und „unverletzt“, Farbe der Verpflegung gegen Paket 06.
- Ergänzt: zwei Geräte zugleich, stornierte Sache, Verbindung im Kopf am Handy.
- Modern ist: zwei Seiten werden eine (Hilfsstelle, Einheit), Zuweisen in zwei Tipps. Blass bleibt „Stelle“ am Laptop, das ist der alte Inhalt in weniger Reitern.
- Zweifel: Die Zwei-Sekunden-Sperre nach dem Druck bremst beim Eintreffen in Reihe. Dort muss jede Zeile ihre eigene Sperre haben.
