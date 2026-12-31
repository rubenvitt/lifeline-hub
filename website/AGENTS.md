# Marketing-Seite — Regeln

Gilt für `website/`, zusätzlich zur `AGENTS.md` der Wurzel. Eigenständiges Astro-Projekt
(LFH-1111), rein statisch, nicht Teil der Anwendung und nicht im Binary.

- **Bauen:** `mise exec -- pnpm -C website install` und `… build` (Ergebnis `website/dist/`).
  Eigenes `package.json`, Lockfile und `pnpm-workspace.yaml`; nichts aus `frontend/` wird
  importiert, damit die Seite ohne die App baut. Kein Schritt in `scripts/check-all.sh`.
- **Bereitstellung:** Cloudflare Pages, Projekt `lifeline-hub` (https://lifeline-hub.pages.dev),
  verbunden mit dem Repo, Produktions-Branch `alpha`. Stammverzeichnis `website`, Build-Befehl
  `pnpm build`, Ausgabe `dist`; Cloudflare installiert selbst aus dem Lockfile.
- **Werkzeugversionen bei Cloudflare** (LLH-1884): dieselben wie im Gate, aus `mise.toml`. Node
  liest Cloudflare aus `.node-version`, nicht aus `engines` (ohne Datei nahm es seine Vorgabe
  22.x). `scripts/check-toolversionen.sh` prüft die Datei, `packageManager` und `engines.node`
  gegen `mise.toml`. pnpm liest Cloudflare nur aus der Umgebungsvariable `PNPM_VERSION` im
  Pages-Projekt, nicht aus `packageManager`: wer pnpm in `mise.toml` hebt, zieht sie dort nach.
  Im Build-Log stehen beide Versionen („Detected the following tools …“); eine Warnung
  „Unsupported engine“ heißt, dass sie abweichen.
- **Karenzzeit** (LLH-1884): pnpm lehnt beim Install Pakete ab, die jünger als 24 Stunden sind
  (`minimumReleaseAge: 1440` in `pnpm-workspace.yaml`), bei Cloudflare wie im Gate. Ein Bump mit
  zu jungen Paketen ist deshalb schon im eigenen PR rot (Schritt 6 von `check-all.sh`); was dann
  zu tun ist, regelt `scripts/AGENTS.md`, „Karenzzeit“. Dependabot schlägt Versions-Updates erst
  nach einem Tag vor (`cooldown`).
- **Unbekannte Adressen und Cache:** `src/pages/404.astro` muss bleiben. Ohne `404.html`
  beantwortet Pages jede unbekannte Adresse mit der Startseite und Status 200, auch eine
  CSS-Adresse; ein Browser, der während eines Rollouts zu früh anfragt, hielte dieses HTML bis zu
  vier Stunden als Stylesheet fest, und die Seite stünde ungestaltet da (11.10.2026, iOS-Safari).
  `public/_headers` setzt die gehashten Dateien unter `/_astro/` auf `immutable`.
- **CI:** `website/` löst keine schwere Suite aus; ein PR, der nur hier ändert, fährt nur die
  Schnellprüfungen (Bereichs-Erkennung, `scripts/AGENTS.md`).
- **Kopien statt zweiter Quelle:** `src/styles/rollen.css` (aus `frontend/src/theme/rollen.css`),
  `src/daten/module.json` (aus `frontend/src/einsatz/modulRegistry.ts`, Name und Beschreibung
  wörtlich), `src/components/Bildmarke.astro` (aus `frontend/src/marke/bildmarkeGeometrie.ts`),
  `src/daten/gruppen.ts` (aus `frontend/src/hilfe/gruppen.ts`), `src/daten/bereiche.ts` (aus
  `frontend/src/hilfe/bereiche.ts`, Bereiche und Kurztext), `src/daten/helfer-app.json` (aus
  `frontend/src/geraet/helferBezug.ts`, TestFlight-Link, App-Store-Link und APK je Kanal; Wächter
  `frontend/src/geraet/helferBezug.guard.test.ts`, LLH-2385, LLH-2406) und `public/schriften/` samt
  Lizenztexten (aus `frontend/src/assets/fonts/`). Wer dort eine Rolle, ein Modul, eine
  Lesergruppe, die Marke oder einen Schnitt ändert, zieht es hier nach. Die Modulliste prüft
  `frontend/src/einsatz/websiteModule.guard.test.ts` gegen die Registry (LLH-1378): Bereich,
  Name, Beschreibung und Reihenfolge der fertigen Module, ohne die Einstellungen.
- **Lizenzhinweis an KI-Agenten** (LLH-2756, ADR-0208): Kommentar hinter `<!doctype html>` und
  TDM-Kennung im Kopf jeder Seite (`Grundriss.astro`), `/lizenz.txt`, `/llms.txt`,
  `/.well-known/tdmrep.json` und der Kopf `tdm-reservation` in `public/_headers`. Text und Form
  aus `../scripts/lizenz-hinweis.mjs`, die Lizenz aus `../LICENSE`, beide beim Bauen gelesen
  (`src/daten/lizenz.ts`). Deshalb stehen auch `LICENSE` und `scripts/lizenz-hinweis.mjs` in den
  Build-Überwachungspfaden des Pages-Projekts. Eine neue Seite nutzt `Grundriss`, sonst fehlt
  ihr der Hinweis.
- **Formatierung:** `.prettierrc` wie in `frontend/` (einfache Anführungszeichen, Breite 100);
  ohne sie prüfte Prettier mit seinen Vorgaben und meldete jede Datei als unformatiert.
  `scripts/check-fmt.sh` prüft ganz `website/` mit dem Prettier des Frontends (LLH-1529), also
  in den Schnellprüfungen jedes PR; Ausnahmen mit Begründung in `.prettierignore`. Beheben:
  in `website/` `mise exec -- ../frontend/node_modules/.bin/prettier --write .`.
  `.astro`-Dateien sieht Prettier ohne Plugin nicht.
- **Doku** (`src/pages/doku/`, LFH-1096): die Anwenderdokumentation aus
  `docs/anwender/kapitel/`, gelesen als Content-Collection (`src/content.config.ts`, Glob-Loader
  mit Basis außerhalb von `website/`), nie kopiert. Form und Regeln der Kapitel:
  `docs/anwender/AGENTS.md`. Links zwischen Kapiteln (`ohne-netz.md`) setzt die Kapitelseite am
  gerenderten HTML auf `/doku/<name>/`; Remark-Plugins bräuchten unter Astro 7 (Sätteri) ein
  weiteres Paket. Bilder (`../bilder/<kapitel>/<name>.png`, LFH-1128) gibt die Bildpipeline der
  Collection unverändert unter `/_astro/` aus; ihren Platzhalter im HTML ersetzt die
  Kapitelseite durch `<img>` mit Adresse und Maßen aus einem Glob über `docs/anwender/bilder/`
  (keine Kopie nach `public/`), je Bild die helle und die dunkle Fassung (`<name>.dunkel.png`);
  sichtbar ist die zum Modus passende, im Druck die helle. Ein fehlendes Bild bricht den Build.
  Ein Kapitel-PR ändert nur `docs/anwender/`, also stehen in den Build-Überwachungspfaden des
  Pages-Projekts `website/*` **und** `docs/anwender/*`.
- **Architektur** (`src/pages/architektur/`, LLH-1435): die arc42-Doku aus `docs/architektur/`
  (Kapitel und `entscheidungen/ADR-*.md`) als Collections `architektur` und `entscheidungen`;
  das Schema der ADRs prüft ihren Kopf beim Bauen. Aufbereitung am gerenderten HTML in
  `src/daten/architektur.ts`: relative Links auf Kapitel, ADRs und Anwenderdoku werden Seiten
  der Website, alle übrigen und Pfade in Backticks (sofern es sie gibt) GitHub-Links auf
  `alpha`; Codeblöcke einfarbig in den Rollen; ` ```mermaid ` zeichnet
  `src/components/ArchitekturDiagramme.astro` im Browser mit dem Paket `mermaid` (exakt
  gepinnt, eigener Chunk, lädt nur auf Seiten mit Diagramm, Farben aus den Rollen, Vollbild per
  Klick). Ein reiner Doku-PR ändert nur `docs/architektur/`, also gehört auch
  `docs/architektur/*` in die Build-Überwachungspfade des Pages-Projekts.
- **Suche** (`src/components/DokuSuche.astro`, im `Grundriss` jeder Seite): Dialog über ⌘K /
  Strg+K, „/“ und den Suchknopf der Kopfleiste. Der Index `/doku/suche.json`
  (`src/pages/doku/suche.json.ts`, unter `/architektur/` stattdessen
  `/architektur/suche.json`; gemeinsame Teile in `src/daten/suche.ts`) entsteht beim Bauen aus denselben Kapiteln, mit den
  Sprungmarken der gerenderten Überschriften, und lädt erst beim ersten Öffnen. Kein Suchdienst,
  keine Suchbibliothek.
- **Sitemap** (`src/pages/sitemap.xml.ts`): `/sitemap.xml` entsteht beim Bauen aus denselben
  Collections wie die Seiten (Startseite, Doku, Architektur, Entscheidungen), ohne
  `@astrojs/sitemap`. Absolute Adressen aus `site` in `astro.config.mjs`; `public/robots.txt`
  nennt die Sitemap. Wer eine neue Seite oder Seitenfamilie anlegt, nimmt sie dort auf.
- **Helfer-App** (`src/pages/helfer-app.astro`, LLH-2385): Bezugswege der App „Lifeline Helfer“
  ohne Einladung. Die QR-Codes rechnet `src/daten/qr.ts` beim Bauen (Paket `qrcode`, exakt
  gepinnt; nur die Matrix, das SVG zeichnet `components/QrCode.astro`), immer schwarz auf weiß,
  auch im Nachtbetrieb. Die Kanalwahl läuft im Browser über `hidden`; ohne Skript stehen alle
  Kanäle da. Gedruckt wird hell (`beforeprint`) und nur der gewählte Kanal. Ist `appstore` in der
  Kopie gesetzt (LLH-2406), steht die Wahl (`components/Kanalwahl.astro`) über beiden Paneelen
  und gilt auch für das iPhone: Stabil zeigt den App Store, Beta und Alpha TestFlight; solange
  das Feld `null` ist, zeigt das iPhone nur TestFlight.
- **App-Store-Eintrag der Helfer-App** (LLH-2384, ADR-0154): `/helfer-app/` (Support-URL, darum
  mit Abschnitt „Hilfe“) und `/datenschutz/helfer-app/` (Datenschutz-URL) stehen so im
  App-Store-Eintrag (`ios/Helfer/Store/`); Adressen nie ändern, ohne den Eintrag nachzuziehen.
  Anbieterangaben nur in `src/daten/anbieter.ts`; ohne E-Mail bricht der Build ab. Inhalt der
  Datenschutzseite nach den Regeln der App (ADR-0101): wer an der App ändert, was sie sendet,
  prüft die Seite.
- **Seitenaufrufe** zählt Liwan (selbst betrieben, `puls.rubeen.dev`, Skript im `Grundriss`), ohne
  Cookies und IP-Speicherung, aber mit Verweildauer, Land und einer täglich wechselnden
  Besucher-Kennung aus der IP. Gilt nur für diese Website, nicht für die Apps.
- **Gestaltung wie die App** (`frontend/AGENTS.md`, Gestaltungssprache): Nachtbetrieb ist
  Vorgabe, Radius 0, Fugenraster, Rot bedient nichts, Zahlen in Mono. Schriften nur lokal,
  kein CDN.
- **Nichts versprechen, was das Produkt nicht kann.** Aussagen stützen sich auf `README.md`,
  die Bereichsdateien und `docs/betrieb/`. Beispieldaten (Einsatz, ETB, Kräfteübersicht) tragen
  sichtbar „Beispiel“; keine Kundenstimmen, Nutzerzahlen oder Preise ohne Quelle.
