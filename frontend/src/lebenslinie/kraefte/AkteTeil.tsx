import { useId, type ReactNode } from 'react';

/** Ein benannter Teil der Akte. Kein Kasten: eine Überschrift, darunter der Inhalt. */
export function AkteTeil({ titel, children }: { titel: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="ll-akte-teil" aria-labelledby={id}>
      <h4 id={id} className="ll-akte-teil-titel">
        {titel}
      </h4>
      {children}
    </section>
  );
}
