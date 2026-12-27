---
titel: Benutzer
gruppen: [administration]
reihenfolge: 650
quellen: [frontend/src/pages/BenutzerPage.tsx, frontend/src/einsatz/rollenVokabular.ts, frontend/src/instanz/herkunft.tsx, frontend/src/auth/EinmalpasswortVergeben.tsx, frontend/src/auth/SitzungsListe.tsx, frontend/src/admin/adminNav.tsx, frontend/src/einsatz/schreibrecht.ts, frontend/src/pages/LoginPage.tsx, src/routes/benutzer.rs, src/routes/passkeys.rs, frontend/src/auth/PasskeyListe.tsx, src/routes/sitzung.rs, crates/lifeline-fachmodule/src/auth/session.rs, crates/lifeline-fachmodule/src/auth/mod.rs, crates/lifeline-fachmodule/src/auth/oidc/provisioning.rs, crates/lifeline-fachmodule/src/instanz/stammdaten/uebernehmen.rs, frontend/src/admin/AdminLayout.tsx, src/routes/personal.rs, src/routes/fahrzeug.rs]
---

## Überblick

Unter „Benutzer“ in der Verwaltung legen System-Admins die Konten der Personen an, die mit
Lifeline Hub arbeiten, vergeben ihre Rollen in System und Organisation, sehen ihre laufenden
Anmeldungen, vergeben ein Einmalpasswort, wenn jemand sein Passwort vergessen hat, setzen einen
verlorenen zweiten Faktor zurück und deaktivieren Konten, die nicht mehr gebraucht werden. Was
eine Person in einem einzelnen Einsatz darf, regelt dagegen ihre Rolle im Einsatz, siehe
[Rechte im Einsatz](rechte-im-einsatz.md) und [Einsatzrollen](einsatzrollen.md).

## Abläufe

### Einen Benutzer anlegen

Für System-Admins:

1. Oben „Verwaltung“ öffnen und „Benutzer“ wählen.
2. „Benutzer anlegen“ wählen.
3. „Anzeigename“, „Benutzername“ und ein „Passwort“ mit mindestens acht Zeichen eintragen.
4. Unter „Weitere Angaben“ bei Bedarf die „Rolle in der Verwaltung“ und die „Rolle in der
   Organisation“ wählen. Aufgeklappt steht unter jeder Rolle, was sie darf.

   ![Dialog „Neuen Benutzer anlegen“ mit Anzeigename, Benutzername, Passwort und den aufgeklappten Rollen](../bilder/benutzer/benutzer-anlegen.png)

5. „Anlegen“ wählen und der Person Benutzername und Passwort auf sicherem Weg mitteilen. Bei der
   ersten Anmeldung legt sie ein eigenes Passwort fest.

### Rollen eines Benutzers ändern

1. Unter „Benutzer“ im Aktionsmenü der Zeile der Person „Bearbeiten“ wählen.
2. Im Dialog „Benutzer bearbeiten“ „Anzeigename“, „Rolle in der Verwaltung“ oder „Rolle in der
   Organisation“ ändern.
3. „Speichern“ wählen.

Der Benutzername lässt sich nicht ändern.

### Die neue Oberfläche in Übungen einschalten

Für System-Admins:

1. Unter „Benutzer“ im Aktionsmenü der Zeile der Person „Bearbeiten“ wählen.
2. Im Dialog „Benutzer bearbeiten“ den Schalter „Neue Oberfläche in Übungen“ ein- oder
   ausschalten. Er wird sofort gespeichert, ohne „Speichern“, und wirkt bei der Person, sobald sie
   die Seite neu lädt.
3. Den Dialog schließen.

### Ein Einmalpasswort vergeben

Hat eine Person ihr Passwort vergessen:

1. Unter „Benutzer“ im Aktionsmenü der Zeile der Person „Bearbeiten“ wählen.
2. Im Dialog „Benutzer bearbeiten“ unter „Passwort“ „Einmalpasswort vergeben“ wählen und die
   Rückfrage mit „Einmalpasswort vergeben“ bestätigen.
3. Das angezeigte Einmalpasswort der Person auf sicherem Weg mitteilen, etwa am Telefon; der
   Knopf daneben kopiert es.

   ![Dialog „Benutzer bearbeiten“ mit dem angezeigten Einmalpasswort für Kim Beispiel und dem Kopierknopf](../bilder/benutzer/einmalpasswort.png)

4. Den Dialog schließen. Das Einmalpasswort ist danach nicht mehr abrufbar.

### Anmeldungen einer Person beenden

1. Unter „Benutzer“ im Aktionsmenü der Zeile der Person „Anmeldungen“ wählen.
2. Bei einem Gerät „Beenden“ wählen, oder „Alle beenden“, um die Person überall abzumelden.

   ![Dialog „Anmeldungen · Kim Beispiel“ mit zwei Geräten, je einem Knopf „Beenden“ und dem Knopf „Alle beenden“](../bilder/benutzer/anmeldungen.png)

3. „Schließen“ wählen.

### Einen Benutzer deaktivieren

1. Unter „Benutzer“ im Aktionsmenü der Zeile der Person „Deaktivieren“ wählen.

   ![Liste der Benutzer mit dem offenen Aktionsmenü bei Kim Beispiel: „Bearbeiten“, „Anmeldungen“ und, rot hinter einem Trenner, „Deaktivieren“](../bilder/benutzer/benutzerliste.png)

2. Ist die Person in einem laufenden Einsatz die letzte aktive Person mit „Zugriff verwalten“,
   fragt die App „… ist die letzte Person mit „Zugriff verwalten““ und nennt die Einsätze.
   „Trotzdem deaktivieren“ deaktiviert; danach eine neue Einsatzverwaltung bestimmen (siehe
   [Rechte im Einsatz](rechte-im-einsatz.md)).
3. Soll die Person wieder arbeiten, im selben Menü „Reaktivieren“ wählen.

### Ein neues SSO-Konto freischalten

Wer sich zum ersten Mal über die Organisation (SSO) anmeldet, legt ein Konto an, das zunächst
deaktiviert ist. Die Person sieht beim Anmelden, dass sie auf Freischaltung wartet.

1. Unter „Benutzer“ die Zeile der Person suchen; sie steht als „deaktiviert“.
2. Im Aktionsmenü der Zeile „Freischalten“ wählen.
3. Bei Bedarf über „Bearbeiten“ eine Rolle vergeben.

Danach meldet sich die Person über SSO an. Ohne Rolle erreicht sie die Verwaltung nicht und
arbeitet nur in Einsätzen, in die sie jemand mit „Zugriff verwalten“ aufnimmt. Die Stammdaten der
Organisation liest sie erst mit einer Rolle: Fahrzeuge, Material und externe Stellen als Mitglied
eines Einsatzes, die Personalliste mit Telefonnummern nur mit dem Recht, im Modul Personal eines
laufenden Einsatzes zu schreiben (mitgeliefert Einsatzverwaltung und Führungspersonal). Admin und Führungskraft lesen alles. Wer nicht freigeschaltet werden
soll, bleibt einfach deaktiviert.

### Den zweiten Faktor zurücksetzen

1. Unter „Benutzer“ im Aktionsmenü der Zeile der Person „Zweiten Faktor zurücksetzen …“ wählen.
   Der Eintrag steht nur, wenn die Person einen zweiten Faktor eingerichtet hat.
2. Die Rückfrage mit „Zweiten Faktor zurücksetzen“ bestätigen.

Wann das nötig ist und was danach zu tun ist, beschreibt [Gerät verloren](geraet-verloren.md).

### Passkeys einer Person entfernen

1. Unter „Benutzer“ im Aktionsmenü der Zeile der Person „Passkeys …“ wählen. Der Eintrag steht nur,
   wenn die Person Passkeys hat, und nie auf der eigenen Zeile; die Namensspalte nennt ihre Zahl
   („2 Passkeys“).
2. Im Dialog „Passkeys · Name der Person“ bei dem Passkey „Entfernen“ wählen, oder bei mehreren „Alle
   entfernen“. Die Liste nennt Bezeichnung, Anlage und letzte Benutzung.
3. In der Rückfrage entscheiden, ob „Auch alle Anmeldungen dieses Kontos beenden“ gelten soll. Das
   Häkchen ist vorab gesetzt. Mit „Entfernen“ bestätigen; die App meldet, wie viele Passkeys
   entfernt und wie viele Anmeldungen beendet sind.

Steht das Konto unter der Passkey-Pflicht einer verteilenden Instanz (siehe
[Instanzkopplung](instanzkopplung.md)), lässt sich der **letzte** Passkey nicht entfernen; die
Rückfrage nennt den Ausweg: „Einmalpasswort vergeben“, das die Passkeys entfernt und das Passwort in
einem Schritt ersetzt. Hat das Konto kein nutzbares Passwort (Anmeldung über die Organisation, oder
nach „ELW verloren“), geht auch der letzte.

Die eigenen Passkeys verwaltet eine Administratorin im Profil, nicht hier.

## Hintergrund

### Rollen

- **Rolle in der Verwaltung „System-Admin“** (verwaltet Benutzer, Stammdaten, Einstellungen,
  liest Einsätze der Organisation): verwaltet Stammdaten, Einstellungen, Karten, Benutzer
  und Aufbewahrung, liest jeden Einsatz der eigenen Organisation und ändert dort die
  Verwaltungsangaben. Was für den ganzen Server gilt (Anmeldeverfahren, Karten, Sicherung),
  ändert nur der Betreiber; auf einem Server mit einer Organisation ist das jeder System-Admin.
  Betreiber wird man nicht hier, sondern über die Startoption des Servers.
- **Rolle in der Organisation „Führungskraft der Organisation“** (legt Einsätze an, liest jeden
  Einsatz der Organisation): legt Einsätze an, liest jeden Einsatz
  der eigenen Organisation und sieht die Verwaltung zum Nachschlagen. In Modulen, die
  „Führungskraft der Organisation“ oder „Führung im Einsatz“ verlangen, ist sie zugelassen.
- **Beide Rollen „Keine“** (die Vorgabe; die Benutzerliste zeigt „Keine Rolle“): arbeitet nur in Einsätzen,
  in die die Person aufgenommen ist.

Ein neues Konto gehört zur Organisation des System-Admins, der es anlegt. Die Liste zeigt nur
die Konten der eigenen Organisation; Konten anderer Organisationen kann ein System-Admin weder
sehen noch ändern.

Die Rolle „System-Admin“ gilt für die ganze Instanz. Trägt die Instanz mehrere Organisationen,
macht die Benutzerverwaltung deshalb niemanden neu zum System-Admin: Anlegen mit dieser Rolle
oder Ändern einer anderen Rolle auf „System-Admin“ endet mit „Diese Instanz trägt mehrere
Organisationen. Die Rolle System-Admin gilt für alle; die Verwaltung einer Organisation vergibt
sie hier nicht.“ Bestehende System-Admins lassen sich weiter bearbeiten, herabstufen,
deaktivieren und wieder aktivieren. Den letzten aktiven System-Admin einer Organisation kann die
Benutzerverwaltung weder herabstufen noch deaktivieren.

### Anmeldungen beenden

- „Beenden“ fragt nicht nach: wer abgemeldet wurde, meldet sich einfach neu an. Konto, Passwort
  und zweiter Faktor bleiben unberührt.
- Am betroffenen Gerät enden offene Verbindungen sofort, und es räumt das vorgehaltene Lagebild.
- Die Liste nennt das Gerät grob (Browser und System), wann es sich angemeldet hat und wann es
  zuletzt zu sehen war. „Zuletzt“ schreibt der Server nur alle fünf Minuten fort; darunter steht
  „gerade eben“.
- In der eigenen Liste steht das eigene Gerät als „dieses Gerät“ ohne Knopf; es endet nur über
  Abmelden. Statt „Alle beenden“ steht dort „Alle anderen beenden“.
- „Alle beenden“ erscheint erst ab zwei beendbaren Anmeldungen.
- Gekoppelte Geräte stehen nicht in der Liste und enden hier nicht; sie trennt, wer im Einsatz
  „Geräte koppeln“ darf, in den Einstellungen des Einsatzes.

### Deaktivieren

„Deaktivieren“ fragt nur nach, wenn die Person in einem laufenden Einsatz die letzte aktive
Person mit „Zugriff verwalten“ ist: ohne sie dürfte dort niemand mehr Mitglieder aufnehmen oder
Rollen vergeben, bis ein System-Admin oder eine Führungskraft der Organisation eine neue Einsatzverwaltung bestimmt. Sonst wirkt es sofort und beendet
jede Anmeldung der Person. Das Konto bleibt
mit allen Einträgen erhalten; „Reaktivieren“ lässt Passwort und zweiten Faktor unverändert. Wie
das bei einem verlorenen Gerät hilft, beschreibt [Gerät verloren](geraet-verloren.md).

Nicht deaktivieren lassen sich:

- der letzte aktive System-Admin der Organisation („Deaktivieren gesperrt: letzter aktiver
  System-Admin“), damit ihre Verwaltung nie ohne System-Admin bleibt,
- das eigene Konto („Deaktivieren gesperrt: eigenes Konto“).

Bei einem deaktivierten Konto, das sich nur über SSO anmeldet, steht statt „Reaktivieren“ der
Eintrag „Freischalten“; die Wirkung ist dieselbe. Für ein deaktiviertes Konto gibt es keine „Anmeldungen“. Konten gekoppelter Geräte erscheinen
nicht in der Liste.

### Passwort und zweiter Faktor

Die Anmeldeseite sagt „Passwort vergessen? Die Administration der Organisation setzt es
zurück.“ Das geschieht mit „Einmalpasswort vergeben“:

- Der Server erzeugt das Einmalpasswort, drei Vierergruppen aus Kleinbuchstaben und Ziffern ohne
  leicht verwechselbare Zeichen (etwa `kx7m-p4qr-9tzw`). Die Verwaltung zeigt es genau einmal.
- Das bisherige Passwort gilt sofort nicht mehr, und jede Anmeldung der Person endet, auf allen
  Geräten.
- Mit dem Einmalpasswort meldet sich die Person an und legt sofort ein eigenes Passwort fest,
  siehe [Anmelden und Abmelden](anmelden-abmelden.md). Ein zweiter Faktor bleibt eingerichtet und
  wird dabei wie sonst abgefragt.
- Ein zweites Einmalpasswort ersetzt das erste.
- Gesperrt ist die Aktion für das eigene Konto („Gesperrt: eigenes Konto, Passwort im Profil
  ändern“) und für Konten, die sich nur über die Organisation anmelden („Gesperrt: meldet sich
  über SSO an“).

Dasselbe gilt für ein neu angelegtes Konto: Das Passwort aus der Anlage gilt nur für die erste
Anmeldung.

Einen eingerichteten zweiten Faktor setzt die Verwaltung zurück (oben). Dabei enden alle
Anmeldungen der Person, auch die eigene, wenn ein System-Admin das eigene Konto zurücksetzt, und
alle Wiederherstellungscodes verfallen. Bis zur neuen Einrichtung im Profil genügt das Passwort.

### Passkeys

- Ein Passkey meldet ohne Passwort und ohne zweiten Faktor an und bleibt nach einem Einmalpasswort,
  dem Zurücksetzen des zweiten Faktors und dem Beenden von Anmeldungen bestehen. Wer ihn loswerden
  will, entfernt ihn hier; unter der Passkey-Pflicht entfernt das Einmalpasswort ihn selbst.
- Die Person legt Passkeys nur selbst im Profil an, nach einer frischen Bestätigung (siehe
  [Profil und Sicherheit](profil-sicherheit.md)); die Verwaltung legt keinen an.
- Das Entfernen steht im Zugangsprotokoll als „Passkeys entfernt“, mit der Zahl der entfernten
  Passkeys und der beendeten Anmeldungen (siehe [Zugangsprotokoll](zugangsprotokoll.md)).
- Das Entfernen fragt die Person nicht und benachrichtigt sie nicht; offene Anmeldungen enden nur
  mit dem Häkchen.
- „ELW verloren“ nimmt den betroffenen Konten ebenfalls ihre Passkeys (siehe
  [Instanzkopplung](instanzkopplung.md)).

### Anzeigename

Der Anzeigename ist höchstens 200 Zeichen lang. Ab 160 Zeichen zeigt das Feld den Stand als
„n / 200“, darüber „zu lang“; gekürzt wird nichts, „Anlegen“ und „Speichern“ gehen erst wieder,
wenn der Name passt. Das gilt auch für ein älteres Konto mit längerem Namen, sobald es bearbeitet
wird. Ein Name, den niemand hier eintippt, wird dagegen auf seine ersten 200 Zeichen gekürzt
übernommen: bei einem Konto vom Hub und bei der ersten Anmeldung über die Organisation (SSO).

### Konten vom Hub

Bezieht die Organisation ihre Stammdaten aus einer Kopplung (siehe
[Instanzkopplung](instanzkopplung.md)), trägt jedes Konto „vom Hub“ oder „nur hier“. Bei einem
Konto vom Hub sind Name, Rollen, Deaktivieren und Reaktivieren gesperrt („Wird am Hub
gepflegt“); ein Einmalpasswort für die Anmeldung vor Ort, das Zurücksetzen des zweiten Faktors,
das Beenden von Anmeldungen und der Schalter „Neue Oberfläche in Übungen“ gehen weiter. Am Hub
zeigt die Liste bei einem System-Admin ohne Passkey „Für die Anmeldung am ELW zuerst einen Passkey
einrichten“: ohne Passkey kommt sein Passwort nicht am ELW an.

### Neue Oberfläche in Übungen

Der Schalter gibt einer Person in Übungen den neuen Rahmen: Oben stehen Einsatz, Alarme, Uhrzeit
und „Umstände“, dazu fünf Bereiche mit ihren Modulen. Die Seiten darin sehen noch aus wie bisher.
In echten Einsätzen bleibt es beim alten Rahmen, an gekoppelten Geräten auch in Übungen. Hat die
Person eine Übung gerade offen, wechselt der Rahmen erst, wenn sie die Seite neu lädt; so geht kein
angefangener Text verloren.

Vorgabe ist „aus“. Der Wert gehört dieser Instanz: An gekoppelte Instanzen wird er nicht verteilt,
und das Zugangsprotokoll führt ihn nicht.

### Nachvollziehbarkeit

Anlegen, Rollenwechsel, Deaktivieren, Reaktivieren, das Zurücksetzen des zweiten Faktors, jedes
Einmalpasswort und jedes Beenden einer Anmeldung hält der Server in der Admin-Spur fest, das
Einmalpasswort selbst nie; System-Admins lesen sie im „Zugangsprotokoll“ der Verwaltung.

Die Seite „Benutzer“ erreichen nur System-Admins.
