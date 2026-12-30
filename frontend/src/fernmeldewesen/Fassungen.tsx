/**
 * Fassungen am Plan (LLH-2604, Entwurf LLH-2309 Bild V1): die Angabe im Plankopf
 * ({@link FassungImKopf}) und die Liste „Fassungen“ mit „Ansehen“ ({@link FassungenListe}).
 *
 * Im Kopf steht beim Arbeitsstand die geltende Fassung des Ausschnitts mit „seitdem n
 * Änderungen“, ohne geltende Fassung „Arbeitsstand, keine Fassung“; beim Ansehen die angesehene
 * mit ihrem Status. Im Druck dasselbe ohne Bedienung: ein Ausdruck des Arbeitsstands trägt
 * „Arbeitsstand, keine Fassung“ und den Stand, damit niemand ihn für eine Fassung hält.
 *
 * `data-lfh`: `fassung-kopf` (mit `data-nummer`), `fassungen`, `fassung-zeile` (mit
 * `data-nummer`, `data-status`), `fassung-ansehen`, `fassung-nicht-geladen`, `fassung-zurueck`.
 */
import { Button } from 'antd';
import type { FernmeldeFassung } from '../api/types';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { anzahl } from '../anzeige/anzahl';
import { useRuhigeGestalt } from '../einsatz/neuerRahmen';
import { useDruckModus } from '../components/druck/useDruckModus';
import { Augenbraue, monoStil, useRollen, useTrenner } from '../components/instrument';
import { PLAN_NAME } from './FassungAusgebenDialog';
import type { FassungStatus } from './fassungStand';

/** Grund an einer Fassung, die ohne Netz nicht vorgehalten ist (LLH-2606). */
export const FASSUNG_OHNE_NETZ = 'ohne Netz nicht geladen';

const STATUS_TEXT: Record<Exclude<FassungStatus, 'kommt'>, string> = {
  gilt: 'gilt',
  abgeloest: 'abgelöst',
};

function useStatusText(): (f: FernmeldeFassung, status: FassungStatus | undefined) => string {
  const { zeitKurz } = useAnzeigeKonventionen();
  return (f, status) =>
    status === 'kommt' ? `ab ${zeitKurz(f.gueltig_ab)}` : STATUS_TEXT[status ?? 'abgeloest'];
}

/** „Gesamt · Kommunikationsplan, Funkplan“ bzw. „EA 1 Sanitätsdienst · alle drei“. */
export function fassungUmfang(f: FernmeldeFassung, trenner = ' · '): string {
  const plaene = f.plaene.length === 3 ? 'alle drei' : f.plaene.map((p) => PLAN_NAME[p]).join(', ');
  return `${f.ausschnitt_name ?? 'Gesamt'}${trenner}${plaene}`;
}

export interface FassungImKopfProps {
  /** Die angesehene Fassung; ohne sie zeigt die Seite den Arbeitsstand. */
  angesehen: FernmeldeFassung | null;
  angesehenStatus?: FassungStatus;
  /** Beim Arbeitsstand: die geltende Fassung des Ausschnitts. */
  geltend: FernmeldeFassung | null;
  /** Änderungen seit der geltenden; `null` = nicht zu rechnen (Quelle fehlt). */
  seitdem: number | null;
  /** Stand des Arbeitsstands (Serverzeit, UTC-Text). */
  stand: string | null;
  onZumArbeitsstand?: () => void;
}

export function FassungImKopf({
  angesehen,
  angesehenStatus,
  geltend,
  seitdem,
  stand,
  onZumArbeitsstand,
}: FassungImKopfProps) {
  const { rollen, token } = useRollen();
  const { zeitKurz } = useAnzeigeKonventionen();
  const druckt = useDruckModus();
  const statusText = useStatusText();
  const mono = monoStil('mono');
  const neben = { color: rollen.gedaempft };
  // Im neuen Rahmen trennt der Abstand allein (`lebenslinie/AGENTS.md`, „Ruhige Gestalt“).
  const punkt = useRuhigeGestalt() ? '' : '· ';

  if (angesehen) {
    return (
      <span
        data-lfh="fassung-kopf"
        data-nummer={angesehen.nummer}
        style={{
          display: 'inline-flex',
          flexWrap: 'wrap',
          alignItems: 'baseline',
          gap: token.marginXS,
        }}
      >
        <Augenbraue>Fassung</Augenbraue>
        <span style={mono}>{angesehen.nummer}</span>
        <span style={neben}>gültig ab</span>
        <span style={mono}>{zeitKurz(angesehen.gueltig_ab)}</span>
        {!druckt && (
          <span style={neben}>
            {punkt}
            {statusText(angesehen, angesehenStatus)}
          </span>
        )}
        <span style={neben}>{punkt}Stand</span>
        <span style={mono}>{zeitKurz(angesehen.stand_at)}</span>
        {!druckt && onZumArbeitsstand && (
          <Button type="link" onClick={onZumArbeitsstand} data-lfh="fassung-zurueck">
            Arbeitsstand
          </Button>
        )}
      </span>
    );
  }
  return (
    <span
      data-lfh="fassung-kopf"
      style={{
        display: 'inline-flex',
        flexWrap: 'wrap',
        alignItems: 'baseline',
        gap: token.marginXS,
      }}
    >
      {geltend && !druckt ? (
        <>
          <Augenbraue>Fassung</Augenbraue>
          <span style={mono}>{geltend.nummer}</span>
          <span style={neben}>gültig ab</span>
          <span style={mono}>{zeitKurz(geltend.gueltig_ab)}</span>
          {seitdem != null && (
            <span style={neben}>
              {punkt}seitdem{' '}
              {seitdem === 0 ? 'unverändert' : anzahl(seitdem, 'Änderung', 'Änderungen')}
            </span>
          )}
        </>
      ) : (
        <Augenbraue>Arbeitsstand, keine Fassung</Augenbraue>
      )}
      {stand && (
        <>
          <span style={neben}>{punkt}Stand</span>
          <span style={mono}>{zeitKurz(stand)}</span>
        </>
      )}
    </span>
  );
}

export interface FassungenListeProps {
  fassungen: readonly FernmeldeFassung[];
  status: ReadonlyMap<number, FassungStatus>;
  angesehen: number | undefined;
  /**
   * Ohne Netz (LLH-2606): ist diese Fassung nicht vorgehalten? Dann steht statt „Ansehen“ der
   * Grund. Fehlt die Funktion, lässt sich jede ansehen.
   */
  nichtGeladen?: (nummer: number) => boolean;
  onAnsehen: (nummer: number) => void;
}

/** Die Fassungen des Einsatzes, neueste zuerst (Reihenfolge des Servers). */
export function FassungenListe({
  fassungen,
  status,
  angesehen,
  nichtGeladen,
  onAnsehen,
}: FassungenListeProps) {
  const { rollen, token } = useRollen();
  const { zeitKurz } = useAnzeigeKonventionen();
  const statusText = useStatusText();
  const trenner = useTrenner();
  if (fassungen.length === 0) {
    return (
      <div data-lfh="fassungen" style={{ color: rollen.gedaempft }}>
        Noch keine Fassung
      </div>
    );
  }
  return (
    <ol data-lfh="fassungen" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {fassungen.map((f) => {
        const s = status.get(f.nummer);
        const offen = angesehen === f.nummer;
        return (
          <li
            key={f.nummer}
            data-lfh="fassung-zeile"
            data-nummer={f.nummer}
            data-status={s}
            aria-current={offen ? 'true' : undefined}
            style={{
              display: 'grid',
              gridTemplateColumns: 'auto auto 1fr auto',
              alignItems: 'baseline',
              gap: token.marginSM,
              paddingBlock: token.paddingXS,
              borderBlockEnd: `1px solid ${rollen.linie}`,
            }}
          >
            <span style={monoStil('mono')}>{f.nummer}</span>
            <span style={monoStil('mono')}>{zeitKurz(f.gueltig_ab)}</span>
            <span>{fassungUmfang(f, trenner)}</span>
            {offen ? (
              <span style={{ color: rollen.gedaempft }}>angesehen</span>
            ) : (
              <span style={{ display: 'inline-flex', alignItems: 'baseline', gap: token.marginXS }}>
                {s !== 'abgeloest' && (
                  <span style={{ color: rollen.gedaempft }}>{statusText(f, s)}</span>
                )}
                {nichtGeladen?.(f.nummer) ? (
                  <span data-lfh="fassung-nicht-geladen" style={{ color: rollen.gedaempft }}>
                    {FASSUNG_OHNE_NETZ}
                  </span>
                ) : (
                  <Button
                    type="link"
                    onClick={() => onAnsehen(f.nummer)}
                    data-lfh="fassung-ansehen"
                    aria-label={`Fassung ${f.nummer} ansehen`}
                  >
                    Ansehen
                  </Button>
                )}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
