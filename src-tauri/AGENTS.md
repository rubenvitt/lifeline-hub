# Desktop-Hülle (LFH-721) — Regeln

Gilt für `src-tauri/`, zusätzlich zur `AGENTS.md` der Wurzel.

`src-tauri/` (Crate `lifeline-desktop`, Tauri 2), Anforderungen `openspec/specs/desktop-huelle/`
und `…/desktop-auslieferung/`, Betrieb `docs/betrieb/desktop-app.md`.
- **Keine Anwendungslogik in der Hülle** (Variante A, LFH-720, ADR-0083): der Webview lädt die
  https-Adresse des Servers. Abhilfen für Webview-Grenzen gehören in die Hülle (Init-Skript,
  Command), nicht ins Frontend.
- **Rechte:** Adresse setzen nur die lokale Maske (`capabilities/lokal.json`, nur Fenster
  `main`); die lokale Anzeige „nicht erreichbar“ (`capabilities/nicht-erreichbar.json`, jedes
  Fenster) darf nur prüfen, neu laden und zur Maske führen; die Seite „nicht verträglich“
  (`capabilities/nicht-vertraeglich.json`, jedes Fenster) dazu nur nach Updates suchen; die
  Startseite „Verbinde…“ braucht keinen Command; die Serverseite
  bekommt zur Laufzeit genau für ihre Origin nur `SERVER_RECHTE` (`drucken`,
  `anmeldung_im_browser`, `benachrichtigung_zeigen`, `set_app_badge`; `server_freigeben`). Jeder neue Command steht
  im `AppManifest` von `build.rs`, sonst wäre er für jede Seite offen. Commands eines Plugins
  (`notification:…`) gibt keine Capability frei.
- **Hüllen-Vertrag** (LLH-1982, ADR-0083, Spec `huellen-vertrag`): Jedes Laden des Servers, das
  die Hülle selbst anstößt (Start, Maske, Abbrechen, Deeplink, „Erneut versuchen“), geht über
  `pruefe_und_lade` bzw. `pruefen` + `anwenden`: erst `GET /api/shell` (`vertrag.rs`, der einzige
  eigene Abruf, ohne Cookies, Weiterleitungen nur auf derselben Origin, `reqwest` nur dort), dann
  laden (mit Wache) oder die Seite „nicht verträglich“. Die Bewertung spiegelt
  `ios/LifelineKern/.../Vertrag.swift`; `BEKANNTE_VERTRAEGE` wächst erst, wenn die Hülle einen Bruch
  mitgeht. Ohne Verbindung gilt der zuletzt bestätigte Vertrag (`verbindung.json`, `vertraege`).
  Maske und Deeplink speichern einen unverträglichen Server nicht. Nebenfenster und „Neues
  Fenster“ folgen dem Urteil je Origin (`Zustand.urteile`) und prüfen selbst nur einen in dieser
  Sitzung noch nicht bestätigten Server (`Zustand.bestaetigt`). Jede Prüfung trägt die Nummer
  ihrer Ladung je Fenster (`Zustand.ladungen`): Maske, Deeplink, eine neuere Ladung oder das
  Schließen des Fensters verwerfen ein älteres Ergebnis. Zeitlimits: Verbindung 1,5 s, je Abruf
  5 s (Offline-Start).
- **Kennung** (LLH-1982): `kennung.js` läuft in jeder Hülle als erstes Init-Skript und setzt
  `platform` (`std::env::consts::OS`) und `version` (Workspace), eingesetzt von `kennung_skript`.
- **Native Meldung** (Benachrichtigungskonzept D7): `benachrichtigung_zeigen` reicht Titel und
  Text an `tauri-plugin-notification` durch; ob und wann, entscheidet das Frontend
  (`frontend/src/alarm/desktopAlarm.ts`, Kennung über `benachrichtigung.js` in jeder Hülle, nach
  `kennung.js` und vor `faehigkeiten.js`; alle ergänzen `__LIFELINE_HUELLE__`). Das Plugin ersetzt in jeder Seite
  `window.Notification` durch einen Weg ohne Freigabe; die Seite darf ihn nicht nehmen. Ein Klick
  (`on_action`, `tap`) holt das Fenster der Meldung nach vorn (`klick_fenster`, `nach_vorn`), den
  Sprung trägt der Toast. Schließen kann die Hülle eine Meldung auf macOS und Windows nicht.
- **App-Badge** (LLH-1423): `set_app_badge { count }` setzt die Zahl, die das Frontend nennt
  (`frontend/src/alarm/appBadge.ts`, über `benachrichtigung.js`). Die Hülle merkt sich je Fenster
  eine Zahl (`update_badge`), das Symbol trägt die größte (`badge_count`); ein neues Laden im
  Fenster und sein Schließen nehmen dessen Zahl weg. Tauri setzt sie über `set_badge_count`
  (macOS Dock, app-weit); unter Windows tut der Aufruf nichts, ein Overlay-Symbol gibt es nicht.
- **Im Browser anmelden** (LFH-818, `openspec/changes/archive/2026-09-30-lfh-818-anmeldung-im-systembrowser/design.md`):
  `ASWebAuthenticationSession` (`aswas.rs`), PKCE-`verifier` bleibt in der Hülle, Rücksprung nur
  aus der Sitzung (`anmeldung::folge`); eingelöst per `eval` im startenden Fenster mit doppelter
  Origin-Prüfung, Server `POST /api/auth/app-code[/redeem]` (einheitlich 401, Audit
  `systembrowser`; die eingelöste Sitzung erbt die Höchstdauer der ausstellenden, LLH-2176,
  LLH-2322). Ein
  `lifeline://anmeldung` von außen bleibt wirkungslos.
  **Ausnahme Linux** (Hülle nur selbst gebaut, WebKitGTK ohne WebAuthn): Es gibt keine
  `ASWebAuthenticationSession`, die Seite öffnet im Standardbrowser, und der Rücksprung kommt als
  globaler Deeplink. Er zählt nur, solange ein Vorgang aus dieser App offen ist
  (`anmeldung::accepts_ruecksprung`, `redeem_ruecksprung`); gegen untergeschobene Codes steht der
  `verifier`. macOS und Windows nehmen ihn weiter nicht an.
- Adresse, Deeplink (`lifeline://verbinden?server=`, Vertrag für LFH-38) und Speicherung sind
  reine, getestete Funktionen (`adresse.rs`, `deeplink.rs`, `verbindung.rs`). `verbindung.json`
  trägt neben `server` die Liste `bekannt` (LLH-1282, neuester zuerst, höchstens
  `MAX_BEKANNT`); der verbundene Server lässt sich nicht vergessen.
- **Gemeinsame Fälle** (LLH-1978, LLH-2062): die Fälle von Adressprüfung (samt
  Meldungstexten), Deeplink (`deute`, `entscheide`), Linkregeln und Vertragsprüfung
  (`bewerte`, `weiterleitung`; `bekannt` gibt die Verträge der Fälle vor, nicht die der Hülle)
  stehen als JSON unter `src-tauri/faelle/` und sind die gemeinsame Quelle aller Hüllen: die
  Rust-Tests lesen sie per `include_str!`, der Swift-Kern der iOS-Hülle (`ios/LifelineKern`)
  und der Kotlin-Kern der Android-Hülle (`android/kern`, LLH-1989) dieselben Dateien. Ein neuer
  Fall oder eine geänderte Regel kommt in die JSON, nicht in einen einzelnen Test; die Regel
  selbst bleibt in `adresse.rs`, `deeplink.rs`, `links.rs` und `vertrag.rs`. Zertifikatsfehler
  kennen nur die mobilen Hüllen; sie stehen in deren Tests. `scripts/bereiche.sh` ordnet
  `src-tauri/faelle/*` allen drei Prüfungen zu. Ausnahme `helfer.json` (Helfer-App): nur die
  Kerne `ios/HelferKern` und `android/helferkern` lesen sie, die Desktop-Hülle hat keine Helfer-App;
  `bereiche.sh` ordnet sie nur iOS und Android zu. Ausnahme `kalender.json` (LLH-2127): die Kerne
  `ios/LifelineKern` und `android/kern` lesen sie, dazu der Backend-Test in
  `crates/lifeline-fuehrung/src/lagebesprechung/ics.rs`, nicht die Desktop-Hülle; `bereiche.sh` ordnet sie wie die übrigen
  allen drei Prüfungen zu (`rust` umfasst das Backend). Ausnahme `freigaben.json` (LLH-2207,
  Freigaben je Server): nur die Kerne `ios/LifelineKern` und `android/kern` lesen sie, die
  Desktop-Hülle gibt Rechte nicht je Server frei; `bereiche.sh` ordnet sie nur iOS und Android
  zu. Einen Wächter, der jede Datei in `faelle/` von
  allen drei Hüllen gelesen verlangt, gibt es nicht.
- **Fenster sind gleichrangig** (LLH-1281): Schließen des Hauptfensters schließt nichts mit;
  Maske und Serverwechsel bauen `main` bei Bedarf neu (`zeige_maske`, `lade_server`), alles
  andere nimmt `front_fenster`. „Neues Fenster“ (Menü, ⌘N/Strg+N als einziges Menükürzel) baut
  ein `neben-*` über `open_nebenfenster`, versetzt zum vorderen. Gleiche native Meldungen aus
  mehreren Fenstern fasst `neu_gemeldet` zusammen (`DOPPEL_FRIST`).
- **Fenster merken** (LLH-2731, `fenster_merken.rs`): Je Fenster Schirm (Name, Lage, Auflösung),
  Lage relativ zum Schirm, Größe in physischen Pixeln, maximiert, Vollbild und Seite (nur Pfad) in
  `fenster.json`; `plane` (rein, getestet) entscheidet beim Start: Arbeitsfenster `main` immer,
  Nebenfenster und Wand nur auf ihrem Schirm, sonst unter „Fehlende Fenster öffnen“
  (`Zustand.fehlend`, bleibt in der Datei). Die Wand hat die feste Kennung `neben-wand` (Rechte wie
  `neben-*`), ein Wand-Pfad aus `window.open` trifft sie (`oeffne_wand`). Gemerkt wird im Takt
  (`MERKEN_TAKT`), bei `CloseRequested` (ohne das Fenster, außer es ist das letzte) und bei
  `ExitRequested`/`Exit`; danach nichts mehr (`Zustand.beendet`). Gemerkte Fenster entstehen
  unsichtbar und werden in physischen Pixeln gesetzt (`stelle_hin`). Das Plugin window-state
  deckt Fensterliste, Seite und fehlenden Schirm nicht ab.
- **Wache über jedes Laden des Servers** (LLH-1283, `erreichbar.rs`): Wer den Server in ein
  Fenster lädt, geht über `load_in_fenster` bzw. `start_watch`, sonst bleibt das Fenster bei
  einem Ausfall auf macOS leer. Angekommen ist jede nicht-lokale Seite (auch aus dem Service
  Worker oder beim Identitätsanbieter); die Anzeige lädt erst neu, wenn `check_server` den Port
  erreicht.
- **Neue Fenster und Links** (LFH-782) entscheidet `links.rs` rein, den Server liest es bei
  jedem Aufruf frisch: eigene Origin → Nebenfenster (`neben-*`, gleicher Fensterbau
  `baue_fenster`, Druckfreigabe per Muster), `/api/` → Download, **außer `/api/auth/`** (OIDC
  läuft im Fenster), fremde `http(s)`/`mailto`/`tel` → System (`tauri_plugin_opener::open_url`,
  Plugin nicht registriert). Fremde Navigation im Fenster bleibt erlaubt (Anbieter). Den
  Download stößt ein Skript in der angezeigten Seite an; er läuft nur, wenn das Fenster eine
  Seite des Servers zeigt (`darf_herunterladen`, wie iOS und Android, LLH-2208), sonst verworfen
  und protokolliert. Ihre Fälle stehen im Abschnitt `download_aus_seite` von `faelle/links.json`,
  den nur die Rust-Tests lesen (die Kerne von iOS und Android übergehen unbekannte Schlüssel:
  `JSONDecoder`, `Json { ignoreUnknownKeys = true }`). Ein
  `blob:` mit `<a download>` (CSV-Export) geht in beiden Webviews ohne Hüllencode an
  `on_download` (LFH-914, `links.rs`); eine `blob:`-Navigation nicht verwerfen.
- **Version: eine Quelle** in `[workspace.package]` der Wurzel, Server und Hülle erben
  (`version.workspace = true`), `tauri.conf.json` trägt keine; `prepareCmd` setzt sie über
  `-p lifeline-hub`. Kein eigenes Versionsfeld in `src-tauri` (driftet beim alpha-Merge; Test
  `version_kommt_aus_dem_workspace`).
- **Programmname: Lageline** (früher „Lifeline Hub“, bis Beta 3, LLH-2804). Bundle-ID, Schema
  `lifeline://`, Programmdatei `lifeline-desktop` und Release-Dateinamen tragen den alten Namen und
  bleiben: an ihnen hängen Daten, Links und Updater. Wer `productName` ändert, muss die alte
  Installation ablösen, sonst steht die App doppelt da. Windows: `nsis/umbenennung.nsh` stellt
  Verknüpfungen um und entfernt Programm, Ordner und Registry-Einträge des alten Namens (die
  Vorlage leitet sie vom Produktnamen ab und legt im Update-Modus keine Verknüpfungen an). macOS:
  Der Updater behält den Dateinamen `Lifeline Hub.app`; den neuen Namen zeigt macOS nur, solange
  `CFBundleDisplayName` in `Info.plist` dem alten Dateinamen gleicht und
  `macos/<sprache>.lproj/InfoPlist.strings` den neuen nennt. `alter_name.rs` legt eine daneben
  liegende alte App in den Papierkorb. Das Bündel selbst nicht umbenennen: ein festes Dock-Symbol
  führte danach ins Leere (gemessen 01.01.2027).
- Pakete + `latest.json` an jedem Tag (`desktop.yml`, aus `artefakte.yml`): stabil vor der
  Freigabe, ein roter Bau hält sie auf (Job `freigeben`, LFH-1054); Alpha danach (`desktop-alpha`,
  LLH-1280), Alpha-Hüllen lesen den Kanal `desktop-alpha` und merken ihn sich (`kanal.rs`, `update.rs`,
  Job `desktop-kanal`, `scripts/release/desktop-kanal.mjs`);
  `scripts/release/desktop-manifest.mjs`, Selbsttest in Schritt 8. Der Updater-Schlüssel liegt
  außerhalb des Repos (Secrets `TAURI_SIGNING_PRIVATE_KEY[_PASSWORD]`), der Pubkey in
  `tauri.conf.json`.
- **Developer ID und Notarisierung (macOS)** trägt nur der Release-Lauf (`desktop.yml`,
  `APPLE_*`-Secrets, LFH-722, `openspec/changes/archive/2026-10-01-lfh-722-macos-signierung-notarisierung/design.md`).
  `bundle.macOS.signingIdentity` bleibt `"-"`, damit lokale Bauten ad hoc ohne Zertifikat gehen.
- **Schritt 4 testet Server und Hülle getrennt** (`--workspace --exclude lifeline-desktop`, dann
  `-p lifeline-desktop`): in einem Zug vereinigte Cargo die Features, der Server liefe mit zwei
  rustls-Providern (Stolperdraht `tls::tests::rcgen_pem_ist_per_rustls_ladbar`). Linux-Runner
  des Rust-Jobs brauchen die GTK-/WebKit-Pakete (`suiten.yml`); `coverage.yml` misst ohne Hülle.
- **TLS-Provider der Hülle ist aws-lc-rs** wie am Server (LLH-2638, ADR-0190): `main()` setzt ihn
  vor allem anderen (`tls_provider_setzen`), sonst setzt der Updater beim ersten Abruf `ring`, das
  keinen hybriden Schlüsseltausch (X25519MLKEM768) kann. `ring` bleibt nur als Abhängigkeit des
  Updaters im Baum. Der Windows-Bau braucht kein NASM (rustls zieht `prebuilt-nasm` mit).
