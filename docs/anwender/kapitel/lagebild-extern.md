---
titel: Lagebild für Externe
gruppen: [fuehrung]
reihenfolge: 790
quellen: [frontend/src/pages/einstellungen/EinsatzLagebildExtern.tsx, frontend/src/extern/LagebildExternPage.tsx, frontend/src/geraet/LagemonitorKarte.tsx, frontend/src/geraet/lagemonitorFlaechen.ts, frontend/src/geraet/monitorZeichen.ts, frontend/src/extern/lagebildKarte.ts, src/routes/lagebild_extern.rs, crates/lifeline-fachmodule/src/lagebild_extern/mod.rs, crates/lifeline-fachmodule/src/lagebild_extern/drossel.rs, crates/lifeline-fachmodule/src/lagemonitor.rs, crates/lifeline-fachmodule/src/einsatz/repo.rs, crates/lifeline-fachmodule/src/instanz/spiegel/uebernehmen.rs, src/routes/leitung_freigabe.rs, crates/lifeline-fachmodule/src/lagebericht/aussen.rs]
---

## Überblick

Das **Lagebild für Externe** zeigt Stellen ohne Konto, etwa dem Krisenstab des Kreises, der
Leitstelle oder der Pressestelle, das Lagebild eines Einsatzes im Browser. Die Einsatzverwaltung gibt
dafür je Empfänger einen **Link** aus. Der Link öffnet eine Seite nur zum Lesen, die sich alle
30 Sekunden selbst aktualisiert.

Jeder Link hat eine **Stufe**: „Lagebild“ zeigt Zahlen, Unfallhilfsstellen, Karte und
Lagebericht, „Öffentlich“ nur die Gesamtzahlen, den Einsatzort und die Absperrungen. „Lagebericht“
ist hier die Zusammenfassung des jüngsten freigegebenen Lagevortrags; Lagemeldungen aus dem Modul
gehen nicht hinaus (Begriffe im Kapitel [Lageberichte](lageberichte.md)). Für einen
eigenen Monitor, der als Anbindung liest, siehe [Externe Lagemonitore](externe-lagemonitore.md).

Der Link führt auf die Instanz, an der er ausgegeben ist. Für Stellen außerhalb des ELW gibt die
Einsatzverwaltung ihn deshalb am Hub aus (siehe „ELW und Hub“ unten).

## Abläufe

### Link ausgeben

Für die Einsatzverwaltung:

1. Im Einsatz „Einstellungen“ und dort „Geräte“ öffnen.
2. Im Paneel „Lagebild für Externe“ „Link ausgeben“ wählen.
3. Den „Empfänger“ eintragen, etwa „Krisenstab Kreis“, die „Stufe“ und unter „Gültig“ die Dauer
   wählen. Vorgabe ist „Lagebild“ für „24 Stunden“.

   ![Dialog „Link ausgeben“ mit dem Empfänger „Krisenstab Kreis“, der Stufe „Lagebild“ und „24 Stunden“ unter „Gültig“](../bilder/lagebild-extern/link-ausgeben.png)

4. „Ausgeben“ wählen. Der Dialog zeigt den Link als QR-Code und als Text mit Kopierknopf.
5. Den Link an den Empfänger weitergeben und „Fertig“ wählen. Der Link ist danach nicht mehr
   abrufbar.

### Lagebild öffnen

Für den Empfänger:

1. Den Link im Browser öffnen oder den QR-Code scannen.
2. Die Seite zeigt Einsatz, Stand und Gültigkeit und aktualisiert sich selbst. Neuladen und
   Lesezeichen behalten den Link.

   ![Lagebild für den Krisenstab Kreis mit Übungsband, Einsatz, Stand und Gültigkeit, darunter die Zahlen zu Betroffenen, Einsatzkräften, Sichtung und Unfallhilfsstelle](../bilder/lagebild-extern/lagebild.png)

Steht dort „Dieser Link gilt nicht mehr.“, ist der Link abgelaufen oder widerrufen oder der
Einsatz ist abgeschlossen.

### Link widerrufen

Für die Einsatzverwaltung:

1. Unter „Einstellungen“, „Geräte“ im Paneel „Lagebild für Externe“ an der Zeile des Empfängers
   „Widerrufen …“ wählen.
2. Die Rückfrage mit „Widerrufen“ bestätigen.

## Hintergrund

### Wer was darf

Links ausgeben und widerrufen darf nur die Einsatzverwaltung dieses Einsatzes, solange er aktiv ist,
auch an einem Spiegel. Eine andere Führungskraft sieht die Liste nicht. Der Empfänger braucht
kein Konto und sieht nur dieses eine Lagebild; der Link öffnet nichts anderes in der App.

### Inhalt je Stufe

![Skizze: Tabelle der zwei Stufen. Beide zeigen Bezeichnung, Stichwort, Einsatzart und Beginn, bei einer Übung Band und Marke „ÜBUNG“, die Zahl der Betroffenen und der Einsatzkräfte und den Einsatzort. Nur „Lagebild“ zeigt Vermisste, Einheiten, Betroffene nach Sichtung, Unfallhilfsstellen mit Belegung, Kontakte, In Versorgung und Transporte beim Sanitätsdienst, die Zusammenfassung des zuletzt freigegebenen Lagevortrags, alle Gefahrenzonen, die Flächen der Einsatzabschnitte, die verorteten Unfallhilfsstellen und die taktischen Zeichen ohne Namen. „Öffentlich“ zeigt von den Gefahrenzonen nur Absperrungen und Sperrgebiete. Namen der Betroffenen und Kräfte, Meldungstexte, Einsatztagebuch und offene Sofortmeldungen zeigt keine Stufe.](../bilder/lagebild-extern/skizze-stufen.png)

Die Stufe „Lagebild“ zeigt Bezeichnung, Stichwort, Einsatzart und Beginn des Einsatzes, die Zahl
der Betroffenen und der Einsatzkräfte, die Vermissten, die Einheiten, die Betroffenen nach
Sichtung und die Unfallhilfsstellen mit belegten Plätzen und Plätzen, etwa „3/5“; wer dort ohne Platz
oder im Wartebereich ist, steht als „wartend“ daneben. Ist am Einsatz die Reihe „Sanitätsdienst“
gewählt, kommen „Kontakte“, „In Versorgung“ und „Transporte“ dazu. Die Karte zeigt den Einsatzort, die
Gefahrenzonen, die Flächen der Einsatzabschnitte, die verorteten Unfallhilfsstellen und die
taktischen Zeichen der Lagekarte ohne ihren Namen; Zeichen, die nur in einer eigenen
Kartenansicht stehen, fehlen. Unter der Karte steht „Karte ohne Einheiten, Skizzen,
Evakuierungsbezirke und Fremdebenen“: Einheiten und Skizzen gehören nicht zur Übersicht,
Fremdebenen sind Daten Dritter mit ungeklärtem Weitergaberecht. Anders als ein [externer Lagemonitor](externe-lagemonitore.md) erhält das
Lagebild keine Zahl offener Sofortmeldungen. Ist der Einsatz eine Übung,
steht oben ein violettes Band „ÜBUNG“ und vor der Bezeichnung die Marke „ÜBUNG“, in jeder Stufe. Unter „Lagebericht“ steht die
„Zusammenfassung“ des zuletzt freigegebenen Lagevortrags zur Information (siehe
[Lageberichte](lageberichte.md)); ein Entwurf, ein Lagevortrag zur Entscheidung und ein freier
Bericht gehen nicht hinaus, ebenso keine Lagemeldung aus dem Modul Lagemeldungen. Die Zusammenfassung geht so hinaus, wie sie freigegeben ist: Namen
gehören vor der Freigabe nicht hinein. Wer den Lagevortrag schreibt, sieht am Abschnitt und in der
Rückfrage zur Freigabe, an wie viele Links und externe Monitore sie geht, und die Rückfrage
nennt Namen aus dem Einsatz, die darin stehen. Die Stufe „Öffentlich“ zeigt nur Bezeichnung, Stichwort,
Einsatzart und Beginn des Einsatzes, die Zahl der Betroffenen und der Einsatzkräfte und auf der
Karte den Einsatzort, die Absperrungen und die Sperrgebiete.
Namen der Betroffenen und Kräfte, Meldungstexte und das Einsatztagebuch zeigt keine Stufe.

### Gültigkeit

![Skizze: Links für 2, 12 oder 24 Stunden oder bis Einsatzende gelten ab der Ausgabe; der Abschluss des Einsatzes beendet jeden, auch einen mit längerer Dauer. Das Wiederöffnen widerruft die Links, mit Eintrag im Einsatztagebuch; wer das Lagebild weiter braucht, bekommt einen neuen Link. An einem Spiegel widerruft schon der Abschluss den Link, ohne Eintrag; die Zeile zeigt „widerrufen von —“.](../bilder/lagebild-extern/skizze-gueltigkeit.png)

Ein Link gilt 2, 12 oder 24 Stunden oder bis zum Einsatzende. Mit dem Abschluss des Einsatzes
endet jeder Link, auch einer mit längerer Dauer. Wird der Einsatz wieder geöffnet, bleiben die
Links beendet: das Wiederöffnen widerruft sie, und das Einsatztagebuch nennt jeden Widerruf. Wer
das Lagebild weiter braucht, bekommt einen neuen Link. An einem Spiegel widerruft schon der
Abschluss den Link, ohne Eintrag und ohne Namen: die Zeile zeigt dann „widerrufen von —“.

### ELW und Hub

![Skizze: Ein Link vom ELW trägt die Adresse des ELW und öffnet nur für Empfänger, die das ELW erreichen, etwa im Netz vor Ort. Der Einsatz wird zum Hub gespiegelt, ein Link nicht. Für Stellen von außen wie den Krisenstab des Kreises gibt die Einsatzverwaltung den Link am Hub aus; dort zeigt er den Stand des letzten Abgleichs.](../bilder/lagebild-extern/skizze-elw-hub.png)

Ein Link gilt nur an der Instanz, die ihn ausgegeben hat; er wird nicht gespiegelt. Er trägt die
Adresse, unter der die Einsatzverwaltung diese Instanz beim Ausgeben erreicht. Einen am ELW
ausgegebenen Link öffnet deshalb nur, wer das ELW erreicht, etwa im Netz vor Ort. Für Stellen von
außen, etwa den Krisenstab des Kreises, gibt die Einsatzverwaltung den Link am Hub aus. Führt das ELW
den Einsatz, liegt er am Hub als Spiegel (siehe [Instanzkopplung](instanzkopplung.md)); die
Einsatzverwaltung gibt den Link dort genauso aus.

Ist der Einsatz ein Spiegel, zeigt die Seite den Stand des letzten Abgleichs. Was die führende
Stelle nicht überträgt, steht dort als „nicht übertragen“, etwa „Karte: nicht übertragen“.

### Schlüssel und Protokoll

Der Link enthält einen Schlüssel. Der Server speichert ihn nicht, nur einen Prüfwert. Ist der
Link verloren, ihn widerrufen und einen neuen ausgeben. Die Zeile eines Links nennt, wie oft er
geöffnet wurde und wann zuletzt; darunter stehen die jüngsten Öffnungen mit Beginn, Ende und Zahl
der Abrufe. Eine Öffnung ist ein Aufruf der Seite bis zum Schließen. IP-Adressen werden nicht
festgehalten. Gezählt werden höchstens 500 Öffnungen je Link: steht die Zahl bei 500, ist der Link
weitergegeben und gehört widerrufen. Danach kommen neue Öffnungen nicht mehr in die Liste, nur
„zuletzt“ läuft weiter. Ein Link trägt höchstens 120
Abrufe je Minute, genug für rund 60 gleichzeitig offene Seiten; darüber bekommt eine Seite
vorübergehend keinen neuen Stand und fragt beim nächsten Mal wieder nach.

### Was das Einsatztagebuch festhält

Ausgabe und Widerruf stehen als Eintrag im Einsatztagebuch mit dem Empfänger und dem Namen der
Person. An einem Spiegel geht der Eintrag als Antrag an die führende Stelle. Ist der Abgleich
des Spiegels beendet, gilt ein Widerruf trotzdem, nur ohne Eintrag.
