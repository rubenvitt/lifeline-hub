---
titel: Material
gruppen: [fuehrung]
reihenfolge: 240
quellen: [frontend/src/pages/MaterialPage.tsx, frontend/src/components/SeitenAnfang.tsx, frontend/src/kraefte/useAnfangsWege.ts, frontend/src/components/Datensicht.tsx, frontend/src/components/listenGedaechtnis.ts, frontend/src/kraefte/MaterialOrtAngabe.tsx, frontend/src/kraefte/materialOrtWahl.ts, frontend/src/kraefte/useMaterialOrt.ts, frontend/src/kraefte/MaterialAusgabeModal.tsx, frontend/src/kraefte/MaterialMengeModal.tsx, frontend/src/kraefte/kraeftebaumKern.ts, frontend/src/kraefte/MaterialVerdichtung.tsx, frontend/src/kraefte/materialVerdichtungKern.ts, frontend/src/kraefte/MaterialAngabenModal.tsx, frontend/src/kraefte/MaterialAufteilenModal.tsx, frontend/src/kraefte/EntlassenBlock.tsx, frontend/src/kraefte/ruecknahmeSatz.ts, frontend/src/components/InlineAngabe.tsx, frontend/src/components/instrument/Segmentleiste.tsx, frontend/src/pages/uhs/MaterialTab.tsx, frontend/src/kraefte/MaterialAmOrt.tsx, frontend/src/kraefte/MaterialHierherModal.tsx, frontend/src/kraefte/MaterialAdhocDialog.tsx, frontend/src/components/StatusWahl.tsx, frontend/src/theme/statusFarben.ts, frontend/src/stammdaten/demoAuswahl.tsx, frontend/src/components/Erfassung.tsx, frontend/src/einsatz/schreibrecht.ts, src/routes/einsatz_material.rs, crates/lifeline-fachmodule/src/material/mod.rs, crates/lifeline-fachmodule/src/material/disposition_repo.rs, crates/lifeline-fachmodule/src/material/bewegung.rs, crates/lifeline-fachmodule/src/material/ort.rs, crates/lifeline-fachmodule/src/fahrzeug/disposition_repo.rs, frontend/src/kraefte/materialPosten.ts, frontend/src/stammdaten/MaterialFormModal.tsx, migrations/0019_einsatz_material.sql, migrations/0197_material_modell.sql, migrations/0198_material_nachforderung.sql, migrations/0446_material_bewegung.sql, frontend/src/api/nachforderungen.ts, frontend/src/components/aktionsSpalte.tsx, frontend/src/components/useFeldKonflikt.tsx, frontend/src/components/useBemerkungMitAltwert.ts, frontend/src/kraefte/useStatusQuittung.ts, crates/lifeline-fachmodule/src/status_ruecknahme.rs, frontend/src/kraefte/tafel/Fragezeile.tsx, crates/lifeline-fachmodule/src/material/weitergabe.rs, frontend/src/geraet/material/]
---

## Überblick

Das Modul **Material** führt Geräte und Verbrauchsgüter, die im Einsatz sind: Posten aus dem
Materialstamm der Organisation und Ad-hoc-Material ohne Stammeintrag, etwa Spenden oder Material
einer fremden Organisation. Je Posten stehen Bezeichnung, Kategorie, Ort, Menge, Status und
Bemerkung. Ein Gerät steht je Stück im Einsatz, ein Verbrauchsgut mit seiner Menge. Der Ort nennt,
wo der Posten liegt: bei einer Einheit, auf einem Fahrzeug, an einer UHS oder in einem
Bereitstellungsraum, immer an höchstens einem Ort.

Die Führung liest hier, was einsatzbereit, im Einsatz oder ausgefallen ist und wo es liegt.
Das Menü „Weitere Aktionen“ steht am rechten Rand der Tabelle fest, auch wenn sie quer rollt; den
Ort wählt die Auswahl an der Zelle, ohne dass die Tabelle springt. Disponieren und ändern dürfen
Einsatzverwaltung und Führungspersonal.

## Abläufe

### Die ersten Posten in den Einsatz bringen

1. Unter „Kräfte & Mittel“ „Material“ öffnen. Solange noch kein Material im Einsatz ist, steht
   statt der Liste „Noch kein Material im Einsatz“ mit den Wegen, auf denen es hineinkommt, je mit
   der Zahl dessen, was dafür bereitsteht.
2. Einen Weg wählen:
   - **„Aus dem Lager disponieren“** mit der Zahl der verfügbaren Posten im Materialstamm öffnet
     „Material disponieren“.
   - **„Einheit aus Vorlage bilden“** steht, wenn es Einheiten-Vorlagen mit Beladung gibt, und
     öffnet „Einheit bilden“. Die Vorlage bringt ihr Material mit.
   - **„Ad-hoc erfassen“** öffnet die Erfassung ohne Stammeintrag.
3. Sind Nachforderungen zugesagt oder unterwegs, steht darunter ihre Zahl. „Eintreffen buchen“
   führt zu den Nachforderungen. Ohne Schreibrecht stehen die Wege gesperrt, der Grund darunter.

### Die Materialliste lesen

1. Unter „Kräfte & Mittel“ „Material“ öffnen.
2. Die Zeile über der Liste zählt die Posten: „einsatzbereit“, „im Einsatz“ und „Ausfall“.
   „Kräfte“ führt auf die Tafel der Seite „Kräfte“.

   ![Materialliste nach Ort gruppiert, im Kopf „Nach Ort“ gewählt; über der Tabelle „1 Sanitätszug Musterstadt · 1 Betreuungsgruppe · 1 UHS Turnhalle Musterstadt · 2 ohne Ort“, die Spende-Decken mit „30 von 50 übrig“ und „Ausgeben“ in der Spalte „Menge“, je Posten das Menü „Weitere Aktionen“](../bilder/material/material.png)

3. Die Liste ist nach Ort gruppiert: erst die Einheiten in der Folge der Tafel, dann
   Fahrzeuge, Unfallhilfsstellen und Bereitstellungsräume, „ohne Ort“ zuletzt. Über der Tabelle
   steht je Ort die Zahl der Posten, auf schmalen Schirmen über jeder Gruppe. „Nach Status“ im
   Kopf gruppiert nach den Status, „aufgebraucht“ zuletzt; „Nach Ort“ kehrt zurück. Die Wahl
   gilt für diesen Einsatz, bis die Seite verlassen wird.
4. In „Bezeichnung, Kategorie, Ort“ suchen, oder im Kopf der Spalten „Kategorie“, „Ort“, „Status“
   und „Träger“ filtern: das Trichterzeichen öffnet die Werte zum Ankreuzen, „OK“ übernimmt sie.
   Der Filter „Ort“ kennt „ohne Ort“ und jede Einheit, jedes Fahrzeug, jede UHS und jeden
   Bereitstellungsraum der Liste. Der Filter „Status“ kennt zusätzlich „aufgebraucht“. Ein Klick
   auf einen Spaltenkopf sortiert innerhalb der Gruppen nach dieser Spalte, ein zweiter kehrt die
   Folge um. Ist die Liste eingeschränkt, steht darüber „Gefiltert“ mit der Zahl der Treffer und je
   Wert ein Knopf, etwa „Status: defekt“, der genau diesen Filter entfernt; „Filter zurücksetzen“
   leert Suche und Filter. Auf dem Handy stehen Filter und „Sortieren“ als Auswahlfelder über der
   Liste.
5. Auf schmaleren Schirmen, auch am Fükw, sind die Spalten „Kategorie“ und „Träger“ ausgeblendet;
   die Kategorie steht dann gedämpft unter der Bezeichnung. „Spalten“ zeigt, wie viele Spalten
   fehlen, und blendet sie wieder ein. Nach Kategorie filtert dann das Feld „Kategorie“ über der
   Tabelle, nach dem Träger nur, solange seine Spalte in der Liste steht. Eine von Hand
   ausgeblendete Spalte filtert nicht.

### Material aus dem Stamm disponieren

Für Einsatzverwaltung und Führungspersonal:

1. „Material disponieren“ wählen.
2. Unter „Material“ einen Posten wählen und bei einem Verbrauchsgut die „Menge“ eingeben. Bei
   einem Gerät steht die Menge fest auf 1, mit dem Hinweis „Ein Gerät steht je Stück im Einsatz“.
   Ein Gerät mit Bestandsnummer, das schon im Einsatz steht, ist gesperrt und trägt den Zusatz
   „schon im Einsatz“.
3. Unter „Ort“ eine Einheit, ein Fahrzeug, eine UHS oder einen Bereitstellungsraum wählen, oder
   „ohne Ort“ stehen lassen.

   ![Dialog „Material disponieren“ mit der Zeltheizung, einem Gerät: die Menge steht gesperrt auf 1, darunter „Ein Gerät steht je Stück im Einsatz“, im Feld „Ort“ eine Einheit](../bilder/material/material-disponieren.png)

4. „Disponieren“ wählen, oder „Speichern und nächste“ für den nächsten Posten. Der Ort bleibt
   dabei stehen, weil eine Anlieferung meist an einen Ort geht.

### Ad-hoc-Material erfassen

Für Einsatzverwaltung und Führungspersonal, wenn ein Posten nicht im Materialstamm steht:

1. „Ad-hoc-Material“ wählen.
2. „Bezeichnung“ und „Menge“ eingeben. Unter „Art“ steht bei Menge 1 „Gerät“, ab Menge 2
   „Verbrauchsgut“; eine eigene Wahl bleibt stehen, auch wenn sich die Menge danach ändert.
   „Gerät“ setzt die Menge auf 1 und sperrt sie.
3. Bei Bedarf „Kategorie“ eingeben und unter „Weitere Angaben“ „Trägerorganisation“,
   „Bestandsnummer“ und „Ort“.

   ![Dialog „Ad-hoc-Material ohne Stammeintrag“ mit Sandsäcken, Menge 200, Art „Verbrauchsgut“ und Kategorie](../bilder/material/adhoc-material.png)

4. „Disponieren“ wählen. Mit „Speichern und nächste“ und „Werte behalten“ bleiben Kategorie und
   Trägerorganisation für den nächsten Posten stehen.

Ad-hoc-Posten tragen in der Liste die Marke „ad-hoc“. Derselbe Dialog steht an jedem Ort als
„Material erfassen“, dort ohne das Feld „Ort“ (siehe „Material an Einheit, Fahrzeug, UHS und
Bereitstellungsraum“ unten).

### Den Ort ändern

Für Einsatzverwaltung und Führungspersonal:

1. In der Spalte „Ort“ den Ort des Postens wählen, bei einem Posten ohne Ort „ohne Ort“.
2. Den neuen Ort wählen. Die Auswahl bietet „ohne Ort“ zuerst, dann je eine Gruppe
   „Einheiten“, „Fahrzeuge“, „Unfallhilfsstellen“ und „Bereitstellungsräume“; unterstellte
   Einheiten stehen mit ihrem Pfad. Tippen sucht in der Auswahl.
3. „Speichern“ wählen oder Enter drücken. Escape, „Abbrechen“ oder ein Klick daneben lässt den Ort
   unverändert.

Angeboten werden laufende Fahrzeuge sowie geplante und aktive UHS und Bereitstellungsräume. Ein
Ort, der nicht mehr wählbar ist, an dem der Posten aber noch liegt, steht gesperrt vorn in der
Auswahl. Lehnt die App ab, steht der Grund an der Angabe.

### Material ausgeben

Für Einsatzverwaltung und Führungspersonal, wenn von einem Verbrauchsgut etwas ausgeht, etwa Decken
an Betroffene:

1. In der Spalte „Menge“ „Ausgeben“ wählen.
2. Unter „Menge ausgeben“ eintragen, wie viel ausgeht, von 1 bis zum Rest. Darunter steht der
   Stand danach, etwa „Danach 20 von 50 übrig“.

   ![Dialog „Spende-Decken ausgeben“ mit „Menge ausgeben“ 10 und darunter „Danach 20 von 50 übrig“](../bilder/material/material-ausgeben.png)

3. „Ausgeben“ wählen. Die Spalte „Menge“ zeigt den Rest, etwa „20 von 50 übrig“.

Gebucht wird die eingetragene Menge, nicht ein neuer Stand: Geben zwei Arbeitsplätze vom selben
Posten aus, zählen beide Mengen. Ist inzwischen weniger übrig als eingetragen, bucht die App nichts
und nennt im Dialog den Rest, etwa „Nur noch 3 von 50 übrig“. Wer nach einer Netzstörung noch
einmal „Ausgeben“ wählt, bucht nicht doppelt. Ist alles ausgegeben, fehlt „Ausgeben“, und der
Posten heißt „aufgebraucht“. Ein Gerät zeigt in der Spalte „Menge“ nur „1“.

Eine Ausgabe zurücknehmen, etwa bei einer Fehlbuchung oder wenn Decken zurückkommen:

1. In der Zeile des Postens „Weitere Aktionen“ öffnen und „Ausgabe zurücknehmen …“ wählen.
2. Unter „Menge zurücknehmen“ eintragen, wie viel zurückkommt, von 1 bis zur Ausgabe.
3. „Zurücknehmen“ wählen. Wie beim Ausgeben zählt die Menge; ist inzwischen weniger ausgegeben,
   nennt die App den Stand.

Ist nichts ausgegeben, steht der Eintrag gesperrt als „Ausgabe zurücknehmen · nichts
ausgegeben“.

### Menge und Art ändern

Für Einsatzverwaltung und Führungspersonal:

1. Bei einem Verbrauchsgut in der Zeile „Weitere Aktionen“ öffnen und „Menge ändern …“ wählen.
2. Unter „Menge“ die neue Gesamtmenge eintragen, mindestens 1 und nie weniger als die
   ausgegebene Menge, und „Speichern“ wählen.
3. Die Art eines Ad-hoc-Postens wechselt im selben Menü: „Als Gerät führen“ bei einem
   Verbrauchsgut, „Als Verbrauchsgut führen“ bei einem Gerät. Der Wechsel gilt sofort.

Ein Verbrauchsgut wird nur mit Menge 1 und ohne Ausgabe ein Gerät; sonst steht der Eintrag
gesperrt mit dem Grund, etwa „Als Gerät führen · Menge über 1“. Ein Gerät mit „verbraucht“ oder
„Desinfektion nötig“ wird kein Verbrauchsgut: „Als Verbrauchsgut führen · Status verbraucht“.
Ein Posten aus dem Materialstamm hat keine Art-Einträge, seine Art steht im Materialstamm.
Ausnahme ist ein Posten mit der Marke „doppelt“, der als Verbrauchsgut steht: „Als Gerät führen“
macht ihn wieder zu dem einen Stück, mit Menge 1.

### Status und Bemerkung ändern

Für Einsatzverwaltung und Führungspersonal:

1. In der Spalte „Status“ einen Status wählen. Ein Gerät kennt einsatzbereit, im Einsatz, defekt,
   verbraucht und Desinfektion nötig, ein Verbrauchsgut einsatzbereit, im Einsatz und defekt.
   Unten erscheint kurz „Trage: einsatzbereit → defekt · Rückgängig“, auch beim Status an einem
   Ort. „Rückgängig“ stellt den Status davor her, direkt danach (höchstens zehn Minuten), nur für
   die Person, die gewechselt hat, und nur, solange seitdem niemand Status, Menge oder Art
   geändert und der Posten nicht aufgeteilt wurde.
2. In der Spalte „Bemerkung“ „Bemerkung hinzufügen“ wählen und den Text eintragen.

Den Status eines Postens an einer Einheit setzt auch ihr Arbeitsplatz im Reiter „Material“
(Kapitel [Einheiten](einheiten.md)); dort steht am Hinweis „Desinfektion nötig“ der Knopf
„Desinfektion erfassen“ (Kapitel [Kräfte und Kräfte-Zeitachse](meldebild.md)).

### Angaben eines Ad-hoc-Postens korrigieren

Für Einsatzverwaltung und Führungspersonal, etwa bei einem Tippfehler in der Bezeichnung:

1. In der Zeile des Postens „Weitere Aktionen“ öffnen und „Angaben ändern …“ wählen.
2. „Bezeichnung“, „Kategorie“, „Trägerorganisation“ oder unter „Weitere Angaben“ die
   „Bestandsnummer“ ändern. Ein geleertes Feld löscht die Angabe; die Bezeichnung ist Pflicht.

   ![Dialog „Angaben zu Spende-Decken ändern“ mit Bezeichnung, Kategorie, Trägerorganisation „Kleiderkammer“ und dem eingeklappten Teil „Weitere Angaben“](../bilder/material/angaben-aendern.png)

3. „Speichern“ wählen.

Bei einem Posten aus dem Materialstamm heißt der Eintrag „Angaben ändern · im Stamm pflegen“ und
ist gesperrt: seine Angaben stehen im Materialstamm.

### Einen Posten aufteilen

Für Einsatzverwaltung und Führungspersonal, wenn ein Teil der Menge woanders gebraucht wird:

1. Bei einem Verbrauchsgut in der Zeile „Weitere Aktionen“ öffnen und „Aufteilen …“ wählen.
2. Unter „Menge abteilen“ die Menge für die neue Zeile eingeben, von 1 bis eins unter der
   Menge und höchstens den Rest, der noch nicht ausgegeben ist. Darunter steht das Ergebnis, etwa
   „Danach 30 + 20“.
3. Unter „Ort“ wählen, wohin die neue Zeile kommt. Vorbelegt ist der Ort des Postens; zur Wahl
   stehen dieselben Orte wie in der Spalte „Ort“ und „ohne Ort“.

   ![Dialog „Spende-Decken aufteilen“ mit dem Hinweis „30 von 50 übrig“, „Menge abteilen“ 20, dem Ergebnis „Danach 30 + 20“ und dem Feld „Ort“](../bilder/material/aufteilen.png)

4. „Aufteilen“ wählen. Die neue Zeile steht in der Liste an ihrem Ort, der Rest bleibt am
   bisherigen Ort. Das Einsatztagebuch hält beides in einem Eintrag fest.

Am Ort selbst geht es auch andersherum: An einer Einheit, einem Fahrzeug, einer Unfallhilfsstelle
oder einem Bereitstellungsraum fragt „Material zuordnen …“ bei einem Verbrauchsgut, das sich
aufteilen lässt, zuerst die „Menge hierher“. Eine kleinere als die ganze Menge holt nur diesen Teil.

Bei Menge 1 heißt der Eintrag „Aufteilen · Rest 1“ und ist gesperrt, bei einem aufgebrauchten
Verbrauchsgut „Aufteilen · aufgebraucht“. Ein Gerät hat den Eintrag nicht.

### Material aus dem Einsatz nehmen

Für Einsatzverwaltung und Führungspersonal, wenn ein Posten den Einsatz verlässt:

1. In der Zeile des Postens „Weitere Aktionen“ öffnen und „Aus dem Einsatz nehmen“ wählen, auf
   dem Handy ebenso im Menü der Karte. Eine Rückfrage gibt es nicht.
2. Der Posten verlässt die Liste. Der Hinweis unten bietet einige Sekunden lang „Rückgängig“: Es
   holt den Posten mit Menge, Status und Ort zurück. Nimmt der Ort ihn nicht mehr auf, nennt ihn
   ein Hinweis über der Liste. Danach steht „Rückgängig“ zehn Minuten lang im Block „Aus dem
   Einsatz genommen“ am Posten, daneben die Uhrzeit, bis zu der es geht; der Block klappt dafür
   auf. Das gilt nur für die Person, die ihn herausgenommen hat.
3. Unter der Liste „Aus dem Einsatz genommen“ aufklappen. Dort stehen alle herausgenommenen
   Posten mit Menge und Zeitpunkt.

   ![Aufgeklappter Block „Aus dem Einsatz genommen (1)“ unter der Materialliste mit einem Posten, seiner Menge, dem Zeitpunkt und dem Knopf „Erneut disponieren“](../bilder/material/aus-dem-einsatz.png)

4. Kommt der Posten zurück, „Erneut disponieren“ wählen. Ein Gerät mit Bestandsnummer, das
   inzwischen wieder disponiert ist, kommt so nicht zurück: die Meldung nennt den Grund.

### Eine Fehldisposition stornieren

Für Einsatzverwaltung und Führungspersonal, wenn ein Posten versehentlich disponiert wurde:

1. In der Zeile des Postens „Weitere Aktionen“ öffnen und „Stornieren“ wählen. Liegt der Posten
   an einem Ort, steht dort „Stornieren · zugeordnet“ gesperrt; dann zuerst den Ort lösen oder
   den Posten aus dem Einsatz nehmen.
2. Die Rückfrage „… stornieren?“ mit „Stornieren“ bestätigen.
3. Lehnt die App ab, steht der Grund an der Zeile; der Posten lässt sich dann nur aus dem Einsatz
   nehmen.

## Hintergrund

### Gerät und Verbrauchsgut

Die Art steht am Materialstamm (Kapitel [Stammdaten](stammdaten.md)) und geht beim Disponieren
auf den Posten über; eine spätere Änderung am Stamm ändert disponierte Posten nicht. Ein
Ad-hoc-Posten bekommt die Art aus dem Dialog und wechselt sie über das Zeilenmenü.

- **Gerät:** steht je Stück im Einsatz, mit Menge 1 und einem der fünf Status. Wer zwei Tragen
  braucht, disponiert sie zweimal. Ein Gerät mit Bestandsnummer ist ein bestimmtes Stück und
  steht höchstens einmal im Einsatz; erst wenn es aus dem Einsatz genommen ist, lässt es sich
  wieder disponieren. Der Materialstamm macht ein Material, das in einem laufenden Einsatz
  zweimal oder mit Menge über 1 steht, nicht nachträglich zum Gerät mit Bestandsnummer (Kapitel
  [Stammdaten](stammdaten.md)). Steht ein solches Stück aus älterem Bestand doch zweimal im
  Einsatz oder als Verbrauchsgut mit Menge über 1, tragen seine Zeilen die Marke „doppelt“. Sie
  verschwindet, sobald eine der Zeilen aus dem Einsatz genommen ist oder der Posten als Gerät
  geführt wird.
- **Verbrauchsgut:** steht mit seiner Menge im Einsatz und kennt nur einsatzbereit, im Einsatz und
  defekt. Was davon ausgegeben ist, zeigt die Mengenzelle als Rest, etwa „30 von 50 übrig“;
  ohne Ausgabe steht nur die Menge. Ist
  alles ausgegeben, heißt der Posten „aufgebraucht“, in der Farbe von „verbraucht“; das ist kein
  eigener Status, sondern folgt aus der Ausgabe.

Altbestand: Posten aus der Zeit vor Gerät und Verbrauchsgut wurden einmal ohne Eintrag im
Einsatztagebuch umgestellt; was sich dabei änderte, steht in ihrer Bemerkung nach „Umstellung
Material-Modell:“.

### Ein Ort je Posten

Ein Posten liegt bei einer Einheit, auf einem Fahrzeug, an einer UHS, in einem Bereitstellungsraum
oder „ohne Ort“, nie an zweien zugleich. Ein neuer Ort löst den bisherigen; jede Ortsart wird
auf demselben Weg gespeichert.

### Gleichzeitige Änderungen

Ort und Bemerkung eines Postens werden je für sich gespeichert. Hat ein anderer Arbeitsplatz
**dieselbe** Angabe seit dem Öffnen geändert, fragt die App beim Speichern „Zwischenzeitlich
geändert“ und nennt den neuen Wert: „Meine Änderung übernehmen“ speichert die eigene Eingabe,
„Verwerfen und neu laden“ übernimmt den neuen Stand, Escape lässt die Eingabe offen. Eine Änderung
an der jeweils anderen Angabe löst keine Frage aus. Status, Menge, Ausgabe und Art fragen nicht
nach.

### Material an Einheit, Fahrzeug, UHS und Bereitstellungsraum

Jeder Ort zeigt sein Material selbst, mit Menge, Status und der Zahl der Posten: die Seite einer
Einheit im Paneel „Material“, die Fahrzeugliste unter „Details“ im Block „Beladung“, eine UHS im Bereich
„Material“ (die Zahl steht auch im Kopf der UHS) und ein Bereitstellungsraum in der Sektion „Material“ (Kapitel [Einheiten](einheiten.md),
[Fahrzeuge und FMS](fahrzeuge.md), [Unfallhilfsstellen](unfallhilfsstellen.md),
[Bereitstellungsräume](bereitstellungsraeume.md)). Dort holt „Material zuordnen …“ Posten ohne
Ort und Posten von einem anderen Ort her, der Knopf zum Lösen („Aus Einheit lösen“, „Vom Fahrzeug
lösen“, „Lösen“) setzt den Posten auf „ohne Ort“, und „Ausgeben“ öffnet denselben Dialog wie in der
Liste. Liegt kein Posten am Ort, steht dort nur „Kein Material“ (am Fahrzeug „Keine Beladung“).
Gibt es nichts, was „Material zuordnen …“ herholen könnte, ist die Auswahl gesperrt; daneben steht
„Kein anderes Material“, wenn alles laufende Material schon an diesem Ort liegt, und „Kein
Material im Einsatz“, wenn es noch keines gibt, jeweils mit dem Sprung in die Materialliste. Die
Statusanzeige eines Postens setzt den Status wie die Spalte „Status“ der Liste, mit
denselben Status je Art. „Material erfassen“ legt Ad-hoc-Material an und ordnet es in einem
Schritt diesem Ort zu. Jeder dieser Wege speichert genauso wie die Liste. An einer UHS meldet
„Fehlmenge melden“ fehlendes Material als Nachforderung (Kapitel
[Nachforderungen](nachforderung.md)). Zuordnen, Erfassen, Status, Lösen und Ausgeben verlangen Schreibrecht im Einsatz und die Freigabe des Moduls Material; das
Recht auf das Modul des Orts, etwa Einheiten, genügt dafür nicht. Einheit und UHS zeigen ihr
Material auch ohne diese Freigabe, Fahrzeugliste und Bereitstellungsraum nicht. Was Geräte an
UHS und Bereitstellungsraum mit dem Material ihres Orts tun, steht unter „Material im Feld“.

Endet ein Ort, bleibt der Posten im Einsatz:

- Wird ein Fahrzeug entlassen, steht seine Beladung danach ohne Ort; der Eintrag im
  Einsatztagebuch nennt „Beladung ohne Ort: n Posten“. Ein Fahrzeug mit Beladung lässt sich nicht
  stornieren.
- Wird eine Einheit aufgelöst, steht ihr Material ohne Ort.
- Eine aufgelöste UHS oder ein aufgelöster Bereitstellungsraum nimmt kein Material mehr an;
  Material, das schon dort liegt, bleibt dort und lässt sich lösen. „Material zuordnen …“ und
  „Material erfassen“ sind dort gesperrt, mit dem Grund „UHS aufgelöst“ bzw. „BR aufgelöst“.

### Material im Feld

Gekoppelte Geräte bedienen das Material ihres eigenen Orts, nur dort und nur mit Netz oder
vorgemerkt:

- **UHS-Tablet und UHS-Laptop** entnehmen ein Verbrauchsgut und legen es zurück, setzen den Status
  eines Geräts und melden Nachschub oder einen Ausfall (Kapitel [UHS-Tablet und
  UHS-Laptop](geraet-uhs.md)).
- **Das Tablet eines Bereitstellungsraums** entnimmt und legt zurück wie das UHS-Tablet, setzt den
  Status eines Geräts und gibt Material an eine Einheit im Raum weiter (Kapitel
  [Bereitstellungsraum am Gerät](geraet-bereitstellungsraum.md)).

Zuordnen, Lösen, Erfassen, Aufteilen, Menge und Angaben ändern, aus dem Einsatz nehmen und
stornieren bleiben der Führungsstelle.

Entnehmen am Gerät ist dasselbe wie „Ausgeben“ in der Liste, Zurücklegen dasselbe wie „Ausgabe
zurücknehmen“: Gebucht wird die Menge, nicht ein neuer Stand. Was ein Gerät entnimmt, steht sofort
im Rest der Liste, und eine Ausgabe am Arbeitsplatz zur selben Zeit geht nicht verloren. Ein Gerät
ohne Netz merkt Entnehmen und Zurücklegen vor und bucht sie später mit ihrer Erfassungszeit; ist
dann weniger übrig, lehnt die App die Buchung ab, und das Gerät nennt sie. Den Status eines Geräts
setzt ein UHS-Gerät nur mit Netz; „Rückgängig“ danach nimmt den Wechsel zurück, solange die
genannte Uhrzeit nicht vorbei ist.

Weitergeben am Bereitstellungsraum ist ein Ortswechsel zu einer Einheit, die im Raum steht: Geht
die ganze Menge, wechselt der Posten den Ort, sonst wird er aufgeteilt, und der weitergegebene Teil
steht als eigene Zeile bei der Einheit. Ein Gerät wandert ganz.

An den Geräten trägt ein Verbrauchsgut, von dem höchstens ein Fünftel übrig ist, die Marke
„knapp“; die Grenze ist fest. Fehlt etwas, meldet das Gerät es als Meldung an die Einsatzleitung,
nie als Nachforderung: Nachfordern bleibt eine Entscheidung der Führung (Kapitel
[Nachforderungen](nachforderung.md)).

### Zählung

Die Zeile über der Liste zählt Posten, nicht Mengen, und immer die ganze Liste, auch wenn ein Filter
gesetzt ist. „Ausfall“ fasst defekt, verbraucht, Desinfektion nötig und aufgebraucht zusammen; ein
teilweise ausgegebenes Verbrauchsgut zählt nach seinem Status. Nur die Ausfall-Zahl ist
farbig, und nur, wenn sie über null liegt. Auf der Tafel der Seite „Kräfte“ nennt die Karte einer Einheit den Ausfall
ihres Materials nach derselben Regel als Hinweis; Material zählt dort nicht in die Stärke, die nur
das Personal zählt (Kapitel [Kräfte und Kräfte-Zeitachse](meldebild.md)).

### Mehrere Posten derselben Art

Derselbe Stammposten lässt sich mehrmals disponieren, jeweils als eigene Zeile mit eigener Menge und
eigenem Status. Aufteilen macht aus einer Zeile zwei: Die neue Zeile übernimmt Art, Status,
Bemerkung, Ort und den Zeitpunkt der Disposition oder steht an dem im Dialog gewählten Ort, die
Ausgangszeile behält den Rest der Menge.
Abgeteilt wird nur, was noch nicht ausgegeben ist; die Ausgabe bleibt an der Ausgangszeile, die neue
Zeile beginnt ohne Ausgabe. Die
Auswahl beim Disponieren bietet den Materialstamm an, soweit er in Dienst steht; Demo-Posten stehen
in einer eigenen Gruppe am Ende.

### Material aus einer Nachforderung

Material, das auf eine Nachforderung hin eingetroffen ist, legt man an ihrer Karte mit „Als
Material übernehmen“ an (Kapitel [Nachforderungen](nachforderung.md)). Es steht dann als
Ad-hoc-Posten in der Liste und trägt unter der Bezeichnung den Verweis „aus Nachforderung: 3
Tauchpumpen für Keller Hauptstraße“. Der Verweis öffnet die Nachforderungen in der Ansicht
„Abgeschlossen“ und hebt die Karte hervor. Wer das Modul Nachforderungen nicht sieht, liest nur
„aus Nachforderung #4“, ohne Link.

Der Posten verhält sich wie jeder andere: Ort, Menge, Status und Angaben lassen sich ändern.
Aufgeteilt verweisen beide Teile auf die Nachforderung; storniert oder aus dem Einsatz genommen
behält er den Verweis. Der Eintrag im Einsatztagebuch beim Übernehmen nennt die Herkunft (Abschnitt
„Einsatztagebuch“). Gehört der Posten zu einer anderen oder zu keiner Nachforderung, löst „Von
Nachforderung lösen“ unter „Weitere Aktionen“ nur den Verweis; der Posten bleibt mit Menge, Ort und
Status in der Liste (Ablauf im Kapitel [Nachforderungen](nachforderung.md)).

### Status

Ein disponierter Posten beginnt mit „einsatzbereit“. Die fünf Statuswerte sind fest und gelten für
jede Organisation; „verbraucht“ und „Desinfektion nötig“ gibt es nur für Geräte.

### Aus dem Einsatz nehmen und Stornieren

Aus dem Einsatz nehmen ist der Normalweg: Der Posten verlässt seinen Ort. In
Auswahllisten, auf der Seite „Kräfte“ und in der UHS zählt er nicht mehr; der Block „Aus dem Einsatz
genommen“ unter der Liste führt ihn weiter, ebenso derselbe Block unter der Tafel und die Übernahme der
Kräfte in einen Lagebericht. Erneut disponiert, steht er wieder in der Liste, mit
derselben Menge und demselben Status, aber ohne Ort. „Material disponieren“
legt dagegen immer eine neue Zeile an.

„Rückgängig“ direkt nach dem Herausnehmen holt den Posten zurück, wie er war: dieselbe Menge,
derselbe Status, derselbe Ort und dieselbe Dispositionszeit. Stornieren lässt er sich danach nicht
mehr, und das Einsatztagebuch behält das Herausnehmen. Ist die Einheit inzwischen aufgelöst, das
Fahrzeug entlassen oder die UHS oder der Bereitstellungsraum nicht mehr aktiv, kommt der Posten ohne
Ort zurück; der Hinweis über der Liste und das Einsatztagebuch nennen den Ort. Das
gelingt nur der Person, die herausgenommen hat, und nur in den ersten zehn Minuten. Ein Gerät mit
Bestandsnummer, das inzwischen neu disponiert ist, kommt so nicht zurück; die Meldung nennt den
Grund. Danach führt nur „Erneut disponieren“ zurück.

Stornieren korrigiert eine Fehldisposition und lässt keine Spur. Es geht nur in den ersten 15
Minuten nach der Disposition und nur, solange der Posten ohne Ort ist. Wer einmal aus dem Einsatz genommen war, lässt sich auch nach dem erneuten Disponieren nicht
mehr stornieren. Ein stornierter Posten erscheint in keiner Liste. Eine durch Aufteilen entstandene
Zeile hat dieselbe Frist wie ihre Ausgangszeile.

An einem herausgenommenen oder stornierten Posten lässt sich nichts mehr ändern: Menge, Status,
Bemerkung, Angaben und Ort setzen sowie aufteilen lehnt die App ab.

### Einsatztagebuch

Disponieren, jede Mengen- und Statusänderung, das Herausnehmen, das erneute Disponieren und das
Stornieren stehen im Einsatztagebuch, mit alter und neuer Menge bzw. altem und neuem Status. Dazu:

- Ort wechseln, auf jedem Weg und für jede Ortsart: „Material «Wolldecke» (×20): Einheit
  «Staffel A» → UHS «Turnhalle»“, beim ersten Ort „ohne Ort → Einheit «Staffel A»“, beim Lösen
  „… → ohne Ort“.
- Ausgeben und zurücknehmen, auch Entnehmen und Zurücklegen am Gerät: „Material «Wolldecke»:
  Ausgabe 0 → 20 (Rest 30 von 50)“.
- Art wechseln: „Material «Wolldecke»: Art Gerät → Verbrauchsgut“.
- Aufteilen: „Material «Wolldecke» aufgeteilt: 50 → 30 + 20“; geht der abgeteilte Teil an einen
  anderen Ort, steht der Wechsel im selben Eintrag: „…, davon 20: Einheit «Staffel A» → UHS
  «Turnhalle»“. Weitergeben am Bereitstellungsraum schreibt denselben Eintrag, bei der ganzen
  Menge den Ortswechsel.
- Angaben ändern: ein Eintrag, der jede geänderte Angabe mit altem und neuem Wert nennt.
- Aus einer Nachforderung übernehmen: der Eintrag des Disponierens mit der Herkunft, etwa
  „Material «Tauchpumpe» (×1) disponiert, Ort Einheit «Rettungsstaffel», aus Nachforderung «3
  Tauchpumpen für Keller Hauptstraße»“.
- Von einer Nachforderung lösen: „Material «Tauchpumpe THW» (×1) von Nachforderung «3 Tauchpumpen
  für Keller Hauptstraße» gelöst“.
- Rückgängig nach dem Herausnehmen: „Material «Wolldecke» (×20): Herausnahme zurückgenommen, Ort
  Einheit «Staffel A»“, ohne Ort „…, ohne Einheit «Staffel A» (inzwischen aufgelöst)“.

Eine Bemerkung ändert das Einsatztagebuch nicht.

### Filter und Sortierung bleiben stehen

Suche, Filter und Sortierung stehen in der Adresse der Seite. Zurück aus einem anderen Modul, Neuladen und ein
weitergegebener Link zeigen dieselbe Liste. Wer die Liste später über das Modulpanel wieder öffnet,
findet die Einschränkung vom letzten Mal, bis zur Abmeldung. Welche Spalten ausgeblendet sind,
merkt sich das Gerät.

Ein Sprung auf einen bestimmten Posten, etwa aus einer Nachforderung, öffnet die Liste ohne die
Einschränkung vom letzten Mal, damit der Posten sicher dasteht; beim nächsten Öffnen über das
Modulpanel gilt sie wieder. Verbirgt die Einschränkung der gerade offenen Liste das Ziel, steht
darüber „‹Bezeichnung› ist vom Filter verborgen“; „‹Bezeichnung› zeigen“ setzt Suche und Filter
zurück und führt an die Zeile.

### Rechte und ohne Netz

Lesen darf, wer das Modul Material sieht. Disponieren, ändern, aufteilen, aus dem Einsatz nehmen und
stornieren dürfen Einsatzverwaltung und Führungspersonal, solange der Einsatz läuft (Kapitel
[Rechte im Einsatz](rechte-im-einsatz.md)). Der Ort gehört dem Material: Wer Material ändern
darf, setzt jede Ortsart, auch eine Einheit ohne Recht auf das Modul Einheiten. Wer ein Modul
nicht sieht, liest an seiner Stelle „zugeordnet“, und die Auswahl bietet diese Ortsart nicht an.
Ohne Schreibrecht führt der Name des Orts in sein Modul.
Ohne Netz bleibt die Liste mit dem zuletzt geladenen Stand lesbar; ändern lässt sich nichts (Kapitel
[Ohne Netz](ohne-netz.md)).
