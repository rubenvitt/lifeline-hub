# Helfer-App: Auftrag annehmen, ablehnen, erledigt melden — Plan

Zunder: https://zunder.rubeen.dev/#/aufgabe/fxopkzabfyoi8yysiu45o17o (LLH-2154)
Design: `docs/superpowers/specs/2026-11-27-fxopkzab-helfer-auftrag-ablauf-design.md`
Freigabe: Ruben, 28.11.2026 (weiterarbeiten; Rückbau als eigenes Modul, Person „im Einsatz“ über
den Namen, sonst der letzte gebundene Eintrag).

## Aufgaben

1. **Datenmodell:** Migration `0394` (Spalten der Zeilenachse an `auftrag_empfaenger`), `0395`
   (Benachrichtigungsart `auftrag_abgelehnt`, Neubau nach 0364). Enum, Titel, Wire-Kontrakt.
2. **Statuswege teilen:** Statuswechsel aus den Handlern von Fahrzeug, Personal und Handstatus
   herausziehen (`status_wechsel_tx`, `status_setzen_intern`, `handstatus_setzen`), damit die
   App denselben Weg nimmt (Zeitachse, ETB, Live, „wieder verfügbar“).
3. **Zeilenschritte:** `src/auftrag/zeile.rs` (Annehmen, Ablehnen, Erledigen; Prüfung in der
   schreibenden Transaktion; Ableitung der Auftragsachse; Wirkungen nach dem Commit).
4. **Status folgt:** `src/helfer/status_folgt.rs` mit genau zwei Aufrufen aus `zeile.rs`.
5. **Schnittstelle:** `POST /api/devices/me/tasks/{aid}/recipients/{empf}/accept|decline|complete`,
   Freigabe der Helfer-Sitzung, `HelperTask` mit Befehlsschema, Auftragsstand und Zeilenstand.
6. **Gemeinsame Fälle:** `schritt` und `ordnung` in `src-tauri/faelle/helfer-auftrag.json`.
7. **Apps:** iOS und Android je Kern (Stand, Knöpfe, Ordnung, Rückfragen, Angaben) und Seite;
   „Übernommen“ entfällt. Testzustände und Bilder.
8. **Leitung (Web):** `EmpfaengerQuittung` zeigt den Zeilenstand mit Uhrzeit, Grund und
   Rückmeldung; Katalog und Hinweisinhalt für `auftrag_abgelehnt`; generierte Typen.
9. **Prüfung:** Rust-Integrationstests in `tests/helfer_pager.rs` (Zustände, Idempotenz,
   403/404/422, mehrere Empfänger, Status je Zeilenart, fehlender Katalogeintrag), Vitest,
   Swift- und Kotlin-Kern, Android-App-Tests; Anwenderdoku `helfer-anmelden.md`.
