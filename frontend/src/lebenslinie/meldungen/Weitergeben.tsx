import type { Fuehrungsfunktion } from '../../api/types';
import { MeldungAngabe } from './MeldungAngabe';
import type { TeilLage } from './teilLage';
import type { MeldungFolgen } from './useMeldungFolgen';

interface WeitergebenProps {
  lage: TeilLage;
  berichtige: MeldungFolgen['berichtige'];
  /** Die Stellen, die eine Meldung annehmen. */
  stellen: readonly { wert: string; text: string }[];
  gleichOffen: boolean;
}

/**
 * Wer sich um die Meldung kümmern soll. Ist sie noch neu, geht ihr Hinweis ab dann an diese Stelle; der
 * Empfänger, wie er gemeldet wurde, bleibt stehen.
 */
export function Weitergeben({ lage, berichtige, stellen, gleichOffen }: WeitergebenProps) {
  const isVergeben = lage.meldung.empfaenger_funktion != null;
  return (
    <MeldungAngabe
      lage={lage}
      name="Weitergeben an"
      darf
      valueOf={(m) => m.empfaenger_funktion ?? null}
      buildPatch={(neu) => ({ empfaenger_funktion: neu as Fuehrungsfunktion | null })}
      berichtige={berichtige}
      optionen={isVergeben ? [...stellen, { wert: '', text: 'keine Stelle' }] : stellen}
      leer="Stelle wählen"
      gleichOffen={gleichOffen}
    />
  );
}
