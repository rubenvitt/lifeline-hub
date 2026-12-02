# Betrieb: WebAuthn/Passkeys

`lifeline-hub` unterstützt app-eigene Passkeys (WebAuthn) als **zusätzlichen**,
passwortlosen Login-Weg neben dem lokalen Passwort-Login und OIDC (LFH-275,
Increment 4). Ein Passkey wird an ein **bestehendes** Konto gebunden — die
Registrierung erfordert einen bereits eingeloggten Nutzer mit frisch bestätigter Sitzung (Profil-Seite), es
gibt **kein** Self-Signup über WebAuthn. Der lokale Passwort-Login und OIDC
bleiben davon unberührt und funktionieren unverändert weiter.

## Kritische Voraussetzung: `rp_id` muss ein Hostname sein, keine IP

WebAuthn funktioniert grundsätzlich nicht über `https://<IP>` — die
Relying-Party-ID (`rp_id`) muss ein Hostname sein, `WebauthnBuilder` verlangt,
dass `rp_id` eine effektive Domain der `rp_origin` ist (bei einer
IP-Origin gibt es keine Domain, der Bau scheitert). Ein LAN-Deployment
braucht deshalb zwingend:

1. **Einen Hostnamen** für den Server — mDNS (z.B. `elw.local`) oder echtes
   DNS.
2. **Ein TLS-Zertifikat, das diesen Hostnamen abdeckt** — Server mit
   `--tls-hostname <host>` starten (siehe `docs/betrieb-tls.md`). Der
   Zertifikats-Cache ist SAN-aware: ändert sich der Hostname, wird das Cert
   automatisch neu erzeugt statt ein Cert mit fehlendem SAN weiterzuverwenden.
3. **Einen sicheren Browser-Kontext** (vertrauenswürdiges HTTPS) — Browser
   erlauben WebAuthn nur in einem als sicher eingestuften Kontext. Bei einem
   selbst erzeugten Zertifikat (mkcert/rcgen) muss dessen Root-CA auf jedem
   Gerät ausgerollt sein, das Passkeys nutzen soll (siehe
   `docs/betrieb-tls.md`, Abschnitt "LAN-Tablets/weitere Geräte") — sonst
   bekommt der Browser eine Zertifikatswarnung und WebAuthn bleibt gesperrt.

**Mehrere Instanzen unter demselben Hostnamen** (etwa jedes ELW als `elw.local`): Der
Authenticator ordnet Passkeys dem Hostnamen (`rp_id`) zu, nicht der Instanz. Gelten kann ein
Passkey trotzdem nur an der Instanz, an der er angelegt wurde; an jeder weiteren legt die Person
einen eigenen an. Der übrige Browserspeicher der App ist an die Instanz gebunden (LLH-2205,
[ADR-0128](architektur/entscheidungen/ADR-0128-browserspeicher-ist-an-die-instanz-gebunden.md)).

Fehlt eine dieser drei Voraussetzungen, ist der Provider entweder gar nicht
gelistet (siehe unten) oder der Browser verweigert `navigator.credentials`.

## Env-Konfiguration

| Variable | Bedeutung |
|---|---|
| `LIFELINE_WEBAUTHN_RP_ID` | Hostname der Relying Party, z.B. `elw.local`. Muss eine effektive Domain von `LIFELINE_WEBAUTHN_RP_ORIGIN` sein — KEINE IP. |
| `LIFELINE_WEBAUTHN_RP_ORIGIN` | Vollständige Origin-URL, z.B. `https://elw.local:8443`. |

Beide Variablen müssen gesetzt sein. Der Server versucht beim Start eager
`WebauthnBuilder::new(rp_id, &rp_origin)?.build()?` — nur wenn das gelingt,
wird der Passkey-Provider in der Auth-Provider-Registry gelistet und ist
nutzbar. Fehlt eine der beiden Variablen, ist der Bau fehlerhaft (z.B.
IP-basierte `rp_id`, `rp_id`/`rp_origin`-Mismatch, kaputte URL), oder scheitert
er sonst irgendwie, wird das nur als Warnung geloggt — der Server startet
trotzdem, aber **ohne** Passkey-Button (kein Fake-Button, der erst beim Klick
als Fehlkonfiguration auffällt), und der bestehende Passwort-/OIDC-Login
bleibt unverändert nutzbar.

## Flow: Bestätigen, registrieren, dann passwortlos anmelden

Einen Passkey legt nur an, wer die Sitzung **in den letzten zehn Minuten bestätigt** hat
(LLH-2174, ADR-0124). Eine frische Anmeldung mit Passwort, Passwort und Code, Passkey oder SSO mit
frischem `auth_time` gilt schon als Bestätigung. Sitzungen aus dem App-Code der Mac- oder iOS-App
und gekoppelte Geräte gelten beim Anlegen nie als bestätigt. `register/start` antwortet sonst
422 mit `grund: "bestaetigung_noetig"`.

1. Mit einem bestehenden Konto einloggen (Passwort oder OIDC; Passkey-Registrierung ist kein
   eigener Login-Weg).
2. Im Profil unter „Sicherheit“, „Passkey“ „Passkey hinzufügen“ wählen. Ist die Sitzung nicht
   bestätigt, fragt der Dialog zuerst nach der Bestätigung: Passwort (und Code bei aktivem zweitem
   Faktor), „Mit vorhandenem Passkey bestätigen“ oder „Bei der Organisation neu anmelden“. Admins
   unter Passkey-Pflicht (ADR-0016) bestätigen sich nie per Passwort.
3. Im zweiten Schritt die „Bezeichnung“ prüfen (Vorgabe „Passkey vom <Datum>“) und „Passkey
   anlegen“ wählen. Das löst `navigator.credentials.create()` aus; der Browser fragt den
   Authenticator ab (Plattform wie Touch ID/Windows Hello oder Roaming wie ein Sicherheitsschlüssel).
4. Ausloggen.
5. Auf der Login-Seite den Benutzernamen eingeben und „Mit Passkey anmelden“ klicken. Das löst
   `navigator.credentials.get()` aus, ohne Passwort. Die Anmeldung schreibt „zuletzt benutzt“.

### Passkeys sehen und entfernen

- Jede Person sieht ihre Passkeys im Profil (Bezeichnung, angelegt, zuletzt benutzt) und entfernt
  sie dort ohne Bestätigung. Das vorab gesetzte Häkchen „Auch alle anderen Anmeldungen beenden“
  beendet alle anderen Anmeldungen der Person.
- Ein System-Admin sieht in der Benutzerverwaltung die Anzahl je Konto und entfernt über
  „Passkeys …“ einzelne oder alle Passkeys; mit dem Häkchen enden alle Anmeldungen des Kontos.
- Unter Passkey-Pflicht lässt sich der **letzte** Passkey nicht entfernen (422
  `letzter_passkey_unter_pflicht`). Ausweg: im Profil erst einen neuen Passkey anlegen, in der
  Benutzerverwaltung „Einmalpasswort vergeben“ (entfernt die Passkeys und ersetzt das Passwort).
- „ELW verloren“ entfernt die Passkeys der betroffenen Konten, außer dem des handelnden Admins.
- Das Zugangsprotokoll führt „Passkey registriert“, „Passkey entfernt“, „Bestätigung abgewiesen“
  und bei Admins „Passkeys entfernt“.

Damit dieser Flow auf weiteren Geräten (Tablets im Einsatz-LAN) funktioniert,
muss deren Browser dem Server-Zertifikat vertrauen — den mkcert-Root-CA-Rollout
aus `docs/betrieb-tls.md` durchführen, bevor dort Passkeys registriert/genutzt
werden. Für SSO-Konten gilt zusätzlich `docs/betrieb-oidc.md`, Abschnitt „Bestätigung“.

## Build-Hinweis: eingebackenes OpenSSL

`webauthn-rs` zieht OpenSSL in den Graphen, abweichend vom sonst pure-Rust/rustls-Ansatz des
Projekts. Seit LFH-522 wird es aus Quelle mitkompiliert und statisch eingelinkt (`openssl` mit
Feature `vendored` in `Cargo.toml`): Der Build braucht Perl und einen C-Compiler, der Zielrechner
braucht kein OpenSSL. Eine Sicherheitslücke in OpenSSL schließt nur ein neuer Build. Details
stehen in `docs/betrieb/packaging.md`, Abschnitt „Eingebackenes OpenSSL“.

## Manueller Smoke-Test

Der End-to-End-Flow braucht einen laufenden HTTPS-Server unter einem
Hostnamen, einen Browser und einen echten Authenticator und ist daher kein
Teil der automatisierten Test-Suite. Der dokumentierte Ablauf (Bestätigung,
Registrierung, Logout, passwortloser Login, Counter/Clone-Check, Entfernen) liegt in
`tests/webauthn_smoke.rs` (`#[ignore]`).
