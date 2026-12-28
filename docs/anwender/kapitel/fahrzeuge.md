---
titel: Fahrzeuge und FMS
gruppen: [fuehrung]
reihenfolge: 230
quellen: [frontend/src/lebenslinie/kraefte/EinheitAkte.tsx, frontend/src/lebenslinie/kraefte/AkteBesatzung.tsx, frontend/src/lebenslinie/kraefte/FahrzeugStatus.tsx, frontend/src/lebenslinie/kraefte/useRueckwege.ts, frontend/src/components/anlegenInAuswahl.tsx, frontend/src/components/useHoldGeloest.ts, frontend/src/pages/FahrzeugePage.tsx, frontend/src/kraefte/ErwartetBlock.tsx, frontend/src/components/Datensicht.tsx, frontend/src/components/listenGedaechtnis.ts, frontend/src/kraefte/MaterialAmOrt.tsx, frontend/src/kraefte/MaterialHierherModal.tsx, frontend/src/kraefte/EinheitAngabe.tsx, frontend/src/kraefte/FahrzeugAngabenDialog.tsx, frontend/src/kraefte/EigeneEinheitDialog.tsx, frontend/src/kraefte/eigeneEinheit.ts, frontend/src/kraefte/BesatzungUebernehmenDialog.tsx, frontend/src/kraefte/besatzungVorschlag.ts, frontend/src/kraefte/AdhocFahrzeugFelder.tsx, frontend/src/kraefte/kraeftebaumKern.ts, frontend/src/api/eingabegrenzen.ts, crates/lifeline-fachmodule/src/einheit/mitglied_repo.rs, src/routes/einsatz_einheit.rs, crates/lifeline-fachmodule/src/fahrzeug/mod.rs, frontend/src/kraefte/FahrzeugeDisponierenModal.tsx, frontend/src/kraefte/EntlassenBlock.tsx, frontend/src/kraefte/FmsTableau.tsx, frontend/src/kraefte/fmsTableauKern.ts, frontend/src/kraefte/meldebildRaster.ts, frontend/src/einsatz/sprungmarken.ts, frontend/src/components/Erfassung.tsx, frontend/src/einsatz/schreibrecht.ts, frontend/src/stammdaten/StatusKatalogTab.tsx, crates/lifeline-fachmodule/src/zeitachse/repo.rs, src/routes/einsatz_fahrzeug.rs, crates/lifeline-fachmodule/src/fahrzeug/disposition_repo.rs, crates/lifeline-fachmodule/src/fahrzeug/besatzung_repo.rs, crates/lifeline-fachmodule/src/kraefte_disposition.rs, crates/lifeline-fachmodule/src/entlassung.rs, crates/lifeline-fachmodule/src/bereitstellungsraum/belegung_repo.rs, crates/lifeline-kern/src/katalog.rs, frontend/src/components/SpaltenSchalter.tsx, frontend/src/components/InlineAngabe.tsx, frontend/src/components/KennungMitZusatz.tsx, frontend/src/components/useFeldKonflikt.tsx, frontend/src/components/useBemerkungMitAltwert.ts, frontend/src/components/FilterKnopf.tsx, frontend/src/kraefte/useStatusQuittung.ts, frontend/src/kraefte/useFahrzeugStatusWechsel.ts, crates/lifeline-fachmodule/src/status_ruecknahme.rs, frontend/src/components/StatusWahl.tsx, frontend/src/kraefte/OrtungKoppelnDialog.tsx, frontend/src/api/ortung.ts, src/routes/ortung.rs, crates/lifeline-fachmodule/src/ortung/kopplung.rs, crates/lifeline-fachmodule/src/ortung/uebernahme.rs, crates/lifeline-fachmodule/src/ortung/fern.rs, crates/lifeline-fachmodule/src/instanz/spiegel/fuehrung.rs, crates/lifeline-fachmodule/src/instanz/spiegel/abgleich.rs, frontend/src/components/SeitenAnfang.tsx, frontend/src/kraefte/useAnfangsWege.ts]
---

## Überblick

Das Modul **Fahrzeuge** führt alle Fahrzeuge, die im Einsatz disponiert sind, aus dem Fahrzeugstamm
der Organisation oder ad hoc erfasst. Je Fahrzeug stehen Funkrufname, Einheit, FMS-Status und
Besatzung. Der Typ steht ab 1600 px Fensterbreite in einer eigenen Spalte, darunter unter dem
Funkrufnamen; wer die Spalte „Typ“ selbst ein- oder ausblendet, findet ihn immer genau an einer
der beiden Stellen. Abschnitt, „Seit“ (wann der Status gesetzt wurde), Kennzeichen und Träger
stehen erst ab 1600 px in der Liste, darunter lassen sie sich wie die Bemerkung unter „Spalten“
einblenden. Der Knopf heißt „Spalten“, solange niemand selbst etwas ein- oder ausgeblendet hat;
danach nennt er, wie viele Spalten verborgen sind. Am rechten Rand der Tabelle steht das Menü
„Weitere Aktionen“ fest, auch wenn die Tabelle quer rollt. Ist das Modul Einheiten im Einsatz
nicht freigegeben, fehlen Einheit und Abschnitt.

Zwei Ansichten zeigen dieselben Fahrzeuge: die **Liste** zum Pflegen und Vergleichen und das
**FMS-Tableau** als Überblick über die ganze Flotte, in dem sich der Status mit einem Klick oder
einer Ziffer setzen lässt. Disponieren, Status setzen, die Einheit wählen, Besatzung zuordnen und
entlassen dürfen Einsatzverwaltung und Führungspersonal.

## Abläufe

### Die ersten Fahrzeuge in den Einsatz bringen

1. Unter „Kräfte & Mittel“ „Fahrzeuge“ öffnen. Solange noch kein Fahrzeug im Einsatz ist, steht
   in der Liste und im „FMS-Tableau“ „Noch keine Fahrzeuge im Einsatz“ mit den Wegen, auf denen
   sie hineinkommen, je mit der Zahl dessen, was dafür bereitsteht.
2. Einen Weg wählen:
   - **„Aus dem Bestand disponieren“** mit der Zahl der verfügbaren Fahrzeuge im Stamm öffnet
     „Fahrzeuge disponieren“ (Ablauf „Fahrzeuge aus dem Stamm disponieren“).
   - **„Einheit aus Vorlage bilden“** steht, wenn es Einheiten-Vorlagen mit Fahrzeugen gibt, und
     öffnet „Einheit bilden“. Die Vorlage bringt ihre Fahrzeuge mit.
   - **„Ad-hoc erfassen“** öffnet „Ad-hoc-Fahrzeug disponieren“.
3. Ohne Schreibrecht stehen die Wege gesperrt, der Grund darunter.

### Die Fahrzeugliste lesen

1. Unter „Kräfte & Mittel“ „Fahrzeuge“ öffnen; oben rechts steht die Ansicht „Liste“.
2. Je Fahrzeug „Einheit“, „Status“ und „Besatzung“ lesen. Die Besatzung steht als Urteil, etwa
   „Besatzung nicht erfasst“ oder „Soll erfüllt“, daneben Ist- und Soll-Stärke. Für
   Einsatzverwaltung und Führungspersonal klappt ein Klick auf „Besatzung nicht erfasst“ die
   „Details“ des Fahrzeugs auf und setzt die Eingabe in „Kraft zur Besatzung …“.

   ![Fahrzeugliste mit Funkrufname und Typ darunter, Einheit, FMS-Status, Besatzung und dem Menü „Weitere Aktionen“ je Fahrzeug, darüber der Knopf „Spalten“](../bilder/fahrzeuge/fahrzeuge.png)

3. In „Funkrufname, Typ, Kennzeichen“ suchen, oder im Kopf der Spalten „Typ“, „Einheit“,
   „Abschnitt“, „Status“ und „Träger“ filtern: das Trichterzeichen öffnet die Werte zum Ankreuzen,
   „OK“ übernimmt sie. Gefiltert wird nur nach Spalten, die in der Liste stehen; fehlen
   „Abschnitt“ und „Träger“ unter 1600 px als Spalte, stehen sie als Felder über der Tabelle. Ein
   Klick auf einen Spaltenkopf sortiert nach dieser Spalte, ein zweiter kehrt die Folge um; die
   Gruppen nach Status bleiben dabei stehen. Ist die Liste eingeschränkt, steht darüber „Gefiltert“
   mit der Zahl der Treffer und je Wert ein Knopf, etwa „Träger: ASB“, der genau diesen Filter
   entfernt; „Filter zurücksetzen“ leert Suche und Filter. Auf dem Handy stehen Ansicht, Filter und
   „Sortieren“ hinter dem Knopf „Filter“ im Kopf der Seite; er nennt die Zahl gewählter Filter,
   etwa „Filter (1)“; „wie geliefert“ in „Sortieren“ stellt die Reihenfolge ohne Sortierung wieder
   her. „Ad-hoc-Fahrzeug“ steht dort im Menü „Weitere Aktionen zu den Fahrzeugen“.
4. Unter der Liste, in beiden Ansichten, steht der Block „Erwartet“, solange eine Nachforderung
   zugesagt oder unterwegs ist und ihre Zusage Rufnamen nennt: je Rufname eine Zeile mit Art,
   Stufe, erwartetem Eintreffen und Ziel, getrennt von den disponierten Fahrzeugen. Ein Klick auf
   den Rufnamen öffnet die Nachforderung; „Eintreffen buchen“ bucht das Eintreffen (Kapitel
   [Kräfte und Kräfte-Zeitachse](meldebild.md), „Erwartete Kräfte sehen und ihr Eintreffen buchen“). Was dort
   steht, zählt nicht in Liste, Filter oder Stärke.

### Fahrzeuge aus dem Stamm disponieren

Für Einsatzverwaltung und Führungspersonal, für ein Fahrzeug oder mehrere:

1. „Fahrzeuge disponieren“ wählen.
2. Unter „Fahrzeuge“ ein oder mehrere Fahrzeuge aus dem Stamm wählen. Die Suche findet
   Funkrufname, Typ, Kennzeichen und Träger.
3. Bei Bedarf unter „In Einheit“ die Einheit wählen, zu der die Fahrzeuge gehören.

   ![Dialog „Fahrzeuge disponieren“ mit zwei gewählten Fahrzeugen, der Einheit „Sanitätszug Musterstadt“ und den Knöpfen „Speichern und nächste“ und „Disponieren“](../bilder/fahrzeuge/fahrzeuge-disponieren.png)

4. „Disponieren“ wählen, oder „Speichern und nächste“ für die nächste Einheit; mit „Werte
   behalten“ bleibt die Einheit stehen.
5. Lässt sich ein Fahrzeug nicht disponieren, nimmt die App keines der gewählten auf und nennt
   unter der Auswahl den Grund je Fahrzeug. „Abgelehnte abwählen“ nimmt sie aus der Auswahl.

### Ein Ad-hoc-Fahrzeug disponieren

Für Einsatzverwaltung und Führungspersonal, wenn ein Fahrzeug nicht im Stamm steht, etwa ein
Fahrzeug einer Nachbarwehr:

1. „Ad-hoc-Fahrzeug“ wählen.
2. „Funkrufname“ eingeben, bei Bedarf „Fahrzeugtyp“, „Trägerorganisation“, „Kennzeichen“ und unter
   „Weitere Angaben“ die „OPTA“.
3. „Disponieren“ wählen. Mit „Speichern und nächste“ und „Werte behalten“ bleiben Trägerorganisation
   und Fahrzeugtyp für das nächste Fahrzeug stehen.

### Die Einheit eines Fahrzeugs ändern

Für Einsatzverwaltung und Führungspersonal, wenn das Modul Einheiten freigegeben ist:

1. In der Zeile des Fahrzeugs unter „Einheit“ „Einheit eintragen“ wählen, oder bei einer schon
   zugeordneten Einheit den Stift „Einheit bearbeiten“ neben ihrem Namen; der Name selbst führt zur
   Einheit. Die Auswahl öffnet an der Zelle; die Tabelle bleibt stehen.
2. Die Einheit wählen. Die Auswahl ist nach Abschnitt gegliedert, unterstellte Einheiten stehen
   mit ihrem Pfad, etwa „Sanitätszug Musterstadt › Rettungsstaffel“. Mit dem Kreuz im Feld wird die
   Einheit geleert. Gibt es die Einheit noch nicht, ihren Namen tippen und „„‹Name›“ als Einheit
   anlegen“ wählen; sie entsteht mit diesem Namen und ist gewählt.
3. „Speichern“ wählen. Der Abschnitt daneben folgt der neuen Einheit; lehnt die App ab, steht der
   Grund am Feld.

### Ein Fahrzeug als eigene Einheit führen

Für Einsatzverwaltung und Führungspersonal, wenn das Modul Einheiten freigegeben ist und ein Fahrzeug
allein fährt, etwa ein RTW einer Nachbarwache:

1. In der Zeile des Fahrzeugs „Weitere Aktionen“ öffnen und „Als eigene Einheit führen …“ wählen.
   Der Eintrag steht nur bei einem Fahrzeug ohne Einheit.
2. „Name“ prüfen; vorbelegt ist der Funkrufname. Unter „Typ“ steht ein Einheitentyp nur dann
   schon, wenn genau ein Typ dieselbe Soll-Stärke hat wie das Fahrzeug. Bei Bedarf den „Abschnitt“
   wählen.
3. Unter den Feldern steht „Besatzung: …“ mit den Personen, die mit dem Fahrzeug in die Einheit
   kommen.

   ![Dialog „Nachbarstadt 44/1 als eigene Einheit führen“ mit Name, Typ und Abschnitt, darunter „Besatzung: Jonas Nachbar, Mia Nachbar“ und dem Knopf „Einheit bilden“](../bilder/fahrzeuge/eigene-einheit.png)

4. „Einheit bilden“ wählen. Die Liste bleibt stehen, in der Spalte „Einheit“ steht die neue
   Einheit. Lehnt die App ab, steht der Grund im Dialog, etwa wenn das Fahrzeug inzwischen einer
   anderen Einheit angehört.

### Angaben eines Ad-hoc-Fahrzeugs ändern

Für Einsatzverwaltung und Führungspersonal, etwa bei einem Tippfehler im Funkrufnamen:

1. In der Zeile des Fahrzeugs „Weitere Aktionen“ öffnen und „Angaben ändern …“ wählen.
2. „Funkrufname“, „Fahrzeugtyp“ oder „Trägerorganisation“ ändern; „Kennzeichen“ und „OPTA“ stehen
   unter „Weitere Angaben“, dessen Kopf die eingetragenen Werte nennt.

   ![Dialog „Angaben zu … ändern“ mit Funkrufname, Fahrzeugtyp und Trägerorganisation, darunter „Weitere Angaben“ mit Kennzeichen](../bilder/fahrzeuge/angaben-aendern.png)

3. „Speichern“ wählen. Ohne Änderung schließt der Dialog, ohne etwas zu schreiben.

Bei einem Fahrzeug aus dem Stamm steht der Eintrag gesperrt als „Angaben ändern · aus dem Stamm“;
wer die Stammdaten der Organisation pflegen darf, springt mit „Im Stamm ändern ›“ zum Fahrzeug im
Stamm.

### Den FMS-Status im Tableau setzen

Für Einsatzverwaltung und Führungspersonal:

1. In „Fahrzeuge“ die Ansicht „FMS-Tableau“ wählen, oder in der Seitenleiste „FMS-Tableau“.
2. Die Kacheln stehen nach Abschnitt und Einheit geordnet, nie nach Status. Jede nennt groß den
   Funkrufname, darunter Fahrzeugtyp und Einheit, „seit“ wann der Status gilt und darunter den
   Status als großen Block mit der FMS-Ziffer, lesbar auch aus einem Meter Abstand. Eine
   unterstellte Einheit ohne eigenen Abschnitt steht im Abschnitt ihrer Über-Einheit.

   ![FMS-Tableau mit den Abschnitten Betreuung, Sanitätsdienst, UHS Turnhalle und „Ohne Abschnitt“; je Fahrzeug eine Kachel mit großem Funkrufnamen, Typ und Einheit und einem großen Statusblock mit der FMS-Ziffer](../bilder/fahrzeuge/fms-tableau.png)

3. Den Statusblock einer Kachel anklicken und den neuen Status wählen. Das Menü nennt oben den
   Funkrufnamen. Schneller mit der Tastatur: mit der Tabulatortaste auf die Kachel gehen und die
   FMS-Ziffer tippen, etwa „4“ für „S4 · Am Einsatzort“.
4. Unten erscheint kurz „85-1: S2 → S4 · Rückgängig“. War es das falsche Fahrzeug oder der falsche
   Status, „Rückgängig“ wählen: Das Fahrzeug steht wieder auf dem Status davor, mit seiner alten
   „seit“-Zeit, und ein Ereignis der Kräfte-Zeitachse aus dem Wechsel ist gestrichen. Das geht nur
   direkt danach (höchstens zehn Minuten), nur für die Person, die gewechselt hat, und nur, solange
   niemand den Status inzwischen wieder geändert hat; sonst meldet der Hinweis „Nicht mehr
   zurückzunehmen, inzwischen geändert“.
5. Hat jemand anderes den Status geändert, während man selbst einen wählt, fragt die App in Tableau
   und Liste „Zwischenzeitlich geändert“ und nennt den neuen Status. „Meine Änderung übernehmen“
   setzt den eigenen, „Verwerfen und neu laden“ lässt den anderen stehen. Haben beide denselben
   Status gewählt, kommt keine Frage.

In der Liste und in der Einheit setzt die Spalte „Status“ den Status auf dieselbe Weise, mit
derselben Rückmeldung. Wer den Status ändern darf, sieht ihn als Knopf mit Rahmen und Pfeil; ohne
dieses Recht steht er ohne Rahmen da.

### Mit neuer Oberfläche

In Übungen und nur, wo sie eingeschaltet ist (Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)). Status und Besatzung eines Fahrzeugs
stehen dann auch in der Akte seiner Einheit. Für Einsatzverwaltung und Führungspersonal:

1. Unter „Kräfte“ die Einheit des Fahrzeugs wählen. Unter „Fahrzeuge und Besatzung“ steht jedes
   Fahrzeug mit Status, Typ und Besatzung.
2. Den Status am Fahrzeug wählen, etwa „S3 Auf Anfahrt“, und in der Auswahl den neuen antippen. Er
   gilt sofort.

   ![Akte der Rettungsstaffel mit geöffneter Statuswahl für Musterstadt 83-2: alle Status als Tasten, „S3 Auf Anfahrt“ ist gewählt](../bilder/fahrzeuge/neue-oberflaeche.png)

3. War es der falsche, „Zurücknehmen“ wählen. Es steht am Fahrzeug und unten am Rand.
4. „Zuordnen“ öffnet die Suche nach Personen und Fahrzeugen für die Einheit, „Fertig“ schließt sie.
   „Fahrzeug aus der Einheit“ nimmt das Fahrzeug heraus.

Disponieren, FMS-Tableau, Ortung und Entlassen eines Fahrzeugs stehen weiter unter „Fahrzeuge“, wie in
den anderen Abläufen beschrieben.

### Die Besatzung eines Fahrzeugs zuordnen

Für Einsatzverwaltung und Führungspersonal:

1. In der Liste beim Fahrzeug „Details“ aufklappen; bei einem Fahrzeug ohne Besatzung genügt ein
   Klick auf „Besatzung nicht erfasst“. Im Arbeitsplatz einer Einheit setzt der Reiter
   „Besatzung“ Kräfte direkt auf ihre Fahrzeuge (Kapitel [Einheiten](einheiten.md)).
2. Unter „Kraft zur Besatzung …“ eine Person wählen. Sie steht sofort in der Besatzung. Gibt es
   die Person im Einsatz noch nicht, ihren Namen tippen und „„‹Name›“ als Person anlegen“ wählen:
   Sie wird als Ad-hoc-Kraft disponiert und sitzt danach auf dem Fahrzeug. Der Name einer Person
   in der Besatzung führt zu ihrer Ansicht.

   ![Aufgeklappte Besatzung des RTW 83-1 mit „Soll erfüllt“, drei Personen, davon eine mit der Marke „andere Einheit“, und dem Auswahlfeld „Kraft zur Besatzung …“](../bilder/fahrzeuge/besatzung.png)

3. Je Person stehen Position und Funktion. Mit „Vom Fahrzeug lösen“ eine Person wieder von der
   Besatzung lösen; eine Rückfrage gibt es nicht, sie bleibt als Personal im Einsatz. Ihre Zeile
   bleibt als „Gelöst“ an ihrer Stelle, bis Zeiger und Fokus den Block verlassen haben, damit kein
   anderer Knopf unter den Finger rückt. „Rückgängig“ an der Stelle ihrer Funktion oder im Hinweis
   oben setzt sie zurück auf das Fahrzeug. Sitzt sie inzwischen auf einem anderen, bleibt sie dort,
   und der Grund steht an der Zeile.

### Personal der Einheit als Besatzung übernehmen

Für Einsatzverwaltung und Führungspersonal, wenn das Fahrzeug einer Einheit angehört:

1. In der Liste beim Fahrzeug „Details“ aufklappen und „Personal der Einheit übernehmen“ wählen.
   Ist der Knopf gesperrt, steht daneben „keine freien Kräfte der Einheit“: alle Kräfte der
   Einheit sitzen schon auf einem Fahrzeug.
2. Die Liste nennt die Kräfte der Einheit, die auf keinem Fahrzeug sitzen, je mit Position und
   Funktion. Angehakt sind so viele, wie bis zur Soll-Stärke des Fahrzeugs fehlen, je Position;
   der Führer der Einheit steht vorn.

   ![Dialog „Personal der Einheit auf Musterstadt 83-2“ mit den freien Kräften der Rettungsstaffel, zwei davon angehakt, und dem Knopf „Übernehmen“](../bilder/fahrzeuge/personal-uebernehmen.png)

3. Bei Bedarf Häkchen setzen oder entfernen, dann „Übernehmen“ wählen. Alle gewählten Kräfte sitzen
   danach auf dem Fahrzeug, und die Besatzung zeigt Ist- und Soll-Stärke. Wer inzwischen auf ein
   anderes Fahrzeug gesetzt oder entlassen wurde, verschwindet aus der Liste und wird nicht
   übernommen. Lehnt die App eine Person dennoch ab, steht der Grund an ihr und niemand ist
   zugeordnet.

### Material auf ein Fahrzeug laden

Für Einsatzverwaltung und Führungspersonal, wenn das Modul Material freigegeben ist:

1. In der Liste beim Fahrzeug „Details“ aufklappen. Unter der Besatzung steht „Beladung“ mit der
   Zahl der Posten und, falls vorhanden, dem Ausfall, je Posten Menge und Status.

   ![Block „Beladung 2 Posten · 1 Ausfall“ unter der Besatzung: Rettungsdecken mit „6 von 10 übrig“, „Ausgeben“ und dem Menü „⋮“, eine defekte Absaugpumpe mit „Vom Fahrzeug lösen“ und die Auswahl „Material zuordnen …“](../bilder/fahrzeuge/beladung.png)

2. Unter „Material zuordnen …“ einen Posten wählen: unter „Ohne Ort“ die freien Posten, unter „An
   anderem Ort“ Posten, die schon an einem anderen Ort liegen, mit diesem Ort im Eintrag. Der Posten
   steht danach in der Beladung. Bei einem Verbrauchsgut mit Menge ab 2 und Rest fragt ein Dialog
   zuerst die „Menge hierher“, vorbelegt mit der ganzen Menge: „Hierher“ holt den ganzen Posten,
   eine kleinere Menge holt nur diesen Teil, und der Rest bleibt am bisherigen Ort. Der Dialog nennt
   das Ergebnis, etwa „Danach hier 20, Staffel A 30“.
3. Bei einem Verbrauchsgut mit Rest „Ausgeben“ wählen, die „Menge ausgeben“ eingeben und mit
   „Ausgeben“ bestätigen; die Zeile nennt danach den Rest.
4. Mit „Vom Fahrzeug lösen“ einen Posten wieder abladen; bei einem Verbrauchsgut mit Rest steht es
   neben „Ausgeben“ im Menü „⋮“ der Zeile. Er bleibt ohne Ort im Einsatz. Die Zeile
   bleibt als „Gelöst“ an ihrer Stelle, bis Zeiger und Fokus den Bereich verlassen haben, damit kein
   anderer Knopf unter den Finger rückt. „Rückgängig“ in der Zeile oder im Hinweis oben holt den
   Posten zurück, außer er liegt inzwischen an einem anderen Ort.

### Ein Fahrzeug orten

Für Einsatzverwaltung und Führungspersonal, wenn das Gerät im Fahrzeug seine Position an einen
Einwurf-Zugang für Positionen meldet und die Organisation die Ortung freigegeben hat (Einrichtung
im Kapitel [Anbindungen](anbindungen.md)):

1. In der Zeile des Fahrzeugs „Weitere Aktionen“ öffnen und „Ortung koppeln …“ wählen.
2. Im Dialog „Ortung koppeln“ die Kennung wählen. Die Liste nennt den Zugang, die Kennung und
   wann zuletzt eine Position kam; es stehen nur Kennungen aus den letzten 24 Stunden zur Wahl.
   Eine Kennung, die schon an einem Fahrzeug hängt, ist grau.
   Hat die Organisation die Ortung nicht freigegeben (Schalter „Ortung im Einsatz“), nennt der
   Dialog das statt der Liste, und „Koppeln“ bleibt gesperrt. Meldet die Organisation an einen
   Hub (Verbund Hub und ELW), stammen die eigenen Kennungen vom Hub. Ist das ELW direkt mit einem
   anderen ELW gekoppelt, stehen dessen Kennungen mit in derselben Liste. Kennungen einer anderen
   Instanz tragen den Zusatz mit dem Namen dieser Instanz, etwa „· über ELW 2“. Bis sie da sind,
   sagt eine Ladezeile, dass sie geholt werden; antwortet eine Instanz nach 15 Sekunden nicht,
   steht etwa „ELW 2 antwortet gerade nicht“ nur für diese Instanz, die übrigen Kennungen bleiben
   wählbar.
3. „Koppeln“ wählen. Das Fahrzeug trägt die Marke „Ortung“, und liegt schon eine Position der
   Kennung vor, steht sie sofort auf der Lagekarte. Bei einer Kennung einer anderen Instanz kommt
   die Position mit dem Abgleich, also nach wenigen Sekunden.
4. Soll die Ortung enden, in derselben Zeile „Ortung trennen“ wählen. Eine Rückfrage gibt es
   nicht; die letzte Position bleibt stehen.

### Ein Fahrzeug aus dem Einsatz entlassen

Für Einsatzverwaltung und Führungspersonal, wenn ein Fahrzeug den Einsatz verlässt:

1. In der Zeile des Fahrzeugs „Weitere Aktionen“ öffnen und „Entlassen“ wählen, auf dem Handy
   ebenso im Menü der Karte. Eine Rückfrage gibt es nicht.
2. Das Fahrzeug verlässt die Liste und das FMS-Tableau. Der Hinweis unten bietet einige Sekunden
   lang „Rückgängig“: Es holt das Fahrzeug mit Status, Einheit, Besatzung, Bereitstellungsraum,
   Führungsstelle und Beladung zurück. Was inzwischen anders gebunden ist, nennt ein Hinweis über
   der Liste. Danach steht „Rückgängig“ zehn Minuten lang im Block „Entlassen“ am Fahrzeug,
   daneben die Uhrzeit, bis zu der es geht; der Block klappt dafür auf. Das gilt nur für die
   Person, die entlassen hat.
3. Unter der Liste „Entlassen“ aufklappen. Dort stehen alle entlassenen Fahrzeuge mit Typ und
   Zeitpunkt.

   ![Aufgeklappter Block „Entlassen (1)“ unter der Fahrzeugliste mit einem eben entlassenen Fahrzeug, seinem Typ, dem Zeitpunkt und dem Knopf „Rückgängig“ samt der Uhrzeit, bis zu der es geht](../bilder/fahrzeuge/entlassen.png)

4. Kommt das Fahrzeug zurück, „Erneut disponieren“ wählen.

### Eine Fehldisposition stornieren

Für Einsatzverwaltung und Führungspersonal, wenn ein Fahrzeug versehentlich disponiert wurde:

1. In der Zeile des Fahrzeugs „Weitere Aktionen“ öffnen und „Stornieren“ wählen.
2. Die Rückfrage „… stornieren?“ mit „Stornieren“ bestätigen.
3. Lehnt die App ab, steht der Grund an der Zeile; das Fahrzeug lässt sich dann nur entlassen.

## Hintergrund

### Wer zur Auswahl steht

„Fahrzeuge disponieren“ bietet die Fahrzeuge des Fahrzeugstamms an, die in Dienst stehen und noch
nicht im Einsatz sind. Ein entlassenes Fahrzeug fehlt dort; es kommt über „Erneut disponieren“ im
Block „Entlassen“ zurück. Ad-hoc-Fahrzeuge gibt es nur im Einsatz. Ein Absenden nimmt höchstens 50
Fahrzeuge auf und gilt ganz oder gar nicht. Das Feld „In Einheit“ steht nur, wenn das Modul
Einheiten im Einsatz freigegeben ist; Personal und Besatzung bringt das Disponieren eines
Fahrzeugs nicht mit.

### FMS-Status und Ziffern

Die Statuswerte pflegt die Organisation unter „Stammdaten“, „Fahrzeug-Status“ (Kapitel
[Stammdaten](stammdaten.md)). Ein Wert mit „FMS-Anker“
trägt seine Ziffer als Code („S3 · Auf Anfahrt“); nur er lässt sich im Tableau per Ziffer setzen.
Ist eine Ziffer keinem oder mehreren Statuswerten zugeordnet, meldet das Tableau das und ändert
nichts. Mit Strg, ⌘ oder Alt ist eine Ziffer kein Statuswechsel.

### Hinweis „Wieder verfügbar“

Wechselt ein Fahrzeug aus einem gebundenen oder nicht verfügbaren Status in einen verfügbaren,
etwa von „S3 · Auf Anfahrt“ auf „S2 · Frei auf Wache“, bekommen Einsatzleitung und S3 einen Hinweis
„Wieder verfügbar“ mit dem Funkrufnamen, der zum Fahrzeug führt. Wer EL und S3 ist, ergibt die
Funktion in der Mitgliedschaft (für EL zuerst der Einsatzleiter der Führungsstelle); der Hinweis
erreicht nur, wer das Modul Fahrzeuge lesen darf. Ob ein Status verfügbar, gebunden oder nicht verfügbar ist, legt seine
„Kategorie“ unter „Fahrzeug-Status“ fest. Still bleiben ein Wechsel innerhalb einer Kategorie (etwa von S3
auf S4), von einem verfügbaren Status in einen anderen, der erste Status eines Fahrzeugs ohne
vorigen und der eigene Wechsel: wer ein Fahrzeug selbst freimeldet, bekommt keinen Hinweis.

### Besatzung und Einheit

Die Besatzung ist unabhängig von der Einheit: eine Person kann auf einem Fahrzeug sitzen, das zu
einer anderen Einheit gehört; die Marke „andere Einheit“ zeigt das an. Eine Person sitzt höchstens
auf einem Fahrzeug; „Kraft zur Besatzung …“ bietet nur Personen an, die noch auf keinem Fahrzeug
sitzen. Das Soll der Besatzung kommt aus der Stärke im Fahrzeugstamm; ein Ad-hoc-Fahrzeug hat
keines. „Besatzung nicht erfasst“ heißt: keine Person zugeordnet, das Personal läuft dann oft nur
über die Einheit. Einer Einheit wird ein Fahrzeug beim Disponieren aus dem Stamm, in der Spalte
„Einheit“ der Liste oder im Modul [Einheiten](einheiten.md) zugeordnet; alle drei Wege sind
derselbe. Wechselt ein Fahrzeug von einer Einheit in eine andere, sehen beide Einheiten das sofort,
und das Einsatztagebuch nennt die vorige Einheit. Die Besatzung kommt mit: wer auf dem Fahrzeug
sitzt und der vorigen oder keiner Einheit angehört, gehört danach der neuen an, und der Eintrag
nennt diese Personen. Der Einheitsführer der vorigen Einheit bleibt dort, ebenso wer zu einer
dritten Einheit gehört; beide behalten die Marke „andere Einheit“. Dasselbe gilt, wenn ein Fahrzeug
ohne Einheit einer Einheit zugeordnet wird. Dieselbe Einheit noch einmal zu wählen ändert nichts.

### Als eigene Einheit führen

Die neue Einheit trägt das Fahrzeug und als Soll-Stärke die des Fahrzeugs. Mit ihr kommen alle
Personen, die auf dem Fahrzeug sitzen und noch keiner Einheit angehören; wer auf dem Fahrzeug
sitzt, aber zu einer anderen Einheit gehört, bleibt dort und behält die Marke „andere Einheit“.
Einheit, Fahrzeug, Besatzung und Einsatztagebuch entstehen ganz oder gar nicht: gehört das
Fahrzeug inzwischen einer Einheit an oder ist es entlassen, entsteht nichts. Der Name hat höchstens
200 Zeichen. Das Feld „Abschnitt“ steht nur, wenn das Modul Einsatzabschnitte freigegeben ist.

Die Kräfte-Zeitachse der neuen Einheit bleibt zunächst leer, auch wenn das Fahrzeug schon einen
Status hat: ein Eintrag entsteht erst beim nächsten Statuswechsel mit Zeitachsen-Marke oder als
Nachtrag von Hand (Kapitel [Kräfte und Kräfte-Zeitachse](meldebild.md)). Auf der Tafel der Seite „Kräfte“ steht die
Einheit sofort, mit dem Fahrzeug und der Stärke ihrer Besatzung.

### Personal der Einheit übernehmen

Zur Wahl stehen nur Kräfte der Einheit des Fahrzeugs, die auf keinem Fahrzeug sitzen. Die
Vorauswahl zählt je Position (Führer, Unterführer, Mannschaft) die freien Plätze bis zum Soll,
abzüglich der Besatzung, die schon sitzt; eine Kraft ohne Position zählt als Mannschaft. Hat das
Fahrzeug kein Soll, etwa ein Ad-hoc-Fahrzeug, sind alle angehakt. Ein Absenden ordnet höchstens 50
Personen zu und gilt ganz oder gar nicht.

### Beladung

Die Beladung ist das Material, dessen Ort das Fahrzeug ist (Kapitel [Material](material.md)). Sie
steht im Lagebericht der Seite „Kräfte“ unter dem Fahrzeug nach der Besatzung, und ein
ausgefallener Posten darin tönt die Einheit des Fahrzeugs. Ein Posten von einem anderen Ort wird ohne Rückfrage umgehängt; das
Einsatztagebuch nennt den alten und den neuen Ort. Ohne Freigabe des Moduls Material steht der
Block „Beladung“ mit „Modul Material gesperrt“ statt der Posten, und „Material zuordnen …“ und
„Material erfassen“ sind gesperrt.

### Abschnitt

Ein Fahrzeug hat keinen eigenen Abschnitt; die Spalte „Abschnitt“ zeigt den der Einheit, und hat
die Einheit keinen, den ihrer nächsten Über-Einheit mit Abschnitt. Das FMS-Tableau gliedert nach
demselben Abschnitt.

### Filter und Sortierung bleiben stehen

Suche, Filter und Sortierung stehen in der Adresse der Seite. Zurück aus einem anderen Modul, Neuladen und ein
weitergegebener Link zeigen dieselbe Liste. Wer die Liste später über das Modulpanel wieder öffnet,
findet die Einschränkung vom letzten Mal, bis zur Abmeldung. Welche Spalten ausgeblendet sind,
merkt sich das Gerät.

Ein Sprung auf ein bestimmtes Fahrzeug, etwa über seinen Funkrufnamen an einer anderen Stelle,
öffnet die Liste ohne die Einschränkung vom letzten Mal, damit das Fahrzeug sicher dasteht; beim nächsten
Öffnen über das Modulpanel gilt sie wieder. Verbirgt die Einschränkung der gerade offenen Liste das
Ziel, steht darüber „‹Funkrufname› ist vom Filter verborgen“; „‹Funkrufname› zeigen“ setzt Suche
und Filter zurück und führt an die Zeile.

### Angaben aus dem Stamm

Funkrufname, Typ, Kennzeichen, Trägerorganisation und OPTA eines Fahrzeugs aus dem Stamm gehören
dem Fahrzeugstamm der Organisation und lassen sich im Einsatz nicht ändern; die App lehnt das ab.
Im Einsatz änderbar sind sie nur bei einem Ad-hoc-Fahrzeug. Jede Angabe hat höchstens 200 Zeichen,
die Bemerkung höchstens 2.000.

### Gleichzeitige Änderungen

Hat ein anderer Arbeitsplatz die Bemerkung eines Fahrzeugs seit dem Öffnen geändert, fragt die App
beim Speichern „Zwischenzeitlich geändert“ und nennt den neuen Wert: „Meine Änderung übernehmen“
speichert die eigene Eingabe, „Verwerfen und neu laden“ übernimmt den neuen Stand, Escape lässt
die Eingabe offen. Der FMS-Status fragt nicht nach.

### Status der Einheit und Zeitachse

Aus dem Status ihrer Fahrzeuge leitet sich der Status der Einheit auf der Seite „Kräfte“ ab. Trägt ein
Statuswert unter „Fahrzeug-Status“ ein „Zeitachsen-Ereignis“, schreibt der Wechsel auch die
Kräfte-Zeitachse der Einheit, sofern das Fahrzeug zu einer Einheit gehört (Kapitel
[Kräfte und Kräfte-Zeitachse](meldebild.md)). Die mitgelieferten Fahrzeug-Status tragen
keines, weil Organisationen etwa Status 3 und 4 verschieden nutzen; die Organisation setzt es
selbst (Kapitel [Stammdaten](stammdaten.md)).

### Entlassen und Stornieren

Entlassen ist der Normalweg: Das Fahrzeug verlässt seine Einheit, die Führungsstelle und einen
Bereitstellungsraum; seine Besatzung bleibt als Personal im Einsatz, nur ohne Fahrzeug. Seine
Beladung bleibt im Einsatz zurück, ohne Ort; das Einsatztagebuch nennt, wie viele Posten. Aufträge
nennen es weiter als Empfänger. In Stärke, Fragen der Seite „Kräfte“, Lagemonitor, Lagekarte und Auswahllisten
zählt es nicht mehr; der Block „Entlassen“ unter der Liste führt es weiter, ebenso der Block „Entlassen“
unter der Tafel und die Übernahme der Kräfte in einen Lagebericht.

„Rückgängig“ direkt nach dem Entlassen nimmt es zurück, als wäre nichts geschehen: derselbe Status
seit derselben Zeit, dieselbe Einheit, Besatzung, Führungsstelle und Beladung, ein Wiedereintritt in
den Bereitstellungsraum. Was inzwischen anders gebunden ist (eine Person sitzt auf einem anderen
Fahrzeug, die Einheit ist aufgelöst, ein Posten liegt woanders) oder wofür das Recht im Modul
fehlt, bleibt aus; der Hinweis über der Liste und das Einsatztagebuch nennen es. Das gelingt nur
der Person, die entlassen hat, und nur in den ersten zehn Minuten. Danach führt nur „Erneut
disponieren“ zurück: Das Fahrzeug steht wieder in der Liste, mit dem Anfangsstatus wie beim
Disponieren; Besatzung, Einheit und Bereitstellungsraum kommen dabei nicht zurück.

Stornieren korrigiert eine Fehldisposition und lässt keine Spur. Es geht nur in den ersten 15
Minuten nach der Disposition und nur, solange das Fahrzeug noch nichts im Einsatz hat: keinen
Statuswechsel, keine Besatzung, keine Beladung, keine Einheit, keinen Bereitstellungsraum, keine
Führungsstelle, keinen Auftrag. Wer einmal entlassen war, lässt sich auch nach dem erneuten Disponieren nicht mehr
stornieren. Ein storniertes Fahrzeug erscheint in keiner Liste und steht beim nächsten Disponieren
wieder zur Wahl.

An einem entlassenen oder stornierten Fahrzeug lässt sich nichts mehr ändern: Status setzen,
Besatzung zuordnen, einer Einheit, der Führungsstelle oder einem Auftrag zuordnen und einen
Bereitstellungsraum belegen lehnt die App ab.

### Ortung

Die Ortung bewegt den Marker eines Fahrzeugs auf der Lagekarte, solange das Gerät im laufenden
Einsatz an das Fahrzeug gekoppelt ist und die Organisation die Ortung freigegeben hat. Ohne
Kopplung oder ohne Freigabe ändert eine eingehende Position kein Fahrzeug. In einem gespiegelten Einsatz lässt sich nicht koppeln (die App zeigt das Menü dort
nicht, der Server lehnt mit 409 ab). Eine Kennung hängt an höchstens einem Fahrzeug; eine schon
vergebene lehnt der Server ab. Ein erneutes Koppeln desselben Fahrzeugs ersetzt die Kopplung.

- **Wann die Kopplung endet:** mit „Ortung trennen“, dem Entlassen, dem Stornieren, dem Abweisen
  einer unangemeldeten Einheit und dem Abschluss des Einsatzes. „Rückgängig“ direkt nach dem
  Entlassen stellt die Kopplung wieder her, wenn die Ortung noch freigegeben, die Kennung noch frei ist und der Zugang
  noch gilt; sonst bleibt sie aus, und der Hinweis nennt es.
- **Wessen Position gilt:** Die jüngere Position gewinnt. Setzt jemand das Fahrzeug von Hand auf
  der Karte, gilt das mit der Uhrzeit des Setzens, bis eine später gemessene Position des Geräts
  eintrifft. Maßgeblich ist die Uhrzeit der Messung am Gerät; geht dessen Uhr mehr als eine Minute
  vor, zählt stattdessen die Uhrzeit des Servers. Löscht jemand die Position von Hand, setzt die
  nächste sie wieder.
- **Takt:** Je Fahrzeug schreibt die Ortung höchstens alle 15 Sekunden. Kommt eine Position
  früher, folgt die jüngste nach Ablauf.
- **Was gespeichert bleibt:** je Fahrzeug nur die letzte Position, kein Verlauf. Mit dem
  Abschluss des Einsatzes werden die Positionen aus der Ortung gelöscht; von Hand oder von der
  Helfer-App gesetzte bleiben. Die Position geht wie jede Änderung am Fahrzeug an Spiegel-Instanzen des Einsatzes,
  die Kopplung selbst nicht.
- **Freigabe:** Koppeln geht nur, solange der Schalter „Ortung im Einsatz“ der Organisation an
  ist (Verwaltung, „Einstellungen“, „Einsatz-Vorgaben“, Bereich „Ortung“). Ist er aus, kommt auch
  an einem schon gekoppelten Fahrzeug keine Position mehr an.
- **Über den Hub:** Führt das ELW den Einsatz und melden die Geräte an den Hub, wird am ELW
  gekoppelt; das ELW holt die Positionen seiner gekoppelten Kennungen im Abgleich mit dem Hub ab
  (etwa alle 5 Sekunden, solange der Einsatz läuft). Am Hub, der den Einsatz nur spiegelt, lässt
  sich nicht koppeln; die Zeile trägt die Marke „Ortung“, solange die Position aus der Ortung
  stammt und nicht veraltet ist. Die Position wird nicht sofort übernommen, und kommt vom Hub
  nichts mehr (Verbund beendet, Zugang widerrufen, Schalter am Hub aus), wird sie nach fünf
  Minuten „veraltet“; die Kopplung bleibt stehen, bis jemand trennt.
- **Über ein direkt gekoppeltes ELW:** Sind zwei ELW direkt gekoppelt (Kopplung vor Ort), nehmen
  beide Positionen an; ein Gerät meldet an das ELW, dessen Einwurf-Zugang es trägt. Gekoppelt wird
  am ELW, das den Einsatz führt, auch an eine Kennung des anderen ELW (etwa „· über ELW 2“). Die
  Position kommt im Abgleich der beiden ELW, je nachdem, welches den Abgleich ruft, nach etwa 5
  oder etwa 10 Sekunden. Der Schalter „Ortung im Einsatz“ muss an beiden ELW an sein; ist er am
  anderen aus, fehlen dessen Kennungen in der Liste, und an einem schon gekoppelten Fahrzeug kommt
  von dort nichts mehr an. Weitergegeben wird nur, was ein Gerät an das andere ELW selbst meldet,
  nie eine Position, die dieses seinerseits von einem Hub oder einem weiteren ELW bekommen hat.
  Antwortet das andere ELW nicht, etwa weil es einen älteren Stand hat, steht der Hinweis nur für
  dessen Kennungen; die eigenen bleiben wählbar. Für Führungswechsel und Ende gilt dasselbe wie
  über den Hub.
- **Führungsabgabe:** Gibt ein Einsatz die Führung ab, enden seine Kopplungen ohne Eintrag im
  Einsatztagebuch, auch lokale Kopplungen eines Hubs, der an ein ELW abgibt. Die letzte Position
  bleibt stehen und wird veraltet. Beim neuen Führer wird neu gekoppelt.
- **Rechte:** Koppeln und Trennen dürfen wie das Entlassen Einsatzverwaltung und Führungspersonal,
  solange der Einsatz läuft. Wer nur liest, sieht an der Zeile die Marke „Ortung“.

### Einsatztagebuch

Disponieren, jeder Statuswechsel, das Zuordnen und Lösen der Besatzung, das Zuordnen zu einer
Einheit, das Ändern der Angaben eines Ad-hoc-Fahrzeugs (ein Eintrag, der jede Änderung mit altem
und neuem Wert nennt), das Entlassen, seine Rücknahme („Entlassung zurückgenommen“, mit dem, was
ausblieb), das erneute Disponieren und das Stornieren stehen im
Einsatztagebuch. Ebenso das Koppeln der Ortung („Ortung gekoppelt: Funkrufname (Zugang / Kennung)“)
und das Trennen („Ortung getrennt: Funkrufname“), auch wenn es Entlassen, Stornieren oder der
Abschluss bewirken; nur die Führungsabgabe trennt ohne Eintrag (Abschnitt „Ortung“). Mehrere Fahrzeuge aus einem Absenden stehen dort als ein Eintrag mit Zahl,
Einheit und Funkrufnamen. Ebenso steht „Personal der Einheit übernehmen“ als ein Eintrag mit Zahl
und Namen der Kräfte. Ein Fahrzeug als eigene Einheit zu führen schreibt drei Einträge: die
gebildete Einheit, das zugeordnete Fahrzeug und, wenn Personen mitkommen, die mitgekommenen Kräfte.

### Neue Oberfläche

Der Status gehört dem Fahrzeug; einen eigenen hat nur eine Einheit ohne Fahrzeuge. Hat jemand anderes
den Status inzwischen geändert, fragt die App, statt ihn zu überschreiben. Zurücknehmen kann nur, wer
ihn gesetzt hat, zehn Minuten lang und nur, bis die Seite neu geladen oder der Einsatz verlassen wird. Ohne Netz ist der Status
gesperrt.

### Rechte und ohne Netz

Lesen darf, wer das Modul Fahrzeuge sieht; beide Ansichten stehen auch ohne Schreibrecht offen.
Ohne das Modul Personal steht in der Spalte „Besatzung“ und im aufgeklappten Fahrzeug „Modul
Personal gesperrt“ statt einer Besatzung, und die Stärke im Kopf der Seite steht als „—“. Ohne das
Modul Einheiten zeigt das FMS-Tableau die Fahrzeuge ungegliedert mit „Modul Einheiten gesperrt“.
Disponieren, Status setzen, die Einheit wählen, Angaben ändern, Besatzung zuordnen oder aus der
Einheit übernehmen, Ortung koppeln und trennen, entlassen und stornieren dürfen Einsatzverwaltung und Führungspersonal, solange
der Einsatz läuft (Kapitel [Rechte im Einsatz](rechte-im-einsatz.md)). Die Einheit wählen und ein
Fahrzeug als eigene Einheit führen darf nur, wer im Modul Einheiten schreiben darf. Material laden,
abladen und ausgeben verlangt Schreibrecht im Einsatz und die Freigabe des Moduls Material.
Ohne Netz bleibt die Liste mit dem zuletzt geladenen Stand lesbar; ändern lässt sich nichts (Kapitel
[Ohne Netz](ohne-netz.md)).
