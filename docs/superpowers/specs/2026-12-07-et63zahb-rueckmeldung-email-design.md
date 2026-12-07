# Rückmeldung per E-Mail statt GitHub-Formular (LLH-2285)

Zunder: https://zunder.rubeen.dev/#/aufgabe/et63zahb4zuakqepotv57ko3

Größe: kleine Änderung (kurzes Design-Doc). Route `entwurf` wegen E1 (Weg in den Zunder-Eingang),
E2 (Regel „Rückmeldungen“ in `scripts/AGENTS.md`) und E3 (Frontend, `.github`/Anleitungen).

## Absicht

Ruben am Kapitel „Rückmeldung geben“ (30.11.2026): „GH Link ist garnicht verfügbar. Wir sollten
nur Email als den Weg benennen.“ Wer in der App „Rückmeldung geben“ wählt, soll nie auf einer
Seite landen, die er nicht öffnen kann, und das Kapitel nennt genau den Weg, den die App anbietet.

**Befund (07.12.2026):** Repository öffentlich, Issues an, Formular auf `alpha` vorhanden. Ohne
GitHub-Anmeldung leitet `issues/new?template=rueckmeldung.yml` aber auf `github.com/login` um; für
Einsatzkräfte ohne Konto ist das eine Sackgasse. Zudem hat `lifeline-hub.de` **keinen MX-Eintrag**:
Mails an rueckmeldung@lifeline-hub.de prallen heute ab. Das Mail-Routing richtet Ruben ein
(Vorbedingung für den Merge, eigene Aufgabe).

## Ziele

- Der Abschnitt „Fehler gefunden oder eine Idee?“ in der Übersicht der Hilfe bietet E-Mail als
  einzigen Weg: Adresse sichtbar und kopierbar, Knopf „E-Mail schreiben“ (`mailto:`), die Angaben
  Version, Oberfläche und Bereich der App als kopierbarer Text.
- Der Weg steht auch auf gekoppelten Geräten (bisher ausgeblendet, weil er ein GitHub-Konto
  brauchte).
- Kapitel `rueckmeldung` nennt nur E-Mail, auch für Sicherheitslücken (Betreff „Sicherheit:“).

## Nicht-Ziele

- Automatischer Einwurf der E-Mails in Zunder: vorerst übernimmt Ruben von Hand aus dem Postfach
  in „Lifeline Hub Eingang“; der automatische Weg wird eine eigene Aufgabe.
- GitHub-Formular, Workflow `rueckmeldung.yml` und `scripts/rueckmeldung/` bleiben unverändert
  bestehen, nur nicht mehr verlinkt (wer GitHub nutzt, kann es weiter).
- `SECURITY.md` bleibt (richtet sich an Entwickler auf GitHub, nennt beide Wege).
- Absturzbericht (`api/clientFehler.ts`) nutzt `gemerktesRoutenMuster` weiter, unverändert.

## Anti-Ziele

- Kein Knopf, der still nichts tut: Hat der Rechner kein Mailprogramm, bleiben Adresse und
  Angaben zum Kopieren und Abtippen sichtbar.
- Keine Kennungen in der Mail: weiter nur das Routenmuster (`/einsatz/:id/etb`), kein Name, kein
  Einsatz, keine Serveradresse. Eine Mail wird weitergeleitet; derselbe Grundsatz wie beim
  öffentlichen Issue.
- Kein Erklärsatz zur Bedienung (`frontend/AGENTS.md`, „Text erklärt nie die Bedienung“); der
  bisherige Satz „Das Formular öffnet sich in einem neuen Fenster …“ entfällt.

## Ansätze

1. **Mail-Link plus kopierbare Angaben (gewählt).** `mailto:` mit Betreff und vorbefülltem Text,
   daneben Adresse und Angaben zum Kopieren (`KopierbarerText`). Wirkt mit und ohne Mailprogramm,
   in allen Hüllen (Desktop `src-tauri/src/links.rs`, iOS `Linkregeln.swift`, Android
   `Linkregeln.kt` geben `mailto:` ans System).
2. *Nur `mailto:`.* Ohne Mailprogramm (typischer Einsatzrechner mit Webmail) passiert nichts —
   verworfen, verletzt das Akzeptanzkriterium.
3. *Nur Adresse und Text zum Kopieren.* Funktioniert immer, kostet aber jeden mit Mailprogramm
   Handarbeit — verworfen, Ansatz 1 schließt ihn ein.

Weitere Entscheidungen am Checkpoint (07.12.2026, Ruben): Formular bleibt still bestehen;
Übernahme nach Zunder von Hand, Automatik später; Weg auch auf gekoppelten Geräten;
Sicherheitslücken im Kapitel nur per E-Mail.

## Entwurf

- **`frontend/src/rueckmeldung/adresse.ts`:** `RUECKMELDUNG_FORMULAR` entfällt, dafür
  `RUECKMELDUNG_EMAIL = 'rueckmeldung@lifeline-hub.de'`. `rueckmeldungsAdresse` wird zu
  `rueckmeldungsAngaben(...)` (Text, eine Zeile je Angabe: `Version: …`, `Oberfläche: …`,
  `Bereich der App: …`; Bereich fehlt ohne Treffer) und `rueckmeldungsMailto(angaben)`
  (`mailto:` mit `subject=Rückmeldung` und den Angaben im `body`, per `encodeURIComponent`).
  Routenmuster und Oberflächen-Logik bleiben.
- **Oberfläche am gekoppelten Gerät:** `Gekoppeltes Gerät` vor der Plattform, also
  „Gekoppeltes Gerät · Browser“ bzw. „Gekoppeltes Gerät · iOS-App“.
- **`HilfePage.tsx`:** Abschnitt zeigt Frage, Adresse (`KopierbarerText`, Bezeichnung „Adresse“),
  Knopf „E-Mail schreiben“ als Link-Knopf (`href` = `mailto:`, kein `window.open`), Angaben
  (`KopierbarerText`, Bezeichnung „Angaben“). Sichtbar, sobald die Sitzung geladen ist, auch am
  Gerät und nach widerrufener Kopplung.
- **Kapitel `docs/anwender/kapitel/rueckmeldung.md`:** Abläufe „Rückmeldung per E-Mail“ und
  „Sicherheitslücke melden“ nur noch per E-Mail; Hintergrund: Mails sind nicht öffentlich, Namen
  und Einsatzinhalte trotzdem nicht hinein; Übernahme in die Aufgabenliste der Entwicklung von
  Hand; gekoppelte Geräte haben den Weg; Bild `hilfe-rueckmeldung.png` neu.
- **`scripts/AGENTS.md`, „Rückmeldungen“**, und Kopf von `scripts/rueckmeldung/einwurf.mjs`:
  App und Kapitel nennen E-Mail; das Formular bleibt als Weg für GitHub-Nutzer, unverlinkt; die
  Kopplung `adresse.ts` ↔ Formularfelder entfällt.
- **Tests:** `adresse.test.ts` und `HilfePage.test.tsx` auf Angaben und `mailto:` umstellen; am
  Gerät sichtbar; ohne Kennung im Link.

## Dem Bauenden überlassen

Genaue Zeilenform des Mailtexts, Gliederung der CSS-Klassen im Abschnitt, Wortlaut im Kapitel
innerhalb der Regeln von `docs/anwender/AGENTS.md`.

## Danach

- Aufgabe: Mail-Routing für `lifeline-hub.de` (MX) einrichten — vor dem Merge.
- Aufgabe: E-Mails automatisch in „Lifeline Hub Eingang“ einwerfen.
- Kriterium 6 von LLH-1544 neu bewerten (erfüllt mit Übernahme von Hand, sobald Mails ankommen).
