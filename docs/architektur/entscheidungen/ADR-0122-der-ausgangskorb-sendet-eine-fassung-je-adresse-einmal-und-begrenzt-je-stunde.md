---
id: ADR-0122
titel: Der Ausgangskorb sendet eine Fassung je Adresse einmal und begrenzt Versände je Stunde, Einsatz und Person
status: akzeptiert
datum: 2026-11-30
gilt_fuer:
  - crates/lifeline-fachmodule/src/ausgang/grenze.rs
  - src/routes/ausgang.rs
herleitung:
  - Zunder LLH-2201 (Security-Review LLH-2165, AUSG-05; Grenzen im Auto-Modus entschieden am 30.11.2026, Epic LLH-2171)
---

# ADR-0122: Der Ausgangskorb sendet eine Fassung je Adresse einmal und begrenzt Versände je Stunde, Einsatz und Person

## Regeln

- MUST: Dieselbe Fassung an dieselbe Adresse (Kanal und Adresse des Schnappschusses, nicht die
  `channel_id`) ein zweites Mal anzulegen, ist 409 mit `grund: "doppelt"`; die ganze Anfrage wird
  abgelehnt, nichts wird zusammengefasst. Das gilt gegen Versände in jedem Zustand und innerhalb
  derselben Anfrage. Der Weg für einen neuen Versuch ist „Erneut senden“.
- MUST: Bei Lagebericht und Befehl ist die Fassung die Quelle (`quelle_art`, `quelle_id`); bei
  der Nachforderung die Quelle mit Betreff und Text ohne Fuß (`nachricht::ohne_fuss`).
- MUST: Je Einsatz, Person und Kanal gehen in einem gleitenden Fenster von einer Stunde höchstens
  60 Versände (E-Mail, Matrix, Threema) bzw. 20 (Fax) an, gezählt je Empfänger; darüber 429 mit
  `grund: "sendegrenze"` und `Retry-After`. „Erneut senden“ zählt nicht.
- MUST: Beide Prüfungen laufen in der Schreibtransaktion, die die Versände anlegt; eine
  Vorprüfung davor ersetzt sie nicht.
- MUST: Die Wiederholung einer Anfrage mit derselben `client_id` liefert die vorhandenen Versände
  vor beiden Prüfungen (`src/AGENTS.md`, „Ausgang an Menschen“).
- MUST NOT: Die Grenzen stehen nicht in Konfiguration oder Org-Einstellung; eine Änderung ist
  eine neue ADR.

## Prüfung

```sh
verlange 'pub const STUNDENGRENZE_NACHRICHT: usize = 60;' crates/lifeline-fachmodule/src/ausgang/grenze.rs
verlange 'pub const STUNDENGRENZE_FAX: usize = 20;' crates/lifeline-fachmodule/src/ausgang/grenze.rs
verlange 'pub const FENSTER_S: i64 = 3600;' crates/lifeline-fachmodule/src/ausgang/grenze.rs
test "$(grep -c 'pruefe_grenzen(' src/routes/ausgang.rs)" -ge 3
```

## Kontext

Das Security-Review vom 29.11.2026 (LLH-2165, AUSG-05) fand, dass nur die einzelne Anfrage
begrenzt war (20 Empfänger): mit neuer `client_id` ließ sich dieselbe Fassung beliebig oft an
alle Adressen der Org senden, auch als Fax, das je Seite kostet. Eine Nachforderung braucht keine
Freigabe. ADR-0104 und die Design-Docs zu E-Mail und Fax nannten keine Mengenentscheidung.

## Konsequenzen

Ein übernommenes Konto kann je Einsatz und Stunde höchstens 60 Nachrichten je Kanal und 20 Faxe
auslösen, jede Fassung an jede Adresse nur einmal. Großschadenslagen bleiben frei, weil jede
Person ihr eigenes Kontingent hat und eine neue Freigabe eine neue Fassung ist. Wer dieselbe
Fassung bewusst noch einmal an dieselbe Stelle braucht, nimmt „Erneut senden“ eines
fehlgeschlagenen Versands; eine übergebene Fassung geht nicht ein zweites Mal hinaus.
