/**
 * Texte zum Weg der Zusammenfassung nach außen (LLH-2334): an die Links des Lagebilds für Externe
 * der Stufe „Lagebild“ und an die externen Lagemonitore. Zahlen vom Server
 * (`POST …/situation-reports/outbound-check`).
 */

export function aussenSatz({ links, monitors }: { links: number; monitors: number }): string {
  const teile = [
    links > 0 && `${links} ${links === 1 ? 'Lagebild-Link' : 'Lagebild-Links'}`,
    monitors > 0 && `${monitors} ${monitors === 1 ? 'externen Monitor' : 'externe Monitore'}`,
  ].filter(Boolean);
  if (teile.length === 0) {
    // Ein Link kann nach der Freigabe noch ausgegeben werden und zeigt sie dann.
    return 'Geht mit der Freigabe an Lagebild-Links und externe Monitore, sobald welche ausgegeben sind. Namen gehören nicht hinein.';
  }
  return `Geht mit der Freigabe nach außen: an ${teile.join(' und ')}. Namen gehören nicht hinein.`;
}

/** Grund für „Trotzdem freigeben“, wenn die Zusammenfassung Namen aus dem Einsatz nennt. */
export function namenGrund(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  return names.length === 1
    ? `Die Zusammenfassung enthält einen Namen aus dem Einsatz: ${names[0]}.`
    : `Die Zusammenfassung enthält Namen aus dem Einsatz: ${names.join(', ')}.`;
}
