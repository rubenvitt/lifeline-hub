# Auftrag: Kapitel-Digest für die Einarbeitung des Besitzers

## Wozu das Ganze

Lifeline Hub (Führungsunterstützung für Einsatzlagen im Bevölkerungsschutz, Repo
`{REPO}`) wurde fast vollständig von Coding-Agenten gebaut. Der Besitzer des
Projekts muss vor der Beta genau wissen, was die Anwendung kann, sie selbst bedienen und sie
anderen beibringen können. Ich baue ihm dafür einen Einarbeitungs-Leitfaden als HTML-Seite:
Etappen, und je Kapitel „worum geht es, was probiere ich selbst aus, was muss ich wissen, womit
hängt es zusammen, wie schule ich es“.

Du lieferst dafür den Digest **eines Bereichs** der Anwenderdokumentation als JSON-Datei. Ich füge
die Dateien aller Bereiche maschinell zur Seite zusammen; halte dich deshalb exakt an das Schema.

Der Leser ist fachlich zu Hause (Führung im Einsatz, Bevölkerungsschutz, FwDV 100, Sichtung,
Stabsarbeit) und technisch versiert. Er kennt aber die konkrete Bedienung und die Regeln der App
nicht im Detail. Er will Breite und Querverbindungen zwischen den Modulen, keine Code-Ebene.

## Quelle und Sorgfalt

- Kapitel: `docs/anwender/kapitel/<slug>.md`. Bilder dazu: `docs/anwender/bilder/<slug>/`.
- Aufbau jedes Kapitels: Kopf (`titel`, `gruppen`, `reihenfolge`, `quellen`), dann
  `## Überblick`, `## Abläufe`, `## Hintergrund`, manchmal `## Grundlagen und Quellen`.
- Lies jedes dir zugeteilte Kapitel **vollständig** (große Kapitel in mehreren Lesezügen). Lies
  keinen Code. Andere Kapitel nur, um eine Querverbindung zu prüfen.
- Die Kapitel sind am Code belegt und die verlässlichste Beschreibung des Ist-Stands.
  **Schreibe nur, was im Kapitel steht.** Nichts erfinden, nichts aus Allgemeinwissen ergänzen,
  keine Funktion ankündigen. Beschriftungen der Oberfläche exakt wie im Kapitel, in „…“.
- Ändere nichts im Repo. Die einzige Datei, die du schreibst, ist deine Ausgabedatei.

## Übungsdaten, auf die sich die Übungen stützen

Der Besitzer übt an einer Instanz mit eingeschalteten Demo-Daten. Zwei Übungslagen lassen sich
unter „Verwaltung“ → „Demo-Daten“ importieren und jederzeit zurücksetzen:

- **Starkregen** (`"lage": "starkregen"`): Einsatz „ÜBUNG – Starkregen Musterstadt“ mit
  Einsatzkopf und Einsatzort, Abschnitten, Einheiten samt Untereinheiten, Fahrzeugen mit
  Besatzung, Material, Unfallhilfsstelle, aktivem Bereitstellungsraum, Betroffenen,
  Evakuierungsbezirk, Betreuung, Meldungen, Aufträgen, einem Befehl, Lagebericht, Erinnerungen,
  Einsatztagebuch und Gefahrengebieten. Dazu drei Nachforderungen (zwei RTW angefordert, eine
  Betreuungsgruppe zugesagt, drei Tauchpumpen eingetroffen und noch nicht übernommen), die
  Verpflegungsstelle „Feldküche Gesamtschule“ mit dem laufenden Zeitfenster „Mittagessen“ und
  einer Ausgabe, eine aufgenommene Katze und ein vermisster Hund, zwei Schäden (einer offen mit
  Gefahr, einer übergeben), der „Erkundungstrupp Mühlbach“ ohne Fahrzeug mit Status von Hand und
  eine Ablösung mit laufenden Schichten (eine bald fällig, mit Ablöser) und einer vollzogenen
  Ablösung; außerdem die Einheiten-Vorlage „Sanitätszug Musterstadt“ und das Schichtmodell
  „12-h-Schicht Hochwasser“.
- **Stadtfest** (`"lage": "stadtfest"`): Sanitätsdienst „ÜBUNG – Sanitätsdienst Stadtfest
  Musterstadt“ mit den Abschnitten Bühne, Eingang und Festmeile, zwei Streifen, einer
  Unfallhilfsstelle mit Grundriss, einem KTW und rund zwanzig Patientenkontakten mit Anlass und
  Verbleib; das Lagebild zeigt die Reihe „Sanitätsdienst“, die Ablösung öffnet auf einem
  laufenden Schichtplan, „Streife 1“ hat einen Status von Hand; dazu die Planung „Stadtfest
  Musterstadt“.

Der importierende System-Admin trägt in beiden Einsätzen die Rolle Einsatzverwaltung (die
Funktion „Einsatzleiter“ hat dort der Zugführer der Lage, siehe `demo-daten.md`). Mit dem Häkchen „Übungskonten
anlegen“ beim Import kommen je Lage zwei Konten dazu: „Übung Führung“ (Führungspersonal mit
Funktion S2) und „Übung Mitarbeit“, beide Mitglieder des Demo-Einsatzes, mit Einmalpasswort.
Damit lassen sich Rechte, Meldungseingang, Erwähnungen und Chat zu zweit üben; nenne dann „Lage
mit Übungskonten importieren“ als ersten Schritt, statt ein Konto anlegen zu lassen. Keine Lage
hat einen Pegel, Chatnachrichten, Dokumente oder Anrufe am Informationstelefon. Braucht eine
Übung etwas, das die Demo-Lage vermutlich nicht hat (ein zweites Gerät, eine eigene Angabe), nenne
das als ersten Schritt. Passt keine Lage, nimm `"lage": "eigene"` (frisch angelegter Einsatz) oder
`"lage": "ohne"` (Verwaltung, Profil, kein Einsatz nötig).

## Ausgabe

Schreibe genau eine Datei (Pfad steht in deinem Auftrag) mit gültigem JSON, UTF-8, echten Umlauten
und deutschen Anführungszeichen „…“ **im Text** (nie `"` innerhalb eines Strings, außer
escaped). Prüfe sie am Ende mit `python3 -m json.tool <datei> > /dev/null`.

```json
{
  "bereich": "<Schlüssel aus dem Auftrag>",
  "roter_faden": "4–6 Sätze: wie die Kapitel dieses Bereichs zusammenhängen und was der Bereich als Ganzes leistet.",
  "reihenfolge": ["slug-a", "slug-b"],
  "reihenfolge_grund": "1–2 Sätze, warum man die Kapitel in dieser Folge durcharbeitet.",
  "kapitel": [
    {
      "slug": "einsatztagebuch",
      "titel": "Einsatztagebuch",
      "gruppen": ["alle", "fuehrung"],
      "kern": "Wozu das Modul dient, in höchstens 2 Sätzen (≤ 45 Wörter).",
      "wissen": [
        "3–6 Punkte, je ≤ 35 Wörter: das Wichtigste aus „Hintergrund“, das die Oberfläche nicht zeigt – Regeln, Grenzen, Fristen, Folgen, Sonderlagen, Verhalten ohne Netz."
      ],
      "rechte": "1–2 Sätze: wer darf hier was (Einsatzverwaltung, Führungspersonal, Mitarbeit, Beobachter, Admin, Gerät). Leerer String, wenn das Kapitel nichts sagt.",
      "uebungen": [
        {
          "titel": "Kurzer Name der Übung",
          "lage": "starkregen | stadtfest | eigene | ohne",
          "schritte": ["3–6 Schritte im Infinitivstil, mit exakten Beschriftungen in „…“"],
          "beobachten": "Worauf man dabei achten soll: der Aha-Moment, die Regel, die sichtbar wird (≤ 35 Wörter)."
        }
      ],
      "verbindungen": [
        { "zu": "slug eines anderen Kapitels", "wie": "≤ 22 Wörter: was zwischen beiden fließt oder voneinander abhängt." }
      ],
      "schulung": {
        "zielgruppe": "Wem man das beibringt (Rolle oder Lesergruppe), ≤ 12 Wörter.",
        "kernbotschaft": "Der eine Satz, der hängen bleiben muss.",
        "stolperstelle": "Woran Neulinge erfahrungsgemäß hängen oder was sie falsch erwarten – nur, wenn das Kapitel es hergibt, sonst leerer String."
      },
      "fragen": [
        { "frage": "Verständnisfrage in Du-Form", "antwort": "Antwort in 1–2 Sätzen, aus dem Kapitel belegt." }
      ],
      "bild": { "datei": "name.png", "alt": "Alt-Text aus dem Kapitel" },
      "minuten": 20
    }
  ],
  "auffaelligkeiten": [
    { "slug": "kapitel-slug", "was": "Was dir beim Lesen auffiel: ein Widerspruch zwischen Kapiteln, eine im Kapitel genannte Lücke oder Grenze, die vor einer Beta wichtig ist, eine unklare Stelle. Nur echte Funde, nichts erzwingen." }
  ]
}
```

Regeln zu den Feldern:

- `kapitel`: **jedes** dir zugeteilte Kapitel, in der Folge von `reihenfolge`.
- `gruppen`: aus dem Kopf des Kapitels übernehmen.
- `uebungen`: 2–4 je Kapitel (bei sehr kleinen Kapiteln genügt 1). Wähle die Abläufe, an denen
  man das Modul am besten begreift, nicht alle. Jede Übung muss sich so, wie beschrieben, aus den
  Abläufen des Kapitels ergeben. Mindestens eine Übung je Kapitel soll eine Regel aus dem
  „Hintergrund“ erfahrbar machen (etwa eine Sperre, eine Folge in einem anderen Modul, ein Verhalten
  ohne Recht).
- `verbindungen`: 1–4, `zu` ist der Slug (Dateiname ohne `.md`) eines existierenden Kapitels, auch
  aus anderen Bereichen. Slugs prüfen: `ls docs/anwender/kapitel`.
- `fragen`: 2–3 je Kapitel; Fragen, deren Antwort man nach Lesen und Üben wissen muss, keine
  Trivia.
- `bild`: das eine Bild des Kapitels, das am meisten zeigt (meist die Übersicht des Moduls). `datei`
  ist der Dateiname der hellen Fassung in `docs/anwender/bilder/<slug>/` (ohne `.dunkel`), `alt`
  der Alt-Text aus dem Kapitel. Hat das Kapitel kein Bild: `null`.
- `minuten`: realistische Zeit für Lesen des Kapitels plus die Übungen, als Zahl (5–60).
- Sprache: Deutsch, knapp, konkret. Schritte im Infinitivstil („… öffnen“, „… wählen“), Fragen in
  Du-Form. Keine Gedankenstriche als Einschub, keine Floskeln.

## Rückmeldung an mich

Antworte am Ende nur kurz: Pfad der Datei, Zahl der Kapitel, und in höchstens fünf Zeilen, was dir
als Wichtigstes oder Überraschendes aufgefallen ist. Den Inhalt der Datei nicht wiederholen.
