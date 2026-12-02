# LLH-2341: LAN-Ankündigung signieren (Design)

Stand 02.12.2026. Nachzug aus LLH-2235 (#1836), Restrisiko R34.

## Problem in einem Satz

Kennung und Fingerabdruck stehen offen im TXT-Eintrag. Wer beides kopiert und aus mehr als 16
Quellen mit toten Adressen ankündigt, verbraucht `PROBEN_MAX`, bevor die echte Adresse dran ist.
Dasselbe geht schon eine Stufe früher: Der echte Sucher sammelt höchstens `ROH_MAX` = 1024
Ankündigungen je Suche, eine Flut davor verdrängt die echte ganz.

## Idee

Die Instanz unterschreibt in ihrer Ankündigung, **unter welchen Adressen sie gerade erreichbar
ist**, und **wann** sie das gesagt hat. Das Neuauflösen probt nur Adressen aus gültig signierten
Ankündigungen, die neueste zuerst. Ein Störer kann

- keine Signatur fälschen, also keine eigene Adresse unterschieben;
- eine echte Ankündigung nur wiederholen (Replay). Dann trägt sie aber nur Adressen, die die echte
  Instanz selbst genannt hat, und einen älteren Zeitstempel als die aktuelle. Wiederholungen
  derselben Signatur fallen zu einem Eintrag zusammen.

Die echte, aktuelle Ankündigung steht damit immer an erster Stelle der Proben, egal wie viele
Störer laufen. Die signierte Aussage über das Zertifikat (ADR-0029) bleibt als zweite Prüfung.

## D1: Was im TXT-Eintrag steht

Bisher: `k` Kennung, `n` Name, `f` Fingerabdruck, `pv` Protokoll. Neu dazu:

| Schlüssel | Inhalt | Größe |
|---|---|---|
| `pk` | öffentlicher Instanzschlüssel, Base64url | 43 Zeichen |
| `t` | Zeitpunkt der Signatur, Unix-Sekunden der ankündigenden Instanz | ~10 |
| `a` | Adressen zum Einlösen, kommagetrennt, IPv4 zuerst, wie `entdeckung::adressen` sie baut, ohne `https://` | ≤ 200 |
| `sig` | Ed25519-Signatur, Base64url | 86 |

Signiert wird ein fester Text, kein JSON:
`lifeline-ankuendigung/1 | Kennung | Fingerabdruck | t | a` (Trenner `\n`).
`f` muss zu `pk` passen (`basis32::fingerabdruck(pk) == f`), sonst gilt die Ankündigung als
unsigniert. Gebaut und geprüft wird mit dem Instanzschlüssel und `verify_strict` wie in
`signatur.rs`; ein eigener Präfix trennt die Ankündigung von allen JWS-Typen dort.

Größe: jeder TXT-String bleibt unter 255 Byte, der ganze Eintrag bei rund 450 Byte (RFC 6763
§6.2 nennt bis 1300 Byte unproblematisch). Passen nicht alle Adressen in `a`, fallen IPv6-Adressen
zuerst weg; höchstens `ADRESSEN_MAX` = 8.

Ältere Instanzen lesen die neuen Schlüssel nicht und merken nichts. Eine Protokollversion
(`PROTOKOLL`) muss dafür nicht steigen.

## D2: Neu signieren bei Adresswechsel

`mdns-sd` 0.22 meldet über `ServiceDaemon::monitor()` `IpAdd`/`IpDel`. Bei jedem solchen Ereignis
liest die Instanz ihre Schnittstellen (`if_addrs`, wie `netze_der_schnittstellen`), signiert neu und
registriert den Dienst mit dem neuen TXT-Eintrag erneut. `t` ist `max(jetzt, letztes t + 1)`, also
innerhalb eines Laufs streng steigend, auch wenn die Uhr zurückspringt.

## D3: Die Uhr im Einsatz-LAN

`t` wird **nicht** gegen die eigene Uhr geprüft. Es dient nur dazu, die Ankündigungen derselben
Instanz zu ordnen; alle Zeitstempel stammen von deren eigener Uhr, eine Abweichung zwischen zwei
ELW ohne NTP spielt keine Rolle.

Grenze: Springt die Uhr der ankündigenden Instanz über einen Neustart zurück (Gerät ohne
Pufferbatterie), kann ein mitgeschnittenes älteres Replay vor der aktuellen Ankündigung landen.
Auch dann trägt es nur Adressen, die die Instanz selbst genannt hat; je Signatur höchstens 8. Das
wird als Restgrenze in R34 benannt.

## D4: Neuauflösen (`adressen_fuer`)

1. Nach Kennung und Fingerabdruck filtern (wie heute).
2. Gültig signierte Ankündigungen (Signatur passt zum **gespeicherten** Schlüssel der Kopplung,
   nicht nur zu `pk`): nach `t` absteigend, gleiche Signatur nur einmal, Adressen aus `a` statt aus
   den A-/AAAA-Einträgen. Die Adressen der mDNS-Antwort zählen für signierte Ankündigungen nicht;
   eine wiedergegebene Ankündigung unter fremder Adresse bringt diese Adresse also nie in die Proben.
3. Danach unsignierte (Gegenstelle mit älterem Stand), wie heute abwechselnd je Quelle.
4. Ungültige Signatur oder `f` passt nicht zu `pk`: verworfen.
5. Weiter `is_erlaubt`, höchstens `PROBEN_MAX`, gestaffelt parallel (LLH-2235).

## D5: Sammeln im echten Sucher (`ROH_MAX`)

Damit eine Flut die echte Ankündigung nicht schon beim Sammeln verdrängt, prüft `MdnsSucher` die
Signatur gegen `pk` gleich beim Empfang (rund 50 µs je Ankündigung) und führt zwei Töpfe:
gültig signierte, je Signatur einmal, je Schlüssel nur die neuesten `ADRESSEN_MAX`; alles andere
unter dem bisherigen `ROH_MAX`. Gültige Signaturen kann nur der Besitzer des Schlüssels erzeugen;
eine Flut aus selbst erzeugten Schlüsseln füllt den Topf je Schlüssel, nicht den der echten
Instanz.

## D6: Liste „Im Netz gefunden“

- Gibt es für Kennung und Fingerabdruck eine gültig signierte Ankündigung, fallen unsignierte und
  falsch signierte mit denselben Werten weg, und Replays derselben Signatur aus anderen Quellen
  werden ein Eintrag. Der Hinweis „Mehrfach angekündigt“ bleibt damit für Instanzen mit neuem Stand
  aus, wenn nur kopiert wird; er bleibt für Gegenstellen mit älterem Stand.
- 32 Ankündigungen mit **eigenen** Kennungen verdrängen eine unbekannte Instanz weiter aus der
  Liste. Eine Grenze je Quelle hilft nicht: Quellen (Dienstname, Hostname) wählt der Störer selbst,
  und eigene Schlüssel kosten ihn nichts, eine Signatur unterscheidet ihn also nicht von einer
  echten unbekannten Instanz. Vorschlag: Ist die Liste gekürzt, steht darunter „Nicht alle
  gezeigt“; die Adresse von Hand geht immer. R34 behält diesen Rest.

## Verworfene Wege

- **Nur Kennung und Schlüssel signieren, ohne Adressen:** ein Replay mit eigener Adresse wäre
  gültig, das Problem bliebe.
- **Gültigkeitsfenster gegen die eigene Uhr** (wie `UHR_TOLERANZ_S` = 5 min): im Einsatz-LAN ohne
  NTP lehnte das echte Ankündigungen ab; das Ordnen nach `t` reicht.
- **Unsignierte ganz verwerfen, sobald eine Kopplung einmal signiert gesehen wurde:** bräuchte
  einen Merker an der Kopplung (Migration) und brächte nichts dazu, weil die gültig signierte
  ohnehin zuerst geprobt wird.
- **Grenze je Quelle statt global** für die Liste: siehe D6.

## Tests

- `tests/instanz_vor_ort.rs`: 20 Störquellen mit kopierter Kennung und kopiertem Fingerabdruck,
  toten Adressen und (a) ohne, (b) mit falscher Signatur, dazu die echte signierte Ankündigung als
  letzte: das Neuauflösen findet die echte Adresse in < 3 s.
- `tests/instanz_vor_ort.rs`: die echte signierte Ankündigung, wiedergegeben aus einer fremden
  Quelle mit fremder Adresse: diese Adresse wird nie angefragt (Zähler am Vermittler).
- Einheitstests `entdeckung.rs`: Signieren und Prüfen, `f` passt nicht zu `pk`, Reihenfolge nach `t`,
  Replay derselben Signatur ein Eintrag, Größe des TXT-Eintrags bei 8 Adressen, Topf im Sucher.
- Frontend: „Nicht alle gezeigt“ bei gekürzter Liste.

## Doku

- Neue ADR (Nummer vor dem Merge gegen alpha prüfen; 0128–0137 sind von parallelen Tickets
  belegt, also voraussichtlich **ADR-0138**): „Eine Instanz unterschreibt ihre Adressen in der LAN-Ankündigung;
  das Neuauflösen probt signierte zuerst, die neueste zuerst“. Ergänzt ADR-0123.
- R34 in Kapitel 11 nachziehen: Proben nicht mehr erschöpfbar; Rest: Multicast nötig, eigene
  Kennungen füllen die Liste, Uhrsprung zurück über Neustart.
- `src/AGENTS.md` Abschnitt Instanz, Kapitel 6 (Laufzeitsicht, Direktkopplung).
- Keine Migration.

## Entscheidung

Ruben hat den Entwurf am 02.12.2026 freigegeben (alle vier Empfehlungen: Weg wie oben,
unsignierte nachrangig weiter proben, Zeitstempel nur zum Ordnen, in der Liste nur der Hinweis
„Nicht alle gezeigt“). Festgehalten in ADR-0138.

Beim Bauen dazugekommen: Die Schlüssel der gekoppelten Instanzen (aktiv oder angebahnt,
höchstens 64) gibt die Suche dem echten Sucher als Vorrang mit (`Sucher::suche`, `vorrang`);
nur deren gültig signierte Ankündigungen sammelt er außerhalb von `ROH_MAX`.
