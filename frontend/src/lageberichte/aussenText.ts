/**
 * Texte zum Weg der Zusammenfassung nach außen (LLH-2334): an die Links des Lagebilds für Externe
 * der Stufe „Lagebild“ und an die externen Lagemonitore, hier und an jedem Spiegel des Einsatzes
 * (LLH-2586). Zahlen vom Server (`POST …/situation-reports/outbound-check`).
 */

/** Ein Spiegel des Einsatzes; ohne Zahlen, solange er keine genannt hat. */
interface SpiegelEmpfaenger {
  instance: string;
  links?: number | null;
  monitors?: number | null;
}

interface Empfaenger {
  links: number;
  monitors: number;
  mirrors?: readonly SpiegelEmpfaenger[];
}

function empfaenger(links: number, monitors: number): string | null {
  const teile = [
    links > 0 && `${links} ${links === 1 ? 'Lagebild-Link' : 'Lagebild-Links'}`,
    monitors > 0 && `${monitors} ${monitors === 1 ? 'externen Monitor' : 'externe Monitore'}`,
  ].filter(Boolean);
  return teile.length > 0 ? teile.join(' und ') : null;
}

function aufzaehlung(namen: readonly string[]): string {
  const zitiert = namen.map((n) => `„${n}“`);
  return zitiert.length > 1
    ? `${zitiert.slice(0, -1).join(', ')} und ${zitiert[zitiert.length - 1]}`
    : zitiert.join('');
}

export function aussenSatz({ links, monitors, mirrors = [] }: Empfaenger): string {
  const hier = empfaenger(links, monitors);
  const ueber: string[] = [];
  const ungemeldet: string[] = [];
  for (const m of mirrors) {
    if (m.links == null || m.monitors == null) {
      ungemeldet.push(m.instance);
      continue;
    }
    const dort = empfaenger(m.links, m.monitors);
    if (dort) ueber.push(`über „${m.instance}“ an ${dort}`);
  }
  // Ein Spiegel, der noch keine Zahl genannt hat, kann sie trotzdem weitergeben.
  const dazu =
    ungemeldet.length > 0
      ? `, dazu, was ${aufzaehlung(ungemeldet)} ${ungemeldet.length === 1 ? 'ausgibt' : 'ausgeben'}`
      : '';
  if (!hier && ueber.length === 0) {
    // Ein Link kann nach der Freigabe noch ausgegeben werden und zeigt sie dann.
    return `Geht mit der Freigabe an Lagebild-Links und externe Monitore, sobald welche ausgegeben sind${dazu}. Namen gehören nicht hinein.`;
  }
  const orte = hier ? [ueber.length > 0 ? `hier an ${hier}` : `an ${hier}`, ...ueber] : ueber;
  return `Geht mit der Freigabe nach außen: ${orte.join(', ')}${dazu}. Namen gehören nicht hinein.`;
}

/** Grund für „Trotzdem freigeben“, wenn die Zusammenfassung Namen aus dem Einsatz nennt. */
export function namenGrund(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  return names.length === 1
    ? `Die Zusammenfassung enthält einen Namen aus dem Einsatz: ${names[0]}.`
    : `Die Zusammenfassung enthält Namen aus dem Einsatz: ${names.join(', ')}.`;
}
