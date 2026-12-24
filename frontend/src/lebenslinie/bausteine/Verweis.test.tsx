import { beforeAll, expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { Verweis } from './Verweis';

beforeAll(() => applyLebenslinieCss('Verweis'));

test('ein Verweis führt ohne Neuladen zum Ziel', async () => {
  const router = createMemoryRouter([
    { path: '/', element: <Verweis ziel="/einheiten/7">1. Zug</Verweis> },
    { path: '/einheiten/7', element: <h1>Akte</h1> },
  ]);
  render(<RouterProvider router={router} />);
  const verweis = screen.getByRole('link', { name: '1. Zug' });
  expect(verweis).toHaveAttribute('href', '/einheiten/7');
  await userEvent.click(verweis);
  expect(await screen.findByRole('heading', { name: 'Akte' })).toBeVisible();
});

// Eine Höhe im Fluss schiebt Nachbarn weg; ein überlagertes Ziel fing deren Druck ab.
test.each([
  ['maus', 'auto'],
  ['hand', '48px'],
  ['handschuh', '72px'],
] as const)('%s: das Ziel ist die Höhe des Verweises selbst', (hand, hoehe) => {
  render(
    <MemoryRouter>
      <LebenslinieWurzel hand={hand}>
        <Verweis ziel="/einheiten/7">1. Zug</Verweis>
      </LebenslinieWurzel>
    </MemoryRouter>,
  );
  const verweis = screen.getByRole('link', { name: '1. Zug' });
  expect(getComputedStyle(verweis).minHeight).toBe(hoehe);
});
