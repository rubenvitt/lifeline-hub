# 14 Verwaltung

## Kern

1. Die erste Seite sagt nicht „so viel ist da“, sondern was fehlt, wartet, gestört ist oder bald abläuft, je mit einer Taste.
2. Aus 34 Menüeinträgen in einer Spalte werden sieben Bereiche mit höchstens neun Zeilen. Eine Suche findet jede Angabe.
3. Fahrzeuge, Personal, Material, Benutzer: Liste links, Akte rechts. Wert antippen, ändern, „Übernehmen“. Kein Dialog.
4. Alle Vorgaben der Organisation stehen auf einer Seite. Jede Zeile sagt, ob sie vom Üblichen abweicht, und kann zurück.
5. Alles, was mit fremden Systemen spricht, steht in einer Liste mit Richtung und Zustand. Gestörtes steht oben.
6. Die Archivakte zeigt den Weg vom Abschluss bis zur Löschung als Linie: wo der Einsatz steht, was als Nächstes geschieht.

Entwurf, kein Produktcode. Grundlage: Bilder eines Rundgangs durch die laufende App (118 Seiten, je Führungswagen und Handy; nicht im Repo) (Nummern unten), `docs/anwender/bilder/`,
die Kapitel unter `docs/anwender/kapitel/` und der Code. Pfade ohne Präfix liegen unter `frontend/src/`. Namen und Zahlen in
den Skizzen sind Beispiele. Lesart wie in 03 und 05: `[[Taste]]` ist die eine Haupttaste, `[Taste]` jede andere, `_Wert_` lässt
sich am Ort ändern, `›` öffnet.

## Was für alle Seiten gilt

**Wer und wann.** Eine Person mit System-Admin, am Schreibtisch, Wochen vor dem Einsatz. Zweiter Fall: jemand steht im
Führungswagen und muss in zwei Minuten ein Konto anlegen, ein Helfergerät freischalten oder ein Fahrzeug nachtragen. Der
erste Fall bestimmt die Dichte, der zweite die Wege.

**Was heute bricht.** 34 Einträge stehen in einer Seitenleiste, in Touch-Größe rund 1 400 px hoch, sie rollt in sich
(`admin/adminNav.tsx`, `admin/AdminLayout.tsx:61`). „Stammdaten“ hat allein 21. Die Sprungpalette kennt nur „Stammdaten“,
„Administration“ und „Benutzerverwaltung“ (`command-palette/befehle.ts:810 ff.`). Anlegen geht auf drei Arten: Schnellzeile
oben (Kataloge), Schnellzeile unter der Tabelle (Stichworte, Bild 101), Knopf mit Dialog (übrige). Bearbeiten ebenso: Dialog,
eigene Seite mit Speicherleiste, sofort wirkendes Feld, ⋮-Menü. Auf der Fahrzeugliste stehen acht rote Tasten „Außer Dienst
nehmen“ untereinander (Bild 073), obwohl das umkehrbar ist.

### Neue Ordnung

Der Kopf ist der aus Paket 15: Bildmarke, Einsätze, Karte, Planungen, Verwaltung und „Zurück zu Starkregen Musterstadt“, wenn man
von dort kam. Die sieben Bereiche stehen in der Zeile darunter. Links im Bereich steht ein kurzes Verzeichnis; hat ein Bereich nur
eine Seite, entfällt es.

| Bereich | Seiten | heute |
| --- | --- | --- |
| **Stand** | Übersicht, Üben | Übersicht, Demo-Daten |
| **Kräfte und Mittel** | Fahrzeuge, Personal, Material, Einheiten-Vorlagen, Externe Stellen | dieselben fünf aus Stammdaten |
| **Listen** | Einsatz anlegen, Status, Qualifikationen, Einheitstypen, ETB-Bausteine, Sprechgruppen, Zeichenbegriffe, Schichtmodelle, Verpflegungsplan | elf: Stichworte und Einsatz-Vorlagen auf einer Seite, Fahrzeug- und Personal-Status auf einer Seite |
| **Menschen und Rechte** | Benutzer, Einsatzrollen, Führungsfunktionen, Helfergeräte, Zugangsprotokoll | dieselben fünf aus drei Gruppen |
| **Vorgaben** | eine Seite | Organisation, Anzeige, Einsatz-Vorgaben, Unterkunft |
| **Technik** | Verbindungen, Instanzkopplung, Karten, Anmeldewege | Anbindungen, Instanzkopplung, Online-Quellen, Offline-Karten, Anmeldeverfahren |
| **Archiv** | eine Seite mit Akten | Aufbewahrung, Archiv-Schlüssel |

Aus 34 Einträgen werden 27 Seiten, nie mehr als neun nebeneinander.

```
Rechner
 [Marke]  Einsätze   Karte   Planungen   Verwaltung                          Zurück zu Starkregen Musterstadt     Suchen  ⌘K
 Stand 3   Kräfte und Mittel   Listen   Menschen und Rechte 2   Vorgaben   Technik 1   Archiv
 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 Benutzer            …
 Einsatzrollen
 Führungsfunktionen
 Helfergeräte    2
 Zugangsprotokoll

Handy
 Verwaltung                      Suchen
 Stand                      3 offen  ›
 Kräfte und Mittel                   ›
 Listen                              ›      … darunter die Seiten des Bereichs, dann die Seite. Zurück oben links.
 Einsätze    Karte    Planungen    Verwaltung      (unten fest, Paket 15)
```

- **Zahlen** an den Bereichen heißen: Hier wartet etwas auf eine Person. Der Bestand steht nie dort. Quelle ist dieselbe Liste wie auf
  der Übersicht (MP6), heute trägt nur „Helfergeräte“ eine solche Zahl.
- **Suche** ist dieselbe Befehlszeile wie im Einsatz. Sie findet Seiten, einzelne Angaben („Einheit meldet sich alle“), Fahrzeuge, Personen,
  Konten und Handlungen („Benutzer anlegen“). Alle 27 Seiten und die Angaben der Seite „Vorgaben“ kommen hinein.
- **Adressen.** Alle heutigen Adressen führen auf die neue Stelle, bis zur Zeile (TE7). Die Altwege `/benutzer` und
  `/stammdaten` bleiben (`App.tsx:515-560`). Wo Texte auf „Stammdaten“ verweisen, ändert sich der Text mit.

### Ändern, Beenden, Rechte

- **Ändern:** Wert antippen, Feld geht an derselben Stelle auf, `[Übernehmen]` oder Eingabetaste, Esc verwirft. Danach steht an der
  Zeile „geändert 1412, Rückgängig“. Keine Speicherleiste. Mehrere offene Felder einer Akte übernimmt eine Taste gemeinsam:
  „3 Änderungen übernehmen“. Wer mit offenen Feldern geht, findet sie wieder; ein Hinweis an der Zeile nennt sie (SF4). Ausgenommen sind
  Passwörter, Schlüssel und Codes: Sie werden nie abgelegt. Abmelden räumt den Rest, der Hinweis sagt es (TE4).
- **Zwei Personen:** Hat jemand den Wert inzwischen geändert, steht der fremde Wert daneben: `[Meine übernehmen]` `[Andere behalten]`
  (MP1). **Voraussetzung:** Kataloge und Org-Einstellungen schreiben heute alle Felder auf einmal (`stammdaten/KatalogVerwaltung.tsx`
  um Zeile 250, `pages/einstellungen/orgEinstellungenForm.ts:13`). Es braucht einen Schreibweg je Feld mit Vergleich des alten Werts,
  ebenso für die Reihenfolge einer Liste. Vorher darf keine Seite je Angabe schreiben: Sie überschriebe still die Arbeit der anderen.
- **Beenden** ist überall der letzte Abschnitt der Akte. Umkehrbares (außer Dienst, ausschalten, deaktivieren) wirkt sofort und
  zeigt Rückgängig (SF1). Unumkehrbares (löschen, widerrufen, Schlüssel entfernen) nennt die Folge und braucht eine zweite
  Handlung mit dem genauen Namen (SF2). Rot ist nichts davon. ⋮-Menü und Aktionsspalte entfallen.
- **Rechte.** Schreiben darf der System-Admin. Die Führungskraft der Organisation liest: Werte ohne Unterkante, oben ein Satz „Du
  liest mit. Ändern kann ein System-Admin.“ Benutzer, Zugangsprotokoll und Archiv sieht sie nicht; die Bereiche nennen das, statt
  zu fehlen. Server-Sachen (Karten, Anmeldewege, Speicherplätze) ändert nur der Betreiber, der Grund steht an der Zeile.
- **Demo-Daten** tragen in jeder Liste weiter das Wort „Demo“ hinter dem Namen (Bild 073) und stehen hinter den echten (UE3).
- **Vom Hub.** Kommt ein Wert vom Hub, steht oben einmal „Geführt am Hub FüKW Nord. Hier nur lesen.“ und an gemischten Listen je
  Zeile „vom Hub“ (heute `instanz/herkunft.tsx`). Der Satz nennt, was hier trotzdem änderbar ist.

### Zustände, soweit unten nichts anderes steht

| Zustand | Verhalten |
| --- | --- |
| lädt | Kopf, Verzeichnis und Überschrift stehen. Zahlen als „—“, ruhige Platzhalter ohne Bewegung |
| leer | Ein Satz, wofür die Liste gut ist und was ohne sie geschieht, dazu der Weg hinein |
| Suche ohne Treffer | „Nichts passt zu ‚rtw nord‘“ und `[Filter lösen]` |
| Netz weg | Oben „Kein Netz. Stand 1408. Ändern geht wieder mit Verbindung.“ Die Unterkanten verschwinden. Ob Verwaltungsseiten ohne Netz überhaupt einen Stand halten: nicht geprüft; sonst steht „Ohne Netz nicht verfügbar“ statt leer |
| ausgefallen | Grund am Ort und `[Erneut laden]`; der Rest der Seite bleibt |
| viele Einträge | Ab 100 Zeilen wird nur Sichtbares gezeichnet, Zahl und Suche stehen oben |

**Zeitlinie.** Die Verwaltung gehört zu keinem Einsatz. Deshalb steht hier unten keine Einsatz-Zeitlinie und keine
Schnellerfassung; ein Eintrag hätte kein Ziel. Zeit erscheint an zwei Stellen, wo sie etwas sagt: „Läuft ab“ auf der Übersicht
und der Weg des Einsatzes in der Archivakte.

**Hand und Handschuh.** Auf dem Tablet gelten Zeilen von 48 px. Mit Handschuh ist die Verwaltung zum Lesen da, oben steht „Ändern
mit Hand oder Maus“. Drei Handlungen gehen auch dann in 72 px, weil sie am Einsatzort vorkommen: Helfergerät freischalten,
QR-Code der Organisation zeigen, Fahrzeug außer Dienst nehmen und zurück.

---

## 1 Stand (Übersicht)

**Form:** Handlung. **Aufgabe:** Bin ich vorbereitet, und was muss ich heute tun? Der Admin beim Öffnen, die Führungskraft vor der
Saison oder vor einer Übung.

**Was heute bricht.** Die Seite zählt fünf Dinge und lässt den Rest leer (Bild 013, `admin/BereitschaftUebersicht.tsx`). Jede Zeile
nennt ihren Namen zweimal, links und als Verweis. Sie schweigt zu allem, was wirklich dringend sein kann: gestörter Adapter,
wartendes Helfergerät, ablaufender Zugang, fehlender Archiv-Schlüssel, zum Prüfen liegende Personaldaten, Fahrzeug-Status ohne
Zeitachsen-Ereignis. Diese Hinweise gibt es, aber jeder nur auf seiner Unterseite. Umgekehrt steht die Warnung zum Datenträger
auf jeder Seite der Verwaltung und nimmt am Handy rund ein Achtel des Schirms (`admin/DatentraegerWarnung.tsx`, Bilder handy 013 ff.).

```
Stand der Verwaltung                                                                    Mittwoch 23.12., 1412

 Für einen Einsatz fehlt: eine weitere Person mit Konto.

 Jetzt
 ▌Datenträger der Sicherungen ist unverschlüsselt                  /var/lib/lifeline/backup         [ Ansehen ]
 ▌1 weitere Person braucht ein Konto                               Sonst gibt es keine Vertretung   [[ Benutzer anlegen ]]

 Wartet auf dich
  2 Helfergeräte beantragt                   ältestes seit 21.12.                                   [ Ansehen ]
  Neue Personaldaten aus „Helferverwaltung“  abgerufen heute 0610                                   [ Prüfen ]

 Gestört
 ▌Adapter „Mailserver“                       seit 0935, 4 Versuche, nächster 1420                   [ Ansehen ]

 Läuft ab
  heute ──── 31.12. ─────────────── 14.01. ────────────────────────────── 28.02. ──
             Zugang „Lagemonitor“   Frist Einsatz E-2017-0002              Einwurf „OsmAnd RTW 1“

 Bestand
  Benutzer 1 fehlt    Fahrzeuge 24    Personal 61    Einheiten-Vorlagen 6    Einsatz-Vorlagen 0 empfohlen
  dazu aus Demo-Daten: 8 Fahrzeuge, 14 Personen
```

- **Haupttaste:** genau eine, an der obersten Zeile, die für einen Einsatz fehlt. Fehlt nichts, steht oben „Bereit für einen
  Einsatz.“ und keine Zeile hat eine helle Taste.
- **Reihenfolge:** fehlt, wartet, gestört, läuft ab, Bestand. Leere Blöcke fallen weg. Bei „alles gut“ bleiben Satz und Bestand.
- **Rechnung bleibt:** Pflicht sind zwei Benutzer und Fahrzeuge oder Personal, empfohlen die Vorlagen; Demo-Daten zählen nicht mit
  (`admin/bereitschaft.ts`).
- **Warnung zum Datenträger:** nur für den Betreiber, volle Fassung nur hier (Ort, Pfad, Befund, Grund). Auf den übrigen Seiten der Verwaltung bleibt die
  Zahl an „Stand“ mit Warnzeichen. Sie lässt sich weiter nicht wegdrücken. Seiten warten nicht mehr auf den Befund, bevor sie
  etwas zeigen; das war nötig, damit der Kasten nichts verschiebt, und ohne Kasten entfällt der Grund.
- **Ändern an der Sache:** nur springen. Freischalten geht hier nur bei genau einem Gerät, mit Name und Gerät in der Zeile; sonst wäre es blind.
- **Zustände.** Kein Recht: Die Führungskraft sieht Satz und Bestand, bei Benutzern „nur für System-Admins“, dazu Gestörtes ohne
  Tasten. Quelle ausgefallen: dieser Block nennt es, die anderen bleiben; „Bereit“ steht dann nicht da. Viele Einträge: je Block fünf
  Zeilen, dann „noch 7 ›“.
- **Handy:** dieselben Blöcke untereinander. „Läuft ab“ wird zur Liste mit Datum vorn.
- **Voraussetzung:** Der Server liefert heute nur Zahlen des Bestands (`src/routes/verwaltung.rs:44`). Die Blöcke brauchen eine
  gemeinsame Antwort, sonst lädt die Seite aus acht Quellen.

## 2 Bestand mit Akte: Fahrzeuge, Personal, Material, Externe Stellen

**Form:** Bestand, rechts die Akte. **Aufgabe:** Den Stamm pflegen, bevor ihn ein Einsatz braucht. Der Admin nach einer Beschaffung,
nach dem Jahreswechsel, oder unterwegs für ein einzelnes nachgemeldetes Fahrzeug.

**Was heute bricht.** Aus der Liste führt „Bearbeiten“ auf eine eigene Seite, zurück verliert man die Stelle (`stammdaten/FahrzeugDetailPage.tsx`).
Material und Externe Stellen nutzen dafür einen Dialog. Jede Zeile trägt zwei Tasten, eine rot. „in Dienst“ ist grün, obwohl es der
Normalfall ist (Bild 073). Am Handy rollt die Tabelle quer, die Spalte Typ ist angeschnitten (handy 073).

```
Fahrzeuge 24    _Suchen: typ, träger, kennzeichen_     alle 24   ohne OPTA 3   ohne Einheit 5   außer Dienst 1
                                                                        [ Aus Datei einlesen ]  [[ Fahrzeug anlegen ]]
 Funkrufname         Typ      Träger        Stärke     Kennzeichen   │ Florian Musterstadt 1-83-1
 ─────────────────────────────────────────────────────────────────── │ KTW, DRK Musterstadt                   ✕
 Florian … 1-83-1    KTW      DRK Musterst. 0/0/2//2   MS-RK 831   ◀ │
 Florian … 1-83-2    KTW      DRK Musterst. 0/0/2//2   MS-RK 832     │ Funkrufname      _Florian Musterstadt 1-83-1_
 Florian … 1-11-1    ELW 1    DRK Musterst. 1/0/2//3   MS-RK 111     │ Typ              _KTW_
 Florian … 1-19-1    MTW      Stadt         0/1/7//8   MS-MT 19      │ Träger           _DRK Musterstadt_
   außer Dienst seit 02.12.                                          │ Kennzeichen      _MS-RK 831_
                                                                     │ Stärke           _0/0/2//2_
 + weiteres Fahrzeug: _Funkrufname_                                  │ Tragen           _1_
                                                                     │ Sonder-/Wegerecht _ja_
                                                                     │
                                                                     │ Funk             OPTA _…_   FMS-ISSI _fehlt_
                                                                     │ Standort         _Wache Süd_
                                                                     │ Bemerkung        _keine_
                                                                     │
                                                                     │ Steht in         SEG Transport ›  Betreuungszug ›
                                                                     │
                                                                     │ Beenden          [ Außer Dienst nehmen ]
```

- **Haupttaste:** „Fahrzeug anlegen“ (Person, Material, Stelle). Sie öffnet eine leere Akte rechts; Pflicht ist nur der Name. Wer
  mehrere anlegt, nutzt die leere Zeile am Ende: Name, Eingabetaste, nächste Zeile.
- **Direkt an der Sache:** jede Angabe der Akte, am Rechner auch jede Zelle der Liste (Eingabetaste öffnet, Tab geht weiter). Mehrere
  Zeilen markieren und Typ, Träger, Standort oder Dienst gemeinsam setzen, mit einem gemeinsamen Rückgängig.
- **Fragenleiste** nennt Lücken, die im Einsatz stören, nicht jede Verteilung. Ein Druck filtert, der Filter steht im Suchfeld.
- **„Steht in“** zeigt die Einheiten-Vorlagen (heute `VorlagenPaneel`). Außer Dienst nehmen nennt vorher, wo das Fahrzeug bleibt:
  „Steht in 2 Vorlagen. Laufende Einsätze behalten den Stand von heute.“
- **Außer Dienst** steht am Ende der Liste, gedämpft, mit Datum. Zurück geht es an derselben Stelle.
- **Zustände.** Leer: „Noch keine Fahrzeuge. Ohne Fahrzeuge oder Personal lässt sich kein Einsatz aufstellen.“ mit beiden Wegen
  (anlegen, einlesen). Vom Hub: Einlesen und Anlegen nennen „Am Hub pflegen“. Viele: ab 100 siehe oben, Personal über 500 nur mit Suche
  sinnvoll; die Seite öffnet dann mit dem Cursor im Suchfeld.
- **Handy:** Zeile mit Funkrufname groß, darunter Typ und Stärke. Antippen öffnet die Akte als Seite. Kein Quer-Rollen (HH8).

**Abweichungen**

| Liste | Spalten | Akte zusätzlich | Fragenleiste | Besonderes |
| --- | --- | --- | --- | --- |
| Personal | Name, Personalnummer, Qualifikationen, Stärke-Position, Träger | Telefon, Konto mit Sprung, Bemerkung, Steht in | ohne Qualifikation, ohne Konto, ohne Telefon | Telefon ist anrufbar; „Konto anlegen“ führt mit Name vorbelegt zu den Benutzern |
| Material | Bezeichnung, Kategorie, Art, Bestandsnummer, Träger | Standort, Bemerkung, Steht in | Gerät ohne Bestandsnummer | Lehnt der Server die Art „Gerät“ ab, weil es in einem Einsatz zweimal steht, steht der Grund am Feld, mit Sprung zu Einsatz oder Vorlage |
| Externe Stellen | Bezeichnung, Art, Ort, Rufnummer, Funkrufname | Fachrichtungen, erreichbar per E-Mail, Fax, Matrix, Threema | nicht zustellbar | „Zuständige Leitstelle“ steht als eine Angabe über der Liste und gilt für alle Einsätze. Kein passender Adapter: der Weg nennt es und springt zu „Verbindungen“ |

**Entfällt oder wandert.** Die Detailseiten für Fahrzeug und Person bleiben als Adresse und öffnen die Liste mit der Akte. Dialoge für
Material und Externe Stelle werden Akten. Spalte „Status“ entfällt, „außer Dienst“ steht in der Zeile. Alle Felder bleiben.
Die Wahl der Spalten und das Sortieren im Kopf bleiben (Bild 073). Material geht außer Dienst wie Fahrzeuge. Eine Externe Stelle wird
deaktiviert; ist sie die zuständige Leitstelle, fragt es nach, weil die Markierung entfällt (`stammdaten/ExterneStellenTab.tsx:319`).

### 2a Einlesen und Prüfen

**Form:** Erfassung, eigene Seite statt Dialog. **Aufgabe:** Eine Datei oder einen abgerufenen Stand mit dem Bestand abgleichen,
ohne etwas zu verdoppeln. Selten, dann mit vielen Zeilen (`stammdaten/StammdatenEinlesen.tsx`, `StammdatenVorschauAnsicht.tsx`).

```
Personal einlesen     aus „helfer.xlsx“, Herkunft _Helferverwaltung_                              [ Andere Datei ]
 48 unverändert     9 neu     4 geändert     2 brauchen deine Entscheidung     3 Spalten nicht gelesen ›
 ▌Zeile 17  Beispiel, Kim   passt zu zwei Personen    ( Beispiel, Kim  P-114 )  ( Beispiel, Kim  P-207 )  ( Neu )  ( Auslassen )
 ▌Zeile 31  Muster, Alex    Personalnummer weicht ab  hier P-031, Datei P-131     ( Bestand behalten )  ( Datei übernehmen )
  Zeile 5   Probe, Toni     neu                                                                     _auslassen_
                                                                              [[ 9 anlegen, 4 ändern ]]
```

Zuerst stehen die Zeilen, die eine Wahl brauchen. Die Taste nennt Zahlen und ist gesperrt mit „Noch 2 Entscheidungen“. Es gilt weiter
alles oder nichts, gelöscht wird nie etwas. Kommt inzwischen ein neuerer Stand: Satz oben, „Neuen Stand prüfen“, nichts ist übernommen.
Am Handy steht je Entscheidung eine Karte untereinander; gedacht ist der Weg für den Schreibtisch.

Liegt ein abgerufener Stand bereit, steht über der Personalliste und am Adapter eine Zeile: „Personaldaten aus Helferverwaltung von 0610 zum
Prüfen“, „Prüfen“ (heute `stammdaten/SchnappschussHinweis.tsx`, nur für die Administration). Mehrere Stände stehen untereinander, der
neueste oben. Nach dem Übernehmen verschwindet die Zeile, das Ergebnis bleibt auf der Seite stehen. Nachgetragen beim Abgleich.

## 3 Einheiten-Vorlage

**Form:** Bestand als Baum, rechts die Akte, die hier breiter ist als sonst. **Aufgabe:** Einen Zug so aufschreiben, wie er ausrückt,
damit er im Einsatz mit einem Griff steht. Der Admin mit einer Person aus der Einheit, einmal im Jahr.

**Was heute bricht.** Die Detailseite ist 1 792 px hoch und hat zwei Speicherwege: Kopf, Zeichen und Soll hinter der Speicherleiste,
Fahrzeuge, Besetzung und Material wirken sofort (Bild 092, `stammdaten/EinheitVorlageDetailPage.tsx`). Wer auf welchem Fahrzeug
sitzt, steht als Auswahlfeld in jeder Personenzeile, nicht als Bild. Das Soll ist in der Liste abgeschnitten (Bild 075).

```
Einheiten-Vorlagen 6            │ [Zeichen]  _SEG Transport_          Gruppe, unter _Einsatzzug_     Funk _Rotkreuz 1-60_
 Einsatzzug        1/3/22//26   │ Soll _1/2/9//12_    mit Stammbesetzung 1/2/7//10, es fehlen 2      fehlt: 1 Notfallsanitäter
   SEG Transport    1/2/9//12 ◀ │ ──────────────────────────────────────────────────────────────────────────────────
   SEG Betreuung     0/1/8//9   │ Florian … 1-83-1  KTW          Florian … 1-83-2  KTW         ohne Fahrzeug
 Führungstrupp      1/1/2//4    │  Beispiel, Kim   GF             Probe, Toni     RS            Muster, Alex   Helfer
                                │  Muster, Eda     RS             _+ Person_                    _+ Person_
 + Vorlage: _Name_              │  Trage 1, Notfallrucksack 2     Trage 1                       Zelt SG 30  1
                                │  _+ Material_                   _+ Material_                  _+ Material_
                                │ _+ Fahrzeug_
                                │ ──────────────────────────────────────────────────────────────────────────────────
                                │ Untereinheiten: keine   _+ Untereinheit_       Bemerkung _keine_       Beenden ›
```

- **Haupttaste:** „Vorlage anlegen“ im Baum. In der offenen Akte gibt es keine helle Taste, jede Angabe übernimmt sich selbst.
- **Direkt an der Sache:** Eine Person oder ein Gerät liegt in der Spalte ihres Fahrzeugs. Umsetzen: antippen, „nach …“ wählen; Ziehen ist
  der zweite Weg (BT4). Position (Führer, Unterführer, Mannschaft) und Menge stehen in der Zeile. Neue Fahrzeuge, Personen und Material
  lassen sich wie heute beim Suchen anlegen.
- **Soll gegen Stamm** rechnet mit: Stärke und geforderte Qualifikationen, je mit dem, was fehlt. Im Baum steht nur die Stärke, der Rest
  in der Akte.
- **Taktisches Zeichen:** Antippen öffnet Fachaufgabe und Organisation mit Vorschau. Es wird nie eingefärbt (FS4).
- **Beenden:** Vorlage ausschalten (umkehrbar). Einsätze behalten, was sie übernommen haben.
- **Zustände.** Leer: „Mit einer Vorlage steht eine ganze Einheit in einem Griff im Einsatz.“ Lädt: Baum zuerst. Viele: Baum klappt je Zug.
  Handy: Baum, dann Akte als Seite, Fahrzeuge untereinander; ändern geht, bauen besser am Rechner.
- **Entfällt:** nur die Speicherleiste. Alle Felder und Paneele der heutigen Seite sind oben untergebracht.

## 4 Listen mit Reihenfolge

**Form:** Bestand, einfache Liste, Akte nur wo ein Eintrag mehr als drei Angaben hat. **Aufgabe:** Wörter und Regeln festlegen, die im
Einsatz zur Wahl stehen. Der Admin beim Einrichten, danach selten.

**Was heute bricht.** Dieselbe Sache wird je Liste anders bedient (oben). Die Reihenfolge ist eine Zahl: 10, 20, 30, eingeklappt unter
„Weitere Angaben“. Sie entscheidet aber mehr, als sie sagt: Der erste Status „gebunden“ ist der Anfangsstatus jeder neuen Disposition
(`docs/anwender/kapitel/stammdaten.md`, „Was die Angaben eines Status bewirken“). Ausgeschaltete Kataloge verschwinden aus der Liste,
der Server liefert nur aktive (`crates/lifeline-fachmodule/src/fahrzeug/status_repo.rs:46`, `crates/lifeline-fachmodule/src/einheit/typ_repo.rs:79`), ein Weg zurück fehlt in der Oberfläche.
Die Farbe ist ein Hex-Feld.

```
Status                                                                         [ Fahrzeuge | Personal ]
 ▌Kein Status meldet „alarmiert“ oder „eingetroffen“ an die Kräfte-Zeitachse.                [ Zuordnen ]

 In dieser Reihenfolge stehen sie im Einsatz zur Wahl.
     FMS  Bezeichnung              zählt als          Zeitachse
 ⠿    2   _Einsatzbereit Wache_    _verfügbar_        _nichts_
 ⠿    3   _Auf Anfahrt_            _gebunden_         _Alarmierung_      gilt für neue Fahrzeuge im Einsatz
 ⠿    4   _Am Einsatzort_          _gebunden_         _Eintreffen_
 ⠿    6   _Nicht einsatzbereit_    _nicht verfügbar_  _nichts_
     + _neuer Status_

 Ausgeschaltet 1   _In Werkstatt_   [ Einschalten ]
```

- **Haupttaste:** keine. Angelegt wird in der leeren Zeile am Ende; ein neuer Eintrag steht hinten und ändert den Anfangsstatus nicht.
- **Reihenfolge:** am Griff ziehen oder „nach oben / nach unten“ mit Taste und in der Zeile. Verschiebt das den Anfangsstatus, sagt es die
  Zeile vor dem Übernehmen: „Neue Fahrzeuge starten dann mit ‚Am Einsatzort‘.“ Die Zahl bleibt innen, niemand sieht sie.
- **Farbe** ist eine kleine feste Auswahl, kein Hex. Rot und Gelb der Lage und die SK-Farben fehlen darin (Widerspruch 4).
- **Ausschalten** wirkt sofort mit Rückgängig, die Zeile rückt nach unten. „Benutzt in …“ steht daneben, wo der Server es weiß.
  **Voraussetzung:** Die Kataloge müssen ausgeschaltete Einträge auf Wunsch liefern und wieder einschalten.
- **„Label“** heißt überall „Bezeichnung“ (FS9).
- **Zustände.** Leer: je Liste ein Satz, was ohne sie geschieht. Vom Hub: Griffe und Unterkanten fehlen. Handy: Bezeichnung und eine
  Angabe, Rest in der Akte.

**Abweichungen**

| Seite | Angaben je Eintrag | Beenden | Besonderes |
| --- | --- | --- | --- |
| Status, Fahrzeuge | FMS-Ziffer, Bezeichnung, zählt als, Zeitachse, Farbe | ausschalten | Hinweis oben, solange kein Status die Zeitachse bedient (`zeitachseMarke.tsx`) |
| Status, Personal | Bezeichnung, zählt als, Zeitachse, Farbe, Pause im Schichtplan | ausschalten | „Pause“ trägt höchstens einer; Umsetzen nennt den bisherigen |
| Qualifikationen | Bezeichnung, schließt ein | ausschalten | Ketten stehen eingerückt: Notfallsanitäter, darunter Rettungssanitäter, darunter Sanitäter; Kreise sind nicht wählbar |
| Einheitstypen | Bezeichnung, Soll-Stärke, geforderte Qualifikationen | ausschalten | Soll als Satz: „mindestens 1 Notfallsanitäter, 2 Rettungssanitäter“ |
| ETB-Bausteine | Bezeichnung, Text, Typ, Meldeweg, Veranlassung | ausschalten | Akte zeigt den Eintrag, wie er im ETB steht; Platzhalter werden angeboten statt getippt |
| Sprechgruppen | Bezeichnung, TMO oder DMO, Netz, Sicherheit, Hinweis | ausschalten | gruppiert nach TMO und DMO |
| Zeichenbegriffe | Zeichen, Kürzel, Name, Suchwörter, Beschreibung | löschen mit Rückfrage | groß das Zeichen; „zeichnet nicht“ steht oben; Vorlage aus dem Katalog bleibt |
| Schichtmodelle | Bezeichnung, Schichtlänge oder Wechselzeiten, Mindestdauer, Vorwarnung, Planungsvorlauf | löschen mit Rückfrage, laufende Einsätze behalten ihre Kopie | Regel als Balken über 24 Stunden; höchstens eines trägt „gilt, wenn nichts anderes gewählt ist“, das lässt sich auch aufheben |
| Verpflegungsplan | Bezeichnung, von, bis, Art | ausschalten | Mahlzeiten liegen auf einer Tageslinie, Lücken und Überschneidungen sieht man |

### 4a Einsatz anlegen (Stichworte und Einsatz-Vorlagen)

**Form:** Bestand, einfache Liste. **Aufgabe:** Vorher festlegen, womit ein neuer Einsatz beginnt.

Beides beantwortet eine Frage: Was sieht, wer einen Einsatz mit diesem Stichwort anlegt? Heute sind es zwei Seiten, und die Stichworte
sind eine lange Spalte aus Auswahlfeldern, die Neuanlage liegt unter dem Rand (Bild 101, `stammdaten/StichworteTab.tsx`).

```
Einsatz anlegen                                                                     [[ Vorlage anlegen ]]
 Vorlage            zeigt                      Art           Schichtmodell    Stichworte
 _Großbrand_        27 von 34 Modulen ›        _Realeinsatz_  _Wechsel 12 h_   B3  B4  B5   _+_
 _Sanitätsdienst_   19 von 34 Modulen ›        _Sanitätsd._   _keins_          SAN          _+_
 ohne Vorlage       alle Module                                                H1  H2  THL  _+ Stichwort_
```

Ein Stichwort gehört in eine Zeile; antippen heißt umhängen, umbenennen gibt es heute nicht und bleibt so, löschen steht in seiner
kleinen Akte mit Rückfrage. Die Akte der Vorlage zeigt die Module nach Bereichen; nicht abwählbare nennen ihren Grund. Vorlage
löschen nennt die Stichworte, die danach ohne Vorlage sind.

## 5 Benutzer

**Form:** Bestand mit Akte. **Aufgabe:** Jemand braucht Zugang, hat ein Gerät verloren oder darf nicht mehr hinein. Oft eilig, oft am
Telefon, manchmal im Einsatz. Nur System-Admins.

**Was heute bricht.** Alles liegt hinter dem ⋮-Menü und in sieben Fenstern: anlegen, bearbeiten, Anmeldungen, Passkeys, deaktivieren,
letzte Person mit „Zugriff verwalten“, zweiter Faktor (`pages/BenutzerPage.tsx:545-862`). „Einmalpasswort vergeben“, der häufigste Notfall, steckt im Dialog „Bearbeiten“. Bei „Telefon
verloren“ braucht es drei Wege nacheinander. Der Spaltenkopf bricht zu „AKTIONE N“ (Bild 014).

```
Benutzer 14    _Suchen_    alle 14   wartet auf Freischaltung 1   ohne zweiten Faktor 6   deaktiviert 2
                                                                                        [[ Benutzer anlegen ]]
 Name                Verwaltung     Organisation          │ Beispiel, Kim                 k.beispiel
 ──────────────────────────────────────────────────────── │ Verwaltung     _keine_        keine Verwaltung
 ▌Neu, Robin         wartet auf Freischaltung             │ Organisation   _Führungskraft_  legt Einsätze an, liest jeden
 Beispiel, Kim       keine          Führungskraft      ◀  │ Meldet sich an mit   Passwort, 2 Passkeys, zweiter Faktor
 Muster, Alex        System-Admin   keine                 │ Angemeldet     2 Geräte     iPhone, zuletzt 1402   [Abmelden]
 Probe, Toni         keine          keine                 │                             Rechner Wache, gestern [Abmelden]
                                                          │ Person         Beispiel, Kim  P-114 ›
                                                          │ Kommt nicht hinein   [ Einmalpasswort ]  [ Zweiten Faktor zurücksetzen ]
                                                          │ Gerät verloren       [ Überall abmelden ]  [ Passkeys entfernen ]
                                                          │ Beenden              [ Konto deaktivieren ]
```

- **Haupttaste:** „Benutzer anlegen“. Eine leere Akte fragt Name, Benutzername und beide Rollen. Das erste Passwort erzeugt künftig
  der Server und zeigt es einmal (heute tippt es der Admin); selbst vorgeben bleibt als zweiter Weg.
- **Geordnet nach Anlass**, nicht nach Technik: „Kommt nicht hinein“, „Gerät verloren“, „Beenden“. Jede Taste sagt ihre Folge darunter:
  „Das alte Passwort gilt sofort nicht mehr, 2 Geräte werden abgemeldet.“ Einmalpasswort, zweiter Faktor und Passkeys lassen sich nicht
  zurücknehmen und brauchen eine zweite Handlung mit dem Namen des Kontos.
- **Einmal sichtbar:** Das Einmalpasswort steht groß in der Akte, in Vierergruppen, mit Kopieren und „Nur jetzt sichtbar“. Die Akte lässt
  sich erst mit „Notiert“ schließen.
- **Gesperrtes nennt Grund am Ort** (BT6): eigenes Konto, letzter System-Admin, meldet sich über SSO an, vom Hub.
- **Deaktivieren** wirkt sofort und lässt sich zurücknehmen; die Anmeldungen bleiben beendet. Ist die Person in einem laufenden Einsatz die
  letzte mit „Zugriff verwalten“, fragt es nach und nennt die Einsätze.
- **Neues SSO-Konto:** Die wartende Zeile steht oben und trägt „Freischalten“.
- **Zustände.** Leer gibt es nicht. Kein Recht: der Bereich sagt „Benutzer verwaltet ein System-Admin“. Netz weg: nichts davon geht, der Satz
  nennt es zuerst. Handy: Akte als Seite, „Kommt nicht hinein“ und „Gerät verloren“ stehen über den Rollen.
- **Entfällt:** ⋮-Menü und alle sieben Fenster, jede Funktion steht in der Akte. „Ohne zweiten Faktor“ als Filter ist neu; der Server liefert es je
  Konto (`totp_aktiviert`, `api/types.generated.ts:1915`).

## 6 Einsatzrollen

**Form:** Akte mit Vergleich. **Aufgabe:** Festlegen, was „S2 Lage“ in einem Einsatz darf. Der Admin beim Einrichten und nach einer neuen
Version mit neuen Rechten.

**Was heute bricht.** 32 Module mal drei Kästchen, dazu zwölf Einzelrechte: 2 115 px am Rechner, 2 562 px am Handy (Bild 117). Auch eine
mitgelieferte Rolle zeigt die ganze Tafel aus gesperrten Häkchen. Zwei Rollen lassen sich nicht vergleichen, dabei ist das die
eigentliche Frage. Lesen, Erfassen und Schreiben sind drei Kästchen für eine Stufe.

```
Einsatzrollen                                                                                    [[ Rolle anlegen ]]
 Einsatzverwaltung   darf alles                                │ _S2 Lage_       _schreibt die Lage, liest den Rest_
 Führungspersonal    schreibt überall, gehört zur Führung      │ vergeben in 2 laufenden Einsätzen ›
 Mitarbeit           erfasst Meldungen, Chat, ETB, Dokumente   │ verglichen mit _Beobachter_        [ nur Unterschiede 5 | alle 44 ]
 Beobachter          liest nur                                 │
 ─ eigene                                                      │ Module                nichts  lesen  erfassen  schreiben
 S2 Lage             schreibt 4 Module, 1 Recht           ◀    │ Lage          6                               gemischt ›
 S6 Fernmelder       2 neue Rechte                             │   Lagekarte                                   ( schreiben )  war lesen
                                                               │   Lagebild                    ( lesen )
                                                               │ Kommunikation 5               ( lesen )
                                                               │ Rechte am Einsatz
                                                               │   Zur Führung gehören         _ja_   war nein
                                                               │
                                                               │ Gilt sofort in 2 laufenden Einsätzen.   [ 2 Änderungen übernehmen ]
```

- **Haupttaste:** „Rolle anlegen“. Sie fragt „ausgehend von …“ und ersetzt damit „Kopieren“.
- **Direkt an der Sache:** je Modul ein Wert auf einer Leiter mit vier Stufen; ein Druck auf die Zeile eines Bereichs setzt alle seine Module.
  „Erfassen“ steht nur dort, wo es das gibt (Meldungen, Chat, ETB, Dokumente).
- **Mitgelieferte Rollen** zeigen einen Satz und auf Wunsch den Vergleich. Keine gesperrte Tafel mehr.
- **Rechte wirken gemeinsam:** Anders als sonst sammelt die Akte die Änderungen, weil eine halbe Rolle in laufenden Einsätzen schaden kann.
  Über der Taste stehen die betroffenen Einsätze.
- **Neue Rechte** nach einem Update stehen oben in der Rolle, mit „So lassen“ (heute „Bestätigen“). Unbekannte Rechte bleiben sichtbar.
- **Abgelehnt:** „Danach verwaltet in laufenden Einsätzen niemand mehr den Zugriff“ steht an der Zeile „Zugriff verwalten“.
- **Beenden:** löschen mit Rückfrage; ist die Rolle vergeben, nennt die Akte die Einsätze mit Sprung zum Zugang.
- **Zustände.** Kein Recht: nur Sätze und Vergleich. Handy: Bereiche zugeklappt, Unterschiede zuerst; die Leiter liegt unter dem Modulnamen.
  Die gewählte Rolle bleibt in der Adresse (`?rolle=`), der Vergleich kommt dazu.

## 7 Führungsfunktionen

**Form:** Bestand, einfache Liste. **Aufgabe:** Eigene Namen für EL, S1 bis S6 und weitere Funktionen. Einmal beim Einrichten
(`stammdaten/FuehrungsfunktionenTab.tsx`, Bild 116: Liste links, sonst leere Fläche).

```
 EL    _Einsatzleiter_
 S1    _Personal_                  bei uns: „Personal und Innendienst“, _zurück zu Personal_
 S7    PSNV                        _eingeschaltet_
```

Keine Haupttaste. Name antippen, leer heißt wie mitgeliefert. S7 bleibt schaltbar. Der Code ist fest und steht vorn. Vom Hub: nur lesen.
Handy gleich.

## 8 Helfergeräte

**Form:** Handlung, darunter Bestand. **Aufgabe:** Wer steht vor mir und will hinein? Der Admin beim Helferabend oder am Einsatzort,
oft mit dem Handy in der Hand. Danach selten: Gruppen für den Alarm.

**Was heute bricht.** Anträge, Bestand, Gesperrte, QR-Code und Gruppen sind fünf Paneele untereinander (`stammdaten/HelferGeraeteTab.tsx`,
`HelferGruppenPaneel.tsx`). Dass ein Gerät ohne Gruppe nie alarmiert wird, steht erst weiter unten und klein in der Spalte.

```
Helfergeräte                                                                          [ QR-Code zeigen ]
 Wartet
 ▌Beispiel, Kim    iPhone 15    beantragt 1405     Gruppe _SEG Transport_      [ Ablehnen ]  [[ Freischalten ]]
  Muster, Alex     Pixel 8      beantragt 1408     Gruppe _wählen_             [ Ablehnen ]  [ Freischalten ]

 Freigeschaltet 41     wird nie alarmiert 3 (ohne Gruppe)     länger als 90 Tage nicht gesehen 5     gesperrt 1
 SEG Transport 12 ›    SEG Betreuung 18 ›    Führung 8 ›    ohne Gruppe 3 ›         _+ Gruppe_
```

- **Haupttaste:** „Freischalten“ am ältesten Antrag. Die Gruppe wird in der Zeile gewählt, ohne Fenster. Freischalten ohne Gruppe geht, die
  Zeile sagt dann „wird nie alarmiert“.
- **QR-Code** geht auf den ganzen Schirm, groß genug zum Abfotografieren, mit Adresse und Org-Code zum Tippen. Dort auch drucken,
  ersetzen und widerrufen; die letzten zwei nennen „Gedruckte Codes gelten dann nicht mehr“ und brauchen die zweite Handlung.
- **„Länger als 90 Tage“** ist ein Vorschlag, heute steht nur „zuletzt gesehen“ in der Spalte.
- **Akte des Geräts:** Name, Gerät, Gruppen, zuletzt gesehen. Sperren mit Rückgängig, wieder freischalten, entfernen mit Rückfrage.
- **Gruppen** sind Überschriften der Liste: umbenennen am Ort, löschen in der Gruppe mit der Zahl der Geräte, die dann ohne Gruppe sind.
- **Zustände.** Leer: „Noch keine Helfergeräte.“ und der QR-Code als Haupttaste. Handschuh: Freischalten und QR-Code gehen, der Rest liest.
  Netz weg: wartende Anträge mit Stand, Freischalten gesperrt.

## 9 Vorgaben (Organisation, Anzeige, Einsätze, Module, Unterkunft)

**Form:** Einrichtung, dieselbe Seite wie „Einrichtung“ im Einsatz (Paket 03, Abschnitt 8), eine Ebene höher. **Aufgabe:** Festlegen, was in
jedem Einsatz gilt, solange niemand dort etwas anderes sagt. Der Admin beim Einrichten, danach auf Zuruf („die Einheiten sollen sich öfter melden“).

**Was heute bricht.** Vier Seiten, zusammen am Handy über 13 000 px hoch: Einsatz-Vorgaben 6 612, Unterkunft 6 584 (Bilder 120, 118).
Auf den Einsatz-Vorgaben gibt es zwei Speicherwege, die Module wirken sofort, alles andere erst über die Leiste unten
(`pages/einstellungen/EinsatzDefaults.tsx`). Menü und Überschrift heißen verschieden: „Anzeige“ und „Anzeige-Konventionen“. Man sieht nicht,
was die Organisation geändert hat und was nur die Vorgabe des Systems ist.

```
Vorgaben            _Suchen: frist, zeitzone, zelt_                       [ alle 118 | nur geänderte 9 ]
 Organisation     1 │ Fristen im Einsatz
 Anzeige          1 │   Meldung bestätigen bis     _5 min_      wie mitgeliefert
 Fristen          2 │   Einheit meldet sich alle   _45 min_     geändert, _zurück zu 60 min_
 Nummern          0 │   Auftrag quittieren bis     _keine_      wie mitgeliefert
 ETB von selbst   0 │   Bereitstellungsraum        _120 min_    wie mitgeliefert
 Aufbewahrung     3 │
 Ortung           0 │ Aufbewahrung
 Helfer-App       0 │   Einsatz aufbewahren        _3 650 Tage_  danach gesperrt, 30 Tage Karenz, dann geschwärzt
 Module           2 │   Rest endgültig löschen     _15 Jahre nach Abschluss_   ▌kürzer löscht endgültig
 Unterkunft       0 │   Behandlungsdaten           _10 Jahre_    Grund: _Berufsordnung_
```

*(Die Zahl 118 in der Skizze ist ein Beispiel, die Angaben sind nicht gezählt.)*

- **Haupttaste:** keine in Ruhe. An der offenen Angabe steht „Übernehmen“. Darunter, für wen es gilt: „Gilt in allen Einsätzen ohne eigenen
  Wert, auch in 2 laufenden.“ Bei der Einsatznummer: „Gilt für neue Einsätze.“
- **Rückfrage** nur, wo die Wirkung nicht umkehrbar ist oder etwas bestätigt: kürzere Frist bis zur endgültigen Löschung (nennt, wie viele Einsätze es
  trifft; Zahl braucht der Server), Ortung einschalten (Einwilligung oder Betriebsvereinbarung), fremde Kartendienste im eigenen Netz.
- **Endgültig löschen** zählt ab Abschluss, nicht ab Schwärzung, und wartet auf den letzten Archivblock (`pages/einstellungen/EinsatzDefaults.tsx`).
- **Module** sind Zeilen wie alle anderen: Name, „sichtbar“ oder „ausgeblendet“, „frei“ oder benötigte Rolle. Einsatzdaten und Einstellungen
  lassen sich nicht ausblenden, der Grund steht dabei.
- **Unterkunft:** rund 40 Richtwerte (Schlafen, Sanitär, Gesundheit, Ver- und Entsorgung, Verpflegung, Zelte SG 20 bis SG 50) als
  Gruppen. Die Zelte sind eine kleine Tabelle: Zeile je Zelt, Spalte je Maß. Die Quelle steht auf Tippen statt in jeder Zeile; „Annahme, keine
  Quelle“ bleibt sichtbar.
- **Organisation:** Name, Logo (hochladen, ersetzen, entfernen mit Rückfrage), Organisation im taktischen Zeichen mit Vorschau. Das Logo zeigt eine
  kleine Druckseite als Vorschau.
- **Anzeige:** Zeitzone, Zeitdarstellung, Einheiten, Koordinaten, PZC-Liste, Ortsdienst, Fremdebenen im eigenen Netz. Neben jedem Format steht
  ein Beispiel mit der Zeit von jetzt.
- **Zustände.** Vom Hub: ein Satz oben, nur Ortsdienst und Fremdebenen behalten ihre Unterkante. Ohne Treffer: „Nichts gefunden. Vorgaben eines
  einzelnen Einsatzes stehen dort unter Einrichtung.“ Handy: Verzeichnis als Aufklappliste oben, eine Angabe je Zeile. Vorsichtung in der
  Helfer-App, Datenkategorien mit Rechtsgrundlage und alle Präfixe bleiben, sie sind je eine Zeile.
- **Zusammengelegt:** Organisation, Anzeige, Einsatz-Vorgaben, Unterkunft. Jede alte Adresse öffnet die Seite an ihrem Abschnitt.

## 10 Verbindungen (Zugänge, Einwurf, Adapter)

**Form:** Bestand mit Akte. **Aufgabe:** Läuft die Verbindung zu Leitstelle, Mail, Fax, Helferverwaltung? Der Admin beim Einrichten und immer,
wenn jemand sagt „es kommt nichts an“.

**Was heute bricht.** Drei Paneele mit drei Tasten „anlegen“, geordnet nach Bauart statt nach Zweck (Bild 122,
`pages/einstellungen/Anbindungen.tsx`, `EinwurfZugaenge.tsx`, `AdapterPaneel.tsx`). Wer einen Alarm der Leitstelle anbinden will, muss wissen, dass
das Recht dazu in der Anbindung wirkungslos ist und ein „Einwurf-Zugang“ gebraucht wird. Ein gestörter Adapter steht im dritten Paneel.

```
Verbindungen 9     alle 9   gestört 1   aus 2   läuft bald ab 1                         [[ Verbindung anlegen ]]
 ▌Mailserver            wir senden         gestört seit 0935, nächster Versuch 1420       │ Mailserver
  Helferverwaltung      wir holen          0610, neue Personaldaten zum Prüfen            │ gestört seit 0935, 4 Versuche
  Suchlage              wir holen          läuft, zuletzt vor 5 s                         │ „Anmeldung abgelehnt (535)“
  BOSWatch              wird eingeworfen   zuletzt gestern 1822                           │ [ Verbindung prüfen ] [ Anhalten ]
  Lagemonitor Halle     liest bei uns      läuft ab 31.12.                                │ ─ Einstellungen
  Einsatzbuch           liest bei uns      zuletzt 1410, Webhook 2 offen                  │ Server  _mail.example_  Port _587_
  Threema Gateway       wir senden         aus                                            │ Passwort   gesetzt 02.12. _ersetzen_
                                                                                          │ ─ Verlauf
                                                                                          │ 1405 535  1350 535  0935 535  0930 gut
```

- **Haupttaste:** „Verbindung anlegen“. Erste Frage: **Was soll geschehen?** „Alarme annehmen“, „Positionen annehmen“, „Texte annehmen“, „Lage
  nach außen geben“, „Nachrichten verschicken“ (Mail, Matrix, Threema, Fax), „Daten abholen“ (Personal, Veranstaltungen, Drohnenbild),
  „Lageberichte vorformulieren“. Die Bauart ergibt sich daraus und steht klein dabei.
- **Vier Richtungen**, in Worten statt Pfeilen: wir holen, wir senden, wird eingeworfen, liest bei uns.
- **Direkt an der Sache:** Name, Ablauf, Rechte (je Recht ein Satz, der technische Name klein dahinter), Einstellungen je Angabe.
  Rechte ohne Wirkung stehen nicht mehr zur Wahl; wer eins trägt, sieht „ohne Wirkung“ und kann es abwählen.
- **Geheimes nur einmal:** Code, Einwurf-Adresse und Schlüssel stehen groß in der Akte, mit Kopieren und „Nur jetzt sichtbar“, bis man „Notiert“ drückt.
  Danach nur „gesetzt am“. Ändert sich das Ziel, sagt das Feld vorher: „Die hinterlegten Zugangsdaten werden dann entfernt.“
- **Beenden:** Adapter anhalten (mit Rückgängig), Adapter löschen, Zugang widerrufen, Schlüssel wechseln, je mit Folge und zweiter Handlung.
- **Zustände.** Leer: die erste Frage steht offen da. Kein Recht: Die Führungskraft sieht Zustand und Verlauf, nie Adressen, denn sie können Schlüssel
  tragen. Der Hinweis „Einwürfe werden abgelehnt, weil der Server ohne TLS läuft“ steht oben und an jeder betroffenen Zeile, ebenso der fehlende
  Geheimnisspeicher. Am Hub gebundener ELW: „Am Hub anbinden“. Handy: Liste und Akte, Anlegen geht, Zertifikat und Webhook besser am Rechner.

**In der Akte je Bauart**

| Bauart | zusätzlich zu Name, Zustand, Verlauf, Beenden |
| --- | --- |
| liest bei uns (Anbindung) | Rechte, Gültig bis, Schlüssel-Fingerabdruck, neuer Code, letzte Ablehnung, freigegebene Einsätze mit Sprung; Webhook: Ziel, Ereignisse, Fingerabdruck „Vom Ziel holen“, lokales Netz, Testereignis, wieder aufnehmen, letzte 50 Zustellungen |
| wird eingeworfen | Zweck, Gültig bis, Adresse einmalig, Schlüssel wechseln; Ortung für ein Fahrzeug |
| wir holen, wir senden (Adapter) | Intervall, Einstellungen der Art, Geheimnisse, lokales Netz mit Rückfrage, Verbindung prüfen, letzte Prüfungen; Stammdaten: Prüfen und Erneut vorlegen; Veranstaltungen: die abgerufene Liste; Threema: Rückadresse und Guthaben; Matrix: Gerät bestätigen |

**Zusammengelegt:** drei Paneele und drei Anlegen-Dialoge. Die Adressen der Detailseiten öffnen die Liste mit der Akte.

## 11 Instanzkopplung

**Form:** Akte dieser Instanz, darunter je Gegenstelle eine Akte. **Aufgabe:** Führungswagen und Server der Organisation verbinden, prüfen, ob sie
sich noch hören, und trennen, wenn einer weg ist. Zwei Admins, oft am Telefon, der eine ohne Netz.

**Was heute bricht.** Drei gleich große Tasten „Code ausstellen“, „Code vor Ort“, „Code einlösen“ ohne Hilfe, welche man braucht. Der Sperrgrund von
„Code vor Ort“ steht nur im Hover (`instanz/InstanzkopplungSeite.tsx:228-256`), am Tablet also gar nicht; der von „Code ausstellen“ steht auf der Seite. Ein Kopplungsversuch scheitert zuerst am fehlenden
Unterschriftsschlüssel, der weiter unten steht. Alle Teile stehen untereinander, auch wenn es keine Kopplung gibt.

```
Diese Instanz: FüKW Nord        Fingerabdruck  7F3A 91C2 …  ›                        [[ Instanz koppeln ]]

 Server DRK Musterstadt   Hub         hört uns, zuletzt 1411          Stammdaten Stand 1405     │ Abgleich
 ELW Süd                  meldet sich seit 2 Tagen nicht              [ Ansehen ]               │ Stammdaten _erneut abgleichen_
                                                                                                │ 3 gleiche Konten zu klären ›
 Unterschriften 2 gültig, 1 wartet auf Gegenzeichnung   [ Gegenzeichnen ]                       │ Einsätze dort 4 ›
                                                                                                │ Beenden
                                                                                                │ [ Gerät verloren melden ]
                                                                                                │ [ Kopplung widerrufen ]
Instanz koppeln
 1  Wo steht das andere Gerät?     ( hier daneben )   ( woanders, mit Netz )
 2  Wer zeigt den Code?            ( dieses Gerät )   ( das andere )
 3  Code  K7QM 4T9P 2XHC 8WLD      gilt noch 14:20    für  https://hub.example    Fingerabdruck 7F3A 91C2 …
```

- **Haupttaste:** „Instanz koppeln“. Zwei Fragen führen in einen der drei heutigen Wege. „Im Netz suchen“ steht beim Einlösen. Fehlt der eigene
  Unterschriftsschlüssel, ist das Schritt 0 mit dem Grund, und danach geht es weiter statt zurück auf Anfang. Kann diese Instanz keine Passkeys, steht das dort als
  Sperre. Ein zweiter Schlüssel lässt sich später bei „Unterschriften“ registrieren, wie heute.
- **Direkt an der Sache:** Gleichnamige Konten klären (verknüpfen oder umbenennen), Unterschriften gegenzeichnen, bestätigen mit den letzten vier Zeichen, zurückweisen,
  widerrufen, Stammdaten abgleichen. Alles an der Zeile, die es betrifft.
- **Trennen** sind zwei verschiedene Dinge und stehen getrennt: „Kopplung widerrufen“ und „Gerät verloren melden“. Beide nennen die Folge in Sätzen (wer
  welche Einsätze danach führt, welche Schlüssel enden) und brauchen den Namen als zweite Handlung. Ein Widerruf ohne Netz zeigt „noch nicht
  beim Gegenüber, wird nachgereicht“.
- **Einsätze beim Gegenüber** und die Führung je Einsatz bleiben in der Akte der Gegenstelle. Die Sperre des iOS-Push steht an der Gegenstelle als Satz.
- **Zustände.** Leer: ein Satz, wofür Kopplung gut ist, und die Haupttaste; nichts sonst. Netz weg: Kopplung vor Ort geht weiter, wenn beide im selben Netz sind,
  und das steht da. Handy: lesen, koppeln und widerrufen; Code groß.

## 12 Karten

**Form:** Bestand mit zwei Gruppen auf einer Seite. **Aufgabe:** Dafür sorgen, dass im Einsatz eine Karte da ist, auch ohne Internet. Der Betreiber, einmal im
Quartal und vor der Hochwasserzeit.

**Was heute bricht.** Zwei Seiten für eine Frage. „Region aufs Gerät bringen“ meint den Server, nicht das Gerät in der Hand
(`karten/OfflineKartenVerwaltung.tsx`). Welche Gegend abgedeckt ist, steht als Name in einer Tabelle, nicht auf einer Karte.

```
Karten            Ohne Internet: Musterland, Stand 01.12., 3,1 GB          [[ Region auf den Server holen ]]
 ┌──────────────────────────────┐   Ohne Internet
 │  Karte mit den Umrissen der  │    Musterland     wird angezeigt   Stand 01.12.   3,1 GB   mit Adressen
 │  Regionen auf dem Server,    │    Nachbarland    lädt 46 %        1,2 von 2,6 GB            [ Abbrechen ]
 │  ohne Lücken zu verbergen    │    _Von selbst aktualisieren, alle 6 h_   geprüft 1210, nächste 1810
 └──────────────────────────────┘   Aus dem Internet, in dieser Reihenfolge zur Wahl
                                     ⠿ _basemap.de_        Vektor    © BKG …        _an_
                                     ⠿ _Luftbild Land_     WMS       © Land …       _aus_
                                    ▌⠿ _Alte Quelle_       lädt nicht, http        [ Über den Server holen ]
                                     + aus dem Katalog    + eigene Adresse
```

- **Haupttaste:** „Region auf den Server holen“. Eigene Adresse und selbst gebaute Region stehen dort als weitere Wege (heute „Erweitert“).
- **Direkt an der Sache:** Name, Adresse, Quellenangabe, an und aus, dunkle Karte, über den Server holen, Reihenfolge am Griff. Die Quellenangabe ist
  Pflicht und steht immer in der Zeile (TE9). Ein Katalogeintrag mit Lizenzhinweis kommt ausgeschaltet an und nennt den Hinweis.
- **Aktualisieren:** Stand, Neubau, Laden und Fehler je Region wie heute, mit „Jetzt aktualisieren“. Die alte Karte bleibt bis zum Tausch.
- **Beenden:** Region löschen nennt Größe und dass danach dort ohne Internet keine Karte da ist.
- **Zustände.** Leer: „Ohne Internet gibt es im Einsatz keine Karte.“ Kein Betreiber: Zeilen ohne Unterkanten, Grund oben. Kein Baudienst: nicht gebaute Regionen
  nennen es. Netz weg am Server: Laden wartet und sagt es. Handy: ohne Übersichtskarte, Listen untereinander.
- **Nicht geprüft:** ob der Server den Umriss jeder Region kennt. Ohne Umriss entfällt das Bild links, nicht die Seite.

## 13 Anmeldewege

**Form:** Einrichtung, fünf Zeilen. Betreiber, sehr selten (`pages/einstellungen/Anmeldeverfahren.tsx`). Je Weg ein Satz, was er tut, wie viele Konten ihn benutzen, und „an“
oder „aus“. Passwort lässt sich nicht ausschalten, der Grund steht dabei. Ausschalten nennt vorher, wer dann nicht mehr hineinkommt, und wirkt nach der zweiten
Handlung; heute wirkt es sofort. Keine Haupttaste. Ob der Server die Zahl der Konten je Weg liefert: nicht geprüft.

## 14 Archiv und Archivakte

**Form:** Bestand, dann Akte mit Zeitlinie. **Aufgabe:** Zwei Fälle. Regelmäßig: Was wird demnächst gesperrt, geschwärzt, gelöscht, und ist das richtig? Selten und mit
Frist: Eine Person verlangt die Löschung ihrer Daten. Nur System-Admins.

**Was heute bricht.** Bis zu zehn Spalten Zeitpunkte nebeneinander, von denen je Einsatz die meisten leer sind (`aufbewahrung/AufbewahrungUebersicht.tsx`). Zehn
Zustände (`archivText.ts`), die nur kennt, wer das Kapitel gelesen hat. Dass ohne geprüften Schlüssel nichts archiviert wird, steht auf einer anderen Seite.

```
Archiv      als Nächstes 4   bleibt ohne Frist 2   geschwärzt 11   gelöscht 3       _Nummer suchen_   [ Archiv einspielen ]
 ▌Ohne geprüften Archiv-Schlüssel wird kein Einsatz archiviert.                                  [[ Schlüssel eintragen ]]

 Was geschieht als Nächstes
 28.12.   E-2016-0112   wird geschwärzt          Karenz endet, bis dahin wiederherstellbar        ›
 14.01.   E-2017-0002   wird gesperrt            Frist endet, danach 30 Tage Karenz               ›
 02.03.   E-2011-0044   wird endgültig gelöscht  nur Nummer und Zeitpunkt bleiben im Protokoll    ›
 nichts   E-2026-0050   bleibt ohne Frist                                                         [ Frist setzen ]
```

```
E-2016-0112     Pseudonym: ohne Namen, Kontakte, Orte und Sachverhalt
 abgeschlossen          Frist                      Karenz                     geschwärzt              gelöscht
 ●──────────────────────●━━━━━━━━━━━━━━━━━━━━━━━━━━○┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄○┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄○
 28.11.2016             28.11.2026      heute      28.12.2026                 28.11.2031

 Gesperrt seit 28.11. Bis 28.12. lässt er sich wiederherstellen, danach werden Personendaten unwiderruflich entfernt.
                                                                                      [[ Wiederherstellen ]]
 Einsatz           Stichwort, Leitstellennummer, Betroffene laut Erstmeldung, Beginn
 Archiv            Block 1, verschlüsselt, 212 MB, für 2 Schlüssel, gültig bis …      [ Herunterladen ]
 Datenarten        Behandlung bis …   Personenauskunft bis …   Anhänge bis …   (nur lesen)  Am Einsatz ändern ›
 Löschersuchen     keines offen                                    [ Person oder Einsatz schwärzen ]
 Register          Personen 38   Tiere 2   Schäden 14   ohne Namen ›
 Einsatztagebuch   im Wortlaut, 214 Einträge, _alle Typen_ ›
```

- **Haupttaste der Akte** folgt dem Zustand wie heute (`primaeraktion`, `archivText.ts:89`): „Frist ändern“, solange keine Karenz läuft, „Wiederherstellen“ in der Karenz,
  danach keine. In der Liste: „Schlüssel eintragen“, wenn keiner geprüft ist, sonst keine.
- **Was die Zeitlinie zeigt:** Abschluss, Ende der Nachbereitung, Frist, Karenz-Ende, Schwärzung, Löschung, dazu Schwärzung auf Antrag. Vergangenes gefüllt, Kommendes
  umrandet, Unbekanntes fehlt. Jeder Punkt nennt Datum und Folge. Die zehn Zustände werden Sätze darüber; „geschwärzt“, „verwahrt“ und „endgültig
  gelöscht“ behalten ihr Wort (PD10).
- **Direkt an der Sache:** nur die Frist, auf dem Punkt der Linie, oder „ohne Frist aufbewahren“. Die Folge rechnet mit, bevor man
  übernimmt; eine kürzere Frist braucht die zweite Handlung. Fristen je Datenart und die Nachbereitung ändert man wie heute am Einsatz.
- **Wiederherstellen** verlangt eine neue Frist oder „ohne Frist“ und verwirft ein schon gebautes Archiv; beides steht vor dem Griff
  (`aufbewahrung/WiederherstellenDialog.tsx`).
- **Löschersuchen** ist ein Weg mit drei Schritten: wen betrifft es (ganzer Einsatz, Person mit Kennung, Person suchen, Person im Archiv), Aktenzeichen, Kennung abtippen.
  Danach 24 Stunden Rücknahme mit sichtbarem Ende. Diese Sperre bleibt, sie ist hier richtig (SF2).
- **Archiv-Schlüssel** stehen unter der Liste: Bezeichnung, Fingerabdruck, geprüft oder nicht, Probe mit acht Zeichen, entfernen. Entfernen des letzten nennt „Danach
  archiviert der Hub keine Einsätze mehr.“
- **Archiv einspielen** bleibt eigener Weg (Datei, privater Schlüssel als Datei oder Text, Passphrase); ob
  der Server den Schlüssel verwirft, ist nicht geprüft und müsste dabeistehen. Am Hub nennt die Taste ihren Grund.
- **Zustände.** Leer: „Noch kein abgeschlossener Einsatz.“ Viele: „Als Nächstes“ zeigt das nächste Jahr, der Rest nach Jahr. Geschwärzt: Register und Namen als „geschwärzt“,
  nie leer. Handy: Linie steht senkrecht, sonst gleich.
- **Entfällt:** die Zeitspalten, sie sind jetzt die Linie der Akte. Wer alle Zeitpunkte einer Reihe braucht (Prüfung durch Datenschutz), bekommt sie als Export; den gibt es
  heute nicht, er ersetzt die breite Tabelle.

## 15 Zugangsprotokoll

**Form:** Strom, nur lesen. **Aufgabe:** Wer hat das geändert, war das ein Angriff oder ein Tippfehler? Der System-Admin, wenn etwas auffällt. Heute zwei Tabellen mit
sechs und fünf Spalten, getrennt umzuschalten (`zugangsprotokoll/ZugangsprotokollPage.tsx`).

```
Zugangsprotokoll    [ Änderungen | Anmeldungen | beides ]   _Konto_   _Ereignis_   _von bis_          Stand 1412  [ Neu laden ]
 23.12.  1406  Admin, Lea   hat Beispiel, Kim deaktiviert                                  von 10.0.0.12
         1405  k.beispiel   fünfmal falsch angemeldet, 1358 bis 1405     aufklappen ›      von 10.0.0.77
 22.12.  1822  Admin, Lea   hat die Aufbewahrung geändert: 3650 → 365 Tage                 von 10.0.0.12
         [ Ältere laden ]
```

- **Sätze statt Spalten**, Zeit und Quelle in eigenen, bündigen Spalten. Gleiche Ereignisse desselben Kontos kurz nacheinander fallen zusammen, lassen sich
  aufklappen und werden nie gekürzt. Namen führen zur Akte des Kontos.
- **„Beides“** ist neu: Fehlversuche und die Sperre danach stehen dann nebeneinander. Filter bleiben in der Adresse.
- Keine Haupttaste, nichts änderbar. Es aktualisiert sich nicht selbst, der Stand steht deshalb oben. Leer mit Filter nennt den Filter.
- Handy: Zeit vorn, Satz darunter, Quelle auf Tippen. Alte Einträge mit alter Schreibweise bleiben, wie sie sind.

## 16 Üben (Demo-Daten)

**Form:** Handlung mit zwei Zeilen. **Aufgabe:** Vor einer Schulung eine befüllte Lage aufstellen, danach wieder wegräumen. Nur sichtbar, wenn der Server sie
erlaubt (`admin/DemoDatenPage.tsx`). Heute füllt „Letzter Vorgang“ den halben Schirm mit zehn Zahlenkästen (Bild 015).

```
 ÜBUNG  Starkregen   steht bereit seit 22.12.   [ Öffnen ]   [ Auf Anfang ]   [ Wegräumen ]
 ÜBUNG  Stadtfest    nicht da                   _mit zwei Übungskonten_       [[ Aufstellen ]]
        Zuletzt: 214 angelegt, 6 mitbenutzt ›
```

„Auf Anfang“ (neu importieren) sagt, was verloren geht, und braucht die zweite Handlung. Einmalpasswörter der Übungskonten stehen in der Zeile, einmal, mit „Notiert“.
Ist die Anmeldung mit Passwort aus, nennt die Zeile den Grund. Die Zahlen des letzten Vorgangs klappen auf. „Übung“ steht als Wort (UE1).

---

## Ausdrücklich verlegt oder entfallen

| Heute | Neu |
| --- | --- |
| Gruppen „Stammdaten“, „Einstellungen“, „Karten“ | Bereiche nach Frage. Alte Adressen führen weiter |
| Sektionen Stichworte und Einsatz-Vorlagen | eine Seite „Einsatz anlegen“ (4a) |
| Sektionen Organisation, Anzeige, Einsatz-Vorgaben, Unterkunft | eine Seite „Vorgaben“ (9) |
| Archiv-Schlüssel unter Einstellungen | unten auf der Seite Archiv (14) |
| Anmeldeverfahren unter Einstellungen | Technik, „Anmeldewege“ (13) |
| ⋮-Menüs, Aktionsspalten, Speicherleisten | Akte mit „Beenden“, Übernehmen je Angabe |
| Spalte und Feld „Sortierung“ | Reihenfolge am Griff oder mit Taste |
| Hex-Feld für Farbe | feste Auswahl. Eigene Hexwerte aus dem Bestand bleiben, bis jemand neu wählt |
| Recht „Alarmmeldungen/Positionen einliefern“ gesperrt im Dialog | entfällt aus der Wahl, bleibt an Zugängen sichtbar, die es tragen |
| Warnkasten Datenträger auf jeder Seite | voll auf „Stand“, sonst als Zeichen am Bereich |
| Kästen „Letzter Vorgang“ der Demo-Daten | ein Satz, aufklappbar |
| Ändern in der Verwaltung mit Handschuh-Stufe | nur noch Helfergerät freischalten, QR-Code zeigen, Fahrzeug außer Dienst; sonst Stufe Hand oder Maus wählen |

Funktionen gestrichen: keine. Neu und noch nicht vorhanden: Schreibweg je Feld, Wiedereinschalten der Kataloge, gemeinsame Antwort für „Stand“, Rollenvergleich, Export der
Aufbewahrung, Mehrfachänderung im Bestand.

## Wo Richtung und Formen nicht tragen

1. **Zeitlinie unten auf jeder Seite** gilt nicht für die Verwaltung. Es gibt keinen Einsatz, in den eine Schnellerfassung schreiben könnte. Vorschlag: Regel auf „jede Seite
   eines Einsatzes“ fassen.
2. **„Einrichtung“ ist keine Form für die ganze Verwaltung.** Von 27 Seiten sind nur Vorgaben und Anmeldewege wirklich Einrichtung. Der Rest ist Bestand, Akte, Handlung oder Strom.
3. **„Genau eine Haupttaste“** heißt hier oft „höchstens eine“. Vorgaben, Listen und Protokoll haben keine; eine erfundene helle Taste würde lügen.
4. **Farbe gehört der Lage** beißt sich mit frei wählbaren Statusfarben der Organisation. Eine rot angelegte Statusfarbe steht heute als Punkt neben dem Status. Vorschlag: feste Auswahl
   ohne Rot, Gelb und SK-Farben, siehe Frage 2.
5. **Übernehmen je Angabe** trägt nicht bei Einsatzrollen und beim Einlesen. Dort wirkt nur das Ganze; diese zwei sammeln.

## Fragen an den Inhaber

1. Soll die Führungskraft der Organisation Fahrzeuge, Personal und Material selbst pflegen dürfen? Heute liest sie nur, jede Änderung braucht einen System-Admin.
2. Dürfen Organisationen für Status weiter jede Farbe wählen, auch Rot und Gelb, oder nur noch aus einer festen Auswahl?

## Nicht geprüft

- Keine Bilder gefunden für: Verwaltung als Führungskraft, Handschuh- und Tablet-Stufe, ohne Netz, Benutzer-Dialoge, Archivakte mit Inhalt, Einzelansicht von Anbindung und Adapter
  (dort nur Ausschnitte aus der Anwenderdokumentation). Diese Entwürfe stützen sich auf Code und Kapitel.
- Im Rundgang nicht angesehen: Karten am Handy sowie Personal-Status, ETB-Bausteine, Einheitstypen, Zeichenbegriffe, Schichtmodelle und Verpflegungsplan am Handy.
- Ob der Server liefert: „benutzt in“ je Katalogeintrag, Konten je Anmeldeweg, betroffene Einsätze einer kürzeren Frist, Umriss je Kartenregion.
- Nichts davon wurde mit Einsatzkräften oder Admins ausprobiert. Zählung der Vorgaben und Maße in den Skizzen sind Beispiele.

## Gegenprüfung

- Geprüft: Menü, Palette, Routen, Kataloge, Benutzer, Rollen, Archivakte, Kopplung und Datenträger am Code; Bilder fuekw 073, 092, handy 013. Alle 34 Einträge haben einen Platz.
- Falsch war: eine erfundene Warnung zu Sicherungen, die sieben Bereiche im Kopf (gegen Paket 15), 34 statt 32 Module in der Rollentafel, fünf statt sieben Benutzer-Fenster.
- Falsch war auch: Löschfrist „nach 5 Jahren“ bei zehn Jahren Aufbewahrung (sie zählt ab Abschluss), Sperrgründe der Kopplung „nur im Hover“.
- Gefehlt haben: Pflichtfrist beim Wiederherstellen, QR-Code widerrufen, zweiter Unterschriftsschlüssel, Demo-Marke, Spaltenwahl, Fristen je Datenart nur am Einsatz.
- Verschärft: Geheimes wird nie als offenes Feld abgelegt; Freischalten auf „Stand“ nur mit Name und Gerät; Passkeys, zweiter Faktor und Einmalpasswort mit zweiter Handlung.
- Trägt nur mit Server: Schreibweg je Feld mit Vergleich, auch für die Reihenfolge, und die gemeinsame Antwort für „Stand“. Ohne beides wäre der Entwurf bei zwei Bearbeitern schlechter als heute.
- Nicht geprüft: Verwaltung ohne Netz, mit Handschuh und als Führungskraft; dafür gibt es keine Bilder.
