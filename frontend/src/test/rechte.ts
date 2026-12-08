import type { EinsatzRolle } from '../api/types';
import { MODUL_KEYS, istModulAusblendbar } from '../einsatz/modulRegistry';
import { EINSATZ_RECHTE, ERFASSBARE_MODULE, modulRecht } from '../einsatz/rechte';

/**
 * Rechte der mitgelieferten Einsatzrollen für Testdaten (LLH-2282), Spiegel von `mitgeliefert` in
 * `src/einsatz/recht.rs`. Die Oberfläche fragt `meine_rechte`, nie `meine_rolle`: ein Fixture mit
 * Rolle braucht deshalb die passenden Rechte. Vervollständigt wie vom Server (schreiben bringt
 * erfassen mit).
 */
const ERFASSEN = ERFASSBARE_MODULE.map((m) => modulRecht(m, 'record'));
const SCHREIBEN = [
  ...MODUL_KEYS.filter(istModulAusblendbar).map((m) => modulRecht(m, 'write')),
  ...ERFASSEN,
];

const MITGELIEFERT: Record<EinsatzRolle, readonly string[]> = {
  einsatzleitung: [...SCHREIBEN, ...EINSATZ_RECHTE],
  fuehrungspersonal: [...SCHREIBEN, 'incident:edit', 'incident:leadership'],
  mitarbeit: ERFASSEN,
  beobachter: [],
};

/** Die Rechte der mitgelieferten Rolle; ohne Rolle (Fremdleser) keine. Nimmt auch eine
 *  Zeichenkette, weil manche Tests die Rolle als `string` durchreichen; eine unbekannte trägt keine
 *  Rechte. */
export function rechteFuer(rolle: EinsatzRolle | string | null | undefined): string[] {
  return rolle != null && rolle in MITGELIEFERT ? [...MITGELIEFERT[rolle as EinsatzRolle]] : [];
}

/** Ein gekoppeltes Gerät: die Rechte der geliehenen Rolle ohne `incident:leadership`. */
export function geraeteRechteFuer(rolle: EinsatzRolle): string[] {
  return rechteFuer(rolle).filter((r) => r !== 'incident:leadership');
}
