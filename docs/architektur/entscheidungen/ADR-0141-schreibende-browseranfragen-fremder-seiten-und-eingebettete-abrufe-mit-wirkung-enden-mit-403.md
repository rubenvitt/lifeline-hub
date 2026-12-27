---
id: ADR-0141
titel: Schreibende Browseranfragen fremder Seiten und eingebettete Abrufe mit Wirkung enden mit 403
status: akzeptiert
datum: 2026-12-02
gilt_fuer:
  - src/app.rs
  - crates/lifeline-fachmodule/src/origin_check.rs
  - crates/lifeline-kern/src/extract.rs
  - src/routes/backup.rs
  - src/routes/einsatz_person.rs
  - src/routes/betreuung_registrierung.rs
  - src/routes/einsatzakte.rs
  - src/routes/aufbewahrung.rs
  - src/routes/anhang.rs
  - src/routes/dokument.rs
  - src/routes/etb.rs
  - src/routes/tier_anhang.rs
  - src/routes/schaden_anhang.rs
  - src/routes/person_anhang.rs
  - src/routes/uhs_anhang.rs
herleitung:
  - docs/superpowers/specs/2026-11-30-d5bnd6rj-herkunftspruefung-design.md
---

# ADR-0141: Schreibende Browseranfragen fremder Seiten und eingebettete Abrufe mit Wirkung enden mit 403

## Regeln

- MUST: Jede Anfrage mit POST, PUT, PATCH oder DELETE läuft durch die Schicht
  `origin_check` (`src/origin_check.rs`), die in `src/app.rs` vor dem Routing liegt, innerhalb
  von `no-store`, Request-ID und Schutzköpfen, außerhalb von Zulassung und Spiegel-Anträgen.
  Keine Route und kein Router-Zweig umgeht sie.
- MUST: Die Schicht lässt durch: `Sec-Fetch-Site` `same-origin` oder `none`; ohne
  `Sec-Fetch-Site` einen `Origin`, dessen Host und Port dem eigenen Host gleichen; eine Anfrage
  ohne beide Köpfe. Alles andere endet mit 403 „Anfrage einer fremden Seite abgelehnt.“.
- MUST: Jede GET-Route mit Wirkung (Eintrag in einem Protokoll oder einer Spur, belegter
  Bauplatz, Kopie in Datenbankgröße) zieht `SameOriginRequest` (`src/extract.rs`), der
  `Sec-Fetch-Site` und `Sec-Fetch-Dest` prüft. Hängt die Wirkung an der Fassung, prüft der
  Handler mit `extract::pruefe_herkunft`; lädt die eigene Oberfläche die Route als `<img>`, dort
  nur die Site (`pruefe_herkunft(.., false)`). Die Prüfung steht vor der Wirkung.
- MUST NOT: Die Schicht schreibt je abgelehnter Anfrage eine Logzeile oberhalb von `debug` oder
  mit einem Wert aus der Anfrage; gezählt wird über `src/log_drossel.rs`.
- SHOULD: Einzelheiten (Platz der Schicht, Variante nur Site): `src/AGENTS.md`, Abschnitt
  „Herkunftsprüfung“, befolgen.

## Prüfung

```sh
verlange 'origin_check::origin_check' 'src/app.rs'
verlange 'Sec-Fetch-Dest|sec-fetch-dest' 'crates/lifeline-kern/src/extract.rs'
# `verlange` mit mehreren Pfaden genügt ein Treffer; deshalb je Datei.
for datei in backup einsatz_person betreuung_registrierung einsatzakte aufbewahrung; do
  verlange 'SameOriginRequest' "src/routes/$datei.rs"
done
for datei in anhang dokument etb tier_anhang schaden_anhang person_anhang uhs_anhang; do
  verlange 'pruefe_herkunft\(' "src/routes/$datei.rs"
done
```

## Kontext

Das Sitzungscookie trägt `SameSite=Lax`. Eine Seite auf demselben Host mit anderem Port oder eine
Nachbar-Subdomain gilt dem Browser als dieselbe Site und schickt es mit; bei einer
Top-Level-Navigation tut das auch jede fremde Seite. Das Security-Review LLH-2165 (AUTH-03,
VERW-02) zeigte, dass so eine fremde Seite Konten aussperren, Einsätze abschließen und das
Zugriffsprotokoll fluten konnte. Bisher prüfte nur `GET /api/backup` die Herkunft (ADR-0116).

## Konsequenzen

Kein heutiger Client ändert sich: Helfer-Apps, iOS-Hülle, API-v1-Clients, Skripte und Tests
schicken keine Browser-Köpfe, die eigene Oberfläche und die Hüllen sind same-origin, hinter dem
Vite-Proxy entscheidet `Sec-Fetch-Site` vor `Origin`. Ein Formular oder Skript einer anderen
Seite kann nichts mehr schreiben, auch nicht die Anmeldung. Wer eine GET-Route mit Wirkung baut,
muss die Herkunft prüfen; wer eine neue Route baut, die eine fremde Seite legitim per POST
erreicht, braucht eine neue ADR.
