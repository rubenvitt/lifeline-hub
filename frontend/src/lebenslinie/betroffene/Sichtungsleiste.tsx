import type { ComponentProps } from 'react';
import type { AbrufZustand } from '../../api/abrufZustand';
import { Fragenleiste, Sichtung } from '../bausteine';
import { buildFragen, OHNE_SICHTUNG } from './fragen';
import type { Sichtungszahlen } from './gruppen';
import './Sichtungsleiste.css';

/** Wonach die Suche sucht, im leeren Feld. */
const SUCHE = 'Name, Nummer, Fundort';
/** Diese stehen auch am Handy da, die übrigen hinter „Filter“: Sonst stünde keine Person im ersten Bild. */
const IMMER: readonly string[] = [OHNE_SICHTUNG, 'sk1', 'sk2'];

/** Zählt die Angetroffenen je Sichtung und filtert nach ihr; daneben die Suche. */
export function Sichtungsleiste({
  zahlen,
  zustand,
  aktiv,
  onWahl,
  suche,
}: {
  /** `null`: Die Liste ist nicht da. Dann steht nirgends eine Null. */
  zahlen: Sichtungszahlen | null;
  zustand: AbrufZustand;
  aktiv: string | null;
  onWahl: (key: string | null) => void;
  suche: Pick<ComponentProps<typeof Fragenleiste>['suche'], 'wert' | 'onWert' | 'ergebnis'>;
}) {
  // Eine der übrigen gewählt: Dann steht sie allein, sonst bräche die Reihe um.
  const isStandard = aktiv === null || IMMER.includes(aktiv);
  return (
    <Fragenleiste
      fragen={buildFragen(zahlen, zustand).map((frage) => ({
        ...frage,
        isImmer: isStandard && IMMER.includes(frage.key),
        // „nicht gesichtet“ ist keine Kategorie und bekommt keine Marke.
        marke:
          frage.key === OHNE_SICHTUNG ? (
            <span className="ll-sichtungsleiste-ohne">{frage.text}</span>
          ) : (
            <Sichtung kategorie={frage.key} isKurz />
          ),
      }))}
      aktiv={aktiv}
      onFrage={onWahl}
      suche={{ beispiel: SUCHE, laedt: zustand === 'laden', ...suche }}
    />
  );
}
