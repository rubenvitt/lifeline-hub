import { Button } from 'antd';
import type { ReactNode } from 'react';
import { ZUSTAND_GRUND, type AbrufZustand } from '../api/abrufZustand';
import { anzahl } from '../anzeige/anzahl';
import { Select } from '../components/Select';
import { useDruckModus } from '../components/druck/useDruckModus';
import {
  Augenbraue,
  monoStil,
  NUR_VORLESER,
  SegmentUmschalter,
  useRollen,
} from '../components/instrument';
import type { AusschnittOption } from './ausschnitt';
import type { LueckenFolge } from './useLueckenFolge';

/**
 * Der gemeinsame Kopf der drei Pläne des Fernmeldewesens (LLH-2603, Entwurf LLH-2309, Bild F1):
 * Kommunikationsplan, Funkplan und Fernmeldeskizze tragen ihn gleich.
 *
 * - **Links** die Fassung (`fassung`, Slot für LLH-2604: Nummer, „gültig ab“, „seitdem n
 *   Änderungen“, Stand) und, ohne Schreibrecht, einmal der Grund (`grund`).
 * - **Rechts** der Lückenzähler mit ‹ › (Zahl nur aus `luecken.ts:countLuecken`, über
 *   `ausschnitt.ts:lueckenImAusschnitt` auf den Ausschnitt begrenzt; Sprung über
 *   `useLueckenFolge`), der Umschalter „Nur Lücken“ und die Auswahl „Ausschnitt“.
 *
 * Fehlt eine Quelle der Zahl, steht „—“ mit Grund, nie „0“. Ohne Lücken stehen ‹ › gesperrt.
 * Im Druck nur Fassung und Ausschnitt (`useDruckModus`), keine Bedienung.
 *
 * Am Schirm steht der Kopf in der Zeile der Reiter (`FernmeldewesenReiter`, Slot `zusatz`, mit
 * `sichtbarkeit="schirm"`), damit am Fükw keine Zeile der Fläche verloren geht; im Blatt steht er
 * mit `sichtbarkeit="druck"` nur für den Druck. Ohne Angabe (`beide`) steht er an seinem Ort für
 * Schirm und Druck.
 *
 * `data-lfh`: `plankopf`, `plankopf-luecken` (mit `data-anzahl`), `plankopf-vor`,
 * `plankopf-zurueck`, `plankopf-ausschnitt`, `plankopf-ansage`.
 */
export interface PlanKopfProps {
  /** Fassung, „gültig ab“, Stand (LLH-2604). */
  fassung?: ReactNode;
  /** Ohne Schreibrecht der Grund, einmal im Kopf. */
  grund?: string | null;
  /** Ergebnis von `countLuecken` (im Ausschnitt). */
  luecken: { zustand: AbrufZustand; anzahl: number | null };
  folge: LueckenFolge;
  nurLuecken: boolean;
  onNurLuecken: (an: boolean) => void;
  /** Wo der Kopf erscheint (siehe oben); Vorgabe `beide`. */
  sichtbarkeit?: 'schirm' | 'druck' | 'beide';
  ausschnitt: {
    /** `ab-<id>` oder `null` (Gesamt). */
    wert: string | null;
    optionen: readonly AusschnittOption[];
    onWechsel: (kennung: string | null) => void;
  };
}

const GESAMT = '';

export default function PlanKopf({
  fassung,
  grund,
  luecken,
  folge,
  nurLuecken,
  onNurLuecken,
  ausschnitt,
  sichtbarkeit = 'beide',
}: PlanKopfProps) {
  const { token, rollen } = useRollen();
  const druckt = useDruckModus();
  const zahl = luecken.zustand === 'daten' ? luecken.anzahl : null;
  const offen = zahl != null && zahl > 0;
  const wahl =
    ausschnitt.optionen.find((o) => o.wert === ausschnitt.wert) ?? ausschnitt.optionen[0];

  const links =
    fassung || grund ? (
      <div
        style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: token.marginSM }}
      >
        {fassung}
        {grund ? <span style={{ color: rollen.gedaempft }}>{grund}</span> : null}
      </div>
    ) : null;

  if (druckt ? sichtbarkeit === 'schirm' : sichtbarkeit === 'druck') return null;
  if (druckt) {
    return (
      <div
        data-lfh="plankopf"
        style={{ display: 'flex', gap: token.marginSM, alignItems: 'baseline' }}
      >
        {fassung}
        {wahl && wahl.wert != null ? (
          <span>
            <Augenbraue>Ausschnitt</Augenbraue> {wahl.label}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <div
      data-lfh="plankopf"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: token.marginSM,
        flex: '1 1 auto',
        marginBlockEnd: sichtbarkeit === 'schirm' ? 0 : token.marginSM,
      }}
    >
      {links ?? <span />}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: token.marginSM }}>
        <div
          role="group"
          aria-label="Lücken"
          data-lfh="plankopf-luecken"
          data-anzahl={zahl ?? undefined}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: token.marginXXS,
            paddingInlineStart: token.paddingXS,
            border: `1px ${offen ? 'dashed' : 'solid'} ${offen ? rollen.achtung : rollen.steuerRahmen}`,
            color: offen ? rollen.achtungText : rollen.gedaempft,
          }}
        >
          <span style={{ whiteSpace: 'nowrap' }}>
            {zahl == null ? (
              <>
                Lücken <span style={monoStil('mono')}>—</span>{' '}
                <span style={{ color: rollen.gedaempft }}>
                  {luecken.zustand === 'daten' ? '' : ZUSTAND_GRUND[luecken.zustand]}
                </span>
              </>
            ) : zahl === 0 ? (
              'keine Lücken'
            ) : (
              anzahl(zahl, 'Lücke', 'Lücken')
            )}
          </span>
          <Button
            type="text"
            aria-label="Vorige Lücke"
            disabled={!offen}
            onClick={folge.zurueck}
            data-lfh="plankopf-zurueck"
          >
            ‹
          </Button>
          <Button
            type="text"
            aria-label="Nächste Lücke"
            disabled={!offen}
            onClick={folge.vor}
            data-lfh="plankopf-vor"
          >
            ›
          </Button>
        </div>
        <span aria-live="polite" data-lfh="plankopf-ansage" style={NUR_VORLESER}>
          {folge.ansage}
        </span>
        <SegmentUmschalter
          an={nurLuecken}
          onWechsel={onNurLuecken}
          zugaenglicherName="Nur Lücken"
          label="Nur Lücken"
        />
        <Select<string>
          data-lfh="plankopf-ausschnitt"
          aria-label="Ausschnitt"
          prefix={<Augenbraue>Ausschnitt</Augenbraue>}
          value={ausschnitt.wert ?? GESAMT}
          onChange={(w) => ausschnitt.onWechsel(w === GESAMT ? null : w)}
          popupMatchSelectWidth={false}
          disabled={ausschnitt.optionen.length <= 1}
          options={ausschnitt.optionen.map((o) => ({
            value: o.wert ?? GESAMT,
            label: o.label,
            title: o.label,
          }))}
          optionRender={(o) => {
            const tiefe =
              ausschnitt.optionen.find((x) => (x.wert ?? GESAMT) === o.value)?.tiefe ?? 0;
            return <span style={{ paddingInlineStart: tiefe * token.paddingSM }}>{o.label}</span>;
          }}
        />
      </div>
    </div>
  );
}
