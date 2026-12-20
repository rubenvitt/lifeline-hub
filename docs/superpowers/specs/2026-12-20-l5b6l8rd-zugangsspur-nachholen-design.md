# LLH-2629 · Zugangsprotokoll: Eintrag nachholen statt verlieren

Zunder: https://zunder.rubeen.dev/#/aufgabe/l5b6l8rdtcgssjo6k6xvrggn
Herkunft: bekannte Grenze der Beta 1 (`docs/betrieb/beta-einweisung.md`, Abschnitt 4; LLH-2317
Punkt 4). Freigegeben von Ruben am 20.12.2026 in Zunder: Variante A, ohne Marke, alle vier
Entscheidungen bestätigt.

## Ausgangslage

Anmeldespur (`auth::audit::schreibe`) und Admin-Spur (`auth::admin_audit::schreibe`,
`schreibe_ohne_akteur`) schrieben ihren Eintrag mit genau einem INSERT. Scheiterte er (fremder
Schreiber hält die Datenbank länger als `busy_timeout` 5 s, Pool 10 s erschöpft, Plattenfehler),
blieb nur eine `error!`-Zeile. Das galt für alle Aufrufer, weil sie nur über diese drei
Funktionen schreiben. Die Varianten in einer Transaktion (`schreibe_tx`,
`schreibe_ohne_akteur_tx…`) sind nicht betroffen: dort scheitert die Aktion mit ihrem Eintrag.

## Ansätze

- **A – im Server nachholen (gewählt).** Siehe Entscheidungen.
- B – wie A, zusätzlich Ablagedatei neben der Datenbank, beim Start nachgetragen. Verworfen:
  zweite Ablage mit Namen und IP außerhalb von Sicherung und Löschfrist, hilft bei voller Platte
  nicht.
- C – Aktion ablehnen (503), wenn der Eintrag nicht geschrieben werden kann. Verworfen: eine
  Anmeldung oder Kontosperre im Vorfall scheiterte dann an der Tabelle.

## Entscheidungen

1. Der Zeitpunkt wird beim Ereignis festgehalten (`zeit::jetzt()`) und mit eingefügt; ein
   nachgeholter Eintrag trägt den des Ereignisses, nicht den des Schreibens.
2. Scheitert der erste INSERT, übernimmt `auth::spur_nachholen::Nachholer` den fertigen Eintrag
   (`AnmeldeZeile`, `AdminZeile`) und versucht es in einem eigenen Lauf wieder: 1 s, 2 s, 4 s …
   höchstens 60 s, bis 24 Stunden nach dem Fehlschlag.
3. Höchstens 10.000 Einträge warten gleichzeitig. Überlauf, Fristende und Serverende (nach einem
   sofortigen letzten Versuch, `zum_ende` in `herunterfahren` vor dem Schließen des Pools) melden
   je Eintrag eine `error!`-Zeile „Zugangsprotokoll-Eintrag verloren“ mit Spur, Ereignis bzw.
   Aktion, Zeitpunkt und Konto-ID, nie einem Namen. Eine Wache am Lauf meldet auch einen Lauf,
   den die Laufzeit abbricht.
4. Ohne Marke in der Liste, ohne Migration: Die Liste bleibt nach Eingang sortiert, ein
   nachgeholter Eintrag steht über Einträgen aus seiner Wartezeit.
5. Transaktionsgebundene Varianten und das Zugriffsprotokoll der Betroffenen
   (`person_zugriff_audit`, lehnt schon heute ab) bleiben unverändert.
6. Regel als [ADR-0188](../../architektur/entscheidungen/ADR-0188-ein-eintrag-der-zugangsspur-wird-nachgeholt-wenn-die-datenbank-beim-schreiben-klemmt.md),
   `src/AGENTS.md` „Admin-Spur“ nachgezogen.

## Grenze

Stürzt der Prozess ab (kein geordnetes Ende), während Einträge warten, sind sie weg; im Log steht
dann die Warnung „wird nachgeholt“ des ersten Fehlschlags, aber keine Zeile „verloren“.

## Nachweis

- `tests/auth_audit.rs` `eintrag_bei_gesperrter_datenbank_wird_nachgeholt`: Datei-Datenbank,
  fremder Schreiber hält `BEGIN IMMEDIATE`, ein Anmeldeversuch über den Router wird beantwortet,
  nach dem Lösen steht der Eintrag mit dem Zeitpunkt des Versuchs in der Spur.
- `src/auth/spur_nachholen/tests.rs`: beide Spuren unter Sperre, Frist, Grenze, Ende mit
  sofortigem Nachholen, kein Übernehmen nach dem Ende, abgebrochener Lauf.
