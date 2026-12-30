import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { PlatzLageContext } from '../bausteine/platzLage';
import { FormularFuss, kurzText } from './FormularFuss';

/** Was über der Haupttaste steht: Eine Meldung verdrängt nie, dass der Druck endgültig ist. */

const FOLGE = 'Fehlt dann bei Betreuung: 83-1. Ein ETB-Eintrag. Lässt sich nicht zurücknehmen.';
const ENDGUELTIG = 'Lässt sich nicht zurücknehmen.';

function Formular({
  meldung,
  hatMehr,
  isImFormular,
}: {
  meldung?: string;
  hatMehr: boolean;
  isImFormular?: boolean;
}) {
  const flaeche = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={flaeche}>
        <input aria-label="Name" aria-invalid={meldung ? true : undefined} />
        {hatMehr && <div tabIndex={-1} data-folgen="" data-testid="folgen" />}
      </div>
      <footer data-testid="fuss">
        <FormularFuss
          flaeche={flaeche}
          meldung={meldung}
          folge={FOLGE}
          hatMehrFolgen={hatMehr}
          isFolgeImFormular={isImFormular}
        >
          <button type="button">Bilden</button>
        </FormularFuss>
      </footer>
    </>
  );
}
const renderFuss = (
  { isHandy = false, dichte }: { isHandy?: boolean; dichte?: string },
  meldung?: string,
  hatMehr = false,
  isImFormular = false,
) => {
  if (dichte) localStorage.setItem('lifeline-hub.dichte', dichte);
  render(
    <ThemeModeProvider>
      <PlatzLageContext.Provider value={{ isStatt: isHandy, isHandy }}>
        <Formular meldung={meldung} hatMehr={hatMehr} isImFormular={isImFormular} />
      </PlatzLageContext.Provider>
    </ThemeModeProvider>,
  );
};

beforeEach(() => localStorage.clear());

describe('Der Fuß eines Formulars', () => {
  it.each([
    ['Maus', { dichte: 'kompakt' }],
    ['Tablet', { dichte: 'komfortabel' }],
  ])('%s: zeigt die Meldung und die ganze Folge', (_, umstaende) => {
    renderFuss(umstaende, 'Kommt nicht mehr mit: 1');
    expect(screen.getByText('Kommt nicht mehr mit: 1')).toBeInTheDocument();
    expect(screen.getByText(FOLGE)).toBeInTheDocument();
  });

  it.each([
    ['Handy', { isHandy: true, dichte: 'komfortabel' }],
    ['Handschuh am Rechner', { dichte: 'handschuh' }],
  ])('%s: neben der Meldung bleibt „Lässt sich nicht zurücknehmen“', (_, umstaende) => {
    renderFuss(umstaende, 'Nichts gebildet: 2 Gründe');
    expect(screen.getByText('Nichts gebildet: 2 Gründe')).toBeInTheDocument();
    expect(screen.getByText(ENDGUELTIG)).toBeInTheDocument();
    expect(screen.queryByText(FOLGE)).toBeNull();
  });

  it('„Ansehen“ führt nach den Gründen auch zu den Folgen, die im Fuß keinen Platz haben', async () => {
    renderFuss({ isHandy: true }, 'Nichts gebildet: 1 Grund', true);
    const ansehen = screen.getByRole('button', { name: 'Ansehen' });
    await userEvent.click(ansehen);
    expect(screen.getByRole('textbox')).toHaveFocus();
    await userEvent.click(ansehen);
    expect(screen.getByTestId('folgen')).toHaveFocus();
  });

  it('steht die Folge im Formular, bleibt im Fuß nur ihr Ende', () => {
    renderFuss({ dichte: 'handschuh' }, undefined, false, true);
    expect(screen.getByTestId('fuss')).toHaveTextContent(ENDGUELTIG);
    expect(screen.queryByText(FOLGE)).toBeNull();
  });
});

describe('kurzText', () => {
  it('kürzt auf den Anfang vor dem Grund', () => {
    expect(kurzText('Nicht eingetragen: Zeit liegt in der Zukunft')).toBe('Nicht eingetragen');
    expect(kurzText('Nicht eingetragen: kurz')).toBe('Nicht eingetragen: kurz');
  });

  it('ohne Antwort bleibt der Anfang vor dem Gedankenstrich (LLH-2740)', () => {
    expect(kurzText('Keine Antwort — ob die Aktion angekommen ist, ist unklar')).toBe(
      'Keine Antwort',
    );
    expect(
      kurzText(
        'Sanitätszug Musterstadt 2/20-1: Keine Antwort — erneut senden legt nichts doppelt an',
      ),
    ).toBe('Sanitätszug Musterstadt 2/20-1');
    expect(kurzText('RK 1: Keine Antwort — erneut senden legt nichts doppelt an')).toBe(
      'RK 1: Keine Antwort',
    );
  });
});
