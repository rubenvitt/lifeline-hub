# Arbeitsplatz — Regeln

Gilt für `frontend/src/arbeitsplatz/` (LLH-2727, Epic LLH-2726 „Mehrere Bildschirme am
Führungsplatz“). Ein Arbeitsplatz sind alle Fenster und Tabs derselben persönlichen Anmeldung in
derselben Desktop-App bzw. demselben Browser; sie kennen sich über einen `BroadcastChannel`.

- **Mit einem Fenster ändert sich nichts.** Alles hier greift erst ab dem zweiten Fenster. Ohne
  `BroadcastChannel` oder ohne persönliche Anmeldung (gekoppeltes Gerät, Benutzerkonflikt) gibt es
  keinen Kanal, und jedes Fenster verhält sich wie heute.
- **Kein Weg über den Server.** Der Kanal trägt nur Kennungen und Pfade, nie Personen- oder
  Einsatzdaten; einzig die Ortwahl trägt den gewählten Kartenpunkt. Eine neue Nachrichtenart steht in `kanal.ts` im Typ und in `bereinigt`, sonst fällt
  sie beim Empfang weg.
- **Ein Kern, zwei Rahmen.** `ArbeitsplatzProvider` hängt genau einmal in `App.tsx` über der
  Sprungpalette (`Arbeitsplatz`), `useEinsatzFolgt` und `useFensterAuftraege` je einmal in
  `SitzungsLayout`, unter altem und neuem Rahmen.
- **Der Einsatz folgt immer** (Ruben 28.12.2026): Ein bedienter Wechsel in einen anderen Einsatz
  zieht die Fenster nach, die in einem Einsatz stehen; sie behalten ihr Modul. Das erste Laden und
  ein gefolgter Wechsel melden nichts. Ein Fenster mit offener, ungespeicherter Eingabe folgt erst
  nach Speichern oder Verwerfen; offen ist, was `useOffeneEingabeMelden` angemeldet hat (heute
  `components/VerlassenRueckfrage.tsx`). Wer einen neuen Pfadwechsel-Schutz baut, meldet ihn dort an.
- **Licht, Hand und Helligkeit** folgen über das `storage`-Ereignis im `ThemeModeProvider`, nicht
  über diesen Kanal; die Warnsperre bleibt je Fenster.
- **Zeigen und Öffnen im anderen Fenster** (LLH-2729, `fensterZiele.ts`, in beiden Rahmen): Ziel
  ist nur ein Fenster, das zu sehen ist (`FensterStand.sichtbar`), bei mehreren das zuletzt
  bediente. „Auf Karte zeigen“ (Lagekarte mit nur zeigenden Parametern, `ZEIGE_SCHLUESSEL`) geht an
  die Karte desselben Einsatzes nebenan; ein `<a href>` fängt `useFensterAuftraege` selbst ab, wer
  per `navigate` zeigt, ruft `useAndereFenster().zeigeNebenan`. Was auf der Karte etwas setzt
  (`platzieren`, `zeichnen`), bleibt im eigenen Fenster. „Im anderen Fenster öffnen“ (Kontextmenü
  der `Datensicht`, Strg/⌘+↵ der Sprungpalette) nimmt `imAnderenFenster`; ohne anderes Fenster
  entsteht ein neues. Das Ortsfeld wählt über `ortWahl.ts` auf der Karte nebenan.
- **Die Wand ist nie Ziel** (LLH-2730): `zuletztBedient` überspringt Fenster auf
  `/einsaetze/<id>/wand` (`istWandPfad` aus `routing/deeplinks`, wie `istZuletztBedient`).
- **Entwürfe bleiben am Fenster.** Kein Abgleich halber Eingaben über den Kanal.
- **Ein Alarm klingt einmal je Arbeitsplatz** (LLH-2728, `alarm/arbeitsplatzAlarm.ts`), in beiden
  Rahmen: Wer `spieleAlarmTon` für einen Anlass ruft, gibt dessen Schlüssel mit
  (`b-<id>-<gerufen_at>`, Nachreichen `n-<ids>`, Unwetter `unwetter-<einsatz>-<warnung>`). Je
  Schlüssel eine Web-Lock-Sperre ohne Warten; das zuletzt bediente Fenster im selben Einsatz fragt
  zuerst, ein Fenster mit gesperrtem Ton zuletzt. Ohne Schlüssel (Ton prüfen) spielt das Fenster
  selbst, ohne Web Locks jedes. **Lieber doppelt als stumm** (LLH-2678): Wer spielt, meldet es
  (`ton`); bleibt der Ton gesperrt, gibt das Fenster die Sperre sofort frei und meldet nichts. Wer
  die Sperre nicht bekam und binnen `TON_BESTAETIGUNG_MS` nichts hört (der Halter ist eingefroren
  oder stumm), fragt in einer neuen Runde und spielt in der letzten selbst.
- **Die Alarmzeile des neuen Rahmens steht nur im zuletzt bedienten Fenster** desselben Einsatzes
  (`useZuletztBedient`); die anderen zeigen die Zahl im Kopf. „Zuletzt bedient“ zählen Fokus,
  Zeiger und Taste; gleich spät gewinnt die kleinere Fensterkennung.
- **Gesehen, Quittung und „Eingänge gelesen“ gehen sofort über den Kanal** (`gesehen`, `gelesen`):
  `useQuittiereNachNutzer` meldet selbst, wer ohne ihn quittiert oder liest (Lesen aller Eingänge),
  meldet über `useMeldeImArbeitsplatz`. Die Zentrale der anderen Fenster nimmt es in Zone,
  Eingangsband, offene Alarme und Verlauf, ohne selbst zum Server zu gehen.
- **Tests:** zwei Fenster in einem Prozess (`arbeitsplatz.test.tsx`, je Router und Provider mit
  eigener Kennung; Node stellt `BroadcastChannel` zwischen zwei Objekten zu), im Browser
  `e2e/arbeitsplatz*.spec.ts` mit mehreren Seiten in einem Kontext; den ganzen Aufbau mit
  Nebenfenster und Wand prüft `e2e/arbeitsplatz-wand.spec.ts` (LLH-2733).
- **Die Wand** (LLH-2730, `WandPage.tsx`, Route `wandPfad`): ein Fenster des Arbeitsplatzes für
  den Fernseher, ohne Rahmen und ohne Betriebszeile, mit der Fläche des Lagemonitors
  (`geraet/LagemonitorPage.tsx`, `LagemonitorFlaeche`) aus `situation-monitor`. Sie zeigt nie mehr
  als der gekoppelte Lagemonitor: Der Server gibt einer Person mit Leserecht auf das Lagebild genau
  dessen Antwort, Module ohne ihr Leserecht fehlen wie ausgeblendete. Kein Ton (die Zentrale hängt
  im Einsatzrahmen), bedienbar nur „Vollbild“ und „Wand schließen“. `useEinsatzFolgt` führt sie
  auf die Wand des neuen Einsatzes; Abmelden in einem anderen Fenster schließt sie. Geöffnet wird
  sie per `oeffneWand` (Einsatzmenü des neuen Rahmens) als benanntes Fenster.
- **Auf anderem Schirm öffnen** (LLH-2732, `andererSchirm.ts`, nur Browser): `oeffneWand` und
  `oeffneNeuesFenster` gehen über `oeffneAufAnderemSchirm`. Mit `getScreenDetails`,
  `screen.isExtended` und Freigabe `window-management` liegt das Fenster auf einem anderen Schirm
  (Wand: der größte, Nebenfenster: der nächste, bei drei nie der größte), so groß wie dessen
  nutzbare Fläche. Sonst sofort und mit denselben Merkmalen wie vorher, ohne Hinweis in der
  Oberfläche; in einer Hülle (`inHuelle()`) nie, dort legt die Desktop-App (LLH-2731, erkennt die
  Wand am Pfad). Eine offene Freigabe-Frage wartet höchstens `ANTWORT_FRIST_MS`, damit das Fenster
  noch in der Nutzeraktivierung öffnet. e2e `arbeitsplatz-anderer-schirm.spec.ts` (Chromium mit
  `--screen-info`, Freigabe per CDP).
- **Desktop-App:** Dass Kanal, Web Locks und `storage` zwischen zwei Fenstern der Tauri-App
  ankommen, ist nur am Gerät zu prüfen; das trägt der Probebogen an LLH-2733 (WKWebView,
  WebView2, echte Monitore, Fernseher).
- **Anwenderkapitel:** `docs/anwender/kapitel/mehrere-bildschirme.md`. Wer hier eine Regel ändert,
  zieht es nach (Mitänderungsregel in `docs/anwender/AGENTS.md`).
