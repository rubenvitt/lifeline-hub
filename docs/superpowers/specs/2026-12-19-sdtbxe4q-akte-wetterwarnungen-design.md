# Einsatzakte: Kapitel „Amtliche Wetterwarnungen“ (LLH-2621)

Zunder: https://zunder.rubeen.dev/#/aufgabe/sdtbxe4qno7pqjo48z5t9tr7
Grundlage: LLH-2509 (`2026-12-19-wti025a7-wetterwarnungen-verlauf-design.md`, Tabelle
`einsatz_wetterwarnung`, Migration 0476).

## Absicht

Die Einsatzakte ist die Dokumentation des ganzen Einsatzgeschehens. Seit LLH-2509 hält der
Server jede amtliche Warnung fest, die während des Einsatzes galt. In der Akte fehlt sie noch:
Wer den Einsatz nachbereitet, soll sehen, welche Warnungen wann galten, in welcher Fassung, und
wie sie endeten.

**Ziele**
- Jede festgehaltene Warnung des Einsatzes steht in der Akte mit Stufe, Ereignis, Zeitraum,
  Ende-Art und amtlichem Wortlaut.
- Ersetzte Fassungen stehen mit (Ruben 19.12.): die Akte zeigt, was die Führung wann wusste,
  auch wenn der DWD eine Warnung hochgestuft oder verlängert hat.

**Nicht-Ziele**
- Keine CSV im ZIP der Akte.
- Kein Nachholen von Lücken: festgehalten ist nur, was ein Gerät während des Einsatzes abgerufen hat.
- Keine Änderung an der Seite „Wetter & Pegel“ (dort bleiben ersetzte Fassungen weg).

**Anti-Ziel**
- Die Akte eines abgeschlossenen Einsatzes ruft nie die Wetterquelle ab. Sie zeigt nur den
  festgehaltenen Verlauf, nicht das heutige Wetter.

## Ansätze

1. **Eigene Leseroute für den Verlauf (gewählt).** `GET /api/incidents/{id}/weather/warnings`
   liest nur `einsatz_wetterwarnung`. Nachteil: eine Route mehr.
2. Bestehende Wetter-Route nutzen (`warnungen.daten` + `warnungen.abgelaufen`). Verworfen: sie
   ruft die Quelle ab (auch am abgeschlossenen Einsatz), mischt heutige Warnungen hinein und
   lässt ersetzte Fassungen weg.
3. Kapitel als Block im Einsatzbericht. Verworfen von Ruben (Wahl „Eigenes Kapitel am Ende“).

## Entscheidungen

**Ruben 19.12.2026 (Zunder):** alle Fassungen · Wortlaut unter jeder Warnung (Überschrift +
Beschreibung, ohne Handlungsempfehlung) · eigenes Kapitel am Ende, nach den Lageberichten ·
das Modul `wetter-pegel` kommt in `AKTE_MODULE`: wer es nicht lesen darf, bekommt keine Akte
(Regel „vollständig oder gar nicht“, gilt für Druck und ZIP).

**Meine Festlegungen** (im Freigabe-Kommentar zum Abnicken):
- Ohne festgehaltene Warnung steht das Kapitel mit „keine Einträge“, bei im Einsatz
  ausgeblendetem Modul mit „nicht genutzt“ (wie die übrigen Kapitel).
- Gespiegelte Einsätze zeigen, was der Spiegel mitbringt (die Tabelle ist gespiegelt).

## Server

`src/wetter/verlauf.rs` bekommt `alle_fassungen(pool, einsatz, jetzt)`: alle Zeilen des
Einsatzes, sortiert nach Beginn (ohne Beginn: gesehen), dann `id`. Je Zeile eine **Ende-Art**:

| Art | Bedingung (in dieser Reihenfolge) | Zeitpunkt |
|---|---|---|
| `ersetzt` | aufgehoben, und eine neuere Fassung desselben Ereignisses in derselben Warnzelle überlappt (`ersetzt` wie heute) | `aufgehoben_at` |
| `aufgehoben` | aufgehoben, sonst | `aufgehoben_at` |
| `abgelaufen` | Ende ≤ Bezugszeit | `ende_at` |
| `gilt_noch` | Einsatz läuft | — |
| `galt_bei_abschluss` | Einsatz abgeschlossen (Bezugszeit = `abgeschlossen_at`) | — |

Bezugszeit: `jetzt` am laufenden Einsatz, `abgeschlossen_at` am abgeschlossenen (fehlt er, `jetzt`).

Route `routes::wetter::warnungsverlauf`, Gate `EinsatzLesezugriff<WetterPegel>` (403 wie die
Wetter-Route), Antwort `WetterWarnungsverlauf { warnzelle_einsatzort: Option<String>,
eintraege: Vec<WetterVerlaufEintrag> }`. Ein Eintrag trägt die Felder der `WetterWarnung`
samt Handlungsempfehlung (der Druck lässt sie weg, die Route liefert den ganzen Datensatz),
dazu `ende_art` und `beendet_at`. `warnzelle_einsatzort` ist die Warnzelle der
jüngsten Fassung; der Druck nennt die Warnzelle einer Fassung nur, wenn sie davon abweicht.
Typen per ts-rs/OpenAPI wie die übrigen Wettertypen.

`AKTE_MODULE` (Rust und `frontend/src/druck/einsatzakte/quellen.ts`) bekommt `wetter-pegel`;
der Test `akte_module_wie_im_client` hält beide gleich.

## Druck

`KAPITEL` bekommt `{ schluessel: 'wetterwarnungen', titel: 'Amtliche Wetterwarnungen', modul:
'wetter-pegel' }` am Ende. `ladeEinsatzakte` holt den Verlauf über `eineQuelle` wie die übrigen
Kapitel. Kapitelkopf mit „Umfang: n Fassungen“ und „Hinweis: Nur während des Einsatzes
abgerufene Warnungen“.

Je Fassung ein Block (kein Ausklappen, Druck):

```
SCHWER   STURMBÖEN                         19.12. 14:00 – 19.12. 22:00
         aufgehoben 19.12. 17:40 · Warnzelle: Gemeinde Nachbarort
         Amtliche UNWETTERWARNUNG vor ORKANARTIGEN BÖEN
         Es treten orkanartige Böen mit Geschwindigkeiten um 110 km/h …
```

Stufe als Wort (`dwdWarnstufe`), Zeiten über `zeitpunkt` der Anzeige-Konventionen, Ende-Art in
Worten: „abgelaufen“, „aufgehoben 17:40“, „ersetzt 17:40“, „gilt noch“, „galt bei Abschluss
noch“. Ohne Beginn „ab Ausgabe“, ohne Ende „ohne Ende“.

## Doku

`einsatzabschluss.md` („Was die Einsatzakte enthält“: sieben Kapitel, Sperre durch Wetter &
Pegel), `drucken-export.md` wo die Kapitel genannt sind, `wetter-pegel.md` (Verlauf steht auch
in der Akte, dort mit allen Fassungen).

## Dem Builder überlassen

Komponentenschnitt im Frontend, Namen der Hilfsfunktionen, Testaufteilung (Rust: Ende-Art je
Fall und Route-Gate; Vitest: Kapitel mit Daten, „keine Einträge“, abweichende Warnzelle).
