import type { PzcLists } from '../api/types';

/**
 * Zwei PZC-Listen in der Form von `GET /api/pzc-lists` (LLH-2549), gekürzt auf je zwei Codes. Der
 * Standard-Handler in `test/server.ts` liefert sie; die Einstellungsseiten bieten sie zur Wahl.
 */
export const PZC_LISTEN: PzcLists = {
  default_key: 'ost-1.1',
  lists: [
    {
      key: 'by-2023-12',
      region: 'Bayern',
      title: 'Patientenzuweisungscodes Bayern',
      version: 'gültig ab 06.12.2023',
      valid_from: '2023-12-06',
      publisher: 'ILS/ZRF Nürnberg',
      source: 'https://example.org/pzc-bayern.pdf',
      notes: [],
      codes: [
        { number: '131', text: 'Reanimation laufend', group: 'Reanimation' },
        { number: '332', text: 'STEMI', group: 'Erkrankungen – Brustschmerz' },
      ],
    },
    {
      key: 'ost-1.1',
      region: 'Berlin, Brandenburg, Sachsen, Sachsen-Anhalt',
      title: 'Patientenzuweisungscode (PZC) - Brandenburg / Bund',
      version: 'Version 1.1 (11.11.2022), gültig ab 01.02.2024',
      valid_from: '2024-02-01',
      publisher: 'Leitstelle Nordost',
      source: 'https://example.org/pzc-ost.pdf',
      notes: [],
      codes: [
        { number: '131', text: 'Reanimation laufend / intermittierend', group: 'Reanimation' },
        {
          number: '332',
          text: 'STEMI / „OMI“',
          group: 'Erkrankungen – Brustschmerz',
          urgencies: [1],
        },
      ],
    },
  ],
};
