import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useUhr } from '../../abloesung/useUhr';
import { uebungszeit } from '../../anzeige/dauer';
import { ladeBesetzung } from '../../api/drehbuch';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinsatzAnzeige, UebungAnzeige } from '../../api/types';
import {
  monoStil,
  Paneel,
  PaneelLink,
  Stapel,
  Textstufe,
  useRollen,
} from '../../components/instrument';
import { isUebung } from '../../einsatz/einsatzart';
import { hatRecht } from '../../einsatz/schreibrecht';
import { uebungszeitJetzt } from '../../einsatz/uebungUhr';
import { regiePfad } from '../../routing/deeplinks';

/** Was das Paneel über den Zustand sagt; die Zeit steht daneben in Mono. */
export const ZUSTAND: Record<UebungAnzeige['state'], string> = {
  vorbereitet: 'Vorbereitet',
  laeuft: 'Läuft',
  pausiert: 'Angehalten',
  beendet: 'Beendet',
};

/** Ausgeschalteter Trainingsmodus der Organisation: nur noch Beenden geht (Regie). */
export const TRAININGSMODUS_AUS = 'Trainingsmodus der Organisation aus';

/**
 * Paneel „Übung“ auf den Einsatzdaten (LLH-2715, schmal seit LLH-2717): Zustand, Übungszeit und
 * Drehbuch; gesteuert wird auf der Seite „Regie“. Nur in einem aktiven Einsatz der Art Übung.
 * „Regie öffnen“ sieht, wer „Übung leiten“ hat (`incident:exercise`).
 */
export default function UebungPaneel({ einsatz }: { einsatz: EinsatzAnzeige }) {
  const { token } = useRollen();
  const navigate = useNavigate();
  const uebung = einsatz.exercise ?? null;
  const hasRight = hatRecht(einsatz, 'incident:exercise');
  const besetzung = useQuery({
    queryKey: einsatzKeys.uebungBesetzung(einsatz.id),
    queryFn: () => ladeBesetzung(einsatz.id),
    enabled: isUebung(einsatz) && hasRight && uebung != null,
  });

  if (!isUebung(einsatz) || einsatz.status !== 'aktiv') return null;
  const titel = besetzung.data?.script_title;

  return (
    <Paneel
      titel="Übung"
      koerperPolster
      style={{ marginTop: token.marginLG }}
      aktion={
        hasRight ? (
          <PaneelLink label="Regie öffnen" onKlick={() => navigate(regiePfad(einsatz.id))} />
        ) : undefined
      }
    >
      <Stapel abstand="xs">
        <div data-lfh="uebung-zustand">
          <Stapel richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
            {uebung && <Uhr uebung={uebung} />}
            <Textstufe>{uebung ? ZUSTAND[uebung.state] : 'Keine Übung vorbereitet'}</Textstufe>
          </Stapel>
        </div>
        {titel && <Textstufe ton="gedaempft">{titel}</Textstufe>}
      </Stapel>
    </Paneel>
  );
}

/** Die Übungszeit; im Lauf sekündlich nach der Serveruhr. */
function Uhr({ uebung }: { uebung: UebungAnzeige }) {
  if (uebung.state === 'laeuft') return <LaufendeUhr uebung={uebung} />;
  return <UhrWert ms={uebung.exercise_time_ms} />;
}

function LaufendeUhr({ uebung }: { uebung: UebungAnzeige }) {
  const jetzt = useUhr(1000);
  return <UhrWert ms={uebungszeitJetzt(uebung, jetzt.valueOf())} />;
}

function UhrWert({ ms }: { ms: number }) {
  return (
    <span data-lfh="uebung-paneel-uhr" style={monoStil('mono')}>
      {uebungszeit(ms)}
    </span>
  );
}
