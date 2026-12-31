import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { abrufZustand, geladeneDaten } from '../../api/abrufZustand';
import { ApiError } from '../../api/client';
import {
  legeMeldungAn,
  listeAbgeschlosseneMeldungen,
  listeMeldungVorschlaege,
  listeOffeneMeldungen,
  MELDUNGEN_SEITE,
  uebernehmeMeldungVorschlag,
  verwirfMeldungVorschlag,
} from '../../api/meldungen';
import { einsatzKeys } from '../../api/queryKeys';
import { replaceDaten } from '../../api/replaceDaten';
import type { Meldung, ReportSuggestion, ReportSuggestionList } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useStandardRufname } from '../../etb/useStandardRufname';
import { serverJetzt } from '../../offline/serveruhr';
import { scheiterText } from '../bausteine';
import { readFrisch } from '../kraefte/readFrisch';
import { useSchritte } from '../kraefte/SchritteContext';
import { eingangWeg } from '../kraefte/useRueckwege';
import { useMeldungSpeicher } from './useMeldungSpeicher';
import {
  findVerbleib,
  isAbgelaufen,
  toErsatzClientId,
  toNeueMeldung,
  type ZugangGruppe,
} from './vorschlaege';

/** So viele verwirft „Alle verwerfen“ gleichzeitig. */
const GLEICHZEITIG = 4;

/**
 * Die offenen Eingänge, älteste zuerst. Was nach der Uhr verfallen ist, fehlt sofort: Der Server meldet
 * den Verfall nicht. Ein gekoppeltes Gerät fragt nicht danach, es bekäme 403, ebenso wenig jemand ohne
 * Freigabe der Meldungen (`isLesbar`).
 */
export function useVorschlaege(einsatzId: number, jetzt: Date, isLesbar = true) {
  const { benutzer } = useAuth();
  const query = useQuery({
    queryKey: einsatzKeys.meldungVorschlaege(einsatzId),
    queryFn: () => listeMeldungVorschlaege(einsatzId),
    enabled: isLesbar && !!benutzer && benutzer.geraet == null,
  });
  const daten = geladeneDaten(query);
  return {
    query,
    zustand: abrufZustand(query),
    liste: daten?.items.filter((v) => !isAbgelaufen(v, jetzt)) ?? [],
    /** Wie viele darüber hinaus offen sind; der Server liefert höchstens 200. */
    weitere: daten?.more ?? 0,
    jeZugang: daten?.by_access ?? [],
  };
}
export type Vorschlaege = ReturnType<typeof useVorschlaege>;

/**
 * Was aus einem Eingang wurde, der nicht mehr offen ist. Sie liest frisch, auch die zuletzt erledigten:
 * Wer schneller war, kann die Meldung schon abgehakt haben.
 */
export function useVerbleib(
  einsatzId: number,
  vorschlag: ReportSuggestion | undefined,
  isWeg: boolean,
) {
  return useQuery({
    queryKey: einsatzKeys.meldungVorschlagVerbleib(einsatzId, vorschlag?.id ?? 0),
    queryFn: async () => {
      const listen = await Promise.all([
        listeOffeneMeldungen(einsatzId),
        listeAbgeschlosseneMeldungen(einsatzId),
      ]);
      return {
        fund: findVerbleib(vorschlag!, listen.flat()),
        /** Ältere erledigte lädt sie nicht nach: Dort kann eine dazu stehen. */
        hasAeltere: listen[1].length >= MELDUNGEN_SEITE,
        // Mit der Uhr von jetzt: Die der Seite geht nur alle 30 Sekunden weiter.
        isAbgelaufen: isAbgelaufen(vorschlag!, serverJetzt().toDate()),
      };
    },
    enabled: isWeg && !!vorschlag,
    staleTime: 0,
    gcTime: 0,
  });
}

const isNichtOffen = (e: unknown) =>
  e instanceof ApiError && (e.status === 409 || e.status === 404);

/** „1 Eingang“, „3 Eingänge“. */
export const eingaengeText = (n: number) => (n === 1 ? '1 Eingang' : `${n} Eingänge`);

/**
 * Die Schritte an Eingängen. Wie an einer Meldung (`useMeldungSchritte`) steht das Ergebnis sofort in der
 * Liste. Keiner hat einen Rückweg; der Server kennt keinen.
 */
export function useVorschlagSchritte(einsatzId: number, zeit: (utc: string) => string) {
  const queryClient = useQueryClient();
  const { end } = useSchritte().wege;
  const { standard } = useStandardRufname();
  const { show, thenReload } = useMeldungSpeicher(einsatzId);

  return useMemo(() => {
    const abruf = {
      queryKey: einsatzKeys.meldungVorschlaege(einsatzId),
      queryFn: () => listeMeldungVorschlaege(einsatzId),
    };
    const remove = (ids: ReadonlySet<number>) =>
      replaceDaten<ReportSuggestionList>(queryClient, abruf.queryKey, (alt) => ({
        ...alt,
        items: alt.items.filter((v) => !ids.has(v.id)),
      }));
    /**
     * Der Server lehnt mit demselben Status ab, wenn jemand schneller war und wenn etwas anderes
     * dagegensteht. Steht der Eingang noch in der Liste, gilt sein Grund `e`.
     */
    const readOffene = async (e: unknown): Promise<ReadonlySet<number>> =>
      new Set((await readFrisch(queryClient, abruf, e)).items.map((v) => v.id));
    const orNichtOffen = async <T>(
      v: ReportSuggestion,
      tu: () => Promise<T>,
    ): Promise<T | null> => {
      try {
        return await tu();
      } catch (e) {
        if (isNichtOffen(e) && !(await readOffene(e)).has(v.id)) return null;
        throw e;
      }
    };

    return {
      /** Antwortet mit der neuen Meldung; `null`: Er ist nicht mehr offen. */
      uebernimm: thenReload((v: ReportSuggestion, clientId: string) =>
        orNichtOffen(v, async (): Promise<Meldung> => {
          const neu = show(
            await uebernehmeMeldungVorschlag(einsatzId, v.id, toNeueMeldung(v, standard, clientId)),
          );
          remove(new Set([v.id]));
          end(eingangWeg(v.id), `Nr. ${neu.lfd_nr} aus Eingang erfasst`);
          return neu;
        }),
      ),
      /** Erfasst, was nicht mehr offen ist, als gewöhnliche Meldung. */
      erfasseNeu: thenReload(async (v: ReportSuggestion): Promise<Meldung> => {
        const neu = show(
          await legeMeldungAn(einsatzId, toNeueMeldung(v, standard, toErsatzClientId(v))),
        );
        end(eingangWeg(v.id), `Nr. ${neu.lfd_nr} erfasst`);
        return neu;
      }),
      /** `null`: Er ist schon nicht mehr offen. */
      verwirf: thenReload((v: ReportSuggestion) =>
        orNichtOffen(v, async () => {
          await verwirfMeldungVorschlag(einsatzId, v.id);
          remove(new Set([v.id]));
          end(eingangWeg(v.id), `Eingang von ${zeit(v.received_at)} verworfen`);
          return true as const;
        }),
      ),
      /**
       * Verwirft genau die genannten, jeden für sich: Der Sammelweg des Servers nähme auch mit, was seit
       * der Frage dazukam und niemand gesehen hat. Beim ersten Fehler hält sie an.
       */
      verwirfAlle: thenReload(async ({ zugang, vorschlaege }: ZugangGruppe) => {
        const offen = vorschlaege.map((v) => v.id);
        const verworfen = new Set<number>();
        const schonWeg = new Set<number>();
        let fehler: unknown;
        let konflikt: unknown;
        const work = async () => {
          for (let id = offen.shift(); id !== undefined && !fehler; id = offen.shift())
            try {
              await verwirfMeldungVorschlag(einsatzId, id);
              verworfen.add(id);
            } catch (e) {
              if (isNichtOffen(e)) {
                konflikt = e;
                schonWeg.add(id);
              } else fehler = e;
            }
        };
        await Promise.all(Array.from({ length: GLEICHZEITIG }, work));
        if (konflikt) {
          const nochDa = await readOffene(konflikt).catch(() => null);
          if (nochDa && [...schonWeg].some((id) => nochDa.has(id))) fehler ??= konflikt;
          for (const id of nochDa ?? []) schonWeg.delete(id);
        }
        remove(new Set([...verworfen, ...schonWeg]));
        const uebrig = vorschlaege.length - verworfen.size - schonWeg.size;
        if (uebrig > 0)
          throw new ApiError(
            fehler instanceof ApiError ? fehler.status : 0,
            scheiterText(`${uebrig} von ${vorschlaege.length} nicht verworfen`, fehler),
          );
        const rest =
          schonWeg.size > 0
            ? `, ${schonWeg.size} ${schonWeg.size === 1 ? 'war' : 'waren'} schon nicht mehr offen`
            : '';
        end(
          `zugang-${zugang.id}`,
          `${eingaengeText(verworfen.size)} von „${zugang.name}“ verworfen${rest}`,
        );
      }),
    };
  }, [einsatzId, queryClient, end, standard, show, thenReload, zeit]);
}
export type VorschlagSchritte = ReturnType<typeof useVorschlagSchritte>;
