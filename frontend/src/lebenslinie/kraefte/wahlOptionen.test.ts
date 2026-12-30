import { describe, expect, it } from 'vitest';
import { wahlOptionen } from './wahlOptionen';

describe('wahlOptionen', () => {
  it('macht aus den Gruppen eine Reihe, in der jeder Text einmal steht', () => {
    expect(
      wahlOptionen([
        { value: 'einsatz', label: 'Nur im Einsatz' },
        { label: 'Räume', options: [{ value: 'br:1', label: 'Nord' }] },
        {
          label: 'Abschnitte',
          options: [
            { value: 'abschnitt:1', label: 'Nord' },
            { value: 'abschnitt:2', label: 'Nord' },
          ],
        },
      ]),
    ).toEqual([
      { wert: 'einsatz', text: 'Nur im Einsatz' },
      { wert: 'br:1', text: 'Nord' },
      { wert: 'abschnitt:1', text: 'Nord (Abschnitte)' },
      { wert: 'abschnitt:2', text: 'Nord (Abschnitte, 2)' },
    ]);
  });

  it('nennt an einer gesperrten Gruppe die Sache und den Grund', () => {
    expect(
      wahlOptionen([
        {
          label: 'Einsatzabschnitte',
          options: [{ value: 'x', label: 'Keine Berechtigung', disabled: true }],
        },
      ]),
    ).toEqual([{ wert: 'x', text: 'Einsatzabschnitte', gesperrt: 'Keine Berechtigung' }]);
  });
});
