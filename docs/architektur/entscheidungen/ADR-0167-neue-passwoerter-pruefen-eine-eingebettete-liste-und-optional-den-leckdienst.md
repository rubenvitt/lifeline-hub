---
id: ADR-0167
titel: Selbst gewählte Passwörter prüfen eine eingebettete Liste und, mit Schalter, den Leckdienst
status: akzeptiert
datum: 2026-12-07
gilt_fuer:
  - crates/lifeline-fachmodule/src/auth/passwort_pruefung.rs
  - src/routes/auth.rs
herleitung:
  - docs/superpowers/specs/2026-12-07-gyuovtmw-passwort-leckpruefung-design.md
---

# ADR-0167: Selbst gewählte Passwörter prüfen eine eingebettete Liste und, mit Schalter, den Leckdienst

## Regeln

- MUST: Jedes selbst gewählte neue Passwort (Wechsel im Profil, Festlegen nach Einmalpasswort)
  geht durch `auth::passwort_pruefung` (`src/AGENTS.md`, „Benutzername und KDF“).
- MUST: Die eingebettete Liste gilt immer, ohne Schalter und ohne Netz.
- MUST NOT: An den Leckdienst geht mehr als die ersten fünf Zeichen des SHA-1-Hashes; Passwort,
  voller Hash und Suffix verlassen den Server nicht und stehen in keinem Log.
- MUST: Die Online-Prüfung ist in der Vorgabe aus (`--passwort-leckpruefung`) und nimmt bei
  jedem Fehler des Dienstes das Passwort an.
- SHOULD: Die Online-Prüfung läuft erst, nachdem der Handler die Person geprüft hat, direkt vor
  dem Schreiben des Hashes.

## Prüfung

```sh
verlange 'passwort_pruefung::pruefe_sofort' 'src/routes/auth.rs'
verlange 'passwort_leckpruefung' 'src/routes/auth.rs'
verlange 'Add-Padding' 'crates/lifeline-fachmodule/src/auth/passwort_pruefung.rs'
verlange 'include_str!\("haeufige_passwoerter.txt"\)' 'crates/lifeline-fachmodule/src/auth/passwort_pruefung.rs'
```

## Kontext

Bis LLH-2284 prüfte der Server nur die Länge eines neuen Passworts. Häufige und geleakte
Passwörter sollen abgelehnt werden, ohne dass ein Ausfall des Dienstes die Anmeldung aufhält und
ohne dass das Passwort den Server verlässt. Im Feldbetrieb gibt es oft kein Internet.

## Konsequenzen

Ohne Netz schützt die Liste vor den rund 3.300 häufigsten Passwörtern ab 8 Zeichen; mit Schalter
und Netz deckt der Leckdienst (`api.pwnedpasswords.com`, k-Anonymität) die Breite ab. Das Startpasswort
einer Admin-Anlage und der Bootstrap-Admin prüfen weiter nur die Länge. Eine einstellbare
Adresse (eigener Spiegel) gibt es nicht.
