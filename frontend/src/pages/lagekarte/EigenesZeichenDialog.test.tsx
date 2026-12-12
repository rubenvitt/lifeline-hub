import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderMitProviders } from '../../test/utils';
import { wortkatalog } from '../../zeichen/wortkatalog';
import EigenesZeichenDialog, { type EigenesZeichenDialogProps } from './EigenesZeichenDialog';
import { aufgabeOptionen } from './baukasten';

function zeige(props: Partial<EigenesZeichenDialogProps> = {}) {
  const onFertig = vi.fn();
  const onAbbrechen = vi.fn();
  renderMitProviders(
    <EigenesZeichenDialog
      offen
      vorlage={null}
      zweck="setzen"
      quelle="touch"
      onFertig={onFertig}
      onAbbrechen={onAbbrechen}
      {...props}
    />,
  );
  return { onFertig, onAbbrechen };
}

const gruppe = (name: string) => screen.getByRole('radiogroup', { name });
/** Ein Wortknopf über seinen sichtbaren Wortlaut (der zugängliche Name kann der volle sein). */
function knopf(gruppenName: string, wortlaut: string): HTMLElement {
  const k = within(gruppe(gruppenName)).getByText(wortlaut).closest<HTMLElement>('[role="radio"]');
  if (!k) throw new Error(`kein Knopf „${wortlaut}“ in „${gruppenName}“`);
  return k;
}
const tippe = (gruppenName: string, wortlaut: string) =>
  fireEvent.click(knopf(gruppenName, wortlaut));
const gewaehlt = (gruppenName: string, wortlaut: string) =>
  knopf(gruppenName, wortlaut).getAttribute('aria-checked') === 'true';
const spec = (zeichenSpec: string) => JSON.parse(zeichenSpec) as { spec?: unknown };

describe('EigenesZeichenDialog (LLH-2578): Baukasten in Wörtern', () => {
  it('Wasserrettungstrupp der HiOrg in vier Griffen, ohne Grundzeichen-Formen zu kennen', () => {
    const { onFertig } = zeige();
    const stempeln = screen.getByRole('button', { name: 'Stempeln' });
    // Leer begonnen: noch kein Zeichen, der Hauptknopf wartet.
    expect(stempeln).toBeDisabled();
    expect(screen.queryByRole('radiogroup', { name: 'Organisation' })).toBeNull();

    tippe('Was ist es?', 'Einheit');
    tippe('Aufgabe', 'Wasserrettung');
    tippe('Organisation', 'HiOrg');
    tippe('Stärke', 'Trupp');

    expect(stempeln).toBeEnabled();
    fireEvent.click(stempeln);
    expect(onFertig).toHaveBeenCalledTimes(1);
    expect(spec(onFertig.mock.calls[0][0]).spec).toEqual({
      kind: 'formation',
      organization: 'hilfsorganisation',
      strength: 'trupp',
      bodyMarks: ['water-rescue'],
    });
  });

  it('ein zweiter Tipp auf den gewählten Knopf hebt ihn auf', () => {
    const { onFertig } = zeige();
    tippe('Was ist es?', 'Einheit');
    tippe('Stärke', 'Trupp');
    expect(gewaehlt('Stärke', 'Trupp')).toBe(true);
    tippe('Stärke', 'Trupp');
    expect(gewaehlt('Stärke', 'Trupp')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Stempeln' }));
    expect(spec(onFertig.mock.calls[0][0]).spec).toEqual({ kind: 'formation' });

    // Die Art selbst: zurück auf „noch nichts“, der Hauptknopf sperrt wieder.
    tippe('Was ist es?', 'Einheit');
    expect(screen.getByRole('button', { name: 'Stempeln' })).toBeDisabled();
  });

  it('liest eine Katalogvorlage in die Schritte zurück (RTW: Fahrzeug/Kfz · Sanität · HiOrg)', () => {
    const rtw = wortkatalog().find((e) => e.kuerzel === 'RTW')!;
    zeige({ vorlage: rtw.zeichenSpec });
    expect(screen.getByText(`Vorlage: ${rtw.name} (RTW)`)).toBeInTheDocument();
    expect(gewaehlt('Was ist es?', 'Fahrzeug')).toBe(true);
    expect(gewaehlt('Fahrzeug', 'Kfz')).toBe(true);
    expect(gewaehlt('Aufgabe', 'Sanität')).toBe(true);
    expect(gewaehlt('Organisation', 'HiOrg')).toBe(true);
    // Ein Fahrzeug trägt keine Stärke: der Schritt fehlt ganz.
    expect(screen.queryByRole('radiogroup', { name: 'Stärke' })).toBeNull();
  });

  it('bei „Führung“ heißt Schritt 2 „Funktion“, Stärke fehlt', () => {
    const { onFertig } = zeige();
    tippe('Was ist es?', 'Führung');
    expect(gewaehlt('Funktion', 'Abschnitt')).toBe(true);
    expect(screen.queryByRole('radiogroup', { name: 'Aufgabe' })).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'Stärke' })).toBeNull();
    tippe('Funktion', 'Einsatzleiter');
    fireEvent.click(screen.getByRole('button', { name: 'Stempeln' }));
    expect(spec(onFertig.mock.calls[0][0]).spec).toEqual({
      kind: 'person',
      organization: 'fuehrung-leitung',
      functionRole: 'incident-commander',
    });
  });

  it('die Suche findet Aufgaben jenseits der häufigen; ein gewählter Treffer bleibt stehen', () => {
    zeige();
    tippe('Was ist es?', 'Einheit');
    const selten = aufgabeOptionen({ kind: 'formation' }).find((o) => !o.haeufig)!;
    expect(within(gruppe('Aufgabe')).queryByText(selten.label)).toBeNull();
    const feld = screen.getByRole('textbox', { name: 'Aufgabe suchen' });
    fireEvent.change(feld, { target: { value: selten.label } });
    tippe('Aufgabe', selten.label);
    fireEvent.change(feld, { target: { value: '' } });
    expect(gewaehlt('Aufgabe', selten.label)).toBe(true);
    expect(within(gruppe('Aufgabe')).getByText('Sanität')).toBeInTheDocument();
  });

  it('„nur Symbol“: ohne Symbol gesperrt, mit Symbol ein freistehendes Zeichen', () => {
    const { onFertig } = zeige();
    tippe('Was ist es?', 'nur Symbol');
    expect(gewaehlt('Was ist es?', 'nur Symbol')).toBe(true);
    expect(screen.getByRole('button', { name: 'Stempeln' })).toBeDisabled();
    expect(screen.queryByRole('radiogroup', { name: 'Organisation' })).toBeNull();
    fireEvent.click(within(gruppe('Symbol')).getByRole('radio', { name: 'Angeschlagen' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stempeln' }));
    expect(onFertig).toHaveBeenCalledWith(
      '{"v":1,"freestanding":{"kind":"state","state":"damaged"}}',
      { anheften: false },
    );
  });

  it('Enter im Suchfeld drückt den Hauptknopf, solange ein Zeichen steht', () => {
    const { onFertig } = zeige({ vorlage: '{"v":1,"spec":{"kind":"formation"}}' });
    const feld = screen.getByRole('textbox', { name: 'Aufgabe suchen' });
    fireEvent.keyDown(feld, { key: 'Enter' });
    expect(onFertig).toHaveBeenCalledWith('{"v":1,"spec":{"kind":"formation"}}', {
      anheften: false,
    });
  });

  it('Enter in der Aufgabensuche nimmt den ersten Treffer, statt abzuschicken (Review)', () => {
    const { onFertig } = zeige({ vorlage: '{"v":1,"spec":{"kind":"formation"}}' });
    const feld = screen.getByRole('textbox', { name: 'Aufgabe suchen' });
    fireEvent.change(feld, { target: { value: 'Wasserrettung' } });
    fireEvent.keyDown(feld, { key: 'Enter' });
    expect(onFertig).not.toHaveBeenCalled();
    expect(gewaehlt('Aufgabe', 'Wasserrettung')).toBe(true);
  });

  it('Pfeiltasten wandern durch die Arten, ohne den Entwurf umzubauen (Review)', () => {
    zeige({ vorlage: '{"v":1,"spec":{"kind":"formation","strength":"trupp"}}' });
    fireEvent.keyDown(knopf('Was ist es?', 'Einheit'), { key: 'ArrowRight' });
    expect(gewaehlt('Was ist es?', 'Einheit')).toBe(true);
    expect(gewaehlt('Stärke', 'Trupp')).toBe(true);
  });

  it.each([
    ['setzen', 'Stempeln', true],
    ['hier', 'Setzen', true],
    ['tauschen', 'Übernehmen', false],
  ] as const)('Zweck %s: Hauptknopf „%s“, Anheften vorgewählt: %s', (zweck, wort, vorgewaehlt) => {
    const { onFertig } = zeige({
      zweck,
      anheftbar: true,
      vorlage: '{"v":1,"spec":{"kind":"person"}}',
    });
    const haken = screen.getByRole('checkbox', { name: 'in der Schnellwahl anheften' });
    expect((haken as HTMLInputElement).checked).toBe(vorgewaehlt);
    fireEvent.click(screen.getByRole('button', { name: wort }));
    expect(onFertig).toHaveBeenCalledWith('{"v":1,"spec":{"kind":"person"}}', {
      anheften: vorgewaehlt,
    });
  });

  it('ohne Ablage für Angeheftetes kein Häkchen', () => {
    zeige();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('Abbrechen meldet nichts Fertiges', () => {
    const { onFertig, onAbbrechen } = zeige({ vorlage: '{"v":1,"spec":{"kind":"person"}}' });
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(onAbbrechen).toHaveBeenCalled();
    expect(onFertig).not.toHaveBeenCalled();
  });
});
