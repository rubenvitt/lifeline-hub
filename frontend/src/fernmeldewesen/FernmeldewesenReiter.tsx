import type { ReactNode } from 'react';
import { theme } from 'antd';
import { Segmentleiste } from '../components/instrument';
import { useNavigate } from 'react-router';
import { funkplanPfad, kommunikationsplanPfad, type FunkplanAnsicht } from '../routing/deeplinks';

/** Ein Reiter des Moduls: eine Darstellung des Funkplans oder der Kommunikationsplan. */
export type FernmeldewesenReiterKey = FunkplanAnsicht | 'kommunikationsplan';

/**
 * Die Reiter in der Folge des Entwurfs LLH-2309 (LLH-2601): Kommunikationsplan · Funkplan ·
 * Fernmeldeskizze; der Kommunikationsplan ist die Startseite des Moduls. Der frühere Reiter
 * „Sprechgruppen“ ist mit LLH-2602 im Funkplan aufgegangen (je Sprechgruppe ein Block).
 */
export const FERNMELDEWESEN_REITER: readonly { key: FernmeldewesenReiterKey; label: string }[] = [
  { key: 'kommunikationsplan', label: 'Kommunikationsplan' },
  { key: 'tabelle', label: 'Funkplan' },
  { key: 'skizze', label: 'Fernmeldeskizze' },
];

/**
 * Reiterleiste des Moduls Fernmeldewesen (LLH-1180, design.md D5) unter dem h1 „Fernmeldewesen“.
 * Funkplan und Fernmeldeskizze sind Darstellungen EINER Seite: dort setzt ein Reiter
 * nur die Darstellung (`onDarstellung`); die Seite hält sie als `?ansicht=` in der Adresse, ohne
 * Verlaufsschritt (LLH-1432). Der Kommunikationsplan ist die Modulroute (LLH-2601); von dort
 * führt ein Darstellungsreiter mit `?ansicht=` auf den Funkplan (`…/fernmeldewesen/funkplan`).
 *
 * Nur die Leiste: der Inhalt steht darunter in der Seite, damit Druckwurzel und Seitenkopf bei der
 * Seite bleiben; trägt sie die Rolle `tabpanel`, nennt `flaecheId` ihre Id. Die Leiste ist eine
 * Segmentleiste als Reiter (Spec `bedien-umschalten`, löst die antd-Tabs aus LLH-1180 D5 ab).
 * `className` nimmt die Leiste aus dem Druck (`funkplan-no-print` …).
 */
export default function FernmeldewesenReiter({
  einsatzId,
  aktiv,
  onDarstellung,
  className,
  flaecheId,
  zusatz,
}: {
  einsatzId: number;
  aktiv: FernmeldewesenReiterKey;
  /** Id der Reiterfläche (`role="tabpanel"`) in der Seite, falls sie eine trägt. */
  flaecheId?: string;
  /** Nur auf dem Funkplan: setzt die Darstellung, statt zu navigieren. */
  onDarstellung?: (ansicht: FunkplanAnsicht) => void;
  className?: string;
  /** Rechts in derselben Zeile: der Kopf der Pläne (`PlanKopf`, LLH-2603). */
  zusatz?: ReactNode;
}) {
  const navigate = useNavigate();
  const { token } = theme.useToken();
  const wechseln = (key: string) => {
    const reiter = key as FernmeldewesenReiterKey;
    if (reiter === aktiv) return;
    if (reiter === 'kommunikationsplan') {
      navigate(kommunikationsplanPfad(einsatzId));
    } else if (onDarstellung) {
      onDarstellung(reiter);
    } else {
      navigate(funkplanPfad(einsatzId, { ansicht: reiter === 'tabelle' ? undefined : reiter }));
    }
  };
  const leiste = (
    <Segmentleiste<FernmeldewesenReiterKey>
      rolle="tablist"
      // Der Kommunikationsplan ist eine eigene Route: die Pfeiltaste bewegt nur den Fokus, Enter
      // wechselt (wie vorher bei antds Tabs), sonst risse jeder Pfeilschritt den Fokus mit.
      aktivierung="manuell"
      beschriftung="Fernmeldewesen"
      wert={aktiv}
      onWechsel={wechseln}
      optionen={FERNMELDEWESEN_REITER.map((r) => ({
        wert: r.key,
        label: r.label,
        // `aria-controls` nur, wo der Inhalt des Reiters auf dieser Seite steht: auf dem Funkplan
        // beide Darstellungen, sonst nur der aktive Reiter.
        steuert:
          r.key === aktiv || (onDarstellung && r.key !== 'kommunikationsplan')
            ? flaecheId
            : undefined,
      }))}
      className={zusatz ? undefined : className}
      style={{ marginBottom: zusatz ? 0 : token.margin }}
    />
  );
  if (!zusatz) return leiste;
  return (
    <div
      className={className}
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: token.marginSM,
        marginBottom: token.margin,
      }}
    >
      {leiste}
      {zusatz}
    </div>
  );
}
