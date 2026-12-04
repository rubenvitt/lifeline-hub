import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Marke } from '../components/instrument/Marke';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { renderMitProviders } from '../test/utils';
import { listeVon, optionenVon, oeffne, waehle } from '../test/auswahlListe';
import EinheitAngabe, { type EinheitAngabeProps } from './EinheitAngabe';
import { bildeEinheit } from '../api/einheiten';

vi.mock('../api/einheiten', () => ({ bildeEinheit: vi.fn() }));
import type { EinheitOption } from './kraeftebaumKern';
import { einheitDetailPfad } from '../routing/deeplinks';

const OPTIONEN: EinheitOption[] = [
  { id: 1, name: 'Rettungsstaffel', pfad: 'Rettungsstaffel', tiefe: 0, abschnitt: null },
  { id: 2, name: 'Zug 1', pfad: 'Zug 1', tiefe: 0, abschnitt: null },
  { id: 3, name: 'Staffel A', pfad: 'Zug 1 › Staffel A', tiefe: 1, abschnitt: null },
];

const MIT_ABSCHNITT: EinheitOption[] = [
  {
    id: 1,
    name: 'Rettungsstaffel',
    pfad: 'Rettungsstaffel',
    tiefe: 0,
    abschnitt: { id: 1, name: 'EA Nord' },
  },
  { id: 2, name: 'Zug 1', pfad: 'Zug 1', tiefe: 0, abschnitt: { id: 2, name: 'EA Süd' } },
  {
    id: 3,
    name: 'Staffel A',
    pfad: 'Zug 1 › Staffel A',
    tiefe: 1,
    abschnitt: { id: 2, name: 'EA Süd' },
  },
  { id: 4, name: 'Fremd', pfad: 'Fremd', tiefe: 0, abschnitt: null },
];

function angabe(p: Partial<EinheitAngabeProps> = {}) {
  const onSpeichern = p.onSpeichern ?? vi.fn().mockResolvedValue(undefined);
  renderMitProviders(
    <EinheitAngabe
      einsatzId={7}
      kennung="Anna"
      wert={null}
      optionen={OPTIONEN}
      darfSchreiben
      {...p}
      onSpeichern={onSpeichern}
    />,
  );
  return onSpeichern;
}

const FELD = 'Einheit zu Anna';

describe('EinheitAngabe (LLH-1060, LLH-1073 D3, LLH-1093)', () => {
  it('der Name führt auf die Einheit, der Stift daneben öffnet die Auswahl (LLH-2275)', async () => {
    angabe({ wert: 1 });
    const link = screen.getByRole('link', { name: 'Rettungsstaffel' });
    expect(link).toHaveAttribute('href', einheitDetailPfad(7, 1));
    // Kein Ziel im Wertknopf (LLH-1426): der Stift ist ein eigener Knopf neben dem Link.
    const stift = screen.getByRole('button', { name: 'Einheit zu Anna bearbeiten' });
    expect(stift).not.toContainElement(link);
    await userEvent.click(stift);
    expect(screen.getByRole('combobox', { name: FELD })).toBeInTheDocument();
  });

  it('ohne Schreibrecht steht der Name als Link, ohne Stift', () => {
    angabe({ wert: 1, darfSchreiben: false });
    expect(screen.getByRole('link', { name: 'Rettungsstaffel' })).toHaveAttribute(
      'href',
      einheitDetailPfad(7, 1),
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('der Name bricht nur an Wortgrenzen, nicht mitten im Wort', () => {
    angabe({ wert: 1 });
    // Schon der Link bricht nur an Wort- und Silbengrenzen (`WORTUMBRUCH_STIL`).
    expect(screen.getByRole('link', { name: 'Rettungsstaffel' }).style.overflowWrap).toBe(
      'break-word',
    );
    const name = screen.getByText('Rettungsstaffel');
    expect(name.style.overflowWrap).toBe('break-word');
    expect(name.style.hyphens).toBe('auto');
    expect(name).toHaveAttribute('lang', 'de');
  });

  it('ohne Schreibrecht trägt der Name dieselbe Umbruchregel', () => {
    angabe({ wert: 1, darfSchreiben: false });
    expect(screen.getByText('Rettungsstaffel').style.overflowWrap).toBe('break-word');
  });

  it('leer: Aufforderung mit Zeilenkennung; die Auswahl zeigt die Einheiten mit Pfad', async () => {
    angabe();
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna eintragen' }));
    await oeffne(FELD);
    expect(optionenVon(FELD)).toEqual(['Rettungsstaffel', 'Zug 1', 'Zug 1 › Staffel A']);
  });

  it('wählen allein schreibt nicht; „Speichern“ übergibt neuen und alten Wert', async () => {
    const onSpeichern = angabe({ wert: 1 });
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna bearbeiten' }));
    await waehle(FELD, 'Zug 1 › Staffel A');
    expect(onSpeichern).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledWith(3, 1));
  });

  it('Escape verwirft die Wahl ohne Senden', async () => {
    const onSpeichern = angabe({ wert: 1 });
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna bearbeiten' }));
    await waehle(FELD, 'Zug 1');
    // Das erste Escape schließt höchstens die Liste, das zweite verwirft die Zeile.
    await userEvent.keyboard('{Escape}');
    await userEvent.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('combobox', { name: FELD })).not.toBeInTheDocument(),
    );
    expect(onSpeichern).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Rettungsstaffel' })).toBeInTheDocument();
  });

  it('Leeren übergibt null mit der bisherigen Einheit', async () => {
    const onSpeichern = angabe({ wert: 2 });
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna bearbeiten' }));
    const feld = screen.getByRole('combobox', { name: FELD }).closest('.ant-select')!;
    await userEvent.click(feld.querySelector<HTMLElement>('.ant-select-clear')!);
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledWith(null, 2));
  });

  it('unverändert gespeichert sendet nichts', async () => {
    const onSpeichern = angabe({ wert: 2 });
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna bearbeiten' }));
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna speichern' }));
    await waitFor(() =>
      expect(screen.queryByRole('combobox', { name: FELD })).not.toBeInTheDocument(),
    );
    expect(onSpeichern).not.toHaveBeenCalled();
  });

  it('eine Ablehnung steht an der Angabe, die Auswahl bleibt mit dem gewählten Wert offen', async () => {
    const onSpeichern = vi.fn().mockRejectedValue(new ApiError(422, 'Einheit ist aufgelöst'));
    angabe({ wert: 1, onSpeichern });
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna bearbeiten' }));
    await waehle(FELD, 'Zug 1');
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna speichern' }));
    expect(await screen.findByText(/Einheit ist aufgelöst/)).toBeInTheDocument();
    const feld = screen.getByRole('combobox', { name: FELD }).closest('.ant-select')!;
    expect(feld).toHaveTextContent('Zug 1');
  });

  it('ohne Schreibrecht: Name und Marke als Text, ohne Auslöser', () => {
    angabe({ wert: 3, darfSchreiben: false, marke: <Marke>Einheitsführer</Marke> });
    expect(screen.getByText('Staffel A')).toBeVisible();
    expect(screen.getByText('Einheitsführer')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('ohne Schreibrecht und ohne Einheit: „—“', () => {
    angabe({ darfSchreiben: false });
    expect(screen.getByText('—')).toBeVisible();
  });

  it('gruppiert die Auswahl nach dem Abschnitt der Einheit, „ohne Abschnitt“ zuletzt', async () => {
    const onSpeichern = angabe({ optionen: MIT_ABSCHNITT });
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna eintragen' }));
    await oeffne(FELD);
    const liste = listeVon(FELD)!;
    expect([...liste.querySelectorAll('.ant-select-item-group')].map((g) => g.textContent)).toEqual(
      ['EA Nord', 'EA Süd', 'ohne Abschnitt'],
    );
    expect(optionenVon(FELD)).toEqual(['Rettungsstaffel', 'Zug 1', 'Zug 1 › Staffel A', 'Fremd']);
    await waehle(FELD, 'Fremd');
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledWith(4, null));
  });

  it('ohne jeden Abschnitt bleibt die Auswahl flach', async () => {
    angabe();
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna eintragen' }));
    await oeffne(FELD);
    expect(listeVon(FELD)!.querySelectorAll('.ant-select-item-group')).toHaveLength(0);
  });

  // LLH-1093, design.md D3: „keine Einheit“ als eigene Wahl, weil das Leeren-Kreuz am Touchschirm
  // nur beim Zeigen erscheint.
  it('mit `ohneOption` steht „keine Einheit“ als erste Wahl und übergibt null', async () => {
    const onSpeichern = angabe({ wert: 2, ohneOption: 'keine Einheit' });
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna bearbeiten' }));
    await oeffne(FELD);
    expect(optionenVon(FELD)).toEqual([
      'keine Einheit',
      'Rettungsstaffel',
      'Zug 1',
      'Zug 1 › Staffel A',
    ]);
    await waehle(FELD, 'keine Einheit');
    await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna speichern' }));
    await waitFor(() => expect(onSpeichern).toHaveBeenCalledWith(null, 2));
  });

  describe('Anlegen in der Auswahl (LLH-2275)', () => {
    it('bietet zu einem unbekannten Namen „… als Einheit anlegen“ an, wählt die neue und speichert sie', async () => {
      vi.mocked(bildeEinheit).mockResolvedValue({ id: 9, name: 'Zug 9' } as never);
      const onSpeichern = angabe({ darfAnlegen: true });
      await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna eintragen' }));
      await userEvent.type(screen.getByRole('combobox', { name: FELD }), 'Zug 9');
      await waehle(FELD, '„Zug 9“ als Einheit anlegen');
      await waitFor(() => expect(bildeEinheit).toHaveBeenCalledWith(7, { name: 'Zug 9' }));
      // Angelegt ist nur die Einheit; zugeordnet wird erst mit „Speichern“.
      expect(onSpeichern).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna speichern' }));
      await waitFor(() => expect(onSpeichern).toHaveBeenCalledWith(9, null));
    });

    it('ein vorhandener Name bietet nichts an, ohne `darfAnlegen` auch kein unbekannter', async () => {
      angabe({ darfAnlegen: true });
      await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna eintragen' }));
      await userEvent.type(screen.getByRole('combobox', { name: FELD }), 'zug 1');
      expect(optionenVon(FELD).some((o) => o.includes('anlegen'))).toBe(false);
    });

    it('ohne `darfAnlegen` kein Eintrag', async () => {
      angabe();
      await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna eintragen' }));
      await userEvent.type(screen.getByRole('combobox', { name: FELD }), 'Zug 9');
      expect(optionenVon(FELD).some((o) => o.includes('anlegen'))).toBe(false);
    });

    it('eine Ablehnung steht als „Einheit nicht angelegt“ unter der Auswahl', async () => {
      vi.mocked(bildeEinheit).mockRejectedValue(new ApiError(422, 'Name zu lang'));
      angabe({ darfAnlegen: true });
      await userEvent.click(screen.getByRole('button', { name: 'Einheit zu Anna eintragen' }));
      await userEvent.type(screen.getByRole('combobox', { name: FELD }), 'Zug 9');
      await waehle(FELD, '„Zug 9“ als Einheit anlegen');
      expect(await screen.findByText('Einheit nicht angelegt')).toBeInTheDocument();
    });
  });
});
