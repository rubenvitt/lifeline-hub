---
titel: Bereitstellungsraum am Gerät
gruppen: [geraete]
reihenfolge: 740
quellen: [frontend/src/pages/bereitstellungsraum/BrDetailPage.tsx, frontend/src/geraet/material/MaterialWeitergebenSeite.tsx, frontend/src/geraet/material/GeraetMaterialPage.tsx, frontend/src/geraet/material/WeitergebenKnopf.tsx, crates/lifeline-fachmodule/src/material/weitergabe.rs, frontend/src/geraet/abrufHinweis.ts, frontend/src/pages/bereitstellungsraum/KraefteOhneBrSidebar.tsx, frontend/src/pages/bereitstellungsraum/BrVerlauf.tsx, frontend/src/bereitstellungsraum/brZahlen.ts, frontend/src/geraet/GeraeteLayout.tsx, frontend/src/geraet/GeraetMeldungenPage.tsx, frontend/src/geraet/GeraetMeldungen.tsx, frontend/src/geraet/geraetSicht.ts, frontend/src/kraefte/MaterialAmOrt.tsx, src/routes/einsatz_material.rs, crates/lifeline-fachmodule/src/geraet/mod.rs, frontend/src/pages/bereitstellungsraum/EintreffenDialog.tsx, frontend/src/kraefte/AdhocFahrzeugFelder.tsx, crates/lifeline-fachmodule/src/bereitstellungsraum/eintreffen.rs, crates/lifeline-fachmodule/src/bereitstellungsraum/stamm_treffer.rs, frontend/src/pages/bereitstellungsraum/eintreffenKern.ts, frontend/src/offline/schreiben.ts, frontend/src/offline/useOfflineSync.ts, frontend/src/pages/bereitstellungsraum/abrufKern.ts, crates/lifeline-fachmodule/src/bereitstellungsraum/abruf.rs, crates/lifeline-fachmodule/src/nachforderung/erwartet.rs, frontend/src/live/LiveStatusBanner.tsx, frontend/src/offline/OfflineRecoveryDrawer.tsx, frontend/src/api/queryKeys.ts, frontend/src/offline/lagebildStart.ts]
---

## Überblick

Ein Tablet am **Bereitstellungsraum** führt die Kräfte, die dort bereitstehen: Es bucht
eintreffende Einheiten und Fahrzeuge ein, auch solche, die im Einsatz noch niemand kennt, zeigt,
welche Kräfte die Einsatzleitung abgerufen hat, bucht ihr Ausrücken, trägt Kräfte aus, nimmt
einen geplanten Raum in Betrieb, bucht Entnahmen aus dem Material des Raums, gibt Material an
Einheiten im Raum weiter und schickt Meldungen an die Einsatzleitung. Es ist an genau einen Bereitstellungsraum gekoppelt (siehe
[Geräte koppeln](geraete-koppeln.md)) und zeigt nur diesen.

Die Navigation unten führt zu „Raum“, „Material“ und „Melden“. Die Bedienung des Geräts selbst steht in
[Gerät bedienen](geraet-bedienen.md).

## Abläufe

### Raum in Betrieb nehmen

1. „Raum“ öffnen. Ein Raum, den die Einsatzleitung erst geplant hat, trägt „geplant“.

   ![Geplanter Bereitstellungsraum „Sportplatz Süd“ mit Standort, leerer Belegung, dem Knopf „In Betrieb nehmen“ und daneben „Eintreffen buchen“ gesperrt mit „BR nicht in Betrieb“](../bilder/geraet-bereitstellungsraum/geplant.png)

2. Sobald der Raum besetzt ist, „In Betrieb nehmen“ wählen. Der Raum trägt danach „aktiv“.

Im Zustand „geplant“ nimmt der Raum noch keine Kräfte an: die Knöpfe zum Zuweisen fehlen,
„Eintreffen buchen“ steht gesperrt mit „BR nicht in Betrieb“.

### Eintreffen buchen

1. „Raum“ öffnen und oben „Eintreffen buchen“ wählen. Die Suche füllt den Bildschirm.
2. Den Namen oder einen Funkrufnamen der Kraft eingeben. Die Treffer stehen unter „Erwartet“ und
   „Im Einsatz“. Kündigt eine Nachforderung Kräfte für diesen Raum an, stehen sie darüber unter
   „Aus Nachforderungen“, je Rufname mit Art, Nachforderung und „erwartet …“. Ab drei Zeichen
   stehen darunter unter „Aus den Stammdaten“ die passenden Einheiten-Vorlagen der Organisation.
3. Beim Treffer „Eintreffen“ wählen. Die Bestätigung lautet „… gebucht“; die Kraft erscheint am
   Ende von „Bereitgestellte Einheiten“ oder „Bereitgestellte Fahrzeuge“ mit „seit“ und ihrer
   Wartezeit. Oben steht, wer am längsten wartet. Unter „Aus Nachforderungen“ bucht „Eintreffen“
   die gleichnamige Einheit des Einsatzes; gibt es keine, öffnet sich die Erfassung mit Rufname und
   Art vorbelegt und „Aus Nachforderung …“ darüber, und „Eintreffen buchen“ legt sie an. Unter
   „Aus den Stammdaten“ legt „Eintreffen“ die Einheit mit ihren Fahrzeugen aus der Vorlage an und
   bucht sie; sie gilt sofort als übernommen.

   ![Aktiver Bereitstellungsraum mit leerem „Abgerufen“ und drei bereitgestellten Einheiten, je mit „seit … · 0 min“ und Aktionsmenü, die unangemeldete „Florian Nachbarort 1/46-1“ mit „nicht übernommen“, und „Kräfte ohne BR“ mit zugeklapptem „Im Einsatz“](../bilder/geraet-bereitstellungsraum/raum.png)

### Eine unangemeldete Kraft buchen

1. Wie oben „Eintreffen buchen“ wählen und den Funkrufnamen eingeben.
2. Findet die Suche die Kraft nicht, „Nicht in der Liste“ wählen. „Funkrufname“ ist mit der Suche
   vorbelegt.
3. Was die Kraft meldet eintragen: „Trägerorganisation“, „Fahrzeugtyp“ und „Stärke“, unter
   „Bemerkung“ einen freien Text, unter „Weiteres Fahrzeug“ die übrigen Fahrzeuge.

   ![Vollflächiger Dialog „Eintreffen buchen“ mit Funkrufname, Trägerorganisation „FF Nachbarort“, Fahrzeugtyp „HLF 20“, Stärke 0/1/8 und dem Knopf „Unangemeldet buchen“](../bilder/geraet-bereitstellungsraum/unangemeldet.png)

4. „Unangemeldet buchen“ wählen. Die Bestätigung lautet „… unangemeldet gebucht, Einsatzleitung
   informiert“. Die Kraft steht als neue Einheit im Raum und trägt „nicht übernommen“, bis die
   Einsatzleitung sie übernimmt oder abweist.
5. Steht „Schon im Einsatz: …“, kennt der Einsatz den Funkrufnamen schon. „Diese buchen“ bucht die
   vorhandene Kraft; „Trotzdem neu anlegen“ nur, wenn es wirklich eine andere Kraft ist. Steht die
   vorhandene Kraft schon in einem Raum, fehlt „Diese buchen“. Kommt die Erfassung aus „Aus
   Nachforderungen“, verknüpft auch „Diese buchen“ die Einheit mit der Nachforderung; ein Fahrzeug
   ohne Einheit wird dabei zur Einheit mit seinem Funkrufnamen.

### Ohne Netz buchen

1. Wie oben „Eintreffen buchen“ wählen und die Kraft buchen, aus der Suche oder mit „Nicht in der
   Liste“.
2. Die Bestätigung lautet „Offline vorgemerkt: Eintreffen …“. Die Kraft, Einheit wie
   Fahrzeug, steht unter „Vorgemerkt“, einem eigenen Abschnitt unter „Bereitgestellte Einheiten“
   und „Bereitgestellte Fahrzeuge“, mit „vorgemerkt“ und der Uhrzeit der Erfassung.
3. Nichts weiter tun: Sobald wieder Netz da ist, geht die Buchung hinaus. Die Kraft steht dann in
   der Belegung, „Vorgemerkt“ verschwindet.
4. Meldet die Betriebszeile „abgelehnt – prüfen“, hat der Server die Buchung abgelehnt, etwa weil
   der Raum inzwischen aufgelöst ist. „abgelehnt – prüfen“ öffnet „Offline-Aktionen
   wiederherstellen“ mit der Buchung und dem Grund; weiter wie im Kapitel
   [Arbeiten ohne Netz](ohne-netz.md).

### Kräfte aus der Liste zuweisen

1. „Raum“ öffnen. Rechts stehen unter „Kräfte ohne BR“ die Einheiten und die Fahrzeuge ohne
   Einheit, die keinem Bereitstellungsraum zugeordnet sind: oben „Erwartet“, darunter zugeklappt
   „Im Einsatz“ für Kräfte, die schon in einem Abschnitt stehen.
2. Bei Bedarf unter „Kräfte suchen“ den Namen eingeben.
3. Bei der Kraft „zuweisen“ wählen. Anders als „Eintreffen“ trägt das kein Eintreffen in die
   Zeitachse der Kraft ein.

### Abgerufene Kräfte ausrücken lassen

1. „Raum“ öffnen. Ruft die Einsatzleitung eine Kraft ab, steht sie ohne Neuladen oben unter
   „Abgerufen“: mit „abgerufen“, der Uhrzeit des Abrufs, dem Ziel und der Auftragsnummer, etwa
   „abgerufen 1454 → Sanitätsdienst · Auftrag Nr. 6“. Ein neuer Abruf meldet sich: das Gerät
   vibriert kurz, wo es das kann, ein kurzer Ton erklingt, und die Zeile ist farbig hinterlegt, bis
   jemand sie antippt. Was beim Öffnen schon abgerufen ist, meldet sich nicht, ein Abruf an
   diesem Gerät selbst auch nicht.

   ![„Abgerufen“ mit der neu abgerufenen Betreuungsgruppe, farbig hinterlegt, „abgerufen … → Sanitätsdienst · Auftrag Nr. …“ und dem Knopf „Ausrücken buchen“](../bilder/geraet-bereitstellungsraum/abgerufen.png)

2. Der Kraft das Ziel nennen und sie ausrücken lassen.
3. „Ausrücken buchen“ wählen. Die Bestätigung lautet „… ausgerückt“; die Kraft und die mit ihr
   abgerufenen Untereinheiten stehen in keinem Raum mehr.

### Kräfte austragen

1. „Raum“ öffnen.
2. Bei einer Kraft, die ohne Abruf geht oder irrtümlich gebucht ist, das Aktionsmenü öffnen und
   „Austragen“ wählen. Sie steht danach wieder unter „Kräfte ohne BR“. „Rückgängig“ im Hinweis
   holt sie mit ihrer bisherigen Wartezeit zurück, solange sie nicht weiter gebucht ist und
   höchstens zehn Minuten vergangen sind.

### Verlauf lesen

1. „Raum“ öffnen und ganz unten „Verlauf“ aufklappen.
2. Die Liste nennt, neueste zuerst, wann welche Kraft eingetreten, abgerufen, ausgetreten oder aus
   einem anderen Raum gewechselt ist und wann ein Abruf zurückgenommen wurde. Ein Wechsel nennt den
   anderen Raum mit seiner Bezeichnung, ein Abruf und das Ausrücken danach das Ziel.

### Material des Raums ansehen

1. „Raum“ öffnen. Unter der Belegung steht „Material“ mit der Zahl der Posten und, falls vorhanden,
   dem Ausfall.
2. Je Posten stehen Bezeichnung, Menge (etwa „6 von 10 übrig“), Status und „Weitergeben“. Liegt
   nichts im Raum, steht dort „Kein Material“; ist das Modul Material gesperrt, „Modul Material
   gesperrt“.

   ![Sektion „Material 2 Posten · 1 Ausfall“ am Tablet: Feldbetten mit „15 von 20 übrig“ und ein defekter Flutlichtstrahler, je mit dem Knopf „Weitergeben“](../bilder/geraet-bereitstellungsraum/material.png)

Die Sektion fehlt, wenn das Modul Material im Einsatz nicht freigegeben ist.

### Material entnehmen und zurücklegen

1. Unten „Material“ wählen. Die Liste zeigt das Material des Raums, getrennt nach „Verbrauchsgut“
   und „Gerät“, je Verbrauchsgut mit Rest („140 von 200“) und Balken; was fast aufgebraucht ist,
   trägt „knapp“.

   ![Reiter „Material“ am Tablet des Bereitstellungsraums mit Sandsäcken „140 von 200“, Feldbetten und einem defekten Flutlichtstrahler, unten die Navigation „Raum“, „Material“, „Melden“](../bilder/geraet-bereitstellungsraum/material-reiter.png)

2. An der Zeile „Entnehmen“ wählen, je Stück einmal „+1“ tippen und „Buchen“ wählen. Zählen,
   Zurücklegen und das Buchen von selbst gehen wie am UHS-Gerät (Kapitel
   [UHS-Tablet und UHS-Laptop](geraet-uhs.md)).
3. Bei einem Gerät die Statusfläche antippen und den neuen Zustand wählen, etwa „defekt“; danach
   steht der Wechsel mit „Rückgängig“ da.
4. Im Kopf der Seite eines Postens stehen „Weitergeben“ (an eine Einheit im Raum) und „Nachschub
   melden“ bzw. bei einem Gerät „Ausfall melden“.

### Material an eine Einheit im Raum weitergeben

1. „Raum“ öffnen und unter „Material“ an der Zeile des Postens „Weitergeben“ wählen. Im Reiter
   „Material“ steht „Weitergeben“ im Kopf der Seite eines Postens.
2. Unter „Menge“ die Menge setzen: mit „−10“, „−1“, „+1“, „+10“, im Feld oder mit einem der
   Schnellwerte daneben; „alle …“ nimmt alles, was im Raum liegt. Ein Gerät geht als „1 Stück“,
   ohne Mengenwahl.
3. Unter „An“ die Einheit wählen. Angeboten werden die Einheiten im Raum, erst die eingetroffenen,
   dann die abgerufenen, je mit der Uhrzeit. „Danach“ zeigt, was im Raum bleibt und was bei der
   Einheit liegt.

   ![Seite „Feldbetten weitergeben“ am Tablet mit der Menge 5 und den Schnellwerten bis „alle 15“, unter „An“ die gewählte, eingetroffene Einheit und „Danach“ mit 10 im Raum und 5 bei der Einheit](../bilder/geraet-bereitstellungsraum/material-weitergeben.png)

4. „Weitergeben“ wählen. Die Bestätigung nennt Menge, Posten und Einheit, etwa „5 Feldbetten →
   …“; danach steht wieder die Seite, von der aus weitergegeben wurde („Raum“ oder „Material“).

### Meldung an die Einsatzleitung

1. Unten „Melden“ wählen.
2. Den „Inhalt“ eingeben, unter „Art“ „Meldung“ oder „Lagemeldung“ und die „Priorität“ (normal,
   dringend, sofort) wählen. Eine Lagemeldung steht bei der Führung gleich in den Lagemeldungen.

   ![Seite „Melden“ mit einer dringenden Meldung zur Zufahrt und der leeren Liste „Eigene Meldungen“](../bilder/geraet-bereitstellungsraum/melden.png)

3. „Erfassen“ wählen. Die Bestätigung lautet „Meldung #… gesendet“; die Meldung steht danach
   unter „Eigene Meldungen“.

## Hintergrund

### Was das Tablet nicht tut

Das Tablet führt nur seinen eigenen Raum. Es legt keinen Raum an, wechselt nicht in einen anderen,
ändert weder Stammdaten noch Bezeichnung, Standort und Notiz des Raums, löst den Raum nicht auf und
storniert ihn nicht; das bleibt der Einsatzleitung. Auch an den Einheiten und Fahrzeugen selbst ändert es nichts,
mit einer Ausnahme: „Unangemeldet buchen“ und „Eintreffen buchen“ aus einer Nachforderung legen eine
neue Einheit mit ihren Fahrzeugen an, und „Diese buchen“ aus einer Nachforderung macht ein Fahrzeug
ohne Einheit zur Einheit. Ob sie bleibt, entscheidet die Einsatzleitung; Übernehmen und
Abweisen gibt es am Tablet nicht (Kapitel [Einheiten](einheiten.md)). Aus den Stammdaten sieht das
Tablet nur die Einheiten-Vorlagen, die zur Suche passen, mit Namen, Typ und Funkrufnamen; die
Stammdaten selbst öffnet es nicht. Eine Einheit aus einer Vorlage bringt nur ihre Fahrzeuge mit,
keine Besatzung und kein Material.

Nachforderungen selbst stehen am Tablet nicht. Es sieht nur, wer für den eigenen Raum erwartet wird
(Art, Anzahl, Stufe, Rufnamen, erwartetes Eintreffen), und verknüpft beim Buchen die Einheit mit der
Nachforderung. „Eintreffen melden“, Ablehnen, Zurückziehen und „Als Einheit übernehmen“ bleiben der
Einsatzleitung (Kapitel [Nachforderungen](nachforderung.md)).

Das Tablet sieht nur das Material des eigenen Raums. Es bucht Entnahmen und Rücklagen, setzt den
Status eines Geräts und gibt Material nur an eine Einheit weiter, die im Raum steht, auch an eine
abgerufene, die noch nicht ausgerückt ist. Zuordnen, Lösen, Erfassen und alles andere bleibt der
Führungsstelle (Kapitel [Material](material.md)); fehlt am Raum etwas, geht das als Meldung an die
Einsatzleitung.

### Was Weitergeben schreibt

Geht die ganze Menge, wechselt nur der Ort des Postens vom Raum zur Einheit. Geht ein Teil, wird
der Posten aufgeteilt: Der Rest bleibt im Raum, der weitergegebene Teil steht als eigene Zeile bei
der Einheit. Ein Gerät wandert immer ganz. Weitergeben lässt sich nur, was noch nicht ausgegeben
ist; ist nichts mehr übrig, fehlt der Knopf. Das Einsatztagebuch hält es fest wie jeden Ortswechsel
oder jedes Aufteilen, etwa „Material «Feldbetten» aufgeteilt: 20 → 15 + 5, davon 5:
Bereitstellungsraum «…» → Einheit «…»“ (Kapitel [Material](material.md)).

Weitergeben braucht Netz. Ohne Verbindung steht auf der Seite „Ohne Verbindung nicht änderbar“,
und Menge, Einheit und „Weitergeben“ sind gesperrt. Steht die Einheit inzwischen nicht mehr im
Raum oder ist weniger übrig, lehnt der Server ab, und der Grund steht auf der Seite.

Abrufen und Verlegen sind Entscheidungen der Einsatzleitung: am Tablet gibt es weder „Abrufen“
noch „Abruf zurücknehmen“ noch „In anderen BR verlegen …“. Das Tablet zeigt den Abruf und bucht das Ausrücken. Bis dahin zählt die abgerufene
Kraft weiter in den Zahlen des Raums.

### Was ein Eintreffen schreibt

„Eintreffen“ bucht den Eintritt in den Raum und bei einer Einheit das Eintreffen in ihrer
Zeitachse, mit genau einem Eintrag im Einsatztagebuch. Eine unangemeldete Kraft schickt dazu eine
Meldung an die Einsatzleitung; die Bemerkung steht nicht darin. Einzelheiten stehen im Kapitel
[Bereitstellungsräume](bereitstellungsraeume.md).

### Ohne Netz

Eine Buchung ohne Netz zählt mit dem Zeitpunkt der Erfassung und kommt genau einmal an, auch
wenn die Verbindung mitten im Senden abreißt. Das gilt auch für Entnehmen und Zurücklegen im
Reiter „Material“; den Status eines Geräts und das Weitergeben gibt es ohne Verbindung nicht. „Vorgemerkt“ steht nur auf diesem Tablet; die
Einsatzleitung sieht die Kraft und die Meldung zu einer unangemeldeten Kraft erst nach dem
Senden.

Eine vorgemerkte Kraft steht in der Suche mit „vorgemerkt …“ und lässt sich nicht noch einmal
buchen. „Schon vorgemerkt: …“ nennt eine vorgemerkte unangemeldete Kraft mit demselben
Funkrufnamen; dann gibt es nur „Trotzdem neu anlegen“. Ob ein Funkrufname schon im Einsatz steht,
prüft das Tablet mit den Kräften, die es zuletzt mit Netz geladen hat; was es nicht kennt, prüft
der Server beim Senden. Lehnt er ab, meldet die Betriebszeile „abgelehnt – prüfen“, und die Buchung steht
mit dem Grund unter „Offline-Aktionen wiederherstellen“.

Das Tablet hält die Seite seines Raums für die Arbeit ohne Netz vor: Startet es ohne Netz neu,
öffnet es sie mit dem letzten Stand des Raums. Die Einheiten und Fahrzeuge des ganzen Einsatzes
hält es nicht: nach einem solchen Neustart fehlen die freien Kräfte zur Auswahl und die Namen der
Kräfte im Raum, bis das Netz zurück ist. Buchungen, die vor dem Neustart vorgemerkt wurden,
bleiben vorgemerkt. Der Stand gilt höchstens 24 Stunden nach der letzten
Verbindung und höchstens bis zum Ende der Kopplung (siehe [Arbeiten ohne Netz](ohne-netz.md)).
Vorgemerkte Buchungen bleiben auf dem Tablet, bis sie gesendet sind.

### Verlauf und Wartezeiten

Das Tablet liest den Verlauf seines eigenen Raums wie die Einsatzleitung; Wartezeit, Folge und
Verlauf beschreibt das Kapitel [Bereitstellungsräume](bereitstellungsraeume.md). Von einem anderen
Raum sieht es nur die Bezeichnung in einem Wechsel, nicht dessen Belegung oder Verlauf.

### Absender der Meldungen

Meldungen tragen den Raum und die Gerätebezeichnung als Absender, etwa „Sportplatz Süd · Tablet
Einweiser“.
