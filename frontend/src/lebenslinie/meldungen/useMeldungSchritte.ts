import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { ApiError, fehlerText } from '../../api/client';
import { bestaetigeMeldung, setzeMeldungStatus, weiseBearbeiterZu } from '../../api/meldungen';
import { einsatzKeys } from '../../api/queryKeys';
import { replaceDaten } from '../../api/replaceDaten';
import type { Meldung } from '../../api/types';
import { returnUebernahme, startUebernahme } from '../../api/uebernahmen';
import { useAuth } from '../../auth/AuthContext';
import { useSchritte } from '../kraefte/SchritteContext';
import { meldungWeg } from '../kraefte/useRueckwege';
import { hasBearbeiter } from './gruppen';

/** Die Person hat die Meldung, aber ihr Status blieb. Sagt selbst alles, ohne Satz davor. */
export class NurUebernommen extends ApiError {
  constructor(grund: unknown) {
    super(
      grund instanceof ApiError ? grund.status : 0,
      `Übernommen, aber nicht als in Arbeit eingetragen: ${fehlerText(grund)}`,
    );
    this.name = 'NurUebernommen';
  }
}

/**
 * Die Schritte an einer Meldung. Jeder steht mit der Antwort sofort in der Liste, quittiert und hält,
 * wo es geht, seinen Rückweg; scheitert er, lehnt er mit dem Fehler ab. Geschrieben wird immer in
 * diesen Einsatz, auch wenn die Seite inzwischen einen anderen zeigt.
 */
export function useMeldungSchritte(einsatzId: number) {
  const queryClient = useQueryClient();
  const { wege } = useSchritte();
  const { add, end } = wege;
  const benutzerId = useAuth().benutzer?.id;

  const reload = useCallback(
    () =>
      Promise.all(
        [
          einsatzKeys.meldungen(einsatzId),
          einsatzKeys.uebernahmen(einsatzId),
          einsatzKeys.lagemeldungen(einsatzId),
          einsatzKeys.modulZaehler(einsatzId),
          einsatzKeys.alarme(einsatzId),
        ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
      ),
    [einsatzId, queryClient],
  );

  return useMemo(() => {
    const show = (neu: Meldung): Meldung => {
      const { id } = neu;
      replaceDaten<Meldung[]>(
        queryClient,
        einsatzKeys.meldungenPhase(einsatzId, 'offen', 'alle'),
        (alt) => {
          if (!neu.ist_offen) return alt.filter((m) => m.id !== id);
          return alt.some((m) => m.id === id)
            ? alt.map((m) => (m.id === id ? neu : m))
            : [...alt, neu];
        },
      );
      replaceDaten<Meldung>(queryClient, einsatzKeys.meldungEinzeln(einsatzId, id), () => neu);
      return neu;
    };
    const setStatus = async (m: Meldung, status: Meldung['status']) =>
      show(await setzeMeldungStatus(einsatzId, m.id, status));

    /** Auch nach einem Fehler: Dann hat sich meist etwas geändert, das hier noch nicht steht. */
    const thenReload =
      <A extends unknown[], T>(tu: (...args: A) => Promise<T>) =>
      async (...args: A): Promise<T> => {
        try {
          return await tu(...args);
        } finally {
          void reload();
        }
      };

    /** Hält den Rückweg, solange die Meldung so dasteht, wie der Schritt sie hinterließ. */
    const addWeg = (
      davor: Meldung,
      danach: Meldung,
      text: string,
      zuruecknehmen: Parameters<typeof add>[1]['zuruecknehmen'],
    ) => {
      const isWie =
        (stand: Meldung) =>
        (jetzt: Meldung | undefined): boolean =>
          stand.ist_offen
            ? jetzt?.status === stand.status &&
              (jetzt.bearbeiter_id ?? null) === (stand.bearbeiter_id ?? null)
            : jetzt === undefined;
      add(meldungWeg(davor.id), {
        bereich: 'meldungen',
        text: `Nr. ${davor.lfd_nr} ${text}`,
        gilt: ({ offene }) => isWie(danach)(offene(davor.id)),
        davor: ({ offene }) => isWie(davor)(offene(davor.id)),
        zuruecknehmen: thenReload(zuruecknehmen),
        betrifft: [meldungWeg(davor.id)],
      });
    };
    const changeStatus = async (m: Meldung, status: Meldung['status'], text: string) => {
      const neu = await setStatus(m, status);
      addWeg(m, neu, text, async () => void (await setStatus(m, m.status)));
    };

    /** Setzt den Status erst, wenn die Person feststeht: „In Arbeit“ ohne jemanden gibt es nicht. */
    const setInArbeit = async (m: Meldung): Promise<Meldung> => {
      try {
        return await setStatus(m, 'in_bearbeitung');
      } catch (e) {
        throw new NurUebernommen(e);
      }
    };
    const start = (m: Meldung) =>
      startUebernahme(einsatzId, { reference_type: 'meldung', reference_id: m.id });

    return {
      /** Hält Person und Zeit fest. Endgültig. */
      bestaetige: thenReload(async (m: Meldung) => {
        show(await bestaetigeMeldung(einsatzId, m.id));
        end(meldungWeg(m.id), `Empfang von Nr. ${m.lfd_nr} bestätigt`);
      }),
      lies: thenReload((m: Meldung) => changeStatus(m, 'gesichtet', 'gelesen')),
      /** Wer zuerst drückt, hat sie; den Zweiten lehnt der Server ab und nennt, wer sie hat. */
      uebernimm: thenReload(async (m: Meldung) => {
        const { id } = await start(m);
        const neu = await setInArbeit(m);
        addWeg(m, neu, 'übernommen', async () => {
          // Zuerst: Hat sie inzwischen jemand anders, lehnt der Server ab, und dessen Stand bleibt.
          await returnUebernahme(einsatzId, id);
          try {
            await setStatus(m, m.status);
          } catch {
            // Ohne Bearbeiter steht sie wieder unter „Gelesen“; nur der Status hängt nach.
            return { text: `Nr. ${m.lfd_nr} abgegeben, ihr Status blieb „in Bearbeitung“` };
          }
        });
      }),
      /** Nimmt sie jemandem ab. Endgültig: Der andere wüsste sonst nicht, dass er sie wieder hat. */
      uebernimmVon: thenReload(async (m: Meldung, wer: string) => {
        if (benutzerId === undefined) throw new ApiError(401, 'Nicht angemeldet');
        show(await weiseBearbeiterZu(einsatzId, m.id, benutzerId));
        try {
          await start(m);
        } catch (e) {
          // Bei 409 kam jemand Drittes dazwischen: Dann hat er sie.
          throw e instanceof ApiError && e.status === 409 ? e : new NurUebernommen(e);
        }
        if (m.status !== 'in_bearbeitung') await setInArbeit(m);
        end(meldungWeg(m.id), `Nr. ${m.lfd_nr} von ${wer} übernommen`);
      }),
      erledige: thenReload((m: Meldung) => changeStatus(m, 'erledigt', 'erledigt')),
      oeffneWieder: thenReload((m: Meldung) =>
        changeStatus(m, hasBearbeiter(m) ? 'in_bearbeitung' : 'gesichtet', 'wieder geöffnet'),
      ),
    };
  }, [einsatzId, queryClient, add, end, benutzerId, reload]);
}

export type MeldungSchritte = ReturnType<typeof useMeldungSchritte>;
