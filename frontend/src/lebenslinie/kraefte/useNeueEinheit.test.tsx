import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Einheit } from '../../api/types';
import type { Tafel } from '../../kraefte/tafel/tafelKern';
import { useNeueEinheit } from './useNeueEinheit';

const einheit = { id: 7 } as Einheit;
const tafelMit = (...ids: number[]) =>
  ({
    ohne: { nichtUebernommen: [], karten: [] },
    spalten: [
      {
        key: 'nord',
        gruppen: [{ karten: ids.map((id) => ({ key: `eh-${id}`, einheitId: id, children: [] })) }],
      },
    ],
  }) as unknown as Tafel;

function setup(offen: number | null = null) {
  document.body.innerHTML = `
    <div class="ll-seite-inhalt" tabindex="-1"><div id="flaeche">
      <div id="block-eh-7" class="ll-einheit-zeilen" data-fokus-frei=""><button id="einheit-7"></button></div>
    </div></div>
    <button id="woanders"></button>`;
  const uebernehmen = vi.fn();
  const openKlappe = vi.fn();
  const wurzel = { current: document.getElementById('flaeche') };
  const hook = renderHook(
    (props: { einheiten: Einheit[]; tafel: Tafel; offen: number | null }) =>
      useNeueEinheit({ ...props, wurzel, uebernehmen, openKlappe }),
    { initialProps: { einheiten: [] as Einheit[], tafel: tafelMit(), offen } },
  );
  return { ...hook, uebernehmen, openKlappe };
}

afterEach(() => {
  document.body.innerHTML = '';
});

it('Hält die Tafel, wird die eigene Einheit übernommen; ihre Spalte geht auf, der Fokus zeigt sie', () => {
  const { result, rerender, uebernehmen, openKlappe } = setup();
  act(() => result.current(7));
  expect(uebernehmen).not.toHaveBeenCalled();
  rerender({ einheiten: [einheit], tafel: tafelMit(), offen: null });
  expect(uebernehmen).toHaveBeenCalled();
  rerender({ einheiten: [einheit], tafel: tafelMit(7), offen: null });
  expect(openKlappe).toHaveBeenCalledWith('nord');
  expect(document.getElementById('block-eh-7')).toHaveFocus();
});

it('Wer inzwischen woanders steht, behält den Fokus', () => {
  const { result, rerender } = setup();
  document.getElementById('woanders')!.focus();
  act(() => result.current(7));
  rerender({ einheiten: [einheit], tafel: tafelMit(7), offen: null });
  expect(document.getElementById('woanders')).toHaveFocus();
});

it('Ist inzwischen eine andere Akte offen, bewegt sich nichts zu ihr', () => {
  const { result, rerender, uebernehmen, openKlappe } = setup(3);
  act(() => result.current(7));
  rerender({ einheiten: [einheit], tafel: tafelMit(), offen: 3 });
  rerender({ einheiten: [einheit], tafel: tafelMit(7), offen: 3 });
  expect(uebernehmen).not.toHaveBeenCalled();
  expect(openKlappe).not.toHaveBeenCalled();
});

it('Kam keine Einheit dazu, bleibt der Fokus auf der Seite', () => {
  const { result } = setup();
  act(() => result.current(null));
  expect(document.querySelector('.ll-seite-inhalt')).toHaveFocus();
});
