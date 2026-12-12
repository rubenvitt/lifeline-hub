import { Button, Flex, Modal, theme } from 'antd';
import { Stapel } from '../components/instrument';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { UngewoehnlichHinweis } from '../components/ungewoehnlich';

/**
 * Die Rückfrage vor der endgültigen Freigabe eines Entwurfs, geteilt von Befehl und Lagebericht.
 *
 * Kein `modal.confirm`: dessen `content` wird beim AUFRUF eingefroren, ein
 * `<SpeicherFehler fehler={mutation.error}>` darin rendert nicht nach. Stattdessen ein
 * kontrolliertes `<Modal>` wie `EntwurfNavigationSchutz`.
 *
 * Der Grund steht IM Dialog: `mask={{ closable: false }}` dunkelt die Seite ab, ein Seiten-Alert
 * wäre unsichtbar, und ein Toast wäre nach drei Sekunden weg. Der Erfolg bleibt beim Toast —
 * der Dialog ist dann zu.
 */

interface Props {
  offen: boolean;
  /** „Befehl freigeben?" / „Lagebericht freigeben?" */
  titel: string;
  /** Was die Freigabe endgültig macht — ein ganzer Satz. */
  warnung: string;
  /** Wohin der Text außerdem geht, ein ganzer Satz (Lagebericht: Lagebild-Links, LLH-2334). */
  hinweis?: string;
  /** Grund eines gescheiterten Speicher-Vorlaufs — `schutz.speicherFehler`. */
  speicherFehler: unknown;
  /** Grund eines gescheiterten `POST …/freigeben` — `freigebenMutation.error`. */
  freigabeFehler: unknown;
  /**
   * Speicher-Vorlauf ODER Freigabe ist unterwegs. Dann gibt es keinen Ausgang: Knopf, Kreuz und
   * Escape sind gesperrt (LLH-1885, `frontend/AGENTS.md`, LFH-1077).
   */
  laeuft: boolean;
  /** Eine Prüfung vor der Freigabe läuft noch (Namen in der Zusammenfassung, LLH-2334): bis sie da
   * ist, ist nur „Freigeben“ gesperrt, Abbrechen geht. */
  prueftNoch?: boolean;
  /**
   * Ungewöhnlich, aber erlaubt (LLH-2468, `components/ungewoehnlich.tsx`): der Grund mit dem Wert,
   * etwa „Zeitstand liegt 25 min in der Zukunft“. Er steht in Achtung unter der Warnung, und der
   * Knopf heißt „Trotzdem freigeben“: der Dialog ist schon die Rückfrage.
   */
  ungewoehnlich?: string | null;
  onAbbrechen: () => void;
  onFreigeben: () => void;
}

/**
 * Welcher der beiden Gründe im Dialog steht — rein und exportiert.
 *
 * Der Flow hat ZWEI Fehlerquellen: erst den Speicher-Vorlauf (`/freigeben` prüft den
 * persistierten Stand), dann den Übergang selbst — mit verschiedenen Überschriften („Nicht
 * gespeichert" / „Freigabe fehlgeschlagen").
 *
 * VORRANG HAT DER SPEICHERFEHLER: scheitert der Vorlauf, läuft die Freigabe nicht, ein stehender
 * `freigabeFehler` stammt dann aus einem früheren Versuch. Der Speicherfehler selbst kann nicht
 * veralten, er fällt bei jedem gelungenen Speichern.
 */
export function freigabeGrund(
  speicherFehler: unknown,
  freigabeFehler: unknown,
): { fehler: unknown; titel: string } | null {
  if (speicherFehler != null) return { fehler: speicherFehler, titel: 'Nicht gespeichert' };
  if (freigabeFehler != null) return { fehler: freigabeFehler, titel: 'Freigabe fehlgeschlagen' };
  return null;
}

export default function FreigabeDialog({
  offen,
  titel,
  warnung,
  hinweis,
  speicherFehler,
  freigabeFehler,
  laeuft,
  prueftNoch,
  ungewoehnlich,
  onAbbrechen,
  onFreigeben,
}: Props) {
  const { token } = theme.useToken();
  const grund = freigabeGrund(speicherFehler, freigabeFehler);

  return (
    <Modal
      title={titel}
      open={offen}
      onCancel={onAbbrechen}
      closable={!laeuft}
      keyboard={!laeuft}
      // Wie bei `Modal.confirm`: ein Fehlklick neben den Dialog darf einen gezeigten Grund nicht
      // wegräumen.
      mask={{ closable: false }}
      footer={
        <Flex gap={token.marginSM} wrap justify="end">
          <Button disabled={laeuft} onClick={onAbbrechen}>
            Abbrechen
          </Button>
          <Button type="primary" loading={laeuft} disabled={prueftNoch} onClick={onFreigeben}>
            {ungewoehnlich ? 'Trotzdem freigeben' : 'Freigeben'}
          </Button>
        </Flex>
      }
    >
      <Stapel abstand="sm">
        <span>{warnung}</span>
        {hinweis && <span>{hinweis}</span>}
        <UngewoehnlichHinweis>{ungewoehnlich}</UngewoehnlichHinweis>
        {grund !== null && <SpeicherFehler fehler={grund.fehler} titel={grund.titel} />}
      </Stapel>
    </Modal>
  );
}
