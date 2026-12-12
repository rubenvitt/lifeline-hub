import { renderSvg } from '@einsatzzeichen/core';
import { freiesZeichen } from '../../zeichen/freiesZeichen';
import { zeichenTheme } from '../../zeichen/zeichenTheme';
import type { KartenTheme } from './basemapStil';

/** Kantenlänge des Zeichens am Zeiger; Browser nehmen Zeigerbilder bis 128 px. */
export const STEMPEL_ZEIGER_GROESSE = 40;

const ZEIGER_CACHE_MAX = 32;
const zeigerCache = new Map<string, string>();

/**
 * Der Zeiger des Stempels (LLH-2575): das gewählte Zeichen halbdurchsichtig, der Hotspot in seiner
 * Mitte, dahinter das Fadenkreuz als Rückfall. Ein CSS-Wert für `cursor`; auf dunkler Grundlage mit
 * dem Render-Theme der Karte (LLH-1141). Am Touchschirm gibt es keinen Zeiger, dort trägt das
 * Modus-Band den Namen.
 */
export function stempelZeiger(zeichenSpec: string, kartenTheme: KartenTheme): string {
  // Die Seite rendert oft (jede Eigenposition); gezeichnet wird je Zeichen und Theme einmal.
  const schluessel = `${kartenTheme}|${zeichenSpec}`;
  const gemerkt = zeigerCache.get(schluessel);
  if (gemerkt) return gemerkt;
  if (zeigerCache.size >= ZEIGER_CACHE_MAX) zeigerCache.clear();
  const theme = zeichenTheme(kartenTheme === 'dark');
  const svg = renderSvg(freiesZeichen({ zeichen_spec: zeichenSpec }).drawing, {
    size: STEMPEL_ZEIGER_GROESSE,
    idPrefix: 'stempel-zeiger',
    ...(theme ? { theme } : {}),
  }).replace('<svg ', '<svg opacity="0.6" ');
  const mitte = STEMPEL_ZEIGER_GROESSE / 2;
  const wert = `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}") ${mitte} ${mitte}, crosshair`;
  zeigerCache.set(schluessel, wert);
  return wert;
}
