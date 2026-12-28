import {
  useQuery,
  useQueryClient,
  type Query,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { isNichtGeladen, isStandVeraltet } from '../../api/abrufZustand';
import { FRAME_QUERY } from '../../api/frameQuery';
import { einsatzKeys } from '../../api/queryKeys';
import { cancelAbruf } from '../../api/replaceDaten';
import type {
  BenachrichtigungAnzeige,
  ModulFreigaben,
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
import { BENACHRICHTIGUNG_ARTEN } from '../../alarm/benachrichtigungKatalog';
import { ungeseheneIds, useOffeneAlarme } from '../../alarm/offeneAlarme';
import { isNach, type Nummer } from '../../alarm/reihenfolge';
import { useQuittiereNachNutzer } from '../../alarm/useBenachrichtigungen';
import { alsBackendZeit, alsZeitpunkt } from '../../anzeige/zeitEingabe';
import { useMinutenTakt } from '../../components/useMinutenTakt';
import { naechsteMarkenKeys } from '../../fuehrung/useNaechsteMarken';
import { acquireEinsatzSammler, isRufquelle } from '../../live/liveInvalidierung';
import { useLiveUnterbrochen } from '../../live/liveStatusStore';
import { serverJetzt, serverJetztMs } from '../../offline/serveruhr';
import { useOhneVerbindung } from '../../offline/verbindung';
import { wetterPegelPfad } from '../../routing/deeplinks';
import { useOffenesUnwetter, useUnwetterGesehen } from '../../wetter/offeneUnwetter';
import type { Warnstand } from '../../wetter/warnstand';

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
  isGesehen: boolean;
  /** Wann; fehlt, wenn es dieses Gerät nicht weiß. */
  gesehenAt?: string;
  /** Eine Übernahme lief ab: Seither ruft er wieder. */
  wiederSeit?: string;
  uebernahme?: Uebernahme;
  /**
   * Die Übernahmen sind nicht abrufbar oder nicht aktuell: Niemand weiß, wer ihn hat. Dann gilt er als
   * einer ohne Bearbeiter, `uebernahme` fehlt, und `zuletzt` nennt den letzten bekannten Stand.
   */
  isBearbeiterUnbekannt: boolean;
  zuletzt?: Uebernahme;
  /** Worauf sich eine Übernahme bezieht; leer bei Unwetter und „Führung ungültig“ (Plan F5). */
  bezuege: readonly TakeoverReference[];
  /** Was davon noch niemand hat. */
  frei: readonly TakeoverReference[];
  /** Ein gemerktes Unwetter, dessen Warnstand gerade niemand kennt. */
  isWarnstandAlt?: boolean;
  /** Wodurch er endet, als Satzteil. */
  ende?: string;
  /** Woraus der Text samt Absender entsteht (`useHinweisText`); fehlt bei Unwetter. */
  hinweis?: BenachrichtigungAnzeige;
  /** Ruf dieses Tabs mit Ton und Meldung des Betriebssystems. */
  ruf?: ZonenEintrag;
  ungeseheneIds: readonly number[];
}

/** Die Unwetterwarnung am Einsatzort: ein Alarm, den der Browser erkennt. */
const UNWETTER = 'unwetter';

/** Wann der Server `erledigt_at` einträgt (`has_alarm_ursache_tx` der Fachmodule). */
const ENDE: Partial<Record<BenachrichtigungAnzeige['bezug_typ'], string>> = {
  meldung: 'endet, sobald die Meldung bestätigt oder erledigt ist',
  // Quittiert, vollzogen, zurückgezogen oder mit neuer Frist: Der Satz gilt für jeden Weg.
  auftrag: 'endet, sobald der Auftrag nicht mehr überfällig ist',
  // Abgelöst, abgebrochen, gelöscht oder verschoben.
  abloesung: 'endet, sobald die Ablösung nicht mehr fällig ist',
  schichtplan_wechsel: 'endet, sobald keine Ablösung mehr fällig ist',
  person: 'endet, sobald die Person nicht mehr vermisst ist',
};
const ENDET_MIT_GESEHEN = 'endet mit „Gesehen“';

export type AlarmZustand = 'laedt' | 'nichtGeladen' | 'alt' | 'warnstandUnbekannt' | 'aktuell';

/** Der Zustand einer aktuellen Liste nach dem Warnstand, ob ein Alarm offen ist oder nicht. */
const WARNSTAND_ZUSTAND = {
  laedt: 'laedt',
  unbekannt: 'warnstandUnbekannt',
  bekannt: 'aktuell',
  // Ohne Internet (LLH-2680) kein Dauerzeichen: Das Blatt sagt es (`isUnwetterAbgeschaltet`).
  abgeschaltet: 'aktuell',
} as const satisfies Record<Warnstand, AlarmZustand>;

export interface Alarme {
  /** Alle offenen, zuerst die ohne Bearbeiter, darin der älteste. */
  offen: readonly Alarm[];
  ungesehen: readonly Alarm[];
  /** Alle offenen, auch über der Obergrenze der Abfrage. */
  zahl: number;
  /**
   * Nur bei `aktuell` heißt eine leere Liste „kein Alarm“. Ohne Verbindung oder Live-Strom kommt kein
   * neuer an, dann ist jeder Stand `alt`, und nach der Rückkehr, bis die Antwort da ist. Ist die Liste
   * aktuell, aber nicht bekannt, ob ein Unwetter gilt, heißt er `laedt` oder `warnstandUnbekannt`.
   */
  zustand: AlarmZustand;
  /** Wann die Liste zuletzt kam (Geräteuhr), 0 ohne Stand. */
  standUm: number;
  /** Der Server läuft ohne Internet und bekommt keine Unwetterwarnungen (LLH-2680). */
  isUnwetterAbgeschaltet: boolean;
  /** Dieselbe Weiche für jede andere Abfrage des Rahmens, etwa die Eingänge. */
  isAlt: (abfrage: AbfrageStand) => boolean;
  reload: () => void;
}

export type AbfrageStand = Parameters<typeof isStandVeraltet>[0] & { dataUpdatedAt: number };

function uebernahmeVon(
  bezuege: readonly TakeoverReference[],
  laufend: readonly UebernahmeAnzeige[],
  isUnbekannt: boolean,
): Pick<Alarm, 'uebernahme' | 'zuletzt' | 'isBearbeiterUnbekannt' | 'bezuege' | 'frei'> {
  const von = (b: TakeoverReference) =>
    laufend.find((u) => u.reference_type === b.reference_type && u.reference_id === b.reference_id);
  const frei = bezuege.filter((b) => !von(b));
  const alle = bezuege.flatMap((b) => von(b) ?? []);
  const uebernahme =
    alle.length === 0 || frei.length > 0
      ? undefined
      : {
          ids: alle.map((u) => u.id),
          stelle: [...new Set(alle.map((u) => u.role))].join(', '),
          seit: alle.map((u) => u.since).sort()[0],
          bis: alle.map((u) => u.until).sort()[0],
          meine: alle.every((u) => u.mine),
        };
  if (!isUnbekannt || bezuege.length === 0)
    return { bezuege, frei, uebernahme, isBearbeiterUnbekannt: false };
  // Der Server weist ab, wer zu spät kommt: Bis dahin lässt sich alles übernehmen, was nicht zuletzt
  // meines war.
  return {
    bezuege,
    frei: uebernahme?.meine ? [] : bezuege,
    zuletzt: uebernahme,
    isBearbeiterUnbekannt: true,
  };
}

/**
 * Ob gerade ein neuer Alarm ankommen kann, und welche Stände von vor der letzten Rückkehr sind
 * (`undefined`, solange nie etwas fehlte). Gemerkt werden die Stände selbst, kein Zeitpunkt: Die Uhr
 * des Geräts lässt sich stellen. Die Rückkehr zählt am Live-Strom, nicht an der Erreichbarkeit: Die
 * hängt an jedem einzelnen Abruf, und solange der Strom steht, fehlt keine Nachricht.
 */
function useVerbindung(qc: QueryClient) {
  const isOhneVerbindung = useOhneVerbindung();
  const isUnterbrochen = useLiveUnterbrochen();
  const [strom, setStrom] = useState<{ isUnterbrochen: boolean; vorher?: ReadonlySet<number> }>({
    isUnterbrochen,
  });
  if (strom.isUnterbrochen !== isUnterbrochen) {
    const staende = qc.getQueryCache().getAll();
    setStrom({ isUnterbrochen, vorher: new Set(staende.map((q) => q.state.dataUpdatedAt)) });
  }
  return { isGetrennt: isOhneVerbindung || isUnterbrochen, ...strom };
}

/**
 * Fragt am Ende des Sammelfensters neu, zusammen mit dem Live-Strom: je Fach einmal, im verdeckten Tab
 * erst beim Zeigen. Was noch unterwegs ist, war vorher gefragt. Seine Antwort gälte nicht, und an einer
 * stummen Leitung käme sie nie; der Sammler wartete auf sie. Rückgabe: Aufräumen.
 *
 * Verdeckt fragt nur, woraus der Browser selbst einen Ruf erkennt. Dessen Abruf läuft weiter bis zum
 * Ende des Fensters: Seine Antwort darf rufen, und dazwischen fragte sonst niemand. Dann löst ihn ein
 * neuer ab, auch wenn inzwischen jemand den Tab zeigt.
 */
function frageNeu(qc: QueryClient, keys: readonly QueryKey[]): () => void {
  const sammler = acquireEinsatzSammler(qc);
  const cache = qc.getQueryCache();
  const isVerdeckt = document.visibilityState === 'hidden';
  // Das erste Laden läuft weiter: Ohne Stand ist jede Antwort besser als keine. Ebenso eine nächste
  // Seite, die jemand angefordert hat: Sie fragte sonst niemand mehr nach.
  const isVorher = ({ state }: Query) =>
    state.fetchStatus !== 'idle' && state.data !== undefined && !state.fetchMeta?.fetchMore;
  for (const queryKey of keys) {
    const vorher = cache.findAll({ queryKey, predicate: isVorher });
    if (isVerdeckt && isRufquelle(queryKey)) {
      const antworten = ({ state }: Query) => state.dataUpdateCount + state.errorUpdateCount;
      const alt = vorher.map((q) => ({ q, zahl: antworten(q) }));
      sammler.vormerken(queryKey, () =>
        alt.forEach(({ q, zahl }) => isVorher(q) && antworten(q) === zahl && cancelAbruf(q)),
      );
      continue;
    }
    vorher.forEach(cancelAbruf);
    // Auch was daneben im selben Bereich hängt: Der Strom merkt den ganzen vor (`['etb', 7]`), und der
    // Sammler wartete für alle darauf.
    const daneben = cache.findAll({ queryKey: queryKey.slice(0, 2), predicate: isVorher });
    for (const q of daneben) {
      cancelAbruf(q);
      sammler.vormerken(q.queryKey);
    }
    sammler.vormerken(queryKey);
  }
  return sammler.raeumen;
}

interface GemerkterRuf {
  ruf: ZonenEintrag;
  gesehenAt?: string;
}

/**
 * Rufe dieses Tabs, die die Antwort auf `frage` nicht kennen kann, auch die schon gesehenen: „Gesehen“
 * nimmt den Ruf aus der Zone, bevor der Server den Alarm genannt hat.
 */
function useRufeNachListe(
  einsatzId: number,
  rufe: readonly ZonenEintrag[],
  frage: Nummer | undefined,
): readonly GemerkterRuf[] {
  const [gemerkt, setGemerkt] = useState<readonly GemerkterRuf[]>([]);
  const isJung = (e: ZonenEintrag) =>
    e.einsatzId === einsatzId && e.benachrichtigungId !== undefined && !isNach(frage, e.nummer);
  const alt = gemerkt.filter(({ ruf }) => isJung(ruf));
  const neu = rufe.filter((e) => isJung(e) && !alt.some(({ ruf }) => ruf === e));
  const stand: GemerkterRuf[] = [
    ...alt
      .filter(({ ruf }) => !neu.some((e) => e.schluessel === ruf.schluessel))
      .map((g) =>
        g.gesehenAt || rufe.includes(g.ruf)
          ? g
          : { ...g, gesehenAt: alsBackendZeit(serverJetzt()) },
      ),
    ...neu.map((ruf) => ({ ruf })),
  ];
  if (stand.length !== gemerkt.length || stand.some((g, i) => g !== gemerkt[i])) setGemerkt(stand);
  return stand;
}

/**
 * Die offenen Alarme dieses Kontos (Spec, Regeln 20 bis 22): die Liste des Servers mit den laufenden
 * Übernahmen, dazu, was nur dieser Tab kennt: die Unwetterwarnung und ein Ruf, den die Liste noch
 * nicht nennt. Kennt ihn auch die nächste nicht, ist er erledigt. Rufe eines anderen Einsatzes zählen
 * nicht: Die Zone gehört dem Tab und trägt beim Wechsel noch die des vorigen.
 *
 * Eine Übernahme gilt nur bis zu ihrem Ende nach der Uhr des Servers und nur, solange ihr Stand
 * aktuell ist: Sonst hat der Alarm niemanden, von dem man wüsste.
 */
export function useAlarme(einsatzId: number, freigaben?: ModulFreigaben): Alarme {
  const qc = useQueryClient();
  const liste = useOffeneAlarme(einsatzId);
  const uebernahmen = useQuery({
    ...FRAME_QUERY,
    queryKey: einsatzKeys.uebernahmen(einsatzId),
    queryFn: () => loadUebernahmen(einsatzId),
  });
  useMinutenTakt();
  const jetzt = serverJetztMs();
  const { isGetrennt, isUnterbrochen, vorher } = useVerbindung(qc);
  const isAlt = (q: AbfrageStand) =>
    q.data !== undefined && (isGetrennt || isStandVeraltet(q) || !!vorher?.has(q.dataUpdatedAt));
  const { eintraege } = useAlarmZone();
  const {
    unwetter: wetter,
    warnstand,
    reload: reloadWetter,
  } = useOffenesUnwetter(einsatzId, freigaben, jetzt);

  // Was vor der Rückkehr geladen ist, kennt nicht, was währenddessen kam.
  useEffect(() => {
    if (isUnterbrochen || !vorher) return;
    return frageNeu(qc, [
      einsatzKeys.alarme(einsatzId),
      einsatzKeys.uebernahmen(einsatzId),
      einsatzKeys.benachrichtigungVerlauf(einsatzId),
      // Die Zeitlinie misst mit `isAlt` am selben Strom.
      einsatzKeys.etbTimelines(einsatzId),
      ...naechsteMarkenKeys(einsatzId),
    ]);
  }, [isUnterbrochen, vorher, qc, einsatzId]);

  const isOhneListe = isNichtGeladen(liste);
  const daten = isOhneListe ? undefined : liste.data;
  const zustand: AlarmZustand = isOhneListe
    ? 'nichtGeladen'
    : !daten
      ? 'laedt'
      : isAlt(liste)
        ? 'alt'
        : WARNSTAND_ZUSTAND[warnstand];
  const laufend = (uebernahmen.data ?? []).filter(
    (u) => (alsZeitpunkt(u.until)?.valueOf() ?? 0) > jetzt,
  );
  const isBearbeiterUnbekannt = isNichtGeladen(uebernahmen) || isAlt(uebernahmen);
  const rufe = eintraege.filter((e) => e.stufe === 'alarm' && e.einsatzId === einsatzId);

  const vomServer = (daten?.entries ?? []).map((a): Alarm => {
    const n = a.notification;
    const neu = ungeseheneIds(a);
    return {
      id: `${n.bezug_typ}-${n.bezug_id}`,
      text: n.titel,
      seit: n.erstellt_at,
      pfad: n.pfad,
      art: n.titel,
      isGesehen: neu.length === 0,
      gesehenAt: neu.length > 0 ? undefined : (n.quittiert_at ?? undefined),
      wiederSeit: neu.length > 0 ? (n.gerufen_at ?? undefined) : undefined,
      ende: a.ends_when_seen ? ENDET_MIT_GESEHEN : ENDE[n.bezug_typ],
      hinweis: n,
      ruf: rufe.find(
        (e) =>
          e.benachrichtigungId === n.id || a.older_unseen_ids.includes(e.benachrichtigungId ?? -1),
      ),
      ungeseheneIds: neu,
      ...uebernahmeVon(a.takeover_references, laufend, isBearbeiterUnbekannt),
    };
  });

  const bekannteIds = new Set(
    (daten?.entries ?? []).flatMap((a) => [a.notification.id, ...a.older_unseen_ids]),
  );
  const nachListe = useRufeNachListe(einsatzId, rufe, daten?.frage).filter(
    ({ ruf }) => !bekannteIds.has(ruf.benachrichtigungId!),
  );
  const nurHier = nachListe.map(({ ruf, gesehenAt }): Alarm => ({
    ...rufAlarm(ruf),
    isGesehen: !!gesehenAt,
    gesehenAt,
    ungeseheneIds: gesehenAt ? [] : [ruf.benachrichtigungId!],
  }));
  const rufWetter = rufe.filter((e) => e.benachrichtigungId === undefined).pop();
  const unwetter = rufWetter
    ? rufAlarm(rufWetter)
    : wetter && {
        ...OHNE_UEBERNAHME,
        text: wetter.text,
        seit: backendZeit(wetter.seitUm),
        pfad: wetterPegelPfad(einsatzId),
        art: BENACHRICHTIGUNG_ARTEN.unwetter.name,
        isGesehen: wetter.isGesehen,
        gesehenAt: wetter.gesehenUm === undefined ? undefined : backendZeit(wetter.gesehenUm),
      };
  if (unwetter)
    nurHier.push({
      ...unwetter,
      id: UNWETTER,
      isWarnstandAlt: warnstand !== 'bekannt',
      ende: wetter ? 'endet mit der Warnung' : ENDET_MIT_GESEHEN,
    });

  // Hängt auch an der Frage: Kam die Antwort auf eine ältere, wird noch einmal gefragt.
  const fehlt = nachListe.map(({ ruf }) => ruf.schluessel).join();
  const frage = daten?.frage;
  useEffect(() => {
    if (fehlt) return frageNeu(qc, [einsatzKeys.alarme(einsatzId)]);
  }, [fehlt, frage, qc, einsatzId]);

  const offen = [...vomServer, ...nurHier].sort(
    (a, b) =>
      Number(!!a.uebernahme) - Number(!!b.uebernahme) ||
      a.seit.localeCompare(b.seit) ||
      a.id.localeCompare(b.id),
  );
  const zahl = (daten?.total ?? 0) + nurHier.length;
  return {
    offen,
    ungesehen: offen.filter((a) => !a.isGesehen),
    zahl,
    zustand,
    standUm: daten ? liste.dataUpdatedAt : 0,
    isUnwetterAbgeschaltet: warnstand === 'abgeschaltet',
    isAlt,
    reload: () => {
      void liste.refetch();
      void uebernahmen.refetch();
      reloadWetter();
    },
  };
}

const backendZeit = (ms: number) => alsBackendZeit(dayjs(ms));

const OHNE_UEBERNAHME = {
  isBearbeiterUnbekannt: false,
  bezuege: [],
  frei: [],
  ungeseheneIds: [],
} satisfies Partial<Alarm>;

/** Ein Ruf der Zone als Alarm, solange ihn keine Liste nennt. */
function rufAlarm(ruf: ZonenEintrag): Alarm {
  return {
    ...OHNE_UEBERNAHME,
    id: ruf.schluessel,
    text: ruf.beschreibung ? `${ruf.titel}: ${ruf.beschreibung}` : ruf.titel,
    seit: ruf.seit,
    pfad: ruf.pfad,
    art: ruf.name,
    isGesehen: false,
    ruf,
  };
}

/** Was sich mit einem Alarm tun lässt. Übernehmen, Verlängern und Zurückgeben brauchen Netz. */
export function useAlarmHandlungen(einsatzId: number) {
  const qc = useQueryClient();
  const quittiere = useQuittiereNachNutzer(einsatzId);
  const seeUnwetter = useUnwetterGesehen(einsatzId);

  /** Leert nur die Zeile; der Alarm bleibt offen, bis seine Ursache weg ist (`ende`). */
  const see = ({ id, ruf, ungeseheneIds }: Alarm) => {
    // Der Server nennt sie ungesehen: Eine Quittung, die dieser Tab sich gemerkt hat, ist überholt.
    ungeseheneIds.forEach(vergissQuittiert);
    // Schließt auch die Meldung des Betriebssystems.
    if (ruf) (ruf.gelesen ?? ruf.ausblenden)();
    if (id === UNWETTER) seeUnwetter();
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
