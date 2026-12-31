import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SchreibDazu } from './SchreibDazu';

type Props = Parameters<typeof SchreibDazu>[0];

function renderDazu({
  dazu,
  ...props
}: Partial<Omit<Props, 'zeile'>> & { dazu?: Partial<Props['zeile']['dazu']> } = {}) {
  const zeile = {
    dazu: {
      meldeweg: undefined,
      veranlassung: '',
      eingang: { isMoeglich: true, isAn: true, isVorgabe: true, gesperrt: undefined },
      gesetzt: [],
      ...dazu,
    },
    bearbeitet: null,
    dateien: {
      liste: [],
      isErlaubt: true,
      grund: null,
      choose: vi.fn(),
      add: vi.fn(),
      remove: vi.fn(),
      clear: vi.fn(),
      fehlen: [],
      halt: null,
      omit: vi.fn(),
    },
    bausteine: [],
    isBausteinFehler: false,
    insertBaustein: vi.fn(),
    stelle: {
      wert: 'ELW 1',
      isGeaendert: false,
      isOffen: false,
      anAbweichend: null,
      gesperrt: null,
      laeuft: false,
      fehler: null,
      change: vi.fn(),
      reset: vi.fn(),
      save: vi.fn(),
    },
    focus: vi.fn(),
    changeMeldeweg: vi.fn(),
    changeVeranlassung: vi.fn(),
    changeEingang: vi.fn(),
  };
  render(
    <SchreibDazu
      id="dazu"
      zeile={zeile}
      form="reihe"
      isOffen={false}
      istBeruehrung={false}
      isBerichtigung={false}
      zusatz={null}
      vorschlaege="namen"
      feld={() => ({
        ref: () => undefined,
        className: 'll-feld-eingabe',
        autoComplete: 'off',
        'aria-invalid': undefined,
        'aria-describedby': undefined,
        onFocus: () => undefined,
        onBlur: () => undefined,
      })}
      {...props}
    />,
  );
  return zeile;
}
const felder = () =>
  ['Meldeweg', 'Veranlassung', 'Meldungseingang'].filter(
    (name) => screen.queryByLabelText(name) !== null,
  );

describe('SchreibDazu', () => {
  it('zugeklappt steht nur da, was gesetzt ist, ohne etwas gar nichts', () => {
    renderDazu();
    expect(screen.queryByRole('group', { name: 'Dazu' })).toBeNull();
    renderDazu({ dazu: { meldeweg: 'funk', gesetzt: ['meldeweg'] } });
    expect(felder()).toEqual(['Meldeweg']);
  });

  it('im Blatt steht die Taste auch ohne Felder da', () => {
    renderDazu({ form: 'blatt', taste: <button>Dazu</button> });
    expect(screen.getByRole('button', { name: 'Dazu' })).toBeInTheDocument();
    expect(felder()).toEqual([]);
  });

  it('offen meldet jedes Feld seinen Wert', async () => {
    const zeile = renderDazu({ isOffen: true, dazu: { meldeweg: 'funk', gesetzt: ['meldeweg'] } });
    expect(felder()).toEqual(['Meldeweg', 'Veranlassung', 'Meldungseingang']);
    await userEvent.selectOptions(screen.getByLabelText('Meldeweg'), 'Persönlich');
    expect(zeile.changeMeldeweg).toHaveBeenLastCalledWith('persoenlich');
    await userEvent.selectOptions(screen.getByLabelText('Meldeweg'), 'ohne Angabe');
    expect(zeile.changeMeldeweg).toHaveBeenLastCalledWith(undefined);
    await userEvent.type(screen.getByLabelText('Veranlassung'), 'x');
    expect(zeile.changeVeranlassung).toHaveBeenLastCalledWith('x');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Meldungseingang' }));
    expect(zeile.changeEingang).toHaveBeenLastCalledWith(false);
  });

  it('ohne Eingang für diese Art fehlt er auch offen', () => {
    renderDazu({
      isOffen: true,
      dazu: {
        eingang: { isMoeglich: false, isAn: false, isVorgabe: true, gesperrt: undefined },
      },
    });
    expect(felder()).toEqual(['Meldeweg', 'Veranlassung']);
  });
});
