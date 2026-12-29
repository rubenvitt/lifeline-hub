---
titel: Nachforderungen
gruppen: [fuehrung]
reihenfolge: 270
quellen: [crates/lifeline-fachmodule/src/einsatz/fuehrungsstelle.rs, frontend/src/etb/EtbBacklinkBadges.tsx, frontend/src/pages/NachforderungenPage.tsx, frontend/src/nachforderungen/NachforderungBoard.tsx, frontend/src/nachforderungen/NachforderungVerlauf.tsx, frontend/src/nachforderungen/nachforderungVerlaufKern.ts, frontend/src/components/instrument/diagramm/Wasserfall.tsx, frontend/src/nachforderungen/nachforderungStufen.ts, frontend/src/pages/fuehrung/OffeneVorgaengePaneel.tsx, crates/lifeline-fachmodule/src/einsatz/zaehler.rs, frontend/src/nachforderungen/NachforderungFormular.tsx, frontend/src/nachforderungen/WohinFeld.tsx, frontend/src/nachforderungen/NachforderungKarte.tsx, frontend/src/nachforderungen/ZusageFormular.tsx, frontend/src/nachforderungen/BearbeitenFormular.tsx, frontend/src/nachforderungen/zusage.ts, migrations/0237_nachforderung_zusage.sql, frontend/src/nachforderungen/MaterialUebernahmeModal.tsx, frontend/src/nachforderungen/materialUebernahme.ts, src/routes/einsatz_material.rs, crates/lifeline-fachmodule/src/material/mod.rs, migrations/0198_material_nachforderung.sql, frontend/src/kommunikation/phase.ts, frontend/src/kommunikation/rueckgaengig.tsx, frontend/src/pages/VerpflegungPage.tsx, frontend/src/pages/uhs/MaterialTab.tsx, frontend/src/routing/deeplinks.ts, frontend/src/betreuung/StelleBedarf.tsx, migrations/0231_nachforderung_betreuungsstelle.sql, src/routes/nachforderung.rs, crates/lifeline-einsatz/src/nachforderung/repo.rs, crates/lifeline-fachmodule/src/nachforderung/mod.rs, frontend/src/stammdaten/externeStellenVorschlaege.ts, crates/lifeline-einsatz/src/nachforderung/benachrichtigung.rs, crates/lifeline-einsatz/src/benachrichtigung/text.rs, frontend/src/nachforderungen/EinheitUebernahmeModal.tsx, frontend/src/nachforderungen/einheitUebernahme.ts, frontend/src/nachforderungen/EintreffenModal.tsx, frontend/src/nachforderungen/eintreffen.ts, frontend/src/nachforderungen/verbleib.ts, frontend/src/nachforderungen/VerbleibFeld.tsx, frontend/src/nachforderungen/MaterialFelder.tsx, frontend/src/nachforderungen/artVorschlaege.ts, crates/lifeline-einsatz/src/nachforderung/arten.rs, crates/lifeline-fachmodule/src/einheit/aus_nachforderung.rs, migrations/0239_einheit_nachforderung.sql, frontend/src/kraefte/zulauf.ts, frontend/src/pages/einheit/EinheitUebernahmeStorno.tsx, migrations/0246_einheit_nachforderung_herkunft.sql, migrations/0250_einheit_nachforderung_am_raum.sql, crates/lifeline-fachmodule/src/nachforderung/erwartet.rs, crates/lifeline-fachmodule/src/bereitstellungsraum/eintreffen.rs, frontend/src/nachforderungen/PostenZuordnenModal.tsx, frontend/src/pages/MaterialPage.tsx, crates/lifeline-fachmodule/src/material/disposition_repo.rs, frontend/src/nachforderungen/nurVorwaerts.ts, frontend/src/ausgang/SendenDialog.tsx, frontend/src/ausgang/Versandliste.tsx, crates/lifeline-fachmodule/src/ausgang/nachricht.rs, frontend/src/components/SeitenAnfang.tsx]
---

## Überblick

Reichen die eigenen Kräfte und Mittel nicht, fordert die Führung nach: Rettungswagen, eine
Einsatzeinheit, Sandsäcke. Das Modul „Nachforderungen“ unter „Kräfte & Mittel“ hält jede
Anforderung fest und verfolgt sie über die Stufen **Angefordert**, **Zugesagt**, **Unterwegs** und
**Eingetroffen**. Eine Anforderung kann auch abgelehnt oder von der eigenen Führung zurückgezogen
werden. Die Seite zeigt die Nachforderungen
als Board: je Stufe eine Spalte, oben die Zahl der offenen und davon unterwegs, etwa „5 offen · 2
unterwegs“. In der Sprungpalette findet „Anforderung“ das Modul ebenso.

Lesen dürfen alle mit Zugang zum Einsatz. Nachfordern und den Stand fortschreiben dürfen
Einsatzverwaltung und Führungspersonal, solange der Einsatz läuft (siehe
[Rechte im Einsatz](rechte-im-einsatz.md)).

## Abläufe

### Eine Nachforderung absetzen

Für Einsatzverwaltung und Führungspersonal:

1. Im Einsatz „Nachforderungen“ öffnen und „Nachforderung anlegen“ wählen. Gibt es noch keine,
   steht „Keine Nachforderungen“ mit „Erste Nachforderung anlegen“, das dasselbe öffnet.
2. Unter „Was“ angeben, was gebraucht wird. Die Knöpfe der Schnellwahl darüber setzen die
   häufigsten Arten dieses Einsatzes mit einem Klick, danach die in der Organisation üblichen
   Arten, aufgefüllt mit RTW, KTW, NEF, LF 10, HLF 20 und DLK 23-12. Beim
   Tippen schlägt die App frühere Arten dieses Einsatzes, die in der Organisation üblichen Arten,
   die Einheitstypen der Organisation und gängige Kräfte und Mittel vor. Üblich ist, was in
   vielen Einsätzen angefordert wurde; es zählen nur Einsätze, deren Nachforderungen man selbst
   lesen darf.
3. Unter „Anzahl“ angeben, wie viel (vorbelegt 1). Nach einem Klick in der Schnellwahl steht der
   Cursor dort, die Ziffer ersetzt die 1.
4. Unter „Wohin“ den Meldeort angeben: einen Bereitstellungsraum, einen Einsatzabschnitt oder einen
   freien Ort. Gibt es genau einen aktiven Bereitstellungsraum, steht er schon da. Gibt es den
   getippten Namen noch nicht, steht am Ende der Auswahl „„BR Ost“ als Bereitstellungsraum
   anlegen“: das legt einen geplanten Raum mit diesem Namen an, und die Nachforderung geht an
   ihn. Standort und alles Weitere ergänzt die Seite des Raums. Wer den Eintrag nicht wählt,
   setzt den Namen als freien Ort ab.

   ![Formular „Neue Nachforderung“ mit der Schnellwahl, Was „Tauchpumpe“, Anzahl 3, Wohin „Keller Hauptstraße 12“ und eingeklappt „Weitere Angaben“](../bilder/nachforderung/nachforderung-absetzen.png)

5. Enter drücken oder „Erfassen“ wählen.

Alles Weitere steht eingeklappt unter „Weitere Angaben“, mit Vorgaben; der Kopf nennt, was davon
abweicht:

- „Details / Zweck“: den Bedarf genauer beschreiben, etwa „Transport aus UHS Turnhalle“.
- „Adressat“: „Leitstelle“ (vorbelegt), „Nachbar-Einsatzabschnitt“, „Übergeordnete Führung“ oder
  „Andere BOS“. Unter „Adressat-Bezeichnung“ die Stelle genauer nennen; beim Tippen schlägt die App
  die externen Stellen aus den Stammdaten vor.
- „Priorität“: „Normal“ (vorbelegt), „Dringend“ oder „Sofort“.
- „Benötigt bis“: bis wann es da sein muss. Leer heißt sofort.
- „Begründung / Lagebezug“: den Grund.

Ist ein eingeklappter Wert ungültig, etwa eine zu lange Begründung, klappt der Teil beim Absetzen
auf.

„Speichern und nächste“ (Strg+Enter, am Mac ⌘+Enter) setzt ab und leert das Formular. Mit dem
Häkchen „Werte behalten“ bleiben Wohin, Adressat, Adressat-Bezeichnung und Priorität stehen.

Die Karte zeigt das Ziel als „→ BR Nord“ und die Bedarfszeit als „Benötigt bis: …“; ein Klick auf
das Ziel öffnet den Raum bzw. Abschnitt. Ohne Zugang zum
Modul „Bereitstellungsräume“ bzw. „Einsatzabschnitte“ steht nur „→ Bereitstellungsraum“ bzw.
„→ Einsatzabschnitt“; ohne dieses Recht lässt sich ein Raum oder Abschnitt auch nicht als Ziel
wählen, ein freier Ort schon. Ein aufgelöster Bereitstellungsraum ist kein Ziel mehr.

### Den Stand fortschreiben

Für Einsatzverwaltung und Führungspersonal:

1. Im Board die Karte der Nachforderung in der Spalte ihrer Stufe suchen. Sie zeigt Priorität,
   Menge, Art, Adressat, wie lange die Anforderung schon steht, und die bisherigen Zeitpunkte.

   ![Board mit „1 überfällig“ über den Spalten Angefordert, Zugesagt, Unterwegs und Eingetroffen, je mit Zahl im Kopf, daneben eingeklappt untereinander „Abgelehnt“ und „Zurückgezogen“; an den offenen Karten der nächste Schritt und das Menü ⋮](../bilder/nachforderung/nachforderungen-board.png)

2. Den nächsten Schritt wählen: „Zusage erfassen“, sobald die Stelle zusagt (siehe unten),
   „Abfahrt melden“, sobald die Kräfte unterwegs sind, „Eintreffen melden“, sobald sie da sind
   (siehe „Eintreffen melden und übernehmen“). In „Zugesagt“ steht „Eintreffen melden“ zusätzlich
   neben „Abfahrt melden“, für Kräfte, die keine Abfahrt melden.

Die Karte wandert in die Spalte der neuen Stufe, die übrigen Karten bleiben stehen. Ein Hinweis
bietet nach „Abfahrt melden“ sechs Sekunden lang „Rückgängig“. Ist schon eine Einheit mit der
Nachforderung verknüpft, nennt der Hinweis nur die neue Stufe, etwa „Status: Unterwegs ·
Einheiten verknüpft, kein Rückgängig“.

### Eintreffen melden und übernehmen

Für Einsatzverwaltung und Führungspersonal, wenn die angeforderten Kräfte oder das Material da
sind. Eintreffen, Übernahme und Verbleib sind ein Schritt:

1. An der Karte in „Unterwegs“ oder „Zugesagt“ „Eintreffen melden“ wählen. Der Dialog heißt etwa
   „Eintreffen: 2× RTW“.

   ![Dialog „Eintreffen: 2× RTW“ mit „Als“ auf „Einheiten“, unter „Einheiten“ „Nachbarstadt 83-1“ und „Nachbarstadt 83-2“, Typ „RTW“ und Verbleib „Parkplatz Stadion Nord“](../bilder/nachforderung/nachforderung-eintreffen.png)

2. Unter „Als“ wählen, was eingetroffen ist: „Einheiten“, „Material“ oder „Nur melden“.
   Vorgewählt ist „Einheiten“, wenn die Zusage Rufnamen nennt oder die Art so heißt wie ein
   Einheitstyp. Sonst ist nichts vorgewählt, etwa bei „Bootstrupp“ oder „Tauchpumpe“, und
   „Eintreffen melden“ nennt „Als noch nicht gewählt“.
3. Bei „Einheiten“ unter „Einheiten“ und „Typ“ dasselbe wie unter „Eingetroffene Kräfte als
   Einheit übernehmen“ prüfen. Unter „Verbleib“ einen Bereitstellungsraum, einen
   Einsatzabschnitt oder „Nur im Einsatz“ wählen. Vorbelegt ist das Ziel der Nachforderung; ein
   frei getipptes Ziel steht als „Nur im Einsatz“.
4. Bei „Material“ Art, Menge und Ort wie unter „Eingetroffenes Material übernehmen“ setzen. Der
   Ort ist mit dem Bereitstellungsraum des Ziels vorbelegt.
5. „Eintreffen melden“ wählen.

Die Karte steht danach unter „Eingetroffen“ und zeigt die übernommenen Einheiten bzw. Posten; im
Einsatztagebuch steht ein Eintrag für alles. Aus „Zugesagt“ bleibt der Zeitpunkt der Abfahrt
leer. „Nur melden“ setzt nur die Stufe; übernommen wird dann an der eingetroffenen Karte.
Einen Bereitstellungsraum bietet „Verbleib“ nur mit dem Modul Bereitstellungsräume an, einen
Abschnitt nur mit dem Modul Einsatzabschnitte; sonst steht dort „Keine Berechtigung“. Ebenso
steht „Einheiten“ bzw. „Material“ gesperrt mit dem Grund, wenn das Modul fehlt oder schon das
andere übernommen ist. Lehnt die App ab, etwa weil ein anderer Platz das Eintreffen schon gemeldet
hat, steht der Grund im Dialog, und nichts ist geschrieben.

### „Eingetroffen“ später zurücknehmen

Für Einsatzverwaltung und Führungspersonal, wenn „Eintreffen melden“ zu früh oder an der falschen
Karte gewählt wurde und der Hinweis schon weg ist:

1. In der Spalte „Eingetroffen“ an der Karte das Menü ⋮ öffnen.
2. „Eintreffen zurücknehmen“ wählen. Eine Rückfrage gibt es nicht; „Rückgängig“ holt den
   Schritt zurück.

Die Karte steht wieder unter „Unterwegs“; der Hinweis unten bietet einige Sekunden lang
„Rückgängig“. Ist aus der Nachforderung Material übernommen oder eine Einheit mit ihr verknüpft,
steht im Menü „Eintreffen zurücknehmen (Material übernommen)“ bzw. „(Einheiten verknüpft)“ und
lässt sich nicht wählen. Dann erst den Posten lösen oder die Einheit stornieren (siehe unten).

### Eine Zusage erfassen

Für Einsatzverwaltung und Führungspersonal:

1. An der Karte einer angeforderten Nachforderung „Zusage erfassen“ wählen. Unter der Karte
   öffnet sich ein kurzes Formular.
2. Unter „Zugesagt“ die zugesagte Menge prüfen. Vorbelegt ist die angeforderte Anzahl.
3. Unter „Wer“ bei Bedarf die Rufnamen oder eine freie Angabe eintragen, etwa „83-1“; Enter oder
   ein Komma schließt einen Eintrag ab. Es passen höchstens so viele Einträge, wie zugesagt sind.
   Ist das Modul Einheiten freigegeben, schlägt die Liste die Einheiten des Einsatzes vor, die noch
   aus keiner Nachforderung stammen.
4. Unter „Eintreffen erwartet“ bei Bedarf den Zeitpunkt eintragen, den die Stelle nennt.
   ![Karte „500× Sandsäcke“ mit dem Formular darunter: Zugesagt 300, Wer „THW OV Musterstadt“, Eintreffen erwartet leer, und den Knöpfen „Erfassen“ und „Abbrechen“](../bilder/nachforderung/nachforderung-zusage.png)

5. Enter drücken oder „Erfassen“ wählen.

Ohne weitere Angaben genügen „Zusage erfassen“ und Enter. Die Karte zeigt danach „Wer: 83-1“ und
„Eintreffen erwartet: …“. „Rückgängig“ setzt die Zusage auf „Angefordert“ zurück und leert Wer und
Eintreffen.

Sagt die Stelle weniger zu als angefordert, etwa einen von zwei RTW, unter „Zugesagt“ die kleinere
Zahl eintragen. Die App teilt die Nachforderung: „1× RTW“ steht in „Zugesagt“ mit „1 von 2
zugesagt“, der Rest „1× RTW“ steht als eigene Karte in „Angefordert“ mit „Rest einer Teilzusage“
und denselben Angaben. Mehr als angefordert lässt sich nicht zusagen; dann die Nachforderung
zuerst bearbeiten.

### Abgeschlossene und ältere ansehen

Für alle mit Zugang zum Einsatz:

1. „Eingetroffen“ zeigt die Nachforderungen der letzten 12 Stunden. Ältere stehen gesammelt unter
   „Ältere eingetroffen“; ein Klick klappt sie auf.
2. „Abgelehnt“ und „Zurückgezogen“ stehen eingeklappt untereinander neben den Spalten, mit der Zahl ihrer
   Karten. Ein Klick klappt die Spalte auf.

Am Handy steht statt der Spalten eine Leiste der sechs Stufen mit ihrer Zahl, darunter die Karten
der gewählten Stufe. Vorgewählt ist die erste offene Stufe, in der etwas steht.

### Sehen, wo eine Nachforderung hängt

Für alle mit Zugang zum Einsatz:

1. Über dem Board „Verlauf“ statt „Board“ wählen.
2. Je Nachforderung steht eine Zeile auf der Zeitachse: „bis Zusage“, „bis Abmarsch“ und
   „unterwegs“ als Balken, die laufende Phase gestrichelt bis zur Linie „jetzt“. Rechts steht die
   Dauer seit der Anforderung, bei offenen mit „offen“ davor, bei abgelehnten und zurückgezogenen
   das Wort statt der Dauer.

   ![Ansicht „Verlauf“ mit einer Zeile je Nachforderung, den Phasen „bis Zusage“, „bis Abmarsch“ und „unterwegs“ in Blau, der gestrichelten offenen Phase bis zur Linie „jetzt“ und rechts der Dauer](../bilder/nachforderung/nachforderungen-verlauf.png)

3. Den Namen einer Zeile wählen, um ihre Karte im Board zu sehen.

Der Verlauf zeigt die offenen Nachforderungen und die in den letzten 12 Stunden abgeschlossenen,
in der Folge der Anforderung; der Filter „Für Stelle“ gilt weiter. Mit dem Zeiger, dem Finger
oder, wenn das Bild den Fokus hat, mit den Pfeiltasten hoch und runter liest jede Zeile je Phase Beginn, Ende
und Dauer ab. Fehlt ein Zwischenschritt, etwa „unterwegs“ ohne vorherige Zusage, geht seine
Phase in der nächsten auf; die Ablesung nennt ihn „ohne“. Wird „Eingetroffen“ zurückgenommen, ist
„unterwegs“ wieder offen.

### Eingetroffenes Material übernehmen

Für Einsatzverwaltung und Führungspersonal, wenn das Modul Material freigegeben ist:

1. In der Spalte „Eingetroffen“ an der Karte der Nachforderung „Als Material übernehmen“ wählen.
2. Der Dialog nennt im Titel die Art der Nachforderung, etwa „„Tauchpumpe“ als Material
   übernehmen“, darunter den Bedarf, soweit „Details / Zweck“ ihn nennt. Unter „Art“ „Gerät“ oder
   „Verbrauchsgut“ wählen.

   ![Dialog „„Tauchpumpe“ als Material übernehmen“ mit Art „Gerät“, Menge 1 gesperrt und der Einheit „Rettungsstaffel“ unter „Ort“](../bilder/nachforderung/nachforderung-material-uebernehmen.png)

3. Unter „Menge“ die Menge prüfen. Bei einem Gerät steht sie fest auf 1.
4. Unter „Ort“ eine Einheit, ein Fahrzeug, eine UHS oder einen Bereitstellungsraum wählen, oder
   „ohne Ort“. Vorbelegt ist der Bereitstellungsraum des Ziels, sonst „ohne Ort“.
5. „Übernehmen“ wählen.

Die Karte zeigt danach je übernommenem Posten Bezeichnung, Menge und Ort, bei einer
Nachforderung mit Anzahl etwa „übernommen 1 von 3“, und „Material ›“ führt in die
[Materialliste](material.md). Steht genau ein Posten der Nachforderung im Einsatz, springt der
Verweis auf dessen Zeile und hebt sie hervor; bei mehreren zeigt die Liste alle, jeder mit „aus
Nachforderung: …“.

### Weiteren Posten übernehmen

Für Einsatzverwaltung und Führungspersonal, etwa für die zweite von drei Tauchpumpen oder die
nächste Fuhre Sandsäcke:

1. An der Karte „Weiteren Posten übernehmen“ wählen.

   ![Karte einer eingetroffenen Nachforderung „Sandsäcke“ mit dem übernommenen Posten „Sandsäcke · 1200 · Rettungsstaffel“, „übernommen 1200 von 2000“, „Material ›“ und den Knöpfen „Weiteren Posten übernehmen“ und „Erfassten Posten zuordnen …“, darunter das Menü ⋮](../bilder/nachforderung/nachforderung-material-posten.png)

2. Art, Menge und Ort wie beim ersten Posten setzen. Die Menge ist mit dem Rest der Anzahl
   vorbelegt.
3. „Weiteren Posten übernehmen“ wählen.

### Erfassten Posten zuordnen

Für Einsatzverwaltung und Führungspersonal, wenn das Material schon vor dem Eintreffen von Hand in
der Materialliste steht, etwa weil die Tauchpumpe direkt an der Einsatzstelle erfasst wurde:

1. In der Spalte „Eingetroffen“ an der Karte der Nachforderung „Erfassten Posten zuordnen …“
   wählen.
2. Unter „Posten“ den Posten wählen. Angeboten werden die Posten im Einsatz, die noch auf keine
   Nachforderung verweisen, mit Bezeichnung, Menge und Ort; Posten, deren Bezeichnung die Art der
   Nachforderung enthält, stehen oben.
3. „Zuordnen“ wählen. Trägt die Nachforderung schon einen Posten, heißt der Knopf „Als weiteren
   Posten zuordnen“.

Der Posten bleibt, wie er ist, mit Menge, Ort und Status; er verweist danach auf die
Nachforderung und zählt an ihrer Karte wie ein übernommener. Ein Posten, der schon auf eine
Nachforderung verweist, lässt sich keiner anderen zuordnen.

### Eine Fehlzuordnung von Material lösen

Für Einsatzverwaltung und Führungspersonal, wenn die Module Material und Nachforderungen freigegeben
sind, etwa wenn die Tauchpumpe der falschen Nachforderung zugeordnet wurde:

1. An der Karte „Material ›“ wählen; die [Materialliste](material.md) öffnet sich, bei einem
   Posten mit hervorgehobener Zeile.
2. In der Zeile des Postens „Weitere Aktionen“ öffnen und „Von Nachforderung lösen“ wählen. Eine
   Rückfrage gibt es nicht; „Rückgängig“ holt den Schritt zurück.
3. Der Verweis „aus Nachforderung: …“ verschwindet. Der Hinweis unten bietet einige Sekunden lang
   „Rückgängig“; das verknüpft den Posten wieder mit derselben Nachforderung.

Der Posten bleibt mit Menge, Ort und Status in der Liste und lässt sich danach der richtigen
Nachforderung zuordnen. Steht an der Karte kein übernommener Posten und keine Einheit mehr, lässt
sich im Menü ⋮ der Karte „Eintreffen zurücknehmen“ wählen. Bei mehreren Posten wird jeder einzeln gelöst; ein aus dem
Einsatz genommener Posten erst nach „Erneut disponieren“.

### Eingetroffene Kräfte als Einheit übernehmen

Für Einsatzverwaltung und Führungspersonal, wenn das Modul Einheiten freigegeben ist und beim
Eintreffen nur gemeldet wurde, etwa für zwei eingetroffene RTW:

1. In der Spalte „Eingetroffen“ an der Karte der Nachforderung „Als Einheit übernehmen“ wählen.
2. Der Dialog nennt im Titel die Art, etwa „„RTW“ als Einheit übernehmen“. Unter „Einheiten“ steht
   je Rufname der Zusage ein Eintrag, etwa „83-1“ und „83-2“. Fehlende Rufnamen eintragen, Enter
   oder ein Komma schließt einen Eintrag ab. Je Eintrag entsteht eine Einheit.

   ![Dialog „„RTW“ als Einheit übernehmen“ mit dem Bedarf, unter „Einheiten“ „Nachbarstadt 83-1“ und „Nachbarstadt 83-2“, Typ „RTW“ und Verbleib „Parkplatz Stadion Nord“](../bilder/nachforderung/nachforderung-einheit-uebernehmen.png)

3. Unter „Typ“ den Einheitstyp prüfen. Vorbelegt ist der Typ, der wie die Art heißt.
4. Unter „Verbleib“ einen Bereitstellungsraum, einen Einsatzabschnitt oder „Nur im Einsatz“
   wählen. Vorbelegt ist das Ziel der Nachforderung.
5. „Übernehmen“ wählen.

Steht ein Eintrag schon als Einheit im Einsatz, nennt der Dialog ihn unter „Schon im Einsatz, wird
verknüpft“; diese Einheit bekommt den Verweis, eine zweite entsteht nicht. Die Karte zeigt danach
„Als Einheit übernommen: 83-1 ›, 83-2 ›“; jeder Rufname führt in die Ansicht der
[Einheit](einheiten.md).

### Weitere Einheit übernehmen

Für Einsatzverwaltung und Führungspersonal, wenn erst ein Teil der angeforderten Kräfte übernommen
ist, etwa der dritte von drei KTW:

1. An der Karte „Weitere Einheit übernehmen“ wählen.

   ![Karte einer eingetroffenen Nachforderung „KTW“ mit „Als Einheit übernommen: Nachbarstadt 85-1 ›, Nachbarstadt 85-2 ›“ dem Knopf „Weitere Einheit übernehmen“ und dem Menü ⋮](../bilder/nachforderung/nachforderung-einheit-weitere.png)

2. Unter „Einheiten“ die fehlenden Rufnamen prüfen. Vorbelegt sind die Rufnamen der Zusage, die
   noch keine Einheit tragen; es passen höchstens so viele Einträge, wie noch fehlen.
3. „Übernehmen“ wählen.

Sind so viele Einheiten übernommen, wie angefordert, bietet die Karte keine weitere an.

### Eine versehentlich übernommene Einheit stornieren

Für Einsatzverwaltung und Führungspersonal, wenn die Module Einheiten und Nachforderungen freigegeben
sind, etwa wenn „83-1“ der falschen Nachforderung zugeordnet wurde:

1. An der Karte unter „Als Einheit übernommen“ den Rufnamen wählen; die Ansicht der Einheit öffnet
   sich.
2. Im Abschnitt „Übernahme stornieren“ den Knopf „Übernahme stornieren“ wählen.
3. Die Rückfrage mit „Übernahme stornieren“ bestätigen.

Die App springt zurück ins Board und hebt die Karte hervor. Steht dort keine übernommene Einheit
mehr, lässt sich im Menü ⋮ der Karte „Eintreffen zurücknehmen“ wählen. Bei mehreren übernommenen
Einheiten wird jede einzeln storniert.

### Eine Nachforderung bearbeiten

Für Einsatzverwaltung und Führungspersonal, solange die Nachforderung offen ist:

1. An der Karte das Menü ⋮ öffnen und „Bearbeiten“ wählen.
2. Anzahl, Wohin, Priorität oder Details ändern. Bei einer zugesagten oder unterwegs gemeldeten
   Nachforderung lassen sich auch Wer und Eintreffen ändern, etwa eine neue Zeit der Leitstelle.
3. Enter drücken oder „Änderung speichern“ wählen.

Die Art bleibt; eine andere Art ist eine neue Nachforderung. Ohne Änderung schließt das Formular,
ohne dass etwas gespeichert wird.

### Eine Nachforderung zurückziehen

Für Einsatzverwaltung und Führungspersonal, wenn der Bedarf entfällt:

1. An der Karte das Menü ⋮ öffnen und „Zurückziehen“ wählen.
2. Im Dialog „Nachforderung zurückziehen“ bei Bedarf den Grund eintragen, etwa „nicht mehr
   benötigt“. Der Grund hat höchstens 200 Zeichen; ein längerer bleibt stehen, „Zurückziehen“
   ist dann gesperrt, bis er gekürzt ist.
3. „Zurückziehen“ wählen.

Zurückziehen geht, solange die Nachforderung angefordert, zugesagt oder unterwegs ist und noch
keine Einheit mit ihr verknüpft ist; sonst steht im Menü „Zurückziehen (Einheiten verknüpft)“
gesperrt. Eine
zurückgezogene Nachforderung ist abgeschlossen, steht unter „Zurückgezogen“ mit ihrem Grund und
lässt sich nicht wieder öffnen; es gibt dafür kein „Rückgängig“. Ablehnen heißt dagegen: die
angeforderte Stelle sagt ab.

### Eine Nachforderung ablehnen

Für Einsatzverwaltung und Führungspersonal:

1. An der Karte das Menü ⋮ öffnen und „Ablehnen“ wählen.
2. Im Dialog „Nachforderung ablehnen“ bei Bedarf den Grund eintragen. Auch hier hat der Grund
   höchstens 200 Zeichen.

   ![Dialog „Nachforderung ablehnen“ mit einem Ablehnungsgrund und den Knöpfen „Abbrechen“ und „Ablehnen“](../bilder/nachforderung/nachforderung-ablehnen.png)

3. „Ablehnen“ wählen.

Eine abgelehnte Nachforderung ist abgeschlossen und lässt sich nicht wieder öffnen. Ist schon eine
Einheit mit ihr verknüpft, steht im Menü „Ablehnen (Einheiten verknüpft)“ gesperrt.

### Eine Nachforderung per E-Mail oder Matrix senden

Für Einsatzverwaltung und Führungspersonal:

1. An der Karte das Menü ⋮ öffnen und „Senden“ wählen.
2. Im Dialog „Senden“ unter „An“ die Adressen ankreuzen; vorbelegt ist der Adressat der
   Nachforderung mit einer Adresse, wenn er eine hat: sein erster Matrix-Raum, sonst seine erste
   Mailadresse. „Schreibweise“ wie beim Lagebericht.
3. „Senden“ wählen. An der Karte zeigt der Abschnitt „Versand“ je Adresse den Stand und
   „Erneut senden“. Eine Adresse, an die die Nachforderung schon ging, steht im Dialog mit
   „gesendet“; mit unverändertem Text lehnt die App einen zweiten Versand dorthin ab, nach einer
   Änderung geht er. Grenzen je Stunde wie beim Lagebericht.

## Hintergrund

### Versand per E-Mail und Matrix

Gesendet wird der Stand der Nachforderung beim Absenden (Art, Anzahl, Ziel, Adressat); eine
zurückgezogene oder abgelehnte Nachforderung lässt sich nicht senden, ein noch wartender Versand
geht dann nicht mehr hinaus. Wiederholung, „Zustellung unklar“ und Eintrag im ETB wie beim
Lagebericht (Kapitel [Lageberichte](lageberichte.md), „Versand per E-Mail und Matrix“).

### Benachrichtigungen zum Stand

Wechselt eine Nachforderung auf „Zugesagt“, „Unterwegs“, „Eingetroffen“ oder „Abgelehnt“, erhalten
die Person, die sie angelegt hat, und die Personen, die S4 in ihrer Mitgliedschaft tragen, einen
Hinweis mit der neuen Stufe, etwa „Nachforderung eingetroffen“ mit „2× an Leitstelle“. Art, Details, Ziel, Adressat-Bezeichnung und Ablehnungsgrund
stehen nie im Hinweis; „Öffnen“ führt zur Karte der Nachforderung. Auch ein „Rückgängig“ zurück auf
„Zugesagt“ oder „Unterwegs“ meldet die neue Stufe, eines zurück auf „Angefordert“ meldet nichts.
Das Absetzen meldet „Nachforderung angefordert“ an die Personen, die S4 in ihrer Mitgliedschaft
tragen, mit Anzahl und Adressat wie oben. Ein Zurückziehen oder Bearbeiten meldet nichts.

Eigene Aktionen bleiben still: Wer selbst absetzt, den Stand fortschreibt oder ablehnt, bekommt
dazu nichts. Wer die Nachforderung angelegt hat und zugleich S4 besetzt, erhält den Hinweis einmal.
Wer das Modul „Nachforderungen“ nicht sehen darf, bekommt keinen Hinweis.

### Nachforderungen im Einsatztagebuch

Jede abgesetzte Nachforderung schreibt einen ETB-Eintrag vom Typ „Meldung“ mit dem Inhalt
„Nachforderung: 2× RTW → BR Nord, benötigt bis 21.10. 15:30 — Transport aus UHS Turnhalle“;
Ziel, Bedarfszeit (in der Zeitzone des Einsatzes) und Details stehen nur, wenn angegeben. Die
Begründung steht als Veranlassung. Absender ist die eigene
Führungsstelle des Einsatzes mit ihrem Rufnamen, sonst ihrer Bezeichnung; ist keine gepflegt,
die Führungsstelle oder das erste Sachgebiet der Person, die anfordert. Empfänger ist der
Adressat, etwa „Leitstelle (ILS Nord)“.

Auch jede weitere Stufe steht als Systemeintrag im ETB, etwa „Nachforderung 2× RTW: zugesagt“,
„…: unterwegs“, „…: eingetroffen“, „…: abgelehnt (keine Reserven)“ oder „…: zurückgezogen (nicht
mehr benötigt)“. Eine Zusage nennt ihre Angaben, etwa „Nachforderung 2× RTW: zugesagt (83-1,
83-2), Eintreffen erwartet 22.10. 15:30“, eine Teilzusage auch den Rest: „…: 1 zugesagt (83-1);
1× RTW weiter angefordert“. Eine Änderung schreibt „Nachforderung 2× RTW geändert: Anzahl 3;
Priorität sofort“. Eine Übernahme als Einheit schreibt einen Eintrag wie „Nachforderung 2× RTW:
als Einheiten übernommen (83-1, 83-2), im BR Nord eingetroffen“; mit „Eintreffen melden“ in einem
Schritt etwa „Nachforderung 2× RTW: eingetroffen, als Einheiten übernommen (83-1, 83-2),
Abschnitt Deich“. Setzt eine Buchung am Raum die Nachforderung auf „Eingetroffen“, endet ihr
Eintrag mit „; Nachforderung eingetroffen“. Ein „Rückgängig“ löscht
nichts, sondern schreibt einen weiteren Eintrag, etwa „Nachforderung 2× RTW: zurückgesetzt auf
angefordert“. Alle diese Einträge entstehen immer, unabhängig von „Automatische ETB-Einträge“
(siehe [Einsatztagebuch](einsatztagebuch.md)). Jeder trägt den Verweis „Nachforderung ›“; er
öffnet die Nachforderungen mit der Karte hervorgehoben.

### Zuständige Leitstelle als Vorgabe

Ist in den [Stammdaten](stammdaten.md) eine externe Stelle als „Zuständige Leitstelle“
markiert, steht sie bei „Adressat“ „Leitstelle“ schon in der „Adressat-Bezeichnung“, auch nach
dem Absetzen. Ein selbst eingetragener Wert wird dabei nie überschrieben. Gespeichert wird nur
der Text.

### Aus der Verpflegung und von einer Unfallhilfsstelle nachfordern

Fehlt in einem Zeitfenster der Verpflegung etwas, öffnet „Nachfordern“ an dessen Karte dieses
Formular mit vorbelegten Feldern ([Verpflegung](verpflegung.md)). An einer Unfallhilfsstelle öffnet
„Fehlmenge melden“ im Bereich „Material“ das Formular mit der Art „Material“ und der Stelle in der
Begründung ([Unfallhilfsstellen](unfallhilfsstellen.md)); Details und Anzahl bleiben dort leer.
Die Felder bleiben vor dem Absetzen änderbar.

### Nachforderungen für eine Betreuungsstelle

„Bedarf anfordern“ auf der Seite einer Betreuungsstelle öffnet dieses Formular mit
„Für Betreuungsstelle …“ und der Stelle in der Begründung ([Betreuung](betreuung.md)). Die
Nachforderung gehört dann zu dieser Stelle: ihre Karte nennt die Stelle, ein Klick auf den Namen
öffnet sie. Mit „Für Stelle“ über dem Board stehen nur die Nachforderungen einer Stelle da;
„Filter zurücksetzen“ zeigt wieder alle. Ohne Zugriff auf „Betreuung“ steht an der Karte nur
„Für eine Betreuungsstelle“.

Wird die Stelle storniert, bleibt die Nachforderung mit ihrem Stand bestehen und verweist auf
keine Stelle mehr; die Begründung bleibt, wie sie ist.

### Nachforderungen für einen Bereitstellungsraum

„Nachforderung für diesen BR“ auf der Seite eines Bereitstellungsraums öffnet dieses Formular mit
dem Raum unter „Wohin“ ([Bereitstellungsräume](bereitstellungsraeume.md)); bei „Werte behalten“
steht er nach jedem Absetzen wieder da. Der Raum zeigt umgekehrt unter „Erwartet aus
Nachforderungen“ jede offene Nachforderung, die ihn als Ziel hat, und die Liste der Räume zählt
sie in der Spalte „Erwartet“.

### Rettungsmittel für einen Patienten

„Rettungsmittel anfordern“ im Patientenkopf oder im Menü eines belegten Platzes der
Unfallhilfsstelle öffnet dieses Formular mit „Für R-…“ ([Betroffene](betroffene.md)). Die
Nachforderung gehört dann zu dieser Person und gilt für genau ein Rettungsmittel; ihre Karte nennt
„Für R-…“, ein Klick öffnet die Person. Bei der Zusage steht statt „Zugesagt“ das Feld
„Einsatznummer Leitstelle“, unter „Bearbeiten“ lässt sie sich ändern. Die Karte zeigt sie als
„Einsatznr. …“, das Einsatztagebuch nennt sie nicht.

Der Stand erscheint am Patienten und an der Unfallhilfsstelle, etwa „RTW unterwegs“ am Platz und im
Wartebereich.

### Überfälliges Eintreffen

Ist das erwartete Eintreffen einer zugesagten oder unterwegs gemeldeten Nachforderung verstrichen,
trägt ihre Karte „überfällig“, und über den Spalten steht die Zahl, etwa „1 überfällig“. Liegt das
erwartete Eintreffen nach „Benötigt bis“, steht an der Zeile „· nach Bedarfszeit“.

Der Eintrag „Nachforderungen überfällig“ der Zeile „Handlungsbedarf“ öffnet das Brett auf diese
Karten eingegrenzt: über den Spalten steht „Gefiltert“ mit „überfällig“, eine einzige Karte ist
hervorgehoben. Eine dort angelegte Nachforderung ist noch nicht überfällig und hebt die
Eingrenzung auf; der Filter „Für Stelle“ bleibt. „Filter zurücksetzen“ zeigt wieder alle.

Sobald die erwartete Zeit verstrichen ist, bekommen die Person, die die Nachforderung angelegt hat,
und die Personen, die S4 tragen, einmal den Hinweis „Nachforderung überfällig“ mit Sprung zur
Karte der Nachforderung, ohne Inhalt der Nachforderung, wie bei den Benachrichtigungen zum Stand. Je
erwarteter Zeit kommt er einmal: Wer nachfragt und eine neue Zeit einträgt (siehe „Eine
Nachforderung bearbeiten“), bekommt ihn wieder, wenn auch diese verstreicht. Eine eingetroffene
oder abgelehnte Nachforderung meldet nichts mehr. Nachfragen und die neue Zeit bleiben Sache der
Führung.

### Zahlen der offenen Nachforderungen

Offen ist eine Nachforderung, solange sie angefordert, zugesagt oder unterwegs ist. Die Zahl der
offenen zählt der Server; dieselbe Zahl steht im Seitenkopf, am Modul im Menü (etwa „5 offene
Nachforderungen, davon 2 unterwegs“), in den „Offenen Vorgängen“ des
[Überblicks](ueberblick.md) samt der überfälligen und in der Vorbereitung der [Lagebesprechung](lagebesprechung.md). Eingetroffene, abgelehnte und
zurückgezogene zählen nicht. Die Zahlen in den Spaltenköpfen zählen die Karten, die das Board gerade zeigt, also auch
innerhalb eines Filters „Für Stelle“.

Die Seite „Kräfte“ (Kapitel [Kräfte und Kräfte-Zeitachse](meldebild.md)) zählt unter der Frage
„Erwartet“, was zugesagt oder unterwegs ist. Das zählt dort nicht in die Stärke. In der Spalte
„Ohne Abschnitt“ steht dort „Erwartet“ mit je einer Karte für jede zugesagte oder unterwegs
gemeldete Nachforderung; der Arbeitsplatz einer Einheit zeigt dieselben Zusagen links unter
„Erwartet“, die Seite „Fahrzeuge“ je Rufname der Zusage. Von jeder Karte führt „Eintreffen buchen“
zum Eintreffen, ohne erst das Board zu öffnen.

### Das Board hält still

Solange der Mauszeiger oder der Fokus im Board liegt, ein Dialog oder ein Formular an einer Karte
offen ist, rückt keine Karte:
Was ein anderer Arbeitsplatz anlegt oder fortschreibt, nennt ein Hinweis über dem Board, etwa
„1 neue Nachforderung · 1 in anderer Stufe“. „anzeigen“ zeigt den neuen Stand. Eine Karte, die
inzwischen weiter ist, trägt bis dahin ihre neue Stufe an sich.

### Ablauf der Stufen

Die Stufen laufen vorwärts, jeweils um eine: Angefordert, Zugesagt, Unterwegs, Eingetroffen.
„Eintreffen melden“ geht auch direkt aus „Zugesagt“; der Zeitpunkt der Abfahrt bleibt dann leer.
Eine Buchung am Bereitstellungsraum setzt „Eingetroffen“, sobald so viele Kräfte gebucht sind wie
angefordert.
„Rückgängig“ nimmt den letzten Schritt um genau eine Stufe zurück, solange der Hinweis steht, auch
die Zusage zurück auf „Angefordert“. Der Zeitpunkt der zurückgenommenen Stufe entfällt; wer sie
erneut meldet, setzt einen neuen.
Ablehnen und Zurückziehen gehen aus jeder Stufe vor „Eingetroffen“; was eingetroffen ist, wird
weder abgelehnt noch zurückgezogen. Ist am Bereitstellungsraum schon eine Kraft der Nachforderung
gebucht, geht sie nur noch vorwärts: kein Ablehnen, kein Zurückziehen, kein „Rückgängig“, und die
Anzahl lässt sich nicht unter die Zahl der verknüpften Einheiten senken. Die App nennt den Grund:
im Menü „Einheiten verknüpft“, beim Bearbeiten etwa „Mindestens 2: so viele Einheiten sind
verknüpft“. Eine zurückgenommene Zusage leert Wer und Eintreffen; eine
Teilung bleibt dabei bestehen, der Rest bleibt eine eigene Karte. Ist aus einer Nachforderung
Material oder eine Einheit übernommen, lässt sich „Eingetroffen“ nicht mehr zurücknehmen; die App
nennt den Grund an der Karte. Wer versehentlich Material übernommen oder zugeordnet hat, löst den
Posten in der [Materialliste](material.md) mit „Von Nachforderung lösen“ und nimmt dann zurück;
eine versehentlich übernommene Einheit wird in ihrer Ansicht mit „Übernahme stornieren“
zurückgenommen (Abläufe oben).

### Übernommenes Material

Jede Übernahme legt genau einen Ad-hoc-Posten in der Materialliste an, der auf die Nachforderung
verweist. Seine Bezeichnung ist die Art der Nachforderung, etwa „Tauchpumpe“; Kategorie,
Trägerorganisation und Bestandsnummer bleiben leer und lassen sich an der Materialzeile über
„Angaben ändern …“ nachtragen. Vorbelegt sind als Menge die Anzahl der Nachforderung abzüglich
dessen, was schon übernommen ist (mindestens 1, ohne Anzahl 1), als Art „Verbrauchsgut“ bei einer
Menge über 1, sonst „Gerät“, und als Ort der Bereitstellungsraum des Ziels, sonst „ohne Ort“.

Ein Gerät steht je Stück im Einsatz: Drei Tauchpumpen sind drei Übernahmen. Auch Verbrauchsgut,
das in mehreren Fuhren kommt, wird je Fuhre übernommen. Einen weiteren Posten legt die App nur
ausdrücklich über „Weiteren Posten übernehmen“ an. Hat ein anderer Platz inzwischen übernommen,
lehnt sie „Übernehmen“ ab und nennt den Grund im Dialog; der Dialog bleibt offen und bietet dann
„Weiteren Posten übernehmen“ mit der neu gerechneten Menge an. So steht dieselbe Lieferung nicht
versehentlich zweimal im Bestand.

Ein zugeordneter Posten zählt wie ein übernommener, auch für „Weiteren Posten übernehmen“ und für
die Rücknahme. Ein stornierter Posten zählt nicht als übernommen, ein aus dem Einsatz genommener schon; die
Karte nennt ihn dann mit „aus dem Einsatz genommen“. Wird ein übernommener Posten aufgeteilt,
verweisen beide Teile auf die Nachforderung. Die Nachforderung selbst ändert sich durch die
Übernahme nicht.

Übernehmen dürfen Einsatzverwaltung und Führungspersonal, wenn das Modul Material für sie
freigegeben ist; ebenso das Zuordnen. Ein gelöster Posten zählt nicht mehr als übernommen; lösen
dürfen dieselben, wenn zusätzlich das Modul Nachforderungen freigegeben ist, sonst fehlt „Von
Nachforderung lösen“ im Menü. Ist es gesperrt, steht der Knopf gesperrt mit „Keine
Berechtigung“, „Erfassten Posten zuordnen …“ fehlt, und die Karte zeigt statt der Posten nur
ihre Zahl, etwa „2 Posten übernommen“.

Jede Übernahme schreibt einen Eintrag ins Einsatztagebuch, etwa „Material «Tauchpumpe» (×1)
disponiert, Ort Einheit «Rettungsstaffel», aus Nachforderung «3 Tauchpumpen für Keller
Hauptstraße»“, ohne Ort ohne den Ort-Teil. Das Zuordnen schreibt etwa „Material «Tauchpumpe THW»
(×1) mit Nachforderung «3 Tauchpumpen für Keller Hauptstraße» verknüpft“, das Lösen „Material
«Tauchpumpe THW» (×1) von Nachforderung «3 Tauchpumpen für Keller Hauptstraße» gelöst“. Die
Nachforderung schreibt dafür keinen eigenen Eintrag.

### Übernommene Einheiten

Jeder Eintrag unter „Einheiten“ legt eine Einheit an, deren Name und Funkrufname der Eintrag ist,
mit dem gewählten Typ und damit dessen Soll-Stärke; Unterstellung und Besatzung bleiben leer und
lassen sich in der Ansicht der Einheit nachtragen, der Abschnitt ebenso, wenn der Verbleib keiner
ist. Ein Eintrag, der einer
Einheit im Einsatz gleicht (Name oder Funkrufname, ohne Groß/Klein), verknüpft sie stattdessen.
Heißt ein Fahrzeug ohne Einheit so, wird es zur Einheit: Sie trägt den Funkrufnamen, das Soll des
Fahrzeugs und den gewählten Typ, das Fahrzeug und seine Besatzung ohne Einheit kommen mit. Steht
das Fahrzeug in einem Bereitstellungsraum, tritt es dort aus, und die Einheit tritt zu der Zeit
ein, zu der das Fahrzeug gekommen war; ist es dort abgerufen, lehnt die App ab, bis der Abruf
aufgehoben ist. Das Einsatztagebuch nennt den Eintrag dann „RTW 2 aus Fahrzeug“. Gehört das gleichnamige Fahrzeug schon einer Einheit oder heißen mehrere Fahrzeuge ohne
Einheit so, lehnt die App ab und nennt den Namen. Insgesamt trägt eine Nachforderung höchstens so
viele Einheiten, wie sie anfordert.

Hat die Nachforderung einen Bereitstellungsraum als Ziel, kann die Einheit schon vorher entstehen:
bucht der Raum über „Eintreffen buchen“ eine Kraft unter „Aus Nachforderungen“, verweist sie auf
die Nachforderung, und die Karte nennt sie als „Am Raum eingetroffen: 83-1 ›“ statt „Als Einheit
übernommen“, auch nach „Eintreffen melden“ (Kapitel
[Bereitstellungsräume](bereitstellungsraeume.md)). Tragen beide Wege Einheiten, zeigt die Karte
zwei Zeilen, zuerst „Am Raum eingetroffen“, dann „Als Einheit übernommen“. Sind so viele Kräfte
gebucht wie angefordert (ohne Anzahl: die erste), steht die Nachforderung ohne zweiten Schritt
auf „Eingetroffen“, auch direkt aus „Zugesagt“ und auch bei einer Buchung am Gerät des Raums;
bis dahin bleibt ihre Stufe. „Eintreffen melden“ und „Als Einheit übernehmen“ bieten danach nur
die Rufnamen an, die noch keine Einheit tragen, und zählen die verknüpften mit.

Mit einem Bereitstellungsraum als Verbleib stehen die neuen Einheiten in seiner Belegung
([Bereitstellungsräume](bereitstellungsraeume.md)), als eingetroffen zum Zeitpunkt von
„Eintreffen melden“. Mit einem Einsatzabschnitt tragen sie ihn; eine verknüpfte Einheit nur,
wenn sie noch keinen hat. Eine verknüpfte Einheit, die schon in einem Raum steht, bleibt dort.
Das Ziel der Nachforderung ändert sich durch den Verbleib nicht. Material und
Einheit schließen sich an einer Karte aus: Ist eines übernommen, bietet die Karte das andere
nicht mehr an.

Übernehmen dürfen Einsatzverwaltung und Führungspersonal, wenn das Modul Einheiten freigegeben ist,
für einen Raum als Verbleib zusätzlich das Modul Bereitstellungsräume, für einen Abschnitt das
Modul Einsatzabschnitte. Ist Einheiten gesperrt, steht der Knopf
gesperrt mit „Keine Berechtigung“, und die Karte zeigt nur die Zahl, etwa „2 Einheiten
übernommen“. Eine aufgelöste Einheit zählt weiter als übernommen, außer sie wird beim Auflösen
ganz gelöscht, weil sie im Einsatz keine Spur hinterlassen hat (siehe „Auflösen“ unter
[Einheiten](einheiten.md)); ein Eintrag im Bereitstellungsraum ist eine Spur. Erst wenn keine
Einheit mehr auf die Nachforderung verweist, lässt sich „Eingetroffen“ wieder zurücknehmen.

„Übernahme stornieren“ nimmt zurück, was die Übernahme an dieser einen Einheit getan hat, auch
mit Eintrag im Raum. Der Verweis auf die Nachforderung entfällt. Eine Einheit, die erst bei der
Übernahme entstanden ist, verlässt ihren Raum und wird aufgelöst; ohne jede Spur verschwindet
sie ganz. Eine verknüpfte Einheit, die schon vorher im Einsatz stand, bleibt; sie verlässt nur den
Raum, in den die Übernahme sie eingetragen hat, und auch den nur, solange sie seitdem nicht
gewechselt hat oder abgerufen wurde. Eine Einheit, die am Raum mit der Nachforderung verknüpft
wurde, bleibt in ihrem Raum, denn sie steht dort; der Storno löst nur den Verweis. Eine falsche
Buchung im Raum wird im Raum korrigiert. Die Zeitachse der Einheit behält ihr Eintreffen. Das
Einsatztagebuch hält den Storno in einem Eintrag der Nachforderung fest, etwa „Nachforderung 2×
RTW: Übernahme von 83-1 storniert, aus BR Nord ausgetreten, Einheit aufgelöst“, bei einer
verknüpften Einheit mit „Verknüpfung gelöst“ am Ende. Stornieren dürfen Einsatzverwaltung und
Führungspersonal, wenn die Module Einheiten und Nachforderungen freigegeben sind; eine Frist gibt
es nicht.
