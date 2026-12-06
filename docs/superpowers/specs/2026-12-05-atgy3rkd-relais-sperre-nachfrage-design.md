# iOS-Push über den Hub: Sperre des Relais früher aufheben, kein Rückfall über den ELW (LLH-2338)

Zunder: https://zunder.rubeen.dev/#/aufgabe/atgy3rkd2eah7p8mtur9gy2l
Größe: kleine Änderung (kurzes Design-Doc). Lösungsweg abgestimmt am 05.12.2026 (Rückfrage in
Zunder: „Nein, Risiko dokumentieren“ und „Leeres senden alle 15 min“).

## Absicht

Sperrt das Push-Relais einen Hub, bekommen die iPhones seiner Konten keinen Push, auch keinen
Alarm, auch nicht am gekoppelten ELW. Heute merkt der Hub das Entsperren frühestens 24 Stunden
nach der letzten Abweisung, und auch dann erst mit dem nächsten echten Versand. Vor der Beta soll
entschieden sein, ob der ELW einspringt, und die Zeit bis zum Entsperren soll so kurz werden,
wie es ohne Umbau am Relais geht.

## Entscheidung 1: kein Rückfall über den ELW

[ADR-0095](../../architektur/entscheidungen/ADR-0095-ein-am-relais-gesperrter-hub-wird-am-elw-angezeigt-nicht-ersetzt.md)
bleibt: Der ELW zeigt die Sperre an und springt nicht ein. Gründe, in R54 (Kapitel 11)
nachgetragen:

- Die iPhones sind am Hub angemeldet. Der ELW hat weder ihre Token noch ihre Schlüssel für die
  Ende-zu-Ende-Verschlüsselung; ein Rückfall bräuchte einen neuen Weg, Gerätegeheimnisse vom Hub
  an den ELW zu verteilen.
- Eine Sperre von Hand gilt Missbrauch oder einem abgeflossenen Geheimnis. Ein Rückfall würde
  sie mit Absicht umgehen.
- **Abgleich mit LLH-2209 (ADR-0130):** Hat sich der Hub selbst gesperrt (≥ 200 Meldungen in
  24 h, davon ≥ 90 % `token_ungueltig`), schickte der ELW dieselben toten Token und sperrte sich
  selbst; dann bekämen auch seine eigenen Konten nichts. Für einen echten Hub ist die
  Selbstsperre unwahrscheinlich: Er löscht jede Anmeldung beim ersten `token_ungueltig`
  (`repo::erloschen`), jedes tote Gerät zählt also höchstens einmal; es bräuchte mehr als 180
  verschiedene tote Geräte an einem Tag.

Die Einsatzleitung sichert Wichtiges bei einer Sperre weiter über Funk oder Telefon ab (Band
„iOS-Push über den Hub … wird nicht zugestellt“ mit Weg in den Kommunikationsplan, LLH-2074).

## Entscheidung 2: Nachfrage alle 15 Minuten mit leerem `senden`

Das Relais prüft Zugang und Sperre vor allem anderen (`push-relais/src/senden.rs`): Ein
`POST /v1/senden` mit `{"nachrichten": []}` antwortet heute schon 403 `gesperrt` oder 200 mit
`{"ergebnisse": []}`, zählt in keiner Grenze (Minute: 0 Nachrichten; Selbstsperre: keine
Meldung) und braucht keinen neuen Stand des Relais.

- **Frist:** `SPERRE_GILT_STUNDEN = 24` wird `SPERRE_GILT_MINUTEN = 15` (`src/ios_push/mod.rs`,
  Abfrage in `repo::relais_zugang`). Ein Versand innerhalb der Frist geht wie bisher nicht hinaus;
  danach versucht ihn der nächste Versand einmal.
- **Nachfrage:** `IosPush` bekommt eine Nachfrage, die minütlich (eigener Task, gestartet in
  `src/main.rs` direkt nach `IosPush::einrichten`) prüft: Steht eine Sperre und ist sie älter als
  die Frist, ruft sie `senden(&[])`. Nimmt das Relais an, fällt die Sperre wie bei einem echten
  Versand (`repo::relais_sperre_aufheben`); antwortet es 403, gilt sie ab jetzt neu. Ohne Sperre
  und innerhalb der Frist kein Kontakt. Netzfehler und 429 ändern nichts, die nächste Minute
  versucht es nach Ablauf wieder. So fragt ein gesperrter Server etwa alle 15 Minuten einmal
  nach.
- **Log:** Die `warn`-Zeile zur Sperre kommt nur beim Wechsel von „nicht gesperrt“ zu
  „gesperrt“, nicht bei jeder erneuten Abweisung (sonst 96 Zeilen am Tag); eine erneute
  Abweisung ist `debug`. Das Entsperren bleibt eine `info`-Zeile. *(eigene Entscheidung)*
- **Wirkung am ELW:** `ios_push_gesperrt_seit` in der Meldeantwort fällt mit dem nächsten Melden
  nach dem Entsperren weg; Band und Hinweis an der Kopplung verschwinden ohne echten Push.
  `relais_gesperrt` (Seite „Benachrichtigungen“) und die Warnung auf „Instanzkopplung“ ebenso.
- **Relais:** kein Codeumbau. Ein Test hält fest, dass ein leeres `senden` als Statusabfrage
  funktioniert (gesperrt → 403, entsperrt → 200 mit leerer Liste, zählt nicht); die Regel kommt
  in `push-relais/AGENTS.md` („Wire deutsch und additiv“: leeres `senden` bleibt gültig).

## Ansätze

| Weg | Was er kostet | Wahl |
|---|---|---|
| a) Leeres `senden` alle 15 min, Frist 15 min | Ein Task im Hub, ein Relais-Test; kein neuer Relais-Stand | **gewählt** |
| b) Nur Frist kürzen (24 h → 1 h) | Kleinster Umbau; Band und Warnungen bleiben, bis ein echter Push kommt | verworfen |
| c) Neue Statusroute am Relais (`GET /v1/server/status`) | Neues Wire, neues Ausrollen des Relais, kein Mehrwert gegenüber a | verworfen |
| Rückfall: ELW stellt selbst zu | Verteilung von Gerätegeheimnissen, umgeht Sperren, Selbstsperre des ELW | verworfen |

## Nicht-Ziele

- Kein Rückfall über den ELW, keine Eingangsmeldung zur Sperre (ADR-0095 bleibt).
- Kein Umbau am Relais, keine neue Route, kein neues Wire-Feld.
- Keine Schalter für Frist oder Takt in der Konfiguration.

## Was sich mitzieht

- Neue ADR (nächste freie Nummer): „Ein am Relais gesperrter Server fragt alle 15 Minuten mit
  leerem `senden` nach“, Regeln: Frist 15 min; Nachfrage nur mit Sperre und nach Ablauf; das
  Relais beantwortet ein leeres `senden` nach Zugang und Sperre, ohne zu zählen; der ELW springt
  weiter nicht ein (Verweis ADR-0095). ADR-0095 bleibt unverändert (unveränderlich).
- Doku: `src/AGENTS.md` (iOS-Push, Zugang zum Relais), `src/instanz/melden.rs` (Doku-Kommentar),
  `docs/architektur/06-laufzeitsicht.md`, R54 in `docs/architektur/11-risiken-und-technische-schulden.md`,
  `docs/betrieb/push-relais.md` („Server sperren und entsperren“),
  `docs/anwender/kapitel/instanzkopplung.md` („iOS-Push über den Hub“: „frühestens einen Tag“ →
  „innerhalb von etwa 15 Minuten“).

## Dem Bauenden überlassen

- Name und Ort der Nachfrage-Funktion in `src/ios_push/mod.rs`; Tests gegen das vorhandene
  Relais-Doppel in `src/ios_push/tests.rs` (gesperrt+abgelaufen+200 → Sperre weg; 403 → erneuert;
  ohne Sperre oder innerhalb der Frist → kein Aufruf).
- Der Task endet mit dem Prozess; kein eigenes Stoppsignal nötig.
