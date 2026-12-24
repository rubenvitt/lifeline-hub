# Alarmübernahme: Alarmmeldungen als Einsatzvorschlag — Entwurf

Zunder: LLH-1192 (Epic LLH-1191). Stand `alpha` `3a59982`, Version `1.0.0-alpha.259`.
Freigegeben von Ruben am 24.12.2026 (Freigabe an LLH-1192): drei PRs, alle vier Profile,
Freigabe des Aufgabenträgers als Pflicht, Band über den Kacheln auf „Einsätze“.
Grundlage: `docs/konzepte/2026-11-10-schnittstellen-ausbau.md` (E3–E6, „Alarmübernahme“),
`docs/konzepte/2026-11-11-oeffentliche-api.md` („Richtung herein“), ADR-0023 (Einwurf).

## Ausgangslage

- Der Einwurf (LLH-1654) legt Alarmmeldungen **roh** in `alarmmeldung` ab, mit Doppelerkennung,
  und deutet nichts.
- Der Maschinenzugang (LLH-1652) kennt den Scope `alarmmeldungen:write`, aber keine Route dafür.
- Veranstaltungen der iuk-suite (LLH-2097) liegen in `veranstaltung_extern`, ohne Aktion.
- Vorbild „Maschine liefert, Mensch übernimmt“: Meldungsvorschläge (LLH-2112).

## Ziele

1. Eine Alarmmeldung wird ein **Einsatzvorschlag** der Org ihres Zugangs. Nachträge mit gleicher
   `external_id` aktualisieren ihn, `abbruch` und `abschluss` beenden ihn („von der Quelle
   beendet“). Dreimal dieselbe Meldung ergibt einen Vorschlag.
2. Wer Einsätze anlegen darf, sieht offene Vorschläge live und bekommt einen Hinweis (Stufe
   Eingang); Probealarme still.
3. **Annehmen** legt über den bekannten Anlegedialog einen Einsatz an, vorbelegt; der Server
   übernimmt Leitstellennummer, meldende Stelle und Sachverhalt. **Verknüpfen** schließt den
   Vorschlag mit einem laufenden Einsatz. **Verwerfen** schließt ihn ohne Einsatz.
4. Audit für alle drei Entscheidungen; Rohdaten bei Annahme und Verknüpfung sofort gelöscht.
5. Fristen: offen läuft 12 h nach der letzten Meldung ab, gelöscht wird 7 Tage danach bzw. nach
   dem Schließen.

Nicht-Ziele: Nachträge nach der Annahme als Hinweis am Einsatz (E4b), Fahrzeugabgleich der
Einsatzmittel, Rückmeldung an das Fremdsystem, Brücke über den Hub (LLH-1679), Divera
(LLH-1193), Postfach (LLH-1195), HiOrg (LLH-1634), Helfer-Alarm (LLH-2580).

## Lieferung

| PR | Inhalt |
| --- | --- |
| 1 Server | Migration, vier Profile, Deutung im Einwurf, `POST /api/v1/alarms`, Lese- und Entscheidungsrouten, Freigabe und Profil am Zugang, Probealarm, Fristen, Audit, Live, Hinweis, ADR-0198 |
| 2 Oberfläche + Doku | Band auf „Einsätze“, Leseansicht, vorbelegter Dialog, Verknüpfen, Verwerfen; Profil, Freigabe, Probealarm auf „Anbindungen“; Anwenderkapitel, `docs/api/`; Bilder hell/dunkel |
| 3 Veranstaltungen | `zugesagt` → Vorschlag, `abgesagt`/`entfernt` → von der Quelle beendet |

## Entscheidungen

**D1 Modell.** Neue Tabelle `einsatzvorschlag` (Migration 0481). Eine Zeile je Vorschlag mit
Herkunft (`quelle_art` `einwurf` | `maschine` | `probe`, `zugang_id`, `quelle_name`, `profil`),
`external_id` (eindeutig je Zugang, wenn gesetzt), `zustand` (`offen`, `angenommen`,
`verknuepft`, `verworfen`, `beendet`), `is_test`, den gedeuteten Feldern, den Hinweisen
(`hinweis_frueher`, `aehnlich_id`), `letzte_sequence`, `einsatz_id`, `entschieden_von/_at`,
`letzte_meldung_at`, `angelegt_at`, `geschlossen_at`. **Abgelaufen** ist wie beim
Meldungsvorschlag kein gespeicherter Zustand, sondern `offen` und letzte Meldung älter als 12 h.
`alarmmeldung` bekommt `vorschlag_id` (ON DELETE SET NULL) und `deutung`: die rohen Zeilen sind
der Verlauf des Vorschlags, `deutung` sagt je Meldung, was daraus wurde (G7).

**D2 Profile je Einwurf-Zugang** (`einwurf_zugang.profil`, Vorgabe `normalform`):

| Profil | Erkennt |
| --- | --- |
| `normalform` | Felder des API-Konzepts als JSON (verschachtelt) oder flach aus Formular und Abfrage (`ort`, `strasse`, `hausnummer`, `plz`, `gemeinde`, `lat`, `lon`, `meldender`, `telefon`) |
| `boswatch` | `ric`, `subric`, `text` (auch `msg`, `message`), optional `timestamp`; die Namen setzt der Betreiber selbst in der URL-Vorlage des Http-Plugins (`?ric={RIC}&subric={SRIC}&text={MSG}`). Text → `meldung`, ein Stichwort am Textanfang aus dem Katalog der Org → `stichwort`; RIC und Subric gehen in `einsatzmittel[].ric` |
| `fireboard` | `fireboardOperation` 1.0.3 als XML oder JSON (Handbuch „Schnittstelle zur Alarmdatenübernahme“, Stand 05.08.2026): `uniqueId` → `external_id`, `test`, `basicData` (`externalNumber`, `keyword`, `announcement`, `location`, `location_info`, `geo_location` WGS 84/GK/UTM, `reporter_*`, `timestampStarted` in ms oder s, `situation`), `customData` → `zusatz`, `resources` → `einsatzmittel` |
| `fe2` | FE2 „Datenformat Externe Schnittstelle“ v2: `type` `ALARM` oder `CLOSE`, `data.externalId`, `keyword` (+ `keyword_description`), `message[]`, `location` (`coordinate` [lng, lat], `street`, `house`, `postalCode`, `city`, `building`, `additional`), `caller`, `vehicles`/`units`, `custom` |

`location_name` (Fireboard) und `patient` (FE2) nennen Betroffene. Sie werden **nicht**
übernommen (Datensparsamkeit, Art. 9 DSGVO); sie bleiben nur in den Rohdaten, die mit der
Annahme oder nach sieben Tagen fallen. Das Feld `authorization` von FE2 wird vor dem Ablegen
durch `***` ersetzt: es ist ein Geheimnis des Absenders.

Die signierte Route nimmt nur die Normalform.

**D3 Deutung im Einwurf.** In derselben Transaktion wie das Ablegen. Ergebnis je Meldung in
`alarmmeldung.deutung`:

| `deutung` | Bedeutung |
| --- | --- |
| `vorschlag` | neuer Vorschlag oder Nachtrag übernommen |
| `beendet` | `abbruch`/`abschluss` hat den Vorschlag beendet |
| `ohne_freigabe` | Zugang ohne vermerkte Freigabe und kein Probealarm: nur abgelegt (D5) |
| `ungedeutet` | Profil erkennt nichts Brauchbares (weder Stichwort noch Meldung) |
| `ohne_vorschlag` | `abbruch`/`abschluss` zu einer `external_id` ohne Vorschlag: nur abgelegt |
| `veraltet` | `sequence` kleiner als die zuletzt übernommene, nur im Verlauf |
| `frueher` | gleicher Inhalt wie eine frühere Meldung zur `external_id`, nicht übernommen, Hinweis am Vorschlag |
| `nach_entscheidung` | Vorschlag schon angenommen, verknüpft, verworfen oder beendet: nur im Verlauf (E4b folgt) |

Die Antwort des Einwurfs bleibt 204 (ADR-0023: sie verrät nichts). „Anbindungen“ zeigt je
Zugang die Deutung der letzten Meldung.

**D4 Nachtrag.** Ein Nachtrag überschreibt nur Felder, die er mitbringt; Listen (`einsatzmittel`,
`zusatz`) ersetzt er ganz, wenn er sie mitbringt. Ein abgelaufener Vorschlag wird durch einen
Nachtrag wieder offen (seine Frist zählt ab der letzten Meldung). Ohne `external_id` entsteht je
Meldung ein eigener Vorschlag; gibt es einen offenen Vorschlag derselben Org mit gleicher
Einsatznummer oder gleichem Inhalt (`frueher_id` des Einwurfs), zeigt `aehnlich_id` auf ihn
(„möglicherweise derselbe Alarm“). Zusammenführen tut ein Mensch durch Verwerfen.

**D5 Freigabe des Aufgabenträgers (G2).** `einwurf_zugang` bekommt `freigabe_stelle`,
`freigabe_am` (Datum), `freigabe_vermerkt_von`, `freigabe_vermerkt_at`. Ohne Freigabe wird nur
abgelegt (`ohne_freigabe`), außer `is_test`. Vermerken und Entfernen nur durch den System-Admin,
mit Admin-Spur. Der signierte Maschinenzugang braucht keinen Vermerk: Er wird durch einen
Einmal-Code eingelöst, den ein Admin bewusst ausstellt.

**D6 Signierte Route** `POST /api/v1/alarms`, Scope `alarmmeldungen:write`, Normalform als JSON.
`201 {id, state}` neu, `200` bekannt (Nachtrag, Wiederholung, nach Entscheidung), `422` weder
`stichwort` noch `meldung` oder ein Feld ungültig. Ablage und Tagesgrenze wie beim Einwurf
(5 000 neue Meldungen je Zugang und Tag). Am gekoppelten ELW `403 fuehrung_elsewhere` wie der
Einwurf (er lehnt dort ab).

**D7 Annehmen.** `POST /api/incidents` nimmt `einsatzvorschlag_id`. In **einer** Transaktion:
Vorschlag offen, nicht abgelaufen, Org des Anlegenden (sonst 404 bzw. 409), Einsatz anlegen,
`leitstellen_nr`, `meldende_stelle`, `sachverhalt` aus dem Vorschlag, ETB-Eintrag „Einsatz aus
Alarmmeldung angelegt (Quelle, Einsatznummer)“ ohne Meldungstext, Vorschlag `angenommen`,
Rohdaten seiner Meldungen geleert. Die Felder des Dialogs (Bezeichnung, Stichwort, Vorlage,
Alarmzeit, Ort) kommen aus dem Formular, also aus der Hand des Menschen.

**D8 Verknüpfen** `POST /api/incident-suggestions/{id}/link` `{einsatz_id}`: aktiver Einsatz der
Org, den der Mensch lesen darf; ETB-Eintrag dort, `leitstellen_nr` nur, wenn sie leer ist.
**Verwerfen** `POST /api/incident-suggestions/{id}/discard`. Lesen
`GET /api/incident-suggestions` (offene) und `GET /api/incident-suggestions/{id}` (mit Verlauf,
ohne Rohdaten). Alles nur mit `darf_einsatz_anlegen` in der Org des Vorschlags, sonst 404.

**D9 Probealarm** `POST /api/admin/intake-credentials/{id}/test-alarm` (System-Admin): legt einen
Vorschlag mit `is_test` und Übungsdaten an, ohne Rohdaten. Er zeigt, dass Band, Hinweis und
Annahme laufen. Probealarme (auch `is_test` eines Absenders) lösen keinen Hinweis aus.

**D10 Hinweis.** Neue Benachrichtigungsart `einsatzvorschlag` mit drittem Ort
`einsatzvorschlag_id` (Neubau nach Muster 0457, CHECK genau ein Ort). Empfänger: aktive
System-Admins und Führungskräfte der Org (`darf_einsatz_anlegen`). Stufe `hinweis`; ein
Vorschlag mit `is_test` meldet sich nicht. Entscheidet jemand, werden die Hinweise des Vorschlags für alle quittiert.

**D11 Live.** `OrgLiveEvent::Einsatzvorschlaege` (`einsatzvorschlaege`, leere Nutzlast) an alle
Anlegeberechtigten der Org, nach jedem Commit, der die Liste ändert.

**D12 Audit.** `admin_audit`: `einsatzvorschlag_angenommen`, `_verknuepft`, `_verworfen`,
`einwurf_zugang_freigabe_vermerkt`, `_freigabe_entfernt`, `einwurf_zugang_profil_geaendert`,
`einwurf_zugang_probealarm`. Ziel ist der Vorschlag mit Quelle und Einsatznummer, nie der Text.

**D13 Fristen.** Löschlauf: Vorschläge 7 Tage nach `geschlossen_at` bzw. bei offenen nach
`letzte_meldung_at`; Rohdaten der Meldungen fallen weiter nach 7 Tagen (`einwurf::purge`).
Wird der Einsatz eines angenommenen oder verknüpften Vorschlags geschwärzt, löscht die
Schwärzung die ganze Zeile des Vorschlags (Registry `einsatzvorschlag`, `ZeileLoeschen`); die
rohe Meldung verweist nur per `SET NULL` auf ihn und steht auf der Fremdkanten-Liste.

**D14 Koordinaten.** UTM (WGS 84) und Gauß-Krüger (Bessel, DHDN mit 7-Parameter-Helmert wie
proj4 `EPSG:3146x`) rechnet der Server nach WGS 84 um (`alarmuebernahme::koordinate`), auf
wenige Meter genau. Ungültige Koordinaten fallen weg, der Ort als Text bleibt.

**D15 Veranstaltungen (PR 3).** Nach jeder Übernahme eines Adapters `veranstaltungen_abruf`
gleicht `alarmuebernahme::veranstaltung::abgleichen_tx` in derselben Transaktion seine Vorschläge
an `veranstaltung_extern` an (`quelle_art` `veranstaltung`, `zugang_id` = Adapter, `external_id`
= Kennung der Veranstaltung, kein Profil). Zugesagt und Ende nicht vorbei → neuer Vorschlag; eine
Änderung (anderer Fingerabdruck) schreibt ihn fort; angefragt, abgesagt oder entfernt beendet
ihn (`abbruch`), eine neue Zusage öffnet einen von der Quelle beendeten wieder. Eine Entscheidung
eines Menschen bleibt. Ein unveränderter Lauf schreibt nichts; weil der Abgleich jeden Lauf über
alle Veranstaltungen geht, holt er die schon zugesagten nach. Felder: Name → `bezeichnung`, Ort →
`ort_text`, Bemerkung → `meldung`, dazu `veranstaltung_art`, `veranstalter`, Beginn und Ende
(Migration 0482, Neubau der Tabelle). Abgelaufen ist ein solcher Vorschlag mit dem Ende der
Veranstaltung statt 12 h nach der letzten Meldung; gelöscht 7 Tage nach dem Schließen,
frühestens 7 Tage nach dem Ende (sonst legte der nächste Abgleich einen verworfenen neu an). Die
Liste stellt Veranstaltungen hinter die Alarme, nach Beginn. Kein Hinweis: Veranstaltungen sind
geplant, das Band zeigt sie live. Annehmen belegt Name, Beginn als Alarmzeit, Ort und bei
Sanitätsdienst oder Übung die Einsatzart vor; meldende Stelle wird der Veranstalter, Sachverhalt
die Bemerkung; der ETB-Eintrag heißt „Einsatz aus Veranstaltung angelegt“. Ein gelöschter Adapter
beendet seine offenen Vorschläge.

## Abweichung vom Akzeptanzkriterium

„Mit einem Klick als Einsatz anlegen“: Der erste Klick öffnet den vorbelegten Dialog, der zweite
legt an. So sieht ein Mensch Vorlage und Ort, bevor der Einsatz entsteht (G1, wie LLH-2112).
