import { useMemo } from 'react';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import {
  hebeAuf,
  ladeAuftrag,
  nimmAb,
  patcheAuftrag,
  quittiereEmpfaenger,
  setzeVollzug,
  undoAbnahme,
  undoQuittung,
  undoVollzug,
} from '../../api/auftraege';
import { legeErinnerungAn } from '../../api/erinnerungen';
import type { Auftrag, AuftragEmpfaenger, AuftragPatch } from '../../api/types';
import { bezugKennung } from '../../erinnerung/bezugWort';
import { serverJetzt } from '../../offline/serveruhr';
import { AngabeKonflikt, useQuittung } from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { auftragWeg } from '../kraefte/useRueckwege';
import { buildQuittungWeg, nenntQuittiert, sendQuittungen } from './quittungen';
import { isQuittungZuruecknehmbar } from './regeln';
import { useAuftragSpeicher } from './useAuftragSpeicher';
import { auftragName } from './zeilenText';

/** Was geschah, wie es in der Quittung und am Rückweg steht. */
export const getan = {
  quittiert: (a: Auftrag, e: Pick<AuftragEmpfaenger, 'snap_anzeige'>) =>
    nenntQuittiert(auftragName(a), [e]),
  begonnen: (a: Auftrag) => `${auftragName(a)} in Arbeit`,
  vollzogen: (a: Auftrag) => `${auftragName(a)} vollzogen`,
  abgenommen: (a: Auftrag) => `${auftragName(a)} abgenommen`,
};

/** Was mit dem Vollzug geht und was bleibt. */
export const VOLLZUG_ZURUECK = 'Der Vollzugstext ist weg, der Eintrag im Tagebuch bleibt.';

/** Eine Berichtigung: nur, was sich ändert, und woran es gemessen wird. */
export interface Aenderung {
  /** Der Wert, um den es geht, auch an einem frisch gelesenen Auftrag. */
  valueOf: (a: Auftrag) => string | null;
  neu: string | null;
  /** Was die Person vor Augen hatte. */
  gesehen: string | null;
  buildPatch: (frisch: Auftrag) => AuftragPatch;
  /** Wie der fremde Wert heißt, wenn `valueOf` ihn nicht lesbar nennt. */
  describe?: (frisch: Auftrag) => string;
}

const TITEL_MAX = 80;
const buildTitel = (a: Auftrag): string => {
  const ganz = `${bezugKennung('auftrag', a.lfd_nr)}: ${a.auftrag_text.replace(/\s+/g, ' ').trim()}`;
  return ganz.length > TITEL_MAX ? `${ganz.slice(0, TITEL_MAX - 1)}…` : ganz;
};

const hasStatus =
  (status: Auftrag['bearbeitungsstatus']) =>
  (a: Auftrag | undefined): boolean =>
    a?.bearbeitungsstatus === status;

/**
 * Die Schritte an einem Auftrag. Jeder steht mit der Antwort sofort in der Liste, quittiert und hält, wo
 * es geht, seinen Rückweg; scheitert er, lehnt er mit dem Fehler ab. Geschrieben wird immer in diesen
 * Einsatz, auch wenn die Seite inzwischen einen anderen zeigt.
 */
export function useAuftragSchritte(einsatzId: number) {
  const { add, end } = useSchritte().wege;
  const melde = useQuittung();
  const { show, thenReload } = useAuftragSpeicher(einsatzId);

  return useMemo(() => {
    const addWeg = (
      a: Auftrag,
      text: string,
      weg: {
        gilt: (jetzt: Auftrag | undefined) => boolean;
        davor: (jetzt: Auftrag | undefined) => boolean;
        zuruecknehmen: Parameters<typeof add>[1]['zuruecknehmen'];
      },
    ) =>
      add(auftragWeg(a.id), {
        bereich: 'auftraege',
        text,
        gilt: ({ auftrag }) => weg.gilt(auftrag(a.id)),
        davor: ({ auftrag }) => weg.davor(auftrag(a.id)),
        zuruecknehmen: thenReload(weg.zuruecknehmen),
        betrifft: [auftragWeg(a.id)],
      });
    /** Von der Stelle aus, an der es dauerhaft steht: Die Quittung davor meinte denselben Schritt. */
    const retract = (a: Auftrag, text: string) => end(auftragWeg(a.id), `Zurückgenommen: ${text}`);

    return {
      quittiere: thenReload((a: Auftrag, empfaengerIds: readonly number[]) =>
        sendQuittungen({
          name: auftragName(a),
          stellen: a.empfaenger.filter((e) => empfaengerIds.includes(e.id)),
          send: async (id) => void show(await quittiereEmpfaenger(einsatzId, a.id, id)),
          fehlt: 'steht nicht mehr am Auftrag',
          onGelungen: (stellen) =>
            addWeg(
              a,
              nenntQuittiert(auftragName(a), stellen),
              buildQuittungWeg<Auftrag, AuftragEmpfaenger>({
                stellen,
                getStellen: (jetzt) => jetzt.empfaenger,
                isZuruecknehmbar: isQuittungZuruecknehmbar,
                undo: async (id) => void show(await undoQuittung(einsatzId, a.id, id)),
              }),
            ),
        }),
      ),
      undoQuittung: thenReload(async (a: Auftrag, e: AuftragEmpfaenger) => {
        show(await undoQuittung(einsatzId, a.id, e.id));
        retract(a, getan.quittiert(a, e));
      }),

      beginne: thenReload(async (a: Auftrag) => {
        show(await setzeVollzug(einsatzId, a.id, 'in_arbeit'));
        addWeg(a, getan.begonnen(a), {
          gilt: hasStatus('in_arbeit'),
          davor: hasStatus('offen'),
          zuruecknehmen: async () => void show(await setzeVollzug(einsatzId, a.id, 'offen')),
        });
      }),
      undoBeginn: thenReload(async (a: Auftrag) => {
        show(await setzeVollzug(einsatzId, a.id, 'offen'));
        retract(a, getan.begonnen(a));
      }),

      vollziehe: thenReload(async (a: Auftrag, text: string) => {
        show(await setzeVollzug(einsatzId, a.id, 'vollzogen', text.trim()));
        addWeg(a, getan.vollzogen(a), {
          gilt: hasStatus('vollzogen'),
          davor: (jetzt) => hasStatus('offen')(jetzt) || hasStatus('in_arbeit')(jetzt),
          zuruecknehmen: async () => {
            show(await undoVollzug(einsatzId, a.id));
            return { text: `Zurückgenommen: ${getan.vollzogen(a)}. ${VOLLZUG_ZURUECK}` };
          },
        });
      }),
      undoVollzug: thenReload(async (a: Auftrag) => {
        show(await undoVollzug(einsatzId, a.id));
        retract(a, `${getan.vollzogen(a)}. ${VOLLZUG_ZURUECK}`);
      }),

      nimmAb: thenReload(async (a: Auftrag) => {
        show(await nimmAb(einsatzId, a.id));
        addWeg(a, getan.abgenommen(a), {
          // Abgenommen steht er in keiner laufenden Liste mehr.
          gilt: (jetzt) => jetzt === undefined || hasStatus('abgenommen')(jetzt),
          davor: hasStatus('vollzogen'),
          zuruecknehmen: async () => void show(await undoAbnahme(einsatzId, a.id)),
        });
      }),
      undoAbnahme: thenReload(async (a: Auftrag) => {
        show(await undoAbnahme(einsatzId, a.id));
        retract(a, getan.abgenommen(a));
      }),

      /** Endgültig: Der Server kennt keinen Weg zurück. */
      hebeAuf: thenReload(async (a: Auftrag, grund: string) => {
        show(await hebeAuf(einsatzId, a.id, grund.trim()));
        end(auftragWeg(a.id), `${auftragName(a)} aufgehoben`);
      }),

      /**
       * Der Server prüft dabei nicht, was die Person vor Augen hatte: Vor dem Schreiben liest die Seite
       * ihn frisch. Nur was in den Millisekunden dazwischen kommt, sieht niemand.
       */
      berichtige: thenReload(
        async (a: Auftrag, { valueOf, neu, gesehen, buildPatch, describe }: Aenderung) => {
          const frisch = await ladeAuftrag(einsatzId, a.id);
          const jetzt = valueOf(frisch);
          if (jetzt === neu) return void show(frisch);
          if (jetzt !== gesehen)
            throw new AngabeKonflikt({ wert: jetzt, text: describe?.(frisch) });
          show(await patcheAuftrag(einsatzId, a.id, buildPatch(frisch)));
        },
      ),

      erinnere: thenReload(async (a: Auftrag, minuten: number, zeit: (utc: string) => string) => {
        const faellig = alsBackendZeit(serverJetzt().add(minuten, 'minute'));
        await legeErinnerungAn(einsatzId, {
          titel: buildTitel(a),
          faellig_at: faellig,
          bezug_typ: 'auftrag',
          bezug_id: a.id,
        });
        melde({ text: `Erinnerung an ${auftragName(a)} um ${zeit(faellig)}` });
      }),
    };
  }, [einsatzId, show, thenReload, add, end, melde]);
}

export type AuftragSchritte = ReturnType<typeof useAuftragSchritte>;
