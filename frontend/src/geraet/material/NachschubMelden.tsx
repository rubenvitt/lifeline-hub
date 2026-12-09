import { Button } from 'antd';
import { useNavigate } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import { IconPapierflieger } from '../../icons';
import { geraetNachschubPfad } from '../../routing/deeplinks';
import { geraetDarf } from '../geraetSicht';

/**
 * Einstieg „Nachschub melden“ im Kopf des Reiters „Material“ und der Zählseite (LLH-2538): öffnet
 * die vorbelegte Meldung an die Einsatzleitung. Nur an den Material-Geräten (`nachschub-melden`);
 * eine Person meldet über ihre Seiten und fordert über die Nachforderung nach.
 */
export function NachschubMeldenKnopf() {
  const { geraet } = useAuth();
  const navigate = useNavigate();
  if (!geraet || !geraetDarf(geraet, 'nachschub-melden')) return null;
  return (
    <Button
      icon={<IconPapierflieger />}
      onClick={() => void navigate(geraetNachschubPfad(geraet.einsatz_id))}
    >
      Nachschub melden
    </Button>
  );
}

/**
 * Einstieg „Ausfall melden“ an einem Gerät (LLH-2538): die Meldung vorbelegt mit Gerät und Status.
 * `materialId` ist die Kennung des Postens am eigenen Ort.
 */
export function AusfallMeldenKnopf({ materialId }: { materialId: number }) {
  const { geraet } = useAuth();
  const navigate = useNavigate();
  if (!geraet || !geraetDarf(geraet, 'nachschub-melden')) return null;
  return (
    <Button
      icon={<IconPapierflieger />}
      onClick={() => void navigate(geraetNachschubPfad(geraet.einsatz_id, { ausfall: materialId }))}
    >
      Ausfall melden
    </Button>
  );
}
