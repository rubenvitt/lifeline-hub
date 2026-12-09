# LLH-2536 · Prüfliste Einsatztauglichkeit — Material im Feld (UHS-Tablet und UHS-Laptop)

| Angabe | Wert |
| --- | --- |
| Routen | `/geraet/:eid/material` (Liste) · `/geraet/:eid/material/:emId` (Zählseite für Verbrauchsgut, Gerätestatus für Geräte) |
| Stand | Branch `claude/project-thread-8k78rl` |
| Zielkontext | UHS-Tablet (1024–1280 px, grober Zeiger, Dichte bis Handschuh, Tag und Nacht); UHS-Laptop am Tisch der UHS-Leitung |
| Nicht enthalten | Nachschub/Ausfall melden (eigene Aufgabe, Knöpfe im Kopf vorgesehen); Material am Bereitstellungsraum-Gerät (eigene Aufgabe) |

## Nachweise

| Nachweis | Ergebnis |
| --- | --- |
| `e2e/geraet-uhs-material.spec.ts` | Tablet entnimmt 3 Rettungsdecken über „+1“ und „Buchen“, die Führung liest `ausgegeben = 3`; ohne Netz 2 weitere vorgemerkt („Offline vorgemerkt · 1 Buchung“), nach der Rückkehr genau einmal gebucht (`5`); Gerätestatus „defekt“ mit „Rückgängig“ |
| Vitest | `GeraetMaterial.test.tsx` (8 Abläufe), `materialFeldKern.test.ts`, `materialSammlung.test.ts`, Offline-Tests (`useOfflineSync`, `OfflineRecoveryDrawer`, `NichtGesendetListe`), alle Wächter grün |
| Rust | `tests/geraet_kopplung.rs` (Lesen, Buchen, Status nur am eigenen Ort; fremder Posten 404) |
| Skill `verify` | Liste, Zählseite in Handschuh hell und dunkel, Gerätestatus mit Quittung, ohne Netz (Zählseite, Status, Liste), nach der Rückkehr und die Materialliste der Führung angesehen |
| Doku-Bilder | `geraet-uhs/material-entnehmen.png`, `geraet-uhs/material-status.png`, hell und dunkel |

## Kriterien

| Nr. | Kriterium | Verdikt | Beleg / Begründung | Zielticket |
| --- | --- | --- | --- | --- |
| 1 | **Treffläche** | **erfüllt** | Zähltasten über `zaehltasteStil` wie die Verpflegung („+1“ mindestens `PLUS1_BODEN`), Statusflächen 112 px hoch, Zeilenknöpfe mindestens 2,5 × Steuerhöhe | — |
| 2 | **Handschuh-Modus** | **erfüllt** | Alle Knöpfe folgen der Dichtestufe; in Handschuh wachsen Zähltasten und Abstände (`zaehltastenAbstand`), die Statusflächen haben ihre feste Höhe | — |
| 3 | **Rückmeldung vor der Serverantwort** | **erfüllt** | Jeder Tipp steht sofort in der Sammelzeile („entnommen · noch nicht gebucht“) und in „Entnommen“/„Rest danach“; „Buchen“ und Statuswechsel zeigen `loading`; ohne Netz „Offline vorgemerkt: 2 × Rettungsdecke“ | — |
| 4 | **Kritische Aktion hat eine zweite Handlung** | **erfüllt** | Eine Entnahme ist über „Zurücklegen“ umkehrbar; der Gerätestatus wechselt ohne Rückfrage, steht danach aber 10 Minuten mit „Rückgängig · bis …“ (Rücknahme des Servers) | — |
| 5 | **Kontrast in beiden Modi** | **erfüllt** `[abgeleitet]` | Farben nur aus den Rollen (Wächter `rollen`/`cssFarbquelle`); hell und dunkel angesehen, nicht gemessen | — |
| 6 | **Kein Status allein über Farbe** | **erfüllt** | „knapp“ und „aufgebraucht“ als Wort an der Zeile, Gerätestatus als `Status` mit Wort, Rest als Zahl „42 von 50“ neben dem Balken; gesperrte Statusflächen mit sichtbarem Grund „Ohne Verbindung nicht änderbar“ | — |
| 7 | **Eine Farbe = eine Bedeutung** | **erfüllt** | Blau für Bedienung und Rest, Achtung-Ton nur für „knapp“, Statusfarben aus dem Vertrag des Materialstatus | — |
| 8 | **Helligkeits-/Kontrastregler** | **offen → LFH-397** | App-weite Lücke, unverändert | LFH-397 |
| 9 | **Kritische Anzeigen im Blickfeld** | **erfüllt** | „Rest danach“ groß oben auf der Zählseite, „knapp“ an der Zeile, vorgemerkte Buchungen im Kopf der Liste und als „−n ausstehend“ an der Zeile | — |
| 10 | **Alarmbudget** | **nicht anwendbar** | Keine Alarme | — |
| 11 | **Warnverhalten** | **nicht anwendbar** | Kein Blinken, kein Ton | — |
| 12 | **Kein Sprung unter dem Cursor** | **erfüllt** `[benannt]` | Zählleiste klebt am unteren Rand, Grund und Ablehnung haben einen festen Platz (LFH-966-Muster), der Statusgrund steht in einer Zeile fester Höhe. **Benannt:** eine live eingehende Buchung schiebt „Letzte Buchungen“ um eine Zeile, oberhalb der Tasten. Nicht gemessen | — |
| 13 | **Fokus nie verdeckt** | **erfüllt** | Die klebende Zählleiste folgt der Verpflegungsausgabe (`REST_KANTE_VAR`, `useRestHoehe`); die Quittung steht im Fluss, nicht schwebend | — |
| 14 | **Tabellenseite vollständig** | **nicht anwendbar** | Liste von Zeilen, keine Vergleichstabelle | — |
| 15 | **Erfassungsmaske vollständig** | **erfüllt** | „Menge …“ öffnet ein `ErfassungsModal` („Zählen“) mit Pflichtfeld und Obergrenze „Höchstens n“ (Rest bzw. Entnommenes, wie der Server prüft); die Bemerkung nutzt die bestehende `BemerkungZelle` mit `MATERIAL_BEMERKUNG_MAX` | — |

**Bilanz:** 11 erfüllt · 1 offen · 3 nicht anwendbar.
