# LLH-2670 Fahrzeugstatus (FMS) aus Divera 24/7 — Entwurf

Stand 29.12.2026 · Zunder LLH-2670 (Teil von LLH-1191, Nachzug aus LLH-1193) · Basis alpha
`e33f04ae`. Grundlage: Divera-Swagger `api_v2_pull.yaml` und `api_v1.yaml` (Fassung 4.1.1, am
29.12. von api.divera247.com gelesen), Adapter-Rahmen (LLH-2017), Divera-Alarm-Adapter (LLH-1193).

## Kurzfassung

Ein neuer Adapter „Divera 24/7 · Fahrzeugstatus“ ruft alle 30 s den FMS-Status der Divera-Fahrzeuge
ab. Wer den Adapter einrichtet, ordnet einmal jedem Divera-Fahrzeug ein Fahrzeug aus den Stammdaten
zu. Wechselt ein zugeordnetes Fahrzeug in Divera den Status, setzt der Hub denselben Status an
diesem Fahrzeug in jedem laufenden Einsatz, in dem es disponiert ist, mit ETB, Zeitachse und
Live-Meldung wie bei einem Wechsel von Hand. Ohne Zuordnung passiert nichts.

Rückmeldungen zum Alarm und die Verfügbarkeit der Helfer sind Personendaten. Sie sind **nicht**
Teil dieses Entwurfs, sondern werden als eigene Aufgabe mit eigener Datenschutzprüfung geführt
(siehe „Rückmeldungen und Verfügbarkeit“).

## Was die Divera-API hergibt (geprüft 29.12.)

- `GET /api/v2/pull/vehicle-status` liefert je Fahrzeug: `id` (Divera-ID), `name`
  (Funkrufname), `shortname`/`fullname` (Fahrzeugtyp), `fmsstatus` (0–9, die bekannte
  FMS-Bedeutung), `fmsstatus_id` (Divera-interne ID), `fmsstatus_note` (Freitext),
  `fmsstatus_ts` (Unix-Zeit des letzten Wechsels), `crew` (zugeordnete Benutzer), `lat`/`lng`.
- **Der Abruf verlangt den System-Accesskey der Einheit**, nicht den persönlichen Accesskey, den
  der Alarm-Adapter nutzt (Swagger: `security: System-API-Accesskey`). In LLH-1193 stand noch
  „auch mit System-Accesskey“; laut Swagger geht es **nur** damit.
- ISSI, OPTA und Fremdschlüssel eines Fahrzeugs gibt es nur über `GET /api/v3/vehicles`, und das
  nur mit persönlichem Accesskey (in der Regel mit Verwaltungsrecht). `vehicle-status` selbst
  nennt nur ID und Funkrufname.
- Ob Divera bei einem Statuswechsel einen Webhook schickt, sagt der Swagger nicht. Der Abruf im
  Intervall geht immer; LLH-2669 (Webhook als Auslöser) kann später auch diesen Adapter anstoßen.

## Ziele

1. **Neue Adapterart `divera_fms`** („Divera 24/7 · Fahrzeugstatus“) auf „Anbindungen“:
   Geheimnis „System-Accesskey“, Intervall Vorschlag 30 s, kürzestes 15 s, Adresse fest
   `https://app.divera247.com`. Keine Freigabe des Aufgabenträgers (G2): Der Fahrzeugstatus ist
   Betriebsangabe der eigenen Organisation, kein Alarm einer Leitstelle.
2. **Zuordnung der Fahrzeuge** am Adapter: Die Detailansicht des Adapters zeigt nach dem ersten
   Abruf die Divera-Fahrzeuge (Funkrufname, Typ, letzter Status) mit je einer Auswahl „Fahrzeug“
   aus den Stammdaten. Vorbelegt ist das Stammfahrzeug mit gleichem Funkrufname (ohne
   Groß-/Kleinschreibung und Leerzeichen); wirksam wird die Zuordnung erst mit „Speichern“. Ein
   Stammfahrzeug hängt an höchstens einem Divera-Fahrzeug. Neue Divera-Fahrzeuge erscheinen
   unzugeordnet; in Divera gelöschte bleiben mit Marke „nicht mehr in Divera“, bis sie jemand
   entfernt.
3. **Übernahme eines Wechsels**: Bei jedem Lauf und je zugeordnetem Fahrzeug
   - sucht der Hub die laufenden Einsätze, in denen das Stammfahrzeug disponiert und nicht
     entlassen ist (Ad-hoc-Fahrzeuge haben kein Stammfahrzeug und bleiben außen vor);
   - nimmt den Katalogeintrag der Organisation mit `fms_anker` = `fmsstatus` (bei mehreren den
     ersten nach Sortierung, wie die Statusfolge der Helfer-App);
   - setzt ihn, **wenn `fmsstatus_ts` jünger ist als „Status seit“ am Einsatzfahrzeug** und der
     Status sich unterscheidet. So überschreibt ein alter Divera-Stand nie, was jemand danach im
     Hub gesetzt hat, und ein frisch disponiertes Fahrzeug übernimmt erst den nächsten Wechsel.
     Fehlt „Status seit“ (alte Dispositionen), gilt der Divera-Wechsel als jünger.
   - Ohne passenden Katalogeintrag (die Organisation hat etwa keinen Status mit Anker 7) bleibt
     der Status, wie er ist; der Adapter zeigt „n Status ohne Gegenstück im Katalog“.
4. **Wie ein Wechsel von Hand**: Der Wechsel läuft über `status_setzen_intern` (ETB-Eintrag,
   Zeitachse der Einheit, Live-Meldung, Hinweis „wieder verfügbar“). In der Kräfteübersicht,
   der Kräfte-Tafel und der Lagekarte erscheint er dadurch ohne neue Oberfläche.
5. **Wer hat gesetzt**: Jeder Adapter dieser Art bekommt ein eigenes Anbindungskonto (ohne Rolle,
   ohne Passwortweg, wie Gerätekonto und Regie-Konto der Übung), Anzeigename = Name des Adapters.
   ETB und Verlauf nennen dadurch „Divera 24/7 · Fahrzeugstatus“ als Erfasser. „Rückgängig“ gibt
   es für diesen Wechsel nicht (nur der Setzende darf), ein Mensch setzt einfach den nächsten.
6. **Fehler** (Divera nicht erreichbar, Schlüssel ungültig 403, Antwort kaputt) zeigt der Rahmen
   wie bei jeder Adapterart: Zustand am Adapter, Störungshinweis an die Verwaltung.
7. **„Verbindung prüfen“** ruft einmal ab und zeigt die Zahl der Fahrzeuge, ohne etwas zu setzen.

## Was nicht übernommen wird

| Divera-Feld | Umgang | Grund |
| --- | --- | --- |
| `crew` | nie gelesen, nie gespeichert | Personendaten (Namen der Besatzung) |
| `fmsstatus_note` | nicht übernommen | Freitext, kann Namen oder Patientenangaben tragen |
| `lat`/`lng` | nicht jetzt | Ortung läuft über ihren eigenen Weg mit Org-Schalter (ADR-0101/0103); Divera als Ortungsquelle wäre eigene Aufgabe |
| `fmsstatus_id` | nur intern zum Vergleich | die Bedeutung trägt `fmsstatus` |
| Rohantwort | nicht abgelegt | anders als beim Alarm kein Beleg nötig; die Spur steht im ETB |

## Datenschutz

- **Fahrzeugstatus**: Betriebsangabe eines Fahrzeugs, dieselbe Angabe, die heute von Hand oder
  über die Helfer-App gesetzt wird. Bei einem Fahrzeug mit nur einer Person (etwa KdoW) ist sie
  mittelbar personenbeziehbar, wie heute schon. Es entsteht **keine neue Datenkategorie**, also
  **keine eigene DSFA**; das Kapitel „Datenschutz“ der Doku nennt Divera als weitere Quelle.
- Gespeichert wird nur: Zuordnung Divera-ID ↔ Stammfahrzeug, Funkrufname und Typ aus Divera,
  letzter gesehener Status und Zeitpunkt. Keine Besatzung, keine Notiz, keine Position.
- Der System-Accesskey liegt verschlüsselt wie jedes Adapter-Geheimnis und geht nie in ein Log
  (er steht in der Abfrage, wie Divera es verlangt; der Rahmen meldet nur Fehlercodes).
- Der System-Accesskey sieht alle Fahrzeuge der Divera-Einheit. Das ist gewollt; mehr als den
  Fahrzeugstatus liest der Adapter nicht.

## Rückmeldungen und Verfügbarkeit (eigene Aufgabe)

Rückmeldungen (`ucr_answered` am Alarm: wer kommt, wer später, wer nicht) und die Verfügbarkeit
(`pull/all`, Monitor „Personalverfügbarkeit“) sind Personendaten über das Verhalten einzelner
Helfer, teils mit Standort. Eine Übernahme braucht eine eigene Rechtsgrundlage, eine DSFA (Vorlage
wie `docs/datenschutz/dsfa-vorlage-ortung.md`) und klare Löschfristen. Vorschlag: eigene Aufgabe
unter LLH-1191, die zuerst klärt, ob eine **Zählung ohne Namen** („8 kommen, 3 später“) am
Einsatzvorschlag reicht. Die wäre ohne Personenbezug und läge im Alarm-Adapter, nicht hier.

## Technik

- `crates/lifeline-fachmodule/src/adapter/arten/divera_fms.rs`: Art, Abruf (Deckel 1 MiB),
  Abbildung und Abgleich im Modul `fahrzeug::divera`, nicht in der Alarmübernahme. Bewusst
  **nicht** in `alarmuebernahme/divera.rs`, das LLH-2669 gerade anfasst; geteilt wird nur die
  Basisadresse.
- `Uebernahme::uebernehmen` schreibt in der Transaktion des Laufs nur die Fahrzeugliste
  (`divera_fahrzeug`). Die Statuswechsel laufen in `nach_commit`, je Einsatzfahrzeug über
  `status_setzen_intern` mit eigener Transaktion (ein Fehler an einem Fahrzeug hält die übrigen
  nicht auf, wie in `helfer::status_folgt`). Dafür bekommt `nach_commit` den `AppState`
  statt Pool und Live-Hub, oder die Art einen eigenen Schritt; Wahl beim Bauen, ohne Folgen für
  andere Arten.
- **Migration 0503** (Nummer vor dem Push gegen alpha prüfen):
  - `adapter.konto_id INTEGER REFERENCES benutzer(id)` für das Anbindungskonto (angelegt beim
    Anlegen des Adapters dieser Art).
  - `divera_fahrzeug (adapter_id TEXT REFERENCES adapter ON DELETE CASCADE, divera_id INTEGER,
    name TEXT, typ TEXT, fahrzeug_id INTEGER REFERENCES fahrzeug(id) ON DELETE SET NULL,
    fms INTEGER, fms_ts INTEGER, gesehen_at TEXT, PRIMARY KEY (adapter_id, divera_id),
    UNIQUE (adapter_id, fahrzeug_id))`. Stammdaten-Ebene, kein `einsatz_id`: nicht im Spiegel,
    nicht in der Schwärzung.
- Routen: `GET /api/adapter/{id}/divera-fahrzeuge`, `PUT /api/adapter/{id}/divera-fahrzeuge`
  (ganze Zuordnung, Verwaltungsrecht wie die übrigen Adapter-Routen).
- Oberfläche: Abschnitt „Fahrzeuge“ in der Detailansicht des Adapters auf „Anbindungen“.
- Doku: Kapitel „Anbindungen“ um die Art (Accesskey der Einheit, Zuordnung, Regel „jünger als
  Status seit“), Bilder hell und dunkel. e2e-Doppel für Divera wie bei LLH-1193.
- Keine neue ADR: bleibt im Adapter-Rahmen und nutzt den bestehenden Statusweg.

## Nicht-Ziele

- Status aus dem Hub nach Divera schreiben (`set-status`), also keine Gegenrichtung.
- Position der Fahrzeuge aus Divera (eigene Aufgabe, falls gewünscht).
- Zuordnung von Ad-hoc-Fahrzeugen eines Einsatzes.
- Rückmeldungen und Verfügbarkeit (eigene Aufgabe, siehe oben).

## Akzeptanzkriterien (aus der Aufgabe, geschärft)

- Ein FMS-Wechsel in Divera erscheint am zugeordneten Fahrzeug in jedem laufenden Einsatz, in dem
  es disponiert ist, spätestens nach einem Intervall, mit ETB-Eintrag „Divera 24/7 ·
  Fahrzeugstatus“.
- Ohne Zuordnung ändert sich nichts.
- Ein im Hub später gesetzter Status wird nicht vom älteren Divera-Stand überschrieben.

## Lieferung

Ein PR gegen `alpha` (Server, Oberfläche, Doku, Bilder hell/dunkel), Auto-Merge.

## Nachtrag 29.12.2026 (Freigabe und Umsetzung)

- Ruben hat den Entwurf am 29.12. in Zunder freigegeben, alle sieben Entscheidungen wie
  vorgeschlagen. Zuordnung: „Vorbelegt, mit Speichern“. Rückmeldungen und Verfügbarkeit: eigene
  Aufgabe, später (LLH-2739).
- Route abweichend vom Entwurf englisch nach ADR-0097: `GET`/`PUT /api/admin/adapter/{id}/vehicles`
  (Wort `vehicles` steht im Glossar). Körper von `PUT`: `{"assignments": [{"divera_id", "vehicle_id"}]}`.
- Der Vorschlag nach Funkrufname entsteht beim Lesen (`suggested_vehicle_id`), nicht in der
  Datenbank; wirksam ist nur, was gespeichert wurde.
- Status ohne Gegenstück im Katalog: `has_catalog_status = false` an der Zeile.
