---
id: ADR-0153
titel: Ein freigeschaltetes Helfergerät sieht die laufenden Einsätze seiner Organisation und meldet sich an seiner Heimat an; die Heimat vermittelt an die führende Instanz
status: vorgeschlagen
datum: 2026-12-02
gilt_fuer:
  - crates/lifeline-fuehrung/src/helfer/**
  - crates/lifeline-fachmodule/src/helfer/**
  - crates/lifeline-fuehrung/src/helfer/vermittlung/**
  - src/routes/helfer*.rs
  - migrations/*helfer_geraet*.sql
herleitung:
  - docs/superpowers/specs/2026-12-02-qlpxej73-helfer-app-eigenes-handy-design.md
  - docs/architektur/entscheidungen/ADR-0101-die-helfer-app-ist-eine-eigene-native-app-und-ortet-im-hintergrund-nur-fuer-eine-aktive-helfer-kopplung.md
  - docs/architektur/entscheidungen/ADR-0111-die-helfer-app-empfaengt-auftraege-nur-fuer-eine-bestaetigte-kopplung.md
---

# ADR-0153: Ein freigeschaltetes Helfergerät sieht die laufenden Einsätze seiner Organisation und meldet sich an seiner Heimat an; die Heimat vermittelt an die führende Instanz

## Regeln

- MUST: Der Geräteschlüssel eines Helfergeräts öffnet nur die Routen unter
  `/api/helper-devices/me` (Liste `HELFERGERAET_ROUTEN` in `src/helfer/geraet.rs`) und ist kein
  Sitzungs-Cookie. Er gilt nur, solange das Gerät `freigeschaltet` ist.
- MUST: Die Liste zeigt nur aktive Einsätze der Organisation des Geräts mit offener
  Selbstanmeldung, und nur Stichwort, Ort, Beginn und führende Stelle.
- MUST: Jede Anmeldung, ob per Liste, Einsatz-QR oder vermittelt, bleibt `unbestaetigt`, bis die
  führende Einsatzleitung sie bestätigt (ADR-0101 und ADR-0111 unverändert). Einzige Ausnahme
  ist die Review-Einladung eines Testservers mit Startschalter (ADR-0158).
- MUST: Die App spricht nur mit ihrer Heimat bzw. dem Server des gescannten Einsatz-QR. Eine
  vermittelte Kopplung hält Gerätekonto, Sitzung und Push an der Heimat.
- MUST: Die Heimat reicht Profil, Positionen und Quittungen nur an die Instanz weiter, die den
  Einsatz führt. Positionen hält sie nur im Speicher, Meldungen nur bis zur Quittung.
- MUST NOT: Profildaten außerhalb einer Helfer-Kopplung auf dem Server speichern.

Die Regeln zur Vermittlung gelten ab LLH-2392 und stehen schon hier, damit der Weg dorthin
dieselbe Grenze hat. Die Log-Prüfung unten sieht nur einzeilige Aufrufe von `tracing::…!` und nur Felder (`feld = …`, `%feld`, `?wert.feld`, Kurzform `feld,`) an einer Argumentstelle, kein Wort im Freitext; mehrzeilige deckt das Review ab.

## Prüfung

```sh
verlange '^(pub )?const HELFERGERAET_ROUTEN' 'crates/lifeline-fuehrung/src/helfer/geraet.rs'
verbiete '(telefon|qualifikation)' 'migrations/*helfer_geraet*.sql'
verbiete 'tracing::[a-z]+!\((.*,)? *[%?]?([a-z_]+\.)*(name|anzeigename|telefon|qualifikationen|lat|lon|daten|kennung|ferne_kennung) *[,=)]' 'crates/lifeline-fuehrung/src/helfer/vermittlung/**'
verbiete 'INSERT INTO|UPDATE |CREATE TABLE' 'crates/lifeline-fuehrung/src/helfer/vermittlung/positionen.rs'
verlange 'helfer_vermittlung_ausgang' 'crates/lifeline-fuehrung/src/instanz/spiegel/art.rs'
```

## Kontext

Die Helfer-App verlangte für jede Anmeldung den Einsatz-QR und legte je Scan ein Wegwerf-Konto
an, das mit dem Einsatz endete. Der Regelfall ist aber das eigene Handy: einmal einrichten, dann
bei einem laufenden Einsatz „ich bin dabei“ sagen. Ein Dauerzugang darf dafür weder ein Konto
noch ein Sitzungs-Cookie sein, und das Profil darf nicht auf den Server wandern, bevor sich
jemand anmeldet.

## Konsequenzen

Ein Handy wird einmal per Org-QR beantragt und von einem Admin freigeschaltet; danach genügt der
Geräteschlüssel für Liste und Selbstanmeldung, und ein Sperren nimmt beides, ohne eine laufende
Kopplung zu beenden (die führt die Leitung). Die Einsatzleitung behält die Bestätigung. Name,
Qualifikationen und Telefon liegen nur auf dem Handy und gehen bei jeder Anmeldung mit; am Server
stehen sie nur an der Kopplung. Läuft ein Einsatz an einem ELW, hängt die Liste dort an der
Vermittlung der Heimat; ohne sie bleibt „nur vor Ort per QR“. Logs der Vermittlung tragen nur lokale IDs, `art`, Status und Anzahlen, nie die Kennung (`ferne_kennung`, `kennung` im Paket): Sie ist das eine Merkmal, das dieselbe Kraft über Hub und ELW, Paket, Positionspuffer und beide Logs hinweg verbindet, also ein Pseudonym mit Personenbezug; eine lokale `kopplung_id` verknüpft nur innerhalb einer Instanz, wo die Kopplung ohnehin steht.

## Nachtrag LLH-2392: Vermittlung

Die Umsetzung weicht an fünf Stellen (★) von der freigegebenen Spec ab; Ruben hat das vor der
Umsetzung freigegeben. Die Fähigkeit heißt `helfer_vermittlung`.

1. ★ Eine ferne Kopplung am ELW hängt an einem Stellvertreter-Gerätekonto (ohne Sitzung und Code), weil `geraet_kopplung.benutzer_id` und `erstellt_von` `NOT NULL` sind und ETB, Entlassen und `status_folgt` einen Akteur brauchen.
2. ★ `widerrufe_am_spiegel` bekommt keine Ausnahme: Vermittelte Kopplungen enden nur dort, wo der Einsatz endet (Abschluss, Wiedereröffnung, verpasster Abschluss), und das ELW beendet seine fernen Kopplungen beim Abschluss selbst.
3. ★ Das ELW meldet Entscheide als aktuellen Stand je ferner Kopplung statt als Ereignis; der Hub quittiert über `helfer_entscheid_quittungen`.
4. ★ Je Einsatz stehen höchstens 500 Meldungen offen; sind es 500, nimmt der Hub `join`, Ziel, Pause und Quittung nicht an (503 `relay_backlog`). Nach 24 Stunden ohne Zustellung löscht er sie, außer „Ich bin raus“ und Abmelden: die gehen immer und bleiben bis zur Quittung, sonst hielte das ELW eine bestätigte Kraft weiter. Meldet das ELW eine Kopplung als laufend, die hier das Gerät selbst beendet hat, und steht keine Abmeldung mehr im Ausgang, reiht der Hub `abgemeldet` neu ein (nach Widerruf oder Führungswechsel nicht, LLH-2409).
5. ★ Den Grund „Führung gewechselt“ liest die App nach dem Ende aus `GET /api/helper-devices/me` als `last_end_reason` (`lead_changed`), weil die Kopplungssitzung dann weg ist.
6. Vermittelt wird nur `join`; einen Einsatz-QR gibt es am Spiegel nicht, weil `helfer_einladung` nicht gespiegelt wird.
7. Jede Meldung trägt eine `id` (die des Ausgangs); das ELW merkt sich je ferner Kopplung die höchste verarbeitete `id`, verwirft Wiederholungen und quittiert unbekannte Arten, ohne sie auszuführen.
8. Der Hub beendet seine vermittelten Kopplungen in `fuehrung::richte_aus`, wenn er selbst Führer wird oder der Spiegel sich an ein anderes ELW hängt; am ELW tut das `werde_spiegel`; beide setzen `ende_grund = 'lead_changed'`.
9. Der Hub sendet Aufträge nur an vermittelte Kopplungen, deren Ziel eine in dieser Übernahme neu angelegte Empfängerzeile trifft, und setzt `helfer_gesendet` am Spiegel nie; so entsteht keine doppelte Zustellung.
10. Das ELW legt keine ferne Kopplung an, wenn es den Einsatz nicht führt oder dieser nicht `aktiv` ist (Meldung quittiert und verworfen, das Gerät läuft am Hub in die 2-Stunden-Frist); ist die Selbstanmeldung aus, entsteht die Kopplung gleich als `abgelehnt`.
