---
titel: Mehrere Bildschirme
gruppen: [alle, fuehrung]
reihenfolge: 55
quellen: [frontend/src/arbeitsplatz/, frontend/src/alarm/arbeitsplatzAlarm.ts, frontend/src/components/Datensicht.tsx, frontend/src/anzeige/Ortsfeld.tsx, frontend/src/lebenslinie/rahmen/Einsatzmenue.tsx, frontend/src/geraet/LagemonitorPage.tsx, crates/lifeline-fachmodule/src/lagemonitor.rs, src-tauri/src/fenster_merken.rs, src-tauri/src/menue.rs, src-tauri/src/main.rs]
---

## Überblick

An einem Führungsplatz stehen oft zwei Bildschirme, im Führungsfahrzeug manchmal dazu ein großer
Fernseher für den ganzen Raum. Lifeline Hub nutzt sie mit mehreren Fenstern derselben Anmeldung:
Ein Fenster zeigt etwa Meldungen und Einsatztagebuch, das zweite die Lagekarte, der Fernseher die
**Wand**. Die Fenster wissen voneinander und teilen sich die Arbeit: Ein Alarm klingt einmal,
der Einsatz wechselt in allen Fenstern mit, und „Auf Karte zeigen“ springt in der Karte nebenan.

Mit einem Bildschirm und einem Fenster ändert sich nichts. Für den Einsatz im Fahrzeug ist die
Desktop-App der empfohlene Weg: Nur sie merkt sich Fenster und Bildschirme und stellt sie beim
Start wieder her.

## Abläufe

### Ein zweites Fenster öffnen

In der Desktop-App:

1. Im Menü „Fenster“ (unter Windows und Linux im Menü „Lifeline Hub“) „Neues Fenster“ wählen,
   oder **⌘N** bzw. **Strg+N** drücken.
2. Das neue Fenster auf den zweiten Bildschirm ziehen und dort die gewünschte Seite öffnen, etwa
   die Lagekarte.
3. Beim nächsten Start öffnet die Desktop-App beide Fenster wieder auf ihrem Bildschirm, in ihrer
   Größe und mit der zuletzt offenen Seite.

Im Browser entsteht das zweite Fenster mit „Im anderen Fenster öffnen“ (nächster Ablauf). Chrome
und Edge legen es dabei gleich auf den anderen Bildschirm (siehe Hintergrund).

### Eine Seite im anderen Fenster öffnen

1. Mit der rechten Maustaste auf eine Zeile einer Liste klicken, etwa eine Person unter
   „Betroffene“, und „Im anderen Fenster öffnen“ wählen. Der Eintrag steht in Listen mit
   Kontextmenü, deren Zeilen eine eigene Seite haben.

   ![Liste der Betroffenen mit dem Kontextmenü einer Zeile, zuletzt der Eintrag „Im anderen Fenster öffnen“](../bilder/mehrere-bildschirme/im-anderen-fenster.png)

2. Alternativ in der Sprungpalette (**Strg+K**, am Mac **⌘K**) einen Treffer wählen und
   **Strg+↵** (am Mac **⌘↵**) drücken.
3. Die Seite öffnet im zuletzt bedienten anderen Fenster; das eigene Fenster bleibt, wo es war.
   Ist kein anderes Fenster offen, entsteht ein neues.

### Auf der Karte nebenan zeigen

1. In einem Fenster die Lagekarte des Einsatzes öffnen.
2. Im anderen Fenster „Auf Karte zeigen“ oder „Auf Lagekarte zeigen“ wählen, etwa an einem
   Gefahrengebiet, einem Einsatzabschnitt, einem Auftrag oder einer Betreuungsstelle. In der
   Sprungpalette führt eine eingegebene Koordinate zum Treffer „Auf Lagekarte zeigen“.
3. Die Karte nebenan springt an die Stelle. Das eigene Fenster bleibt, wo es war.

Ist keine Lagekarte des Einsatzes nebenan offen, öffnet die Karte wie bisher im eigenen Fenster.

### Einen Ort auf der Karte nebenan wählen

1. In einem Fenster die Lagekarte des Einsatzes öffnen.
2. Im anderen Fenster an einem Ortsfeld „Auf Karte wählen“ wählen. Der Knopf bleibt gedrückt,
   daneben steht „Abbrechen“; die Karte nebenan zeigt „Ort wählen“.
3. In der Karte nebenan auf den Ort tippen. Das Ortsfeld übernimmt den Punkt.

Ohne Karte nebenan wird der Ort wie bisher im eigenen Fenster gewählt.

### Die Wand für den Fernseher öffnen

Für Personen mit Leserecht auf das Lagebild:

1. Den Fernseher am Rechner als **erweiterten** Bildschirm einrichten, nicht gespiegelt (unter
   Windows mit **Win+P**, „Erweitern“).
2. In der neuen Oberfläche links oben den Namen des Einsatzes wählen, dann „Wand öffnen“. In der
   Desktop-App steht „Wand öffnen“ auch im Menü „Fenster“ (unter Windows und Linux im Menü
   „Lifeline Hub“) und öffnet die Wand des Einsatzes, in dem das vordere Fenster steht.
3. Steht die Wand nicht schon auf dem Fernseher, das Fenster dorthin ziehen. Dann „Vollbild“
   wählen.

   ![Wand im Querformat: oben die Zeile „Handlungsbedarf“, darunter die Lagekarte mit Gefahrengebieten und die Kachel Meldungen, rechts die Kacheln Betroffene, Kräfte und Belegung der Unfallhilfsstellen, unten die Statusleiste mit „Wand“ und den Knöpfen „Vollbild“ und „Wand schließen“](../bilder/mehrere-bildschirme/wand.png)

4. Zum Beenden „Wand schließen“ wählen.

### Fehlende Fenster öffnen

In der Desktop-App:

1. Fehlte beim Start ein Bildschirm (Laptop allein, Fernseher aus), steht im Menü „Fenster“
   (unter Windows und Linux im Menü „Lifeline Hub“) etwa „Fehlende Fenster öffnen: Nebenfenster,
   Wand“.
2. Den Bildschirm anschließen und den Eintrag wählen. Jedes fehlende Fenster öffnet auf seinem
   Bildschirm; ist der noch nicht da, versetzt neben dem vorderen Fenster.

## Hintergrund

### Ein Arbeitsplatz, mehrere Fenster

![Skizze: Schirm 1 mit Meldungen, Alarmzeile und Ton, Schirm 2 mit der Lagekarte, auf der „Auf Karte zeigen“ landet, Fernseher mit der Wand ohne Ton und ohne Namen; alle drei sind Fenster derselben Anmeldung auf einem Rechner und folgen gemeinsam dem Einsatz und dem Licht](../bilder/mehrere-bildschirme/skizze-arbeitsplatz.png)

Ein **Arbeitsplatz** sind alle Fenster und Tabs derselben persönlichen Anmeldung in derselben
Desktop-App oder demselben Browser auf diesem Rechner. Fenster in einem anderen Browser oder auf
einem anderen Rechner gehören nicht dazu, gekoppelte Geräte auch nicht. Für den Arbeitsplatz
gilt:

- **Ein Ton je Arbeitsplatz.** Ein neuer Alarm klingt genau einmal, egal wie viele Fenster offen
  sind, in der neuen wie in der bisherigen Oberfläche. Es spielt das zuletzt bediente Fenster im
  selben Einsatz; ist dort der Ton gesperrt oder antwortet es nicht, spielt ein anderes. Die
  Systemmitteilung der Desktop-App erscheint ebenfalls einmal.
- **Die Alarmzeile steht im zuletzt bedienten Fenster** (neue Oberfläche). Die anderen Fenster
  zeigen den Alarm nur an der Glocke, damit er dort nicht die Karte verschiebt. Als bedient zählt
  ein Klick oder Tippen, eine Taste oder der Fokus.
- **„Gesehen“ und „Gelesen“** an einem Alarm oder Eingang gelten sofort in allen Fenstern, nicht
  erst beim nächsten Abruf.
- **Der Einsatz folgt.** Wechselt ein Fenster in einen anderen Einsatz, wechseln die anderen
  Fenster mit, die in einem Einsatz stehen, und behalten ihr Modul: Wer links ins andere
  Einsatztagebuch wechselt, hat rechts die Lagekarte des anderen Einsatzes. Fenster außerhalb
  eines Einsatzes (Einsatzliste, Verwaltung) bleiben stehen. Ein Fenster mit einer
  ungespeicherten Eingabe folgt erst, wenn sie gespeichert oder verworfen ist. Neu laden oder ein neues
  Fenster ziehen niemanden mit.
- **Licht, Hand und Helligkeit** gelten für alle Fenster, die Wand eingeschlossen.
- **Abmelden** in einem Fenster meldet alle Fenster ab und schließt die Wand.
- **Angefangene Eingaben bleiben am Fenster.** Ein halb geschriebener Eintrag erscheint nicht im
  anderen Fenster.
- **Ziel ist nur ein Fenster, das zu sehen ist.** Ein verdeckter Tab bekommt weder „Im anderen
  Fenster öffnen“ noch „Auf Karte zeigen“. Die Wand ist nie Ziel.

Jedes Fenster hält eine eigene Verbindung zum Server und lädt seine Seite selbst; der Arbeitsplatz
tauscht nur Hinweise zwischen den Fenstern auf demselben Rechner aus, keine Einsatzdaten.

### Die Wand

Die Wand ist ein Fenster des Arbeitsplatzes für den Fernseher. Sie zeigt dasselbe wie der
[Lagemonitor](lagemonitor.md): die Zeile „Handlungsbedarf“, die Lagekarte, die Kacheln und die
Statusleiste, in der „Wand“ steht. Sie zeigt **keine Namen von Personen** und keinen
Meldungstext, spielt keinen Ton und wird nicht bedient; nur „Vollbild“ und „Wand schließen“
nehmen einen Klick an.

- **Nie mehr als der Lagemonitor.** Am Fernseher liest der ganze Raum mit. Darum zeigt die Wand
  nur, was ein gekoppelter Lagemonitor zeigt, auch wenn die angemeldete Person mehr sehen darf.
  Module, für die ihr das Leserecht fehlt, fehlen auch auf der Wand.
- **Recht:** „Wand öffnen“ steht nur mit Leserecht auf das Lagebild im Menü des Einsatzes.
- **Sie folgt** dem Einsatz des Arbeitsplatzes und dem Licht.
- **Sie hängt an der Anmeldung am Platz.** Wer sich abmeldet, schaltet auch die Wand ab. Für einen
  Fernseher ohne eigenen Rechner am Platz, etwa im Zelt, bleibt der gekoppelte Lagemonitor auf
  einem eigenen Gerät (Kapitel [Geräte koppeln](geraete-koppeln.md)).
- **Erweitert, nicht gespiegelt:** Ein gespiegelter Fernseher zeigt dasselbe wie der
  Arbeitsbildschirm; die Wand braucht einen eigenen Bildschirm.
- **„Wand schließen“** schließt das Fenster, das „Wand öffnen“ geöffnet hat. Wurde die Adresse der
  Wand von Hand eingegeben, lässt der Browser das Fenster offen, und es kehrt in den Einsatz
  zurück.
- **In der bisherigen Oberfläche** gibt es „Wand öffnen“ nur im Menü der Desktop-App.

### Fenster merken in der Desktop-App

Die Desktop-App merkt sich je Fenster den Bildschirm, Lage und Größe, ob es maximiert oder im
Vollbild war, und die zuletzt offene Seite, höchstens acht Fenster. Von der Seite merkt sie nur
den Ort in der App, keine Suche und keine Filter. Gemerkt wird auf dem Rechner, nicht am Server.

- **Beim Start** öffnet das Arbeitsfenster immer, auf seinem Bildschirm, wenn es den noch gibt.
  Nebenfenster und Wand öffnen nur auf ihrem eigenen Bildschirm; fehlt er, bleiben sie zu und
  stehen unter „Fehlende Fenster öffnen“, statt sich auf einem anderen Bildschirm zu stapeln.
- **Die erste Wand** legt die Desktop-App auf den größten Bildschirm, auf dem noch kein Fenster
  der App steht, im Fahrzeug also auf den Fernseher.
- **Nach einem Serverwechsel** beginnt jedes Fenster auf der Startseite; fehlende Fenster des
  alten Servers kommen nicht wieder.

### Im Browser

Der Browser merkt sich keine Fensterlage. In **Chrome und Edge** öffnen „Im anderen Fenster
öffnen“ und „Wand öffnen“ ihr Fenster direkt auf einem anderen Bildschirm, so groß wie dieser:
die Wand auf dem größten anderen, ein Nebenfenster auf dem nächsten, bei drei Bildschirmen nie
auf dem größten.

- Dafür fragt der Browser beim ersten Öffnen mit zwei Bildschirmen einmal, ob die Seite Fenster
  auf allen Bildschirmen verwalten darf. Wer nicht binnen drei Sekunden zustimmt, bekommt das
  Fenster wie gewohnt; die Zustimmung gilt beim nächsten Mal. Abgelehnt bleibt es immer beim
  gewohnten Fenster. Zurücknehmen oder nachträglich erlauben geht über das Schloss in der
  Adresszeile, Website-Einstellungen, „Fensterverwaltung“.
- Mit einem Bildschirm fragt der Browser nichts.
- **Safari und Firefox** kennen das nicht: Das Fenster öffnet wie gewohnt und wird von Hand auf
  den Bildschirm gezogen.
- Ganz ohne Rand steht die Wand erst mit „Vollbild“.
