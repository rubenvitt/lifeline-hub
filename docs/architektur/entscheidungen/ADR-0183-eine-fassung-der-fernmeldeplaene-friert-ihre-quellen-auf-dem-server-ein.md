---
id: ADR-0183
titel: Eine Fassung der Fernmeldepläne friert ihre Quellen auf dem Server ein und ändert sich nie
status: akzeptiert
datum: 2026-12-15
gilt_fuer:
  - crates/lifeline-fachmodule/src/fernmeldewesen/fassung.rs
  - migrations/0470_fernmelde_fassung.sql
herleitung:
  - Zunder LLH-2604 (Entwurf freigegeben 15.12.2026), Entwurf LLH-2309
---

# ADR-0183: Eine Fassung der Fernmeldepläne friert ihre Quellen auf dem Server ein und ändert sich nie

## Regeln

- MUST: „Ausgeben“ sammelt die Quellen des Fernmeldenetzes auf dem Server mit denselben
  Repo-Funktionen wie ihre Lese-Routen (`fassung::sammle`); der Client schickt keine Planinhalte,
  nur Pläne, Ausschnitt, gültig ab, Vergleichsnummer, Änderungszeilen und Lückenzahl.
- MUST: Eine Fassung friert immer alle Quellen des ganzen Einsatzes ein; der Ausschnitt ist nur
  die Kennung `ab-<id>` und wird beim Ansehen mit derselben Funktion angewandt wie am Schirm.
- MUST NOT: Es gibt keinen Schreibweg, der eine Fassung ändert oder löscht; einzig die
  Schwärzung leert `daten` und `aenderungen` (`einsatz::schwaerzung_registry`).
- MUST: Wer ausgibt, darf jede im Einsatz sichtbare Quelle selbst lesen (`pruefe_quellen`, sonst
  403 mit Grund); gelesen wird eine Fassung dann als Ganzes am Recht `fernmeldewesen`, ohne die
  Modulrechte der Quellen.
- MUST: Ausgeben schreibt in derselben Transaktion einen System-Eintrag ins ETB.
- SHOULD: Ein neues Feld im Dokument ist rückwärtsverträglich; eine Umdeutung hebt
  `fassung::SCHEMA_VERSION`, und der Client liest alte und neue Fassungen.

## Prüfung

```sh
verbiete 'UPDATE fernmelde_fassung|DELETE FROM fernmelde_fassung' 'src/**/*.rs'
verlange 'pub const SCHEMA_VERSION' 'crates/lifeline-fachmodule/src/fernmeldewesen/fassung.rs'
verlange 'fernmelde_fassung' 'crates/lifeline-fachmodule/src/einsatz/schwaerzung_registry.rs'
```

## Kontext

Kommunikationsplan, Funkplan und Fernmeldeskizze sind lebende Pläne (LLH-2309): am Schirm gilt
immer der aktuelle Stand. Wer einen Plan ausdruckt oder verteilt, braucht einen festen Stand mit
Nummer und „gültig ab“ (FwDV 800 „Stand“, DV 810.3 „Gültig ab“), der später noch genau so lesbar
ist. Die Pläne leitet der Client aus acht Quellen ab (`useNetzQuellen`); der Server kennt die
Pläne nicht. Vorbild ist der Lage-Snapshot (LFH-321), der die rohen Anzeige-DTOs der Lagekarte
einfriert. Verworfen: der Client schickt, was er sieht (Cache-Stand, fehlende Quelle, fremdes JSON
am Server), und ein PDF als Fassung (am Handy nicht lesbar, nicht vergleichbar, groß).

## Konsequenzen

Eine Fassung zeigt dieselben Angaben wie beim Ausgeben, gerendert mit dem Code von heute; ändert
eine spätere Version die Darstellung, sieht eine alte Fassung in neuer Form aus. Anders als der
Lage-Snapshot enthält eine Fassung Namen, Rufnummern und Adressen und wird nicht je Modul redigiert:
die Schwärzung des Einsatzes leert sie, Nummer, gültig ab, Pläne und Ausschnitt bleiben. Am Spiegel
behält das Dokument die Kennungen des Führers; der Ausschnitt verweist auf eine Kennung im Dokument
und wird darum nicht umgeschrieben. Ein Vergleich „seit Fassung n“ mit dem Live-Stand stimmt nur an
der Instanz, die ausgegeben hat.
