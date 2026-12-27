# Sitzung über mehrere Tabs — Regeln

Gilt für `frontend/src/auth/`, `api/client.ts` (Schreibwege) und die Server-Gegenstücke
(`CurrentUser`, `POST /api/auth/logout`); ergänzt `frontend/AGENTS.md`. Pfade relativ zu
`frontend/src/`.

Herleitung: `openspec/changes/archive/2026-09-29-lfh-387-auth-zustand-tabuebergreifend/design.md`. Das Cookie gilt
originweit, der Benutzer steht pro Tab — **der Server ist die Wahrheit, der Kanal nur Komfort.**

- Jede schreibende Anfrage trägt `X-Erwarteter-Benutzer-Id` (`apiSend`/`apiUpload`,
  `setzeErwartetenBenutzer` synchron mit `benutzer` im `AuthProvider`); `CurrentUser` lehnt eine
  abweichende Kennung mit **412** ab (`SitzungsBenutzerMismatch`), erst nach der Sitzung (tot =
  401). Kein anderer Schreibweg (`api/schreibwege.guard.test.ts`). Nachweis
  `tests/sitzung_benutzerwechsel.rs`, `e2e/sitzung-mehrere-tabs.spec.ts`.
- `POST /api/auth/logout` mit fremder Kennung → 412, Sitzung bleibt; `logout()` liefert dann
  `false` und meldet nicht ab. Die Sitzungswache meldet nach 401 nie über den Server ab — ein
  Server-Logout träfe eine inzwischen neue Sitzung; im Betrieb unterbricht sie (unten), sonst
  meldet sie **nur lokal** ab (`abmeldenLokal`).
- Scheitert die Server-Abmeldung sonst (Netz, 5xx, 403), meldet `logout()` trotzdem lokal ab und
  hat die Sitzung schon **vor dem Serverruf** als aufgegeben gemerkt (`beginneAbmeldung` in
  `auth/abmeldungOffen.ts`, LLH-1535; Erfolg oder 412 vergisst genau diesen Vorgang): Benutzer-id
  plus öffentliche Sitzungskennung aus `/me` (`MeAntwort.sitzung`). Prüfung und Erstladen
  übernehmen diese Sitzung nicht (ein Tab, der sie noch zeigt, meldet ab) und holen die Abmeldung
  nach. Jede neue Anmeldung hat eine neue Kennung und wird normal übernommen. Das Nachholen nennt
  Benutzer und Sitzung, die es bei `/me` gesehen hat (`X-Erwartete-Sitzung`); gehört das Cookie
  inzwischen einer neuen Sitzung, antwortet der Server 412 und beendet nichts; der Merker fällt
  dann nur, wenn er genau diese Sitzung nennt. Ohne Kennung kein Nachholruf. Eine `/me`-Antwort
  vergisst nur den Merker, der beim Absenden stand (`offenerVorgang` →
  `vergissOffeneAbmeldungSeit`), nie einen, den eine Abmeldung währenddessen gesetzt hat.
- Jede 412 und jede 403 auf eine **lesende** Anfrage stößt `lfh:benutzer-pruefen` an (403:
  Leseanfragen sind nicht gebunden und laufen nach einem Wechsel unter der fremden Sitzung,
  LLH-1360; nur mit angezeigtem Benutzer, ausgenommen `/me` selbst, sonst Schleife), der
  Provider prüft per `/me` (auch auf Kanalmeldung `auth/authKanal.ts` und Sichtbarkeit;
  Generationszähler verwirft veraltete Antworten); fremder Benutzer → `BenutzerKonfliktDialog`
  (eine Aktion, nicht schließbar). Ein Kanalobjekt je Tab (kein Selbst-Echo). **Der Konflikt
  wird per Neuladen gelöst, nie im laufenden Baum** — sonst speicherte eine noch montierte Seite
  von A ihren Entwurf mit der Kennung von B. Offline-Abgleich ruht im Konflikt (`abgleichFuer`).

## Sitzung beendet im Betrieb (LLH-1770)

Herleitung: `docs/superpowers/specs/2026-11-20-fwmtnftn-sitzung-beendet-dialog-design.md`.

- **Eine 401 im Betrieb unterbricht, statt abzumelden** (`unterbrechen()` im `AuthProvider`,
  aufgerufen von Sitzungswache und Prüfung): Der Benutzer bleibt gesetzt, die Seite bleibt
  montiert, und `SitzungBeendetDialog` legt die Anmeldung darüber. Ausgenommen: gekoppeltes Gerät
  (LFH-892), kein Benutzer, angekündigtes Abmelden aus einem anderen Tab, 401 auf das erste `/me`
  beim Start — dort gilt der bisherige Ausgang. Eine ohne Server gestartete Sitzung (LFH-780)
  zählt als Betrieb.
- **Die Abdeckung ist undurchsichtig** (`--lfh-grund`) und liegt über jedem Overlay der Seite;
  der Dialog ist nicht schließbar. **Auch im Druck** (LLH-2206): Die Maske ist ein Hintergrund und
  fehlt ohne „Hintergrundgrafiken“. Wer `VERDECKT` setzt, ruft deshalb `useSeiteVerdeckt`
  (`auth/BenutzerKonfliktDialog.tsx`; „Sitzung beendet“ immer, der Konfliktdialog nur
  `ausUnterbrechung`); das Merkmal `data-lfh-verdeckt` an `<html>` (gezählt, fällt mit dem
  letzten Dialog) lässt `druck/druck.css` App, Druckwurzel und jedes andere Portal ausblenden, nur
  der Dialog druckt. Nachweis `e2e/sitzung-beendet-dialog.spec.ts`.
- **Leseanfragen warten** an der Sitzungssperre (`auth/sitzungsSperre.ts`, gelesen von `apiGet`)
  statt mit 401 zu scheitern, und wiederholen nach der Auflösung höchstens einmal. Anmeldewege
  unter `/api/auth/` warten nie. Antwortet die Wiederholung wieder mit 401, ist die Sitzung
  erneut weg: Der QueryClient meldet sie, und eine neue Unterbrechung beginnt (entschieden in
  LLH-2012). Eine Schleife ohne Zutun gibt es nicht, jede Runde braucht eine Anmeldung.
- **Auflösung:** dieselbe Person (Dialog, Passkey, anderer Tab) → Lagebild wieder vorhalten,
  Abfragen invalidieren, `SITZUNG_WIEDERHERGESTELLT` (Live-Ströme verbinden neu), Web Push
  abgleichen. Eine **andere** Person → Seite neu laden, nie im laufenden Baum übernehmen; im
  anderen Tab angemeldet → Konfliktdialog, die Unterbrechung endet **ohne Räumen**.
- **Frist 15 min** (`UNTERBRECHUNG_FRIST_MS`) ab Eintritt; danach oder mit „Abmelden“ im Dialog
  der volle Ausgang (`unterbrechungBeenden` → `abmeldenLokal('sitzungsende')`), zuerst die
  Navigation zur Anmeldeseite mit `state.grund = 'sitzung-beendet'`, die den Grund nennt.
- Die Anmeldestufen liegen in `auth/AnmeldeFormular.tsx`, für Anmeldeseite und Dialog; was nach
  der Anmeldung geschieht, entscheidet der `AuthProvider`.

## Sitzungen beenden (LFH-1092)

Herleitung: `/mnt/project-files/lfh-1092/design.md`. Eine Sitzung trägt eine öffentliche
`kennung` (nie den Token-Hash), die grobe Gerätebezeichnung (Backend
`crates/lifeline-fachmodule/src/auth/geraet_bezeichnung.rs`, der rohe `User-Agent` wird nie gespeichert) und „zuletzt gesehen“
im 5-min-Takt.

- **Jeder Weg, der Sitzungszeilen löscht, meldet ihre Kennungen an `live.melde_sitzung_ende`**
  (Logout, Passwort, Deaktivieren, Zweitfaktor-Reset, Einmalpasswort, Neuanmeldung, Beenden): offene Live-Ströme
  enden dann sofort, und das Gerät räumt über `/me` → 401 sein Lagebild. Die Löschfunktionen im
  Backend-Modul `crates/lifeline-fachmodule/src/auth/session.rs` liefern die Kennungen dafür. Nachweis `tests/sitzungen.rs`,
  `e2e/sitzung-beenden.spec.ts`.
- Beenden lässt Konto, Passwort und Zweitfaktor unberührt; Sitzungen gekoppelter Geräte
  (`kopplung_id`) stehen weder in der Liste noch werden sie beendet. Admin-Routen
  (`/api/users/{id}/sessions…`) prüfen die Organisation, fremd = 404. Die aktuelle Sitzung
  endet nur über Abmelden (422). Je beendete Sitzung ein Spureintrag: selbst `auth_audit`,
  Admin `admin_audit`, beide `sitzung_beendet`.
- `SitzungsListe` fragt nicht nach (umkehrbar durch erneutes Anmelden), „Alle … beenden“ steht
  erst ab zwei beendbaren Sitzungen. Der Query-Key `sitzungen` ist nicht live.
- **Eine neue Anmeldung derselben Person ersetzt ihre Sitzung im mitgeschickten Cookie**
  (LLH-2322, ADR-0168): jeder Anmeldeabschluss setzt das Cookie über `replace_sitzung_cookie` im
  Backend-Modul `src/routes/auth.rs`, nie direkt. Die Sitzung einer anderen Person und die eines
  Geräts bleiben stehen. Nachweis `tests/sitzungen.rs`.

## Anmeldung endet: Vorwarnung und Erneuern (LLH-2322)

Herleitung: `docs/superpowers/specs/2026-12-07-bcdpthse-anmeldung-gleitet-design.md`, ADR-0168.
Eine Personensitzung gleitet mit der Benutzung (Leerlauf 7 Tage) bis zur Höchstdauer (30 Tage
nach der Anmeldung), die `/me` als `sitzung_endet_spaetestens` nennt; Geräte haben keine.

- **Die Stufe kommt aus `anmeldungEndetStufe` mit der Serveruhr** (`useMinutenTakt`), nie aus der
  Gerätezeit und nie hochgezählt: ab 24 h der Kopfhinweis `AnmeldungEndetHinweis` (neben der
  Sync-Zelle in beiden Kopfleisten), ab 1 h einmal je Tab und Höchstdauer der Hinweis mit
  „Erneuern“ und „Später“ (`SitzungErneuernDialog`, im Sitzungs-Layout neben
  `SitzungBeendetDialog`). Während einer Unterbrechung zeigen beide nichts.
- **Erneuern ist ein schließbarer Dialog über der sichtbaren Seite**, kein `VERDECKT`: die
  Sitzung gilt noch. Ohne Netz sagt er, dass Erneuern eine Verbindung braucht.
- **Nur während das Erneuern offen ist (`leseErneuernOffen()`) übernimmt der `AuthProvider` eine
  Anmeldung im laufenden Tab** wie beim Auflösen einer Unterbrechung (`imLaufendenTabAnmelden`):
  dieselbe Person ohne Räumen, mit frischen Abfragen und `SITZUNG_WIEDERHERGESTELLT`; eine andere
  Person lädt die Seite neu. Ohne offenes Erneuern bleibt der Benutzerwechsel auf `/login`, wie er
  ist. Nach jeder Anmeldung derselben Person gleicht Web Push ab (das Abo der alten Sitzung fiel).
- `/app-anmeldung` verlangt zuerst eine Anmeldung im Browser, wenn die Höchstdauer in weniger als
  24 h erreicht ist: die App erbt sie.

## Einmalpasswort mit Änderungszwang (LFH-1121)

Herleitung: `openspec/changes/archive/2026-10-10-lfh-1121-einmalpasswort/design.md`, Spec `konto-einmalpasswort`.

- **Vor dem Festlegen gibt es keine Sitzung:** ein Passwort-Login (und `totp/finish`) auf ein Konto
  unter `passwort_wechsel_pflicht` liefert `{passwort_wechsel_erforderlich: true}` und nur das
  Cookie `passwort_wechsel`; erst `POST /api/auth/password/set` legt die Sitzung an. Der
  Client übernimmt erst danach (`AuthContext.passwortFestlegen`), sonst schriebe er den
  Offline-Schnappschuss und andere Tabs übernähmen eine Person ohne Sitzung.
- Den Zwang setzen „Benutzer anlegen“ und „Einmalpasswort vergeben“; aufgehoben wird er nur durch
  ein neues eigenes Passwort (Festlegen oder Self-Service-Wechsel). Passkey, SSO und App-Code
  bleiben unberührt.
- Das Einmalpasswort steht nur in der Antwort an den Admin (`no-store`), nie in Spur, Log oder
  Query-Cache.

## Bestätigungsfenster (LLH-2174)

Herleitung: `docs/superpowers/specs/2026-11-30-oz07v00m-passkey-bestaetigung-design.md`,
ADR-0124 (Server-Regeln stehen dort, hier nur der Client).

- **Ein Weg, der einen dauerhaften Zugang anlegt, läuft über das Bestätigungsfenster der Sitzung**
  (heute „Passkey hinzufügen“), nie über einen eigenen Nachweis im Request. Der Client liest
  `GET /api/auth/confirm` (`api/bestaetigung.ts`, Query-Key `bestaetigung`) und zeigt je `methods`
  Passwort (mit Code, wenn `code_required`), vorhandenen Passkey oder die SSO-Neuanmeldung.
- **Bestätigen und Anlegen sind zwei Klicks** (`PasskeyHinzufuegenDialog`): Browser lassen eine
  WebAuthn-Zeremonie nur nach einer frischen Nutzergeste zu. Antwortet der Server mit
  `grund: "bestaetigung_noetig"` (422), springt der Dialog auf den Bestätigungsschritt zurück.
- **Der SSO-Weg verlässt die Seite:** Rückkehr auf `PASSKEY_NEU_PFAD` mit `bestaetigt=1` bzw.
  `bestaetigung=fehlgeschlagen`; `ProfilPage` öffnet den Dialog danach und räumt die Parameter.
- **Passkeys entfernen** (`PasskeyListe`: Profil und Benutzerverwaltung) fragt nicht nach einer
  Bestätigung, aber mit vorab gesetztem Häkchen; die Aufschrift sagt, welche Anmeldungen enden
  (Profil „Auch alle anderen Anmeldungen beenden“, Benutzerverwaltung „Auch alle Anmeldungen
  dieses Kontos beenden“). Die eigene Zeile des Admins trägt „Passkeys …“ nicht: die eigenen
  verwaltet das Profil (der Server lehnt mit 422 ab). Die Meldung danach zählt aus der Antwort.
  `letzter_passkey_unter_pflicht` steht als Text im Dialog, der offen bleibt. Die Query-Keys
  `passkeysEigene` und `passkeysVon(id)` sind nicht live.
