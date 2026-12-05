import { describe, expect, it } from 'vitest';
import type { EinheitVorlage } from '../api/types';
import {
  vorlagenJeMaterial,
  vorlagenMitFahrzeug,
  vorlagenMitPerson,
} from './vorlagenVerweise';

function vorlage(teil: Partial<EinheitVorlage> & Pick<EinheitVorlage, 'id' | 'name'>): EinheitVorlage {
  return {
    aktiv: true,
    fahrzeuge: [],
    ist_demo: false,
    material: [],
    personal: [],
    quali_soll_eigen: false,
    soll_eigen: false,
    sortier: 0,
    typ_id: 1,
    typ_label: 'Gruppe',
    ...teil,
  };
}

const rtw = {
  auch_in: [],
  dienststatus: 'in_dienst' as const,
  fahrzeug_id: 7,
  funkrufname: 'RTW 1',
  ist_demo: false,
};

const vorlagen: EinheitVorlage[] = [
  vorlage({
    id: 1,
    name: 'San-Gruppe',
    fahrzeuge: [rtw],
    personal: [
      {
        auch_in: [],
        dienststatus: 'in_dienst',
        ist_demo: false,
        name: 'Anna',
        personal_id: 3,
        fahrzeug_id: 7,
        staerke_position: 'unterfuehrer',
      },
    ],
    material: [
      {
        id: 11,
        art: 'verbrauchsgut',
        bezeichnung: 'Decke',
        dienststatus: 'in_dienst',
        ist_demo: false,
        material_id: 5,
        menge: 4,
        fahrzeug_id: 7,
      },
      {
        id: 12,
        art: 'verbrauchsgut',
        bezeichnung: 'Decke',
        dienststatus: 'in_dienst',
        ist_demo: false,
        material_id: 5,
        menge: 2,
      },
    ],
  }),
  vorlage({
    id: 2,
    name: 'Reserve',
    aktiv: false,
    personal: [
      {
        auch_in: [],
        dienststatus: 'in_dienst',
        ist_demo: false,
        name: 'Anna',
        personal_id: 3,
      },
    ],
  }),
];

describe('vorlagenMitFahrzeug', () => {
  it('nennt jede Vorlage, die das Fahrzeug führt, mit Name und Aktivstand', () => {
    expect(vorlagenMitFahrzeug(vorlagen, 7)).toEqual([
      { vorlageId: 1, name: 'San-Gruppe', aktiv: true },
    ]);
  });

  it('ist leer für ein Fahrzeug ohne Vorlage', () => {
    expect(vorlagenMitFahrzeug(vorlagen, 99)).toEqual([]);
  });
});

describe('vorlagenMitPerson', () => {
  it('nennt Fahrzeug und Position der Stammbesetzung, auch in inaktiven Vorlagen', () => {
    expect(vorlagenMitPerson(vorlagen, 3)).toEqual([
      {
        vorlageId: 1,
        name: 'San-Gruppe',
        aktiv: true,
        fahrzeug: { id: 7, funkrufname: 'RTW 1' },
        position: 'unterfuehrer',
      },
      { vorlageId: 2, name: 'Reserve', aktiv: false, fahrzeug: null, position: null },
    ]);
  });
});

describe('vorlagenJeMaterial', () => {
  it('führt je Position der Vorlage Menge und Ort, ohne Ort an der Einheit', () => {
    expect(vorlagenJeMaterial(vorlagen).get(5)).toEqual([
      {
        vorlageId: 1,
        name: 'San-Gruppe',
        aktiv: true,
        menge: 4,
        fahrzeug: { id: 7, funkrufname: 'RTW 1' },
      },
      { vorlageId: 1, name: 'San-Gruppe', aktiv: true, menge: 2, fahrzeug: null },
    ]);
  });

  it('kennt kein Material, das in keiner Vorlage steht', () => {
    expect(vorlagenJeMaterial(vorlagen).get(99)).toBeUndefined();
  });
});
