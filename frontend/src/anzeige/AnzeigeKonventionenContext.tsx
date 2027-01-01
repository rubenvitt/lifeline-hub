/**
 * Einsatzweiter Context für Anzeige-Konventionen. Der Provider lädt die Einsatz-Einstellungen
 * über den geteilten Query-Key (kein zweiter Abruf neben Settings-Seite und Layout) und stellt
 * an die Konventionen gebundene Formatter bereit. Ohne Provider liefert der Hook die Defaults.
 */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ladeEinstellungen } from '../api/einsaetze';
import { FRAME_QUERY } from '../api/frameQuery';
import { ladeOrgEinstellungen } from '../api/orgEinstellungen';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import { useKoordinatenSystemOverride } from './koordinatenSystemStore';
import { useZeitdarstellungGeraet } from './zeitDarstellungStore';
import { useDruckModus } from '../components/druck/useDruckModus';
import { useDruckSchreibweiseEinmalig } from '../components/druck/druckSchreibweise';
import { uhrzeit, wirksameZeitdarstellung, zeitKurz, zeitpunkt } from './zeitDarstellung';
import type { Zeitdarstellung, Zeitstelle } from '../api/types';
import { serverText } from './serverText';
import {
  DEFAULT_KONVENTIONEN,
  effektivesKoordinatenformat,
  formatKoordinate,
  formatDistanz,
  type AnzeigeKonventionen,
} from './format';

interface AnzeigeKonventionenHook {
  konventionen: AnzeigeKonventionen;
  /**
   * Dieselben Konventionen ohne die Gerätewahl der Zeitdarstellung: Einsatz vor Organisation,
   * wie im Druck und in den Servertexten (E4, LLH-1045). Für vorgeschlagene Texte, die gespeichert
   * werden (Titel eines Lagevortrags, LLH-1437): Sie hängen so nicht am Gerät, auf dem sie entstehen.
   */
  konventionenOhneGeraet: AnzeigeKonventionen;
  /**
   * Stehen die Konventionen fest: Die Einstellungen sind da, oder ihr Abruf ist gescheitert
   * (LLH-2766). Wer einen Text oder Tag einmal bildet und behält, wartet darauf, nie auf eine eigene
   * Abfrage derselben Einstellungen: Deren Antwort sieht er einen Zug früher als diesen Kontext.
   */
  isBereit: boolean;
  /** Die drei Rollen aus `zeitDarstellung.ts`, an Zone und wirksame Darstellung gebunden. */
  zeitpunkt: (utcStr?: string | null) => string;
  zeitKurz: (utcStr?: string | null) => string;
  uhrzeit: (utcStr?: string | null) => string;
  /**
   * Ein Servertext mit Zeitstellen-Beilage (LLH-2434, `serverText.ts`): die Zeiten in der
   * wirksamen Darstellung, auch der Wahl am Gerät; ohne Beilage der Text, wie er ist.
   */
  serverText: (text: string, stellen?: readonly Zeitstelle[] | null) => string;
  formatKoordinate: (lat: number, lon: number) => string;
  formatDistanz: (meter: number) => string;
}

/** Konventionen → gebundene Formatter (memoisiert je Konventions-Objekt). */
function bindeFormatter(
  konventionen: AnzeigeKonventionen,
  konventionenOhneGeraet: AnzeigeKonventionen = konventionen,
  isBereit = true,
): AnzeigeKonventionenHook {
  return {
    konventionen,
    konventionenOhneGeraet,
    isBereit,
    zeitpunkt: (s) => zeitpunkt(s, konventionen),
    zeitKurz: (s) => zeitKurz(s, konventionen),
    uhrzeit: (s) => uhrzeit(s, konventionen),
    serverText: (text, stellen) => serverText(text, stellen, konventionen),
    formatKoordinate: (lat, lon) => formatKoordinate(lat, lon, konventionen),
    formatDistanz: (m) => formatDistanz(m, konventionen),
  };
}

const AnzeigeKonventionenContext = createContext<AnzeigeKonventionenHook>(
  bindeFormatter(DEFAULT_KONVENTIONEN),
);

/** Liefert die an den Einsatz gebundenen Formatter + rohe Konventionen. */
export function useAnzeigeKonventionen(): AnzeigeKonventionenHook {
  return useContext(AnzeigeKonventionenContext);
}

/**
 * Darstellung der Uhr (LLH-1750, E5): Gerät vor Einsatz bzw. Organisation vor Vorgabe. Der Kopf
 * liegt außerhalb der Einsatz-Provider; dort gilt die Gerätewahl, sonst die Vorgabe. Innerhalb
 * eines Providers ist dessen Darstellung schon die wirksame.
 */
export function useUhrDarstellung(): Zeitdarstellung {
  const { konventionen } = useAnzeigeKonventionen();
  const geraet = useZeitdarstellungGeraet();
  return wirksameZeitdarstellung({ geraet, einsatz: konventionen.zeitdarstellung });
}

/**
 * Stellt fertige Konventionen bereit — Baustein der Einsatz-/Org-Provider und direkter Weg für
 * Tests, die keine Einstellungen laden wollen.
 */
export function AnzeigeKonventionenProvider({
  konventionen,
  children,
}: {
  konventionen: AnzeigeKonventionen;
  children: ReactNode;
}) {
  const wert = useMemo(
    () => bindeFormatter({ ...DEFAULT_KONVENTIONEN, ...konventionen }),
    [konventionen],
  );
  return (
    <AnzeigeKonventionenContext.Provider value={wert}>
      {children}
    </AnzeigeKonventionenContext.Provider>
  );
}

export function EinsatzAnzeigeProvider({
  einsatzId,
  children,
}: {
  einsatzId: number;
  children: ReactNode;
}) {
  const { data, isError } = useQuery({
    ...FRAME_QUERY,
    queryKey: einsatzKeys.einstellungen(einsatzId),
    queryFn: () => ladeEinstellungen(einsatzId),
  });

  const override = useKoordinatenSystemOverride();
  // Zeitdarstellung: Gerät vor Einsatz vor Organisation; im Druck nie das Gerät (LLH-1053, E4).
  // `useDruckModus` rendert per `flushSync` vor dem Einfrieren des Druckbilds.
  const zeitGeraet = useZeitdarstellungGeraet();
  const druckt = useDruckModus();
  // Im Druck an Ort und Stelle die am Knopf gewählte Schreibweise (LLH-2435), sonst die des Einsatzes.
  const druckWahl = useDruckSchreibweiseEinmalig();
  // Umgebender Provider (z. B. `OrgAnzeigeProvider` über der Archivakte): greift, wenn die
  // Einsatz-Einstellungen nicht lesbar sind (LFH-692, Spec `zeiteingabe`, „Zone außerhalb eines
  // Einsatzes“). Ohne umgebenden Provider sind das die Defaults — Alt-Verhalten.
  const umgebend = useContext(AnzeigeKonventionenContext);
  const aussen = umgebend.konventionen;
  const aussenOhneGeraet = umgebend.konventionenOhneGeraet;
  const isBereit = data !== undefined || (isError && umgebend.isBereit);

  const wert = useMemo<AnzeigeKonventionenHook>(() => {
    // Effektivwert je Konvention: Einsatz-Override vor Org-Default vor Fallback (null) — wie der
    // Backend-Resolver `effektive_*`.
    const konventionen: AnzeigeKonventionen = {
      zeitzone: data?.zeitzone ?? data?.org_defaults?.zeitzone ?? aussen.zeitzone ?? null,
      zeitdarstellung:
        (druckt ? druckWahl : null) ??
        wirksameZeitdarstellung({
          geraet: zeitGeraet,
          einsatz: data?.zeitdarstellung,
          // Der umgebende Provider rechnet selbst schon Gerät und Druck ein.
          org: data?.org_defaults?.zeitdarstellung ?? aussen.zeitdarstellung,
          druck: druckt,
        }),
      einheiten: data?.einheiten ?? data?.org_defaults?.einheiten ?? aussen.einheiten ?? null,
      // Der app-weite Anwender-Override (localStorage) sticht zusätzlich alles.
      koordinatenformat: effektivesKoordinatenformat(
        override,
        data?.koordinatenformat,
        data?.org_defaults?.koordinatenformat,
      ),
    };
    const ohneGeraet = {
      ...konventionen,
      zeitdarstellung: wirksameZeitdarstellung({
        einsatz: data?.zeitdarstellung,
        org: data?.org_defaults?.zeitdarstellung ?? aussenOhneGeraet.zeitdarstellung,
      }),
    };
    return bindeFormatter(konventionen, ohneGeraet, isBereit);
  }, [
    isBereit,
    data?.zeitzone,
    data?.zeitdarstellung,
    data?.einheiten,
    data?.koordinatenformat,
    data?.org_defaults?.zeitzone,
    data?.org_defaults?.zeitdarstellung,
    data?.org_defaults?.einheiten,
    data?.org_defaults?.koordinatenformat,
    aussen.zeitzone,
    aussen.zeitdarstellung,
    aussen.einheiten,
    aussenOhneGeraet.zeitdarstellung,
    override,
    zeitGeraet,
    druckt,
    druckWahl,
  ]);

  return (
    <AnzeigeKonventionenContext.Provider value={wert}>
      {children}
    </AnzeigeKonventionenContext.Provider>
  );
}

/**
 * Zeiten in der Schreibweise eines Ausdrucks (LLH-2435): die Konventionen des umgebenden Providers
 * OHNE Gerät, die Darstellung nach `zeitdarstellung` (`undefined` = die des Einsatzes). Was hier
 * hinein rendert, zeigt am Bildschirm schon, was aufs Papier kommt.
 *
 * `nurImDruck`: für Blätter, die am Bildschirm Arbeitsfläche sind (Lagebericht, Funkplan …).
 * Dort gilt am Schirm weiter die Wahl am Gerät, erst im Druck (`useDruckModus`) die Schreibweise.
 */
export function DruckKonventionen({
  zeitdarstellung,
  nurImDruck = false,
  children,
}: {
  zeitdarstellung?: Zeitdarstellung;
  nurImDruck?: boolean;
  children: ReactNode;
}) {
  const umgebend = useContext(AnzeigeKonventionenContext);
  const druckt = useDruckModus();
  const greift = !nurImDruck || druckt;
  const wert = useMemo<AnzeigeKonventionenHook>(() => {
    if (!greift) return umgebend;
    const ohneGeraet = umgebend.konventionenOhneGeraet;
    return bindeFormatter(
      {
        ...ohneGeraet,
        zeitdarstellung: zeitdarstellung ?? ohneGeraet.zeitdarstellung,
      },
      ohneGeraet,
      umgebend.isBereit,
    );
  }, [greift, umgebend, zeitdarstellung]);
  return (
    <AnzeigeKonventionenContext.Provider value={wert}>
      {children}
    </AnzeigeKonventionenContext.Provider>
  );
}

/**
 * Konventionen der Organisation für Seiten außerhalb eines Einsatzes („Einsatz anlegen“,
 * Archivakte; LFH-692, Spec `zeiteingabe`). Der Endpunkt erlaubt nur Admin und Führungskraft —
 * genau die Rollen dieser Seiten. Für alle anderen (403) oder bei einem Fehler bleiben die
 * Defaults, also die Browserzone.
 */
export function OrgAnzeigeProvider({ children }: { children: ReactNode }) {
  const { data, isError } = useQuery({
    queryKey: globalKeys.orgEinstellungen(),
    queryFn: ladeOrgEinstellungen,
    retry: false,
  });
  const override = useKoordinatenSystemOverride();
  const zeitGeraet = useZeitdarstellungGeraet();
  const druckt = useDruckModus();
  const druckWahl = useDruckSchreibweiseEinmalig();
  const isBereit = data !== undefined || isError;

  const wert = useMemo<AnzeigeKonventionenHook>(() => {
    const konventionen: AnzeigeKonventionen = {
      zeitzone: data?.zeitzone ?? null,
      zeitdarstellung:
        (druckt ? druckWahl : null) ??
        wirksameZeitdarstellung({
          geraet: zeitGeraet,
          org: data?.zeitdarstellung,
          druck: druckt,
        }),
      einheiten: data?.einheiten ?? null,
      koordinatenformat: effektivesKoordinatenformat(override, null, data?.koordinatenformat),
    };
    const ohneGeraet = {
      ...konventionen,
      zeitdarstellung: wirksameZeitdarstellung({ org: data?.zeitdarstellung }),
    };
    return bindeFormatter(konventionen, ohneGeraet, isBereit);
  }, [
    isBereit,
    data?.zeitzone,
    data?.zeitdarstellung,
    data?.einheiten,
    data?.koordinatenformat,
    override,
    zeitGeraet,
    druckt,
    druckWahl,
  ]);

  return (
    <AnzeigeKonventionenContext.Provider value={wert}>
      {children}
    </AnzeigeKonventionenContext.Provider>
  );
}
