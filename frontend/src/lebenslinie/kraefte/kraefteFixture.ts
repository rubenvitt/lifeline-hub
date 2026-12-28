import type {
  EinsatzAnzeige,
  EinsatzPersonal,
  Einheit,
  Einsatzabschnitt,
  Rueckmeldungen,
} from '../../api/types';
import { rechteFuer } from '../../test/rechte';

/** Die Daten der Tests der Kräftetafel. */

export const EINSATZ = {
  id: 7,
  bezeichnung: 'Übung',
  status: 'aktiv',
  einsatzart: 'uebung',
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
} as EinsatzAnzeige;

export const abschnitt = (id: number, name: string, teil: Partial<Einsatzabschnitt> = {}) =>
  ({ id, einsatz_id: 7, ueber_abschnitt_id: null, name, sortier: id, ...teil }) as Einsatzabschnitt;
const ABSCHNITT_NAMEN = new Map([
  [10, 'Sanitätsdienst'],
  [11, 'Betreuung'],
]);
export const einheit = (id: number, name: string, abschnitt_id: number | null, teil = {}) =>
  ({
    id,
    einsatz_id: 7,
    name,
    abschnitt_id,
    abschnitt_name: ABSCHNITT_NAMEN.get(abschnitt_id ?? 0) ?? null,
    ueber_einheit_id: null,
    sortier: id,
    personal_mitglieder: [],
    fahrzeug_mitglieder: [],
    material_mitglieder: [],
    sprechgruppen: [],
    verbindungen: [],
    status: { quelle: 'ohne', verteilung: [] },
    unangemeldet: false,
    ...teil,
  }) as unknown as Einheit;
export const person = (id: number, einheit_id: number | null) =>
  ({
    id,
    einsatz_id: 7,
    name: `Person ${id}`,
    einheit_id,
    fahrzeug_id: null,
    staerke_position: 'mannschaft',
    status_kategorie: 'gebunden',
  }) as EinsatzPersonal;
export const KEINE_RUECKMELDUNGEN: Rueckmeldungen = {
  frist_min: 60,
  seit_eintreffen: [],
  einheiten: [],
  abschnitte: [],
};
