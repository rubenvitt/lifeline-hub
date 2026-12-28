---
titel: Karten
gruppen: [administration]
reihenfolge: 640
quellen: [frontend/src/karten/OnlineQuellenVerwaltung.tsx, frontend/src/karten/OnlineQuelleFormModal.tsx, frontend/src/karten/AusKatalogModal.tsx, frontend/src/karten/OfflineKartenVerwaltung.tsx, frontend/src/karten/OfflineRegionPicker.tsx, frontend/src/karten/AutoAktualisierungZeile.tsx, frontend/src/karten/KartenOfflineSektion.tsx, src/routes/karte.rs, crates/lifeline-fachmodule/src/karte/auto_aktualisierung.rs, crates/lifeline-fachmodule/src/karte/adressindex.rs]
---

## Überblick

Die Lagekarte zeichnet das Lagebild auf eine Kartengrundlage. Woher diese Grundlagen kommen,
legt die Verwaltung unter „Karten“ fest: **Online-Quellen** sind Kartendienste im Internet,
**Offline-Karten** sind Kartenregionen, die der Server selbst vorhält und die deshalb auch ohne
Internet zur Verfügung stehen.

Einrichten darf nur der Betreiber des Servers, denn die Karten gelten für alle Organisationen
auf dem Server. Führungskräfte der Organisation sehen die Listen zum Nachschlagen.

## Abläufe

### Eine Online-Quelle hinzufügen

1. Oben „Verwaltung“ öffnen und unter „Karten“ „Online-Quellen“ wählen.
2. „Quelle hinzufügen“ wählen.
3. „Name“ eintragen, unter „Typ“ „Vektor (Style-JSON)“ oder „Raster (XYZ-Kacheln)“ wählen und
   „URL“ und „Attribution“ eintragen.
4. Bei Bedarf „Weitere Angaben“ aufklappen und „Sortierung“, „Aktiv“, „Über den Server abrufen“ und
   „Dunkle Karte“ einstellen.

   ![Dialog „Online-Quelle hinzufügen“ mit einer Rasterquelle und aufgeklappten weiteren Angaben](../bilder/karten/online-quelle.png)

5. „Anlegen“ wählen.

Zum Ändern einer Quelle in ihrer Zeile „Bearbeiten“ wählen, zum Entfernen „Löschen“ und die
Rückfrage „Quelle löschen?“ mit „Löschen“ bestätigen.

### Eine Online-Quelle aus dem Katalog übernehmen

1. Unter „Karten“ „Online-Quellen“ öffnen.
2. „Aus Katalog hinzufügen“ wählen.
3. Bei der gewünschten Karte „Hinzufügen“ wählen.

   ![Dialog „Aus Katalog hinzufügen“ mit sechs Kartendiensten, beim letzten ein Hinweis zu den Nutzungsbedingungen](../bilder/karten/katalog.png)

Die App meldet „Quelle übernommen“. Eine schon übernommene Karte zeigt „Vorhanden“.

### Eine Offline-Karte auf den Server bringen

1. Unter „Karten“ „Offline-Karten“ öffnen.
2. „Region aufs Gerät bringen“ wählen.
3. Bei der gewünschten Region „Laden“ wählen, oder „Bauen & laden“, wenn sie erst gebaut werden
   muss.

Die Karte erscheint in der Tabelle und lädt im Hintergrund. Unter „Erweitert“ stehen zwei
Sonderwege: „Per URL herunterladen“ für eine Karte von einer eigenen Adresse und „Gebaute Region
übernehmen“ für eine Datei, die schon auf dem Server liegt.

### Offline-Karten aktuell halten

1. Unter „Karten“ „Offline-Karten“ öffnen.
2. „Automatisch aktualisieren“ einschalten und daneben den Prüfabstand wählen.

   ![Offline-Karten mit den Knöpfen „Region aufs Gerät bringen“ und „Erweitert“, darunter die eingeschaltete automatische Aktualisierung alle 6 h](../bilder/karten/offline-karten.png)

3. Um eine einzelne Karte sofort zu aktualisieren, in ihrer Zeile „Jetzt aktualisieren“ wählen.

Jede Änderung an der Automatik gilt sofort. Daneben steht, wann zuletzt geprüft wurde und wann
die nächste Prüfung ansteht.

## Hintergrund

### Online-Quellen

- Jede aktive Quelle steht in der Grundlage-Wahl der Lagekarte; die „Sortierung“ bestimmt ihre
  Reihenfolge. Eine inaktive Quelle bleibt eingetragen, erscheint dort aber nicht.
- **„Über den Server abrufen“** holt die Kacheln über den Server statt direkt im Browser. Ein
  Zugangsschlüssel in der URL bleibt so auf dem Server; ist der Schalter aus, warnt der Dialog:
  „Schlüssel in der URL ist im Browser sichtbar.“ Über den Proxy speichert der Server Kacheln
  zwischen.
- Eine Quelle ohne „Über den Server abrufen“ braucht eine Adresse mit `https://`; eine mit
  `http://` lehnt der Server beim Speichern ab, weil der Browser sie nicht laden darf. Eine ältere
  direkte `http://`-Quelle trägt in der Liste das Zeichen „lädt nicht (http)“: Schalter einschalten
  oder die Adresse auf `https://` umstellen.
- Katalogquellen werden mit Proxy übernommen. Trägt ein Katalogeintrag einen Hinweis, etwa zu
  Nutzungsbedingungen, kommt die Quelle inaktiv an („Quelle übernommen — inaktiv, bitte Hinweis
  prüfen“); erst nach dem Prüfen „Aktiv“ einschalten.
- Die „Attribution“ ist Pflicht; sie nennt die Herkunft der Karte.
- **„Dunkle Karte“** sagt der Lagekarte, dass die Quelle dunkel gezeichnet ist. Eine
  Online-Quelle bringt ihre eigenen Farben mit und wechselt nicht mit dem Nachtbetrieb. Auf einer
  dunklen Karte sind die taktischen Zeichen hell umrandet, auf einer hellen nicht, auch nachts.
  Ohne den Schalter gilt eine Quelle als hell. „OpenFreeMap Dark“ aus dem Katalog kommt als
  dunkle Karte an.
- Läuft der Server bewusst ohne Internet, steht über der Liste „Online-Quellen: auf diesem
  Server abgeschaltet“. Die Quellen bleiben eingetragen und bearbeitbar, die Lagekarte zeigt nur
  die Offline-Karten.

### Offline-Karten

- Offline-Karten liegen auf dem Server. Die Lagekarte weicht auf sie aus, wenn eine
  Online-Grundlage nicht lädt, etwa ohne Internet; wie das am einzelnen Gerät aussieht,
  beschreibt [Arbeiten ohne Netz](ohne-netz.md).
- Alle bereiten Vektorkarten werden gemeinsam angezeigt; die Spalte „Anzeige“ zeigt dann „wird
  angezeigt“. Rasterkarten stehen dort als „bereit“.
- Die Automatik prüft im gewählten Abstand (1 Stunde bis 7 Tage), ob der Katalog einen neueren
  Stand einer Karte führt, und tauscht ihn ein. Bis zum Tausch bleibt die alte Karte in Betrieb.
- „Jetzt aktualisieren“ lädt einen vorhandenen neueren Stand sofort („Update lädt“) oder stößt
  einen Neubau an („Neubau gestartet“). Ist nichts Neueres da, meldet die App „Die Karte ist
  aktuell“.
- Eine Region aus dem eigenen Kartenbau bringt einen Adressindex mit. Der Server lädt ihn nach
  dem Herunterladen und nach jeder Aktualisierung der Karte mit; danach findet die Adresssuche
  die Adressen dieser Region auch ohne Internet (siehe [Einsatzdaten](einsatzdaten.md)). Scheitert
  nur der Adressindex, bleibt die Karte in Betrieb, und ein schon vorhandener Index bleibt
  stehen. „Löschen“ entfernt den Index mit der Karte.
- Läuft der Server bewusst ohne Internet und ist keine eigene Katalogadresse eingerichtet, steht
  statt „Region aufs Gerät bringen“ der Satz „Offline-Katalog: auf diesem Server abgeschaltet“.
  Eine Karte kommt dann über „Gebaute Region übernehmen“ (Datei im Kartenverzeichnis) oder
  „Per URL herunterladen“ auf den Server. Die automatische Aktualisierung steht auf „auf diesem
  Server abgeschaltet“, ihr Schalter ist gesperrt, und „Jetzt aktualisieren“ fehlt.
- „Bauen & laden“ und „Jetzt aktualisieren“ mit Neubau brauchen den Kartenbau-Dienst. Ist er
  nicht eingerichtet, stehen nicht gebaute Regionen als „Nicht gebaut“ da.
- „Löschen“ fragt mit „Offline-Karte löschen?“ nach. Offline-Karten brauchen viel Platz auf dem
  Server, oft mehrere Gigabyte.

### Wer was darf

Die Karten-Seiten erreichen System-Admins und Führungskräfte der Organisation. Ändern darf nur
der Betreiber; alle anderen sehen „Nur Ansicht · nur Betreiber“. Auf einem Server mit einer
Organisation ist jeder System-Admin Betreiber. Trägt der Server mehrere Organisationen, legt der
Betreiber beim Start fest, welche Konten Betreiber sind; die Zugangsdaten einer Kartenquelle sieht
dann nur er.
