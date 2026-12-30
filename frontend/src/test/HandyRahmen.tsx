import { useState, type ReactNode } from 'react';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';

/** Der neue Einsatzrahmen am Handy, auf den Namen in der Ortszeile und den Platz der Haupttaste verkürzt. */
export function HandyRahmen({ titel, children }: { titel?: string; children: ReactNode }) {
  const [hauptPlatz, setHauptPlatz] = useState<HTMLElement | null>(null);
  return (
    <NeuerRahmenContext value={{ gerippe: () => null, handy: { hauptPlatz, titel } }}>
      {children}
      <div data-testid="haupt-platz" ref={setHauptPlatz} />
    </NeuerRahmenContext>
  );
}

/** Der neue Einsatzrahmen an Tablet und Rechner: Die Seite trägt alles selbst, nur die Gestalt ist neu. */
export function BreiterRahmen({ children }: { children: ReactNode }) {
  return (
    <NeuerRahmenContext value={{ gerippe: () => null, handy: null }}>{children}</NeuerRahmenContext>
  );
}
