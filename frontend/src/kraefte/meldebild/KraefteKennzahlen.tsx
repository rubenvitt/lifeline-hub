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
  const fehler = [einheiten, kraefte, fahrzeuge].some((w) => w.zustand === 'fehler');
  return (
    <div data-lfh="kraefte-kennzahlen">
      <Kennzahlenband beschriftung="Kräfte in Zahlen" notizZeilen={1} notizZeilenSchmal={2}>
        <Kennzahl titel="Einheiten" wert={e.wert} notiz={e.notiz} zustand={e.zustand} />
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
