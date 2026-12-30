import { Button, theme } from 'antd';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FOKUSABSTAND_HANDY_LEISTE, HANDY_LEISTE_RESERVE } from '../components/fokusabstandUnten';
import { useRollen } from '../components/instrument/rollenwerte';
import { useBandAbstand } from '../components/untereLeiste';
import { useViewport } from '../components/useViewport';
import { IconChevronRechts, IconKreuz } from '../icons';
import { useAlarmZone, type ZonenEintrag } from './alarmZoneSpeicher';
import { bandUnten } from './Eingangsband';
import { oeffneEingaenge } from './eingaenge';
import { useFokusInEingabe } from './useFokusInEingabe';
import { innenkante, stattKante } from '../theme/randkante';

/** Höhe der Leiste in px (Spec: höchstens 48). */
export const LEISTE_HOEHE = 48;

function zahlText(n: number, eins: string, mehr: string): string {
  return n === 1 ? `1 ${eins}` : `${n} ${mehr}`;
}

/**
 * Leiste am Handschirm (LLH-1738, Spec `benachrichtigungen`, „Eine Leiste am Handschirm“,
 * design.md D5 in `openspec/changes/archive/2026-11-15-zu9ptja2-alarmzone/`, Entwurf
 * `docs/design/2026-11-15-alarmzone/Handy-Leiste.dc.html`): unter `md` tragen Alarme und Eingänge
 * im Einsatz statt Alarmzone oben und Eingangsband unten diese eine Zeile von 48 px, „1 Alarm ·
 * 3 Eingänge ›“. Sie erscheint, sobald etwas neu eingeht oder in der Zone steht, und nennt bei den
 * Eingängen die eine Zahl des Verlaufs wie Kopf und Tab-Titel (`frontend/AGENTS.md`, „Eine Zahl für
 * Eingänge“, Entscheidung Ruben 15.11.2026). Hinweise der Organisation zählt sie als „Hinweis“,
 * nicht als Alarm (Review vor dem PR). Ein Tipp öffnet das Blatt „Alarme und Eingänge“ (`EingaengeKnopf.tsx`, über
 * {@link oeffneEingaenge}).
 *
 * Wie das Eingangsband ein Portal, fest über dem unteren Rand, und es weicht unteren Leisten aus
 * (`useBandAbstand`, etwa der Erfassung im ETB). Bei Fokus in einem Eingabefeld klappt es ein; steht
 * ein Alarm an, bleibt stattdessen eine Zeile mit dem jüngsten Alarm. ✕ blendet Eingänge und
 * Hinweise aus, ohne zu quittieren; einen Alarm nimmt nur das Blatt weg.
 */
export default function HandyLeiste({
  einsatzId,
  eingaenge,
  ungelesen,
  eingaengeAusblenden,
}: {
  einsatzId: number;
  /** Eingänge, die das Band ab `md` zeigte: neu eingegangen, nicht ausgeblendet. */
  eingaenge: number;
  /** Ungelesene Eingänge des Verlaufs, die Zahl am Knopf „Eingänge“; ohne Angabe `eingaenge`. */
  ungelesen?: number;
  eingaengeAusblenden: () => void;
}) {
  const { istSchmal } = useViewport();
  const tippt = useFokusInEingabe();
  const { eintraege } = useAlarmZone();
  const hatInhalt = istSchmal && (eintraege.length > 0 || eingaenge > 0);
  // Abstand der Oberkante vom unteren Rand; bleibt beim Einklappen auf dem letzten Stand.
  const [oben, setOben] = useState(LEISTE_HOEHE);
  useFokusabstandHandyLeiste(hatInhalt ? oben : null);
  if (!istSchmal) return null;
  const alarme = eintraege.filter((e) => e.stufe === 'alarm');
  const hinweise = eintraege.filter((e) => e.stufe !== 'alarm');
  // Beim Tippen hält nur ein Alarm die Leiste; sonst braucht sie Neues.
  if (tippt ? alarme.length === 0 : !hatInhalt) return null;
  // Eigene Komponente: `useBandAbstand` misst ab dem Einhängen der Leiste. Stünde der Hook hier,
  // läse er die Ref schon, solange die Leiste noch nichts zeigt, und rückte später nicht nach.
  return (
    <Leiste
      einsatzId={einsatzId}
      eingaenge={eingaenge > 0 ? Math.max(ungelesen ?? eingaenge, eingaenge) : 0}
      eingaengeAusblenden={() => {
        eingaengeAusblenden();
        for (const h of hinweise) h.ausblenden();
      }}
      tippt={tippt}
      alarme={alarme}
      hinweise={hinweise.length}
      beiLage={setOben}
    />
  );
}

/**
 * Fokusabstand zur Leiste (LLH-2521, WCAG 2.4.11 „Focus Not Obscured“): solange die Leiste etwas
 * zu zeigen hat, steht der Abstand ihrer Oberkante vom unteren Rand als
 * {@link FOKUSABSTAND_HANDY_LEISTE} an `<html>`, und `index.css` hält ihn beim Fokus-Scroll frei.
 * Vorher rollte der Browser ein getabbtes Ziel nur bis an den Fensterrand, hinter die Leiste
 * (Unterkunft planen, 390 px: „Abzug hinzufügen“ ganz verdeckt).
 *
 * Die LAGE, nicht nur die Höhe: über einer unteren Leiste der Seite steht sie höher
 * (`useBandAbstand`); „Nach oben“ und das Sammelbanner des ETB rücken über sie, nicht sie über
 * die (LLH-2614). Die Regeln in `index.css` nehmen das Größere aus ihrem und
 * dem Abstand der Seite, statt beide zu addieren; doppelt gepolstert wird so nicht.
 *
 * Gesetzt wird schon, wenn die Leiste etwas hat, nicht erst, wenn sie steht: beim Tippen klappt
 * sie ein, und tabbt man aus einem Feld auf einen Knopf, rollt der Browser den Knopf, bevor die
 * Leiste wieder erscheint. Ohne den Abstand läge er dann genau unter ihr. Eingeklappt gilt die
 * zuletzt gemessene Lage.
 */
function useFokusabstandHandyLeiste(oben: number | null) {
  useLayoutEffect(() => {
    if (oben === null) return undefined;
    const wurzel = document.documentElement;
    wurzel.style.setProperty(FOKUSABSTAND_HANDY_LEISTE, `${oben}px`);
    // Steht sie über einer Fußleiste der Seite, braucht das Seitenende Platz für sie (LLH-2614).
    if (oben > LEISTE_HOEHE) wurzel.style.setProperty(HANDY_LEISTE_RESERVE, `${LEISTE_HOEHE}px`);
    return () => {
      wurzel.style.removeProperty(FOKUSABSTAND_HANDY_LEISTE);
      wurzel.style.removeProperty(HANDY_LEISTE_RESERVE);
    };
  }, [oben]);
}

function Leiste({
  einsatzId,
  eingaenge,
  eingaengeAusblenden,
  tippt,
  alarme,
  hinweise,
  beiLage,
}: {
  einsatzId: number;
  eingaenge: number;
  eingaengeAusblenden: () => void;
  tippt: boolean;
  alarme: readonly ZonenEintrag[];
  hinweise: number;
  /** Meldet den Abstand der Oberkante vom unteren Rand (Fokusabstand, LLH-2521). */
  beiLage: (oben: number) => void;
}) {
  const { token } = theme.useToken();
  const { rollen } = useRollen();
  const ref = useRef<HTMLElement>(null);
  const rand = 0;
  // Nicht über „Nach oben“ und das Sammelbanner des ETB; die rücken über sie (LLH-2614).
  const abstand = useBandAbstand(ref, rand, { ohneSchwebende: true });
  useLayoutEffect(() => beiLage(LEISTE_HOEHE + abstand), [abstand, beiLage]);
  const alarm = alarme.length > 0;

  const juengster = alarme[alarme.length - 1];
  const text = tippt
    ? zahlText(alarme.length, 'Alarm', 'Alarme')
    : [
        alarm ? zahlText(alarme.length, 'Alarm', 'Alarme') : null,
        hinweise > 0 ? zahlText(hinweise, 'Hinweis', 'Hinweise') : null,
        eingaenge > 0 ? zahlText(eingaenge, 'Eingang', 'Eingänge') : null,
      ]
        .filter(Boolean)
        .join(' · ');
  return createPortal(
    <nav
      ref={ref}
      aria-label="Alarme und Eingänge"
      data-lfh="handy-leiste"
      data-alarm={alarm ? 'ja' : 'nein'}
      data-abstand-unten={abstand}
      style={{
        position: 'fixed',
        insetInline: 0,
        bottom: bandUnten(rand, abstand),
        height: LEISTE_HOEHE,
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'stretch',
        // Unter Dialogen und Klappflächen, über dem Inhalt (wie das Eingangsband).
        zIndex: token.zIndexPopupBase - 1,
        background: alarm ? rollen.alarmFlaeche : hinweise > 0 ? rollen.bedienFlaeche : rollen.kopf,
        borderBlockStart: `1px solid ${rollen.linieStark}`,
        boxShadow: alarm
          ? innenkante(rollen.alarm, 4)
          : hinweise > 0
            ? innenkante(rollen.bedien, 4)
            : undefined,
        color: rollen.text,
      }}
    >
      <Button
        type="text"
        onClick={() => oeffneEingaenge(einsatzId)}
        style={{
          flex: 1,
          minWidth: 0,
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-start',
          gap: token.paddingSM,
          paddingInline: token.padding,
          borderRadius: 0,
        }}
      >
        <span
          role="status"
          {...stattKante(alarm && 'alarm')}
          style={{
            fontWeight: 600,
            color: alarm ? rollen.alarmText : rollen.text,
            whiteSpace: 'nowrap',
          }}
        >
          {text}
        </span>
        {tippt && juengster ? (
          <span
            style={{
              minWidth: 0,
              color: rollen.text2,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {juengster.titel}
          </span>
        ) : null}
        <IconChevronRechts style={{ marginInlineStart: 'auto', color: rollen.gedaempft }} />
      </Button>
      {!alarm && (
        <Button
          type="text"
          aria-label="Ausblenden, ohne zu quittieren"
          icon={<IconKreuz />}
          onClick={eingaengeAusblenden}
          style={{ height: '100%', width: LEISTE_HOEHE, borderRadius: 0, flexShrink: 0 }}
        />
      )}
    </nav>,
    document.body,
  );
}
