import type { CSSProperties } from 'react';

/**
 * Farbige Randkante und Großbuchstaben: im bisherigen Einsatzrahmen ja, im neuen nein
 * (Regel: `lebenslinie/AGENTS.md`, „Kein Balken, keine Großbuchstaben“).
 *
 * Jeder Wert steht als Rückfall in einer CSS-Variablen. Der bisherige Rahmen setzt keine davon, dort
 * gilt der Rückfall und nichts ändert sich. Der neue setzt sie an `<html>` ({@link RAHMEN_ATTRIBUT},
 * Werte in `theme/sprache.css`), damit auch Dialoge, Blätter und Meldungen sie sehen, die nicht unter
 * ihm im Baum stehen. Druck, Großbild und Druckansicht nehmen sie wieder zurück ({@link BISHERIG}).
 *
 * Eine Kante darf nur entfallen, wo dieselbe Aussage als Zeichen und Wort dasteht. Fehlt das Zeichen,
 * liefert es {@link stattKante}, die getönte Fläche {@link alarmGrund}; beide wirken nur im neuen
 * Rahmen. `theme/randkante.guard.test.ts` hält rohe Kanten aus dem Quelltext heraus.
 */

/** Steht an `<html>`, solange der neue Einsatzrahmen steht. */
export const RAHMEN_ATTRIBUT = 'data-lfh-rahmen';

/** Attribut einer Fläche, die auch im neuen Rahmen aussieht wie bisher (Großbild, Druckansicht). */
export const BISHERIG = { 'data-lfh-bisherig': '' } as const;

const laenge = (wert: number | string) => (typeof wert === 'number' ? `${wert}px` : wert);

/** Kante einer Fläche ohne Rahmen ringsum (`borderInlineStart`); im neuen Rahmen fort. */
export const randkante = (farbe: string, breite: number | string = 3): string =>
  `var(--lfh-randkante, ${laenge(breite)} solid ${farbe})`;

/** Kante einer Karte mit 1-px-Rahmen in `linie`; im neuen Rahmen läuft nur der Rahmen herum. */
export const kartenkante = (farbe: string, breite = 3): string =>
  `var(--lfh-kartenkante, ${breite}px solid ${farbe})`;

/** Kante als Innenschatten, auch in einer Liste mehrerer Schatten; negative Breite: rechts. */
export const innenkante = (farbe: string, breite = 3): string =>
  `var(--lfh-innenkante, inset ${breite}px 0 0 0 ${farbe})`;

/** Abstand, der nur der Kante Platz macht; im neuen Rahmen 0. */
export const kanteneinzug = (breite: number | string): string =>
  `var(--lfh-kanteneinzug, ${laenge(breite)})`;

/** Breite der betonten Seite eines Rahmens ringsum; im neuen Rahmen so breit wie die übrigen. */
export const kantenbreite = (px: number): string => `var(--lfh-kantenbreite, ${px}px)`;

/** Strich als eigenes Element, der eine Art codiert; im neuen Rahmen eine neutrale Trennlinie. */
export const strichkante = (farbe: string, breite: number) =>
  ({
    width: `var(--lfh-strich-breite, ${breite}px)`,
    background: `var(--lfh-strich-farbe, ${farbe})`,
  }) satisfies CSSProperties;

/** Großbuchstaben, im neuen Rahmen gemischt geschrieben. */
export const VERSAL = 'var(--lfh-versal, uppercase)' as CSSProperties['textTransform'];

/** Gesperrter Satz eines Etiketts, im neuen Rahmen ungesperrt. */
export const etikettSperrung = (wert: string): string => `var(--lfh-sperrung, ${wert})`;

/** Großbuchstaben samt Sperrung; im neuen Rahmen gemischt geschrieben und ungesperrt. */
export const versalStil = (sperrung: string) =>
  ({
    textTransform: VERSAL,
    letterSpacing: etikettSperrung(sperrung),
  }) satisfies CSSProperties;

export type Drang = 'alarm' | 'achtung';

/**
 * Zeichen an der Stelle der Kante, vor dem Text des Elements: Alarm ▲, Achtung ◆. Für Vorlesegeräte
 * leer; das Wort steht im Text. Ohne Drang keine Angabe.
 */
export const stattKante = (drang: Drang | null | undefined | false) =>
  drang ? { 'data-statt-kante': drang } : {};

/** Alarmfläche, die im neuen Rahmen statt der Kante drängt; sonst `grund`. */
export const alarmGrund = (grund = 'transparent'): string => `var(--lfh-alarm-grund, ${grund})`;

/** Grund des Gewählten, wo ihn bisher nur die Kante zeigte: im neuen Rahmen die Auswahlfläche. */
export const wahlGrund = (grund = 'transparent'): string => `var(--lfh-wahl-grund, ${grund})`;

/** `display` eines Zeichens, das im neuen Rahmen {@link stattKante} ablöst (etwa ein Farbpunkt). */
export const nurBisherig = (display: string): string => `var(--lfh-nur-bisherig, ${display})`;

/**
 * Rahmen einer Fläche, die in einer anderen umrandeten Fläche stehen kann (Paneel, Raster, Karte). Im
 * neuen Rahmen trägt ihn nur die äußere: Kein Kasten im Kasten. Was als äußere zählt, steht in
 * `theme/sprache.css`.
 */
export const innenRahmen = (farbe: string): string => `var(--lfh-innen-rahmen, 1px solid ${farbe})`;

/** Grund einer solchen Fläche; innen scheint im neuen Rahmen der äußere durch. */
export const innenGrund = (grund: string): string => `var(--lfh-innen-grund, ${grund})`;

/** Grund einer Rasterzelle; im neuen Rahmen trägt ihn das Raster. */
export const zellenGrund = (grund: string): string => `var(--lfh-zellen-grund, ${grund})`;

/** Einzug am Anfang einer Rasterzelle; im neuen Rahmen 0, wo die Fläche darum schon polstert. */
export const zellenEinzug = (px: number): string => `var(--lfh-zellen-einzug, ${px}px)`;
