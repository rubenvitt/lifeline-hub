import type { Dayjs } from 'dayjs';
import { einstufungOf } from '../../abloesung/einstufung';
import { registrierAnzeige } from '../../api/einsatzPerson';
import type {
  Abloesung,
  Auftrag,
  Erinnerung,
  Meldung,
  Nachforderung,
  Person,
  TakeoverReference,
  UebernahmeAnzeige,
} from '../../api/types';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { bezugTraeger, isFaelligUngetragen } from '../../erinnerung/amBezug';
import {
  ALARM_FOLGE,
  ALARM_ROLLE,
  type AlarmArt,
  type AlarmEintrag,
  type AlarmZeilenInhalt,
  type QuellStand,
} from '../../lage/alarmZeile';
import {
  hasGeltendenAuftrag,
  isBestaetigungUeberfaellig,
  isDringendOffen,
  isSofortOffen,
  isUnbearbeitet,
  istAlarmiert,
  isVergeben,
} from '../../meldungen/meldungKennzahlen';
import { istSofort } from '../../meldungen/meldungKorrekturKern';
import { adressatText, nachforderungName } from '../../nachforderungen/nachforderungName';
import {
  istOffen as isNachforderungOffen,
  istUeberfaellig,
} from '../../nachforderungen/nachforderungStufen';
import {
  auftragFuerMich,
  erinnerungFuerMich,
  meldungFuerMich,
  nachforderungFuerMich,
  type MeineStelle,
  type VorgangsSicht,
} from '../../pages/fuehrung/offeneVorgaenge';
import {
  isAltDringend,
  isOffen,
  isQuittungUeberfaellig,
  isVollzugUeberfaellig,
} from '../auftraege/schritt';
import { auftragName, joinNamen } from '../auftraege/zeilenText';
import { betroffenWeg } from '../kraefte/useRueckwege';
import { getBearbeiter, toBearbeiter, type Bearbeiter } from '../meldungen/naechsterSchritt';

/** Die Arten der Alarmzeile und was nur der Überblick nennt. */
export type SacheArt =
  | AlarmArt
  | 'abloesung'
  | 'ohne_quittung'
  | 'ohne_schicht'
  | 'neu'
  | 'ohne_bearbeiter'
  | 'bearbeitet'
  | 'laeuft'
  | 'unterwegs';

/** Wovon eine Zeile handelt; `mehrere` sind eine Menge, die ihr Modul zeigt. */
export type SacheDing =
  | { typ: 'meldung'; meldung: Meldung }
  | { typ: 'auftrag'; auftrag: Auftrag }
  | { typ: 'nachforderung'; nachforderung: Nachforderung }
  | { typ: 'erinnerung'; erinnerung: Erinnerung }
  | { typ: 'abloesung'; abloesung: Abloesung }
  | { typ: 'person'; person: Person }
  | { typ: 'mehrere'; bezug: readonly number[] };

export interface Sache {
  /** Bleibt gleich, solange es dieselbe Sache ist: `meldung-12`, gebündelt die Art. */
  key: string;
  art: SacheArt;
  stand: 'handeln' | 'beachten' | 'ruhig';
  /** Der Zustand als Wort; leer, wo der Satz ihn schon sagt. */
  wort: string;
  satz: string;
  dazu: string;
  /** Zeit vom Server; `null`, wo es keine gibt. */
  seit: string | null;
  ding: SacheDing;
  /** Nur die Zahl der Alarmzeile: Kommt die Liste, lösen ihre Zeilen sie ab. */
  isVorlaeufig?: boolean;
  /** Worauf sich „Ich übernehme das“ bezieht. Mehr Arten kennt der Server nicht (LLH-2814). */
  bezug?: TakeoverReference;
  /** `uebernahme` fehlt, wenn jemand sie ohne laufende Übernahme bearbeitet. */
  bearbeiter?: Bearbeiter & { uebernahme?: UebernahmeAnzeige };
}

/** `undefined`: nicht geladen. `null`: für die Person nicht freigegeben. */
type Liste<T> = readonly T[] | null | undefined;

export interface SachenEingabe {
  alarme: readonly AlarmEintrag[];
  /** Was der Server zählt, je Art; fehlt, was er nicht sagt. */
  zaehler: Partial<Record<AlarmArt, number>>;
  listen: {
    meldungen?: Liste<Meldung>;
    auftraege?: Liste<Auftrag>;
    nachforderungen?: Liste<Nachforderung>;
    erinnerungen?: Liste<Erinnerung>;
    abloesungen?: Liste<Abloesung>;
    personen?: Liste<Person>;
    abschnitte?: Liste<{ id: number; name: string }>;
    ohneSchicht?: number | null;
  };
  /** `undefined`, wenn niemand weiß, wer was hat: Dann gilt alles als offen. */
  uebernahmen: readonly UebernahmeAnzeige[] | undefined;
  sicht: VorgangsSicht;
  stelle: MeineStelle;
  /** Die Uhr des Servers. */
  jetzt: Dayjs;
}

const ausAlarm = Object.fromEntries(
  ALARM_FOLGE.map((art) => [art, ALARM_ROLLE[art] === 'alarm' ? 'handeln' : 'beachten']),
) as Record<AlarmArt, 'handeln' | 'beachten'>;

/**
 * Die Farbe je Art. Der Ausfall ist hier gelb wie auf der neuen Kräfteseite: Die Kraft ist schon weg, rot
 * ist erst die Folge daraus. Lagebild und Lagemonitor zeigen ihn weiter rot (`ALARM_ROLLE`).
 */
export const STAND_JE_ART: Record<SacheArt, Sache['stand']> = {
  ...ausAlarm,
  ausfall: 'beachten',
  abloesung: 'handeln',
  ohne_quittung: 'beachten',
  ohne_schicht: 'beachten',
  neu: 'ruhig',
  ohne_bearbeiter: 'ruhig',
  bearbeitet: 'ruhig',
  laeuft: 'ruhig',
  unterwegs: 'ruhig',
};

const FOLGE: readonly SacheArt[] = [
  ...ALARM_FOLGE,
  'abloesung',
  'ohne_quittung',
  'ohne_schicht',
  'neu',
  'ohne_bearbeiter',
  'bearbeitet',
  'laeuft',
  'unterwegs',
];
const RANG = { handeln: 0, beachten: 1, ruhig: 2 } as const;

/** So heißt, was der Zähler kennt und die Liste noch nicht. */
const REST: Partial<Record<AlarmArt, readonly [eins: string, viele: string]>> = {
  sofort: ['weitere Sofortmeldung', 'weitere Sofortmeldungen'],
  bestaetigung: ['weitere überfällige Bestätigung', 'weitere überfällige Bestätigungen'],
  dringend: ['weitere dringende Meldung', 'weitere dringende Meldungen'],
  auftrag: ['weiterer überfälliger Auftrag', 'weitere überfällige Aufträge'],
  nachforderung: ['weitere überfällige Nachforderung', 'weitere überfällige Nachforderungen'],
  erinnerung: ['weitere fällige Erinnerung', 'weitere fällige Erinnerungen'],
};

/** Mehr Vermisste werden eine Zeile. */
const VERMISSTE_EINZELN = 3;

const anzahl = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;
const fruehestes = (zeiten: readonly (string | null | undefined)[]): string | null =>
  zeiten.reduce<string | null>((a, b) => (b && (a === null || b < a) ? b : a), null);

/** Ohne Zeit zuletzt. Zeiten vom Server sind gleich lang und ordnen sich als Text. */
function compareZeit(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  return b === null || a < b ? -1 : 1;
}

function compareSachen(a: Sache, b: Sache): number {
  return (
    RANG[a.stand] - RANG[b.stand] ||
    FOLGE.indexOf(a.art) - FOLGE.indexOf(b.art) ||
    compareZeit(a.seit, b.seit) ||
    a.key.localeCompare(b.key)
  );
}

/**
 * Was jemand tun muss und wer sich schon kümmert. Was einzeln geht, kommt aus den Listen; die Summe der
 * Alarmzeile steht da, wo eine Liste fehlt oder der Zähler mehr kennt. So fehlt kein Alarm, den die
 * anderen Übersichten zeigen.
 */
export function buildSachen({
  alarme,
  zaehler,
  listen,
  uebernahmen,
  sicht,
  stelle,
  jetzt,
}: SachenEingabe): { offen: Sache[]; inArbeit: Sache[] } {
  const um = alsBackendZeit(jetzt);
  const date = jetzt.toDate();
  const offen: Sache[] = [];
  const inArbeit: Sache[] = [];

  const findUebernahme = (bezug: TakeoverReference) =>
    uebernahmen?.find(
      (u) =>
        u.reference_type === bezug.reference_type &&
        u.reference_id === bezug.reference_id &&
        u.until > um,
    );
  const add = (
    sache: Omit<Sache, 'stand' | 'bearbeiter'>,
    /** Jemand hat sie, auch ohne Übernahme. */
    { bearbeiter, isVergeben = false }: { bearbeiter?: Bearbeiter; isVergeben?: boolean } = {},
  ) => {
    const u = sache.bezug && findUebernahme(sache.bezug);
    const wer = u ? { ...toBearbeiter(u), uebernahme: u } : bearbeiter;
    (wer || isVergeben ? inArbeit : offen).push({
      ...sache,
      stand: STAND_JE_ART[sache.art],
      bearbeiter: wer,
    });
  };
  const addMehrere = (
    art: SacheArt,
    satz: string,
    teil: Partial<Pick<Sache, 'dazu' | 'seit' | 'wort' | 'isVorlaeufig'>> & {
      bezug?: readonly number[];
    } = {},
    isVergeben = false,
  ) => {
    const { bezug = [], ...rest } = teil;
    add(
      {
        key: art,
        art,
        wort: '',
        satz,
        dazu: '',
        seit: null,
        ...rest,
        ding: { typ: 'mehrere', bezug },
      },
      { isVergeben },
    );
  };
  const meine = <T>(liste: readonly T[], isMeins: (t: T, s: MeineStelle) => boolean) =>
    sicht === 'meine' ? liste.filter((t) => isMeins(t, stelle)) : liste;
  /** Rotes, das an keine Stelle geht, geht alle an. */
  const meineRoten = <T>(
    liste: readonly T[],
    isMeins: (t: T, s: MeineStelle) => boolean,
    hasStelle: (t: T) => boolean,
  ) => meine(liste, (t, s) => isMeins(t, s) || !hasStelle(t));
  /**
   * Die Summe der Alarmzeile, soweit die Liste sie nicht zeigt. An welche Stelle der Rest geht, weiß
   * niemand: In „meine Stelle“ steht deshalb nur der rote da.
   */
  const addRest = (art: AlarmArt, gezeigt: number | null) => {
    const eintrag = alarme.find((a) => a.art === art);
    if (gezeigt === null) {
      if (eintrag) addMehrere(art, eintrag.voll, { bezug: eintrag.bezug, isVorlaeufig: true });
      return;
    }
    const rest = (zaehler[art] ?? 0) - gezeigt;
    const name = REST[art];
    if ((sicht === 'alle' || STAND_JE_ART[art] === 'handeln') && rest > 0 && name)
      addMehrere(art, `${anzahl(rest, ...name)}, noch nicht geladen`, { isVorlaeufig: true });
  };

  const { meldungen, auftraege, nachforderungen, erinnerungen, abloesungen, personen } = listen;

  if (meldungen) {
    // Dringend bleibt dringend, auch gelesen: Sonst verschwände sie, bevor sich jemand kümmert.
    const artVon = (m: Meldung) =>
      isBestaetigungUeberfaellig(m, date)
        ? 'bestaetigung'
        : istSofort(m)
          ? 'sofort'
          : m.prioritaet === 'dringend'
            ? 'dringend'
            : null;
    const offene = meldungen.filter((m) => m.ist_offen);
    const rote = offene.filter((m) => ['bestaetigung', 'sofort'].includes(artVon(m) ?? ''));
    const uebrige = meine(
      offene.filter((m) => !rote.includes(m)),
      meldungFuerMich,
    );
    const einzelne = [
      ...meineRoten(rote, meldungFuerMich, (m) => !!m.empfaenger_funktion),
      ...uebrige.filter(artVon),
    ];
    for (const m of einzelne) {
      const art = artVon(m)!;
      const bearbeiter = getBearbeiter(m, undefined, stelle.benutzerId ?? undefined) ?? undefined;
      const hasAuftrag = hasGeltendenAuftrag(m);
      add(
        {
          key: `meldung-${m.id}`,
          art,
          wort: { bestaetigung: 'Bestätigung überfällig', sofort: 'Sofort', dringend: 'Dringend' }[
            art
          ],
          satz: m.inhalt,
          dazu: [
            m.absender && `von ${m.absender}`,
            hasAuftrag && 'Auftrag erteilt',
            !bearbeiter &&
              !hasAuftrag &&
              (m.ist_bestaetigt
                ? 'bestätigt, niemand bearbeitet sie'
                : !isUnbearbeitet(m) && 'gelesen, niemand bearbeitet sie'),
          ]
            .filter(Boolean)
            .join(', '),
          seit: m.eingang_at,
          ding: { typ: 'meldung', meldung: m },
          bezug: { reference_type: 'meldung', reference_id: m.id },
        },
        { bearbeiter, isVergeben: hasAuftrag },
      );
    }
    const gewoehnliche = uebrige.filter((m) => !artVon(m));
    const hatJemand = (m: Meldung) =>
      isVergeben(m) || !!findUebernahme({ reference_type: 'meldung', reference_id: m.id });
    const neue = gewoehnliche.filter((m) => isUnbearbeitet(m) && !hatJemand(m));
    const liegende = gewoehnliche.filter((m) => !isUnbearbeitet(m) && !hatJemand(m));
    const vergebene = gewoehnliche.filter(hatJemand);
    if (liegende.length > 0)
      addMehrere(
        'ohne_bearbeiter',
        `${anzahl(liegende.length, 'Meldung', 'Meldungen')} gelesen, ohne Bearbeiter`,
        { seit: fruehestes(liegende.map((m) => m.eingang_at)) },
      );
    if (vergebene.length > 0)
      addMehrere(
        'bearbeitet',
        anzahl(vergebene.length, 'Meldung in Bearbeitung', 'Meldungen in Bearbeitung'),
        {},
        true,
      );
    if (neue.length > 0)
      addMehrere('neu', anzahl(neue.length, 'neue Meldung', 'neue Meldungen'), {
        seit: fruehestes(neue.map((m) => m.eingang_at)),
      });
  }
  const isImZaehler = {
    sofort: isSofortOffen,
    bestaetigung: istAlarmiert,
    dringend: isDringendOffen,
  };
  // Was sofort und überfällig ist, zählt der Server in beiden Arten.
  for (const art of ['sofort', 'bestaetigung', 'dringend'] as const)
    addRest(art, meldungen ? meldungen.filter(isImZaehler[art]).length : null);

  if (auftraege) {
    const offene = auftraege.filter(isOffen);
    const isSpaet = (a: Auftrag) => isQuittungUeberfaellig(a) || isVollzugUeberfaellig(a);
    for (const a of meineRoten(offene.filter(isSpaet), auftragFuerMich, (a) =>
      a.empfaenger.some((e) => e.funktion),
    ))
      add({
        key: `auftrag-${a.id}`,
        art: 'auftrag',
        wort: isQuittungUeberfaellig(a) ? 'Quittung überfällig' : 'Vollzug überfällig',
        satz: a.auftrag_text,
        dazu: [auftragName(a), joinNamen(a.empfaenger.map((e) => e.snap_anzeige.trim()))]
          .filter(Boolean)
          .join(', '),
        seit: (isQuittungUeberfaellig(a) ? a.frist_at : a.erledigungsfrist_at) ?? a.erteilt_at,
        ding: { typ: 'auftrag', auftrag: a },
        bezug: { reference_type: 'auftrag', reference_id: a.id },
      });
    const ruhige = meine(
      offene.filter((a) => !isSpaet(a)),
      auftragFuerMich,
    );
    const alte = ruhige.filter((a) => isAltDringend(a, date));
    if (alte.length > 0)
      addMehrere(
        'ohne_quittung',
        anzahl(alte.length, 'Auftrag ohne Quittung', 'Aufträge ohne Quittung'),
        {
          seit: fruehestes(alte.map((a) => a.erteilt_at)),
        },
      );
    const laufen = ruhige.length - alte.length;
    if (laufen > 0)
      addMehrere('laeuft', anzahl(laufen, 'Auftrag läuft', 'Aufträge laufen'), {}, true);
  }
  addRest(
    'auftrag',
    auftraege ? auftraege.filter((a) => isOffen(a) && a.ist_ueberfaellig).length : null,
  );

  const alleVermissten = personen?.filter((p) => p.status === 'vermisst');
  if (alleVermissten && alleVermissten.length > VERMISSTE_EINZELN)
    addMehrere('vermisst', `${alleVermissten.length} Personen werden vermisst`);
  else if (alleVermissten)
    for (const p of alleVermissten)
      add({
        key: betroffenWeg(p.id),
        art: 'vermisst',
        wort: 'Vermisst',
        // Ohne Namen: Die Seite steht oft offen im Raum.
        satz: `${registrierAnzeige(p.registrier_nr)} wird vermisst`,
        dazu: '',
        seit: p.erfasst_at,
        ding: { typ: 'person', person: p },
        bezug: { reference_type: 'person', reference_id: p.id },
      });
  else addRest('vermisst', null);

  const kritisch = alarme.find((a) => a.art === 'kritisch');
  const nameVon = new Map(listen.abschnitte?.map((a) => [a.id, a.name]));
  if (kritisch && kritisch.bezug.length > 0 && kritisch.bezug.every((id) => nameVon.has(id)))
    for (const id of kritisch.bezug)
      add({
        key: `abschnitt-${id}`,
        art: 'kritisch',
        wort: 'Kritisch',
        satz: `${nameVon.get(id)} ist kritisch`,
        dazu: '',
        seit: null,
        ding: { typ: 'mehrere', bezug: [id] },
      });
  else addRest('kritisch', null);

  for (const art of ['rueckmeldung', 'ausfall', 'zu_lang', 'ruhe_zu_kurz'] as const)
    addRest(art, null);

  if (nachforderungen) {
    const offene = meine(nachforderungen, nachforderungFuerMich).filter((n) =>
      isNachforderungOffen(n.status),
    );
    const spaete = offene.filter((n) => istUeberfaellig(n, jetzt.valueOf()));
    for (const n of spaete)
      add({
        key: `nachforderung-${n.id}`,
        art: 'nachforderung',
        wort: 'Überfällig',
        satz: `${nachforderungName(n)} nachgefordert`,
        dazu: `an ${adressatText(n)}`,
        seit: n.angefordert_at,
        ding: { typ: 'nachforderung', nachforderung: n },
      });
    const unterwegs = offene.length - spaete.length;
    if (unterwegs > 0)
      addMehrere(
        'unterwegs',
        anzahl(unterwegs, 'Nachforderung unterwegs', 'Nachforderungen unterwegs'),
        {},
        true,
      );
  }
  addRest(
    'nachforderung',
    nachforderungen
      ? nachforderungen.filter(
          (n) => isNachforderungOffen(n.status) && istUeberfaellig(n, jetzt.valueOf()),
        ).length
      : null,
  );

  const offeneIds = <T extends { id: number }>(liste: Liste<T>, isDa: (t: T) => boolean) =>
    liste ? liste.filter(isDa) : liste;
  const traegt = bezugTraeger({
    meldungen: offeneIds(meldungen, (m) => m.ist_offen),
    auftraege: offeneIds(auftraege, isOffen),
    abloesung: abloesungen !== null,
  });
  // Läuft eine Frist ab, während die Liste steht, gilt das sofort.
  const faellige = erinnerungen?.filter((e) =>
    isFaelligUngetragen({ ...e, ist_faellig: e.ist_faellig || e.faellig_at <= um }, traegt),
  );
  for (const e of meine(faellige ?? [], erinnerungFuerMich))
    add({
      key: `erinnerung-${e.id}`,
      art: 'erinnerung',
      wort: 'Fällig',
      satz: e.titel,
      dazu: e.empfaenger_anzeige ? `an ${e.empfaenger_anzeige}` : '',
      seit: e.faellig_at,
      ding: { typ: 'erinnerung', erinnerung: e },
    });
  addRest('erinnerung', faellige ? faellige.length : null);

  for (const a of abloesungen ?? [])
    if (a.status === 'laufend' && einstufungOf(a, jetzt) === 'ueberfaellig')
      add({
        key: `abloesung-${a.id}`,
        art: 'abloesung',
        wort: 'Ablösung überfällig',
        satz: a.einheit_name,
        dazu: a.abschnitt_name ?? '',
        seit: a.faellig_at,
        ding: { typ: 'abloesung', abloesung: a },
        bezug: { reference_type: 'abloesung', reference_id: a.id },
      });
  if (listen.ohneSchicht)
    addMehrere(
      'ohne_schicht',
      anzahl(listen.ohneSchicht, 'Einheit ohne Schicht', 'Einheiten ohne Schicht'),
    );

  return { offen: offen.sort(compareSachen), inArbeit: inArbeit.sort(compareSachen) };
}

/** Eine Quelle, die die Alarmzeile nicht kennt. */
export interface WeitereQuelle {
  name: string;
  zustand: QuellStand<unknown>['zustand'];
  veraltet?: boolean;
}

/** Ob eine leere Liste „nichts wartet“ heißt: nur, wenn jede erlaubte Quelle da und aktuell ist. */
export function buildRuhe(
  alarm: { stand: AlarmZeilenInhalt['stand']; fehlend: readonly string[] },
  weitere: readonly WeitereQuelle[],
): { isRuhig: boolean; fehlend: string[]; laedt: boolean } {
  const fehlend = [
    ...new Set([
      ...alarm.fehlend,
      ...weitere.filter((q) => q.zustand === 'fehler' || q.veraltet).map((q) => q.name),
    ]),
  ];
  const laedt = alarm.stand === 'laedt' || weitere.some((q) => q.zustand === 'laden');
  return { isRuhig: fehlend.length === 0 && !laedt, fehlend, laedt };
}
