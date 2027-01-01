import dayjs, { type Dayjs } from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { ortEingabe } from '../../anzeige/ortsfeldFormular';
import type { OrtsfeldWert } from '../../anzeige/ortsfeldWert';
import { dauer } from '../../anzeige/dauer';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { deuteZeit, GRUND } from '../../anzeige/zeitParser';
import { SCHNELLWAHL_TERMIN } from '../../anzeige/zeitSchnellwahl';
import {
  AUFTRAG_BEFEHLSFELD_MAX,
  AUFTRAG_EMPFAENGER_MAX,
  AUFTRAG_EXTERN_BEZEICHNUNG_MAX,
  AUFTRAG_TEXT_MAX,
  ETB_PARTEI_MAX,
} from '../../api/eingabegrenzen';
import type {
  AdressatKategorie,
  Auftrag,
  AuftragPrioritaet,
  EtbEintragAnzeige,
  Meldung,
  NeuerAuftrag,
} from '../../api/types';
import { alleEmpfaenger } from '../../auftraege/auftragFormularKern';
import { istZuLang } from '../../components/zeichenGrenze';
import { bezugKennung } from '../../erinnerung/bezugWort';
import { empfaengerTag, EXTERN_KATEGORIE_LABEL } from '../../fuehrung/empfaengerKern';
import type { FunktionsVorschlaege } from '../../fuehrung/funktionsOptionenKern';
import { PRIO_META } from '../../kommunikation/phase';
import type { Erteilen } from '../../routing/deeplinks';
import { pruefeLaenge } from './pruefeLaenge';

dayjs.extend(utc);

/** `null`: Niemand hat gewählt. Eine Zahl sind Minuten ab dem Erteilen. */
export interface FristEingabe {
  wahl: 'vorgabe' | 'uhr' | 'ohne' | `${number}` | null;
  /** Was jemand als Uhrzeit getippt hat. */
  uhr: string;
}
const OHNE_WAHL: FristEingabe = { wahl: null, uhr: '' };

/** Freitextfelder des Befehls ohne den Ort, in der Folge, in der sie dastehen. */
const TEXTFELDER = [
  'mittel',
  'verbindung',
  'sicherheit',
  'weg',
  'zeit',
  'lage',
  'absicht',
] as const;
export type Textfeld = (typeof TEXTFELDER)[number];

/** Was erst auf Druck dasteht, in fester Folge. */
export const ANGABEN = [
  'quittieren',
  'prioritaet',
  'ort',
  ...TEXTFELDER,
  'extern',
  'erteiltAm',
] as const;
export type Angabe = (typeof ANGABEN)[number];
export const ANGABE_TEXT: Record<Angabe, string> = {
  quittieren: 'Quittieren bis',
  prioritaet: 'Dringlichkeit',
  ort: 'Zielort',
  mittel: 'Mittel',
  verbindung: 'Verbindung',
  sicherheit: 'Sicherheit',
  weg: 'Weg',
  zeit: 'Zeit',
  lage: 'Lage',
  absicht: 'Absicht',
  extern: 'Externe Stelle',
  erteiltAm: 'Erteilt am',
};
/** Seltenes steht hinter „Weitere Angaben“. */
export const SELTENE: ReadonlySet<Angabe> = new Set([
  'weg',
  'zeit',
  'lage',
  'absicht',
  'extern',
  'erteiltAm',
]);
export const isTextfeld = (angabe: Angabe): angabe is Textfeld =>
  (TEXTFELDER as readonly string[]).includes(angabe);

/** Woraus er wird, wenn nicht frei. */
export type Herkunft =
  { art: 'meldung'; aus: Meldung } | { art: 'eintrag'; aus: EtbEintragAnzeige };

/** Dasselbe für die Adresse. */
export const toErteilen = (h: Herkunft | undefined): Erteilen =>
  !h ? 'frei' : h.art === 'meldung' ? h.aus.id : `etb-${h.aus.id}`;

/** Ihr Wortlaut, aus einer Meldung mit dem Absender davor. */
const wortlautVon = (h: Herkunft): string =>
  h.art === 'meldung' ? `${h.aus.absender}: ${h.aus.inhalt}` : h.aus.inhalt;
/** Steht er nicht mehr so im Auftrag? */
export const isUmformuliert = (h: Herkunft, text: string): boolean =>
  text.trim() !== wortlautVon(h).trim();

/** Auf ihn kam keine Antwort: was hinausging, und welche Aufträge es nicht sind. */
export interface Ungewiss {
  text: string;
  bekannt: readonly number[];
  /** Wann er hinausging, als Zeit des Servers. */
  seit: string;
  /** Was im Formular stand ({@link getSignatur}): Danach kann es jemand geändert haben. */
  signatur: string;
}

export interface Eingaben {
  empfaenger: string[];
  /** Was im Suchfeld steht und noch niemand gewählt hat. */
  suche: string;
  text: string;
  erledigen: FristEingabe;
  quittieren: FristEingabe;
  prioritaet: AuftragPrioritaet;
  ort: OrtsfeldWert;
  felder: Partial<Record<Textfeld, string>>;
  extern: { kategorie: AdressatKategorie; bezeichnung: string };
  erteiltAm: string;
  /** „Werte behalten“ für den nächsten. */
  isBehalten: boolean;
  ungewiss: Ungewiss | null;
  /** Dieser Inhalt steht schon als Tagebucheintrag bereit. */
  vorgemerkt: string | null;
}

/** Womit das Formular beginnt: leer oder mit dem Wortlaut, aus dem er wird. */
export const buildStart = (herkunft?: Herkunft): Eingaben => ({
  empfaenger: [],
  suche: '',
  text: herkunft ? wortlautVon(herkunft) : '',
  erledigen: OHNE_WAHL,
  quittieren: OHNE_WAHL,
  prioritaet: 'normal',
  ort: { text: '', koordinate: null },
  felder: {},
  extern: { kategorie: 'leitstelle', bezeichnung: '' },
  erteiltAm: '',
  isBehalten: false,
  ungewiss: null,
  vorgemerkt: null,
});

/** Für den nächsten Auftrag. Die Fristen nicht: Übersehen gälte sie für etwas anderes. */
export const keepWerte = ({ empfaenger, prioritaet, extern }: Eingaben): Eingaben => ({
  ...buildStart(),
  empfaenger,
  prioritaet,
  extern,
  isBehalten: true,
});

const isGesetzt = (e: Eingaben, angabe: Angabe): boolean => {
  if (isTextfeld(angabe)) return !!e.felder[angabe]?.trim();
  switch (angabe) {
    case 'quittieren':
      return e.quittieren.wahl !== null;
    case 'prioritaet':
      return e.prioritaet !== 'normal';
    case 'ort':
      return e.ort.text.trim() !== '' || !!e.ort.koordinate;
    case 'extern':
      return e.extern.bezeichnung.trim() !== '';
    case 'erteiltAm':
      return e.erteiltAm.trim() !== '';
  }
};
/** Was dasteht: was einen Wert hat und was jemand aufgemacht hat. */
export const findGesetzte = (e: Eingaben, offen: readonly Angabe[]): Angabe[] =>
  ANGABEN.filter((angabe) => offen.includes(angabe) || isGesetzt(e, angabe));

/** Woran dasselbe zu erkennen ist, auch wenn „30 min“ inzwischen eine andere Zeit meint. */
export const getSignatur = (e: Eingaben): string =>
  JSON.stringify([
    e.empfaenger,
    e.text.trim(),
    e.erledigen,
    e.quittieren,
    e.prioritaet,
    e.ort,
    TEXTFELDER.map((f) => e.felder[f]?.trim() ?? ''),
    e.extern,
    e.erteiltAm.trim(),
  ]);

type FristOption = { wert: NonNullable<FristEingabe['wahl']>; text: string };
const UHRZEIT: FristOption = { wert: 'uhr', text: 'Uhrzeit' };
const OHNE: FristOption = { wert: 'ohne', text: 'ohne' };

export const buildErledigenOptionen = (): FristOption[] => [
  ...SCHNELLWAHL_TERMIN.map(({ label, minuten }): FristOption => ({
    wert: `${minuten}`,
    text: label.replace('+', ''),
  })),
  UHRZEIT,
  OHNE,
];

/**
 * `vorgabe` in Minuten: Sie setzt der Server, wenn keine Frist mitkommt. „ohne“ gibt es daneben nicht, es
 * bliebe wirkungslos. `null` heißt keine, `undefined` nicht bekannt.
 */
export const buildQuittierenOptionen = (vorgabe: number | null | undefined): FristOption[] => [
  ...(vorgabe ? [{ wert: 'vorgabe' as const, text: `Vorgabe, ${dauer(vorgabe)}` }] : []),
  ...[5, 15, 30].map((n): FristOption => ({ wert: `${n}`, text: dauer(n) })),
  UHRZEIT,
  ...(vorgabe === null ? [OHNE] : []),
];

export interface ZeitLage {
  zone: string | null | undefined;
  /** Die Uhr des Servers. */
  jetzt: Dayjs;
}

const zeitFehler = (grund: string): string =>
  grund === GRUND.unlesbar ? 'Zeit nicht lesbar. Beispiel: 1405' : `Zeit ${grund}.`;

/** `bezug`: wann er erteilt ist, wenn nicht jetzt. Eine Frist kann dann auch schon vorbei sein. */
export function readFrist(
  { wahl, uhr }: FristEingabe,
  { zone, jetzt }: ZeitLage,
  bezug?: Dayjs,
): { at?: Dayjs; fehler?: string } {
  if (wahl === null || wahl === 'vorgabe' || wahl === 'ohne') return {};
  if (wahl !== 'uhr') return { at: (bezug ?? jetzt).add(Number(wahl), 'minute') };
  const deutung = deuteZeit(uhr, bezug ? { zone, jetzt, bezug } : { zone, jetzt, art: 'frist' });
  if (!deutung.ok) return { fehler: zeitFehler(deutung.grund) };
  if (!deutung.zeitpunkt) return { fehler: 'Eine Uhrzeit ist nötig. Beispiel: 1405' };
  // Die Deutung legte sie auf morgen; gemeint ist fast immer eine Zeit, die eben verstrichen ist.
  if (deutung.knappVorbei || (!bezug && deutung.zeitpunkt.isBefore(jetzt)))
    return { fehler: 'Diese Zeit ist schon vorbei.' };
  return { at: deutung.zeitpunkt };
}

function readErteiltAm({ erteiltAm }: Eingaben, { zone, jetzt }: ZeitLage) {
  const deutung = deuteZeit(erteiltAm, { zone, jetzt, art: 'ereignis', keineZukunftstage: true });
  return deutung.ok
    ? { at: deutung.zeitpunkt ?? undefined }
    : { fehler: zeitFehler(deutung.grund) };
}

/** Alle drei Zeiten zusammen: Die Fristen zählen ab dem Erteilen. */
export function readZeiten(e: Eingaben, lage: ZeitLage) {
  const erteilt = readErteiltAm(e, lage);
  return {
    erteilt,
    erledigen: readFrist(e.erledigen, lage, erteilt.at),
    quittieren: readFrist(e.quittieren, lage, erteilt.at),
  };
}

const toFormWerte = ({ empfaenger, extern }: Eingaben) => ({
  empfaenger,
  richtung: extern.bezeichnung.trim() ? ('extern' as const) : ('intern' as const),
  externKategorie: extern.kategorie,
  externBezeichnung: extern.bezeichnung,
});

/** Woran es fehlt, je Feld ein Satz. */
export type Fehler = Partial<Record<'an' | 'text' | 'erledigen' | Angabe, string>>;

export function checkEingaben(
  e: Eingaben,
  katalog: FunktionsVorschlaege['katalog'],
  lage: ZeitLage,
): Fehler {
  const an = alleEmpfaenger(toFormWerte(e), katalog).length;
  const zeiten = readZeiten(e, lage);
  const { at: erledigen } = zeiten.erledigen;
  const { at: quittieren } = zeiten.quittieren;
  const suche = e.suche.trim();
  const alle: Fehler = {
    an: suche
      ? `„${suche}“ ist noch nicht gewählt.`
      : an === 0
        ? 'Mindestens eine Stelle ist nötig.'
        : an > AUFTRAG_EMPFAENGER_MAX
          ? `Höchstens ${AUFTRAG_EMPFAENGER_MAX} Stellen.`
          : undefined,
    text: e.text.trim() ? pruefeLaenge(e.text, AUFTRAG_TEXT_MAX) : 'Ein Auftragstext ist nötig.',
    erledigen:
      zeiten.erledigen.fehler ??
      (erledigen && quittieren && erledigen.isBefore(quittieren, 'minute')
        ? 'Die Erledigungsfrist liegt vor der Quittierfrist.'
        : undefined),
    quittieren: zeiten.quittieren.fehler,
    ort: pruefeLaenge(e.ort.text, AUFTRAG_BEFEHLSFELD_MAX),
    ...Object.fromEntries(
      TEXTFELDER.map((f) => [f, pruefeLaenge(e.felder[f] ?? null, AUFTRAG_BEFEHLSFELD_MAX)]),
    ),
    extern: pruefeLaenge(e.extern.bezeichnung, AUFTRAG_EXTERN_BEZEICHNUNG_MAX),
    erteiltAm: zeiten.erteilt.fehler,
  };
  return Object.fromEntries(Object.entries(alle).filter(([, satz]) => satz)) as Fehler;
}
export const isVollstaendig = (fehler: Fehler): boolean => Object.keys(fehler).length === 0;

/** Erst nach {@link checkEingaben} ohne Fehler. */
export function buildDaten(
  e: Eingaben,
  katalog: FunktionsVorschlaege['katalog'],
  lage: ZeitLage,
): NeuerAuftrag {
  const { erteilt, erledigen, quittieren } = readZeiten(e, lage);
  const werte = toFormWerte(e);
  const ort = ortEingabe(e.ort);
  const felder = TEXTFELDER.flatMap((f) => {
    const text = e.felder[f]?.trim();
    return text ? [[f, text]] : [];
  });
  return {
    auftrag_text: e.text.trim(),
    empfaenger: alleEmpfaenger(werte, katalog),
    prioritaet: e.prioritaet,
    richtung: werte.richtung,
    ...(ort.text !== undefined && { ort: ort.text }),
    ...(ort.lat !== undefined && { ort_lat: ort.lat, ort_lon: ort.lon }),
    ...Object.fromEntries(felder),
    ...(erteilt.at && { erteilt_at: alsBackendZeit(erteilt.at) }),
    ...(quittieren.at && { frist_at: alsBackendZeit(quittieren.at) }),
    ...(erledigen.at && { erledigungsfrist_at: alsBackendZeit(erledigen.at) }),
  };
}

/** „An 41-1 erteilen“, ab zwei „An 2 Stellen erteilen“. */
export function tasteText(namen: readonly string[]): string {
  if (namen.length === 0) return 'Auftrag erteilen';
  return `An ${namen.length === 1 ? namen[0].trim() : `${namen.length} Stellen`} erteilen`;
}

/** So weit kann die Uhr am Gerät neben der des Servers liegen. */
export const UHR_SPIEL_MIN = 1;

/** Der eigene Auftrag, auf den keine Antwort kam. Der Server kennt keine Kennung für den Versuch. */
export function findErteilten(
  auftraege: readonly Auftrag[],
  { text, bekannt, seit }: Ungewiss,
  person: number | undefined,
): Auftrag | undefined {
  const ab = alsBackendZeit(dayjs.utc(seit).subtract(UHR_SPIEL_MIN, 'minute'));
  return auftraege.find(
    (a) =>
      a.erstellt_von_id === person &&
      a.auftrag_text === text &&
      a.erstellt_at >= ab &&
      !bekannt.includes(a.id),
  );
}

/** Wer schon Aufträge hat, bekommt meist auch den nächsten. */
export function sortHaeufige<T extends { wert: string }>(
  stellen: readonly T[],
  auftraege: readonly Auftrag[],
): T[] {
  const zahl = new Map<string, number>();
  for (const tag of auftraege.flatMap((a) => a.empfaenger).map(empfaengerTag))
    if (tag) zahl.set(tag, (zahl.get(tag) ?? 0) + 1);
  return [...stellen].sort((a, b) => (zahl.get(b.wert) ?? 0) - (zahl.get(a.wert) ?? 0));
}

/** Der Auftrag als Eintrag im Tagebuch, mit allem, was eingegeben ist, und dem, woraus er wird. */
export function buildVormerkung(
  e: Eingaben,
  namen: readonly string[],
  lage: ZeitLage,
  zeit: (at: Dayjs) => string,
  {
    herkunft,
    formatKoordinate,
  }: {
    herkunft: Herkunft | undefined;
    formatKoordinate: (lat: number, lon: number) => string;
  },
): { an: string; inhalt: string } {
  const { erteilt, erledigen, quittieren } = readZeiten(e, lage);
  const alle = namen.join(', ');
  const isZuViel = istZuLang(alle, ETB_PARTEI_MAX);
  const { koordinate } = e.ort;
  const punkt = koordinate && formatKoordinate(koordinate.lat, koordinate.lon);
  const zeilen: [string, string | undefined][] = [
    ['An', isZuViel ? alle : undefined],
    ['Erledigen bis', erledigen.at && zeit(erledigen.at)],
    [ANGABE_TEXT.quittieren, quittieren.at && zeit(quittieren.at)],
    [ANGABE_TEXT.prioritaet, e.prioritaet === 'normal' ? undefined : PRIO_META[e.prioritaet].label],
    [ANGABE_TEXT.ort, e.ort.text],
    // Ohne eigenen Namen heißt der Ort schon nach dem Punkt.
    ['Punkt auf der Karte', punkt && punkt !== e.ort.text.trim() ? punkt : undefined],
    ...TEXTFELDER.map((f): [string, string | undefined] => [ANGABE_TEXT[f], e.felder[f]]),
    [ANGABE_TEXT.extern, e.extern.bezeichnung.trim() && EXTERN_KATEGORIE_LABEL[e.extern.kategorie]],
    [ANGABE_TEXT.erteiltAm, erteilt.at && zeit(erteilt.at)],
  ];
  return {
    an: isZuViel ? `${namen.length} Stellen` : alle,
    inhalt: [
      e.text.trim(),
      ...zeilen.flatMap(([name, wert]) => (wert?.trim() ? [`${name}: ${wert.trim()}`] : [])),
      ...(herkunft
        ? [
            `Aus ${bezugKennung(herkunft.art === 'meldung' ? 'meldung' : 'etb', herkunft.aus.lfd_nr)}`,
          ]
        : []),
    ].join('\n'),
  };
}
