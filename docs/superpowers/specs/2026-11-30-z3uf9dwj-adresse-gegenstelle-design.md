# Adresse der Gegenstelle: Kopplung nicht still umlenken, LAN-Entdeckung je Quelle

Zunder: https://zunder.rubeen.dev/#/aufgabe/z3uf9dwj6mvcsyeyxb49laz5 (LLH-2181, Befunde INST-02
und INST-03 aus dem Security-Review LLH-2165). Route `entwurf` (E1 mehrere Wege, E3 Backend und
Frontend). Lösungsweg am 30.11.2026 abgestimmt („passt“ zu den Empfehlungen 1a–4a, 5).

## Warum

Die Adresse, unter der eine Instanz ihre Gegenstelle erreicht, ist nicht signiert: Prüfwert und
Signatur binden Kennung und Schlüssel, nicht den Host. Wer die Adresse umlenkt, liest danach
signierten, aber lesbaren Verkehr mit (Stammdaten, Einsatzdaten, Anhänge). Zwei Wege führen
heute still dorthin:

- **INST-02:** `repo::create_or_renew_kopplung` überschreibt beim Erneuern einer bestehenden
  Kopplung `gegenueber_adresse` bedingungslos. Ein Admin der Org 2 kann so die Kopplung der Org 1
  über einen Proxy umleiten, ohne dass Org 1 einen Spureintrag bekommt.
- **INST-03:** Die LAN-Liste führt eine nachgemachte Ankündigung (gleiche Kennung, gleicher
  Fingerabdruck) mit der echten zusammen, und die Oberfläche übernimmt still `adressen[0]`.
  Außerdem fragt `neu_aufloesen` jede angekündigte Adresse ohne Pin an (auch 169.254.x.x, beliebiger
  Port), bis zu 8 × 30 s mitten im gemeinsamen Meldelauf.

## Ziele

1. Eine Adresse ändert sich beim Erneuern nur, wenn keine andere Org die Kopplung nutzt; jede
   Änderung steht in der Spur jeder aktiven Org.
2. Eine Ankündigung aus einer anderen Quelle ist ein eigener Listeneintrag; keine Adresse wird
   still gewählt.
3. Das Neuauflösen fragt nur Adressen in den eigenen Netzen an, dauert höchstens 10 s und hält den
   Meldelauf der übrigen Kopplungen nicht auf.

**Nicht-Ziele:** Die Adresse an eine signierte Aussage der Gegenstelle binden (eigene
Folgeaufgabe, Abschnitt „Nachzüge“). Kein neues Protokollfeld, keine Migration.

**Anti-Ziele:** Eine Kopplung mit nur einer Org (der Normalfall) darf durch die neue Regel nichts
verlieren. Ein Umzug der Gegenstelle bleibt per neuem Code möglich.

## Ansätze

| Punkt | Gewählt | Verworfen |
| --- | --- | --- |
| 1 Erneuern mit anderer Adresse | **a)** 409, solange eine *andere* Org eine aktive Zuordnung hat; sonst ändern und vermerken. Verhindert statt meldet; Mehr-Org-Instanzen entstehen produktiv nicht. | b) Annehmen und in allen Spuren vermerken: entdeckt erst hinterher. |
| 2 LAN-Liste | **a)** Ein Eintrag je Quelle (mDNS-Dienstname + Host), Hinweis „Mehrfach angekündigt“, eigener „Übernehmen“-Knopf je Adresse. | b) Nur Adressen aus den eigenen Subnetzen zeigen: ein LAN-Nachbar sitzt im selben Subnetz. |
| 3 Ziele von `neu_aufloesen` | **a)** Nur Adressen in den Subnetzen der eigenen Schnittstellen; nie Loopback, Link-Local, Multicast, unbestimmt. Port frei. | b) Nur private Bereiche (RFC 1918, ULA): ließe geroutete fremde Netze zu. |
| 4 Zeit und Meldelauf | **a)** Eigener Hintergrundjob, höchstens einer je Kopplung, Gesamtdeckel 10 s. | b) Im Lauf lassen und nur deckeln: blockiert weiter bis etwa 13 s. |

Grenze, die bleibt: mDNS ist unbeglaubigt. Ein Angreifer kann seine Adresse auch in die Antwort
unter dem echten Dienstnamen schieben; dann sieht die Trennung je Quelle nichts. Deshalb wählt die
Oberfläche keine Adresse mehr selbst, und Vertrauen entsteht weiter nur über Code, Prüfwert und
signierte Aussage (ADR-0029: „Eine Ankündigung im LAN begründet kein Vertrauen“).

## Entwurf

### 1 Erneuern (INST-02) — `src/instanz/repo.rs`, `src/routes/instanz.rs`

- `create_or_renew_kopplung` bekommt die einlösende Org (`org_id: Option<i64>`; `None` an der
  erreichten Seite, die keine Adresse speichert). Weicht `adresse` von `alt.gegenueber_adresse` ab
  und hat die Kopplung eine aktive Zuordnung einer **anderen** Org, endet der Aufruf mit
  `AppError::Conflict`: „Diese Instanz ist hier schon unter `<alte Adresse>` gekoppelt. Die Adresse
  ändert sich nur, solange keine andere Organisation die Kopplung nutzt.“ Die Prüfung sitzt in
  derselben Transaktion wie das UPDATE. Sie gilt für beide Arten.
- Der Aufruf liefert neben der ID die Adresse davor (z. B. `Erneuert { id, adresse_vorher }`), damit
  `einloesen` nach dem Commit für jede aktive Org `InstanzAdresseGeaendert` in die Spur schreibt,
  wenn sich die Adresse geändert hat (eigene Org mit dem Admin als Akteur, andere ohne Akteur; nach
  der Regel oben gibt es dann keine anderen, die Schleife bleibt trotzdem allgemein).
- Damit der Code nicht verbraucht wird, bevor der 409 kommt: Die einlösende Seite prüft vor
  `send_einloesen` (lokal, ohne Netz), ob eine Kopplung mit der Kennung schon besteht, kennt die
  Kennung aber erst aus der Antwort. Der Code ist dann verbraucht. Das nehmen wir hin: Der Fall
  ist ein Angriff oder ein Bedienfehler an einer Mehr-Org-Instanz; der Text sagt, was zu tun ist.

### 2 LAN-Liste (INST-03) — `src/instanz/entdeckung.rs`, Frontend

- `InstanzGefunden` bekommt eine interne Quelle (`quelle`, `#[serde(skip)]`, aus
  `ResolvedService::fullname` und `host`) und ein neues Wire-Feld `mehrfach: bool`.
- `zusammenfuehren` vereinigt nur Ankündigungen mit gleicher Kennung, gleichem Fingerabdruck **und**
  gleicher Quelle. Danach setzt es `mehrfach` an jedem Eintrag, dessen Kennung und Fingerabdruck in
  einem anderen Eintrag wiederkommen. Obergrenzen bleiben (`INSTANZEN_MAX`, `ADRESSEN_MAX`).
- `suche_kennung` (Neuauflösen) sammelt weiter die Adressen aller passenden Einträge; die Auswahl
  grenzt Abschnitt 3 ein.
- Oberfläche (`frontend/src/instanz/InstanzkopplungSeite.tsx`): Jede Adresse eines Eintrags steht mit
  eigenem „Übernehmen“-Knopf da. Bei `mehrfach` ein Warnhinweis am Eintrag: „Mehrfach angekündigt –
  Adresse vor dem Übernehmen prüfen.“ `rowKey` nimmt die Adressen mit auf. Typ-Codegen und beide
  generierten Dateien laufen mit.

### 3 Ziele von `neu_aufloesen` — `src/instanz/entdeckung.rs`, `src/instanz/melden.rs`

- Der `Sucher` bekommt `fn eigene_netze(&self) -> Vec<ipnet::IpNet>`. `MdnsSucher` liest die
  Schnittstellen über `if-addrs` (schon im Lockfile über `mdns-sd`, als direkte Abhängigkeit
  `=0.15.0`) und lässt Loopback- und Link-Local-Netze aus. Die Testattrappe liefert `127.0.0.0/8`,
  damit die Tests in `tests/instanz_vor_ort.rs` weiter über Loopback laufen.
- Eine Funktion `ist_erlaubt(adresse, netze)` lässt eine Adresse nur zu, wenn ihre IP in einem der
  Netze liegt und weder Multicast, unbestimmt noch Link-Local ist (169.254/16, fe80::/10, auch wenn
  ein Netz sie enthielte). Ein Hostname statt einer IP ist nie erlaubt (Ankündigungen liefern IPs).
- `neu_aufloesen` filtert die gefundenen Adressen damit, bevor es eine anfragt.

### 4 Hintergrundjob — `src/instanz/melden.rs`

- Statt `neu_aufloesen` im Meldelauf aufzurufen, startet `melden_einmal_mit` bei einem Netzfehler
  einer Direktkopplung einen Job (`tokio::spawn`), wenn für diese Kopplung (Schlüssel: eigene
  Kennung + Kopplungs-ID, weil Tests mehrere Instanzen in einem Prozess fahren) keiner läuft. Der
  Meldelauf vermerkt den Fehlversuch wie heute und macht mit der nächsten Kopplung weiter.
- Der Job läuft unter `tokio::time::timeout(10 s)`. Findet er die Gegenstelle, speichert er Adresse
  und Pin samt Spur (wie heute) und meldet sich dort einmal (`melden_einmal_mit(…, false)`).
  Antwortet eine Adresse ungültig, schreibt er nur `letzter_fehler` (ohne `fehlversuche` und
  `naechste_meldung_at` anzufassen), damit die Seite den Grund weiter zeigt. Nach Ablauf der Frist
  bleibt alles, wie der Meldelauf es hinterlassen hat.
- Die bestehenden Tests, die nach `melden` sofort die neue Adresse erwarten, warten auf den
  Zustand (Abfrage mit Frist), nicht auf eine feste Zeit.

## Tests (Akzeptanzkriterien)

- `repo`/Route: Erneuern mit anderer Adresse bei aktiver Zuordnung einer anderen Org → 409,
  Adresse unverändert; mit gleicher Adresse → erneuert; nur eigene Org, andere Adresse →
  geändert und `instanz_adresse_geaendert` in deren Spur.
- `entdeckung.rs`: Eine Fälschung mit gleicher Kennung und gleichem Fingerabdruck aus anderer Quelle
  ist ein eigener Eintrag, beide mit `mehrfach`; gleiche Quelle wird weiter vereinigt.
- `entdeckung.rs`: `ist_erlaubt` lehnt Adressen außerhalb der Netze, 169.254.x.x, fe80::, Multicast
  und Hostnamen ab.
- `tests/instanz_vor_ort.rs`: Eine angekündigte Adresse außerhalb der erlaubten Netze wird nie
  angefragt; der Meldelauf einer zweiten Kopplung läuft weiter, während der Job sucht.
- Frontend: je Adresse ein Knopf, Hinweis bei `mehrfach`.

## Dem Bauenden überlassen

Namen der neuen Funktionen und Typen (nach der Bezeichner-Regel), die genaue Form des Rückgabewerts
von `create_or_renew_kopplung`, die Platzierung des Hinweises in der Liste.

## Nachzüge

- Adresse der Standardkopplung an eine signierte Aussage der Gegenstelle binden (eigene
  Zunder-Aufgabe).
