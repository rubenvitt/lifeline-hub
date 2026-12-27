---
id: ADR-0128
titel: Browserspeicher ist an die Instanz gebunden, nicht nur an die Benutzer-ID
status: ersetzt
ersetzt_durch: ADR-0179
datum: 2026-12-02
gilt_fuer:
  - crates/lifeline-fachmodule/src/instanz/identitaet.rs
  - src/routes/auth.rs
  - crates/lifeline-fachmodule/src/routen_support.rs
  - frontend/src/auth/identitaet.ts
  - frontend/src/auth/AuthContext.tsx
  - frontend/src/offline/queue.ts
  - frontend/src/offline/useOfflineSync.ts
  - frontend/src/offline/lagebildSpeicher.ts
  - frontend/src/offline/fruehereKopplung.ts
  - frontend/src/etb/entwuerfe/entwurfStore.ts
herleitung:
  - docs/superpowers/specs/2026-12-02-c7yx0mzv-speicher-an-instanz-design.md
---

# ADR-0128: Browserspeicher ist an die Instanz gebunden, nicht nur an die Benutzer-ID

## Regeln

Die Regeln für neue Speicher stehen in `frontend/src/offline/AGENTS.md`, „Instanzbindung“; hier
nur die Entscheidung:

- MUST: Die Identität eines Tabs ist (Benutzer-ID, Speicherkennung). Die Speicherkennung sind
  die ersten 32 Hex-Zeichen von SHA-256(`"lifeline-speicher\0"` ‖ `instanz_identitaet.kennung`);
  sie kommt allein aus `GET /api/auth/me`.
- MUST: Jeder Satz, den der Browser für einen Benutzer aufhebt (Warteschlange, Quittungen,
  ETB-Entwürfe, Lagebild-Kopf, Gerätekonten, Besitzermerker im Sitzungsspeicher), trägt die
  Speicherkennung, sobald sie bekannt ist.
- MUST: Gleiche Benutzer-ID mit anderer Speicherkennung ist ein anderer Benutzer
  (Benutzerkonflikt, nichts übernehmen). Fehlt die Kennung auf einer Seite, zählt die ID.
- MUST: Jede Anfrage aus der Warteschlange sendet `X-Offline-Queue-Instanz`; der Server
  antwortet bei einer anderen Kennung mit 412 und schreibt nichts. Ohne den Kopf (ältere
  Clients) gilt die bisherige Prüfung.
- MUST: Zeilen und Entwürfe ohne Kennung übernimmt nach **jeder** online bestätigten Prüfung
  ihr Benutzer, nie der Start ohne Netz (alte Tabs schreiben weiter ohne Kennung).
- MUST: Gerätekonten geben je Konto nur Zeilen ihrer Kennung (und ohne) ab, Altkonten nur Zeilen
  ohne; Zählen und Verwerfen treffen je Konto nur Zeilen seiner Kennung bzw. ohne.
- MUST NOT: Für die Kennung die Version einer IndexedDB erhöhen; das Feld hat keinen Index.
- MUST NOT: Zeilen einer fremden Instanz ohne Rückfrage löschen; sie zählen als „nicht
  zugeordnet“.

## Prüfung

```sh
verlange 'lifeline-speicher\\0' 'crates/lifeline-fachmodule/src/instanz/identitaet.rs'
verlange 'pub speicher_kennung: String' 'src/routes/auth.rs'
verlange 'x-offline-queue-instanz' 'crates/lifeline-fachmodule/src/routen_support.rs'
verlange "OFFLINE_QUEUE_INSTANZ_HEADER = 'X-Offline-Queue-Instanz'" 'frontend/src/api/client.ts'
verlange 'export function gleicheIdentitaet' 'frontend/src/auth/identitaet.ts'
verlange 'export async function queueAltbestandUebernehmen' 'frontend/src/offline/queue.ts'
verlange "openDB<OfflineDB>\('lifeline-offline', 5" 'frontend/src/offline/queue.ts'
verlange "openDB<EntwurfDB>\('lifeline-etb-entwuerfe', 2" 'frontend/src/etb/entwuerfe/entwurfStore.ts'
```

## Kontext

`benutzer.id` ist nur je Datenbank eindeutig (ADR-0018 bleibt unverändert). Mehrere Instanzen
unter derselben Origin (mehrere ELW unter `elw.local`) teilen sich den Browserspeicher, und eine
neu aufgesetzte Datenbank vergibt dieselben IDs wieder. Vormerkungen von Benutzer 3 an Instanz A
gingen dann als Benutzer 3 an Instanz B. Die Kennung ist aus der Kopplungsidentität abgeleitet,
damit eine Wiederherstellung aus der Sicherung sie behält und die Kennung selbst nicht hinausgeht.

## Konsequenzen

Nach einer Wiederherstellung senden Tablets ihre Vormerkungen nach. Eine Kopie der Datenbank,
die als zweite Instanz läuft, trägt dieselbe Kennung wie das Original und braucht eine neue
Identität. Restrisiko: Meldet sich eine ID zuerst an einer fremden Instanz an, übernimmt diese
den Altbestand ohne Kennung; ebenso trennt die Kennung keine ID-Neuvergabe innerhalb einer
Datenbank (Folge: eine UUID je Konto).

Grenzen: Ein Tab mit altem Bundle sendet ohne `X-Offline-Queue-Instanz`; der Server lässt das
absichtlich durch (Abwärtskompatibilität), Restrisiko bis alle Tabs neu geladen sind. Kennt ein
Tab die Kennung nicht (Start ohne Netz aus einem Altkopf), gelten Zeilen und Entwürfe ohne
Kennung als eigen; eine fremde Instanz antwortet ohnehin mit 401 (Sitzung an die DB gebunden).
