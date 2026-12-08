# Betrieb: OIDC/SSO (PocketID)

`lifeline-hub` unterstützt OIDC als **zusätzlichen** Login-Weg neben dem lokalen
Passwort-Login (LFH-41). Referenz-IdP ist PocketID; jeder OIDC-1.0-konforme
Provider mit Discovery-Endpoint funktioniert aber grundsätzlich gleich.

**Offline-first:** Der lokale Passwort-Login ist von OIDC vollständig unabhängig.
Ist PocketID nicht erreichbar (Einsatz-LAN ohne Internet, IdP down), bleibt der
Passwort-Login unverändert nutzbar — OIDC ist ein optionales Zusatzfeature, kein
Ersatz. Discovery gegen den Issuer läuft **lazy** (erst beim ersten tatsächlichen
OIDC-Login-Versuch, dann prozessweit gecacht), nicht beim Serverstart — ein
nicht erreichbarer IdP blockiert den Start also nicht.

**IdP-Ausfall im Betrieb (LFH-923):** Scheitert die Discovery, antwortet der
Server 30 s lang ohne neuen Netzversuch mit dem Fehler-Redirect auf die
Login-Seite; danach versucht es genau eine Anmeldung erneut. Gleichzeitige
Klicks teilen sich einen Abruf, und keine Anmeldung wartet länger als 2 s
darauf; bei einer langsamen Leitung kann deshalb der erste Klick nach dem
Serverstart auf der Login-Seite landen, der nächste gelingt. Ein schon geladenes, aber abgelaufenes Discovery-Dokument (TTL 1 h)
bleibt in Gebrauch, solange die Erneuerung scheitert.

## PocketID-Client anlegen

In PocketID einen neuen OIDC-Client anlegen mit:

- **Redirect-URL:** `https://<host>/api/auth/oidc/callback` (exakt dieser Pfad,
  Schema/Host je nach Deployment — siehe `docs/betrieb-tls.md` für TLS/`--bind`).
- Client-ID und Client-Secret aus PocketID notieren — beide werden unten in die
  Server-Konfiguration übernommen.

## Env-Konfiguration

| Variable | Bedeutung |
|---|---|
| `LIFELINE_OIDC_ISSUER` | Basis-URL des PocketID-Servers (Issuer, dient der Discovery). Muss `https://` sein; `http://` nur auf Loopback (`localhost`, `127.0.0.1`, `::1`) für Entwicklung und Tests. Auch alle Endpunkte aus dem Discovery-Dokument (JWKS, Token) müssen dann `https://` sein. |
| `LIFELINE_OIDC_CLIENT_ID` | Client-ID aus dem PocketID-Client. |
| `LIFELINE_OIDC_CLIENT_SECRET` | Client-Secret aus dem PocketID-Client. |
| `LIFELINE_OIDC_REDIRECT_URL` | Muss exakt der beim PocketID-Client hinterlegten Redirect-URL entsprechen (`https://<host>/api/auth/oidc/callback`). |

Das Client-Secret ist ein reines Betriebsgeheimnis: es lebt **ausschließlich in
der Prozess-Config** (Env/CLI-Flag), wird im `Debug`-Output maskiert (wie
`--admin-password`/`--karten-service-token`) und landet **nie** in der
Datenbank.

Alle vier Variablen müssen gesetzt sein, damit der OIDC-Provider erscheint/
aktiv ist: die Provider-Registry prüft beim Serverstart Issuer, Client-ID,
Client-Secret **und** Redirect-URL gemeinsam. Der "Mit PocketID anmelden"-
Button auf der Login-Seite erscheint also nur, wenn der Login-Flow auch
tatsächlich abgeschlossen werden kann — eine unvollständige Konfiguration
fällt so beim Setup auf (Button fehlt), nicht erst beim Klick.

## Verhalten: JIT-Provisionierung, Freischaltung, least privilege

Der **erste** erfolgreiche SSO-Login über PocketID legt automatisch ein
**neues, rechtearmes und inaktives** Konto an (Just-in-Time-Provisionierung):

- Matching ausschließlich über `(issuer, subject)` aus dem `id_token` — es gibt
  **kein** automatisches Verlinken an ein bestehendes lokales Konto, auch nicht
  bei identischem Benutzer-/Anzeigenamen. Kollidiert der abgeleitete
  Benutzername mit einem bereits vergebenen, wird er gesuffixt (`max-2`, `max-3`, …).
- **Das Konto wartet auf Freischaltung** (LLH-2177): Es entsteht mit
  `aktiv = 0` und bekommt keine Sitzung. Die Anmeldeseite zeigt „Das Konto ist
  angelegt und wartet auf Freischaltung durch einen Admin.“ Ein Admin schaltet
  es unter **Benutzer** über den Menüpunkt **Freischalten** frei; das steht als
  `benutzer_reaktiviert` in der Admin-Spur. Danach meldet sich die Person mit
  demselben SSO-Konto an. Ein später deaktiviertes SSO-Konto sieht beim Anmelden
  denselben Hinweis.
- Jede Person mit einem Konto beim IdP kann so ein wartendes Konto anlegen,
  aber ohne Freischaltung nichts lesen. Wer nur bestimmte Personen zulassen
  will, schaltet nur diese frei; die übrigen bleiben inaktiv stehen.
- Es gibt (in diesem Increment) **kein** Claims→Rollen-Mapping. Das neue Konto
  bekommt keine System- und keine Org-Rolle (`system_rolle = keiner`,
  `org_rolle = keine`).
- **Was ein freigeschaltetes Konto ohne Rolle liest:** keine Stammdaten der
  Organisation (LLH-2380). Die Einsatzliste bleibt leer, bis das Konto in einem
  Einsatz eine Rolle hat oder eine Org- bzw. System-Rolle bekommt. Mit einer
  Rolle gilt:
  - Personalliste (Name, Personalnummer, Telefon, Bemerkung, Qualifikationen):
    System-Admin, Führungskraft der Organisation, sonst nur Einsatzverwaltung oder
    Führungspersonal eines laufenden Einsatzes der eigenen Organisation.
  - Fahrzeuge, Material, externe Stellen und Einheiten-Vorlagen: zusätzlich
    jedes Mitglied eines Einsatzes der eigenen Organisation, auch eines
    abgeschlossenen.
- **Bestand vor LLH-2177:** SSO-Konten, die vorher entstanden sind, sind aktiv
  geblieben. Admins sollten die Benutzerliste einmal durchsehen und SSO-Konten,
  die niemand freigegeben hat, deaktivieren.
- SSO-Konten haben **kein lokales Passwort**: der Passworthash ist ein
  Sentinel-Wert, der bei jeder Passwort-Prüfung fehlschlägt — Login geht für
  diese Konten ausschließlich über PocketID.
- Wiederholte Logins mit demselben `(issuer, subject)` finden dasselbe Konto
  wieder (kein Doppel-Insert).

Admin-seitiges Verlinken eines SSO-Logins an ein bestehendes lokales Konto und
Claims→Rollen-Mapping sind bewusst nicht Teil dieses Increments (spätere
Iteration, LFH-41/LFH-275).

## Bestätigung: `auth_time` ist Pflicht (LLH-2174)

Heikle Selbstbedienungs-Aktionen, derzeit das Anlegen eines Passkeys, verlangen eine frische
Bestätigung der Sitzung (zehn Minuten Fenster, ADR-0124). Ein SSO-Konto ohne lokales Passwort
bestätigt sich über eine **Neuanmeldung beim IdP**:

- `GET /api/auth/oidc/confirm` startet dieselbe Autorisierung wie der Login, zusätzlich mit
  `prompt=login` und `max_age=0`. Der IdP muss die Person also zur Eingabe zwingen, auch wenn er
  sich an sie erinnert.
- Der Callback verlangt im ID-Token ein **`auth_time`**, das nach dem Start der Bestätigung liegt
  (60 s Uhrenabweichung). Ein IdP, der `prompt=login` übergeht und die Zeit einer früheren
  Anmeldung liefert, bestätigt nichts. Sendet der IdP kein `auth_time`, gilt die Bestätigung als
  gescheitert:
  SSO-Konten können dann **keinen Passkey anlegen**. Beim Einrichten des Clients prüfen, dass der
  IdP `auth_time` liefert und `prompt=login` und `max_age` beachtet.
- Der Callback legt weder Sitzung noch Konto an. Er verlangt dasselbe Konto wie in der Sitzung
  (`(issuer, subject)`) und leitet auf die Profilseite zurück (`?bestaetigt=1`, bei Fehlschlag
  `?bestaetigung=fehlgeschlagen`). Auch eine gewöhnliche SSO-Anmeldung zählt nur dann als
  bestätigt, wenn ihr ID-Token ein `auth_time` nach dem Start der Anmeldung trägt.
- Jede abgewiesene Bestätigung steht im Zugangsprotokoll als „Bestätigung abgewiesen“.

## Ein-/Ausschalten

OIDC ist ein Provider wie `passwort`/`dev` in der Auth-Provider-Registry und
lässt sich über denselben Admin-Toggle (Provider-Verwaltung) an-/abschalten.
Die Durchsetzung passiert **serverseitig**: `GET /api/auth/oidc/start` und
`GET /api/auth/oidc/callback` prüfen bei jedem Aufruf, ob `oidc` aktiv gelistet
ist, und lehnen andernfalls ab — ein deaktivierter Provider ist nicht nur im
Frontend ausgeblendet, sondern am Endpunkt selbst gesperrt.

Der Aussperr-Guard, der das Deaktivieren des letzten Login-Wegs für aktive
Admins verhindert, lässt `passwort` unabhängig vom OIDC-Zustand niemals
aussperren: über `oidc` allein soll der Admin-Bereich nicht erreichbar bleiben
müssen.

## SSO-Konten als Admin

Seit LFH-286 kann ein Admin ein SSO-Konto zum Admin machen. Das bleibt so
(Entscheidung 30.11.2026, LLH-2177). Ein SSO-Admin meldet sich **nur über den
IdP** an: Der Hub verlangt von ihm weder TOTP noch einen Passkey. **Den zweiten
Faktor muss deshalb der IdP erzwingen** (etwa Passkey-Pflicht in PocketID).
Wer das nicht sicherstellen kann, macht keine SSO-Konten zu Admins und
verwaltet mit einem lokalen Admin-Konto mit TOTP oder Passkey.

Grenze des Aussperr-Schutzes: Er zählt aktive Admins nach Rolle, nicht nach
Login-Weg. Ein reiner SSO-Admin zählt mit; ist der IdP nicht erreichbar oder
`oidc` abgeschaltet, kommt er nicht hinein (LFH-287). Halte deshalb immer
mindestens einen lokalen Admin.

## Manueller Smoke-Test

Der End-to-End-Flow braucht einen laufenden Server, ein erreichbares PocketID
und einen Browser und ist daher kein Teil der automatisierten Test-Suite. Der
dokumentierte Ablauf (Client-Erstellung, Login, JIT-Provisionierung,
Zweitlogin) liegt in `tests/oidc_smoke.rs` (`#[ignore]`).
