# Postfach: Alarmdepeschen per IMAP — Entwurf

Zunder: LLH-1195 (Epic LLH-1191). Grundlage: Alarm-Eingang LLH-1192 (ADR-0198, Design-Doc
`2026-12-24-sbpvrbkj-alarmuebernahme-design.md`), Adapter-Rahmen (ADR-0077).
Freigegeben von Ruben am 24.12.2026 (Freigabe an LLH-1195, alle sechs Entscheidungen):
Frage 1 „Die Anbindung ist selbst der Zugang“, Frage 2 „MAÜ als Folgeaufgabe, wartet auf ein
Beispiel“ (LLH-2668). Der gemeinsame Unterbau mit Divera (LLH-1193) kommt aus dessen Branch.

## Was es schon gibt

- **Alarm-Eingang:** Profile `normalform`, `boswatch`, `fireboard` (XML/JSON), `fe2` deuten eine
  Meldung in die Normalform (`alarmuebernahme::profil`). `einwurf::ablage::ablegen` legt sie roh ab
  (Doppelerkennung über `external_id`/`message_id`/Inhalt, Tagesgrenze), `einwurf_deuten_tx` macht
  den Vorschlag, `alarmuebernahme::nach_commit` schickt Live und Hinweis.
- **Freigabe des Aufgabenträgers (G2)** am Einwurf-Zugang: ohne Vermerk nur Ablage.
- **Adapter-Rahmen:** Art mit Geheimnissen, Feldern, Intervall; `abrufen` nur Netz, `uebernehmen`
  nur Datenbank in einer Transaktion, „Verbindung prüfen“, Störungshinweis. Hostfelder bestehen den
  Zielschutz, TLS über tokio-rustls wie bei SMTP.
- **Veranstaltungen** (D15) zeigen schon, wie ein Adapter Vorschläge schreibt.

## Ziele

1. Neue Adapterart **„Postfach (IMAP)“**: ein eigenes Postfach je Anbindung, IMAP über TLS (993),
   Abruf alle 15 s (Vorgabe 30 s, Mindestwert 15 s). Kein offener Port, kein SMTP-Empfänger.
2. Nur Mails von **freigegebenen Absendern** (Adressen oder `@domain`, Liste in den Einstellungen)
   werden gedeutet. Andere werden nicht abgelegt, aber gezählt: Die Anbindung zeigt „abgewiesen:
   Anzahl, zuletzt um, Absender“, das Protokoll nennt Adapter und Absenderdomain.
3. **Profile für Mails** (Einstellung der Anbindung):
   - **Freitext:** Schlüssel-Wert-Zeilen im Text („Stichwort: B 2“). Die Bezeichnungen je Feld sind
     einstellbar (mehrere je Feld, `;`-getrennt), Vorgaben: Einsatznummer, Stichwort, Meldebild,
     Meldung/Sachverhalt/Bemerkung, Ort, Straße, Hausnummer, PLZ, Gemeinde, Koordinaten
     (`lat, lon`), Alarmzeit, Mitteiler, Rückruf. Mehrzeilige Werte bis zur nächsten erkannten
     Bezeichnung. Ohne `Einsatznummer` keine `external_id`.
   - **Anhang:** der erste XML- oder JSON-Anhang geht an ein bestehendes Profil (Normalform,
     Fireboard, FE2), das die Anbindung wählt.
   - **MAÜ (Rheinland-Pfalz):** Folgeaufgabe LLH-2668 (Frage 2): Das Schema ist nicht
     öffentlich, es gibt keine Beispieldatei.
4. **Kennungen:** `message_id` = Message-ID der Mail (Wiederholung derselben Mail zählt nur),
   `external_id` = Einsatznummer, wenn das Profil eine liefert. Damit wird eine zweite Mail zum
   selben Einsatz ein Nachtrag. Betreff mit „Einsatzabschluss“/„Abschluss“ → `kind: abschluss`.
5. **Ablage wie beim Einwurf:** Rohdaten = nur der gedeutete Teil (Textkörper bzw. der verwendete
   Anhang) plus Betreff und Absender, keine weiteren Kopfzeilen, keine anderen Anhänge. Gelöscht
   mit Annahme/Verknüpfung oder nach 7 Tagen (E5), wie jede Alarmmeldung.
6. **Nach der Verarbeitung:** Die Mail wird als gelesen markiert; optional in einen einstellbaren
   Ordner verschoben. Nie gelöscht. Ein Cursor (UIDVALIDITY + letzte UID) je Anbindung sorgt dafür,
   dass keine Mail doppelt oder gar nicht verarbeitet wird, auch wenn jemand im Postfach liest.
   Bei der ersten Aktivierung beginnt er bei der neuesten Mail (alte Mails werden nicht
   nachträglich zu Vorschlägen).
7. **Probe ohne Einsatz:** Auf der Anbindung ein Bereich „Beispielmail prüfen“: Mail als Text
   (`.eml`-Quelltext) einfügen oder Datei wählen → zeigt Absender (freigegeben ja/nein), Profil und
   die erkannten Felder. Nichts wird gespeichert.
8. „Verbindung prüfen“ meldet Anmeldung, Ordner und Zahl der Mails, ohne etwas zu verarbeiten.

## Nicht-Ziele

- IMAP IDLE (Push): das Abfrageintervall reicht für den Anfang; IDLE braucht eine dauerhafte
  Verbindung außerhalb des Takts des Rahmens. Eigene Aufgabe, wenn 15 s zu langsam sind.
- STARTTLS auf 143, OAuth-Anmeldung (Microsoft 365/Gmail): eigene Aufgaben bei Bedarf.
- PDF-Anhänge, PGP/S/MIME-verschlüsselte Mails.
- Prüfung von SPF/DKIM der Absender (der `From`-Kopf ist fälschbar; Schutz sind das eigene
  Postfach, die Absenderliste, die Freigabe und der Klick eines Menschen, G1).

## Modell und Rahmen (abgestimmt mit LLH-1193 Divera, das denselben Weg braucht)

- **Entschieden (Frage 1):** Die Anbindung ist selbst der Zugang.
- `quelle_art` `adapter` (gemeinsam mit Divera/HiOrg), `zugang_id` = Adapter-ID,
  `profil` am Vorschlag. Ablage über `einwurf::ablage::ablegen` mit `zugang_id` = Adapter-ID.
- **Freigabe G2 an der Anbindung:** Spalten `freigabe_stelle`, `freigabe_am`,
  `freigabe_vermerkt_von/_at` an `adapter` (Migration nächste freie Nummer), gleiche Route und
  Admin-Spur wie am Einwurf-Zugang. Ohne Vermerk nur Ablage (`ohne_freigabe`).
- **Cursor:** neue Spalte `adapter.art_stand` (JSON), vom Rahmen vor `abrufen` gelesen und an die
  Art gegeben, von `uebernehmen` in derselben Transaktion geschrieben. Markieren/Verschieben passiert
  im nächsten Lauf für alles bis zum Cursor, also erst nach dem Commit; geht der Commit schief,
  wird die Mail erneut gelesen und die Doppelerkennung fängt es.
- **Nach dem Commit:** `Uebernahme::nach_commit` bekommt Pool und Live (async), damit Hinweis und
  Quittungen wie beim Einwurf laufen.
- Deutung je Meldung und „letzte Meldung“ zeigt die Anbindung wie der Einwurf-Zugang.
- Crates: `async-imap` (Tokio, über die geprüfte IP und tokio-rustls), `mail-parser` (MIME,
  Zeichensätze wie ISO-8859-1, Quoted-Printable). Lizenzen MIT/Apache.

## Oberfläche und Doku

- Anbindungen → „Postfach (IMAP)“ anlegen: Server, Port (993), Benutzer, Passwort (Geheimnis),
  Ordner (Vorgabe INBOX), Zielordner (optional), Absender, Profil, bei Freitext die Bezeichnungen,
  bei Anhang das Anhangsprofil. Dazu Freigabe vermerken, Probealarm, „Beispielmail prüfen“.
- Kein Erklärtext in der UI; Anwenderkapitel „Alarmübernahme“ bekommt den Abschnitt „Postfach“
  mit Beispiel für Freitext. Bilder hell/dunkel.

## Lieferung

1. **PR 1 Server:** Art, Profile Freitext/Anhang, Cursor, Freigabe am Adapter, Probe-Route
   `POST /api/admin/adapters/{id}/mail-test`, Tests mit Beispieldepeschen (Freitext, Fireboard-XML,
   FE2-JSON) gegen einen IMAP-Testserver im Test (In-Process-Doppel).
2. **PR 2 Oberfläche + Doku.**
3. **MAÜ** in LLH-2668, sobald eine Beispieldatei da ist.

Je PR gegen `alpha`, Auto-Merge.

## Abweichung vom Akzeptanzkriterium

„Eine Beispieldepesche je Profil (Freitext, XML, MAÜ)“: Freitext und XML ja; MAÜ hängt an einer
echten Beispieldatei (LLH-2668).

## Nachträge aus der Umsetzung

- **Markieren nach dem Commit:** Der Abruf holt mit `BODY.PEEK[]` und ändert nichts. Die
  übernommenen UIDs stehen im Stand (`erledigt`); der nächste Lauf markiert sie als gelesen und
  verschiebt sie (MOVE). Eine ungelesene Mail ist also noch nicht verarbeitet. Unlesbare und
  abgewiesene Mails bleiben ungelesen liegen.
- **Stand der Anbindung** (`adapter.art_stand`, JSON): Schlüssel aus Server, Port, Benutzer und
  Ordner, Cursor (UIDVALIDITY, UID), `erledigt`, Zählung der Abgewiesenen (Anzahl, zuletzt,
  Absender). Ändert sich der Schlüssel oder die UIDVALIDITY, setzt der nächste Lauf die Basis neu.
- **Grenzen:** höchstens 20 neue Mails je Lauf (der Rest im nächsten), eine Mail bis 2 MiB, ein
  Anhang bis 512 KiB, die Sitzung liest höchstens 44 MiB (eigener Lesedeckel, der Puffer von
  `async-imap` wüchse bis 512 MiB), Sitzung 120 s.
- **Ablage fehlt oder kein MOVE:** Die Mails bleiben gelesen im Ordner, der Abruf läuft weiter;
  „Verbindung prüfen“ prüft den Ablageordner mit EXAMINE.
- **Zeiten im Freitext** ohne Versatz gelten in der Zeitzone der Org.

