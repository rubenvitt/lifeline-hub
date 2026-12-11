import { useState } from 'react';
import { Button, theme } from 'antd';
import type { EinsatzAnzeige } from '../api/types';
import { suchTrefflaeche } from '../components/CommandPaletteTrigger';
import { IconPersonengruppe } from '../icons';
import HelferAlarmDialog from '../pages/einstellungen/HelferAlarmDialog';
import { rahmenFarben } from '../theme/tokens';
import { darfLeitungsaktion } from './schreibrecht';

/**
 * „Helfer alarmieren“ im Einsatzkopf (LLH-2567, Entscheidung Ruben 10.12.2026: zusätzlich zum
 * Bereich Helfer). Nur das Symbol, weil der Kopf eine Zeile bleibt (`frontend/AGENTS.md`,
 * „Kopfleiste: der Name hat Vorrang“); der Name steht als `aria-label` und Tooltip. Nur wer am
 * aktiven, selbst geführten Einsatz Helfer verwaltet (`incident:helpers`), sieht ihn.
 */
export default function HelferAlarmKopfKnopf({
  einsatz,
  zelle,
}: {
  einsatz: EinsatzAnzeige;
  zelle: React.CSSProperties;
}) {
  const { token } = theme.useToken();
  const [offen, setOffen] = useState(false);
  if (!darfLeitungsaktion(einsatz, 'incident:helpers')) return null;
  return (
    <div data-lfh="kopf-helfer-alarm" style={zelle}>
      <Button
        type="text"
        aria-label="Helfer alarmieren"
        title="Helfer alarmieren"
        icon={<IconPersonengruppe size={20} />}
        onClick={() => setOffen(true)}
        style={{ color: rahmenFarben.text, minHeight: suchTrefflaeche(token) }}
      />
      <HelferAlarmDialog
        einsatzId={einsatz.id}
        offen={offen}
        onSchliessen={() => setOffen(false)}
      />
    </div>
  );
}
