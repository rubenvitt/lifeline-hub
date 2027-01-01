import { einsatzKeys } from '../../api/queryKeys';
import type { Person } from '../../api/types';
import { lagebildKuerzen } from '../../offline/lagebildKuerzung';

/** Eine angetroffene Person ohne Sichtung und ohne jede Angabe. Nur für Tests. */
export const person = (nr: number, teil: Partial<Person> = {}): Person =>
  ({
    id: nr + 100,
    einsatz_id: 7,
    registrier_nr: nr,
    status: 'betroffen',
    versorgung: 'offen',
    erfasst_at: '2026-12-31 18:00:00',
    erfasst_von: 9,
    geaendert_at: '2026-12-31 18:00:00',
    ...teil,
  }) as Person;

/** Gesichtet um `zeit`, „18:05“. */
export const gesichtet = (kategorie: string, zeit = '18:05'): Partial<Person> => ({
  aktuelle_sichtung: kategorie as Person['aktuelle_sichtung'],
  aktuelle_sichtung_at: `2026-12-31 ${zeit}:00`,
});

/** Die Person, wie sie nach einem Neustart ohne Netz von der Platte kommt. */
export const kuerzeFuerPlatte = (p: Person): Person =>
  (
    lagebildKuerzen({ queryKey: einsatzKeys.personen(7), state: { data: [p] } }).state
      .data as Person[]
  )[0];
