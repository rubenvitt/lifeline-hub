import type { ReactNode } from 'react';

/**
 * Warum etwas nicht ging, über allem, was unten in der Akte steht: über Tasten wie über dem Satz, der sie
 * ersetzt. Wer nur manches darf oder danach das Netz verliert, erführe es sonst nicht.
 */
export function GruendeUeber({
  gruende,
  children,
}: {
  gruende: readonly string[];
  children: ReactNode;
}) {
  return (
    <>
      {gruende.map((grund) => (
        <p key={grund} role="alert" className="ll-akte-folge ll-akte-ablehnung">
          {grund}
        </p>
      ))}
      {children}
    </>
  );
}
