import dayjs from 'dayjs';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import { uhrzeit, wanduhr, zeitKurz } from '../../anzeige/zeitDarstellung';
import { alsZeitpunkt, effektiveZone, tagInZone } from '../../anzeige/zeitEingabe';
import type { TakeoverReference } from '../../api/types';
import { ERINNERUNG_FAELLIG } from '../../erinnerung/erinnerungZustand';
import type { Marke, MarkenArt, MarkenTon } from '../../fuehrung/naechsteMarken';
import type { Alarm } from './useAlarme';
import type { Hand } from './useUmstaende';

/**
 * Die flache Zeitlinie, gerechnet: Ausschnitt, Balken, Marken, Wörter und der Satz zum Vorlesen.
 * Rein; Zeiten sind Millisekunden, Orte px. Gezeichnet wird in `Zeitlinie.tsx`.
 */

const STUNDE = 3_600_000;
/** Der Server zählt je fünf Minuten (`EtbTimeline.step_minutes`). */
const SCHRITT = 5 * 60_000;
/** Höhe eines Balkens je Eintrag und höchstens. */
const BALKEN = { jeEintrag: 3, hoechstens: 14 };
/** Halbe Breite eines Zeichens auf der Linie: So weit steht sein Wort über. */
const ZEICHEN = 5;
const LUECKE = 4;
/** Abstand des rechten Hinweises vom Wort eines Termins, vor dem er steht. */
const VOR_WORT = 12;

/**
 * Höhe der Linie, ihre Schrift (`--ll-t1`), das Ziel und wie weit Marken auseinander stehen: nie
 * enger, als ihr Ziel breit ist. An der Maus stoßen die Ziele aneinander, und ein Wort darf über das
 * nächste ragen; mit Hand und Handschuh bleibt jedes fremde Ziel frei (`isZielFrei`).
 */
export const MASSE = {
  maus: { hoehe: 48, schrift: 14, ziel: 36, abstand: 36, isZielFrei: false },
  hand: { hoehe: 48, schrift: 15.75, ziel: 48, abstand: 58, isZielFrei: true },
  handschuh: { hoehe: 72, schrift: 17.5, ziel: 72, abstand: 88, isZielFrei: true },
} as const satisfies Record<Hand, object>;

/** Eine Marke auf der Linie, ohne freien Text. */
export interface LinienMarke {
  key: string;
  zeit: number;
  /** Was es ist, nie worum es geht. */
  wort: string;
  ton: MarkenTon;
  /** „überfällig“, „in 20 min“, „offen“. */
  lage: string;
  /** Verstrichen und noch nicht getan. */
  isOffen: boolean;
  isAlarm: boolean;
  /** Fehlt, wenn die Rolle das Ziel nicht öffnen darf. */
  pfad?: string;
}

/**
 * Texte von Aufträgen, Erinnerungen, Meldungen und Programmpunkten sind frei und können einen
 * Personennamen tragen. Auf der Linie steht deshalb nur die Art.
 */
const WORT: Record<MarkenArt, string> = {
  auftrag: 'Auftrag',
  erinnerung: 'Erinnerung',
  bestaetigung: 'Meldung bestätigen',
  lagebesprechung: 'Lagebesprechung',
  pegelprognose: 'Höchststand Pegel',
  abloesung: 'Ablösung',
  unwetter: 'Unwetter',
  programmpunkt: 'Programmpunkt',
};

/**
 * Die Sachen hinter einer Marke, wie ein Alarm sie nennt (`Alarm.bezuege`). Nie über die Zeit: Der
 * gebündelte Schichtwechsel meldet sich zum Ende des Vorblocks, fällig ist die Schicht bis zu 15 min
 * später (`wechselminute_sql`).
 */
const ALARM_BEZUG: Partial<
  Record<
    MarkenArt,
    { typ: TakeoverReference['reference_type']; ids: (marke: Marke) => readonly (number | null)[] }
  >
> = {
  auftrag: { typ: 'auftrag', ids: (m) => [m.id] },
  bestaetigung: { typ: 'meldung', ids: (m) => [m.id] },
  abloesung: { typ: 'abloesung', ids: (m) => m.bezugIds ?? [] },
};

/** Fristen, Termine und gesehene Alarme in der Folge der Zeit. */
export function linienMarken(
  marken: readonly Marke[],
  alarme: readonly Pick<Alarm, 'id' | 'isGesehen' | 'seit' | 'pfad' | 'bezuege'>[],
  jetzt: number,
  pfadVon: (marke: Marke) => string | undefined,
): LinienMarke[] {
  const alsFrist = new Set(
    marken.flatMap((m) => {
      const bezug = ALARM_BEZUG[m.art];
      return bezug?.ids(m).map((id) => `${bezug.typ}-${id}`) ?? [];
    }),
  );
  const isFrist = ({ bezuege }: Pick<Alarm, 'bezuege'>) =>
    bezuege.some((b) => alsFrist.has(`${b.reference_type}-${b.reference_id}`));
  return [
    ...marken.map((m): LinienMarke => {
      const zeit = toMs(m.zeit);
      return {
        key: m.key,
        zeit,
        wort: WORT[m.art],
        ton: m.ton,
        lage: m.wort,
        isOffen: zeit <= jetzt || m.ton === 'alarm' || m.wort === ERINNERUNG_FAELLIG.wort,
        isAlarm: false,
        pfad: pfadVon(m),
      };
    }),
    ...alarme
      .filter((a) => a.isGesehen && !isFrist(a))
      .map((a): LinienMarke => ({
        key: `alarm-${a.id}`,
        zeit: toMs(a.seit),
        wort: 'Alarm',
        ton: 'alarm',
        lage: 'offen',
        isOffen: false,
        isAlarm: true,
        pfad: a.pfad,
      })),
  ].sort(
    (a, b) =>
      a.zeit - b.zeit ||
      // Zur selben Zeit sagt die Erinnerung am wenigsten, oft gilt sie dem Termin daneben.
      Number(a.wort === WORT.erinnerung) - Number(b.wort === WORT.erinnerung) ||
      a.key.localeCompare(b.key),
  );
}

const toMs = (wire: string): number => alsZeitpunkt(wire)?.valueOf() ?? 0;

/** Mitternacht nach dem Tag, in dem `zeit` in der Anzeigezone liegt. */
function mitternachtNach(zeit: number, konventionen: AnzeigeKonventionen): number {
  const zone = effektiveZone(konventionen.zeitzone);
  // Über den Kalendertag, nicht über 24 h: Bei der Zeitumstellung hat ein Tag 23 oder 25.
  const tag = dayjs
    .utc(tagInZone(dayjs(zeit), zone))
    .add(1, 'day')
    .format('YYYY-MM-DD 00:00');
  return (zone ? dayjs.tz(tag, zone) : dayjs(tag)).valueOf();
}

interface Fenster {
  von: number;
  bis: number;
  /** Gezählt werden immer die 24 h bis zum Ende der laufenden Stunde; mehr gibt der Server nicht her. */
  gezaehltVon: number;
  gezaehltBis: number;
}

/**
 * Der Ausschnitt der Linie. Er reicht 6 h voraus; liegt die nächste Marke später, bis Mitternacht
 * ihres Tages, höchstens bis zum Ende des nächsten Tages. Weiter gestreckt läge alles Heutige
 * übereinander; was noch später kommt, steht am rechten Ende. Zurück reicht er halb so weit, damit
 * „jetzt“ immer etwa im ersten Drittel steht.
 *
 * Er wechselt nur zur vollen Stunde: Dazwischen steht jede Marke still, „jetzt“ rückt weiter, und die
 * Zählung bleibt dieselbe Abfrage, auch wenn die nächste Marke wechselt. Nach dem Abschluss endet er dort.
 */
export function computeFenster({
  jetzt,
  naechste,
  ende,
  konventionen,
}: {
  jetzt: number;
  naechste?: number;
  /** Der Abschluss des Einsatzes. */
  ende?: number;
  konventionen: AnzeigeKonventionen;
}): Fenster {
  const stunde = Math.floor((ende ?? jetzt) / STUNDE) * STUNDE;
  const gezaehlt = { gezaehltVon: stunde - 23 * STUNDE, gezaehltBis: stunde + STUNDE };
  if (ende !== undefined) return { von: stunde - 9 * STUNDE, bis: ende, ...gezaehlt };

  const sechsStunden = stunde + 7 * STUNDE;
  const morgen = mitternachtNach(mitternachtNach(jetzt, konventionen), konventionen);
  const bis =
    naechste !== undefined && naechste > sechsStunden && naechste < morgen
      ? mitternachtNach(naechste, konventionen)
      : sechsStunden;
  const zurueck = Math.min(23, Math.floor((bis - stunde) / STUNDE / 2));
  return { von: stunde - zurueck * STUNDE, bis, ...gezaehlt };
}

interface Strecke {
  x: number;
  breite: number;
}

type Wort = Strecke & { text: string };

/** Eine Marke oder mehrere, die zu eng lägen. */
export interface Strich {
  key: string;
  x: number;
  marken: readonly LinienMarke[];
  ton: MarkenTon;
  /** Nichts davon ist gewesen. */
  isKuenftig: boolean;
  /** Was ein Druck trifft, dazu das Wort. */
  ziel: Strecke;
  /** Nur am nächsten Termin und an Überfälligem. */
  wort?: Wort;
}

export interface ZeitlinieEingabe {
  /** Zählung ab `from` (Wire-Zeit); fehlt sie, ist unbekannt, was war. */
  counts?: readonly number[];
  from?: string;
  marken: readonly LinienMarke[];
  jetzt: number;
  /** Was an „jetzt“ steht, ohne Angabe die Uhrzeit. */
  jetztText?: string;
  /** Von wann die Zählung ist, wenn sie nicht aktuell ist: Dort endet, was war. */
  stand?: number;
  /** Sätze am Rand. Passt der rechte nicht, steht dort `UNVOLLSTAENDIG`; der linke weicht „Stand“. */
  hinweise?: { links?: string; rechts?: string };
  von: number;
  bis: number;
  breite: number;
  /** Zielbreite der Hand. */
  ziel: number;
  /** Marken, die näher stehen, werden eine; mindestens `ziel`. */
  abstand: number;
  /** Kein Wort liegt über dem Ziel einer anderen Marke. */
  isZielFrei: boolean;
  /** Schriftgröße der Wörter. */
  schrift: number;
  konventionen: AnzeigeKonventionen;
}

export interface ZeitlinieBild {
  balken: (Strecke & { hoehe: number })[];
  striche: Strich[];
  stunden: { x: number; text?: string }[];
  jetztX: number;
  jetzt: Wort;
  /** Bis hierhin ist bekannt, was war. */
  bekanntX: number;
  stand?: Wort;
  /** Der linke beginnt an seinem Ort, der rechte endet dort. */
  hinweise: { links?: Wort; rechts?: Wort };
  /** Beginn des letzten Schritts mit einem Eintrag. */
  zuletzt?: number;
  naechste?: LinienMarke;
}

/** Kurz für „Rechts fehlt etwas“, wo der Satz dazu keinen Platz hat. Davor steht ein Zeichen. */
export const UNVOLLSTAENDIG = 'unvollständig';

const TON_RANG: Record<MarkenTon, number> = { neutral: 0, achtung: 1, alarm: 2 };

const isUeber = (a: Strecke, b: Strecke) => a.x < b.x + b.breite && b.x < a.x + a.breite;

/** Der nächste Termin: das Erste, das noch kommt. */
export const findNaechste = (marken: readonly LinienMarke[]): LinienMarke | undefined =>
  marken.find((m) => !m.isOffen && !m.isAlarm);

export function baueZeitlinie({
  konventionen,
  counts = [],
  from,
  marken,
  jetzt,
  jetztText = uhrzeit(dayjs(jetzt), konventionen),
  stand,
  hinweise = {},
  von,
  bis,
  breite,
  ziel,
  abstand,
  isZielFrei,
  schrift,
}: ZeitlinieEingabe): ZeitlinieBild {
  const place = (zeit: number) => ((zeit - von) / (bis - von)) * breite;
  const jetztX = place(jetzt);
  const clamp = (x: number, max = breite) => Math.min(Math.max(x, 0), Math.max(max, 0));
  // Geschätzt: Die Wörter sind kurz, und zu breit gerechnet bleibt nur etwas Luft.
  const buildWort = (text: string, x: (breite: number) => number): Wort => {
    const zeichen = text === UNVOLLSTAENDIG ? 3 * ZEICHEN : 0;
    const b = text.length * schrift * 0.56 + 10 + zeichen;
    return { text, x: x(b), breite: b };
  };
  const jetztWort = buildWort(jetztText, (b) => clamp(jetztX - b / 2, breite - b));
  const bekanntX = stand === undefined ? jetztX : clamp(place(stand), jetztX);
  const vorJetzt = jetztWort.x - LUECKE;
  let standWort =
    stand === undefined
      ? undefined
      : buildWort(`Stand ${kurz(stand, jetzt, konventionen)}`, (b) =>
          clamp(bekanntX - b, vorJetzt - b),
        );
  let links = hinweise.links ? buildWort(hinweise.links, () => 0) : undefined;
  if (standWort && links) {
    // Liegt der Stand so weit links, rückt er hinter den Satz. Reicht der Platz nicht für beide, geht
    // der Stand vor: Ohne ihn sähe die leere Linie aktuell aus.
    const x = Math.max(standWort.x, links.breite + LUECKE);
    if (x + standWort.breite <= vorJetzt) standWort = { ...standWort, x };
    else links = undefined;
  }

  const beginn = from ? toMs(from) : von;
  const schritte = counts
    .map((zahl, i) => ({ zahl, zeit: beginn + i * SCHRITT }))
    .filter(({ zahl, zeit }) => zahl > 0 && zeit <= jetzt);
  const schrittBreite = place(von + SCHRITT);
  const balken = schritte
    .filter(({ zeit }) => zeit >= von)
    .map(({ zahl, zeit }) => ({
      x: place(zeit),
      breite: Math.max(1.5, schrittBreite - 1),
      hoehe: Math.min(zahl * BALKEN.jeEintrag, BALKEN.hoechstens),
    }));

  const naechste = findNaechste(marken);
  const gruppen = buildGruppen(marken, (m) => clamp(place(m.zeit)), {
    breite,
    ziel,
    abstand,
  });
  const { striche, hinweis } = placeWorte(gruppen, {
    naechste,
    breite,
    isZielFrei,
    jetzt: jetztWort,
    belegt: [standWort, links].filter((w) => !!w),
    hinweise: hinweise.rechts ? [hinweise.rechts, UNVOLLSTAENDIG] : [],
    textVon: (g) => wortText(g, naechste, jetzt, konventionen),
    buildWort,
  });

  return {
    balken,
    striche,
    stunden: buildStunden(von, bis, place, konventionen),
    jetztX,
    jetzt: jetztWort,
    bekanntX,
    stand: standWort,
    hinweise: { links, rechts: hinweis },
    zuletzt: schritte[schritte.length - 1]?.zeit,
    naechste,
  };
}

interface Gruppe {
  x: number;
  marken: LinienMarke[];
  ziel: Strecke;
}

function buildGruppen(
  marken: readonly LinienMarke[],
  place: (m: LinienMarke) => number,
  { breite, ziel, abstand }: { breite: number; ziel: number; abstand: number },
): Gruppe[] {
  const gruppen: Gruppe[] = [];
  for (const m of marken) {
    const x = place(m);
    // Am Rand der Linie rückt das Ziel ein.
    const zielX = Math.min(Math.max(x - ziel / 2, 0), breite - ziel);
    const letzte: Gruppe | undefined = gruppen[gruppen.length - 1];
    if (letzte && zielX - letzte.ziel.x < abstand) letzte.marken.push(m);
    else gruppen.push({ x, marken: [m], ziel: { x: zielX, breite: ziel } });
  }
  return gruppen;
}

/** Eine Erinnerung ist nie überfällig, nur fällig (`erinnerungZustand.ts`); gemischt gilt das Schwächere. */
const nameOffen = (offen: readonly LinienMarke[]) =>
  offen.every((m) => m.lage.endsWith('überfällig')) ? 'überfällig' : 'fällig';

/**
 * Das Wort einer Marke gilt der Sache, die ihr die Farbe gibt: Rotes, dann Fälliges, dann der nächste
 * Termin. Sonst stünde ein Termin in Rot da, bloß weil daneben etwas überfällig ist.
 */
function wortText(
  marken: readonly LinienMarke[],
  naechste: LinienMarke | undefined,
  jetzt: number,
  konventionen: AnzeigeKonventionen,
): string | undefined {
  const isRot = (m: LinienMarke) => m.ton === 'alarm';
  const offen = marken.filter((m) => m.isOffen);
  const alarm = marken.find((m) => m.isAlarm);
  const termin = naechste && marken.includes(naechste) ? naechste : undefined;
  // Ein gesehener Alarm für sich hat kein Wort: Er steht im Kopf.
  if (offen.length === 0 && !termin) return undefined;
  if (offen.length > 1 && (!alarm || offen.some(isRot)))
    return describeOffen(offen) + weitere(marken.length - offen.length);
  const gemeint = offen.find(isRot) ?? alarm ?? offen[0] ?? termin;
  return `${kurz(gemeint.zeit, jetzt, konventionen)} ${gemeint.wort}${weitere(marken.length - 1)}`;
}

const weitere = (zahl: number) => (zahl > 0 ? ` +${zahl}` : '');

interface WortPlatz {
  naechste: LinienMarke | undefined;
  breite: number;
  isZielFrei: boolean;
  jetzt: Wort;
  belegt: readonly Wort[];
  /** Der rechte Hinweis, der längste Text zuerst; der letzte steht immer da. */
  hinweise: readonly string[];
  textVon: (marken: readonly LinienMarke[]) => string | undefined;
  buildWort: (text: string, x: (breite: number) => number) => Wort;
}

/**
 * Setzt die Wörter: das des nächsten Termins und den rechten Hinweis zusammen, denn beide stehen
 * immer da, dann Überfälliges. Der Hinweis steht am rechten Rand oder, wo dort der Termin steht,
 * links vor dessen Wort.
 */
function placeWorte(
  gruppen: readonly Gruppe[],
  { naechste, breite, isZielFrei, jetzt, belegt, hinweise, textVon, buildWort }: WortPlatz,
): { striche: Strich[]; hinweis?: Wort } {
  const rest = [...gruppen];
  const worte = new Map<Gruppe, Wort>();
  const kaesten: Strecke[] = [jetzt, ...belegt];
  const isInLuecke = (wort: Wort, weitere: readonly Strecke[] = []) =>
    wort.x >= 0 &&
    wort.x + wort.breite <= breite &&
    ![...kaesten, ...weitere].some((k) => isUeber(wort, k));
  const isFrei = (wort: Wort, eigene: Gruppe) =>
    isInLuecke(wort) && !(isZielFrei && rest.some((g) => g !== eigene && isUeber(wort, g.ziel)));
  const buildHinweis = (text: string, ende: number) => buildWort(text, (b) => ende - b);
  /** Der längste Hinweis, der neben eines dieser Wörter passt, und dieses Wort. */
  const findPaar = (termine: readonly Wort[]) => {
    for (const text of hinweise)
      for (const termin of termine)
        for (const ende of [breite, termin.x - VOR_WORT]) {
          const hinweis = buildHinweis(text, ende);
          if (isInLuecke(hinweis, [termin])) return { termin, hinweis };
        }
  };
  const amRand = hinweise.map((text) => buildHinweis(text, breite));
  const kurz = amRand[amRand.length - 1];

  let hinweis: Wort | undefined;
  const i = rest.findIndex((g) => naechste && g.marken.includes(naechste));
  while (i >= 0) {
    const g = rest[i];
    const text = textVon(g.marken)!;
    const rechts = buildWort(text, () => Math.max(g.x - ZEICHEN, jetzt.x + jetzt.breite + LUECKE));
    const links = buildWort(text, (b) => Math.min(g.x + ZEICHEN, breite) - b);
    const frei = [rechts, links].filter((w) => isFrei(w, g));
    const folgende = rest[i + 1];
    // Verdeckte das Wort ein fremdes Ziel, gehört die Marke dahinter mit in seine Liste.
    if (frei.length === 0 && isZielFrei && folgende) {
      rest.splice(i, 2, { ...g, marken: [...g.marken, ...folgende.marken] });
      continue;
    }
    const paar = findPaar(frei);
    hinweis = paar?.hinweis ?? kurz;
    const wort = paar?.termin ?? frei[0] ?? rechts;
    // Reicht der Platz nicht für beide nebeneinander, rückt das Wort von seiner Marke weg.
    const ende = paar || !hinweis ? breite : hinweis.x - LUECKE;
    worte.set(g, { ...wort, x: Math.min(wort.x, ende - wort.breite) });
    kaesten.push(worte.get(g)!);
    break;
  }
  hinweis ??= amRand.find((h) => isInLuecke(h)) ?? kurz;
  if (hinweis) kaesten.push(hinweis);
  for (const g of rest) {
    const text = worte.has(g) ? undefined : textVon(g.marken);
    if (!text) continue;
    const wort = [
      buildWort(text, () => Math.max(g.x - ZEICHEN, 0)),
      buildWort(text, (b) => Math.min(g.x + ZEICHEN, breite) - b),
    ].find((w) => isFrei(w, g));
    if (!wort) continue;
    worte.set(g, wort);
    kaesten.push(wort);
  }

  const striche = rest.map((g): Strich => ({
    key: g.marken[0].key,
    x: g.x,
    marken: g.marken,
    ton: g.marken.reduce<MarkenTon>(
      (ton, m) => (TON_RANG[m.ton] > TON_RANG[ton] ? m.ton : ton),
      'neutral',
    ),
    isKuenftig: g.marken.every((m) => !m.isOffen && !m.isAlarm),
    ziel: g.ziel,
    wort: worte.get(g),
  }));
  return { striche, hinweis };
}

/** Volle Stunden der Anzeigezone; beschriftet so viele, wie nebeneinander passen. */
function buildStunden(
  von: number,
  bis: number,
  place: (zeit: number) => number,
  konventionen: AnzeigeKonventionen,
): ZeitlinieBild['stunden'] {
  const minute = wanduhr(dayjs(von), konventionen)?.minute() ?? 0;
  const jeStunde = place(von + STUNDE);
  const schritt = [1, 2, 3, 4, 6, 12, 24].find((n) => n * jeStunde >= 44) ?? 24;
  const stunden: ZeitlinieBild['stunden'] = [];
  let letzte = -Infinity;
  for (let t = von + ((60 - minute) % 60) * 60_000; t <= bis; t += STUNDE) {
    const x = place(t);
    const stunde = wanduhr(dayjs(t), konventionen)?.hour() ?? 0;
    const isBeschriftet = stunde % schritt === 0 && x - letzte >= 40;
    if (isBeschriftet) letzte = x;
    stunden.push({ x, text: isBeschriftet ? uhrzeit(dayjs(t), konventionen) : undefined });
  }
  return stunden;
}

const kurz = (zeit: number, jetzt: number, konventionen: AnzeigeKonventionen) =>
  zeitKurz(dayjs(zeit), konventionen, jetzt);

export type EintraegeZustand = 'da' | 'laedt' | 'nichtAbrufbar' | 'nichtFrei' | 'ausgeblendet';

export interface FehlendeQuelle {
  name: string;
  grund: 'nichtAbrufbar' | 'nichtAktuell' | 'nichtFrei';
}

const GRUND: Record<FehlendeQuelle['grund'], string> = {
  nichtAbrufbar: 'Nicht abrufbar',
  nichtAktuell: 'Nicht aktuell',
  nichtFrei: 'Nicht freigegeben',
};

/** Was in den Marken fehlt: „Nicht abrufbar: Pegel. Nicht freigegeben: Aufträge.“ */
export function describeFehlt(fehlt: readonly FehlendeQuelle[]): string {
  return (Object.keys(GRUND) as FehlendeQuelle['grund'][])
    .map((grund) => ({ grund, namen: fehlt.filter((q) => q.grund === grund).map((q) => q.name) }))
    .filter(({ namen }) => namen.length > 0)
    .map(({ grund, namen }) => `${GRUND[grund]}: ${namen.join(', ')}.`)
    .join(' ');
}

interface EintraegeStand {
  eintraege: EintraegeZustand;
  zuletzt?: number;
  /** Ab hier ist gezählt. */
  von: number;
  /** Beginn des Einsatzes. */
  begonnen?: number;
  jetzt: number;
  konventionen: AnzeigeKonventionen;
}

/** Was zu den Einträgen zu sagen ist, wenn keiner zu nennen ist; ohne Punkt. */
export function describeOhneEintrag({
  eintraege,
  zuletzt,
  von,
  begonnen,
  jetzt,
  konventionen,
}: EintraegeStand): string | undefined {
  switch (eintraege) {
    case 'laedt':
      return 'Einträge werden geladen';
    case 'nichtAbrufbar':
      return 'Einträge nicht abrufbar';
    case 'nichtFrei':
      return 'Einträge nicht freigegeben';
    case 'ausgeblendet':
      return undefined;
    case 'da':
      if (zuletzt !== undefined) return undefined;
      // Gezählt sind nur die letzten Stunden: „Noch nichts“ gilt erst, wenn sie bis zum Beginn reichen.
      return begonnen !== undefined && von <= begonnen
        ? 'Noch nichts eingetragen'
        : `Seit ${kurz(von, jetzt, konventionen)} nichts eingetragen`;
  }
}

/** Die Linie in Worten: „Zuletzt 1855. Jetzt 1858. Als Nächstes 1918 Lagebesprechung.“ */
export function describeZeitlinie(
  angaben: EintraegeStand & {
    /** Von wann die Einträge sind, wenn sie nicht aktuell sind. */
    stand?: number;
    ende?: number;
    marken: readonly LinienMarke[];
    isMarkenLaden?: boolean;
    fehlt?: readonly FehlendeQuelle[];
  },
): string {
  const { zuletzt, stand, ende, marken, isMarkenLaden, fehlt = [], jetzt, konventionen } = angaben;
  const zeit = (t: number) => kurz(t, jetzt, konventionen);
  const nenne = (m: LinienMarke) => `${zeit(m.zeit)} ${m.wort}`;
  const ohne = describeOhneEintrag(angaben);
  const saetze = [
    zuletzt !== undefined && angaben.eintraege === 'da' ? `Zuletzt ${zeit(zuletzt)}.` : '',
    ohne ? `${ohne}.` : '',
    stand !== undefined ? `Stand ${zeit(stand)}.` : '',
  ];
  if (ende !== undefined) return join([...saetze, `Abgeschlossen ${zeit(ende)}.`]);

  const offen = marken.filter((m) => m.isOffen);
  const alarme = marken.filter((m) => m.isAlarm);
  const naechste = findNaechste(marken);
  return join([
    ...saetze,
    `Jetzt ${zeit(jetzt)}.`,
    alarme.length === 1 ? `Alarm ${zeit(alarme[0].zeit)} offen.` : '',
    alarme.length > 1 ? `${alarme.length} Alarme offen, zuerst ${zeit(alarme[0].zeit)}.` : '',
    describeOffen(offen, nenne),
    naechste
      ? `Als Nächstes ${nenne(naechste)}.`
      : isMarkenLaden
        ? 'Termine werden geladen.'
        : fehlt.length === 0
          ? 'Nichts Weiteres vorgemerkt.'
          : '',
    describeFehlt(fehlt),
  ]);
}

/** „Überfällig 1640 Auftrag.“, bei mehreren die Zahl und das Älteste; ohne `nenne` „2 überfällig“. */
export function describeOffen(
  offen: readonly LinienMarke[],
  nenne?: (marke: LinienMarke) => string,
): string {
  if (offen.length === 0) return '';
  const name = nameOffen(offen);
  if (!nenne) return `${offen.length} ${name}`;
  return offen.length === 1
    ? `${name[0].toUpperCase()}${name.slice(1)} ${nenne(offen[0])}.`
    : `${offen.length} ${name}, zuerst ${nenne(offen[0])}.`;
}

const join = (saetze: readonly string[]) => saetze.filter(Boolean).join(' ');

/** Ohne Linie: Druckansichten, Einstellungen und die Zählfläche der Ausgabe. */
const OHNE_ZEITLINIE =
  /^\/einsaetze\/[^/]+\/(.*[/-]druck|einsatzdaten\/(bericht|akte)|einstellungen(\/.*)?|verpflegung\/[^/]+\/ausgabe)\/?$/;

export const hasZeitlinie = (pathname: string): boolean => !OHNE_ZEITLINIE.test(pathname);

/**
 * Ab welcher Fensterhöhe die Linie steht; `null` heißt nie. Übungsband, Kopf, Linie und Bereiche
 * nehmen so höchstens ein Viertel der Höhe, mit der Alarmzeile ein Drittel (am Handy unter der Hälfte).
 */
export function minHoehe({
  hand,
  istSchmal,
  istRechner,
}: {
  hand: Hand;
  istSchmal: boolean;
  istRechner: boolean;
}): 500 | 540 | 720 | 760 | null {
  if (istRechner) return ({ maus: 500, hand: 540, handschuh: 720 } as const)[hand];
  // Mit Handschuh fehlt am Tablet und am Handy der Platz.
  if (hand === 'handschuh') return null;
  return istSchmal ? 760 : 720;
}
