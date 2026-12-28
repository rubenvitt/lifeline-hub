import {
  IconHandStopp,
  IconMond,
  IconMonitor,
  IconPfeileAuswaerts,
  IconPfeileEinwaerts,
  IconSonne,
  type Icon,
} from '../icons';
import type { ThemeModus } from './ThemeModeProvider';
import type { Dichte } from './tokens';
import type { Helligkeit } from './helligkeit';

/**
 * Die Stufen der Darstellungsachsen (Modus, Dichte, Helligkeit) mit Beschriftung und Symbol, an
 * einem Ort neben `ThemeModeProvider` und `tokens`, damit die Leisten des Benutzermenüs
 * (`components/AnzeigeLeisten.tsx`) und die Kommandopalette dieselben Stufen zeigen.
 */
type Darstellungsstufe<W> = { wert: W; titel: string; Icon: Icon };

/**
 * Die Vollständigkeit hängt an dem Objekt, aus dem die Anzeige entsteht: der Index ist die
 * Quelle, die Liste seine Ableitung. Eine neue Variante in `Dichte`/`ThemeModus` bricht `tsc`
 * genau hier. TypeScript prüft ein Array-Literal nie gegen das Union einer Elementeigenschaft;
 * die Liste zurück in ein Array-Literal zu schreiben nähme die Zusicherung still heraus.
 * `Object.values` erhält die Einfügereihenfolge, das ist die Reihenfolge im Menü.
 */
// Tag, Dämmerung, Gerät: die Reihenfolge der Leiste im Benutzermenü (LLH-1642, Entwurf
// `docs/design/2026-11-11-benutzermenue/`), die Wahl des Geräts als Ausnahme am Ende. Die Wörter
// sind die des Lichts im neuen Rahmen (LLH-2688, `lebenslinie/rahmen/Umstaende.tsx`): „Dämmerung“
// ist das Dunkel, „Gerät“ folgt dem Betriebssystem. Die Nacht kennt nur der neue Rahmen.
const DARSTELLUNG_INDEX: Record<ThemeModus, Darstellungsstufe<ThemeModus>> = {
  light: { wert: 'light', titel: 'Tag', Icon: IconSonne },
  dark: { wert: 'dark', titel: 'Dämmerung', Icon: IconMond },
  system: { wert: 'system', titel: 'Gerät', Icon: IconMonitor },
};

// Die Dichte heißt nach der Hand, die bedient, wie im neuen Rahmen (LLH-2688).
const DICHTE_INDEX: Record<Dichte, Darstellungsstufe<Dichte>> = {
  kompakt: { wert: 'kompakt', titel: 'Maus', Icon: IconPfeileEinwaerts },
  komfortabel: { wert: 'komfortabel', titel: 'Finger', Icon: IconPfeileAuswaerts },
  handschuh: { wert: 'handschuh', titel: 'Handschuh', Icon: IconHandStopp },
};

export const DARSTELLUNG_OPTIONEN: Darstellungsstufe<ThemeModus>[] =
  Object.values(DARSTELLUNG_INDEX);

export const DICHTE_OPTIONEN: Darstellungsstufe<Dichte>[] = Object.values(DICHTE_INDEX);

/**
 * Die Helligkeitsstufen (LFH-397), nach derselben Regel: der Index ist die Quelle, die
 * Liste seine Ableitung. Die Einfügereihenfolge der Zahlenschlüssel ist hier NICHT die
 * hingeschriebene — Ganzzahl-Schlüssel ordnet JavaScript aufsteigend —, deshalb wird die
 * Liste absteigend sortiert: hell oben, dunkel unten, wie im Menü gelesen.
 */
const HELLIGKEIT_INDEX: Record<Helligkeit, Darstellungsstufe<Helligkeit>> = {
  100: { wert: 100, titel: '100 %', Icon: IconSonne },
  80: { wert: 80, titel: '80 %', Icon: IconSonne },
  60: { wert: 60, titel: '60 %', Icon: IconSonne },
  40: { wert: 40, titel: '40 %', Icon: IconSonne },
  20: { wert: 20, titel: '20 %', Icon: IconSonne },
};

export const HELLIGKEIT_OPTIONEN: Darstellungsstufe<Helligkeit>[] = Object.values(
  HELLIGKEIT_INDEX,
).sort((a, b) => b.wert - a.wert);
