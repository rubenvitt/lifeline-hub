import { Typography } from 'antd';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { useRollen } from '../components/instrument';

/** Wortlaut — exportiert, damit Tests ihn nicht nachschreiben. */
export const VORFORMULIERT = 'Vorformuliert mit Sprachmodell';

/**
 * Marke „Vorformuliert mit Sprachmodell <DTG>“ im Kopf eines Abschnitts (LLH-2308, ADR-0178). Kind
 * eines `Form.Item` auf `['vorformuliert_at', <schlüssel>]` (`noStyle`), wie `UebernahmeStand`:
 * so ist das Feld eingehängt und wird mitgespeichert. Sie bleibt nach einem Bearbeiten stehen;
 * ohne Stand steht nichts. Auf Papier nennt die Lesefassung die Abschnitte (`LageberichtText`).
 */
export default function VorformuliertMarke({ value }: { value?: string | null }) {
  const { token } = useRollen();
  if (!value) return null;
  return (
    <Typography.Text
      className="lagebericht-no-print"
      data-lfh="vorformuliert"
      type="warning"
      style={{ display: 'block', marginBottom: token.marginXXS }}
    >
      {VORFORMULIERT} <ZeitAnzeige wert={value} />
    </Typography.Text>
  );
}
