---
titel: Zugangsprotokoll
gruppen: [administration]
reihenfolge: 680
quellen: [frontend/src/zugangsprotokoll/ZugangsprotokollPage.tsx, frontend/src/zugangsprotokoll/zugangsprotokollText.ts, frontend/src/api/zugangsprotokoll.ts, frontend/src/admin/adminNav.tsx, frontend/src/admin/AdminLayout.tsx, src/routes/zugangsprotokoll.rs, crates/lifeline-fachmodule/src/auth/spur.rs, crates/lifeline-fachmodule/src/auth/audit.rs, crates/lifeline-fachmodule/src/auth/admin_audit.rs, crates/lifeline-fachmodule/src/auth/benutzername.rs, src/routes/auth.rs, src/routes/bestaetigung.rs, src/routes/passkeys.rs, src/routes/benutzer.rs, src/routes/org_einstellungen.rs, src/routes/sitzung.rs, src/routes/geraet.rs, crates/lifeline-fachmodule/src/auth/session.rs, frontend/src/stammdaten/rechteText.ts, crates/lifeline-kern/src/extract.rs, crates/lifeline-fachmodule/src/einsatz/purge_scheduler.rs, src/routes/backup.rs, src/routes/archiv_einspielen.rs, crates/lifeline-fachmodule/src/einsatz/archiv/einspielen.rs, frontend/src/pages/BenutzerPage.tsx, crates/lifeline-fachmodule/src/einsatz/archiv/personen.rs, crates/lifeline-fachmodule/src/einsatz/archiv/loeschersuchen.rs, src/routes/einsatzrolle.rs]
---

## Überblick

Das Zugangsprotokoll in der Verwaltung beantwortet zwei Fragen: wer hat wann den Zugang zu
Lifeline Hub verändert, und wer hat sich wann angemeldet oder es vergeblich versucht. Dafür hat
die Seite zwei Spuren, „Zugangsänderungen“ und „Anmeldungen“, jede mit den neuesten Einträgen
zuerst. Die Einträge schreibt der Server selbst; ändern oder löschen lässt sich keiner.

Lesen dürfen nur System-Admins.

## Abläufe

### Zugangsänderungen nachsehen

Für System-Admins:

1. Oben „Verwaltung“ öffnen und „Zugangsprotokoll“ wählen. Die Seite zeigt die Spur
   „Zugangsänderungen“.
2. Je Zeile ablesen, wann („Zeitpunkt“) welcher System-Admin („System-Admin“) was getan hat („Aktion“), an
   welchem Konto oder Anmeldeweg („Ziel“), und von welcher Adresse aus („Quelle“).

   ![Spur „Zugangsänderungen“ mit Konto angelegt, Sitzung beendet, Rolle geändert, Konto deaktiviert und reaktiviert und Anmeldeweg aktiviert](../bilder/zugangsprotokoll/zugangsaenderungen.png)

3. Bei Bedarf unter „Aktion“ eine Aktion wählen, etwa „Rolle geändert“.
4. Reicht die Liste nicht weit genug zurück, am Ende „Ältere laden“ wählen.

### Anmeldungen eines Kontos prüfen

Für System-Admins:

1. Im Zugangsprotokoll in der Leiste oben „Anmeldungen“ wählen.
2. Im Feld „Konto“ den Benutzernamen eintragen oder aus den Vorschlägen wählen.

   ![Spur „Anmeldungen“ für das Konto k.beispiel mit Anmeldungen, einem Fehlversuch, Passwortwechsel und Abmeldung](../bilder/zugangsprotokoll/anmeldungen-konto.png)

3. Bei Bedarf mit „von“ und „bis“ den Zeitraum eingrenzen.

Mit dem Text im Feld „Konto“ zeigt auch die Spur „Zugangsänderungen“ nur noch Einträge der
Konten, deren Name ihn enthält.

### Fehlgeschlagene Anmeldeversuche finden

Für System-Admins:

1. Im Zugangsprotokoll „Anmeldungen“ wählen.
2. Unter „Ereignis“ „Anmeldung fehlgeschlagen“ wählen.

   ![Spur „Anmeldungen“ mit zwei fehlgeschlagenen Anmeldungen: einmal das Konto k.beispiel, einmal der vertippte Name k.beispeil](../bilder/zugangsprotokoll/fehlversuche.png)

3. Unter „Konto“ steht der Name, mit dem es versucht wurde, auch einer, zu dem es kein Konto
   gibt; unter „Quelle“ die Adresse, von der der Versuch kam.

## Hintergrund

### Zugangsänderungen

Eine Zeile entsteht, nachdem ein System-Admin eine dieser Aktionen ausgeführt hat; eine
abgewiesene Aktion hinterlässt nichts.

- **„Konto angelegt“**: unter „Benutzer“ mit „Benutzer anlegen“. „Detail“ nennt die beiden
  Rollen, etwa „Rolle in der Verwaltung: Keine, Rolle in der Organisation: Keine“.
- **„Rolle geändert“**: Rolle in der Verwaltung oder in der Organisation im Dialog „Benutzer bearbeiten“ geändert.
  „Detail“ nennt alte und neue Rolle, etwa „Rolle in der Organisation: Keine → Führungskraft der
  Organisation“. Eine reine
  Änderung des Anzeigenamens schreibt nichts.
- **„Konto deaktiviert“** und **„Konto reaktiviert“**: unter „Benutzer“. War die Person in
  laufenden Einsätzen die letzte aktive Person mit „Zugriff verwalten“ und wurde trotzdem
  deaktiviert, nennt „Detail“ diese Einsätze, etwa „Letzte Person mit „Zugriff verwalten“ in: #12
  Hochwasser“.
- **„Sitzung beendet“**: eine Anmeldung der Person unter „Benutzer“, „Anmeldungen“ beendet, eine
  Zeile je Anmeldung. „Detail“ nennt das Gerät und den Zeitpunkt der Anmeldung, in derselben
  Form wie die Spalte „Zeitpunkt“.
- **„Einmalpasswort vergeben“**: im Dialog „Benutzer bearbeiten“. Ohne „Detail“, das Passwort
  steht nie in der Spur. Die Anmeldungen, die dabei enden, stehen nicht einzeln da.
- **„Anmeldeweg aktiviert“** und **„Anmeldeweg deaktiviert“**: jedes Schalten unter
  „Einstellungen“, „Anmeldeverfahren“, auch wenn der Weg schon so stand. „Ziel“ ist dann der
  Anmeldeweg, etwa „Passwort“ oder „SSO“.
- **„Lagemonitor-Zugang angelegt“** und **„Lagemonitor-Zugang widerrufen“**: nur in älteren
  Einträgen. Sie stammen von den früheren Schlüsseln für Lagemonitore; heute ist ein Lagemonitor
  eine Anbindung (siehe [Externe Lagemonitore](externe-lagemonitore.md)). „Ziel“ ist die
  Bezeichnung des Zugangs.
- **„Archiv-Schlüssel eingetragen“**, **„Archiv-Schlüssel geprüft“** und **„Archiv-Schlüssel
  entfernt“**: unter „Einstellungen“, „Archiv-Schlüssel“. „Ziel“ ist die Bezeichnung des
  Schlüssels, „Detail“ sein Fingerabdruck; ein zweites Prüfen schreibt nichts.
- **„Archiv heruntergeladen“**: in der Archivakte im Paneel „Archiv“. „Ziel“ ist die
  Einsatznummer, „Detail“ die Fingerabdrücke der Schlüssel und der Block, siehe
  [Aufbewahrung](aufbewahrung.md).
- **„Archiv eingespielt“**: in der Verwaltung unter „Aufbewahrung“ mit „Archiv einspielen“ oder
  per Befehl am Server. Unter „System-Admin“ steht die Person bzw. „Befehl archiv einspielen“.
  „Ziel“ ist die Einsatznummer.
- **„Archiv durchsucht“** und **„Person im Archiv geschwärzt“**: per Befehl am Server, beim
  Löschersuchen an einem archivierten Einsatz (`lifeline-hub archiv personen` bzw. `lifeline-hub
  archiv loeschersuchen`). Unter „System-Admin“ steht der Befehl, „Ziel“ ist die Einsatznummer.
  Suchtext und Namen stehen nie in der Spur, siehe [Aufbewahrung](aufbewahrung.md).
- **„Archiv umgeschlüsselt“**: per Befehl am Server (`lifeline-hub archiv umschluesseln`), wenn
  die Blöcke eines Archivs an die heute geprüften Archiv-Schlüssel neu verschlüsselt wurden.
  Unter „System-Admin“ steht der Befehl, „Ziel“ ist die Einsatznummer.
- **„Sicherung heruntergeladen“**: ein System-Admin hat die Sicherung der ganzen Datenbank über
  die Adresse `/api/backup` im Browser abgerufen. „Ziel“ ist der Dateiname; endet er auf
  `.sqlite.age`, war die Sicherung verschlüsselt. Ohne diesen Eintrag gibt der Server die
  Sicherung nicht heraus. Sicherungen per Befehl oder automatisch stehen hier nicht.
- **„Ortung im Einsatz eingeschaltet“** und **„… ausgeschaltet“**, **„Ortung von Personen
  eingeschaltet“** und **„… ausgeschaltet“**: unter „Einsatz-Vorgaben“, Bereich „Ortung“, nur wenn
  der Schalter wirklich wechselt. Wer die Ortung ausschaltet, während Personen geortet wurden,
  hinterlässt beide Zeilen. Das Einschalten der Ortung ist zugleich die Bestätigung von
  Einwilligung bzw. Betriebsvereinbarung, siehe [Helfer anmelden](helfer-anmelden.md).
- **„Aufbewahrungs-Dauer geändert“**, **„Skelett-Frist geändert“** und **„Nachbereitung
  geändert“**: unter „Einsatz-Vorgaben“, Bereich „Aufbewahrung“, nur wenn sich die Frist wirklich
  ändert. „Detail“ nennt die Tage vorher und nachher, etwa „3650 → 365 Tage“; „keine“ heißt, dass
  keine Frist galt oder die Frist geleert wurde. Ändert jemand zwei Fristen auf einmal, entstehen
  zwei Zeilen. Eine kürzere Skelett-Frist löscht im nächsten Lauf endgültig, siehe
  [Aufbewahrung](aufbewahrung.md).
- **Fristen und Ortung vom Hub**: Bezieht der ELW seine Stammdaten vom Hub, übernimmt er dessen
  Fristen und Ortungsschalter mit der nächsten Meldung. Jeder echte Wechsel steht dann auch am
  ELW, mit derselben Aktion wie oben. Unter „System-Admin“ steht der Name des Hubs, „Detail“ nennt die
  Tage, die Organisation dort und den Fingerabdruck des Hubs, etwa „3650 → 365 Tage · Org dort:
  …“. Siehe [Instanzkopplung](instanzkopplung.md).
- **„Einsatzrolle angelegt“**, **„Einsatzrolle geändert“**, **„Einsatzrolle gelöscht“** und
  **„Neue Rechte der Einsatzrolle bestätigt“**: unter „Stammdaten“, „Einsatzrollen“ (siehe
  [Einsatzrollen](einsatzrollen.md)). „Ziel“ ist der Name der Rolle, beim Ändern der neue.
- **„Passkeys entfernt“**: unter „Benutzer“ mit „Passkeys …“ ein oder alle Passkeys eines Kontos
  entfernt. „Ziel“ ist das Konto, „Detail“ nennt die Zahl, etwa „2 Passkeys entfernt“, bei gesetztem
  Häkchen dazu die beendeten Anmeldungen. „ELW als verloren gemeldet“ schreibt keine eigene Zeile je
  Passkey; die entfernten Passkeys stehen im „Detail“ jener Zeile (siehe
  [Instanzkopplung](instanzkopplung.md)).
- **„Zweitfaktor zurückgesetzt“**: unter „Benutzer“ im Aktionsmenü mit „Zweiten Faktor
  zurücksetzen …“. „Ziel“ ist das Konto, ohne „Detail“. Die Anmeldungen, die dabei enden, stehen
  nicht einzeln da. Siehe [Gerät verloren](geraet-verloren.md).

Die Rollen heißen in „Detail“ so wie im Dialog „Benutzer bearbeiten“. Einträge, die vor dem
Update mit diesem Klartext entstanden sind, behalten ihre alte Form, etwa
„org_rolle: keine → fuehrungskraft“ oder eine Zeit in UTC; sie verschwinden mit ihrer Frist.

Wie die Aktionen selbst gehen, beschreiben [Benutzer](benutzer.md) und
[Verwaltung](verwaltung.md).

### Anmeldungen

- **„Anmeldung“**: eine Anmeldung ist gelungen, mit Passwort, SSO, Passkey oder zweitem Faktor,
  ebenso das Koppeln eines Geräts und die Anmeldung der Mac- oder iOS-App über den Browser. Wer
  einen zweiten Faktor eingerichtet hat, ist erst nach dem Code angemeldet; das Passwort allein
  schreibt noch keine Zeile. Ebenso schreibt ein Einmalpasswort allein noch keine Zeile: Mit dem
  Festlegen des eigenen Passworts entstehen „Passwort geändert“ und „Anmeldung“. Mit zweitem Faktor
  steht „Anmeldung“ schon nach dem Code, beim Festlegen folgt nur „Passwort geändert“.
- **„Anmeldung fehlgeschlagen“**: falsches Passwort, unbekannter Name, falscher Code des zweiten
  Faktors, abgewiesener Passkey oder SSO-Rücksprung, ungültiger Kopplungscode.
- **„Abmeldung“**: die Person hat „Abmelden“ gewählt.
- **„Passwort geändert“** und **„Passwortwechsel abgewiesen“**: die Person hat im Profil ihr
  Passwort gewechselt bzw. dabei das bisherige Passwort falsch eingegeben, siehe
  [Profil und Sicherheit](profil-sicherheit.md). Gelingt der Wechsel, enden ihre anderen
  Anmeldungen ohne eigene Zeile.
- **„Passkey registriert“** und **„Passkey entfernt“**: die Person hat im Profil einen Passkey
  angelegt bzw. entfernt, siehe [Profil und Sicherheit](profil-sicherheit.md). Eine Zeile je Passkey;
  beim Entfernen durch die Administration steht stattdessen „Passkeys entfernt“ unter
  „Zugangsänderungen“.
- **„Bestätigung abgewiesen“**: die Bestätigung vor dem Anlegen eines Passkeys ist gescheitert, etwa
  durch ein falsches Passwort oder einen falschen Code, einen fremden Passkey oder eine Neuanmeldung
  bei der Organisation, die nicht frisch genug oder nicht zum Konto gehörte. Viele solcher Zeilen
  hintereinander deuten auf jemanden hin, der mit einer fremden offenen Anmeldung Passkeys anlegen
  will.
- **„Sitzung beendet“**: die Person hat im Profil unter „Anmeldungen“ ein anderes Gerät
  abgemeldet, eine Zeile je Gerät. Beendet ein System-Admin, steht es unter „Zugangsänderungen“.
- **„Zweitfaktor aktiviert“** und **„Zweitfaktor-Einrichtung abgewiesen“**: die Person hat im
  Profil den zweiten Faktor eingerichtet bzw. dabei das Passwort (Anmeldeweg „Passwort“) oder den
  Code (Anmeldeweg „Zweiter Faktor“) falsch eingegeben, siehe
  [Profil und Sicherheit](profil-sicherheit.md). Mehrere Abweisungen in Folge, ohne dass die
  Person selbst einrichtet, deuten auf jemanden an einem fremden, angemeldeten Gerät.

Was nichts schreibt: das Deaktivieren eines Kontos beendet dessen Anmeldungen ohne eigene Zeile
in dieser Spur, und eine Anmeldung, die nur abläuft, endet still.

### Die Spalten

- **„Konto“**: der angemeldete Name, beim Fehlversuch der versuchte. Gekoppelte Geräte stehen mit
  ihrem Gerätekonto „geraet-…“. Namen über 64 Zeichen stehen gekürzt mit „…“.
- **„Anmeldeweg“**: „Passwort“, „SSO“, „Passkey“, „Zweiter Faktor“ (Passwort und Code), „Gerätecode“
  (gekoppelte Geräte) oder „Lifeline-App“ (Anmeldung der Mac- oder iOS-App über den Browser). Bei
  „Abmeldung“ und „Sitzung beendet“ steht der Weg, auf dem die beendete Anmeldung entstand. Ist er
  nicht bekannt, steht „—“: so bei Anmeldungen, die schon vor dem Update mit diesem Klartext
  bestanden. Ältere Abmeldungen zeigen noch „Passwort“, auch wenn die Anmeldung anders entstand.
- **„Quelle“**: die IP-Adresse, von der die Anfrage kam. Steht der Server hinter einem
  Reverse-Proxy, ist das nur dann die Adresse des Geräts, wenn der Betrieb den Proxy als
  vertrauenswürdig eingetragen hat; sonst steht dort die Adresse des Proxys.
- **„Zeitpunkt“**: in Zeitzone und Zeitdarstellung der Organisation (Verwaltung, „Anzeige“).

### Suchen und Filtern

- „von“ und „bis“ schließen die genannten Zeitpunkte ein. Beide lassen sich taktisch tippen
  („1400“, „011400okt26“); ein „bis“ ohne Tag liegt am Tag von „von“, oder am Folgetag, wenn es
  sonst davor läge.
- „Konto“ trifft jeden Benutzernamen, der den eingetragenen Text enthält; „rub“ findet „ruben“
  und „rubina“. Groß- und Kleinschreibung zählen nicht. Die Liste folgt schon beim Tippen. In
  „Zugangsänderungen“ trifft das Konto sowohl den handelnden System-Admin als auch das Zielkonto, nie
  einen Anmeldeweg gleichen Namens.
- Die Filter stehen in der Adresse der Seite; ein Lesezeichen oder ein geteilter Link öffnet
  dieselbe Auswahl.
- Die Liste lädt beim Öffnen und bei jedem Filterwechsel je 100 Einträge, weitere mit „Ältere
  laden“. Was danach geschieht, erscheint erst nach erneutem Öffnen oder einem Filterwechsel.

### Wie lange die Einträge bleiben

- **Anmeldungen**: 90 Tage.
- **Zugangsänderungen**: 365 Tage, weil eine missbräuchliche Änderung oft erst spät auffällt.

Ältere Einträge löscht der Server von selbst; er prüft alle zehn Minuten. Beide Fristen sind
fest und hängen an keinem Einsatz; die Fristen der Einsätze beschreibt
[Aufbewahrung](aufbewahrung.md).

### Wer das Protokoll sieht

- Nur System-Admins. Für Führungskräfte fehlt der Eintrag in der Verwaltung; wer die Adresse
  direkt öffnet, landet auf der ersten Seite der Verwaltung.
- Jeder System-Admin sieht nur die Einträge der eigenen Organisation: Anmeldungen ihrer Konten,
  auch Fehlversuche auf deren Namen, und Zugangsänderungen ihrer System-Admins. Anmeldeversuche mit einem
  Namen, zu dem es auf dem Server kein Konto gibt, gehören keiner Organisation; sie sieht jeder
  System-Admin.
- Das Schalten eines Anmeldewegs gilt für den ganzen Server, steht aber nur bei der Organisation
  des System-Admins, der geschaltet hat.
- Das Lesen selbst hinterlässt keinen Eintrag.
- Wer Personendaten im Einsatz gelesen, gedruckt oder exportiert hat, steht nicht hier, sondern
  im Zugriffsprotokoll der Betroffenen, das die Einsatzverwaltung unter „Listenzugriffe“ und
  „Zugriffs-Audit“ einsieht ([Betroffene und Sichtung](betroffene.md)).

### Lücken

Klemmt die Datenbank beim Schreiben eines Eintrags, geht die Anmeldung bzw. die Aktion trotzdem
durch, und der Server holt den Eintrag nach, sobald die Datenbank wieder schreibt. Er trägt dann
den Zeitpunkt der Anmeldung bzw. Aktion und steht deshalb womöglich über Einträgen, die in der
Zwischenzeit dazukamen.

Verloren geht ein Eintrag nur, wenn die Datenbank einen ganzen Tag nicht schreibt, sehr viele
Einträge zugleich warten oder der Server beendet wird, bevor er nachholen konnte. Das vermerkt
er in seinem Betriebsprotokoll („Zugangsprotokoll-Eintrag verloren“). Bei einem Verdacht, etwa
einem verlorenen Gerät, hilft das Zugangsprotokoll beim Nachvollziehen, siehe
[Gerät verloren](geraet-verloren.md).
