import { useQueryClient } from '@tanstack/react-query';
import type { Dispatch, SetStateAction } from 'react';
import { ApiError, fehlerText } from '../../api/client';
import { listeEinheiten } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import type { Einheit } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { isNameVergeben, vergleichsName } from '../../einheit/ausVorlageKern';
import { OhneAntwort, toOhneAntwort } from '../bausteine';
import { readFrisch } from './readFrisch';
import { useReload } from './useReload';

/** Eine Bildung, auf die keine Antwort kam: Vielleicht gibt es die Einheit, vielleicht nicht. */
export interface UngewisseBildung {
  /** Nur sie sieht den Hinweis, und nur ihre nächste Bildung prüft ihn. */
  person: number | undefined;
  name: string;
  /** Welche Einheiten es nicht sind: die schon dastanden, und die jemand als andere benannt hat. */
  bekannt: ReadonlySet<number>;
  /**
   * Ein Stand, der danach vom Server kam (`useServerStand`), kennt sie, wenn er sie bis dahin gebildet
   * hat. Was am Gerät gesetzt ist, sagt darüber nichts.
   */
  seit: number;
}

/** Der Rahmen hält sie (`SchritteProvider`): Die Antwort kann erst nach dem Verlassen ausbleiben. */
export type Bildungen = readonly [
  readonly UngewisseBildung[],
  Dispatch<SetStateAction<readonly UngewisseBildung[]>>,
];

/** Es ging nichts hinaus, weil offen ist, ob es die Einheit vom Versuch davor schon gibt. */
export class NichtGesendet extends Error {}

/** Ohne Antwort. `message` sagt, was der neu geladene Stand dazu weiß. */
export class BildungUngewiss extends Error {}

/** Nur eine Ablehnung mit 4xx sagt sicher, dass nichts entstand. */
const isEntschieden = (e: unknown) => e instanceof ApiError && e.status >= 400 && e.status < 500;

/** Die Einheit, die es seither unter diesem Namen gibt. Ob es die eigene ist, weiß niemand sicher. */
const findNeue = ({ name, bekannt }: UngewisseBildung, einheiten: readonly Einheit[]) =>
  einheiten.find((e) => !bekannt.has(e.id) && isNameVergeben(name, [e]));

/**
 * Bildet eine Einheit. Der Server kennt keine Kennung für den zweiten Versuch und nähme dieselbe
 * Einheit zweimal an. Deshalb steht nach einer verlorenen Antwort hier, was ungewiss ist, und bevor
 * noch einmal etwas hinausgeht, zeigt ein frisch geladener Stand, dass es sie nicht gibt.
 */
export function useBilden(einsatzId: number, [alle, setAlle]: Bildungen) {
  const queryClient = useQueryClient();
  const reload = useReload(einsatzId);
  const person = useAuth().benutzer?.id;
  const queryKey = einsatzKeys.einheiten(einsatzId);
  const abruf = { queryKey, queryFn: () => listeEinheiten(einsatzId) };
  const ungewisse = alle.filter((b) => b.person === person);
  const drop = (weg: (b: UngewisseBildung) => boolean) =>
    setAlle((liste) => liste.filter((b) => b.person !== person || !weg(b)));

  /** Lehnt ab, wenn es eine der ungewissen Einheiten gibt oder niemand sagen kann, ob es sie gibt. */
  const checkUngewisse = async () => {
    if (ungewisse.length === 0) return;
    const frisch = await readFrisch(
      queryClient,
      abruf,
      new NichtGesendet(
        'Nicht noch einmal gesendet: Die Einheiten laden nicht, und ob es sie schon gibt, ist ungewiss',
      ),
    );
    const neue = ungewisse.map((b) => findNeue(b, frisch)).find(Boolean);
    if (neue) throw new NichtGesendet(`Nicht noch einmal gesendet: „${neue.name}“ gibt es jetzt`);
  };

  return {
    ungewisse,
    findNeue,
    drop,
    /** `id` ist eine andere. Ob es die eigene gibt, bleibt offen: Sie kann noch kommen. */
    exclude: (b: UngewisseBildung, id: number) =>
      setAlle((liste) =>
        liste.map((x) => (x === b ? { ...b, bekannt: new Set([...b.bekannt, id]) } : x)),
      ),
    /**
     * Sendet und lehnt mit {@link NichtGesendet}, {@link BildungUngewiss} oder dem Fehler des Servers
     * ab; nur mit dem letzten ist sicher nichts entstanden.
     */
    bilde: async <T>(name: string, send: () => Promise<T>): Promise<T> => {
      await checkUngewisse();
      const davor = queryClient.getQueryData<Einheit[]>(queryKey);
      // Ohne sie hieße nach einer verlorenen Antwort jede Einheit dieses Namens „neu“.
      if (!davor) throw new NichtGesendet('Nicht gesendet: Die Einheiten sind nicht geladen');
      const isDiese = (b: UngewisseBildung) => vergleichsName(b.name) === vergleichsName(name);
      let ergebnis: T;
      try {
        ergebnis = await send();
      } catch (fehler) {
        if (isEntschieden(fehler)) throw fehler;
        const e = toOhneAntwort(fehler);
        const bekannt =
          ungewisse.find(isDiese)?.bekannt ?? new Set(davor.map((einheit) => einheit.id));
        const bildung = { person, name, bekannt, seit: Date.now() };
        setAlle((liste) => [...liste.filter((b) => b.person !== person || !isDiese(b)), bildung]);
        const grund = e instanceof OhneAntwort ? 'Keine Antwort' : fehlerText(e);
        const ungewiss = new BildungUngewiss(`Ungewiss, ob „${name}“ gebildet ist: ${grund}`);
        void reload(true);
        const neue = findNeue(bildung, await readFrisch(queryClient, abruf, ungewiss));
        throw neue
          ? new BildungUngewiss(
              `${grund} auf „${name} bilden“. Jetzt gibt es „${neue.name}“, vorher stand sie nicht da`,
            )
          : ungewiss;
      }
      drop(isDiese);
      return ergebnis;
    },
    /** Lädt die Einheiten, bis die neue dabei ist. Erst dann hat ihre Akte etwas zu zeigen. */
    isGeladen: async (id: number) => {
      void reload();
      try {
        const frisch = await readFrisch(queryClient, abruf, new Error());
        return frisch.some((e) => e.id === id);
      } catch {
        return false;
      }
    },
  };
}
