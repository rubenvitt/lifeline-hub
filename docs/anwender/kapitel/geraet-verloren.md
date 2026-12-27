---
titel: Gerät verloren
gruppen: [alle, administration]
reihenfolge: 30
quellen: [crates/lifeline-fachmodule/src/auth/session.rs, src/routes/benutzer.rs, src/routes/geraet.rs, frontend/src/offline/geraetRaeumung.ts, frontend/src/offline/lagebildStart.ts, frontend/src/offline/lagebildSitzung.ts, frontend/src/api/queryKeys.ts, frontend/src/pages/ProfilPage.tsx, frontend/src/pages/BenutzerPage.tsx, frontend/src/pages/einstellungen/EinsatzGeraete.tsx, frontend/src/auth/SitzungsListe.tsx, src/routes/sitzung.rs]
---

## Überblick

Wer ein Gerät verliert, auf dem Lifeline Hub angemeldet war, meldet das **sofort** der
Einsatzverwaltung oder der Administration der Organisation, auch wenn das Gerät gesperrt war. Die
Person selbst, die Administration und die Einsatzverwaltung können die Anmeldung auf dem verlorenen
Gerät beenden, jede auf ihrem Weg. War auf dem Gerät die Authenticator-App für den zweiten Faktor,
setzt die Administration ihn zurück.

## Abläufe

### Eigene Anmeldungen beenden

Für Personen, die an einem anderen Gerät noch angemeldet sind:

1. Im „Benutzermenü“ „Profil“ öffnen.
2. Unter „Anmeldungen“ beim verlorenen Gerät „Beenden“ wählen. Ist unklar, welche Zeile es ist,
   beendet „Alle anderen beenden“ alle Anmeldungen außer der eigenen.

Ein neues Passwort („Passwort ändern“ unter „Sicherheit“) beendet ebenfalls alle anderen
Anmeldungen des Kontos (siehe [Profil und Sicherheit](profil-sicherheit.md)).

### Anmeldungen einer Person beenden

Für die Administration:

1. In der Verwaltung „Benutzer“ öffnen und die Person über „Name oder Benutzername“ suchen.
2. Im Aktionsmenü ihrer Zeile „Anmeldungen“ wählen.
3. Im Dialog „Anmeldungen · …“ beim verlorenen Gerät „Beenden“ wählen. „Alle beenden“ beendet
   jede Anmeldung der Person.

   ![Dialog „Anmeldungen“ einer Person mit zwei Geräten, je mit „Beenden“, darunter „Alle beenden“](../bilder/geraet-verloren/anmeldungen-einer-person.png)

### Person deaktivieren

Für die Administration:

1. In der Verwaltung „Benutzer“ öffnen.
2. Im Aktionsmenü der Zeile der Person „Deaktivieren“ wählen; eine Rückfrage gibt es nicht.
3. Sobald die Person wieder ein sicheres Gerät hat, im selben Menü „Reaktivieren“ wählen.

### Zweiten Faktor zurücksetzen

Für die Administration, wenn mit dem Gerät die Authenticator-App verloren ist und die Person keinen
Wiederherstellungscode mehr hat:

1. In der Verwaltung „Benutzer“ öffnen und die Person über „Name oder Benutzername“ suchen.
2. Im Aktionsmenü ihrer Zeile „Zweiten Faktor zurücksetzen …“ wählen. Der Eintrag steht nur bei
   Personen, die einen zweiten Faktor eingerichtet haben.
3. Die Rückfrage „Zweiten Faktor von … zurücksetzen?“ mit „Zweiten Faktor zurücksetzen“
   bestätigen.

   ![Rückfrage „Zweiten Faktor von Erik Beispiel zurücksetzen?“ mit den Folgen und dem roten Knopf „Zweiten Faktor zurücksetzen“](../bilder/geraet-verloren/zweiten-faktor-zuruecksetzen.png)

4. Der Person Bescheid geben: Sie meldet sich mit dem Passwort an und richtet im Profil einen neuen
   zweiten Faktor ein (siehe [Profil und Sicherheit](profil-sicherheit.md)).

### Gekoppeltes Gerät widerrufen

Für die Einsatzverwaltung:

1. In den Einstellungen des Einsatzes „Geräte“ öffnen.
2. Beim Gerät das Aktionsmenü öffnen und „Widerrufen …“ wählen.
3. Die Rückfrage „… widerrufen?“ mit „Widerrufen“ bestätigen.

## Hintergrund

### Warum sofort

Eine Anmeldung verlängert sich mit jeder Benutzung, bis zu 30 Tage lang. Wer ein entsperrtes Gerät
mit laufender Anmeldung findet, arbeitet bis dahin mit allen Rechten der Person weiter, sieht die aktuelle Lage und kann
schreiben. Das ist das größere Risiko; die vorgehaltenen Daten auf dem Gerät kommen hinzu.

### Was die einzelnen Wege bewirken

- **Anmeldung beenden** (im Profil oder in der Verwaltung) wirkt sofort und nur auf diese
  Anmeldung. Konto, Passwort und zweiter Faktor bleiben unverändert; die Person meldet sich auf
  einem sicheren Gerät normal wieder an.
- **Passwort ändern** beendet alle anderen Anmeldungen des Kontos; das Gerät, an dem geändert
  wurde, bleibt angemeldet.
- **Einmalpasswort vergeben** (Verwaltung, im Bearbeiten-Dialog der Person) beendet sofort jede
  Anmeldung der Person und ersetzt ihr Passwort; sie legt bei der nächsten Anmeldung ein eigenes
  fest (siehe [Anmelden und Abmelden](anmelden-abmelden.md)).
- **Person deaktivieren** beendet sofort jede Anmeldung der Person auf allen Geräten.
  „Reaktivieren“ lässt Passwort und zweiten Faktor unverändert.
- **Zweiten Faktor zurücksetzen** beendet sofort jede Anmeldung der Person und löscht den
  Schlüssel der Authenticator-App samt allen Wiederherstellungscodes. Bis zur neuen Einrichtung
  genügt das Passwort. Rückgängig machen lässt sich das nicht; die alte App erzeugt danach nur
  noch ungültige Codes. Der Server hält das Zurücksetzen in der Admin-Spur fest
  („Zugangsprotokoll“ der Verwaltung).
- **Gekoppeltes Gerät widerrufen**: Das Gerät verliert sofort jeden Zugriff, seine Einträge
  bleiben. Sobald es den Server erreicht, zeigt es „Kopplung beendet“ und löscht seinen Stand für
  die Arbeit ohne Netz. Das Einsatztagebuch hält den Widerruf fest.

**Push-Meldungen der iOS-App** hängen nicht an der Anmeldung allein: sie kommen auch nach deren
Ablauf weiter. „Anmeldung beenden“ beendet nur die Meldungen dieser einen Anmeldung; steht die des
verlorenen iPhones nicht mehr in der Liste, reicht das nicht. Alle Wege, die alle Anmeldungen der
Person beenden („Alle beenden“, Deaktivieren, Zweiten Faktor zurücksetzen, Einmalpasswort),
beenden auch alle ihre Meldungen, auch die eines solchen iPhones. „Passwort ändern“ und „Alle
anderen beenden“ lassen nur die Meldungen des eigenen Geräts stehen.

### Was danach auf dem verlorenen Gerät passiert

Sobald das Gerät das nächste Mal den Server erreicht, ist die Anmeldung ungültig. Das Gerät meldet
sich dann selbst ab und löscht das vorgehaltene Lagebild sowie zwischengespeicherte Orte und
Erfassungshilfen.

Zwei Grenzen bleiben:

- **Ohne Netz merkt das Gerät nichts.** Bis 24 Stunden nach seiner letzten Verbindung bleibt der
  vorgehaltene Stand dort lesbar (siehe [Arbeiten ohne Netz](ohne-netz.md)). Ein gekoppeltes
  Gerät hält einen engeren Stand, höchstens bis zum Ende seiner Kopplung; am UHS-Tablet und
  UHS-Laptop gehört die Patientenliste der eigenen UHS dazu. Ein ausgeschaltetes Gerät erfährt
  vom Widerruf erst, wenn es wieder Netz hat; bis dahin oder bis die Frist abläuft bleibt sein
  Stand lesbar, und es schützt nur die Bildschirmsperre. Die Kopplung trotzdem sofort widerrufen.
- **Vorgemerkte Einträge bleiben** auf dem Gerät, bis sie gesendet oder verworfen sind.

### Vorbeugen

- Jedes Gerät mit Lifeline Hub hat eine **Bildschirmsperre**, die sich nach kurzer Zeit von selbst
  einschaltet, und eine eingeschaltete **Geräteverschlüsselung**. Bei Telefonen und Tablets mit
  Code ist sie ab Werk an, bei Windows-Rechnern ohne BitLocker oft nicht. Am UHS-Tablet und
  UHS-Laptop ist die Bildschirmsperre Pflicht: sie halten Patientendaten ohne Netz bis zu
  24 Stunden.
- An gemeinsam genutzten Geräten nach jeder Schicht abmelden (siehe
  [Anmelden und Abmelden](anmelden-abmelden.md)).
