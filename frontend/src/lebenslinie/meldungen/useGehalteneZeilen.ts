import { useCallback, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { ZeilenGruppe } from '../bausteine/Zeilen';
import { createZielen, type Zielen } from './zielen';

export type HalteZeile<K extends string> = ZeilenGruppe<K>['zeilen'][number] & {
  /** Was in ihr steht, wenn es sie nicht mehr gibt und noch jemand auf sie zielt; fehlt es, ihr letztes. */
  danach?: ReactNode;
};
export type HalteGruppe<K extends string> = Omit<ZeilenGruppe<K>, 'zeilen' | 'unten'> & {
  /**
   * Als Funktion bekommt es, was noch wartet: Ein Schritt für alles, was dasteht, darf nicht treffen,
   * was niemand sieht.
   */
  unten?: ReactNode | ((wartend: ReadonlySet<K>) => ReactNode);
  zeilen: readonly HalteZeile<K>[];
};
type Gruppen<K extends string> = readonly HalteGruppe<K>[];
type Zeile<K extends string> = HalteZeile<K>;

/** Was dastand, als jemand zu zielen begann. */
export interface Halt<K extends string> {
  gruppen: Gruppen<K>;
  /** Je Zeile ihr letzter Stand, auch wenn es sie inzwischen nicht mehr gibt. */
  letzte: ReadonlyMap<K, Zeile<K>>;
}

const zeilenVon = <K extends string>(gruppen: Gruppen<K>) => gruppen.flatMap((g) => g.zeilen);
const jeKey = <K extends string>(gruppen: Gruppen<K>) =>
  new Map(zeilenVon(gruppen).map((z) => [z.key, z]));

export const readHalt = <K extends string>(gruppen: Gruppen<K>): Halt<K> => ({
  gruppen,
  letzte: jeKey(gruppen),
});

/** Wer jetzt in `sofort` gehört, aber beim Zielen noch woanders steht. */
function findWandernde<K extends string>(
  frisch: Gruppen<K>,
  halt: Halt<K>,
  sofort: string,
): ReadonlySet<K> {
  const stand = new Set(halt.gruppen.find((g) => g.key === sofort)?.zeilen.map((z) => z.key));
  const jetzt = frisch.find((g) => g.key === sofort)?.zeilen ?? [];
  return new Set(jetzt.map((z) => z.key).filter((key) => halt.letzte.has(key) && !stand.has(key)));
}

/**
 * Die Gruppen, wie sie stehen, solange jemand zielt. Jede Zeile bleibt, wo sie stand, und zeigt ihren
 * Stand von jetzt; was wegfiel, bleibt mit dem letzten. Neues wartet. Nur die Gruppe `sofort` wächst
 * gleich, auch um Zeilen, die schon woanders standen, außer um die unter dem Finger (`griff`): Die
 * wäre sonst weg, bevor er loslässt. Zahlen sind immer die von jetzt.
 */
export function holdGruppen<K extends string>(
  frisch: Gruppen<K>,
  halt: Halt<K>,
  {
    sofort,
    griff,
    uebrige = [],
  }: { sofort: string; griff: K | null; uebrige?: readonly Zeile<K>[] },
): { gruppen: HalteGruppe<K>[]; wartend: K[] } {
  const jetzt = new Map([...uebrige.map((z) => [z.key, z] as const), ...jeKey(frisch)]);
  const readZeile = (key: K): Zeile<K> => {
    const letzte = halt.letzte.get(key)!;
    return (
      jetzt.get(key) ??
      (letzte.danach ? { ...letzte, inhalt: letzte.danach, neben: undefined } : letzte)
    );
  };
  const jeGruppe = new Map(frisch.map((g) => [g.key, g]));
  const wandernde = new Set(findWandernde(frisch, halt, sofort));
  if (griff !== null) wandernde.delete(griff);

  const buildSofort = (gehalten: readonly Zeile<K>[]): Zeile<K>[] => {
    const stand = new Set(gehalten.map((z) => z.key));
    const zeilen = (jeGruppe.get(sofort)?.zeilen ?? []).filter(
      (z) => stand.has(z.key) || wandernde.has(z.key) || !halt.letzte.has(z.key),
    );
    // Was sich löste, bleibt hinter der Zeile, hinter der es stand.
    gehalten.forEach(({ key }, i) => {
      if (zeilen.some((z) => z.key === key)) return;
      const davor = i === 0 ? -1 : zeilen.findIndex((z) => z.key === gehalten[i - 1].key);
      zeilen.splice(davor + 1, 0, readZeile(key));
    });
    return zeilen;
  };

  const vorlage = halt.gruppen.some((g) => g.key === sofort)
    ? halt.gruppen
    : [
        ...frisch.filter((g) => g.key === sofort).map((g) => ({ ...g, zeilen: [] })),
        ...halt.gruppen,
      ];
  const gruppen = vorlage
    .map((g): HalteGruppe<K> => {
      const neu = jeGruppe.get(g.key);
      return {
        key: g.key,
        titel: neu?.titel ?? g.titel,
        zahl: neu ? neu.zahl : g.zahl === undefined ? undefined : 0,
        unten: neu?.unten || g.unten,
        zeilen:
          g.key === sofort
            ? buildSofort(g.zeilen)
            : g.zeilen.filter((z) => !wandernde.has(z.key)).map((z) => readZeile(z.key)),
      };
    })
    .filter((g) => g.zeilen.length > 0 || g.unten);
  const steht = new Set(zeilenVon(gruppen).map((z) => z.key));
  return {
    gruppen,
    wartend: zeilenVon(frisch)
      .map((z) => z.key)
      .filter((key) => !steht.has(key)),
  };
}

interface GehalteneZeilenArgs<K extends string> {
  /** Wie sie jetzt stünden. Der `key` einer Zeile ist zugleich ihre `id`. */
  gruppen: Gruppen<K>;
  /** Was es noch gibt, die Liste mit ihren Filtern aber nicht zeigt. */
  uebrige?: readonly HalteZeile<K>[];
  /** Die Gruppe, die auch beim Zielen wächst. */
  sofort: string;
  /** Alles, was es gibt, auch was kein Filter zeigt: Nur was darin dazukommt, ist neu. */
  alle: readonly K[];
  /** Was nicht als neu zählt, etwa was die Person selbst angelegt hat. */
  bekannte: ReadonlySet<K>;
  /** Ändert es sich, hat die Person selbst etwas anderes sehen wollen: Dann steht gleich alles da. */
  stand: string;
}

/**
 * Hält die Liste an, solange jemand auf sie zielt (`zielen.ts`), und merkt sich, was dabei oder
 * außerhalb des Bilds dazukam.
 */
export function useGehalteneZeilen<K extends string>({
  gruppen: frisch,
  uebrige,
  sofort,
  alle,
  bekannte,
  stand,
}: GehalteneZeilenArgs<K>) {
  const [zielen] = useState<Zielen>(createZielen);
  const isZielend = useSyncExternalStore(zielen.subscribe, zielen.isZielend);

  const [gehalten, setGehalten] = useState<{
    halt: Halt<K>;
    stand: string;
    gesehen: Gruppen<K>;
  } | null>(null);
  if (!isZielend) {
    if (gehalten) setGehalten(null);
  } else if (!gehalten || gehalten.stand !== stand)
    setGehalten({ halt: readHalt(frisch), stand, gesehen: frisch });
  else if (gehalten.gesehen !== frisch) {
    const { gruppen, letzte } = gehalten.halt;
    const halt = { gruppen, letzte: new Map([...letzte, ...jeKey(frisch)]) };
    setGehalten({ halt, stand, gesehen: frisch });
  }
  const halt = isZielend ? (gehalten?.halt ?? null) : null;

  const wandernde = useMemo(
    () => (halt ? findWandernde(frisch, halt, sofort) : null),
    [frisch, halt, sofort],
  );
  const griff = useSyncExternalStore(zielen.subscribe, () => {
    const key = zielen.getGriff() as K | null;
    return key !== null && wandernde?.has(key) ? key : null;
  });

  const [bekannt, setBekannt] = useState(() => ({
    stand,
    alle: new Set(alle) as ReadonlySet<K>,
    ungesehen: new Set<K>() as ReadonlySet<K>,
  }));
  const dazu = alle.filter((key) => !bekannt.alle.has(key));
  if (dazu.length > 0 || bekannt.stand !== stand)
    setBekannt({
      stand,
      alle: new Set([...bekannt.alle, ...dazu]),
      ungesehen:
        bekannt.stand === stand ? new Set([...bekannt.ungesehen, ...dazu]) : bekannt.ungesehen,
    });

  const { gruppen, wartend } = useMemo(
    () =>
      halt
        ? holdGruppen(frisch, halt, { sofort, griff, uebrige })
        : { gruppen: frisch, wartend: [] as K[] },
    [frisch, halt, sofort, griff, uebrige],
  );
  const neue = zeilenVon(frisch)
    .map((z) => z.key)
    // Erst hier: Eine eigene kann vor der Antwort auf ihr Speichern in der Liste stehen.
    .filter((key) => bekannt.ungesehen.has(key) && !bekannte.has(key));
  return {
    zielen,
    isZielend,
    gruppen: useMemo((): ZeilenGruppe<K>[] => {
      const ohne = new Set(wartend);
      return gruppen.map((g) => ({
        ...g,
        unten: typeof g.unten === 'function' ? g.unten(ohne) : g.unten,
      }));
    }, [gruppen, wartend]),
    /** Was dazukam und noch nicht im Bild stand, in der Folge der Liste. */
    neue,
    /** Was außerdem wartet: Es gab es schon, nur hier noch nicht. */
    weitere: wartend.filter((key) => !neue.includes(key)),
    /** Zeigt den Stand von jetzt, auch wenn noch jemand zielt. */
    uebernehmen: useCallback(() => setGehalten(null), []),
    markGesehen: useCallback(
      (keys: readonly K[]) =>
        setBekannt((b) => ({
          ...b,
          ungesehen: new Set([...b.ungesehen].filter((key) => !keys.includes(key))),
        })),
      [],
    ),
  };
}
