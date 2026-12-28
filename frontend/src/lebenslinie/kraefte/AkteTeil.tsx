import { useId, type ReactNode } from 'react';

/** Ein benannter Teil der Akte. Kein Kasten: eine Überschrift, darunter der Inhalt. */
export function AkteTeil({
  titel,
  taste,
  children,
}: {
  titel: string;
  /** Was sich an diesem Teil im Ganzen tun lässt, neben der Überschrift. */
  taste?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="ll-akte-teil" aria-labelledby={id}>
      <div className="ll-akte-teil-kopf">
        <h4 id={id} className="ll-akte-teil-titel">
          {titel}
        </h4>
        {taste}
      </div>
      {children}
    </section>
  );
}
