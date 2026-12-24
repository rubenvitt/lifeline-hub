import type { ReactNode } from 'react';
import { Link } from 'react-router';
import './Verweis.css';

/** Ein Wort, das zu seiner Sache führt. Was etwas ändert, ist eine `Taste`. */
export function Verweis({ ziel, children }: { ziel: string; children: ReactNode }) {
  return (
    <Link className="ll-verweis" to={ziel}>
      {children}
    </Link>
  );
}
