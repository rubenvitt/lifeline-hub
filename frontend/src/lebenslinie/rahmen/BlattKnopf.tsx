import type { KeyboardEvent, ReactNode } from 'react';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { blattId, type BlattArt } from './Blatt';

interface BlattKnopfProps {
  art: BlattArt;
  isOffen: boolean;
  onUmschalten: (knopf: HTMLElement) => void;
  /** Der volle Name, wo der sichtbare Text gekürzt oder nur ein Zeichen ist. */
  name?: string;
  klasse: string;
  /** Was der Knopf meldet, für seine Farbe (`data-stand`). */
  stand?: string;
  children: ReactNode;
}

/** Ein Knopf, der ein Blatt auf- und zuklappt, auch mit Pfeil runter. Ein Doppelklick schaltet einmal. */
export function BlattKnopf({
  art,
  isOffen,
  onUmschalten,
  name,
  klasse,
  stand,
  children,
}: BlattKnopfProps) {
  const riegel = useBestaetigungsRiegel();
  return (
    <button
      type="button"
      className={klasse}
      data-ll-oeffnet={art}
      data-stand={stand}
      aria-label={name}
      aria-expanded={isOffen}
      aria-controls={blattId(art)}
      onKeyDown={(e: KeyboardEvent<HTMLElement>) => {
        if (e.key !== 'ArrowDown' || isOffen) return;
        e.preventDefault();
        onUmschalten(e.currentTarget);
      }}
      onClick={(e) => {
        if (riegel.gesperrt()) return;
        riegel.angefragt();
        onUmschalten(e.currentTarget);
      }}
    >
      {children}
    </button>
  );
}
