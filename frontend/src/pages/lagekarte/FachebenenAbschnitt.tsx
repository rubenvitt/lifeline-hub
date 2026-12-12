import { useId } from 'react';
import { IconHaken, IconMinus } from '../../icons';
import { Textstufe, schriftStil, useRollen } from '../../components/instrument';
import { fachebeneFarbe } from '../../theme/statusFarben';
import type { FachebeneQuelle } from '../../api/fachebenen';
import CopernicusZusatz from './CopernicusZusatz';
import CopernicusBilderZusatz from './CopernicusBilderZusatz';
import DrohnenQuelle from './DrohnenQuelle';
import FachebeneStand from './FachebeneStand';
import { FACHEBENEN, fachebeneKeys, istBboxAbhaengig } from './fachebenen';
import type { FachebenenSichtbar } from './fachebenenAuswahl';
import Klassenlegende from './Klassenlegende';
import { KlappPaneel } from './KlappPaneel';
import {
  FACHEBENEN_GRUPPEN,
  filtereGruppe,
  gruppenZiel,
  gruppenZustand,
  type BaumKnoten,
  type GruppenZustand,
} from './leistenDaten';
import { FARBFELD, Farbfeld, ebenenZeileStil } from './leistenTeile';
import type { SidebarProps } from './Sidebar';

/**
 * Fachebenen der Kartenleiste als eigener Baustein (LLH-2574): der `Ebenenbaum` der Lagekarte und
 * die Karte ohne Einsatz (`/karte`) zeigen dieselben Zeilen. Ohne `einsatzId` gibt es keine
 * Drohnenlage, sie hängt am Einsatz (LLH-2106).
 */
export type FachebenenZeilenProps = Pick<
  SidebarProps,
  | 'fachebenenSichtbar'
  | 'onFachebeneToggle'
  | 'fachebenenStatus'
  | 'fachebenenLaedt'
  | 'zoomZuKlein'
  | 'fachebenenAbgerufen'
  | 'copernicus'
  | 'copernicusBilder'
  | 'drohne'
> & { einsatzId?: number };

export type FachebenenAbschnittProps = FachebenenZeilenProps &
  Pick<SidebarProps, 'fachebenenAbgeschaltet'> & {
    /** Getrimmter Text aus „Ebene suchen“; leer zeigt alles. */
    suche: string;
    istOffen: (k: BaumKnoten) => boolean;
    umschalten: (k: BaumKnoten) => () => void;
  };

/** Die Fachebenen-Gruppen mit Zahl der eingeschalteten und den Treffern der Suche. */
export function fachebenenGruppen(
  sichtbar: FachebenenSichtbar,
  abgeschaltet: readonly string[],
  suche: string,
  mitDrohne: boolean,
) {
  const aus = (k: FachebeneQuelle) => abgeschaltet.includes(k) || (k === 'drohne' && !mitDrohne);
  const an = fachebeneKeys().filter((k) => sichtbar[k] && !aus(k)).length;
  const gruppen = FACHEBENEN_GRUPPEN.map((g) => {
    const z = g.ebenen
      .filter((key) => !aus(key))
      .map((key) => ({ key, name: FACHEBENEN[key].label, sichtbar: sichtbar[key] }));
    return {
      ...g,
      zeilen: z,
      an: z.filter((x) => x.sichtbar).length,
      treffer: filtereGruppe(suche, ['Fachebenen', g.name], z),
    };
  }).filter((g) => g.zeilen.length > 0);
  return { gruppen, an, treffer: gruppen.some((g) => g.treffer.length > 0) };
}

/** Schaltet alle schaltbaren Zeilen einer Gruppe auf das Ziel ihres Gruppenschalters. */
export function schalteGruppe(
  z: readonly { sichtbar: boolean; sperrgrund?: string }[],
  zustand: GruppenZustand,
  schalte: (i: number, an: boolean) => void,
) {
  const ziel = gruppenZiel(zustand);
  z.forEach((x, i) => {
    if (!x.sperrgrund && x.sichtbar !== ziel) schalte(i, ziel);
  });
}

export default function FachebenenAbschnitt(props: FachebenenAbschnittProps) {
  const fach = fachebenenGruppen(
    props.fachebenenSichtbar,
    props.fachebenenAbgeschaltet ?? [],
    props.suche,
    props.einsatzId != null,
  );
  if (!fach.treffer) return null;
  return (
    <KlappPaneel
      titel="Fachebenen"
      kennung="fachebenen"
      meta={fach.an > 0 ? `${fach.an} an` : undefined}
      offen={props.istOffen('fachebenen')}
      onUmschalten={props.umschalten('fachebenen')}
      polster={false}
    >
      {fach.gruppen.map((g) =>
        g.treffer.length === 0 ? null : (
          <KlappPaneel
            key={g.kennung}
            titel={g.name}
            kennung={g.kennung}
            ebene={3}
            einzug
            meta={`${g.an}/${g.zeilen.length}`}
            offen={props.istOffen(g.kennung)}
            onUmschalten={props.umschalten(g.kennung)}
            polster={false}
            zusatz={
              <GruppenSchalter
                name={g.name}
                zustand={gruppenZustand(g.zeilen) ?? 'aus'}
                onSchalten={() =>
                  schalteGruppe(g.zeilen, gruppenZustand(g.zeilen) ?? 'aus', (i, an) =>
                    props.onFachebeneToggle(g.zeilen[i].key, an),
                  )
                }
              />
            }
          >
            <div role="group" aria-label={g.name}>
              {g.treffer.map((z) => (
                <FachebenenZeile key={z.key} quelle={z.key} props={props} />
              ))}
            </div>
          </KlappPaneel>
        ),
      )}
    </KlappPaneel>
  );
}

/**
 * Zeile einer Fachebene — dieselbe Form wie eine eigene Ebene (Spec `lagekarte-kartenleiste`,
 * „Eine Zeilenform“): die Zeile ist der Schalter, kein zweiter `Switch`. Geltung und Stand stehen
 * unter dem Namen und sind als Beschreibung vorlesbar; rechts steht der Zustand als Wort („lädt“
 * statt eines Kreisels, der in einem Knopf kein Inhalt sein darf).
 *
 * Eine Ebene mit Klassenfarben zeichnet nie in einer Ebenenfarbe: ihr Farbfeld bleibt neutral, und
 * eingeschaltet steht ihre Legende unter der Zeile (LFH-592) — außerhalb des Knopfs, denn eine
 * Liste ist kein Inhalt eines Knopfs.
 */
function FachebenenZeile({
  quelle,
  props,
}: {
  quelle: FachebeneQuelle;
  props: FachebenenZeilenProps;
}) {
  const { token, rollen } = useRollen();
  const geltungId = useId();
  const standId = useId();
  const zustandId = useId();
  const def = FACHEBENEN[quelle];
  const status = props.fachebenenStatus[quelle];
  const sichtbar = props.fachebenenSichtbar[quelle];
  const laedt = sichtbar && props.fachebenenLaedt?.[quelle];
  const zoomHinweis = sichtbar && istBboxAbhaengig(quelle) && props.zoomZuKlein?.[quelle];
  const zustand = laedt
    ? 'lädt'
    : zoomHinweis
      ? 'näher heranzoomen'
      : sichtbar && status === 'offline'
        ? 'offline'
        : sichtbar && status === 'leer'
          ? 'keine Daten'
          : null;
  const beschreibung = [def.geltung ? geltungId : null, sichtbar ? standId : null, zustandId]
    .filter((x) => x != null)
    .join(' ');
  return (
    <div data-fachebene={quelle}>
      <button
        type="button"
        role="switch"
        aria-checked={sichtbar}
        aria-label={def.label}
        aria-describedby={beschreibung}
        className="lfh-ebenenzeile"
        onClick={() => props.onFachebeneToggle(quelle, !sichtbar)}
        style={{
          ...ebenenZeileStil(token),
          alignItems: 'flex-start',
          lineHeight: token.lineHeight,
          borderBlockEnd: `1px solid ${rollen.flaeche3}`,
          color: sichtbar ? rollen.text : rollen.text2,
        }}
      >
        <Farbfeld
          an={sichtbar}
          // Neutral statt Rückfallton: die Klassen erklärt die Legende darunter.
          farbe={def.klassenfarben ? rollen.text2 : fachebeneFarbe(quelle, token)}
        />
        <span style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
          <Textstufe stufe="textKlein" ton={sichtbar ? 'text' : 'text2'}>
            {def.label}
          </Textstufe>
          {/* Der Geltungsbereich steht als Zeile, nicht als Tooltip: auf dem Tablet gibt es kein
              Hovern. */}
          {def.geltung && (
            <span
              id={geltungId}
              data-lfh="fachebene-geltung"
              style={{ ...schriftStil('textKlein'), color: rollen.text2 }}
            >
              {def.geltung}
            </span>
          )}
          {/* Alter des Stands als eigene Zeile: „offline“ und Stand gelten zusammen. */}
          {sichtbar && (
            <span id={standId}>
              <FachebeneStand quelle={quelle} abgerufen={props.fachebenenAbgerufen?.[quelle]} />
            </span>
          )}
        </span>
        {/* `nowrap`: sonst bricht das Wort mitten durch. */}
        <span
          id={zustandId}
          data-lfh="fachebene-zustand"
          style={{
            ...schriftStil('textKlein'),
            whiteSpace: zoomHinweis ? undefined : 'nowrap',
            color: zoomHinweis ? rollen.achtungText : rollen.text2,
          }}
        >
          {zustand}
        </span>
      </button>
      {/* Nur eingeschaltet: ausgeschaltet zeichnet die Ebene nichts. */}
      {sichtbar && def.klassenfarben && (
        <div style={{ padding: token.paddingSM, paddingInlineStart: token.padding }}>
          <Klassenlegende bezeichnung={def.label} eintraege={def.klassenfarben.legende} />
        </div>
      )}
      {sichtbar && quelle === 'copernicus' && props.copernicus && (
        <CopernicusZusatz status={status} {...props.copernicus} />
      )}
      {sichtbar && quelle === 'copernicus_bilder' && props.copernicusBilder && (
        <CopernicusBilderZusatz
          status={status}
          {...props.copernicusBilder}
          archiv={props.copernicus?.archiv ?? false}
          onArchiv={props.copernicus?.onArchiv ?? (() => {})}
          // Der Archiv-Schalter steht an der Vektorebene; ist sie aus, hier (ein Zustand, ein
          // Schalter).
          archivHier={!props.fachebenenSichtbar.copernicus && !!props.copernicus}
        />
      )}
      {/* Immer, auch bei ausgeschalteter Ebene: ohne Zuschaltung gibt es nichts zu zeigen. */}
      {quelle === 'drohne' && props.drohne && props.einsatzId != null && (
        <DrohnenQuelle
          einsatzId={props.einsatzId}
          darfSchalten={props.drohne.darfSchalten}
          onLivebild={props.drohne.onLivebild}
          onZugeschaltet={props.drohne.onZugeschaltet}
        />
      )}
    </div>
  );
}

/**
 * Gruppenschalter (Spec „Gruppenschalter“): ein eigenes Ziel neben dem Klappkopf,
 * `role="checkbox"` mit `aria-checked` an/aus/`mixed` — „teilweise“ ist der dritte Zustand, den
 * ein Schalter nicht kennt. Zweiter Kanal ist das Zeichen im Kästchen (Haken, Strich, leer).
 */
export function GruppenSchalter({
  name,
  zustand,
  onSchalten,
}: {
  name: string;
  zustand: GruppenZustand;
  onSchalten: () => void;
}) {
  const { token, rollen } = useRollen();
  const gefuellt = zustand !== 'aus';
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={zustand === 'teilweise' ? 'mixed' : zustand === 'an'}
      aria-label={`${name}: alle Ebenen`}
      data-lfh="gruppenschalter"
      className="lfh-klappkopf"
      onClick={onSchalten}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flex: `0 0 ${token.controlHeight}px`,
        minWidth: token.controlHeight,
        minHeight: token.controlHeight,
        margin: 0,
        padding: 0,
        border: 0,
        cursor: 'pointer',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: FARBFELD,
          height: FARBFELD,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          border: `1px solid ${gefuellt ? rollen.bedien : rollen.steuerRahmen}`,
          background: gefuellt ? rollen.bedien : 'transparent',
          color: rollen.paneel,
        }}
      >
        {zustand === 'an' ? (
          <IconHaken size={12} />
        ) : zustand === 'teilweise' ? (
          <IconMinus size={12} />
        ) : null}
      </span>
    </button>
  );
}
