import { useState, type ReactNode } from 'react';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';

/** Der neue Einsatzrahmen am Handy, auf seinen Platz für die Haupttaste verkürzt. */
export function HandyRahmen({ children }: { children: ReactNode }) {
  const [hauptPlatz, setHauptPlatz] = useState<HTMLElement | null>(null);
  return (
    <NeuerRahmenContext value={{ gerippe: () => null, handy: { hauptPlatz, titel: undefined } }}>
      {children}
      <div data-testid="haupt-platz" ref={setHauptPlatz} />
    </NeuerRahmenContext>
  );
}
