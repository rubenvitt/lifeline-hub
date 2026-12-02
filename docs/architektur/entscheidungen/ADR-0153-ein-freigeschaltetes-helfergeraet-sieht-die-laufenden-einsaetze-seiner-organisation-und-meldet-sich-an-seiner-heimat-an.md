---
id: ADR-0153
titel: Ein freigeschaltetes Helfergerät sieht die laufenden Einsätze seiner Organisation und meldet sich an seiner Heimat an; die Heimat vermittelt an die führende Instanz
status: vorgeschlagen
datum: 2026-12-02
gilt_fuer:
  - src/helfer/**
  - src/routes/helfer*.rs
  - migrations/*helfer_geraet*.sql
herleitung:
  - docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md
  - docs/architektur/entscheidungen/ADR-0101-die-helfer-app-ist-eine-eigene-native-app-und-ortet-im-hintergrund-nur-fuer-eine-aktive-helfer-kopplung.md
  - docs/architektur/entscheidungen/ADR-0111-die-helfer-app-empfaengt-auftraege-nur-fuer-eine-bestaetigte-kopplung.md
---

# ADR-0153: Ein freigeschaltetes Helfergerät sieht die laufenden Einsätze seiner Organisation und meldet sich an seiner Heimat an; die Heimat vermittelt an die führende Instanz

## Regeln

- MUST: Der Geräteschlüssel eines Helfergeräts öffnet nur die Routen unter
  `/api/helper-devices/me` (Liste `HELFERGERAET_ROUTEN` in `src/helfer/geraet.rs`) und ist kein
  Sitzungs-Cookie. Er gilt nur, solange das Gerät `freigeschaltet` ist.
- MUST: Die Liste zeigt nur aktive Einsätze der Organisation des Geräts mit offener
  Selbstanmeldung, und nur Stichwort, Ort, Beginn und führende Stelle.
- MUST: Jede Anmeldung, ob per Liste, Einsatz-QR oder vermittelt, bleibt `unbestaetigt`, bis die
  führende Einsatzleitung sie bestätigt (ADR-0101 und ADR-0111 unverändert).
- MUST: Die App spricht nur mit ihrer Heimat bzw. dem Server des gescannten Einsatz-QR. Eine
  vermittelte Kopplung hält Gerätekonto, Sitzung und Push an der Heimat.
- MUST: Die Heimat reicht Profil, Positionen und Quittungen nur an die Instanz weiter, die den
  Einsatz führt. Positionen hält sie nur im Speicher, Meldungen nur bis zur Quittung.
- MUST NOT: Profildaten außerhalb einer Helfer-Kopplung auf dem Server speichern.

Die Regeln zur Vermittlung gelten ab LLH-2392 und stehen schon hier, damit der Weg dorthin
dieselbe Grenze hat.

## Prüfung

```sh
# Die Routenliste entsteht mit LLH-2390 (src/helfer/geraet.rs); bis dahin ist die erste Zeile rot.
verlange '^(pub )?const HELFERGERAET_ROUTEN' 'src/helfer/geraet.rs'
verbiete '(telefon|qualifikation)' 'migrations/*helfer_geraet*.sql'
```

## Kontext

Die Helfer-App verlangte für jede Anmeldung den Einsatz-QR und legte je Scan ein Wegwerf-Konto
an, das mit dem Einsatz endete. Der Regelfall ist aber das eigene Handy: einmal einrichten, dann
bei einem laufenden Einsatz „ich bin dabei“ sagen. Ein Dauerzugang darf dafür weder ein Konto
noch ein Sitzungs-Cookie sein, und das Profil darf nicht auf den Server wandern, bevor sich
jemand anmeldet.

## Konsequenzen

Ein Handy wird einmal per Org-QR beantragt und von einem Admin freigeschaltet; danach genügt der
Geräteschlüssel für Liste und Selbstanmeldung, und ein Sperren nimmt beides, ohne eine laufende
Kopplung zu beenden (die führt die Leitung). Die Einsatzleitung behält die Bestätigung. Name,
Qualifikationen und Telefon liegen nur auf dem Handy und gehen bei jeder Anmeldung mit; am Server
stehen sie nur an der Kopplung. Läuft ein Einsatz an einem ELW, hängt die Liste dort an der
Vermittlung der Heimat; ohne sie bleibt „nur vor Ort per QR“.
