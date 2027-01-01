# Gate- und Release-Skripte — Regeln

Gilt für `scripts/` und `.github/workflows/`, zusätzlich zur `AGENTS.md` der Wurzel.

## Sammel-Gate (LFH-235/F17)

`./scripts/check-all.sh` (voller Lauf; vor dem PR genügt `--geaendert --ohne-e2e`, s. „Leichte PR-Prüfung“): `check-fmt.sh` (rustfmt + Prettier) → `pnpm lint` →
`check-typ-codegen.sh` + `check-api-clients.sh` → `cargo test` (Workspace, Hülle getrennt) → Vitest → `check-deps.sh` + `check-karenzzeit.sh` → `pnpm e2e` →
`release-ruhefenster.test.sh` + `ki-notizen.test.mjs` + `desktop-manifest.test.mjs` + `desktop-kanal.test.mjs` + `android-kanal.test.mjs` + `kanal-nachziehen.test.sh` + `beta-vorspann.test.mjs` + `tag-herkunft.test.sh` + `abbild-kanal.test.mjs` + `pr-kommentare.test.mjs` + `drittanbieter-quellen.test.sh` + `release/assets-ablegen.test.sh` + `rueckmeldung/einwurf.test.mjs` + `ios/version.test.sh` + `ios/xcodegen-installieren.test.sh` + `nasm-installieren.test.sh` + `mise-installieren.test.sh` + `ios/testflight.test.sh` + `ios/testflight-verteilen.test.mjs` + `ios/entwicklungszertifikate.test.mjs` + `ios/bilder-ablegen.test.sh` + `ios/fehlgruende.test.sh` + `android/version.test.sh` + `android/sdk-version.test.sh` + `android/release-apk.test.sh` + `android/apk-ablegen.test.sh` + `pull-agent/deploy-agent.test.sh` → `check-deps.test.sh` + `check-karenzzeit.test.sh` →
`check-migrationen.sh` + `migrationen-autofix.test.sh` + `stau-waechter.test.sh` → `check-all.test.sh` + `bauziel.test.sh` + `wiederholen.test.sh` + `bereiche.test.sh` + `ci-stufen.test.sh` + `ruleset-pruefen.test.sh` + `ci-messung.test.sh` + `e2e-anteile.test.mjs` + `e2e-wackler.test.mjs` + `gate-dateien.test.sh` → `check-toolversionen.sh` →
`check-openspec-eingefroren.sh` + `check-plugin-pins.mjs` → `check-schreibweisen.sh` + `check-api-routen.sh` → `cargo test` mit `dev-seeds` (Dev-Seed) →
`check-architektur.sh` + `check-adr-nummern.sh` (Architekturdoku, Regeln in `docs/architektur/AGENTS.md`) und `check-design-tokens-nativ.sh` (Schritt 21, Bündel `schnell`) →
`swift test` in `ios/LifelineKern` und `ios/HelferKern` (Schritt 18, Bündel `ios`, LLH-1978; ohne Swift im PATH eine
Lücke, mit `IOS_SWIFT_PFLICHT=1` wie in der CI rot) →
`cargo build --bin lifeline-hub` + `cargo check -p karten-service` (Schritt 19, Bündel `rust` und
allein `binaer`, LLH-2033/LLH-2038) →
`gradlew -p android/kern test` und `gradlew -p android/helferkern test` (Schritt 20, Bündel `android`, LLH-1989; ohne Java 17+ eine
Lücke, mit `ANDROID_KERN_PFLICHT=1` rot) →
`check-cargo-lock.test.sh` + `check-cargo-lock.sh` (Schritt 22, Bündel `schnell`, LLH-2213).
Außerhalb des vollen Laufs: Schritt 17 (`--nur baut`, nur kompilieren) als schneller lokaler
Kompilierlauf; Schritt 3, 4 und 15 übersetzen dasselbe und testen es.
- **Native Design-Tokens** (Helfer-Apps, Schritt 21, Bündel `schnell`): `Tokens.swift`
  (`ios/HelferKern`) und `Tokens.kt` (`android/helferkern`) entstehen aus
  `docs/design/design-system/project/tokens.json` mit `mise exec -- node scripts/design/tokens-nativ.mjs`
  und werden mitcommittet; `scripts/check-design-tokens-nativ.sh` erzeugt sie neu und vergleicht
  Byte für Byte (rot bei Abweichung oder fehlender Datei). Nie von Hand ändern, nie einen Wert
  nativ erfinden: ein neuer Token kommt in `tokens.json`. `bereiche.sh` ordnet `tokens.json`, den
  Erzeuger und den Wächter dem Frontend (nur `tokens.json`), iOS und Android zu.
- **Cargo.lock nachgezogen** (LLH-2213, Schritt 22, Bündel `schnell`): Release und Bau übersetzen
  mit `--locked` (`scripts/build-release.sh`, `artefakte.yml`, `desktop.yml` als
  `cargo tauri build … -- --locked`, `e2e.yml`); die Testschritte (3, 4, 15, 17, 19) ohne.
  `scripts/check-cargo-lock.sh` fährt `cargo metadata --locked` (Sekunden, baut nichts, schreibt
  die Lock nicht) und meldet „Cargo.lock nicht nachgezogen“; ein anderer Fehler bleibt rot, aber
  ohne diesen Grund. Abhilfe: die Lock nachziehen und mitcommitten. Ein neuer Release- oder
  Bau-Aufruf von Cargo bekommt `--locked`.
- **Server-Binary ohne Dev-Abhängigkeiten** (LLH-2033): Jeder Rust-Schritt mit Testzielen, auch
  `--nur baut` (`--all-targets`), übersetzt mit den Features der Dev-Abhängigkeiten
  (`webauthn-rs/danger-credential-internals`, `tokio/test-util`, …). Was ein Feature nur über sie
  hat, ist dort grün und bricht im Release. Schritt 19 baut deshalb nur das Binary, ohne
  Testziele; nie `--all-targets`, `--tests` oder `cargo test` dort (`check-all.test.sh`, Fall 17).
  Den karten-service (`tokio/test-util`, `tower/util` nur als Dev-Features) prüft er ebenso, in
  **eigenem** Cargo-Aufruf: in einem gemeinsamen vereinigte Cargo die Features beider Pakete
  (LLH-2038, Fall 18). Ein weiteres Workspace-Mitglied, das ohne Testziele erst im Release gebaut
  wird und Features nur über Dev-Abhängigkeiten hat, kommt genauso dazu.
- **Leichte PR-Prüfung** (LLH-1889/LLH-1896, ADR-0048; ersetzt die zwei Stufen von LLH-1662):
  - **Ein Workflow je Ereignis:** `pr.yml` läuft nur am PR, `ci.yml` nur bei Push auf `alpha`,
    `beta`, `main`; was nur bei Push läuft (`nach-dem-merge.yml`, der `migrationen-kanal.yml`,
    `ruleset.yml` und `stau-waechter.yml` aufruft), hat keinen PR-Auslöser. Ein Job mit falschem `if`
    stünde sonst als übersprungener Eintrag an jedem PR. Die Suiten stehen einmal in
    `suiten.yml` (am Commit `Suiten / …`); ein Pflicht-Check-Job darf dort nicht stehen, weil er
    sonst den Präfix trägt. Deshalb steht `schnell` in `ci.yml` und `pr.yml` **wortgleich**: wer
    ihn ändert, ändert beide (`ci-stufen.test.sh` vergleicht).
  - **Namen und Laufnamen** (LLH-2427, ADR-0155, abgelöst durch ADR-0160): Workflow-Name mit Präfix nach Anlass
    (`PR · …`, `Kanal · …`, `Release · …`, `Wache · …`, `Werkzeug · …`); jeder Workflow mit
    eigenem Auslöser trägt `run-name` (Workflow zuerst, dann PR-Nummer und Titel, Branch oder Tag,
    nie die Commit-Nachricht). `stau-waechter.yml` hört per `workflow_run` auf den NAMEN von
    `ci.yml`: wer ihn ändert, zieht ihn dort nach (`ci-stufen.test.sh` prüft).
  - **Pflicht-Checks:** genau die Liste in `scripts/ruleset-pruefen.sh`, sonst nichts; dort mit
    Art (`pflichtnummer`: genau die Prüf-App als Quelle, Repo-Variable `PRUEF_APP_ID` Pflicht, s.
    „Pflichtnummern nur von der Prüf-App“; `check`: genau GitHub Actions als Quelle, LLH-2402; kein Schutz vor PR-Code, `docs/betrieb/pruef-app.md`, „Grenzen“). `ruleset.yml` prüft das Ruleset von `alpha` nach jedem Push (Aufruf aus `nach-dem-merge.yml`), alle sechs Stunden und
    auf Anstoß dagegen und wird bei Abweichung rot (LLH-1895). Wer eine Pflicht ändert, ändert
    Liste und Ruleset zusammen.
  - **Im PR** laufen `schnell` und daneben `binaer` (Pflicht-Check `Server-Binary`, Schritt 19; eigener
    Job, damit der Bau die Schnellprüfungen nicht verlängert) aus `pr.yml`. Ein fremdes Label startet an einem PR ohne `voll` nur diese beiden neu, in
    eigener Gruppe, ohne einen laufenden Lauf abzubrechen; an einem PR mit `voll` startet es alle
    Suiten neu (ein übersprungener gleichnamiger Check verdeckte sonst eine rote Suite). Rust-, Frontend-, e2e-Suite, der Swift-Kern (`ios`) und der Kotlin-Kern (`android`) laufen im PR nur mit dem **Label `voll`**, dann ganz
    und ohne Pflicht (eine rote Suite steht sichtbar am PR, sperrt aber nicht). Das frühere Label
    `e2e` bedeutet nichts mehr.
  - **Wann `voll`** (LLH-1898, ADR-0050), selten und nur, wenn mindestens eines zutrifft:
    (1) der PR ändert eine dieser Stellen (abschließend): `suiten.yml`, `e2e.yml`, den Job
    `suiten` in `pr.yml` oder `ci.yml`, `frontend/playwright.config.ts` oder
    den Block `test:` in `frontend/vite.config.ts`; (2) der Mensch verlangt es ausdrücklich.
    **Kein Grund** sind „riskant“, Backend-Verhalten, UI-Abläufe, Migrationen und alle übrigen
    CI- und Gate-Änderungen. Dafür lokal: immer `--geaendert --ohne-e2e`; bei UI-Abläufen dazu die
    betroffene e2e-Spec (`cargo build`, dann
    `mise exec -- pnpm -C frontend exec playwright test e2e/<datei>.spec.ts`); ändert der PR das
    Gate-Skript (`check-all.sh`, `scripts/lib/`) oder den e2e-Unterbau (`frontend/e2e/*.ts` außer
    Specs), das betroffene Bündel ganz (`--nur rust|frontend|e2e`). Den Rest fängt „alpha rot“.
  - **Vor dem PR lokal:** `./scripts/check-all.sh --geaendert --ohne-e2e`. `scripts/bereiche.sh`
    ordnet jede geänderte Datei den Suiten Rust, Frontend, e2e und iOS zu (**im Zweifel alles**; ein
    Querbezug aus einem fremden Bereich braucht eine Regel dort, `bereiche.test.sh` sucht
    fehlende). `--auswahl` zeigt die Schritte nur an; ohne Argument läuft alles. Die CI wählt
    nicht mehr nach Bereichen.
  - **Auf `alpha`, `beta`, `main`** laufen bei jedem Push alle Suiten. Gestartete **Testjobs**
    laufen zu Ende (ADR-0091, LLH-2035; Concurrency je Job ohne Abbruch: `rust`, `frontend` je
    Anteil, `e2e`, `ios`, `android`, `berichte`). Je Job wartet höchstens ein Lauf; ein neuer Push
    ersetzt nur den wartenden, und dessen Lauf deckt die übersprungenen Zwischenstände mit ab. Der **Release** hat eine eigene
    Gruppe ohne Abbruch: ein laufender Release endet nie mittendrin (Tag ohne Release), und ein
    Lauf mit abgebrochenen oder roten Tests released nicht (`needs`). Nie
    `cancel-in-progress` für den ganzen Workflow auf einem Kanal-Branch. **Neu starten nur den
    jüngsten Lauf** eines Kanal-Branches: ein neu gestarteter Job eines älteren Laufs tritt als
    wartender in dieselbe Gruppe und verdrängt den wartenden Job des jüngeren.
  - **Label-Ereignisse:** `pr.yml` hört auf `labeled`; die Schnellprüfungen laufen dabei
    immer neu, nie übersprungen (ein übersprungener jüngster Check zählte grün). Auto-Merge-
    Ereignisse gehören nicht nach `pr.yml`.
  - `suiten.yml` und `e2e.yml` sind nur `workflow_call` (`suiten.yml` ruft `e2e.yml`: Binary,
    Anteile, Bericht, Runner-Wahl). Der Release wartet auf den ganzen Aufruf; der Vitest-Bericht
    darin scheitert, ohne ihn rot zu machen (`continue-on-error`).
  - Die Form hält `scripts/ci-stufen.test.sh` (Schritt 11) fest.
  - **iOS-Prüfung** (LLH-1978): `ios-pruefung.yml` baut und testet die iOS-App auf einem
    macOS-Runner nur an PRs, die `ios/`, `scripts/ios/` oder `src-tauri/faelle/` ändern, und ist
    kein Pflicht-Check. Ablauf in `scripts/ios/simulator-pruefung.sh`, XcodeGen nur über
    `scripts/ios/xcodegen-installieren.sh` (einzige Stelle der Version, mit Prüfsumme).
  - **TestFlight** (LLH-1978): `ios.yml` lädt die iOS-App hoch, aufgerufen aus `artefakte.yml`
    (Job `ios`, nach `freigeben`, jeder Tag der Kanäle `alpha`, `beta` und `main`) oder per
    Handstart; Alpha geht nur an die Gruppe „Intern“, Beta und Stabil auch an „Extern“ (Job
    `verteilen`, `scripts/ios/testflight-verteilen.mjs`, ADR-0080). Der Job steht in keinem `needs`
    von `freigeben`: ein roter Upload hält das Release nicht auf. Archiv, Signierung und Upload
    stehen in `scripts/ios/testflight.sh`, das Tags anderer Vorabkanäle (`-rc.1`) und eine vom Tag
    abweichende Workspace-Version selbst abweist (Selbsttest in Schritt 8). Betrieb und
    Secrets: `docs/betrieb/ios-app.md`.
  - **TestFlight der Helfer-App** (ADR-0101): `ios-helfer.yml` lädt das Schema `LifelineHelfer`
    hoch, nur an PRs mit dem Label `testflight-helfer` (beim Setzen und bei jedem Push danach;
    Job `pr`, wartet auf Freigabe im Environment `helfer-pr`) oder am Release-Tag (Job `tag` nach
    `herkunft`, Environment `signatur`, ADR-0132), angestoßen vom Job `helfer` in `artefakte.yml`
    nach der Freigabe jedes Tags oder per Handstart; dasselbe Skript mit `--app helfer --build <Laufnummer + 1000>`, die
    Version steht nur in `scripts/ios/helfer-version.sh`. Kein Verteilschritt: die Gruppe
    „Intern“ bekommt jeden Build automatisch. `ios-pruefung.yml` testet die Helfer-App mit.
  - **APK der Helfer-App** (ADR-0101): `android-helfer.yml`, Job `tag` (am Release-Tag, angestoßen
    vom Job `helfer` in `artefakte.yml` oder per Handstart, nach `herkunft`, Environment `signatur`) baut `:helfer:assembleRelease` mit demselben
    Schlüssel wie die Lifeline-App (`ANDROID_KEY*`, fehlt eins: rot), prüft Signatur und Paket
    und legt die APK als Artefakt `android-helfer-apk` ab. Job `pr` (Label `apk-helfer`) baut ohne
    Geheimnis `:helfer:assemblePr`: Test-Paket `dev.rubeen.lifeline.helfer.pr`, signiert mit dem
    eingecheckten `android/helfer/pr-debug.keystore`, Zertifikat gegen `PR_ZERTIFIKAT` geprüft,
    Artefakt `android-helfer-pr-apk`. `versionCode` = Laufnummer + 1000. Noch kein Kanal.
    `android-pruefung.yml` testet die Helfer-App mit (Bilder als `android-helfer-bilder`).
  - **Android-Prüfung** (LLH-1989): `android-pruefung.yml` fährt an PRs und nach Pushes auf
    `alpha`, die `android/`, `scripts/android/` oder `src-tauri/faelle/` ändern, die App-Tests
    (Robolectric, Bilder als Artefakt `android-bilder`), die Release-APK ohne Signatur und den
    Kern; kein Pflicht-Check. Den Push fängt `android-pruefung-alpha.yml` und ruft dieselben Jobs
    (ein Workflow je Ereignis, ADR-0048). JDK, SDK-Plattform
    und Build-Tools stehen nur in `scripts/android/sdk-version.sh` (Selbsttest gegen `compileSdk`
    in Schritt 8), fehlende SDK-Pakete lädt `scripts/android/sdk-installieren.sh`. Das JDK ist
    das vorinstallierte des Runners (`scripts/android/jdk-waehlen.sh`, rot ohne
    `JAVA_HOME_<n>_X64`), keine Action: eine Action außerhalb der Freigabeliste ließe `ci.yml` und
    `artefakte.yml` nicht starten.
  - **APK** (LLH-1989, Entwurf D9): `android.yml` baut und signiert die APK
    (`scripts/android/release-apk.sh`: fehlt ein Geheimnis `ANDROID_KEY*`, rot statt unsigniert;
    Version gegen den Tag; Selbsttest in Schritt 8), aufgerufen aus `artefakte.yml` (Job
    `android`, nach `freigeben`, jeder Kanal, in keinem `needs` davor) oder per Handstart; ein Tag
    außerhalb der drei Kanäle wird mit Hinweis übersprungen. Die versionierte APK überschreibt
    kein Lauf (`scripts/android/apk-ablegen.sh`, Selbsttest in Schritt 8): liegt sie schon da,
    bleiben Upload und Kanäle aus. Manifest `android.json` und feste APK in den Kanal-Releases
    `android-alpha`/`android-beta`/`android-stabil` nach `scripts/release/android-kanal.mjs` (nur
    vorwärts, jeder Vorabkanal nur seine eigenen, stabile alle drei, die feste APK nur aus dem
    eigenen Kanal und ebenfalls nur vorwärts), ein Job je Kanal mit eigener Gruppe. Stabil hängt
    nicht an `releases/latest/download/`: dort stünde bis zum fertigen Bau nichts. Betrieb und
    Secrets: `docs/betrieb/android-app.md`.
  - Folge: Testbrüche landen auf `alpha` und gehen über „alpha rot“ (Stau-Wächter, unten).
  - Herleitung: `openspec/changes/archive/2026-11-14-p4avye3q-pr-checks-leicht/design.md`,
    `openspec/changes/archive/2026-11-15-czjhc4qq-ci-pr-schlank/design.md`.
- **Gate-Dateien** (LLH-2090, `scripts/gate-dateien.sh`): Eine Änderung darf die Prüfung, die
  sie bewertet, nicht unbemerkt lockern. Ändert ein PR ein Gate-Skript, einen Selbsttest, einen
  Lint-Riegel, eine Playwright- oder Vitest-Config, einen Workflow, die PR-Vorlage, die
  Review-Prüfliste oder den Skill `verify` (Liste im Skript), steht je Datei eine Warnung am PR
  und ein Abschnitt in der Zusammenfassung des Laufs „Migrationsnummern“. Das Skript kommt dort
  vom **Ziel-Branch** wie `check-migrationen.sh`, damit ein PR die Liste nicht für sich selbst
  kürzt. Es beobachtet und sperrt nicht (kein Status, kein Pflicht-Check): erst zeigen, wie oft
  es anschlägt, dann entscheiden. Im PR steht unter „Geprüft“, ob die Prüfung strenger oder
  lockerer wird und warum. Eine neue Prüfung kommt in die Liste in `ist_gate_datei`.
- **Kein PR-Code neben Zugangsdaten** (LLH-2210, Nachtrag in ADR-0049): Was im Kontext eines PRs
  läuft (Auslöser `pull_request`/`pull_request_target` und jeder davon aufgerufene Workflow, also
  auch `suiten.yml` und `e2e.yml`), kann der PR lesen.
  - **Kein Token der Release-App** dort (`create-github-app-token`, `RELEASE_APP_*`): die App hat
    Bypass auf `alpha`. Einziges App-Token im PR-Kontext ist das der Prüf-App in
    `pflichtnummern.yml` (unten). Den **Migrations-Autofix** gibt es nur noch im Kanal-Lauf
    (`migrationen-kanal.yml`, beim nächsten Push auf den Ziel-Branch), in zwei Hälften:
    `migrationen-autofix.sh --nur-vorbereiten` rechnet mit dem PR-Inhalt ohne Token und ohne Netz,
    `--nur-pushen` bekommt das Token als Kopfzeile nur in seinem Schritt. `migrationen.yml` meldet
    nur Status (rot mit Hinweis auf `check-migrationen.sh --umnummerieren` und den Kanal-Lauf).
  - **Prüfskripte im PR-Lauf nur vom Ziel-Branch** (`migrationen.yml`): `check-migrationen.sh`,
    `check-adr-nummern.sh`, `gate-dateien.sh`, `check-api-routen.sh` (dieses mit dem PR-Baum als
    Wurzel-Argument). Nie ein Rückfall auf die Fassung des PRs: fehlt `check-migrationen.sh` auf
    dem Ziel-Branch, wird der Pflicht-Status `error`; die übrigen entfallen mit Hinweis.
  - **Jeder Checkout dort mit `persist-credentials: false`**; ein Abruf, der Zugang braucht,
    bekommt das Token als `http.extraheader` nur in der Umgebung seines Schritts. Ein Schritt, der
    Code des PRs baut oder testet, hat kein Token in der Umgebung (Rust-Suite: den Status
    „Rust-Suite Wächter“ setzt ein eigener Melder-Schritt aus einer Datei). Das ist **keine
    Schutzgrenze**: Der Melder läuft auf demselben Runner unter demselben Benutzer, PR-Code kann
    sein Token aus `/proc` lesen. Es hält das Token nur aus Logs und Umgebung des Bauschritts;
    gefälschte Pflichtnummern (CI-04) verhindert erst die Prüf-App (unten).
  - **`perl -i` immer mit `--` vor den Pfaden**: ein Dateiname aus dem PR wie `-e;BEGIN{…}` liefe
    sonst als Programm (CI-02, `check-migrationen.test.sh` Fall 20).
  - Wächter: `ci-stufen.test.sh`, Abschnitt „kein PR-Code neben Zugangsdaten“, mit Gegenproben.
    Grenze: Schritte eines Jobs teilen sich den Runner; die Trennung nach Schritten schützt nur,
    solange kein PR-Code läuft. Die Helfer-Workflows bauen PR-Code nur ohne Signier-Geheimnis
    (Android) oder nach Freigabe im Environment `helfer-pr` (iOS, LLH-2211, unten).
- **Pflichtnummern nur von der Prüf-App** (LLH-2210b, ADR-0131): `Migrationsnummern` und
  `ADR-Nummern` sind Check-Runs einer eigenen GitHub-App („Prüf-App“), damit kein PR sie mit einem
  eigenen Workflow setzt. Einrichtung, Umstellung und Rückweg: `docs/betrieb/pruef-app.md`.
  - **Am PR** setzt sie nur `pflichtnummern.yml` (`pull_request_target`, einziger Workflow mit
    diesem Auslöser), in zwei Jobs. `pruefen` (ohne Environment, sieht den Schlüssel nie):
    Checkout vom Ziel-Branch (`base.ref`), Kopf des PRs nur als Objekte (`refs/pr/kopf`), kein
    Auschecken, kein Werkzeug, kein `eval`/`git show`, keine Shell außer `bash "$skript"`, kein
    `${{` in `run:`. Die Prüfskripte lesen den Kopf als Revision, Pfade NUL-getrennt (`-z`), ihre
    Ausgabe steht im Log nur zwischen `::stop-commands::` und im Bericht ohne Steuerzeichen,
    gekappt. `setzen` (`environment: pruefung`, kein Checkout, kein Abruf): prüft die Outputs
    (Ergebnis nur `success`/`failure`) und setzt die Checks; das Token nur mit `checks: write`,
    nur im letzten Schritt „Checks setzen“, nie über `$GITHUB_ENV`. Forks bekommen keinen Check
    (Job-`if` wörtlich, ohne `||`). Ein Lauf je PR, ein neuer bricht den alten ab.
  - **Basis:** immer der Commit aus `refs/remotes/origin/<branch>`, nie `origin/<branch>` (ein
    Tag gleichen Namens ginge vor); der Autofix bekommt den vollen Ref-Namen. Steht ein Kopf in
    offenen PRs gegen mehrere Kanal-Branches, wird gegen jeden geprüft, grün nur, wenn alle grün
    sind (der Check-Run gilt für den Commit).
  - **Nach einem Push** setzt sie `migrationen-kanal.yml`; derselbe Lauf pusht den Autofix und
    schreibt den Kommentar mit ihr. Die Prüfrunde schreibt nichts und überspringt Forks. Tokens
    entstehen erst nach dem Umnummerieren: eines für Push und Kommentar (nur „Umnummerierte PRs
    pushen“), eines nur mit `checks: write` (nur „Ergebnisse setzen“). Der Schlüssel liegt hier
    neben dem Arbeitsbaum des Autofix (Rest-Risiko R59).
  - **Schlüssel nur im Environment `pruefung`** (Deployment-Branches `alpha`, `beta`, `main`),
    jeder Job mit ihrem Token trägt `environment: pruefung`. Die App steht in keiner Bypass-Liste.
  - **Kein Übergang mehr** (LLH-2368): Ohne Repo-Variable `PRUEF_APP_CLIENT_ID` sind
    `pflichtnummern.yml` und der Kanal-Lauf rot (Schritt „Prüf-App eingerichtet“); kein Workflow
    fällt auf Commit-Status zurück. `migrationen.yml` prüft am PR nur noch zur Anzeige.
  - **Kein `statuses: write` im PR-Kontext** (`ci-stufen.test.sh`, Regel (d)): Code aus dem PR
    liest jedes Token des Jobs aus dem Runner. Einzige Ausnahme ist der Status „Rust-Suite
    Wächter“ (`suiten.yml`, Job `rust`, über `pr.yml`); ein neuer Status braucht eine neue
    Entscheidung, nicht nur einen Eintrag in `STATUS_AUSNAHMEN`.
  - **`pull_request_target` braucht eine Actions-Policy** (GitHub sperrt es in öffentlichen
    Repositories seit 02.12.2026): erlaubt nur für `pflichtnummern.yml`. `ruleset.yml` wird rot,
    wenn deren letzter Lauf mit `startup_failure` endete (`ruleset-pruefen.sh --pflichtlauf`); die
    Policy selbst prüft `ruleset-pruefen.sh --voll` (`docs/betrieb/pruef-app.md`).
  - Wächter: `ci-stufen.test.sh`, Abschnitt „Pflichtnummern nur von der Prüf-App“, mit
    Gegenproben; `ruleset-pruefen.test.sh`. Grenze: `Schnellprüfungen` und `Server-Binary`
    laufen mit PR-Code und bleiben fälschbar (Qualitätsriegel, kein Schutz).
- **Signier- und Release-Geheimnisse nur in Environments** (LLH-2211, ADR-0132): Einrichtung,
  Reihenfolge und Probe: `docs/betrieb/environments.md`.
  - **`signatur`** (Deployment-Refs nur Tags `v*`): `TAURI_SIGNING_*`, `APPLE_*`,
    `APP_STORE_CONNECT_*`, `ANDROID_KEY*`. Nur die Jobs `desktop`, `ios.yml` (`testflight`,
    `verteilen`), `android.yml` (`bauen`) und die Tag-Jobs der Helfer-Workflows tragen es. **`release`** (nur `alpha`,
    `beta`, `main`): `RELEASE_APP_PRIVATE_KEY`, nur `release.yml`, `kanal-nachziehen.yml`,
    `stau-waechter.yml`. **`helfer-pr`** (Pflichtprüfer): Kopie der `APP_STORE_CONNECT_*` für den
    PR-Job von `ios-helfer.yml`.
  - **Weitergabe an wiederverwendbare Workflows:** Ein Environment-Secret kommt im aufgerufenen
    Workflow nur an, wenn der Aufrufer es weiterreicht, sonst ist es dort leer, auch im Job mit
    dem Environment (Review R1). Erlaubt: `secrets: inherit` (`artefakte.yml` → `desktop`, `ios`,
    `android`) oder unter eigenem Namen (`NAME: ${{ secrets.NAME }}`); `ci.yml` reicht genau
    `RELEASE_APP_PRIVATE_KEY` an `release.yml` und nur bei Push, nie aus einem PR-Workflow.
  - **Tag-Herkunft vor jedem Signierschritt:** Ein Job `herkunft` ruft
    `scripts/release/tag-herkunft.sh --ref "$GITHUB_REF" <tag>` auf (Checkout mit
    `fetch-depth: 0`, nur das Skript); der signierende Job hängt per `needs` daran. Das Skript
    verlangt Ref = `refs/tags/<tag>`, die Form `vX.Y.Z[-alpha.N|-beta.N]` und dass der Commit
    des Tags (vom Remote, nicht aus dem Klon) Vorfahre von `refs/remotes/origin/<kanal>` ist und
    es auf `origin` keinen Branch `refs/heads/<tag>` gibt; Exit 1 heißt fremde Herkunft oder
    Branch mit Tag-Namen, 2 unzulässig oder nicht prüfbar. `artefakte.yml` prüft im Job
    `vorbereiten` zuerst.
  - **Ausgecheckt wird der geprüfte Commit, nie der Tag-Name** (Review R2): `actions/checkout`
    mit `ref: <tag>` nähme einen Branch gleichen Namens vor dem Tag. Jeder Checkout in
    `artefakte.yml`, `desktop.yml`, `android.yml` und `ios.yml` nimmt
    `needs.vorbereiten.outputs.commit` bzw. `needs.herkunft.outputs.commit` (`commit=` aus
    `tag-herkunft.sh`); wo kein Herkunfts-Job davorsteht, mindestens `refs/tags/<tag>`.
  - **Tags setzt nur die Release-App:** Tag-Ruleset auf `~ALL` (ohne die fünf Kanal-Release-Tags
    `desktop-alpha` … `android-stabil`, die das `GITHUB_TOKEN` setzt), Bypass nur Release-App
    und Admin; dazu ein Branch-Ruleset über `refs/heads/v*` mit creation (kein Branch mit
    Tag-Namen). `ruleset.yml` prüft das Tag-Ruleset (`ruleset-pruefen.sh --tags`),
    `ruleset-pruefen.sh --voll` von Hand dazu das Branch-Ruleset (`--tag-zweige`), Environments
    und Secret-Namen.
  - Wächter: `ci-stufen.test.sh`, Abschnitt „Signier- und Release-Geheimnisse nur in
    Environments“, mit Gegenproben; `release/tag-herkunft.test.sh`; `ruleset-pruefen.test.sh`.
- **Stau-Wächter** (LLH-1660, `scripts/stau-waechter.sh`, `.github/workflows/stau-waechter.yml`:
  Push auf einen Ziel-Branch als Aufruf aus `nach-dem-merge.yml`, nach jedem nicht abgebrochenen
  CI-Lauf auf `alpha`, stündlich, von Hand): bewertet jeden offenen PR, der kein Entwurf
  ist. Was er tut und warum, steht im Skriptkopf; die Grenzen belegt `stau-waechter.test.sh`.
  - **Konflikt:** ein Hinweis am PR mit den betroffenen Dateien. Gelöst wird er von der Sitzung,
    die den PR betreut (der Kommentar weckt sie), oder vom Menschen: Ziel-Branch in den PR-Branch
    mergen, kein Rebase, kein Force-Push. Der Wächter löst nie selbst.
  - **Kein CI-Lauf** (`Schnellprüfungen` fehlt 20 Minuten nach dem ersten Check des
    Kopf-Commits, ohne jeden Check nach der letzten Änderung am PR): die Release-App mergt den Ziel-Branch in den PR-Branch. Grenzen wie beim
    Migrations-Autofix: nur PRs aus diesem Repository, nie `alpha`/`beta`/`main`, nur
    Fast-Forward auf genau den bewerteten Kopf (Push mit Lease), kein zweiter Versuch auf einem Wächter-Merge (Trailer
    `Stau-Waechter`; gilt nur hier, „alpha rot“ hat seine eigene Bremse). **Nach einem Wächter-Merge vor dem nächsten Push den Branch holen.**
  - **Grün, Auto-Merge an, nicht gemergt** (20 Minuten): ein Hinweis; gemergt wird von Hand. Je
    Name zählt wie bei den Required Checks der jüngste Check-Run. Weicht das Ruleset von `alpha`
    von der Pflichtliste ab (`ruleset-pruefen.sh`), nennt der Hinweis das als wahrscheinliche
    Ursache (LLH-1895). Hinweise einer Art, die es
    nicht mehr gibt (`ohne-e2e`, bis LLH-1889), gehen ohne Befund auf „behoben“.
  - **alpha rot** (LLH-1849; zusätzlich ausgelöst, wenn ein CI-Lauf auf `alpha` fertig ist):
    schlägt im jüngsten abgeschlossenen Push-Lauf von `ci.yml` auf `alpha` ein Job außer dem
    Release fehl (dessen Jobs heißen „Release / …“, die der Suiten „Suiten / …“), ist **höchstens ein** offener PR zuständig:
    der mit Label `alpha-rot` (bei mehreren die kleinste Nummer, die übrigen `doppelt`; ein
    Entwurf mit Label zählt), sonst ein PR ohne Entwurf, Fork und Dependabot. Der Auftrag haftet
    eine volle Stunde ab seinem Hinweis an diesem PR und geht erst dann an den nächsten (größere
    Nummer, dann von vorn); eine neue oder gemergte PR, neue rote Jobs oder ein nicht lesbarer
    Halter verschieben ihn nicht. Alle übrigen bekommen
    den Hinweis, nicht selbst zu reparieren (den Fix-PR nennen sie erst, wenn es einen gibt: ein
    Wechsel des Auftrags soll keine wartende Sitzung wecken). Das Label legt der Wächter an, wenn
    es fehlt. Ein neu gestarteter roter Lauf, der noch läuft, oder nicht lesbare Jobs machen den
    Zustand unbestimmt: dann schreibt der Wächter nichts. Ist `alpha` wieder grün, mergt die
    Release-App `alpha` in jeden PR mit Hinweis, dessen jüngster CI-Lauf rot ist (Hinweis
    „angestoßen“; nicht bei Konflikt, Entwurf, Fork oder wenn der grüne Stand schon im Branch ist,
    das ist die Schleifenbremse), sonst wird er „behoben“. Sind die Checks nicht lesbar, läuft die
    CI noch oder scheitert der Push, bleibt er offen. Was die Sitzung tut:
    `dev-zunder-ausfuehren`, „alpha rot“.
  - **Ein Hinweis je PR und Marke** (`<!-- stau-waechter:<art>:<kennung> -->` zum PR,
    `<!-- stau-waechter-alpha:<art>:<kennung> -->` zu „alpha rot“, die beiden verdrängen sich
    nicht): gleicher Befund schreibt nichts, neuer löscht und legt neu an, behobener ändert auf
    „behoben“. Wer eine Art hinzufügt, ergänzt Skriptkopf, Selbsttest und die Spec `merge-stau`.
  - Kein Schritt führt PR-Code aus. `--nur-zeigen` nennt Befund und Aktion, ohne zu schreiben,
    auch lokal: `GITHUB_REPOSITORY=<owner>/<repo> scripts/stau-waechter.sh --nur-zeigen alle`
    (oder `alpha` für nur diesen Befund).
  - Herleitung: `openspec/changes/archive/2026-11-12-p31gqvln-merge-stau/design.md`, für
    „alpha rot“ `openspec/changes/archive/2026-11-12-g10eo9co-alpha-rot-schutz/design.md`.
- **Kein Pflicht-Check „Baut mit Ziel-Branch“** (LLH-1899, ADR-0049, ersetzt LLH-1849): Nach einem
  Merge auf einen Kanal-Branch kompiliert kein Workflow die offenen PRs neu (die Migrations- und
  ADR-Nummern bewertet `migrationen-kanal.yml` weiter neu). Kompilieren zwei einzeln
  grüne PRs zusammen nicht, wird `alpha` rot, und „alpha rot“ (Stau-Wächter, oben) bestimmt einen
  Zuständigen. Lokal prüft `check-all.sh --nur baut` nach einem Merge von `alpha` schnell, ob ein
  Stand übersetzt. Herleitung:
  `openspec/changes/archive/2026-11-15-ihwpo4ik-baut-mit-ziel-branch-entfernen/design.md`.
- **Ein roter Schritt hält die folgenden nicht auf** (LFH-386, `scripts/lib/schritte.sh`): alle
  laufen, am Ende Gesamtstatus je Schritt und EIN Exit-Code; `--abbrechen` ist das Opt-in für
  den schnellen Abbruch. Schritte laufen als eigenes Kommando in einer Subshell mit `set -e`,
  **nie** in einer Bedingung (`if`/`||` schaltet errexit im ganzen Körper ab). Übersprungen
  meldet ein Schritt mit `return "$UEBERSPRUNGEN_RC"`, nicht mit 0.
- Prettier prüft `frontend/` und `website/` (diese mit dem Prettier des Frontends, LLH-1529);
  nicht idempotent (nach `--write` noch rot → nochmal). Ausnahmen nur mit Begründung in der
  `.prettierignore` des Bereichs. Kein `.git-blame-ignore-revs`.
- **Werkzeugversionen: je eine Quelle, exakt** (LFH-773, LLH-2212; Wächter
  `scripts/check-toolversionen.sh`, Schritt 12, Bündel `schnell`, Selbsttest daneben):
  - **Node und pnpm stehen nur in `[tools]` von `mise.toml`**: Skripte rufen
    `mise exec -- …`, Workflows `jdx/mise-action` ohne `install_args`. `packageManager`,
    `engines.node` (Wurzel, `frontend/`, `website/`) und `website/.node-version` (Cloudflare Pages)
    spiegeln die Zahl; der Wächter prüft das und bricht an jedem harten
    `node@…`/`pnpm@…` in `scripts/`, `.github/`, README, Skills. Vitest bricht unter einer anderen
    Node-Hauptversion als `engines.node` vor dem ersten Test ab (`frontend/src/test/suitenNode.ts`,
    LLH-2134).
  - **mise selbst:** jeder Aufruf von `jdx/mise-action` trägt `version:` im `with:`, alle
    dieselbe Zahl; gehoben wird überall in einem Commit. Ohne `version:` lädt die Action das
    neueste mise, auch in `rueckmeldung.yml`, das jeder per Issue startet. Der Devcontainer
    holt mise über `scripts/mise-installieren.sh` (Version und SHA-256 je Linux-Architektur nur
    dort), dieselbe Zahl wie die Workflows.
  - **Prüfsummen in `mise.lock`** (LLH-2355): je Werkzeug und Plattform aus `lockfile_platforms`
    (`[settings]` in `mise.toml`) URL und `sha256`. Jeder Workflow mit `jdx/mise-action` setzt
    `MISE_LOCKED: 1` im obersten `env:` (wiederverwendete Workflows erben das env nicht), der
    Devcontainer installiert mit `MISE_LOCKED=1 mise install`. mise ab 2026.11.10. Wer Node oder
    pnpm hebt, führt `mise lock` aus und committet beide Dateien; in der Cloud-Sitzung geht das
    nicht (GitHub-Release-Dateien gesperrt), dann auf einem Rechner mit Netz.
  - **Rust steht nur in `rust-toolchain.toml`**, als exakte Version `MAJOR.MINOR.PATCH` (kein
    Kanal), Profil `minimal` mit `rustfmt` und `clippy`. Workflows rufen
    `rustup toolchain install --no-self-update` ohne Toolchain; Ziele und `llvm-tools-preview`
    holt nur der Job, der sie braucht (`rustup target add …`, `rustup component add …`). Kein
    Kanal und keine Zahl als Argument von rustup, kein `cargo +…`, keine Toolchain-Action. Lokal
    und im Devcontainer installiert rustup die Version beim ersten `cargo` selbst; `mise.toml`
    verwaltet Rust nicht. **Heben:** Dependabot schlägt die neue Version vor (Ökosystem
    `rust-toolchain` in `.github/dependabot.yml`, LLH-2356, `cooldown` 14 Tage wie bei cargo,
    Patch-Releases ebenso; der Wächter verlangt den Eintrag und die gleiche Frist). Übernommen wird
    sie im montäglichen Sammel-PR; dazu lokal `./scripts/check-all.sh --nur baut` und Schritt 1
    (rustfmt). Neue Warnungen oder Formatänderungen gehören in denselben PR.
  - **nasm** auf dem macOS-Runner (`artefakte.yml`, Job `bauen`) nur über
    `scripts/nasm-installieren.sh`: Version und SHA-256 stehen nur dort, gebaut wird aus dem
    Quelltext von nasm.us (das fertige macOS-Archiv hat kein arm64), kein `brew install`
    (Selbsttest in Schritt 8, Form in `ci-stufen.test.sh`). Linux nimmt nasm aus apt.
  - **Devcontainer:** Abbild per Digest (`…@sha256:…`), `cargo-binstall` und `bacon` mit fester
    Version in `.devcontainer/post-create.sh`. Jedes `cargo install`/`cargo binstall` in
    `.github/` und `.devcontainer/` nennt eine Version (`--version …` oder `name@…`). Werkzeuge
    dort heben wie Rust: von Hand, frühestens 14 Tage nach dem Erscheinen.
- Env-Hygiene über `scripts/lib/dev-env.sh`, keine handgepflegte `env -u`-Liste; Isolation wo
  möglich im Test (`config::tests::parse_hermetisch`).
- **Jeder Checkout baut in sein eigenes `target/`** (LFH-520, `.cargo/config.toml`, schlägt
  das globale `build.target-dir`; `CARGO_TARGET_DIR` schlägt beide). In einem geteilten Ziel
  teilen sich Worktrees Fingerprints und Binaries (Hash aus dem Pfad relativ zur
  Workspace-Wurzel, Frische per mtime), und Tests liefen still gegen einen fremden Stand.
  Schritt 3, 4, 7 und 15 prüfen das vorab (`scripts/lib/bauziel.sh`, rot bei fremdem Ziel ohne
  Umgebungsvariable), Selbsttest `scripts/bauziel.test.sh`; Gate und Playwright nennen das
  gestartete `Backend-Binary:`. Kosten: ~3 min kalt, bis 19 GB je voll gebautem Worktree
  (Mac, vor LFH-845), frei mit dem Worktree. Seit LFH-845 trägt nur der eigene Code
  Zeilentabellen, Abhängigkeiten keine Debuginfo (`Cargo.toml`, `[profile.dev]`); unter Linux
  belegt ein voller Testbau 21,6 GB statt hochgerechnet über 60
  (`openspec/changes/archive/2026-10-03-lfh-845-debuginfo-testbinaries/design.md`). Ein älterer
  Worktree ohne die Datei erbt unter einem Main-Checkout mit ihr dessen Ziel, bis er auf
  `alpha` vorgezogen ist
  (`openspec/changes/archive/2026-09-30-lfh-520-cargo-artefakte-isolieren/design.md`).
- **Playwright fährt drei Projekte** (LFH-729): `chromium` alles, `firefox` und `webkit` nur die
  Druck-Specs (`frontend/playwright.config.ts`). Die 20 Anteile `e2e k/20` fahren alle
  drei und installieren alle drei Browser. `PW_PROJEKTE=chromium` wählt lokal eine Teilmenge. Schritt 7 bricht vorab
  ab, wenn ein Browser fehlt, und überspringt nie still
  (`openspec/changes/archive/2026-10-01-lfh-729-druck-firefox-webkit-pdf-nachweis/design.md`, D1/D2).
- **Die e2e-Anteile teilen je Test nach gemessener Laufzeit, nicht nach Testzahl** (LFH-1117,
  je Test seit LLH-2484): mit `PW_SHARD=k/n` lässt Schritt 7 alle Tests nennen (`--list`),
  `scripts/e2e-anteile.mjs liste` wählt mit `frontend/e2e/laufzeiten.json` die des Anteils, die
  Suite läuft mit `--test-list`; nie zusätzlich `--shard` (die Config bricht ab). Die Tests einer
  Datei laufen im Anteil weiter nacheinander, aber ein Test darf sich nicht darauf verlassen, dass
  ein früherer derselben Datei vorher lief (Saat je Worker per `??=`, wie `gate1-ueberlauf`). Ein
  Testtitel ohne `›` und `>`: Playwrights Testliste trennt daran, und ein solcher Test zöge seinen
  ganzen Describe-Block (oder die Datei) in eine Einheit. Ein neuer Test zählt bis zur nächsten
  Messung mit dem Median. Die Zahl der Anteile steht in `E2E_ANTEILE` (`e2e.yml`), in der Matrix,
  im Namen und in `PW_SHARD` (`ci-stufen.test.sh` hält sie gleich). Auffrischen: das Artefakt
  `e2e-laufzeiten` eines vollen Laufs einchecken; die Zusammenfassung des Jobs „e2e-Bericht“
  (`e2e.yml`) zeigt, wie weit der langsamste Anteil über dem Mittel liegt.
- **Die Rust-Suite läuft in der CI auf acht Runnern** (LLH-2484, ADR-0160): je drei Anteile
  Unit-Tests der Bibliotheken (`RUST_TEIL=bibliothek`) und Integrationstests (`integration`) mit
  `RUST_ANTEIL=k/n` über `--nur rust-tests`, dazu `RUST_TEIL=rest` über `--nur rust-rest`
  (Binaries, Beispiele, Doku-Tests, Hülle, Schritt 19) und `seeds` über `--nur dev-seeds`
  (Schritt 15). Zusammen sind das die Schritte des Bündels `rust`; Schritt 19 bleibt in `rest`,
  weil nur `rest` den Cache schreibt und der die Abhängigkeiten der Binary-Jobs enthalten muss. Ein Anteil fährt jeden n-ten Test der nach
  Namen sortierten Liste aller seiner Testprogramme, über `cargo test … -- --exact <Namen>`.
  Lokal und ohne `RUST_TEIL` bleibt Schritt 4 ein Aufruf. Ein neuer Test braucht dafür nichts;
  ein Test, der nur zusammen mit einem anderen im selben Prozess grün ist, fällt hier auf.
- **Kein Workflow legt eine eigene Auslagerung an** (LLH-2754, Wächter: `ci-stufen.test.sh`,
  Abschnitt „Auslagerung“): GitHubs Runner laufen teils auf AWS, und dort friert der Kernel ein,
  sobald er in eine mit `fallocate` angelegte Auslagerungsdatei schreibt. Der Job endet nach rund
  45 Minuten mit „lost communication“, ohne Log, obwohl der Wächter zuletzt viel freies RAM
  meldete (actions/runner-images#15576). Es gilt die Auslagerung des Images. Reicht sie nicht,
  den Bau teilen oder die Datei mit `dd … oflag=direct` voll schreiben (AWS: 54 s für 12 GB) und
  den Wächter mit Begründung öffnen. Die Wolke steht im Status „Rust-Suite Wächter …“.
- **Keine Namen, die sich nur in der Groß-/Kleinschreibung unterscheiden** (LFH-1053, Schritt 14,
  `scripts/check-schreibweisen.sh`): je Verzeichnis weder ganze Namen noch Modulnamen (ohne
  TS/JS-Endung, Verzeichnisse zählen mit). Die CI läuft nur unter Linux; den Konflikt sah erst
  der macOS-Build nach dem Release (LFH-1050)
  (`openspec/changes/archive/2026-10-05-lfh-1053-schreibweisen-waechter/design.md`).
- **API-Routen englisch** (LLH-1979, Schritt 14, `scripts/check-api-routen.sh`, Regel in der
  Wurzel-`AGENTS.md`, „Bezeichner-Sprache“, und ADR-0097): jedes Segment einer registrierten Route
  steht im Glossar `scripts/api-routen-woerter.tsv`; deutsche Pfade nur aus
  `scripts/api-routen-bestand.txt`, der gegenüber der Merge-Base mit `origin/alpha` nicht wächst
  (nicht mehr Zeilen; eine neue Zeile übersetzt eine weggefallene, LLH-2060; im
  Bündel `schnell` fehlt der Ref; durchgesetzt in `migrationen.yml`, Schritt „Bestand der
  deutschen API-Routen“, mit dem Skript des Ziel-Branches, ohne eigenen Status). Nach einem
  Umbenennungspaket: `scripts/check-api-routen.sh --bestand > scripts/api-routen-bestand.txt`.
- **Der Dev-Seed läuft mit seinem Feature** (LFH-912, Schritt 15, Bündel `rust`): Schritt 4
  baut ohne Features und sieht `src/dev/`, `/api/dev/users`, `tests/dev_present.rs` und den
  Seed-Aufruf in `src/main.rs` nicht. Schritt 15 baut sie mit `dev-seeds` und fährt nur
  `dev_present` und die Tests des Binarys. Das Feature lebt nur im Hub (LLH-2701): Fach A liest
  den Dev-Provider über einen Schalter, den `app::build_router_mit` setzt, also baut Schritt 15
  nur den Hub neu, nicht die Fach-Crates. Die Unit-Tests der Bibliothek baut er nicht (bis
  LLH-2692 ein rustc-Prozess bis 14,9 GB, heute ein zweiter Hub-Test-Bau ohne einen Test mehr):
  ein Test hinter dem Feature gehört nach `tests/dev_present.rs` (die Seed-Tests im Modul
  `seed`), `#[cfg(test)]` unter `src/dev/` ist rot. Er
  wählt dieselben Pakete wie Schritt 4, nie `-p lifeline-hub`, sonst baut Cargo die
  Abhängigkeiten mit anderen Features ein zweites Mal. Beim Verlassen legt er das Binary ohne
  Feature nach `target/debug/lifeline-hub` zurück: das Dev-Binary seedet beim Start und bräche
  jeden Admin-Login der e2e-Suite
  (`openspec/changes/archive/2026-10-05-lfh-912-gate-dev-seed/design.md`).
- **Netz-Schritte in Workflows haben eine Frist je Versuch und Wiederholung** (LFH-1101):
  Systempakete nur über `scripts/apt-pakete.sh`, nie `apt-get` direkt; andere Netz-Schritte,
  die selbst apt rufen (`playwright install-deps`), über `scripts/wiederholen.sh`, und zwar
  `sudo … wiederholen.sh`, nicht umgekehrt: sonst trifft `timeout` nur `sudo`, das apt-get als
  root lebt weiter und hält den apt-Lock (LLH-1420, LLH-1507). Ein
  hängender Ubuntu-Spiegel hielt sonst jeden Job bis zu seinem Timeout fest, auf allen PRs
  zugleich; apts eigene Zeitgrenzen fangen einen tröpfelnden Spiegel nicht. Selbsttest
  `scripts/wiederholen.test.sh` (Schritt 11).
- **Nur GitHub-Runner** ([ADR-0078](../docs/architektur/entscheidungen/ADR-0078-alle-ci-jobs-laufen-auf-github.md)):
  jeder Job läuft auf `ubuntu-latest`. Der eigene Server (LLH-1666, LLH-2014) ist zurückgebaut;
  ein neuer selbst betriebener Runner braucht eine neue ADR. Wächter: `scripts/ci-stufen.test.sh`.
- Optionaler pre-push-Hook: `git config core.hooksPath .githooks`.
- **Release je Arbeitsschub** (`scripts/release-ruhefenster.sh`, Aufruf in `release.yml`); ein übersprungener Release-Job
  ist Normalfall; `chore(release):` zählt nicht als neuer Commit. Notizen über
  `scripts/release/ki-notizen.mjs` (Rückfall auf konventionelle Notizen, Vorlage `KI_PROMPT` in
  `release.config.mjs`): **ein Aufruf der Messages-API** über `@anthropic-ai/sdk` (exakt gepinnt
  im Wurzel-`package.json`), festes Modell, **ohne `tools` und ohne System-Prompt**, kein Agent
  und kein Agent SDK (LLH-2212) — das Modell sieht nur den Prompt, nie den Checkout mit dem
  App-Token. Claude meldet sich per Workload Identity Federation an (GitHub-OIDC, Schritt
  „Claude-Anmeldung“ in `release.yml`, IDs als Repo-Variablen; das SDK liest sie aus der
  Umgebung), **kein `ANTHROPIC_API_KEY`**.
- **Release erst nach grünem Bau aller Plattformen** (LFH-1054): semantic-release legt einen
  Entwurf an (`draftRelease`), `release.yml` startet `artefakte.yml` per Dispatch, dessen Job
  `freigeben` veröffentlicht, den gleitenden Tag (`latest`, `alpha`, `beta`,
  `scripts/release/abbild-kanal.mjs`) an die Abbilder hängt, die PRs kommentiert
  (`scripts/release/pr-kommentare.mjs`, Selbsttest in Schritt 8) und das Deployment anstößt.
  **Beta** bekommt nur veröffentlichte Alpha-Tags über `scripts/release/kanal-nachziehen.sh`
  (Workflow „Beta nachziehen“, ADR-0019); Alpha zählt daneben weiter. Der Release-Text einer
  Beta trägt oben den Vorspann aus `scripts/release/beta-vorspann.mjs` (Verweis auf die
  Beta-Einweisung, deren Tabelle „Bekannte Grenzen“; `releaseBodyTemplate`), an einem schon
  veröffentlichten Beta-Release per Handstart „Release · Text einer Beta“ (`release-text.yml`).
  Nichts darf mehr an `release: published` hängen: das Veröffentlichen mit `GITHUB_TOKEN`
  startet keinen Workflow. Ein neuer Artefakt-Job, der zum Release gehört, gehört in die
  `needs` und die Bedingung von `freigeben`. Betrieb bei rotem Bau: `docs/betrieb/desktop-app.md`,
  „Release-Ablauf“.
- **Ein veröffentlichtes Release ändert sich nicht** (LLH-2214, ADR-0133): Assets eines
  Versions-Release legt nur `scripts/release/assets-ablegen.sh` ab (Selbsttest in Schritt 8), aus
  einem Sparse-Checkout `werkzeug/` am Stand des Workflows. Am Entwurf ersetzt es, am
  veröffentlichten Release lädt es nur Fehlendes hoch (Vergleich über `digest` der Release-API);
  eine vorhandene Datei mit anderem Inhalt ist mit `--streng` rot, sonst eine Warnung; fehlende
  und abweichende zugleich sind immer rot. Ausnahme ohne `--streng`: `latest.json` wird ersetzt,
  wenn das neue jede Plattform des alten mit gleicher Signatur und URL enthält. `veroeffentlichen`
  fährt vor der Attestation `--streng --nur-pruefen`. Asset-Namen nur aus `A-Z a-z 0-9 . _ + -`
  (sonst Exit 2). `--clobber` direkt an `gh release upload` steht nur an Kanal-Releases und dort
  mit der Marke `# kanal-asset: ersetzt gewollt` am Ende derselben Zeile; der Wächter in
  `ci-stufen.test.sh` lässt sonst keins zu. Die Docker-Jobs pushen keine Version neu, deren
  Release veröffentlicht ist; ihr Wächter ruft `wiederholen.sh` aus `werkzeug/`, nie aus dem
  Checkout des Tags. Der Job `abbilder` hängt `abbilder.json` (Abbilder per Digest) ans Release
  und gibt es an `deployment.yml` weiter, das es als Objekt `payload.abbilder` meldet.
- **Drittanbieter-Quellen** (LFH-1000): `artefakte.yml` hängt an jedes Release den Hinweis und
  das Paket mit dem Quelltext der LGPL-Bibliotheken (`scripts/release/drittanbieter-quellen.sh`,
  Stände gepinnt mit Commit in `drittanbieter-quellen.txt`, Selbsttest in Schritt 8). Ein neuer
  Stand einer Bibliothek im Binary heißt: Liste nachziehen (Herleitung
  `frontend/src/heic/LIESMICH.md`).
- **Rückmeldungen** (LLH-1549, LLH-2285, LLH-2517): App und Kapitel `rueckmeldung` nennen nur die
  E-Mail an rueckmeldung@lifeline-hub.de (`frontend/src/rueckmeldung/adresse.ts`). Beide Wege
  werfen über den Zunder-Eingang (`POST /intake/v1/tasks`, gemeinsamer Aufruf mit Frist und
  Wiederholung in `scripts/rueckmeldung/zunder.mjs`) in das Projekt „Lifeline Hub Eingang“ ein,
  idempotent über `external_id`, ohne `type`, fremder Text nur als JSON, nie Token in Ausgaben.
  - **E-Mail** (Hauptweg): Die Routing-Regel rueckmeldung@ in Cloudflare Email Routing geht an den
    Worker `rueckmeldung-mail` (`scripts/rueckmeldung/mail/`), alle übrigen Adressen an den
    Catch-all. Der Worker leitet **jede** Mail ans Postfach weiter, Ergebnis im Kopf
    `X-Lifeline-Einwurf` (`eingeworfen LLHE-n`, `fehlgeschlagen`, `uebersprungen` für
    Autoantworten und Bounces); nur eine gescheiterte Weiterleitung wirft. Ein Mail-Faden ist eine
    Aufgabe: `external_id` aus der ersten Message-ID in `References`, Antworten bleiben im
    Postfach. Titel aus dem Betreff, beim Standardbetreff „Rückmeldung“ aus der ersten Textzeile;
    die Angaben der App (`Version:`, `Oberfläche:`, `Bereich der App:`) gehen in den
    Kontextblock. Wer diese Zeilen in `adresse.ts` umbenennt, zieht `ANGABEN` in
    `mail/einwurf-mail.mjs` nach. Selbsttests in Schritt 8 (ohne postal-mime).
  - **Ausrollen von Hand**, nie aus der CI: `mise exec -- pnpm -C scripts/rueckmeldung/mail install
    && mise exec -- pnpm -C scripts/rueckmeldung/mail run ausrollen` (`wrangler deploy`, vorher
    `wrangler login`). Aus einer Cloud-Sitzung: `run buendeln` (→ `dist/worker.js`) und über den
    Cloudflare-Connector als Modul-Worker hochladen; die Secrets bleiben dabei stehen. Nach einem
    Dependabot-Bump des Pakets neu ausrollen. Secrets nur am Worker, nie im Repo (es ist
    öffentlich): `ZUNDER_EINGANG_TOKEN` (Eingang „mail“) und `WEITERLEITEN_AN` (bestätigte
    Zieladresse in Email Routing).
  - **GitHub-Formular** `.github/ISSUE_TEMPLATE/rueckmeldung.yml` bleibt für GitHub-Nutzer,
    unverlinkt (freie Issues sind abgeschaltet). Der Workflow `rueckmeldung.yml` (`issues: opened`)
    wirft jedes Formular-Issue ein (`scripts/rueckmeldung/einwurf.mjs`, Selbsttest in Schritt 8)
    und setzt `aufgenommen` bzw. `nicht-aufgenommen`. Wer ein Feld des Formulars umbenennt, zieht
    `FELDER` im Skript nach; der Selbsttest vergleicht die Labels. Secret `ZUNDER_EINGANG_TOKEN`
    (Eingang „github“), Variable `ZUNDER_URL`.
- **Eigene Lizenz** (LLH-1446): `LICENSE` ist die einzige Quelle. Das Binary bettet sie ein
  (`crates/lifeline-fuehrung/src/lizenz.rs`, Unterbefehl `lizenz`), das Abbild legt sie unter `/LICENSE` ab, `artefakte.yml`
  hängt sie als `lifeline-hub-<version>-LIZENZ.txt` ans Release und vergleicht im Starttest die
  Ausgabe des Abbilds mit der Datei. Kein Lizenztext an anderer Stelle, README und Doku verweisen.
- **Advisories** (`scripts/check-deps.sh`): Rust `.cargo/audit.toml` (Ignorierliste mit
  Begründung); npm je Paket mit eigenem Lockfile (`website/`, `frontend/`, Wurzelpaket, dieselbe
  Liste `PAKETE` wie die Karenzzeit, LLH-2213) nur `overrides` in der `pnpm-workspace.yaml` dieses
  Pakets, jeder `high`-Fund bricht (`--audit-level=high`); die Meldung nennt das Lockfile.
  **Kein leerer `auditConfig.ignoreGhsas`-Block** (ein Eintrag ohne Verstoß gilt selbst als
  Verstoß). Overrides pflegen Bereich **und** Zielversion. Der Audit prüft das **Lockfile** in
  einem Wegwerf-Verzeichnis (`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`; nie
  `node_modules`; Node/pnpm aus `mise.toml`), Selbsttest `scripts/check-deps.test.sh`.
- **Karenzzeit** (LLH-1884, `scripts/check-karenzzeit.sh`, Schritt 6, Bündel `schnell`): kein
  Lockfile (`website/`, `frontend/`, Wurzelpaket) führt ein Paket, das jünger als 24 Stunden ist.
  `minimumReleaseAge: 1440` steht in jeder `pnpm-workspace.yaml` und wird nicht gesenkt; neue
  Einträge in `minimumReleaseAgeExclude` nur für eigene Bibliotheken (LFH-505). Das Urteil fällt
  pnpm selbst an einer Kopie wie beim Audit (`install --frozen-lockfile --lockfile-only`), mit
  derselben Regel, an der Cloudflare die Website baut. **Rot heißt warten:** die Meldung nennt,
  ab wann das Paket alt genug ist, danach den Lauf neu starten. Gilt auch für Sicherheits-Updates
  von Dependabot, die dessen `cooldown` umgehen. Selbsttest `scripts/check-karenzzeit.test.sh`.
  Scheitert in der CI schon der Frontend-Install daran, fährt der Job `schnell` (`pr.yml` und
  `ci.yml`) das Skript direkt danach (`if: failure()`), damit die Erklärung dasteht.
- **Karenzzeit für Crates und Actions** (LLH-2213, `.github/dependabot.yml`, `cooldown`): eine
  Crate-Version kommt erst **14 Tage** nach ihrer Veröffentlichung ins `Cargo.lock`, eine Action
  (neuer SHA) und eine Gradle-Abhängigkeit erst nach **7 Tagen**; das gilt auch für Hebungen von
  Hand. Kein Wächter rechnet das nach (anders als bei npm): wer hebt, prüft das Datum auf
  crates.io bzw. am Release. Sicherheits-Updates umgehen den `cooldown` und dürfen früher.
  - **Ausnahmen** stehen als Kommentar direkt am Eintrag im `Cargo.toml` (bzw. am `uses:` im
    Workflow): Begründung, Datum der Hebung und Alter der Version, Version fest gepinnt (`=x.y.z`),
    damit kein `cargo update` sie still weiterhebt. Beispiel: `mdns-sd` im Wurzel-`Cargo.toml`.
  - **Pfad-Crates ohne Quelle** (`vendor/`, eingebunden über `[patch.crates-io]`) sieht
    `cargo audit` nicht: ohne Registry-Quelle gleicht er sie gegen keine Advisory ab. Bei jedem
    Advisory-Lauf, der etwas meldet, und bei jeder Hebung der Upstream-Crate deshalb die
    `PATCH.md` der Kopie lesen und Advisories zu Upstream-Crate und -Version (dort genannt) von
    Hand prüfen (`vendor/matrix-sdk-sqlite/PATCH.md`, „Advisories“).
