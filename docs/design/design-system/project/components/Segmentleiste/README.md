# Segmentleiste (Filter, Umbruch, als Formularfeld)

Segmentleiste — Umschalter im Instrumentenstil (ETB-Filter, Basiskarte, Ansicht). Ersatz für
antds `Segmented`, dessen Pillenform, Schatten und Gleitanimation die Formensprache (Radius 0,
Fugenraster) brechen.

SPUR (Feinentwurf A „Geschärft“): die Segmente stehen ohne eigenen Grund auf einer
Spur aus `flaeche2` mit Haarlinie; gewählt `auswahlFlaeche` + `bedienText` + 1-px-Bedienkante
ringsum (eine Option mit `kante` ersetzt sie, `kantenStil`), ungewählt `gedaempft`, unter
dem Zeiger `flaeche3`, optional ein 6-px-Farbpunkt (quadratisch). Farben und
Hover/Fokus liegen als Klassen in `theme/sprache.css` (`.lfh-segmente`, `.lfh-segment`), weil
`:hover` und `:focus-visible` inline nicht erreichbar sind; die GEOMETRIE steht inline aus den
Tokens.

ZUGÄNGLICH als `radiogroup` (Vorgabe, eine Wahl unter mehreren) oder als `tablist` (wenn das
Segment eine Fläche darunter umschaltet). Tastatur nach APG: ←/→ (und ↑/↓) wandern und
wählen, Pos1/Ende springen; nur das gewählte Segment liegt in der Tab-Reihenfolge (roving
tabindex). Mit `aktivierung="manuell"` (Reiter, die die Seite wechseln) wandern die Pfeile nur,
gewählt wird mit Enter oder Leertaste.

BEDIENZIEL: jedes Segment ist ein `<button>` ohne antd-Höhe und trägt die ZWEI Angaben aus
LFH-365 (`segmentStil`). Die Staffel 30 / 48 / 72 gilt, nicht die Entwurfsskizze — als
Mindesthöhe und Mindestbreite, das Wort steht mittig.

WORTLAUT: einzeilig. Ein Zeilenumbruch (`\n`) im `label` ist erlaubt und bricht dort
(`white-space: pre-line` an `.lfh-segment`), mittig in zwei Zeilen. Nur wo die Höhe zwei
Zeilen trägt und einzeilig neben den übrigen Segmenten kein Platz bliebe, etwa
„Ohne\nSchicht“ der Ablösung im Handschuh-Betrieb auf dem Handschirm (72 px). Der
zugängliche Name bleibt „Ohne Schicht“; wo Platz ist, steht derselbe Wortlaut ohne Umbruch.

ZIELABSTAND (Muster LFH-630, Bedien-Leitlinie Kriterium 2): jedes Segment steht in
einer eigenen Rasterzelle (`data-lfh="segment-zelle"`, ohne eigenen Grund, Teil der Spur), in
der es um `zielEinzug` (0 / 4 / 8 px) von jedem Rand abrückt — auch oben
und unten, weil die Leiste umbricht. Benachbarte Segmente stehen so in `komfortabel` ≥ 8 px,
in `handschuh` ≥ 16 px auseinander. Die waagerechte Polsterung des Segments sinkt um den
Einzug, die Breite bleibt; die Leiste wird um 2 × Einzug höher, die Treffhöhe bleibt
`controlHeight`. Die Zelle hat `role="none"`: Radiogruppe und Tabliste besitzen ihre Segmente
weiter unmittelbar, Pfeiltasten und roving tabindex bleiben am `<button>`. Aktiv-Fläche,
Hover und Fokus liegen auf dem Segment, nicht auf der Zelle: sie zeigen, wo ein Tippen wirkt,
der Rand bleibt still (wie die Kennzahl).

GESPERRT: ein Segment mit `gesperrt` bleibt SICHTBAR und nennt seinen Grund — als Tooltip und
als Beschreibung (`aria-describedby`). Es ist `aria-disabled`, nicht `disabled`: ein natives
`disabled` nähme es aus Fokus und Hilfstechnik, der Grund wäre unerreichbar. Klick und Pfeile
wählen es nicht, die Pfeile springen darüber hinweg. Der Grund ist der zweite Kanal neben
dem Grau (WCAG 1.4.1).

Quelle: `frontend/src/components/instrument/Segmentleiste.tsx` im Repo `rubenvitt/lifeline-hub`. Die Vorschau ist aus
dem echten Baustein gerendert, mit dem antd-Theme der App, Nacht und Tag, Dichte `kompakt`.
