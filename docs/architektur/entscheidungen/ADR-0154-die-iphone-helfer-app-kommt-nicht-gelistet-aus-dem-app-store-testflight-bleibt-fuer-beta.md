---
id: ADR-0154
titel: Die iPhone-Helfer-App kommt nicht gelistet aus dem App Store, TestFlight bleibt für Beta
status: akzeptiert
datum: 2026-12-03
gilt_fuer:
  - .github/workflows/ios-helfer.yml
  - scripts/ios/appstore-vorbereiten.mjs
  - scripts/ios/helfer-version.sh
  - ios/Helfer/Store/**
  - frontend/src/geraet/helferBezug.ts
  - frontend/src/geraet/HelferWeichePage.tsx
  - frontend/src/geraet/HelferAppLaden.tsx
  - website/src/daten/anbieter.ts
  - website/src/pages/helfer-app.astro
  - website/src/pages/datenschutz/helfer-app.astro
herleitung:
  - Zunder LLH-2384 (Entwurf 03.12.2026, freigegeben)
  - docs/architektur/entscheidungen/ADR-0150-helfende-bekommen-die-helfer-app-ueber-einen-oeffentlichen-testflight-link-und-apk-kanaele-mit-selbst-updater.md
---

# ADR-0154: Die iPhone-Helfer-App kommt nicht gelistet aus dem App Store, TestFlight bleibt für Beta

## Regeln

- MUST: Nur der Job `store` in `ios-helfer.yml` bereitet eine App-Store-Version der Helfer-App
  vor (`scripts/ios/appstore-vorbereiten.mjs`): stabile Tags immer, Beta-Tags nur mit dem
  Schalter `store` beim Handstart, Alpha-Tags nie.
- MUST NOT: Die CI reicht die Helfer-App nie selbst zur App-Review ein und gibt sie nie selbst
  frei; einreichen tut Ruben mit einem frischen Review-Zugang (Einladung, höchstens 72 Stunden).
- MUST NOT: Das Skript überschreibt keine vorhandenen Review-Notizen; dort steht der Zugang.
- MUST: Die Store-Version ist `HELFER_VERSION` aus `scripts/ios/helfer-version.sh`; eine schon
  eingereichte oder freigegebene Version fasst das Skript nicht an.
- MUST: Store-Texte, Support- und Datenschutz-URL stehen nur in `ios/Helfer/Store/`; die
  Anbieterangaben beider Seiten der Website nur in `website/src/daten/anbieter.ts`.
- MUST: Die Weiche `/helfer` zeigt den App Store nur einem stabilen Server
  (`helferAppStoreLink`) und nur, wenn `HELFER_APPSTORE_LINK` gesetzt ist; sonst TestFlight
  (ADR-0150).

## Prüfung

```sh
verlange 'node scripts/ios/appstore-vorbereiten\.mjs' '.github/workflows/ios-helfer.yml'
verlange 'STORE: \$\{\{ inputs\.store \}\}' '.github/workflows/ios-helfer.yml'
verbiete 'reviewSubmissions' 'scripts/ios/appstore-vorbereiten.mjs' '.github/workflows/ios-helfer.yml'
verlange "return k === 'beta' && store === true" 'scripts/ios/appstore-vorbereiten.mjs'
verlange "releaseType: 'AFTER_APPROVAL'" 'scripts/ios/appstore-vorbereiten.mjs'
verlange "helferKanal\(version\) === 'stabil'" 'frontend/src/geraet/helferBezug.ts'
verlange 'helferAppStoreLink' 'frontend/src/geraet/HelferAppLaden.tsx'
verlange 'from .*daten/anbieter' 'website/src/pages/helfer-app.astro' 'website/src/pages/datenschutz/helfer-app.astro'
```

## Kontext

TestFlight verlangt von Helfenden eine zweite App, und jeder Build läuft dort nach 90 Tagen ab
(ADR-0150). Die Helfer-App taugt nur mit der Einladung einer Organisation; öffentlich gelistet
fände sie jeder, ohne etwas damit anfangen zu können, und die Review sähe eine App ohne
Funktion. Apple bietet dafür „Unlisted App Distribution“: volle Review, Installation nur über
den direkten Link. Die Review braucht je Einreichung einen gültigen Zugang, den nur ein Mensch
mit Zugriff auf einen Testserver erzeugen kann. Apple gibt je Version nur einmal frei.

## Konsequenzen

Helfende mit einem stabilen Server installieren aus dem App Store, ohne TestFlight und ohne
Ablauf; Alpha und Beta bleiben bei TestFlight. Jede Store-Version kostet einen Handgriff
(Einladung, Notiz, Einreichen) und eine höhere `HELFER_VERSION`; neue Builds derselben Version
erreichen den Store nicht. Support-URL ist die Seite „Helfer-App“ der Website (LLH-2385) mit einem Abschnitt „Hilfe“, dazu
kommt eine Datenschutzseite der App.
Einen Review-Zugang ohne Handbestätigung klärt eine Folgeaufgabe.

## Nachtrag

04.12.2026, LLH-2405: Der Zugang der Review ist kein frischer 72-Stunden-Zugang mehr, sondern der
stehende Review-Zugang eines Testservers
([ADR-0158](ADR-0158-ein-review-zugang-bestaetigt-helfer-nur-mit-startschalter-und-nur-an-der-review-einladung.md)).
Das Skript setzt ihn aus dem Geheimnis `HELFER_REVIEW_ZUGANG` in leere Review-Notizen; die Regeln
oben bleiben: eingereicht wird von Hand, vorhandene Notizen überschreibt das Skript nicht.
