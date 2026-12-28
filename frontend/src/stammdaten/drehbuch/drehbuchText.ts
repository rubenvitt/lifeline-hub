import type { Einlageweg, Reaktion, Rollenart } from '../../api/types';

/**
 * Wörter des Drehbuchs (LLH-2716). Die Wire-Werte stehen in Dateien anderer Organisationen und
 * ändern sich nie; was die Oberfläche zeigt, steht nur hier.
 */
export const WEG: Record<Einlageweg, string> = {
  funk: 'Funk',
  telefon: 'Telefon',
  melder: 'Melder',
  fax: 'Fax',
  digital: 'Digital',
};

export const STELLENART: Record<Rollenart, string> = {
  uhs: 'UHS',
  einheit: 'Einheit',
  leitstelle: 'Leitstelle',
};

export const REAKTION: Record<Reaktion, string> = {
  etb: 'ETB',
  meldung: 'Meldung',
  auftrag: 'Auftrag',
  nachforderung: 'Nachforderung',
  lagekarte: 'Lagekarte',
};

/** Reihenfolge der Reaktionen wie im Server (`Reaktion` in `uebung::drehbuch::format`). */
export const REAKTIONEN = Object.keys(REAKTION) as Reaktion[];

export const WEGE: Einlageweg[] = ['funk', 'telefon', 'melder', 'fax', 'digital'];

export const STELLENARTEN: Rollenart[] = ['uhs', 'einheit', 'leitstelle'];

/** Grenzen wie im Server (`uebung::drehbuch::format`), damit das Formular sie vorher zeigt. */
export const DREHBUCH_GRENZEN = {
  titel: 120,
  beschreibung: 2000,
  rollen: 30,
  rolle: 40,
  einlagen: 500,
  wortlaut: 2000,
  empfaenger: 120,
  notiz: 1000,
  /** 30 Tage, die Grenze der Übungsuhr. */
  zeitMs: 30 * 24 * 3600 * 1000,
} as const;

/**
 * Liest eine Übungszeit „mm:ss“ oder „h:mm:ss“ (auch mit „T+“ davor) in Millisekunden; `null`,
 * wenn die Eingabe keine Zeit ist.
 */
export function leseUebungszeit(eingabe: string): number | null {
  const roh = eingabe.trim().replace(/^T\+/i, '');
  if (!/^\d+(:\d{1,2}){1,2}$/.test(roh)) return null;
  const teile = roh.split(':').map(Number);
  const [h, m, s] = teile.length === 3 ? teile : [0, ...teile];
  if (m > 59 || s > 59) return null;
  return ((h * 60 + m) * 60 + s) * 1000;
}

/** Übungszeit als „mm:ss“ bzw. „h:mm:ss“ für ein Eingabefeld (ohne „T+“). */
export function zeitFeld(ms: number): string {
  const ganz = Math.floor(ms / 1000);
  const h = Math.floor(ganz / 3600);
  const m = Math.floor((ganz % 3600) / 60);
  const s = ganz % 60;
  const zwei = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${zwei(m)}:${zwei(s)}` : `${zwei(m)}:${zwei(s)}`;
}
