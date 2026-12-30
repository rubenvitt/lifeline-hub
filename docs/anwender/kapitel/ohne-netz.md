---
titel: Arbeiten ohne Netz
gruppen: [alle, fuehrung]
reihenfolge: 20
quellen: [frontend/src/api/queryKeys.ts, frontend/src/offline/, frontend/src/alarm/EingaengeKnopf.tsx, frontend/src/live/LiveStatusBanner.tsx, frontend/src/live/erholung.ts, frontend/src/live/liveVerbindung.ts, frontend/src/lage/alarmZeile.ts, frontend/src/lage/useAlarmZeile.ts, frontend/src/components/standHinweis.ts, frontend/src/components/EinsatzSeite.tsx, frontend/src/einsatz/useModulZaehler.ts, frontend/src/wetter/useUnwetterUhr.ts, frontend/src/components/Kopfleiste.tsx, frontend/src/components/Datenstand.tsx, frontend/src/pages/EtbPage.tsx, frontend/src/etb/EtbZeitachse.tsx, frontend/src/etb/Schnellerfassung.tsx, frontend/src/etb/EtbSendestatus.tsx, frontend/src/pages/MeldungenPage.tsx, frontend/src/pages/LagemeldungenPage.tsx, frontend/src/pages/InfotelefonPage.tsx, frontend/src/components/Erfassung.tsx, frontend/src/pages/bereitstellungsraum/BrDetailPage.tsx, frontend/src/personen/Personendaten.tsx, ios/LifelineKern/Sources/LifelineKern/Ablauf.swift, ios/App/Vorratsdienst.swift, frontend/src/api/queryClient.ts, frontend/src/pages/PersonenPage.tsx, frontend/src/pages/LagebesprechungPage.tsx, frontend/src/pages/einstellungen/EinsatzZugriff.tsx, frontend/src/pages/KommunikationsplanPage.tsx, frontend/src/routes/RequireAuth.tsx, frontend/src/geraet/KopplungBeendetPage.tsx, frontend/src/geraet/GeraeteKopf.tsx, frontend/src/kraefte/meldebild/RueckmeldungDialog.tsx, ios/HelferKern/Sources/HelferKern/Auftraege.swift]
---

## Überblick

Fällt das Netz aus, bleibt die Lage lesbar und das Erfassen möglich. Das gilt nur auf einem Gerät,
auf dem die App **vorher mit Netz geöffnet** war und auf dem eine Person angemeldet oder das
gekoppelt ist. Die App selbst liegt dann auf dem Gerät, die Daten des Einsatzes hält sie für die
Arbeit ohne Netz vor; ein gekoppeltes Gerät nur, was seine Ansicht braucht. Was ohne Netz angezeigt
wird, ist der Stand der letzten Verbindung, nicht die aktuelle Lage.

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
leer sein. Was ohne Netz geht, steht je Modul in der Tabelle unten
(„Was ohne Netz geht, je Modul“).

Eine Seite, die nicht vorgehalten wird, aber mit Netz geladen war und offen bleibt, zeigt ihren
letzten Stand weiter; nach einem Neuladen oder einem Start ohne Netz fehlt er,
und die Seite sagt das, statt eine leere Liste oder eine „0“ zu zeigen:

- Die Ansicht „Abgeschlossen“ der Seite „Meldungen“ nennt „Meldungen konnten nicht geladen
  werden“ mit „Erneut abrufen“. Die eigenen vorgemerkten Meldungen stehen darüber unter „Nicht
  gesendet“, Erfassen geht.

So hält es jede Seite: Was ohne Netz nie geladen wurde, steht als „… konnte nicht geladen werden“,
„nicht geladen“ oder „Stand unbekannt“ da, nie als „Noch keine …“. War ein Einsatz auf dem Gerät nie
mit Netz geöffnet, heißt es schon für den ganzen Einsatz „Einsatz konnte nicht geladen werden“.
Kommt das Netz zurück, lädt die Seite von selbst nach.

Ist Netz da, aber der Server antwortet nicht, bleibt der letzte Stand ebenfalls stehen. Auf den
Seiten eines Einsatzes steht dann über dem Inhalt oder über der betroffenen Liste „Aktualisierung
fehlgeschlagen · Stand womöglich veraltet“ mit „Erneut abrufen“, ebenso über der Einsatzliste und der
Liste der Planungen. Lagekarte, eine einzelne Planung und Lagemonitor zeigen diesen Hinweis nicht,
und gedruckt wird er nicht. Die Zahlen am Modulmenü bleiben ebenso stehen, eine
Unwetterwarnung, bis sie abläuft.

Antwortet der Server, aber gestört, etwa weil er überlastet ist, bleibt der letzte Stand genauso
stehen. Über den Seiten eines Einsatzes steht dann „Server antwortet nicht richtig · Stand 1731“ mit
der Uhrzeit des gezeigten Stands und „Erneut abrufen“. Von selbst lädt die App in diesem Fall nicht
nach, damit der Server sich erholen kann: Neu kommt der Stand mit „Erneut abrufen“ oder mit der
nächsten Änderung im Einsatz. Nur wenn der Server den Zugriff ablehnt oder den Einsatz nicht mehr
kennt, verschwindet der Inhalt.

Die Zeile „Handlungsbedarf“ zeigt ihre Einträge weiter, nennt aber „Stand unvollständig“ mit den
betroffenen Quellen, nie „Kein akuter Handlungsbedarf“. Ist die laufende Verbindung zum Server
unterbrochen, mit oder ohne Netz, steht dort „Live-Verbindung“: Neues käme gerade nicht an.

Sobald der Server wieder antwortet, lädt die App von selbst nach. Ausgenommen sind die Seite einer
einzelnen Person und die Druckansichten, denn ein solcher Abruf kann im Zugriffsprotokoll stehen:
Ist einer gescheitert, dort „Erneut abrufen“ oder „Erneut laden“ wählen.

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
- Eintreffen am Bereitstellungsraum, auf der Seite des Raums, auch nach einem Neuladen, wenn sie
  vorher mit Netz offen war; die Kraft steht dort bis zum Senden unter „Vorgemerkt“
- Anrufe am Informationstelefon; sie stehen bis zum Senden unter „Nicht gesendet“ über dem
  Protokoll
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

### Was ohne Netz geht, je Modul

„Lesbar“ heißt: Der Stand übersteht ein Neuladen oder einen Neustart der App ohne Netz.
„Vormerkbar“ heißt: Die Erfassung geht ohne Netz und wird später gesendet. Der Grund steht bei
dem, was bewusst nicht geht.

| Modul | Lesbar ohne Netz | Vormerkbar | Grund |
| --- | --- | --- | --- |
| Einsatzliste, Einsatzkopf, Einstellungen | ja | — | — |
| Eigene Führungsstelle | ja, ohne Adresse und Verbindungen; diese stehen als „nicht geladen“ | nein | Adresse und Telefon sind personenbezogen |
| Einsatztagebuch | ja, in den festen Ansichten; Ergebnisse einer Suche (Volltext, Zeitraum, Einheit) nicht | Einträge ja, Anhänge nein | Anhänge brauchen Netz |
| Seite „Kräfte“ (Einheiten, Personal, Fahrzeuge, Material, Abschnitte, Fahrzeugstatus) | ja, mit der letzten Rückmeldung je Einheit und Abschnitt | Rückmeldungen ja | — |
| Aufträge und Befehle | ja | nein | — |
| Betroffene, Unfallhilfsstellen | ja, mit PAT-Nummer; ohne Fachrichtung, Zustand, Notiz, Adresse, Melder und Fundort | Personen erfassen; an einer Person Sichtung, Anlass, Verbleib, Verlaufsnotiz, Transport, Maßnahme, Verletzung | Gesundheitsdaten und Freitexte liegen nicht auf dem Gerät; Personendaten, PAT-Nummer, Kontamination und „Zustand / Verdacht“ ändern braucht Netz, weil eine Änderung einen neueren Stand überschreiben könnte |
| Betreuung | ja | Belegung, Registrierung, Abmeldung | — |
| Verpflegung | ja | Ausgaben | — |
| Bereitstellungsräume | als Liste mit Standort und Belegung; die Seite eines Raums, wenn sie vorher mit Netz offen war, ohne Verlauf, erwartete Kräfte und Stamm-Treffer | Eintreffen, auf der Seite des Raums | — |
| Ablösung, Schichtplan | ja; die Druckansicht und die Telefonnummern der Helfer nicht | nein | Ein Vollzug verschiebt Kräfte |
| Lagekarte | ja: Zonen, Zeichen, Gefahrengebiete, Schäden, Tiere, eigene Führungsstelle; eingeblendete Fremdebenen zusammen bis 16 MB je Einsatz, die kleinsten zuerst | nein | — |
| Schäden | ja | Schäden erfassen | Anhänge, Ändern und Übergeben brauchen Netz, weil eine Änderung einen neueren Stand überschreiben könnte |
| Tiere | nur als Marker der Lagekarte (Tierart, Status, Rufname, Lage); die Liste und die Seite eines Tiers nicht | nein | Halterkontakt und Kennzeichnung liegen nicht auf dem Gerät |
| Gefahrenmatrix | ja | nein | Eine Bewertung ändert Bestehendes |
| Pegel, Wetter | ja, mit Mess- bzw. Abrufzeit; nach 60 min (Pegel) bzw. 30 min (Warnungen) „veraltet“; eine inzwischen abgelaufene Warnung steht unter „Abgelaufen“ | nein | — |
| Lagemeldungen, Evakuierung | ja | Lagemeldungen, Standmeldungen | — |
| Lageberichte | nein | nein | Freitext, auch mit Namen; den Lagevortrag ohne Netz trägt das Einsatztagebuch |
| Lagebesprechung | ja, Stand und Verlauf | nein | Ein vorgemerkter Abschluss von zwei Geräten ergäbe zwei Abschlüsse; beim Termin gewönne der zuletzt gesendete |
| Dokumente | nein | nein | Dateien laden ohne Netz ohnehin nicht; ein Upload wird auf dem Server geprüft |
| Meldungen | ja: offene Meldungen je Richtung, die Zahlen, erledigte Meldungen mit überfälliger Bestätigung und die letzte Rückmeldung je Einheit und Abschnitt; die abgeschlossenen und eine einzeln verlinkte Meldung nicht | Meldungen erfassen | — |
| Erinnerungen | die offenen und die Zahlen; abgeschlossene nicht | „Erledigt (durchgeführt)“ und „Erübrigt (zur Kenntnis)“ an einer offenen Seite | Erfassen braucht Netz; wurde die Erinnerung inzwischen anders abgeschlossen oder wieder geöffnet, wird das Vorgemerkte mit Grund abgelehnt |
| Chat | nein | nein | Freitext, auch mit Namen von Betroffenen; eine spät gesendete Nachricht landete mitten in einem späteren Gespräch |
| Informationstelefon | nur die Zahlen | Anrufe erfassen | Name und Rückrufnummer der Anrufer liegen bis zum Senden nur in der Warteschlange; das Protokoll nie |
| Kommunikationsplan | ja, mit Besetzung; die Verbindungen der eigenen Führungsstelle nicht | nein | — |
| Fernmeldeskizze, Sprechgruppen | ja, mit Besetzung | nein | Bearbeitet wird gemeinsam und mit Versionsprüfung |
| Fassungen der Fernmeldepläne | die geltenden und kommenden, wenn eine Seite des Fernmeldewesens vorher mit Netz offen war, mit Telefon der eigenen Führungsstelle; abgelöste nicht | nein | Ausgeben vergibt die nächste Nummer |
| Mitglieder samt Führungsfunktionen | ja, ohne Benutzername | nein | — |
| Eingänge | ja | „Alle gelesen“, einzelner Eingang gelesen | — |
| Gekoppelte Geräte | ja, ein enger Stand je Ansicht (unten, „Gekoppelte Geräte“) | wie oben | Ein Gerät hält nur, was seine Ansicht braucht, höchstens bis zum Ende der Kopplung |
| Lagemonitor | nein | — | unbeaufsichtigt, meist ohne Bildschirmsperre |
| Helfer-App: Aufträge | nein | nein | Ein später gesendeter Schritt setzte den Status mit falscher Zeit und überschriebe einen per Funk gemeldeten; ohne Netz gilt der Funk |

### Gekoppelte Geräte

Ein gekoppeltes Gerät hält einen engeren Stand als eine Person: nur, was seine Ansicht braucht,
und nur im Einsatz der Kopplung. Jede Ansicht außer dem Lagemonitor hält den Einsatz und welche
Module darin freigegeben sind, dazu:

| Ansicht | Was das Gerät dazu ohne Netz hält |
| --- | --- |
| UHS-Tablet, UHS-Laptop | die Patientenliste der eigenen UHS, gekürzt wie bei einer Person (oben); die eigene UHS mit dem Grundriss; die Personen für „Bestätigt von“ und die Transportmittel; die Notiz einer Belegung nicht, das Detail einer Person nicht |
| Verpflegung | die Verpflegung mit Zeitfenstern und Ausgaben |
| Betreuungsstelle | die Betreuung; die Betroffenen der Stelle und die Registrierliste nicht |
| Bereitstellungsraum | die Seite des eigenen Raums |
| Einsatzabschnitt, Einheit | nichts weiter; die Listen kommen erst mit Netz |
| Lagemonitor | nichts; ohne Netz startet er nicht |

Nach einem Neuladen oder Neustart ohne Netz startet das Gerät wieder in seine Ansicht, mit dem
letzten Stand; die Kopfzeile zeigt „Stand HH:MM · offline“. Am UHS-Tablet und UHS-Laptop gehen
dann Patientenliste, Aufnahme, Sichtung in der Zeile und „Versorgt und entlassen“ weiter; eine
Person öffnet erst wieder mit Netz. Am Einsatzabschnitt und an der Einheit steht die Ansicht, und
Melden geht.

**Grenze: 24 Stunden oder das Ende der Kopplung.** Der Stand eines Geräts gilt höchstens 24 Stunden
nach der letzten Verbindung zum Server und höchstens bis zum Ende der Kopplung, je nachdem, was
früher kommt; nach einem Update der App gilt er wie oben nicht mehr. Danach startet das Gerät ohne
Netz nicht mehr in seine Ansicht, sondern zeigt „Keine Verbindung“, bis das Netz zurück ist.

Das Gerät löscht seinen Stand beim Widerruf der Kopplung, wenn der Server seine Anmeldung
ablehnt, mit „Kopplung beendet“ und mit „Gerät abmelden …“. Von einem Widerruf erfährt ein Gerät
ohne Netz erst, wenn das Netz zurück ist (siehe [Gerät verloren](geraet-verloren.md)).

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

Gekoppelte Geräte halten nur den engen Stand ihrer Ansicht (oben, „Gekoppelte Geräte“). Am
UHS-Tablet und UHS-Laptop gehört die Patientenliste der eigenen UHS dazu; dort ist eine
Bildschirmsperre am Gerät deshalb Pflicht. Erfassen ohne Netz geht an jedem gekoppelten Gerät wie
oben; die vorgemerkten Einträge, auch Notiztexte zu Personen, liegen bis zum Senden oder Verwerfen
auf dem Gerät.
