# LLH-2401 · Bedienelemente modernisieren · Feinentwurf A „Geschärft"

Ruben hat am 03.12.2026 Richtung A gewählt (Radius 0 bleibt). Mockups: `varianten.html` (A, B, C neben dem Vorher), `feinentwurf.html` (A im Einzelnen). Ruben hat am 03.12.2026 A1 freigegeben (Standardknopf mit Kante).

## Was sich ändert

- **Knopf (antd `Button`, alle Arten):** kein antd-Schlagschatten (`defaultShadow`, `primaryShadow`, `dangerShadow` = none), Schriftgewicht 600 statt 400.
- **Standardknopf:** Fläche `flaeche3` statt `flaeche`, Kante `steuerRahmen` bleibt (A1). Zeiger und gedrückt wie heute (`bedienText`, Kante `bedienHover`).
- **Gefahrknopf (umrandet):** Fläche `alarmFlaeche`, Kante und Schrift `alarmText`. Gefüllt (Popconfirm/Modal mit `danger`) unverändert.
- **Textknopf:** Schrift `bedienText` statt `text`, unter dem Zeiger Fläche `auswahlFlaeche`.
- **Gesperrt:** unverändert gestrichelt, ohne Fläche.
- **Segmentleiste:** eine Spur (`flaeche2`, Haarlinie `linie`) statt Fugenraster mit Rasterzellen. Gewählt: `auswahlFlaeche` mit 1-px-Bedienkante ringsum, Wort `bedienText`. Ungewählt: kein eigener Grund, Wort `gedaempft`; Zeiger `flaeche3` + `text`. Gewicht 500 einheitlich (kein Springen beim Wechsel), Schrift 14 statt 12. Zielabstand bleibt: Spur-Polster = Einzug (mind. 2 px), Lücke = 2 × Einzug (komfortabel 8, handschuh 16). ETB-Typ: gewähltes Segment mit eigener Typkante unten (3 px) statt Bedienkante.
- **Sprung („alle ↗“, „Kräfteübersicht ↗“, `SprungKnopf`):** Winkel › (Symbol) statt ↗, Gewicht 600, unter dem Zeiger unterstrichen. Bedeutung „Sprung, keine Handlung“ (LFH-616) bleibt.
- **Kopfleiste:** Einsatzwahl als Feld (`rahmenFarben.feld`, Haarlinie), senkrechte Trennlinien neben der Wahl entfallen (wie Variante A).

## Bleibt

Radius 0, Rollen und Farben (keine neue Farbe, kein fünfter Flächenwert), Staffel 30 / 48 / 72, Fokusring, Gesperrt-Zeichen, Rot nur für Gefahr.

## Kontraste (gemessen aus den Rollenwerten)

| Paar | Nacht | Tag |
|---|---|---|
| Standard Schrift / Fläche | 12.20 | 13.46 |
| Standard Kante / Paneel | 4.20 | 3.81 |
| Standard Kante / Fläche | 3.79 | 4.23 |
| Standard Fläche / Paneel (A2) | 1.36 | 1.24 |
| Standard Zeiger Schrift | 7.73 | 7.15 |
| Text-Knopf / Paneel | 10.55 | 8.83 |
| Text-Knopf Zeiger / Auswahl | 9.53 | 7.83 |
| Gefahr Schrift / Fläche | 6.89 | 7.95 |
| Gefahr Kante / Paneel | 7.18 | 8.79 |
| Primär Schrift | 6.19 | 8.55 |
| Primär Zeiger Schrift | 9.00 | 7.32 |
| Gesperrt Schrift / Paneel | 7.90 | 6.30 |
| Segment gewählt Schrift | 9.53 | 7.83 |
| Segment gewählt Kante / Spur | 5.02 | 7.70 |
| Segment Schrift / Spur | 6.64 | 10.52 |
| Segment Zeiger Schrift | 12.20 | 13.46 |
| Sprung / Paneel | 10.55 | 8.83 |

A2 (Standard ohne Kante) läge mit 1,36 / 1,24 unter 3 : 1, deshalb Empfehlung A1.

## Umsetzung (nach Freigabe)

`theme/tokens.ts` (`antdKomponenten.Button`), `theme/rollen.css`/`sprache.css` (`.lfh-segment*`), `Segmentleiste.tsx` (Zellen weg), `Sprung.tsx`, `ListenPaneel`, `PaneelZustand`, `DashboardPaneel`, `ListeDetail`, `EinsatzSeite` (↗ → Winkel), Kopfleiste. Kontrast-Tests und Wächter nachziehen, Design System neu erzeugen und veröffentlichen, Anwenderdoku-Bilder prüfen.
