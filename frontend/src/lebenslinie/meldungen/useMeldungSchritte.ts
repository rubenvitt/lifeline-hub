import { useMemo } from 'react';
import { ApiError, fehlerText } from '../../api/client';
import {
  bestaetigeMeldung,
  ladeMeldung,
  setzeMeldungStatus,
  weiseBearbeiterZu,
} from '../../api/meldungen';
import type { Meldung } from '../../api/types';
import { isVergeben } from '../../meldungen/meldungKennzahlen';
import { returnUebernahme, startUebernahme } from '../../api/uebernahmen';
import { useAuth } from '../../auth/AuthContext';
import { isUngewiss } from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { meldungWeg } from '../kraefte/useRueckwege';
import { useMeldungSpeicher } from './useMeldungSpeicher';

/** Der erste Schritt gelang, der Eintrag „in Arbeit“ danach nicht oder ungewiss. */
export const ohneInArbeitText = (gelungen: string, e: unknown): string =>
  isUngewiss(e)
    ? `${gelungen}. In Arbeit: ${fehlerText(e)}`
    : `${gelungen}, aber nicht als in Arbeit eingetragen: ${fehlerText(e)}`;

/** Die Person hat die Meldung, aber ihr Status blieb. Sagt selbst alles, ohne Satz davor. */
export class NurUebernommen extends ApiError {
  constructor(grund: unknown) {
    super(grund instanceof ApiError ? grund.status : 0, ohneInArbeitText('Übernommen', grund));
    this.name = 'NurUebernommen';
  }
}

/**
 * Die Schritte an einer Meldung. Jeder steht mit der Antwort sofort in der Liste, quittiert und hält,
 * wo es geht, seinen Rückweg; scheitert er, lehnt er mit dem Fehler ab. Geschrieben wird immer in
 * diesen Einsatz, auch wenn die Seite inzwischen einen anderen zeigt.
 */
export function useMeldungSchritte(einsatzId: number) {
  const { wege } = useSchritte();
  const { add, end } = wege;
  const benutzerId = useAuth().benutzer?.id;

  const { show, thenReload } = useMeldungSpeicher(einsatzId);

  return useMemo(() => {
    const setStatus = async (m: Meldung, status: Meldung['status']) =>
      show(await setzeMeldungStatus(einsatzId, m.id, status));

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
    /**
     * Der Server sagt auch Ja, wenn der Status schon steht, und nennt nicht, wer ihn setzte. Deshalb liest
     * die Seite sie davor frisch: War jemand anders schneller, nimmt es ihm von hier niemand zurück. Nur was
     * in den Millisekunden dazwischen kommt, sieht niemand.
     */
    const changeStatus = async (m: Meldung, status: Meldung['status'], text: string) => {
      const frisch = await ladeMeldung(einsatzId, m.id);
      if (frisch.status === status) {
        show(frisch);
        return end(meldungWeg(m.id), `Nr. ${m.lfd_nr} inzwischen ${text}`);
      }
      // Sonst öffnete „Gelesen“ sie wieder.
      if (m.ist_offen && !frisch.ist_offen) {
        show(frisch);
        return end(meldungWeg(m.id), `Nr. ${m.lfd_nr} inzwischen erledigt`);
      }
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
    const giveBack = async (m: Meldung, uebernahmeId: number, status: Meldung['status']) => {
      // Zuerst: Hat sie inzwischen jemand anders, lehnt der Server ab, und dessen Stand bleibt.
      await returnUebernahme(einsatzId, uebernahmeId);
      try {
        await setStatus(m, status);
      } catch {
        // Ohne Bearbeiter steht sie wieder unter „Gelesen“; nur der Status hängt nach.
        return { text: `Nr. ${m.lfd_nr} abgegeben, ihr Status blieb „in Bearbeitung“` };
      }
    };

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
        addWeg(m, neu, 'übernommen', () => giveBack(m, id, m.status));
      }),
      gibAb: thenReload(async (m: Meldung, uebernahmeId: number) => {
        const rest = await giveBack(m, uebernahmeId, 'gesichtet');
        end(meldungWeg(m.id), rest?.text ?? `Nr. ${m.lfd_nr} abgegeben`);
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
        changeStatus(m, isVergeben(m) ? 'in_bearbeitung' : 'gesichtet', 'wieder geöffnet'),
      ),
    };
  }, [einsatzId, add, end, benutzerId, show, thenReload]);
}

export type MeldungSchritte = ReturnType<typeof useMeldungSchritte>;
