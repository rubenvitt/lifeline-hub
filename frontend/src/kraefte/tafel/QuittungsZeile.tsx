import { Button } from 'antd';
import { Stapel, schriftStil, useRollen } from '../../components/instrument';
import { IconKreuz } from '../../icons';
import type { Quittung } from './useUmgliedern';

/**
 * Stehende Quittung über der Tafel (LLH-2541): „Tim Exempel → Betreuungsgruppe · Rückgängig“.
 * Steht bis zum nächsten Schritt oder 10 min (`useUmgliedern`) und nimmt keinen Fokus. Sie
 * schwebt unten über der Tafel (`KraefteTafel`, `quittung`) und rückt darum keine Karte.
 */
export default function QuittungsZeile({
  quittung,
  onRueckgaengig,
  onSchliessen,
}: {
  quittung: Quittung | null;
  onRueckgaengig: () => void;
  onSchliessen: () => void;
}) {
  const { token, rollen } = useRollen();
  if (!quittung) return null;
  const { text, fehler, laeuft, richtung, endgueltig } = quittung;
  const rueckgaengigMoeglich = !endgueltig && !(fehler != null && richtung === 'vor');
  return (
    <div
      data-lfh="tafel-quittung"
      role="status"
      style={{
        border: `1px solid ${rollen.linie}`,
        paddingInline: token.paddingXS,
        background: rollen.flaeche,
      }}
    >
      <Stapel richtung="zeile" abstand="xs" ausrichten="mitte" umbruch>
        <span style={schriftStil('text')}>{text}</span>
        {fehler != null && (
          <span data-lfh="tafel-quittung-fehler" style={{ color: rollen.alarm }}>
            {richtung === 'vor'
              ? `Nicht gespeichert: ${fehler}`
              : `Nicht zurückgenommen: ${fehler}`}
          </span>
        )}
        {rueckgaengigMoeglich && (
          <Button type="link" onClick={onRueckgaengig} loading={laeuft} disabled={laeuft}>
            Rückgängig
          </Button>
        )}
        <Button
          type="text"
          onClick={onSchliessen}
          aria-label="Quittung schließen"
          icon={
            <span aria-hidden="true" style={{ display: 'inline-flex' }}>
              <IconKreuz size={16} />
            </span>
          }
        />
      </Stapel>
    </div>
  );
}
