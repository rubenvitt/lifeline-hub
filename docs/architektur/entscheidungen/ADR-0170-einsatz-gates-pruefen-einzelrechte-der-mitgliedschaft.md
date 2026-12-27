---
id: ADR-0170
titel: Einsatz-Gates prüfen Einzelrechte der Mitgliedschaft, nie den Rollennamen
status: akzeptiert
datum: 2026-12-08
gilt_fuer:
  - crates/lifeline-fachmodule/src/einsatz/recht.rs
  - crates/lifeline-fachmodule/src/einsatz/kontext.rs
  - crates/lifeline-fachmodule/src/einsatz/berechtigung.rs
  - crates/lifeline-fachmodule/src/einsatzrolle/**
  - src/routes/**
  - crates/lifeline-fachmodule/src/benachrichtigung/aufloesung.rs
  - crates/lifeline-fachmodule/src/instanz/fuehrung/dienst.rs
  - frontend/src/einsatz/schreibrecht.ts
herleitung:
  - docs/superpowers/specs/2026-12-07-ryz4tkb6-rechtematrix-einsatzrollen-design.md
  - Zunder LLH-2282 (Checkpoint mit Ruben am 07.12.2026)
---

# ADR-0170: Einsatz-Gates prüfen Einzelrechte der Mitgliedschaft, nie den Rollennamen

## Regeln

- MUST: Jedes Einsatz-Gate entscheidet über die `Rechte` des `EinsatzKontext` (Mitglied: aus der
  Mitgliedschaft, Gerät: `Funktionsansicht::rechte`), nie über `EinsatzRolle`. Ein Gate für ein
  Einsatzrecht nennt es als `RechtMarker` (`EinsatzLeitungszugriff<R, M>`) oder über
  `fordere_recht` bzw. `fordere_recht_oder_admin`. `EinsatzKontext::rolle` ist nur Grundstufe.
- MUST: Rechte-Schlüssel (`module:<m>:read`, `module:<m>:record`, `module:<m>:write`,
  `incident:<recht>`) und die Mengen der mitgelieferten Rollen entstehen nur in
  `src/einsatz/recht.rs`; mit jedem neuen Recht steigt dort `KATALOG_STAND`.
- MUST NOT: Außerhalb von `src/einsatz/recht.rs` entscheidet kein Rollen-Literal
  (`EinsatzRolle::Einsatzleitung`, `::Fuehrungspersonal`, `::Mitarbeit`) über ein Recht. Erlaubt
  bleiben: eine mitgelieferte Rolle zuweisen (`recht::mitgeliefert(…)`), die Grundstufe für ein
  älteres Gegenüber oder die Leihrolle einer Geräteansicht abbilden, Namen anzeigen.
- MUST: Fail-closed: Eine eigene Rolle bekommt ein neues Recht nie von selbst; ein unbekannter
  Schlüssel aus der Datenbank oder von einem Gegenüber gewährt nichts.
- MUST: Ein laufender Einsatz behält mindestens eine aktive Person mit `incident:members`
  (`einsatz::repo::fordere_zugriff_verwalten_bleibt_tx`, Wire-Fehler bleibt
  `AppError::LetzteEinsatzleitung`); das gilt auch beim Bearbeiten einer eigenen Rolle.
- MUST: Die Führung an ein Gegenüber ohne `rollen_rechte` abgeben (Übergabe, Code, wartende
  Anfrage) scheitert mit 409, solange eine eigene Rolle vergeben ist (`fordere_rollen_rechte`);
  holen bleibt offen, Bestätigen vermerkt die Grundstufe im Verlauf der Führung, nie im ETB.
- MUST: Wer eine Rolle zuweist oder ein Gerät koppelt, vergibt nie mehr Rechte, als er selbst
  hat (403 mit Grund, `setze_mitgliedschaft_begrenzt`); ausgenommen ist nur der Org-Admin.
- SHOULD: Die Oberfläche fragt `meine_rechte` bzw. `rechte` nur über
  `frontend/src/einsatz/schreibrecht.ts` (`hatRecht`, Modulschlüssel); `meine_rolle` und
  `einsatz_rolle` zeigt sie nur an.

## Prüfung

```sh
verlange 'pub rechte: Rechte,' crates/lifeline-fachmodule/src/einsatz/kontext.rs
verlange 'EinsatzLeitungszugriff<R: RechtMarker' crates/lifeline-fachmodule/src/einsatz/kontext.rs
verlange 'pub const KATALOG_STAND' crates/lifeline-fachmodule/src/einsatz/recht.rs
verlange 'pub fn mitgeliefert\(rolle: EinsatzRolle\) -> Rechte' crates/lifeline-fachmodule/src/einsatz/recht.rs
# Die alten Rollenprädikate kommen nicht zurück.
verbiete 'fn (darf_schreiben|darf_erfassen|ist_einsatzleitung|gehoert_zur_fuehrung|ist_mitarbeit)\(&?self\)' 'src/**/*.rs'
# Rollen-Literale in src/routes nur als Zuweisen einer mitgelieferten Rolle oder als Anzeige-Name.
rest="$(git grep --untracked -nE 'EinsatzRolle::(Einsatzleitung|Fuehrungspersonal|Mitarbeit)' -- src/routes \
  | grep -vE 'recht::mitgeliefert\(EinsatzRolle::[A-Za-z]+\)|^[^:]+:[0-9]+: *EinsatzRolle::[A-Za-z]+ => "[^"]*",$' || true)"
if [ -n "$rest" ]; then echo "Rollen-Literal entscheidet in src/routes: $rest" >&2; exit 1; fi
verlange 'fordere_rollen_rechte\(' crates/lifeline-fachmodule/src/instanz/fuehrung/dienst.rs
verbiete 'system_audit_tx' crates/lifeline-fachmodule/src/instanz/fuehrung/dienst.rs
verlange 'pub async fn setze_mitgliedschaft_begrenzt' crates/lifeline-fachmodule/src/einsatz/repo.rs
verlange 'pub async fn fordere_zugriff_verwalten_bleibt_tx' crates/lifeline-fachmodule/src/einsatz/repo.rs
verlange 'ROLLENFELD' frontend/src/einsatz/schreibrecht.guard.test.ts
```

## Kontext

Vier feste Einsatzrollen trugen ihre Rechte als Methoden im Code. Jetzt legt der System-Admin
eigene Rollen als Rechtemenge an, die Mitgliedschaft trägt einen Abzug davon; ein Gate, das am
Rollennamen entschiede, wirkte bei einer eigenen Rolle falsch.

## Konsequenzen

Die ~510 Handler behalten ihre Gate-Typen (ADR-0005), nur deren Prüfung fragt Rechte; ADR-0072
prüft `record`, das „ohne die Einsatzleitung“ aus ADR-0044 heißt `incident:command`. Ein
Äquivalenztest hält die mitgelieferten Rollen auf altem Verhalten. Ältere Gegenüber bekommen die
Grundstufe (Muster von ADR-0088, `src/AGENTS.md`, Instanzkopplung).
