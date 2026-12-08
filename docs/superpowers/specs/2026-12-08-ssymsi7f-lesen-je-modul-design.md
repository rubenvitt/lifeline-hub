# Lesen je Modul abwählbar (LLH-2526, schließt LLH-2527 ein)

Zunder: https://zunder.rubeen.dev/#/aufgabe/ssymsi7fxgusuut7yq6o3uyd
Zunder: https://zunder.rubeen.dev/#/aufgabe/dsj3wncl8j7kgm9cs1bpsrf2
Stand: 08.12.2026 · Route `entwurf` · Freigegeben von Ruben am 08.12.2026 · Paket LLH-2255 ·
Folgeaufgabe aus LLH-2282 (`2026-12-07-ryz4tkb6-rechtematrix-einsatzrollen-design.md`, ADR-0170)

## Abgestimmt am Checkpoint (08.12.2026)

| Frage | Entscheidung |
|---|---|
| Liest eine Führungskraft der Einsatz-Org, die Mitglied mit eingeschränkter Rolle ist, trotzdem alles? | **Ja, Org-Achse geht vor.** Das Entfernen aus dem Einsatz gibt nie mehr Lesen als die Mitgliedschaft. |
| Bekommt eine eigene Rolle ein später neu eingeführtes Modul zum Lesen? | **Nein, erst nach Bestätigung** (fail-closed wie beim Schreiben; Markierung aus LLH-2528). |
| ETB-Systemeinträge aus nicht lesbaren Modulen ausblenden? | **Nein, das ETB bleibt ganz.** Wer es nicht sehen soll, bekommt das ETB nicht zum Lesen. |
| LLH-2527: Wer fehlt an einer älteren gekoppelten Installation? | **Mit LLH-2526 umsetzen:** nur eine Mitgliedschaft, die weniger liest als „Beobachter“. |

Ohne Widerspruch mit vorgelegt und damit Teil des Wegs: Lesen als letzter Schritt in
`modul_freigabe`; Lesen ⊂ Erfassen ⊂ Schreiben mit 422 bei Widerspruch; Migration ergänzt Lesen in
bestehenden eigenen Rollen; ältere Kopplung ohne `rollen_lesen` sieht eingeschränkte
Mitgliedschaften nicht, Führungswechsel dorthin gesperrt; Rollenänderung trennt die Live-Verbindung.

## Absicht

Eine eigene Einsatzrolle soll ein Modul gar nicht sehen können, etwa „Betreuungsstelle“ ohne
Personal und Lagekarte, oder „Presse“ ohne Patienten und Personen. Bis hier liest jedes Mitglied alle
freigegebenen Module; abwählbar sind nur Erfassen und Schreiben.

## Anti-Ziele

- Eine bestehende Person liest nach dem Update weniger oder mehr als vorher.
- Ein Modul ist in der Navigation verborgen, aber über einen Zähler, Live-Ereignis, Querverweis,
  Druck, Hinweis oder den Ohne-Netz-Speicher doch zu lesen.
- Eine ältere gekoppelte Installation zeigt einer eingeschränkten Rolle mehr, als sie am Führer liest.

## Der Entwurf

### 1. Recht und Regeln

- Neues Recht `module:<m>:read` für jedes ausblendbare Modul (`recht.rs`, `Recht::ModulLesen`).
  Nicht ausblendbare Module (Einsatzdaten, Einstellungen) bleiben immer lesbar.
- **Lesen ⊂ Erfassen ⊂ Schreiben.** `vervollstaendigt` ergänzt Lesen zu Erfassen und Schreiben; der
  Server lehnt beim Speichern einer Rolle eine Menge, die dem widerspricht, mit 422 ab (wie heute
  Schreiben ⇒ Erfassen).
- Mitgelieferte Rollen lesen alle Module (Beobachter = „liest alles“). Gekoppelte Geräte lesen nach
  ihrer Ansicht (`Funktionsansicht::rechte` enthält Lesen für alle Module, die Ansicht schneidet
  weiter über `lese_module`).
- Einsatzrechte (`incident:*`) hängen nicht am Lesen.
- `grundstufe(rechte)` gibt `None`, wenn die Menge nicht einmal „Beobachter“ enthält, also nicht
  alle Module liest. Die Spalte `einsatz_rolle` trägt dann `beobachter` (Pflichtspalte, Anzeige für
  ältere Clients); kein Gate liest sie.

### 2. Lesen als letzter Schritt der Modulfreigabe

Alle Lesewege laufen durch `modul_freigabe` (`src/einsatz/berechtigung.rs`): das Lese-Gate jedes
Moduls, die `// Leseweg`-Stellen, Live-Kanal und Modulzähler (`erlaubte_module`), die Freigaben an
die Oberfläche (`modul_freigaben` → Navigation, Sprungpalette, Einsatzbericht). Statt
`fuehrung: bool` bekommt sie, wer fragt (`ModulLeser`: Mitglied mit Rechten, Gerät, Fremdleser
ohne Mitgliedschaft) und prüft nach Admin, Sichtbarkeit und Modulstufe:

> Mitglied ohne `module:<m>:read` und nicht Admin oder Führungskraft der Einsatz-Org →
> `sichtbar: false`, `zugriff: false`.

Damit greift das Recht an allen diesen Stellen auf einmal. Der Wächter
`freigabe_ohne_recht_nur_auf_lesewegen` bleibt: Ein Leseweg prüft danach auch das Leserecht im
Zielmodul.

### 3. Stellen außerhalb der Modulfreigabe

| Stelle | Neu |
|---|---|
| Zusammenführende Anzeigen (Lage-Dashboard, Lagemonitor-Zahlen, Einsatzkopf, Einsatzbericht) | Teile aus nicht lesbaren Modulen fallen weg, wie bei ausgeblendeten Modulen. |
| Benachrichtigungen (Funktionen, Modul-Schreiber, Push-Wortlaut) | nur an Personen, die das Modul lesen. |
| Live-Kanal | Ändert sich die Rechtemenge einer Mitgliedschaft (Rolle zugewiesen, Rolle bearbeitet), trennt der Server die Live-Verbindungen der Person in diesem Einsatz; der Neuaufbau prüft frisch. |
| Ohne-Netz-Speicher | hält nur Module mit `zugriff`; ein nicht mehr lesbares Modul verwirft der Client beim nächsten Kopf-Abruf. |

ETB und fertige Dokumente (Lageberichte) werden nicht gefiltert (Entscheidung oben).

### 4. Bestehende Rollen und Katalogstand

- `KATALOG_STAND` = 2; Eintrag `(2, "module:*:read")` in der Tabelle neuer Rechte aus LLH-2528.
- Eine Migration ergänzt in jeder eigenen Rolle (`einsatzrolle`) und in jedem Rechte-Abzug einer
  Mitgliedschaft mit eigener Rolle `module:<m>:read` für alle Module. Sie hebt `katalog_stand` der
  Rollen nicht: Die Rollen zeigen „Neue Rechte“ und weisen so auf das neue abwählbare Lesen hin.
- Ein später neues Modul bekommt eine eigene Rolle nicht von selbst (auch nicht zum Lesen).
- „Neue Rolle“ beginnt mit Lesen in allen Modulen; „Kopieren“ übernimmt die Menge.

### 5. Kopplung (mit LLH-2527)

- Neue Fähigkeit `rollen_lesen`, ausgehandelt beim Melden wie `rollen_rechte`.
- An ein Gegenüber ohne `rollen_lesen` geht eine Mitgliedschaft, die weniger liest als „Beobachter“
  (`grundstufe` = `None`), als **Löschung** statt als Zeile (`liefern::baue_zeile`, Stelle von
  `ohne_rollen_rechte_fuer`). Ändert sich die Fähigkeit (0→1 oder 1→0), legt der Führer die
  Mitgliedschaften des Einsatzes neu ins Log (Muster `resend_rollen_rechte`).
- Folgen am älteren Spiegel: Die Person ist dort kein Mitglied, trägt dort keine Führungsfunktion
  und bekommt dort keine Hinweise.
- **Führungswechsel** an ein Gegenüber ohne `rollen_lesen` ist gesperrt, solange im Einsatz eine
  solche Mitgliedschaft besteht (wie die Sperre aus LLH-2282). Der Vermerk beim Bestätigen einer
  vollzogenen Notübernahme nennt dann, dass diese Personen an der anderen Installation fehlen.

### 6. Oberfläche

- Rechtematrix: Spalte „Lesen“ links von „Erfassen“ und „Schreiben“, Gruppen-Häkchen mit
  Teilzustand wie bisher. Lesen abwählen nimmt Erfassen und Schreiben der Zeile mit; Schreiben
  anwählen bringt Lesen und Erfassen mit.
- Die „darf“-Zeile nennt die nicht lesbaren Module.
- Navigation, Zähler, Sprungpalette und Druck folgen der Server-Freigabe.

### 7. Doku

Kapitel `rechte-im-einsatz` und der Abschnitt zu Einsatzrollen in der Administration; eigenes ADR (ADR-0172), weil ADR-0170 seine 80 Zeilen schon
ausschöpft.

## Akzeptanz

- Eine Rolle ohne Lesen in einem Modul sieht das Modul nirgends (Navigation, Suche, Zähler, Live,
  Druck, Benachrichtigungen); der Server antwortet 403.
- Mitgelieferte Rollen und Geräte unverändert (Äquivalenztest).
- Bestehende eigene Rollen lesen nach dem Update wie vorher.
- Am älteren Spiegel hat eine Person, die weniger liest als Beobachter, keine Mitgliedschaft; kennt
  das Gegenüber `rollen_lesen`, gilt die volle Rolle.
