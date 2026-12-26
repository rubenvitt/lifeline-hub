import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useMemo } from 'react';
import { listeAbloesungen } from '../api/abloesungen';
import { geladeneDaten } from '../api/abrufZustand';
import { listeAuftraege } from '../api/auftraege';
import { listeOffeneErinnerungen } from '../api/erinnerungen';
import type { FRAME_QUERY } from '../api/frameQuery';
import { pegelAbfrage } from '../api/pegel';
import { ladeProgrammpunkte } from '../api/programmpunkte';
import { einsatzKeys } from '../api/queryKeys';
import type { ModulFreigaben } from '../api/types';
import { wetterAbfrage } from '../api/wetter';
import { istKeyFreigegeben } from '../einsatz/modulRegistry';
import { darfZaehlerZeigen } from '../einsatz/useModulZaehler';
import { unwetterLage } from '../wetter/unwetter';
import { naechsteMarken } from './naechsteMarken';

interface NaechsteMarkenOptions {
  einsatzId: number;
  /** `undefined`, solange sie laden: Dann fragt keine Liste, die an einem Modul hängt. */
  freigaben: ModulFreigaben | undefined;
  naechsteLagebesprechung: string | null | undefined;
  /** Die Uhr des Aufrufers in Millisekunden, damit die Marken mit seiner Anzeige gehen. */
  jetzt: number;
  /** `FRAME_QUERY`, wenn der Rahmen fragt und nicht eine Seite. */
  extra?: typeof FRAME_QUERY;
  /** Wie viele Marken höchstens; ohne Angabe so viele, wie das Seitenfeld trägt. */
  max?: number;
}

/** Die Fächer, aus denen die Marken kommen. */
export const naechsteMarkenKeys = (einsatzId: number) => [
  einsatzKeys.programmpunkte(einsatzId),
  einsatzKeys.auftraege(einsatzId),
  einsatzKeys.erinnerungenPhase(einsatzId, 'offen'),
  einsatzKeys.abloesungListe(einsatzId, 'laufend'),
  einsatzKeys.pegel(einsatzId),
  einsatzKeys.wetter(einsatzId),
];

/**
 * Die nächsten Marken samt den Abfragen, aus denen sie kommen, in denselben Fächern wie die
 * Modulseiten. Was die Freigaben nicht decken, wird nicht abgefragt und fehlt in den Marken; welche
 * Quelle fehlt, liest der Aufrufer an `quellen`.
 */
export function useNaechsteMarken({
  einsatzId,
  freigaben,
  naechsteLagebesprechung,
  jetzt,
  extra,
  max,
}: NaechsteMarkenOptions) {
  const isAuftraegeFrei = istKeyFreigegeben('auftraege', freigaben);
  const isErinnerungenFrei = istKeyFreigegeben('erinnerungen', freigaben);
  const isMeldungenFrei = istKeyFreigegeben('meldungen', freigaben);
  // Ablösungsmarken nur, wenn das Modul sichtbar und frei ist — sonst 403 und ein Seitenkanal über
  // ausgeblendete Daten (dieselbe Prüfung wie `darfZaehlerZeigen`).
  const isAbloesungFrei = darfZaehlerZeigen('abloesung', freigaben);
  // Unwettermarken nur bei freiem Modul — sonst 403 und ein Seitenkanal (LFH-663).
  const isWetterFrei = istKeyFreigegeben('wetter-pegel', freigaben);

  // Programmpunkte der Veranstaltung (LLH-1570): kein Modul, wie der Einsatzkopf.
  const programm = useQuery({
    ...extra,
    queryKey: einsatzKeys.programmpunkte(einsatzId),
    queryFn: () => ladeProgrammpunkte(einsatzId),
  });
  const auftraege = useQuery({
    ...extra,
    queryKey: einsatzKeys.auftraege(einsatzId),
    queryFn: () => listeAuftraege(einsatzId),
    enabled: isAuftraegeFrei,
  });
  // Nur offene (LFH-940): die Marken zeigen nur offene Fälligkeiten. Dasselbe Fach wie die offene
  // Liste der Erinnerungsseite.
  const erinnerungen = useQuery({
    ...extra,
    queryKey: einsatzKeys.erinnerungenPhase(einsatzId, 'offen'),
    queryFn: () => listeOffeneErinnerungen(einsatzId),
    enabled: isErinnerungenFrei,
  });
  const abloesungen = useQuery({
    ...extra,
    queryKey: einsatzKeys.abloesungListe(einsatzId, 'laufend'),
    queryFn: () => listeAbloesungen(einsatzId, 'laufend'),
    enabled: isAbloesungFrei,
  });
  const pegel = useQuery({ ...pegelAbfrage(einsatzId), ...extra });
  const wetter = useQuery({ ...wetterAbfrage(einsatzId), ...extra, enabled: isWetterFrei });

  // Daten nur aus freien Quellen: der Cache eines gesperrten Moduls kann einen Altstand tragen.
  const auftragsListe = isAuftraegeFrei ? auftraege.data : undefined;
  const erinnerungsListe = isErinnerungenFrei ? erinnerungen.data : undefined;
  const abloesungsListe = isAbloesungFrei ? abloesungen.data : undefined;
  // Ein Wetterfehler macht die Marken NICHT zum Fehlerzustand: Ohne verwertbaren Stand fehlen nur
  // die Unwettermarken, wie Zähler und Hinweis auch (design.md D8).
  const warnungen = isWetterFrei ? geladeneDaten(wetter)?.warnungen : undefined;
  const auswahl = useMemo(
    () =>
      naechsteMarken(
        auftragsListe ?? [],
        erinnerungsListe ?? [],
        naechsteLagebesprechung,
        dayjs(jetzt),
        pegel.data ?? [],
        abloesungsListe ?? [],
        unwetterLage(warnungen, jetzt)?.angekuendigt ?? [],
        programm.data ?? [],
        { meldungenFrei: isMeldungenFrei, max },
      ),
    [
      auftragsListe,
      erinnerungsListe,
      naechsteLagebesprechung,
      jetzt,
      pegel.data,
      abloesungsListe,
      warnungen,
      programm.data,
      isMeldungenFrei,
      max,
    ],
  );

  return {
    auswahl,
    quellen: { programm, auftraege, erinnerungen, abloesungen, pegel, wetter },
    frei: {
      auftraege: isAuftraegeFrei,
      erinnerungen: isErinnerungenFrei,
      abloesungen: isAbloesungFrei,
      wetter: isWetterFrei,
    },
  };
}
