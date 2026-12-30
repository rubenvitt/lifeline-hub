import type { CSSProperties } from 'react';
import { Marke } from '../components/instrument';
import { versalStil } from '../theme/randkante';
import { useRuhigeGestalt } from './neuerRahmen';

/**
 * Marke „gespielt“ samt Rolle (LLH-2718): Das hat in einer Übung eine von der App gespielte
 * Stelle erzeugt, keine Person. Herkunft, kein Zustand: neutral wie jede Marke, nie Rot. Der
 * Server liefert die Rolle als `played_by`, abgeleitet vom Verfasserkonto; ohne sie steht nichts.
 */
export default function GespieltMarke({
  rolle,
  style,
}: {
  rolle: string | null | undefined;
  style?: CSSProperties;
}) {
  const isRuhig = useRuhigeGestalt();
  if (!rolle) return null;
  return (
    <Marke
      data-lfh="gespielt"
      title={`Von der App gespielt: ${rolle}`}
      style={{ ...versalStil('0.06em'), ...style }}
    >
      {`gespielt${isRuhig ? ': ' : ' · '}${rolle}`}
    </Marke>
  );
}
