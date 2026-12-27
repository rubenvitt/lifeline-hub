---
id: ADR-0177
titel: Threema-Bestätigungen kommen nur über den signierten Callback und ändern nur Versände an den Absender
status: vorgeschlagen
datum: 2026-12-10
gilt_fuer:
  - src/routes/threema_callback.rs
  - crates/lifeline-fachmodule/src/adapter/threema/callback.rs
herleitung:
  - docs/superpowers/specs/2026-12-10-mitzg8hv-threema-empfangsbestaetigung-design.md
  - https://zunder.rubeen.dev/#/aufgabe/mitzg8hvdbqneafqkcq96j2e
---

# ADR-0177: Threema-Bestätigungen kommen nur über den signierten Callback und ändern nur Versände an den Absender

Präzisiert ADR-0112 für eingehende Nachrichten des Threema Gateways und grenzt ihn von ADR-0096
ab: Der Callback ist der Rückweg einer Anbindung, die der Hub selbst nutzt, keine Route der
öffentlichen API für Fremdsysteme; er liegt deshalb nicht unter `/api/v1/`, trägt keine
Stabilitätszusage und prüft das geteilte Secret, das das Gateway vorgibt.

## Regeln

- MUST NOT: Ein Callback einer Anbindung liegt unter `/api/v1/`; er liegt unter
  `/api/integrations/{adapter_id}/…` und gilt nur für die Art, die ihn vorgibt.
- MUST: Der Callback (`POST /api/integrations/{adapter_id}/threema-callback`) prüft die MAC mit
  dem Secret der Anbindung im Pfad in konstanter Zeit, bevor er irgendein Feld auswertet oder
  entschlüsselt; ohne gültige MAC ändert sich nichts (401).
- MUST: Secret und privaten Schlüssel liest er nur über `adapter::lauf::zugang_fuer_callback`
  (Ausnahme von „Geheimnis nur im Lauf“, `src/AGENTS.md`, „Ausgang an Menschen“).
- MUST NOT: Der Callback ruft kein Netz auf; der Schlüssel des Absenders ist der beim Versand
  gemerkte (`org_threema_schluessel`), fehlt er, ist die Antwort 404.
- MUST: Eine Bestätigung ändert nur Threema-Versände derselben Org an genau den Absender, deren
  Teil die Nachrichten-ID trägt; `uebergeben` → `zugestellt`, „gelesen“ nur als `gelesen_at`;
  kein Zustand geht zurück, kein ETB-Eintrag entsteht.
- MUST NOT: Antworten und andere Nachrichten von Empfängern werden gespeichert oder geloggt; sie
  werden mit 200 angenommen und verworfen.
- MUST NOT: `send_e2e` bestellt Empfangsbestätigungen ab (`noDeliveryReceipts`).

## Prüfung

```sh
verlange 'verify_slice' 'crates/lifeline-fachmodule/src/adapter/threema/callback.rs'
verlange 'zugang_fuer_callback' 'src/routes/threema_callback.rs'
verbiete 'noDeliveryReceipts", "1"' 'crates/lifeline-fachmodule/src/adapter/threema.rs'
verbiete 'threema::pubkey|threema::credits' 'src/routes/threema_callback.rs'
```

## Kontext

Threema schickt Zustell- und Lesebestätigungen nur an eine Callback-URL, die der Betreiber im
Adminbereich des Gateways einträgt; nur 200 gilt als angenommen, sonst wiederholt das Gateway
dreimal im Abstand von 5 Minuten. Die Route ist öffentlich und ohne Sitzung; ihr einziger
Vertrauensanker ist die MAC mit dem API-Secret.

## Konsequenzen

Ein Threema-Versand kann „zugestellt“ und „gelesen“ zeigen, wenn der Hub per HTTPS mit
öffentlichem Zertifikat erreichbar ist; sonst bleibt er wie bisher bei „übergeben“. Eine
Bestätigung, die vor dem Ergebnis des Laufs ankommt, holt die Wiederholung des Gateways nach.
Antworten von Empfängern erreichen den Hub, bleiben aber ungelesen.
