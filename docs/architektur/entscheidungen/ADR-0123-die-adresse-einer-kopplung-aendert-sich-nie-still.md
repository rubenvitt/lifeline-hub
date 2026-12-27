---
id: ADR-0123
titel: Die Adresse einer Kopplung ändert sich nie still, und keine Ankündigung im LAN wählt sie
status: akzeptiert
datum: 2026-11-30
gilt_fuer:
  - crates/lifeline-fachmodule/src/instanz/repo.rs
  - crates/lifeline-fachmodule/src/instanz/entdeckung.rs
  - crates/lifeline-fachmodule/src/instanz/melden.rs
  - src/routes/instanz.rs
  - frontend/src/instanz/InstanzkopplungSeite.tsx
herleitung:
  - docs/superpowers/specs/2026-11-30-z3uf9dwj-adresse-gegenstelle-design.md
---

# ADR-0123: Die Adresse einer Kopplung ändert sich nie still, und keine Ankündigung im LAN wählt sie

## Regeln

- MUST: `repo::create_or_renew_kopplung` nimmt beim Erneuern eine andere `gegenueber_adresse` nur
  an, solange keine andere Org als die einlösende eine aktive Zuordnung der Kopplung hat; sonst
  422 („Diese Instanz ist hier schon unter … gekoppelt.“).
- MUST: Jede Änderung der Adresse einer Kopplung steht in der Admin-Spur jeder aktiven Org
  (`instanz_adresse_geaendert`); beim Einlösen kommen die Orgs dafür aus derselben Transaktion.
- MUST NOT: `entdeckung::zusammenfuehren` vereinigt Ankündigungen verschiedener Quellen; kommt
  dieselbe Kennung mit demselben Fingerabdruck aus mehr als einer Quelle, trägt jeder Eintrag
  `mehrfach`.
- MUST NOT: Die Oberfläche wählt eine gefundene Adresse selbst; jede Adresse hat ihren eigenen
  Knopf „Übernehmen“.
- MUST: Das Neuauflösen einer Direktkopplung fragt nur Adressen an, die `entdeckung::is_erlaubt`
  gegen `Sucher::eigene_netze` zulässt (nie Link-Local, Multicast, unbestimmt oder ein Hostname).
- MUST: Das Neuauflösen läuft als eigener Job (`melden::start_aufloesen`), höchstens einer je
  Kopplung, nie im Meldelauf; nur Suche und Proben stehen unter `AUFLOESEN_MAX`, Speichern von
  Adresse, Pin und Spur (`uebernimm_adresse`) nicht.

## Prüfung

```sh
verlange 'Die Adresse ändert sich nur' crates/lifeline-fachmodule/src/instanz/repo.rs
verlange 'fn spur_adresse_geaendert' src/routes/instanz.rs
verlange 'a\.quelle == g\.quelle' crates/lifeline-fachmodule/src/instanz/entdeckung.rs
verlange '\.filter\(\|a\| is_erlaubt\(a, &netze\)\)' crates/lifeline-fachmodule/src/instanz/entdeckung.rs
verlange 'fn start_aufloesen' crates/lifeline-fachmodule/src/instanz/melden.rs
verlange 'finde_neue_adresse\(&pool, &identitaet, &kopplung\)' crates/lifeline-fachmodule/src/instanz/melden.rs
verbiete 'adressen\[0\]' frontend/src/instanz/InstanzkopplungSeite.tsx
```

## Kontext

Die Adresse der Gegenstelle ist nicht signiert: Prüfwert und Signatur binden Kennung und
Schlüssel, `htu` nur den Pfad. Ein erneutes Einlösen durch den Admin einer anderen Org lenkte den
Verkehr aller Orgs um, und eine kopierte mDNS-Ankündigung mischte ihre Adresse in den Eintrag der
echten Instanz, deren erste Adresse die Oberfläche übernahm (Security-Review LLH-2165, INST-02 und
INST-03). Das Neuauflösen fragte jede angekündigte Adresse an, im gemeinsamen Meldelauf.

## Konsequenzen

Eine Instanz mit mehreren Orgs zieht die Adresse einer Kopplung erst um, wenn die anderen Orgs
ihre Zuordnung widerrufen haben. Die LAN-Liste kann dieselbe Instanz mehrmals zeigen; der Admin
gleicht die Adresse mit dem Code-Dialog ab. mDNS bleibt unbeglaubigt: Vertrauen entsteht weiter
nur über Code, Prüfwert und signierte Aussage (ADR-0029). Die Adresse an eine signierte Aussage der
Gegenstelle zu binden, regelt
[ADR-0126](ADR-0126-eine-standardkopplung-entsteht-nur-ueber-die-adresse-die-die-gegenstelle-signiert-nennt.md).
