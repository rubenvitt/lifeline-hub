import type { AbrufZustand } from '../../api/abrufZustand';
import type { Meldung } from '../../api/types';
import { normalisiere } from '../../command-palette/fuzzy';
import {
  isDringendOffen,
  isSofortOffen,
  istAlarmiert,
  isUnbearbeitet,
} from '../../meldungen/meldungKennzahlen';
import type { MeldungenNur, RichtungFilter } from '../../routing/deeplinks';
import { hasBearbeiter } from './gruppen';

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
 * restlos auf, quer zu „Zuerst“: Die Zahl an der Frage sind die Zeilen, die sie zeigt.
 */
export function passtZurFrage(frage: FrageKey | null, m: Meldung): boolean {
  if (frage === null) return true;
  if (frage === 'erledigt') return !m.ist_offen;
  if (!m.ist_offen) return false;
  if (frage === 'lage') return m.lagerelevant;
  if (frage === 'neu') return isUnbearbeitet(m);
  return !isUnbearbeitet(m) && hasBearbeiter(m) === (frage === 'in_arbeit');
}

interface Frage {
  key: FrageKey;
  text: string;
  zahl: number | null;
  gesperrt?: string;
  laedt?: boolean;
}

type Gezaehlt = { zahl: number } | Exclude<AbrufZustand, 'daten'>;

/**
 * Die Fragen mit ihrer Zahl. Ist eine Liste nicht da, sagt die Frage warum, nie „0“. `erledigt` ist
 * die Zahl vom Server: Von den erledigten ist nie die ganze Liste geladen.
 */
export function buildFragen({
  offene,
  erledigt,
  gesperrt,
}: {
  offene: readonly Meldung[] | Exclude<AbrufZustand, 'daten'>;
  erledigt: Gezaehlt;
  /** Warum sich eine Frage gar nicht stellen lässt. */
  gesperrt?: (frage: FrageKey) => string | undefined;
}): Frage[] {
  return FRAGEN.map(({ key, text }) => {
    const grund = gesperrt?.(key);
    if (grund) return { key, text, zahl: null, gesperrt: grund };
    const stand: Gezaehlt =
      key === 'erledigt'
        ? erledigt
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
const RICHTUNG: Record<Exclude<RichtungFilter, 'alle'>, string> = {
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
  const was = [nur && NUR[nur].text, richtung !== 'alle' && RICHTUNG[richtung]].filter(Boolean);
  return was.length > 0 ? [`${gezeigt ?? '—'} von ${gesamt ?? '—'}`, ...was].join(', ') : null;
}

/**
 * Sucht in Absender, Wortlaut und Nummer, jedes Wort muss vorkommen. Eine Zahl trifft auch die ganze
 * Nummer, „Nr. 40“ nur sie: „40“ soll nicht jede Meldung mit 140 bringen.
 */
export function findMeldungen(meldungen: readonly Meldung[], text: string): Meldung[] {
  const gesucht = normalisiere(text.trim());
  const nummer = /^nr\.?\s*(\d+)$/.exec(gesucht)?.[1];
  if (nummer) return meldungen.filter((m) => String(m.lfd_nr) === nummer);
  const worte = gesucht.split(/\s+/).filter(Boolean);
  return meldungen.filter((m) => {
    const ganz = normalisiere(`${m.absender} ${m.inhalt}`);
    return worte.every((wort) => ganz.includes(wort) || String(m.lfd_nr) === wort);
  });
}
