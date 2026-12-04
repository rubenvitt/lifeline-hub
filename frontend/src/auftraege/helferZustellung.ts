/**
 * Hinweis an der Empfängerzeile eines Auftrags zur Helfer-App (Stufe 2, ADR-0111): an wie viele
 * Helfer-Apps die Zeile ging, oder welcher Helfer quittiert hat. `null`, wenn keine Helfer-App
 * beteiligt ist.
 */
export function helferHinweis(e: {
  helfer_gesendet?: number | null;
  quittiert_at?: string | null;
  quittiert_von_helfer?: string | null;
}): string | null {
  if (e.quittiert_at && e.quittiert_von_helfer) {
    return `quittiert von ${e.quittiert_von_helfer} (Helfer-App)`;
  }
  const n = e.helfer_gesendet ?? 0;
  if (n <= 0) return null;
  return `an ${n} ${n === 1 ? 'Helfer-App' : 'Helfer-Apps'} gesendet`;
}

/**
 * Hinweis an der Empfängerzeile, wie sie zugestellt wird (LLH-2277): der Helfer-Hinweis, sonst
 * „ohne Zustellung“ für eine externe Stelle und eine frei getippte Funktion, an denen kein Konto
 * hängt. Alle anderen Empfänger erreicht ein Hinweis in der App (Einheit, Abschnitt und Fahrzeug
 * über ihre Führung), sie tragen keine Marke.
 */
export function zustellHinweis(e: {
  empfaenger_typ: string;
  funktion?: string | null;
  helfer_gesendet?: number | null;
  quittiert_at?: string | null;
  quittiert_von_helfer?: string | null;
}): string | null {
  const helfer = helferHinweis(e);
  if (helfer) return helfer;
  const ohneKonto =
    e.empfaenger_typ === 'extern' || (e.empfaenger_typ === 'funktion' && !e.funktion);
  return ohneKonto ? 'ohne Zustellung' : null;
}
