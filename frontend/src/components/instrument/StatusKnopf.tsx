import { useRuhigeGestalt } from '../../einsatz/neuerRahmen';
import { Button } from 'antd';
import type { ButtonProps } from 'antd';
import { forwardRef } from 'react';
import type { ReactNode } from 'react';
import type { StatusDarstellung } from '../../theme/statusFarben';
import { schriftskala } from '../../theme/tokens';
import { monoStil, useRollen } from './rollenwerte';
import { formVonTon } from './Status';
import { statusFlaeche, tonVonRolle, type StatusTon } from './statusFlaeche';

/** Höhe des großen Statusblocks im FMS-Tableau (LLH-1782, Change `eon26eat-status-und-bedienung`, D9). */
export const STATUSBLOCK_MINDESTHOEHE = 88;

/**
 * Breite des Inhalts (Code, Wort, Pfeil), ab der der bedienbare Status umbricht, in der Schrift des
 * Knopfs (14 px). Der längste Standardstatus „S7 · Gebunden (Transport) ▾“ misst 182 px Inhalt und
 * bleibt einzeilig; „S0 · Priorisierter Sprechwunsch ▾“ (230 px) und jeder lange Name, den eine
 * Organisation selbst vergibt, brechen um, statt die Statusspalte zu verbreitern (LLH-2465). Sonst
 * verlor der Funkrufname bei 1440 px seine Zeile, und bei 1280 px brach der Kopf „Aktionen“ im
 * Wort (`e2e/gate1-ueberlauf.spec.ts`, „Langer Statusname“).
 */
export const STATUSKNOPF_INHALT_EM = 13.25;

export type StatusVariante = 'normal' | 'gross';

interface StatusKnopfProps extends Omit<ButtonProps, 'type' | 'children' | 'size'> {
  darstellung: StatusDarstellung | null;
  /** Code vor dem Wort (FMS „S2“); in der Variante `gross` die große Ziffer. */
  code?: ReactNode;
  /** Mandantenfarbe des Status: Punkt, nie Fläche (LFH-446). */
  farbe?: string | null;
  variante?: StatusVariante;
  /** Ohne Status gesetzt: was statt des Wortes steht. */
  leer?: string;
}

/**
 * Der bedienbare Status (LLH-1780, Spec `status-darstellung`, „Der bedienbare Status ist ein
 * Knopf“). RAHMEN HEISST BEDIENBAR: getönte Fläche der Rolle, Rahmen in der Kante der Rolle,
 * Formzeichen, Wort in 14 px und Pfeil ▾. Ein antd-`Button`, damit die Höhe aus dem
 * `ConfigProvider` kommt (LFH-365): sichtbar so hoch wie antippbar, 30/48/72 px je Dichte.
 *
 * Der Rahmen ist die tragende Kante (≥ 3 : 1 gegen Zeile und Knopffläche), nachgewiesen in
 * `theme/statusKnopfKontrast.test.ts` und im Browser in `e2e/kraefte-kontrast.spec.ts`.
 *
 * `gross` ist der Statusblock einer Tableau-Kachel: die Ziffer in 40 px, das Wort darunter, so
 * breit wie die Kachel.
 */
export const StatusKnopf = forwardRef<HTMLButtonElement, StatusKnopfProps>(function StatusKnopf(
  { darstellung, code, farbe, variante = 'normal', leer = '—', style, ...knopf },
  ref,
) {
  const { token, rollen } = useRollen();
  const ton: StatusTon = darstellung ? (tonVonRolle(darstellung.rolle) ?? 'neutral') : 'neutral';
  const f = statusFlaeche(rollen, ton);
  const form = darstellung?.form ?? formVonTon(ton);
  const mandantenfarbe = farbe?.trim();
  // Das Formzeichen zeichnet `.lfh-form::before` (`theme/sprache.css`), nicht der Text.
  const zeichen = form ? (
    <span className="lfh-form" data-form={form} data-lfh="formzeichen" />
  ) : null;
  const punkt = mandantenfarbe ? (
    <span
      aria-hidden="true"
      data-lfh="mandantenfarbe"
      style={{
        display: 'inline-block',
        width: '0.5em',
        height: '0.5em',
        borderRadius: 0,
        backgroundColor: mandantenfarbe,
      }}
    />
  ) : null;
  const pfeil = (
    <span aria-hidden="true" data-lfh="status-pfeil" style={{ marginInlineStart: 'auto' }}>
      ▾
    </span>
  );
  const isRuhig = useRuhigeGestalt();
  const label = darstellung?.label ?? leer;
  // „S4 · Am Einsatzort“: Im neuen Rahmen trennt der Abstand die Ziffer vom Wort.
  const wort = isRuhig ? label.replace(' · ', ' ') : label;
  const grundstil = {
    background: f.grund,
    color: f.text,
    borderColor: f.kante,
    borderWidth: 1,
    borderStyle: 'solid' as const,
    borderRadius: 0,
    boxShadow: 'none',
  };

  if (variante === 'gross') {
    return (
      <Button
        ref={ref}
        type="default"
        data-lfh="status-knopf"
        data-ton={ton}
        data-variante="gross"
        {...knopf}
        style={{
          ...grundstil,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'stretch',
          justifyContent: 'center',
          gap: token.marginXXS,
          width: '100%',
          height: 'auto',
          minHeight: `max(${STATUSBLOCK_MINDESTHOEHE}px, var(--ant-control-height, 0px))`,
          paddingBlock: token.paddingXS,
          paddingInline: token.paddingSM,
          textAlign: 'start',
          whiteSpace: 'normal',
          ...style,
        }}
      >
        <span style={{ ...monoStil('datenwertGross'), letterSpacing: '-0.02em', lineHeight: 1 }}>
          {code ?? '—'}
        </span>
        <span
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: token.marginXXS,
            fontSize: schriftskala.textKlein.groesse,
          }}
        >
          {zeichen}
          {punkt}
          <span>{wort}</span>
          {pfeil}
        </span>
      </Button>
    );
  }

  return (
    <Button
      ref={ref}
      type="default"
      data-lfh="status-knopf"
      data-ton={ton}
      data-variante="normal"
      {...knopf}
      style={{
        ...grundstil,
        display: 'inline-flex',
        alignItems: 'center',
        gap: token.marginXXS,
        paddingInline: token.paddingSM,
        fontSize: schriftskala.text.groesse,
        // Ein langer Name bricht im Knopf um, statt die Spalte zu verbreitern (LLH-2465): bis zur
        // Grenze einzeilig (`max-content`, so trägt die Zelle auch im Auto-Layout ihre volle
        // Breite), darüber zweizeilig an Wortgrenzen. Die Höhe der Dichte bleibt der Boden.
        width: 'max-content',
        maxWidth: `calc(${STATUSKNOPF_INHALT_EM}em + ${2 * token.paddingSM + 2}px)`,
        height: 'auto',
        minHeight: token.controlHeight,
        paddingBlock: 2,
        whiteSpace: 'normal',
        textAlign: 'start',
        lineHeight: 1.3,
        ...style,
      }}
    >
      {zeichen}
      {punkt}
      {code != null && <span style={{ ...monoStil('monoGross', 500), flexShrink: 0 }}>{code}</span>}
      <span style={{ overflowWrap: 'break-word', minWidth: 0 }}>{wort}</span>
      {pfeil}
    </Button>
  );
});

/**
 * Der große Statusblock OHNE Schreibrecht (Spec `fms-tableau`): dieselbe Fläche und Größe wie
 * {@link StatusKnopf} `gross`, aber ohne Rahmen und ohne Pfeil — ein Rahmen hieße bedienbar.
 */
export function StatusBlock({
  darstellung,
  code,
  farbe,
}: {
  darstellung: StatusDarstellung | null;
  code?: ReactNode;
  farbe?: string | null;
}) {
  const { token, rollen } = useRollen();
  const ton: StatusTon = darstellung ? (tonVonRolle(darstellung.rolle) ?? 'neutral') : 'neutral';
  const f = statusFlaeche(rollen, ton);
  const form = darstellung?.form ?? formVonTon(ton);
  const mandantenfarbe = farbe?.trim();
  return (
    <div
      data-lfh="status-block"
      data-ton={ton}
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: token.marginXXS,
        minHeight: STATUSBLOCK_MINDESTHOEHE,
        paddingBlock: token.paddingXS,
        paddingInline: token.paddingSM,
        background: f.grund,
        color: f.text,
        boxSizing: 'border-box',
      }}
    >
      <span style={{ ...monoStil('datenwertGross'), letterSpacing: '-0.02em', lineHeight: 1 }}>
        {code ?? '—'}
      </span>
      <span
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: token.marginXXS,
          fontSize: schriftskala.textKlein.groesse,
        }}
      >
        {form && <span className="lfh-form" data-form={form} data-lfh="formzeichen" />}
        {mandantenfarbe && (
          <span
            aria-hidden="true"
            data-lfh="mandantenfarbe"
            style={{
              display: 'inline-block',
              width: '0.5em',
              height: '0.5em',
              backgroundColor: mandantenfarbe,
            }}
          />
        )}
        <span>{darstellung?.label ?? '—'}</span>
      </span>
    </div>
  );
}
