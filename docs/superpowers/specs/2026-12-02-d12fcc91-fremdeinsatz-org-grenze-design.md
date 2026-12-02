# System-Admin liest nur Einsätze der eigenen Org (LLH-2353)

Zunder: https://zunder.rubeen.dev/#/aufgabe/d12fcc91nczv534yr42b054n · Stand 02.12.2026, Grundlage `alpha` 34639452 · Route `entwurf` (E2: Regel in `src/AGENTS.md` und Invariante in `tests/cross_org.rs` kehren sich um).

## Befund (am Code bestätigt)

Drei Stellen lassen den System-Admin über die Org-Grenze, alle übrigen schneiden schon auf `ist_admin() && org_id == einsatz.org_id` (`einsatz/kontext.rs`, `routes/einsatz.rs` ×5, `routes/support.rs`, `routes/fuehrung.rs`, `aufbewahrung`, `fordere_schreibrecht_oder_admin`):

1. `Benutzer::fremdeinsatz_lesezugriff` (`src/auth/mod.rs:174`) gibt jedem Admin `Serverweit`. Daran hängen Liste (`einsatz::repo::liste_fuer`, kein Org-Filter), Org-Floor (`fordere_org_zugehoerigkeit`) und Lese-Policy (`lese_sperre`). Folge: Admin von Org A liest Liste, Kopf und jedes Untermodul eines Einsatzes von Org B.
2. `modul_freigabe` (`src/einsatz/berechtigung.rs:305`) gibt dem Admin jede Modulsperre frei, ohne Org-Vergleich; der Test-Spiegel `alte_entscheidung` (`:1890`) ebenso.
3. **Zusätzlich gefunden:** `OrgAbonnent::sieht` (`src/live/org.rs:116`) stellt jedem Admin die Live-Meldung `einsatzliste` jedes Einsatzes zu (`self.ist_admin || …`). Inhalt ist nur „Liste neu laden“, verrät aber, dass in Org B gerade etwas geschieht.

An einer Ein-Org-Instanz wirkt nichts davon anders als `EigeneOrg`. Produktiv entsteht heute nur beim Erststart eine Org; die Lücke ist latent wie bei LLH-2222/2223.

## Vorschlag

**V1. `Serverweit` entfällt.** Der System-Admin liest ohne Mitgliedschaft wie die Führungskraft: jeden Einsatz der eigenen Org (`EigeneOrg`). Auch der Betreiber aus LLH-2222 bekommt keinen Einsatz-Lesezugriff; er ist eine technische Rolle (Sicherung, Karten, Anmeldewege). Verworfen: an `ist_betreiber` binden (machte LLH-2353 von LLH-2222 abhängig und gäbe dem Server-Betreiber Einsicht in Patientendaten fremder Orgs, die er für seine Aufgabe nicht braucht).

**V2. Antwort wie bei der fremden Führungskraft.** Liste: der Einsatz fehlt. Einzelansicht und jede Unterroute: 403 „kein Zugriff“ (Org-Floor, `KeinLesezugriff(KeinMitglied)`), wie heute für die Führungskraft einer fremden Org (`tests/einsatz_kontext.rs`, `tests/cross_org.rs`). Das Ticket nennt 404; 404 für fremde Einsätze wäre eine Änderung des Org-Floors für alle Rollen und gehört, wenn gewünscht, in ein eigenes Ticket.

**V3. Modulsperre.** `modul_freigabe`: Admin-Freifahrt nur bei `benutzer.org_id == einsatz_org_id`. Ein fremder Admin mit Mitgliedschaft (etwa als Beobachter eingetragen) fällt damit in die normale Rollenprüfung: Er zählt dort auch nicht als „Führungskraft“, weil `darf_fremdeinsatz_lesen(einsatz_org_id)` für ihn falsch ist (wie LLH-1157). `alte_entscheidung` zieht mit.

**V4. Live-Meldung.** Feld `ist_admin` aus `OrgAbonnent` streichen; der Admin der eigenen Org ist über `org_weiter_leser` schon drin.

**V5. Regel festhalten als ADR-0136** (Folge zu ADR-0116, `status: akzeptiert`): „Kein Weg liest einen Einsatz über die Org-Grenze ohne Mitgliedschaft, auch nicht der System-Admin oder Betreiber.“ Prüfung:
```sh
verbiete 'Serverweit' 'src/auth/mod.rs'
verbiete 'self.ist_admin$' 'src/live/org.rs'
```
`src/AGENTS.md` (Abschnitt Admin-Schreibwege, „lesen darf er serverweit“), Glossar „Org-Floor“ und der Kopf von `tests/cross_org.rs` werden umgeschrieben. ADR-Nummer mit LLH-2222 (0135) und LLH-2223 (0134) abgestimmt. Die Prüfung verbietet zusätzlich `if benutzer.ist_admin() {` in `src/einsatz/berechtigung.rs`.

**V6. Anwenderdoku.** `docs/anwender/kapitel/rechte-im-einsatz.md:169` („liest jeden Einsatz, auch den einer anderen Organisation“) und `benutzer.md:123–124` („liest jeden Einsatz“) auf „jeden Einsatz der eigenen Organisation“. `benutzer.md` ergänzt LLH-2223 im selben Abschnitt; wer zuletzt merged, zieht nach.

## Tests (je zuerst rot)

- `tests/cross_org.rs`, zwei Orgs, Admin von Org A ohne Mitgliedschaft:
  1. `GET /api/incidents` enthält den Einsatz von Org B nicht.
  2. `GET /api/incidents/{b}` und eine Unterroute (`…/reports`) → 403.
  3. Gegenprobe: Einsatz der eigenen Org weiter lesbar, auch abgeschlossen nach der Schonfrist.
- `modul_freigabe` (Unit): Admin fremder Org mit Mitgliedschaft, Modul auf `fuehrungskraft` gesperrt → kein Zugriff; Admin der Einsatz-Org → Zugriff. HTTP-Probe über ein gesperrtes Modul in `tests/cross_org.rs`.
- `OrgAbonnent::sieht` (Unit): Admin von Org A bekommt `Einsatzleser` von Org B nicht, von Org A schon.
- `auth/mod.rs`: `admin_darf_fremdeinsatz_lesen` wird zu `admin_liest_nur_eigene_org`.
- Ein-Org: bestehende Suiten bleiben grün.

## Nicht-Ziele

- 404 statt 403 für fremde Einsätze (siehe V2).
- Vergabe der System-Rolle (LLH-2223), Betreiberrolle und instanzweite Routen (LLH-2222).
- Oberfläche: keine Änderung; der Client bekommt die Freigaben vom Server.

## Bilder

Reine Serveränderung ohne sichtbaren Unterschied an einer Ein-Org-Instanz. Als Nachweis: Einsatzliste des Admins von Org A an einer Demo-Instanz mit zweiter Org (per SQL), vorher mit, nachher ohne den Einsatz von Org B.

## Entscheidung

Ruben, 02.12.2026: wie empfohlen. `Serverweit` entfällt ersatzlos, fremde Einsätze antworten mit 403 wie bei der fremden Führungskraft, Regel als ADR-0136.
