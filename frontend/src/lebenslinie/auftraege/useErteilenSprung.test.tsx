import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { expect, it } from 'vitest';
import { einsatzKeys } from '../../api/queryKeys';
import { eintrag } from '../etb/etbFixture';
import { useErteilenSprung } from './useErteilenSprung';

it('merkt den Eintrag für das Formular; ein Doppeltipp ist ein Schritt: „zurück“ führt danach zum Eintrag, nicht ins Formular', async () => {
  const client = new QueryClient();
  let jump!: ReturnType<typeof useErteilenSprung>;
  function Seite() {
    jump = useErteilenSprung(7);
    return null;
  }
  const router = createMemoryRouter([{ path: '*', element: <Seite /> }], {
    initialEntries: ['/einsaetze/7/etb'],
  });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await act(async () => {
    jump({ art: 'eintrag', aus: eintrag(4) });
    jump({ art: 'eintrag', aus: eintrag(4) });
  });
  expect(router.state.location.search).toBe('?erteilen=etb-4');
  expect(client.getQueryData(einsatzKeys.etbEinzeln(7, 4))).toMatchObject({ id: 4 });
  await act(() => router.navigate(-1));
  expect(router.state.location.pathname).toBe('/einsaetze/7/etb');
});
