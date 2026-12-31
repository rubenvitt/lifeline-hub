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
import { ApiError, fehlerText } from '../../api/client';
import { legeErinnerungAn } from '../../api/erinnerungen';
import type { Auftrag, AuftragEmpfaenger, AuftragPatch } from '../../api/types';
import { bezugKennung } from '../../erinnerung/bezugWort';
import { serverJetzt } from '../../offline/serveruhr';
import { AngabeKonflikt, isUngewiss, useQuittung } from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { auftragWeg } from '../kraefte/useRueckwege';
import { isQuittierbar, isQuittungZuruecknehmbar } from './regeln';
import { useAuftragSpeicher } from './useAuftragSpeicher';
import { auftragName } from './zeilenText';

/** Was geschah, wie es in der Quittung und am Rückweg steht. */
export const getan = {
  quittiert: (a: Auftrag, e: Pick<AuftragEmpfaenger, 'snap_anzeige'>) =>
    `${auftragName(a)}, ${e.snap_anzeige} quittiert`,
  begonnen: (a: Auftrag) => `${auftragName(a)} in Arbeit`,
  vollzogen: (a: Auftrag) => `${auftragName(a)} vollzogen`,
  abgenommen: (a: Auftrag) => `${auftragName(a)} abgenommen`,
};

/** Was mit dem Vollzug geht und was bleibt. */
export const VOLLZUG_ZURUECK = 'Der Vollzugstext ist weg, der Eintrag im Tagebuch bleibt.';

/** Warum an einem Empfänger keine Quittung einzutragen war. */
const toQuittungFehler = (e: unknown): unknown =>
  e instanceof ApiError && e.status === 404 ? new ApiError(404, 'steht nicht mehr am Auftrag') : e;

/** Nicht jede Quittung ließ sich eintragen. Sagt selbst alles, ohne Satz davor. */
export class QuittungenFehlen extends ApiError {
  constructor(a: Auftrag, gesamt: number, fehler: ReadonlyMap<number, unknown>) {
    /** Wem je Grund die Quittung fehlt. */
    const namenJe = new Map<string, string[]>();
    for (const { id, snap_anzeige } of a.empfaenger) {
      if (!fehler.has(id)) continue;
      const grund = fehlerText(fehler.get(id));
      namenJe.set(grund, [...(namenJe.get(grund) ?? []), snap_anzeige]);
    }
    const saetze = [...namenJe].map(([grund, namen]) => `${namen.join(', ')}: ${grund}`);
    super(
      Math.max(0, ...[...fehler.values()].map((e) => (e instanceof ApiError ? e.status : 0))),
      `${auftragName(a)}, ${gesamt - fehler.size} von ${gesamt} Quittungen eingetragen. ${saetze.join('. ')}`,
    );
    this.name = 'QuittungenFehlen';
  }
}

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

    const addQuittungWeg = (a: Auftrag, ids: readonly number[]) => {
      const an = a.empfaenger.filter((e) => ids.includes(e.id));
      // Scheitert es in der Mitte, nimmt der zweite Druck nur noch die übrigen zurück.
      const offene = new Set(ids);
      const alle = (
        jetzt: Auftrag | undefined,
        passt: (a: Auftrag, e: AuftragEmpfaenger) => boolean,
      ) =>
        jetzt !== undefined &&
        [...offene].every((id) => {
          const e = jetzt.empfaenger.find((x) => x.id === id);
          return e !== undefined && passt(jetzt, e);
        });
      addWeg(
        a,
        an.length === 1
          ? getan.quittiert(a, an[0])
          : `${auftragName(a)}, ${an.length} Quittungen eingetragen`,
        {
          gilt: (jetzt) => alle(jetzt, isQuittungZuruecknehmbar),
          davor: (jetzt) => alle(jetzt, (_, e) => !e.quittiert_at),
          zuruecknehmen: async () => {
            for (const id of [...offene]) {
              show(await undoQuittung(einsatzId, a.id, id));
              offene.delete(id);
            }
          },
        },
      );
    };

    return {
      /**
       * Trägt die Quittungen ein, eine nach der anderen; was schon quittiert ist, bleibt aus. Scheitert
       * eine, gehen die anderen trotzdem hinaus, außer der Server antwortet gar nicht.
       */
      quittiere: thenReload(async (a: Auftrag, empfaengerIds: readonly number[]) => {
        const offene = a.empfaenger.filter(
          (e) => empfaengerIds.includes(e.id) && isQuittierbar(a, e),
        );
        const gelungen: number[] = [];
        const fehler = new Map<number, unknown>();
        for (const { id } of offene) {
          try {
            show(await quittiereEmpfaenger(einsatzId, a.id, id));
            gelungen.push(id);
          } catch (roh) {
            const e = toQuittungFehler(roh);
            if (offene.length === 1) throw e;
            fehler.set(id, e);
            if (isUngewiss(e)) break;
          }
        }
        if (gelungen.length > 0) addQuittungWeg(a, gelungen);
        const fehlen = offene.filter(({ id }) => !gelungen.includes(id));
        if (fehlen.length === 0) return;
        for (const { id } of fehlen)
          if (!fehler.has(id)) fehler.set(id, new ApiError(0, 'nicht mehr versucht'));
        throw new QuittungenFehlen(a, offene.length, fehler);
      }),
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
