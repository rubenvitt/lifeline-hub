---
titel: Neuigkeiten
gruppen: [alle]
reihenfolge: 70
quellen: [crates/lifeline-fachmodule/src/versionsstand/, src/routes/versionsstand.rs, crates/lifeline-fachmodule/src/benutzer_einstellungen/mod.rs, migrations/0435_neuigkeiten_lesestand_je_person.sql, frontend/src/neuigkeiten/, frontend/scripts/changelog-zerlegen.mjs]
---

## Überblick

Unter **Neuigkeiten** steht, was sich in der Anwendung geändert hat: je Version, getrennt nach
Kanal (Alpha, Beta, Stabil). Nach einer Aktualisierung zeigt die Seite zuerst, was seit der
zuletzt gelaufenen Version dazugekommen ist. Jede angemeldete Person kann sie lesen, eine Rolle
braucht es dafür nicht.

## Abläufe

### Neuigkeiten öffnen

1. Das Benutzermenü öffnen.
2. „Neuigkeiten“ wählen.
3. Oben steht „Seit der zuletzt gesehenen Version“, wenn es seit dem letzten Start eine neue Version
   gab. Darunter steht das Archiv aller Versionen, neueste zuerst.
4. Mit den Schaltflächen „Alle“, „Alpha“, „Beta“ oder „Stabil“ wird das Archiv auf einen Kanal
   beschränkt.

   ![Seite „Neuigkeiten“ mit dem Paneel „Archiv“, den Schaltflächen „Alle“, „Alpha“, „Beta“ und „Stabil“ und der neuesten Version mit Kanal, Datum und ihren Änderungen](../bilder/neuigkeiten/neuigkeiten.png)

5. Ein langer stabiler Eintrag zeigt zuerst den Anfang. „Vollständig anzeigen“ blendet den Rest
   ein.

### Hinweis nach einer Aktualisierung

1. Nach dem Anmelden erscheint auf der Einsatzliste oben eine Karte „Neu seit …“, mit der Anzahl
   der neuen Versionen des laufenden Kanals.
2. „Neuigkeiten ansehen“ öffnet die Seite.
3. Das Kreuz an der Karte schließt sie, ohne die Seite zu öffnen.

Im Benutzermenü steht neben „Neuigkeiten“ ein Punkt, solange die laufende Version noch nicht
gelesen ist.

## Hintergrund

**Lesestand gilt je Person.** Öffnet eine Person die Seite oder schließt sie die Karte, gilt die
laufende Version nur für sie als gelesen. Karte und Punkt verschwinden nur bei ihr; alle anderen
sehen beides weiter, bis sie selbst gelesen haben. Wer neu angelegt wird, sieht einmal die
Neuigkeiten der letzten Aktualisierung des Servers. Auf einem Server, der seit seiner
Einrichtung nie aktualisiert wurde, gibt es nichts zu lesen.

**Kanäle.** Eine Alpha-Version trägt im Namen `-alpha`, eine Beta-Version `-beta`. Alles andere ist
ein stabiles Release. Ein Wechsel in den stabilen Kanal zeigt das stabile Release, das die
Änderungen aller Vorabversionen seit dem letzten stabilen Stand zusammenfasst.

**App noch nicht aktualisiert.** Nach einem Update des Servers läuft im Browser oft noch die
vorige Fassung der App, bis jemand sie über die Meldung zur Aktualisierung neu lädt. Diese Fassung
kennt die neuen Notizen noch nicht. Die Seite sagt das dann oben, und der Lesestand bleibt
unverändert, bis die neue Fassung geladen ist. Der Punkt im Benutzermenü bleibt so lange stehen.

**Beta.** Solange es keine Beta-Versionen gibt, bleibt der Kanal leer, und die Seite sagt das.

**Ohne Netz.** Die Neuigkeiten sind mit der Anwendung ausgeliefert und lesbar, ohne Verbindung zum
Server. Den Lesestand kann der Server nur ändern, wenn er erreichbar ist. Ohne Verbindung erscheint
deshalb keine Karte, weil der Versionsstand nicht geladen werden kann.
