import { expect, test } from 'vitest';
import { nenntNeues } from './neues';

test.each([
  [['meldung-1'], [], '1 neue Meldung'],
  [['meldung-1', 'meldung-2', 'meldung-3'], [], '3 neue Meldungen'],
  [['eingang-1'], [], '1 neuer Eingang'],
  [
    ['meldung-1', 'eingang-1', 'eingang-2'],
    ['meldung-4'],
    '1 neue Meldung, 2 neue Eingänge, 1 weitere',
  ],
  [[], ['meldung-1'], '1 weitere Meldung'],
  [[], ['meldung-1', 'meldung-2', 'eingang-1'], '2 weitere Meldungen, 1 weiterer Eingang'],
])('%j und %j: %s', (neue, weitere, text) => {
  expect(nenntNeues(neue, weitere, 'Meldung')).toBe(text);
});

test('in der Sicht „Lage“ heißen sie Lagemeldungen', () => {
  expect(nenntNeues(['meldung-1', 'meldung-2'], [], 'Lagemeldung')).toBe('2 neue Lagemeldungen');
});
