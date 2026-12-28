import { QueryClientContext } from '@tanstack/react-query';
import { useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { einsatzKeys } from '../api/queryKeys';
import { replaceDaten } from '../api/replaceDaten';
import type { BenachrichtigungVerlauf, OpenAlarms } from '../api/types';
import { useArbeitsplatz } from '../arbeitsplatz/ArbeitsplatzProvider';
import { einsatzIdAusPfad, type ArbeitsplatzNachricht } from '../arbeitsplatz/kanal';
import { istTonFrei, setzeTonTor, type TonTor } from './alarmTon';
import { quittiert, vergissAusgeblendet } from './benachrichtigungGedaechtnis';
import { markAlarmeGesehen } from './offeneAlarme';
import type { AlarmToasts } from './useAlarmToasts';
import { markVerlaufGelesen, markVerlaufQuittiert } from './useBenachrichtigungVerlauf';
import type { Eingangshinweis } from './useEingangshinweis';

/**
 * Alarm einmal je Arbeitsplatz (LLH-2728, Epic LLH-2726 „Mehrere Bildschirme“). Jedes Fenster
 * bekommt jeden Alarm über seine eigene Live-Verbindung; hier stimmen sich die Fenster ab, ohne
 * Weg über den Server (`arbeitsplatz/AGENTS.md`):
 *
 * - **Ton:** je Anlass eine Web-Lock-Sperre. Wer sie bekommt, spielt und hält sie
 *   {@link TON_HALTEN_MS}; die anderen fragen nur ohne Warten (`ifAvailable`) und bleiben still.
 *   Das zuletzt bediente Fenster im selben Einsatz fragt sofort, die anderen erst nach
 *   {@link TON_VORTRITT_MS}, ein
 *   Fenster mit gesperrtem Ton noch später: So klingt es dort, wo zuletzt jemand saß und der
 *   Browser den Ton zulässt. Zeigt das vorderste Fenster den Alarm nicht (anderer Einsatz, eigene
 *   Seite), spielt das nächste. Geht ein Fenster zu, gibt es keine Sperre mehr frei, die ein
 *   anderes bräuchte: Der nächste Anlass hat eine neue.
 * - **Gesehen, Gelesen, Quittung:** das Fenster, das quittiert, meldet die Kennungen über den
 *   Kanal; die anderen nehmen Zone, Eingangsband und ihre Abfragen sofort mit, ohne erneut zu
 *   quittieren. Was der Server danach meldet, gleicht wie bisher ab.
 */

/** So lange hält das spielende Fenster die Sperre eines Anlasses. */
export const TON_HALTEN_MS = 10_000;
/** So lange wartet ein Fenster, das nicht zuletzt bedient wurde, bevor es nach der Sperre fragt. */
export const TON_VORTRITT_MS = 150;

type Sperren = Pick<LockManager, 'request'>;

function sperrenDesBrowsers(): Sperren | null {
  return typeof navigator !== 'undefined' && navigator.locks ? navigator.locks : null;
}

/**
 * Das Tor für {@link setzeTonTor}: Ohne Web Locks spielt jedes Fenster selbst, wie vor LLH-2728.
 * `istVorn` und `istFrei` werden je Anlass gefragt.
 */
export function erstelleTonTor(opts: {
  kanalName: string;
  istVorn: () => boolean;
  istFrei?: () => boolean;
  sperren?: Sperren | null;
}): TonTor {
  const { kanalName, istVorn, istFrei = istTonFrei } = opts;
  return (schluessel, spiele) => {
    const sperren = opts.sperren === undefined ? sperrenDesBrowsers() : opts.sperren;
    if (!sperren) {
      spiele();
      return;
    }
    const warte = istVorn() ? 0 : istFrei() ? TON_VORTRITT_MS : 2 * TON_VORTRITT_MS;
    const frage = () =>
      void sperren
        .request(`${kanalName}:ton:${schluessel}`, { ifAvailable: true }, async (sperre) => {
          if (!sperre) return;
          spiele();
          await new Promise((fertig) => setTimeout(fertig, TON_HALTEN_MS));
        })
        .catch(() => {});
    if (warte === 0) frage();
    else setTimeout(frage, warte);
  };
}

/**
 * Setzt das Tor dieses Fensters, solange es einen Arbeitsplatz-Kanal hat. Genau einmal je Fenster,
 * unter dem `ArbeitsplatzProvider` (`App.tsx`, `SitzungsLayout`), in beiden Rahmen.
 */
export function useTonImArbeitsplatz(): void {
  const arbeitsplatz = useArbeitsplatz();
  const kanalName = arbeitsplatz?.kanalName ?? null;
  const istVorn = arbeitsplatz?.istVorn;
  useEffect(() => {
    if (!kanalName || !istVorn) return;
    // Vortritt unter den Fenstern im eigenen Einsatz: Nur dort kommt derselbe Alarm an.
    const vorn = () => istVorn(einsatzIdAusPfad(window.location.pathname));
    return setzeTonTor(erstelleTonTor({ kanalName, istVorn: vorn }));
  }, [kanalName, istVorn]);
}

export interface ArbeitsplatzMeldung {
  /** Diese Benachrichtigungen sind hier gesehen oder quittiert. */
  gesehen: (einsatzId: number | null, ids: readonly number[]) => void;
  /** Die Eingänge des Einsatzes sind hier bis `bis` gelesen. */
  gelesen: (einsatzId: number, bis: number) => void;
}

/** Meldet den anderen Fenstern, was hier gesehen oder gelesen ist; ohne Arbeitsplatz still. */
export function useMeldeImArbeitsplatz(): ArbeitsplatzMeldung {
  const sende = useArbeitsplatz()?.sende;
  return useMemo(
    () => ({
      gesehen: (einsatzId, ids) => {
        if (ids.length > 0) sende?.({ art: 'gesehen', einsatzId, ids: [...ids] });
      },
      gelesen: (einsatzId, bis) => sende?.({ art: 'gelesen', einsatzId, bis }),
    }),
    [sende],
  );
}

/**
 * Nimmt Gesehenes und Gelesenes anderer Fenster in diese Zentrale: Die Benachrichtigung gilt hier
 * als quittiert (erscheint nicht wieder, ohne erneut zum Server zu gehen), Zone und Eingangsband
 * lassen sie los, offene Alarme und Verlauf zeigen sie gesehen bzw. gelesen.
 */
export function useQuittungenImArbeitsplatz(
  einsatzId: number | null,
  toasts: Pick<AlarmToasts, 'entferneBenachrichtigung'>,
  eingang?: Pick<Eingangshinweis, 'entferneBenachrichtigung' | 'entferneBis'>,
): void {
  const abonniere = useArbeitsplatz()?.abonniere;
  const qc = useContext(QueryClientContext);
  const zielRef = useRef({ einsatzId, toasts, eingang });
  useEffect(() => {
    zielRef.current = { einsatzId, toasts, eingang };
  });

  const nimm = useCallback(
    (n: ArbeitsplatzNachricht) => {
      const ziel = zielRef.current;
      if (n.art === 'gesehen') {
        for (const id of n.ids) {
          quittiert.add(id);
          vergissAusgeblendet(id);
          ziel.toasts.entferneBenachrichtigung(id);
          ziel.eingang?.entferneBenachrichtigung(id);
        }
        if (!qc || n.einsatzId === null) return;
        const ids = new Set(n.ids);
        replaceDaten<OpenAlarms>(qc, einsatzKeys.alarme(n.einsatzId), (alt) =>
          markAlarmeGesehen(alt, ids),
        );
        replaceDaten<BenachrichtigungVerlauf>(
          qc,
          einsatzKeys.benachrichtigungVerlauf(n.einsatzId),
          (alt) => markVerlaufQuittiert(alt, ids),
        );
        return;
      }
      if (n.art === 'gelesen') {
        if (n.einsatzId === ziel.einsatzId) ziel.eingang?.entferneBis(n.bis);
        if (!qc) return;
        replaceDaten<BenachrichtigungVerlauf>(
          qc,
          einsatzKeys.benachrichtigungVerlauf(n.einsatzId),
          (alt) => markVerlaufGelesen(alt, n.bis),
        );
      }
    },
    [qc],
  );

  useEffect(() => abonniere?.(nimm), [abonniere, nimm]);
}
