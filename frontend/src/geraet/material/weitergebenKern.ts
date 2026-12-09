import type { BrDetail, EinsatzMaterial } from '../../api/types';

/**
 * Kern der Seite „Weitergeben“ am BR-Tablet (LLH-2537, Entwurf LLH-2298, Board „BR-Tablet: an
 * Einheit weitergeben“): Rest, Schnellwerte, Vorschau „Danach“ und die Ziele im Raum. Die Schranke
 * steht beim Server (`…/material/{id}/handover`); hier geht es nur darum, nichts anzubieten, was er
 * ablehnt.
 */

/** Was im Raum noch liegt und weitergegeben werden kann. Ein Gerät ist ein Stück. */
export function weitergebbar(posten: Pick<EinsatzMaterial, 'menge' | 'ausgegeben'>): number {
  return Math.max(0, posten.menge - posten.ausgegeben);
}

/** Stufen der Schnellwerte; gezeigt werden die drei größten unter dem Rest, dazu „alle“. */
const STUFEN = [1, 5, 10, 25, 50, 100, 250, 500, 1000];

/** Schnellwerte unter dem Rest (höchstens drei), der Rest selbst kommt als „alle“ dazu. */
export function schnellwerte(rest: number): number[] {
  return STUFEN.filter((s) => s < rest).slice(-3);
}

/** Eine Menge geht, wenn sie ganz ist und zwischen 1 und dem Rest liegt. */
export function mengeGeht(menge: number | null, rest: number): menge is number {
  return menge != null && Number.isInteger(menge) && menge >= 1 && menge <= rest;
}

/** Eine Einheit im Raum als Ziel, mit dem Zustand, den die Zeile nennt. */
export interface WeitergabeZiel {
  id: number;
  name: string;
  /** `abgerufen`: rückt bald aus, steht deshalb hinten. */
  zustand: 'eingetroffen' | 'abgerufen';
  /** Seit wann (UTC ohne Zone), wie am Raum; fehlt ohne passendes Ereignis. */
  seit: string | null;
}

/**
 * Die Einheiten des Raums als Ziele: eingetroffene vor abgerufenen, je in der Reihenfolge ihrer
 * Zeit (älteste zuerst, ohne Zeit zuletzt, dann nach Namen). Fest, damit nichts unter dem Finger
 * springt.
 */
export function weitergabeZiele(br: Pick<BrDetail, 'einheiten'>): WeitergabeZiel[] {
  return br.einheiten
    .map(
      (e): WeitergabeZiel =>
        e.abruf
          ? { id: e.id, name: e.name, zustand: 'abgerufen', seit: e.abruf.seit_at }
          : { id: e.id, name: e.name, zustand: 'eingetroffen', seit: e.seit_at ?? null },
    )
    .sort((a, b) => {
      if (a.zustand !== b.zustand) return a.zustand === 'eingetroffen' ? -1 : 1;
      if (a.seit !== b.seit) {
        if (a.seit == null) return 1;
        if (b.seit == null) return -1;
        return a.seit < b.seit ? -1 : 1;
      }
      return a.name.localeCompare(b.name, 'de') || a.id - b.id;
    });
}
