# Abgleich robust gegen eine Gegenstelle (LLH-2184) — Entwurf

Zunder: https://zunder.rubeen.dev/#/aufgabe/bpadlblpe22z5v97fxv0temc
Herkunft: Security-Review 29.11.2026 (LLH-2165), Befunde INST-06 und INST-07.
Route `entwurf` (E1 Grenzwerte, E2 neue Regel in `src/AGENTS.md`). Lösungsweg am 30.11.2026
abgestimmt („passt“ zu den Punkten 1–6 im Zunder-Kommentar).

## Wozu

Eine gekoppelte Instanz, die fehlerhaft oder böswillig liefert, darf weder die übrigen
Kopplungen anhalten noch den Datenträger füllen. Heute reicht dafür ein Fehler in der Meldung
einer Kopplung (alle mit höherer ID melden sich nicht mehr), eine Panik in einem der beiden
Hintergrund-Tasks (Abgleich aller Kopplungen steht bis zum Neustart) oder eine Gegenstelle, die
beliebig viele Spiegel-Einsätze anlegt und Inhalte nachziehen lässt.

## Ziele

1. **Meldelauf je Kopplung getrennt.** Scheitert die Meldung einer Kopplung (Fehler oder Panik),
   melden sich die übrigen trotzdem; die gescheiterte bekommt Fehler und verdoppelten Abstand.
2. **Panikschutz** für `melden::start` und `spiegel::takt::start`: eine Panik beendet den Takt
   nicht.
3. **Bekannte Auslöser beseitigt:** Stammdaten-`daten`, die kein Objekt sind, lehnt
   `check_antwort` ab (Audit R1: Panik in `stammdaten::uebernehmen::translate` bei
   `aus[spalte] = …` auf einer Zahl). Zwei Überläufe, die nur im Debug-Build in Panik geraten
   (`spiegel::uebernehmen` `n - 1` mit `stand = i64::MIN`, `spiegel::anhang` `ab + 1` mit
   `ab = i64::MAX`), werden saturierend gerechnet.
4. **Kontingent Spiegel-Einsätze je Kopplung.** Über der Grenze legt die Übernahme keinen
   neuen Spiegel an; bestehende Spiegel gleichen weiter ab.
5. **Kontingent Inhaltsbytes je Kopplung.** Über der Grenze holt der Spiegel keinen neuen
   Inhalt; begonnene laufen zu Ende.
6. **Hinweis an der Kopplung**, solange ein Kontingent erschöpft ist.

## Nicht-Ziele

- Audit R2/R3 (Fristen und Zeitpunkte der Gegenstelle landen ungeprüft in `org_einstellungen`
  bzw. `einsatz_aufbewahrung_kategorie`, Panik später in `einsatz::retention` und im
  Purge-Lauf): eigene Aufgabe LLH-2220.
- Ein Kontingent für Zeilen innerhalb eines Spiegels (ETB-Einträge u. a.) oder für Anträge.
- Ein Kontingent für Inhalte, die ein neuer Führer vom alten nachholt (`e.spiegel = 0`): das
  sind eigene Einsätze.
- Änderungen im Frontend, eine Migration oder eine Änderung am Protokoll.

## Anti-Ziele

- Ein Normalbetrieb (ELW hält über die Aufbewahrungszeit Hunderte Spiegel von Hub-Einsätzen),
  der an die Grenze stößt. Deshalb großzügige, einstellbare Vorgaben.
- Ein abgelehnter Einsatz, der still verschwindet: der Hinweis an der Kopplung bleibt stehen,
  solange das Kontingent erschöpft ist, und der Einsatz kommt von selbst, sobald Platz ist.
- Ein Fehler in einer Kopplung, der die Meldung atomar aufbricht: der Meldeversuch gehört
  weiter zur Meldung (LLH-1674); nur nach dem Zurückrollen schreibt der Lauf den Fehler.

## Ansätze

**Trennung und Panikschutz**

- **a (gewählt): `tokio::spawn` je Kopplung, dazu je Durchlauf.** `JoinError::is_panic` zählt
  wie ein Fehler der Kopplung (Meldeversuch mit Abstand). Der äußere Spawn je Durchlauf fängt,
  was außerhalb der Kopplungen panikt (Aufräumen, Ketten der Bruchstelle). Kein neues Crate.
- b: `FutureExt::catch_unwind` (futures) um jeden Aufruf. Braucht `AssertUnwindSafe` über Pool
  und Router, ohne Vorteil gegenüber a.
- c: nur ein Spawn je Durchlauf. Eine panikende Kopplung stünde dann jeden Tick wieder vorn und
  hielte die übrigen an, weil ihr Meldeversuch nie geschrieben würde.

**Grenzwerte**

- **a (gewählt): Startoptionen** `--instanz-spiegel-einsaetze-max` (Vorgabe 2000) und
  `--instanz-spiegel-inhalt-gib-max` (Vorgabe 20 GiB), wie `--instanz-spiegel-sekunden` einmal
  beim Start gesetzt. Wer einen großen Hub betreibt, hebt sie an, ohne neu zu bauen.
- b: feste Konstanten. Einfacher, aber eine zu knappe Vorgabe träfe den Normalbetrieb ohne
  Ausweg.
- c: je Kopplung in der Oberfläche einstellbar. Migration und Frontend für eine Stellschraube,
  die selten jemand braucht.

**Hinweis an der Kopplung**

- **a (gewählt): zur Lesezeit** in `repo::load_spiegel_stand` aus Zählung und Grenze, im
  bestehenden Feld `InstanzSpiegelStand.hinweis` (die Seite Instanzkopplung zeigt es schon).
  Kein Zustand, der veralten kann; verschwindet von selbst, wenn Platz frei wird.
- b: gespeicherter Hinweis an `instanz_kopplung.hinweis`. Den überschreibt jede Meldung mit
  ihrem eigenen Hinweis, und er bliebe nach dem Freiwerden stehen.

## Entscheidungen im Einzelnen

**Meldelauf (`melden::run_durchlauf`).** Je fälliger Kopplung ein Spawn mit
`melden_einmal`. Endet er mit `Err` oder Panik: `tracing::warn!`, dann in eigener Verbindung
`repo::save_meldeversuch` mit dem Fehlertext (Panik: „Meldung abgebrochen (interner Fehler)“)
und `next_abstand(abstand_s(), fehlversuche + 1)`, dann die nächste Kopplung. Scheitert auch
dieses Schreiben, nur loggen. `start` startet je Tick `run_durchlauf` in einem eigenen Spawn und
loggt `Err` und Panik. Für den Test mit zwei Kopplungen nimmt ein innerer Durchlauf die
Aktion je Kopplung als Parameter (eine Attrappe scheitert oder panikt für die erste).

**Spiegel-Takt (`spiegel::takt::durchlauf`).** `abgleich_einmal` je Kopplung im Spawn (Pool,
Router und Zeile geklont); eine Panik zählt als Fehlversuch im Plan wie ein `Err`. `start`
startet je Durchlauf einen Spawn. `PLAN` liest bei vergiftetem Mutex den inneren Wert weiter
(`into_inner`), statt den Plan zu verlieren.

**Kontingent Einsätze.** Gezählt werden die Zeilen in `einsatz_spiegel`, deren
`kopplung_org_id` zu dieser Kopplung gehört, auch beendete und abgeschlossene (sie belegen
Platz); ein verwahrter Einsatz ist umgewandelt und zählt nicht mehr. Geprüft wird in
`spiegel::uebernehmen::uebernehmen` im Zweig „noch kein Spiegel“, nach den bestehenden
Verwerfungen und vor dem Savepoint. Ist die Grenze erreicht: Stand 0, kein Hinweis im Ergebnis
(er hätte keinen Spiegel, an dem er stehen kann, und spammte sonst das Log je Takt), Log nur auf
`debug`. Die Gegenstelle liefert den Einsatz dann im nächsten Paket wieder; das kostet Verkehr
nur auf dieser Kopplung und lässt ihn von selbst ankommen, sobald Platz ist. Die Grenze reist
in `Empfaenger` (Feld mit dem Kontingent), damit Tests sie ohne prozessweiten Zustand setzen.

**Kontingent Inhaltsbytes.** Belegt ist die Summe `spiegel_anhang.groesse` der Spiegel dieser
Kopplung, deren Inhalt fertig oder begonnen ist (`fertig_at IS NOT NULL OR empfangen > 0`).
Ein Inhalt, der noch nicht begonnen ist, passt, wenn belegt + seine Größe die Grenze nicht
übersteigt.

- `anhang::offene_abrufe` nimmt einen nicht begonnenen Spiegel-Inhalt nur auf, wenn er passt
  (der eben aufgenommene zählt für die folgenden mit).
- `anhang::uebernehme_teile` nimmt das erste Stück (`empfangen = 0`) eines Spiegel-Inhalts nur,
  wenn er passt (gegen Stücke, die niemand angefordert hat).
- `anhang::pruefe_vorhanden` antwortet für einen Inhalt, der nicht passt, 409 mit
  `anhang::KONTINGENT` („Das Kontingent der Kopplung für Anhänge ist erschöpft; der Anhang liegt
  nur an der führenden Instanz.“) statt ihn anzufordern. Das Frontend zeigt das wie
  `ZU_GROSS` als Fehler; der Wortlaut ist kein Vertrag.

**Hinweis.** `load_spiegel_stand` hängt an den bestehenden Hinweis an:
„Kontingent erreicht: N gespiegelte Einsätze von <Gegenstelle> (Grenze M); weitere werden nicht
übernommen.“ bzw. „Kontingent für Anhänge erreicht: X GiB von <Gegenstelle> (Grenze Y GiB);
weitere Inhalte werden nicht geholt.“ Erschöpft heißt bei Einsätzen Zahl ≥ Grenze, bei Bytes
belegt ≥ Grenze.

**Regel.** `src/AGENTS.md`, Instanzkopplung, Abschnitt „Paket- und Inhaltsgrenzen“: neuer
Punkt „Kontingent je Kopplung“ (was zählt, wo geprüft wird) und „Ein Hintergrundlauf der
Instanzkopplung trennt Kopplungen per Spawn; ein Fehler oder eine Panik einer Kopplung schreibt
ihren Fehlversuch, nicht den Abbruch des Laufs.“

## Dem Bauenden überlassen

- Genaue Namen der Startoptionen und Umgebungsvariablen (Muster `LIFELINE_INSTANZ_…`),
  Wertebereich (mindestens 1).
- Ob die Zählabfragen in `spiegel::kontingent` (neues Modul) oder neben ihren Aufrufern stehen.
- Testzuschnitt im Einzelnen; Pflicht sind: zwei Kopplungen, erste scheitert (Err und Panik),
  zweite meldet sich; Takt übersteht eine Panik; Übernahme über dem Kontingent legt keinen
  Spiegel an, bestehender Spiegel gleicht weiter ab, Hinweis erscheint; Inhalt über dem
  Byte-Kontingent wird nicht abgerufen, `pruefe_vorhanden` gibt 409; `check_antwort` lehnt
  `daten: 5` ab.
