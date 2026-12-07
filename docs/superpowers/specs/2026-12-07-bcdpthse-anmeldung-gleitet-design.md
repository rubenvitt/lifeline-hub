# Anmeldung gleitet mit der Benutzung, bis zu einer Höchstdauer (LLH-2322)

Zunder: https://zunder.rubeen.dev/#/aufgabe/bcdpthsedoglh3lp2kuq164a
Herkunft: Neuerzeugung des Einarbeitungs-Leitfadens am 01.12.2026 (LLH-2318). Bezug: LLH-2166
(Security-Review Anmeldung und Sitzung), LLH-2176 (App-Code endet mit der ausstellenden Sitzung),
LLH-1770 (Dialog „Sitzung beendet“).

## Absicht

In einer mehrtägigen Lage endet heute jede Anmeldung **planbar mitten in der Arbeit**: sieben
Tage nach dem Anmelden, gleich ob das Gerät gerade benutzt wird. Der Dialog „Sitzung beendet“
fängt das 15 Minuten lang ab, aber das Gerät hat beim Erscheinen schon das vorgehaltene
Lagebild gelöscht, und wer nicht rechtzeitig da ist, steht auf der Anmeldeseite.

Ziel (Akzeptanzkriterium der Aufgabe): **Niemand verliert in einer laufenden Lage seine
Anmeldung ohne vorherigen Hinweis mit einem Weg, sie ohne Datenverlust zu erneuern.**

Entschieden (Ruben, 07.12.2026, in Zunder): **Weg B, gleitend bis zu einer Höchstdauer.** Eine
Anmeldung, die benutzt wird, läuft weiter; erst eine feste Obergrenze ab dem Anmelden beendet
sie, und vor dieser Obergrenze warnt die Oberfläche. Für die App gilt: **Browser frisch
anmelden**, wenn die Browser-Anmeldung bald ihre Obergrenze erreicht.

## Wie es heute läuft

- `session::SITZUNG_TAGE = 7` (`src/auth/session.rs`): `expires_at = jetzt + 7 Tage` beim
  Anlegen, nie verlängert („Lebensdauer einer Sitzung ab Anmeldung, ohne Verlängerung“).
  Cookie-`Max-Age` = dieselbe Dauer (`session_cookie`, `src/routes/auth.rs`, LFH-779).
- `sitzung_aus_token` prüft `expires_at > datetime('now')` und schreibt `zuletzt_gesehen_at`
  im Takt von `ZULETZT_GESEHEN_TAKT_MINUTEN = 5` fort (LFH-1092).
- App-Anmeldung über den Systembrowser (LLH-2176): `app_code_einloesen` legt die Sitzung mit
  `anlegen_bis(…, ende.expires_at)` an, also mit genau dem Ende der ausstellenden
  Browser-Sitzung; eine alte Sitzung im Webview wird dabei gelöscht.
- Gekoppelte Geräte (`anlegen_geraet`, `kopplung_id`) haben ihr eigenes Ende aus der Kopplung.
- `/me` (`MeAntwort`) nennt das Ende der Sitzung nicht. Der Client merkt den Ablauf erst an der
  401 und unterbricht dann (`SitzungBeendetDialog`, LLH-1770).
- Eine Anmeldung im Browser, während dort noch eine Sitzung derselben Person lebt, legt eine
  zweite an; die alte bleibt bis zu ihrem Ende in der Sitzungsliste stehen.

## Ziele

1. Eine Personensitzung **gleitet**: Jede Benutzung schiebt ihr Ende auf „letzte Benutzung +
   Leerlauffrist“, nie über ihre **Höchstdauer** ab dem Anmelden hinaus.
2. Die Oberfläche **warnt vor der Höchstdauer** (24 h und 1 h vorher) und bietet „Erneuern“ an:
   eine Anmeldung in einem Dialog über der Seite, ohne Seitenverlust und ohne das Lagebild zu
   räumen.
3. Eine App-Sitzung (Systembrowser) gleitet ebenso, erbt aber die **Höchstdauer** der
   ausstellenden Browser-Sitzung. Endet diese in weniger als 24 h, verlangt die Seite
   `/app-anmeldung` zuerst eine frische Anmeldung im Browser.
4. Erneuert dieselbe Person im selben Browser, endet ihre alte Sitzung (keine Doppelzeile).
5. Anwenderdoku, Architekturdoku und Regeln sagen das neue Verhalten.

## Nicht-Ziele

- Gekoppelte Geräte (Lagemonitor, Funktionsansichten): unverändert, ihr Ende kommt aus der
  Kopplung; sie gleiten nicht und bekommen keine Vorwarnung.
- Helfergeräte, öffentliche API v1, Instanzkopplung: haben keine Personensitzung, unberührt.
- Keine Einstellung der Dauern in der Verwaltung; die Werte sind Konstanten.
- Kein stilles Erneuern ohne Anmeldung an der Höchstdauer (das wäre wieder unbegrenzt).
- Die 15-Minuten-Frist des Dialogs „Sitzung beendet“ bleibt, wie sie ist.

## Anti-Ziele

- Eine gestohlene oder vergessene Sitzung lebt **nie** länger als die Höchstdauer ab ihrer
  Anmeldung, auch nicht über die Kette App-Code → Sitzung → App-Code.
- Bestehende Sitzungen werden durch die Migration **nicht** rückwirkend verlängert.
- Kein zusätzlicher Schreibvorgang je Anfrage: das Gleiten fährt im vorhandenen
  5-Minuten-Takt von „zuletzt gesehen“ mit.

## Ansätze

- **A — fest 7 Tage, Vorwarnung, Erneuern** (von Claude empfohlen): Regel aus LLH-2166 bleibt,
  aber jede Woche eine Anmeldung in der Lage.
- **B — gleitend bis Höchstdauer, Vorwarnung vor der Obergrenze** (**gewählt**): In der Lage
  kaum Unterbrechung; dafür lebt eine benutzte Sitzung länger, das Cookie muss bis zur
  Obergrenze gelten, und App-Sitzungen brauchen eine geerbte Obergrenze. Die Vorwarnung aus A
  braucht es an der Obergrenze trotzdem; sie ist Teil von B.
- **C — nur längere feste Dauer** (verworfen): erfüllt das Akzeptanzkriterium nicht, die
  Anmeldung endet weiter ohne Hinweis.

## Entscheidungen

Mit „(Claude)“ markiert sind Festlegungen, die im Gespräch nicht ausdrücklich fielen und mit der
Freigabe abgenickt werden.

### D1 Leerlauffrist 7 Tage, Höchstdauer 30 Tage (Claude)

- `LEERLAUF_TAGE = 7`: Eine Sitzung endet 7 Tage nach ihrer letzten Benutzung. Damit endet
  keine Anmeldung früher als heute.
- `HOECHSTDAUER_TAGE = 30`: Spätestens 30 Tage nach dem Anmelden endet sie, gleich wie viel
  benutzt. Lagen über mehrere Wochen bleiben die Ausnahme; dort erneuert man einmal nach
  Vorwarnung.
- `SITZUNG_TAGE` entfällt für Personensitzungen; jede Stelle, die es für eine Person nennt,
  nennt danach die passende der beiden. Das Cookie gekoppelter Geräte und Helfer
  (`src/routes/geraet.rs`, `src/routes/helfer.rs`, `src/routes/helfer_geraet.rs`) behält seine
  7 Tage unter einer eigenen Konstante: deren Sitzungen verlängern `geraet::repo::verlaengern` und
  `helfer::bestaetigung` ohne neues Cookie, ein an das Kopplungsende gebundenes Cookie liefe
  vorher ab. (Nach Gegenlesen am Code.)

### D2 Benutzung = jede angenommene Anfrage dieser Sitzung, im 5-Minuten-Takt (Claude)

- Jede Anfrage, die `sitzung_aus_token` annimmt, zählt, auch Hintergrundabrufe und das
  Neuverbinden der Live-Ströme (alle ~30 min, `src/live/strom.rs`). Ein offener Tab hält die
  Sitzung also bis zur Höchstdauer am Leben; das ist gewollt (Lagemonitor-artige Nutzung im
  Fükw), die Höchstdauer begrenzt es.
- Das Gleiten läuft im selben `UPDATE` wie `zuletzt_gesehen_at` und nur, wenn dieses ohnehin
  fällig ist (älter als `ZULETZT_GESEHEN_TAKT_MINUTEN`):
  `expires_at = min(datetime('now', '+7 days'), hoechstens_bis)`. Kein neuer Schreibvorgang.
- Scheitert das Schreiben, bleibt die Anfrage gültig (wie heute bei „zuletzt gesehen“); die
  Sitzung gleitet dann beim nächsten Takt.
- Gerätesitzungen (`kopplung_id IS NOT NULL`) gleiten nie: die Bedingung steht im `UPDATE`.
- Verworfen: nur „echte“ Bedienung (sichtbarer Tab, Eingaben) zählen. Das bräuchte ein eigenes
  Signal vom Client und brächte wenig, solange die Höchstdauer gilt.

### D3 Schema: Spalte `hoechstens_bis` (Claude)

- Neue Spalte `session.hoechstens_bis TEXT` (UTC, `zeit::FORMAT`, ADR-0012). Beim Anlegen einer
  Personensitzung: `erstellt + 30 Tage`; `expires_at = min(erstellt + 7 Tage, hoechstens_bis)`.
- Migration für den Bestand: `hoechstens_bis = expires_at`. Bestehende Sitzungen behalten also
  ihr festes Ende und gleiten innerhalb davon (Anti-Ziel „nicht rückwirkend verlängern“).
- Gerätesitzungen: `hoechstens_bis = NULL`. Ihr `expires_at` verlängern Kopplung und
  Helferbestätigung selbst; ein gefülltes `hoechstens_bis` wäre danach überholt.
- Migrationsnummer nach `migrations/AGENTS.md`.

### D4 Cookie lebt bis zur Höchstdauer (Claude)

- Cookie-`Max-Age` = Restzeit bis `hoechstens_bis`, beim Anlegen gesetzt und nicht
  fortgeschrieben. Endet die Sitzung früher durch Leerlauf, läuft das übrige Cookie in eine 401;
  den Fall gibt es heute schon bei Widerruf (Kommentar an `session_cookie`).
- Die Regel aus LFH-779 „das Cookie lebt nie kürzer als die Sitzung“ bleibt erfüllt; „nie länger“
  gilt künftig nur noch gegenüber der Höchstdauer. Kommentare an `session_cookie`/
  `session_cookie_fuer` werden entsprechend umgeschrieben.
- Verworfen: das Cookie bei jedem Gleiten neu setzen. Das hieße einen `Set-Cookie` auf
  beliebigen Antworten, also eine Schicht über allen Routen, ohne Nutzen gegenüber D4.

### D5 App-Sitzungen erben die Höchstdauer (Claude)

- `app_code_einloesen` legt die Sitzung mit `hoechstens_bis` der ausstellenden Sitzung an (nie
  später) und `expires_at = min(jetzt + 7 Tage, hoechstens_bis)`. Sie gleitet bei eigener
  Benutzung wie jede Personensitzung.
- Die Regel aus LLH-2176 heißt danach: Die eingelöste Sitzung **endet spätestens mit der
  Höchstdauer** der ausstellenden. Die Kette Code → Sitzung → Code verlängert die Obergrenze
  nicht. Dass die ausstellende Sitzung beim Einlösen noch leben muss, bleibt.
- `anlegen_bis` nimmt dafür die Höchstdauer statt eines festen Endes; Cookie-`Max-Age` = Restzeit
  bis zu ihr (`ende_lebender_sitzung` liefert sie).

### D6 `/me` nennt die Höchstdauer (Claude)

- `MeAntwort` bekommt `sitzung_endet_spaetestens: Option<String>` (UTC, ADR-0012; deutsch, weil
  das bestehende Feld `sitzung` deutsch ist, Wurzel-`AGENTS.md`, Bezeichner-Sprache). Gesetzt für
  Personensitzungen, fehlt bei Gerätesitzungen.
- Das gleitende `expires_at` geht nicht hinaus: Solange der Tab offen ist, gleitet es ohnehin.
- Typ-Codegen nachziehen (`scripts/check-typ-codegen.sh`, beide generierten Dateien).

### D7 Vorwarnung vor der Höchstdauer (Claude)

- **Ab 24 h vorher** ein ruhiger Hinweis im Kopf (`components/Kopfleiste.tsx`, im Stil der
  bestehenden Zustandsanzeigen), etwa „Anmeldung endet morgen 14:32 · Erneuern“. Zeit in der
  Anzeigezone (`frontend/src/anzeige/`, ADR-0012).
- **Ab 1 h vorher** deutlich: einmal ein Hinweis, der sich nicht von selbst schließt (Muster des
  Builders aus den vorhandenen Bausteinen, `frontend/AGENTS.md`), mit „Erneuern“ und „Später“;
  der Kopfhinweis bleibt danach stehen.
- Grundlage ist `sitzung_endet_spaetestens` aus dem letzten `/me`; die Restzeit wird aus der
  Uhr gerechnet (ein verdeckter Tab drosselt Timer, wie im `SitzungBeendetDialog`). Ohne Netz
  zeigt der Hinweis weiter an, „Erneuern“ sagt dann, dass es Netz braucht.
- Nicht bei gekoppelten Geräten, nicht während einer Unterbrechung („Sitzung beendet“).
- Texte ohne Anrede (`frontend/AGENTS.md`, „Anrede“).

### D8 „Erneuern“: Anmeldung über der Seite, ohne Räumen (Claude)

- Öffnet einen **schließbaren** Dialog mit `auth/AnmeldeFormular.tsx` (dieselben Stufen wie
  Anmeldeseite und „Sitzung beendet“). Die Seite bleibt sichtbar und montiert; anders als bei
  „Sitzung beendet“ ist sie nicht verdeckt, denn die Sitzung lebt noch.
- Nach der Anmeldung **derselben** Person: wie die Auflösung einer Unterbrechung (Abfragen
  invalidieren, `SITZUNG_WIEDERHERGESTELLT` für die Live-Ströme, Web Push abgleichen,
  `/me` neu), aber **ohne** Lagebild oder Gerätedaten zu räumen. Eine **andere** Person:
  Seite neu laden, wie heute (nie im laufenden Baum übernehmen, `frontend/src/auth/AGENTS.md`).
- **SSO** verlässt die Seite. Der Dialog sagt das vor dem Klick („Die Anmeldung über die
  Organisation verlässt diese Seite; ungesicherte Eingaben gehen verloren.“); die 24 h Vorlauf
  lassen einen ruhigen Moment.
- **In der App** (Hülle, `huelle/faehigkeiten`): „Erneuern“ startet die Anmeldung im
  Systembrowser wie die erste Anmeldung (`huelleAnmeldungImBrowser`). Die neue App-Sitzung erbt
  die Höchstdauer der Browser-Sitzung (D5); D9 sorgt dafür, dass das mindestens 24 h sind. Hat die
  Browser-Anmeldung nur wenig mehr als 24 h, warnt die App bald wieder; das ist in Kauf
  genommen (eine Erkennung „kommt aus Erneuern“ bräuchte Änderungen in allen drei Hüllen).

### D9 `/app-anmeldung` verlangt eine frische Browser-Anmeldung (entschieden: „Browser frisch anmelden“)

- Endet die Höchstdauer der Browser-Sitzung in **weniger als 24 h**, stellt
  `AppAnmeldungPage` keinen Code aus, sondern zeigt zuerst die Anmeldung
  (`AnmeldeFormular`) mit einem Satz, warum. Nach der Anmeldung geht es dort normal weiter.
- Die Prüfung steht im Client (Daten aus `/me`); der Server muss sie nicht erzwingen, weil die
  App-Sitzung nie länger lebt als die Höchstdauer der ausstellenden (D5). Es geht um Komfort,
  nicht um Schutz. (Claude)

### D10 Neue Anmeldung derselben Person beendet die alte Sitzung im Browser (Claude)

- Jeder Anmeldeabschluss, der `session::anlegen…` ruft (Passwort, TOTP, Passkey, OIDC und
  `POST /api/auth/password/set` nach einem Einmalpasswort), löscht
  die Sitzung des mitgeschickten Cookies, **wenn sie derselben Person gehört**, und meldet ihre
  Kennung an `live.melde_sitzung_ende` (Regel in `frontend/src/auth/AGENTS.md`, „Sitzungen
  beenden“). Vorbild ist `app_code_einloesen`, das allerdings jede alte Webview-Sitzung löscht;
  hier bewusst nur die derselben Person.
- Gehört das alte Cookie einer anderen Person, bleibt alles wie heute (deren Sitzung bleibt
  bestehen, das Cookie wird überschrieben).
- Die Live-Ströme des erneuernden Tabs enden dabei und verbinden über
  `SITZUNG_WIEDERHERGESTELLT` neu (D8); andere Tabs desselben Browsers nutzen das neue Cookie.
  Der Builder prüft, dass dabei keine 401 in einem anderen Tab eine Unterbrechung auslöst; falls
  doch, löst die Prüfung per `/me` sie sofort auf (dieselbe Person).
- Das Web-Push-Abo hängt per `ON DELETE CASCADE` an der Sitzung (`migrations/0203_web_push.sql`)
  und fällt mit der alten weg. Der Client gleicht Web Push deshalb nach **jedem**
  Anmeldeabschluss ab, der die Sitzung ersetzt (auch die frische Anmeldung auf `/app-anmeldung`
  und jede Anmeldung ohne Neuladen), nicht nur nach „Erneuern“. (Nach Gegenlesen am Code.)

### D11 Eine ADR hält die neue Regel fest (Claude)

- Neue ADR „Eine Anmeldung gleitet mit der Benutzung bis zu einer Höchstdauer“ (nächste freie
  Nummer, `docs/architektur/AGENTS.md`), `gilt_fuer` u. a. `src/auth/session.rs`,
  `src/routes/auth.rs`. Regeln: Leerlauf und Höchstdauer als Konstanten in `session.rs`; nie
  über `hoechstens_bis` hinaus; Gerätesitzungen gleiten nicht; abgeleitete Sitzungen erben die
  Höchstdauer; Cookie bis zur Höchstdauer. Prüfung: was sich per `verbiete`/Grep belegen lässt.
- Herleitung: dieses Design-Doc. Begründung der Abkehr vom „ohne Verlängerung“ aus LLH-2166:
  Betrieb in mehrtägigen Lagen; das Risiko einer erbeuteten Sitzung bleibt durch die
  Höchstdauer, die Sitzungsliste und „Beenden“ begrenzt.

## Sicherheit

- Eine erbeutete Sitzung, die benutzt wird, lebt bis zu 30 statt 7 Tagen. Gegenmittel bleiben:
  Sitzungsliste mit „zuletzt gesehen“ und „Beenden“ (LFH-1092), Passwortwechsel beendet die
  anderen, Deaktivieren, Einmalpasswort, „Zweiten Faktor zurücksetzen“, „ELW verloren“.
- Eine **ruhende** erbeutete Sitzung endet wie heute nach 7 Tagen.
- Die Kette über den App-Code verlängert die Obergrenze nicht (D5).
- Review vor dem PR ist Pflicht (Sitzung und Anmeldung, `dev-zunder-ausfuehren`, „Review nach
  Ermessen“).

## Tests (Kern, Details beim Builder)

- Backend (`src/auth/session.rs`, `tests/`): Gleiten verschiebt `expires_at` nach dem Takt;
  nicht über `hoechstens_bis`; Gerätesitzung gleitet nicht; Bestandssitzung nach Migration nicht
  verlängert; App-Code erbt `hoechstens_bis` und die Kette verlängert nicht (`tests/app_anmeldung.rs`);
  neue Anmeldung derselben Person löscht die alte, einer anderen Person nicht; `/me` liefert
  `sitzung_endet_spaetestens`, beim Gerät nicht. Den bestehenden Test
  `sitzung_laeuft_nach_sitzung_tagen_ab` umschreiben.
- Frontend: Hinweis ab 24 h / 1 h (Uhr gestellt), „Erneuern“ mit derselben Person räumt nichts
  und invalidiert, mit anderer Person lädt neu; `AppAnmeldungPage` verlangt unter 24 h die
  Anmeldung. e2e mindestens ein Lauf „Erneuern ohne Seitenverlust“.

## Doku

- `docs/anwender/kapitel/anmelden-abmelden.md`, Abschnitt „Wie lange eine Anmeldung gilt“ (auch
  der App-Absatz) und „Wenn die Anmeldung während der Arbeit endet“; ggf. Bild nach
  `docs/anwender/AGENTS.md`.
- `docs/architektur/06-laufzeitsicht.md` (7 Tage, `SITZUNG_TAGE`), neue ADR (D11).
- `frontend/src/auth/AGENTS.md`: Abschnitt zur Vorwarnung und zum Erneuern.
- `docs/betrieb/desktop-app.md` und `src-tauri/AGENTS.md`, wo sie die Dauer der App-Anmeldung
  nennen; Leitfaden-Drift nimmt die nächste Neuerzeugung auf.

## Dem Builder überlassen

- Genaue Form und Position des Hinweises im Kopf und des 1-h-Hinweises, innerhalb der
  Gestaltungsregeln von `frontend/AGENTS.md`; Bilder der Änderung im PR.
- Ob Gerätesitzungen `hoechstens_bis` gefüllt oder `NULL` bekommen.
- Schnitt der Funktionen in `session.rs` (`anlegen_bis` umbauen oder neu benennen).
- Wortlaut der Texte (ohne Anrede).
