---
id: ADR-0173
titel: Externe laden über einen wechselnden QR-Code ohne Konto in den Dokumenten-Eingang, der nur schreibt
status: akzeptiert
datum: 2026-12-07
gilt_fuer:
  - crates/lifeline-fachmodule/src/dokument/**
  - crates/lifeline-fachmodule/src/transfer.rs
  - src/app.rs
  - crates/lifeline-fachmodule/src/auth/rate_limit.rs
herleitung:
  - docs/superpowers/specs/2026-12-07-m672hah8-dokumenten-eingang-design.md
---

# ADR-0173: Externe laden über einen wechselnden QR-Code ohne Konto in den Dokumenten-Eingang, der nur schreibt

## Regeln

- MUST: Ein Code des Dokumenten-Eingangs öffnet allein `GET` und `POST`
  `/api/external/v1/document-inbox`; jede andere Route verlangt weiter `CurrentUser`.
- MUST: Ein Code hat das Präfix `llh_de_` und 32 Zufallsbytes; gespeichert wird nur sein SHA-256.
  Er reist als `Authorization: Bearer`, in der Adresse der Seite nur im Fragment.
- MUST: Ein Code gilt 15 Minuten ab Erzeugung und nur, solange seine Anzeige nicht gesperrt, sein
  Einsatz aktiv und die Instanz nicht Spiegel des Einsatzes ist; er nimmt höchstens 20 Dateien an.
  Neue Codes holt nur, wer die Anzeige geöffnet hat, solange sie nicht beendet ist und ihr
  jüngster Code gilt; eine beendete Anzeige wird nie wieder aufgenommen.
- MUST: Die Ablage prüft alles außer dem Ablauf beim Schreiben noch einmal; ein Upload, der vor
  dem Sperren oder Abschluss begann, kommt nicht an.
- MUST: Abschluss, Wiederöffnen und Übergang zum Spiegel sperren alle offenen Anzeigen des Einsatzes.
- MUST: Anzeige öffnen, Code erneuern, schließen und sperren dürfen nur Einsatzleitung und
  Führungspersonal.
- MUST NOT: Ein Upload mit Code liest etwas; die Antwort trägt außer Status und Fehler keine Daten.
- MUST: Ein Upload mit Code landet nur in `dokument_eingang` seines Einsatzes, nie in
  `einsatz_dokument`; Name und Stelle des Absenders sind Pflicht.
- MUST: Präzisiert ADR-0119: `POST /api/external/v1/document-inbox` trägt statt
  `transfer::upload_konto` die Schicht `transfer::upload_code` (höchstens 2 gleichzeitige Uploads
  je Code, Mindestplatz wie dort); sonst gelten ADR-0119 und die Prüfkette
  `anhang::pruefe_vor_persist` mit `ERLAUBTE_MIME_DOKUMENT`.
- MUST: Präzisiert ADR-0072: `EinsatzErfassungszugriff` steht zusätzlich an
  `POST …/document-inbox`, `EinsatzErfassungsfreigabe` an `GET …/document-inbox` und
  `GET …/document-inbox/{eid}/file`; Mitarbeit sieht dort nur eigene Eingänge.
- MUST: Ein Upload mit Code wird nur über TLS angenommen (`extract::is_tls_nachgewiesen`), sonst
  403; Ausnahme nur per Schalter `--dokument-eingang-allow-http` des Betreibers.
- MUST: Ein unbekannter Code zählt je IP in `rate_limit::code` auf `Weg::DokumentEingang`, nie in
  der Anmeldesperre; ein bekannter, abgelaufener oder gesperrter Code zählt nicht. Ein gültiger
  Code kommt auch von einer gesperrten Adresse durch.
- MUST: Antworten mit Code tragen `Cache-Control: no-store`; kein Protokoll trägt Code oder Hash.
- MUST: Konto hinter einem Upload mit Code (`anhang.hochgeladen_von`, Akteur im ETB) ist die
  Person, die die Anzeige geöffnet hat.
- MUST: Öffnen, Schließen und Sperren einer Anzeige und jeder Eingang stehen im Einsatztagebuch,
  ohne Dateiname und ohne Name, Stelle oder Hinweis des Absenders.
- MUST: Eine Datei hat genau einen Modul-Linker; die Übernahme zieht ihn vom Eingang zum Dokument.
- MUST NOT: Anzeigen und Codes werden nicht gespiegelt.

## Prüfung

```sh
verlange 'CODE_PRAEFIX: &str = "llh_de_"' 'crates/lifeline-fachmodule/src/dokument/eingang/mod.rs'
verlange 'transfer::upload_code' 'src/app.rs'
verlange 'Weg::DokumentEingang' 'crates/lifeline-fachmodule/src/dokument/eingang/zugriff.rs'
verlange 'is_tls_nachgewiesen' 'crates/lifeline-fachmodule/src/dokument/eingang/anzeige.rs'
verlange 'qr_bereit\(parts\)' 'crates/lifeline-fachmodule/src/dokument/eingang/zugriff.rs'
verlange 'ANZEIGE_NIMMT_AN' 'crates/lifeline-fachmodule/src/dokument/eingang/repo.rs'
verbiete 'tracing::[a-z]+!\(.*(code|hash)' 'crates/lifeline-fachmodule/src/dokument/eingang/zugriff.rs' 'src/routes/dokument_eingang_extern.rs'
```

## Kontext

Externe ohne Konto (Polizei, Nachbarorganisation) sollen Fotos und Unterlagen in den Einsatz
geben, ohne Messenger und USB-Stick. Ruben will dafür einen QR-Code am Bildschirm, der alle
10 Minuten wechselt und danach noch 5 Minuten gilt (LLH-2292). Anhang, Ablage und ETB verlangen
ein Konto, der Upload-Stapel zählt je Konto (ADR-0119). Vorbilder sind Lagebild-Link (ADR-0120)
und Einwurf (ADR-0023).

## Konsequenzen

Wer einen Code abfotografiert, kann höchstens 15 Minuten lang höchstens 20 Dateien in einen
Eingang legen, den ein Mensch sichtet; mehr nicht. An einer ELW-Instanz ohne HTTPS geht der
QR-Eingang nur mit dem Schalter. Die Person hinter der Anzeige steht als Hochladende im Nachweis,
obwohl sie die Datei nicht selbst gewählt hat; der Absender steht am Eingang.
