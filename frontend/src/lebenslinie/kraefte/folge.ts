import type { MeldungMeldeweg, Rueckmeldungen } from '../../api/types';
import type { EintreffenAls } from '../../nachforderungen/eintreffen';
import { ENDGUELTIG } from './zuordnen';

export const WEG: Record<MeldungMeldeweg, string> = {
  funk: 'über Funk',
  telefon: 'über Telefon',
  persoenlich: 'persönlich',
  sonstige: 'auf anderem Weg',
};

/** Reicht, um die Meldung wiederzuerkennen; der ganze Wortlaut steht im ETB. */
const ZITAT_MAX = 120;

/** „über Funk: „Turnhalle belegt““ */
export function zitatText({
  meldeweg,
  inhalt,
}: Pick<Rueckmeldungen['einheiten'][number], 'meldeweg' | 'inhalt'>): string {
  const kurz = inhalt.length > ZITAT_MAX ? `${inhalt.slice(0, ZITAT_MAX).trimEnd()}…` : inhalt;
  return `${WEG[meldeweg]}: „${kurz}“`;
}

/**
 * Was aus der Rückmeldung wird. Sie lässt sich nicht zurücknehmen, auch vorgemerkt nicht; darum steht
 * das vor dem Senden da.
 */
export function rueckmeldungFolge({
  isSpiegel,
  isOffline,
  autoEtb,
  weg,
  zeit,
}: {
  isSpiegel: boolean;
  isOffline: boolean;
  /** Schreibt das ETB von selbst mit? `undefined`, solange die Einstellung nicht bekannt ist. */
  autoEtb: boolean | undefined;
  weg: MeldungMeldeweg;
  /** Fertig für die Anzeige; `null`, wenn sich das Getippte nicht lesen lässt. */
  zeit: string | null;
}): string {
  const wird = isOffline
    ? 'wird vorgemerkt und später gesendet'
    : isSpiegel
      ? 'wird beantragt'
      : autoEtb === undefined
        ? 'wird Meldung, ETB-Eintrag je nach Einstellung'
        : autoEtb
          ? 'wird Meldung und ETB-Eintrag'
          : 'wird nur Meldung';
  return `${[wird, WEG[weg], zeit].filter(Boolean).join(', ')}. ${ENDGUELTIG}`;
}

/** Was aus dem Eintreffen wird. In das ETB kommt es immer, auch ohne automatische Einträge. */
export function eintreffenFolge({
  als,
  einheiten,
  zeit,
}: {
  als: EintreffenAls;
  einheiten: number;
  zeit: string;
}): string {
  if (als === 'melden') return `wird nur ETB-Eintrag, ${zeit}`;
  const was =
    als === 'material' ? 'Material' : `${einheiten} ${einheiten === 1 ? 'Einheit' : 'Einheiten'}`;
  return `wird ${was} im Einsatz und ETB-Eintrag, ${zeit}`;
}
