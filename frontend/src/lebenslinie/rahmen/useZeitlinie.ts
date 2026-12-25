import {
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import dayjs from 'dayjs';
import {
  angehaltenOhneStand,
  isNichtGeladen,
  isStandVeraltet,
  zustandNachFreigabe,
} from '../../api/abrufZustand';
import { loadEtbTimeline } from '../../api/etb';
import { FRAME_QUERY } from '../../api/frameQuery';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinsatzAnzeige, EtbTimeline, ModulFreigaben } from '../../api/types';
import { freigabeVon, istSprungGesperrt } from '../../einsatz/modulRegistry';
import { markenPfad } from '../../fuehrung/naechsteMarken';
import { useNaechsteMarken } from '../../fuehrung/useNaechsteMarken';
import { useLiveUnterbrochen } from '../../live/liveStatusStore';
import { aufServeruhr } from '../../offline/serveruhr';
import { useServeruhrVersatz } from '../../offline/useServeruhrVersatz';
import { istVerbindungsfehler, useOhneVerbindung } from '../../offline/verbindung';
import { unwetterLage } from '../../wetter/unwetter';
import { useAlarmeImRahmen } from './AlarmeContext';
import {
  linienMarken,
  type EintraegeZustand,
  type FehlendeQuelle,
  type LinienMarke,
} from './zeitlinieKern';

/** Was die Linie von den Freigaben weiß. */
export interface LinienFreigaben {
  freigaben: ModulFreigaben | undefined;
  /** Sie sind nicht abrufbar: Dann fragt niemand, und alles daran ist unbekannt. */
  isGescheitert: boolean;
}

export interface Eintraege {
  zustand: EintraegeZustand;
  daten?: EtbTimeline;
  /** Von wann die Zählung ist (Serveruhr), wenn sie nicht aktuell ist. */
  stand?: number;
}

/** Ohne Netz oder Live-Strom kommt nichts Neues an: Dann ist jeder Stand alt. */
function useIsAlt() {
  const isOhneVerbindung = useOhneVerbindung();
  const isUnterbrochen = useLiveUnterbrochen();
  return (q: UseQueryResult) =>
    q.data !== undefined && (isOhneVerbindung || isUnterbrochen || isStandVeraltet(q));
}

/** Die Zählung der vorigen Stunde: Zur vollen Stunde wechselt der Schlüssel, auch ohne Netz. */
const findVorige = (qc: QueryClient, einsatzId: number) =>
  qc
    .getQueryCache()
    .findAll({ queryKey: einsatzKeys.etbTimeline(einsatzId, '', '').slice(0, 3) })
    .filter((q) => q.state.data !== undefined)
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)[0]?.state as
    { data: EtbTimeline; dataUpdatedAt: number } | undefined;

/** Einträge je fünf Minuten von `von` bis `bis`. */
export function useEintraege(
  einsatzId: number,
  { freigaben, isGescheitert }: LinienFreigaben,
  { gezaehltVon, gezaehltBis }: { gezaehltVon: number; gezaehltBis: number },
): Eintraege {
  const qc = useQueryClient();
  const isAlt = useIsAlt();
  const versatz = useServeruhrVersatz();
  const frei = freigabeVon('etb', freigaben);
  const from = dayjs(gezaehltVon).toISOString();
  const to = dayjs(gezaehltBis).toISOString();
  const q = useQuery({
    ...FRAME_QUERY,
    queryKey: einsatzKeys.etbTimeline(einsatzId, from, to),
    queryFn: () => loadEtbTimeline(einsatzId, from, to),
    enabled: frei === true,
  });

  if (frei === false)
    return { zustand: freigaben?.etb?.sichtbar === false ? 'ausgeblendet' : 'nichtFrei' };
  if (q.data !== undefined && !isNichtGeladen(q))
    return {
      zustand: 'da',
      daten: q.data,
      stand: isAlt(q) ? aufServeruhr(q.dataUpdatedAt, versatz) : undefined,
    };
  const zustand = zustandNachFreigabe(q, frei, isGescheitert);
  const isOhneNetz = angehaltenOhneStand(q) || (q.isError && istVerbindungsfehler(q.error));
  const vorige =
    frei && (zustand === 'laden' || isOhneNetz) ? findVorige(qc, einsatzId) : undefined;
  if (vorige)
    return {
      zustand: 'da',
      daten: vorige.data,
      stand: isOhneNetz ? aufServeruhr(vorige.dataUpdatedAt, versatz) : undefined,
    };
  if (zustand === 'gesperrt') return { zustand: 'nichtFrei' };
  return { zustand: zustand === 'laden' ? 'laedt' : 'nichtAbrufbar' };
}

/** Fristen, Termine und gesehene Alarme, und was darin fehlt. */
export function useLinienMarken(
  einsatz: EinsatzAnzeige,
  { freigaben, isGescheitert }: LinienFreigaben,
  jetzt: number,
): { marken: LinienMarke[]; fehlt: FehlendeQuelle[]; isLaden: boolean } {
  const { offen } = useAlarmeImRahmen();
  const isAlt = useIsAlt();
  const { auswahl, quellen, frei } = useNaechsteMarken({
    einsatzId: einsatz.id,
    freigaben,
    naechsteLagebesprechung: einsatz.naechste_lagebesprechung_at,
    jetzt,
    extra: FRAME_QUERY,
    max: Infinity,
  });
  const ziel = {
    wetterPegelFrei: frei.wetter,
    lagebesprechungGesperrt: istSprungGesperrt('lagebesprechung', freigaben),
  };
  const marken = linienMarken(auswahl.marken, offen, jetzt, (m) => markenPfad(einsatz.id, m, ziel));

  const warnungen = quellen.wetter.data?.warnungen;
  // Die Antwort kam, aber die Quelle dahinter ist ausgefallen: Ob ein Unwetter kommt, weiß niemand.
  const isWarnstandUnbekannt =
    !!warnungen && warnungen.zustand !== 'kein_ort' && !unwetterLage(warnungen, jetzt);
  const zustaende = (
    [
      ['Aufträge', quellen.auftraege, 'auftraege'],
      ['Erinnerungen', quellen.erinnerungen, 'erinnerungen'],
      ['Ablösungen', quellen.abloesungen, 'abloesung'],
      ['Unwetter', quellen.wetter, 'wetter-pegel'],
      ['Pegel', quellen.pegel, null],
      ['Programmpunkte', quellen.programm, null],
    ] as const
  )
    // Was ausgeblendet ist, gibt es für niemanden: Es fehlt nicht.
    .filter(([, , modul]) => !modul || freigaben?.[modul]?.sichtbar !== false)
    .map(([name, q, modul]) => {
      const zustand = zustandNachFreigabe(
        q,
        modul ? freigabeVon(modul, freigaben) : true,
        isGescheitert,
      );
      return { name, zustand, isAlt: zustand === 'daten' && isAlt(q) };
    });
  return {
    marken,
    isLaden: zustaende.some((q) => q.zustand === 'laden'),
    fehlt: zustaende.flatMap(({ name, zustand, isAlt }): FehlendeQuelle[] => {
      if (zustand === 'gesperrt') return [{ name, grund: 'nichtFrei' }];
      if (zustand === 'fehler' || (name === 'Unwetter' && isWarnstandUnbekannt))
        return [{ name, grund: 'nichtAbrufbar' }];
      return isAlt ? [{ name, grund: 'nichtAktuell' }] : [];
    }),
  };
}
