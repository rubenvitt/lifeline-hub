import type { AbrufZustand } from '../../api/abrufZustand';
import type { Meldung } from '../../api/types';
import { normalisiere } from '../../command-palette/fuzzy';
import {
  isDringendOffen,
  isSofortOffen,
  istAlarmiert,
  isUnbearbeitet,
  isVergeben,
} from '../../meldungen/meldungKennzahlen';
import type { MeldungenNur, RichtungFilter } from '../../routing/deeplinks';

export type FrageKey = 'neu' | 'ohne_bearbeiter' | 'in_arbeit' | 'lage' | 'erledigt';

const FRAGEN: readonly { key: FrageKey; text: string }[] = [
  { key: 'neu', text: 'neu' },
  { key: 'ohne_bearbeiter', text: 'ohne Bearbeiter' },
  { key: 'in_arbeit', text: 'in Arbeit' },
  { key: 'lage', text: 'Lage' },
  { key: 'erledigt', text: 'erledigt' },
];

/**
 * Welche Meldungen eine Frage meint. „neu“, „ohne Bearbeiter“ und „in Arbeit“ teilen die offenen
 * restlos auf, quer zu „Zuerst“: Die Zahl an der Frage sind die Zeilen, die sie zeigt. „Lage“ meint die
 * Lagemeldungen (`lageSicht.ts`).
 */
export function passtZurFrage(frage: Exclude<FrageKey, 'lage'> | null, m: Meldung): boolean {
  if (frage === null) return true;
  if (frage === 'erledigt') return !m.ist_offen;
  if (!m.ist_offen) return false;
  if (frage === 'neu') return isUnbearbeitet(m);
  return !isUnbearbeitet(m) && isVergeben(m) === (frage === 'in_arbeit');
}

interface Frage {
  key: FrageKey;
  text: string;
  zahl: number | null;
  gesperrt?: string;
  laedt?: boolean;
}

export type Gezaehlt = { zahl: number } | Exclude<AbrufZustand, 'daten'>;

/**
 * Die Fragen mit ihrer Zahl. Ist eine Liste nicht da, sagt die Frage warum, nie „0“. `lage` zählt die
 * Lagemeldungen, auch die eingearbeiteten; `erledigt` ist die Zahl vom Server: Von den erledigten ist
 * nie die ganze Liste geladen.
 */
export function buildFragen({
  offene,
  lage,
  erledigt,
  gesperrt,
}: {
  offene: readonly Meldung[] | Exclude<AbrufZustand, 'daten'>;
  lage: Gezaehlt;
  erledigt: Gezaehlt;
  /** Warum sich eine Frage gar nicht stellen lässt. */
  gesperrt?: (frage: FrageKey) => string | undefined;
}): Frage[] {
  return FRAGEN.map(({ key, text }) => {
    const grund = gesperrt?.(key);
    if (grund) return { key, text, zahl: null, gesperrt: grund };
    const stand: Gezaehlt =
      key === 'erledigt' || key === 'lage'
        ? { erledigt, lage }[key]
        : typeof offene === 'string'
          ? offene
          : { zahl: offene.filter((m) => passtZurFrage(key, m)).length };
    if (typeof stand === 'object') return { key, text, zahl: stand.zahl };
    if (stand === 'laden') return { key, text, zahl: null, laedt: true };
    return {
      key,
      text,
      zahl: null,
      gesperrt: stand === 'gesperrt' ? 'keine Freigabe' : 'nicht geladen',
    };
  });
}

/** Was ein Link einer anderen Seite eingrenzt (`?nur=`, `?richtung=`). */
export interface Eingrenzung {
  nur?: MeldungenNur;
  richtung: RichtungFilter;
}

/** Dieselben Regeln wie die Zähler, aus denen die Links kommen. */
const NUR: Record<MeldungenNur, { passt: (m: Meldung) => boolean; text: string }> = {
  sofort: { passt: isSofortOffen, text: 'nur unbestätigte Sofortmeldungen' },
  dringend: { passt: isDringendOffen, text: 'nur ungelesene dringende' },
  bestaetigung: { passt: istAlarmiert, text: 'nur überfällige Bestätigungen' },
  unbearbeitet: { passt: isUnbearbeitet, text: 'nur ungelesene' },
};
export const RICHTUNG_TEXT: Record<Exclude<RichtungFilter, 'alle'>, string> = {
  intern: 'nur interne',
  extern: 'nur von außen',
};

export const filterMeldungen = (
  meldungen: readonly Meldung[],
  { nur, richtung }: Eingrenzung,
): Meldung[] =>
  meldungen.filter(
    (m) => (richtung === 'alle' || m.richtung === richtung) && (!nur || NUR[nur].passt(m)),
  );

/** „3 von 13, nur ungelesene“; `null` ohne Eingrenzung. */
export function eingrenzungText(
  { nur, richtung }: Eingrenzung,
  gezeigt: number | null,
  gesamt: number | null,
): string | null {
  const was = [nur && NUR[nur].text, richtung !== 'alle' && RICHTUNG_TEXT[richtung]].filter(
    Boolean,
  );
  return was.length > 0 ? [`${gezeigt ?? '—'} von ${gesamt ?? '—'}`, ...was].join(', ') : null;
}

/**
 * Trifft die Suche? Jedes Wort muss im Text vorkommen. Eine Zahl trifft auch die ganze Nummer, „Nr. 40“
 * nur sie: „40“ soll nicht jede Meldung mit 140 bringen.
 */
export function matchText(suche: string): (text: string, lfdNr: number) => boolean {
  const gesucht = normalisiere(suche.trim());
  const nummer = /^nr\.?\s*(\d+)$/.exec(gesucht)?.[1];
  if (nummer) return (_, lfdNr) => String(lfdNr) === nummer;
  const worte = gesucht.split(/\s+/).filter(Boolean);
  return (text, lfdNr) => {
    const ganz = normalisiere(text);
    return worte.every((wort) => ganz.includes(wort) || String(lfdNr) === wort);
  };
}

/** Sucht in Absender, Wortlaut und Nummer. */
export function findMeldungen(meldungen: readonly Meldung[], text: string): Meldung[] {
  const passt = matchText(text);
  return meldungen.filter((m) => passt(`${m.absender} ${m.inhalt}`, m.lfd_nr));
}
