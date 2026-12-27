---
titel: Anmelden und Abmelden
gruppen: [alle, geraete]
reihenfolge: 10
quellen: [frontend/src/pages/LoginPage.tsx, crates/lifeline-fachmodule/src/auth/oidc/provisioning.rs, src/routes/auth.rs, crates/lifeline-fachmodule/src/auth/passwort_wechsel.rs, frontend/src/pages/AppAnmeldungPage.tsx, frontend/src/components/BenutzerMenu.tsx, frontend/src/auth/AbmeldenRueckfrage.tsx, crates/lifeline-fachmodule/src/auth/session.rs, frontend/src/offline/geraetRaeumung.ts, frontend/src/offline/queueZaehlerMerker.ts, frontend/src/stammdaten/zuletztVerwendet.ts, frontend/src/pages/fuehrung/startlisteSpeicher.ts, frontend/src/auth/BenutzerKonfliktDialog.tsx, frontend/src/auth/SitzungBeendetDialog.tsx, frontend/src/auth/SitzungErneuernDialog.tsx, frontend/src/auth/AnmeldungEndetHinweis.tsx, frontend/src/auth/AuthContext.tsx, frontend/src/pages/einstellungen/EinsatzGeraete.tsx, frontend/src/geraet/KoppelnPage.tsx, crates/lifeline-fachmodule/src/geraet/mod.rs, frontend/src/offline/lagebildStart.ts, crates/lifeline-fachmodule/src/auth/passwort_pruefung.rs]
---

## Überblick

Lifeline Hub arbeitet mit persönlichen Konten: Jeder Eintrag trägt den Namen der Person, die
angemeldet ist. Welche Wege die Anmeldeseite anbietet, legt der Betrieb der Instanz fest:
Benutzername und Passwort, Passkey oder die Anmeldung über die eigene Organisation (SSO).

Tablets und Monitore an einer Stelle (Unfallhilfsstelle, Betreuungsstelle, Bereitstellungsraum,
Einsatzabschnitt, Lagemonitor) arbeiten ohne persönliches Konto. Sie werden mit dem Einsatz
**gekoppelt**. Einen Kopplungscode stellt nur die Einsatzverwaltung eines laufenden Einsatzes aus.

## Abläufe

### Mit Passwort anmelden

1. Auf der Anmeldeseite „Benutzername“ und „Passwort“ eingeben.

   ![Anmeldeseite mit den Feldern „Benutzername“ und „Passwort“ und dem Knopf „Anmelden“](../bilder/anmelden-abmelden/anmeldeseite.png)

2. „Anmelden“ wählen.
3. Ist ein zweiter Faktor eingerichtet, den Code aus der Authenticator-App eingeben; mit der
   sechsten Ziffer meldet die Seite selbst an. Ohne das Telefon führt „Wiederherstellungscode
   verwenden“ zur Eingabe eines Wiederherstellungscodes.

Danach zeigt die App die Einsatzliste.

### Ein eigenes Passwort festlegen

Bei der ersten Anmeldung mit einem neuen Konto und nach einem Einmalpasswort der Administration
folgt auf „Anmelden“ (und gegebenenfalls den Code) noch ein Schritt:

1. Unter „Neues Passwort festlegen“ ein eigenes Passwort in „Neues Passwort“ und „Neues Passwort
   wiederholen“ eingeben, mindestens acht Zeichen, anders als das bisherige. Häufige Passwörter
   lehnt die App mit einem Hinweis ab; ist auf dem Server die Leckprüfung eingeschaltet, auch
   solche aus bekannten Datenlecks.

   ![Anmeldeseite mit „Neues Passwort festlegen“, den Feldern „Neues Passwort“ und „Neues Passwort wiederholen“ und dem Knopf „Passwort festlegen“](../bilder/anmelden-abmelden/passwort-festlegen.png)

2. „Passwort festlegen“ wählen. Erst jetzt ist die Person angemeldet, die App zeigt die
   Einsatzliste.

### Mit Passkey oder über die Organisation anmelden

1. Auf der Anmeldeseite „Mit Passkey anmelden“ oder „Mit … anmelden“ (Name der Organisation)
   wählen.
2. Den Passkey am Gerät bestätigen oder sich bei der Organisation anmelden.

### In der Mac-App anmelden

1. In der Mac-App „Im Browser anmelden (Passkey, SSO)“ wählen. Der Browser des Systems öffnet
   sich.
2. Im Browser auf einem der angebotenen Wege anmelden.
3. Die Seite „In der Lifeline-App anmelden als …“ nennt die Person und ihr Konto. Stimmt beides, „In
   der App anmelden“ wählen, sonst „Mit anderem Konto“.

### Abmelden

1. Oben rechts das „Benutzermenü“ (Kachel mit den Initialen) öffnen. Auf dem Handy steht es im
   Einsatz unten in der Navigation („Navigation öffnen“ links oben).

   ![Geöffnetes Benutzermenü mit „Profil“, der Gruppe „Anzeige“, „Benachrichtigungen“, „Neuigkeiten“, „Hilfe“ und zuletzt „Abmelden“](../bilder/anmelden-abmelden/benutzermenue.png)

2. „Abmelden“ wählen, den letzten Eintrag. Im Handschuh-Betrieb am Handy liegt er erst nach
   Rollen im Menü im Bild.
3. Die Rückfrage „Abmelden?“ mit „Abmelden“ bestätigen. Die App kehrt zur Anmeldeseite zurück.
   „Abbrechen“ lässt die Person angemeldet.

„Abmelden“ steht auch in der Sprungpalette und fragt dort genauso zurück.

### Ein Gerät koppeln

Die Einsatzverwaltung am eigenen Gerät:

1. In den Einstellungen des Einsatzes „Geräte“ öffnen.
2. „Gerät koppeln“ wählen.
3. Unter „Ansicht“ wählen, was das Gerät zeigen soll (etwa „UHS-Tablet“), dazu die Stelle und
   eine „Gerätebezeichnung“.

   ![Dialog „Gerät koppeln“ mit Ansicht, Unfallhilfsstelle und Gerätebezeichnung](../bilder/anmelden-abmelden/geraet-koppeln.png)

4. „Koppeln“ wählen. Der Code erscheint als Text und als QR-Code.

Am Gerät, das gekoppelt wird:

5. Den QR-Code scannen oder die Seite „Gerät koppeln“ öffnen und den „Kopplungscode“ eingeben.
   Ist dort noch eine Person angemeldet, zuerst „Abmelden zum Koppeln“ wählen.
6. „Gerät koppeln“ wählen. Das Gerät zeigt danach nur seine Ansicht.

## Hintergrund

### Erste Anmeldung und vergessenes Passwort

Wer sich zum ersten Mal über SSO anmeldet, bekommt ein Konto mit den geringsten Rechten, das
erst die Administration freischaltet. Bis dahin endet die Anmeldung mit dem Hinweis „Das Konto
ist angelegt und wartet auf Freischaltung durch einen Admin.“; danach geht sie wie gewohnt.
Weitere Rechte vergibt die Administration.

Ein Konto, das die Administration anlegt, startet mit dem Passwort aus der Anlage. Es gilt nur für
die erste Anmeldung: Danach legt die Person ein eigenes fest. Das gilt auch für das erste
Admin-Konto nach der Installation.

Ein vergessenes Passwort lässt sich nicht selbst zurücksetzen. Die Administration vergibt dann
ein **Einmalpasswort** (siehe [Benutzer](benutzer.md)). Damit meldet sich die Person an und legt
sofort ein eigenes Passwort fest. Bis dahin gibt es keine Anmeldung, auch nicht für andere
Fenster oder die Arbeit ohne Netz. Das Einmalpasswort gilt, bis die Person ein eigenes Passwort
festlegt; ein zweites ersetzt das erste. Wer sich mit Passkey oder über die Organisation anmeldet, braucht das
Passwort nicht und wird nicht nach einem neuen gefragt; ein Wechsel im Profil ersetzt das
Einmalpasswort ebenfalls.

### Zweiter Faktor

Ein **zweiter Faktor** (Code aus einer Authenticator-App) ist freiwillig und schützt die
Anmeldung mit Passwort. Eingerichtet wird er im Profil unter „Sicherheit“, mit dem aktuellen
Passwort als Bestätigung. Die Wiederherstellungscodes gehören an einen sicheren Ort außerhalb des
Geräts: Sie sind der einzige eigene Weg hinein, wenn das Telefon mit der App fehlt. Abschalten
kann den zweiten Faktor nur die Administration.

### Wie lange eine Anmeldung gilt

Eine Anmeldung verlängert sich mit der Benutzung, auch über Neustarts des Geräts hinweg: Wer
arbeitet, bleibt angemeldet. Ungenutzt endet sie nach **sieben Tagen**, auf jeden Fall aber
**30 Tage nach dem Anmelden**.

Ab einem Tag vor diesem Ende steht oben in der Kopfleiste „Anmeldung endet“ mit Tag und Uhrzeit.
Eine Stunde vorher fragt ein Hinweis einmal, ob die Anmeldung jetzt erneuert werden soll;
„Später“ schließt ihn. „Erneuern“, im Hinweis oder in der Kopfleiste, öffnet die Anmeldung über
der Seite. Die Seite bleibt dabei sichtbar, offene Formulare behalten ihre Eingaben, und danach
gilt die Anmeldung wieder 30 Tage. Ohne Verbindung zum Server lässt sich nicht erneuern; die
Seite bleibt bis dahin nutzbar. Die Anmeldung über die Organisation (SSO) verlässt die Seite,
ungesicherte Eingaben gehen dabei verloren. Meldet sich im Dialog jemand anderes an, lädt die
Seite neu.

Wer sich im selben Browser erneut anmeldet, ersetzt damit die bisherige Anmeldung; in der Liste
der Anmeldungen steht sie danach nur einmal.

Die Anmeldung einer App über den Browser (Mac, iPhone, Android) endet spätestens dann, wenn die
Browser-Anmeldung, aus der sie kam, ihre 30 Tage erreicht; bis dahin verlängert sie sich mit der
Benutzung der App. Steht dieses Ende in weniger als einem Tag an, verlangt der Browser zuerst eine
neue Anmeldung. Abmelden im Browser beendet die App-Anmeldung nicht.

Eine Anmeldung endet außerdem, wenn

- die Administration die Person deaktiviert: sofort, auf allen Geräten;
- die Administration ein Einmalpasswort vergibt: sofort, auf allen Geräten;
- die Person ihr Passwort ändert: alle **anderen** Anmeldungen dieses Kontos enden, das Gerät,
  an dem geändert wurde, bleibt angemeldet.

### Wenn die Anmeldung während der Arbeit endet

Endet die Anmeldung, während eine Seite offen ist, bleibt die Seite stehen, und darüber erscheint
der Dialog „Sitzung beendet“. Die Seite ist dabei vollständig verdeckt. Nach der Anmeldung mit
demselben Konto geht die Arbeit dort weiter, wo sie stand: offene Formulare und Dialoge behalten
ihre Eingaben, die Daten laden neu, und vorgemerkte Einträge gehen hinaus. Meldet sich jemand
anderes an, lädt die Seite neu; ungesicherte Eingaben gehen dabei verloren. Die Anmeldung über
die Organisation (SSO) verlässt die Seite, auch dann gehen ungesicherte Eingaben verloren.

Ohne Anmeldung schließt sich die Seite nach **15 Minuten**, ebenso mit „Abmelden“ im Dialog; die
Anmeldeseite zeigt dann „Sitzung beendet – bitte erneut anmelden“. Was auf dem Gerät gespeichert
war, löscht es schon beim Erscheinen des Dialogs wie bei jedem Ende einer Anmeldung. Gekoppelte
Geräte zeigen weiter „Kopplung beendet“.

### Was das Abmelden löscht

Beim Abmelden löscht das Gerät, was der Server wieder liefern kann oder was nur dieser Person
gehört:

- das vorgehaltene Lagebild für die Arbeit ohne Netz,
- zwischengespeicherte Orte und Erfassungshilfen,
- die beim Zählen der Ausgabe zuletzt gewählte Verpflegungsstelle je Einsatz,
- welche Startlisten „Einsatz starten“ im Überblick ausgeblendet sind,
- die zuletzt verwendeten Absender und Empfänger aus Einsatztagebuch und Meldungen,
- die zuletzt gezählte Zahl vorgemerkter und abgelehnter Einträge, mit der die Kopfleiste
  „NICHT GESENDET“ und „PRÜFEN“ schon beim Laden zeigt,
- ungesendete Entwürfe im Einsatztagebuch.

**Es bleiben** die vorgemerkten Einträge, die noch nicht beim Server angekommen sind (siehe
[Arbeiten ohne Netz](ohne-netz.md)). Sie gehören der Person, die sie erfasst hat, und gehen erst
hinaus, wenn sie sich auf diesem Gerät wieder anmeldet. Wer abmeldet, während die Betriebszeile
noch „ausstehend“ zeigt, lässt diese Einträge also auf dem Gerät liegen. Besser: erst mit Netz
warten, bis nichts mehr aussteht, dann abmelden.

Ebenfalls bleiben die Einstellungen des Geräts: Darstellung, Bediendichte, Helligkeit.

### Gemeinsam genutzte Geräte

An einem Gerät, das mehrere Personen nutzen (Einsatzleitwagen, Stelle mit Schichtbetrieb), gilt:
**nach jeder Schicht abmelden.** Wer an einem Gerät mit fremder, laufender Anmeldung
weiterarbeitet, schreibt unter fremdem Namen; jeder Eintrag trägt den Namen der angemeldeten
Person.

Meldet sich in einem zweiten Fenster desselben Browsers eine andere Person an, zeigt das erste
Fenster „Anderer Benutzer angemeldet“. Es speichert dann nichts mehr unter dem bisherigen Namen.
Vorgemerkte Einträge der bisherigen Person bleiben für sie liegen, ungesicherte Eingaben in diesem
Fenster gehen verloren.

### Gekoppelte Geräte

- Ein Kopplungscode gilt **10 Minuten und nur einmal** und ist nur beim Ausstellen sichtbar.
- Eine Kopplung gilt **24 Stunden**. Die Einsatzverwaltung kann sie verlängern, höchstens bis
  72 Stunden ab dem Zeitpunkt der Verlängerung.
- Ein gekoppeltes Gerät zeigt nur seine Ansicht in diesem einen Einsatz.
- Für die Arbeit ohne Netz hält es einen engen Stand seiner Ansicht, höchstens 24 Stunden nach
  der letzten Verbindung und höchstens bis zum Ende der Kopplung (siehe
  [Arbeiten ohne Netz](ohne-netz.md)). „Kopplung beendet“ und „Gerät abmelden …“ löschen ihn.

Die Kopplung endet mit dem Widerruf durch die Einsatzverwaltung, mit ihrem Ablauf und mit dem
Abschluss des Einsatzes; das Gerät zeigt dann „Kopplung beendet“. „Gerät abmelden …“ im
Gerätemenü nimmt das Gerät ebenfalls aus dem Einsatz. Zurück kommt es in jedem Fall nur mit einem
neuen Code.
