import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { AblehnungPlatz, useAblehnungen } from './Ablehnung';
import { QuittungPlatz, QuittungProvider, useEndQuittung, useQuittung } from './Quittung';

const onOeffnen = vi.fn();

function Formulare() {
  const { melde, raeume, openForm } = useAblehnungen();
  const quittiere = useQuittung();
  const end = useEndQuittung();
  return (
    <>
      <button onClick={() => melde({ text: 'eins abgelehnt', ziel: '/a?eins' })}>eins</button>
      <button onClick={() => melde({ text: 'eins wieder abgelehnt', ziel: '/a?eins' })}>
        eins wieder
      </button>
      <button onClick={() => melde({ text: 'zwei abgelehnt', ziel: '/a?zwei' })}>zwei</button>
      <button onClick={() => raeume('/a?eins')}>eins geöffnet</button>
      <button onClick={() => melde({ text: 'eins, Status', ziel: '/a?eins', vorgang: 'status' })}>
        eins, Status
      </button>
      <button onClick={() => openForm('/a?eins')}>Formular eins</button>
      <button onClick={() => quittiere({ text: 'gespeichert' })}>Erfolg</button>
      <button onClick={end}>nächste Akte</button>
    </>
  );
}

const druecke = (name: string) => {
  // Je Druck über den Riegel der Tasten hinweg.
  act(() => void vi.advanceTimersByTime(500));
  fireEvent.click(screen.getByRole('button', { name }));
};
const ablehnung = () => screen.queryByRole('alert')?.textContent;

beforeEach(() => {
  vi.useFakeTimers();
  onOeffnen.mockClear();
  render(
    <QuittungProvider>
      <Formulare />
      <QuittungPlatz />
      <AblehnungPlatz onOeffnen={onOeffnen} />
    </QuittungProvider>,
  );
});
afterEach(() => vi.useRealTimers());

describe('Ablehnung', () => {
  test('bleibt über Zeit, nächste Akte und Erfolg hinweg stehen', () => {
    druecke('eins');
    act(() => void vi.advanceTimersByTime(60_000));
    druecke('nächste Akte');
    druecke('Erfolg');
    expect(ablehnung()).toBe('eins abgelehnt');
    expect(screen.getByRole('status', { name: 'Quittung' })).toHaveTextContent('gespeichert');
  });

  test('„Schließen“ zeigt die nächste, die neueste steht zuerst', () => {
    druecke('eins');
    druecke('zwei');
    expect(ablehnung()).toBe('zwei abgelehnt');
    druecke('Schließen');
    expect(ablehnung()).toBe('eins abgelehnt');
    druecke('Schließen');
    expect(ablehnung()).toBeUndefined();
  });

  test('ein schneller zweiter Druck schließt nicht die nächste, die noch niemand las', () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    druecke('eins');
    druecke('zwei');
    druecke('Schließen');
    fireEvent.click(screen.getByRole('button', { name: 'Schließen' }));
    expect(ablehnung()).toBe('eins abgelehnt');
  });

  test('dasselbe Formular hat höchstens eine', () => {
    druecke('eins');
    druecke('zwei');
    druecke('eins wieder');
    expect(ablehnung()).toBe('eins wieder abgelehnt');
    druecke('Schließen');
    expect(ablehnung()).toBe('zwei abgelehnt');
    druecke('Schließen');
    expect(ablehnung()).toBeUndefined();
  });

  test('„Öffnen“ nennt ihr Formular; ist es offen, geht nur sie', () => {
    druecke('zwei');
    druecke('eins');
    druecke('Öffnen');
    expect(onOeffnen).toHaveBeenCalledExactlyOnceWith('/a?eins');
    // Weg ist sie erst, wenn das Formular wirklich dasteht.
    expect(ablehnung()).toBe('eins abgelehnt');
    druecke('eins geöffnet');
    expect(ablehnung()).toBe('zwei abgelehnt');
  });

  test('das offene Formular nimmt nur die gezeigte weg, die andere rückt nach', () => {
    druecke('eins');
    druecke('eins, Status');
    druecke('Formular eins');
    expect(ablehnung()).toBe('eins abgelehnt');
    // Es steht schon da: „Öffnen“ hat dann nichts mehr zu tun, als sie zu räumen.
    druecke('Öffnen');
    expect(ablehnung()).toBeUndefined();
  });

  test('steht die eines anderen Formulars da, bleibt die eigene ungelesene', () => {
    druecke('eins');
    druecke('zwei');
    druecke('Formular eins');
    expect(ablehnung()).toBe('zwei abgelehnt');
    druecke('Schließen');
    expect(ablehnung()).toBe('eins abgelehnt');
  });

  test('„Schließen“ gibt den Fokus dorthin zurück, woher er kam', () => {
    druecke('eins');
    const vorher = screen.getByRole('button', { name: 'Erfolg' });
    act(() => vorher.focus());
    act(() => screen.getByRole('button', { name: 'Schließen' }).focus());
    druecke('Schließen');
    expect(vorher).toHaveFocus();
  });
});
