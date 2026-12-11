# Ausgaben der Lagekarte: was fehlt, steht an der Ausgabe (LLH-2331)

Zunder: https://zunder.rubeen.dev/#/aufgabe/tollk0z5ik8nqe52fclerp3z

## Anlass

Wer einen Export oder einen Link an Dritte gibt, erwartet dort das, was er auf der Lagekarte sieht.
Drei Ausgaben zeigen aber weniger, ohne es zu sagen: der Datei-Export (KMZ, GeoJSON, GPX), die
Kartenkachel des Lagemonitors und die Karte im Lagebild für Externe. Bisher steht das nur in der
Anwenderdoku (`lagekarte.md`, „Was der Export enthält“ und „Fremdebenen“).

## Bestand

| Ausgabe | enthält | fehlt |
| --- | --- | --- |
| Export KMZ/GeoJSON/GPX | eingeblendete Abschnittsflächen, Zonen, Gefahrengebiete, Evakuierungsbezirke, Marker von Einsatzort, Führungsstelle, Einheiten, Fahrzeugen, UHS, Betreuungsstellen, Bereitstellungsräumen, Sammelstellen, Schäden, freien Zeichen | Personen, Tiere, Lagemeldungen, Führungsfunktionen, Fremdebenen, Notizen und Freitexte |
| Lagemonitor (Kartenkachel) | Einsatzort, verortete UHS, Gefahrenzonen, Abschnittsflächen | Einheiten, Fahrzeuge, freie Skizzen, Evakuierungsbezirke, Fremdebenen, Freitexte der Zonen |
| Lagebild extern (Karte) | wie Lagemonitor; Stufe „Öffentlich“ nur Absperrungen und Sperrgebiete | wie Lagemonitor |

Der Export schließt die Arten schon heute absichtlich aus (`EXPORT_MARKER_ARTEN` in
`frontend/src/pages/lagekarte/geoExport.ts`, Spec `2026-11-24-k9tkgrou-lagekarte-geo-export-design.md`).

## Entscheidung je Ausgabe

**Inhalt bleibt, wie er ist.** Nichts wird nachgezogen:

- **Personen, Tiere, Führungsfunktionen:** Personenbezug (Namen, Halter). Eine Datei oder ein
  Link verlässt die Kontrolle der Einsatzleitung.
- **Lagemeldungen**, auch verortete: Ihr Inhalt ist Freitext und kann Personen nennen. Das
  Lagebild extern trägt dafür die Zusammenfassung des freigegebenen Lagevortrags.
- **Fremdebenen:** Daten Dritter, ungeprüft, Lizenz und Weitergaberecht unbekannt. Wer sie
  weitergeben will, gibt die Quelle selbst weiter.
- **Lagemonitor und Lagebild extern:** Ihre Karte ist eine Übersichtskarte (Ort, Gefahren,
  Abschnitte, UHS). Einheiten und Skizzen kommen nicht dazu; das wäre eine eigene Aufgabe.

**Neu ist nur die Kennzeichnung an der Ausgabe selbst:**

1. **Export, in der Datei:** ein fester Satz
   „Ohne Personen, Tiere, Lagemeldungen, Führungsfunktionen, Fremdebenen und Freitexte.“
   - KMZ: `<Document><description>` (nur auf Dokumentebene; Placemarks bleiben ohne
     `description`, das Anti-Ziel Freitext gilt weiter für Inhalte des Einsatzes).
   - GeoJSON: Wurzelfeld `lfh:hinweis` neben `lfh:stand` und `lfh:quelle`.
   - GPX: `<metadata><desc>`.
2. **Export, beim Speichern:** nach dem Speichern die Meldung
   „Lagekarte exportiert · ohne Personen, Tiere, Lagemeldungen, Führungsfunktionen,
   Fremdebenen und Freitexte“. Im Menüeintrag selbst wäre der Satz zu lang; die Meldung steht im
   Moment des Exports da.
3. **Lagemonitor und Lagebild extern:** unter der Kartenkachel eine gedämpfte Zeile
   „Karte ohne Einheiten, Skizzen, Evakuierungsbezirke und Fremdebenen“. Im Lagemonitor klein,
   damit sie die Kachel nicht verdrängt.
4. **Doku:** `lagekarte.md`, `lagemonitor.md`, `lagebild-extern.md` nennen den Hinweis und die
   Gründe in einem Satz, einheitlich mit derselben Liste.

## Nicht im Umfang

- Eine Liste, die je Export nur nennt, was gerade auf der Karte stand und fehlt (dynamisch). Der
  feste Satz ist ehrlich, weil diese Arten nie in die Datei kommen.
- Einheiten oder Skizzen auf Lagemonitor und Lagebild extern.

## Prüfung

- Unittests der drei Schreiber: Hinweis an der genannten Stelle.
- Test von `useGeoExport`: Meldung nach erfolgreichem Speichern.
- Komponententest bzw. Bild der Zeile unter der Karte im Lagebild extern und Lagemonitor.
