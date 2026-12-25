import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { isNichtGeladen, isStandVeraltet } from '../../api/abrufZustand';
import { FRAME_QUERY } from '../../api/frameQuery';
import { einsatzKeys } from '../../api/queryKeys';
import type {
  BenachrichtigungAnzeige,
  TakeoverReference,
  UebernahmeAnzeige,
} from '../../api/types';
import {
  extendUebernahme,
  loadUebernahmen,
  returnUebernahme,
  startUebernahme,
  type NOCH_DRAN_MINUTEN,
} from '../../api/uebernahmen';
import { useAlarmZone, type ZonenEintrag } from '../../alarm/alarmZoneSpeicher';
import { vergissQuittiert } from '../../alarm/benachrichtigungGedaechtnis';
import { ungeseheneIds, useOffeneAlarme } from '../../alarm/offeneAlarme';
import { useQuittiereNachNutzer } from '../../alarm/useBenachrichtigungen';
import { alsZeitpunkt } from '../../anzeige/zeitEingabe';
import { useMinutenTakt } from '../../components/useMinutenTakt';
import { useLiveUnterbrochen } from '../../live/liveStatusStore';
import { serverJetztMs } from '../../offline/serveruhr';
import { useOhneVerbindung } from '../../offline/verbindung';

export interface Uebernahme {
  /** Je Sache eine; ein gebündelter Wechsel hat mehrere. */
  ids: number[];
  stelle: string;
  seit: string;
  bis: string;
  meine: boolean;
}

/** Ein offener Alarm. Gesehen ist nicht erledigt: Offen bleibt er, bis die Sache vorbei ist. */
export interface Alarm {
  id: string;
  text: string;
  seit: string;
  pfad: string;
  /** Der Name der Art. Mehrere derselben Art lassen sich zusammen zeigen. */
  art: string;
  gesehenAt?: string;
  /** Eine Übernahme lief ab: Seither ruft er wieder. */
  wiederSeit?: string;
  uebernahme?: Uebernahme;
  /** Was sich noch übernehmen lässt; leer bei Unwetter und „Führung ungültig“ (Plan F5). */
  frei: readonly TakeoverReference[];
  /** Woraus der Text samt Absender entsteht (`useHinweisText`); fehlt bei Unwetter. */
  hinweis?: BenachrichtigungAnzeige;
  /** Ruf dieses Tabs mit Ton und Meldung des Betriebssystems. */
  ruf?: ZonenEintrag;
  ungeseheneIds: readonly number[];
}

export type AlarmZustand = 'laedt' | 'nichtGeladen' | 'alt' | 'aktuell';

export interface Alarme {
  /** Alle offenen, zuerst die ohne Bearbeiter, darin der älteste. */
  offen: readonly Alarm[];
  ungesehen: readonly Alarm[];
  /** Alle offenen, auch über der Obergrenze der Abfrage. */
  zahl: number;
  /**
   * Nur bei `aktuell` heißt eine leere Liste „kein Alarm“. Ohne Verbindung oder
   * Live-Strom kommt kein neuer an, dann ist jeder Stand `alt`.
   */
  zustand: AlarmZustand;
  /** Wann die Liste zuletzt kam (Geräteuhr), 0 ohne Stand. */
  standUm: number;
  reload: () => void;
}

function uebernahmeVon(
  bezuege: readonly TakeoverReference[],
  laufend: readonly UebernahmeAnzeige[],
): Pick<Alarm, 'uebernahme' | 'frei'> {
  const von = (b: TakeoverReference) =>
    laufend.find((u) => u.reference_type === b.reference_type && u.reference_id === b.reference_id);
  const frei = bezuege.filter((b) => !von(b));
  const alle = bezuege.flatMap((b) => von(b) ?? []);
  if (alle.length === 0 || frei.length > 0) return { frei };
  return {
    frei,
    uebernahme: {
      ids: alle.map((u) => u.id),
      stelle: [...new Set(alle.map((u) => u.role))].join(', '),
      seit: alle.map((u) => u.since).sort()[0],
      bis: alle.map((u) => u.until).sort()[0],
      meine: alle.every((u) => u.mine),
    },
  };
}

/**
 * Die offenen Alarme dieses Kontos (Spec, Regeln 20 bis 22): die Liste des Servers mit den laufenden
 * Übernahmen, dazu, was nur dieser Tab kennt: die Unwetterwarnung und ein Ruf, den die Liste noch
 * nicht nennt. Kennt ihn auch die nächste nicht, ist er erledigt.
 *
 * Eine Übernahme gilt nur bis zu ihrem Ende nach der Uhr des Servers, auch ohne Netz: Danach hat der
 * Alarm wieder niemanden.
 */
export function useAlarme(einsatzId: number): Alarme {
  const qc = useQueryClient();
  const liste = useOffeneAlarme(einsatzId);
  const uebernahmen = useQuery({
    ...FRAME_QUERY,
    queryKey: einsatzKeys.uebernahmen(einsatzId),
    queryFn: () => loadUebernahmen(einsatzId),
  });
  useMinutenTakt();
  const jetzt = serverJetztMs();
  const isGetrennt = [useOhneVerbindung(), useLiveUnterbrochen()].includes(true);
  const { eintraege } = useAlarmZone();

  const isOhneListe = isNichtGeladen(liste);
  const daten = isOhneListe ? undefined : liste.data;
  const laufend = (uebernahmen.data ?? []).filter(
    (u) => (alsZeitpunkt(u.until)?.valueOf() ?? 0) > jetzt,
  );
  const rufe = eintraege.filter((e) => e.stufe === 'alarm');

  const vomServer = (daten?.entries ?? []).map((a): Alarm => {
    const n = a.notification;
    const neu = ungeseheneIds(a);
    return {
      id: `${n.bezug_typ}-${n.bezug_id}`,
      text: n.titel,
      seit: n.erstellt_at,
      pfad: n.pfad,
      art: n.titel,
      gesehenAt: neu.length > 0 ? undefined : (n.quittiert_at ?? undefined),
      wiederSeit: neu.length > 0 ? (n.gerufen_at ?? undefined) : undefined,
      hinweis: n,
      ruf: rufe.find(
        (e) =>
          e.benachrichtigungId === n.id || a.older_unseen_ids.includes(e.benachrichtigungId ?? -1),
      ),
      ungeseheneIds: neu,
      ...uebernahmeVon(a.takeover_references, laufend),
    };
  });

  const bekannt = new Set(vomServer.map((a) => a.ruf?.schluessel));
  const offeneRufe = rufe.filter((e) => !bekannt.has(e.schluessel));
  // Jünger als die Liste, oder es gibt keine: Sie kann ihn noch nicht kennen.
  const jung = offeneRufe.filter(
    (e) => e.benachrichtigungId !== undefined && (!daten || e.gemeldetUm > liste.dataUpdatedAt),
  );
  const nurHier = offeneRufe
    .filter((e) => e.benachrichtigungId === undefined || jung.includes(e))
    .map((e): Alarm => ({
      id: e.schluessel,
      text: e.beschreibung ? `${e.titel}: ${e.beschreibung}` : e.titel,
      seit: e.seit,
      pfad: e.pfad,
      art: e.name,
      frei: [],
      ruf: e,
      ungeseheneIds: e.benachrichtigungId === undefined ? [] : [e.benachrichtigungId],
    }));

  const fehlt = jung.map((e) => e.schluessel).join();
  useEffect(() => {
    if (fehlt) void qc.invalidateQueries({ queryKey: einsatzKeys.alarme(einsatzId) });
  }, [fehlt, qc, einsatzId]);

  const offen = [...vomServer, ...nurHier].sort(
    (a, b) =>
      Number(!!a.uebernahme) - Number(!!b.uebernahme) ||
      a.seit.localeCompare(b.seit) ||
      a.id.localeCompare(b.id),
  );
  return {
    offen,
    ungesehen: offen.filter((a) => !a.gesehenAt),
    zahl: (daten?.total ?? 0) + nurHier.length,
    zustand: isOhneListe
      ? 'nichtGeladen'
      : !daten
        ? 'laedt'
        : isGetrennt || isStandVeraltet(liste)
          ? 'alt'
          : 'aktuell',
    standUm: daten ? liste.dataUpdatedAt : 0,
    reload: () => {
      void liste.refetch();
      void uebernahmen.refetch();
    },
  };
}

/** Was sich mit einem Alarm tun lässt. Übernehmen, Verlängern und Zurückgeben brauchen Netz. */
export function useAlarmHandlungen(einsatzId: number) {
  const qc = useQueryClient();
  const quittiere = useQuittiereNachNutzer(einsatzId);

  /** Leert nur die Zeile; der Alarm bleibt offen, solange ihn jemand übernehmen kann. */
  const see = ({ ruf, ungeseheneIds }: Alarm) => {
    // Der Server nennt sie ungesehen: Eine Quittung, die dieser Tab sich gemerkt hat, ist überholt.
    ungeseheneIds.forEach(vergissQuittiert);
    // Schließt auch die Meldung des Betriebssystems.
    if (ruf) (ruf.gelesen ?? ruf.ausblenden)();
    ungeseheneIds.forEach(quittiere);
  };
  const reload = () =>
    Promise.all(
      [einsatzKeys.uebernahmen(einsatzId), einsatzKeys.alarme(einsatzId)].map((queryKey) =>
        qc.invalidateQueries({ queryKey }),
      ),
    );
  /** Der Reihe nach und alle, auch wenn eine scheitert; der erste Fehler kommt am Ende. */
  const send = async <T>(teile: readonly T[], sende: (teil: T) => Promise<unknown>) => {
    const fehler: unknown[] = [];
    for (const teil of teile) await sende(teil).catch((e: unknown) => fehler.push(e));
    // Auch nach einem Fehler: Dann steht da, wer schneller war.
    await reload();
    if (fehler.length > 0) throw fehler[0];
  };

  return {
    see,
    take: async (alarm: Alarm) => {
      await send(alarm.frei, (bezug) => startUebernahme(einsatzId, bezug));
      see(alarm);
    },
    extend: ({ ids }: Uebernahme, minuten: (typeof NOCH_DRAN_MINUTEN)[number]) =>
      send(ids, (id) => extendUebernahme(einsatzId, id, minuten)),
    giveBack: ({ ids }: Uebernahme) => send(ids, (id) => returnUebernahme(einsatzId, id)),
  };
}
