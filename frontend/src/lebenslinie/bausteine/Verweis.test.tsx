import { expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { Verweis } from './Verweis';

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
