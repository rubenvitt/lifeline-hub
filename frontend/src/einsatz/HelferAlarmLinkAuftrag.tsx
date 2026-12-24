import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import type { EinsatzAnzeige } from '../api/types';
import HelferAlarmDialog from '../pages/einstellungen/HelferAlarmDialog';
import { HELFER_ALARM_PARAM } from '../routing/deeplinks';
import { useLinkAuftrag } from '../routing/useLinkAuftrag';
import { darfLeitungsaktion } from './schreibrecht';

/** Die Index-Route eines Einsatzes: dort leitet die Weiche erst weiter. */
const INDEX_ROUTE = /^\/einsaetze\/\d+\/?$/;

/**
 * Link-Auftrag `?helfer-alarm` (LLH-2580): öffnet im Einsatz den Dialog „Helfer alarmieren“, etwa
 * nach „Anlegen und Helfer alarmieren“ an einem Einsatzvorschlag. Einmal je Verlaufseintrag, und
 * nur, wer hier Helfer alarmieren darf (`incident:helpers` am aktiven, selbst geführten Einsatz);
 * sonst räumt er nur. Er öffnet nur den Dialog: Gruppen wählt und den Alarm löst ein Mensch aus
 * (ADR-0176). Steht im Rahmen auf jeder Breite, nicht am Kopf-Knopf, den es erst ab `lg` gibt.
 */
export default function HelferAlarmLinkAuftrag({ einsatz }: { einsatz: EinsatzAnzeige }) {
  const [searchParams] = useSearchParams();
  const { pathname } = useLocation();
  const auftrag = useLinkAuftrag();
  const [offen, setOffen] = useState(false);
  const darf = darfLeitungsaktion(einsatz, 'incident:helpers');
  // Auf der Index-Route wartet er: die Weiche reicht den Auftrag an das Modul weiter.
  const aufIndex = INDEX_ROUTE.test(pathname);

  useEffect(() => {
    if (!searchParams.has(HELFER_ALARM_PARAM) || aufIndex || auftrag.verbraucht()) return;
    if (darf) setOffen(true);
    auftrag.raeume(HELFER_ALARM_PARAM);
  }, [searchParams, aufIndex, auftrag, darf]);

  if (!darf) return null;
  return (
    <HelferAlarmDialog einsatzId={einsatz.id} offen={offen} onSchliessen={() => setOffen(false)} />
  );
}
