import type { EinsatzRolle, IncidentRole, PermissionCatalog } from '../api/types';
import { MODUL_KEYS, istModulAusblendbar } from '../einsatz/modulRegistry';
import { EINSATZ_RECHTE, ERFASSBARE_MODULE, modulRecht } from '../einsatz/rechte';

/**
 * Rechte der mitgelieferten Einsatzrollen für Testdaten (LLH-2282), Spiegel von `mitgeliefert` in
 * `crates/lifeline-einsatz/src/einsatz/recht.rs`. Die Oberfläche fragt `meine_rechte`, nie `meine_rolle`: ein Fixture mit
 * Rolle braucht deshalb die passenden Rechte. Vervollständigt wie vom Server (schreiben bringt
 * erfassen mit); jede mitgelieferte Rolle liest alle Module (LLH-2526).
 */
export const LESEN = MODUL_KEYS.filter(istModulAusblendbar).map((m) => modulRecht(m, 'read'));
const ERFASSEN = ERFASSBARE_MODULE.map((m) => modulRecht(m, 'record'));
const SCHREIBEN = [
  ...MODUL_KEYS.filter(istModulAusblendbar).map((m) => modulRecht(m, 'write')),
  ...ERFASSEN,
];

const MITGELIEFERT: Record<EinsatzRolle, readonly string[]> = {
  einsatzleitung: [...LESEN, ...SCHREIBEN, ...EINSATZ_RECHTE],
  fuehrungspersonal: [...LESEN, ...SCHREIBEN, 'incident:edit', 'incident:leadership'],
  mitarbeit: [...LESEN, ...ERFASSEN],
  beobachter: LESEN,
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

/** Namen der mitgelieferten Rollen wie am Server (`name_mitgeliefert`, `routes/einsatzrolle.rs`). */
const NAMEN: Record<EinsatzRolle, string> = {
  einsatzleitung: 'Einsatzleitung',
  fuehrungspersonal: 'Führungspersonal',
  mitarbeit: 'Mitarbeit',
  beobachter: 'Beobachter',
};

/** Die vier mitgelieferten Rollen, wie `GET /api/incident-roles` sie zuerst liefert. */
export function mitgelieferteRollen(): IncidentRole[] {
  return (Object.keys(NAMEN) as EinsatzRolle[]).map((rolle) => ({
    builtin: rolle,
    name: NAMEN[rolle],
    permissions: rechteFuer(rolle),
    catalog_outdated: false,
    new_permissions: [],
    summary: rolle === 'beobachter' ? 'liest nur' : `Zusammenfassung ${NAMEN[rolle]}`,
  }));
}

/** Eine eigene Rolle der Organisation. */
export function eigeneRolle(over: Partial<IncidentRole> = {}): IncidentRole {
  return {
    id: 5,
    name: 'S2 Lage',
    description: 'Lage führen, Rest lesen',
    permissions: [...LESEN, 'module:lagekarte:write'],
    catalog_outdated: false,
    new_permissions: [],
    summary: 'schreibt in 1 Modul',
    ...over,
  };
}

/** Der Rechtekatalog wie `GET /api/incident-roles/catalog` (Spiegel von `katalog()`). */
export function rechteKatalog(): PermissionCatalog {
  const module = MODUL_KEYS.filter(istModulAusblendbar).flatMap((m) => [
    { key: modulRecht(m, 'read'), module: m, level: 'read', since: 2 },
    ...((ERFASSBARE_MODULE as readonly string[]).includes(m)
      ? [{ key: modulRecht(m, 'record'), module: m, level: 'record', since: 1 }]
      : []),
    { key: modulRecht(m, 'write'), module: m, level: 'write', since: 1 },
  ]);
  const einsatz = (keys: readonly string[]) => keys.map((key) => ({ key, since: 1 }));
  return {
    version: 2,
    groups: [
      { key: 'module', permissions: module },
      { key: 'incident_admin', permissions: einsatz(EINSATZ_RECHTE.slice(0, 6)) },
      { key: 'closing_privacy', permissions: einsatz(EINSATZ_RECHTE.slice(6, 10)) },
      { key: 'leadership', permissions: einsatz(EINSATZ_RECHTE.slice(10, 12)) },
      { key: 'exercise', permissions: einsatz(EINSATZ_RECHTE.slice(12)) },
    ],
  };
}
