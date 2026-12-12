# Karte ohne Einsatz (Ansichtskarte) — Design

Aufgabe: LLH-2574 (Zunder `yxe6kpem6o0luweoklfd98pi`), Form (a). Nachzüge: LLH-2582 (Zeichnen an
Planungen), LLH-2583 (voll funktionsfähig mit Ablage, ohne Planung).

## Absicht

Ruben (01.12.2026): eine Lagekarte, „die auch ohne Einsatz funktioniert“. Am 11.12.2026 entschieden:
zuerst eine reine **Ansichtskarte** auf Ebene 1, also außerhalb jedes Einsatzes. Sie dient zum
Nachschlagen, zur Vorplanung und zur Vorbereitung von Übungen: Ort finden, Fachebenen ansehen
(Pegel, Warnungen, KRITIS …), Strecken und Flächen messen. Die Ortssuche ohne Einsatz darf jedes
angemeldete Konto benutzen (Entscheidung Ruben, 11.12.2026).

## Ziele

- Neue Seite **`/karte`**, erreichbar für jedes angemeldete Konto über einen Eintrag „Karte“ in der
  Kopfleiste (neben „Planungen“).
- Sie zeigt: Grundkarte mit Kartenwahl, Zoom und Norden, Eigenposition, Messen (Strecke, Fläche,
  Kreis wie auf der Lagekarte), Fachebenen mit Inspector, Ortssuche (Adresse auf Enter, Koordinate
  beim Tippen) mit Suchnadel.
- Am Handschirm (390 px) gelten dieselben Zusagen wie auf der Lagekarte: die Leiste per Vorgabe zu,
  jeder Kartenmodus gibt die Karte frei.

## Nicht-Ziele

- Kein Zeichnen, keine Marker, keine Zonen, keine Zeitachse, kein Lageplan, kein Export, keine
  Fremdebenen, keine Drohnenlage, keine Pegel-Bindung an einen Einsatz. Zeichnen kommt mit LLH-2582
  und LLH-2583.
- Kein Speichern auf dem Server. Die Kartenansichten (Grundkarte, Ausschnitt) liegen heute am
  Einsatz (`einsatzKeys.kartenAnsicht`), deshalb lebt die Kartenwahl hier nur im Seitenzustand.
- Keine Zusage für das Lagebild ohne Netz (`offline/AGENTS.md`). Offline-Kacheln zeigt die Karte,
  soweit `/api/map/config` sie liefert, wie überall.
- Keine Deeplinks (`?zentrum=`, `?ort=`) in diesem Schritt.

## Anti-Ziele

- Die Einsatz-Lagekarte darf sich nicht ändern. Kein Umbau von `LagekartePage.tsx`,
  `useKartenInteraktion` oder `useLagekarteDaten`.
- Die Seite ruft nie eine Einsatzroute (`/api/incidents/…`) auf.

## Ansätze

**A — eigene schlanke Seite aus den vorhandenen Bausteinen (gewählt).** `Kartenflaeche`,
`KartenUeberlagerung`, `KartenFuss`, `MessSteuerung`, `MarkerSuche` (nur Ortssuche),
`useBasemap`, `useFachebenen`, `useEigenposition`, `Ebenenbaum` und `FachebenenInspector` neu
zusammengesetzt. Die Bausteine, die heute `einsatzId` verlangen, bekommen ihn optional:
`useFachebenen` (Drohne nur mit Einsatz), `MarkerSuche` (Ortssuche über eine Suchfunktion statt
über `einsatzId`), `Ebenenbaum`/`FachebenenInspector` (Pegel-Bindung nur mit Einsatz). Etwa 2–3
Tage, ein PR, keine Migration. Risiko gering: die Einsatzseite behält ihre Bausteine, nur mit
optionalen Props.

**B — `LagekartePage` mit optionalem Einsatz.** Eine Seite für beides. Verworfen: 32 Stellen in
der Seite und über 140 in ihren Hooks lesen `einsatzId`, jede müsste einen „ohne Einsatz“-Zweig
bekommen. Hohe Gefahr für die Lagekarte, die im Einsatz trägt. Für LLH-2582/2583 wird ohnehin ein
Besitzer-Modell nötig, dann lohnt der Umbau, nicht jetzt.

**C — „Übungseinsatz“ im Hintergrund anlegen.** Verworfen: legt Scheindaten im Einsatzbestand an
(Liste, Aufbewahrung, Statistik), verlangt das Anlegerecht.

## Entscheidungen

- **D1 Ort im Code:** eigenes Modul `frontend/src/karte/` mit `KartePage.tsx`, Route `/karte` unter
  dem `AppLayout`, lazy geladen wie `LagekartePage` (MapLibre nicht im Hauptbündel).
- **D2 Einstieg:** `GlobalLink` „Karte“ in der Kopfleiste (`components/AppLayout.tsx`), für jedes
  angemeldete Konto sichtbar, nicht für die Gerätehülle (`/geraet`). Dazu ein Eintrag in der
  Sprungpalette, falls dort Ebene-1-Seiten stehen (der Builder prüft das, sonst entfällt er).
- **D3 Ortssuche:** `GET /api/place-search` (`routes::ort_suche::in_org`) wird für jedes
  angemeldete Konto geöffnet: die Prüfung `darf_einsatz_anlegen` entfällt, der Extraktor bleibt
  `CurrentUser`. Takt, Cache und Rate-Limit des Geocoders gelten weiter für alle Einstiege zusammen
  (`AppState::geocoder`). Das Ortsfeld „Einsatz anlegen“ nutzt denselben Einstieg unverändert. Der
  Modulkopf von `ort_suche.rs`, der Kommentar in `api/ortSuche.ts` und der Backend-Test der 403
  ändern sich mit. Gekoppelte Geräte und Lagebild-Links bleiben draußen, weil sie kein
  `CurrentUser` sind (der Builder belegt das mit einem Test).
- **D4 Ortssuche im Suchfeld:** `MarkerSuche` bekommt statt `ortssuche.einsatzId` eine Funktion
  `ortssuche.suche(begriff)` samt Query-Key. Die Lagekarte übergibt die Einsatzroute, `/karte` die
  Route ohne Einsatz. Objekte gibt es auf `/karte` nicht, das Feld heißt dort „Ort suchen“.
- **D5 Fachebenen:** `useFachebenen` nimmt `einsatzId?: number`; ohne Einsatz ist die Drohnenlage
  aus der Registry der Seite ausgeblendet und ihre Query aus. Der `FachebenenInspector` zeigt die
  Pegel-Bindung („Pegel zum Einsatz hinzufügen“) nur mit Einsatz. Freigaben (`istKeyFreigegeben`)
  gibt es ohne Einsatz nicht; die Fachebenen sind ohnehin modulfrei (`KartenZugriff`).
- **D6 Grundkarte und Start:** Kartenwahl und Kartentheme als Seitenzustand mit der Vorgabe aus
  `/api/map/config`. Start auf der neutralen Übersicht (Stufe 5 von `startAnsicht`); die
  Eigenposition fliegt wie auf der Lagekarte an, wenn sie erlaubt ist.
- **D7 Leiste:** dieselbe Leistenform (`leistenWahl.ts`) mit nur einem Inhalt: Ebenenbaum der
  Fachebenen und der Inspector der gewählten Fachebene. Kein Objektbaum.
- **D8 Regel:** `pages/lagekarte/AGENTS.md` bekommt den Absatz „Karte ohne Einsatz“: `/karte`
  setzt Bausteine der Lagekarte zusammen, ruft nie eine Einsatzroute und zeigt nichts, was einen
  Einsatz braucht. Ein Baustein mit `einsatzId` bekommt ihn dort optional, nie eine Kopie.
  `src/AGENTS.md` bzw. der Modulkopf nennt die geänderte Berechtigung der Ortssuche.

## Nachweis

- Vitest: `KartePage` rendert ohne Einsatz, ruft keine `/api/incidents/`-Route (Fetch-Spion);
  `MarkerSuche` mit Suchfunktion; `useFachebenen` ohne Einsatz ohne Drohnen-Query;
  `FachebenenInspector` ohne Pegel-Bindung.
- Rust: `/api/place-search` gibt einem Konto ohne Rolle 200 (bisher 403), ohne Sitzung 401.
- e2e: `e2e/karte-ohne-einsatz.spec.ts` bei 390 px und Desktop: Seite über den Kopf erreichen,
  Ortssuche, Messen, Leiste.
- Anwenderdoku: kurzes Kapitel „Karte ohne Einsatz“ nach den Regeln in `docs/anwender/AGENTS.md`.

## Dem Builder überlassen

- Genaue Zusammensetzung der Überlagerung und des Fußes, solange die Regeln aus
  `pages/lagekarte/AGENTS.md` (Bänder stapeln, Knopfbreite, Klickziele) gelten.
- Ob ein kleiner gemeinsamer Hook für Kamera/Eigenposition sinnvoll ist oder ob die Seite die
  vorhandenen Hooks direkt nutzt (Vorgabe: direkt, keine neue Abstraktion).
