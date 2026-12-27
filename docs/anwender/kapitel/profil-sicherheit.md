---
titel: Profil und Sicherheit
gruppen: [alle]
reihenfolge: 60
quellen: [frontend/src/pages/ProfilPage.tsx, frontend/src/components/AnzeigeLeisten.tsx, frontend/src/anzeige/ZeitdarstellungGeraetWahl.tsx, frontend/src/pages/BenutzerPage.tsx, frontend/src/auth/PasswortAendernDialog.tsx, frontend/src/auth/TotpPasswortDialog.tsx, frontend/src/auth/SitzungsListe.tsx, frontend/src/auth/PasskeyListe.tsx, frontend/src/auth/PasskeyHinzufuegenDialog.tsx, frontend/src/api/auth.ts, frontend/src/api/passkeys.ts, frontend/src/api/bestaetigung.ts, frontend/src/pages/LoginPage.tsx, src/routes/auth.rs, src/routes/bestaetigung.rs, src/routes/passkeys.rs, src/routes/sitzung.rs, crates/lifeline-fachmodule/src/auth/bestaetigung.rs, src/routes/benutzer.rs, crates/lifeline-fachmodule/src/auth/session.rs, crates/lifeline-fachmodule/src/auth/totp/, crates/lifeline-fachmodule/src/auth/geraet_bezeichnung.rs, crates/lifeline-fachmodule/src/auth/passwort_pruefung.rs]
---

## Überblick

Im **Profil** sieht jede Person ihr Konto und schützt es selbst: Sie ändert ihr Passwort,
richtet einen zweiten Faktor oder einen Passkey ein und beendet Anmeldungen auf anderen Geräten.
Welche dieser Abschnitte erscheinen, hängt davon ab, wie sich die Person anmeldet und was der
Betrieb der Instanz anbietet.

## Abläufe

### Das Profil öffnen

1. Oben rechts das „Benutzermenü“ öffnen und „Profil“ wählen. In der Sprungpalette führt
   „Profil“ ebenfalls dorthin.
2. Unter „Konto“ stehen Anzeigename, Benutzername, „Rollen“ und Organisation.

   ![Profilseite mit den Abschnitten „Konto“, „Sicherheit“ mit Passwort und zweitem Faktor sowie „Anmeldungen“](../bilder/profil-sicherheit/profil.png)

### Darstellung, Bediendichte und Helligkeit dieses Geräts wählen

1. Im Profil unter „Darstellung auf diesem Gerät“ in den Leisten „Darstellung“, „Bediendichte“
   und „Helligkeit in %“ den Wert wählen. Jede Wahl gilt sofort.

Es sind dieselben Leisten wie im Benutzermenü unter „Anzeige“; was gilt, beschreibt das Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md).

### Die Zeitdarstellung dieses Geräts wählen

Zeiten stehen in der App als taktische Datum-Zeit-Gruppe („101430okt26“, in Listen „1430“ für
heute und „091430“ für andere Tage), sofern Einsatz oder Organisation nichts anderes vorgeben.

1. Im Profil unter „Darstellung auf diesem Gerät“ „Taktisch“ oder „Datum und Uhrzeit“
   („10.10.26 14:30“) wählen. Die Wahl wirkt sofort in allen offenen Ansichten, auch in
   Zeitfeldern.
2. „Vorgabe“ stellt zurück auf die Einstellung von Einsatz und Organisation.

Die Wahl gilt nur auf diesem Gerät und bleibt nach dem Abmelden stehen. In der Sprungpalette
stehen dieselben Einträge als „Zeitdarstellung: …“. Ausdrucke folgen Einsatz und Organisation,
nie dieser Wahl; beim Drucken lässt sich eine andere Schreibweise wählen (Kapitel
[Drucken und Export](drucken-export.md)).

### Das Passwort ändern

1. Im Profil unter „Sicherheit“ „Passwort ändern“ wählen.
2. „Bisheriges Passwort“ eingeben, dann zweimal das neue Passwort („Neues Passwort“, „Neues
   Passwort wiederholen“), mindestens 8 Zeichen. Ein häufiges Passwort lehnt die App ab, mit
   eingeschalteter Leckprüfung auch eines aus bekannten Datenlecks: „Dieses Passwort ist aus
   bekannten Datenlecks bekannt und deshalb unsicher. Bitte ein anderes wählen.“
3. „Passwort ändern“ wählen. Die App meldet „Passwort geändert. Andere Anmeldungen dieses Kontos
   sind beendet.“

### Den zweiten Faktor einrichten

Vorher eine Authenticator-App auf dem Telefon bereitlegen.

1. Im Profil unter „Zweiter Faktor (Code aus App)“ „Zweiten Faktor einrichten“ wählen.
2. Das „Aktuelle Passwort“ eingeben und „Weiter“ wählen.
3. Den QR-Code mit der Authenticator-App scannen. Ohne Kamera den „Schlüssel zur manuellen
   Eingabe“ in die App übernehmen.

   ![Abschnitt „Sicherheit“ während der Einrichtung: QR-Code, Schlüssel zur manuellen Eingabe und das Feld für den Code aus der Authenticator-App](../bilder/profil-sicherheit/zweiter-faktor.png)

4. Den sechsstelligen Code aus der App eingeben. Mit der sechsten Ziffer bestätigt die Seite
   selbst; sonst „Bestätigen“ wählen. Meldet die Seite „Keine offene Einrichtung. Bitte neu
   beginnen.“, „Neu beginnen“ wählen und bei Schritt 2 weitermachen; den alten Eintrag in der
   Authenticator-App löschen.
5. Unter „Wiederherstellungscodes jetzt sichern“ die zehn Codes sichern, etwa mit „Codes
   kopieren“, und an einem sicheren Ort außerhalb des Telefons ablegen.

Danach steht dort „Zweiter Faktor aktiv“, und jede Anmeldung mit Passwort fragt nach dem Code
(siehe [Anmelden und Abmelden](anmelden-abmelden.md)).

### Einen Passkey hinzufügen

Der Abschnitt „Passkey“ erscheint nur, wenn der Betrieb Passkeys freigeschaltet hat (siehe
Hintergrund).

1. Im Profil unter „Sicherheit“, „Passkey“ „Passkey hinzufügen“ wählen.
2. Liegt die Anmeldung mehr als zehn Minuten zurück, verlangt der Dialog zuerst eine Bestätigung
   („Vor dem Anlegen eines Passkeys die Anmeldung bestätigen.“). Je nach Konto:
   - „Aktuelles Passwort“ eingeben, bei aktivem zweitem Faktor dazu den „Code aus der
     Authenticator-App“, und „Bestätigen“ wählen;
   - „Mit vorhandenem Passkey bestätigen“ wählen und den Passkey am Gerät freigeben;
   - „Bei … neu anmelden“ wählen; der Knopf nennt den Anmeldedienst der Organisation wie die
     Anmeldeseite (ohne Namen „Bei der Organisation neu anmelden“). Die Seite wechselt zum
     Anmeldedienst und kehrt nach der Eingabe zum Profil zurück; der Dialog steht dann beim
     zweiten Schritt.
3. Im zweiten Schritt die „Bezeichnung“ prüfen oder ändern (Vorgabe „Passkey vom 30.11.2026“,
   höchstens 80 Zeichen) und „Passkey anlegen“ wählen. Das Gerät fragt nach Fingerabdruck,
   Gesichtserkennung oder PIN. Die App meldet „Passkey angelegt“.

Bestätigen und Anlegen sind zwei getrennte Schritte, weil Browser eine Passkey-Abfrage nur nach
einem frischen Klick zulassen. Ist die Bestätigung während des Dialogs abgelaufen, springt er auf
den ersten Schritt zurück; eine geänderte Bezeichnung steht nach der Bestätigung wieder da.

### Einen Passkey entfernen

1. Im Profil unter „Passkey“ in der Liste bei dem Passkey „Entfernen“ wählen. Jede Zeile nennt die
   Bezeichnung, wann der Passkey angelegt und wann er zuletzt benutzt wurde („noch nie benutzt“,
   wenn mit ihm noch niemand angemeldet war).
2. In der Rückfrage entscheiden, ob „Auch alle anderen Anmeldungen beenden“ gelten soll. Das
   Häkchen ist vorab gesetzt: Alle anderen Anmeldungen der Person enden, die eigene bleibt.
3. Mit „Entfernen“ bestätigen. Die App meldet, was geschehen ist, etwa „1 Passkey entfernt“
   oder bei gesetztem Häkchen „1 Passkey entfernt · 2 Anmeldungen beendet“.

Der Passkey lässt sich danach nicht wiederherstellen; ein neuer braucht wieder eine bestätigte
Anmeldung. Das Entfernen selbst verlangt keine Bestätigung.

### Anmeldungen auf anderen Geräten beenden

1. Im Profil den Abschnitt „Anmeldungen“ ansehen. Jede Zeile nennt das Gerät (Browser und
   Betriebssystem), wann dort angemeldet wurde und wann es zuletzt aktiv war. Das Gerät, an dem
   gerade gearbeitet wird, trägt „dieses Gerät“.

   ![Abschnitt „Anmeldungen“ mit drei Geräten; das eigene trägt „dieses Gerät“, die beiden anderen den Knopf „Beenden“, darunter „Alle anderen beenden“](../bilder/profil-sicherheit/anmeldungen.png)

2. Bei einem fremden oder verlorenen Gerät „Beenden“ wählen. Sind es mehrere, beendet „Alle
   anderen beenden“ alle außer dem eigenen.

Es gibt keine Rückfrage: Wer eine Anmeldung versehentlich beendet hat, meldet sich auf jenem Gerät
neu an.

## Hintergrund

### Welche Abschnitte erscheinen

- **Passwort** und **zweiter Faktor** erscheinen nur, wenn die Instanz die Anmeldung mit Passwort
  anbietet und das Konto ein eigenes Passwort hat. Wer sich nur über die Organisation (SSO)
  anmeldet, hat beides nicht.
- **Passkey** erscheint nur, wenn der Betrieb Passkeys freigeschaltet hat und die Verbindung
  verschlüsselt ist (`https`). Danach meldet „Mit Passkey anmelden“ auf der Anmeldeseite ohne
  Passwort an. In der Mac-App lässt sich kein Passkey einrichten; dort steht „Nur im Browser
  einrichtbar; Anmeldung über „Im Browser anmelden““. Die Liste der vorhandenen Passkeys steht
  auch dort, wo keiner angelegt werden kann.
- **Anmeldungen** sieht jede Person.

Anzeigename und Rollen ändert nur die Administration; Benutzername und Organisation bleiben
fest.

### Passwort

Ein neues Passwort beendet sofort alle **anderen** Anmeldungen des Kontos; das Gerät, an dem es
geändert wurde, bleibt angemeldet. Ändern kann das eigene Passwort nur die Person selbst, hier im
Profil und mit dem bisherigen Passwort.

Ist das Passwort vergessen, vergibt die Administration ein **Einmalpasswort** (siehe
[Benutzer](benutzer.md)). Es wählt nicht die Administration, der Server erzeugt es. Das
bisherige Passwort gilt damit sofort nicht mehr, und alle Anmeldungen der Person enden, auf allen
Geräten. Mit dem Einmalpasswort meldet sich die Person an und legt sofort ein
eigenes Passwort fest (siehe [Anmelden und Abmelden](anmelden-abmelden.md)). Für das eigene Konto
vergibt die Administration kein Einmalpasswort; ihr Passwort ändert sie wie jede Person im Profil.

### Zweiter Faktor

Der zweite Faktor schützt die Anmeldung **mit Passwort**: Ohne den Code aus der App kommt
niemand hinein, auch mit dem richtigen Passwort nicht. Anmeldungen mit Passkey oder über die
Organisation fragen ihn nicht ab.

- Jeder Code gilt nur einmal; ein mitgelesener Code öffnet keine zweite Anmeldung.
- Eine begonnene Einrichtung gilt **15 Minuten** und für höchstens **fünf** Codes. Danach ist sie
  verworfen, und es geht nur mit „Neu beginnen“ und dem aktuellen Passwort weiter. So kann
  niemand, der an einem fremden, angemeldeten Gerät sitzt, den Code einer liegen gebliebenen
  Einrichtung erraten.
- Nach **fünf falschen Codes** in Folge ist der zweite Faktor des Kontos **15 Minuten** gesperrt.
  Wiederherstellungscodes gehen auch während der Sperre.
- Die **Wiederherstellungscodes** zeigt die App nur einmal, direkt nach der Einrichtung. Jeder
  gilt für eine Anmeldung. Sie sind der einzige eigene Weg hinein, wenn das Telefon mit der App
  fehlt.
- Abschalten oder auf ein neues Telefon umziehen kann die Person den zweiten Faktor nicht selbst:
  Ist er aktiv, lehnt die App eine neue Einrichtung ab. Zurücksetzen kann ihn nur ein
  System-Admin in der Benutzerverwaltung (siehe [Gerät verloren](geraet-verloren.md)); dabei
  enden alle Anmeldungen der Person, und die alten Wiederherstellungscodes verfallen. Danach
  richtet die Person ihn hier neu ein.

### Passkey und Bestätigung

Ein Passkey ist ein dauerhafter Zugang: Er meldet ohne Passwort und ohne zweiten Faktor an und
überlebt einen Passwortwechsel. Deshalb legt ihn nur an, wer sich kurz zuvor ausgewiesen hat; wer
ein unbeaufsichtigtes Gerät mit offener Anmeldung findet, kommt so nicht zu einem eigenen Passkey.

- **Das Bestätigungsfenster** dauert zehn Minuten und hängt an der einzelnen Anmeldung. Eine frische
  Anmeldung mit Passwort (mit Code, falls ein zweiter Faktor aktiv ist), mit Passkey oder über die
  Organisation gilt schon als Bestätigung. Anmeldungen der Mac- oder iOS-App über den Browser und
  gekoppelte Geräte gelten beim Anmelden nie als bestätigt.
- **Wiederherstellungscodes** bestätigen nicht; es braucht den aktuellen Code der Authenticator-App.
- **Konten ohne Passwort** (nur Passkey oder nur Organisation) bestätigen sich mit dem vorhandenen
  Passkey bzw. durch eine Neuanmeldung bei der Organisation. Der Anmeldedienst der Organisation muss
  dafür die Zeit der Anmeldung mitliefern (siehe `docs/betrieb-oidc.md`); sonst scheitert die
  Bestätigung und kein Passkey lässt sich anlegen.
- **Administration unter Passkey-Pflicht** bestätigt sich nie mit dem Passwort, nur mit einem
  Passkey oder über die Organisation.
- **Zu viele Fehlversuche** (Passwort oder Code) sperren die Bestätigung wie die Anmeldung für
  kurze Zeit.
- **Der letzte Passkey** eines Kontos unter Passkey-Pflicht lässt sich nicht entfernen („Unter
  der Passkey-Pflicht bleibt mindestens ein Passkey. Zuerst einen neuen Passkey anlegen.“); sonst
  stünde dem Passwort-Login wieder offen, was die Pflicht verhindern soll. Ein Konto ohne nutzbares
  Passwort (Anmeldung über die Organisation) entfernt auch den letzten.
- Anlegen und Entfernen stehen im Zugangsprotokoll (siehe [Zugangsprotokoll](zugangsprotokoll.md)).
  Die Administration sieht die Passkeys jedes Kontos in der Benutzerverwaltung und entfernt sie dort
  (siehe [Benutzer](benutzer.md)).

### Anmeldungen

Eine Anmeldung verlängert sich mit der Benutzung und endet spätestens 30 Tage nach dem Anmelden
(siehe [Anmelden und Abmelden](anmelden-abmelden.md)). Die Liste zeigt alle laufenden Anmeldungen des
Kontos. Die Gerätebezeichnung ist grob, etwa „Firefox · Windows“; mehr speichert der Server über
das Gerät nicht. „Zuletzt“ schreibt er nur alle fünf Minuten fort, darunter steht „gerade eben“.

- **Beenden** wirkt sofort: Das Gerät verliert jeden Zugriff, offene Live-Verbindungen brechen
  ab. Sobald das Gerät den Server erreicht, meldet es sich ab und räumt das vorgehaltene Lagebild.
  Konto, Passwort und zweiter Faktor bleiben unverändert.
- Die eigene, laufende Anmeldung steht ohne „Beenden“ da: Sie endet über „Abmelden“.
- Gekoppelte Geräte erscheinen nicht in der Liste; sie widerruft die Einsatzverwaltung (siehe
  [Gerät verloren](geraet-verloren.md)).

Dieselbe Liste für jede Person ihrer Organisation öffnet ein System-Admin in der Verwaltung unter
„Benutzer“ mit „Anmeldungen“. Jede beendete Anmeldung wird protokolliert, beim Admin mit seinem
Namen.
