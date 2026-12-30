import type { Person } from '../api/types';
import { monoStil, schriftStil, useRollen } from '../components/instrument';
import { useHandyRahmen } from '../einsatz/neuerRahmen';
import { sichtung } from '../theme/statusFarben';
import { sichtungsfarben } from '../theme/tokens';
import {
  ohneAbgeschlossene,
  sichtungsbild,
  SICHTUNGSBILD_REIHE,
  type SichtungsbildSchluessel,
} from './personenBilanz';

/**
 * Das Sichtungsbild als EINE Zeile über der Betroffenenliste (LFH-963, design.md D5): am Handy und
 * am Tablet steht die Seitenleiste unter allen Zeilen, die Lagezahl muss aber im ersten Bildschirm
 * stehen. Die Zahlen kommen aus `sichtungsbild` (eine Heimat je Zahl, dieselbe Menge wie die
 * Seitenleiste).
 *
 * Zahl vor Wort (Klärungsrunde Welle 4, Frage 2): „3 SK I“. SK I–IV und tot stehen immer, auch mit
 * 0 — eine fehlende Kategorie läse sich als „nicht erhoben“; „unverletzt“ und „ohne Sichtung“ nur,
 * wenn es sie gibt. Die Summe heißt „gesamt“, nicht „erfasst“: „erfasst“ ist ein Personenstatus.
 *
 * Bricht um, statt waagerecht zu rollen: eine verdeckte Zahl wäre eine fehlende Lagezahl. Am Handy
 * im neuen Rahmen rollt sie (nj8658vv), sichtbar angeschnitten: Dort zählt die erste Person im Bild
 * mehr, und SK I steht vorn; die Summe, die auch der Seitenkopf nennt, steht zuletzt.
 */

const IMMER: readonly SichtungsbildSchluessel[] = ['sk1', 'sk2', 'sk3', 'sk4', 'tot'];

function wort(k: SichtungsbildSchluessel): string {
  return k === 'ohne' ? 'ohne Sichtung' : sichtung[k].label;
}

export default function Sichtungszeile({
  alle,
  ohneAbstand = false,
}: {
  alle: readonly Pick<Person, 'aktuelle_sichtung' | 'versorgung'>[];
  /** Ohne eigenen Abstand nach unten, wenn eine Zeile drumherum ihn hält (LLH-1786). */
  ohneAbstand?: boolean;
}) {
  const { token, rollen } = useRollen();
  const isZeile = useHandyRahmen() !== null;
  // Abgeschlossene zählen nicht (LLH-1332): die Zeile ist die Lage der Versorgung.
  const bild = sichtungsbild(ohneAbgeschlossene(alle));
  const kategorien = SICHTUNGSBILD_REIHE.filter((k) => IMMER.includes(k) || bild.je[k] > 0);
  const summe = (
    <li key="summe" data-sichtung-summe="">
      <span style={{ ...monoStil('monoGross', 500), color: rollen.text }}>{bild.gesamt}</span>{' '}
      gesamt
    </li>
  );
  return (
    <ul
      aria-label="Sichtungszahlen"
      data-lfh="sichtungszeile"
      className={isZeile ? 'lfh-zahlenzeile' : undefined}
      style={{
        listStyle: 'none',
        margin: 0,
        marginBottom: ohneAbstand ? 0 : token.marginSM,
        padding: 0,
        ...(isZeile
          ? { columnGap: token.marginSM }
          : {
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              columnGap: token.margin,
              rowGap: token.marginXXS,
            }),
        ...schriftStil('textKlein'),
        color: rollen.text2,
      }}
    >
      {!isZeile && summe}
      {kategorien.map((k) => {
        const farbe = k === 'ohne' ? null : sichtung[k].farbe;
        return (
          <li
            key={k}
            data-sichtung-zahl={k}
            style={{ display: 'inline-flex', alignItems: 'center', gap: token.marginXXS }}
          >
            {/* Farbfeld wie in der Seitenleiste; die Umrandung macht Gelb am Tag und Schwarz
                nachts sichtbar. Der zweite Kanal ist das Wort. */}
            <span
              aria-hidden="true"
              style={{
                display: 'inline-block',
                width: 8,
                height: 8,
                background: farbe ? sichtungsfarben[farbe] : 'transparent',
                border: `1px solid ${k === 'ohne' ? token.colorTextTertiary : token.colorText}`,
              }}
            />
            <span style={{ ...monoStil('monoGross', 500), color: rollen.text }}>{bild.je[k]}</span>{' '}
            <span>{wort(k)}</span>
          </li>
        );
      })}
      {isZeile && summe}
    </ul>
  );
}
