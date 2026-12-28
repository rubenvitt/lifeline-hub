import { useEffect, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Navigate, useNavigate, useParams } from 'react-router';
import { ladeEinsatz } from '../api/einsaetze';
import { einsatzKeys } from '../api/queryKeys';
import { abonniereAuthWechsel } from '../auth/authKanal';
import { EINSATZKOPF_REFETCH_MS, useRollen } from '../components/instrument';
import { GROSS_BEZUG, grossMass } from '../components/grossbild/grossMass';
import { useDokumentTitel } from '../components/useDokumentTitel';
import { LagemonitorFlaeche } from '../geraet/LagemonitorPage';
import { isUebung } from '../einsatz/einsatzart';
import { useEinsatzLiveStream } from '../live/useEinsatzLiveStream';
import { einsaetzePfad, einsatzPfad, parseRouteId } from '../routing/deeplinks';

function abonniereVollbild(beiWechsel: () => void): () => void {
  document.addEventListener('fullscreenchange', beiWechsel);
  return () => document.removeEventListener('fullscreenchange', beiWechsel);
}

const leseVollbild = () => document.fullscreenElement != null;

/**
 * Die Wand (LLH-2730, Epic LLH-2726, Variante W1): ein Fenster des Arbeitsplatzes für den
 * Fernseher im Raum, ohne Rahmen, mit der Fläche des Lagemonitors aus derselben Serverantwort.
 * Sie zeigt nie mehr als der gekoppelte Lagemonitor, auch wenn die Person mehr sehen darf (der
 * Server schneidet zu, `crates/lifeline-fachmodule/src/lagemonitor.rs`, `lagebild`).
 *
 * Nur Ansehen und kein Ton: Die Alarmzentrale hängt im Einsatzrahmen, nicht hier. Bedienbar sind
 * nur „Vollbild“ und „Wand schließen“. Sie folgt dem Einsatz des Arbeitsplatzes
 * (`useEinsatzFolgt` behält die Wand) und dem Licht (`storage` im `ThemeModeProvider`). Abmelden
 * an einem Fenster des Arbeitsplatzes schließt sie.
 */
export default function WandPage() {
  const { id } = useParams();
  const einsatzId = parseRouteId(id);
  if (einsatzId === null) return <Navigate to={einsaetzePfad()} replace />;
  return <Wand key={einsatzId} einsatzId={einsatzId} />;
}

function Wand({ einsatzId }: { einsatzId: number }) {
  const { rollen } = useRollen();
  const navigate = useNavigate();
  // Ein eigener Strom wie am Monitor; die Zentrale mit Ton hängt nicht daran.
  useEinsatzLiveStream(einsatzId);
  const einsatz = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    refetchInterval: (q) => (q.state.data ? false : EINSATZKOPF_REFETCH_MS),
  }).data;
  useDokumentTitel(['Wand', einsatz?.bezeichnung], undefined, { uebung: isUebung(einsatz) });
  const vollbild = useSyncExternalStore(abonniereVollbild, leseVollbild, () => false);
  const [schliessen, setSchliessen] = useState(false);

  // Abmelden in einem anderen Fenster beendet die Wand; die Anmeldeseite zeigt sie nie.
  useEffect(
    () =>
      abonniereAuthWechsel((w) => {
        if (w.art === 'abgemeldet') window.close();
      }),
    [],
  );

  useEffect(() => {
    if (!schliessen) return;
    window.close();
    // Nicht per Skript geöffnet (Adresse von Hand): Der Browser lässt das Fenster offen, dann
    // zurück in den Einsatz.
    const zeitgeber = window.setTimeout(() => navigate(einsatzPfad(einsatzId)), 300);
    return () => window.clearTimeout(zeitgeber);
  }, [schliessen, einsatzId, navigate]);

  const taste: CSSProperties = {
    fontSize: grossMass(GROSS_BEZUG.text),
    minHeight: 56,
    padding: '4px 20px',
    borderRadius: 8,
    border: `1px solid ${rollen.linieStark}`,
    background: 'transparent',
    color: rollen.gedaempft,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  };

  return (
    <LagemonitorFlaeche
      einsatzId={einsatzId}
      bezeichnung="Wand"
      gestartet
      aktionen={
        <span data-lfh="wand-aktionen" style={{ display: 'flex', gap: 16 }}>
          {!vollbild && (
            <button
              type="button"
              style={taste}
              onClick={() =>
                void document.documentElement.requestFullscreen?.().catch(() => undefined)
              }
            >
              Vollbild
            </button>
          )}
          <button type="button" style={taste} onClick={() => setSchliessen(true)}>
            Wand schließen
          </button>
        </span>
      }
    />
  );
}
