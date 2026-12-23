import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { Einheit, Nachforderung } from '../api/types';
import { einheitenVorbelegung, restAnzahl } from '../nachforderungen/einheitUebernahme';
import { istUeberfaellig } from '../nachforderungen/nachforderungStufen';
import { normalizeFunkrufname } from '../pages/bereitstellungsraum/eintreffenKern';
import { restMenge } from './zulauf';

dayjs.extend(utc);

/**
 * Erwartete Kräfte aus Nachforderungen (LLH-2295, Design
 * `docs/superpowers/specs/2026-12-08-ampbungd-erwartete-kraefte-design.md`) — rein.
 *
 * - **Erwartet** ist eine Nachforderung im Status `zugesagt` oder `unterwegs`, von der noch etwas
 *   kommt ({@link restMenge}, dieselbe Regel wie die Kachel „Zulauf“). Angefordert ist ein Bedarf,
 *   kein Zulauf (D2).
 * - Zwei Lesarten (D3): je Nachforderung (Kräfteübersicht) und je offenem Rufnamen der Zusage
 *   (Fahrzeuge, Einheiten). Ohne Rufnamen weiß die App vor dem Eintreffen nicht, ob Material oder
 *   eine Kraft kommt; solche Nachforderungen stehen nur in der Kräfteübersicht.
 * - Diese Datei liest keine Stärke- oder Zählrechnung (D7): Erwartetes geht in keine Zahl der
 *   Seiten ein.
 *
 * Ein eigener Baustein, nicht an einer Listenzeile: der Neuentwurf der Kräfteseiten (LLH-2294)
 * soll ihn übernehmen können.
 */

export type ErwartetQuelle = Pick<
  Nachforderung,
  | 'id'
  | 'art'
  | 'anzahl'
  | 'status'
  | 'eintreffen_erwartet_at'
  | 'einheit_ids'
  | 'material_ids'
  | 'zusage_rufnamen'
  | 'ziel_br_id'
  | 'ziel_abschnitt_id'
  | 'ziel_text'
>;

export type ErwartetEinheit = Pick<
  Einheit,
  'id' | 'name' | 'funkrufname' | 'nachforderung_id' | 'aufgeloest_at'
>;

export type ErwartetStufe = 'zugesagt' | 'unterwegs';

export interface ErwarteteZeile<Q extends ErwartetQuelle = ErwartetQuelle> {
  /** React-Schlüssel, eindeutig über alle Zeilen einer Lesart. */
  schluessel: string;
  nachforderung: Q;
  /** „2× RTW“ je Nachforderung, der Rufname je Rufnamen. */
  titel: string;
  /** Die Art der Nachforderung, getrimmt. */
  art: string;
  /** Offene Rufnamen der Zusage (je Nachforderung); je Rufnamen leer. */
  wer: string[];
  stufe: ErwartetStufe;
  /** Erwartetes Eintreffen (UTC) laut Zusage; `null` ohne Angabe. */
  eintreffen: string | null;
  ueberfaellig: boolean;
}

export function istErwartet<Q extends ErwartetQuelle>(n: Q): n is Q & { status: ErwartetStufe } {
  return (n.status === 'zugesagt' || n.status === 'unterwegs') && restMenge(n) > 0;
}

/**
 * Die Rufnamen der Zusage, die noch keine verknüpfte Einheit tragen. Mit Einheitenliste genau die
 * Vorbelegung des Übernahme-Dialogs (`einheitenVorbelegung`); ohne die ersten Rufnamen bis zur
 * Restmenge, ohne Doppelte.
 */
function offeneRufnamen(n: ErwartetQuelle, einheiten: readonly ErwartetEinheit[] | null): string[] {
  if (einheiten) return einheitenVorbelegung(n, einheiten);
  const gesehen = new Set<string>();
  const offen: string[] = [];
  for (const roh of n.zusage_rufnamen) {
    const name = roh.trim();
    const s = normalizeFunkrufname(name);
    if (!name || gesehen.has(s)) continue;
    gesehen.add(s);
    offen.push(name);
  }
  return offen.slice(0, Math.min(restMenge(n), restAnzahl(n)));
}

function zeitwert(utcStr: string | null): number {
  return utcStr ? dayjs.utc(utcStr).startOf('minute').valueOf() : Number.POSITIVE_INFINITY;
}

/** Folge wie die Notiz der Kachel „Zulauf“: nach Eintreffen, ohne danach, unterwegs vor zugesagt. */
function vergleiche(a: ErwarteteZeile, b: ErwarteteZeile): number {
  const ta = zeitwert(a.eintreffen);
  const tb = zeitwert(b.eintreffen);
  if (ta !== tb) return ta < tb ? -1 : 1;
  if (a.stufe !== b.stufe) return a.stufe === 'unterwegs' ? -1 : 1;
  const art = a.art.localeCompare(b.art, 'de');
  if (art !== 0) return art;
  return a.nachforderung.id - b.nachforderung.id;
}

function basis<Q extends ErwartetQuelle>(
  n: Q & { status: ErwartetStufe },
  jetzt: number,
): Omit<ErwarteteZeile<Q>, 'schluessel' | 'titel' | 'wer'> {
  return {
    nachforderung: n,
    art: n.art.trim(),
    stufe: n.status,
    eintreffen: n.eintreffen_erwartet_at ?? null,
    ueberfaellig: istUeberfaellig(n, jetzt),
  };
}

/** Je erwarteter Nachforderung eine Zeile (Kräfteübersicht). */
export function erwarteteNachforderungen<Q extends ErwartetQuelle>(
  liste: readonly Q[],
  einheiten: readonly ErwartetEinheit[] | null,
  jetzt: number,
): ErwarteteZeile<Q>[] {
  return liste
    .filter((n) => istErwartet(n))
    .map((n) => ({
      ...basis(n, jetzt),
      schluessel: `nf-${n.id}`,
      titel: `${restMenge(n)}× ${n.art.trim()}`,
      wer: offeneRufnamen(n, einheiten),
    }))
    .sort(vergleiche);
}

/** Je offenem Rufnamen einer erwarteten Zusage eine Zeile (Fahrzeuge, Einheiten). */
export function erwarteteRufnamen<Q extends ErwartetQuelle>(
  liste: readonly Q[],
  einheiten: readonly ErwartetEinheit[] | null,
  jetzt: number,
): ErwarteteZeile<Q>[] {
  return liste
    .filter((n) => istErwartet(n))
    .flatMap((n) =>
      offeneRufnamen(n, einheiten).map((rufname, i) => ({
        ...basis(n, jetzt),
        schluessel: `nf-${n.id}-${i}`,
        titel: rufname,
        wer: [],
      })),
    )
    .sort(vergleiche);
}
