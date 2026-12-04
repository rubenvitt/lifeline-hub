import type { ReactNode } from 'react';
import { FELD_HERVORGEHOBEN } from './instrument/Datenraster';

/**
 * Ziel einer Feldmarke `?feld=<name>` (LLH-2432, `routing/useFeldmarke.ts`) für eine Angabe, die
 * nicht in einem `Datenfeld` steht (etwa die Liste in einem eigenen Paneel). Das `Datenfeld` trägt
 * dieselben Merkmale über seine Eigenschaften `feldmarke` und `hervorgehoben`.
 */
export default function FeldmarkeZiel({
  name,
  hervorgehoben,
  children,
}: {
  name: string;
  hervorgehoben: boolean;
  children: ReactNode;
}) {
  return (
    <div
      data-feldmarke={name}
      tabIndex={-1}
      className={hervorgehoben ? FELD_HERVORGEHOBEN : undefined}
      style={{ outline: 'none' }}
    >
      {children}
    </div>
  );
}
