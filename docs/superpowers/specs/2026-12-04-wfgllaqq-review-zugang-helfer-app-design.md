# Helfer-App: Review-Zugang ohne Handbestätigung der Einsatzleitung — Entwurf

Zunder: https://zunder.rubeen.dev/#/aufgabe/wfgllaqqehhq98bm86sni1ov (LLH-2405) · Stand 04.12.2026 ·
Route `entwurf` (E1 mehrere Wege, E2 neue ADR, E3 `src/`, `frontend/`, `scripts/`)

Vorgänger: LLH-2384 und
[ADR-0154](../../architektur/entscheidungen/ADR-0154-die-iphone-helfer-app-kommt-nicht-gelistet-aus-dem-app-store-testflight-bleibt-fuer-beta.md)
(App Store „nicht gelistet“), `docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md`
(Einladung, Bestätigung). Dieser Entwurf baut darauf auf und wiederholt ihre Regeln nicht.

## Warum

Apples App-Review braucht für jede Store-Version der Helfer-App einen Zugang, und die Beta-Prüfung
für TestFlight „Extern“ ebenso. Heute ist das eine Helfer-Einladung eines Testservers:

- Sie gilt höchstens 72 Stunden (`HOECHSTENS_MINUTEN`, `src/helfer/einladung.rs`). Prüft Apple
  später, muss Ruben eine neue erzeugen und die Review-Notiz ändern.
- Nach dem Anmelden wartet das Gerät auf die Bestätigung der Einsatzleitung
  (`POST /api/incidents/{id}/helpers/{gid}/confirm`). Ruben muss den Testserver während der
  Prüfung mehrmals am Tag ansehen, sonst sieht die Review nur „Wartet auf Bestätigung“.

Jede Einreichung kostet damit Tage der Aufmerksamkeit für etwas, das keine Entscheidung braucht.

## Entscheidungen des Menschen (04.12.2026)

Abgestimmt als Rückfrage an LLH-2405:

1. **Weg A:** ein Review-Zugang als Startschalter des Servers. Der Server hält damit einen eigenen
   Review-Einsatz mit einer Einladung ohne Ablauf und bestätigt dort selbst. Die Apps bleiben
   unverändert.
2. **Zugang für Apple als Geheimnis:** `HELFER_REVIEW_ZUGANG` im Environment `signatur`;
   `appstore-vorbereiten.mjs` trägt ihn in leere Review-Notizen ein.
3. **Beispielauftrag: ja.** Der Server schickt im Review-Einsatz nach der Bestätigung selbst einen
   Auftrag.

## Ziele

- Eine Einreichung braucht während der Prüfung keinen Handgriff mehr; es bleibt „Zur Prüfung
  einreichen“.
- Der Zugang läuft nicht ab und gilt für jede Version und für die Beta-Prüfung.
- Die Review sieht den echten Ablauf mit der veröffentlichten App: anmelden, kurz „Wartet auf
  Bestätigung“, „Angemeldet“, Ortung, ein Auftrag mit Mitteilung.

## Nicht-Ziele

- Keine Änderung an der iOS- oder Android-App.
- Kein Demo-Modus in der App, kein Automat neben dem Produkt (siehe „Ansätze“).
- Die CI reicht weiterhin nicht selbst ein (ADR-0154).
- Kein Schalter in der Oberfläche und keiner je Organisation.

## Anti-Ziele (daran wäre es gescheitert, auch wenn es läuft)

- Eine Anmeldung an einem echten Einsatz wird ohne die Einsatzleitung bestätigt.
- Jemand kann den Review-Zugang an einer laufenden Instanz einschalten, ohne sie neu zu starten,
  oder ohne dass es in der Oberfläche und im Startlog sichtbar ist.
- Der Code des Zugangs steht im Repository, im Log oder im Klartext in der Datenbank.
- Der Review-Einsatz erscheint an einem Hub oder ELW als Spiegel.

## Wie es heute ist

- **Einladung** (`src/helfer/einladung.rs`, Tabelle `helfer_einladung`, Migration 0377): Code mit
  8 Zeichen, nur als SHA-256 gespeichert, je Einsatz höchstens eine gültige, `laeuft_ab_at`
  Pflicht, höchstens 200 Einlösungen (`EINLOESUNGEN_MAX`). `erstellt_von` ist ein Benutzer.
- **Einlösen** (`POST /api/devices/helpers/redeem`, `src/routes/helfer.rs`, `einloesen`): legt in
  einer Transaktion Gerätekonto, Sitzung und die Helfer-Kopplung im Zustand `unbestaetigt` an
  (2 Stunden).
- **Bestätigen** (`bestaetigung::bestaetigen`): setzt `aktiv`, `bestaetigt_von`, das Ende auf
  72 Stunden; ein ETB-Eintrag über `etb::system_audit_tx`. Aufgerufen nur aus der Route der
  Leitung (`EinsatzLeitungszugriff`).
- **Die App** fragt im Vordergrund alle 15 Sekunden ihren Zustand und ihre Aufträge ab
  (`HelferModell.starteAbfrage`).
- **Ortung** geht nur mit dem Org-Schalter „Ortung im Einsatz“; den setzt ein Admin mit
  Bestätigung der Einwilligung.
- **Store-Skript** (`scripts/ios/appstore-vorbereiten.mjs`): füllt leere Review-Notizen mit
  `ios/Helfer/Store/de-DE/review-notizen.txt` und überschreibt vorhandene nie. Die Zeile
  `Zugang: <…>` ersetzt Ruben von Hand.
- **Vorbild für einen Startschalter:** `--demo-daten` (`src/config.rs`, `RouterOptionen`), Vorgabe
  aus, ohne Schalter existieren die Routen nicht.

## Ansätze

**A. Review-Zugang als Startschalter des Servers (gewählt).** Der Betreiber der Instanz setzt
einen Code in der Umgebung. Der Server hält damit einen eigenen Einsatz und eine Einladung ohne
Ablauf und bestätigt Anmeldungen über genau diese Einladung selbst. Wirkt mit der veröffentlichten
App und sofort für die nächste Einreichung. Kostet einen neuen Weg im Server, der die Bestätigung
umgeht; deshalb die Schutzregeln unten.

**B. Demo-Modus in der App, ohne Server (verworfen).** Kein Server, kein Ausfall. Aber Apple lässt
einen eingebauten Demo-Modus statt eines Zugangs nur nach vorheriger Zustimmung zu, und er muss
alle Funktionen zeigen (Stand: Erinnerung an die Review-Richtlinie 2.1, hier nicht nachgelesen).
Die Hintergrundortung sendete dort nichts, und gerade sie prüft Apple. Er müsste in beide Apps
(gleiche Seiten, gleiche Texte), bräuchte eine neue Version und stünde vor jedem Helfenden.

**C. Automat neben dem Produkt (verworfen).** Ein Skript mit einem Leitungskonto bestätigt
Wartende und erneuert die Einladung. Kein Produktcode. Aber die 72 Stunden bleiben: der Code
wechselt, die Notiz müsste während „Wartet auf Prüfung“ nachgezogen werden, und ein
Leitungspasswort läge im Skript.

## Entwurf

### Begriffe

- **Review-Zugang:** der Schalter und alles, was er bewirkt.
- **Review-Einladung:** eine Helfer-Einladung mit der Marke `review_zugang`; nicht widerrufen ist
  höchstens eine.
- **Review-Einsatz:** ein Einsatz, an dem eine Einladung mit Marke hängt.

### Schalter

- `--review-zugang-code` / `LIFELINE_REVIEW_ZUGANG_CODE`, Typ wie die anderen Geheimnisse der
  `Config` (`GeheimesPasswort`), Vorgabe leer. Gesetzt heißt eingeschaltet.
- Der Wert muss die Form eines Einladungscodes haben (`geraet::code::normalisiere`); sonst bricht
  der Start ab, ohne den Wert zu nennen.
- Mit Schalter schreibt der Start eine Warnzeile („Review-Zugang aktiv: Anmeldungen über die
  Review-Einladung werden ohne Einsatzleitung bestätigt“), ohne Code.
- Der Schalter ist sicherheitsrelevant und steht in `docs/betrieb/env-registry.md` in der Tabelle
  der Schalter, die eine Vertrauensgrenze verschieben.

### Marke

Migration: `helfer_einladung.review_zugang INTEGER NOT NULL DEFAULT 0 CHECK (review_zugang IN (0, 1))`.
Die Marke setzt nur `helfer::review_zugang`; keine Route nimmt sie an. Die Tabelle wird nicht
gespiegelt, die Spalte also auch nicht.

Ein Einsatz mit einer Einladung mit Marke ist ein **Review-Einsatz** und bleibt es, auch wenn die
Einladung widerrufen ist. Eine eigene Spalte am Einsatz gibt es nicht (`einsatz` wird gespiegelt).

`code_hash` ist über die ganze Tabelle eindeutig, auch über widerrufene Zeilen. Widerruft
`review_zugang` eine Review-Einladung, ersetzt es deshalb zugleich ihren `code_hash` durch
`review-widerrufen-<id>` (kein SHA-256, löst nie ein). So lässt sich derselbe Code später wieder
einrichten, und die alte Zeile bleibt mit ihrer Marke an ihrem Einsatz.

### Einrichten und Halten (`src/helfer/review_zugang.rs`, neu)

`sichern` läuft beim Start nach den Migrationen und danach als Takt alle 60 Sekunden. Es ist
idempotent.

**Ohne Schalter** widerruft der Start jede noch nicht widerrufene Review-Einladung. Mehr tut er
nicht: der Review-Einsatz bleibt stehen (weiter ohne Spiegel, siehe unten), ein Takt läuft nicht.

**Mit Schalter:**

1. **Organisation und Ersteller:** die älteste Organisation der Instanz (kleinste `id`) und ihr
   ältester aktiver System-Admin. Er steht als `erstellt_von` an Einsatz und Einladung und als
   `bestaetigt_von` an den Kopplungen; im ETB nennt der Text den Server, nicht ihn. Gibt es
   keinen, warnt `sichern` und richtet nichts ein.
2. **Review-Einsatz:** der jüngste Review-Einsatz dieser Organisation, der aktiv, nicht gelöscht
   und kein Spiegel ist (auch einer, dessen Einladung widerrufen ist: nach Schalter aus und
   wieder an entsteht kein zweiter). Gibt es keinen, legt `sichern` einen neuen an: Stichwort
   „App-Review (Testzugang)“, eine Einheit „Review-Team“, `helfer_selbstanmeldung = 0` (er
   erscheint nicht in der Liste der Helfergeräte). Der erste ETB-Eintrag sagt, was der Einsatz
   ist.
3. **Review-Einladung:** genau eine nicht widerrufene, am Review-Einsatz, mit dem Hash des Codes
   aus dem Schalter, `review_zugang = 1` und `laeuft_ab_at = '9999-12-31 23:59:59'`. Jede andere
   nicht widerrufene Review-Einladung (anderer Code, anderer Einsatz) wird widerrufen. Trägt eine
   Einladung **ohne** Marke denselben Hash, gleich in welchem Zustand, warnt `sichern` („Code
   schon vergeben, bitte einen anderen wählen“) und richtet nichts ein.
4. **Zähler:** `einloesungen` wird auf die Zahl der noch offenen Kopplungen dieser Einladung
   gesetzt. `EINLOESUNGEN_MAX` begrenzt damit, wie viele Anmeldungen zugleich laufen (200), nicht
   wie viele es je gab. Die Drosseln je Quelle beim Einlösen bleiben.
5. **Nachzügler:** jede Kopplung der Review-Einladung, die seit mehr als 2 Sekunden `unbestaetigt`
   ist, wird bestätigt (siehe unten). Das fängt einen Neustart zwischen Anmeldung und Bestätigung.

### Vorbestätigung

Nach einem erfolgreichen Einlösen (`einloesen`) prüft der Handler, ob der Schalter gesetzt ist und
die eingelöste Einladung die Marke trägt. Nur dann startet er eine Aufgabe im Hintergrund:

1. 2 Sekunden warten. Die Antwort auf das Einlösen bleibt `unbestaetigt`: die App geht ihren
   gewohnten Weg über „Wartet auf Bestätigung“ und sieht bei der nächsten Abfrage (alle
   15 Sekunden) „Angemeldet“.
2. In einer Transaktion `bestaetigung::bestaetigen` mit dem gewählten Ziel und der Aufnahme als
   Kraft aus dem Profil (`KraftWahl::Aufnahme`, Funktion aus den Qualifikationen wie in der Route
   der Leitung), als Ortungsgerät genau dann, wenn die Kraft „Mich orten lassen“ gewählt hat, mit
   `ersetzen: true` (der jüngste Prüfer übernimmt die Ortungsrolle der Einheit). Dazu ein
   ETB-Eintrag: „Helfer <Name> automatisch bestätigt und aufgenommen (Review-Zugang)“. Danach
   dieselben Live-Meldungen wie in der Route der Leitung.
3. 30 Sekunden warten, dann der Beispielauftrag (unten), wenn die Kopplung noch aktiv ist.

Die Bedingung steht an **einer** Stelle (`review_zugang::is_review_kopplung`: Schalter gesetzt,
`einladung_id` zeigt auf eine nicht widerrufene Einladung mit Marke am Einsatz der Kopplung) und
wird in der Transaktion der Bestätigung erneut geprüft. Ein Helfergerät
(`…/me/incidents/{id}/join`) und eine vermittelte Kopplung haben keine Einladung und werden nie
automatisch bestätigt.

### Beispielauftrag

Ein gewöhnlicher Auftrag über `auftrag::repo::anlegen_tx` an die **Person** des Helfers (die
Kraft aus der Aufnahme, `empfaenger_typ = 'person'`), Ersteller wie oben, mit ETB-Eintrag,
zugestellt über `helfer::pager::deliver`. An die Einheit ginge er an jeden, der gerade über den
Review-Zugang angemeldet ist, und jeder neue Prüfer sähe die Aufträge aller früheren
(`EIGENE_ZEILE`, `src/helfer/auftraege.rs`).

- Text: „Beispielauftrag für die App-Prüfung: Bitte am Sammelpunkt melden. (Sample task for app
  review: please report to the assembly point.)“
- Priorität normal, ohne Frist, ohne Ort.
- Je Kopplung höchstens einer. Geht er wegen eines Neustarts verloren, bleibt es dabei.

Ob eine Mitteilung auf dem iPhone ankommt, hängt wie bei jedem Auftrag an `--ios-push` des
Testservers und daran, dass die App ihre Push-Anmeldung in den 30 Sekunden abgegeben hat. Ohne
beides steht der Auftrag trotzdem in der Liste der App.

### Nie im Spiegel

Ein Review-Einsatz verlässt die Instanz nicht, wie ein Demo-Einsatz. Heute nehmen vier Abfragen
Demo-Einsätze mit `NOT EXISTS (SELECT 1 FROM demo_import …)` aus: `spiegel/liefern.rs`
(`list_gefuehrt`), `spiegel/hinweis.rs`, `spiegel/lebensende.rs` und `fuehrung/repo.rs`
(`OHNE_AKTE`). Sie bekommen einen gemeinsamen SQL-Baustein „bleibt lokal“ (Demo-Einsatz oder
Review-Einsatz), damit eine fünfte Stelle beide Ausnahmen zusammen bekommt. Die Instanz darf
gekoppelt sein; der Schalter hängt nicht an der Instanzkopplung.

### Schutz der Review-Einladung vor der Oberfläche

Am Review-Einsatz lehnen `POST …/helpers/invitations` und `…/invitations/{id}/revoke` mit 409 ab
(„Die Einladung dieses Einsatzes verwaltet der Server (Review-Zugang).“), solange der Schalter
gesetzt ist: eine neue Einladung widerriefe sonst die Review-Einladung bis zum nächsten Takt. Alle
anderen Wege der Leitung bleiben, auch ablehnen, abmelden und den Einsatz abschließen. Schließt
jemand den Review-Einsatz ab, legt der nächste Takt einen neuen an; wer den Zugang beenden will,
nimmt den Schalter weg.

### Oberfläche (Web)

`HelferEinladungAnzeige` bekommt `review_access: bool` (Typ-Codegen mitziehen). Die Seite der
Helfer am Einsatz (`frontend/src/pages/einstellungen/EinsatzHelfer.tsx`) zeigt bei `true` statt
„Einladung gültig bis …“ und der beiden Knöpfe einen Hinweis:

```
Review-Zugang
Diese Einladung verwaltet der Server. Sie läuft nicht ab, und wer sich
darüber anmeldet, wird ohne Einsatzleitung bestätigt. Abschalten: den
Schalter LIFELINE_REVIEW_ZUGANG_CODE entfernen und neu starten.
```

Die Liste der Helfer darunter bleibt unverändert. Eine eigene Anzeige in der Verwaltung gibt es
nicht; sichtbar wird der Zugang am Namen des Einsatzes, an diesem Hinweis, im ETB und im Startlog.

### Store-Skript und Notizen

- `ios-helfer.yml`, Job `store`: reicht `HELFER_REVIEW_ZUGANG` aus dem Environment `signatur` an
  das Skript.
- `appstore-vorbereiten.mjs`: ist die Variable gesetzt, ersetzt es in der Vorlage die Zeile
  `Zugang: <…>` durch `Zugang: <Wert>`, bevor es **leere** Notizen füllt. Vorhandene Notizen
  bleiben unberührt (ADR-0154). Ohne Variable bleibt alles wie heute, und die Zusammenfassung
  nennt den Schritt von Hand. Der Wert steht in keinem Log und in keiner Zusammenfassung.
- Wert des Geheimnisses: eine Zeile, etwa `https://<testserver> · Code XXXX-XXXX`.
- `review-notizen.txt`: Überschrift „Access for review (standing test access)“; Schritt 4 sagt,
  dass der Testserver Geräte dieses Zugangs innerhalb von etwa 15 Sekunden selbst bestätigt und
  nach etwa einer halben Minute ein Beispielauftrag eintrifft. Die Platzhalterzeile
  `Zugang: <…>` bleibt in der Vorlage (der Test des Skripts verlangt sie).

### ADR und Regeln

- **ADR-0157 (neu, nächste freie Nummer beim Anlegen prüfen):** „Ein Review-Zugang bestätigt
  Helfer nur mit Startschalter und nur an der Review-Einladung“. Regeln im Kern:
  - MUST: Eine Helfer-Kopplung bestätigt außer der Einsatzleitung nur `helfer::review_zugang`, und
    nur, wenn der Schalter gesetzt ist und die Kopplung aus der Review-Einladung stammt.
  - MUST NOT: Keine Route und kein Request-Typ setzt oder liest `review_zugang` zum Schreiben.
  - MUST: Ein Review-Einsatz wird nie gespiegelt und bekommt keine Führungsakte; jede Abfrage,
    die Demo-Einsätze ausnimmt, nimmt ihn über denselben Baustein aus.
  - MUST: Ohne Schalter widerruft der Start jede Review-Einladung.
  - MUST: Der Code steht nur in der Umgebung des Servers und im Geheimnis `HELFER_REVIEW_ZUGANG`.
  - Prüfung mit `verlange`/`verbiete`, etwa: `review_zugang = 1` kommt nur in
    `src/helfer/review_zugang.rs` vor; `bestaetigung::bestaetigen` wird nur aus
    `src/routes/helfer.rs` und `src/helfer/review_zugang.rs` gerufen (die Vermittlung bestätigt
    über `geraet_repo::helfer_vermittelt_bestaetigen` und bleibt unberührt).
- **ADR-0154** bekommt einen Nachtrag mit Verweis auf ADR-0157 (der Zugang ist kein frischer
  72-Stunden-Zugang mehr); seine Regeln bleiben.
- **`src/AGENTS.md`**, Abschnitt Helfergerät oder ein eigener kurzer Abschnitt: die Regel mit
  Verweis auf ADR-0157, ohne den Wortlaut zu wiederholen.

### Doku

- `docs/betrieb/helfer-app.md`, „App Store (iPhone)“: „Einreichen“ schrumpft auf prüfen und
  einreichen; neuer Absatz „Review-Zugang einrichten (einmalig)“; „Erste Einrichtung“, Schritt 3
  (Beta-App-Review) nennt den festen Zugang.
- `docs/betrieb/env-registry.md`, `docs/betrieb/environments.md` (neues Geheimnis in `signatur`).
- arc42 nach der Mitänderungsregel in `docs/architektur/AGENTS.md` (mindestens Kapitel 8, falls
  der Wächter es verlangt).
- Anwenderdoku: keine Änderung; der Review-Zugang ist Betrieb, kein Bedienweg einer Einsatzkraft.

### Einmal von Hand (Ruben, nach dem Merge)

1. Am Testserver `LIFELINE_REVIEW_ZUGANG_CODE` setzen und neu starten; „Ortung im Einsatz“ der
   Organisation einschalten; für Mitteilungen `--ios-push`.
2. Das Geheimnis `HELFER_REVIEW_ZUGANG` im Environment `signatur` anlegen.
3. In App Store Connect vorhandene Review-Notizen mit einem alten Zugang einmal anpassen oder
   leeren; unter TestFlight → Beta-App-Review denselben Zugang eintragen.

## Tests

- `review_zugang::sichern`: legt an, ist idempotent, wechselt den Code und wieder zurück,
  widerruft ohne Schalter und richtet danach mit demselben Code am selben Einsatz wieder ein,
  legt nach einem abgeschlossenen Review-Einsatz einen neuen an, lehnt einen Code ab, den eine
  gewöhnliche Einladung trägt, setzt den Zähler.
- Einlösen über die Review-Einladung: Antwort `unbestaetigt`, danach `aktiv` mit Kraft,
  ETB-Eintrag und Beispielauftrag an die Person (Zeit im Test gestellt, nicht gewartet). Ein
  zweiter Helfer am selben Einsatz sieht den Auftrag des ersten nicht.
- Spiegel: ein Review-Einsatz steht nicht in `list_gefuehrt` und den drei anderen Abfragen, auch
  nicht nach widerrufener Einladung.
- Gegenprobe: eine gewöhnliche Einladung am selben Server mit gesetztem Schalter bleibt
  `unbestaetigt`; eine Einladung mit Marke bleibt ohne Schalter `unbestaetigt` (die Marke allein
  reicht nie).
- 409 auf neue Einladung und Widerruf am Review-Einsatz.
- Start bricht bei einem Code in falscher Form ab.
- Skript: mit Variable steht der Zugang in neu gefüllten Notizen, vorhandene bleiben, der Wert
  erscheint nicht in der Ausgabe.
- Frontend: Hinweis statt Knöpfen bei `review_access`.

## Getroffene Festlegungen (vom Entwurf gesetzt, zum Abnicken)

1. Der Schalter ist ein einziger Wert, der Code selbst (`LIFELINE_REVIEW_ZUGANG_CODE`); kein
   zweiter Ein/Aus-Schalter.
2. Ein Review-Einsatz bleibt wie ein Demo-Einsatz lokal (gemeinsamer Baustein an den vier
   Abfragen des Spiegels); die Instanz darf gekoppelt sein.
3. Der Review-Einsatz liegt in der ältesten Organisation der Instanz, Ersteller ist ihr ältester
   aktiver System-Admin.
4. Die Bestätigung kommt 2 Sekunden nach dem Einlösen, nicht in dessen Antwort: die App geht den
   Weg, den sie kennt.
5. Die Review-Einladung zählt offene Anmeldungen (höchstens 200 zugleich) statt aller je
   eingelösten.
6. Am Review-Einsatz sind „Neue Einladung“ und „Widerrufen“ gesperrt (409), und die Seite der
   Helfer zeigt einen Hinweis statt der Knöpfe.
7. Der Server nimmt den Helfer bei der Bestätigung als Kraft auf (wie „Aufnehmen“ der Leitung);
   der Beispielauftrag geht 30 Sekunden später an diese Person, deutsch mit englischem Zusatz.
   Die Kräfte bleiben nach dem Ende der Anmeldung im Review-Einsatz stehen.
8. Ohne das Geheimnis verhält sich das Store-Skript wie heute.
9. Eine widerrufene Review-Einladung gibt ihren Code frei (`code_hash` wird ersetzt), damit
   derselbe Code wieder eingerichtet werden kann.

## Dem Bauenden überlassen

- Wo der Takt startet (neben den übrigen in `src/main.rs`) und wie der Schalter den Handler
  erreicht (`AppState` oder `RouterOptionen`).
- Die genaue Form von `is_review_kopplung` und ob Bestätigung und Auftrag eine oder zwei
  Hintergrundaufgaben sind.
- Wortlaut der ETB-Einträge, der Warnzeilen und der ADR-Prüfung.
- Welche arc42-Kapitel der Wächter verlangt.

## Offene Punkte

- Ob Apple den Zugang über „Adresse eingeben“ und „Code eingeben“ weiter so annimmt, zeigt erst
  die nächste Einreichung; der Entwurf ändert an diesem Weg nichts.
