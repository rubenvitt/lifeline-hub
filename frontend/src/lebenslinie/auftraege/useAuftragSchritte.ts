import { useMemo } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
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
import { ApiError } from '../../api/client';
import { legeErinnerungAn } from '../../api/erinnerungen';
import type { Auftrag, AuftragEmpfaenger, AuftragPatch } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { bezugKennung } from '../../erinnerung/bezugWort';
import { serverJetzt } from '../../offline/serveruhr';
import { AngabeKonflikt, useQuittung } from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { auftragWeg } from '../kraefte/useRueckwege';
import { isEbenVon, isNochGesetzt, merkeBeginn, type Gesetzt } from '../liste/gesetzt';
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

/** Steht er noch da, wie ihn der Schritt hinterließ, von derselben Person und aus derselben Sekunde? */
const isNoch =
  (status: Auftrag['bearbeitungsstatus'], read: (a: Auftrag) => Gesetzt, davor: Gesetzt) =>
  (a: Auftrag | undefined): boolean =>
    a !== undefined && hasStatus(status)(a) && isNochGesetzt(read(a), davor);

/** Wer und wann, wie es der Server nennt. Beim Beginnen nennt er nur die Zeit. */
const gesetzt = {
  begonnen: (a: Auftrag): Gesetzt => ({ at: a.in_arbeit_at }),
  vollzogen: (a: Auftrag): Gesetzt => ({ at: a.vollzogen_at, von: a.vollzogen_von_id ?? null }),
  abgenommen: (a: Auftrag): Gesetzt => ({ at: a.abgenommen_at, von: a.abgenommen_von_id ?? null }),
};

/**
 * Die Schritte an einem Auftrag. Jeder steht mit der Antwort sofort in der Liste, quittiert und hält, wo
 * es geht, seinen Rückweg; scheitert er, lehnt er mit dem Fehler ab. Geschrieben wird immer in diesen
 * Einsatz, auch wenn die Seite inzwischen einen anderen zeigt.
 *
 * Der Server sagt auch Ja, wenn jemand anders schneller war. Einen Rückweg gibt es deshalb nur für das,
 * was die Antwort als eben selbst gesetzt ausweist, und nur, solange genau das dasteht.
 */
export function useAuftragSchritte(einsatzId: number) {
  const { add, end } = useSchritte().wege;
  const melde = useQuittung();
  const { show, thenReload } = useAuftragSpeicher(einsatzId);
  const person = useAuth().benutzer?.id;
  const { konventionen } = useAnzeigeKonventionen();

  return useMemo(() => {
    const zeit = (utc: string) => zeitKurz(utc, konventionen);
    const addWeg = (
      a: Auftrag,
      text: string,
      weg: {
        dazu?: string;
        gilt: (jetzt: Auftrag | undefined) => boolean;
        davor: (jetzt: Auftrag | undefined) => boolean;
        zuruecknehmen: Parameters<typeof add>[1]['zuruecknehmen'];
      },
    ) =>
      add(auftragWeg(a.id), {
        bereich: 'auftraege',
        text,
        dazu: weg.dazu,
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
          person,
          send: async (id) => show(await quittiereEmpfaenger(einsatzId, a.id, id)).empfaenger,
          fehlt: 'steht nicht mehr am Auftrag',
          zeit,
          onGelungen: (stellen, dazu) =>
            addWeg(a, nenntQuittiert(auftragName(a), stellen), {
              dazu,
              ...buildQuittungWeg<Auftrag, AuftragEmpfaenger>({
                stellen,
                getStellen: (jetzt) => jetzt.empfaenger,
                isZuruecknehmbar: isQuittungZuruecknehmbar,
                undo: async (id) => void show(await undoQuittung(einsatzId, a.id, id)),
              }),
            }),
          onNurInzwischen: (text) => end(auftragWeg(a.id), text),
        }),
      ),
      undoQuittung: thenReload(async (a: Auftrag, e: AuftragEmpfaenger) => {
        show(await undoQuittung(einsatzId, a.id, e.id));
        retract(a, getan.quittiert(a, e));
      }),

      beginne: thenReload(async (a: Auftrag) => {
        const beginn = merkeBeginn();
        const neu = gesetzt.begonnen(show(await setzeVollzug(einsatzId, a.id, 'in_arbeit')));
        if (!isEbenVon(neu, person, beginn))
          return end(
            auftragWeg(a.id),
            `${auftragName(a)} inzwischen in Arbeit, seit ${zeit(neu.at!)}`,
          );
        addWeg(a, getan.begonnen(a), {
          gilt: isNoch('in_arbeit', gesetzt.begonnen, neu),
          davor: hasStatus('offen'),
          zuruecknehmen: async () => void show(await setzeVollzug(einsatzId, a.id, 'offen')),
        });
      }),
      undoBeginn: thenReload(async (a: Auftrag) => {
        show(await setzeVollzug(einsatzId, a.id, 'offen'));
        retract(a, getan.begonnen(a));
      }),

      vollziehe: thenReload(async (a: Auftrag, text: string) => {
        // Einen schon gemeldeten Vollzug lehnt der Server ab: Ein Ja gilt immer dem eigenen.
        const neu = show(await setzeVollzug(einsatzId, a.id, 'vollzogen', text.trim()));
        addWeg(a, getan.vollzogen(a), {
          gilt: isNoch('vollzogen', gesetzt.vollzogen, gesetzt.vollzogen(neu)),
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
        const beginn = merkeBeginn();
        const neu = gesetzt.abgenommen(show(await nimmAb(einsatzId, a.id)));
        if (!isEbenVon(neu, person, beginn))
          return end(auftragWeg(a.id), `${auftragName(a)} inzwischen abgenommen, ${zeit(neu.at!)}`);
        const isNochEigene = isNoch('abgenommen', gesetzt.abgenommen, neu);
        let isUeberholt = false;
        addWeg(a, getan.abgenommen(a), {
          // Abgenommen steht er in keiner laufenden Liste mehr: Ob es noch die eigene ist, sagt erst der
          // Blick vor dem Zurücknehmen.
          gilt: (jetzt) => !isUeberholt && (jetzt === undefined || isNochEigene(jetzt)),
          davor: hasStatus('vollzogen'),
          zuruecknehmen: async () => {
            const jetzt = await ladeAuftrag(einsatzId, a.id).catch(() => {
              // Noch ging nichts hinaus: Ungewiss ist daran nichts.
              throw new ApiError(0, 'Der Auftrag lädt nicht');
            });
            if (!isNochEigene(jetzt)) {
              isUeberholt = true;
              show(jetzt);
              throw new ApiError(
                409,
                hasStatus('abgenommen')(jetzt) && jetzt.abgenommen_at
                  ? `inzwischen neu abgenommen, ${zeit(jetzt.abgenommen_at)}`
                  : 'inzwischen geändert',
              );
            }
            show(await undoAbnahme(einsatzId, a.id));
          },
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

      erinnere: thenReload(
        async (a: Auftrag, minuten: number, nenntZeit: (utc: string) => string) => {
          const faellig = alsBackendZeit(serverJetzt().add(minuten, 'minute'));
          await legeErinnerungAn(einsatzId, {
            titel: buildTitel(a),
            faellig_at: faellig,
            bezug_typ: 'auftrag',
            bezug_id: a.id,
          });
          melde({ text: `Erinnerung an ${auftragName(a)} um ${nenntZeit(faellig)}` });
        },
      ),
    };
  }, [einsatzId, show, thenReload, add, end, melde, person, konventionen]);
}

export type AuftragSchritte = ReturnType<typeof useAuftragSchritte>;
