# Passkey nur nach erneuter Bestätigung; Passkeys sehen und entfernen (LLH-2174)

Zunder: https://zunder.rubeen.dev/#/aufgabe/oz07v00moxbq1qs2lqzqf97i

Security-Review 29.11.2026, Funde **AUTH-01** (hoch) und **AUTH-07** (niedrig).

## Warum

Wer kurz eine fremde Sitzung in der Hand hat, legt heute in rund 20 Sekunden einen eigenen
Passkey an das Konto: das unbeaufsichtigte Tablet im Fükw, ein entwendetes Gerät, ein Skript
in der Origin oder eine Anmeldung mit Zugangsdaten eines verlorenen ELW, bevor jemand „ELW
verloren“ drückt. `POST /api/auth/webauthn/register/start` und `…/finish` verlangen nur
`CurrentUser`. Der Passkey meldet danach ohne Passwort und ohne zweiten Faktor an und überlebt
Passwortwechsel, „alle Sitzungen beenden“, TOTP-Reset, Einmalpasswort (außer unter
Passkey-Pflicht), Deaktivieren und „ELW verloren“. Niemand sieht ihn: keine Route listet oder
löscht Passkeys, kein Protokoll nennt sie.

AUTH-07: `register/start` ist ungedrosselt und füllt denselben Zeremonie-Speicher wie die
Anmeldung (10.000 Einträge, 5 min). Rund 34 Anfragen je Sekunde halten ihn voll; Passkey-
Anmeldungen antworten dann 503, unter Passkey-Pflicht (ADR-0016) kommen Admins nicht hinein.

## Ziele

- Einen Passkey legt nur an, wer sich in den letzten zehn Minuten frisch bestätigt hat, mit
  einem Faktor, den der Angreifer am liegengelassenen Gerät nicht hat.
- Jede Person sieht ihre Passkeys im Profil (Bezeichnung, angelegt, zuletzt benutzt) und
  entfernt sie dort.
- Der Admin sieht die Anzahl je Konto und entfernt einzelne oder alle (Admin-Spur).
- Anlegen und Entfernen stehen im Zugangsprotokoll.
- „ELW verloren“ nimmt den betroffenen Konten auch die Passkeys.
- Registrierungsstarts einer Person verdrängen keine Anmeldezeremonien anderer.

## Nicht-Ziele

- Andere Selbstbedienungs-Aktionen (Passwortwechsel, TOTP-Einrichtung, App-Code) auf das neue
  Bestätigungsfenster umstellen. Der Mechanismus ist wiederverwendbar gebaut, umgestellt wird
  hier nur die Passkey-Registrierung. Passwortwechsel und TOTP-Einrichtung verlangen ihr
  Passwort weiter im Request wie heute.
- Passkey-Pflicht, Anmeldung per Passkey und discoverable Login ändern. Sie bleiben, nur
  `zuletzt_benutzt_at` wird zusätzlich geschrieben.
- Das Entfernen der eigenen Passkeys hinter eine Bestätigung legen (abgestimmt, Punkt 3).

## Anti-Ziele

- Eine Bestätigung, die ein IdP still durchwinkt: Ein SSO-Konto, dessen Anbieter sich an die
  Person erinnert, darf sich am liegengelassenen Tablet nicht ohne Eingabe bestätigen.
- Ein Admin, der sich mit „ELW verloren“ selbst aussperrt.
- Eine App-Code- oder Gerätesitzung, die als bestätigt gilt, weil die ausstellende es war.

## Abgestimmte Entscheidungen (Phase-1-Checkpoint, 30.11.2026)

1. Bestätigung als **Fenster von zehn Minuten an der Sitzung**. Eine frische interaktive
   Anmeldung zählt als Bestätigung; sonst bestätigt man sich mit Passwort (plus Code bei aktivem
   zweiten Faktor), mit einem vorhandenen Passkey oder über SSO. App-Code- und Gerätesitzungen
   gelten bei ihrer Entstehung nie als bestätigt; bestätigen kann man sie danach wie jede andere
   Sitzung (Gerätekonten haben kein Profil, in der macOS-Hülle sperrt `huelleSperrtPasskey()`
   das Anlegen schon heute).
2. **SSO-only-Konten** bestätigen sich durch eine Neuanmeldung beim IdP mit erzwungener Eingabe;
   der Server prüft `auth_time` im ID-Token.
3. **Eigene Passkeys entfernen** geht ohne Bestätigung.
4. **Einmalpasswort und TOTP-Reset** lassen Passkeys stehen (unter Passkey-Pflicht entfernt das
   Einmalpasswort sie weiter wie heute). Der Admin bekommt die Anzahl in der Benutzerliste und
   eine eigene Aktion „Passkeys …“.
5. **„ELW verloren“** entfernt die Passkeys aller betroffenen Konten außer dem des handelnden
   Admins.
6. **Bezeichnung** optional beim Anlegen, Vorgabe „Passkey vom <Datum>“; **zuletzt benutzt**
   wird bei jeder Anmeldung mit dem Passkey geschrieben.

Nach dem Gegenlesen (30.11.2026):

7. **Letzter Passkey unter Passkey-Pflicht** lässt sich weder im Profil noch durch einen Admin
   entfernen (einzeln oder „alle“), sonst öffnete sich der Passwort-Login mit dem Hash, der auf
   einem ELW liegt. Das Profil sagt „Lege erst einen neuen Passkey an“, die Benutzerverwaltung
   verweist auf „Einmalpasswort vergeben“ (entfernt die Passkeys und ersetzt das Passwort in
   einem Schritt, wie heute).
8. **Anmeldungen beim Entfernen:** Der Dialog trägt ein vorab gesetztes Häkchen „Auch alle
   anderen Anmeldungen beenden“. Im Profil enden alle anderen Sitzungen der Person (die eigene
   bleibt), beim Admin alle Sitzungen des Kontos.

## Ansätze

1. **Bestätigungsfenster an der Sitzung (gewählt).** Die Sitzung trägt `bestaetigt_at`. Eine
   interaktive Anmeldung setzt es beim Anlegen, eigene Bestätigungsrouten setzen es später.
   `register/start` prüft nur das Fenster. Alle drei Kontoarten (Passwort, nur Passkey, nur SSO)
   gehen denselben Weg; der Mechanismus taugt für weitere heikle Aktionen.
2. **Nachweis im Request (verworfen).** `register/start` nimmt Passwort und Code im Body wie
   `totp/enroll/start`. Für Konten ohne Passwort bräuchte jede Art einen eigenen Sonderweg im
   selben Handler, und SSO ginge nicht ohne Weiterleitung mitten in der Zeremonie.
3. **Nur „Sitzung jünger als zehn Minuten“ (verworfen).** Ohne eigene Bestätigungsrouten müsste
   man sich ab- und neu anmelden; ein IdP mit Gedächtnis machte daraus eine stille Neuanmeldung.

## Entwurf

### Datenmodell (eine Migration)

- `session.bestaetigt_at TEXT` (UTC nach `zeit::FORMAT`, NULL = nie bestätigt).
- `webauthn_credential.zuletzt_benutzt_at TEXT`. Die vorhandene Spalte `label` trägt die
  Bezeichnung, `erstellt_at` das Anlagedatum.
- `auth_audit`-CHECK um `passkey_registriert`, `passkey_entfernt` und `bestaetigung_abgewiesen`
  (Tabellenumbau nach `migrations/AGENTS.md`).
- `admin_audit`-CHECK um `passkeys_entfernt` (Umbau nach Muster der letzten
  `admin_audit`-Migration). Die Angabe `passkeys_entfernt` in `ZugangsAngaben` gibt es schon.
- Die Stammdaten-Trigger an `webauthn_credential` (0306) bleiben: ein entfernter Passkey ändert
  das Konto für die Verteilung wie heute.

### Bestätigungsfenster (Backend, `src/auth/`)

- Neues Modul `auth::bestaetigung`: `FENSTER = 10 min`, `ist_bestaetigt(pool, kennung)`,
  `bestaetigen(pool, kennung)` (setzt `bestaetigt_at = jetzt` für genau diese Sitzung).
- `session::anlegen` setzt `bestaetigt_at = jetzt` für die Wege `passwort`, `totp`, `webauthn`
  und `dev`. Bei `oidc` nur, wenn der Aufrufer eine frische Anmeldung meldet (s. SSO). Nie bei
  `systembrowser` (App-Code) und nie in `anlegen_geraet`.
- **Passwortweg** `POST /api/auth/confirm` `{ password, code? }`: Passwort über
  `pruefe_eigenes_passwort` (gedrosselt, dieselbe Sperre je Quelle). Bei aktivem zweiten
  Faktor ist `code` Pflicht und läuft über `totp::schutz::schritt_annehmen` (Replay-Schutz,
  Fehlversuchssperre). Erfolg: `bestaetigen` der aktuellen Sitzung, 204. Falsches Passwort oder
  falscher Code: 422 und `auth_audit` `bestaetigung_abgewiesen`. Fehlt der Code bei aktivem
  Faktor: 422 mit `grund: "code_noetig"`. SSO-only- und „kein lokales“-Konten: 422.
  Abgeschalteter Passwort-Provider: 403 wie beim Passwortwechsel. **Unter Passkey-Pflicht**
  (ADR-0016) ruft die Route nach der Passwortprüfung `check_passkey_pflicht` wie der Login
  (403 „Admins melden sich hier per Passkey an.“): Passwort-Hash und TOTP-Geheimnis dieser
  Admins liegen auf einem ELW, sie bestätigen sich nur per Passkey oder SSO. `methods` nennt
  `password` für sie nicht (meine Wahl, folgt aus dem Anti-Ziel).
- **Passkeyweg** `POST /api/auth/confirm/passkey/start` und `…/finish`: eine
  benutzergebundene Assertion über die eigenen Passkeys (`start_passkey_authentication`).
  Der Zustand liegt als neue Variante `CeremonyZustand::Bestaetigung` im Zeremonie-Speicher,
  mit `einfuegen_ersetzend` unter einem Schlüssel je Person (s. AUTH-07). `finish` prüft, dass
  der Passkey dem angemeldeten Konto gehört, schreibt Counter und `zuletzt_benutzt_at` zurück
  und bestätigt die aktuelle Sitzung. Jede Abweisung: 422 und `bestaetigung_abgewiesen`. Ohne
  Passkeys am Konto: 422.
- **SSO-Weg** `GET /api/auth/oidc/confirm?von=<pfad>` (angemeldet): baut die Autorisierungs-URL
  wie `oidc_start`, zusätzlich mit `prompt=login` und `max_age=0`. Der `StateEintrag` bekommt
  ein optionales Feld `bestaetigung: Option<(benutzer_id, sitzungskennung)>`. Der Callback
  erkennt den Eintrag daran und
  - legt **keine** Sitzung und kein Konto an (keine JIT-Provisionierung),
  - löst `(issuer, subject)` auf und verlangt dasselbe Konto wie in der Sitzung,
  - verlangt `auth_time` im ID-Token, höchstens fünf Minuten alt (fehlt es, gilt die
    Bestätigung als gescheitert: ein IdP, der `max_age` ignoriert, beweist nichts),
  - bestätigt die genannte Sitzung und leitet auf `von` zurück, mit `?bestaetigt=1` bzw. bei
    Fehlschlag auf `von` mit `?bestaetigung=fehlgeschlagen` (Top-Level-Navigation, kein JSON).
  Eine gewöhnliche OIDC-Anmeldung gilt nur dann als bestätigt, wenn ihr ID-Token ebenfalls ein
  `auth_time` von höchstens fünf Minuten trägt.
- **Lesen** `GET /api/auth/confirm` liefert `{ confirmed_until, methods, code_required }`:
  bis wann die aktuelle Sitzung bestätigt ist (oder `null`) und welche Wege das Konto hat
  (`password` nur bei nutzbarem lokalem Passwort und aktivem Provider, `passkey` bei mindestens
  einem Passkey und aktivem `webauthn`, `sso` bei OIDC-Bindung und aktivem Provider). Die
  Oberfläche zeigt danach den passenden Dialog.

### Passkey-Registrierung

- `register/start` nimmt optional `{ label }` (getrimmt, höchstens 80 Zeichen, leer = Vorgabe
  „Passkey vom <Datum in der Anzeigezone>“, vom Client gesetzt, damit der Server nicht in der
  Rechnerzone rechnet). Ist die Sitzung nicht im Fenster: **422 mit
  `grund: "bestaetigung_noetig"`** (die Sitzung ist gültig, also kein 401; kein 403, denn das
  Frontend trennt 403 als Rechtefrage).
- **AUTH-07:** Der Zustand liegt mit `einfuegen_ersetzend` unter `reg:<benutzer_id>`; das
  Cookie trägt weiter einen zufälligen Schlüssel, der Speicher bildet Person → (Schlüssel,
  Zustand, Bezeichnung) ab. `finish` verlangt, dass Cookie-Schlüssel und Person passen. Ein
  neuer Start derselben Person ersetzt den alten Eintrag. Zusammen mit dem Fenster kann eine
  Person den Speicher nicht mehr füllen.
- `finish` prüft das Fenster nicht erneut: Der Zustand stammt aus einem bestätigten Start und
  lebt höchstens fünf Minuten. `finish` speichert Bezeichnung und schreibt `auth_audit`
  `passkey_registriert`.

### Passkeys sehen und entfernen

- `GET /api/auth/passkeys` → `[{ id, label, created_at, last_used_at }]` (neuer Typ
  `PasskeyAnzeige`, englische Wire-Felder).
- `DELETE /api/auth/passkeys/{passkey_id}?end_sessions=true|false` → 200 mit der Zahl beendeter
  Sitzungen, ohne Bestätigung. Fremde oder unbekannte ID: 404. Mit `end_sessions` enden in
  derselben Transaktion alle anderen Sitzungen der Person (`session::beenden` wie „Alle anderen
  beenden“, Meldung an `live.melde_sitzung_ende`). Schreibt `auth_audit` `passkey_entfernt`.
- Admin: `GET /api/users/{id}/passkeys`, `DELETE /api/users/{id}/passkeys/{passkey_id}` und
  `DELETE /api/users/{id}/passkeys` (alle), je mit `end_sessions` (dann alle Sitzungen des
  Kontos, `session::alle_loeschen`). `AdminUser`, Org-Grenze über `ziel_laden`. Schreibt
  `admin_audit` `passkeys_entfernt` mit `passkeys_entfernt: n` und der Zahl beendeter Sitzungen.
- **Passkey-Pflicht:** Gilt für das Konto `is_passkey_pflichtig` und bliebe nach dem Löschen kein
  Passkey übrig, antworten beide Wege 422 mit `grund: "letzter_passkey_unter_pflicht"` und
  ändern nichts (Prüfung und Löschen in einer Transaktion). Der Text nennt den Ausweg:
  im Profil „Lege erst einen neuen Passkey an.“, beim Admin „Vergib ein Einmalpasswort; es
  entfernt die Passkeys und ersetzt das Passwort.“
- `BenutzerAnzeige` bekommt `passkey_anzahl` (deutsches Wire-Feld, folgt dem Typ).
- `zuletzt_benutzt_at` schreiben alle drei Assertion-Wege: benutzergebundene Anmeldung,
  discoverable Anmeldung, Bestätigung per Passkey (in `storage::aktualisiere_counter`).

### Einmalpasswort, TOTP-Reset, „ELW verloren“

- Einmalpasswort und TOTP-Reset: unverändert (Punkt 4).
- „ELW verloren“ (`routes/instanz.rs`, `elw_verloren`): in derselben Transaktion
  `DELETE FROM webauthn_credential WHERE benutzer_id = ?` für jedes betroffene Konto außer
  `admin.id`. Die Anzahl entfernter Passkeys kommt in die Angaben des Admin-Spur-Eintrags.

### Oberfläche

- **Profil, Abschnitt „Passkey“** (`pages/ProfilPage.tsx`): eine Liste der eigenen Passkeys nach
  dem Muster `auth/SitzungsListe.tsx` (Bezeichnung, „angelegt am“, „zuletzt benutzt“ oder
  „noch nie benutzt“), je Zeile „Entfernen“ mit Rückfrage (unumkehrbar, Muster des
  TOTP-Reset-Dialogs) samt vorab gesetztem Häkchen „Auch alle anderen Anmeldungen beenden“.
  Darunter „Passkey hinzufügen“. Den Grund `letzter_passkey_unter_pflicht` zeigt der Dialog als
  Text, ohne zu schließen.
- **„Passkey hinzufügen“** öffnet einen Dialog in zwei Schritten:
  1. *Bestätigen*, nur wenn `confirmed_until` fehlt oder abgelaufen ist: je nach `methods`
     Passwort (und Code), „Mit vorhandenem Passkey bestätigen“ oder „Bei <Anbieter> neu
     anmelden“ (Weiterleitung, Rückkehr auf `/profil`, das den Dialog dann bei Schritt 2
     öffnet).
  2. *Anlegen*: Feld „Bezeichnung“ (Vorgabe vorbelegt) und Knopf „Passkey anlegen“, der
     `register/start`, `startRegistration` und `finish` ausführt.
  Die beiden Schritte sind getrennte Klicks, weil Browser (vor allem Safari) eine
  WebAuthn-Zeremonie nur nach einer frischen Nutzergeste zulassen und nach einer Bestätigung per
  Passkey sonst zwei Zeremonien an einer Geste hingen. Antwortet `register/start` trotzdem mit
  `bestaetigung_noetig` (Fenster während des Dialogs abgelaufen), springt der Dialog zurück auf
  Schritt 1.
- **Benutzerverwaltung** (`pages/BenutzerPage.tsx`): Im Zeilenmenü „Passkeys …“, wenn
  `passkey_anzahl > 0`. Es öffnet eine Liste wie „Anmeldungen“ mit „Entfernen“ je Zeile und
  „Alle entfernen“. Die Anzahl steht als kleiner Hinweis in der Namensspalte.
- **Zugangsprotokoll:** Texte für die drei neuen Ereignisse und die neue Admin-Aktion.
- Query-Keys nach `frontend/AGENTS.md`, „Query-Key-Registry“ (`passkeysEigene`,
  `passkeysVon(id)`, `bestaetigung`), Einordnung live/nicht live und `LAGEBILD_OFFLINE`.

### Regeln und Doku

- **Neue Regel** (E2): „Eine heikle Selbstbedienungs-Aktion, die einen dauerhaften Zugang
  anlegt, verlangt das Bestätigungsfenster der Sitzung“ → `frontend/src/auth/AGENTS.md`
  (Client und Server) und eine ADR, die ADR-0016 um das Fenster und „ELW verloren“ ergänzt
  (meine Wahl; Nummer nach `docs/architektur/AGENTS.md`).
- `docs/betrieb-webauthn.md` (Ablauf, Bestätigung, Smoke-Test), `docs/betrieb-oidc.md`
  (Bestätigung per `prompt=login`/`auth_time`, was der IdP dafür können muss),
  `docs/anwender/kapitel/profil-sicherheit.md` (neuer Ablauf „Einen Passkey hinzufügen und
  entfernen“), `benutzer.md` (Passkeys eines Kontos entfernen), `zugangsprotokoll.md`,
  `instanzkopplung.md` („ELW verloren“ nimmt auch Passkeys).
- Typ-Codegen neu erzeugen, beide Dateien mitcommitten.

## Tests (je Akzeptanzkriterium, rot ohne den Fix)

- `register/start` ohne Bestätigung: 422 `bestaetigung_noetig`; nach `POST /api/auth/confirm`:
  200. Sitzung aus App-Code-Einlösung: nicht bestätigt. Fenster nach zehn Minuten abgelaufen
  (Zeit über `bestaetigt_at` in der DB zurückgesetzt).
- Bestätigung mit falschem Passwort, fehlendem und falschem Code: 422, `bestaetigung_abgewiesen`
  im Protokoll, Sperre je Quelle greift.
- Bestätigung per Passkey eines anderen Kontos scheitert.
- OIDC-Bestätigung: Callback mit anderem Subject, ohne `auth_time` und mit altem `auth_time`
  scheitert; passend bestätigt die Sitzung und legt keine neue an (Fake-IdP der bestehenden
  OIDC-Tests).
- Passkey erscheint in der Liste, lässt sich entfernen, danach scheitert die Anmeldung mit ihm;
  fremde ID: 404. Admin entfernt einzeln und alle, Admin-Spur-Eintrag, Org-Grenze (404).
- Mit `end_sessions` enden die anderen Sitzungen (Profil) bzw. alle Sitzungen (Admin), ohne
  bleiben sie.
- Unter Passkey-Pflicht: letzten Passkey entfernen scheitert mit 422 (Profil und Admin, einzeln
  und alle), der Passkey bleibt; mit einem zweiten Passkey geht das Entfernen des ersten.
- Bestätigung per Passwort unter Passkey-Pflicht: 403.
- „ELW verloren“: Passkeys der betroffenen Konten weg, der des handelnden Admins bleibt.
- AUTH-07: Viele Starts derselben Person belegen einen Speicherplatz; eine Anmeldezeremonie
  einer anderen Person startet danach.
- Frontend (vitest): Dialog zeigt den passenden Bestätigungsweg, springt bei
  `bestaetigung_noetig` zurück, Liste mit Entfernen; Benutzerliste zeigt Anzahl und Aktion.

## Dem Umsetzer überlassen

- Genaue Namen der Rust-Funktionen und Module, Aufteilung der neuen Routen auf Dateien.
- Ob `bestaetigt_at` als Zeitpunkt oder als Ablauf (`bestaetigt_bis`) gespeichert wird.
- Wortlaut der Texte, sofern die Bedienlogik oben gilt.
