import type { AbrufZustand } from '../../api/abrufZustand';
import type { Auftrag, BefehlKopf } from '../../api/types';
import { matchesEmpfaenger, parseEmpfaengerFilter } from '../../auftraege/empfaengerFilterKern';
import type { AuftraegeNur, RichtungFilter } from '../../routing/deeplinks';
import { toFrage, type Frage, type Gezaehlt } from '../liste/frage';
import { matchText } from '../liste/suche';
import { buildGruppen, FOLGE, type Dinge, type Gruppe, type GruppenKey } from './gruppen';
import { isOffen } from './schritt';

/** Jede Frage meint eine Gruppe. */
export type FrageKey = GruppenKey;

export const FRAGE_TEXT: Record<FrageKey, string> = {
  auftrag_fehlt: 'Auftrag fehlt',
  quittung: 'Quittung fehlt',
  abnahme: 'Abnahme fehlt',
  laeuft: 'läuft',
  entwurf: 'Entwürfe',
  abgeschlossen: 'abgeschlossen',
};

/** Woraus die Liste besteht; jede Quelle lädt und scheitert für sich. */
export type Quelle = 'auftraege' | 'vollzogene' | 'befehle' | 'meldungen';
export type Quellen = Record<Quelle, AbrufZustand>;

const QUELLE: Record<Exclude<FrageKey, 'abgeschlossen'>, Quelle> = {
  auftrag_fehlt: 'meldungen',
  quittung: 'auftraege',
  abnahme: 'vollzogene',
  laeuft: 'auftraege',
  entwurf: 'befehle',
};

/**
 * Die Fragen mit ihrer Zahl; ist deren Quelle nicht da, sagen sie warum, nie „0“. `abgeschlossen` zählt der
 * Server: Von den abgeschlossenen ist nie die ganze Liste geladen.
 */
export function buildFragen({
  gruppen,
  quellen,
  abgeschlossen,
}: {
  gruppen: readonly Gruppe[];
  quellen: Quellen;
  abgeschlossen: Gezaehlt;
}): (Frage<FrageKey> & { unvollstaendig?: string })[] {
  return FOLGE.map((key) => {
    const frage = { key, text: FRAGE_TEXT[key] };
    if (key === 'abgeschlossen') return toFrage(frage, abgeschlossen);
    const zustand = quellen[QUELLE[key]];
    if (zustand !== 'daten') return toFrage(frage, zustand);
    const zahl = gruppen.find((g) => g.key === key)?.eintraege.length ?? 0;
    const { befehle } = quellen;
    if (key !== 'quittung' || befehle === 'daten') return toFrage(frage, { zahl });
    if (befehle === 'laden') return toFrage(frage, 'laden');
    // Auch Befehle warten auf Quittungen: Ohne sie ist die Zahl nur ein Mindestwert.
    const grund = befehle === 'gesperrt' ? 'keine Freigabe' : 'nicht geladen';
    return { ...toFrage(frage, { zahl }), unvollstaendig: `Befehle: ${grund}` };
  });
}

/** Was ein Link einer anderen Seite eingrenzt. */
export interface Eingrenzung {
  nur?: AuftraegeNur;
  /** `einheit:3` oder `abschnitt:3`. */
  empf?: string;
  richtung: RichtungFilter;
  isNurBefehle: boolean;
}
export const KEINE_EINGRENZUNG: Eingrenzung = { richtung: 'alle', isNurBefehle: false };

export const isEingegrenzt = ({ nur, empf, richtung, isNurBefehle }: Eingrenzung): boolean =>
  !!nur || !!empf || richtung !== 'alle' || isNurBefehle;

/** Dieselbe Regel wie der Alarm: offen und eine Frist vorbei. Eine Richtung und eine Frist hat nur ein Auftrag. */
export function grenzeEin(
  { auftraege, befehle, sofortmeldungen }: Dinge,
  { nur, empf, richtung, isNurBefehle }: Eingrenzung,
) {
  const isNurAuftraege = !!nur || richtung !== 'alle';
  return {
    auftraege: auftraege.filter(
      (a) =>
        !isNurBefehle &&
        (!nur || (isOffen(a) && a.ist_ueberfaellig)) &&
        (richtung === 'alle' || a.richtung === richtung) &&
        matchesEmpfaenger(a.empfaenger, empf),
    ),
    befehle: befehle.filter((b) => !isNurAuftraege && matchesEmpfaenger(b.verteiler, empf)),
    sofortmeldungen: sofortmeldungen.filter(() => !isNurAuftraege && !isNurBefehle && !empf),
  };
}

/**
 * Welche Quellen die Liste jetzt braucht, die wichtigste zuerst: Ohne sie gibt es keine Liste, die
 * übrigen fehlen je in ihrer Gruppe. Die Seiten der abgeschlossenen Aufträge kommen dazu.
 */
export function quellenVon(
  frage: FrageKey | null,
  { nur, empf, richtung, isNurBefehle }: Eingrenzung,
): Quelle[] {
  if (isNurBefehle) return ['befehle'];
  const befehle: Quelle[] = !nur && richtung === 'alle' ? ['befehle'] : [];
  if (frage === 'abgeschlossen') return befehle;
  if (frage) return [QUELLE[frage], ...(frage === 'quittung' ? befehle : [])];
  if (nur) return ['auftraege'];
  return [
    'auftraege',
    'vollzogene',
    ...befehle,
    ...(befehle.length > 0 && !empf ? ['meldungen' as const] : []),
  ];
}

const RICHTUNG_TEXT: Record<Exclude<RichtungFilter, 'alle'>, string> = {
  intern: 'nur interne',
  extern: 'nur nach außen',
};

/** „3 von 13, nur überfällige“; `null` ohne Eingrenzung. */
export function eingrenzungText(
  e: Eingrenzung,
  /** Name des Empfängers, wenn er bekannt ist. */
  empfaenger: string | null,
  gezeigt: number | null,
  gesamt: number | null,
): string | null {
  if (!isEingegrenzt(e)) return null;
  const isAbschnitt = parseEmpfaengerFilter(e.empf).abschnittId !== undefined;
  return [
    `${gezeigt ?? '—'} von ${gesamt ?? '—'}`,
    e.isNurBefehle && 'nur Befehle',
    e.nur && 'nur überfällige',
    e.empf && `nur an ${empfaenger ?? (isAbschnitt ? 'diesen Abschnitt' : 'diese Einheit')}`,
    e.richtung !== 'alle' && RICHTUNG_TEXT[e.richtung],
  ]
    .filter(Boolean)
    .join(', ');
}

/** Was einen Auftrag in der Liste verbergen kann. */
export type Verbirgt = 'frage' | 'nur' | 'empf' | 'richtung' | 'art' | 'suche';

/** Woran es liegt, dass die Liste diesen Auftrag nicht zeigt. */
export function findVerbirgt(
  auftrag: Auftrag,
  {
    frage,
    eingrenzung: { nur, empf, richtung, isNurBefehle },
    suche,
  }: { frage: FrageKey | null; eingrenzung: Eingrenzung; suche: string },
): Verbirgt[] {
  const dinge: Dinge = { auftraege: [auftrag], befehle: [], sofortmeldungen: [] };
  const hides = (teil: Partial<Eingrenzung>) =>
    grenzeEin(dinge, { ...KEINE_EINGRENZUNG, ...teil }).auftraege.length === 0;
  const je: [Verbirgt, boolean][] = [
    ['frage', frage !== null && buildGruppen(dinge)[0].key !== frage],
    ['nur', hides({ nur })],
    ['empf', hides({ empf })],
    ['richtung', hides({ richtung })],
    ['art', hides({ isNurBefehle })],
    ['suche', findEintraege(dinge, suche).auftraege.length === 0],
  ];
  return je.flatMap(([teil, isSchuld]) => (isSchuld ? [teil] : []));
}

/** Der Name des Empfängers, wie er an einem Auftrag oder Befehl steht. */
export function findEmpfaengerName({ auftraege, befehle }: Dinge, empf: string): string | null {
  const alle = [...auftraege.flatMap((a) => a.empfaenger), ...befehle.flatMap((b) => b.verteiler)];
  return alle.find((e) => matchesEmpfaenger([e], empf))?.snap_anzeige ?? null;
}

/** „#12“ und „Auftrag 12“ meinen die Nummer, wie der Server sie bei den abgeschlossenen sucht. */
const auftragText = (a: Auftrag): string =>
  ['Auftrag', a.auftrag_text, ...a.empfaenger.map((e) => e.snap_anzeige)].join(' ');
const befehlText = (b: BefehlKopf): string =>
  ['Einsatzbefehl', b.titel, ...b.verteiler.map((e) => e.snap_anzeige)].join(' ');

/** Sucht in Nummer, Text und Empfängern. */
export function findEintraege({ auftraege, befehle, sofortmeldungen }: Dinge, text: string) {
  const passt = matchText(text.replace(/^\s*#(?=\d)/, 'Nr. '));
  return {
    auftraege: auftraege.filter((a) => passt(auftragText(a), a.lfd_nr ?? 0)),
    // Ein Befehl hat keine Nummer.
    befehle: befehle.filter((b) => passt(befehlText(b), 0)),
    sofortmeldungen: sofortmeldungen.filter((m) => passt(`${m.absender} ${m.inhalt}`, m.lfd_nr)),
  };
}
