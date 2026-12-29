---
id: ADR-0205
titel: Die Übungsregie läuft im Server, eine gespielte Stelle ist eine interne Gerätekopplung
status: vorgeschlagen
datum: 2026-12-28
gilt_fuer:
  - crates/lifeline-einsatz/src/uebung/**
  - src/routes/uebung.rs
herleitung:
  - docs/superpowers/specs/2026-12-28-eon02as2-uebung-uebungsuhr-design.md
  - https://zunder.rubeen.dev/#/aufgabe/eon02as2j4g6f2u9xnvmvyfr
---

# ADR-0205: Die Übungsregie läuft im Server, eine gespielte Stelle ist eine interne Gerätekopplung

## Regeln

- MUST: Übung, Übungsuhr, Drehbuch-Ablauf und Auswertung des Trainingsmodus laufen im Server
  (Modul `uebung`); der Browser zeigt und steuert nur.
- MUST: Jede schreibende Funktion des Trainingsmodus nimmt `&Uebungseinsatz`. Das Merkmal baut
  allein `uebung::check_uebungseinsatz` in der Schreibtransaktion: Einsatz aktiv, an dieser
  Instanz geführt, Art Übung, Org-Schalter „Trainingsmodus“ an. Einzige Ausnahme ist Beenden.
- MUST NOT: Die Übungsuhr braucht keinen Takt im Server. Gespeichert sind der Stand beim letzten
  Wechsel und der Serverzeitpunkt, seit dem sie läuft; ein Neustart ändert nichts.
- MUST: Wechselt die Einsatzart weg von Übung oder wird der Einsatz abgeschlossen, endet die
  offene Übung in derselben Transaktion.
- MUST: Eine gespielte Stelle ist eine interne Gerätekopplung mit den Rechten eines Geräts. Sie
  schreibt nur über die Routen ihrer Funktionsansicht (`geraet::darf_route`); eine gespielte
  Leitstelle nur den Stand einer Nachforderung (zusagen, ablehnen, unterwegs, eingetroffen).
- MUST: Eine gespielte Stelle schreibt nur durch den echten Router, als `SpielerAkteur` ihrer
  internen Kopplung (`uebung::spieler::akteur`); eine abgewiesene Handlung bricht den Takt nicht
  ab. Ein Ablaufmodell (`uebung::spieler::modell`) liest weder Datenbank noch Uhr.
- MUST: Jeder Datensatz, den der Trainingsmodus erzeugt, trägt die Marke „gespielt“. Die Marke ist
  das Verfasserkonto: gespielt ist, was ein Konto einer Rolle (`uebung_rolle.konto_id`) erfasst
  hat, gelesen allein über `gespielt_von_sql!`. Keine Markenspalte, keine Markentabelle.
- MUST: Zufall nur aus `uebung::spieler::zufall` mit dem Startwert des Drehbuchs: gleiches
  Drehbuch, gleicher Startwert und gleiche Eingaben ergeben denselben Ablauf.
- MUST NOT: Konten und Kopplungen gespielter Stellen erscheinen in keiner Personen- oder
  Geräteliste (`geraet::repo::OHNE_GERAETEKONTEN`).
- MUST NOT: Ein Gerät steuert die Übung nicht; die Routen tragen das Recht „Übung leiten“
  (`incident:exercise`), das Geräten nie zukommt.

## Prüfung

```sh
# Exit 0, solange die Regeln gelten (Hilfen und Grenzen: docs/architektur/AGENTS.md).
verlange '^pub struct Uebungseinsatz \{$' 'crates/lifeline-einsatz/src/uebung/mod.rs'
verlange '^    einsatz_id: i64,$' 'crates/lifeline-einsatz/src/uebung/mod.rs'
verbiete 'tokio::time::(interval|sleep)' 'crates/lifeline-einsatz/src/uebung/**/*.rs'
verbiete 'Uebungseinsatz \{ einsatz_id' 'src/**/*.rs'
verlange 'ohne_einsatzrecht\(crate::einsatz::recht::EinsatzRecht::Exercise\)' 'crates/lifeline-einsatz/src/geraet/mod.rs'
verlange 'EinsatzLeitungszugriff<UebungLeiten>' 'src/routes/uebung.rs'
verlange '^macro_rules! gespielt_von_sql \{$' 'crates/lifeline-einsatz/src/uebung/spieler/mod.rs'
verbiete '(rand|getrandom|fastrand)::|Utc::now|SystemTime|Instant::now' 'crates/lifeline-einsatz/src/uebung/spieler/**/*.rs'
verbiete 'sqlx|chrono' 'crates/lifeline-einsatz/src/uebung/spieler/modell.rs'
verlange 'uebung_rolle ur WHERE ur.konto_id = b.id' 'crates/lifeline-einsatz/src/geraet/repo.rs'
```

## Kontext

Der Trainingsmodus (Epic LLH-2714) spielt eine Übungslage: Einlagen aus einem Drehbuch zur
richtigen Übungszeit, Stellen, die niemand besetzt, und eine Auswertung je Einlage. Liefe die
Regie im Browser der Übungsleitung, endete die Übung mit deren Tab, und mehrere Geräte sähen
verschiedene Uhren. Gespielte Stellen über eigene Schreibwege bräuchten eine zweite Rechteprüfung
neben der der Geräte. Eine Übung darf nie in einen Realeinsatz schreiben.

## Konsequenzen

Die Übung übersteht Neustart, Neuladen und Gerätewechsel, und jede Fläche, die den Einsatzkopf
liest, zeigt dieselbe Uhr. Die Sperre auf Übungen steht im Typ: ein neuer Schreibweg ohne
Prüfpunkt kompiliert nicht. Dafür braucht jede spätere Regiefunktion eine Transaktion mit
Prüfpunkt, und gespielte Stellen können nur, was die Funktionsansicht eines Geräts erlaubt.

Weil die Marke am Verfasserkonto hängt, braucht keine Tabelle, die ein späterer Teil beschreibt,
eine eigene Spalte, und der Spiegel trägt sie ohne neuen Trigger an den Hub: Er bildet das Konto
wie jeden Kontoverweis auf den Stellvertreter ab (LLH-2718). Der Takt der Stellen rechnet in
festen Schritten von 10 s Übungszeit, nicht nach dem Aufruf; wann und wie oft er läuft, ändert
den Ablauf nicht.

Die Uhr rechnet im Browser nach der Serveruhr (`useUhr`), und die übernimmt einen Versatz der
Geräteuhr erst ab 5 s (`offline/serveruhr.ts`, LFH-705). Zwei Geräte können die Übungszeit darum
um einige Sekunden verschieden zeigen. Für eine Übungsuhr mit Minutenauflösung ist das
hingenommen; braucht ein späterer Teil (Drehbuch mit Einspielungen auf die Sekunde) mehr, liefert
der Kopf die Serverzeit mit.
