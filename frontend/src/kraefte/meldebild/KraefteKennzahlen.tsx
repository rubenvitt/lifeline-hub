import { Button } from 'antd';
import type { Staerke } from '../../api/types';
import { StaerkeSchreibweise } from '../../anzeige/KuerzelErklaerung';
import { staerkeSumme, staerkeText } from '../../anzeige/staerke';
import { Kennzahl, Kennzahlenband, useRollen } from '../../components/instrument';
import { PANEEL_NEULADEN } from '../../components/instrument/PaneelZustand';
import type { ZulaufZelle } from '../zulauf';

/**
 * Die Kennzahlenzeile der Kräfteübersicht (LLH-2241, design.md D2): Einheiten, Kräfte, Fahrzeuge
 * und — wenn es ihn gibt — der Zulauf. Ersetzt Statusband und Kopf-Meta. Eine unbekannte Zahl ist
 * nie 0: gesperrt „—“ mit Grund, laden und Fehler über den Zustand der `Kennzahl`.
 */
export type KennzahlWert<T> =
  | { zustand: 'daten'; wert: T }
  | { zustand: 'laden' }
  | { zustand: 'fehler' }
  | { zustand: 'gesperrt'; grund: string };

export interface EinheitenZahl {
  anzahl: number;
  /** `null`, wenn die Quelle der Teilzahl nicht lesbar ist; dann entfällt sie in der Notiz. */
  frei: number | null;
  ohneAuftrag: number | null;
}

export interface FahrzeugZahl {
  anzahl: number;
  gebunden: number;
  frei: number;
  ausfall: number;
}

interface KraefteKennzahlenProps {
  einheiten: KennzahlWert<EinheitenZahl>;
  kraefte: KennzahlWert<Staerke>;
  fahrzeuge: KennzahlWert<FahrzeugZahl>;
  /** `null` ohne Zulauf, ohne Freigabe oder bei gesetztem Filter: die Kachel entfällt. */
  zulauf: ZulaufZelle | null;
  zulaufZiel?: string;
  /**
   * Ausweg der Teilzahlen (LLH-2431, `frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“): die
   * Liste, eingegrenzt auf die Einheiten ohne Auftrag bzw. die nicht einsatzbereiten Fahrzeuge.
   * Eine Zelle trägt genau ein Ziel (`Kennzahl.ziel`) und nur, solange es Betroffene gibt.
   */
  einheitenZiel?: string;
  fahrzeugeZiel?: string;
  onNeuladen: () => void;
}

/** Die Teile einer Notiz, leere fallen weg. */
function notiz(teile: readonly (string | null | false)[]): string {
  return teile.filter(Boolean).join(' · ');
}

function einheitenNotiz(w: EinheitenZahl): string {
  return notiz([
    w.frei != null && `${w.frei} frei`,
    w.ohneAuftrag != null && `${w.ohneAuftrag} ohne Auftrag`,
  ]);
}

function fahrzeugNotiz(w: FahrzeugZahl): string {
  return notiz([
    w.gebunden > 0 && `${w.gebunden} gebunden`,
    w.frei > 0 && `${w.frei} frei`,
    w.ausfall > 0 && `${w.ausfall} nicht einsatzbereit`,
  ]);
}

/** Zugänglicher Name einer Zelle mit Sprung: Titel, Zahl und Notiz wie gezeigt, dann das Ziel. */
function zielName(titel: string, wert: string | number, text: string | undefined, ziel: string) {
  return `${titel} ${wert}${text ? `, ${text}` : ''}: ${ziel}`;
}

/** Zahl, Notiz und Zustand einer Kennzahl aus ihrem Wert. */
function teile<T>(
  w: KennzahlWert<T>,
  zahl: (wert: T) => number,
  text: (wert: T) => string,
): { wert: string | number; notiz: string | undefined; zustand: 'daten' | 'laden' | 'fehler' } {
  switch (w.zustand) {
    case 'daten':
      return { wert: zahl(w.wert), notiz: text(w.wert) || undefined, zustand: 'daten' };
    case 'gesperrt':
      return { wert: '—', notiz: w.grund, zustand: 'daten' };
    default:
      return { wert: '', notiz: undefined, zustand: w.zustand };
  }
}

export default function KraefteKennzahlen({
  einheiten,
  kraefte,
  fahrzeuge,
  zulauf,
  zulaufZiel,
  einheitenZiel,
  fahrzeugeZiel,
  onNeuladen,
}: KraefteKennzahlenProps) {
  const { token } = useRollen();
  const e = teile(einheiten, (w) => w.anzahl, einheitenNotiz);
  const k = teile(
    kraefte,
    (w) => staerkeSumme(w) ?? 0,
    (w) => staerkeText(w),
  );
  const f = teile(fahrzeuge, (w) => w.anzahl, fahrzeugNotiz);
  const fahrzeugAusfall = fahrzeuge.zustand === 'daten' && fahrzeuge.wert.ausfall > 0;
  const ohneAuftrag = einheiten.zustand === 'daten' && (einheiten.wert.ohneAuftrag ?? 0) > 0;
  const fehler = [einheiten, kraefte, fahrzeuge].some((w) => w.zustand === 'fehler');
  return (
    <div data-lfh="kraefte-kennzahlen">
      <Kennzahlenband beschriftung="Kräfte in Zahlen" notizZeilen={1} notizZeilenSchmal={2}>
        <Kennzahl
          titel="Einheiten"
          wert={e.wert}
          notiz={e.notiz}
          zustand={e.zustand}
          ziel={ohneAuftrag ? einheitenZiel : undefined}
          zielBeschriftung={zielName('Einheiten', e.wert, e.notiz, 'ohne Auftrag zeigen')}
        />
        <Kennzahl
          titel="Kräfte"
          wert={k.wert}
          notiz={
            kraefte.zustand === 'daten' ? (
              <StaerkeSchreibweise>{k.notiz}</StaerkeSchreibweise>
            ) : (
              k.notiz
            )
          }
          zustand={k.zustand}
        />
        <Kennzahl
          titel="Fahrzeuge"
          wert={f.wert}
          notiz={f.notiz}
          zustand={f.zustand}
          punkt={fahrzeugAusfall ? 'alarm' : undefined}
          ziel={fahrzeugAusfall ? fahrzeugeZiel : undefined}
          zielBeschriftung={zielName('Fahrzeuge', f.wert, f.notiz, 'nicht einsatzbereite zeigen')}
        />
        {zulauf && (
          <Kennzahl
            titel="Zulauf"
            wert={`+${zulauf.wert}`}
            notiz={zulauf.notiz}
            ton={zulauf.ton}
            ziel={zulaufZiel}
          />
        )}
      </Kennzahlenband>
      {fehler && (
        <Button
          type="link"
          onClick={onNeuladen}
          style={{ paddingInline: 0, marginTop: token.marginXS }}
        >
          {PANEEL_NEULADEN}
        </Button>
      )}
    </div>
  );
}
