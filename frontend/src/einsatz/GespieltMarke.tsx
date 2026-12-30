import type { CSSProperties } from 'react';
import { Marke } from '../components/instrument';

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
  if (!rolle) return null;
  return (
    <Marke
      data-lfh="gespielt"
      title={`Von der App gespielt: ${rolle}`}
      style={{ textTransform: 'uppercase', letterSpacing: '0.06em', ...style }}
    >
      {`gespielt · ${rolle}`}
    </Marke>
  );
}
