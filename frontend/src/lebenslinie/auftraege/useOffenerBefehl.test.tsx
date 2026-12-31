import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { einsatzKeys } from '../../api/queryKeys';
import { befehl } from './auftragFixture';
import { useOffenerBefehl } from './useOffenerBefehl';

/** Der einzelne Abruf kam bei 1000. */
const lies = (dataUpdatedAt: number) => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(
    einsatzKeys.befehl(7, 6),
    { ...befehl(6), titel: 'einzeln', abschnitte: [{ schluessel: 'lage', text: 'Text' }] },
    { updatedAt: 1000 },
  );
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const liste = [befehl(6, { titel: 'aus der Liste' })];
  return renderHook(() => useOffenerBefehl(7, 6, { liste, query: { dataUpdatedAt } }), { wrapper })
    .result.current;
};

describe('useOffenerBefehl', () => {
  it.each([
    ['die jüngere Liste', 2000, 'aus der Liste'],
    ['der jüngere einzelne Abruf', 500, 'einzeln'],
  ])('für den Kopf gilt %s, der Text kommt immer einzeln', (_, dataUpdatedAt, titel) => {
    const { befehl, text } = lies(dataUpdatedAt);
    expect(befehl?.titel).toBe(titel);
    expect(text?.[0].text).toBe('Text');
  });
});
