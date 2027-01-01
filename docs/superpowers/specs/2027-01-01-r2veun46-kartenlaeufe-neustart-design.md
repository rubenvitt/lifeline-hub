# LLH-2769: Kartenläufe überstehen Neustarts

Stand 01.01.2027, von Ruben freigegeben (Zunder LLH-2769, alle drei Entscheidungen).

Zunder: https://zunder.rubeen.dev/#/aufgabe/r2veun46pocg4nc1cqyga97q

## Ziel

Der Quartalslauf (26 Regionen, mehrere Stunden) veröffentlicht alle Regionen, auch wenn der
karten-service mittendrin neu startet oder ein Abruf einmal scheitert. Niemand muss nachsehen.

Nicht im Umfang: Bauten parallel fahren, Plattenplatz-Prüfung, Änderungen an der Oberfläche des Hub.

## Was heute passiert

- Die Warteschlange liegt nur im Speicher (`karten-service/src/jobs.rs`, `Registry`). Jeder Neustart
  leert sie. Jedes Alpha-Release bringt ein neues Abbild und damit einen Neustart (am 31.12. gab es sechs Releases).
- Der Bau selbst läuft in einem eigenen Container (`ks-<area>`) am Host weiter. Er startet mit `--rm`,
  also bleibt nach seinem Ende nicht einmal der Exit-Code übrig.
- Die Auftragsnummern beginnen nach jedem Neustart wieder bei 1. Der Hub sucht seinen Auftrag nur über
  die Nummer (`auto_aktualisierung.rs`, `loese_bauten_auf`) und kann so einen fremden Auftrag treffen.
- `make tiles` zieht das Planetiler-Abbild genau einmal. Ein Fehler dabei beendet den Bau der Region.
- Ein gescheiterter Auftrag bleibt liegen bis zum nächsten Quartal.
- Steht der Dienst genau zum Termin (03:00 UTC), entfällt der ganze Quartalslauf.

## Wege

| | Weg | Vorteil | Nachteil |
| --- | --- | --- | --- |
| **A (gewählt)** | Dienst speichert die Warteschlange im Volume und übernimmt den laufenden Bau | deckt Update, Absturz und Host-Neustart ab, kein Bau geht verloren | etwas mehr Code am Container-Start |
| B | Pull-Agent fragt `/builds` und wartet mit dem Ausrollen | kleine Änderung | hält Alpha stundenlang auf, hilft nicht bei Absturz oder Host-Neustart, Agent wird von Hand kopiert |
| C | Wie A, aber die unterbrochene Region beginnt von vorn | am einfachsten | Deutschland brauchte am 21.12. rund 34 min; bei mehreren Releases kurz nacheinander fängt es immer wieder an |

## Entwurf (Weg A)

1. **Warteschlange im Volume.** Datei `out/auftraege.json` im vorhandenen Volume, also keine neue
   Einstellung am Server. Geschrieben bei jeder Änderung, erst in eine Nebendatei, dann umbenannt.
   Inhalt: Aufträge samt Verlauf, nächste Nummer, nächster Quartalstermin. Ist die Datei unlesbar,
   wird sie beiseitegelegt, der Dienst startet leer und warnt im Log. Lässt sie sich nicht schreiben,
   läuft der Dienst weiter und warnt.
2. **Beim Start weitermachen.** Wartende Aufträge bleiben in ihrer Reihenfolge, der unterbrochene
   kommt zuerst dran.
3. **Laufenden Bau übernehmen.** Der Container startet abgekoppelt, ohne `--rm` und mit einem Label des
   Dienstes. Er bleibt liegen, bis seine Region veröffentlicht oder gescheitert ist. Nach dem Neustart:
   läuft noch → warten; mit 0 beendet → Ergebnis prüfen und hochladen; sonst → neu bauen. Die
   Sechs-Stunden-Frist zählt ab Start des Containers, ein Neustart verlängert sie nicht.
4. **Verwaiste Container.** Trägt ein Container das Label, aber kein offener Auftrag gehört dazu,
   räumt der Start ihn weg. Container ohne Label (Bau von Hand) bleiben unberührt. Vorhandene Dateien
   in `out/result/` löscht der Start nicht.
5. **Abbild ziehen mit Wiederholung.** `make` versucht es bis zu dreimal, mit kurzer Pause. Ein Schutz
   vor Prune lohnt nicht: fehlt das Abbild, wird es neu gezogen.
6. **Gescheiterte Regionen nachholen.** Nur Aufträge des Quartalslaufs: eine Stunde nach dem Fehler und,
   falls nötig, noch einmal einen Tag später. Die Stunde ist Absicht: die Schweiz scheiterte am 22.12.
   an einem 404 von Geofabrik, das sofort noch einmal gekommen wäre. Wurde die Region inzwischen
   gebaut, entfällt das Nachholen. Aufträge von Hand melden ihren Fehler wie bisher sofort.
7. **Verpasster Termin.** Lag der gespeicherte Termin in der Ausfallzeit, startet der Lauf beim
   Hochfahren.

Die Schnittstelle zum Hub ändert sich nicht. Der Pull-Agent bleibt, wie er ist.

## Nachweis

- Tests im Dienst: Neustart mit laufendem, fertigem, gescheitertem und fehlendem Container; kaputte
  Datei; Nachholen nach 1 h und 1 Tag; verpasster Termin; Nummern laufen weiter.
- Makefile: Abruf, der einmal scheitert und dann gelingt.
- Echte Probe mit Docker: Bremen bauen, Dienst mittendrin neu starten, Veröffentlichung prüfen.

Keine Bilder, weil sich an der Oberfläche nichts ändert; stattdessen der Ablauf der Probe aus dem Log.

## Ausrollen

Das erste Update auf diesen Stand ersetzt noch den alten Dienst und verliert dessen Warteschlange.
Deshalb Merge erst, wenn der Nachbau von Deutschland, Polen und der Schweiz (LLH-2628) fertig ist.

## Mit anzupassen

Runbook `docs/ops/lfh-204-karten-service-ops-runbook.md` (Abschnitte 2.2, 6.2, 6.3, 8),
`karten-build/README.md`, ADR-0010 (Regel: Aufträge überleben den Neustart).
