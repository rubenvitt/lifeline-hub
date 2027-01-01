import { findSichtung, sichtungKurz, sichtungWort } from './sichtungText';
import './NurVorlesen.css';
import './Sichtung.css';

interface SichtungProps {
  /** Wie geliefert, auch eine, die hier niemand kennt. `null`: nicht gesichtet. */
  kategorie: string | null;
  /** In einer Leiste: nur „SK I“, das Wort dazu wird vorgelesen. */
  isKurz?: boolean;
}

/**
 * Die Marke einer Sichtung: die feste Farbe, darin Ziffer und Wort. Ohne Farbe stehen „unverletzt“,
 * „nicht gesichtet“ und eine unbekannte Kategorie da, diese mit ihrem eigenen Wort: Sie ist gesichtet.
 */
export function Sichtung({ kategorie, isKurz }: SichtungProps) {
  const wort = kategorie && sichtungWort(kategorie);
  return (
    <span
      className="ll-sichtung"
      data-sk={findSichtung(kategorie) ?? (kategorie ? 'unbekannt' : 'ohne')}
    >
      {kategorie ? sichtungKurz(kategorie) : 'nicht gesichtet'}
      {wort && (
        <>
          {' '}
          <span className={isKurz ? 'll-nur-vorlesen' : 'll-sichtung-wort'}>{wort}</span>
        </>
      )}
    </span>
  );
}
