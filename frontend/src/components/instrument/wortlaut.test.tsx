import { screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import type { AlarmEintrag } from '../../lage/alarmZeile';
import { kartenZeiten } from '../../nachforderungen/nachforderungStufen';
import { verfasserText } from '../../etb/verfasser';
import { BreiterRahmen, HandyRahmen } from '../../test/HandyRahmen';
import { renderMitProviders } from '../../test/utils';
import EinsatzSeite from '../EinsatzSeite';
import AlarmZeile from './AlarmZeile';
import { Kette, Wortlaut } from './kette';
import { Status } from './Status';
import Zeitachseneintrag from './Zeitachseneintrag';

/**
 * Was ein Mensch geschrieben hat, steht Zeichen für Zeichen da, auch ein Mittelpunkt darin
 * (`lebenslinie/AGENTS.md`, „Ruhige Gestalt“): Das Tagebuch hat Beweiswert.
 */
const FREITEXT = 'Halle 3 · Tor B';

const RAHMEN: [string, (props: { children: ReactNode }) => ReactNode][] = [
  ['im bisherigen Rahmen', ({ children }) => children],
  ['am Rechner im neuen Rahmen', BreiterRahmen],
  ['am Handy im neuen Rahmen', HandyRahmen],
];

describe.each(RAHMEN)('Freitext bleibt %s, wie er ist', (_name, Rahmen) => {
  const zeichne = (ui: ReactNode) => renderMitProviders(<Rahmen>{ui}</Rahmen>).container;

  it('in der Zeitachse: Inhalt, Ort, Verfasser, Weg und Hinweis', () => {
    const container = zeichne(
      <Zeitachseneintrag
        zeit="0800"
        typwort="Meldung"
        meta={`von ${FREITEXT}`}
        hinweis={`Grund ${FREITEXT}`}
        verfasser={`Name ${FREITEXT}`}
        weg={`Weg ${FREITEXT}`}
      >
        {`Text ${FREITEXT}`}
      </Zeitachseneintrag>,
    );
    for (const vor of ['von', 'Grund', 'Name', 'Weg', 'Text'])
      expect(container).toHaveTextContent(`${vor} ${FREITEXT}`);
  });

  it('im Wort eines Status', () => {
    expect(zeichne(<Status ton="neutral" wort={FREITEXT} />)).toHaveTextContent(FREITEXT);
  });

  it('in einer Kette als Wortlaut', () => {
    const container = zeichne(
      <Kette>
        Fassung 3 · <Wortlaut>{FREITEXT}</Wortlaut>
      </Kette>,
    );
    expect(container.textContent).toMatch(/^Fassung 3(,| ·) Halle 3 · Tor B$/);
  });

  it('in den Angaben am Seitenkopf', () => {
    const container = zeichne(
      <EinsatzSeite titel="UHS 1" meta={['Unfallhilfsstelle', FREITEXT, 'Stärke 1/2/3//6']}>
        x
      </EinsatzSeite>,
    );
    expect(container).toHaveTextContent(
      /Unfallhilfsstelle(,| ·) Halle 3 · Tor B(,| ·) Stärke 1\/2\/3\/\/6/,
    );
  });

  it('in der Alarmzeile', () => {
    const eintrag: AlarmEintrag = {
      art: 'kritisch',
      rolle: 'alarm',
      text: `kritisch: ${FREITEXT}`,
      voll: `kritisch: ${FREITEXT}`,
      bezug: [],
    };
    zeichne(
      <AlarmZeile
        daten={{ eintraege: [eintrag], stand: 'vollstaendig', fehlend: [], gesperrt: [] }}
        ziel={() => undefined}
      />,
    );
    expect(screen.getAllByText(`kritisch: ${FREITEXT}`).length).toBeGreaterThan(0);
  });
});

describe('Der Trenner kommt vom Aufrufer', () => {
  it('Verfasser und Zeiten der Nachforderung setzen ihn, ohne den Text zu ändern', () => {
    expect(verfasserText({ erfasser_name: 'A · B', erfasser_funktion: 'S2' }, ', ')).toBe(
      'A · B, S2',
    );
    const [angefordert] = kartenZeiten(
      { status: 'angefordert', angefordert_at: 'x', erstellt_von_name: 'A · B' },
      () => '0800',
      undefined,
      ', ',
    );
    expect(angefordert!.text).toBe('Angefordert: 0800, A · B');
  });
});
