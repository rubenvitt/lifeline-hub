# Führungsfunktionen — Regeln

Gilt für `frontend/src/fuehrung/`, `src/fuehrung/` und jede Stelle, die eine Führungsfunktion
speichert oder anzeigt (Erinnerung, Auftragsempfänger, Führungsstelle, Meldung, ETB „An“); ergänzt
`frontend/AGENTS.md`. Pfade relativ zu `frontend/src/`, sofern nicht `src/…` (Server).

**Führungsfunktionen** (LFH-549, `openspec/changes/archive/2026-09-30-lfh-549-funktionskatalog/design.md`):
geschlossener Katalog `fuehrung::Fuehrungsfunktion` (EL, S1–S7, Führungshilfspersonal, Fachberater;
`art` abgeleitet), Mandantenlabels und S7-Schalter in `org_fuehrungsfunktion`, Client liest nur
`GET /api/command-roles` (keine zweite Labelliste). Erinnerung, Auftragsempfänger und
Führungsstelle tragen eine **Codespalte neben dem Text** (Text = Freitext ohne Code bzw.
Bezeichnung bei FHP/FB, Prüfung `fuehrung::pruefe_funktion`); die Meldung trägt
`empfaenger_funktion` ohne Bezeichnung, also nur EL und Sachgebiete (FHP/FB 422, LLH-1214), und
die Wahl füllt einen leeren Freitext mit dem Kürzel vor; **kein Rückschluss vom Freitext auf
einen Code**, auch nicht „S3“ (Kodierung `funktion:<code>` nur über `fuehrung/funktionsOptionenKern.ts`).
Der Snapshot trägt nur das Label, **nie einen Personennamen** (er steht im ETB); die Besetzung löst
der Server zur Lesezeit auf (`fuehrung::aufloesung`). ETB-Vorschlag: Führungsstelle → nichts
(`anVorbelegung`) ist nur der erste Vorschlag der Rufname-Abfrage, er belegt keinen Eintrag vor
(LFH-894, `etb/AGENTS.md`); `etb_eintrag.von`/`an` bleiben Freitext.

**Wer eine Funktion trägt, sagt allein die Mitgliedschaft** (i6k6mzed,
`openspec/changes/archive/2026-11-09-i6k6mzed-stab-herausnehmen/design.md` D2, D7): `einsatz_mitgliedschaft.fuehrungsfunktion`,
gepflegt als Führungsstelle im Reiter „Zugriff“ (`pages/MitgliederAbschnitt.tsx`), dort mit
Katalog nur für Mitglieder mit `incident:leadership` („Zur Führung gehören“, LLH-2282; mitgeliefert
Einsatzleitung und Führungspersonal), sonst nur Freitext. Der Client fragt das nur über
`mitgliedFuehrt` (`einsatz/schreibrecht.ts`), nie über die Rolle; Regel und Server in
`src/AGENTS.md`, Benachrichtigungen (LLH-2064). Eine zweite
Zuordnung „Funktion → Name“ gibt es nicht. Server: Auflösung (`fuehrung::aufloesung`), Empfänger
(`benachrichtigung::aufloesung`, EL zuerst der Einsatzleiter der Führungsstelle), Kopf
(`meine_funktion`/`meine_funktion_code`/`meine_funktion_bezeichnung`/`meine_sachgebiete`,
`einsatz::MeineFelder`; „meine Stelle“ im Überblick liest die eigene Funktion von dort,
`openspec/changes/archive/2026-11-10-pkjvl5iy-eigene-stelle-alle-funktionen/design.md` D1), ETB-Snapshot (`einsatz::funktion`,
nur Kürzel bzw. Standardlabel, nie die Bezeichnung). Client: nur über
`fuehrung/besetzungAusMitgliedern.ts` aus `GET …/members` (Organigramm, Fernmeldeskizze,
Kommunikationsplan, Eigene Lage, Einsatzbericht, Empfängerfelder, Chat-Erwähnungen). Kein
Modulrecht: die Mitgliederliste liest jedes Mitglied. Mehrere Träger einer Funktion gelten alle,
Namen alphabetisch mit „, “ (`namensliste` hier und im Server). Gekoppelte Geräte bekommen keine
Auflösung, ein geschwärzter Einsatz keinen Namen (`einsatz.geschwaerzt_at`). Wire-Form
`AktuelleBesetzung`/`BesetzungsZustand` bleibt; erzeugt werden nur `personal` und `nicht_vergeben`.
Live: `PUT`/`DELETE …/members/…` verteilt `mitglieder` (Gate Einsatz-Lesezugriff) neben
`einsatz`; der Client invalidiert damit Mitglieder, Aufträge, Erinnerungen und Modulzähler.
