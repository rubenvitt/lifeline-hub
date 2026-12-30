import { Alert } from 'antd';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { FRAME_QUERY } from '../api/frameQuery';
import { loadHelfer } from '../api/helfer';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzAnzeige } from '../api/types';
import { einsatzHelferPfad } from '../routing/deeplinks';
import { hatRecht, istSpiegel } from './schreibrecht';

/** „1 Helfer wartet auf Bestätigung“, „3 Helfer warten auf Bestätigung“. */
export function helferWartenText(anzahl: number): string {
  return anzahl === 1
    ? '1 Helfer wartet auf Bestätigung'
    : `${anzahl} Helfer warten auf Bestätigung`;
}

/**
 * Hinweisband unter der Kopfleiste (Helfer-App, Spec „Oberfläche → Kopfzeile“): wartende Helfer,
 * damit niemand eine Stunde im Wartezustand hängt. Nur wer Helfer verwaltet (`incident:helpers`,
 * LLH-2282) sieht es und fragt die Helfer ab (der Server lässt nur ihn zu); die Zahl folgt dem
 * Ereignis `helfer`. `info`, weil nichts brennt: die Anmeldung verfällt nach zwei Stunden von selbst.
 *
 * Am Spiegel entfällt es (LLH-2422): dort entscheidet die führende Gegenstelle, der Bereich „Helfer“
 * zeigt „wartet am ELW“ ohne Knopf. Ein Band ohne Handlung widerspräche „Ein Hinweis trägt seinen
 * Ausweg“ (LLH-2274); am ELW meldet dessen eigenes Band dieselbe Anmeldung.
 */
export default function HelferWartenBand({ einsatz }: { einsatz: EinsatzAnzeige }) {
  const verwaltet = hatRecht(einsatz, 'incident:helpers') && !istSpiegel(einsatz);
  const helferQ = useQuery({
    ...FRAME_QUERY,
    queryKey: einsatzKeys.helfer(einsatz.id),
    queryFn: () => loadHelfer(einsatz.id),
    enabled: verwaltet,
  });
  const wartend = verwaltet
    ? (helferQ.data?.helpers.filter((h) => h.state === 'unbestaetigt').length ?? 0)
    : 0;
  if (wartend === 0) return null;
  return (
    <div data-lfh="helfer-warten-band">
      <Alert
        type="info"
        showIcon
        banner
        title={helferWartenText(wartend)}
        action={<Link to={einsatzHelferPfad(einsatz.id)}>Ansehen</Link>}
      />
    </div>
  );
}
