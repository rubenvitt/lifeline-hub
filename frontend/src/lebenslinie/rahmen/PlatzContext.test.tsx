import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PlatzProvider, useHinweisOrt, useHinweisPlatz } from './PlatzContext';

function Ort() {
  const { setHinweisOrt, hasHinweis } = useHinweisPlatz();
  return <div ref={setHinweisOrt} data-testid="ort" data-haelt={hasHinweis} />;
}
function Hinweis({ isDa }: { isDa: boolean }) {
  useHinweisOrt(isDa);
  return null;
}

it('hält die Ortszeile, solange einer von zwei Hinweisen dasteht', () => {
  const baue = (a: boolean, b: boolean) => (
    <PlatzProvider>
      <Ort />
      <Hinweis isDa={a} />
      <Hinweis isDa={b} />
    </PlatzProvider>
  );
  const haelt = () => screen.getByTestId('ort').dataset.haelt;
  const { rerender } = render(baue(true, true));
  expect(haelt()).toBe('true');
  rerender(baue(true, false));
  expect(haelt()).toBe('true');
  rerender(baue(false, false));
  expect(haelt()).toBe('false');
});
