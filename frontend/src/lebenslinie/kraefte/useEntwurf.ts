import {
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type SetStateAction,
} from 'react';
import { useAuth } from '../../auth/AuthContext';
import { neueClientId } from '../../offline/clientId';
import { serverJetztMs } from '../../offline/serveruhr';
import { useAkteEntwurf } from '../bausteine';

interface Entwurf<T> {
  werte: T;
  /** Unter ihr geht er hinaus, auch beim zweiten Versuch: Der Server nimmt sie nur einmal an. */
  kennung: string;
  /** Seit wann etwas darin steht, in ms der Serveruhr. */
  seit: number;
  /** Warum der Server ihn nicht annahm; mit der nächsten Änderung geht der Grund. */
  grund: string | null;
}

/** Je Person und Adresse des Formulars. */
export type Entwuerfe = ReadonlyMap<string, Entwurf<unknown>>;

/** Der Rahmen hält sie (`SchritteProvider`): Sie überstehen den Wechsel der Seite, nicht den des Einsatzes. */
export const EntwuerfeContext = createContext<
  readonly [Entwuerfe, (neu: SetStateAction<Entwuerfe>) => void] | null
>(null);

const beginne = <T>(werte: T): Entwurf<T> => ({
  werte,
  kennung: neueClientId(),
  seit: serverJetztMs(),
  grund: null,
});

/**
 * Was jemand in ein Formular im Seitenplatz eingegeben hat. Es steht noch da, wenn jemand auf eine
 * andere Seite des Einsatzes geht und zurückkommt, auch mit der Ablehnung, die erst dazwischen kam.
 *
 * - Er endet mit `verwerfen`: nach dem Senden und mit „Verwerfen“. Es räumt auch die Akte wie das aus
 *   `useAkteEntwurf`, mit denselben Regeln. Was danach eingegeben wird, ist ein neuer Entwurf mit neuer
 *   Kennung.
 * - `change`, `reject` und `verwerfen` gelten auch, wenn die Seite inzwischen verlassen ist; die Antwort des
 *   Servers kommt oft erst dann.
 * - Endet er, während ihn ein zweites, später geöffnetes Formular zeigt, geht auch dieses zu: Sein
 *   Inhalt ist eingetragen.
 */
export function useEntwurf<T extends object>(ziel: string, leer: T) {
  const kontext = use(EntwuerfeContext);
  if (!kontext) throw new Error('useEntwurf muss innerhalb von <SchritteProvider> stehen');
  const [alle, setAlle] = kontext;
  const { verwerfen: raeumeAkte } = useAkteEntwurf();
  const key = `${useAuth().benutzer?.id}|${ziel}`;
  const gehalten = alle.get(key) as Entwurf<T> | undefined;
  /** Beendet steht er noch da, bis die Akte aus dem Bild ist. */
  const [zuletzt, setZuletzt] = useState(() => gehalten ?? beginne(leer));
  /** Was beim Öffnen vorbelegt war und noch niemand geändert oder gesendet hat. */
  const [vorbelegt] = useState(gehalten ? null : zuletzt);
  if (gehalten && gehalten !== zuletzt) setZuletzt(gehalten);
  const entwurf = gehalten ?? zuletzt;
  const [seitVorher, setSeitVorher] = useState(gehalten?.seit);
  // Läuft auch, wenn die geschlossene Akte wieder ins Bild kommt (`Activity`).
  useLayoutEffect(() => {
    setSeitVorher(gehalten?.seit);
    // Nur beim Öffnen: Wer gerade tippt, soll die Zeile nicht unter die Finger bekommen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isHier = useRef(false);
  const warGehalten = useRef(false);
  const isGehalten = gehalten !== undefined;
  useEffect(() => {
    if (warGehalten.current && !isGehalten && !isHier.current) raeumeAkte();
    warGehalten.current = isGehalten;
    isHier.current = false;
  }, [isGehalten, raeumeAkte]);

  const update = (next: (alt: Entwurf<T>) => Entwurf<T>) => {
    // Auch die Vorbelegung lässt sich senden; ihre Kennung ist dann schon unterwegs.
    const neuer =
      entwurf === vorbelegt ? { ...entwurf, seit: serverJetztMs() } : beginne(entwurf.werte);
    setAlle((bisher) =>
      new Map(bisher).set(key, next((bisher.get(key) as Entwurf<T> | undefined) ?? neuer)),
    );
  };
  return {
    werte: entwurf.werte,
    kennung: entwurf.kennung,
    grund: entwurf.grund,
    /** Stand er schon beim Öffnen da? Dann seit wann. */
    seitVorher: isGehalten ? seitVorher : undefined,
    change: (neu: Partial<T> | ((alt: T) => Partial<T>)) =>
      update((alt) => ({
        ...alt,
        werte: { ...alt.werte, ...(typeof neu === 'function' ? neu(alt.werte) : neu) },
        grund: null,
      })),
    /** Was sich ohne Zutun der Person ändert, etwa mit einem neuen Stand; ein Grund bleibt stehen. Beginnt keinen. */
    adjust: (neu: (alt: T) => Partial<T>) =>
      setAlle((bisher) => {
        const alt = bisher.get(key) as Entwurf<T> | undefined;
        if (!alt) return bisher;
        return new Map(bisher).set(key, { ...alt, werte: { ...alt.werte, ...neu(alt.werte) } });
      }),
    /** Der Server hat ihn nicht angenommen; `null` nimmt den Grund wieder weg, bevor er noch einmal hinausgeht. */
    reject: (grund: string | null, { isNeueKennung = false, ...dazu }: RejectAngaben<T> = {}) => {
      const kennung = isNeueKennung ? neueClientId() : undefined;
      update((alt) => ({
        ...alt,
        werte: { ...alt.werte, ...dazu.werte },
        kennung: kennung ?? alt.kennung,
        grund,
      }));
    },
    /** Es ist gesendet, und die Akte bleibt offen: Sie beginnt leer. */
    clear: () => {
      isHier.current = isGehalten;
      setZuletzt(beginne(leer));
      setAlle((bisher) => new Map([...bisher].filter(([andere]) => andere !== key)));
    },
    verwerfen: (weiter?: () => void) => {
      isHier.current = true;
      setAlle((bisher) => new Map([...bisher].filter(([andere]) => andere !== key)));
      raeumeAkte(weiter);
    },
  };
}

/** Steht unter dieser Adresse etwas, das noch niemand gesendet oder verworfen hat? */
export function useHasEntwurf(ziel: string): boolean {
  const kontext = use(EntwuerfeContext);
  const person = useAuth().benutzer?.id;
  return kontext?.[0].has(`${person}|${ziel}`) ?? false;
}

/** Unter welchen Adressen noch ein begonnener Text steht, für die Zeilen einer Liste. */
export function useZieleMitText(): ReadonlySet<string> {
  const alle = use(EntwuerfeContext)?.[0];
  const vorn = `${useAuth().benutzer?.id}|`;
  return useMemo(() => {
    const ziele = [...(alle ?? [])]
      .filter(([key, e]) => key.startsWith(vorn) && (e.werte as { text?: string }).text?.trim())
      .map(([key]) => key.slice(vorn.length));
    return new Set(ziele);
  }, [alle, vorn]);
}

interface RejectAngaben<T> {
  /** Die Kennung steht am Server schon für etwas anderes; mit ihr käme dieser Entwurf nie durch. */
  isNeueKennung?: boolean;
  /** Was die Ablehnung am Entwurf selbst festhält, etwa Gründe je Zeile. */
  werte?: Partial<T>;
}
