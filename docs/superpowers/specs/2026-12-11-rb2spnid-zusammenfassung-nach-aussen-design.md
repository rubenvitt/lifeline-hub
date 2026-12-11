# Lagebericht freigeben: die Zusammenfassung geht nach außen (LLH-2334)

Zunder: https://zunder.rubeen.dev/#/aufgabe/rb2spnidyfktbsw8tunbxdip

## Ausgangslage

Die „Zusammenfassung“ des jüngsten freigegebenen **Lagevortrags zur Information** (Vorlage
`lagebericht`) geht unverändert hinaus (`routes/lagemonitor.rs::lagemeldung`):

- an jeden gültigen Link des Lagebilds für Externe der Stufe „Lagebild“
  (`lagebild_freigabe`, nicht widerrufen, `gueltig_bis` leer oder in der Zukunft),
- an jeden externen Lagemonitor, also jede Anbindung mit „Lage lesen“, für die der Einsatz
  freigegeben ist (`maschinenzugang_freigabe`, `public_api/lage.rs`).

Wer den Bericht schreibt und freigibt, sieht davon nichts. Die Freigabe-Rückfrage sagt nur
„Endgültig: geht ins ETB, Korrektur nur per Fortschreibung.“ Gegen Namen in der Zusammenfassung
schützt nur Schulung.

## Bediensicht

1. **Am Feld „Zusammenfassung“** (nur Vorlage „Lagevortrag zur Information“) steht eine
   Hilfezeile: „Geht mit der Freigabe nach außen: an 2 Lagebild-Links und 1 externen Monitor.
   Keine Namen.“ Ohne aktive Empfänger: „Geht mit der Freigabe an Lagebild-Links und externe
   Monitore, sobald welche ausgegeben sind. Keine Namen.“ Die Hilfezeile steht immer da, nicht
   erst ab einem Empfänger, weil ein Link auch nach der Freigabe noch ausgegeben werden kann
   und dann die schon freigegebene Zusammenfassung zeigt.
2. **In der Rückfrage „Lagebericht freigeben?“** steht derselbe Satz unter der Warnung, mit der
   Zahl zum Zeitpunkt des Öffnens. Bei den anderen Vorlagen ändert sich nichts.
3. **Namen erkannt (Vorschlag, siehe Frage unten):** Enthält die Zusammenfassung den Namen
   einer Person aus dem Einsatz (Betroffene, Vermisste usw. aus `einsatz_person`, Personal aus
   `einsatz_personal`), steht in der Rückfrage in Achtung „Die Zusammenfassung enthält einen
   Namen aus dem Einsatz: Müller.“ und der Knopf heißt „Trotzdem freigeben“, wie beim Zeitstand
   in der Zukunft (`ungewoehnlich`, LLH-2468). Gesperrt wird nicht: ein Name kann auch ein Ort
   oder eine Straße sein („Müllerstraße“), und die Freigabe muss im Einsatz gehen.

## Technik

- **Ein Endpunkt, Lesezugriff auf Lageberichte:**
  `POST /api/incidents/{einsatz_id}/situation-reports/outbound-check`
  mit `{ "text": "…" }` → `{ "links": 2, "monitors": 1, "names": ["Müller"] }`.
  Ohne `text` (leer) nur die Zahlen; die Hilfezeile am Feld ruft ihn so, die Rückfrage beim
  Öffnen mit dem aktuellen Text der Zusammenfassung aus dem Formular (die Rückfrage öffnet vor
  dem Speichern, `useDokumentFreigabe`). POST, weil der Text nicht in die Adresse gehört.
- **Zählen:** `links` = gültige `lagebild_freigabe` der Stufe `lagebild` dieses Einsatzes;
  `monitors` = `maschinenzugang_freigabe` dieses Einsatzes mit nicht widerrufenem Zugang, der
  `lage:read` trägt. Ist der Einsatz ein Spiegel mit einer Freigabestufe, die keine volle Lage
  erlaubt, liefert der Lagemonitor keine Lagemeldung; dann `monitors: 0`.
- **Namen:** Der Server lädt Name und Vorname der nicht stornierten `einsatz_person` und die
  `snap_name` von `einsatz_personal` dieses Einsatzes und prüft jedes Namenswort ab 3 Buchstaben
  als ganzes Wort (Groß/klein egal) gegen den Text. Zurück gehen nur die Wörter, die schon im
  Text stehen: der Endpunkt verrät keinen Namen, den der Schreibende nicht selbst getippt hat,
  höchstens dass ein getippter Name zum Einsatz gehört. Deshalb kein Eintrag im
  Zugriffsprotokoll der Personen.
- **Frontend:** Query-Key unter `einsatzKeys` (Zahlen, lädt mit der Seite), Mutation für die
  Rückfrage. `FreigabeDialog` bekommt eine optionale Zeile `hinweis` (Satz zu den Empfängern);
  der Namenstreffer geht über das vorhandene `ungewoehnlich`, zusammen mit dem Zeitstand-Grund.
- **Doku:** Kapitel `lageberichte` (Freigabe und Fassungen, Bild der Rückfrage) und
  `lagebild-extern` (Satz zur Zusammenfassung) nachziehen.

## Nicht im Umfang

- Kein Schwärzen oder Sperren beim Freigeben.
- Keine Liste der Empfänger in der Rückfrage (die Namen der Links sieht nur die
  Einsatzverwaltung; hier nur Zahlen).
- Der gekoppelte Lagemonitor in der App zählt nicht mit: er steht im eigenen Haus.

## Tests

- Rust: Zählung (widerrufen, abgelaufen, Stufe „öffentlich“, anderer Einsatz zählt nicht),
  Namenstreffer (ganzes Wort, Groß/klein, storniert zählt nicht, kurze Wörter nicht), Recht
  (ohne Lesezugriff 403/404 wie die Nachbarrouten).
- Vitest: Hilfezeile mit und ohne Empfänger, Rückfrage mit Empfängersatz und mit Namenstreffer
  („Trotzdem freigeben“), andere Vorlage ohne Zeile.
