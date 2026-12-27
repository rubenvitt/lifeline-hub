---
id: ADR-0126
titel: Eine Standardkopplung entsteht nur über die Adresse, die die Gegenstelle signiert nennt
status: akzeptiert
datum: 2026-12-01
gilt_fuer:
  - src/routes/instanz.rs
  - crates/lifeline-fachmodule/src/instanz/repo.rs
  - migrations/0408_instanz_kopplungscode_adresse.sql
  - frontend/src/instanz/InstanzkopplungSeite.tsx
herleitung:
  - docs/superpowers/specs/2026-12-01-r12ml55x-adresse-signiert-design.md
  - LLH-2233 (Lösungsweg mit Ruben am 01.12.2026 abgestimmt)
---

# ADR-0126: Eine Standardkopplung entsteht nur über die Adresse, die die Gegenstelle signiert nennt

## Regeln

- MUST: Ein Code der Art `standard` wird nur mit einer Adresse ausgestellt (`gebundene_adresse`,
  normalisiert mit `melden::normalize_adresse`); die signierte Einlöse-Antwort nennt sie
  (`KoppelnAntwort::adresse`).
- MUST: Die einlösende Seite koppelt nur, wenn die signierte Adresse genau die benutzte ist
  (`check_adresse_antwort`); fehlt sie oder weicht sie ab, entsteht keine Kopplung.
- MUST: Die ausstellende Seite weist eine abweichende Adresse aus der Anfrage
  (`KoppelnAnfrage::adresse`) vor dem Verbrauch des Codes ab, noch vor der Abweisung
  `nur_vor_ort`.
- MUST NOT: Die Adresse der Anfrage begründet nichts; sie steht nicht im Transkript, die
  Sicherheit trägt allein die signierte Antwort.
- MUST NOT: Eine Direktkopplung vor Ort bindet keine Adresse; ihr Zertifikat trägt sie
  ([ADR-0029](ADR-0029-eine-direktkopplung-beglaubigt-das-tls-zertifikat-per-signierter-aussage.md)).

## Prüfung

```sh
verlange 'fn gebundene_adresse' src/routes/instanz.rs
verlange 'fn check_adresse_antwort' src/routes/instanz.rs
verlange 'match check_adresse_antwort\(a\.adresse\.as_deref\(\), adresse\)' src/routes/instanz.rs
verlange 'Dieser Code gilt für die Adresse' src/routes/instanz.rs
verlange 'InstanzKopplungArt::VorOrt => Ok\(None\)' src/routes/instanz.rs
verlange 'ADD COLUMN adresse' migrations/0408_instanz_kopplungscode_adresse.sql
verlange "art: 'standard', adresse" frontend/src/instanz/InstanzkopplungSeite.tsx
```

## Kontext

Prüfwert und Signatur binden Kennung und Schlüssel der Gegenstelle, nicht ihre Adresse.
[ADR-0123](ADR-0123-die-adresse-einer-kopplung-aendert-sich-nie-still.md) verhindert, dass sich die
Adresse einer bestehenden Kopplung still ändert; beim ersten Einlösen eines Standardcodes über
einen TLS-terminierenden Proxy mit gültigem Zertifikat stimmten aber alle Signaturen, und der Proxy
las danach jeden Verkehr mit (Security-Review LLH-2165, INST-02). Die Adresse in jeder signierten
Anfrage zu prüfen (`htu` mit Host) brächte nichts darüber hinaus und scheiterte an Proxys, die
`Host` umschreiben.

## Konsequenzen

Der Admin der ausstellenden Seite bestätigt beim Ausstellen die Adresse, unter der die andere
Installation ihn erreicht (vorbelegt mit der des Browsers). Ein Tippfehler verbraucht keinen Code;
ein Proxy in der Mitte verbraucht ihn, ohne dass eine Kopplung entsteht. Eine ausstellende
Gegenstelle auf älterem Stand nennt keine Adresse und lässt sich erst nach ihrem Update koppeln;
eine einlösende auf älterem Stand prüft die Adresse nicht und koppelt weiter ohne diesen Schutz,
was ohne Protokollsprung nicht zu schließen ist (`protokoll` steht nicht im Transkript). Gegen einen
Angreifer unter der echten Adresse (DNS und Zertifikat übernommen) schützt das nicht; das bleibt
die Grenze der Vertrauenskette des Betriebssystems.
