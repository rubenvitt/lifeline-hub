# push-relais (LLH-2039) — Regeln

Gilt für `push-relais/`, zusätzlich zur `AGENTS.md` der Wurzel. Der Dienst hält den Apple-`.p8`-Schlüssel
und reicht Pushes der Lifeline-Server an APNs weiter; Ruben betreibt ihn selbst (Betrieb:
`docs/betrieb/push-relais.md`). Er gehört nicht zur ausgelieferten Anwendung.

- **Das Relais kennt keine Inhalte.** Die Nutzlast ist für das Gerät verschlüsselt (AES-256-GCM, AAD
  `kennung`); das Relais reicht sie durch und liest sie nie. Kein Entschlüsseln, kein Auswerten,
  kein Zwischenspeichern.
- **Nie loggen:** Geräte-Token, `.p8`-Schlüssel, Server-Geheimnis, Nutzlast. Das Log trägt nur
  `server_id` und Zähler (`senden`) sowie Fehlerarten. Ein neues `tracing`-Feld prüft, ob es einen
  dieser Werte enthält.
- **Wire deutsch und additiv:** Felder und Werte von `/v1/server`, `/v1/senden`, `/v1/status` sind
  deutsch und danach fest; neue Felder kommen nur hinzu (`Option`/Standardwert), nichts wird
  umbenannt oder entfernt, weil ältere Lifeline-Server noch sprechen. Ein `senden` mit leerer
  `nachrichten`-Liste bleibt gültig: es antwortet nach Zugang und Sperre (200/401/403) und zählt
  in keiner Grenze; ein gesperrter Lifeline-Server fragt damit nach, ob er entsperrt ist
  (LLH-2338).
- **Sperren von Hand per Unterbefehl** (`push-relais sperren|entsperren <server_id>`),
  **selbsttätig nur nach ADR-0130** (Selbstsperre bei überwiegend ungültigen Token): keine
  Verwaltungsroute, kein Schalter in der Umgebung. Wer die Datenbank ändert, ändert sie nicht von
  Hand.
- **Konfiguration nur in `src/config.rs`** (`PUSH_RELAIS_*`); die Betriebsdoku nennt jede Variable
  mit Standardwert, eine neue Variable steht dort im selben Commit.
- **Tests mit APNs-Doppel statt Apple:** die Basisadressen sind per Konfiguration austauschbar
  (`PUSH_RELAIS_APNS_BASIS_*`); Tests sprechen mit einem lokalen Doppel und nie mit
  `api.push.apple.com`.
- Limits stehen im Code und in der Betriebsdoku; eine Änderung zieht beide mit. Was Apple
  ohnehin ablehnte, weist das Relais vorher ab. Heute (ADR-0130 für die letzten vier):
  - 600 Nachrichten je Server und Minute, 10 Registrierungen je IP und Stunde, IPv6 je /56;
  - höchstens 100 Nachrichten je `senden`-Aufruf, Körper- und Feldgrenzen, Fristen;
  - insgesamt 60 Registrierungen je Stunde und 10.000 Nachrichten je Minute (429 mit
    `Retry-After`; eine Abweisung zählt in keiner Grenze);
  - Verfall: ohne Sendung 7 Tage nach der Anlage, sonst 365 Tage nach der letzten Sendung;
    gesperrte nie;
  - Selbstsperre: ab 200 Meldungen in 24 Stunden mit mindestens 90 % `token_ungueltig`; der
    Zähler lebt nur im Speicher.
- **Client-IP kommt nur aus `client_ip::client_ip`** (LLH-2080), Zwilling von
  `crates/lifeline-kern/src/extract.rs::client_ip` im Hauptpaket; beide gleich halten. Mit Liste
  (`PUSH_RELAIS_TRUSTED_PROXIES`) gilt `X-Forwarded-For` nur, wenn die Gegenstelle darin liegt,
  dann von rechts: Proxy-Einträge werden übersprungen, ein Eintrag aus `PUSH_RELAIS_CDN_PROXIES`
  genau einmal, der nächste ist der Client. Mit dem Schalter (`PUSH_RELAIS_HINTER_PROXY`) genau
  ein Proxy, der rechte Eintrag; auch hier gelten alle Headerzeilen zusammen als eine Liste
  (`xff_eintraege`), damit eine eigene Zeile des Proxys (HAProxy) zählt (LLH-2209). Was der Client links davon selbst setzt, zählt nie. Keine
  Cloudflare-Bereiche im Code: sie stehen in `docs/betrieb/push-relais.md`.
- **`senden` blockiert nie auf eine einzelne Nachricht:** nebenläufig über die HTTP/2-Verbindung,
  Frist je Anfrage an Apple und Gesamtfrist je Aufruf klar unter der Frist des Servers
  (`RELAIS_SENDEN_FRIST` in `crates/lifeline-fachmodule/src/ios_push/mod.rs`); die Ergebnisse in Eingabe-Reihenfolge.
- **Thema je Nachricht** (ADR-0111): `thema` (optional) wird `apns-topic`; ohne `thema` gilt
  `PUSH_RELAIS_BUNDLE_ID`. Erlaubt sind nur das Hauptbundle und `PUSH_RELAIS_WEITERE_BUNDLE_IDS`;
  ein fremdes Thema weist der Aufruf mit 422 ab, ohne Apple zu fragen.
