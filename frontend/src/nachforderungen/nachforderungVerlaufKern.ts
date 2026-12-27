import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { Nachforderung } from '../api/types';
import {
  phasenNachStand,
  zeilenStand,
  type Vorgangszeile,
} from '../components/instrument/diagramm';
import type { VorgangsPhaseStufe } from '../theme/tokens';
import { EINGETROFFEN_STUNDEN, istOffen } from './nachforderungStufen';

dayjs.extend(utc);

/**
 * Nachforderungen im Vorgangs-Wasserfall (LLH-2360, Design
 * `docs/superpowers/specs/2026-12-08-omo56nzy-vorgangs-wasserfall-design.md`) — rein.
 *
 * - **Drei Phasen** aus den Zeitstempeln: bis Zusage (angefordert → zugesagt), bis Abmarsch
 *   (→ unterwegs), unterwegs (→ eingetroffen). Eine Rücknahme leert den Zeitstempel der
 *   verlassenen Stufe am Server (`crates/lifeline-fachmodule/src/nachforderung/repo.rs`, LLH-1247), also ist die Phase nach
 *   zurückgenommenem „Eingetroffen“ (LLH-1539) von selbst wieder offen.
 * - Es zählt der Status: ein Zeitstempel über ihm gilt nicht, eine erreichte Stufe ohne
 *   Zeitstempel (Altbestand) geht in der nächsten Phase auf, statt offen zu erscheinen.
 * - **Abgelehnt, zurückgezogen:** die Zeile endet mit dem Wort, keine Phase ist offen.
 * - **Auswahl** ({@link verlaufNachforderungen}): die offenen und die in den letzten
 *   {@link EINGETROFFEN_STUNDEN} h abgeschlossenen (Regel des Boards), in der Folge der Anforderung.
 */

export const NACHFORDERUNG_PHASEN = ['zusage', 'abmarsch', 'unterwegs'] as const;
export type NachforderungPhase = (typeof NACHFORDERUNG_PHASEN)[number];

export const NACHFORDERUNG_PHASE_WORT: Record<NachforderungPhase, string> = {
  zusage: 'bis Zusage',
  abmarsch: 'bis Abmarsch',
  unterwegs: 'unterwegs',
};

export const NACHFORDERUNG_PHASE_STUFE: Record<NachforderungPhase, VorgangsPhaseStufe> = {
  zusage: 1,
  abmarsch: 2,
  unterwegs: 3,
};

/** Wie weit der Status reicht: Zahl der erreichten Phasen. */
const ERREICHT: Partial<Record<Nachforderung['status'], number>> = {
  angefordert: 0,
  zugesagt: 1,
  unterwegs: 2,
  eingetroffen: 3,
};

const ms = (zeit: string) => dayjs.utc(zeit).valueOf();
const msOder = (zeit: string | null | undefined) => (zeit ? ms(zeit) : null);

type Felder = Pick<
  Nachforderung,
  | 'status'
  | 'angefordert_at'
  | 'zugesagt_at'
  | 'unterwegs_at'
  | 'eingetroffen_at'
  | 'abgelehnt_at'
  | 'zurueckgezogen_at'
>;

export function nachforderungZeile(n: Felder): Vorgangszeile<NachforderungPhase> {
  const beginn = ms(n.angefordert_at);
  const abbruch =
    n.status === 'abgelehnt'
      ? { zeit: msOder(n.abgelehnt_at) ?? beginn, wort: 'abgelehnt' }
      : n.status === 'zurueckgezogen'
        ? { zeit: msOder(n.zurueckgezogen_at) ?? beginn, wort: 'zurückgezogen' }
        : null;
  const stempel = [n.zugesagt_at, n.unterwegs_at, n.eingetroffen_at];
  const phasen = phasenNachStand(
    beginn,
    NACHFORDERUNG_PHASEN.map((ton, i) => ({ ton, bis: msOder(stempel[i]) })),
    ERREICHT[n.status] ?? 0,
    !!abbruch,
  );
  return { beginn, phasen, abbruch };
}

const FENSTER_MS = EINGETROFFEN_STUNDEN * 60 * 60_000;

function abschluss(n: Felder): string | null | undefined {
  return n.eingetroffen_at ?? n.abgelehnt_at ?? n.zurueckgezogen_at;
}

/**
 * Was der Verlauf zeigt: offen, oder vor höchstens 12 h abgeschlossen; ohne Abschlusszeit
 * (Altbestand) bleibt sie wie im Board sichtbar. Folge: Anforderung, dann Kennung.
 */
export function verlaufNachforderungen<N extends Felder & Pick<Nachforderung, 'id'>>(
  liste: readonly N[],
  jetzt: number,
): N[] {
  return liste
    .filter((n) => {
      if (istOffen(n.status)) return true;
      const ende = abschluss(n);
      return !ende || jetzt - ms(ende) <= FENSTER_MS;
    })
    .sort((a, b) => {
      const zeit = a.angefordert_at.localeCompare(b.angefordert_at);
      return zeit !== 0 ? zeit : a.id - b.id;
    });
}

/** Aussage des Bilds: wie viele, wie viele davon offen. */
export function nachforderungVerlaufAussage(
  zeilen: readonly Vorgangszeile<NachforderungPhase>[],
): string {
  const offen = zeilen.filter((z) => zeilenStand(z) === 'offen').length;
  const zahl = zeilen.length === 1 ? '1 Nachforderung' : `${zeilen.length} Nachforderungen`;
  return `Verlauf: ${zahl}, davon ${offen} offen`;
}
