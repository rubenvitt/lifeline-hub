# Betreiberrolle für instanzweite Funktionen (LLH-2222)

Zunder: https://zunder.rubeen.dev/#/aufgabe/qtniitejobbk6i55g4qzsi4p · Route `entwurf` (E1, E2) ·
Herkunft: ADR-0116 (LLH-2187), SHOULD „Bestandsrouten bekommen ihre Mehr-Org-Regel mit der
Betreiberrolle“.

## Absicht

Die System-Rolle `admin` gilt für die ganze Instanz, vergeben wird sie aber in der
Benutzerverwaltung einer Org. 19 Routen hinter `AdminUser` wirken auf alle Orgs (Sicherung,
Datenträger, Anmeldewege, Karten-Registry). Trägt die Instanz mehr als eine Org, verwaltet der
Admin jeder Org den Server für alle. Heute entsteht produktiv nur beim Erststart eine Org
(`auth/bootstrap.rs`); die Lücke ist latent, wird aber mit dem ersten Weg zu einer zweiten Org
scharf.

## Ziele

- An einer Mehr-Org-Instanz kann der Admin einer Org keine instanzweite Einstellung lesen oder
  ändern, außer er ist Betreiber.
- Eine Ein-Org-Instanz verhält sich für ihren Admin wie bisher, ohne neue Konfiguration.
- Wer Betreiber ist, entscheidet, wer den Server betreibt, nicht die Benutzerverwaltung einer Org.

## Nicht-Ziele

- Lesezugriff des System-Admins auf Einsätze fremder Orgs (`FremdeinsatzLesezugriff::Serverweit`,
  `modul_freigabe`): LLH-2353.
- Vergabe der System-Rolle über die Benutzerverwaltung an Mehr-Org-Instanzen: LLH-2223
  (ADR-0134).
- Lesende Routen mit `darf_admin_bereich` (`GET /api/auth/providers/admin`,
  `GET /api/map/offline-maps/auto-update`, `GET /api/map/online-sources`): LLH-2224, LLH-2225.
  Hier nur ihr Unterschied Admin ↔ Betreiber (siehe „Entwurf“, Punkt 4).
- Ein Weg zu mehreren Orgs.

## Anti-Ziele

- Der Admin einer Ein-Org-Instanz muss nach dem Update etwas einstellen, um seine Karten zu
  verwalten.
- Eine Org-Verwaltung kann jemanden zum Betreiber machen.

## Ansätze

| Frage | Gewählt | Verworfen |
| --- | --- | --- |
| Wo lebt die Rolle? | **A:** Startoption `--betreiber <benutzername>` (mehrfach; `LIFELINE_BETREIBER`, kommagetrennt) | B eigene Rolle in der DB (Migration, Vergabe-Oberfläche, Notweg per Befehl, Schutz „letzter Betreiber“, Spur, darf nicht über Stammdaten wandern); C keine Rolle, ab zwei Orgs alles 403 (Karten und Anmeldewege an Mehr-Org-Instanzen nicht mehr verwaltbar) |
| Ohne Angabe | Ein-Org: jeder aktive System-Admin ist Betreiber; Mehr-Org: niemand | Erststart-Admin automatisch Betreiber (hängt an einem Konto, das umbenannt oder gelöscht werden kann) |
| Reichweite | alle 19 Routen, auch die lesenden | nur schreibende (Katalog, Bau-Status und Datenträger verraten Serverinterna) |
| Sicherung | Betreiber **und** ADR-0116 bleibt (ab zwei Orgs kein Klartext) | Klartext für den Betreiber (Download-Ordner des Browsers ist schwächer als der Befehl `backup`) |

## Entwurf

1. **Konfiguration** (`src/config.rs`): `--betreiber <benutzername>`, `Vec<String>`,
   `env = "LIFELINE_BETREIBER"`, `value_delimiter = ','`. Beim Start über
   `auth::benutzername::normalisiere` geführt; ein leerer Eintrag bricht den Start ab. Im
   `AppState` als `betreiber: Arc<[String]>` (normalisiert).
2. **Regel** (`src/auth/betreiber.rs`, neu): `async fn ist_betreiber(conn, &Benutzer, &[String])
   -> Result<bool>`:
   - kein aktiver System-Admin → `false`;
   - Liste nicht leer → Benutzername (NOCASE wie `idx_benutzer_benutzername_nocase`) in der Liste;
   - Liste leer → `SELECT COUNT(*) = 1 FROM organisation`.
   Eine Quelle für Extractor, `me` und Maskierung.
3. **Extractor** `BetreiberUser(pub Benutzer)` in `src/auth/session.rs` neben `AdminUser`: 401
   ohne Sitzung, 403 ohne System-Admin (wie bisher), `ForbiddenMit` mit kurzem Grund, wenn Admin,
   aber nicht Betreiber. Ersetzt `AdminUser` auf:
   - `GET /api/backup` (Org-Zahl-Prüfung und Verschlüsselung aus ADR-0116 bleiben),
   - `GET /api/system/storage`,
   - `PUT /api/auth/providers/{id}`,
   - 16 Kartenrouten: `POST /api/map/online-sources`, `GET …/catalog`, `PATCH`/`DELETE …/{id}`;
     `POST /api/map/offline-maps`, `GET …/catalog`, `GET …/existing`, `POST …/download`,
     `POST …/build`, `GET …/buildable-regions`, `GET …/build-status`,
     `PUT …/auto-update/settings`, `POST …/{id}/update-now`, `POST …/{id}/activate`,
     `POST …/{id}/cancel`, `DELETE …/{id}`.
4. **Maskierung**: `GET /api/map/online-sources` (Proxy-URL) und `GET /api/map/offline-maps`
   (Quell-URL ohne Geheimnis) zeigen den Klartext nur dem Betreiber statt jedem System-Admin;
   ebenso der technische Fehlertext in `GET …/auto-update`, falls LLH-2225 ihn an `ist_admin()`
   hängt.
5. **Anzeige**: `MeAntwort` (`GET /api/auth/me`) bekommt `betreiber` (nur gesendet, wenn wahr;
   im Schema optional, damit die Fixtures der übrigen Oberfläche bleiben; Codegen mitcommitten).
   Frontend: `istBetreiber` in `einsatz/schreibrecht.ts`; `DatentraegerWarnung`, Karten-Sektionen
   (`KartenOnlineSektion`, `KartenOfflineSektion`, `OnlineQuellenVerwaltung`,
   `OfflineKartenVerwaltung`, `AutoAktualisierungZeile`) und der Schalter in
   `pages/einstellungen/Anmeldeverfahren.tsx` fragen sie statt `system_rolle === 'admin'`.
   Rechtehinweis „nur Betreiber“ (`NUR_BETREIBER`, `rollenVokabular.ts`).
6. **Start-Log**: Nennt `--betreiber` ein unbekanntes oder kein Admin-Konto, eine Warnzeile; trägt
   die Instanz mehrere Orgs ohne `--betreiber`, eine Infozeile, dass niemand Betreiber ist.
7. **ADR-0135** (Folge zu ADR-0116, `status: akzeptiert`): Regeln „instanzweite Route zieht
   `BetreiberUser`“, „Betreiber nur per Startoption“, „ohne Angabe Ein-Org = jeder Admin“.
   Prüfung: `verbiete 'AdminUser' 'src/routes/system.rs'`, `verbiete 'AdminUser'
   'src/routes/backup.rs'`, `verlange 'BetreiberUser' …` je Datei; ADR-0116 bekommt im Kopf
   den Verweis auf die Fortschreibung, ihr SHOULD ist damit erfüllt.
8. **Doku**: `docs/betrieb/` (Startoption, Verhalten ab zwei Orgs), Anwenderdoku-Kapitel zur
   Verwaltung nur, wo „Admin“ instanzweite Bereiche nennt; Versionshinweis.

## Tests (je zuerst rot)

- `tests/betreiber.rs`, tabellengetrieben über alle 19 Routen: zwei Orgs, Admin ohne
  `--betreiber` → 403; Admin in `--betreiber` → nicht 403; Führungskraft → 403 wie bisher.
- Ein Org ohne `--betreiber`: Admin erreicht alle 19 Routen (bestehende Tests bleiben grün).
- Ein Org mit `--betreiber anderer`: Admin, der nicht genannt ist → 403.
- Groß-/Kleinschreibung des Namens in `--betreiber` egal.
- `GET /api/auth/me`: `betreiber` wahr oder fehlend in den drei Lagen.
- Maskierung: System-Admin ohne Betreiber sieht `***` (Erweiterung von
  `online_liste_maskiert_proxy_url_fuer_fuehrungskraft`).
- Unit-Tests der Regel in `src/auth/betreiber.rs`; Vitest für die Karten-Sektionen und
  `DatentraegerWarnung` mit `betreiber: false`.

## Dem Bauenden überlassen

Wortlaut der 403-Meldung und der Logzeilen, Form der Routentabelle im Test, ob
`BetreiberUser` die Org-Zahl selbst zählt oder einen Helfer ruft.
