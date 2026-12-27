---
titel: Lagebesprechung
gruppen: [fuehrung]
reihenfolge: 150
quellen: [frontend/src/pages/LagebesprechungPage.tsx, frontend/src/lagebesprechung/TerminPaneel.tsx, frontend/src/lagebesprechung/VorbereitungPaneel.tsx, frontend/src/lageberichte/lagevortragAnlegen.ts, frontend/src/lagebesprechung/vorbereitung.ts, frontend/src/lagebesprechung/useVorbereitung.ts, frontend/src/lagebesprechung/LagebesprechungGrossbild.tsx, frontend/src/components/grossbild/, frontend/src/lagebesprechung/LagebesprechungModal.tsx, frontend/src/lagebesprechung/LagebesprechungHistorie.tsx, frontend/src/lagebesprechung/lagebesprechungZustand.ts, frontend/src/einsatz/schreibrecht.ts, src/routes/lagebesprechung.rs, crates/lifeline-fachmodule/src/lagebesprechung/mod.rs, crates/lifeline-fachmodule/src/lagebesprechung/repo.rs, crates/lifeline-fachmodule/src/lagebesprechung/ankuendigung.rs, crates/lifeline-fachmodule/src/erinnerung/scheduler.rs, crates/lifeline-fachmodule/src/benachrichtigung/text.rs, crates/lifeline-fachmodule/src/lagebesprechung/ics.rs, android/app/src/main/kotlin/dev/rubeen/lifeline/android/dienste/Downloads.kt, android/kern/src/main/kotlin/dev/rubeen/lifeline/kern/Linkweiche.kt, frontend/src/components/dateiSpeichern.ts, frontend/src/api/lagebesprechung.ts, ios/App/Kalenderdialog.swift]
---

## Überblick

Die Seite „Lagebesprechung“ trägt den Rhythmus der Lagebesprechungen: den Termin der nächsten
Besprechung, ihre Vorbereitung, den Abschluss mit dem Entschluss und den Verlauf aller
Besprechungen. Sie ist ein eigenes Modul unter Führung. Lesen können alle Mitglieder des
Einsatzes, bedienen Einsatzverwaltung und Führungspersonal.

## Abläufe

### Den nächsten Termin setzen

1. „Lagebesprechung“ öffnen. Das Paneel „Termin“ zeigt die „Nächste Lagebesprechung“ mit ihrem
   Zustand, etwa „in 25 min“.

   ![Paneel „Termin“ mit nächstem Termin, Zustand und Schnellwahl](../bilder/lagebesprechung/termin.png)

2. „+30 min“, „+1 h“ oder „+2 h“ wählen; gerechnet wird ab jetzt. Ein anderer Zeitpunkt lässt
   sich über „Termin wählen“ setzen.
3. „kein Termin“ leert den Termin.

### Die Lagebesprechung vorbereiten

1. Auf der Seite „Lagebesprechung“ das Paneel „Vorbereitung“ lesen. Es stellt die Kennzahlen für
   die Besprechung zusammen: Betroffene, Vermisste, Sichtung, Kräfte, höchste Warnstufe, offene
   Aufträge und Meldungen, offene Nachforderungen je Stufe, letzter Lagebericht (der jüngste
   freigegebene Lagevortrag, wie im Lagebild), letzte Lagebesprechung und nächster Termin, jede
   Zeile mit ihrer Quelle.

   ![Paneel „Vorbereitung“ mit Kennzahlen und Quellen je Zeile](../bilder/lagebesprechung/vorbereitung.png)

2. Für den Vortrag in der Besprechung „Lagevortrag anlegen“ wählen. Das legt einen Lagevortrag
   zur Information an, schon gefüllt mit Inhalten aus den Modulen, und öffnet ihn; dort wird er
   geschrieben und freigegeben (Kapitel [Lageberichte](lageberichte.md)).

### Die Lagebesprechung im Großbild zeigen

Für einen Beamer oder Wandbildschirm im Führungsraum, ab Tablet-Breite:

1. Im Seitenkopf „Großbild“ wählen. Termin, Zustand und die Zeilen der Vorbereitung stehen
   bildschirmfüllend und groß, jeder Wert direkt neben seiner Bezeichnung.
2. Zum Verlassen „Großbild verlassen“ wählen oder Esc drücken.

### Die Lagebesprechung abschließen

1. Im Seitenkopf „Lagebesprechung abschließen“ wählen.
2. Den „Entschluss“ eintragen.
3. Unter „Nächste Lagebesprechung“ den Termin setzen, mit „+30 min“, „+1 h“, „+2 h“ oder
   direkt; „kein Termin“ leert ihn.

   ![Dialog „Lagebesprechung abschließen“ mit Entschluss und nächstem Termin](../bilder/lagebesprechung/lagebesprechung.png)

4. Lag die Besprechung früher, unter „Weitere Angaben“ den „Zeitpunkt der Besprechung“ setzen;
   leer gilt jetzt.
5. „Abschließen“ wählen.

Das Paneel „Verlauf“ zeigt danach alle Besprechungen, die neueste zuerst, jede mit Nummer, Zeit,
Entschluss, dem beim Abschluss gesetzten Termin und dem Verweis „ETB-Eintrag“. Ein langer
Entschluss steht gekürzt da; „ganz zeigen“ öffnet ihn.

### Den Termin in den Kalender übernehmen

Für alle, die die Lagebesprechung sehen. Die Übernahme legt nichts im Einsatz fest und braucht
kein Schreibrecht.

1. „Lagebesprechung“ öffnen. Im Paneel „Termin“ ist ein Termin gesetzt.
2. „In Kalender übernehmen“ wählen. Ohne Termin ist der Knopf gesperrt, daneben steht „Kein Termin“.
3. Die Kalenderdatei wird gespeichert. Ihr Name trägt die Uhrzeit des Termins, für einen Termin
   um 14:30 etwa `lagebesprechung-einsatz-42-2026-11-24-1430.ics`. Am Rechner den Download öffnen
   oder in die Kalender-App ziehen. In der Android-App öffnet sich direkt eine Kalender-App, ohne
   Kalender-App das Teilen-Menü. In der iOS-App auf iPhone und iPad öffnet sich das Fenster „Neues
   Ereignis“ (Kalender wählen, „Hinzufügen“); kann die App die Datei nicht lesen, das Teilen-Menü.
4. Der Eintrag beginnt mit „Lagebesprechung – “, es folgt die Einsatzbezeichnung. Er dauert
   30 Minuten und erinnert 10 Minuten vorher.
5. Scheitert die Übernahme, steht im Paneel „Nicht übernommen“ mit dem Grund; ohne Verbindung
   geht sie nicht.

## Hintergrund

### Der Kalendereintrag

Die Datei ist eine Veröffentlichung des Termins zum Stand des Klicks, keine Einladung: sie nennt
keine Teilnehmer und verbindet den Eintrag nicht mit der App. Wird der Termin verschoben, bleibt
der alte Eintrag im Kalender stehen; ein neuer Klick auf „In Kalender übernehmen“ legt den
neuen Termin als weiteren Eintrag an, der alte ist von Hand zu löschen. Auch ein überfälliger
Termin lässt sich übernehmen. Zeiten gehen in UTC, die Kalender-App zeigt sie in der Ortszeit des
Geräts. Die Hinweise der App vor dem Termin (siehe „Hinweise vor dem Termin“) bleiben davon
unberührt. Die iOS-App trägt den Termin nicht selbst ein und liest den Kalender nicht; im Fenster
„Neues Ereignis“ wählt die Person den Kalender und bestätigt mit „Hinzufügen“.

### Wer was darf

Termin und Abschluss bedienen Einsatzverwaltung und Führungspersonal, solange der Einsatz läuft. Wer
das nicht darf, sieht „Lagebesprechung abschließen“ und die Schnellwahl gesperrt mit dem Grund
darunter. „Lagevortrag anlegen“ erscheint nur für sie und nur, wenn das Modul Lageberichte
freigegeben ist. Einzelheiten stehen in [Rechte im Einsatz](rechte-im-einsatz.md).

Die Lagebesprechung hat ihre eigene Freigabe. Ist sie gesperrt, fehlen die Seite und die
Schnellaktion „Lagebesprechung abschließen“ in der Befehlspalette; die Marke im Überblick
zeigt den Termin ohne Sprung.

### Ein Termin für den ganzen Einsatz

Der Termin der nächsten Lagebesprechung gilt für den ganzen Einsatz. Ihn zeigen auch die Marken im
[Überblick](ueberblick.md) und die Schnellwahl der Wiedervorlage im
[Einsatztagebuch](einsatztagebuch.md), auch für Mitglieder ohne Freigabe der Lagebesprechung.
Gesetzt wird er nur hier.

### Was ins Einsatztagebuch geht

- **Abschluss:** ein Eintrag vom Typ Entscheidung mit der Veranlassung „Lagebesprechung“, der
  Nummer, dem Zeitpunkt, dem Entschluss und dem nächsten Termin. Die Nummer zählt je Einsatz
  fortlaufend. Eintrag, Nummer und Termin entstehen gemeinsam oder gar nicht. Der Entschluss darf
  höchstens 10.000 Zeichen lang sein.
- **Termin ohne Abschluss:** kein Eintrag. Der Termin ist eine Wiedervorlage, keine Entscheidung.
- **Vorbereitung:** kein Eintrag.

### Vorbereitung

Die „Vorbereitung“ rechnet keine eigenen Zahlen, sie zeigt dieselben wie Überblick und
Modulzähler. Fehlt einer Person das Recht auf eine Quelle oder ist die Quelle nicht geladen, steht
„—“ mit Grund, nie eine 0. Sie gibt kein Vortragsschema vor, speichert nichts und ist kein
Lagebericht (Begriffe im Kapitel [Lageberichte](lageberichte.md)). „Lagevortrag anlegen“ übernimmt
nicht ihre Zeilen, sondern füllt den Lagevortrag aus denselben Quellen wie „Neuer Lagevortrag“.
Das Großbild zeigt dieselben Zeilen ohne Quellenangabe und ohne Bedienung; die Quelle bleibt im
Paneel.
Oben stehen Uhr und Stand mit Alter; gehen währenddessen Alarme oder Hinweise ein, nennt es
nur ihre Zahl, und ein fehlendes Netz oder eine getrennte Live-Verbindung meldet es oben. Ist der Termin ohne
Netz nie geladen worden, steht dort „ohne Netz nicht geladen“.

### Fälliger Termin

Erreicht die Uhr den Termin, zeigt das Paneel „Termin“ „jetzt fällig“, danach „seit … min
überfällig“, als Hinweis, nicht als Alarm. Dasselbe Wort steht an der Marke im
Überblick.

### Hinweise vor dem Termin

Steht ein Termin, bekommt jede Person mit Führungsfunktion zwei Hinweise mit Sprung zur Seite
„Lagebesprechung“:
10 Minuten vorher „Lagebesprechung in 10 Minuten“ und zum Termin „Lagebesprechung jetzt fällig“.
Gemeint sind die Personen, die EL oder ein Sachgebiet S1 bis S7 als Funktion ihrer
Mitgliedschaft tragen; für EL zuerst der Einsatzleiter der Führungsstelle. Wer die
Lagebesprechung nicht sehen darf, bekommt nichts.

- Jeder Hinweis kommt je Termin einmal. Derselbe Termin noch einmal gesetzt löst nichts neu aus.
- Wird der Termin verschoben, über „Termin“ oder beim Abschluss, gelten die Hinweise dem neuen
  Termin, der alte meldet sich nicht mehr.
- Ohne Termin, im abgeschlossenen Einsatz und zu einem Termin, der schon vorbei ist, kommt nichts.
  Wird ein Termin weniger als acht Minuten vorher gesetzt, entfällt der erste Hinweis.
- Die Hinweise kommen von der Uhr, nicht aus einer Aktion: auch die Person, die den Termin gesetzt
  hat, bekommt sie, sofern sie eine dieser Funktionen trägt.

### Ohne Netz

Termin, Stand und Verlauf hält die App für die Arbeit ohne Netz vor, die Zahlen der Vorbereitung
kommen aus dem übrigen Vorgehaltenen. „Lagebesprechung abschließen“ und den nächsten Termin
festlegen brauchen Netz: ein vorgemerkter Abschluss von zwei Geräten ergäbe zwei Abschlüsse (siehe
[Arbeiten ohne Netz](ohne-netz.md)).

## Grundlagen und Quellen

- FwDV 100, Abschnitt 3.3.3.2, S. 42: Lagebesprechung bei oder unmittelbar nach Erteilung
  dokumentieren.
- EEMUA 191: Ein fälliger Termin ist kein Alarm (Alarmbudget).
