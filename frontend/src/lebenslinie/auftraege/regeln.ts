import type { Auftrag, AuftragEmpfaenger } from '../../api/types';

type Stand = Pick<Auftrag, 'bearbeitungsstatus'>;

/**
 * Was der Server an einem Auftrag annimmt (`crates/lifeline-einsatz/src/auftrag/repo.rs`). Eine Taste
 * steht nur da, wo er ja sagt; entscheiden tut er selbst.
 */
export const isAufgehoben = (a: Stand): boolean => a.bearbeitungsstatus === 'aufgehoben';

/** Auch noch nach Vollzug: Die Quittung ist nur spät. */
export const isQuittierbar = (a: Stand, e: Pick<AuftragEmpfaenger, 'quittiert_at'>): boolean =>
  !isAufgehoben(a) && a.bearbeitungsstatus !== 'abgenommen' && !e.quittiert_at;

/** Was jemand in der Helfer-App geantwortet hat, nimmt nur die Person selbst zurück. */
export const isQuittungZuruecknehmbar = (
  a: Stand,
  e: Pick<AuftragEmpfaenger, 'quittiert_at' | 'angenommen_at' | 'abgelehnt_at' | 'erledigt_at'>,
): boolean =>
  !isAufgehoben(a) && !!e.quittiert_at && !e.angenommen_at && !e.abgelehnt_at && !e.erledigt_at;

/** Quittung nicht nötig: Wer meldet, dass es getan ist, hat ihn auch bekommen. */
export const isVollziehbar = (a: Stand): boolean =>
  a.bearbeitungsstatus === 'offen' || a.bearbeitungsstatus === 'in_arbeit';

/** Bis zur Abnahme, also auch noch vollzogen. */
export const isAufhebbar = (a: Stand): boolean =>
  isVollziehbar(a) || a.bearbeitungsstatus === 'vollzogen';
