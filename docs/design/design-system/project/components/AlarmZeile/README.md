# AlarmZeile „Handlungsbedarf“ (Einträge, Ruhe, unvollständig, Großbild)

AlarmZeile „Handlungsbedarf“ (design.md D3; Regel
„Dashboard-Baukasten“, `frontend/AGENTS.md`): das erste Element unter dem Seitenkopf von
Überblick, Lagebild und Lagemonitor. Der Baustein ordnet nur an; Einträge, Folge und Wortlaut
kommen aus `lage/alarmZeile.ts`.

- **Feste Höhe** in jeder Lage (Spec „Feste Höhe ohne Sprung“): eine Zeile, was nicht passt,
  steht als „+n“; der Knopf zeigt alle Einträge als Liste. Kein Ton, kein Blinken, kein
  Verschieben des Inhalts darunter (Alarmbudget, „Live-Updates springen nicht“).
- **Ruhe nur bei vollständigen Quellen:** „Kein akuter Handlungsbedarf“ nur bei `stand: 'vollstaendig'`;
  beim Laden „—“, mit gescheiterter Quelle „Stand unvollständig“ samt Grund.
- **Der erste Eintrag steht immer da:** Passt er nicht neben den ganzen Hinweis, steht dieser kurz,
  und ein Druck darauf zeigt Grund und Liste.
- **Rolle und Wort:** Alarm- und Achtungsfläche aus `statusFlaeche`; das Wort im Eintrag ist
  der zweite Kanal zur Farbe. `role="status"` (höflich), denn `alert` gehört der Alarmzone.
- **`gross`** für den Lagemonitor: 28 px, ohne Bedienung und ohne Links.
- **`grossbild`** für das Großbild des Lagebilds (design.md
  D2 der Change `t14j0wpt-alarmzeile-grossbild`): wie `gross`, aber jedes Maß über `grossMass`,
  also 28 px bei 1920 × 1080 und mit dem Fenster wachsend.

Quelle: `frontend/src/components/instrument/AlarmZeile.tsx` im Repo `rubenvitt/lifeline-hub`. Die Vorschau ist aus
dem echten Baustein gerendert, mit dem antd-Theme der App, Nacht und Tag, Dichte `kompakt`.
