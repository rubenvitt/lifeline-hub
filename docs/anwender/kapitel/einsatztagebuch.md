---
titel: Einsatztagebuch
gruppen: [alle, fuehrung]
reihenfolge: 110
quellen: [frontend/src/einsatz/arbeitsmodus.ts, frontend/src/einsatz/EinsatzLayout.tsx, frontend/src/etb/ordnungStore.ts, frontend/src/etb/EtbOrdnungWahl.tsx, frontend/src/offline/useEtbErfassung.ts, frontend/src/huelle/faehigkeiten.ts, frontend/src/etb/EtbBacklinkBadges.tsx, crates/lifeline-einsatz/src/nachforderung/repo.rs, crates/lifeline-einsatz/src/meldung/repo.rs, frontend/src/pages/EtbPage.tsx, frontend/src/etb/Schnellerfassung.tsx, frontend/src/etb/EtbFeldzeile.tsx, frontend/src/components/StammdatenFeld.tsx, frontend/src/stammdaten/vorschlagsquellen.ts, frontend/src/etb/schnellerfassungModell.ts, frontend/src/etb/zeitachseModell.ts, frontend/src/anzeige/zeitParser.ts, frontend/src/etb/RufnameAbfrage.tsx, frontend/src/etb/EtbZeitachse.tsx, frontend/src/etb/zeilenAktionen.ts, frontend/src/etb/BerichtigtMarke.tsx, frontend/src/etb/berichtigung.ts, frontend/src/components/useFunkprotokollLauf.ts, frontend/src/etb/nachOben.ts, frontend/src/components/instrument/Schnellerfassungszeile.tsx, frontend/src/etb/EtbFilterleiste.tsx, frontend/src/anzeige/ZeitraumWahl.tsx, frontend/src/components/instrument/Filterhinweis.tsx, frontend/src/etb/filterMerkmale.ts, frontend/src/anzeige/zeitfenster.ts, frontend/src/etb/EtbLesemarkeBanner.tsx, frontend/src/etb/EtbEintragVorschau.tsx, frontend/src/etb/WiedervorlageModal.tsx, frontend/src/etb/AuftragAusEtbModal.tsx, frontend/src/etb/entwuerfe/EtbEntwurfsTabs.tsx, frontend/src/etb/entwuerfe/entwurfModell.ts, frontend/src/etb/kennungKonflikt.ts, frontend/src/etb/BuchstabierHilfe.tsx, frontend/src/etb/buchstabieren.ts, frontend/src/einsatz/schreibrecht.ts, frontend/src/pages/einstellungen/EinsatzVerhalten.tsx, src/routes/etb.rs, crates/lifeline-einsatz/src/etb/mod.rs, openspec/specs/etb-anhaenge/spec.md, openspec/specs/etb-berichtigung/spec.md, openspec/specs/etb-volltextsuche/spec.md, openspec/specs/meldungseingang/spec.md, openspec/specs/etb-schnellerfassung-tastatur/spec.md, frontend/src/etb/EtbSpaltenzeile.tsx, frontend/src/etb/EtbHandschirmzeile.tsx, frontend/src/etb/EtbVermerke.tsx, frontend/src/etb/vermerke.ts, frontend/src/etb/EtbInhalt.tsx, frontend/src/etb/etbSpalten.ts, frontend/src/etb/EtbSendestatus.tsx, frontend/src/etb/etbKopfKleben.ts, frontend/src/routing/deeplinks.ts, frontend/src/anzeige/ZeitpunktEingabe.tsx, frontend/src/components/AnhangVorschau.tsx, frontend/src/api/anhangFassung.ts, crates/lifeline-einsatz/src/etb/repo.rs, crates/lifeline-einsatz/src/einsatz/effektiv.rs, crates/lifeline-einsatz/src/meldung/korrektur.rs, crates/lifeline-fachmodule/src/auftrag/zeile.rs, crates/lifeline-fachmodule/src/lagebericht/mod.rs, crates/lifeline-fuehrung/src/vorlagendokument/verteiler.rs, crates/lifeline-fachmodule/src/ausgang/lauf.rs, crates/lifeline-fuehrung/src/lagebesprechung/repo.rs, crates/lifeline-fachmodule/src/einsatz/fuehrungsstelle.rs, src/routes/einsatzabschnitt.rs, crates/lifeline-fuehrung/src/betreuung/repo.rs, crates/lifeline-fuehrung/src/abloesung/repo/vorgabe.rs, crates/lifeline-fachmodule/src/dokument/repo.rs, crates/lifeline-fachmodule/src/routen_support.rs, src/routes/helfer.rs, src/routes/leitung_freigabe.rs, frontend/src/components/SeitenAnfang.tsx, crates/lifeline-einsatz/src/uebung/spieler/mod.rs, frontend/src/lebenslinie/etb/, frontend/src/lebenslinie/bausteine/Strom.tsx, frontend/src/lebenslinie/rahmen/etbSicht.ts]
---

## Überblick

Das Einsatztagebuch (ETB) ist die fortlaufende Niederschrift des Einsatzes. Jeder Eintrag trägt
eine laufende Nummer, die Ereigniszeit, einen Typ („Meldung“, „Anordnung“, „Lage“ oder
„Entscheidung“), „Von“ und „An“ sowie den Inhalt. Die Zeitachse liest sich wie ein Funkprotokoll:
der älteste Eintrag steht oben, der neueste unten direkt über der Erfassungsleiste. Wer lieber nach
Ereigniszeit liest, ordnet die Zeitachse um (siehe „Das Tagebuch lesen“).

Ein erfasster Eintrag lässt sich weder ändern noch löschen. Ein Fehler wird mit einer
**Berichtigung** korrigiert: einem neuen Eintrag, der auf den alten verweist. Viele Einträge
entstehen von selbst, etwa aus Meldungen, Aufträgen, Befehlen und Nachforderungen oder als
Systemeintrag (Typ „System“), wenn sich Abschnitte, Einheiten oder Gefahren ändern.

Lesen dürfen alle mit Zugang zum Einsatz. Erfassen und Berichtigen dürfen Einsatzverwaltung,
Führungspersonal und Mitarbeit, solange der Einsatz läuft; die Mitarbeit erfasst nur „Meldung“ und
„Lage“ und berichtigt nur eigene Einträge. Wiedervorlagen und Aufträge aus einem Eintrag bleiben
Einsatzverwaltung und Führungspersonal (siehe [Rechte im Einsatz](rechte-im-einsatz.md)).

## Abläufe

### Das Tagebuch lesen

1. Im Einsatz das Modul „ETB“ öffnen.

   ![ETB beim Öffnen: Seitenkopf mit der Zahl der Einträge, dem Umschalter „Nr.“/„Zeit“ und „alles übertragen“, Filterleiste mit der Zahl je Typ, Zeitachse in Spalten Zeit, Nr. mit Pfeil, Typ, Von → An, Inhalt und Vermerk, unten die Erfassungsleiste](../bilder/einsatztagebuch/zeitachse.png)

2. Die Seite öffnet am Ende: der neueste Eintrag steht über der Erfassungsleiste. Nach oben
   rollen liest zurück; „Ältere laden“ über der Zeitachse holt frühere Einträge. Wer weiter als
   eine Bildschirmhöhe zurückgerollt ist, kommt rechts über der Erfassungsleiste mit „Nach oben“
   in einem Zug zum Anfang mit Filterleiste und „Ältere laden“.
3. Die Zeitachse ordnet nach „Nr.“ (laufende Nummer, die Vorgabe) oder nach „Zeit“
   (Ereigniszeit). Die Wahl steht ab mittlerer Breite im Seitenkopf vor dem Sendestatus als
   „Ordnung der Zeitachse“ mit „Nr.“ und „Zeit“, auf schmalen Bildschirmen im Menü „Weitere“ als
   „Nach Nr. ordnen“ und „Nach Zeit ordnen“. Beim Wechsel lädt die Zeitachse neu und steht wieder am
   Ende. Nach Zeit steht im Kopf zusätzlich „nach Zeit“, und im Spaltenkopf der kompakten Dichte
   trägt die ordnende Spalte den Pfeil ▲, nach Zeit also „Zeit“, nach Nummer „Nr.“. Ein Nachtrag
   und eine Berichtigung stehen nach Zeit an ihrer eigenen Ereigniszeit, nicht an der Stelle ihrer
   Erfassung; die Verweise „berichtigt durch Nr. …“ und „berichtigt Nr. …“ verbinden sie mit dem
   Original. Bei gleicher Zeit entscheidet die Nummer. Noch nicht gesendete Einträge stehen in
   beiden Ordnungen ganz unten. Die Wahl merkt sich das Gerät für alle Einsätze; Druck und
   Archiv-Akte ordnen immer nach Nummer.
4. Mit der Hand „Maus“ auf einem breiten Bildschirm steht jeder Eintrag in einer Zeile
   mit den Spalten „Zeit“, „Nr.“, „Typ“, „Von → An“, „Inhalt“ und „Vermerk“; der Spaltenkopf
   bleibt beim Rollen stehen. Hinter „Von → An“ steht der Meldeweg, etwa „ELW 1 → EL · Funk“; ist
   der Text länger als die Spalte, endet er mit „…“, und der volle Text erscheint beim Zeigen auf
   die Spalte. Sind Von und An dieselbe Stelle, steht dort „Vermerk EL“ statt „EL → EL“.
5. Verweise und Marken stehen in der Spalte „Vermerk“, etwa „Meldung #5 ›“, „Nachtrag · erfasst
   1926“, „berichtigt durch Nr. 231“, „berichtigt Nr. 230“ oder ein Anhang. Passen nicht alle
   hinein, endet die Spalte mit „+2“: „+2“ zeigt alle unter dem Text, „zuklappen“ nimmt sie
   zurück. Alle Vermerke nennt auch das Zeigen auf die Spalte und das Menü „Aktionen zu Eintrag
   …“, aus dem ein Verweis sich öffnen und ein Anhang sich herunterladen lässt.
6. Ein langer Eintrag, etwa ein Lagebericht, steht auf drei Zeilen; „mehr“ zeigt ihn ganz,
   „weniger“ klappt ihn wieder zu. Ein Link auf den Eintrag und eine Volltextsuche, die in seinem
   Text trifft, zeigen ihn ganz.
7. Sind seit dem letzten Besuch Einträge hinzugekommen, trennt eine Linie wie „Neu seit 1304 · 14
   Einträge“ die gesichteten von den neuen. Liegt der zuletzt gesichtete Eintrag nicht im
   geladenen Teil oder ist ein Filter gesetzt, steht derselbe Hinweis über der Zeitachse, mit „Zur
   Marke springen“. „alle als gesichtet markieren“ setzt die Lesemarke auf den neuesten Eintrag.
   Ausgeblendete Systemeinträge zählen dabei nicht als neu. Nach Zeit gibt es diese Linie nicht:
   dort trägt jede ungelesene Zeile eines anderen Verfassers die Marke „Neu“, wo sie auch steht, und
   zwar nur, solange eine Lesemarke gesetzt ist. Eine Zeile mit „Neu“ fasst die Zeitachse nie mit
   anderen Systemeinträgen zusammen. „Zur Marke springen“ führt dort zur ersten ungelesenen Zeile
   im geladenen Teil; steht keine darin, führt es wie nach Nummer zum zuletzt gesichteten Eintrag.
8. Kommen neue Einträge an, während die Seite am Ende steht, erscheinen sie unten und die Seite
   läuft mit. Wer hochgerollt hat oder ein Menü in der Zeitachse offen hat, sieht stattdessen
   unten „3 neue Einträge“; „anzeigen“ fügt sie ein und rollt ans Ende. Was auf diesem Gerät
   gesendet wird, erscheint immer sofort; Einträge desselben Kontos von einem anderen Gerät zählen
   wie fremde zu den neuen. Nach Zeit gilt das nur für Einträge am Ende. Kommt, während die Seite
   am Ende steht, ein Nachtrag mit früher Ereigniszeit von einem anderen Gerät hinzu und liegt
   weiter oben, als die Zeitachse zeigt, bleibt die Seite am Ende stehen, und unten steht der
   Hinweis „1 Nachtrag weiter oben“ bzw. „2 Nachträge weiter oben“ mit „zeigen“; „zeigen“ rollt
   zur obersten neuen Zeile. Wie bei den neuen Einträgen zählt dabei ein Eintrag desselben Kontos
   von einem anderen Gerät mit; nur was schon als gesichtet markiert ist, meldet sich nicht. Der
   Hinweis steht an der Stelle von „3 neue Einträge“: Werden neue Einträge zurückgehalten, steht
   dieser, und ein Nachtrag zählt zu ihnen. Ein auf diesem Gerät erfasster Eintrag mit früher
   Ereigniszeit wird an seiner Stelle hervorgehoben, statt ans Ende zu rollen.

Wer einen Eintrag geschrieben hat, erscheint beim Zeigen auf die Zeile und im Menü „Aktionen zu
Eintrag …“ als „Verfasser: …“; die Zeile selbst bleibt einzeilig. Ein berichtigter Eintrag steht
durchgestrichen da, lesbar wie zuvor. Mit den Händen „Finger“ und „Handschuh“ und auf
mittelbreiten Bildschirmen stehen Verfasser und Meldeweg rechts im Eintrag und die Verweise unter
dem Text, ein Nachtrag als „⧖ nachgetragen um …“. Auf dem Handy trägt jeder Eintrag oben eine
Kopfzeile mit Zeit, Typ und Von → An, darunter den Text in voller Breite und darunter die Verweise.

Der Seitenkopf nennt die Zahl der Einträge, etwa „57 Einträge · 171 Systemeinträge ausgeblendet“,
und rechts den Sendestatus: „alles übertragen“, solange nichts aussteht. Die Zahl je Typ steht an
den Typ-Segmenten der Filterleiste; der Titel eines Segments nennt die Mehrzahl, Einträge vom Typ
„Lage“ etwa als „Lagefeststellungen“. „Lagemeldungen“ ist das eigene Modul der lagerelevanten
Meldungen (Kapitel [Lagemeldungen](lagemeldungen.md)). Berichtigungen findet der Typfilter
„Berichtigung“.

### Einen Eintrag erfassen

Für Einsatzverwaltung, Führungspersonal und Mitarbeit:

1. In der Erfassungsleiste am Fuß der Seite die Felder über dem Inhalt prüfen. Sie stehen in der
   Reihenfolge des Papier-ETB: Typ, Zeit, Von, An und Weg. Steht noch kein Eintrag da, steht
   „Noch keine Einträge“; „Ersten Eintrag erfassen“ rollt die Leiste ins Bild.

   ![Erfassungsleiste mit den Typen „Meldung“, „Anordnung“, „Entscheidung“ und „Lage“, den Feldern „Zeit“, „Von“, „An“ und „Weg“, darunter dem Inhalt mit „Erfassen“ und der Fußzeile mit „Auch in den Meldungseingang“ und „Werte behalten“](../bilder/einsatztagebuch/erfassung.png)

2. Den Typ wählen: „Meldung“, „Anordnung“, „Entscheidung“ oder „Lage“. Das gewählte Feld und die
   Leiste tragen die Farbe des Typs. Auf dem Handy steht der Typ als Knopf mit Pfeil vor dem Inhalt.
   Die Mitarbeit wählt nur zwischen „Meldung“ und „Lage“.
   Schneller geht es mit einem Schrägstrich am Zeilenanfang, etwa „/anordnung“ oder „/lage“.
3. „Von“ und „An“ prüfen. Der Typ belegt sie mit der eigenen Stelle vor (dem persönlichen
   Standard-Rufnamen):

   | Typ | Von | An |
   | --- | --- | --- |
   | Meldung | leer, auszufüllen | eigene Stelle |
   | Anordnung | eigene Stelle | leer, auszufüllen |
   | Entscheidung, Lage | eigene Stelle | eigene Stelle |

   Ein anderer Wert gilt nur für diesen Eintrag. Ein „@“ im Text setzt einen Rufnamen ein: bei
   einer Anordnung als „An“, sonst als „Von“.
4. Den Inhalt in das Feld „Inhalt …“ schreiben und „Erfassen“ wählen oder Enter drücken. Auf einem
   Touch-Gerät erfasst erst Strg+Enter (⌘+Enter am Mac); Enter allein beginnt dort eine neue Zeile.
   Hat der Inhalt mehrere Zeilen (Umschalt+Enter), erfasst ebenfalls erst Strg+Enter; die Taste
   steht dann am Knopf „Erfassen“. Enter im leeren Feld tut nichts. Gleich danach lässt sich der
   nächste Eintrag schreiben, auch wenn der Server noch nicht geantwortet hat. Lehnt er einen
   Eintrag ab, kommt dieser mit dem Grund zurück ins Feld; steht dort schon Neues, erscheint er als
   eigener Reiter mit Warnzeichen. Während Anhänge hochgeladen werden, bleibt das Feld gesperrt.

Beim Öffnen steht der Cursor im ersten leeren Pflichtfeld, bei einer Meldung also in „Von“, sonst
im Inhalt; nach dem Erfassen ebenso. Inhalt, „Von“ und „An“ sind Pflicht: fehlt eine Seite, nennt
die Fußzeile „Absender fehlt“ oder „Empfänger fehlt“, bei leerem Inhalt „Inhalt fehlt“; das Feld
ist rot markiert und hat den Cursor, Text und Felder bleiben stehen. Ist noch kein Standard-Rufname
gesetzt, fragt die Erfassungsleiste zuerst danach, und der Cursor steht beim Öffnen in dieser
Abfrage. Fehlt dann eine Seite, die der Rufname füllen würde, steht dort eine einzige Meldung, etwa
„Absender und Empfänger fehlen – Rufname oben eintragen“, und der Cursor springt in die Abfrage.
„Eigene Stelle ändern“ in der Fußzeile ändert den Rufnamen. „Vorschau“ erscheint, sobald der
Text Formatierung trägt (etwa **fett**, eine Liste oder einen Verweis), und zeigt ihn so, wie er in
der Zeitachse erscheinen wird.

### Felder, Bausteine und Werte setzen

1. Mit Tab von Feld zu Feld gehen: Zeit, Von, An, Weg und dann in den Inhalt. Ein Wert gilt, sobald
   das Feld verlassen wird; Enter in einem Feld übernimmt ihn und springt in den Inhalt.
2. „Zeit“ ist leer und zeigt „jetzt · 1926“, solange der Eintrag die Zeit des Erfassens bekommt. Für
   einen Nachtrag die Uhrzeit eintragen, etwa „1912“. Erlaubt sind dieselben Angaben wie in jedem
   Zeitfeld (etwa „1420“, „14:20“, „101420“, „-10“ für zehn Minuten vor jetzt). Weicht die Zeit ab,
   wird das Feld gelb, die Fußzeile nennt „Nachtrag · Ereignis vor 14 min“ und der Knopf heißt
   „Erfassen als 1912“. Ein geleertes Feld gilt wieder „jetzt“. Liegt die Zeit an einem anderen Tag,
   zeigt das Feld den Tag mit, etwa „162350okt26“, und der Knopf nennt ihn: „Erfassen als gestern
   2350“, weiter zurück mit Monat und Jahr, etwa „Erfassen als 142000okt26“. Beim Tippen nennt die
   Fußzeile, wie die Zeit gelesen wird, etwa „Zeit = 171912okt26“. Eine unlesbare Zeit, etwa „14:3x“, übernimmt das Feld
   nicht: der Text bleibt im rot umrandeten Feld stehen, die Fußzeile nennt den Grund („Zeit: nicht
   lesbar“), und die Erfassung sendet nicht, bis die Zeit stimmt. Nach einem Sendeversuch steht dort
   „Zeit nicht übernommen“, und das Feld hat den Cursor. Eine lesbare Zeit eintippen oder das Feld
   leeren (dann gilt „jetzt“); Escape im Feld verwirft den Text und behält die vorige Zeit, bei einem
   leeren Feld also „jetzt“.
3. Schneller geht ein Nachtrag mit „/zeit“ an beliebiger Stelle im Text: „/zeit 1420 Pumpe läuft“
   oder „Pumpe läuft /zeit 1420“ trägt 1420 in „Zeit“ ein, der Rest der Zeile bleibt der Inhalt.
   Steht der Befehl am Ende, übernimmt Enter bzw. „Erfassen“ erst die Zeit ins Feld und sendet
   noch nicht; das nächste Enter sendet. Ein Text, der nur aus einem Befehl besteht, geht nie ins
   Tagebuch: „/lage“ setzt den Typ, „/zeit“ oder „/von“ springt ins Feld, und ein unbekanntes Wort
   wie „/xyz“ bleibt stehen, die Fußzeile nennt „„/xyz“ ist kein Befehl“. Eine unlesbare Angabe bleibt als Text stehen,
   die Fußzeile nennt den Grund, und die Erfassung sendet nicht, bis die Angabe lesbar oder der
   Befehl aus dem Text gelöscht ist: „Erfassen“ markiert dann die Angabe im Text, Tippen
   überschreibt sie. Wer eine Angabe mitten im Text berichtigt, sieht die Zeit nach „Erfassen“ erst
   im Feld „Zeit“ und am Knopf; ein zweites „Erfassen“ sendet. Eine Zeit in der Zukunft ist vermutlich ein Versehen, aber
   möglich: die Fußzeile nennt sie mit dem Abstand, etwa „Zeit liegt 25 min in der Zukunft“. Das
   erste „Erfassen“ setzt den Cursor ins Feld „Zeit“, der Knopf heißt dann „Trotzdem erfassen als
   …“; ein zweites sendet mit dieser Zeit. Wer die Zeit ändert, wird erneut gefragt. Das gilt
   auch für eine bloße Uhrzeit, die höchstens 60 Minuten voraus liegt: „/zeit 1450“ um 14:31 ist
   heute 14:50, und die Fußzeile nennt beim Tippen „Zeit = 171450okt26 · in 19 min“. Liegt die
   Uhrzeit weiter voraus, gilt sie als gestern und wird ein Nachtrag; wer in diesem Fenster
   gestern meint, tippt den Tag mit („/zeit 161450“). Ebenso fragt eine Zeit in einem anderen Jahr
   nach: „18.10. 0600“ am 17.10. liest das Feld als Vorjahr, die Fußzeile nennt „Zeit liegt im Jahr
   2025“, der Knopf „Erfassen als 180600okt25“. Nur der Vortag in der Neujahrsnacht fragt nicht.
4. „Weg“ ist der Meldeweg: Funk, Telefon, Persönlich oder Sonstige. „+ Veranlassung“ rechts in der
   Fußzeile holt das Feld „Veranlassung“ in die Zeile. Ein Schrägstrich mitten im Text öffnet die
   Liste der Felder und darunter unter „Bausteine“ die ETB-Schnellbausteine der Organisation
   ([Stammdaten](stammdaten.md)).
5. Wer mehrere Einträge vom selben Absender hintereinander erfasst, setzt das Häkchen „Werte
   behalten“: „Von“, „An“, „Weg“ und der Typ bleiben dann nach dem Erfassen stehen, eine Folge von
   Anordnungen bleibt also Anordnungen. Die Zeit bleibt nie stehen. Ohne Häkchen beginnt der nächste
   Eintrag als „Meldung“.

In „Von“ und „An“ schlägt das Feld Funkrufnamen vor: unter „Im Einsatz“ die disponierten
Fahrzeuge, die Einheiten und die Sachgebiete, unter „Stammdaten“ die Fahrzeuge im Dienst und die
externen Stellen, unter „Zuletzt verwendet“ die an diesem Gerät zuletzt übernommenen Werte;
Demo-Daten stehen am Ende. Der oberste passende Vorschlag ist markiert; Enter und Tab übernehmen
ihn. Einen frei getippten Rufnamen übernimmt der letzte Eintrag der Liste, „„Abschnitt Nord“ als
Freitext übernehmen“; passt kein Vorschlag, gilt der Text. Er trägt im Feld die Marke „frei“.
Escape schließt die Liste und lässt den Text stehen.

Neben „Von“ und „An“ steht die Buchstabierhilfe mit den Tafeln „Deutsch“ und „NATO“. Bei Typ „Lage“
führt „Als strukturierten Lagebericht erfassen →“ in der Fußzeile zu den Lageberichten
([Lageberichte](lageberichte.md)).

### Meldung und Lage gehen in den Meldungseingang

Ein Eintrag vom Typ „Meldung“ oder „Lage“ kann zugleich eine Meldung im Meldungseingang anlegen:
Typ „Lage“ als Lagemeldung, die auch auf der Seite Lagemeldungen steht, Typ „Meldung“ als Meldung
der Art „Sonstige“. „Von“ wird Absender, „An“ Empfänger; Meldeweg, Inhalt und Ereigniszeit gehen
mit. Der Eintrag trägt danach den Verweis „Meldung #12 ›“, der die Meldung hervorgehoben öffnet
([Meldungen](meldungen.md)). Einen zweiten, automatischen Eintrag gibt es dafür nicht.

Das steuert das Häkchen „Auch in den Meldungseingang“ links in der Fußzeile:

1. Bei Typ „Meldung“ oder „Lage“ steht es an, wenn der Eintrag von außen kommt. Sind „Von“ und „An“
   beide die eigene Stelle (ein eigener Vermerk, etwa „Lage ruhig“), steht es aus.
2. Für eine reine Mitschrift ohne Meldung das Häkchen entfernen, für einen eigenen Vermerk, der
   doch in den Eingang soll, setzen.
3. Den Eintrag erfassen.

Die Wahl gilt für einen Eintrag; danach steht das Häkchen wieder auf der Vorgabe, auch mit „Werte
behalten“. Ein Entwurf merkt sie sich bis zum Senden. Ist das Modul Meldungen für die Person
gesperrt, ist das Häkchen aus und nicht änderbar, daneben steht „Modul Meldungen gesperrt“: dann
wird nur protokolliert. Bei den anderen Typen und in einer Berichtigung fehlt das Häkchen, für die
Mitarbeit auch bei Typ „Lage“: eine Lagemeldung legt sie nicht an.

### Eine Datei anhängen

Für Einsatzverwaltung, Führungspersonal und Mitarbeit, nur mit Verbindung:

1. In der Erfassungsleiste „Anhang“ wählen und eine oder mehrere Dateien aussuchen.
2. Den Inhalt schreiben; ein Eintrag nur aus Dateien geht nicht.
3. „Erfassen“ wählen. Erst jetzt werden die Dateien hochgeladen und mit dem Eintrag verbunden.

Ein Eintrag trägt höchstens zehn Dateien zu je höchstens 25 MiB, der Dateiname höchstens
255 Zeichen. Die Mitarbeit hängt nur Dateien an, die sie selbst hochgeladen hat. Ohne Netz steht neben „Anhang“ „offline“. Scheitert das Hochladen einer Datei, wird der Eintrag nicht erfasst, und die Leiste
nennt den Grund.

Wird die Seite neu geladen, bevor der Eintrag gesendet ist, steht „Nach dem Neuladen fehlt“ mit dem
Namen der Datei da: „Datei wählen“ oder „Weglassen“ wählen. Bis dahin sendet „Erfassen“ nicht. Was
schon hochgeladen war, ist noch da.

### Mit mehreren Entwürfen arbeiten

1. Rechts in der Fußzeile der Erfassungsleiste „+ weiterer Entwurf“ wählen. Über der Leiste
   erscheinen die Reiter, etwa „Neuer Eintrag“ und der neue.
2. Zwischen den Reitern wechseln; jeder behält Text, Felder und Anhänge. Mit nur einem Entwurf
   stehen keine Reiter da.
3. Einen Entwurf mit dem ✕ am Reiter verwerfen. Ein leerer Entwurf verschwindet sofort. Hat er
   Inhalt, warnt die Rückfrage „Entwurf verwerfen?“: „Text, Felder und Anhänge gehen verloren.“
   „Verwerfen“ bestätigt, „Behalten“ bricht ab.

Lief ein Entwurf in einem zweiten Fenster oder vor dem Neuladen schon hinaus und wurde danach geändert,
steht „Aus diesem Entwurf steht schon ein Eintrag im ETB“ an der Erfassung. Dort nachsehen; stimmt der
Eintrag, den Entwurf verwerfen. „Trotzdem erfassen“ legt einen zweiten an.

### Einträge suchen und filtern

Alle Filter stehen in einer Leiste direkt über der Zeitachse. Ist das Fenster hoch genug, bleibt
sie mit dem Seitenkopf beim Rollen oben stehen; ein gesetzter Filter ist so auch am Ende der
Zeitachse über der Erfassung zu sehen und zu ändern.

1. Einen Typ wählen: „Alle“, „Meldung“, „Anordnung“, „Entscheidung“, „Lage“ oder „Berichtigung“.
   Jedes Segment trägt die Zahl seiner Einträge, „Alle“ die Summe ohne Systemeinträge. Ist ein
   Zeitraum, eine Einheit oder eine Suche gesetzt, zählen die Segmente nur, was dazu passt.
2. Systemeinträge sind beim Öffnen ausgeblendet. Der Knopf „System“ blendet sie ein und wieder
   aus; die Zahl daneben nennt, wie viele es sind, ausgeblendet ist sein Punkt gestrichen. Der
   Seitenkopf nennt dann, wie viele ausgeblendet sind, etwa „171 Systemeinträge ausgeblendet“.
3. „Zeitraum“ öffnet eine Schnellwahl: „Letzte Stunde“, „Letzte 4 Stunden“, „Seit letzter
   Lagebesprechung“ (nur, wenn eine abgehalten ist) und „Heute“. Unter „Eigener Zeitraum“ lassen
   sich „von“ und „bis“ taktisch tippen („1400“, „171400“); „bis“ leer heißt bis jetzt. „Zeitraum
   übernehmen“ setzt ihn, „Ohne Zeitraum“ nimmt ihn heraus. Der Knopf zeigt danach den Zeitraum,
   etwa „seit 1345“.
4. Bei Bedarf eine Einheit wählen oder in die „Volltextsuche“ tippen.
5. Solange ein Filter gesetzt ist, steht direkt über der Erfassung ein bernsteinfarbenes Band,
   etwa „Gefiltert · 7 von 134 Einträgen sichtbar · Meldung · seit 1345“, und der Seitenkopf
   nennt „7 Treffer“. „Filter zurücksetzen“ darin führt zur vollen Liste zurück; die
   Systemeinträge sind danach wieder ausgeblendet. Das Ausblenden der Systemeinträge allein gilt
   nicht als Filter.

Passt ein eben erfasster Eintrag nicht zum Filter, nennt das Band „Nr. … erfasst – außerhalb des
Filters“; „anzeigen“ hebt den Filter auf und springt zum Eintrag. Unter „Seit letzter
Lagebesprechung“ nennt das Band außerdem Einträge, die nach der Besprechung erfasst wurden, deren
Ereigniszeit aber davor liegt („+1 Nachtrag vor 1330 erfasst“); „anzeigen“ erweitert den Zeitraum
um sie.

Die Volltextsuche findet Wortanfänge in Inhalt, „Von“, „An“ und „Veranlassung“, ohne auf Groß-
und Kleinschreibung zu achten; bei mehreren Wörtern müssen alle vorkommen. Das Suchfeld nimmt
höchstens 200 Zeichen, und die Suche berücksichtigt die ersten zehn Wörter; weitere Wörter grenzen
nicht weiter ein. Der Filter steht in der Adresse der Seite und lässt sich als Link weitergeben;
ein gewählter Zeitraum steht dort mit festen Uhrzeiten, ein Link zeigt also beim Empfänger
dieselben Einträge, auch im Druck.
Eingeblendete Systemeinträge stehen dort als „system=an“. Ein älterer Link ohne diese Angabe, der
früher die Systemeinträge mitzeigte, zeigt sie nicht mehr; ein Link auf einen einzelnen
Systemeintrag blendet sie selbst ein und meldet „Systemeinträge eingeblendet, um den Eintrag zu
zeigen“. Für einen Link auf die Druckansicht gilt das Umgekehrte: ohne Angabe druckt sie alles
([Drucken und Export](drucken-export.md)). Auf schmalen Bildschirmen
rollt der Typ einzeilig im Kopf, die übrigen Filter liegen hinter dem Knopf „Filter“, der die Zahl
gesetzter Filter trägt (eingeblendete Systemeinträge zählen mit); dort klebt nichts, der Sendestatus
steht neben dem Typ.

### Einen Eintrag berichtigen

Für Einsatzverwaltung und Führungspersonal, für die Mitarbeit nur an eigenen Einträgen, deren Meldung
nicht in der Lage steht und keine Lagemeldung ist; an anderen Einträgen fehlt ihr „Berichtigen“:

1. An dem Eintrag das Menü „Aktionen zu Eintrag …“ öffnen und „Berichtigen“ wählen.
2. Die Erfassungsleiste zeigt „Berichtigung zu Nr. …“. Den richtigen Wortlaut schreiben.

   ![Erfassungsleiste im Modus „Berichtigung zu Nr. 134“ mit dem Typ „Berichtigung“, dem neuen Text und „Abbrechen“](../bilder/einsatztagebuch/berichtigung.png)

3. „Erfassen“ wählen. „Abbrechen“ verlässt den Modus ohne Eintrag.

Der alte Eintrag steht danach durchgestrichen da, sein Text bleibt lesbar. In der Spalte
„Vermerk“ trägt er „berichtigt durch Nr. …“ als Sprung auf die Berichtigung; mit den Händen
„Finger“ und „Handschuh“ steht in seiner Kopfzeile die Marke „berichtigt“ mit dem Sprung
„→ Nr. …“ auf die jüngste Berichtigung. Die Kennzeichnung steht auch, wenn die
Berichtigung gerade nicht angezeigt ist, etwa unter dem Typfilter „Meldung“, und ebenso im
Lagebild und im Überblick. In der Lageentwicklung eines Lagevortrags steht eine berichtigte
Entscheidung mit dem Text „berichtigt → Nr. …“. Die Berichtigung
zeigt „berichtigt Nr. …“, in der Spalte „Vermerk“ als Sprung, sonst mit dem Verweis „Grundeintrag
anzeigen ›“. Auch eine Berichtigung lässt
sich wieder berichtigen; die Erfassungsleiste nennt dann die Kette, etwa „Berichtigung zu Nr. 135
(berichtigt Nr. 134)“.

### Eine Wiedervorlage anlegen

Für Einsatzverwaltung und Führungspersonal:

1. An dem Eintrag das Menü „Aktionen zu Eintrag …“ öffnen und „Wiedervorlage“ wählen.

   ![Dialog „Wiedervorlage anlegen“ mit Titel, „Fällig am“, Schnellwahl und Beschreibung](../bilder/einsatztagebuch/wiedervorlage.png)

2. Den vorbelegten „Titel“ prüfen.
3. „Fällig am“ setzen; die „Schnellwahl“ bietet +15 min, +30 min, +1 h und +2 h und, wenn
   geplant, die nächste Lagebesprechung.
4. Bei Bedarf eine „Beschreibung (optional)“ schreiben und „Erfassen“ wählen.

Die Wiedervorlage erscheint als Erinnerung (Kapitel [Erinnerungen](erinnerungen.md)) mit einem
Verweis zurück auf den Eintrag.

### Aus einem Eintrag einen Auftrag erteilen

Für Einsatzverwaltung und Führungspersonal:

1. An dem Eintrag das Menü „Aktionen zu Eintrag …“ öffnen und „Auftrag erteilen“ wählen.
2. Im Dialog „Aus ETB-Eintrag Auftrag erteilen“ den Empfänger eintragen, den vorbelegten Text
   unter „Auftrag / Was“ prüfen und den Auftrag erteilen.

Ist das Modul Aufträge im Einsatz nicht freigegeben, steht der Menüpunkt gesperrt als „Auftrag
erteilen (keine Berechtigung)“ da. Wie Aufträge weiterlaufen, beschreibt das Kapitel
[Aufträge und Befehle](auftraege-befehle.md).

### Im Arbeitsmodus bearbeiten

1. Im Seitenkopf „Arbeitsmodus“ wählen (ab Tablet quer). Oder in der Sprungpalette „ETB im
   Arbeitsmodus“ öffnen; Strg+↵ öffnet das ETB so im anderen Fenster, etwa auf einem zweiten Bildschirm.
2. Modulleiste, Modulmenü, Suchfeld, Hilfe, Benutzermenü und Ortspfad sind ausgeblendet. Einsatzname,
   Übungsmarke, Alarmzentrale, Verbindung und Uhr im Kopf, das Übungsband und die Alarmzone bleiben
   stehen. Die Sprungpalette öffnet weiter mit Strg+K.
3. „Arbeitsmodus verlassen“ rechts im Kopf wählen.

Der Arbeitsmodus gilt in diesem Tab und übersteht das Neuladen. Wer in ein anderes Modul wechselt,
verlässt ihn.

### Mit neuer Oberfläche

In Übungen und nur, wo sie eingeschaltet ist (Kapitel
[Einsatz auswählen und Oberfläche](einsatz-oberflaeche.md)):

1. Unter „Führung“ „ETB“ öffnen. Der älteste Eintrag steht oben, der neueste unten, und dort beginnt
   die Seite. Nach oben rollen liest zurück; „Ältere laden“ holt frühere Einträge.
2. Mit „Eintragen“ unten schreiben, wie auf jeder Seite des Einsatzes. Der eigene Eintrag steht gleich
   da. Zeigt ihn der Filter nicht, nennt ihn die Quittung unten, und „Ansehen“ führt hin.
3. Einen Eintrag wählen: Er geht an seiner Stelle auf und zeigt den ganzen Text, wer ihn wann
   eingetragen hat, seine Dateien und die Verweise, etwa auf die Meldung oder den Auftrag daraus. Ein
   zweiter Druck schließt ihn. Mit der Tastatur gehen die Pfeiltasten, Pos1 und Ende von Eintrag zu
   Eintrag, Enter öffnet.
4. Am offenen Eintrag „Berichtigen“ wählen: „Eintragen“ geht mit dem bisherigen Wortlaut auf. Ein
   begonnener Eintrag wartet so lange und steht danach wieder da.
5. „Auftrag erteilen“ führt zum Formular „Neuer Auftrag“ bei den Aufträgen, mit dem Text des Eintrags.
   „Schließen“, am Handy „zurück“, führt von dort und aus dem erteilten Auftrag wieder zum offenen
   Eintrag. Er nennt danach den Auftrag.
6. „Erinnerung“ und dann „in 15 Minuten“, „in 30 Minuten“ oder „in 60 Minuten“ wählen.
7. Oben in „Suche“ tippen oder die „Art“ wählen. „Systemeinträge zeigen“, „Reihenfolge“ mit „nach Nummer“
   und „nach Zeit“, „Zeitraum“ und „Einheit“ stehen daneben oder unter „Zeitraum, Einheit“. An
   Tablet und Handy, mit der Hand „Handschuh“ auf jedem Gerät, steht alles außer der Suche unter
   „Filter“. Was gewählt ist, steht neben der Suche oder darunter; „Filter aufheben“ zeigt wieder alles.
8. Kommen Einträge an, während jemand weiter oben liest oder einen Eintrag offen hat, bleibt alles
   stehen, und unten steht etwa „3 neue zeigen“. Am Ende der Seite erscheinen sie von selbst.
9. „Als gelesen merken“ wählen, wenn die neuen Einträge gelesen sind. Von selbst gilt nichts als
   gelesen; was noch hinter „3 neue zeigen“ steht, bleibt neu. Steht der erste neue nicht im geladenen
   Teil, führt „Zur Stelle“ hin.
10. Zum Drucken oben „Mehr“ und „Druckansicht“ wählen; der Filter geht mit.

Was ohne Netz eingetragen wurde, steht am Ende unter „Vorgemerkt“, noch ohne Nummer, und wird von selbst
gesendet. Lehnt der Server es ab, steht der Grund in der Zeile, darunter „Erneut senden“ und „Verwerfen“, bei
einem Eintrag für den Meldungseingang auch „Nur protokollieren“. „Verwerfen“ fragt vorher nach: Der Eintrag
steht nur auf diesem Gerät.

Wer über einen Verweis oder aus einem Auftrag zurückkommt, findet denselben Eintrag offen an derselben
Stelle. Die Tasten am offenen Eintrag stehen nur da, wenn die Person es darf; ohne Netz sind „Auftrag
erteilen“ und „Erinnerung“ gesperrt. Ein Verweis auf einen Eintrag, den der Filter ausschließt, hebt den
Filter auf; „Filter wieder setzen“ nimmt das zurück.

## Hintergrund

### Warum nichts geändert werden kann

Das ETB ist ein Beleg. Ein Eintrag bleibt so, wie er erfasst wurde; die Korrektur steht als
eigener, verknüpfter Eintrag daneben. Weicht die Ereigniszeit um mindestens eine Minute vom
Eingang ab, zeigt der Eintrag in der Spalte „Vermerk“ „Nachtrag · erfasst …“ (mit den
Händen „Finger“ und „Handschuh“ „⧖ nachgetragen um …“); wurde er an einem anderen Tag
erfasst als das Ereignis, steht der Tag dabei, etwa „Nachtrag · erfasst 110020“.

### Automatische Einträge

Neben den Handeinträgen schreiben die Module selbst ins ETB. Wer wissen will, woher ein Eintrag
stammt, findet ihn hier; der Typ ist „System“, wo nichts anderes steht:

| Modul | Anlass | Typ |
| --- | --- | --- |
| Meldungen | neue Meldung mit Absender und Empfänger | „Meldung“, eine Lagemeldung „Lage“ |
| Meldungen | erste Übernahme in die Lage („Meldung #12 in die Lage übernommen“, nicht bei einer Lagemeldung), Korrektur einer Meldung | System |
| Aufträge | erteilter Auftrag, auch aus einem ETB-Eintrag, einer Meldung, dem Chat oder dem Abruf aus einem Bereitstellungsraum; Berichtigung und Aufheben | „Anordnung“ |
| Aufträge | Vollzug; Ablehnung und „Teil erledigt“ eines Empfängers in der Helfer-App | „Meldung“ |
| Befehle | Freigabe mit dem Befehlstext | „Anordnung“ |
| Lageberichte | Freigabe mit dem Lagebericht | „Lage“ |
| Befehle und Lageberichte | Empfang quittiert und Quittung zurückgenommen | System |
| Versand | Befehl, Lagebericht oder Nachforderung per E-Mail, Matrix, Fax oder Threema übergeben oder gescheitert | System |
| Nachforderung | Anlage | „Meldung“ |
| Nachforderung | jede Stufe, Zusage, Ablehnung, Änderung, Rückzug; Eintreffen im Bereitstellungsraum und daraus gebildete Einheit | System |
| Lagebesprechung | Abschluss mit Entschluss | „Entscheidung“ |
| Einsatzdaten | Einsatzleitung übernommen oder übergeben, Einsatzverwaltung im Notweg bestimmt; Sprechgruppe zugeordnet oder entfernt, auch an Abschnitt und Einheit | System |
| Einsatzabschluss und Aufbewahrung | Abschluss, Wiederöffnen, Nachbereitung, Fristen, Löschvormerkung, Schwärzung, Löschersuchen | System |
| Einsatzabschnitte | Abschnitt angelegt, Lage des Abschnitts geändert, aufgelöst | System |
| Kräfte | Einheiten, Fahrzeuge, Personal und Material: bilden, disponieren, zuordnen, Status, Nachtrag oder Streichung eines Zeitpunkts, entlassen, stornieren, auflösen; Ortung gekoppelt oder getrennt | System |
| Bereitstellungsraum | Status, Belegung, Eintreffen, Abruf | System |
| Lagekarte und Gefahren | Zone eingerichtet, geändert oder aufgehoben; freies Zeichen; Gefahr bewertet oder beurteilt | System |
| Betroffene, Unfallhilfsstellen, Schäden, Tiere | erfasst, gesichtet, Verbleib, Transport, Status, Foto oder Datei abgelegt oder entfernt | System |
| Betreuung | Bezirk angelegt oder geändert | „Entscheidung“ |
| Betreuung | Stand und Belegung gemeldet; ihre Rücknahme | „Meldung“, die Rücknahme „Berichtigung“ |
| Verpflegung | Zeitfenster und Status einer Stelle | System |
| Ablösung | Vorgabe | „Entscheidung“ |
| Ablösung | Ablösung vollzogen; ihre Rücknahme | „Meldung“, die Rücknahme „Berichtigung“ |
| Ablösung | Planung, Beginn, Schichtplan, Pausen | System |
| Dokumente | Dokument abgelegt, geändert oder entfernt; Originaldatei mit Standort und Gerät abgerufen | System |
| Geräte und Helfer-App | Gerät angelegt, gekoppelt, widerrufen; Helfer bestätigt, abgelehnt, abgemeldet; Ende der Anmeldung; Sichtungen aus der Helfer-App übernommen (ein Eintrag je Sendung) | System |
| Drohne | Drohnenbild zugeschaltet, Livebild am Lagemonitor ein oder aus | System |
| Anbindungen und Lagebild für Externe | Freigabe erteilt, umgestellt, beendet oder widerrufen | System |
| Instanzkopplung | Einsatznummer beim Führungswechsel neu vergeben, Einsatz zur Verwahrung übernommen | System |
| Übung | eine Stelle wird ab jetzt gespielt oder besetzt, auch durch das Koppeln eines Geräts (siehe [Übungsregie](uebungsregie.md)) | System |

Am Spiegel einer gekoppelten Instanz stehen die Einträge der führenden Instanz
([Instanzkopplung](instanzkopplung.md)).

Nur zwei dieser Anlässe lassen sich abschalten: Ob eine neue Meldung und ein erteilter Auftrag einen
Eintrag erzeugen, legt in den Einstellungen des Einsatzes unter „Verhalten & Automatik“ das Feld
„Automatische ETB-Einträge“ fest; ohne Angabe gilt die Vorgabe der Organisation, sonst „An“
([Einstellungen des Einsatzes und Module](einsatz-einstellungen.md)). Alle anderen schreiben
immer, auch Vollzug, Nachforderung, Befehl und die Übernahme in die Lage. Ältere Einträge zur
Übernahme in die Lage lauten „… an die Lage übergeben“.

Ein automatischer Eintrag zeigt einen Verweis auf seinen Ursprung, etwa „Auftrag ›“, „Befehl ›“,
„Meldung #12 ›“ oder „Nachforderung ›“. Der Verweis auf eine Meldung oder Nachforderung öffnet
deren Seite mit der Karte hervorgehoben. Ein Auftrag und die Auflösung einer Einheit tragen je
genannte Einheit „Einheit «Name» ›“; er öffnet die Seite der Einheit, bei einer aufgelösten die
lesende ([Einheiten](einheiten.md)).

Nennt ein automatischer Eintrag eine Zeit, etwa „benötigt bis 211530okt26“ oder den Zeitraum einer
Verpflegung „241200sep26–1330“, steht sie in der Zeitdarstellung des Einsatzes bzw. der
Organisation, nicht in der Wahl am eigenen Gerät: der Eintrag ist für alle derselbe. Ältere Einträge
behalten die Schreibweise, mit der sie geschrieben wurden.

Systemeinträge sind beim Öffnen ausgeblendet; „System“ in der Filterleiste blendet sie ein
(siehe „Einträge suchen und filtern“). Eingeblendet stehen sie leiser als Handeinträge: kleinere,
gedämpfte Schrift, der Text ungekürzt.
„System → System“ entfällt, eine bekannte Seite wie „System → ELW 1“ bleibt. Folgen drei oder mehr
Systemeinträge innerhalb einer Stunde direkt aufeinander, fasst das ETB sie zu einer Zeile
„3 Systemeinträge · 1301–1312 · anzeigen“ zusammen; „anzeigen“ klappt sie auf, „zuklappen“
wieder zu. Ein Systemeintrag mit Berichtigung, Nachtrag, Anhang, Dokument oder Verweis steht immer
einzeln. Bei einer Volltextsuche und im Druck wird nichts zusammengefasst; ein Link auf einen zusammengefassten Eintrag klappt seine Zeile auf.

### Entwürfe auf dem Gerät

Entwürfe liegen nur auf dem Gerät, auf dem sie entstanden sind, und gehören der angemeldeten
Person. Beim Abmelden werden sie gelöscht. Ein leerer Entwurf verschwindet nach 24 Stunden ohne
Änderung.

Lehnt der Gerätespeicher das Entfernen eines verworfenen oder gesendeten Entwurfs ab, schließt
der Reiter trotzdem, und über den Reitern steht „Entwurf nicht aus dem Gerätespeicher entfernt“.
Taucht der Entwurf nach dem Neuladen wieder auf, lässt er sich erneut verwerfen.

### Ohne Netz

Ohne Verbindung nimmt das ETB Einträge weiter an und merkt sie als „offline vorgemerkt“ vor. Sie
gehen raus, sobald das Netz zurück ist. Bis dahin nennt der Seitenkopf statt „alles übertragen“
etwa „2 ausstehend“ (bei einer Ablehnung zuerst „1 abgelehnt“); ein Klick darauf springt zu den
vorgemerkten Zeilen. Lehnt der Server einen vorgemerkten Eintrag ab, steht er
mit „Erneut senden“ und „Verwerfen“ in der Zeitachse. Ein vorgemerkter Eintrag vom Typ „Meldung“
oder „Lage“ legt seine Meldung erst beim Senden an; wird er abgelehnt, etwa weil das Modul
Meldungen inzwischen gesperrt ist, bietet seine Zeile zusätzlich „Nur protokollieren“, und er geht
ohne Meldung hinaus. Anhänge gehen nur mit Verbindung. Ohne Netz zeigt die Zeitachse nur eine
Ordnung, die dieses Gerät vorher mit Netz geladen hat; wer ohne Netz auf die andere umschaltet,
sieht sie erst, wenn das Netz zurück ist. Mehr dazu im Kapitel [Arbeiten ohne Netz](ohne-netz.md).

### Rückmeldung in der iOS-App

In der iOS-App gibt das iPhone beim Speichern eines Eintrags eine spürbare Rückmeldung, sofern in
der App unter Serverliste → Einstellungen der Schalter „Haptik“ an ist (Vorgabe). Hat der Server
den Eintrag angenommen, ist es die Rückmeldung für Erfolg; ist er nur „offline vorgemerkt“, ein
kurzes Tippen, weil er noch keine Nummer hat; lehnt der Server ihn ab, die Rückmeldung für einen
Fehler. Auf dem iPad, im Browser und in der Desktop-App gibt es keine.

### Rechtsklick auf einen Eintrag

Ein Rechtsklick auf einen Eintrag öffnet dasselbe Menü wie „Aktionen zu Eintrag …“, ebenso die
Kontextmenü-Taste oder **Umschalt+F10**, wenn der Fokus im Eintrag steht. An einer abgelehnten
Zeile stehen darin „Erneut senden“, „Nur protokollieren“ (wenn die Zeile es anbietet) und rot
„Verwerfen“, das wie der Knopf ohne Rückfrage verwirft. Ein vorgemerkter Eintrag, ein Eintrag ohne Aktion, ein Verweis und
markierter Text behalten das Menü des Browsers. Am Tablet öffnet ein langer Druck im ETB kein
Menü: Text bleibt markierbar, die Aktionen stehen im Menü „⋮“.

Am Bildschirm mit Spalten nennt das Menü auch die Vermerke der Zeile. Ein Foto bietet dort
„Vorschau: …“ für die Großansicht und, wer Originale laden darf, „Original (mit Standort): …
herunterladen“, auch wenn die Spalte Vermerk kein Vorschaubild zeigt. Das gilt auch für ein
HEIC-Foto vom iPhone: das Gerät wandelt es für die Großansicht um, bis dahin dreht sich ein
Ladezeichen, und Escape bricht ab. Kommt das Bild nicht vom Server oder lässt es sich nicht
umwandeln, meldet die App „keine Vorschau möglich“. Ist der Anhang auf einer
gespiegelten Instanz noch nicht da, meldet das Herunterladen „wird geholt“.

### Abgeschlossener Einsatz

Nach dem Abschluss des Einsatzes ist das ETB nur noch lesbar. Abgeschlossen und binnen 24 Stunden
wieder geöffnet wird in den Einsatzdaten ([Einsatz abschließen und
Einsatzbericht](einsatzabschluss.md)); danach ist das ETB wieder beschreibbar. Drucken lässt sich das ETB
jederzeit, siehe [Drucken und Export](drucken-export.md).

## Grundlagen und Quellen

Die Buchstabierhilfe folgt in der Tafel „Deutsch“ der klassischen deutschen Buchstabiertafel nach
DIN 5009 (Anton, Berta, …) und in der Tafel „NATO“ dem internationalen Funkalphabet (Alfa,
Bravo, …).
