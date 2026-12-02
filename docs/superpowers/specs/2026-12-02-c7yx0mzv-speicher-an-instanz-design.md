# Browserspeicher an die Instanz binden (LLH-2205)

Zunder: https://zunder.rubeen.dev/#/aufgabe/c7yx0mzvekxgo5hr211cb4uj

Herkunft: Security-Review 29.11.2026 (LLH-2165), Befund FE-02, Teil von LLH-2172. Lösungsweg am
02.12.2026 mit Ruben abgestimmt (Scope-Map `/mnt/project-files/LLH-2172/scope.md`, Punkt 1: „passt“).

## Absicht

Der Browserspeicher gilt je Origin. Darin trennt die App Warteschlange, ETB-Entwürfe,
Lagebild-Vorhaltung und Gerätekonten nur über `benutzer_id` und `einsatz_id`. Beide sind
lokale Zähler einer Datenbank (ADR-0018). Zwei Instanzen unter derselben Origin (die
Betriebsdoku empfiehlt `https://elw.local:8443` für jeden ELW) oder eine zurückgesetzte
Datenbank führen dazu, dass Einträge von Helfer X (ID 5 an ELW A) an ELW B unter ID 5 gesendet
werden, samt Gesundheitsdaten, im falschen Einsatz. Diese Änderung bindet jeden Satz im
Browserspeicher zusätzlich an eine Kennung der Instanz, die ihn erzeugt hat.

## Ziele

- Der Server liefert eine stabile **Speicherkennung** in `GET /api/auth/me`. (Abweichung vom
  Ticket, Entscheidung des Entwurfs: **nicht** in `/api/shell`. Das Frontend ruft `/api/shell`
  nicht auf, nur die Hüllen; vor der Anmeldung braucht der Client die Kennung nicht, weil
  Übernahme und Senden erst mit Sitzung geschehen. Ein Feld dort hätte Hüllenvertrag und
  gemeinsame Fälle geändert, ohne Nutzen.)
- Jede Zeile der Offline-Warteschlange (ETB und Schreibaktionen, auch abgelehnte), jeder
  ETB-Entwurf, der Lagebild-Kopf, jede Personen-Erfassungsquittung und jeder Eintrag in
  `lifeline-hub.geraet-konten` trägt die Speicherkennung.
- Zeilen mit fremder Kennung werden nicht gesendet und erscheinen als „nicht zugeordnet“;
  fremde Entwürfe werden nicht angezeigt; ein fremder Lagebild-Kopf wird nicht als
  Offline-Identität genutzt.
- Der Server prüft die Kennung im Kopf jeder Queue-Anfrage mit.
- Eine Wiederherstellung aus der Sicherung lässt die Kennung gleich: Tablets senden danach ihre
  vorgemerkten Einträge nach (gewollter Normalfall „Server tot → Restore → nachsenden“).

## Nicht-Ziele

- Keine Trennung je Konto über eine UUID (deckt die Neuvergabe lokaler Benutzer-IDs nach einer
  Wiederherstellung ab, `benutzer.id` ohne AUTOINCREMENT). Das wird **Folgeaufgabe**.
- Keine Änderung an den Hüllen: iOS und Android trennen schon je Serverlisten-Eintrag, der
  Desktop je Origin. Der Frontend-Fix wirkt in allen Hüllen mit, weil das Frontend dort läuft.
- Keine Änderung an Passkeys: Bei gleicher rpId bietet der Browser den Passkey von ELW A auch an
  ELW B an, B kennt User-Handle und Credential nicht und lehnt ab. Harmlos; nur dokumentieren.
- Navigationsmerker (`lfh:nav:*`), `etb-entwurf-aktiv-<b>-<e>` und der Queue-Zählermerker bleiben
  ohne Kennung: Sie tragen keine Inhalte, ein falscher Treffer verschiebt höchstens eine Ansicht.

## Anti-Ziele

- Vorgemerkte Einträge dürfen durch das Update nicht verloren gehen (Beweissicherung).
- Eine Wiederherstellung darf das Nachsenden nicht blockieren.
- Die Kopplungsidentität (`instanzkennung`, steckt in `<kennung>/<org_id>`) darf nicht anonym über
  `/api/shell` hinausgehen.

## Ansätze

1. **Abgeleitete Speicherkennung aus `instanz_identitaet.kennung`** (gewählt). Die Kennung
   existiert auf Hub und ELW (UUIDv4, `load_or_create` bei jedem Start, `src/main.rs:280`), liegt
   in der DB und überlebt damit eine Wiederherstellung. Ausgeliefert wird nur
   `SHA-256("lifeline-speicher\0" ‖ kennung)`, gekürzt auf 32 Hex-Zeichen. Keine Migration.
2. Eigene Kennung in `app_meta`: von der Kopplung entkoppelt, aber rotiert bei Wiederherstellung
   nicht verlässlich (Kopie von Hand) und würde, wenn sie rotiert, gerade den gewollten
   Nachsende-Fall blockieren. Verworfen.
3. UUID je Konto: deckt zusätzlich die ID-Neuvergabe ab, braucht Migration und Umbau der
   Gerätekonto-Übernahme. Als Folgeaufgabe vorgemerkt, nicht hier.

Grenze von Ansatz 1: Ein aus der Sicherung von A **geklontes** ELW-Abbild trägt dieselbe Kennung.
Das gilt schon heute für die Kopplung (zwei Instanzen mit gleicher `instanzkennung`), die
Betriebsdoku (`docs/betrieb/backup-restore.md`) bekommt den Hinweis, dass ein Klon die Identität
neu erzeugen muss.

## Entwurf

### Server

- `src/instanz`: Funktion `speicher_kennung(&Identitaet) -> String` (rein, getestet mit festem
  Vektor) und ein prozessweites `OnceLock` wie `instanz::set_name`, gesetzt in `main.rs` direkt
  nach `load_or_create`. Tests, die ohne `main` laufen, setzen es über den vorhandenen
  Testaufbau oder fallen auf einen festen Testwert zurück (Entscheidung beim Bauen).
- `MeAntwort` (`src/routes/auth.rs`) bekommt `speicher_kennung: String`. Typ-Codegen
  (`types.generated.ts`, `openapi.json`) nachziehen. `ShellInfo` bleibt unverändert.
- Neuer Kopf `X-Offline-Queue-Instanz`. `fordere_offline_queue_benutzer` (`support.rs`) prüft
  ihn mit: fehlt er, wie bisher ok (Abwärtskompatibilität alter Clients); weicht er ab, neue
  Variante `AppError::OfflineQueueInstanzMismatch` mit **412**, damit sie im Client denselben Weg
  nimmt wie der Benutzer-Konflikt (Zeile bleibt liegen, keine Abmeldung). Kein Endlos-Senden:
  Der Client wählt Zeilen fremder Kennung gar nicht erst aus; die 412 ist nur der Riegel für
  ein Rennen (Instanzwechsel während des Sendens). Die Signatur bleibt, alle 26 Aufrufer
  bekommen die Prüfung ohne Änderung.
- Integrationstests: `me` liefert die Kennung, sie ist über Neustarts gleich; Queue-
  Anfrage mit fremder Kennung → 412 und nichts geschrieben; ohne Kopf → wie bisher.

### Client

- `MeAntwort` trägt `speicher_kennung`. `AuthContext` stellt sie zusammen mit dem Benutzer bereit;
  die Offline-Identität aus dem Lagebild-Kopf bringt sie mit (zur Laufzeit liegt dort eine
  `MeAntwort`; der Typ `BenutzerAnzeige` in `lagebildSpeicher.ts:28` wird um das Feld erweitert).
- **Identität = (Benutzer-ID, Speicherkennung).** Alle Stellen, die heute „derselbe Benutzer?“
  nur über `id` entscheiden (`AuthContext.tsx` ~Z. 305, 401, 411, 489;
  `components/erfassungsSitzung.ts:72`), vergleichen beide Werte. Liefert `/me` dieselbe ID,
  aber eine andere Kennung, ist das ein **Benutzerkonflikt** wie bei einem anderen Benutzer
  (vorhandener `BenutzerKonfliktDialog`, Neuladen, Tab-Zustand und behaltene Formularwerte
  `lfh:erfassung:*` gehören nicht übernommen). Damit gibt es auch kein Endlos-Senden: Nach dem
  Neuladen arbeitet der Abgleich mit der neuen Kennung und wählt die Zeilen der alten Instanz
  nicht aus. Ebenso übernimmt ein anderer Tab eine Anmeldung nur bei gleicher Identität.
- **Warteschlange** (`offline/queue.ts`): **keine neue DB-Version.** Neues Feld `instanz` an
  allen vier Stores und an `personErfassungsQuittungen` als Wert ohne Index; Lesepfade holen wie
  heute über die Benutzer-Indizes und filtern im Code nach der Kennung. Grund: Die App
  aktualisiert sich nur auf Nachfrage (`registerType: 'prompt'`), alte Tabs laufen weiter; ein
  Sprung auf v6 ließe sie mit `VersionError` nichts mehr vormerken (deshalb meidet
  `queue.ts:204–206` Versionssprünge). Die Mengen sind klein; die Zählung `nicht_zugeordnet`
  liest die Zeilen im Speicher, zeigt aber nichts davon an. `useOfflineSync` bekommt die
  Kennung neben der Benutzer-ID und setzt den neuen Kopf an jeder Queue-Anfrage
  (`api/client.ts`, dort wo heute `X-Offline-Queue-Benutzer-Id` entsteht).
- **„Nicht zugeordnet“**: Zählt künftig Altzeilen vor v4 **und** Zeilen fremder Instanz.
  Anzeige wie heute (`LiveStatusBanner`, `OfflineRecoveryDrawer`: Inhalt nicht einsehbar, nur
  verwerfen). Zeilen fremder Instanz werden nicht gelöscht, wenn niemand verwirft: Kommt das
  Gerät zu Instanz A zurück, sendet es sie dort.
- **Altbestand ohne Kennung** (alle Zeilen, die vor dem Update entstanden): Die erste
  serverbestätigte Sitzung (`/me` online erfolgreich) eines Benutzers übernimmt **seine** Zeilen
  ohne Kennung einmalig mit der aktuellen Kennung, im Muster von `entwuerfeAufraeumen`. Zeilen
  anderer Benutzer-IDs bleiben ohne Kennung, bis deren Benutzer sich anmeldet. Restrisiko: Meldet
  sich die ID zuerst an einer fremden Instanz an, übernimmt diese sie. Steht in der ADR.
- **ETB-Entwürfe** (`etb/entwuerfe/entwurfStore.ts`): Feld `instanz` ohne neue DB-Version, nur
  eigene anzeigen, Altbestand wie oben.
- **Lagebild-Kopf** (`offline/lagebildSpeicher.ts`): `wennEigen` vergleicht Benutzer-ID **und**
  Kennung. Liefert `/me` online eine andere Kennung als der Kopf, gilt der Kopf als fremd und
  wird gelöscht (derselbe Weg wie bei einem anderen Benutzer). Ein Kopf ohne Kennung zählt
  einmalig als eigener (Altbestand).
- **Gerätekonten** (`offline/fruehereKopplung.ts`, Schlüssel `lifeline-hub.geraet-konten`):
  Einträge tragen `instanz`. Die Übernahme vorgemerkter Zeilen einer früheren Kopplung
  (`rebindQueueKonten`, `queue.ts:832`) nimmt nur Zeilen gleicher Kennung und Zeilen ohne
  Kennung (Altbestand, einmalig, wie bei Benutzerzeilen; Gerätekonten melden sich nie wieder an,
  ohne diese Regel blieben Altzeilen beendeter Kopplungen für immer liegen). Zeilen fremder
  Kennung bleiben „nicht zugeordnet“. Die Anzeige „Kopplung beendet“ vor der Anmeldung zählt
  weiter alle gemerkten Konten (nur eine Zahl, kein Inhalt). `geraetRaeumung.ts` räumt wie
  bisher alles.

### Doku und Regel

- **ADR-0128** (neu, reserviert): „Browserspeicher ist an die Instanz gebunden“ — Kennung,
  Ableitung, Verhalten bei Wiederherstellung und Klon, Altbestand, Restrisiko ID-Neuvergabe.
  Verweis auf ADR-0018 (akzeptiert, wird nicht geändert).
- `frontend/src/offline/AGENTS.md`: Instanzbindung als Regel (neue Speicher tragen die Kennung).
  `frontend/src/etb/AGENTS.md` (Entwürfe).
- `docs/betrieb/backup-restore.md` (Restore behält Kennung, Klon muss Identität neu erzeugen),
  `docs/betrieb-webauthn.md` (Passkey-Hinweis), `docs/betrieb/packaging.md:188` (gleiche Origin
  für mehrere ELW ist damit abgesichert).
- Kommentar `queue.ts:57` korrigieren.

## Prüfung

- Vitest: Zeile mit fremder Kennung wird nicht gesendet und zählt als „nicht zugeordnet“;
  Altzeile wird bei erster Sitzung übernommen und gesendet; Entwurf fremder Instanz unsichtbar;
  Lagebild-Kopf fremder Instanz wird verworfen; Gerätekonto fremder Instanz ignoriert;
  Zeilen aus der Zeit vor dem Update (ohne Feld) bleiben lesbar.
- Vitest AuthContext: gleiche ID, andere Kennung → Benutzerkonflikt; zweiter Tab übernimmt
  nur bei gleicher Identität.
- Rust: siehe oben.
- e2e: bestehende Offline-Specs bleiben grün (Kopf wird mitgesendet). Kein eigener e2e nötig,
  weil zwei Instanzen unter einer Origin im e2e nicht billig nachzustellen sind.

## Dem Bau überlassen

- Name und Ort der Rust-Funktion, Kürzung (32 Hex reicht), Testwert ohne `main`.
- Darstellungstext im Wiederherstellungsbereich bleibt der vorhandene („nicht zugeordnet“); keine
  Erklärsätze (Projektregel UI-Text).

## Folgeaufgabe

- UUID je Konto für den Browserspeicher (ID-Neuvergabe nach Wiederherstellung).
