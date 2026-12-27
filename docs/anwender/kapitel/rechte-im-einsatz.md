---
titel: Rechte im Einsatz
gruppen: [fuehrung, administration]
reihenfolge: 40
quellen: [crates/lifeline-fachmodule/src/einsatz/berechtigung.rs, crates/lifeline-fachmodule/src/auth/mod.rs, frontend/src/einsatz/rollenVokabular.ts, crates/lifeline-fachmodule/src/einsatz/kontext.rs, frontend/src/einsatz/schreibrecht.ts, frontend/src/pages/MitgliederAbschnitt.tsx, frontend/src/pages/einstellungen/EinsatzZugriff.tsx, frontend/src/pages/einstellungen/EinsatzleitungBestimmen.tsx, crates/lifeline-fachmodule/src/einsatz/repo.rs, frontend/src/command-palette/befehle.ts, src/routes/einsatz.rs, crates/lifeline-fachmodule/src/fuehrung/aufloesung.rs, crates/lifeline-fachmodule/src/benachrichtigung/aufloesung.rs, crates/lifeline-fachmodule/src/einsatz/funktion.rs, frontend/src/fuehrung/besetzungAusMitgliedern.ts, frontend/src/einsatz/sackgasse.ts, frontend/src/einsatz/ModulGesperrt.tsx, frontend/src/components/nurAnsicht.ts, crates/lifeline-fachmodule/src/einsatz/recht.rs, frontend/src/einsatz/rollenOption.tsx]
---

## Überblick

Was eine Person in einem Einsatz darf, hängt an ihrer Rolle in diesem Einsatz. Jede Rolle trägt
eine Menge von Rechten. Mitgeliefert sind **Einsatzverwaltung**, **Führungspersonal**,
**Mitarbeit** und **Beobachter**; dazu kommen die eigenen Rollen der Organisation
([Einsatzrollen](einsatzrollen.md)). Die Rollen vergibt in einem laufenden Einsatz, wer dort das
Recht „Zugriff verwalten“ hat, in den Einstellungen des Einsatzes, Reiter „Zugriff“. Ohne Rolle
lesen Führungskräfte der Organisation und System-Admins jeden Einsatz der eigenen Organisation
mit. Die Führungskraft schreibt dort nichts, der System-Admin nur die Verwaltungsangaben.

## Abläufe

### Eine Person in den Einsatz aufnehmen

Mit dem Recht „Zugriff verwalten“ (mitgeliefert: die Einsatzverwaltung):

1. In der Sprungpalette „Mitglied aufnehmen“ wählen. Die Einstellungen öffnen sich im Reiter
   „Zugriff“, die Auswahl „Benutzer …“ ist aufgeklappt. Alternativ im Einsatz „Einstellungen“
   und dort den Reiter „Zugriff“ öffnen, oder in den „Einsatzdaten“ „Zugriff verwalten“ wählen.
2. Unter „Benutzer …“ die Person wählen und daneben ihre „Rolle im Einsatz“; vorgewählt ist
   „Führungspersonal“. Die Liste nennt die mitgelieferten und die eigenen Rollen, unter jedem
   Namen in einer Zeile, was die Rolle darf.
3. „Hinzufügen“ wählen. Die Person steht danach in der Liste, mit ihrer Rolle in einem
   Auswahlfeld.

   ![Reiter „Zugriff“ mit der Zeile zum Aufnehmen und zwei Mitgliedern: die Einsatzverwaltung mit „Gesperrt: letzte Person mit „Zugriff verwalten““ und eine neu aufgenommene Person als Führungspersonal](../bilder/rechte-im-einsatz/zugriff.png)

### Eine Rolle ändern oder entziehen

Mit dem Recht „Zugriff verwalten“:

1. Im Reiter „Zugriff“ der Einstellungen bei der Person eine andere Rolle wählen.
2. Zum Entziehen „Entfernen“ wählen und die Rückfrage „Mitglied entfernen?“ mit „Entfernen“
   bestätigen.

Wer sich selbst eine Rolle ohne „Zugriff verwalten“ gibt, bestätigt das zuerst mit „Rolle
herabstufen“: danach endet das Recht, den Zugriff des Einsatzes zu verwalten.

Trägt die Person eine Führungsfunktion und bekommt eine Rolle ohne „Zur Führung gehören“, etwa
„Mitarbeit“ oder „Beobachter“, fragt die App vorher „Führungsfunktion beenden?“; „Rolle ändern“
bestätigt. Die Funktion endet, ihre
Angabe bleibt als Bezeichnung stehen, etwa „S4“ oder „Fachberater: THW“.

### Im Notfall eine weitere Einsatzverwaltung bestimmen

Für System-Admins und Führungskräfte der Organisation des Einsatzes, wenn niemand, der in einem
laufenden Einsatz den Zugriff verwaltet, erreichbar ist:

1. Im Reiter „Zugriff“ der Einstellungen „Weitere Einsatzverwaltung bestimmen …“ wählen. Der
   Dialog nennt die bisherige Einsatzverwaltung.

   ![Dialog „Weitere Einsatzverwaltung bestimmen“ mit der bisherigen Einsatzverwaltung, den Feldern „Person“ und „Grund“ und dem Knopf „Einsatzverwaltung bestimmen“](../bilder/rechte-im-einsatz/notweg-dialog.png)

2. Unter „Person“ eine aktive Person der Organisation wählen, auch sich selbst.
3. Unter „Grund“ eintragen, warum der Notweg nötig ist, etwa „nicht erreichbar seit 14:20“. Der
   Grund steht im Einsatztagebuch und ist für alle Mitglieder sichtbar; Angaben zur Gesundheit
   gehören nicht hinein.
4. „Einsatzverwaltung bestimmen“ wählen. Die Person ist danach zusätzlich Einsatzverwaltung; die
   bisherige bleibt es und bekommt einen Hinweis.

### Eine Einsatzverwaltung bestimmen, wenn keine aktive mehr da ist

Für System-Admins und Führungskräfte der Organisation des Einsatzes, wenn ein laufender Einsatz
keine aktive Einsatzverwaltung mehr hat (etwa weil ihr Konto deaktiviert wurde):

1. Im Reiter „Zugriff“ der Einstellungen steht „Dieser Einsatz hat keine aktive Einsatzverwaltung“.
   Unter „Person wählen“ eine aktive Person der Organisation wählen.

   ![Reiter „Zugriff“ ohne aktive Einsatzverwaltung: der Hinweis mit Auswahl, Feld „Grund“ und Knopf „Einsatzverwaltung bestimmen“, darunter Kim Leitung als Einsatzverwaltung mit „inaktiv“](../bilder/rechte-im-einsatz/einsatzverwaltung-bestimmen.png)

2. Den Grund eintragen, etwa „Konto deaktiviert“.
3. „Einsatzverwaltung bestimmen“ wählen. Die Person ist danach Einsatzverwaltung, der Hinweis
   verschwindet.

### Die Führungsstelle eines Mitglieds festlegen

Mit dem Recht „Zugriff verwalten“:

1. Im Reiter „Zugriff“ in der Spalte „Führungsstelle“ „Führungsstelle festlegen“ oder den
   bisherigen Wert wählen.
2. Im Dialog eine Funktion aus der Liste wählen oder einen Freitext eingeben. Trägt die Rolle des
   Mitglieds „Zur Führung gehören“ nicht, etwa bei „Mitarbeit“ und „Beobachter“, bietet die Liste
   keine Funktion an, nur Freitext.

   ![Dialog „Führungsstelle für Administrator“ mit dem Feld „Führungsstelle“](../bilder/rechte-im-einsatz/mitglied-stelle.png)

3. „Speichern“ wählen.

### Die Mitglieder sortieren und filtern

1. Im Reiter „Zugriff“ auf den Kopf „Name“, „Führungsstelle“ oder „Rolle im Einsatz“ klicken. Ein zweiter
   Klick kehrt die Folge um.
2. Für nur bestimmte Rollen das Trichterzeichen am Kopf „Rolle im Einsatz“ wählen und die Rollen ankreuzen.
   Die Zahl hinter jeder Rolle nennt, wie viele Mitglieder sie tragen.

Sortierung und Filter stehen in der Adresse: ein geteilter Link öffnet die Liste im selben Stand.

## Hintergrund

### Was die Rollen dürfen

Was eine Rolle darf, sind Rechte: je Modul „Lesen“ und „Schreiben“, in Meldungen, Chat, ETB und
Dokumente auch „Erfassen“, dazu Rechte auf den Einsatz wie „Zugriff verwalten“ oder „Geräte koppeln“. Die
mitgelieferten Rollen lesen alle Module; eine eigene Rolle kann einzelne Module nicht lesen, dann
fehlen sie für die Person überall. Die ganze Liste steht in [Einsatzrollen](einsatzrollen.md).

Die Auswahl der Rolle nennt aufgeklappt unter jedem Namen in einer Zeile, was die Rolle darf:
„Einsatzverwaltung“ schreibt überall, verwaltet Zugriff und Geräte; „Führungspersonal“ schreibt in
Modulen, Kopfdaten und Einstellungen; „Mitarbeit“ erfasst Meldungen, Chat, ETB-Einträge und Dateien im Eingang,
ändert sonst nichts; „Beobachter“ liest nur. Bei einer eigenen Rolle steht dort eine
Zusammenfassung ihrer Rechte, etwa „liest 30 von 32 Modulen; schreibt in 1 Modul“. Ändert sich die
Rolle einer Person, lädt ihre Ansicht des Einsatzes neu. Die mitgelieferten Rollen im Einzelnen:

- **Einsatzverwaltung** und **Führungspersonal** schreiben in den Modulen, ändern Kopfdaten,
  Einstellungen und die eigene Führungsstelle und gehören zur Führung. Nur die
  Einsatzverwaltung trägt dazu alle übrigen Rechte auf den Einsatz.
- **Mitarbeit** erfasst und ändert sonst nichts; die Kopfzeile nennt als Grund „nur erfassen“. Gelesen wird wie als Beobachter. Erlaubt ist:
  - Meldungen erfassen, aber keine Lagemeldung; eigene Meldungen korrigieren, solange sie nicht in
    der Lage stehen und keine Lagemeldung sind.
  - Im Chat schreiben sowie eigene Nachrichten bearbeiten und löschen; Kanäle anlegen, einen Bezug
    setzen und Heraufstufen bleiben zu.
  - Im Einsatztagebuch Einträge der Typen Meldung und Lage erfassen (die Lage nicht „in den
    Meldungseingang“) und eigene Einträge berichtigen, solange die Meldung dazu nicht in der Lage
    steht und keine Lagemeldung ist. Das gilt auch für die Berichtigung einer Berichtigung; an
    solchen Einträgen bietet das Menü „Berichtigen“ gar nicht an.
  - Fotos und Anhänge hochladen, nur eigene anhängen und nur eigene Uploads löschen.
  - Dateien in den Eingang der Dokumente legen; Einsatzverwaltung oder Führungspersonal übernimmt
    sie in die Dokumente (siehe [Dokumente](dokumente.md)).

  Alles andere bleibt zu: Meldungen bestätigen, zuweisen oder im Status ändern, Vorschläge aus dem
  Maschinen-Eingang übernehmen oder verwerfen, Dokumente ablegen und den Eingang der Dokumente
  sichten, Aufträge, Kräfte,
  Abschnitte und Einstellungen. Ein Modul, das auf „Führung im Einsatz“ steht, bleibt der Mitarbeit
  verschlossen. Ohne Netz laufen die erlaubten Eingaben nach (siehe [Ohne Netz](ohne-netz.md)); am
  Spiegel einer gekoppelten Instanz beantragt Mitarbeit nur Einträge des Einsatztagebuchs und
  Meldungen, und die führende Instanz wendet dieselben Regeln an und kann einen Antrag später
  ablehnen (siehe [Instanzkopplung](instanzkopplung.md)).
- **Beobachter** lesen nur. Im Chat und im Einsatztagebuch nennt der Grund „ohne
  Erfassungsrecht in Chat“ bzw. „ohne Erfassungsrecht in ETB“, denn dort erfasst auch die
  Mitarbeit.
- Den Zugriff verwaltet nur, wer „Zugriff verwalten“ hat, Geräte koppelt nur, wer „Geräte
  koppeln“ hat; mitgeliefert trägt beides nur die **Einsatzverwaltung**. Alle anderen sehen den
  Reiter „Zugriff“ als „Nur Ansicht“ mit dem Grund „ohne Recht „Zugriff verwalten““; die
  Schnellaktion „Mitglied aufnehmen“ und der Sprung „Zugriff verwalten“ fehlen ihnen. Am Spiegel
  nennt der Grund die führende Installation, auch der Einsatzverwaltung (siehe
  [Instanzkopplung](instanzkopplung.md)).

Wo ein Recht fehlt, nennt der Grund „Nur Ansicht“ das fehlende Recht, nicht eine Rolle: „ohne
Schreibrecht in Lagekarte“, „ohne Erfassungsrecht in ETB“ oder „ohne Recht „…““.

Schreibt ein Weg zugleich in ein anderes Modul, etwa der Besatzungswechsel einer Ablösung in
Einheiten oder „Zur UHS“ an einer Person in Unfallhilfsstellen, braucht er auch dort das Recht.
Fehlt es, steht ein Feld, das der Weg nur wahlweise füllt, gesperrt mit demselben Grund („ohne
Schreibrecht in Einheiten“); ein Knopf, der nur ins andere Modul schreibt, fehlt. Mit den
mitgelieferten Rollen kommt das nicht vor.

Die letzte aktive Person mit „Zugriff verwalten“ lässt sich weder entfernen noch auf eine Rolle
ohne dieses Recht setzen („Gesperrt: letzte Person mit „Zugriff verwalten““). Ein deaktiviertes
Konto zählt dabei nicht; es steht in der Liste mit „inaktiv“ neben dem Namen.

Ist niemand erreichbar, der den Zugriff verwaltet, oder darf in einem laufenden Einsatz keine
aktive Person mehr „Zugriff verwalten“, bestimmt ein System-Admin oder eine Führungskraft der
Organisation im Notweg eine weitere Einsatzverwaltung: nur eine aktive Person der Organisation,
nur mit Grund und nur zusätzlich. Sie bekommt die mitgelieferte Rolle Einsatzverwaltung.
Entfernen oder herabstufen kann der Notweg niemanden. Das Einsatztagebuch hält Person, bisherige
Einsatzverwaltung und Grund fest („Einsatzverwaltung im Notweg bestimmt: Paul Probe. Bisherige
Einsatzverwaltung: Kim Leitung. Grund: …“), das Zugangsprotokoll der Administration Person,
Einsatz und Grund. Alle, die bisher aktiv den Zugriff verwalten, bekommen den Hinweis „Weitere
Einsatzverwaltung im Notweg bestimmt“, ohne Grund und ohne Namen. Am Spiegel einer anderen
Installation gibt es den Notweg nicht; dort trägt die Übernahme der Führung (siehe
[Instanzkopplung](instanzkopplung.md)). Ohne Netz ist der Notweg gesperrt.

Aufnehmen kann, wer „Zugriff verwalten“ darf, jede aktive Person der Organisation des Einsatzes, auch ohne
Rolle in der Administration. Die Auswahl „Benutzer …“ zeigt nur diese Personen, mit ihrem
Anzeigenamen; Personen anderer Organisationen, deaktivierte Konten und gekoppelte Geräte stehen
nicht darin. Ist niemand mehr übrig, zeigt sie „Keine weitere Person der Organisation“.

Die **Führungsstelle eines Mitglieds** ist der erste Vorschlag, wenn das Einsatztagebuch die
Person nach ihrem Rufnamen fragt.

### Einsatzverwaltung, Einsatzleiter und EL

Die **Einsatzverwaltung** ist ein Recht in der App, keine Funktion in der Lage: Sie bekommt
zunächst, wer den Einsatz anlegt, und das muss nicht der Einsatzleiter sein. Wer den Einsatz
führt, steht als **Einsatzleiter** in den Einsatzdaten; die Führungsfunktion **EL** heißt
„Einsatzleitung“. „Einsatzleitung“ und „Einsatzleiter“ meinen in der App immer diese Person bzw.
Funktion, nie eine Rolle.

Eine Ausnahme gilt bis auf Weiteres: Wer die Einsatzverwaltung trägt und keine Führungsfunktion
hat, gilt als EL. Der Kopf des Einsatzes nennt ihn dann „Einsatzleitung“, das Einsatztagebuch
„EL“, und Hinweise an EL erreichen ihn.

### Führungsfunktionen der Mitglieder

Eine Führungsstelle aus dem Katalog (EL, S1 bis S7, Führungshilfspersonal, Fachberater) ist die
Führungsfunktion des Mitglieds im Einsatz, die eine Quelle für „wer ist S2?“:

- Der Kopf des Einsatzes nennt die eigene Funktion, etwa „S2 Lage“; die Einsatzverwaltung ohne
  Funktion heißt dort „Einsatzleitung“, denn sie gilt als EL (siehe oben).
- Aufträge und Erinnerungen an S1 bis S6 zeigen hinter der Funktion die Namen der Mitglieder, die
  sie tragen, sonst „nicht vergeben“. Benachrichtigungen an eine Funktion erreichen diese
  Mitglieder, wenn sie zur Führung gehören (Recht „Zur Führung gehören“); für EL zuerst den
  Einsatzleiter der Führungsstelle, wenn er dazugehört.
- Das Organigramm zeigt den Kasten „Sachgebiete“ mit den geführten Sachgebieten, die Fernmeldeskizze ihre
  Zeichen im Kasten „Einsatzleitung“, der Kommunikationsplan die Namen in der Spalte „Besetzung“,
  Eigene Lage und Einsatzbericht die „Führungsfunktionen“.

Mehrere Mitglieder dürfen dieselbe Funktion tragen; dann gelten alle, und ihre Namen stehen
alphabetisch, getrennt durch Komma. Ein Modul braucht es dafür nicht: Wer den Einsatz liest, sieht
die Mitglieder samt Funktion. Ändert jemand eine Funktion, folgen diese Anzeigen auf jedem
offenen Schirm ohne Neuladen. Eine Funktion trägt nur, wer ein Konto hat und mit einer Rolle
Mitglied ist, die „Zur Führung gehören“ trägt (mitgeliefert: Einsatzverwaltung und
Führungspersonal): Mitarbeit und Beobachter können auf einen Auftrag oder einen Hinweis nicht
reagieren. Ihre Führungsstelle ist deshalb nur ein Freitext, der erste Vorschlag für den
ETB-Rufnamen; Anzeige und Hinweise kennen sie nicht als Funktion. Wer vor dieser Regel als
Mitarbeit oder Beobachter eine Funktion trug, behält ihre Angabe als Bezeichnung. Ein gekoppeltes Gerät sieht keine Namen. Nach der Schwärzung eines Einsatzes nennt
die App keine Namen mehr.

Entlassen im Personal berührt die Mitgliedschaft nicht: Wer entlassen ist und keine Funktion mehr
führen soll, dem nimmt sie, wer „Zugriff verwalten“ darf, im Reiter „Zugriff“ (Führungsstelle leeren) oder
entfernt ihn als Mitglied.

### Ohne Rolle im Einsatz

- Eine **Führungskraft der Organisation** liest jeden Einsatz der eigenen Organisation, schreibt
  darin aber nichts. Im Notfall bestimmt sie eine weitere Einsatzverwaltung, auch sich selbst
  (siehe oben).
- Ein **System-Admin** liest wie die Führungskraft jeden Einsatz der eigenen Organisation, den
  einer anderen Organisation nicht. Ändern darf er ohne Rolle nur an Einsätzen der eigenen
  Organisation, und dort nur die Verwaltungsangaben:
  Kopfdaten, Einstellungen, Führungsstelle, Aufbewahrungsfrist und Module. Einen abgeschlossenen
  Einsatz der eigenen Organisation öffnet er binnen 24 Stunden auch ohne Rolle wieder. In den Modulen selbst
  (Einsatztagebuch, Kräfte, Lagekarte …) schreibt er erst mit einer Rolle. Wie die Führungskraft
  geht er den Notweg zur Einsatzverwaltung.
- An einem Einsatz einer anderen Organisation schreibt ein System-Admin nur mit einer Rolle in
  diesem Einsatz.

Wo ein Recht fehlt, steht die Seite auf „Nur Ansicht“ und nennt das fehlende Recht.

### Wenn der Zugriff fehlt

Die App sagt an jeder Stelle, wer den Zugriff vergibt:

- Ist man in keinem Einsatz Mitglied, steht in der Einsatzliste unter „Keine Einsätze“: „In einen
  Einsatz aufnehmen kann nur dessen Einsatzverwaltung.“
- Öffnet man einen Einsatz über einen Link, ohne Mitglied zu sein, steht dort „Kein Zugriff auf
  diesen Einsatz · Zugriff vergibt, wer in diesem Einsatz „Zugriff verwalten“ darf.“ Einen Namen nennt die
  Seite hier nicht, weil die Person den Einsatz nicht sehen darf. Der einzige Knopf führt zur
  Einsatzliste.
- Ist die Lesefrist nach dem Abschluss oder die Aufbewahrungsfrist abgelaufen, steht dort
  „Einsatz nicht mehr einsehbar“ mit dem Grund, nach der Lesefrist etwa „Einsehen kann ihn nur
  noch, wer das Recht „Nach Ablauf der Lesefrist lesen“ hat.“
- Ist ein Modul für die eigene Rolle gesperrt oder ausgeblendet, nennt der Hinweis die Personen
  mit Namen, die Module freigeben: „Freigabe erteilt, wer „Module ein- und ausblenden“ darf: …“.
  Wer die Modulfreigaben selbst verwaltet, sieht stattdessen „Modulfreigaben öffnen“.

### Abgeschlossener Einsatz

Ein abgeschlossener Einsatz ist schreibgeschützt, auch für Einsatzverwaltung und System-Admin; nur
Aufbewahrungsfrist und Nachbereitung lassen sich noch ändern. Binnen 24 Stunden nach dem
Abschluss können alle mit dem Recht „Einsatz abschließen und wieder öffnen“ (mitgeliefert: die
Einsatzverwaltung) und System-Admins der Organisation des Einsatzes ihn mit Grund wieder öffnen;
danach ist er wieder aktiv und beschreibbar (siehe
[Einsatz abschließen und Einsatzbericht](einsatzabschluss.md)). Mitglieder lesen ihn noch 24 Stunden nach dem
Abschluss, danach nur noch Mitglieder mit dem Recht „Nach Ablauf der Lesefrist lesen“
(mitgeliefert: die Einsatzverwaltung), Führungskräfte der Organisation und System-Admins.
Nach Ablauf der Aufbewahrungsfrist liest ihn niemand mehr.
