---
titel: Instanzkopplung
gruppen: [alle, administration]
reihenfolge: 690
quellen: [frontend/src/instanz/InstanzkopplungSeite.tsx, frontend/src/einsatz/spiegel/, frontend/src/instanz/instanzText.ts, frontend/src/instanz/herkunft.tsx, frontend/src/api/instanz.ts, src/routes/instanz.rs, crates/lifeline-fachmodule/src/instanz/mod.rs, crates/lifeline-fachmodule/src/instanz/melden.rs, crates/lifeline-fachmodule/src/helfer/vermittlung/, crates/lifeline-fachmodule/src/instanz/repo.rs, crates/lifeline-fachmodule/src/instanz/stammdaten/, crates/lifeline-fachmodule/src/instanz/spiegel/, crates/lifeline-fachmodule/src/einsatz/nummer.rs, crates/lifeline-kern/src/error.rs, crates/lifeline-fachmodule/src/auth/unterschrift/repo.rs, src/routes/auth.rs, frontend/src/instanz/FuehrungPaneel.tsx, frontend/src/instanz/FuehrungHinweisband.tsx, frontend/src/instanz/IosPushHubBand.tsx, frontend/src/instanz/EinsaetzeBeimGegenueber.tsx, frontend/src/components/nurAnsicht.ts, frontend/src/einsatz/schreibrecht.ts, frontend/src/api/fuehrung.ts, crates/lifeline-fachmodule/src/instanz/fuehrung/, src/routes/fuehrung.rs, crates/lifeline-fachmodule/src/instanz/entdeckung.rs, crates/lifeline-fachmodule/src/instanz/zertifikat.rs, frontend/src/instanz/fuehrungText.ts, frontend/src/einsatz/EinsatzLayout.tsx, frontend/src/pages/EinsatzdatenPage.tsx, frontend/src/einsatz/spiegel/abgelehnteAntraege.ts, crates/lifeline-fachmodule/src/einsatz/kontext.rs, crates/lifeline-fachmodule/src/benachrichtigung/text.rs, crates/lifeline-fachmodule/src/geraet/mod.rs, src/routes/leitung_freigabe.rs, crates/lifeline-fachmodule/src/einsatz/abraeumen.rs]
---

## Überblick

Zwei Lifeline-Hub-Installationen lassen sich **koppeln**, etwa der Server im
Einsatzleitwagen und ein öffentlich erreichbarer Server der Organisation. Die Kopplung legt
fest, dass beide einander vertrauen. Über sie kommen die **Stammdaten** der Organisation vom
Hub zum ELW: Konten, Fahrzeuge, Personal, Material, Qualifikationen, Fahrzeug- und
Personal-Status, Einheitstypen, Einheiten-Vorlagen, Führungsfunktionen und Org-Einstellungen.

Auch die **Einsätze** der Organisation gehen über die Kopplung: Ein Einsatz, der an einer
Installation angelegt wurde, erscheint an der anderen als **Spiegel**. Der Spiegel ist lesbar wie
ein eigener Einsatz, mit Seiten, Druck und Suche. Geändert wird er nur dort, wo er geführt wird,
ohne Führung je Einsatz also dort, wo er angelegt wurde. Am Spiegel wird nicht geschrieben,
sondern **beantragt**. Ist die **Führung je Einsatz** eingeschaltet, kann die Führung wechseln:
wer sie abgibt, hat den Einsatz danach als Spiegel; wer sie bekommt, schreibt ihn weiter. Wer
einen Einsatz vom Anlegen bis zur Verwahrung führt, fasst „Wer führt wann“ unter Hintergrund
zusammen.

Die Seite „Instanzkopplung“ in der Verwaltung unter „Einstellungen“ zeigt diese Installation
mit ihrem **Fingerabdruck**, die gekoppelten Installationen und die **Unterschriftsschlüssel**
der Organisation. Bedienen darf sie der System-Admin; wer die Verwaltung sieht, liest mit. Einen
Spiegel liest jedes Mitglied des Einsatzes; Anträge stellt, wer im Einsatz Schreibrecht hat; Mitarbeit nur für Einträge des
Einsatztagebuchs und Meldungen.

## Abläufe

### Unterschriftsschlüssel registrieren

Für den System-Admin. Ohne eigenen Unterschriftsschlüssel lässt sich kein Kopplungscode
ausstellen.

1. Unter „Einstellungen“ „Instanzkopplung“ wählen.
2. Im Paneel „Unterschriftsschlüssel“ „Eigenen registrieren“ wählen, eine „Bezeichnung“
   eintragen, etwa „Sicherheitsschlüssel blau“, und „Registrieren“ wählen.
3. Den Passkey im Browser bestätigen. Der Schlüssel steht danach in der Liste.

Hat die Organisation schon eine Kopplung, steht ein neuer Schlüssel auf „wartet auf
Gegenzeichnung“. Ein Admin mit eigenem gültigem Schlüssel, auch derselbe Admin mit seinem ersten
Schlüssel, wählt im Menü der Zeile „Gegenzeichnen“ und bestätigt mit seinem Passkey.

### Code ausstellen

Für den System-Admin der Installation, bei der sich die andere meldet (etwa der öffentliche
Server):

1. Unter „Einstellungen“, „Instanzkopplung“ „Code ausstellen“ wählen.
2. Unter „Adresse dieser Instanz“ prüfen, unter welcher Adresse die andere Installation diese
   erreicht. Vorbelegt ist die Adresse im Browser; erreicht die andere Installation sie unter
   einer anderen, diese eintragen. „Ausstellen“ wählen.
3. Der Dialog zeigt den Code in vier Vierergruppen, die Adresse, für die er gilt, und den
   Fingerabdruck dieser Installation. Code und Adresse an den Admin der anderen Installation
   weitergeben.
4. „Fertig“ wählen. Der Code gilt 15 Minuten, nur über diese Adresse und genau einmal.

### Code einlösen

Für den System-Admin der anderen Installation (etwa im Einsatzleitwagen):

1. Unter „Einstellungen“, „Instanzkopplung“ „Code einlösen“ wählen.
2. „Adresse der anderen Instanz“ und „Kopplungscode“ eintragen und „Koppeln“ wählen.

   ![Dialog „Code einlösen“ mit Adresse der anderen Instanz und Kopplungscode in vier Vierergruppen](../bilder/instanzkopplung/code-einloesen.png)

3. Die neue Zeile unter „Gekoppelte Instanzen“ nennt den Fingerabdruck der anderen
   Installation. Er muss mit dem übereinstimmen, den deren Dialog gezeigt hat.

Steht „Dieser Code gilt für die Adresse …“ da, war die eingetragene Adresse eine andere als die
im Dialog der anderen Installation. Der Code bleibt gültig: mit der genannten Adresse erneut
einlösen. Ist die andere Installation unter der genannten Adresse nicht erreichbar, hat ihr Admin
eine falsche gebunden; dann dort einen neuen Code für die Adresse ausstellen lassen, unter der sie
erreichbar ist. Steht „Die andere Instanz nennt sich erreichbar unter …“ da, hat die andere Installation
über eine andere Adresse geantwortet, als eingetragen war; vermutlich lenkt etwas die Verbindung
um. Der Code ist dann verbraucht: einen neuen ausstellen lassen und über die genannte Adresse
einlösen. „Die andere Instanz bestätigt ihre Adresse nicht“ heißt, sie hat einen älteren Stand
und muss zuerst aktualisiert werden.

### Zwei Installationen vor Ort direkt koppeln

Für die System-Admins zweier Installationen im selben Netz, etwa zweier Einsatzleitwagen am
Schadensort ohne Internet:

1. An der ersten Installation unter „Einstellungen“, „Instanzkopplung“ „Code vor Ort“ wählen. Der
   Dialog zeigt Code, Adresse und Fingerabdruck und nennt die Grenzen einer Direktkopplung.
2. An der zweiten Installation „Code einlösen“ und darin „Im Netz suchen“ wählen. Nach einigen
   Sekunden stehen die gefundenen Installationen mit Fingerabdruck da, darunter jede ihrer
   Adressen.
3. Bei der ersten Installation die Adresse aus ihrem Dialog suchen und daneben „Übernehmen“
   wählen, dann „Kopplungscode“ eintragen und „Koppeln“ wählen. Ohne Treffer die Adresse von Hand
   eintragen. Steht an einem Eintrag „Mehrfach angekündigt – Adresse vor dem Übernehmen prüfen.“,
   hat sich noch ein anderes Gerät mit Name und Fingerabdruck der ersten Installation gemeldet:
   nur die Adresse übernehmen, die der Dialog der ersten Installation zeigt.
4. Beide Zeilen unter „Gekoppelte Instanzen“ tragen „vor Ort“ und „Zertifikat bestätigt“; der
   Fingerabdruck muss mit dem aus dem Dialog der ersten Installation übereinstimmen.

### Nachgelieferten Unterschriftsschlüssel bestätigen

Für den System-Admin, wenn an der Kopplung „neuer Unterschriftsschlüssel wartet auf Bestätigung“
steht: am Einsatzleitwagen für einen Schlüssel vom Hub, am Hub für den Schlüssel eines
Admins am Einsatzleitwagen.

1. Im Paneel „Unterschriftsschlüssel“ im Menü des wartenden Schlüssels „Bestätigen …“ wählen.
2. Den Inhaber anrufen und nach den letzten vier Zeichen seines Fingerabdrucks fragen. Der
   Inhaber nennt sie, nicht umgekehrt.
3. Die vier Zeichen unter „Letzte vier Zeichen des Fingerabdrucks“ eintragen und „Bestätigen“
   wählen. Passen sie nicht, nennt der Dialog den Grund, und der Schlüssel wartet weiter.

Kennt der Inhaber den Schlüssel nicht, im Menü „Zurückweisen …“ wählen und die Rückfrage
bestätigen.

### Kopplung widerrufen

Für den System-Admin:

1. Unter „Gekoppelte Instanzen“ im Menü der Zeile „Widerrufen …“ wählen.
2. Die Rückfrage mit „Widerrufen“ bestätigen.

### ELW als verloren melden

Für den System-Admin am Hub, wenn ein Einsatzleitwagen gestohlen wurde oder sein Rechner
verloren ist:

1. Unter „Gekoppelte Instanzen“ im Menü der Zeile des ELW „ELW verloren …“ wählen.
2. Die Rückfrage nennt, wie viele Konten betroffen sind. Mit „Als verloren melden“ bestätigen.
3. Die Kopplung ist widerrufen. Die Konten, deren Passwort auf dem ELW lag, haben kein gültiges
   Passwort und keinen zweiten Faktor mehr, ihre Sitzungen sind beendet, Push-Meldungen der
   iOS-App an ihre Geräte enden bis zur nächsten Anmeldung dort, und ihre Passkeys sind entfernt
   (nur der eigene Passkey des handelnden System-Admins bleibt). Für jede Person in der
   Benutzerverwaltung ein Einmalpasswort vergeben; ein neuer Passkey entsteht erst danach, im Profil
   nach einer Bestätigung.

Das geht auch, wenn die Kopplung schon vorher widerrufen wurde: Die Passwörter, die dorthin
gingen, liegen dann noch auf dem ELW. Ist der ELW einmal als verloren gemeldet, fehlt der Eintrag
im Menü.

### Gleichnamiges Konto am ELW

Für den System-Admin am ELW, wenn an der Kopplung „Konto „…“ ist hier schon vergeben.“ steht:

1. Unter „Gekoppelte Instanzen“ an der Zeile des Hubs beim Konto wählen:
   - **Verknüpfen …**, wenn es dieselbe Person ist. Die Rückfrage zeigt beide Konten mit
     Anzeigename und Rolle. Nach „Verknüpfen“ kommt das Konto vom Hub: Name, Rollen, Passwort und
     zweiter Faktor gelten wie am Hub, Einsätze, Einträge und Passkeys am ELW bleiben beim Konto.
     Die Person meldet sich neu an, mit dem Passwort vom Hub. Kommen keine Passwörter an den ELW
     (siehe „Anmeldung am ELW ohne Netz“), vergibt ein Admin am ELW
     ein Einmalpasswort.
   - **Umbenennen …**, wenn es zwei Personen sind. Das Konto am ELW bekommt einen neuen
     Benutzernamen, mit dem sich die Person ab jetzt anmeldet; das Konto vom Hub kommt als eigenes.
2. Die Instanz gleicht die Stammdaten gleich danach neu ab. Beides steht im
   [Zugangsprotokoll](zugangsprotokoll.md).

Das eigene Konto verknüpft ein anderer System-Admin („Verknüpfen gesperrt: eigenes Konto“).
Gehört das gleichnamige Konto zu einer anderen Organisation des ELW, steht dort „Gehört zu einer
anderen Organisation“ ohne Knöpfe; das löst der Betrieb des Servers.

### Stammdaten erneut abgleichen

Für den System-Admin am ELW, nachdem ein Hinweis an der Kopplung gelöst ist:

1. Unter „Gekoppelte Instanzen“ im Menü der Zeile des Hubs „Stammdaten erneut abgleichen“
   wählen.
2. Die Instanz holt alle Stammdaten neu und gleicht sie ab; die Hinweise beginnen von vorn.

### Am Spiegel erfassen

Am Spiegel lassen sich nur die Erfassungen machen, die auch ohne Netz vormerkbar sind (Liste
und die übrigen Ausnahmen unter „Was am Spiegel geht“).

1. Den Spiegel öffnen. Oben steht das Hinweisband „Spiegel von …“ mit dem Namen der anderen
   Installation.
2. Die Erfassung ausfüllen und speichern wie an einem eigenen Einsatz, etwa einen Eintrag im
   Einsatztagebuch.
3. Der Eintrag erscheint an derselben Stelle wie vorgemerkte Einträge, als „beantragt“: ohne
   laufende Nummer und nicht in den Zählern. Das Hinweisband zählt ihn als ausstehenden Antrag.
4. Hat die andere Installation den Antrag übernommen, kommt der Eintrag mit dem nächsten
   Abgleich als gewöhnlicher Eintrag zurück, und der Antrag verschwindet.

### Abgelehnten Antrag neu erfassen oder verwerfen

1. Im Hinweisband „Spiegel von …“ die Anträge aufklappen. Abgelehnte Anträge stehen mit dem
   Grund da.
2. „Neu erfassen“ wählen. Bei einem Eintrag im Einsatztagebuch liegen die erfassten Daten dann
   als Entwurf in der Erfassung; bei den übrigen Erfassungen öffnet sich die Seite, auf der sie
   erfasst werden, und das Hinweisband zeigt die Daten. Berichtigen und erneut speichern: daraus
   wird ein neuer Antrag.
3. Oder „Verwerfen“ wählen. Der abgelehnte Antrag ist dann weg.

### Abgelehnten Antrag nach der Verwahrung ansehen

Hat der Hub den Einsatz in Verwahrung genommen, ist er kein Spiegel mehr, und das Hinweisband
fehlt. Abgelehnte Anträge bleiben trotzdem 30 Tage nach der Ablehnung erreichbar, auch wenn der
Einsatz selbst nicht mehr lesbar ist:

1. In der Zeile oben „Anträge abgelehnt“ wählen.
2. Jeder Antrag steht mit Einsatznummer und Stichwort, den erfassten Daten, dem Grund und dem
   Tag, bis zu dem er bleibt.
3. „Kopieren“ legt Art, Einsatz, Zeit, Daten und Grund in die Zwischenablage.
4. „Verwerfen“ entfernt den Antrag. „Neu erfassen“ gibt es hier nicht: der Einsatz ist
   abgeschlossen.

### Abgleich der Einsätze prüfen

Für den System-Admin:

1. Unter „Einstellungen“ „Instanzkopplung“ wählen.
2. Unter „Gekoppelte Instanzen“ zeigt der Abschnitt „Einsätze“ je Kopplung die Einsätze, die
   diese Installation liefert, und die, die sie spiegelt, je mit Stand, letztem Abgleich und
   Hinweisen.

### Führung eines Einsatzes übergeben

Nur mit eingeschalteter Führung je Einsatz. Für die Einsatzverwaltung oder einen Admin der
Organisation, an der Installation, die den Einsatz führt.

1. Am Einsatz „Einsatzdaten“ öffnen; das Paneel „Führung“ steht vor „Einsatzabschluss“.
2. „Führung an … übergeben“ wählen und die Rückfrage mit „Führung übergeben“ bestätigen.
   Steht „Abgleich läuft noch“, hat die andere Installation noch nicht alles; nach dem nächsten
   Abgleich erneut versuchen.

Ohne Verbindung zum Hub gibt die Installation, die sich meldet, die Führung per Code ab:
„Führung per Code abgeben“, Rückfrage mit „Code erzeugen“ bestätigen und den Code, der nur
einmal erscheint, per Funk oder Telefon durchgeben. Ab dem Code ist der Einsatz hier ein
Spiegel, und der Verlauf zeigt „Abgabe per Code“. Über eine Direktkopplung vor Ort geben beide
Installationen so ab; gibt es mehrere Ziele, nennt der Knopf das Ziel („Führung per Code an …
abgeben“).

### Führung anfragen

Für die Einsatzverwaltung oder einen Admin der Organisation, an der Installation, die sich meldet,
etwa am ELW bei Ankunft.

1. Liegt der Einsatz hier als Spiegel vor, am Einsatz „Einsatzdaten“ öffnen. Sonst (nur für einen
   Admin) unter „Einstellungen“ „Instanzkopplung“ wählen und im Paneel „Einsätze beim Gegenüber“
   am Einsatz „Führung …“ wählen.
2. Im Paneel „Führung“ „Führung anfragen“ wählen. Hat diese Installation schon alles, führt sie
   mit der nächsten Meldung; sonst bleibt die Anfrage offen, bis der Abgleich nachgezogen hat.
   Wechselt die Führung vorher, etwa an eine andere Installation, verfällt die Anfrage; dann neu
   anfragen. Über eine Direktkopplung vor Ort fragen beide Installationen an, und die führende
   gibt nicht von selbst ab: Ihre Einsatzverwaltung entscheidet. Lehnt sie ab, steht im Paneel
   „Anfrage abgelehnt“.

### Anfrage vor Ort beantworten

Für die Einsatzverwaltung oder einen Admin der Organisation an der Installation, die den Einsatz
führt, wenn die Gegenstelle einer Direktkopplung die Führung anfragt.

1. Die Benachrichtigung „Führung angefragt“ führt zum Paneel „Führung“ auf „Einsatzdaten“.
   Dort steht „… bittet um die Führung“.
2. „Übergeben“ wählen und die Rückfrage mit „Führung übergeben“ bestätigen, oder „Ablehnen“
   wählen. Die andere Installation sieht die Ablehnung nach ihrer nächsten Meldung.

Kennt die anfragende Installation [eigene Einsatzrollen](einsatzrollen.md)
noch nicht und ist im Einsatz eine vergeben, steht unter der Anfrage „Eigene Rollen vergeben; die
andere Installation kennt sie nicht“, und „Übergeben“ ist gesperrt. Dann bleibt „Ablehnen“, oder
die eigenen Rollen im Einsatz werden durch mitgelieferte ersetzt.

### Notübernahme

Für die Einsatzverwaltung oder einen Admin der Organisation, wenn die führende Installation nicht
erreichbar ist. Übernehmen lässt sich nur ein Einsatz, der hier schon als Spiegel vorliegt; der
Knopf steht im Paneel „Führung“ auf „Einsatzdaten“ des Spiegels und, nur für einen Admin, unter
„Einsätze beim Gegenüber“.

1. „Notübernahme …“ wählen.
2. Einen „Grund“ eintragen, etwa „ELW ohne Verbindung seit 40 min“.
3. Führt eine Installation, die sich hier meldet (der ELW), oder die Gegenstelle einer
   Direktkopplung vor Ort, braucht es einen Beweis. Ein Admin
   wählt unter „Beweis“ „Eigene Unterschrift“ und bestätigt mit dem Unterschriftsschlüssel, oder
   „Code des Gegenübers“ und trägt den durchgegebenen Code ein. Die Einsatzverwaltung ohne
   Admin-Rolle trägt den Code unter „Code“ ein; unterschreiben kann sie nicht.
4. „Führung übernehmen“ wählen.

### Übernahme bestätigen oder widersprechen

Für die Einsatzverwaltung oder einen Admin der Organisation, an der Installation, die sich meldet,
und an beiden Seiten einer Direktkopplung vor Ort.

1. Unter der Kopfleiste des Einsatzes steht „Führung übernommen von …“ mit Zeit, Unterzeichner
   und Grund.
2. „Übernahme bestätigen“ wählen, dann ist der Einsatz hier ein Spiegel; oder
   „Widersprechen“ wählen, dann führt diese Installation weiter.

### Führung zurückholen

Für die Einsatzverwaltung oder einen Admin der Organisation, an einem Spiegel, dessen führende
Installation nicht mehr gekoppelt ist (Widerruf bei ausgeschalteter Führung je Einsatz, siehe
„Widerruf“ unter Hintergrund).

1. Im Hinweisband „Führung zurückholen“ wählen, oder auf „Einsatzdaten“ im Paneel „Führung“
   „Führung zurückholen …“.
2. Einen „Grund“ eintragen.
3. „Führung zurückholen“ wählen. Diese Installation führt den Einsatz mit der nächsten Epoche,
   das Hinweisband verschwindet, und der Einsatz ist wieder schreibbar.

## Hintergrund

### Wer führt wann

![Skizze: Ein Einsatz über die Zeit, an Hub und ELW. Angelegt am ELW, führt der ELW ihn, und der Hub hat den Spiegel. Reißt die Verbindung, ändert sich nichts: Der ELW schreibt weiter, Anträge am Hub warten. Stattdessen kann der Hub die Führung per Notübernahme übernehmen. Abgeschlossen wird am ELW, der Spiegel bekommt den Abschluss mit dem nächsten Abgleich. Nach der Nachbereitung übergibt der ELW den Einsatz dem Hub zur Verwahrung: Der Hub führt ihn dann endgültig, und der ELW löscht seinen.](../bilder/instanzkopplung/skizze-wer-fuehrt-wann.png)

Jeder Einsatz einer gekoppelten Organisation hat genau eine führende Installation. Nur sie
schreibt ihn; an der anderen ist er ein Spiegel, an dem gelesen und beantragt wird.

- **Normalbetrieb:** Wer einen Einsatz anlegt, führt ihn, am ELW wie am Hub. Eine Vorgabe „der
  Hub führt“ gibt es nicht. Mit eingeschalteter Führung je Einsatz lässt sich die Führung
  übergeben oder anfragen.
- **Verbindung reißt:** Von selbst ändert sich nichts. Die führende Installation schreibt weiter;
  der Spiegel bleibt gesperrt und zeigt „keine Verbindung seit …“, Anträge warten ohne Frist bis
  zum nächsten Abgleich.
- **Notübernahme:** nur am Spiegel und nur mit eingeschalteter Führung je Einsatz. Gegen den ELW
  braucht sie die Unterschrift eines Admins oder den Code, den der ELW mit „Führung per Code
  abgeben“ erzeugt hat, gegen den Hub nur einen Grund. Die übernehmende Installation führt
  sofort. Die abgelöste schreibt weiter, bis dort jemand „Übernahme bestätigen“ oder
  „Widersprechen“ wählt; was sie seit der Bruchstelle geschrieben hat, hebt sie als „nicht
  übernommen“ auf.
- **Abschluss:** Abgeschlossen wird an der führenden Installation, nach einer Notübernahme also an
  der übernehmenden. Der Spiegel bekommt den Abschluss mit dem nächsten Abgleich.
- **Verwahrung:** Nach der Nachbereitung übergibt der ELW die Einsätze, die er führt, dem Hub; der
  Hub führt sie dann endgültig, und der ELW löscht seine. Spiegel von Einsätzen, die der Hub
  führt, löscht der ELW nach der Nachbereitung, sobald nichts mehr „nicht übernommen“ ist. Über
  eine Direktkopplung vor Ort gibt es keine Verwahrung.

Dabei gilt:

- Die Führung je Einsatz wirkt nur, wenn `LIFELINE_FUEHRUNG` an beiden Installationen an ist. Ob
  sie beim Gegenüber an ist, zeigt die Kopplung.
- Beide Installationen brauchen denselben Softwarestand; sonst wechselt die Führung nicht, und die
  Kopplung zeigt „Update nötig“ oder „… braucht ein Update für den Führungswechsel vor Ort“.
- Konten werden nie still zusammengeführt. Ein gleichnamiges Konto am ELW löst der System-Admin
  dort (Ablauf „Gleichnamiges Konto am ELW“); ein Konto, das es nur an der beantragenden
  Installation gibt, lehnt die führende mit „Konto am Führer unbekannt.“ ab.
- Nachreichen lassen sich nur ETB-Einträge, Meldungen und Personen samt den Einträgen an ihnen,
  und nur, solange der Einsatz läuft. Alles andere (Kräfte, Lagekarte, Aufträge …) bleibt zum
  Lesen und Verwerfen; die führende Installation erfasst es bei Bedarf neu. Darum die Liste „Nicht
  übernommen“ vor dem Abschluss klären.

### Wer sich bei wem meldet

![Skizze: Der ELW meldet sich jede Minute beim Hub und baut als einziger die Verbindung auf; über sie gehen die Stammdaten vom Hub zum ELW und die Einsätze in beide Richtungen, an der anderen Seite als Spiegel. Gekoppelt wird in drei Schritten: „Code ausstellen“ am Hub, Code und Adresse weitergeben, „Code einlösen“ am ELW und den Fingerabdruck vergleichen.](../bilder/instanzkopplung/skizze-kopplung.png)

Die Installation, die den Code eingelöst hat, meldet sich jede Minute bei der anderen; die
Zeile zeigt „diese Instanz meldet sich dort“ bzw. „meldet sich hier“ und wann die andere
zuletzt gesehen wurde. Die angerufene Installation baut nie selbst eine Verbindung auf. Ist die
andere nicht erreichbar, steht der Grund unter „Letzte Meldung“, und die Abstände wachsen bis
zehn Minuten. Eine Kopplung, deren erste Meldung 15 Minuten ausbleibt, verfällt.

### Organisationen

Ein Code koppelt genau die Organisation des ausstellenden Admins mit der des einlösenden.
Weitere Organisationen kommen mit eigenem Code dazu; zwischen zwei Installationen gibt es eine
Kopplung. Jede Organisation sieht und widerruft nur ihre eigene Zuordnung. Eine Kopplung trägt
höchstens 256 Organisationen zugleich; darüber weist das Einlösen ab mit „Mit dieser Instanz sind
schon 256 Organisationen gekoppelt, mehr trägt eine Kopplung nicht. Erst eine Zuordnung
widerrufen.“

### Widerruf

Der Widerruf wirkt hier sofort. Die andere Installation erfährt ihn, sobald eine Meldung
durchgeht, und zeigt „vom Gegenüber widerrufen“. Ein neuer Code koppelt wieder, auch unter einer
neuen Adresse der anderen Installation; die Adressänderung steht dann in der Admin-Spur. Nutzt
noch eine andere Organisation dieser Installation die Kopplung, bleibt die Adresse, und ein Code
mit anderer Adresse wird abgelehnt: „Diese Instanz ist hier schon unter … gekoppelt.“

Widerruft die Installation, die sich meldet, ohne Netz, steht an der Kopplung „Widerruf noch nicht
beim Gegenüber, wird nachgereicht“. Sie versucht es weiter und schickt dabei nur noch den
Widerruf. Sobald die andere Installation ihn bestätigt hat, verschwindet der Hinweis, und die
Meldungen hören auf. Bleibt die andere Installation dauerhaft unerreichbar, sollte ihr Admin
die Kopplung dort selbst widerrufen.

Ist die Führung je Einsatz eingeschaltet, holt jede der beiden Installationen, sobald sie vom
Widerruf weiß, die Einsätze der Organisation zurück, die sie als Spiegel hält und die laut
Paneel „Führung“ die andere führte: Sie führt sie ab dann selbst, mit der nächsten Epoche. Das
Hinweisband „Spiegel von …“ verschwindet, der Einsatz ist wieder schreibbar, und der Verlauf im
Paneel „Führung“ zeigt eine Notübernahme mit dem Grund „Kopplung widerrufen“. Bruchstelle ist der
Zeitpunkt, an dem diese Installation vom Widerruf erfährt: hier sofort, an der anderen mit ihrer
nächsten Meldung. Was die andere seit dem letzten Abgleich geschrieben hat, kommt nicht mehr an.
Eine Übernahme der anderen Installation, die noch auf Bestätigung wartete, verfällt. Abgelehnte
Anträge stehen danach wie nach der Verwahrung in der Zeile oben unter „Anträge abgelehnt“, mit
„Kopieren“ und „Verwerfen“; neu erfasst wird direkt am nun eigenen Einsatz. In der Admin-Spur
steht der Widerruf der Kopplung, nicht jeder zurückgeholte Einsatz.

Ist die Führung je Einsatz ausgeschaltet, wenn die Installation vom Widerruf erfährt, holt sie
keinen Einsatz zurück, auch nicht, wenn die Führung später wieder eingeschaltet wird: Der Spiegel
bleibt gesperrt, bis ihn ein Mensch zurückholt. Eine Übernahme, die noch auf Bestätigung wartete,
verfällt auch dann. Die nie gespiegelten Einsätze der widerrufenen Installation bleiben in diesem
Fall unter „Einsätze beim Gegenüber“ stehen.

Ist die Führung wieder eingeschaltet, zeigt ein solcher Spiegel im Hinweisband „Kopplung zu …
beendet“ statt „Abgleich beendet“, und das Paneel „Führung“ nennt die beendete Kopplung mit dem
Zeitpunkt des Widerrufs. Zurückholen lässt er sich ohne Unterschrift oder Code (Ablauf „Führung
zurückholen“), weil die andere Installation nicht mehr gekoppelt ist. Der Verlauf zeigt danach
eine Notübernahme mit Grund und Namen, die Admin-Spur „Führung zurückgeholt von … (Kopplung
beendet)“. Bruchstelle ist der Zeitpunkt des Widerrufs: Was die andere Installation danach
geschrieben hat, kommt nicht mehr an. Solange die Organisation mit der führenden Installation
gekoppelt ist, gibt es dieses Zurückholen nicht; dann gelten Anfrage und Notübernahme. Ebenso
wenig für einen Spiegel, der über eine andere Installation kommt, etwa über den Hub: Dort führt
die andere Installation weiter, auch wenn diese Organisation früher einmal selbst mit ihr
gekoppelt war. Es ersetzt keine neue Kopplung: Wird die Organisation später wieder mit derselben Installation gekoppelt und
hat diese den Einsatz inzwischen weitergeführt, führt sie ihn dort weiter, wie nach jedem
Widerruf.

### Fingerabdruck und Sicherheit

Jede Installation hat ein eigenes Schlüsselpaar; der Fingerabdruck ist eine Kurzform davon. Alle
Nachrichten zwischen gekoppelten Installationen sind damit signiert. Der Code selbst geht nie
über die Leitung; wer sich zwischen beide Installationen schaltet, fällt beim Einlösen auf, und
das Koppeln scheitert. Das gilt auch für einen Vermittler, der nur mitliest: Die ausstellende
Installation nennt die Adresse, für die der Code gilt, in ihrer signierten Antwort, und gekoppelt
wird nur über genau diese.

### Direktkopplung vor Ort

Eine Kopplung mit „Code vor Ort“ verbindet zwei Installationen im selben Netz, ohne dass eine
davon ein öffentlicher Server ist. Darüber gehen die Einsätze zum Mitlesen, die Anträge und die
Führung: Die eine Installation liest die Einsätze der anderen und beantragt dort Erfassungen, wie
an jedem Spiegel, und die Führung eines Einsatzes wechselt zwischen beiden. Nicht über eine
Direktkopplung gehen:

- Stammdaten und Passwörter; „Stammdaten erneut abgleichen“ und „ELW verloren“ fehlen dort,
- die Verwahrung nach der Nachbereitung.

Beim Wechsel der Führung sind beide Installationen gleichgestellt, gleich welche den Code
eingelöst hat. Keine gibt still ab:

- Eine Notübernahme braucht immer einen Beweis, die Unterschrift eines Admins oder den Code der
  anderen Installation. Die übernehmende Installation führt sofort. Die andere schreibt weiter,
  bis ihre Einsatzverwaltung „Übernahme bestätigen“ oder „Widersprechen“ wählt. Ohne gültigen Beweis
  führt sie weiter und meldet „Ungültige Übernahme der Führung“; „Öffnen“ führt zum Paneel
  „Führung“ auf „Einsatzdaten“.
- Widerspricht sie, gibt die übernehmende Installation die Führung zurück und meldet ihrer
  Einsatzverwaltung ebenfalls „Ungültige Übernahme der Führung“; an der Kopplung steht „… hat der
  Notübernahme widersprochen“.
- Eine Anfrage entscheidet die Einsatzverwaltung der führenden Installation.

Spricht die andere Installation noch einen älteren Stand, wechselt die Führung nicht. Das Paneel
„Führung“ und die Zeile der Kopplung nennen dann „… braucht ein Update für den Führungswechsel vor
Ort“.

Ebenso wechselt die Führung nicht, solange im Einsatz eine Rolle vergeben ist, die die andere
Installation nicht kennt: eine eigene Rolle oder eine, die nicht alle Module liest (siehe
[Einsatzrollen](einsatzrollen.md), „Gekoppelte Instanzen“).

Sind beide Installationen auch beim Hub gekoppelt, zieht der Hub den Wechsel nach: sobald die
bisher führende Installation sich bei ihm meldet, oder sofort, wenn die Notübernahme die
Unterschrift eines Admins trägt, dessen Schlüssel am Hub bestätigt ist. Ein Code allein genügt
dem Hub nicht; an seiner Kopplung steht dann „… beansprucht die Führung …: abgelehnt“, bis die
bisher führende Installation sich wieder meldet.

Konten, Fahrzeuge und andere Stammdaten, die beide Installationen vom selben Hub haben, gelten
als dieselben: Einsatzrollen und Fahrzeuge erscheinen im Spiegel richtig, und ein Antrag wird im
Namen desselben Kontos ausgeführt. Ein Konto, das es nur an der beantragenden Installation gibt,
lehnt die andere mit „Konto am Führer unbekannt“ ab.

Die Verbindung ist verschlüsselt, auch mit einem selbst erzeugten Zertifikat: Beim Koppeln nennt
die erste Installation den Fingerabdruck ihres Zertifikats in einer signierten Antwort, und die
zweite merkt ihn sich. Zeigt die erste später ein neues Zertifikat, etwa nach einem Neustart mit
anderer IP-Adresse, holt die zweite zuerst eine signierte Bestätigung ein und schickt erst dann
wieder Daten. Die Zeile der Kopplung zeigt „Zertifikat bestätigt“, „Zertifikat passt nicht: es
geht nichts hinaus“ oder an der ersten Installation „Gegenstelle kennt ein älteres Zertifikat
dieser Instanz“, bis die nächste Meldung durch ist.

„Code vor Ort“ steht nur zur Verfügung, wenn die Installation selbst HTTPS spricht (Betrieb mit
`--tls`); hinter einem vorgeschalteten Proxy gibt es ihn nicht. „Im Netz suchen“ findet nur
etwas, wenn der Betreiber die Suche im Netz eingeschaltet hat (`--lan-entdeckung`), sonst steht
„LAN-Entdeckung ist aus“ da. Ändert sich die Adresse der ersten Installation, sucht die zweite
sie im Netz neu und übernimmt die neue Adresse erst nach deren signierter Bestätigung. Sie fragt
dabei nur Adressen in ihren eigenen Netzen an und gibt nach zehn Sekunden auf; die Meldungen an
andere Kopplungen laufen währenddessen weiter. Eine Ankündigung im Netz allein koppelt nie: Ohne
gültigen Code entsteht keine Kopplung.

### Unterschriftsschlüssel

Ein Unterschriftsschlüssel ist ein Passkey nur zum Unterschreiben, nicht zur Anmeldung.
Gekoppelte Installationen bekommen die Schlüssel der Organisation und nehmen einen neuen nur an,
wenn ein ihnen bekannter ihn gegengezeichnet hat; sonst steht an der Kopplung ein Hinweis
„abgelehnt“. Zwei Schlüssel je Organisation, damit einer verloren gehen darf.

Über eine Direktkopplung vor Ort liefern beide Installationen einander ihre Schlüssel, auch die,
die sie vom Hub haben; was mit der ersten Meldung kommt, gilt dort wie beim Koppeln sofort. Ein
Einsatzleitwagen liefert dem Hub die Schlüssel, die an ihm registriert sind. Am Hub wartet jeder
davon auf die Bestätigung eines Admins; erst dann zählt dort eine Unterschrift, die an diesem
Einsatzleitwagen entstand. Ein widerrufener Schlüssel gilt an keiner Kopplung mehr, über welche
er auch kam.

Die Schlüssel, die beim Koppeln mitkommen, gelten sofort. Ein Schlüssel, der später nachkommt,
wartet zuerst: an der Kopplung steht „1 neuer Unterschriftsschlüssel wartet auf Bestätigung“,
der Schlüssel selbst „wartet auf Bestätigung“. Bis ein Admin hier ihn bestätigt, zählt seine
Unterschrift nicht. So kann eine kompromittierte andere Installation keinen fremden Schlüssel
unterschieben, ohne dass hier jemand nachfragt. Hat jemand einen neuen Schlüssel mit einem
gegengezeichnet, der hier selbst noch wartet, erscheint der neue erst, wenn der erste bestätigt ist.

Der Dialog zum Bestätigen zeigt Inhaber, Fingerabdruck, wer gegengezeichnet hat und wann. Der
Inhaber liest seinen Fingerabdruck an seinem eigenen Schlüssel ab. Hat er gerade selbst keinen
Schlüssel registriert, ist der wartende nicht seiner. Ein zurückgewiesener Schlüssel wird hier
nie gültig, auch wenn die andere Installation ihn erneut liefert. Einen eigenen
Unterschriftsschlüssel braucht man zum Bestätigen nicht.

Hat die andere Installation alle Änderungen an Schlüsseln geschickt, nennt sie bei jeder Meldung
die Schlüssel, die sie führt. Fehlt dort einer,
etwa weil sie aus einer Sicherung zurückgespielt wurde, gilt er hier danach als widerrufen, auch
ein wartender. An der Kopplung steht dann etwa „… führt 1 Unterschriftsschlüssel nicht mehr (aus einer
Sicherung zurückgespielt?). Er gilt hier nicht mehr.“, und die Admin-Spur nennt den Widerruf
mit der anderen Installation als Auslöser. Ein zurückgewiesener Schlüssel bleibt zurückgewiesen.

Der letzte gültige Schlüssel einer gekoppelten Organisation lässt sich nicht einzeln widerrufen.
Wird ein Admin-Konto deaktiviert oder herabgestuft, sind seine Schlüssel trotzdem widerrufen,
auch der letzte: die Benutzerverwaltung fragt dann vorher nach und nennt die Kopplungen. Danach
steht an der Kopplung „Kein gültiger Unterschriftsschlüssel mehr: Kopplung widerrufen und neu
koppeln“. Der Weg: die Kopplung widerrufen, einen neuen Unterschriftsschlüssel registrieren
(ohne Kopplung gilt er sofort), einen neuen Code ausstellen und an der anderen Installation
einlösen.

### Stammdaten vom Hub

Bezieht die Organisation ihre Stammdaten aus einer Kopplung, trägt jede Zeile in den
Stammdaten (Fahrzeuge, Material, Personal, Qualifikationen, Status-Kataloge, Einheitstypen,
Einheiten- und Einsatz-Vorlagen, Schichtmodelle, Stichworte, Verpflegungsplan, Sprechgruppen,
ETB-Schnellbausteine, Externe Stellen, Führungsfunktionen) und in der Benutzerverwaltung „vom Hub“ oder
„nur hier“. Bei den Unterkunft-Richtwerten gilt das je Richtwert: einen, den der Hub nicht
setzt, kann der ELW für sich setzen. Von den Sprechgruppen kommt nur der Katalog der
Organisation; die Sprechgruppen eines Einsatzes bleiben in ihrem Einsatz. Was vom Hub kommt, ist am ELW nur lesbar und zeigt „Wird am Hub gepflegt“. Ebenso
die Anzeige- und Einsatz-Vorgaben der Organisation. Was am ELW angelegt wird, etwa ein
geliehenes Fahrzeug oder ein Spontanhelfer, gilt sofort, trägt „nur hier“ und erscheint nicht
am Hub. Änderungen am Hub kommen mit der nächsten Meldung, also binnen einer Minute.
Ändert der Hub dabei eine Frist der Aufbewahrung oder einen Ortungsschalter, steht das am ELW im
[Zugangsprotokoll](zugangsprotokoll.md), mit dem Hub als Urheber.

Beim ersten Abgleich führt der ELW Gleiches zusammen: ein Fahrzeug mit demselben Funkrufnamen,
Personal mit derselben Personalnummer, Material mit derselben Bestandsnummer, Kataloge und
Vorlagen mit demselben Namen, Sprechgruppen mit derselben Betriebsart und Bezeichnung. Die Daten
des Hubs gelten danach, Einsätze zeigen weiter auf dieselbe Zeile. Gibt der Hub ein Schichtmodell
als Vorgabe vor oder eine Leitstelle als zuständig, gilt das auch am ELW; eine eigene Vorgabe
oder zuständige Leitstelle des ELW verliert diese Markierung und bleibt sonst erhalten. Konten werden nie still zusammengeführt: Ist ein Benutzername am ELW schon vergeben,
kommt das Konto vom Hub nicht an, und an der Kopplung steht „Konto „…“ ist hier schon
vergeben.“ Wie der System-Admin das löst, steht unter „Gleichnamiges Konto am ELW“. Löscht der Hub eine Zeile, die am ELW noch verwendet wird, wird sie dort außer
Dienst genommen oder deaktiviert statt gelöscht. Schichtmodelle, Einsatz-Vorlagen,
Stichwort-Vorschläge und Unterkunft-Richtwerte kennen das nicht: Zeigt eine eigene Einsatz-Vorlage
des ELW auf ein am Hub gelöschtes Schichtmodell, bleibt es stehen, gehört dem ELW und ist dort
bearbeitbar. Was der Hub im selben Zug selbst nicht mehr verwendet, etwa ein Schichtmodell, das er
erst aus seinen Vorlagen nimmt und dann löscht, löscht auch der ELW. Nach dem Widerruf gehören
alle Zeilen dem ELW und sind wieder bearbeitbar.

Führt der Hub eine Zeile nicht mehr, ohne dass eine Löschung kam, etwa weil er aus einer
Sicherung zurückgespielt wurde, räumt der ELW sie genauso ab: gelöscht, außer Dienst genommen
oder deaktiviert, ein deaktiviertes Konto samt seinen Sitzungen am ELW. Das geschieht, sobald der
ELW alle Änderungen des Hubs hat, und an der Kopplung steht etwa „2 Zeilen, die … nicht mehr
führt, wurden entfernt oder stillgelegt.“

Eine Organisation bezieht Stammdaten aus genau einer Kopplung; eine weitere zeigt „Stammdaten
dieser Org kommen schon aus einer anderen Kopplung.“

### Anmeldung am ELW ohne Netz

Mit dem Konto kommen Passwort und zweiter Faktor (TOTP) vom Hub: Am ELW gilt dasselbe Passwort,
auch ohne Netz. Muss das Passwort am Hub erst geändert werden, gilt das am ELW genauso. Passkeys
gelten nur an der Installation, an der sie eingerichtet wurden; am ELW richtet man sie dort
ein. Wer sich nur über die Anmeldung der Organisation (SSO) anmeldet, bekommt ohne Netz ein
Einmalpasswort vom Admin am ELW. Ein Einmalpasswort am ELW bleibt, bis das Passwort am Hub
geändert wird.

Passwort und zweiter Faktor gehen nur verschlüsselt und nur an einen ELW, dessen Betreiber die
Verschlüsselung des Datenträgers bestätigt hat (`--datentraeger-verschluesselung-extern`).
Fehlt die Bestätigung, steht am ELW „Geheimnisse nicht verteilt: Datenträgerverschlüsselung
nicht bestätigt“, und Konten vom Hub brauchen dort ein Einmalpasswort.

### Admins am Hub

Ein System-Admin mit Passkey meldet sich am Hub, der die Organisation an einen ELW verteilt, nur
noch per Passkey an; per Passwort erscheint „Admins melden sich hier per Passkey an.“ Am ELW
gilt sein Passwort weiter. Ohne Passkey bleibt ihm am Hub das Passwort, sein Konto kommt dann
aber ohne Passwort am ELW an, und die Benutzerverwaltung zeigt „Für die Anmeldung am ELW zuerst
einen Passkey einrichten“. Das gilt weiter, wenn die Kopplung später widerrufen wird, denn das
Passwort liegt dann noch auf dem ELW.

All das gilt nur, solange das Anmeldeverfahren „Passkey“ auf dem Hub eingerichtet und
eingeschaltet ist. Ist es aus, meldet sich auch ein Admin mit Passkey am Hub per Passwort an, und
sein Passwort geht nicht an den ELW. Abschalten lässt sich „Passkey“ nur, solange kein Admin am
Hub auf ihn angewiesen ist (siehe [Verwaltung](verwaltung.md)).

Verliert ein Admin seinen einzigen Passkey, vergibt ein anderer Admin ein Einmalpasswort. Dabei
fallen seine Passkeys weg, und das Zugangsprotokoll zeigt „1 Passkey entfernt“. Nach der Anmeldung
legt er ein eigenes Passwort fest und richtet einen neuen Passkey ein. Gibt es keinen anderen
Admin, hilft der Betrieb des Servers mit einem Notfallbefehl.

Ein Admin vom Hub ist am ELW Admin, solange der ELW nur seine Organisation trägt. Trägt der ELW
mehrere Organisationen, kommt das Konto dort ohne Admin-Rolle an, und die Kopplung zeigt
„Konto „…“ ist am Hub Admin, hier nicht: diese Instanz trägt mehrere Organisationen.“

Den letzten aktiven Admin einer Organisation nimmt ihr eine Lieferung vom Hub nie. Wird er am Hub
herabgestuft, deaktiviert oder gelöscht, oder kommt eine zweite Organisation dazu, bleibt er am ELW
aktiver Admin, und die Kopplung zeigt „Konto „…“ bleibt hier Admin: es ist der letzte aktive
Admin dieser Organisation.“ Bei einem am Hub gelöschten Konto heißt es „ist am Hub gelöscht und
bleibt hier Admin“; das Konto gehört dann dem ELW und lässt sich in der Benutzerverwaltung
herabstufen, sobald die Organisation einen anderen Admin hat. Ein Konto, das weiter vom Hub kommt,
ist am ELW nur lesbar; ihm nimmt der Betreiber die Rolle am Server
(`docs/betrieb/packaging.md`, „Admin-Rolle am Server vergeben“).

Braucht eine Organisation an einem ELW mit mehreren Organisationen einen Admin, vergibt ihn der
Betreiber ebenfalls am Server, auch an ein Konto vom Hub. Name, Passwort, Sperre und Löschung
kommen danach weiter vom Hub, die Admin-Rolle ändert eine Lieferung nicht mehr.

### iOS-Push über den Hub

Bietet der Hub iOS-Push an, bekommen Konten vom Hub ihre Push-Meldungen auf dem iPhone vom Hub,
nicht vom Einsatzleitwagen: Die iPhones sind am Hub angemeldet. Sperrt das Push-Relais den Hub,
kommt bei diesen iPhones nichts an, auch kein Alarm. Der Hub meldet die Sperre dem
Einsatzleitwagen. Dort zeigt jeder Einsatz, dessen Hinweise über diesen Hub reisen, der
Einsatzverwaltung und den Admins der Organisation das gelbe Band „iOS-Push über den Hub „…“ wird
nicht zugestellt“. An der Kopplung steht „iOS-Push an Hub-Konten kommt nicht an: das Push-Relais
sperrt den Hub (seit …)“. Die Zeit nennt, seit wann das Relais den Hub sperrt. Web
Push und die offene App bleiben. Der Einsatzleitwagen springt nicht selbst ein; wichtige
Meldungen sichert die Einsatzleitung auf anderem Weg ab, etwa über Funk oder Telefon. Dafür führt
„Kommunikationsplan“ am Band in den Kommunikationsplan des Einsatzes; ohne Zugriff auf das
Fernmeldewesen steht dort „Kommunikationsplan (Keine Berechtigung)“. Den Betreiber des Hubs
informieren: Die Sperre hebt der Betreiber des Relais auf. Der Hub fragt alle
15 Minuten beim Relais nach und merkt das Entsperren so nach spätestens etwa einer Viertelstunde,
auch ohne dass etwas zu senden ist. Danach verschwinden Band und Hinweis mit der nächsten Meldung
des Einsatzleitwagens, auch in schon offenen Seiten.

### Alarme im Verbund

Ist ein ELW an den Hub gekoppelt, nimmt nur der Hub Alarme an; der ELW erfährt mit jeder Meldung
nur, wie viele Einsatzvorschläge am Hub offen sind. Einen Einsatz aus einem Vorschlag führt
zunächst der Hub, der ELW übernimmt ihn bei Ankunft über „Führung anfragen“. Einzelheiten im
Kapitel [Anbindungen](anbindungen.md), Abschnitt „Alarmübernahme im Verbund Hub und ELW“.

### Helfer-App über den Hub

Ist der Hub die Heimat eines Handys der Helfer-App, führt aber ein Einsatzleitwagen den Einsatz,
vermittelt der Hub: Er nimmt „Ich bin dabei“ am Spiegel an und reicht die Anmeldung im
Abgleich an den Einsatzleitwagen weiter; Bestätigung, Aufträge und das Ende kommen auf demselben
Weg zurück. Das geht nur, wenn sich der Einsatzleitwagen selbst beim Hub meldet, nicht über eine
Direktkopplung vor Ort; sonst steht der Einsatz in der App mit „Nur vor Ort per QR“ da. Hat sich
der Einsatzleitwagen länger als drei Minuten nicht gemeldet, steht dort „ELW gerade nicht
erreichbar“. Wie Helfende sich anmelden und was die Einsatzverwaltung sieht, beschreibt
[Helfer anmelden](helfer-anmelden.md).

### Spiegel

![Skizze: Die führende Installation schreibt den Einsatz und gleicht ihn alle 5 Sekunden mit dem Spiegel der anderen Installation ab. Am Spiegel mit dem Hinweisband „Spiegel von …“ wird gelesen, gedruckt und gesucht; 16 Erfassungen gehen als Antrag an die führende Installation. Ein Antrag steht ausstehend, bis er übernommen oder mit Grund abgelehnt ist.](../bilder/instanzkopplung/skizze-spiegel.png)

Wer einen Einsatz anlegt, führt ihn: Die Installation, an der er angelegt wurde, liefert ihn an
die gekoppelten Installationen ihrer Organisation. Das gilt in beide Richtungen, für Einsätze des
ELW am Hub wie für Einsätze des Hubs am ELW. Demo-Einsätze werden nicht gespiegelt. Ein
abgeschlossener Einsatz wird noch so lange geliefert, bis die andere Seite den Abschluss hat.

Am Spiegel gelten dieselben Mitgliedschaften und Rollen wie dort, wo er geführt wird. Ein Konto,
das es über die Stammdaten an beiden Installationen gibt, hat am Spiegel dieselbe Rolle. Ein
Konto, das es nur an der anderen Installation gibt, erscheint am Spiegel mit seinem Namen, etwa
als Verfasser im Einsatztagebuch. Anmelden kann sich mit ihm niemand, und es steht in keiner
Benutzerverwaltung. Fahrzeuge oder Personal, die es nur an der anderen Installation gibt, stehen
am Spiegel mit ihrem Namen, aber ohne Verweis auf die eigenen Stammdaten.

Sprechgruppen aus dem Katalog der Organisation stehen am Spiegel mit allen Zuordnungen, im
Funkplan wie in der Fernmeldeskizze. Kennt der eigene Katalog die Sprechgruppe, zeigt der Spiegel
auf sie, ebenso auf eine gleichnamige Sprechgruppe des Spiegels; diese bleibt dabei unverändert.
Sonst legt der Spiegel eine Kopie als Sprechgruppe des Einsatzes an. Nur diese Kopie folgt den
Änderungen dort, wo der Einsatz geführt wird.

Einsatznummern vergibt jede Installation selbst. Ein Spiegel trägt die Nummer der Installation,
die ihn führt; am Hub kann deshalb ein eigener Einsatz dieselbe Nummer tragen wie ein Spiegel.
Wechselt die Führung und hat die übernehmende Installation die Nummer schon selbst vergeben,
bekommt der übernommene Einsatz dort eine neue Nummer, die über allen ihren Einsätzen des Jahres
liegt, auch über den Spiegeln; nur wenn ein Spiegel die Zählung an die Grenze von 999.999 bringen
würde, zählt sie allein über den eigenen Einsätzen. Eine Nummer an dieser Grenze behält ein
übernommener Einsatz nie, auch wenn sie frei ist. Sein Einsatztagebuch nennt dann „Neue Einsatznummer …, bisher …“. Die abgebende
Installation zeigt die neue Nummer, sobald sie den Einsatz als Spiegel hält, bei einer
Notübernahme mit Unterschrift also erst nach dem Bestätigen. Übergibt die neue Installation die
Führung später zurück, bleibt die neue Nummer, solange sie dort frei ist. Widerspricht der ELW
dagegen einer Notübernahme, führt er mit seiner Nummer weiter, und der Hub zeigt sie wieder,
sobald der ELW den Einsatz das nächste Mal ändert.

Liefert die führende Installation eine Einsatznummer, deren Jahr nicht vierstellig ab 2000 ist
oder deren laufende Nummer nicht zwischen 1 und 999.999 liegt, zeigt der Spiegel die Nummer zwar
an, zählt sie aber nicht mit. Auf der Seite Instanzkopplung steht beim Einsatz dann
„Einsatznummer der Gegenstelle außerhalb der Grenzen“. Der übrige Einsatz wird normal
abgeglichen. Der Hinweis bleibt, bis die führende Installation die Einsatzdaten selbst
(Bezeichnung, Ort, Nummer und andere Angaben im Kopf des Einsatzes) das nächste Mal ändert; neue
Einträge etwa im Einsatztagebuch räumen ihn nicht.

Benachrichtigungen werden nicht gespiegelt. Jede Installation führt ihre eigenen; „gelesen“ und
das Quittieren gelten nur dort.

### Hinweisband und Abgleich

Jede Seite eines Spiegels zeigt das Hinweisband „Spiegel von …“ mit der Zeit des letzten
Abgleichs und der Zahl der ausstehenden und abgelehnten Anträge. Liegt bei einem laufenden
Einsatz der letzte Abgleich länger als eine Minute zurück, steht dort „keine Verbindung seit …“.
Wo am Spiegel etwas gesperrt ist, nennt auch der Grund unter „Nur Ansicht“ die führende
Installation („Spiegel von …“), nicht die Rollen: Am Spiegel schreibt auch die Einsatzverwaltung nicht.

Abgeglichen wird alle fünf Sekunden, solange an der Kopplung ein Einsatz aktiv ist, ein Antrag
offen ist oder ein Anhang geholt wird; sonst im Takt der Meldung. Den kurzen
Takt stellt der Betrieb der Installation ein, die sich meldet (`--instanz-spiegel-sekunden`, 2 bis
600 s). Scheitert ein Abgleich, wachsen die Abstände bis zehn Minuten. Nach einer Pause kommt nur
der letzte Stand jeder Zeile, nicht jede Zwischenfassung. Bringt ein Abgleich etwas Neues, laden
offene Seiten des Spiegels neu.

Jede Kopplung hat ein Kontingent: höchstens 2000 gespiegelte Einsätze und 20 GiB Anhänge. Ist es
erreicht, steht an der Kopplung „Kontingent erreicht: …“; neue Einsätze der Gegenstelle kommen
dann nicht mehr an, bestehende Spiegel gleichen weiter ab. Anhänge, die nicht mehr passen, holt
der Spiegel nicht; ihr Abruf endet mit „Das Kontingent der Kopplung für Anhänge ist erschöpft;
der Anhang liegt nur an der führenden Instanz.“ Sobald Platz frei wird, etwa weil ein Einsatz
verwahrt ist, kommt der Rest von selbst. Die Grenzen stellt der Betrieb ein
(`--instanz-spiegel-einsaetze-max`, `--instanz-spiegel-inhalt-gib-max`).

### Was am Spiegel geht

Jede Bedienung, die etwas ändert, ist am Spiegel gesperrt wie für Beobachter. Ein direkter
Aufruf endet mit „Dieser Einsatz ist ein Spiegel; ändern geht nur als Antrag an die führende
Instanz.“

Ausgenommen sind die 16 Erfassungen, die auch ohne Netz vormerkbar sind. Sie werden zum Antrag:

- Eintrag im Einsatztagebuch und Meldung;
- Person anlegen, Sichtung, Verbleib, Notiz, Transport, Anlass, Maßnahme und Verletzung an einer
  Person;
- Standmeldung eines Bezirks, Belegungsmeldung, Registrierung und Abmeldung an einer
  Betreuungsstelle;
- Eintreffen an einem Bereitstellungsraum und Ausgabe in der Verpflegung.

Anträge darf stellen, wer im Einsatz eine Rolle mit Schreibrecht hat, solange der Einsatz läuft.
Mitarbeit stellt Anträge nur für Einträge des Einsatztagebuchs und Meldungen; die führende
Installation wendet dieselben Regeln an und kann einen Antrag ablehnen (siehe
[Rechte im Einsatz](rechte-im-einsatz.md)).
Anhänge lassen sich an einem Antrag nicht mitschicken. Eine Maßnahme aufheben geht am Spiegel
nicht, weil das auch ohne Netz nicht vormerkbar ist.

Ausgenommen sind außerdem zwei Freigaben der Einsatzverwaltung, die nur an der eigenen Instanz
gelten und nicht gespiegelt werden: Links des [Lagebilds für Externe](lagebild-extern.md)
ausgeben und widerrufen, und den Einsatz für eine Anbindung freigeben oder die Freigabe beenden
(siehe [Externe Lagemonitore](externe-lagemonitore.md)). Sie wirken sofort an dieser Instanz;
nur ihr Eintrag im Einsatztagebuch geht als Antrag an die führende. Eine Anbindung nur mit
„Meldungen einreichen“ lässt sich am Spiegel nicht freigeben.

### Anträge

Ein Antrag steht „ausstehend“, bis die Installation, die den Einsatz führt, ihn übernommen oder
abgelehnt hat. Ohne Verbindung wartet er, ohne Frist, und geht mit dem ersten Abgleich danach
hinüber. Dort wird er so ausgeführt, als hätte die Person die Erfassung selbst dort gemacht: mit
ihren Rechten dort und unter ihrem Namen. Kommt ein Antrag doppelt an, wirkt er nur einmal.

Ein abgelehnter Antrag nennt den Grund, etwa:

- „Einsatz ist abgeschlossen und schreibgeschützt“: der Einsatz wurde dort inzwischen
  abgeschlossen;
- „Bezug nicht mehr vorhanden.“: die Person, Stelle oder Meldung, auf die sich der Antrag
  bezieht, gibt es dort nicht mehr;
- „Konto am Führer unbekannt.“: das eigene Konto gibt es dort nicht;
- „Kopplung widerrufen.“: die Kopplung wurde widerrufen, bevor der Antrag übernommen war.

Gibt es die Person, Stelle oder Meldung schon am Spiegel nicht mehr, etwa weil die Seite noch
einen alten Stand zeigte oder die Erfassung ohne Netz vorgemerkt war, entsteht gar kein Antrag:
Die Erfassung wird gleich mit „Bezug nicht mehr vorhanden.“ abgewiesen.

Abgelehnte Anträge verschwinden nach 30 Tagen.

### Anhänge

Anhänge, Fotos und Pläne kommen zuerst nur mit Name, Größe und Prüfsumme. Wer einen Anhang am
Spiegel öffnet, bevor sein Inhalt da ist, sieht „wird geholt“; die Installation holt ihn dann
zuerst und in Stücken, damit Einträge und Anträge auch über eine schmale Leitung durchgehen. Im
Leerlauf holt sie die übrigen Anhänge vorab. Ein Inhalt gilt erst, wenn seine Prüfsumme stimmt.

Ein Anhang über 32 MiB wird nicht geholt; am Spiegel steht dann „zu groß für den Abgleich“, der
Inhalt liegt nur an der Installation, die den Einsatz führt. Ebenso bleibt ein einzelner Eintrag,
der allein (mit allem, was er braucht) größer ist als eine Lieferung, am Spiegel in seiner alten
Fassung; die Einsätze-Übersicht der Kopplung nennt ihn unter den Hinweisen. Der Abgleich der
übrigen Einträge geht weiter, und die nächste Änderung des Eintrags versucht es neu.

### Widerruf und Spiegel

Mit dem Widerruf einer Kopplung endet der Abgleich ihrer Einsätze, an beiden Installationen.
Ohne Führung je Einsatz bleiben vorhandene Spiegel lesbar und gesperrt; das Hinweisband zeigt
„Abgleich beendet“. Mit eingeschalteter Führung je Einsatz wird jeder Spiegel, den die andere
Installation führte, zum eigenen Einsatz (siehe „Widerruf“ oben). Offene Anträge an die Spiegel sind
in beiden Fällen abgelehnt mit „Kopplung widerrufen.“ Gelöscht wird ein Spiegel dabei nicht.

### Ende eines Spiegels

Ein zur Löschung vorgemerkter Einsatz ist auch am Spiegel gesperrt, eine Wiederherstellung
hebt die Sperre auch dort auf, und eine Schwärzung kommt ebenso an. Löscht die Installation, die
einen Einsatz führt, ihn endgültig, löscht die andere ihren Spiegel beim nächsten Abgleich; das
Löschprotokoll dort nennt die Gegenstelle, aber keine Nummer. Hat die führende Installation den
Einsatz übernommen, gilt das nur, solange an der anderen die Führung je Einsatz eingeschaltet
ist; sonst bleibt der Spiegel dort stehen.

Nach dem Ende der Nachbereitung übergibt ein ELW seine eigenen Einsätze dem Hub zur Verwahrung:
Der Spiegel am Hub wird dabei zu einem eigenen Einsatz des Hubs, und der ELW löscht seinen.
Spiegel von Einsätzen des Hubs löscht der ELW nach der Nachbereitung. Das Kapitel
[Aufbewahrung](aufbewahrung.md) beschreibt die Einzelheiten.

Ist die Führung je Einsatz eingeschaltet, ist die Verwahrung ein Wechsel der Führung: Der Hub
führt den Einsatz ab dann mit der nächsten Epoche, der Verlauf im Paneel „Führung“ zeigt den
Wechsel vom ELW an den Hub als „Verwahrung“, und übergeben lässt sich der Einsatz nicht mehr.
Hat der ELW den Einsatz nach dem Angebot noch geändert oder die Bestätigung des Hubs nicht
erhalten, behält er ihn samt Führung, ohne Alarm. Der Hub hält ihn dann wieder als Spiegel, und
die Verwahrung folgt mit einem späteren Abgleich.

### Führung je Einsatz

![Skizze: Hub und ELW über die Zeit. In Epoche 1 führt der Hub, der ELW hat den Spiegel. Mit der Übergabe führt in Epoche 2 der ELW. Verliert er die Verbindung, ist seine letzte Meldung die Bruchstelle. Mit der Notübernahme führt in Epoche 3 der Hub; der ELW schreibt weiter, bis die Übernahme mit seiner nächsten Meldung ankommt und dort jemand „Übernahme bestätigen“ oder „Widersprechen“ wählt.](../bilder/instanzkopplung/skizze-fuehrung.png)

Die Führung je Einsatz schaltet der Betrieb mit `LIFELINE_FUEHRUNG` an beiden Installationen
ein; ohne sie bleibt jeder Einsatz an der Installation, an der er angelegt wurde, und das Paneel
„Führung“ fehlt. Wird sie wieder ausgeschaltet, bleibt jeder Einsatz bei der Installation, die
ihn gerade führt.

Beide Installationen nennen bei jeder Meldung, ob die Führung je Einsatz bei ihnen an ist. Ist
sie nur an einer an, steht das spätestens nach der nächsten Meldung an der Kopplung, auf beiden
Seiten: „Führung je Einsatz bei … aus“ oder „Führung je Einsatz hier aus, bei … an“. Im Paneel
„Führung“ steht „Führung je Einsatz bei … aus“, und an diese Installation lässt sich die Führung
weder übergeben noch per Code abgeben: Sie würde sie nicht annehmen, und der Einsatz hätte danach
niemanden, der ihn führt. Anfragen und Notübernahme bleiben möglich. Nennt eine Installation mit
älterem Stand ihren Schalter nicht, steht „Führung je Einsatz bei … unbekannt“; gesperrt wird
dann nichts.

Das Paneel „Einsätze beim Gegenüber“ unter „Instanzkopplung“ listet die Einsätze, die hier nicht
geführt werden: die einer anderen Installation und eigene, deren Führung abgegeben ist. Es zeigt
sie, solange die Organisation in einer aktiven Kopplung zugeordnet ist; mit dem Widerruf der
letzten Zuordnung oder Kopplung fallen sie heraus. Wird eine von mehreren Kopplungen widerrufen,
fallen die Einsätze heraus, die die widerrufene Installation führt. Ein nie gespiegelter
Einsatz, den die führende Installation endgültig gelöscht hat, verschwindet mit dem nächsten
Abgleich. Kennt eine Installation ihn nur über den Hub, etwa ein zweiter Einsatzleitwagen,
verschwindet er dort einen Abgleich später; hängt die Organisation an zwei Hubs, bleibt er dort
stehen. Ein eigener Einsatz, dessen Führung abgegeben wurde, verschwindet ebenso mit dem
nächsten Abgleich, sobald die übernehmende Installation ihn endgültig löscht (auch aus der
Einsatzliste: der Spiegel wird gelöscht). Stehen bleibt jeder Einsatz, den eine Gegenstelle
mit einem älteren Stand gelöscht hat. Ist die Führung je Einsatz aus oder fehlt das Recht eines
System-Admins, fehlt das Paneel; lässt es sich sonst nicht laden, steht dort der Fehler mit
„Erneut abrufen“.

Jeder Einsatz einer gekoppelten Organisation hat genau eine führende Installation. Nur sie
schreibt den Einsatz; an der anderen ist er ein Spiegel mit dem Hinweisband „Spiegel von …“, an
dem beantragt wird, und der Einsatzkopf zeigt ab mittlerer Fensterbreite „Führung: …“ mit dem
Namen der führenden Installation. An der führenden fehlt dieser Hinweis im Kopf; das Paneel „Führung“ nennt dort
„hier“. Unter „Einsätze beim Gegenüber“ steht je Einsatz „Führung: … · Epoche n“. Jeder Wechsel
zählt die **Epoche** hoch. Übergeben lässt sich die Führung erst, wenn beide Seiten abgeglichen sind
(sonst „Abgleich läuft noch“); so geht beim Wechsel nichts verloren. Eine Anfrage nimmt die
führende Installation jederzeit an, erfüllt sie aber erst, wenn der Abgleich nachgezogen hat:
Bis dahin zeigt das Paneel „Führung“ unter „Anfrage“ „beim Gegenüber gestellt“, danach nennt es
unter „Führung“ „hier“, und das Hinweisband „Spiegel von …“ verschwindet. Eine Anfrage gilt nur
dem Stand, den sie sah: Wechselt die Führung inzwischen, verfällt sie, und das Paneel bietet
„Führung anfragen“ wieder an.

Gegen die Installation, die sich meldet (den ELW), braucht eine Notübernahme die Unterschrift
eines Admins oder den Code, den die Einsatzverwaltung oder ein Admin am ELW mit „Führung per Code
abgeben“ erzeugt hat. Unterschreiben kann nur ein Admin, denn nur Admins haben
Unterschriftsschlüssel; die Einsatzverwaltung übernimmt mit dem Code. Der ELW prüft die Unterschrift gegen die Unterschriftsschlüssel,
die bei ihm gelten, und gibt nie still ab: bis jemand bestätigt oder widerspricht, schreibt er
weiter, und die Einsatzverwaltung bekommt die Benachrichtigung „Führung übernommen“. Widersprechen
heißt, der ELW führt mit der nächsten Epoche weiter; die andere Installation zeigt an der
Kopplung „… hat der Notübernahme widersprochen“. Eine Übernahme ohne gültige Unterschrift oder
mit falschem Code verwirft der ELW: er führt weiter, die Einsatzverwaltung bekommt den Alarm
„Ungültige Übernahme der Führung“, und die Admin-Spur zeigt „Ungültige Übernahme verworfen“.
Gilt die Unterschrift nicht mehr, bevor jemand entschieden hat, etwa weil der Schlüssel des
Admins inzwischen widerrufen ist, verwirft der ELW die offene Übernahme mit der nächsten Meldung
ebenso; Bestätigen lehnt er dann ab.

Gegen den Hub braucht eine Notübernahme nur den Grund; der Hub nimmt sie mit der nächsten
Meldung an und zeigt sie im Verlauf. Erklären zwei ELW ohne Verbindung beide eine Notübernahme
gegen denselben Hub, behält der Hub die zuerst gemeldete. Der andere ELW zeigt nach seiner
nächsten Meldung das Hinweisband „Die Notübernahme dieser Instanz hat am Hub nicht gegriffen,
die Führung liegt bei …“ (war seine Führung keine Notübernahme: „Die Führung liegt am Hub bei …, nicht hier“),
und seine Einsatzverwaltung bekommt die Benachrichtigung „Führung übernommen“. Bis
jemand „Übernahme bestätigen“ wählt, schreibt er weiter; widersprechen lässt sich hier nicht,
denn der Hub nähme den Widerspruch nicht an. Mit dem Bestätigen wird der Einsatz dort zum
Spiegel. Ist dieser ELW mit dem führenden ELW nicht selbst gekoppelt, bekommt der Spiegel danach
keine Änderungen mehr und zeigt das im Hinweisband; was er seit seiner Notübernahme erfasst hat,
bleibt dort als Bruchstelle aufgehoben. Wird die Kopplung zum Hub widerrufen, verschwindet das
Hinweisband, und der ELW führt weiter. Hat der Hub die Führung inzwischen von einem anderen ELW
zurückbekommen oder sie sich von ihm zurückgeholt, per Notübernahme oder durch den Widerruf der
Kopplung zu ihm, zeigt der ELW „Führung übernommen von …“ mit „Übernahme bestätigen“ und
„Widersprechen“, ohne Alarm; widerspricht die Einsatzverwaltung, führt er mit der nächsten Epoche
weiter, und der Hub nimmt das an. Wer per Code abgibt, schreibt ab dem Code nicht mehr: Der
Einsatz ist dort sofort ein Spiegel, und der Verlauf zeigt „Abgabe per Code“, ohne auf den Hub zu
warten. Ein Tippfehler am Hub zeigt sich erst am ELW, als verworfene Übernahme.

Die Erklärung einer Notübernahme nennt als Unterzeichner höchstens die ersten 200 Zeichen des
Anzeigenamens. Wäre sie trotzdem größer, als die andere Installation annimmt, lehnt der Server
die Notübernahme ab („Die Erklärung der Notübernahme ist zu groß für die Übertragung. Bitte den
Grund kürzen.“), und die Führung bleibt, wo sie war. Mit gewöhnlichem Text kommt das nicht vor.

Der Verlauf im Paneel nennt je Wechsel Epoche, Art, von wem an wen, wer, Grund und
Unterzeichner. Das Paneel mit dem Verlauf liest jede Person, die den Einsatz liest; gekoppelte
Geräte sehen es nicht, nur wie jede andere Ansicht das Hinweisband „Spiegel von …“. Die **Bruchstelle** ist die letzte Meldung vor einer Übernahme; was danach an
der abgelösten Installation geschrieben wurde, kennt die neue nicht. Mit dem Bestätigen wird die
abgelöste Installation zum Spiegel. Was sie seit der Bruchstelle geschrieben hat und die neue
nicht kennt, nimmt sie aus dem Einsatz und hebt es auf; das Hinweisband zeigt dann „n Änderungen
nicht übernommen“. Aufgehoben bleibt es, bis die führende Installation Daten des Einsatzes
schwärzt, etwa nach Ablauf einer Frist oder auf ein Löschersuchen. Mit dem nächsten Abgleich
verwirft die abgelöste Installation dann alles Aufgehobene, und das Hinweisband verschwindet. Anträge, die beim Wechsel noch offen waren, führt die neue führende
Installation genau einmal aus. Anhänge, die ihr noch fehlen, holt sie bei der bisherigen. Die
Übergabe geht auch nach dem Einsatzabschluss, etwa zur Verwahrung am Hub.

### Nicht übernommene Änderungen nachreichen

„Nicht übernommen“ im Hinweisband klappt die Liste auf: eine Zeile je Erfassung, nach Zeit, mit
Art, Absender und Inhalt. Was zu einer Erfassung gehört (der ETB-Eintrag einer Meldung), steht
nicht eigens da, sondern als „+ n Zeilen“ an ihr. Den Inhalt sieht nur, wer das Modul der Zeile
nutzen darf.

- **Als Antrag stellen** gibt es für ETB-Einträge, Meldungen und Personen sowie für Einträge an
  einer Person (Sichtung, Verbleib, Notiz, Transport, Anlass, Maßnahme, Verletzung). Der Antrag
  geht im Namen dessen, der klickt, an die führende Installation; Wortlaut und Zeit bleiben, die
  laufende Nummer im ETB vergibt die führende. Er kommt dort genau einmal an, auch wenn er
  zweimal gestellt wird. Lehnt die führende ihn ab, steht die Erfassung wieder in der Liste.
- **Personen** kommen samt Verlauf: Gestellt wird die Person, ihre Einträge folgen von selbst in
  der Reihenfolge ihrer Zeit, sobald die Person bei der führenden Installation angekommen ist.
  Das Band zählt die gestellte Person nicht mehr; in der offenen Liste steht bis dahin „n Einträge
  folgen“. Danach bekommt die Person eine Notiz, unter welcher Nummer sie vorher erfasst war und
  was dabei aufgehoben oder bestätigt wurde. Lehnt die führende einen Eintrag ab, steht nur dieser
  wieder in der Liste, mit Grund. Einträge an einer Person, die die führende schon kennt, stehen
  einzeln da. Eine Person steht immer für sich, auch an einer neuen Meldung: Ist die Meldung noch
  offen, zuerst sie stellen oder verwerfen; verworfen kommt die Person ohne sie an. Haushalt und
  Aufnahme in eine UHS gehen nicht mit; beide stehen als eigene Zeilen da, die Notiz nennt die
  fehlende Haushaltszuordnung. Beide Installationen brauchen dafür denselben Stand: Eine ältere
  führende übernimmt PAT-Nummer, Kontamination, Kostform und Unverträglichkeiten nicht.
- **Alle stellen** erscheint ab zwei solchen Erfassungen und stellt sie in der Reihenfolge ihrer
  Zeit. Was noch nicht geht, etwa eine Meldung, deren Bezug die führende noch nicht kennt, bleibt
  in der Liste; der Grund steht neben dem Knopf.
- **Verwerfen** legt eine Erfassung nach der Rückfrage „Nicht nachreichen?“ ab. Was sich nicht
  stellen lässt (Lagekarte, Kräfte, eine stornierte Person …), lässt sich nur so erledigen; es
  ist hier gesichert, die führende Installation erfasst es bei Bedarf neu.

Die Zahl im Band zählt nur, was weder gestellt noch verworfen ist. Nachreichen („Als Antrag
stellen“) und Verwerfen brauchen Schreibrecht im Einsatz; Mitarbeit sieht die Liste nur. Ist der
Abgleich beendet oder der Einsatz abgeschlossen, bleibt
die Liste lesbar und Verwerfen möglich; stellen lässt sich dann nichts mehr. Nach dem Löschen
oder Schwärzen des Einsatzes ist die Liste leer.

Nimmt der Hub den Einsatz in Verwahrung oder führt diese Installation ihn wieder selbst, ist er
kein Spiegel mehr. Was dann noch offen ist, steht in einem Band „n Änderungen nicht übernommen“
mit derselben Liste, zum Lesen und Verwerfen. Der ETB-Eintrag der Verwahrung nennt die Zahl.
Einträge an einer Person, die noch folgen sollten, stehen am verwahrten Einsatz einzeln mit dem
Grund „Einsatz verwahrt; nicht übernommen.“

Nach der Nachbereitung löscht ein ELW seine Spiegel (siehe „Aufbewahrung“). Ein Spiegel mit
nicht übernommenen Änderungen bleibt so lange stehen, bis jede gestellt oder verworfen ist; das
Hinweisband nennt dann hinter der Zahl „Nachbereitung vorbei“. Die Einsatzleitung bekommt dazu
einmal die Benachrichtigung „Änderungen nicht übernommen“, die die Liste aufklappt. Ist die letzte
Änderung geklärt, löscht der ELW den Spiegel innerhalb von zehn Minuten. Hat die führende
Installation den Einsatz selbst gelöscht, geht der Spiegel sofort, samt allem Aufgehobenen.

### Hinweise an einer Kopplung

„Update nötig“ heißt, die Programmstände liegen zu weit auseinander; Melden geht weiter, sonst
nichts. Liegt eine Seite noch vor der Umstellung der Schnittstelle (Ende November 2026),
erreichen sich die Installationen gar nicht mehr, auch nicht zum Melden: An der Kopplung steht dann „Die andere Instanz kennt diesen Weg nicht, vermutlich hat sie
einen anderen Softwarestand“, beim Einlösen eines Codes „… kennt den Weg zum Koppeln nicht“. Dann
beide Installationen auf denselben Stand bringen. Kennt die andere Installation noch keine Spiegel, werden keine Einsätze abgeglichen. „Uhr weicht ab“ erscheint ab zwei Minuten Abweichung; ab fünf Minuten lehnen die
Installationen einander ab.

Nach dem Zurückspielen einer Sicherung zeigt die Kopplung meist „… hat schon spätere Führungsakten
quittiert, als diese Instanz vergeben hat (aus einer Sicherung zurückgespielt?)“, an weiteren
Kopplungen „Der Zähler der Führungsakten lag unter einer Quittung …“. Das ist kein Fehler: Die
Installation hat den Rückstand erkannt und schickt die Akten erneut, eingreifen muss niemand. Akten,
die die andere Installation mit der Sicherung verloren hat, kommen mit den nächsten Meldungen
wieder. Die Uhr des Servers muss dafür stimmen; die Grenzen nennt die Betriebsdoku
(`docs/betrieb/backup-restore.md`, „Gekoppelte Instanz zurückspielen“).

Dasselbe gilt für Unterschriftsschlüssel und Stammdaten: Was der Hub nach dem Zurückspielen
registriert, widerruft oder ändert, erreicht den ELW mit den nächsten Meldungen. Erkennt der Hub
dabei einen Rückstand, zeigt die Kopplung „… kennt schon spätere Stände …“ mit der Liste dessen, was
erneut geht („Unterschriftsschlüssel“, „Stammdaten“), und schickt es einmal ganz. Ein
Schlüssel, den der Hub mit der Sicherung verloren hat, gilt am ELW weiter, bis der Hub seine Nummer
neu vergibt oder die Organisation neu gekoppelt wird.
