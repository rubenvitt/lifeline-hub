import { ApiError } from '../api/client';

/**
 * Beginn der Antwort des Servers, wenn die `client_id` schon für einen anderen Eintrag steht
 * (`CLIENT_ID_KONFLIKT` in `crates/lifeline-einsatz/src/etb/repo.rs`). Einen eigenen Fehlercode trägt sie
 * nicht, der Text ist der Vertrag; eine 409 heißt auch „Einsatz ist abgeschlossen“.
 */
export const KENNUNG_KONFLIKT = 'client_id bereits für einen anderen Eintrag verwendet';

/** Steht aus demselben Entwurf schon ein anderer Eintrag im ETB? */
export const isKennungKonflikt = (e: unknown): boolean =>
  e instanceof ApiError && e.status === 409 && e.message.startsWith(KENNUNG_KONFLIKT);

/** Was dann dasteht. `taste` ist der Knopf, der einen zweiten Eintrag anlegt. */
export const describeSchonImEtb = (nicht: string, taste: string): string =>
  `${nicht}: Aus diesem Entwurf steht schon ein Eintrag im ETB, mit anderem Text oder anderen Dateien. ` +
  `Dort nachsehen. „${taste}“ legt einen zweiten an.`;
