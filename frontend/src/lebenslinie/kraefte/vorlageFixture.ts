import type {
  EinheitVorlage,
  VorlageVorschau,
  VorschauFahrzeug,
  VorschauPersonal,
} from '../../api/types';

/** Eine Vorlage für die Tests: Sanitätszug mit 11-1, darunter die Rettungsstaffel mit 83-1 und zwei Personen. */

export const vorschauFahrzeug = (
  fahrzeug_id: number,
  funkrufname: string,
  teil: Partial<VorschauFahrzeug> = {},
): VorschauFahrzeug => ({
  fahrzeug_id,
  funkrufname,
  fahrzeugtyp: 'RTW',
  zustand: 'neu',
  ...teil,
});

export const vorschauPerson = (
  personal_id: number,
  name: string,
  teil: Partial<VorschauPersonal> = {},
): VorschauPersonal => ({
  personal_id,
  name,
  staerke_position: 'mannschaft',
  zustand: 'neu',
  einheitsfuehrer: false,
  ...teil,
});

export const vorschau = (teil: Partial<VorlageVorschau> = {}): VorlageVorschau => ({
  vorlage_id: 1,
  stand: 'a1',
  fahrzeuge_gesperrt: false,
  personal_gesperrt: false,
  material_gesperrt: false,
  knoten: [
    {
      vorlage_id: 1,
      name: 'Sanitätszug',
      typ_id: 4,
      typ_label: 'Zug',
      soll: { fuehrer: 1, unterfuehrer: 3, mannschaft: 18 },
      soll_eigen: false,
      fahrzeuge: [vorschauFahrzeug(101, '11-1', { fahrzeugtyp: 'ELW 1' })],
      personal: [],
      material: [],
    },
    {
      vorlage_id: 2,
      ueber_vorlage_id: 1,
      name: 'Rettungsstaffel',
      typ_id: 2,
      typ_label: 'Staffel',
      soll_eigen: false,
      fahrzeuge: [vorschauFahrzeug(102, '83-1')],
      personal: [
        vorschauPerson(201, 'Anna', { fahrzeug_id: 102 }),
        vorschauPerson(202, 'Bernd', { fahrzeug_id: 102 }),
      ],
      material: [],
    },
  ],
  ...teil,
});

export const vorlage = (id: number, name: string, ueber_vorlage_id?: number) =>
  ({
    id,
    name,
    ueber_vorlage_id,
    typ_id: 4,
    typ_label: 'Zug',
    aktiv: true,
    ist_demo: false,
    sortier: id,
    fahrzeuge: [],
    personal: [],
    material: [],
  }) as unknown as EinheitVorlage;
