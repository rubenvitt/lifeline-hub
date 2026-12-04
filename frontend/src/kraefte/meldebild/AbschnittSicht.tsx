import { Button } from 'antd';
import type { MouseEvent } from 'react';
import { HERVORGEHOBEN } from '../../components/Datensicht';
import { Paneel, schriftStil, Status, useRollen } from '../../components/instrument';
import { statusFlaeche } from '../../components/instrument/statusFlaeche';
import { KennungsLink } from '../../components/kennungsLink';
import { einsatzabschnittePfad } from '../../routing/deeplinks';
import { abschnittLagezustand } from '../../theme/statusFarben';
import EinheitZeichen from '../EinheitZeichen';
import NichtUebernommenMarke from '../NichtUebernommenMarke';
import type { AbschnittKarte, AbschnittSpalte } from './abschnittSpalten';
import {
  FahrzeugChips,
  KraefteZelle,
  LageZelle,
  RueckmeldungKurz,
  type EinheitenSpaltenKontext,
} from './einheitenSpalten';

/**
 * Sicht „nach Abschnitten“ (LLH-2241, design.md D8): je Einsatzabschnitt ein Paneel mit einer Karte
 * je Einheit, mit den Inhalten der Listenzeile. Das Raster bricht um statt quer zu rollen; am
 * Handy stehen die Abschnitte untereinander. Ein Klick auf die Karte öffnet denselben Seitenblick
 * wie die Liste; der Name ist dafür ein Knopf, damit auch die Tastatur hinkommt (seit LLH-2249
 * auch in der Liste; nach Einheiten führt „In Einheiten öffnen“ im Seitenblick).
 */

interface AbschnittSichtProps {
  spalten: readonly AbschnittSpalte[];
  ctx: EinheitenSpaltenKontext;
  /** Schlüssel der Einheit im Seitenblick: ihre Karte ist hervorgehoben. */
  gewaehlt: string | null;
  onOeffne: (key: string) => void;
}

/** Kopfzahlen einer Spalte: „2 Einheiten · 6 Kräfte · 3 Fahrzeuge“, Kräfte „—“ ohne Personal. */
export function spaltenMeta(s: AbschnittSpalte, personalBekannt: boolean): string {
  const kraefte = personalBekannt && s.kraefte ? String(s.kraefte.gesamt) : '—';
  return [
    `${s.einheiten} ${s.einheiten === 1 ? 'Einheit' : 'Einheiten'}`,
    `${kraefte} Kräfte`,
    `${s.fahrzeuge} ${s.fahrzeuge === 1 ? 'Fahrzeug' : 'Fahrzeuge'}`,
  ].join(' · ');
}

function Karte({
  karte,
  ctx,
  gewaehlt,
  onOeffne,
}: {
  karte: AbschnittKarte;
  ctx: EinheitenSpaltenKontext;
  gewaehlt: boolean;
  onOeffne: (key: string) => void;
}) {
  const { token, rollen } = useRollen();
  const z = karte.zeile;
  const hinweise = ctx.hinweise.get(z.key) ?? [];
  const rolle = hinweise.some((h) => h.rolle === 'alarm')
    ? 'alarm'
    : hinweise.length > 0
      ? 'achtung'
      : null;
  const zusatz = [z.zusatz, karte.unter ? `unter ${karte.unter}` : null]
    .filter(Boolean)
    .join(' · ');
  const schatten = [
    rolle ? `inset 3px 0 0 ${statusFlaeche(rollen, rolle).kante}` : null,
    gewaehlt ? `inset 0 2px 0 ${rollen.bedien}, inset 0 -2px 0 ${rollen.bedien}` : null,
  ]
    .filter(Boolean)
    .join(', ');
  // Eigene Bedienziele der Karte (Auftragslink, Namensknopf) bedienen den Klick allein.
  const klick = (e: MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('a, button')) return;
    onOeffne(karte.key);
  };
  return (
    <article
      data-lfh="abschnitt-karte"
      data-key={karte.key}
      data-ton={rolle ?? undefined}
      className={gewaehlt ? HERVORGEHOBEN : undefined}
      onClick={klick}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: token.marginXS,
        padding: token.paddingSM,
        borderBlockEnd: `1px solid ${rollen.linie}`,
        background: gewaehlt ? rollen.bedienFlaeche : undefined,
        boxShadow: schatten || undefined,
        cursor: 'pointer',
        minWidth: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: token.marginXS, minWidth: 0 }}>
        {z.einheitId != null && <EinheitZeichen tz={z.tz} groesse={22} />}
        <span style={{ minWidth: 0 }}>
          <Button
            type="link"
            data-lfh="abschnitt-karte-name"
            onClick={() => onOeffne(karte.key)}
            style={{ padding: 0, height: 'auto', whiteSpace: 'normal', textAlign: 'start' }}
          >
            {z.bezeichnung}
          </Button>
          {z.isNichtUebernommen && <NichtUebernommenMarke />}
          {zusatz && (
            <span
              style={{ display: 'block', ...schriftStil('textKlein'), color: rollen.gedaempft }}
            >
              {zusatz}
            </span>
          )}
        </span>
      </div>
      <LageZelle zeile={z} ctx={ctx} />
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: token.marginSM,
        }}
      >
        <FahrzeugChips zeile={z} />
        <span style={{ display: 'flex', gap: token.marginSM, alignItems: 'baseline' }}>
          <KraefteZelle zeile={z} personalBekannt={ctx.personalBekannt} />
          <RueckmeldungKurz zeile={z} ctx={ctx} />
        </span>
      </div>
    </article>
  );
}

export default function AbschnittSicht({ spalten, ctx, gewaehlt, onOeffne }: AbschnittSichtProps) {
  const { token, rollen } = useRollen();
  return (
    <div
      data-lfh="kraefte-abschnitte"
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(min(260px, 100%), 1fr))',
        alignItems: 'start',
        gap: token.margin,
      }}
    >
      {spalten.map((s) => (
        <Paneel
          key={s.key}
          titel={
            // Der Kopf nennt den Abschnitt: sein Name führt auf ihn (LLH-2275). Kleiner Boden,
            // damit der Link den Paneelkopf nicht über seine Höhe hebt.
            s.abschnittId != null && !ctx.sprungGesperrt('einsatzabschnitte') ? (
              <KennungsLink
                klein
                to={einsatzabschnittePfad(ctx.einsatzId, { abschnitt: s.abschnittId })}
              >
                {s.name}
              </KennungsLink>
            ) : (
              s.name
            )
          }
          aktion={
            s.lagezustand ? <Status darstellung={abschnittLagezustand[s.lagezustand]} /> : undefined
          }
        >
          {/* Die Kopfzahlen als eigene Zeile: im Kopf neben dem Lagezustand würden sie gekürzt. */}
          <span
            data-lfh="abschnitt-meta"
            style={{
              display: 'block',
              paddingInline: token.paddingSM,
              paddingBlock: token.paddingXS,
              borderBlockEnd: `1px solid ${rollen.linie}`,
              ...schriftStil('textKlein'),
              color: rollen.gedaempft,
            }}
          >
            {spaltenMeta(s, ctx.personalBekannt)}
          </span>
          {s.karten.length === 0 ? (
            <span
              style={{
                display: 'block',
                padding: token.paddingSM,
                ...schriftStil('textKlein'),
                color: rollen.gedaempft,
              }}
            >
              keine Einheit
            </span>
          ) : (
            s.karten.map((k) => (
              <Karte
                key={k.key}
                karte={k}
                ctx={ctx}
                gewaehlt={k.key === gewaehlt}
                onOeffne={onOeffne}
              />
            ))
          )}
        </Paneel>
      ))}
    </div>
  );
}
