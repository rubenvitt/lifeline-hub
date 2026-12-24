# Postfach: Alarmdepeschen per IMAP — Plan

Zunder: LLH-1195. Design-Doc: `docs/superpowers/specs/2026-12-24-h102pt2t-postfach-alarme-design.md`.
Gemeinsamer Unterbau (quelle_art `adapter`, Freigabe an der Anbindung, Ablage einer
Adapter-Meldung, `nach_commit` mit Pool und Live) kommt aus dem Divera-Branch; dieser Plan stapelt
darauf.

## PR 1 — Server

1. **Freitext-Profil** `alarmuebernahme::freitext`: Bezeichnungen je Feld (Vorgaben, einstellbar,
   längste zuerst), Trenner `:`/`=`/Tab/zwei Leerzeichen, mehrzeilige Werte, Straße mit Nummer,
   Koordinaten, Zeiten in der Zone der Org. Tests mit Beispieldepeschen.
2. **Mail** `adapter::postfach::mail`: `lesen` (mail-parser, Zeichensätze, nur XML/JSON-Anhänge bis
   512 KiB), `Absenderliste` (Adressen und `@domain`), `deuten` nach Profil (Freitext oder Anhang an
   Normalform/Fireboard/FE2), Kennungen (Message-ID, Einsatznummer), Ende im Betreff, Rohdaten
   gedeckelt. Tests: Latin-1/QP, Fireboard-XML, FE2-JSON ohne Geheimnis, Abschluss, Deckel.
3. **IMAP** `adapter::postfach::imap`: Verbindung zur geprüften IP, TLS, Lesedeckel, LOGIN,
   SELECT/EXAMINE, Basis, erledigte markieren und verschieben, neue UIDs, Umschlag/Größe,
   `BODY.PEEK[]`. Tests gegen einen Schein-Server über `duplex` mit TLS.
4. **Art** `adapter::postfach::art`: Felder (mit Bezeichnungen des Freitexts), `check_extra`,
   `abrufen` mit Stand aus `adapter.art_stand`, Übernahme legt jede Mail über die gemeinsame Hilfe
   ab und schreibt den Stand; nach dem Commit Live, Hinweis, Quittungen. Registrierung in
   `Verzeichnis::produktiv()`.
5. **Rahmen:** Migration `adapter.art_stand`, `Adapter`-Zeile und `AbrufKontext::art_stand()`.
6. **Route** `POST /api/admin/adapters/{id}/mail-test`: Mail als Text, Antwort Absender
   (freigegeben ja/nein), Profil, erkannte Felder; speichert nichts. Zählung der Abgewiesenen in
   der Antwort der Anbindung. Typ-Codegen.
7. Gates (`check-all.sh --geaendert --ohne-e2e`), PR gegen `alpha`, Auto-Merge.

## PR 2 — Oberfläche und Doku

Anbindungen: Formular „Postfach (IMAP)“, Freigabe, Probealarm, „Beispielmail prüfen“, Zählung der
Abgewiesenen. Anwenderkapitel „Alarmübernahme“, Abschnitt „Postfach“. Bilder hell und dunkel.
