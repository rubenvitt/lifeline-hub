---
id: ADR-0184
titel: Ein Helfergerät sendet Sichtungen auch an einen Einsatz, den ein ELW führt; seine Heimat reicht sie über die Vermittlung weiter
status: akzeptiert
datum: 2026-12-17
gilt_fuer:
  - crates/lifeline-fachmodule/src/helfer/sichtung.rs
  - crates/lifeline-fachmodule/src/helfer/vermittlung/sichtung.rs
  - src/routes/helfer_geraet.rs
  - src/routes/helfer.rs
  - migrations/0422_helfer_sichtung.sql
  - migrations/0473_helfer_sichtung_vermittlung.sql
ersetzt: ADR-0156
herleitung:
  - Zunder LLH-2450 (Entwurf freigegeben 17.12.2026, Projektdatei LLH-2450/entwurf.md)
  - docs/architektur/entscheidungen/ADR-0156-ein-helfergeraet-sendet-sichtungen-an-einen-einsatz-seiner-organisation.md
  - docs/architektur/entscheidungen/ADR-0153-ein-freigeschaltetes-helfergeraet-sieht-die-laufenden-einsaetze-seiner-organisation-und-meldet-sich-an-seiner-heimat-an.md
---

# ADR-0184: Ein Helfergerät sendet Sichtungen auch an einen Einsatz, den ein ELW führt; seine Heimat reicht sie über die Vermittlung weiter

## Regeln

- MUST: Sichtungen aus der Helfer-App kommen nur über `helfer::sichtung::uebernehmen_tx` in
  einen Einsatz: am Hub mit dem Geräteschlüssel oder einer bestätigten Helfer-Kopplung (Routen
  wie in ADR-0156), am ELW nur über `helfer::vermittlung::sichtung::verarbeite`.
- MUST: Ziel ist ein aktiver Einsatz der Organisation des Geräts mit Modul „Personen“. Führt ihn
  diese Instanz, übernimmt sie direkt (200). Ist er ein Spiegel, dessen ELW die Fähigkeiten
  `helfer_vermittlung` und `helfer_sichtung` nennt, reiht die Heimat die Sendung ein und
  antwortet 202 `{status: "relayed"}`; sonst 409 `relayed_incident`.
- MUST: `sendable` der Sichtungsziele bleibt für einen Spiegel `false`; den Weg über die
  Heimat sagt `relayable`, die Erreichbarkeit der führenden Stelle `reachable`.
- MUST: Die Heimat rechnet die Uhr des Handys um, bevor sie einreiht; das ELW rechnet nicht
  noch einmal um (`pruefe_vermittelt`).
- MUST: Die Heimat teilt eine Sendung in Stücke von höchstens `HELFER_DATEN_BYTES_MAX`; jedes
  Stück ist am ELW eine Sendung mit einem ETB-Eintrag und höchstens einem Hinweis „Sichtung I“.
- MUST: Eine Wiederholung derselben Sendung (Fingerabdruck ohne Zeiten) reiht nichts neu ein.
  Haben alle Stücke eine Antwort des ELW, bekommt sie 200 mit dessen Quittung; lehnt das ELW
  ab, dieselbe Antwort wie eine direkte Sendung.
- MUST: Der Abgleich am Ziel erkennt einen Patienten zuerst an seiner `client_id`, dann bei
  einer PAT-Nummer an genau einer anwesenden, nicht stornierten Person mit derselben
  aufbereiteten Nummer; mehrere Treffer legen neu an und stehen im ETB.
- MUST NOT: Eine vorläufige Nummer (ohne Tasche) mit einer anderen Person zusammenlegen.
- MUST: Erfasser ist ein Gerätekonto ohne Rolle, nie die Person, die das Gerät freigeschaltet
  hat: am Hub das des Geräts bzw. der Kopplung, am ELW das Stellvertreter-Konto der fernen
  Kopplung oder je Hub und Organisation ein Konto „Helfergeräte über <Hub>“. Der Name
  „gesichtet von“ steht als `herkunft_name` an der Sichtung und wird geschwärzt.
- MUST: Patientendaten eines Stücks liegen an der Heimat nur bis zur Antwort des ELW; Stücke
  und Antworten fallen nach 24 Stunden und werden nie gespiegelt.
- MUST NOT: Nummer, Notiz, Name, Koordinate oder Kennung einer Sendung loggen.

## Prüfung

```sh
verlange 'pub async fn uebernehmen_tx' 'crates/lifeline-fachmodule/src/helfer/sichtung.rs'
verlange 'pub fn pruefe_vermittelt' 'crates/lifeline-fachmodule/src/helfer/sichtung.rs'
verlange '"/api/helper-devices/me/incidents/\{id\}/triage"' 'crates/lifeline-fachmodule/src/helfer/geraet.rs'
verlange 'scrub\("herkunft_name"' 'crates/lifeline-fachmodule/src/einsatz/schwaerzung_registry.rs'
verlange 'helfer_sichtung_ausgang' 'crates/lifeline-fachmodule/src/instanz/spiegel/art.rs'
verbiete 'tracing::[a-z]+!\(.*(nummer|notiz|name|lat|lon|kennung)' 'crates/lifeline-fachmodule/src/helfer/sichtung.rs' 'crates/lifeline-fachmodule/src/helfer/vermittlung/sichtung.rs'
```

## Kontext

ADR-0156 ließ das Senden nur an Einsätze zu, die die Heimat selbst führt; einen Einsatz, den ein
ELW führt, zeigte die App gesperrt. Gerade dort sind die Ersteintreffenden. Die Heimat kann das
ELW nicht rufen, das ELW ruft sie im Takt des Spiegel-Abgleichs (ADR-0153); eine Antwort kann
also erst mit einer späteren Anfrage der App zurückkommen.

## Konsequenzen

Die App wiederholt nach 202, bis die Quittung des ELW da ist, und zeigt solange „beim ELW“. Eine
App vor LLH-2450 sieht weiter einen gesperrten Spiegel. Eine große Sendung steht am ELW als
mehrere ETB-Einträge. Fehlt die Antwort des ELW länger als 24 Stunden, reiht die nächste
Wiederholung neu ein; nichts entsteht doppelt, weil das ELW über `client_id` abgleicht.

## Nachtrag

19.12.2026, LLH-2608: Den Stand (`…/triage/state`) liest die Heimat so aus ihrem Spiegel; meldet
sich das ELW über 60 s nicht, antwortet sie 202 `relayed`. Nichts geht dafür an das ELW.
