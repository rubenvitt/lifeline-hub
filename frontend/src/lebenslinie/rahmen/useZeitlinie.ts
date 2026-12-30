import { useQuery, useQueryClient, type Query, type QueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useEffect } from 'react';
import { angehaltenOhneStand, isNichtGeladen, zustandNachFreigabe } from '../../api/abrufZustand';
import { loadEtbTimeline } from '../../api/etb';
import { FRAME_QUERY } from '../../api/frameQuery';
import { ETB_FREI_GC_MS } from '../../api/queryClient';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinsatzAnzeige, EtbTimeline, ModulFreigaben } from '../../api/types';
import { freigabeVon, istSprungGesperrt } from '../../einsatz/modulRegistry';
import { markenPfad } from '../../fuehrung/naechsteMarken';
import { useNaechsteMarken } from '../../fuehrung/useNaechsteMarken';
import { HOECHSTLIEGEZEIT_MS } from '../../offline/lagebildStart';
import { aufServeruhr } from '../../offline/serveruhr';
import { useServeruhrVersatz } from '../../offline/useServeruhrVersatz';
import { istVerbindungsfehler } from '../../offline/verbindung';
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

/** Die jüngste Zählung im Cache: Zur vollen Stunde wechselt der Schlüssel, auch ohne Netz. */
const findVorige = (qc: QueryClient, einsatzId: number) =>
  qc
    .getQueryCache()
    .findAll({ queryKey: einsatzKeys.etbTimelines(einsatzId) })
    .filter((q) => q.state.data !== undefined)
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)[0] as
    Query<EtbTimeline> | undefined;

/**
 * Hebt nur auf, was die Linie noch zeigen kann, sonst käme jede Stunde ein Fach dazu: ohne eigene
 * Antwort die vorige Zählung, danach keine andere mehr, auch nicht die eines anderen Einsatzes.
 */
function useRaeumeAlte(einsatzId: number, isDa: boolean, von: string) {
  const qc = useQueryClient();
  useEffect(() => {
    const vorige = isDa ? undefined : findVorige(qc, einsatzId);
    const [bereich, , art] = einsatzKeys.etbTimelines(einsatzId);
    qc.removeQueries({
      queryKey: isDa ? [bereich] : einsatzKeys.etbTimelines(einsatzId),
      predicate: (q) => q.queryKey[2] === art && q !== vorige && q.getObserversCount() === 0,
    });
  }, [qc, einsatzId, isDa, von]);
}

/** Zählungen verlassener Einsätze, die noch weg müssen. */
const verlassene = new WeakMap<QueryClient, Map<number, ReturnType<typeof setTimeout>>>();

/**
 * Für den Rahmen, nicht für die Linie: Solange er steht, bleibt die Zählung, auch auf einer Seite ohne
 * Linie. Wer den Einsatz verlässt, braucht sie höchstens noch so lange wie jedes andere Ergebnis des
 * Tagebuchs. Ihre eigene Liegezeit (`gcTime`) lässt sich nachträglich nicht kürzen.
 */
export function useRaeumeVerlassene(einsatzId: number) {
  const qc = useQueryClient();
  useEffect(() => {
    const fristen = verlassene.get(qc) ?? new Map<number, ReturnType<typeof setTimeout>>();
    verlassene.set(qc, fristen);
    clearTimeout(fristen.get(einsatzId));
    return () => {
      const raeumen = () => {
        fristen.delete(einsatzId);
        qc.removeQueries({ queryKey: einsatzKeys.etbTimelines(einsatzId), type: 'inactive' });
      };
      fristen.set(einsatzId, setTimeout(raeumen, ETB_FREI_GC_MS));
    };
  }, [qc, einsatzId]);
}

/** Einträge je fünf Minuten von `von` bis `bis`. */
export function useEintraege(
  einsatzId: number,
  { freigaben, isGescheitert }: LinienFreigaben,
  { gezaehltVon, gezaehltBis }: { gezaehltVon: number; gezaehltBis: number },
): Eintraege {
  const qc = useQueryClient();
  const { isAlt } = useAlarmeImRahmen();
  const versatz = useServeruhrVersatz();
  const frei = freigabeVon('etb', freigaben);
  const from = dayjs(gezaehltVon).toISOString();
  const to = dayjs(gezaehltBis).toISOString();
  const q = useQuery({
    ...FRAME_QUERY,
    queryKey: einsatzKeys.etbTimeline(einsatzId, from, to),
    queryFn: () => loadEtbTimeline(einsatzId, from, to),
    enabled: frei === true,
    // Ohne Netz zeigt die nächste Stunde diese Zählung, so lange wie jedes andere Lagebild.
    gcTime: HOECHSTLIEGEZEIT_MS,
  });
  useRaeumeAlte(einsatzId, q.data !== undefined, from);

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
  if (vorige) {
    const { data, status, ...stand } = vorige.state;
    const isVorigeAlt = isAlt({ ...stand, data, isError: status === 'error', isPending: false });
    return {
      zustand: 'da',
      daten: data,
      stand: isOhneNetz || isVorigeAlt ? aufServeruhr(stand.dataUpdatedAt, versatz) : undefined,
    };
  }
  if (zustand === 'gesperrt') return { zustand: 'nichtFrei' };
  return { zustand: zustand === 'laden' ? 'laedt' : 'nichtAbrufbar' };
}

/** Fristen, Termine und gesehene Alarme, und was darin fehlt. */
export function useLinienMarken(
  einsatz: EinsatzAnzeige,
  { freigaben, isGescheitert }: LinienFreigaben,
  jetzt: number,
): { marken: LinienMarke[]; fehlt: FehlendeQuelle[]; isLaden: boolean } {
  const { offen, isAlt } = useAlarmeImRahmen();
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
  // Ohne Internet abgeschaltet (LLH-2680) ist ein Zustand des Servers, kein Ausfall: kein Vermerk.
  const isWarnstandUnbekannt =
    !!warnungen &&
    warnungen.zustand !== 'kein_ort' &&
    warnungen.zustand !== 'abgeschaltet' &&
    !unwetterLage(warnungen, jetzt);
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
