import { createContext, use, useEffect, useEffectEvent, type ReactNode } from 'react';
import { useAlarmZone, type ZonenEintrag } from '../../alarm/alarmZoneSpeicher';
import { EINGAENGE_OEFFNEN_EVENT } from '../../alarm/eingaenge';
import { useAlarmBetrieb } from '../../alarm/useAlarmBetrieb';
import {
  useBenachrichtigungVerlauf,
  useVerlaufAbgleich,
} from '../../alarm/useBenachrichtigungVerlauf';
import type { ModulFreigaben } from '../../api/types';
import { useWarnsperre } from '../../theme/ThemeModeProvider';
import { useAlarme, useAlarmHandlungen, type Alarm, type Alarme } from './useAlarme';

type Betrieb = ReturnType<typeof useAlarmBetrieb>;

export interface AlarmeImRahmen
  extends Alarme, Pick<Betrieb, 'ton' | 'desktop'>, ReturnType<typeof useAlarmHandlungen> {
  /** Hinweise der Organisation, die der Verlauf nicht kennt. Sie zählen zu den Eingängen. */
  hinweise: readonly ZonenEintrag[];
  /** Zur Sache; das gilt als gesehen. */
  open: (alarm: Alarm) => void;
  /** Das Blatt der Alarme im Platz, mit „Öffnen“ und „Gesehen“ je Alarm. */
  showBlatt: () => void;
}

const AlarmeContext = createContext<AlarmeImRahmen | null>(null);

/** Die Alarme für Kopf, Alarmzeile und Blatt. */
export function useAlarmeImRahmen(): AlarmeImRahmen {
  const alarme = use(AlarmeContext);
  if (!alarme) throw new Error('Alarme gibt es nur im neuen Einsatzrahmen (AlarmeProvider)');
  return alarme;
}

interface AlarmeProviderProps {
  einsatzId: number;
  freigaben: ModulFreigaben | undefined;
  /** Führt zu einer Sache. */
  onNavigate: (pfad: string) => void;
  /** Zeigt das Blatt, etwa nach einem Klick auf die Meldung des Betriebssystems. */
  onBlatt: () => void;
  children: ReactNode;
}

/**
 * Der Betrieb der Alarme im neuen Rahmen, genau einmal: Ton, Meldungen des Betriebssystems,
 * Abgleich mit dem Live-Strom und der Boden der Helligkeit. Ohne Alarm zeichnet hier nichts neu als
 * die drei Teile, die ihn zeigen.
 */
export function AlarmeProvider({
  einsatzId,
  freigaben,
  onNavigate,
  onBlatt,
  children,
}: AlarmeProviderProps) {
  // „Sichten“ gab es nur im Eingangsband des alten Rahmens, das hier niemand zeigt.
  const { ton, desktop } = useAlarmBetrieb(einsatzId, {
    darfSichten: false,
    modulFreigaben: freigaben,
  });
  useVerlaufAbgleich(einsatzId);
  const alarme = useAlarme(einsatzId, freigaben);
  const handlungen = useAlarmHandlungen(einsatzId);
  // „Aufgenommen in …“ gehört zur Organisation und zu diesem Einsatz, steht also auch im Verlauf.
  const imVerlauf = new Set(useBenachrichtigungVerlauf(einsatzId).data?.eintraege.map((n) => n.id));
  const hinweise = useAlarmZone().eintraege.filter(
    (e) =>
      e.stufe !== 'alarm' &&
      e.einsatzId === einsatzId &&
      !(e.benachrichtigungId !== undefined && imVerlauf.has(e.benachrichtigungId)),
  );
  useWarnsperre(alarme.zahl > 0);

  const openBlatt = useEffectEvent((e: Event) => {
    if ((e as CustomEvent<{ einsatzId?: number }>).detail?.einsatzId === einsatzId) onBlatt();
  });
  useEffect(() => {
    const listener = (e: Event) => openBlatt(e);
    window.addEventListener(EINGAENGE_OEFFNEN_EVENT, listener);
    return () => window.removeEventListener(EINGAENGE_OEFFNEN_EVENT, listener);
  }, []);

  const open = (alarm: Alarm) => {
    handlungen.see(alarm);
    onNavigate(alarm.pfad);
  };
  return (
    <AlarmeContext
      value={{ ...alarme, ...handlungen, ton, desktop, hinweise, open, showBlatt: onBlatt }}
    >
      {children}
    </AlarmeContext>
  );
}
