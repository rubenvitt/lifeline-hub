# Maßnahme „Durchgeführt“ vor dem Einsatzbeginn: Rückfrage statt 400 (LLH-2423)

Zunder: https://zunder.rubeen.dev/#/aufgabe/f5o10p0yyu9q2d0gohw3umwx · Paket LLH-2254
(Bedien-Grundsätze für die ganze App) · Nachzug aus LLH-2276 · Route `entwurf` (E1: Einordnung
der Grenze, E3: Backend und Frontend)

Freigegeben von Ruben am 04.12.2026 (alle fünf Entscheidungen).

## Warum

Die Regel „Drei Sorten Grenze“ (LLH-2276, `frontend/AGENTS.md`) trennt Sperre und Ungewöhnliches.
Eine Maßnahme mit „Durchgeführt“ vor dem Einsatzbeginn lehnt der Server heute mit 400 ab
(`support::durchfuehrungszeitpunkt`). Der Einsatz wird aber oft später angelegt, als er begann:
Das Tourniquet am Fundort um 13:10 ist echt, auch wenn der Einsatz mit Beginn 13:30 angelegt
wurde. Wer dokumentiert, steht dann vor einer roten Ablehnung und trägt eine falsche Zeit ein
oder gar keine.

## Ziele

1. Eine Durchführungszeit vor dem Einsatzbeginn wird nach **einer** Rückfrage gespeichert.
2. Die Rückfrage folgt dem Muster aus LLH-2276 (Hinweis am Feld in Achtung, erster Druck sendet
   nicht, „Trotzdem erfassen“ sendet).
3. Ohne Netz bleibt die Maßnahme vormerkbar; gefragt wird vor der Warteschlange.

**Keine Ziele:** die Zukunftsgrenze ändern (bleibt Sperre, Uhrentoleranz 60 s), die Zeiten von
Sichtung, Verbleib oder Notiz ändern (kappen weiter auf das Erfassen der Person), den
Einsatzbeginn aus dem Paneel heraus ändern.
**Anti-Ziel:** eine Rückfrage, die bei jeder nachgetragenen Uhrzeit kommt. Sie erscheint nur,
wenn die Zeit wirklich vor dem Einsatzbeginn liegt.

## Einordnung: Sorte „Ungewöhnlich“

| Prüfstein der Regel | Befund |
| --- | --- |
| Beschädigt Daten oder Zustand? | Nein. Die Maßnahme hängt an der Person, nichts rechnet mit „Maßnahme ≥ Einsatzbeginn“. Der Verlauf sortiert nach der Zeit, wie schon bei „vor der Registrierung“. |
| Rechte oder Sicherheitsgrenze? | Nein. |
| Fachlich nie richtig? | Doch möglich: Erstversorgung vor dem angelegten Beginn. |
| Uhrentoleranz einer Offline-Erfassung? | Nur nach oben (Zukunft); die bleibt. |

Vorbild im Bestand: Die Sichtung aus der Helfer-App hat ebenfalls keine Untergrenze
(`src/helfer/sichtung.rs`, „eine Sichtung vor dem Einsatzbeginn behält ihre echte Zeit“).

## Ansätze

| | Weg | Bewertung |
| --- | --- | --- |
| **A (gewählt)** | Server nimmt die Zeit an. Die Oberfläche fragt selbst, mit dem Einsatzbeginn, den sie schon geladen hat. | Passt zur Regel („nimmt der Server an; die Rückfrage stellt die Oberfläche“) und funktioniert ohne Netz. |
| B | Bestätigter zweiter Versuch: Server antwortet 409 mit `grund`, Client sendet erneut mit Flag. | Scheidet aus: Die Maßnahme ist offline vormerkbar, und eine solche Erfassung „hängt nie an einer Rückfrage des Servers“ (`src/AGENTS.md`). Der Client kennt den Einsatzbeginn ohnehin. |
| C | Sperre behalten, Grund im Wächter eintragen. | Widerspricht dem Anlass der Aufgabe; keiner der vier Prüfsteine trifft. |

## So sieht es aus

Einsatzbeginn 13:30, im Paneel „Maßnahme erfassen“ wird 13:10 eingetragen:

```
Maßnahme
[ Blutstillung ] [ Zugang ] [ Sauerstoff ] …

Durchgeführt (optional)
[ 13:10              ]
liegt 20 min vor dem Einsatzbeginn (13:30)        ← Achtung (gelb), nie rot

[ Erfassen ]  [ Abbrechen ]
```

Erster Druck auf „Erfassen“ (oder Enter): nichts wird gesendet, der Fokus springt ins Feld
„Durchgeführt“, der Knopf heißt jetzt **„Trotzdem erfassen“**. Zweiter Druck: gespeichert, der
Kopf nennt die Maßnahme mit 13:10. Wird die Zeit geändert, gilt die Bestätigung nicht mehr; liegt
auch die neue vor dem Beginn, fragt das Paneel erneut. Liegt der Wert mehr als einen Tag zurück,
nennt der Hinweis Tage („liegt 2 d 03 h vor dem Einsatzbeginn (02.12. 13:30)“).

## Entscheidungen

1. **Sorte „Ungewöhnlich“.** Der Server nimmt jede Durchführungszeit bis jetzt (+ 60 s Toleranz)
   an; die 400 „liegt vor dem Beginn des Einsatzes“ entfällt, auch der Sonderfall „Registrierung
   vor dem Beginn“.
2. **Die Oberfläche fragt, nicht der Server** (Ansatz A). Kein neues 409, kein Flag im Body.
3. **Keine neue harte Untergrenze.** Auch „3 Tage vor dem Einsatzbeginn“ wird nach der Rückfrage
   gespeichert; der Hinweis nennt den Abstand und den Beginn, das fängt den Tippfehler im Datum.
   Alternative wäre eine Sperre ab z. B. 24 h vor dem Beginn; sie wäre wieder eine erfundene
   Grenze (Flächenlage, Einsatz Tage später angelegt).
4. **Keine zweite Handlung „Einsatzbeginn korrigieren“ im Paneel.** Am UHS-Gerät gibt es die
   Einsatzdaten nicht, und wer am Patienten dokumentiert, soll nicht wegspringen. Das Kapitel
   nennt den Weg (Einsatzdaten → „Beginn“) in einem Satz.
5. **Kennt das Gerät den Einsatzbeginn nicht** (Einsatz nicht geladen, ohne Netz ohne Zwischenstand),
   entfällt die Rückfrage; gespeichert bzw. vorgemerkt wird trotzdem. Lieber eine fehlende
   Rückfrage als eine blockierte Dokumentation.

## Umsetzung (für den Plan)

**Backend**

- `support::durchfuehrungszeitpunkt`: ohne Untergrenze, also wie `meldezeitpunkt` (Zukunft > 60 s
  bleibt 400, gespeichert `min(zeit, jetzt)`); die Parameter `einsatzbeginn` und `registrierung`
  entfallen. Die Funktion bleibt als benannter Einstieg stehen (Doku-Kommentar: bewusst keine
  Untergrenze, LLH-2423), `routes/person_massnahme.rs` zieht nach.
- Tests: Unit-Test in `support.rs` und `tests/person_massnahme.rs`
  (`durchfuehrung_vor_der_registrierung_bleibt_vor_dem_einsatzbeginn_400`) drehen: eine Zeit vor
  dem Einsatzbeginn ergibt 201 und behält ihre Zeit; Zukunft bleibt 400.
- Kein DTO, keine Migration, kein Typ-Codegen.

**Frontend**

- `components/Erfassung.tsx` (`ErfassungsFormular`): neue Prop `vorAbsenden?: (werte) => boolean`.
  Liefert sie `false`, sendet die Hülle nicht (kein `onErfassen`, kein Leeren, kein Schließen);
  gilt für Primärknopf, Enter und Nebenaktionen. Das ist der fehlende Anschluss von
  `useUngewoehnlich` an die Erfassungs-Hülle (bisher nur `InlineAngabe` und ETB) und trägt auch
  die Geschwister LLH-2424 bis LLH-2426.
- `personen/PatientenkopfPaneele.tsx` (`MassnahmePaneel`): Einsatzbeginn aus der Einsatz-Abfrage
  (`einsatzKeys.einsatz`, im Rahmen schon im Cache, am Gerät wie `GeraetBetreuungsstellePage`);
  `useUngewoehnlich` auf dem Feldwert (`Form.useWatch`), `UngewoehnlichHinweis` unter dem Feld,
  `erfassenText={trotzdemText(u, 'Erfassen', 'erfassen')}`, Fokus aufs Feld beim ersten Druck,
  `zuruecksetzen` nach dem Speichern. `keineZukunftstage` bleibt (Sperre nach oben).
- Grundtext als kleine reine Funktion neben `zukunftGrund` (`anzeige/`), z. B.
  `vorBeginnGrund(zeit, beginn, konventionen)` → „liegt 20 min vor dem Einsatzbeginn (13:30)“
  oder `null`; die Uhrzeit des Beginns über die Anzeige-Konventionen, mit Datum, wenn der Tag
  abweicht.
- `ungewoehnlich.guard.test.ts`: der Grund des Eintrags `PatientenkopfPaneele.tsx` nennt nur noch
  die Zukunftsgrenze.
- Tests (Vitest): Grundfunktion; Hülle (`vorAbsenden` false hält zurück, true sendet); Paneel
  (Hinweis erscheint, erster Druck sendet nicht und der Knopf heißt „Trotzdem erfassen“, zweiter
  sendet mit `zeitpunkt_at`; geänderter Wert fragt erneut; ohne bekannten Beginn keine Rückfrage;
  Zeit nach dem Beginn ohne Hinweis).

**Regeln und Doku**

- `frontend/src/personen/AGENTS.md`, Punkt „Transport, Maßnahme, Verletzung“: ein Satz, dass
  „Durchgeführt“ vor dem Einsatzbeginn ungewöhnlich ist (Rückfrage im Paneel, Server nimmt an) und
  das Szenario „Uhrzeit vor dem Einsatzbeginn“ der eingefrorenen Spec `personen-massnahmen`
  überholt ist.
- `docs/anwender/kapitel/betroffene.md`: Schritt 3 von „Eine Maßnahme erfassen“ und der Absatz
  „Erfassungszeit und Verlauf“ (statt „lehnt der Server ab“: Rückfrage und „Trotzdem erfassen“;
  ein Satz zum Weg, den Einsatzbeginn zu berichtigen). Bild des Paneels nachziehen, falls das
  Kapitel eines zeigt (`docs/anwender/AGENTS.md`, Mitänderungsregel).
- Design-Doc LLH-2276 bleibt unverändert; seine Kandidatenliste verweist auf diese Aufgabe.

## Dem Bauenden überlassen

- Genaue Form des Grundtexts bei Tagen und ob die Hülle den Fokus setzt oder das Paneel.
- Ob `durchfuehrungszeitpunkt` als dünne Hülle um `meldezeitpunkt` bleibt oder der Aufruf direkt
  `meldezeitpunkt` nimmt (dann zieht der Wächtertext den Namen nach).

## Umsetzung: Abweichungen

- **Wortlaut des Hinweises: „liegt 20 min vor der Alarmzeit (13:30)“**, nicht „… vor dem
  Einsatzbeginn (13:30)“ wie oben skizziert. Die Oberfläche nennt `begonnen_at` überall
  „Alarmzeit“ (Einsatzdaten, Einsatz anlegen, Kapitel); „Einsatzbeginn“ ist kein Feldname. Wer
  den Wert berichtigen will, findet so das Feld. Aus demselben Grund heißt der Weg in
  Entscheidung 4 „Einsatzdaten → „Alarmzeit““, nicht „Beginn“.
- Der Hinweis hängt über `extra` am `Feld` (antd verbindet ihn mit der Eingabe), den Fokus setzt
  das Paneel über `form.scrollToField`.
- Das Kapitel zeigt kein Bild des Maßnahmen-Paneels; nachzuziehen war nur Text.
- Kein `zuruecksetzen` nach dem Speichern: das Paneel hängt beim Schließen aus, die nächste
  Maßnahme beginnt ohne Bestätigung. Ein Serienformular der Geschwister-Aufgaben braucht es.
- Aus dem Review: eine gehaltene Enter-Taste bestätigt die Rückfrage nicht. Die Hülle verwirft
  die Tastenwiederholung, sobald `vorAbsenden` gesetzt ist (im Textfeld bleibt sie der
  Zeilenumbruch).
- Aus der Probe im Browser: die Zeile des Hinweises ist immer da, auch ohne Hinweis. Das Zeitfeld
  übernimmt beim Verlassen, also auch mit dem Mausdruck auf „Erfassen“; kam die Zeile erst dann,
  rutschte der Knopf 24 px unter dem Zeiger weg, und der Klick ging verloren (drei Klicks statt
  zwei). Das Paneel ist dadurch eine Zeile höher. Beleg: `e2e/personen-detail.spec.ts`.

## Geprüft wird

`./scripts/check-all.sh --geaendert --ohne-e2e`; Bilder des Paneels (ohne Hinweis, mit Hinweis,
nach dem ersten Druck) für PR und Meldung. Review nach Ermessen: voraussichtlich nicht nötig
(kleine Änderung, Verhalten durch Tests festgehalten, keine Berechtigung, kein Datenverlust).
