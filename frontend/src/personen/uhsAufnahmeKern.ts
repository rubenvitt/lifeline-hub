import type { Uhs, UhsPlatz } from '../api/types';
import { verfuegbarkeit } from '../theme/statusFarben';

/**
 * Kern des Dialogs „In UHS aufnehmen“/„Verlegen“ (LLH-2414, Paket G aus LLH-2275, `frontend/AGENTS.md`,
 * „Eine Verknüpfung steht an beiden Enden“): welche UHS und welche Plätze die Auswahl anbietet. Rein
 * und ohne React, damit die Regeln einzeln getestet sind (`uhsAufnahmeKern.test.ts`).
 */

/** Wert der Platzwahl für „ohne Platz“: der Wartebereich einer UHS (`platz_id = NULL`). */
export const OHNE_PLATZ = 0;

/** Wo die Person gerade liegt: UHS und Platz, `platzId` `null` im Wartebereich. */
export interface AktuellerAufenthalt {
  uhsId: number;
  platzId: number | null;
}

export interface UhsWahlOption {
  value: number;
  label: string;
  /**
   * Eine geplante UHS ist wählbar, Aufnehmen aktiviert sie zuerst (Entscheidung 05.12.2026): eine
   * frisch angelegte UHS steht auf „geplant“, belegt werden kann nur eine aktive.
   */
  geplant: boolean;
}

const NATUERLICH = (a: string, b: string) => a.localeCompare(b, 'de', { numeric: true });

/**
 * Die UHS der Auswahl: aktive zuerst, dann geplante mit Marke, je nach Namen. Aufgelöste und
 * stornierte UHS nehmen niemanden mehr auf und stehen nicht darin.
 */
export function uhsWahlOptionen(liste: readonly Uhs[]): UhsWahlOption[] {
  const nachName = (status: Uhs['status']) =>
    liste
      .filter((u) => u.status === status && !u.storniert_at)
      .sort((a, b) => NATUERLICH(a.bezeichnung, b.bezeichnung));
  return [
    ...nachName('aktiv').map((u) => ({ value: u.id, label: u.bezeichnung, geplant: false })),
    ...nachName('geplant').map((u) => ({
      value: u.id,
      label: `${u.bezeichnung} · geplant`,
      geplant: true,
    })),
  ];
}

/** Eine aufgelöste UHS in der Auswahl: nie wählbar, der Name trägt den Grund. */
export interface AufgeloesteUhsOption {
  value: number;
  label: string;
  disabled: true;
}

/**
 * Aufgelöste UHS, sobald gesucht wird (LLH-2506, Entscheidung 17.12.2026): gesperrt mit Grund
 * „‹Name› · aufgelöst“ statt still weg. Ihr Name bleibt im Einsatz vergeben (UNIQUE je Einsatz,
 * aufgelöst ist endgültig), „anlegen“ gibt es für ihn darum nicht; ohne diese Einträge bekäme, wer
 * ihn tippt, weder eine Option noch einen Grund. Ohne Suche fehlen sie: die Liste bleibt die der
 * aufnehmenden UHS. Werte unter −1, die keine UHS und nicht „anlegen“ (−1) tragen.
 */
export function aufgeloesteUhsOptionen(
  liste: readonly Uhs[],
  suche: string,
): AufgeloesteUhsOption[] {
  if (!suche.trim()) return [];
  return liste
    .filter((u) => u.status === 'aufgeloest' && !u.storniert_at)
    .sort((a, b) => NATUERLICH(a.bezeichnung, b.bezeichnung))
    .map((u) => ({ value: -2 - u.id, label: `${u.bezeichnung} · aufgelöst`, disabled: true }));
}

export interface PlatzWahlOption {
  value: number;
  label: string;
  disabled: boolean;
}

/**
 * Warum ein Platz nicht wählbar ist, oder `null`. Gesperrt mit Grund statt ausgeblendet
 * (Entscheidung 05.12.2026): wer sieht, dass alle Betten belegt sind, weiß, warum die UHS voll ist.
 * Der Server prüft dasselbe (`pruefe_platz_belegbar`, belegt 409); hier steht der Grund vorher.
 */
function sperrgrund(
  p: UhsPlatz,
  belegt: ReadonlySet<number>,
  personId: number,
  aktuell: AktuellerAufenthalt | null,
): string | null {
  if (aktuell?.uhsId === p.uhs_id && aktuell.platzId === p.id) return 'derzeit hier';
  if (belegt.has(p.id)) return 'belegt';
  if (p.verfuegbarkeit === 'frei') return null;
  if (p.verfuegbarkeit === 'reserviert' && p.reserviert_fuer_person_id === personId) return null;
  return verfuegbarkeit[p.verfuegbarkeit].label;
}

/**
 * Die Plätze einer UHS für die Wahl: zuerst der Wartebereich, dann die Plätze nach Namen. Ein für
 * diese Person reservierter Platz ist wählbar und sagt es.
 */
export function platzWahlOptionen({
  plaetze,
  belegt,
  personId,
  uhsId,
  aktuell,
}: {
  plaetze: readonly UhsPlatz[];
  /** Belegte Plätze wie im Grundriss (`belegtePlaetze` in `pages/uhs/uhsLage.ts`). */
  belegt: ReadonlySet<number>;
  personId: number;
  /** Die gewählte UHS: liegt die Person dort im Wartebereich, sagt es der Wartebereich. */
  uhsId: number | null;
  aktuell: AktuellerAufenthalt | null;
}): PlatzWahlOption[] {
  const sortiert = plaetze
    .filter((p) => !p.storniert_at)
    .sort((a, b) => NATUERLICH(a.bezeichnung, b.bezeichnung));
  return [
    {
      value: OHNE_PLATZ,
      // Nicht gesperrt: der Wartebereich ist Vorwahl; die Prüfung am Feld nennt den Grund.
      label:
        aktuell && aktuell.uhsId === uhsId && aktuell.platzId == null
          ? 'Wartebereich (ohne Platz) · derzeit hier'
          : 'Wartebereich (ohne Platz)',
      disabled: false,
    },
    ...sortiert.map((p) => {
      const grund = sperrgrund(p, belegt, personId, aktuell);
      const fuerSie = p.verfuegbarkeit === 'reserviert' && p.reserviert_fuer_person_id === personId;
      const zusatz = grund ?? (fuerSie ? 'für diese Person reserviert' : null);
      return {
        value: p.id,
        label: zusatz ? `${p.bezeichnung} · ${zusatz}` : p.bezeichnung,
        disabled: grund != null,
      };
    }),
  ];
}

/** Vorwahl nach dem Laden der Plätze: ein für die Person reservierter Platz, sonst der Wartebereich. */
export function vorgewaehlterPlatz(plaetze: readonly UhsPlatz[], personId: number): number {
  const reserviert = plaetze.find(
    (p) =>
      !p.storniert_at &&
      p.verfuegbarkeit === 'reserviert' &&
      p.reserviert_fuer_person_id === personId,
  );
  return reserviert?.id ?? OHNE_PLATZ;
}

/** Wäre die Wahl gar keine Bewegung (dieselbe UHS, derselbe Platz oder Wartebereich)? */
export function istUnveraendert(
  aktuell: AktuellerAufenthalt | null,
  uhsId: number,
  platz: number,
): boolean {
  if (!aktuell || aktuell.uhsId !== uhsId) return false;
  return (aktuell.platzId ?? OHNE_PLATZ) === platz;
}
