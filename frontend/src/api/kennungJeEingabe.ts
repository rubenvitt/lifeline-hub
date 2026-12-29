import { neueClientId } from '../offline/clientId';

/** Kennungen, deren Anfrage noch nicht gelang, je Abdruck der Eingabe. */
const offen = new Map<string, string>();

/**
 * Sendet eine Anlage mit Idempotenzschlüssel (LLH-2695). Bricht die Verbindung ab, nachdem der
 * Server geschrieben hat, sieht die Person einen Fehler und drückt noch einmal: Dieselbe Eingabe
 * (`abdruck`) bekommt dann dieselbe `client_id`, und der Server liefert die erste Anlage, statt
 * noch einmal anzulegen. Erst ein Erfolg beendet die Kennung. Nach einer Ablehnung bleibt sie
 * ohne Folgen: Der Server hat unter ihr nichts gespeichert und prüft den nächsten Versuch neu. Sie
 * lebt im Speicher des Tabs; ein Neuladen beendet sie.
 */
export async function mitKennung<T>(
  abdruck: readonly unknown[],
  send: (clientId: string) => Promise<T>,
): Promise<T> {
  const schluessel = JSON.stringify(abdruck);
  const clientId = offen.get(schluessel) ?? neueClientId();
  offen.set(schluessel, clientId);
  const antwort = await send(clientId);
  offen.delete(schluessel);
  return antwort;
}
