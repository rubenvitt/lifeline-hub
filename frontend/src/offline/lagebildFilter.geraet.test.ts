import { describe, expect, it } from 'vitest';
import { QueryClient, dehydrate } from '@tanstack/react-query';
import { einsatzKeys } from '../api/queryKeys';
import { lagebildDehydrierOptionen, lagebildGeraetBinden } from './lagebildFilter';

// Ein gekoppeltes Gerät schreibt nur die Positivliste seiner Ansicht (LLH-2493, ADR-0165).
function geschriebeneKeys(qc: QueryClient): unknown[][] {
  return dehydrate(qc, lagebildDehydrierOptionen(qc)).queries.map((q) => q.queryKey as unknown[]);
}

function befuellt(): QueryClient {
  const qc = new QueryClient();
  qc.setQueryData(einsatzKeys.einsatz(5), { id: 5 });
  qc.setQueryData(einsatzKeys.personen(5), []);
  qc.setQueryData(einsatzKeys.uhsDetail(5, 3), { id: 3 });
  qc.setQueryData(einsatzKeys.uhsDetail(5, 4), { id: 4 });
  qc.setQueryData(einsatzKeys.person(5, 9), { id: 9 });
  qc.setQueryData(einsatzKeys.etbListe(5, {}), []);
  qc.setQueryData(einsatzKeys.einheiten(5), []);
  return qc;
}

describe('lagebildDehydrierOptionen mit Gerätebindung', () => {
  it('schreibt am UHS-Gerät nur die Liste der Ansicht und die eigene UHS', () => {
    const qc = befuellt();
    lagebildGeraetBinden(qc, { ansicht: 'uhs-tablet', einsatz_id: 5, stelle_id: 3 });
    expect(geschriebeneKeys(qc)).toEqual(
      expect.arrayContaining([
        einsatzKeys.einsatz(5),
        einsatzKeys.personen(5),
        einsatzKeys.uhsDetail(5, 3),
      ]),
    );
    expect(geschriebeneKeys(qc)).toHaveLength(3);
  });

  it('fällt ohne Bindung auf das Lagebild der Person zurück', () => {
    const qc = befuellt();
    lagebildGeraetBinden(qc, { ansicht: 'uhs-tablet', einsatz_id: 5, stelle_id: 3 });
    lagebildGeraetBinden(qc, null);
    const keys = geschriebeneKeys(qc);
    expect(keys).toEqual(expect.arrayContaining([einsatzKeys.etbListe(5, {})]));
    expect(keys).toEqual(expect.arrayContaining([einsatzKeys.einheiten(5)]));
  });
});
