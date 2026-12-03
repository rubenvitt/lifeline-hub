# Helfer-App: eigenes Handy als Regelfall, Profil, feste Instanz, Selbstanmeldung — Entwurf

Zunder: https://zunder.rubeen.dev/#/aufgabe/qlpxej73rvyljy6o8j20yt8k (LLH-2313) · Stand 02.12.2026 ·
Route `entwurf` (E1 mehrere Wege, E2 neue ADR, E3 `src/`, `frontend/`, `ios/`, `android/`)

Vorgänger: `docs/superpowers/specs/2026-11-24-vakwvkpg-helfer-app-design.md` (LLH-2092, Stufe 1),
`…-c19brpvf-helfer-pager-design.md` (LLH-2111), `…-fxopkzab-helfer-auftrag-ablauf-design.md`
(LLH-2154). Dieser Entwurf baut darauf auf und wiederholt ihre Regeln nicht. Bezug: ADR-0101,
ADR-0111, ADR-0109/0115 (Muster für die Vermittlung), Konzept
`docs/konzepte/2026-10-29-instanzkopplung-elw-hub.md`. Folge: LLH-2379 (Alarmierung über die App).

## Warum

Ruben am Kapitel „Helfer anmelden“ (01.12.2026): Die Helfer-App ist heute „relativ dumm“. Jede
Anmeldung braucht den Einsatz-QR. Jeder Scan legt ein Wegwerf-Konto an, das mit dem Einsatz endet.
Auf dem Handy bleibt nur der letzte Name, nicht einmal die Serveradresse. Der Helfer wird nie
selbst Kraft im Einsatz, und ohne den Org-Schalter „Ortung im Einsatz“ gibt es gar keine
Anmeldung.

Der Regelfall ist aber das **eigene Handy**:
- Die Helferin gibt ihre Daten einmal an und die Instanz (meist den Hub) einmal ein.
- Danach sagt sie bei einem laufenden Einsatz „ich bin dabei“, per QR-Code oder aus der Liste.
- Sie wird in den Einsatz aufgenommen.

Das geteilte Bereitschaftsgerät bleibt als kleine Abzweigung erhalten.

## Entscheidungen des Menschen (02.12.2026)

Abgestimmt im Thread und als Rückfrage an LLH-2313:

1. **Dauerhafter Zugang:** Ein Handy wird **einmal freigeschaltet**:
   - Es scannt einen Org-QR, und ein Admin der Organisation schaltet es frei.
   - Danach sieht es die laufenden Einsätze seiner Organisation und kann sich selbst anmelden.
   - Neue ADR (ADR-0153).
2. **Bestätigung bleibt:**
   - Die Einsatzleitung bestätigt jede Anmeldung wie heute; ADR-0101 und ADR-0111 bleiben unverändert.
   - Neu sieht sie dabei das Profil und **übernimmt die Person mit einem Klick als Kraft**.
3. **Hub leitet weiter:**
   - Führt ein ELW den Einsatz und hält der Hub nur den Spiegel, nimmt der Hub die Anmeldung trotzdem an.
   - Er vermittelt sie im Abgleich an das führende ELW.
4. **Ortung wird ein eigenes Häkchen:**
   - Anmelden geht auch ohne den Org-Schalter, etwa nur für Aufträge und Stärke.
   - Geortet wird nur, wenn die Organisation es erlaubt und die Helferin es will.
5. Ohne Widerspruch übernommen, wie vorgeschlagen:
   - Das Profil (Name, Qualifikationen, Telefon) liegt nur auf dem Handy.
   - Das geteilte Gerät speichert kein Profil.
   - „Ich bin raus“ entlässt die Kraft.
   - LLH-2156 („Frei“ ohne Auftrag) und LLH-2373 (Verteilweg) bleiben eigene Aufgaben.

## Ziele

- **Erste Einrichtung in unter zwei Minuten:** Org-QR scannen, Profil ausfüllen, auf die Freischaltung warten.
- **Danach in unter 20 Sekunden im Einsatz:** App öffnen, Einsatz in der Liste antippen, „Ich bin dabei“.
  Name, Qualifikationen und Telefon füllt die App selbst aus.
- **Aufnahme mit einem Klick:**
  - Die Einsatzleitung sieht beim Bestätigen Name, Qualifikationen, Telefon und gewünschte Ortung.
  - Mit einem Klick steht die Person als Kraft in der Kräfteübersicht, mit Qualifikation und Stärke-Position.
- **Ein ELW führt, das Handy kennt nur den Hub:** Die Anmeldung erreicht das ELW binnen eines
  Abgleichs (≈ 5 s). Bestätigung, Aufträge und Quittungen laufen ebenso über den Hub zurück.
- **„Ich bin raus“** beendet die Anmeldung und entlässt die Kraft, mit Eintrag in Zeitachse und ETB.
- **Das geteilte Gerät** behält die Instanz und vergisst die Person nach jeder Abmeldung.

## Nicht-Ziele

- Alarmierung in den Einsatz (LLH-2379; die Liste zeigt nur, was schon läuft).
- „Frei“ ohne Auftrag (LLH-2156), Critical Alerts (LLH-2158), Verteilweg (LLH-2373).
- Ein Personenkonto für Helfende (Anmelden im Hub, Rollen, Passwort). Das freigeschaltete Gerät ist
  kein Konto und darf nichts außer der Liste und der Anmeldung.
- Bindung des Geräts an einen Personal-Stammsatz (Option c der Abstimmung, verworfen). Die Leitung
  kann beim Bestätigen eine vorhandene Kraft oder einen Stammsatz zuordnen; das Gerät bleibt davon
  unabhängig.
- Ketten (Hub → ELW A → ELW B) und Vermittlung über eine Direktkopplung zweier ELW. Vermittelt wird
  nur über eine Standardkopplung Hub ↔ ELW.
- Übernahme bestehender Helfer-Anmeldungen bei einem Führungswechsel (siehe „Führungswechsel“).

## Anti-Ziele (daran wäre es gescheitert, auch wenn es läuft)

- Jemand ohne Freischaltung sieht, welche Einsätze laufen.
- Ein freigeschaltetes Gerät sieht mehr als Stichwort, Ort, Beginn und führende Stelle, bevor die
  Leitung es bestätigt.
- Profildaten liegen auf einem Server, ohne dass die Helferin sich an einem Einsatz angemeldet hat.
- Eine Helferin wird geortet, ohne das Häkchen gesetzt zu haben.
- Die Anmeldung über den Hub hängt still, weil das ELW nicht erreichbar ist, und niemand merkt es.
- Die Apps bekommen Anwendungslogik, die nicht im getesteten Kern steht.

## Wie es heute ist (Kurzfassung des Scopes)

- **Server** (`src/helfer/`, `src/routes/helfer.rs`):
  - Einladung je Einsatz: 8 Zeichen, bis 72 h, 200 Einlösungen. `POST /api/devices/helpers/redeem`
    legt je Scan ein Gerätekonto (`benutzer` „Helfer“), eine `geraet_kopplung` (`ansicht='helfer'`,
    `helfer_zustand='unbestaetigt'`) und eine Sitzung an.
  - Gesendet werden nur `display_name` (Freitext, 60 Zeichen), Ziel und `track_person`.
  - Bestätigen setzt `aktiv` und kann eine vorhandene Kraft zuordnen; eine Kraft anlegen kann es nicht.
  - Ohne „Ortung im Einsatz“ gibt es keine Einladung (403).
- **Hub und ELW:**
  - Einladungen gibt es nur an der führenden Instanz; am Spiegel antwortet der Server mit 409.
  - `geraet_kopplung`, `helfer_einladung` und `helfer_push_anmeldung` werden nicht gespiegelt.
  - `werde_spiegel` beendet alle Helfer-Kopplungen (`src/instanz/spiegel/fuehrung.rs:256`).
- **Abgleich** (`src/instanz/spiegel/`):
  - Nur das ELW ruft den Hub (`POST /api/instance/mirror`), im Takt von 5 s bei aktivem Einsatz.
  - Das `SpiegelPaket` ist in beiden Richtungen gleich gebaut. Neue Felder sind additiv
    (`serde(default)`); `PROTOKOLL` 6 gilt mit Fenster N/N−1.
  - Vorbild ist der Positionsweg aus LLH-2119 (`src/ortung/fern.rs`): Das ELW fragt, der Hub
    antwortet ohne eigenen Zustand.
  - Anträge (`spiegel/antrag.rs`) brauchen ein Konto, das am Führer Mitglied ist, und taugen deshalb
    nicht für ein Gerät.
- **Kräfte:**
  - Ad-hoc-Kraft über `POST /api/incidents/{id}/personnel` mit `adhoc{name, funktion,
    traegerorganisation, staerke_position}`.
  - Entlassen über `…/personnel/{ep_id}/stand-down` (ETB, Zeitachse).
  - Der Qualifikationskatalog liegt unter `/api/qualifications`.
- **Apps** (`ios/Helfer`, `ios/HelferKern`, `android/helfer`, `android/helferkern`):
  - Ein Zustandsautomat im Kern: `Start → Anmelden → Unbestaetigt → Aktiv ⇄ Pausiert/Ruht → Beendet`.
  - Gespeichert sind die Sitzung (Schlüsselbund bzw. Keystore) und der letzte Anzeigename.
  - Gemeinsame Fälle liegen in `src-tauri/faelle/helfer*.json`.
  - Bilder entstehen unter iOS mit XCUITest (`-HelferTestzustand`), unter Android mit Roborazzi.

## Ansätze

### Dauerhafter Zugang (Entscheidung 1)

| Ansatz | Abwägung |
| --- | --- |
| **A. Gerät einmal freischalten (gewählt)** | Org-QR plus einmalige Freischaltung durch einen Admin. Das Gerät erhält einen dauerhaften Geräteschlüssel, der nur Liste und Anmeldung erlaubt. Liste und Selbstanmeldung werden möglich, und LLH-2379 kann darauf aufsetzen. Kosten: neue Tabelle, Verwaltungsseite, ADR. |
| B. Kein dauerhafter Zugang | Profil und Instanz liegen nur lokal, angemeldet wird weiter per Einsatz-QR. Klein, verfehlt aber „aus der Liste“. Er bleibt als Rückfall erhalten: Ohne Freischaltung funktioniert der Einsatz-QR weiter. |
| C. An einen Personal-Stammsatz binden | Die Qualifikationen kämen aus den Stammdaten. Das braucht aber Stammdaten-Verteilung zum ELW und Pflege je Person, und Spontanhelfer fallen heraus. |

### Hub leitet weiter (Entscheidung 3)

| Ansatz | Abwägung |
| --- | --- |
| **A. Vermittlung im Abgleich, Kopplung bleibt an der Heimat (gewählt)** | Die App spricht weiter nur mit ihrer Heimat (ADR-0101 bleibt wörtlich wahr). Der Hub hält Gerätekonto, Sitzung und Push wie heute. Das ELW hält eine **ferne Helfer-Kopplung** ohne Konto und Sitzung und führt Bestätigung, Kraft und Aufträge. Neue additive Felder im `SpiegelPaket`, nach dem Muster von LLH-2119. |
| B. Anmeldung als Antrag | Anträge brauchen ein Konto, das am Führer Mitglied ist (`NICHT_MITGLIED`). Ein Gerät hat keins. Verworfen, wie schon in LLH-2119. |
| C. Der Hub verweist die App ans ELW | Ein ELW hängt meist hinter Mobilfunk-NAT und ist für das Handy nicht erreichbar. Verworfen. |

## Entwurf

### Begriffe

- **Heimat:** die Instanz, die die App einmal eingerichtet hat (meist der Hub). Die App verbindet
  sich immer zuerst dorthin.
- **Helfergerät:** ein freigeschaltetes Gerät einer Organisation an der Heimat, mit dauerhaftem
  Geräteschlüssel. Es ist **kein Konto**.
- **Org-Einladung:** der dauerhafte Org-QR (`https://<heimat>/helfer-org#CODE`). Wer ihn scannt,
  beantragt die Freischaltung.
- **Profil:** Name, Qualifikationen und Telefon. Es liegt nur auf dem Handy und geht bei jeder
  Anmeldung mit.
- **Selbstanmeldung:** Anmeldung eines Helfergeräts an einem laufenden Einsatz aus der Liste. Ihr
  Ergebnis ist eine Helfer-Kopplung im Zustand `unbestaetigt`, wie nach einem Scan des Einsatz-QR.
- **Vermittelte Kopplung:** eine Helfer-Kopplung an der Heimat für einen Einsatz, den die Heimat
  nur spiegelt. Ihr Gegenstück am führenden ELW ist die **ferne Helfer-Kopplung**, ohne Gerätekonto
  und ohne Sitzung.

### Ablauf: eigenes Handy

```
Helferin (App)                    Heimat (Hub)                       Admin / Einsatzleitung
──────────────                    ────────────                       ──────────────────────
Erster Start: „Dein Handy“ (Vorgabe) · klein: „Geteiltes Gerät“
Org-QR scannen ─────────────────► Freischaltung beantragt ─────────► Admin: „Helfergeräte“
Profil ausfüllen (nur lokal)      Geräteschlüssel (noch gesperrt)    Freischalten
„Wartet auf Freischaltung“ ◄───── freigeschaltet ◄───────────────────
Startseite: Laufende Einsätze ◄── Liste der Org (Stichwort, Ort,
  „Ich bin dabei“                 Beginn, geführt von)
Anmelden-Blatt: Ziel optional,
Ortung ☐, Person orten ☐ ───────► Helfer-Kopplung `unbestaetigt`
                                  ├─ führt selbst: wie heute ──────► Wartende Helfer: Profil,
                                  └─ Spiegel: vermittelt (Abgleich) ► „über Hub“, Bestätigen
Wartet ◄───────────────────────── Zustand `aktiv` ◄──────────────── + als Kraft aufnehmen
Angemeldet: Aufträge, Ortung,
„Ich bin raus“ ─────────────────► Kopplung endet ─────────────────► Kraft entlassen, ETB
Startseite
```

1. **Einrichten.**
   - Der erste Start fragt nicht, sondern nimmt „Dein Handy“ an.
   - Ein kleiner Link „Das ist ein geteiltes Gerät“ führt in die Abzweigung (unten).
   - Dann gibt es zwei Wege zur Heimat:
     - **Org-QR scannen:** Server und Code kommen aus dem QR.
     - **Adresse eingeben:** Die App merkt sich nur die Heimat, ohne Freischaltung. Dann bleibt nur der Einsatz-QR.
2. **Freischaltung beantragen.**
   - Die App löst die Org-Einladung ein und schickt dabei Name und Gerätename mit, damit der Admin weiß, wessen Handy das ist.
   - Der Server legt ein Helfergerät im Zustand `beantragt` an. Die App erhält den Geräteschlüssel (32 Byte, Server speichert nur den Hash) und legt ihn im Schlüsselbund bzw. Keystore ab.
   - Gedrosselt wie das Einlösen heute.
3. **Profil.**
   - Felder: Name (Pflicht), Qualifikationen (Mehrfachwahl aus dem Katalog der Organisation, den die App mit dem Schlüssel lädt; ohne Freischaltung Freitext), Telefon (optional, mit dem Satz „nur für die Einsatzleitung, wenn die App nicht erreichbar ist“).
   - Das Profil liegt nur auf dem Handy und lässt sich jederzeit ändern.
4. **Freischalten.**
   - Der Admin sieht in der Verwaltung unter „Helfergeräte“ Name, Gerätename und Zeitpunkt und schaltet frei oder lehnt ab.
   - Später kann er sperren oder entfernen. Wer wann geschaltet hat, wird gespeichert.
   - Die App fragt im Vordergrund nach und zeigt „Freigeschaltet“.
5. **Liste.**
   - Die Startseite zeigt die **laufenden Einsätze der Organisation**, an denen Selbstanmeldung offen ist.
   - Je Einsatz stehen Stichwort, Ort als Text, Beginn und „geführt von <Instanz>“.
   - Keine Lage, keine Kräfte, keine Karte.
   - Dazu die Knöpfe „Einsatz-QR scannen“ und „Profil“.
6. **Ich bin dabei.**
   - Ein Blatt zeigt Einsatz, Profil (nur lesen, mit „Ändern“) und Ziel (optional, Einheit oder Fahrzeug, Vorgabe „Teilt mir die Einsatzleitung zu“).
   - Dazu die Häkchen „Mich orten lassen“ und „… auch als Person“, beide nur, wenn die Organisation Ortung erlaubt.
   - Ein Einwilligungssatz und der Knopf „Anmelden“.
   - Der Server legt die Helfer-Kopplung `unbestaetigt` an, dazu Gerätekonto und Sitzung wie beim Einlösen heute. Ab dann gilt der Ablauf aus LLH-2092 (`wartet`, `aktiv`, Ortung, Aufträge).
7. **Bestätigen** (Leitung, unten unter „Oberfläche“): mit Profil und „Als Kraft aufnehmen“.
8. **Ich bin raus.**
   - Unter „Angemeldet“ beendet der Knopf „Ich bin raus“ nach einer Rückfrage die Kopplung (Grund `abgemeldet`).
   - Ist die Person als Kraft aufgenommen, wird sie **entlassen** wie über `…/stand-down`: ETB „Helfer <Name> hat sich abgemeldet, entlassen“ und Zeitachse.
   - Die App kehrt zur Startseite zurück; das Profil bleibt.

**Einsatz-QR bleibt.**
- Der Einsatz-QR funktioniert unverändert und ist der Weg ohne Freischaltung, an einem fremden ELW oder für Spontanhelfer.
- Neu füllt die App dabei das Profil selbst aus und schickt Qualifikationen und Telefon mit.
- Zeigt der QR auf einen anderen Server als die Heimat, meldet sie sich **für diesen Einsatz** dort an; die Heimat bleibt gespeichert.

### Ablauf: geteiltes Gerät

- **Einrichten:** Heimat und Freischaltung wie oben. Das Gerät heißt in der Verwaltung „geteilt“ (eigene Kennzeichnung), etwa „Bereitschaftsgerät 2“.
- **Kein Profil:** Name, Qualifikationen und Telefon fragt das Anmelden-Blatt **jedes Mal** ab und vergisst sie mit dem Ende der Kopplung.
- **Person wechseln:** „Ich bin raus“, dann „Ich bin dabei“ mit dem neuen Namen. Das sind zwei Einträge im ETB und eine neue Bestätigung. So ist jede Aufnahme einer Person zugeordnet.
- **Ortungsgerät der Einheit:** Wer das geteilte Gerät als Ortungsgerät der Einheit nutzt, meldet es mit Ziel Einheit oder Fahrzeug und ohne „als Person“ an, wie heute.
- **Umschalten:** Im Menü gibt es „Gerätenutzung ändern“. Der Wechsel von „Dein Handy“ zu „geteilt“ löscht das Profil.

### Server

**Helfergerät und Org-Einladung** (neue Tabellen an der Heimat, nicht gespiegelt):

- **`helfer_org_einladung`**:
  - Spalten: `org_id`, `code_hash` (eindeutig), `erstellt_von/_at`, `widerrufen_at`, optional `gueltig_bis` (Vorgabe: unbegrenzt) und `einloesungen`.
  - Es gibt höchstens eine gültige je Organisation; eine neue ersetzt die alte.
  - Recht: Admin der Organisation.
- **`helfer_geraet`**:
  - Spalten: `org_id`, `schluessel_hash` (eindeutig), `name_bei_antrag`, `geraetename`, `geteilt`, `zustand` (`beantragt` | `freigeschaltet` | `gesperrt`), `beantragt_at`, `geschaltet_von/_at`, `zuletzt_gesehen_at`.
  - Kein Profil.
  - Ein abgelehnter Antrag wird gelöscht, nicht aufbewahrt.
- **Geräteschlüssel:**
  - Wird als `Authorization: Bearer` gesendet, nur an die Routen des Helfergeräts. Er ist kein Sitzungs-Cookie und öffnet keine andere Route.
  - Fehlt der Schlüssel, ist er gesperrt oder unbekannt, antwortet der Server mit 401. Die App zeigt „Freischaltung entzogen“ und bietet den Einsatz-QR an.
- **Routen** (Namen nach Glossar `scripts/api-routen-woerter.tsv`; im Plan festgelegt: eigener Namensraum `/api/helper-devices`, damit der Schlüssel nie an die Cookie-Routen unter `/api/devices` gerät, und ohne Org im Pfad wie `/api/org-settings`):
  - Admin (Org aus dem angemeldeten Benutzer):
    - `POST /api/helper-devices/invitations` (QR anlegen oder ersetzen)
    - `POST /api/helper-devices/invitations/revoke`
    - `GET /api/helper-devices`
    - `POST /api/helper-devices/{id}/confirm|reject|deactivate|reactivate`, `DELETE /api/helper-devices/{id}`
  - Gerät, öffentlich gedrosselt: `POST /api/helper-devices/enroll {code, name, device_name, shared}` → 201 mit Schlüssel.
  - Gerät, mit Schlüssel:
    - `GET /api/helper-devices/me` (Zustand der Freischaltung)
    - `GET /api/helper-devices/me/qualifications`
    - `GET /api/helper-devices/me/incidents`
    - `GET /api/helper-devices/me/incidents/{id}/targets`
    - `POST /api/helper-devices/me/incidents/{id}/join`
- **Liste** (`…/me/incidents`):
  - Enthält aktive Einsätze der Organisation des Geräts, geführt an der Heimat oder als Spiegel an ihr.
  - Nur solche, an denen **Selbstanmeldung offen** ist: neue Spalte `einsatz.helfer_selbstanmeldung`, Vorgabe an, über den Spiegel mitgeliefert.
  - Felder: ID, Stichwort, Ort (Text), Beginn, führende Stelle, `vermittelt: bool` und `erreichbar: bool`. Bei einem Spiegel ist das ELW „erreichbar“, wenn `instanz_kopplung.zuletzt_gesehen_at` jünger als 3 min ist.
  - Kein Einsatzkopf darüber hinaus.
- **Beitreten** (`…/join`):
  - Body: `{profile{name, qualifications[], phone?}, target?, track, track_person}`.
  - Die Antwort entspricht dem Einlösen heute: 201, `Set-Cookie lifeline_sid`, `HelferZustand`.
  - Dieselbe Transaktion und dieselben Prüfungen wie `redeem`, nur ohne Einladung. Statt der Einladung prüft der Server Freischaltung, Organisation, Einsatz aktiv und Selbstanmeldung offen.
  - Je Helfergerät gibt es höchstens eine offene Helfer-Kopplung; eine neue beendet die alte (wie ein neuer Scan heute).
- **Profilfelder an der Kopplung** (`geraet_kopplung`, Migration):
  - `qualifikationen` (Text, Labels kommagetrennt, je Label 60 Zeichen, höchstens 10), `telefon` (Text, 30 Zeichen, nur Ziffern, Leerzeichen, `+`, `/`, `-`), `helfer_geraet_id` (nullbar), `ortung_gewuenscht`.
  - Der Anzeigename heißt weiter `anzeigename`. Die Zeichenregel aus LLH-2193 (keine Steuer- oder Formatzeichen) gilt für alle drei Textfelder.
  - `redeem` nimmt dieselben optionalen Felder an.
- **Ortung als Häkchen** (Entscheidung 4):
  - `helfer_einladung` und Selbstanmeldung gehen auch ohne „Ortung im Einsatz“. Die 403 beim Einladen entfällt.
  - `track` und `track_person` werden abgewiesen (422), wenn die Organisation sie nicht erlaubt.
  - Ohne `track` antwortet `PUT /api/devices/me/position` mit 403 `tracking_not_requested`. Die App startet dann keinen Ortungsdienst.
  - Unter Android läuft der Vordergrund-Dienst für Aufträge (`remoteMessaging`, ADR-0111) weiter, ohne Typ `location`.
- **Bestätigen mit Aufnahme** (`POST …/helpers/{gid}/confirm`, erweitert):
  - Neues Feld `admit: {staerke_position, funktion?}`: Es legt in derselben Transaktion eine Ad-hoc-Kraft an (`einsatz_personal`, Name aus `anzeigename`, `funktion` Vorgabe = höchste Qualifikation nach Katalog-Sortierung) und setzt `person_id` darauf.
  - Alternativ gibt es wie heute `person_id` (vorhandene Kraft), neu auch `personal_id` (Stammsatz disponieren).
  - Ohne `admit`, `person_id` und `personal_id` bleibt es bei der Bestätigung ohne Kraft (wie heute).
  - **Person-Zuordnung ohne Ortung:** `person_id` setzt heute `person_gewuenscht` voraus (422 `person_not_requested`). Neu trennt der Server „Kraft zugeordnet“ von „Person orten“. Die 422 gilt nur noch für das Orten der Person (`track_person`), nicht für die Zuordnung.
  - Die Zuordnung ist nötig, damit „Ich bin raus“ die Kraft entlassen kann und Aufträge an die Person gehen.
  - Ein ETB-Eintrag: „Helfer <Name> bestätigt, als Kraft aufgenommen (<Einheit>)“.
- **Ich bin raus** (`POST /api/devices/me/leave`):
  - Beendet die Kopplung mit Grund `abgemeldet`.
  - Ist eine Kraft zugeordnet und aktiv, entlässt der Server sie in derselben Transaktion (Logik von `entlassen_tx`, Akteur = Gerätekonto, ETB wie oben).
  - Unbestätigt: kein ETB (LLH-2193). `POST /api/auth/logout` bleibt das stille Abmelden (Gerät entfernt, Server gewechselt) ohne Entlassung.

### Vermittlung Hub → führendes ELW (Entscheidung 3)

Muster wie LLH-2119 und ADR-0109: neue, additive Felder im `SpiegelPaket` (`serde(default)`).
Ein älteres ELW ignoriert sie; der Hub merkt das an der fehlenden Quittung (unten).

- **Am Hub (Heimat, Spiegel):**
  - Die Selbstanmeldung bzw. das Einlösen eines Einsatz-QR am Hub für einen Spiegel-Einsatz legt die Helfer-Kopplung wie lokal an, mit Gerätekonto, Sitzung und Push. Zusätzlich bekommt sie `vermittelt_an` (`instanz_kopplung_id`) und eine zufällige `ferne_kennung` (UUID).
  - `geraet_kopplung` ist nicht gespiegelt; der Schreibschutz des Spiegels betrifft sie nicht.
    Heute widerruft das Übernehmen des Spiegels alle Gerätekopplungen am Spiegel
    (`geraet::repo::widerrufe_am_spiegel`, `uebernehmen.rs:917`). Davon sind vermittelte
    Kopplungen ausgenommen. Ziel- und Personen-IDs der vermittelten Kopplung sind die des Spiegels
    am Hub; übersetzt wird beim Vermitteln über die Spiegel-Zuordnung.
  - Einsatz-QR gibt es am Spiegel weiterhin nicht (die Einladung legt der Führer an). Am Hub kommt man in einen Spiegel-Einsatz also nur über Liste und Freischaltung.
- **Hub → ELW (Antwort des Abgleichs):** `helfer_meldungen: [{kennung, einsatz, art, daten, seit}]`.
  - `art` ist eine der Meldungen:
    - `angemeldet` (Profil, Wunschziel, Ortungswunsch)
    - `ziel_geaendert`
    - `abgemeldet` (still)
    - `raus` (entlassen)
    - `pausiert` / `fortgesetzt`
    - `quittung` (Auftrag angenommen, abgelehnt, erledigt, mit Auftrag und Empfänger)
  - Die Meldungen stehen am Hub in einer kleinen Warteschlange `helfer_vermittlung_ausgang` und werden erst mit der Quittung des ELW gelöscht. So geht nichts verloren, wenn ein Abgleich abbricht.
- **ELW → Hub (Anfrage des Abgleichs):** `helfer_entscheide: [{kennung, art, daten}]` und `helfer_meldung_quittungen: [ids]`.
  - `art` ist eine der Entscheidungen:
    - `bestaetigt` (Ziel, Ortungsgerät, ob Person zugeordnet)
    - `abgelehnt`
    - `ziel_gesetzt`
    - `beendet` (Grund)
    - `verlaengert`
  - Der Hub schreibt sie auf seine vermittelte Kopplung. Die App sieht den Zustand wie heute über `GET /api/devices/me`.
- **Am ELW:**
  - Die Meldung `angemeldet` legt eine **ferne Helfer-Kopplung** an: eine `geraet_kopplung` mit `ansicht='helfer'`, `instanz_kopplung_id`, `ferne_kennung`, Profil und Wunschziel, aber **ohne** `benutzer_id` und ohne Sitzung.
  - Die Liste „Wartende Helfer“ zeigt sie mit dem Zusatz „über <Hub>“.
  - Bestätigen, Ablehnen, Kraft aufnehmen, Entfernen und Verlängern laufen lokal wie bei jeder Helfer-Kopplung und erzeugen einen `helfer_entscheid` für den Hub.
  - `raus` entlässt lokal die Kraft; `quittung` läuft lokal durch `status_folgt` wie eine Quittung aus der App.
- **Positionen:**
  - Der Hub hält für eine vermittelte, aktive Kopplung **nur die letzte Position im Speicher**, kein Schreiben in den Spiegel.
  - Das ELW fragt sie im Abgleich ab wie die Einwurf-Positionen aus LLH-2119 (`helfer_positionen_gewuenscht: [kennung]` → `helfer_positionen: [{kennung, lat, lon, genauigkeit, zeitpunkt}]`).
  - Das ELW schreibt sie über den Positionsbaustein ans Ziel; Drossel, Vorrang und Ende gelten wie heute.
  - ADR-0109 bleibt unberührt, weil es ein eigener, gleich gebauter Weg ist.
- **Aufträge:**
  - Das ELW legt Aufträge an wie heute (Empfänger Einheit, Fahrzeug oder Person). `auftrag` und `auftrag_empfaenger` werden an den Hub gespiegelt.
  - Der Hub stellt sie beim **Übernehmen des Spiegels** seinen vermittelten Kopplungen zu: Push über sein Relais unter iOS, gehaltene Verbindung unter Android. Neu ist ein Auslöser in `uebernehmen.rs`, der für neue Empfängerzeilen den Pager wie `routes/auftrag.rs` aufruft. Die Zuordnung der Ziel-IDs läuft über die Spiegel-Zuordnung.
  - Die Spalte `helfer_gesendet` ist schon heute nur lokal (`spiegel/schema.rs:18-22`) und passt dazu.
  - Quittungen aus der App gehen am Hub nicht in den Spiegel, sondern als Meldung `quittung` ans ELW. Die App bekommt sofort 202 „wird übermittelt“ und zeigt den Zustand, sobald der gespiegelte Empfänger ihn trägt (≈ 5–10 s).
- **Erreichbarkeit:**
  - Hat das ELW sich länger als 3 min nicht gemeldet, zeigt die Liste am Einsatz „ELW gerade nicht erreichbar, Anmeldung wird zugestellt, sobald es sich meldet“.
  - Die App zeigt im Zustand „wartet“ denselben Satz.
  - Die Frist von 2 h für `unbestaetigt` gilt unverändert.
- **Führungswechsel:** Wie heute enden alle Helfer-Kopplungen eines Einsatzes, dessen Führung wechselt. Das betrifft auch die vermittelten am Hub und die fernen am ELW (`beende_alle_im_einsatz` erfasst beide).
  - Grund an der App: „Die Führung des Einsatzes ist gewechselt“.
  - Die App zeigt den Einsatz danach wieder in der Liste. „Ich bin dabei“ ist **ein Tippen**, weil das Profil gespeichert ist.
  - Eine automatische Übernahme ist ein späterer Schritt.
- **Protokoll:**
  - Die Felder sind additiv, `PROTOKOLL` bleibt 6.
  - Das ELW meldet die Fähigkeit `helfer_vermittlung` im Melden (`MeldenAnfrage`, wie `rolle_mitarbeit`).
  - Ohne diese Fähigkeit zeigt der Hub den Einsatz in der Liste mit „Anmeldung nur vor Ort per QR“ und nimmt `join` nicht an (409 `relay_unsupported`).
- **Datenschutz der Vermittlung:**
  - Der Hub reicht Profil und Positionen nur an das ELW weiter, das den Einsatz führt.
  - Er hält die Position nur im Speicher und die Meldungen nur bis zur Quittung.
  - Kein Protokoll trägt Name, Telefon oder Koordinaten.

### Oberfläche (Web)

Neue Seite und neue Bausteine; Entwurf über das Design System nach `frontend/AGENTS.md`
(„Größere UI-Entwürfe über das Design System“) in der Umsetzung.

- **Verwaltung → Organisation → „Helfergeräte“ (Admin):**
  - Org-QR anzeigen, drucken, ersetzen, widerrufen.
  - Listen „Beantragt“ (Freischalten, Ablehnen), „Freigeschaltet“ (Name, Gerät, geteilt, zuletzt gesehen, Sperren, Entfernen) und „Gesperrt“.
  - Ein Zähler „N Geräte warten auf Freischaltung“ steht in der Verwaltung.
- **Einsatz → Einstellungen → Geräte → Helfer:**
  - Neuer Schalter „Selbstanmeldung aus der App“ (Vorgabe an).
  - Der Knopf „Helfer einladen“ ist auch ohne Ortungsschalter da.
- **Wartende Helfer:**
  - Die Zeile zeigt Name, Qualifikationen, Telefon (Symbol), Wunschziel, „möchte geortet werden“ und gegebenenfalls „über <Hub>“.
  - **Bestätigen-Dialog:**
    - Abschnitt „Als Kraft aufnehmen“ (Vorgabe an) mit Stärke-Position (Vorschlag aus der Qualifikation, siehe „Dem Bauenden überlassen“) und Funktion.
    - Alternativen: „Vorhandene Kraft“ (Vorschlag nach Name) oder „Aus Stammdaten“.
    - Ziel (Pflicht, wenn geortet werden soll).
    - Ortungsgerät wie heute.
  - „Alle bestätigen“ für mehrere Wartende mit den Vorgaben (Aufnahme an, ohne Ziel).
- **Kräfteübersicht:** Eine aufgenommene Kraft trägt ein kleines Symbol „Helfer-App“. Das Telefon steht im Seitenblick der Person, nur für die Leitung.

### Die Helfer-App (iOS und Android)

**Kern** (`HelferKern`, `helferkern`): Der Zustandsautomat bekommt eine Ebene davor:

```
Einrichten ──► Heimat ──► (Profil, nur eigenes Handy) ──► Zuhause
  │ „geteilt“                                  ▲   │ Ich bin dabei / Einsatz-QR
  └──────────────────────────────► Heimat ─────┘   ▼
                                       Anmelden → Unbestaetigt → Aktiv ⇄ Pausiert/Ruht → Beendet
                                                                                       │
                                                                     Zuhause ◄─────────┘
```

- `Zuhause` kennt `freischaltung` (`keine` | `beantragt` | `freigeschaltet` | `entzogen`) und die Liste.
- Neue Ereignisse: `eingerichtet(nutzung)`, `orgQrGescannt`, `freigeschaltet`, `entzogen`, `listeGeladen`, `dabei(einsatz)`, `raus`.
- `Beendet` führt mit „Weiter“ nach `Zuhause` statt nach `Start`.
- **Antwortentscheidung neu:**
  - 401 an Routen mit Geräteschlüssel → `entzogen` (keine Kopplung betroffen).
  - 409 `relay_unsupported` → Hinweis „nur vor Ort per QR“.
  - 403 `tracking_not_requested` → Ortungsdienst nicht starten (keine Ruhe-Schleife).
- **Profil:** Prüfregeln (Längen, Zeichen, Telefonformat) stehen im Kern. Gemeinsame Fälle kommen in `src-tauri/faelle/helfer-profil.json` und `helfer-einrichtung.json`.
- **Texte** der neuen Seiten und Gründe stehen im Kern (`Anzeige`).

**Ablage auf dem Gerät:**

| Was | iOS | Android |
| --- | --- | --- |
| Heimat (Server-Ursprung), Nutzung (eigen/geteilt) | `UserDefaults` | `SharedPreferences` |
| Geräteschlüssel | Schlüsselbund, `AfterFirstUnlockThisDeviceOnly` | AES-GCM mit Keystore-Schlüssel (wie `Sitzungsablage`) |
| Profil (nur eigenes Handy) | Datei im App-Container, Data Protection `completeUntilFirstUserAuthentication`, vom Backup ausgenommen | verschlüsselt wie die Sitzung, `allowBackup="false"` gilt schon |
| Sitzung der Kopplung | wie heute | wie heute |

Der bisher gespeicherte Anzeigename wird beim ersten Start in das Profil übernommen und danach gelöscht.

**Seiten (neu oder geändert):**
1. **Willkommen:** „Lifeline Helfer auf deinem Handy“, Knopf „Los geht's“, darunter klein „Das ist ein geteiltes Gerät“.
2. **Heimat:** „Org-QR scannen“ (Kamera ganzflächig), darunter „Adresse eingeben“.
3. **Profil:** Name, Qualifikationen (Auswahlliste mit Suche), Telefon; Satz, wohin die Daten gehen.
4. **Zuhause:**
   - Kopf mit Heimat und Freischaltung („Wartet auf Freischaltung durch deine Organisation“).
   - Liste „Laufende Einsätze“ als Karten mit Stichwort, Ort, Beginn, „geführt von“ und gegebenenfalls „ELW gerade nicht erreichbar“.
   - Je Karte „Ich bin dabei“.
   - Unten „Einsatz-QR scannen“, im Menü „Profil“, „Heimat ändern“, „Gerätenutzung“.
   - Ziehen zum Aktualisieren; im Vordergrund lädt die Liste alle 30 s neu.
5. **Ich bin dabei** (Blatt): Einsatz, Profil-Zusammenfassung, Ziel optional, Ortungs-Häkchen, Einwilligung, „Anmelden“. Beim geteilten Gerät stehen hier die Profilfelder leer zur Eingabe.
6. **Wartet / Angemeldet / Beendet:** wie heute; „Angemeldet“ bekommt „Ich bin raus“ (mit Rückfrage), „Abmelden“ entfällt dort.

Gestaltung wie bisher: Tokens aus `scripts/design/tokens-nativ.mjs`, hell und dunkel, große Schrift,
VoiceOver und TalkBack. Je neue Seite gibt es einen Testzustand und Bilder (XCUITest bzw. Roborazzi).

### ADR-0153 (neu)

Titel-Vorschlag: „Ein freigeschaltetes Helfergerät sieht die laufenden Einsätze seiner
Organisation und meldet sich an seiner Heimat an; die Heimat vermittelt an die führende Instanz“.

- MUST: Der Geräteschlüssel eines Helfergeräts öffnet nur die Routen unter
  `/api/helper-devices/me` und ist kein Sitzungs-Cookie. Er gilt nur, solange das Gerät
  `freigeschaltet` ist.
- MUST: Die Liste zeigt nur aktive Einsätze der Organisation des Geräts mit offener
  Selbstanmeldung, und nur Stichwort, Ort, Beginn und führende Stelle.
- MUST: Jede Anmeldung, ob per Liste, Einsatz-QR oder vermittelt, bleibt `unbestaetigt`, bis die
  führende Einsatzleitung sie bestätigt (ADR-0101 und ADR-0111 unverändert).
- MUST: Die App spricht nur mit ihrer Heimat bzw. dem Server des gescannten Einsatz-QR. Eine
  vermittelte Kopplung hält Gerätekonto, Sitzung und Push an der Heimat.
- MUST: Die Heimat reicht Profil, Positionen und Quittungen nur an die Instanz weiter, die den
  Einsatz führt. Positionen hält sie nur im Speicher, Meldungen nur bis zur Quittung.
- MUST NOT: Profildaten außerhalb einer Helfer-Kopplung auf dem Server speichern.
- Prüfung: `verbiete` für Profilspalten an `helfer_geraet` in `migrations/`, `verlange` für die
  Routenliste des Geräteschlüssels.

### Datenschutz

- **DSFA-Vorlage** (`docs/datenschutz/dsfa-vorlage-ortung.md`): ergänzt um die Selbstanmeldung.
  - Daten: Profil (Name, Qualifikationen, Telefon) und Gerätename.
  - Zweck: Aufnahme in den Einsatz und Erreichbarkeit.
  - Rechtsgrundlage: Einwilligung mit der Anmeldung; bei Hauptamt die Dienstvereinbarung.
  - Speicherdauer: Profil an der Kopplung bzw. Kraft bis zur Löschung des Einsatzes; Helfergerät bis zum Entfernen, spätestens 12 Monate nach dem letzten Kontakt (Aufräum-Takt).
  - Empfänger: Einsatzleitung, bei Vermittlung zusätzlich der Hub als Übermittler.
- **Schwärzung:** `schwaerzung_registry` erfasst die neuen Spalten an `geraet_kopplung` (`qualifikationen`, `telefon`) und `helfer_vermittlung_ausgang`.
- **Einwilligungssätze:** Beim Profil steht „Deine Daten bleiben auf diesem Handy, bis du dich an einem Einsatz anmeldest“. Beim Anmelden steht, was an wen geht und bis wann.

### Doku

- Anwenderkapitel `helfer-anmelden` neu geschnitten:
  1. Handy einrichten
  2. Freischalten (Admin)
  3. Am Einsatz anmelden (Liste oder QR)
  4. Bestätigen und aufnehmen
  5. Ich bin raus
  6. Geteiltes Gerät
- Zusätzlich ein Abschnitt „Einsatz am ELW, Handy am Hub“.
- `docs/betrieb/helfer-app.md`: Heimat, Org-QR, Vermittlung, Fähigkeit `helfer_vermittlung`.
- arc42 und Laufzeitsicht nach `docs/architektur/AGENTS.md`.

## Umsetzungsaufgaben (nach Freigabe als Unteraufgaben von LLH-2313)

1. **ADR-0153** samt Prüfung; Wurzel- und Bereichs-`AGENTS.md` (`src/`, `ios/Helfer`, `android/helfer`).
2. **Server, Heimat:**
   - Helfergerät, Org-Einladung, Geräteschlüssel, Liste, Selbstanmeldung (`join`), Einsatz-Schalter.
   - Profilfelder, Ortung als Häkchen, Bestätigen mit Aufnahme, „Ich bin raus“.
   - Tests in `tests/helfer.rs` bzw. neuer Datei.
3. **Server, Vermittlung:**
   - Paketfelder, Ausgang mit Quittung, ferne Helfer-Kopplung am ELW, Positionen, Aufträge beim Übernehmen, Quittungen.
   - Fähigkeit `helfer_vermittlung`, Führungswechsel.
   - Tests in `tests/instanz_*.rs` mit zwei Instanzen.
4. **Frontend:** Verwaltung „Helfergeräte“ (Entwurf über das Design System), Schalter Selbstanmeldung, Wartende Helfer mit Profil und „über Hub“, Bestätigen mit Aufnahme, Kraft-Symbol.
5. **iOS:** Kern (Einrichtung, Zuhause, Profilprüfung, Antworten), Seiten 1–6, Ablage, Testzustände, Bilder.
6. **Android:** dasselbe.
7. **Doku und Datenschutz:** Anwenderkapitel, Betrieb, DSFA, arc42, Schwärzung.

Reihenfolge: 1 → 2 → (3, 4 parallel) → (5, 6 parallel, gegen den Server aus 2) → 7. Mit 2 ist
der Weg am Hub vollständig; 3 macht den ELW-Fall möglich und ist unabhängig von den Apps
testbar. Jede Aufgabe ist ein eigener PR gegen `alpha`.

**Bauen:** Server und Frontend laufen in der Cloud-Sitzung. Die Kerne testen hier (`swift test`,
Gradle ohne SDK); die Apps bauen und bebildern `ios-pruefung.yml` und `android-pruefung.yml`
auf GitHub. Lange Läufe gehen nach Projektregel auf Rubens Mac, sonst r-server.

## Getroffene Festlegungen (vom Entwurf gesetzt, zum Abnicken)

- Org-QR ohne Ablauf, ersetzbar und widerrufbar; ein abgelehnter Geräte-Antrag wird gelöscht.
- Geräteschlüssel als Bearer, getrennt von der Sitzung der Kopplung.
- Selbstanmeldung je Einsatz schaltbar, Vorgabe an.
- Ziel bei der Anmeldung optional; Pflicht nur, wenn geortet werden soll.
- „Als Kraft aufnehmen“ ist im Bestätigen-Dialog vorgewählt.
- Zuordnung einer Kraft ist unabhängig vom Orten der Person.
- „Ich bin raus“ entlässt, `logout` entlässt nicht.
- Vermittlung nur über Standardkopplung Hub ↔ ELW, Positionen nur im Speicher, Meldungen mit Quittung.
- Führungswechsel beendet auch vermittelte Kopplungen; Neuanmeldung ist ein Tippen.
- Ein ELW ohne Fähigkeit `helfer_vermittlung`: Liste zeigt „nur vor Ort per QR“.
- Helfergerät ohne Kontakt seit 12 Monaten wird gelöscht.

## Dem Bauenden überlassen

- Vorschlag der Stärke-Position aus der Qualifikation (Katalog hat heute keine Zuordnung): Vorgabe
  Mannschaft, Leitung ändert. Eine Zuordnung im Katalog ist eine eigene Aufgabe.
- Genaue Routen- und Spaltennamen nach Glossar und „Bezeichner-Sprache“.
- Grenzen der Warteschlange `helfer_vermittlung_ausgang` je Einsatz und Paketplatz (`SPIEGEL_MAX`).
- Ob die Liste am Zuhause per Live-Strom statt per Takt aktualisiert wird (Vorgabe Takt, weil das
  Helfergerät keine Sitzung hat).

## Offene Punkte

- **Verteilweg** (LLH-2373): Ohne externe TestFlight-Gruppe und APK-Release erreicht die App
  Helfende außerhalb des Teams nicht. Der Entwurf setzt den Verteilweg voraus, baut aber nicht darauf.
- **Alarmierung** (LLH-2379): Helfergerät und Liste sind ihre Grundlage. Entschieden wird dort.
