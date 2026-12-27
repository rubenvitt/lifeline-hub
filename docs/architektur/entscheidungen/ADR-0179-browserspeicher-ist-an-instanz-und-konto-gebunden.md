---
id: ADR-0179
titel: Browserspeicher ist an Instanz und Konto gebunden, nicht an die wiedervergebbare Benutzer-ID
status: akzeptiert
datum: 2026-12-12
gilt_fuer:
  - crates/lifeline-fachmodule/src/instanz/identitaet.rs
  - src/routes/auth.rs
  - crates/lifeline-fachmodule/src/routen_support.rs
  - migrations/0458_benutzer_konto_kennung.sql
  - frontend/src/auth/identitaet.ts
  - frontend/src/auth/AuthContext.tsx
  - frontend/src/offline/queue.ts
  - frontend/src/offline/lagebildSpeicher.ts
  - frontend/src/etb/entwuerfe/entwurfStore.ts
ersetzt: ADR-0128
herleitung:
  - docs/superpowers/specs/2026-12-12-gxnh3agq-speicherkennung-je-konto-design.md
  - docs/superpowers/specs/2026-12-02-c7yx0mzv-speicher-an-instanz-design.md
  - https://zunder.rubeen.dev/#/aufgabe/gxnh3agqpyhiwwb8h1m3ukpa
---

# ADR-0179: Browserspeicher ist an Instanz und Konto gebunden, nicht an die wiedervergebbare Benutzer-ID

## Regeln

Die Regeln für neue Speicher stehen in `frontend/src/offline/AGENTS.md`, „Instanzbindung“; hier
nur die Entscheidung:

- MUST: Jedes Konto trägt eine feste, zufällige `benutzer.konto_kennung`, die nie wechselt und den
  Server nie im Klartext verlässt; ein Trigger setzt sie für jedes neue Konto.
- MUST: Die Speicherkennung eines Tabs sind die ersten 32 Hex-Zeichen von
  SHA-256(`"lifeline-speicher\0"` ‖ `instanz_identitaet.kennung` ‖ `"\0"` ‖ `konto_kennung`);
  sie kommt allein aus `GET /api/auth/me`.
- MUST: Die Identität eines Tabs ist (Benutzer-ID, Speicherkennung); jeder Satz, den der Browser
  für einen Benutzer aufhebt, trägt die Speicherkennung, sobald sie bekannt ist. Gleiche ID mit
  anderer Speicherkennung ist ein anderer Benutzer.
- MUST: Der Riegel `fordere_offline_queue_benutzer` prüft `X-Offline-Queue-Instanz` gegen die
  Speicherkennung des angemeldeten Kontos und antwortet sonst mit 412, ohne zu schreiben.
- MUST: Die instanzweite Kennung von vor LLH-2378 (`speicher_kennung_instanz` in `/me`) gilt im
  Übergang wie keine Kennung: Der Server nimmt sie im Kopf an, der Browser lässt Sätze unter ihr
  nach jeder online bestätigten Prüfung vom Benutzer gleicher ID übernehmen (`wirksameKennung`).
- MUST: Was ohne wirksame Kennung vor der Anlage des Kontos (`erstellt_at` aus `/me`) entstand,
  übernimmt und zeigt das Konto nicht (`vorDemKonto`): Es gehört einem gelöschten Konto gleicher
  ID. Ohne Kennung auf einer Seite trennt `gleicheIdentitaet` Konten gleicher ID über die
  Anlagezeit.
- MUST: Eine Kopie der Datenbank, die als zweite Instanz läuft, bekommt vor dem Start mit
  `lifeline-hub instanz-identitaet-erneuern --server-gestoppt` eine eigene Identität.
- MUST NOT: Für die Kennung die Version einer IndexedDB erhöhen; das Feld hat keinen Index.
- MUST NOT: Zeilen einer fremden Kennung ohne Rückfrage löschen; sie zählen als „nicht zugeordnet“.

## Prüfung

```sh
verlange 'lifeline-speicher\\0' 'crates/lifeline-fachmodule/src/instanz/identitaet.rs'
verlange 'pub fn speicher_kennung_konto' 'crates/lifeline-fachmodule/src/instanz/identitaet.rs'
verlange 'CREATE TRIGGER benutzer_konto_kennung_setzen' 'migrations/0458_benutzer_konto_kennung.sql'
verlange 'pub speicher_kennung_instanz: String' 'src/routes/auth.rs'
verlange 'benutzer: &crate::auth::Benutzer' 'crates/lifeline-fachmodule/src/routen_support.rs'
verlange 'export function wirksameKennung' 'frontend/src/auth/identitaet.ts'
verlange 'export function vorDemKonto' 'frontend/src/auth/identitaet.ts'
verlange "openDB<OfflineDB>\('lifeline-offline', 5" 'frontend/src/offline/queue.ts'
verlange "openDB<EntwurfDB>\('lifeline-etb-entwuerfe', 2" 'frontend/src/etb/entwuerfe/entwurfStore.ts'
```

## Kontext

`benutzer.id` ist `INTEGER PRIMARY KEY` ohne AUTOINCREMENT: Ist das Konto mit der höchsten ID
gelöscht (Archiv-Platzhalter) oder kommt eine ältere Sicherung zurück, bekommt das nächste Konto
dieselbe ID. Die instanzweite Speicherkennung aus ADR-0128 trennte das nicht, Vormerkungen des
alten Kontos gingen als die des neuen hinaus. Eine Konto-Kennung in die bestehende Speicherkennung
einzurechnen lässt jeden Speicher und Vergleich unverändert.

## Konsequenzen

Mit dem Update wechselt die Speicherkennung jedes Kontos einmal; der Übergang nimmt die alte als
Altbestand; Sätze eines gelöschten Kontos hält die Anlagezeit des neuen fern (Restrisiko: eine
stark vorgehende Browseruhr datiert einen Satz nach der Anlage). Neue
Speicher folgen den Regeln aus ADR-0128 unverändert. Das Kommando zum Erneuern lässt Kopplungen zu
anderen Instanzen stehen; sie müssen neu gekoppelt werden.
