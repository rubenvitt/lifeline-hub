# Übernommene Org-Einstellungen in der Admin-Spur des Spiegels (LLH-2161)

Zunder: https://zunder.rubeen.dev/#/aufgabe/g6ewr0wc8ut4cbq1gbq4kv6l

Freigegeben von Ruben am 28.11.2026 (Varianten A1, B1, C1). Baut auf LLH-2140 auf.

## Ziel

Der Spiegel (ELW) übernimmt beim Melden die Org-Einstellungen vom Hub
(`instanz::melden` → `stammdaten::uebernehmen`, Art `OrgEinstellungen`). Seit LLH-2140 und
LLH-2120 steht ein Wechsel von Aufbewahrungs-Dauer, Skelett-Frist, Nachbereitung und den beiden
Ortungsschaltern in der Admin-Spur, aber nur, wenn ihn ein Admin am Formular auslöst. Am Spiegel
stand bisher nirgends, woher eine kürzere Skelett-Frist kam, die dort im nächsten Purge-Lauf
unumkehrbar löscht. Künftig steht jeder übernommene echte Wechsel am Spiegel im Zugangsprotokoll,
mit dem Hub als Urheber, altem und neuem Wert.

## Bediensicht

Am Spiegel unter „Zugangsprotokoll“, „Zugangsänderungen“: dieselben Aktionen wie beim Ändern von
Hand („Skelett-Frist geändert“, „Ortung im Einsatz eingeschaltet“, …). Die Spalte „Admin“ nennt
den Hub, „Detail“ den Fristwechsel und die Gegenstelle, etwa
„3650 → 365 Tage · Org dort: DRK KV · Fingerabdruck … · https://hub…“. Ein Abgleich ohne Wechsel
schreibt nichts.

## Ansätze

- **A1, gewählt: dieselben Aktionen, die Gegenstelle als Urheber** (Muster D11 der Kopplung,
  `admin_audit::schreibe_ohne_akteur`). Der Aktionsfilter zeigt am Spiegel jede Änderung der
  Frist, egal woher. Keine Migration.
- A2, verworfen: eigene Aktionen „… vom Hub übernommen“. Fünf Aktionen mehr, Tabellenumbau,
  doppelte Texte.
- **B1, gewählt: nach dem Commit schreiben**, wie alle Einträge einer Gegenstelle. Eine klemmende
  Spur hält den Abgleich nicht auf; die Lücke steht im Log.
- B2, verworfen: in der Transaktion. Kein Wechsel ohne Zeile, aber die Spur könnte den Abgleich
  blockieren.
- **C1, gewählt:** Dass der Spiegel beim Abschalten der Personenortung die Personenpositionen
  nicht löscht, ist eine eigene Aufgabe (LLH-2162).

## Entwurf

- `org::einstellungen::spur_wechsel(fristen_vorher, ortung_vorher, &nachher)` liefert die
  Einträge (`SpurWechsel`: Aktion, Ziel, Angaben) in fester Reihenfolge. Die Route
  `PUT /api/org-settings` nutzt sie statt ihrer eigenen Schleifen, der Spiegel ebenso: eine Quelle
  für Aktionen und Ziele.
- `instanz::melden`, je Org-Zuordnung, die Stammdaten vom Gegenüber bezieht: Einstellungen vor
  der Übernahme und nach dem Abräumen (`apply_bestaende`) in derselben Schreib-Transaktion lesen,
  so zählt auch eine vom Hub entfernte Zeile. Die Wechsel sammeln (im Retry geleert), nach dem
  Commit je Wechsel `schreibe_ohne_akteur` mit `build_angaben_gegenstelle` plus `tage_vorher`/`tage`.
- Frontend: `aenderungText` setzt Fristwechsel und Gegenstelle zusammen; „Detail“ zeigte bisher
  nur eins von beiden.
- Doku: `zugangsprotokoll.md` (Eintrag „Fristen und Ortung vom Hub“), `instanzkopplung.md`
  (Satz unter „Stammdaten vom Hub“).

## Tests

- `tests/instanz_stammdaten.rs`: Skelett-Frist gesetzt und verkürzt → zwei Zeilen am ELW mit
  Hub als Akteur, `tage_vorher`/`tage`, Kennung und Org; anderer Wechsel ohne Frist → keine
  Zeile; Ortung an/aus → je zwei Zeilen; vom Hub gelöschte Zeile → Frist auf „keine“.
- `tests/org_einstellungen.rs` (aus LLH-2140) sichert die Route nach dem Umbau.
- Vitest `zugangsprotokollText.test.ts`: `aenderungText`.
