import { EINSATZ_KEYS } from '../api/queryKeys';
import type { FernmeldeFassung } from '../api/types';
import { fassungStatus } from '../fernmeldewesen/fassungStand';
import { serverJetztMs } from './serveruhr';

interface Eintrag {
  queryKey: readonly unknown[];
  state: { data?: unknown };
}

const istZahl = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

function istListe(key: readonly unknown[]): boolean {
  return key.length === 3 && key[0] === EINSATZ_KEYS.fernmeldewesen && key[2] === 'fassungen';
}

function istDokument(key: readonly unknown[]): boolean {
  return key.length === 4 && key[0] === EINSATZ_KEYS.fernmeldewesen && key[2] === 'fassungen';
}

/**
 * Welche Fassungen der Fernmeldepläne ohne Netz vorgehalten werden (LLH-2606, Entwurf freigegeben
 * 16.12.2026): von den Dokumenten (`[fernmeldewesen, einsatzId, 'fassungen', nummer]`) je Einsatz
 * nur die, die die Liste (`[…, 'fassungen']`) als „gilt“ oder „ab …“ führt, je Ausschnitt also
 * höchstens zwei. Eine Fassung, die erst später gilt, liegt so schon vorher auf der Platte. Ohne
 * Liste oder ohne Eintrag darin fällt das Dokument. Abgelöste fallen bei der nächsten Speicherung.
 *
 * Angewandt wie das Budget der Fremdebenen (`fremdebenenBudget.ts`) auf den zusammengeführten
 * Stand (Live + Vorrat) und vor dem `hydrate`, nie auf den Vorrat allein. Alle anderen Einträge
 * bleiben unverändert und in ihrer Reihenfolge.
 */
export function fassungenImVorhalt<E extends Eintrag>(
  eintraege: readonly E[],
  jetztMs: number = serverJetztMs(),
): E[] {
  const vorgehalten = new Map<number, Set<number>>();
  for (const e of eintraege) {
    const einsatzId = e.queryKey[1];
    if (!istListe(e.queryKey) || !istZahl(einsatzId) || !Array.isArray(e.state.data)) continue;
    const status = fassungStatus(e.state.data as FernmeldeFassung[], jetztMs);
    const nummern = new Set<number>();
    for (const [nummer, s] of status) if (s !== 'abgeloest') nummern.add(nummer);
    vorgehalten.set(einsatzId, nummern);
  }
  return eintraege.filter((e) => {
    if (!istDokument(e.queryKey)) return true;
    const [, einsatzId, , nummer] = e.queryKey;
    return istZahl(einsatzId) && istZahl(nummer) && !!vorgehalten.get(einsatzId)?.has(nummer);
  });
}
