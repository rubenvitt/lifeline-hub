---
id: ADR-0156
titel: Ein Helfergerät sendet gesammelte Sichtungen an einen Einsatz seiner Organisation; der Hub gleicht über client_id und PAT-Nummer ab
status: ersetzt
ersetzt_durch: ADR-0184
datum: 2026-12-04
gilt_fuer:
  - crates/lifeline-fachmodule/src/helfer/sichtung.rs
  - src/routes/helfer_geraet.rs
  - src/routes/helfer.rs
  - migrations/0422_helfer_sichtung.sql
herleitung:
  - Zunder LLH-2443 (Entwurf, freigegeben 04.12.2026) und LLH-2444 (Bauplan)
  - docs/architektur/entscheidungen/ADR-0153-ein-freigeschaltetes-helfergeraet-sieht-die-laufenden-einsaetze-seiner-organisation-und-meldet-sich-an-seiner-heimat-an.md
---

# ADR-0156: Ein Helfergerät sendet gesammelte Sichtungen an einen Einsatz seiner Organisation; der Hub gleicht über client_id und PAT-Nummer ab

## Regeln

- MUST: Sichtungen aus der Helfer-App kommen nur über `helfer::sichtung::uebernehmen_tx` in
  einen Einsatz, mit dem Geräteschlüssel (`POST /api/helper-devices/me/incidents/{id}/triage`)
  oder mit einer bestätigten Helfer-Kopplung (`POST /api/devices/me/triage`).
- MUST: Ziel ist nur ein aktiver Einsatz der Organisation des Geräts mit Modul „Personen“, den
  diese Instanz selbst führt; ein Spiegel oder eine vermittelte Kopplung ist 409
  `relayed_incident`.
- MUST: Der Abgleich erkennt einen Patienten zuerst an seiner `client_id`, dann bei einer
  PAT-Nummer an genau einer anwesenden, nicht stornierten Person mit derselben aufbereiteten
  Nummer. Mehrere Treffer legen neu an und stehen im ETB.
- MUST NOT: Eine vorläufige Nummer (ohne Tasche) mit einer anderen Person zusammenlegen.
- MUST: Je Sendung höchstens ein ETB-Eintrag und ein Hinweis „Sichtung I“; eine Wiederholung
  derselben Sendung legt nichts doppelt an.
- MUST: Erfasser einer übernommenen Person ist ein Gerätekonto ohne Rolle (am Helfergerät
  `helfer_geraet.konto_id`, an der Kopplung deren Konto), nie die Person, die das Gerät
  freigeschaltet hat. Der Name „gesichtet von“ steht als `herkunft_name` an der Sichtung und
  wird geschwärzt.
- MUST NOT: Nummer, Notiz, Name oder Koordinate einer Sendung loggen.

## Prüfung

```sh
verlange 'pub async fn uebernehmen_tx' 'crates/lifeline-fachmodule/src/helfer/sichtung.rs'
verlange '"/api/helper-devices/me/incidents/\{id\}/triage"' 'crates/lifeline-fachmodule/src/helfer/geraet.rs'
verlange 'scrub\("herkunft_name"' 'crates/lifeline-fachmodule/src/einsatz/schwaerzung_registry.rs'
verbiete 'tracing::[a-z]+!\(.*(nummer|notiz|name|lat|lon)' 'crates/lifeline-fachmodule/src/helfer/sichtung.rs'
```

## Kontext

Ersteintreffende sollen auch ohne Führungssoftware sichten können: die Helfer-App sammelt
Patienten mit PAT-Nummer und Sichtungen auf dem Handy, ohne Server und ohne Einsatz. Wird später
ein Einsatz im Hub geführt, sollen diese Sichtungen dort ankommen, ohne doppelte Betroffene und
ohne dass die Einsatzleitung sie abtippt. Das Handy ist ein privates Gerät mit falscher Uhr und
wackligem Netz.

## Konsequenzen

Ein Helfergerät schreibt erstmals Betroffene, beschränkt auf diese eine Übernahme. Die Sendung
ist gegen Wiederholung fest und rechnet die Uhr des Handys über `sent_at` um. Die Richtung Hub →
Handy gibt es nicht; eine Nachsichtung oder ein Storno im Hub kommt nicht zurück. Senden an
einen Einsatz, den ein ELW führt, braucht die Vermittlung (LLH-2450).
