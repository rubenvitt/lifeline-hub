# Auftrag: Architektur-Digest für die Einarbeitung des Besitzers

## Wozu das Ganze

Lifeline Hub (Führungsunterstützung für Einsatzlagen im Bevölkerungsschutz, Repo
`{REPO}`) wurde fast vollständig von Coding-Agenten gebaut. Der Besitzer des
Projekts muss vor der Beta verstehen, wie das System aufgebaut ist, wie es betrieben wird und
welche Entscheidungen und Risiken es trägt. Ich baue ihm dafür einen Einarbeitungs-Leitfaden als
HTML-Seite. Du lieferst dafür einen Teil der Architektur als JSON-Datei; ich füge die Dateien
maschinell zusammen, halte dich deshalb exakt an das Schema in deinem Auftrag.

Der Leser ist technisch versiert (er liest Rust und TypeScript), will aber **keine Code-Ebene**:
Er will das Bild im Kopf haben. Welche Teile gibt es, wer spricht mit wem, was passiert bei den
wichtigen Abläufen, wo läuft was, was ist entschieden und warum, was ist riskant. Schreibe so, wie
man es einem neuen technischen Leiter in der ersten Woche erklärt: konkret, ohne Funktionsnamen
und Dateipfade im Fließtext (Pfade nur in den dafür vorgesehenen Feldern).

## Quelle und Sorgfalt

- Architekturdoku nach arc42: `docs/architektur/01-…` bis `12-…`, Entscheidungen unter
  `docs/architektur/entscheidungen/ADR-<nnnn>-<slug>.md` (Liste: `scripts/adr-fuer.sh --alle` oder
  `ls`). Betrieb: `docs/betrieb/` und `docs/betrieb-*.md`. Anwenderkapitel:
  `docs/anwender/kapitel/<slug>.md`.
- Lies die dir zugeteilten Dateien **vollständig** (große in mehreren Lesezügen). Code nur, wenn
  eine Aussage der Doku unklar bleibt.
- Die Doku ist am Code belegt. **Schreibe nur, was dort steht.** Nichts erfinden, nichts aus
  Allgemeinwissen ergänzen. Wo die Doku einen Stand nennt (Datum, Version), übernimm ihn, wenn er
  für die Einordnung wichtig ist.
- Ändere nichts im Repo. Die einzige Datei, die du schreibst, ist deine Ausgabedatei.

## Ausgabe

Genau eine Datei (Pfad und Schema stehen in deinem Auftrag) mit gültigem JSON, UTF-8, echten
Umlauten und deutschen Anführungszeichen „…“ im Text (nie `"` innerhalb eines Strings, außer
escaped). Prüfe sie am Ende mit `python3 -m json.tool <datei> > /dev/null`.

Sprache: Deutsch, knapp, konkret, ganze Sätze. Keine Gedankenstriche als Einschub, keine Floskeln.
Längenangaben im Schema sind Obergrenzen.

## Rückmeldung an mich

Antworte am Ende nur kurz: Pfad der Datei und in höchstens fünf Zeilen, was dir als Wichtigstes
oder Überraschendes aufgefallen ist. Den Inhalt der Datei nicht wiederholen.
