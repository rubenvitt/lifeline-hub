import { theme } from 'antd';
import { Navigate, useNavigate } from 'react-router';
import { useRef, useState, type ReactNode } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { SeitenFehler, SeitenSkeleton } from './SeitenZustand';
import { SeitenAnfang } from './SeitenAnfang';
import type { Icon } from '../icons';

/** Der Dialog liefert den angelegten Datensatz, nicht einen Listeneintrag (beim BR trägt die
 *  Liste mehr als die Anlage, LLH-1095); geführt wird nur über die Kennung. */
interface AnlegenSlot {
  open: boolean;
  onClose: () => void;
  onAngelegt: (eintrag: { id: number }) => void;
}

interface DirekteinstiegProps<T extends { id: number }> {
  query: UseQueryResult<T[]>;
  /** Trifft die Wahl aus der ersten geladenen Liste — meist `waehleDefaultEintrag` mit gemerkter id. */
  waehle: (liste: T[]) => number | null;
  /** Aus `routing/deeplinks.ts`; das Primitiv kennt keine Einsatz-Routen. */
  detailPfad: (id: number) => string;
  fehlerText: string;
  leerTitel: string;
  leerAktionLabel: string;
  leerIcon: Icon;
  /** Grund, warum die Anlage gesperrt ist (ohne Schreibrecht); `null`, wenn sie offen ist. */
  gesperrt?: string | null;
  /** Der Anlegen-Dialog des Moduls; er läuft über lokalen Zustand, nicht über eine Route. */
  anlegen: (slot: AnlegenSlot) => ReactNode;
}

/**
 * Index-Route eines Orts-Moduls: springt in den passenden Datensatz oder zeigt bei leerer
 * Menge die Startfläche mit der Anlage (LFH-347 · M56, aus `UnfallhilfsstellenDefault`; Startfläche
 * LLH-2640, ohne Schreibrecht gesperrt mit Grund).
 *
 * **Bewusst kein Live-Resync der Auswahl:** die Entscheidung fällt einmal aus dem ersten
 * geladenen Stand (`entscheidung`-Ref). Eine live angelegte UHS/ein BR reißt die Ansicht so
 * nicht weg — wer gerade im Leerzustand steht und anlegt, wird über `onAngelegt` geführt.
 */
export default function Direkteinstieg<T extends { id: number }>({
  query,
  waehle,
  detailPfad,
  fehlerText,
  leerTitel,
  leerAktionLabel,
  leerIcon,
  gesperrt,
  anlegen,
}: DirekteinstiegProps<T>) {
  const navigate = useNavigate();
  const { token } = theme.useToken();
  const entscheidung = useRef<{ id: number | null } | null>(null);
  if (!entscheidung.current && query.data) entscheidung.current = { id: waehle(query.data) };
  const [offen, setOffen] = useState(false);

  if (!entscheidung.current) {
    if (query.error) {
      return (
        <SeitenFehler
          text={fehlerText}
          ursache={query.error}
          onWiederholen={() => void query.refetch()}
        />
      );
    }
    return <SeitenSkeleton />;
  }
  const { id } = entscheidung.current;
  if (id != null) return <Navigate to={detailPfad(id)} replace />;

  return (
    <div style={{ padding: token.paddingLG }}>
      <SeitenAnfang
        titel={leerTitel}
        gesperrt={gesperrt}
        einstiege={[{ label: leerAktionLabel, icon: leerIcon, onClick: () => setOffen(true) }]}
      />
      {anlegen({
        open: offen,
        onClose: () => setOffen(false),
        onAngelegt: (e) => navigate(detailPfad(e.id)),
      })}
    </div>
  );
}
