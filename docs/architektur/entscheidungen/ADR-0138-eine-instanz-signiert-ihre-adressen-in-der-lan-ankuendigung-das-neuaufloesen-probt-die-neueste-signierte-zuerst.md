---
id: ADR-0138
titel: Eine Instanz signiert ihre Adressen in der LAN-Ankündigung, das Neuauflösen probt die neueste signierte zuerst
status: akzeptiert
datum: 2026-12-02
gilt_fuer:
  - crates/lifeline-fachmodule/src/instanz/entdeckung.rs
  - crates/lifeline-fachmodule/src/instanz/melden.rs
herleitung:
  - docs/superpowers/specs/2026-12-02-4r61una7-lan-ankuendigung-signiert-design.md
  - LLH-2341 (Entwurf mit Ruben am 02.12.2026 abgestimmt)
---

# ADR-0138: Eine Instanz signiert ihre Adressen in der LAN-Ankündigung, das Neuauflösen probt die neueste signierte zuerst

## Regeln

- MUST: Die Ankündigung trägt neben `k`, `n`, `f`, `pv` die Schlüssel `pk`, `t`, `a`, `sig`
  (`Ankuendigung::txt_signiert`); signiert wird `entdeckung::nachricht` mit dem Instanzschlüssel,
  jeder TXT-String bleibt unter 255 Byte.
- MUST: Ändern sich die Adressen der Schnittstellen, signiert die Instanz neu; `t` steigt dabei
  streng (`naechster_zeitpunkt`).
- MUST NOT: `t` wird gegen die eigene Uhr geprüft; es ordnet nur Ankündigungen desselben Schlüssels.
- MUST: `adressen_fuer` probt zuerst die signierten Adressen (`a`) der Ankündigungen, die mit dem
  gespeicherten Schlüssel der Kopplung gültig signiert sind, die neueste zuerst; die Adressen der
  mDNS-Antwort zählen für signierte Ankündigungen nie.
- MUST: Unsignierte Ankündigungen (älterer Stand) kommen nach allen signierten; falsch signierte
  fallen weg.
- MUST: Der echte Sucher sammelt gültig signierte Ankündigungen gekoppelter Instanzen außerhalb
  von `ROH_MAX` (`Vorrang`), je Signatur einmal, je Schlüssel die neuesten `ADRESSEN_MAX`.
- MUST: In der Liste „Im Netz gefunden“ steht eine signierende Instanz einmal, mit den Adressen
  ihrer neuesten Signatur; ist die Liste gekürzt, sagt die Antwort es (`gekuerzt`).

## Prüfung

```sh
verlange 'const NACHRICHT_PRAEFIX: &str = "lifeline-ankuendigung/1"' crates/lifeline-fachmodule/src/instanz/entdeckung.rs
verlange 'pub fn txt_signiert' crates/lifeline-fachmodule/src/instanz/entdeckung.rs
verlange 'fn naechster_zeitpunkt' crates/lifeline-fachmodule/src/instanz/entdeckung.rs
verlange 'signiert\.retain\(\|\(_, g\)\| &g\.pk == schluessel\)' crates/lifeline-fachmodule/src/instanz/entdeckung.rs
verlange 'let Some\(g\) = bekannt\.nimm\(g, vorrang\)' crates/lifeline-fachmodule/src/instanz/entdeckung.rs
verlange 'suche_kennung\(' crates/lifeline-fachmodule/src/instanz/melden.rs
verbiete 'UHR_TOLERANZ_S' crates/lifeline-fachmodule/src/instanz/entdeckung.rs
```

## Kontext

Kennung und Fingerabdruck stehen offen im TXT-Eintrag. Wer beides kopierte und aus mehr als 16
Quellen mit toten Adressen ankündigte, erschöpfte `PROBEN_MAX`, und eine Flut vor der echten
Ankündigung verdrängte sie schon beim Sammeln (`ROH_MAX`); dann half nur die Adresse von Hand
(R34, LLH-2235). Im Einsatz-LAN fehlt oft NTP, eine Gültigkeit gegen die eigene Uhr lehnte echte
Ankündigungen ab.

## Konsequenzen

Ein Störer kann keine eigene Adresse mehr in die Proben bringen und eine echte Ankündigung nur
wiederholen; die aktuelle steht vor jeder Wiederholung. Springt die Uhr der ankündigenden Instanz
über einen Neustart zurück, kann eine ältere Wiederholung vorne stehen, mit höchstens acht
Adressen, die die Instanz selbst genannt hat. Eigene Kennungen mit eigenen Schlüsseln füllen die
Liste weiter (R34). Die signierte Aussage zum Zertifikat (ADR-0029) und ADR-0123 bleiben.
