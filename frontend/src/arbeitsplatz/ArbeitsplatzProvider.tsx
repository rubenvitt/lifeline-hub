import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router';
import {
  FENSTER_ID,
  einsatzIdAusPfad,
  istZuletztBedient,
  oeffneArbeitsplatzKanal,
  type ArbeitsplatzKanal,
  type ArbeitsplatzNachricht,
  type ArbeitsplatzSendung,
  type FensterStand,
} from './kanal';

/**
 * Die Fenster des Arbeitsplatzes (LLH-2727): Wer ist da, auf welcher Seite, wann zuletzt bedient.
 *
 * - Ein neues Fenster sendet `hallo`, jedes andere antwortet mit `stand`. Pfadwechsel und Bedienen
 *   (Fokus, Zeiger, Taste; höchstens einmal je Sekunde) senden `stand`, Schließen `tschuess`.
 * - Ein abgestürztes Fenster sagt nicht „tschüss“. Deshalb hält jedes Fenster eine Web-Lock-Sperre
 *   `<kanal>:fenster:<id>`, bevor es sich meldet; die anderen warten darauf und streichen es, sobald
 *   sie frei wird. Ohne Web Locks zählt nur `tschuess`.
 * - Ohne Benutzer-ID (abgemeldet, gekoppeltes Gerät, Benutzerkonflikt) oder ohne
 *   `BroadcastChannel` gibt es keinen Kanal: `sende` und `abonniere` sind dann stille No-ops, die
 *   Liste der anderen ist leer, und alles verhält sich wie mit einem Fenster.
 *
 * Teil 1 zeigt davon nichts an; Teil 2 (Alarmzeile im zuletzt bedienten Fenster, LLH-2728) liest
 * {@link useZuletztBedient}, Teil 3 (Karte nebenan, `fensterZiele.ts`) {@link useArbeitsplatz}.
 * Der Stand sagt auch, ob das Fenster zu sehen ist (`visibilitychange`).
 */

export interface ArbeitsplatzWert {
  fensterId: string;
  /** Ein Kanal steht (persönliche Anmeldung, `BroadcastChannel` da); sonst gibt es keine anderen. */
  verbunden: boolean;
  /** Name des offenen Kanals, Präfix der Web-Lock-Sperren; `null` ohne Kanal. */
  kanalName: string | null;
  /** Die anderen Fenster des Arbeitsplatzes nach Kennung. */
  andere: ReadonlyMap<string, FensterStand>;
  /** Wann dieses Fenster zuletzt bedient wurde (ms seit Epoche, 0: noch nie). */
  bedientAm: number;
  /**
   * {@link istZuletztBedient} zum jetzigen Stand, ohne neu zu zeichnen; für Wege außerhalb von
   * React (Ton). Gleich bleibend je Kanal.
   */
  istVorn: (einsatzId?: number | null) => boolean;
  sende: (nachricht: ArbeitsplatzSendung) => void;
  /** Hört auf Nachrichten anderer Fenster; liefert die Abbestellung. */
  abonniere: (beiNachricht: (nachricht: ArbeitsplatzNachricht) => void) => () => void;
}

const ArbeitsplatzContext = createContext<ArbeitsplatzWert | null>(null);

/** Der Arbeitsplatz dieses Fensters; ohne Provider `null`. */
export function useArbeitsplatz(): ArbeitsplatzWert | null {
  return useContext(ArbeitsplatzContext);
}

/**
 * Steht die Alarmzeile in diesem Fenster (LLH-2728)? Ja, wenn kein anderes Fenster im Einsatz
 * `einsatzId` später bedient wurde; ohne Arbeitsplatz immer.
 */
export function useZuletztBedient(einsatzId: number): boolean {
  const wert = useContext(ArbeitsplatzContext);
  if (!wert) return true;
  return istZuletztBedient(wert, wert.andere, einsatzId);
}

/** Bedienen meldet höchstens so oft. */
const BEDIENT_TAKT_MS = 1000;

const LEER: ReadonlyMap<string, FensterStand> = new Map();

function istSichtbar(): boolean {
  return typeof document === 'undefined' || document.visibilityState !== 'hidden';
}

function locks(): LockManager | null {
  return typeof navigator !== 'undefined' && navigator.locks ? navigator.locks : null;
}

function sperreDesFensters(kanal: ArbeitsplatzKanal, fensterId: string): string {
  return `${kanal.name}:fenster:${fensterId}`;
}

export function ArbeitsplatzProvider({
  benutzerId,
  fensterId = FENSTER_ID,
  children,
}: {
  /** Persönliche Anmeldung; `null` öffnet keinen Kanal. */
  benutzerId: number | null;
  /** Nur für Tests, die zwei Fenster in einem Prozess stellen. */
  fensterId?: string;
  children?: ReactNode;
}) {
  const { pathname } = useLocation();
  const [kanal, setKanal] = useState<ArbeitsplatzKanal | null>(null);
  const [andere, setAndere] = useState<ReadonlyMap<string, FensterStand>>(LEER);
  const standRef = useRef<FensterStand>({
    pfad: pathname,
    einsatzId: einsatzIdAusPfad(pathname),
    bedientAm: typeof document !== 'undefined' && document.hasFocus() ? Date.now() : 0,
    sichtbar: istSichtbar(),
  });
  const [bedientAm, setBedientAm] = useState(standRef.current.bedientAm);
  const andereRef = useRef(andere);
  useEffect(() => {
    andereRef.current = andere;
  }, [andere]);

  useEffect(() => {
    if (benutzerId === null) return;
    const k = oeffneArbeitsplatzKanal(benutzerId, fensterId);
    if (!k) return;
    const ende = new AbortController();
    const beobachtet = new Set<string>();
    const sperren = locks();

    const entferne = (id: string) =>
      setAndere((vorher) => {
        if (!vorher.has(id)) return vorher;
        const neu = new Map(vorher);
        neu.delete(id);
        return neu;
      });
    const setze = (id: string, stand: FensterStand) =>
      setAndere((vorher) => new Map(vorher).set(id, stand));
    const beobachte = (id: string) => {
      if (!sperren || beobachtet.has(id)) return;
      beobachtet.add(id);
      // Die Sperre wird frei, wenn das Fenster weg ist; dann gleich wieder loslassen.
      sperren
        .request(sperreDesFensters(k, id), { signal: ende.signal }, () => {
          beobachtet.delete(id);
          entferne(id);
        })
        .catch(() => {});
    };

    const abbestellen = k.abonniere((n) => {
      switch (n.art) {
        case 'hallo':
          setze(n.von, n.stand);
          beobachte(n.von);
          k.sende({ art: 'stand', stand: standRef.current });
          break;
        case 'stand':
          setze(n.von, n.stand);
          beobachte(n.von);
          break;
        case 'tschuess':
          entferne(n.von);
          break;
        default:
          break;
      }
    });

    const melden = () => k.sende({ art: 'hallo', stand: standRef.current });
    if (sperren) {
      // Erst die eigene Sperre halten, dann melden: wer sie danach anfragt, wartet wirklich.
      sperren
        .request(sperreDesFensters(k, fensterId), { signal: ende.signal }, () => {
          melden();
          return new Promise<void>((frei) => ende.signal.addEventListener('abort', () => frei()));
        })
        .catch(() => {});
    } else {
      melden();
    }

    const beimVerlassen = () => k.sende({ art: 'tschuess' });
    window.addEventListener('pagehide', beimVerlassen);
    setKanal(k);
    return () => {
      window.removeEventListener('pagehide', beimVerlassen);
      k.sende({ art: 'tschuess' });
      ende.abort();
      abbestellen();
      k.schliesse();
      setKanal(null);
      setAndere(LEER);
    };
  }, [benutzerId, fensterId]);

  // Pfadwechsel: neuer Stand an alle.
  useEffect(() => {
    standRef.current = {
      ...standRef.current,
      pfad: pathname,
      einsatzId: einsatzIdAusPfad(pathname),
    };
    kanal?.sende({ art: 'stand', stand: standRef.current });
  }, [pathname, kanal]);

  // Bedienen: „zuletzt bedient“, gedrosselt.
  useEffect(() => {
    if (!kanal) return;
    const bedient = () => {
      const jetzt = Date.now();
      if (jetzt - standRef.current.bedientAm < BEDIENT_TAKT_MS) return;
      standRef.current = { ...standRef.current, bedientAm: jetzt };
      setBedientAm(jetzt);
      kanal.sende({ art: 'stand', stand: standRef.current });
    };
    const optionen = { capture: true, passive: true } as const;
    window.addEventListener('pointerdown', bedient, optionen);
    window.addEventListener('keydown', bedient, optionen);
    window.addEventListener('focus', bedient);
    return () => {
      window.removeEventListener('pointerdown', bedient, optionen);
      window.removeEventListener('keydown', bedient, optionen);
      window.removeEventListener('focus', bedient);
    };
  }, [kanal]);

  // Zu sehen oder verdeckt (LLH-2729): ein verdecktes Fenster ist kein Ziel.
  useEffect(() => {
    if (!kanal) return;
    const sichtwechsel = () => {
      const sichtbar = istSichtbar();
      if (sichtbar === standRef.current.sichtbar) return;
      standRef.current = { ...standRef.current, sichtbar };
      kanal.sende({ art: 'stand', stand: standRef.current });
    };
    document.addEventListener('visibilitychange', sichtwechsel);
    return () => document.removeEventListener('visibilitychange', sichtwechsel);
  }, [kanal]);

  // Eigene Kennung je Kanal, nicht je Fensterliste: wer abonniert, soll nicht bei jedem `stand`
  // eines anderen Fensters neu abonnieren.
  const sende = useCallback<ArbeitsplatzWert['sende']>((n) => kanal?.sende(n), [kanal]);
  const abonniere = useCallback<ArbeitsplatzWert['abonniere']>(
    (beiNachricht) => (kanal ? kanal.abonniere(beiNachricht) : () => {}),
    [kanal],
  );
  const istVorn = useCallback<ArbeitsplatzWert['istVorn']>(
    (einsatzId) =>
      istZuletztBedient(
        { fensterId, bedientAm: standRef.current.bedientAm },
        andereRef.current,
        einsatzId,
      ),
    [fensterId],
  );
  const kanalName = kanal?.name ?? null;
  const verbunden = kanal !== null;
  const wert = useMemo<ArbeitsplatzWert>(
    () => ({ fensterId, verbunden, kanalName, andere, bedientAm, istVorn, sende, abonniere }),
    [fensterId, verbunden, kanalName, andere, bedientAm, istVorn, sende, abonniere],
  );

  return <ArbeitsplatzContext.Provider value={wert}>{children}</ArbeitsplatzContext.Provider>;
}
