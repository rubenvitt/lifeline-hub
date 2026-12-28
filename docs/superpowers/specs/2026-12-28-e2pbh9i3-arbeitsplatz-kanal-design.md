# Arbeitsplatz-Kanal: Fenster derselben Anmeldung kennen sich (LLH-2727)

Stand 28.12.2026, Entwurf zur Freigabe. Teil 1 von 7 des Epics LLH-2726 „Mehrere Bildschirme am
Führungsplatz“ (freigegeben 28.12.: Grundform A, Einsatz folgt immer). Grundlage aller übrigen
Teile. Epic-Entwurf: `/mnt/project-files/mehrere-bildschirme/entwurf.md`.

## Was Teil 1 liefert

Für die Person sichtbar nur zwei Dinge, alles andere ist Unterbau für Teil 2 bis 6:

1. **Der Einsatz folgt.** Wechselt ein Fenster in einen anderen Einsatz, wechseln alle anderen
   Fenster desselben Arbeitsplatzes, die gerade in einem Einsatz stehen, in denselben Einsatz und
   behalten dabei ihr Modul (Lagekarte bleibt Lagekarte).
2. **Licht, Hand und Helligkeit gelten für alle Fenster.** „Nacht“ im einen Fenster stellt sofort
   auch das andere auf Nacht.

Mit einem Fenster ändert sich nichts.

## Begriffe

- **Arbeitsplatz:** alle Fenster und Tabs derselben persönlichen Anmeldung in derselben
  Desktop-App bzw. demselben Browser für denselben Server. Die Desktop-App lädt jedes Fenster
  direkt vom Server (`WebviewUrl::External`), Browser-Kanäle sind je Origin getrennt: „je Server“
  ergibt sich damit von selbst.
- **Fenster:** ein geladener Stand der App mit eigener, zufälliger Kennung (`crypto.randomUUID()`
  beim Laden, nicht `sessionStorage`, weil ein dupliziertes Tab sie mitnähme).

## Bausteine

### 1. Kanal `arbeitsplatz/kanal.ts`

- Ein `BroadcastChannel` je Anmeldung: `lfh-arbeitsplatz:<benutzerId>`. Nur persönliche
  Anmeldungen (`benutzer.geraet == null`); ein gekoppeltes Gerät öffnet keinen Kanal.
- Muster wie `auth/authKanal.ts`: ein Kanalobjekt je Fenster, Nachrichten werden geprüft und auf
  bekannte Felder bereinigt, keine Personen- oder Einsatzdaten außer Kennungen und Pfad.
- Nachrichten tragen `von` (Fensterkennung) und `art`. Teil 1 kennt `hallo`, `stand`,
  `tschuess`, `einsatz`. Spätere Teile hängen eigene Arten an (Teil 2 `alarm-gesehen`, Teil 3
  `zeige-auf-karte`), ohne den Kern zu ändern.
- **Ohne `BroadcastChannel`** (alte Umgebung, Test): Kanal ist ein stiller No-op, jedes Fenster
  verhält sich wie heute.
- Abmelden oder Benutzerwechsel schließt den Kanal; die Anmeldung danach öffnet den neuen.

### 2. Wer ist da: `useArbeitsplatz()`

- Beim Öffnen sendet das Fenster `hallo` mit seinem Stand; jedes andere antwortet mit `stand`.
  Bei jedem Pfadwechsel und beim Bedienen sendet es `stand` neu, beim Schließen (`pagehide`)
  `tschuess`.
- **Stand eines Fensters:** Kennung, Pfad (ohne Suchteil), Einsatz-ID (aus dem Pfad) und
  „zuletzt bedient“ (Zeitpunkt des letzten Fokus, Zeigerdrucks oder Tastendrucks, höchstens
  einmal je Sekunde gemeldet). Teil 2 entscheidet damit, wo die Alarmzeile steht.
- **Abgestürzte Fenster:** Jedes Fenster hält über die Web Locks API eine Sperre
  `lfh-arbeitsplatz:<id>:<fenster>`; die anderen warten darauf und streichen das Fenster, sobald
  die Sperre frei wird. Ohne Web Locks zählt nur `tschuess`.
- Der Hook liefert die anderen Fenster und das eigene; Teil 1 zeigt davon nichts an.

### 3. Einsatz folgt: `useEinsatzFolgt()`

- Hängt einmal in `SitzungsLayout` (unter dem Rahmen, also für alten und neuen Rahmen gleich).
- **Auslöser:** Das eigene Fenster wechselt durch Bedienung in Einsatz Y (aus Einsatz X ≠ Y oder
  von außerhalb, etwa aus der Einsatzliste). Dann sendet es `einsatz: Y`.
- **Folgen:** Ein anderes Fenster, das in einem Einsatz X ≠ Y steht, geht auf
  `einsatzPfad(Y, { modul })` mit seinem eigenen Modul; ist das Modul in Y nicht frei, nimmt die
  bestehende Weiche das Standardmodul. Ein Fenster außerhalb eines Einsatzes (Einsatzliste,
  Verwaltung, Anmeldung) bleibt, wo es ist.
- Ein gefolgter Wechsel trägt eine Marke im Navigationszustand und löst selbst kein `einsatz` aus
  (kein Pingpong).
- **Offene Eingabe** (siehe Frage 2): Steht im folgenden Fenster eine ungespeicherte Eingabe mit
  Verlassen-Rückfrage, folgt es erst, wenn sie gespeichert oder verworfen ist (Vorschlag).

### 4. Umstände für alle: `ThemeModeProvider`

- Licht, Hand und Helligkeit stehen schon heute im `localStorage` des Servers, nur liest ein
  offenes Fenster sie nicht nach. Neu: Der Provider hört auf das `storage`-Ereignis seiner vier
  Schlüssel und übernimmt die Wahl. Das braucht keinen Kanal und gilt deshalb auch vor der
  Anmeldung.
- Die Warnsperre (Helligkeitsboden bei offenem Alarm) bleibt je Fenster: Sie ist kein Speicher,
  sondern der Alarm dieses Fensters.

## Grenzen

- Kein neuer Weg über den Server. Kein Abgleich halber Eingaben (Epic, Entscheidung 6).
- Desktop-App: Dass `BroadcastChannel`, Web Locks und das `storage`-Ereignis zwischen zwei
  Fenstern einer Tauri-App (WKWebView, WebView2, WebKitGTK) ankommen, ist aus der Cloud nicht
  prüfbar. `authKanal` verlässt sich schon darauf. Wird im PR als „nicht am Gerät gemessen“
  benannt; Probe in Teil 7.
- Ein neues Fenster startet wie heute; dass es im Einsatz des Arbeitsplatzes aufgeht, gehört zu
  Teil 5 (Seite merken).

## Tests

- Vitest `arbeitsplatz/kanal.test.ts`: zwei Kanäle im selben Prozess (Node kennt
  `BroadcastChannel`), `hallo`/`stand`/`tschuess`, Bereinigung fremder Felder, No-op ohne
  `BroadcastChannel`, kein Kanal für Geräte.
- Vitest `useEinsatzFolgt`: Wechsel X → Y löst `einsatz` aus; Folgen behält das Modul; außerhalb
  eines Einsatzes kein Folgen; gefolgter Wechsel sendet nichts; offene Eingabe hält an.
- Vitest `ThemeModeProvider`: `storage`-Ereignis für Nacht und Dichte schaltet um.
- e2e `arbeitsplatz.spec.ts`: zwei Seiten in einem Browserkontext, Einsatz wechseln im einen,
  das andere folgt; Nacht im einen, beide Nacht.

## Fragen an Ruben

1. **Wo gilt „Einsatz folgt“?** Vorschlag: in beiden Rahmen, weil es keine neue Oberfläche ist,
   sondern Unterbau wie „ein Ton je Arbeitsplatz“. Alternative: nur, solange beide Fenster den
   neuen Rahmen zeigen (heute nur Übungen mit Schalter am Konto).
2. **Offene Eingabe im anderen Fenster?** Vorschlag: Das Fenster folgt, sobald die Eingabe
   gespeichert oder verworfen ist. Alternativen: sofort folgen und dort die Rückfrage
   „Bleiben/Verwerfen“ zeigen; oder gar nicht folgen.
3. **Helligkeit mit?** Vorschlag: ja, Licht, Hand und Helligkeit wie im Blatt „Umstände“
   zusammen. Alternative: Helligkeit bleibt je Fenster (ein Schirm heller als der andere), wird
   dann aber beim nächsten Laden trotzdem vom zuletzt gewählten Wert überschrieben.
