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
 *   {@link TON_VORTRITT_MS}; ein Fenster mit gesperrtem Ton fragt erst nach allen freien, auch
 *   wenn es zuletzt bedient wurde: So klingt es dort, wo zuletzt jemand saß und der Browser den
 *   Ton zulässt. Zeigt das vorderste Fenster den Alarm nicht (anderer Einsatz, eigene Seite,
 *   eingefroren), spielt das nächste. Geht ein Fenster zu, gibt es keine Sperre mehr frei, die ein
 *   anderes bräuchte: Der nächste Anlass hat eine neue.
 * - **Lieber doppelt als stumm (LLH-2678):** Das Fenster, das spielt, meldet es über den Kanal.
 *   Bleibt der Ton dort gesperrt, meldet es nichts und gibt die Sperre sofort frei. Wer die Sperre
 *   nicht bekam und binnen {@link TON_BESTAETIGUNG_MS} keine Meldung hört, fragt in einer neuen
 *   Runde (eigene Sperre) und spielt in der letzten selbst: Ein eingefrorenes Fenster bekommt die
 *   Sperre, spielt aber erst nach dem Auftauen, und dann nur, wenn noch keins gemeldet hat.
 * - **Gesehen, Gelesen, Quittung:** das Fenster, das quittiert, meldet die Kennungen über den
 *   Kanal; die anderen nehmen Zone, Eingangsband und ihre Abfragen sofort mit, ohne erneut zu
 *   quittieren. Was der Server danach meldet, gleicht wie bisher ab.
 */

/** So lange hält das spielende Fenster die Sperre eines Anlasses. */
export const TON_HALTEN_MS = 10_000;
/** So lange wartet ein Fenster, das nicht zuletzt bedient wurde, bevor es nach der Sperre fragt. */
export const TON_VORTRITT_MS = 150;
/**
 * So lange wartet ein Fenster ohne Sperre auf die Meldung, dass ein anderes spielt (LLH-2678). Das
 * spielende meldet sofort; bleibt die Meldung aus, ist es eingefroren oder sein Ton gesperrt.
 */
export const TON_BESTAETIGUNG_MS = 1_000;
/** Höchstens so viele Runden je Anlass; in der letzten spielt ein Fenster ohne Meldung selbst. */
export const TON_RUNDEN = 3;

type Sperren = Pick<LockManager, 'request'>;

function sperrenDesBrowsers(): Sperren | null {
  return typeof navigator !== 'undefined' && navigator.locks ? navigator.locks : null;
}

/**
 * Das Tor für {@link setzeTonTor}: Ohne Web Locks spielt jedes Fenster selbst, wie vor LLH-2728.
 * `istVorn` und `istFrei` werden je Anlass gefragt, `istFrei` nach dem Spielen noch einmal.
 *
 * Wer gespielt hat, meldet es (`meldeGespielt`); wer die Sperre nicht bekam, wartet
 * {@link TON_BESTAETIGUNG_MS} auf diese Meldung (`istGespielt`) und fragt sonst in einer neuen
 * Runde selbst (LLH-2678): Ein eingefrorenes Fenster kann die Sperre bekommen, ohne je zu spielen.
 */
export function erstelleTonTor(opts: {
  kanalName: string;
  istVorn: () => boolean;
  istFrei?: () => boolean;
  sperren?: Sperren | null;
  meldeGespielt?: (schluessel: string) => void;
  istGespielt?: (schluessel: string) => boolean;
}): TonTor {
  const {
    kanalName,
    istVorn,
    istFrei = istTonFrei,
    meldeGespielt = () => {},
    istGespielt = () => false,
  } = opts;
  return (schluessel, spiele) => {
    const sperren = opts.sperren === undefined ? sperrenDesBrowsers() : opts.sperren;
    if (!sperren) {
      spiele();
      return;
    }
    const rufe = (runde: number) => {
      // Freie vor gesperrten, darin das zuletzt bediente zuerst: 0, 1, 2 oder 3 × Vortritt.
      const warte = (istFrei() ? 0 : 2 * TON_VORTRITT_MS) + (istVorn() ? 0 : TON_VORTRITT_MS);
      const name = `${kanalName}:ton:${schluessel}${runde > 0 ? `:${runde}` : ''}`;
      const frage = () =>
        void sperren
          .request(name, { ifAvailable: true }, async (sperre) => {
            if (!sperre) {
              // Ein anderes hat sie. Meldet es nicht, dass es spielt, ruft dieses selbst.
              setTimeout(() => {
                if (istGespielt(schluessel)) return;
                if (runde < TON_RUNDEN - 1) rufe(runde + 1);
                else spiele();
              }, TON_BESTAETIGUNG_MS);
              return;
            }
            // Erst nach dem Auftauen bekommen: ein anderes hat inzwischen gerufen.
            if (istGespielt(schluessel)) return;
            spiele();
            // Hier gesperrt: gleich wieder frei, damit ein später fragendes Fenster noch ruft.
            if (!istFrei()) return;
            meldeGespielt(schluessel);
            await new Promise((fertig) => setTimeout(fertig, TON_HALTEN_MS));
          })
          .catch(() => {});
      if (warte === 0) frage();
      else setTimeout(frage, warte);
    };
    rufe(0);
  };
}

/**
 * Setzt das Tor dieses Fensters, solange es einen Arbeitsplatz-Kanal hat. Genau einmal je Fenster,
 * unter dem `ArbeitsplatzProvider` (`App.tsx`, `SitzungsLayout`), in beiden Rahmen. Merkt sich,
 * welche Anlässe ein anderes Fenster gespielt hat, für {@link TON_HALTEN_MS}.
 */
export function useTonImArbeitsplatz(): void {
  const arbeitsplatz = useArbeitsplatz();
  const kanalName = arbeitsplatz?.kanalName ?? null;
  const istVorn = arbeitsplatz?.istVorn;
  const sende = arbeitsplatz?.sende;
  const abonniere = arbeitsplatz?.abonniere;
  useEffect(() => {
    if (!kanalName || !istVorn || !sende || !abonniere) return;
    const gespielt = new Map<string, number>();
    const merke = (schluessel: string) => {
      const jetzt = Date.now();
      for (const [s, am] of gespielt) if (jetzt - am > TON_HALTEN_MS) gespielt.delete(s);
      gespielt.set(schluessel, jetzt);
    };
    const abbestellen = abonniere((n) => {
      if (n.art === 'ton') merke(n.schluessel);
    });
    // Vortritt unter den Fenstern im eigenen Einsatz: Nur dort kommt derselbe Alarm an.
    const vorn = () => istVorn(einsatzIdAusPfad(window.location.pathname));
    const wegnehmen = setzeTonTor(
      erstelleTonTor({
        kanalName,
        istVorn: vorn,
        meldeGespielt: (schluessel) => {
          merke(schluessel);
          sende({ art: 'ton', schluessel });
        },
        istGespielt: (schluessel) => {
          const am = gespielt.get(schluessel);
          return am !== undefined && Date.now() - am <= TON_HALTEN_MS;
        },
      }),
    );
    return () => {
      wegnehmen();
      abbestellen();
    };
  }, [kanalName, istVorn, sende, abonniere]);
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
