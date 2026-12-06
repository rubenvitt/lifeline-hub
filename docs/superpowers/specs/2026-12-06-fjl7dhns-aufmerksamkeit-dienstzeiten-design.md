# Sicht „Aufmerksamkeit“ zeigt „Dienst zu lang“ und „Ruhe zu kurz“ (LLH-2501)

Zunder: https://zunder.rubeen.dev/#/aufgabe/fjl7dhnsytzpr7vqa18t1l3m
Route `entwurf` (E2: die Anzeige-Regel der Einstufung in `frontend/src/kraefte/AGENTS.md` ändert
sich; E1: Ausweg des Hinweises). Lösungsweg abgestimmt am 06.12.2026 in Zunder.

## Absicht

Die Alarmzeile (`lage/alarmZiel.ts`) und der Sammel-Knopf „Zum Meldebild“ des Eingangsbands
(`alarm/benachrichtigungKatalog.ts`) springen bei mehreren Einheiten mit „zu lang“ oder „Ruhe zu
kurz“ auf die Kräfteübersicht mit der Sicht „Aufmerksamkeit“. Die Sicht kennt bisher nur Ausfall,
Rückmeldung und Material. Eine Einheit, deren einziger Befund die Dienstzeit ist, fehlt dort, und
der Sprung landet auf einer Sicht ohne die Betroffenen. Nach der Änderung zeigt die Sicht genau
die Einheiten, die die Alarmzeile zählt, jede mit ihrem Befund und einem Ausweg.

## Ziele

- Mehrere Einheiten mit „Dienst zu lang“: Alarmzeile und Eingangsband führen auf die Sicht, die
  genau sie zeigt, mit dem Befund „Dienst zu lang“ am Eintrag. Gleiches für „Ruhe zu kurz“.
- Zähler der Alarmzeile und Treffer der Sicht können nicht auseinanderlaufen: beide lesen eine
  Funktion, und ein Test prüft beides am selben Stand.

## Nicht-Ziele

- Keine Einstufung von Personen in der Sicht. Die Sicht listet Einheiten, die Alarmzeile zählt
  nur Einheiten.
- Keine neue Zeilentönung: `toenungsGruende` bleibt unverändert (Entscheidung 4).
- Überblick und Druck bleiben neutral, wie es die Regel „Einstufung“ verlangt. Der Link des
  Überblicks auf die Sicht bleibt unverändert.
- Kein Server-Anteil: Perioden und Grenzwerte liegen schon im Client.

## Anti-Ziel

Eine zweite Fassung der Einstufungsregel, etwa eine eigene Schleife in der Seite neben der in
`useWasBrennt`. Genau daran liefen Zahl und Liste auseinander (ADR-0161, Konsequenzen).

## Ansätze zum Ausweg (Entscheidung 2)

Der Hinweis meldet Handlungsbedarf, also trägt er seinen Ausweg (`frontend/AGENTS.md`, „Ein
Hinweis trägt seinen Ausweg“).

- **a) „Ablösung planen“ → die Schicht der Einheit (gewählt).** Der Knopf führt auf die laufende
  Schicht, die die Einheit trägt oder an sie vererbt; dort wird ein Ablöser oder ein
  Besatzungswechsel geplant. Hat die Einheit keine Schicht, führt er auf „Ohne Schicht“, wo
  „Schicht beginnen“ steht. Kosten: Die Kräfteübersicht lädt die laufenden Schichten (dieselbe
  Abfrage wie Seite Ablösung und Überblick, also kein Doppelabruf).
- b) Sprung auf die Ablösung, Ansicht „laufend“. Billiger, aber ein Sprung auf eine ganze
  Modulseite, an der die Schicht erst gesucht werden muss. Das genügt der Regel nicht.
- c) Vorerst kein Ausweg, als Folgeaufgabe. Verstößt bis dahin gegen die Regel.

## Entscheidungen (abgestimmt)

1. Route `entwurf`, Design-Doc und Plan in einem PR mit der Umsetzung.
2. Ausweg a) wie oben.
3. Sind Perioden oder Grenzwerte nicht lesbar, ist die Sicht **gesperrt mit Grund**, so wie heute
   ohne lesbare Meldungen. Grund über `schalterGrund(…, 'Dienstzeiten')`, beim Laden wie bei den
   Meldungen kein Grau-Aufblitzen.
4. Zeilentönung unverändert. `toenungsGruende` speist auch die Ausfallzahl von Alarmzeile
   (`lage/ausfallJeEinheit.ts`), Überblick und Druck; ein neuer Grund verfälschte sie.

## Entwurf

**Eine Regel.** In `kraefte/zeitachse.ts` kommt eine reine Funktion dazu, die aus Einheiten,
Perioden, Grenzwerten und Uhr die Einstufung je Einheit rechnet: aufgelöste Einheiten aus,
`stufeEin` je Einheit, Ergebnis als Map Einheit → `Einstufung`. Sie ersetzt die Schleife in
`useWasBrennt` (die daraus `zuLang`/`ruheZuKurz` in Folge der Einheitenliste bildet) und die
Einstufung in `imEinsatzJeEinheit` der `KraefteuebersichtPage`. Die Seite reicht dieselbe Map an
die Hinweise. (Die Spalte „Im Einsatz“ zeigt nur Einheiten mit laufender Dauer; `stufeEin` gibt
ohne offene Periode ohnehin `null`, die Mengen stimmen also überein.)

**Hinweise.** `HinweisArt` bekommt `dienst_zu_lang` und `ruhe_zu_kurz`, Rolle `achtung` (wie der
Eintrag der Alarmzeile), `mittelKey` `null`. `hinweiseDerEinheit` nimmt die Einstufung der Einheit
als dritten Wert, `alleHinweise` die Map. Texte über `dauer` aus `anzeige/dauer`, wie
`einstufungText`:

- „Dienst zu lang, 13:20 h“ (Dauer der laufenden Strecke)
- „Ruhe zu kurz, 5 h“ (Ruhe vor der offenen Periode; ohne Wert nur „Ruhe zu kurz“)

Reihenfolge der Hinweise einer Einheit: Ausfall → Rückmeldung → Dienst → Material (Alarm vor
Achtung, innerhalb Achtung der Befund vor dem Material).

**Sicht und Zahl.** `sichtTreffer` und `sichtZahlen` bleiben unverändert: sie zählen Einheiten mit
mindestens einem Hinweis. `SichtQuellen.hinweise` ist `null`, solange Meldungen **oder**
Dienstzeiten (Perioden und Grenzwerte der Einheiten) nicht lesbar sind (Entscheidung 3).

**Folgen ohne eigenen Umbau.**

- Lage-Spalte: zeigt den ersten Hinweis samt „+n“, also auch „Dienst zu lang“.
- Abschnitt-Ansicht (`AbschnittSicht`): Karte in Rolle Achtung, wenn nur ein Dienst-Hinweis steht.
- Paneel „Braucht Aufmerksamkeit“: Schlüssel `<einheit>-<art>-` ist je Einheit und Art eindeutig;
  Plätze und „n neu“ zählen die neuen Einträge mit.
- Seitenblick: der Hinweis steht unter „Hinweise“; „Im Einsatz“ mit `DauerMitEinstufung` bleibt.

**Ausweg im Seitenblick.** Der Seitenblick bekommt vom Aufrufer je Einheit das Ziel „Ablösung
planen“ oder einen Sperrgrund, wie die übrigen Auswege (`rueckmeldungErfassen`,
`desinfektionErfassen`). Die Seite lädt `einsatzKeys.abloesungListe(einsatzId, 'laufend')` nur,
wenn das Modul Ablösung freigegeben ist. Das Ziel ist die Schicht mit `einheit_id` gleich der
Einheit oder mit der Einheit unter `erbende_einheiten` → `abloesungPfad(…, { schicht })`, sonst
`abloesungPfad(…, { ansicht: 'ohne-schicht' })`. Ohne Freigabe steht der Ausweg gesperrt mit
Kurzgrund (M16), solange die Liste lädt kurz gesperrt ohne Text, bei Fehler gesperrt mit „Ablösungen
nicht abrufbar“. Der Ausweg ist ein Sprung, kein Schreibweg.

**Regeltext.** `frontend/src/kraefte/AGENTS.md`, Absatz „Einstufung“: Angezeigt über
`DauerMitEinstufung` in „Im Einsatz“ und „Einsatzdauer“ **und als Hinweis der Sicht
„Aufmerksamkeit“** (Paneel, Lage-Spalte, Seitenblick, mit Ausweg zur Schicht); die Einstufung je
Einheit rechnet nur die neue Funktion, die auch die Alarmzeile liest. Der überholte Satz „kein
Hinweis in der AlarmZentrale, kein Modulzähler“ wird an den Stand seit LLH-2277 angepasst (die
Alarmzeile zählt; kein Modulzähler, keine Benachrichtigung bleiben).

## Tests

- `hinweise.test.ts`: neue Arten, Texte, Reihenfolge, keine Hinweise ohne Einstufung.
- Einstufung je Einheit: aufgelöste Einheit fehlt, Untereinheit mit eigener Periode zählt.
- Gleichlauf: am selben Stand (Einheiten, Perioden, Grenzwerte, Uhr) sind die Einheiten der
  Alarmzeile unter „zu lang“ und „Ruhe zu kurz“ genau die Treffer der Sicht `aufmerksamkeit`, wenn
  sonst kein Befund vorliegt.
- Seitenblick: Dienst-Hinweis trägt „Ablösung planen“ mit Ziel Schicht, Erbe, „Ohne Schicht“,
  gesperrt ohne Freigabe.
- Seite: Sicht gesperrt mit „Dienstzeiten …“, wenn die Perioden scheitern.

## Dem Umsetzenden überlassen

- Name und genaue Signatur der gemeinsamen Funktion (englische Technikwörter, `AGENTS.md`).
- Wie der Ausweg in den Seitenblick gereicht wird (eine Funktion je Einheit oder fertige Map).
- Ob der Paneel-Eintrag bei unlesbaren Dienstzeiten wie heute bei unlesbaren Meldungen weiter
  zeigt, was er kennt: so belassen, wie es die Meldungen heute tun.
