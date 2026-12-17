# „Bestätigt von“ bei der Maßnahme: zur Durchführung oder zur Erfassung (LLH-2466)

Zunder: https://zunder.rubeen.dev/#/aufgabe/fpjro59ekjth3obxooun0oxt · Bug aus dem Review von
LLH-2423 · Route `entwurf` (klein)

Freigegeben von Ruben am 17.12.2026 (Option „Erfassung oder Durchführung, eins reicht“, alle drei
Entscheidungen).

## Befund

- Nur die **Maßnahme** ist betroffen. Sichtung, Verbleib, Transport und Verletzung schicken in
  `zeitpunkt_at` die Erfassungszeit (gekappt auf die Registrierung). Bei der Maßnahme ist
  `zeitpunkt_at` die **Durchführung**, seit LLH-2423 auch vor der Alarmzeit.
- `geraet::bestaetigung::aufloesen` prüfte eine entlassene Kraft gegen diese Zeit (D7 aus
  LLH-1138). Vor der Alarmzeit hat fast keine Kraft eine Einsatzperiode, also 409.
- Das Kapitel `geraet-uhs.md` („Wer gesichtet hat“) versprach schon die Prüfung zur Erfassung.
- Die Warteschlange füllt `zeitpunkt_at` nur, wenn es leer ist: mit „Durchgeführt“ ging die
  Erfassungszeit am Gerät verloren.
- Der 409 legt die Maßnahme mit allen Daten in den Wiederherstellungsbereich („Abgelehnte
  Maßnahme: R-012“, Grund, „Erneut versuchen“ / „Verwerfen“). Die Dokumentation bleibt bis zur
  Höchstliegezeit erhalten, „Erneut versuchen“ scheitert aber immer gleich.

## Entscheidungen

1. **Eins von beiden reicht:** Eine entlassene Kraft bestätigt eine Maßnahme, wenn sie zur
   Durchführung oder zur Erfassung am Gerät eingesetzt war (`eingesetzt_zu_einer`). Was vorher
   angenommen wurde, bleibt angenommen.
2. **Neues optionales Feld `erfasst_at`** nur an `POST …/interventions`; die übrigen Einträge
   prüfen schon zur Erfassung. `aufloesen` nimmt dafür eine Liste von Zeiten.
3. **Nicht gespeichert**, nur geprüft: keine Migration, kein DTO.
4. Fehlt das Feld (vorgemerkt vor dieser Änderung), gilt nur die Durchführung wie bisher.
   Rückfall „aktiv jetzt“ (keine Zeitachse) und „storniert bestätigt nie“ bleiben.

## Umsetzung: Abweichungen vom Entwurf

- **Zukunft wird gekappt, nicht abgewiesen.** Der Entwurf nannte 400 über 60 s Toleranz. Weil
  `erfasst_at` nur entscheidet, ob eine entlassene Kraft noch bestätigt, kappt der Server auf
  „jetzt“ (die strengere Prüfung). So hält eine vorgehende Geräteuhr ohne bekannten Versatz keine
  Maßnahme auf, die vorher durchging. Unlesbar bleibt 400.
- **Das Paneel schickt `erfasst_at` nur mit „Bestätigt von“**, nicht immer: ohne Bestätigung
  prüft niemand die Zeit. Online wie vorgemerkt, nach der Serveruhr (`serverJetzt`).

## Geprüft

- `tests/geraet_kopplung.rs` (Bündel lage, bei den D7-Fällen):
  `vorgemerkte_massnahme_vor_der_alarmzeit_bestaetigt_zur_erfassung` (201 mit Namen und
  Durchführungszeit; ohne `erfasst_at` 409; erfasst nach der Entlassung 409; Zukunft als jetzt
  409; unlesbar 400).
- Unit-Test `eine_der_zeiten_reicht` in `src/geraet/bestaetigung.rs`.
- Vitest: `personen/massnahmeEingabe.test.ts`, `Patientenkopf.test.tsx` (Body mit `erfasst_at`).
