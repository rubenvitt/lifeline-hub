import { useQueryClient } from '@tanstack/react-query';
import { legeAuftragAn, ladeAuftrag, listeAuftraege } from '../../api/auftraege';
import { ApiError, fehlerText, NetzFehler } from '../../api/client';
import { erteileAuftragAusEtb } from '../../api/etb';
import { erteileAuftragAusMeldung, ladeMeldung } from '../../api/meldungen';
import { einsatzKeys } from '../../api/queryKeys';
import type { Auftrag, Meldung, NeuerAuftrag } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { hasGeltendenAuftrag } from '../../meldungen/meldungKennzahlen';
import { serverJetzt } from '../../offline/serveruhr';
import { isUngewiss, OhneAntwort } from '../bausteine';
import { readFrisch } from '../kraefte/readFrisch';
import { useInArbeit } from '../meldungen/useInArbeit';
import { findErteilten, type Herkunft, type Ungewiss } from './neuerAuftragKern';
import { useAuftragSpeicher } from './useAuftragSpeicher';
import { auftragName } from './zeilenText';

/** Es ging nichts hinaus. `ungewiss: null` heißt, seit eben steht fest, was aus dem Versuch davor wurde. */
export class NichtGesendet extends Error {
  readonly ungewiss: Ungewiss | null;
  constructor(text: string, ungewiss: Ungewiss | null) {
    super(text);
    this.ungewiss = ungewiss;
  }
}

/** Es ging hinaus, eine Antwort kam nicht, und am Server ist nichts zu finden. */
export class ErteilenUngewiss extends Error {
  readonly ungewiss: Ungewiss;
  constructor(grund: string, ungewiss: Ungewiss) {
    super(
      `Ungewiss, ob erteilt: ${grund}. Vor dem nächsten Senden sieht die Seite noch einmal nach.`,
    );
    this.ungewiss = ungewiss;
  }
}

/** Lehnt der Server mit 4xx ab oder war das Gerät schon beim Absenden ohne Netz, entstand sicher nichts. */
export const isEntschieden = (e: unknown): boolean =>
  e instanceof ApiError
    ? e.status >= 400 && e.status < 500
    : e instanceof NetzFehler && !isUngewiss(e);

/** Die Aufträge in einem Eintrag des Caches: eine Liste, ihre Seiten oder ein einzelner. */
function findIds(daten: unknown): number[] {
  if (Array.isArray(daten)) return daten.flatMap(findIds);
  if (typeof daten !== 'object' || daten === null) return [];
  if ('pages' in daten) return findIds(daten.pages);
  return 'auftrag_text' in daten ? [(daten as Auftrag).id] : [];
}

/**
 * Erteilt einen Auftrag, frei, aus einer Meldung oder aus einem Tagebucheintrag. Der Server kennt keine
 * Kennung für den zweiten Versuch und nähme denselben zweimal an. Deshalb sieht nach einer verlorenen
 * Antwort ein frisch geladener Stand nach, ob es ihn gibt, gleich und noch einmal, bevor wieder etwas
 * hinausgeht.
 */
export function useAuftragErteilen(einsatzId: number, herkunft: Herkunft | undefined) {
  const queryClient = useQueryClient();
  const person = useAuth().benutzer?.id;
  const { show, thenReload } = useAuftragSpeicher(einsatzId);
  const setInArbeit = useInArbeit(einsatzId);

  const loadAlle = (e: unknown) =>
    readFrisch(
      queryClient,
      {
        queryKey: einsatzKeys.auftraege(einsatzId),
        queryFn: () => listeAuftraege(einsatzId),
      },
      e,
    );
  const loadAuftragDer = async (m: Meldung, e: unknown): Promise<Auftrag | undefined> => {
    if (!hasGeltendenAuftrag(m) || m.auftrag_id == null) return undefined;
    const id = m.auftrag_id;
    return readFrisch(
      queryClient,
      {
        queryKey: einsatzKeys.auftragEinzeln(einsatzId, id),
        queryFn: () => ladeAuftrag(einsatzId, id),
      },
      e,
    );
  };
  /** Gibt es ihn? Lehnt mit `e` ab, wenn es niemand sagen kann. */
  const findAngekommenen = async (u: Ungewiss, e: unknown): Promise<Auftrag | undefined> => {
    if (herkunft?.art !== 'meldung') {
      const alle = await loadAlle(e);
      const eintragId = herkunft?.aus.id;
      // Derselbe Wortlaut kann auch frei oder aus einem anderen Eintrag erteilt sein.
      return findErteilten(
        eintragId === undefined ? alle : alle.filter((a) => a.quell_etb_eintrag_id === eintragId),
        u,
        person,
      );
    }
    const { id } = herkunft.aus;
    const frisch = await readFrisch(
      queryClient,
      {
        queryKey: einsatzKeys.meldungEinzeln(einsatzId, id),
        queryFn: () => ladeMeldung(einsatzId, id),
      },
      e,
    );
    // Hat ihn jemand anders erteilt, sagt es der Server beim nächsten Senden.
    const a = await loadAuftragDer(frisch, e);
    const da = a && findErteilten([a], u, person);
    if (da) void setInArbeit(frisch);
    return da;
  };

  const send = async (daten: NeuerAuftrag): Promise<Auftrag> => {
    if (!herkunft) return legeAuftragAn(einsatzId, daten);
    if (herkunft.art === 'eintrag') return erteileAuftragAusEtb(einsatzId, herkunft.aus.id, daten);
    const danach = await erteileAuftragAusMeldung(einsatzId, herkunft.aus.id, daten);
    // Niemand wartet darauf: Der Auftrag steht, gleich was daraus wird.
    void setInArbeit(danach);
    // Ab hier gibt es ihn: Lädt er nicht, ist das keine Ablehnung.
    return ladeAuftrag(einsatzId, danach.auftrag_id!).catch(() => {
      throw new OhneAntwort();
    });
  };

  return thenReload(
    async (daten: NeuerAuftrag, signatur: string, davor: Ungewiss | null): Promise<Auftrag> => {
      if (davor) {
        const da = await findAngekommenen(
          davor,
          new NichtGesendet(
            'Nicht noch einmal gesendet: Die Aufträge laden nicht, und ob es ihn schon gibt, ist ungewiss.',
            davor,
          ),
        );
        if (da && davor.signatur === signatur) return show(da);
        if (da)
          throw new NichtGesendet(
            `Nicht gesendet: ${auftragName(da)} ist schon erteilt, mit „${da.auftrag_text}“. Noch einmal erteilen nur, wenn es ein weiterer sein soll.`,
            null,
          );
      }
      const bekannt = queryClient
        .getQueriesData({ queryKey: einsatzKeys.auftraege(einsatzId) })
        .flatMap(([, daten]) => findIds(daten));
      const versuch: Ungewiss = {
        text: daten.auftrag_text,
        bekannt: [...new Set(bekannt)],
        seit: alsBackendZeit(serverJetzt()),
        signatur,
      };
      try {
        return show(await send(daten));
      } catch (e) {
        if (isEntschieden(e)) throw e;
        const ungewiss = new ErteilenUngewiss(
          isUngewiss(e) ? 'Keine Antwort' : fehlerText(e),
          versuch,
        );
        const da = await findAngekommenen(versuch, ungewiss);
        if (da) return show(da);
        throw ungewiss;
      }
    },
  );
}
