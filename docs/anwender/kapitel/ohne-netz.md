---
titel: Arbeiten ohne Netz
gruppen: [alle, fuehrung]
reihenfolge: 20
quellen: [frontend/src/api/queryKeys.ts, frontend/src/offline/, frontend/src/alarm/EingaengeKnopf.tsx, frontend/src/live/LiveStatusBanner.tsx, frontend/src/components/Kopfleiste.tsx, frontend/src/components/Datenstand.tsx, frontend/src/pages/EtbPage.tsx, frontend/src/etb/EtbZeitachse.tsx, frontend/src/etb/Schnellerfassung.tsx, frontend/src/etb/EtbSendestatus.tsx, frontend/src/pages/MeldungenPage.tsx, frontend/src/pages/LagemeldungenPage.tsx, frontend/src/components/Erfassung.tsx, frontend/src/pages/bereitstellungsraum/BrDetailPage.tsx, frontend/src/personen/Personendaten.tsx, ios/LifelineKern/Sources/LifelineKern/Ablauf.swift, ios/App/Vorratsdienst.swift, frontend/src/api/queryClient.ts, frontend/src/pages/PersonenPage.tsx, frontend/src/pages/LagebesprechungPage.tsx, frontend/src/pages/einstellungen/EinsatzZugriff.tsx, frontend/src/pages/KommunikationsplanPage.tsx]
---

## Überblick

Fällt das Netz aus, bleibt die Lage lesbar und das Erfassen möglich. Das gilt nur auf einem
Gerät, auf dem die App **vorher mit Netz geöffnet** war und auf dem eine Person angemeldet ist.
Die App selbst liegt dann auf dem Gerät, die Daten des Einsatzes hält sie für die Arbeit ohne Netz
vor. Was ohne Netz angezeigt wird, ist der Stand der letzten Verbindung, nicht die aktuelle Lage.

## Abläufe

### Erkennen, ob Netz da ist

1. Auf die Kopfzeile achten: Ohne Netz steht rechts „OFFLINE“ neben einem roten Funkzeichen;
   mit Netz steht dort nur das grüne Funkzeichen.
2. Auf den Seitenkopf achten: Dort steht „Stand HH:MM · offline“, die Uhrzeit der letzten
   Verbindung.
3. Auf die Betriebszeile ganz oben achten: Sie meldet „Offline — keine Verbindung zum Server.“
   und die Zahl der Einträge, die noch „nicht gesendet“ sind.

### Ohne Netz erfassen

1. Wie mit Netz erfassen und speichern, etwa eine Meldung oder einen Eintrag im
   Einsatztagebuch.
2. Die App merkt den Eintrag vor. Im Einsatztagebuch steht er als jüngste Zeile unten in der
   Zeitachse mit „vorgemerkt“, darunter über der Erfassung „1 Eintrag offline vorgemerkt“; der
   Seitenkopf nennt „1 ausstehend“, ein Klick darauf rollt zu ihm. Andere Erfassungen melden
   „Offline vorgemerkt …“, etwa „Offline vorgemerkt: Meldung von …“; eine vorgemerkte Meldung
   steht unter „Nicht gesendet“ über der Liste der Meldungen. Die Betriebszeile zählt den Eintrag
   als „nicht gesendet“, mit Netz zeigt die Kopfzeile dazu „1 NICHT GESENDET“. Im
   Erfassungsdialog zählt „Erfasst“ nur, was der Server angenommen hat; Vorgemerktes steht daneben
   als „nicht gesendet“.

   ![Einsatztagebuch ohne Netz: „OFFLINE“ in der Kopfzeile, „Stand · offline“ und „1 ausstehend“ im Seitenkopf, der vorgemerkte Eintrag unten in der Zeitachse und „1 Eintrag offline vorgemerkt“ über der Erfassung](../bilder/ohne-netz/etb-ohne-netz.png)

3. Nichts weiter tun: Sobald wieder Netz da ist, geht der Eintrag von selbst hinaus.

### Nicht gesendete Einträge ansehen

1. „NICHT GESENDET“ in der Kopfzeile oder „nicht gesendet“ in der Betriebszeile wählen. Es öffnet
   sich „Offline-Aktionen wiederherstellen“; oben stehen unter „Nicht gesendet“ alle Einträge, die
   noch nicht beim Server sind, mit Art, Einsatz und Uhrzeit, über alle Einsätze.
2. „Jetzt erneut senden“ wählen, um nicht auf den nächsten Versuch zu warten. Ein Eintrag
   verschwindet aus der Liste, sobald der Server ihn angenommen hat.

### Abgelehnte Einträge prüfen

1. In der Betriebszeile „abgelehnt – prüfen“ wählen. Es öffnet sich „Offline-Aktionen
   wiederherstellen“.
2. Je Eintrag wählen:
   - „Erneut versuchen“, wenn der Grund behoben ist;
   - „Ohne Anhänge senden“, wenn die Anhänge fehlen, und mit „Nur den Text senden“ bestätigen;
   - „Verwerfen“, wenn der Eintrag nicht mehr gebraucht wird, und mit „Endgültig verwerfen“
     bestätigen.

## Hintergrund

### Server-Fehler ist nicht offline

Ist Netz da, aber der Server antwortet, dass er einen Eintrag gerade nicht speichern kann
(Server-Fehler, Überlast), merkt die App ihn ebenfalls vor und meldet „Server-Fehler – … vorgemerkt, wird
erneut gesendet“, etwa „Server-Fehler – Meldung von RTW 2 vorgemerkt, wird erneut gesendet“. Sie
versucht es nach wenigen Sekunden von selbst wieder. Bis dahin steht der Eintrag unter „nicht
gesendet“ wie ohne Netz. Antwortet der Server gar nicht (etwa nach 15 Sekunden ohne Antwort),
heißt es weiter „Offline vorgemerkt“.

### Was ohne Netz lesbar bleibt

Eine offene Seite behält ohne Netz, was sie zuletzt geladen hat. Über einen Neustart oder ein
Neuladen der App ohne Netz kommt nur, was die App **vorhält**, und nur, soweit das Gerät es in den
letzten 24 Stunden mit Netz geladen hat; eine Seite, die auf dem Gerät nie offen war, kann ohne Netz
leer sein. Vorgehalten werden:

- Einsatzliste, Einsatzkopf und Einstellungen des Einsatzes
- Einsatztagebuch in seinen festen Ansichten; die Ergebnisse einer Suche (Volltext, Zeitraum,
  Einheit) nicht
- Kräfteübersicht mit Einheiten, Personal, Fahrzeugen, Material, Abschnitten und Fahrzeugstatus
- Aufträge und Befehle
- Betroffene, Unfallhilfsstellen, Betreuung
- Bereitstellungsräume als Liste mit Standort und Belegung; die Seite eines einzelnen Raums nicht
- Lagekarte mit Zonen, Zeichen, Gefahrengebieten und Schäden; eingeblendete Fremdebenen zusammen bis 16 MB je
  Einsatz, die kleinsten zuerst
- Lagemeldungen und Evakuierung
- die letzte Rückmeldung je Einheit und Abschnitt (Spalte „Rückmeldung“ der Kräfteübersicht,
  Überblick, überfällige Rückmeldungen in „Was brennt“)
- der Kommunikationsplan des Fernmeldewesens
- „Eingänge“, der Verlauf der eigenen Benachrichtigungen

Nicht vorgehalten werden unter anderem der Meldungseingang, die Erinnerungen, der Chat, das
Informationstelefon, die Daten der Fernmeldeskizze, die Mitglieder des Einsatzes samt ihrer
Führungsfunktionen und die Lagebesprechungen. Eine Seite davon, die mit Netz geladen war und offen
bleibt, zeigt ihren letzten Stand weiter; nach einem Neuladen oder einem Start ohne Netz fehlt er,
und die Seite sagt das, statt eine leere Liste oder eine „0“ zu zeigen:

- Die Seite „Meldungen“ nennt „Meldungen konnten nicht geladen werden“ mit „Erneut abrufen“, die
  Zahlen darüber stehen auf „Stand unbekannt“. Die eigenen vorgemerkten Meldungen stehen darüber
  unter „Nicht gesendet“, Erfassen geht.
- Der Kommunikationsplan nennt die Besetzung „nicht geladen“, die Liste unter „Zugriff“ in den
  Einstellungen „Mitglieder konnten nicht geladen werden“.
- Bei der Lagebesprechung stehen „Stand der Lagebesprechung konnte nicht geladen werden“ und
  „Verlauf der Lagebesprechungen konnte nicht geladen werden“; die Zahlen der Vorbereitung kommen
  aus dem Vorgehaltenen.

So hält es jede Seite: Was ohne Netz nie geladen wurde, steht als „… konnte nicht geladen werden“,
„nicht geladen“ oder „Stand unbekannt“ da, nie als „Noch keine …“. War ein Einsatz auf dem Gerät nie
mit Netz geöffnet, heißt es schon für den ganzen Einsatz „Einsatz konnte nicht geladen werden“.
Kommt das Netz zurück, lädt die Seite von selbst nach.

**Grenze: 24 Stunden.** Ein vorgehaltener Stand gilt höchstens 24 Stunden nach der letzten
Verbindung zum Server. Startet die App ohne Netz mit einem älteren Stand, verwirft sie ihn. Nach
einem Update der App gilt der alte Stand ebenfalls nicht mehr; die App lädt ihn neu, sobald Netz da
ist.

### Was sich ohne Netz erfassen lässt

- Personen (Betroffene, Patienten, Vermisste), auch über die Aufnahme und „Versorgt und
  entlassen“
- an einer schon geöffneten Person Sichtung, Anlass, Verbleib, Verlaufsnotiz, Transport, Maßnahme
  und Verletzung, aus der Liste der Betroffenen Sichtung und Verbleib; am Ort steht dann „Offline
  vorgemerkt“
- Meldungen
- Standmeldungen der Evakuierung
- Belegungsmeldungen, Registrierungen und Abmeldungen der Betreuung
- Ausgaben der Verpflegung
- Eintreffen am Bereitstellungsraum, auf einer mit Netz geöffneten Seite des Raums; die Kraft
  steht dort bis zum Senden unter „Vorgemerkt“
- Einträge im Einsatztagebuch
- „Alle gelesen“ unter „Eingänge“; dort steht dann „Offline vorgemerkt“, die Zahl der ungelesenen
  Eingänge verschwindet sofort
- das Lesen eines einzelnen Eingangs: unter „Eingänge“ öffnen, im Eingangsband „Öffnen“ oder in
  der Alarmzone „Öffnen“ oder „Gelesen“ wählen; die Zahl der ungelesenen Eingänge sinkt sofort

Anhänge brauchen Netz: Im Einsatztagebuch ist „Anhang“ ohne Netz gesperrt und trägt „offline“.
Bei Personen brauchen das Aufheben einer Maßnahme oder Verletzung, das Eintragen von PAT-Nummer
und Kontamination, „Zustand / Verdacht“ im Kopf und in der Liste und die Personendaten (Name,
Geburtsdatum, Fundort …) Netz; ohne Netz stehen sie gesperrt mit Grund („Ohne Verbindung nicht
änderbar“), bei den Personendaten einmal über dem Abschnitt. Eine Änderung daran wird nicht
vorgemerkt; ein schon getippter Zustand bleibt im Feld stehen.

Ein vorgemerkter Eintrag liegt auf dem Gerät und geht hinaus, sobald wieder Netz da ist, ohne
weiteres Zutun und in der Reihenfolge der Erfassung. Eine erfasste Person trägt bis dahin „R-…“
statt ihrer Registriernummer; die Nummer vergibt der Server.

Als Zeitpunkt zählt der Moment der **Erfassung**, nicht der des Sendens. Die App gleicht dafür die
Uhr des Geräts mit der des Servers ab, solange Netz da ist. Bei einer Person steht ein
nachgereichter Eintrag zu seiner Erfassungszeit im Verlauf, mit „nachgetragen“; ist dort schon
ein neuerer Stand, etwa eine spätere Sichtung, bleibt dieser der aktuelle
([Betroffene und Sichtung](betroffene.md)). Jeder Eintrag kommt genau einmal an, auch wenn das
Senden wiederholt wird.

### Abgelehnte Einträge

Der Server lehnt einen vorgemerkten Eintrag etwa ab, weil der Einsatz inzwischen abgeschlossen ist,
ein Pflichtfeld fehlt, die Person inzwischen storniert oder der Bereitstellungsraum inzwischen
aufgelöst ist. Im Einsatztagebuch steht der Grund direkt am Eintrag. Unter „Offline-Aktionen
wiederherstellen“ nennt eine Karte den Eintrag mit der Person, etwa „Abgelehnte Sichtung: R-012“,
und den Grund.

Abgelehnte Einträge löscht die App erst **30 Tage nach der Ablehnung** von selbst: Sie können das
einzige Zeugnis einer Erfassung sein. Wer sie vorher nicht mehr braucht, verwirft sie. Ausstehende
Einträge haben keine Frist.

Liegen auf dem Gerät vorgemerkte Einträge aus einer älteren Version der App, die keiner Person
zugeordnet sind, zeigt die Betriebszeile „Alte Offline-Daten ansehen“. Ihr Inhalt ist nicht
einsehbar und nicht übernehmbar; unter „Alte Offline-Daten ohne Zuordnung“ verwirft „Alle alten
Offline-Daten verwerfen“ sie nach einer Rückfrage. Zugeordnete Einträge bleiben dabei erhalten.

### Die iOS-App ohne Server starten

Die iOS-App startet auch ohne Verbindung zum Server, wenn sie diesen Server vorher einmal mit
Netz geladen hat. Sie zeigt dann die Oberfläche der letzten Verbindung mit dem Lagebild auf dem
Gerät; alles oben gilt dort genauso. Antwortet der Server wieder, arbeitet die App ohne Zutun
mit ihm weiter. Läuft auf dem Server inzwischen eine neue Version, lädt sie dabei einmal neu.

Nach einem Update des Servers gilt der Start ohne Server erst wieder, wenn die App die neue
Version einmal vollständig mit Netz geladen hat. Bis dahin zeigt sie ohne Server „Server nicht
erreichbar“ und prüft weiter. Dasselbe gilt, wenn das Gerät den Zwischenspeicher der App
geräumt hat.

### Was dabei auf dem Gerät liegt

Für die Arbeit ohne Netz liegen Daten des Einsatzes auf dem Gerät, bei Betroffenen auch
Gesundheitsdaten. Geschützt sind sie durch die Bildschirmsperre und die Verschlüsselung des
Geräts, nicht durch die App. Was bei Verlust zu tun ist, steht in
[Gerät verloren](geraet-verloren.md); was das Abmelden löscht, in
[Anmelden und Abmelden](anmelden-abmelden.md).

Gekoppelte Geräte legen kein Lagebild ab. Erfassen ohne Netz geht dort wie oben; die vorgemerkten
Einträge, auch Notiztexte zu Personen, liegen bis zum Senden oder Verwerfen auf dem Gerät.
