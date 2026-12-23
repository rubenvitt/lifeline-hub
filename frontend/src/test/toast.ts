import { screen, waitFor, type Matcher } from '@testing-library/react';
import { expect } from 'vitest';

/**
 * Wartet, bis ein antd-Toast (`message`, `notification`) mit dem Text SICHTBAR steht, und gibt
 * sein Element zurück (LLH-2641).
 *
 * `expect(await screen.findByText(…)).toBeVisible()` wackelt bei Toasts: antd hängt die Meldung
 * schon in der Einblendphase `*-fade-appear-start` ein (Deckkraft 0) und schaltet erst einen
 * Bildtakt später auf `*-appear-active` (Deckkraft 1). `findByText` gibt das Element zurück,
 * sobald es im DOM ist; trifft die Prüfung unter Last in dieses Fenster, scheitert `toBeVisible`
 * einmalig, ohne erneut zu versuchen. Hier steht die Sichtbarkeit IM `waitFor`.
 */
export async function findeToast(text: Matcher): Promise<HTMLElement> {
  return waitFor(() => {
    const element = screen.getByText(text);
    expect(element).toBeVisible();
    return element;
  });
}
