import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { PlatzLageContext } from '../bausteine/platzLage';
import { FormularFuss } from './FormularFuss';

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
