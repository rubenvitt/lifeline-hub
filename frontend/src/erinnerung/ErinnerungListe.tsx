import { SeitenLeer } from '../components/SeitenZustand';
import type { Erinnerung } from '../api/types';
import ErinnerungKarte from './ErinnerungKarte';
import type { ZeilenGrund } from '../components/useZeilenFehler';

interface ErinnerungListeProps {
  erinnerungen: Erinnerung[];
  /** Steuert die Abschluss-Spalten (Erledigt/Erübrigt-Zeitpunkt) in der Abgeschlossen-Ansicht. */
  ansicht?: 'offen' | 'abgeschlossen';
  darfSchreiben: boolean;
  onErledigen: (id: number) => void;
  onQuittieren: (id: number) => void;
  /** Grund der zuletzt abgelehnten Aktion je Erinnerung (`grund` aus `useZeilenFehler`). */
  zeilenFehler?: (id: number) => ZeilenGrund | null;
  /** Auf diesem Gerät vorgemerkter Abschluss je Erinnerung (LLH-2495). */
  vorgemerkt?: (id: number) => 'erledigt' | 'quittiert' | undefined;
  /** Per `?erinnerung=` angesprungene Erinnerung (LLH-1429): ihre Karte wird hervorgehoben. */
  hervorgehobenId?: number | null;
  /** Text der leeren Liste; eine eingegrenzte Liste nennt die leere Menge (LLH-2428). */
  leerTitel?: string;
}

/** Kartenboard der Erinnerungen; Darstellung und Logik liegen in der Karte. */
export default function ErinnerungListe({
  erinnerungen,
  ansicht = 'offen',
  darfSchreiben,
  onErledigen,
  onQuittieren,
  zeilenFehler,
  vorgemerkt,
  hervorgehobenId,
  leerTitel = 'Keine Erinnerungen',
}: ErinnerungListeProps) {
  if (erinnerungen.length === 0) return <SeitenLeer titel={leerTitel} />;
  return (
    <>
      {erinnerungen.map((e) => (
        <ErinnerungKarte
          key={e.id}
          erinnerung={e}
          ansicht={ansicht}
          darfSchreiben={darfSchreiben}
          onErledigen={onErledigen}
          onQuittieren={onQuittieren}
          fehlerGrund={zeilenFehler?.(e.id) ?? null}
          vorgemerkt={vorgemerkt?.(e.id)}
          hervorgehoben={e.id === hervorgehobenId}
        />
      ))}
    </>
  );
}
