import { Button } from 'antd';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import type { AbrufZustand } from '../../api/abrufZustand';
import { dauer, relativ } from '../../anzeige/dauer';
import { staerkeText } from '../../anzeige/staerke';
import { KennungsLink } from '../../components/kennungsLink';
import { MODUL_AUFTRAEGE_GESPERRT } from '../../components/nurAnsicht';
import { monoStil, schriftStil, Status, useRollen } from '../../components/instrument';
import { statusFlaeche } from '../../components/instrument/statusFlaeche';
import { auftraegePfad, einsatzabschnittePfad } from '../../routing/deeplinks';
import KraeftebaumZelle, { type SprungGesperrt } from '../KraeftebaumZelle';
import type { RasterZeile, RueckmeldungAnzeige } from '../meldebildRaster';
import { fahrzeugChips, type ListenZeile } from './einheitenliste';
import type { Hinweis } from './hinweise';
import { lagewort } from './lagewort';

/**
 * Die Zellen der fünf Spalten der Einheitenliste (LLH-2241, design.md D5): Einheit · Lage ·
 * Fahrzeuge · Kräfte · Rückmeldung; die Spaltenliste selbst steht in `KraefteuebersichtPage`. Zeilen sind nur Einheiten, flach mit Einzug (`listenZeilen`); Mittel
 * stehen im Seitenblick.
 * Keine Sortierung, kein Spaltenfilter im Primitiv: gefiltert wird über die Rohlisten
 * (`VOLLMENGE_PFLICHT`).
 */
export interface EinheitenSpaltenKontext {
  einsatzId: number;
  auftraege: AbrufZustand;
  rueckmeldung: { zustand: AbrufZustand; jeZeile: ReadonlyMap<string, RueckmeldungAnzeige> };
  /** Hinweise je Zeilenschlüssel (`hinweiseDerEinheit`). */
  hinweise: ReadonlyMap<string, readonly Hinweis[]>;
  jetzt: Dayjs;
  sprungGesperrt: SprungGesperrt;
  /** Ohne Freigabe oder Liste des Personals ist jede Stärke unbekannt, nie 0 (LLH-1462). */
  personalBekannt: boolean;
  /**
   * Wirksamer Abschnitt einer Einheit (`abschnittDerEinheit`): Ziel ihres Abschnittsnamens
   * (LLH-2275). Fehlt er, steht der Name als Text.
   */
  abschnittVon?: (einheitId: number) => number | null;
  /**
   * Ausweg einer fehlenden oder überfälligen Rückmeldung (LLH-2274): öffnet die vorbelegte
   * Erfassung. Ohne Recht fehlt er, der Wert bleibt Text.
   */
  onRueckmeldung?: (z: RasterZeile) => void;
}

function echteEinheit(z: RasterZeile): boolean {
  return z.art === 'einheit' && z.einheitId != null;
}

function Klein({ children, farbe }: { children: React.ReactNode; farbe?: string }) {
  const { rollen } = useRollen();
  return (
    <span
      style={{ display: 'block', ...schriftStil('textKlein'), color: farbe ?? rollen.gedaempft }}
    >
      {children}
    </span>
  );
}

/** Einzug je Ebene der Untereinheiten in px. */
const EINZUG_PX = 16;

export function EinheitZelle({
  zeile: l,
  ctx,
  onOeffne,
}: {
  zeile: ListenZeile;
  ctx: EinheitenSpaltenKontext;
  /** Der Name öffnet den Seitenblick dieser Zeile (LLH-2249), statt nach Einheiten zu springen. */
  onOeffne?: (key: string) => void;
}) {
  const z = l.zeile;
  // Der Abschnitt ist das andere Ende der Zuordnung (LLH-2275): sein Name führt auf ihn. Der
  // Anker bedient den Klick allein, der Zeilenklick öffnet weiter den Seitenblick.
  const abschnittId = z.einheitId != null ? (ctx.abschnittVon?.(z.einheitId) ?? null) : null;
  const abschnittZiel =
    abschnittId != null && !ctx.sprungGesperrt('einsatzabschnitte')
      ? einsatzabschnittePfad(ctx.einsatzId, { abschnitt: abschnittId })
      : null;
  const abschnitt =
    z.abschnitt && abschnittZiel ? (
      <KennungsLink to={abschnittZiel}>{z.abschnitt}</KennungsLink>
    ) : (
      z.abschnitt
    );
  return (
    <span
      data-lfh="einheit-zelle"
      data-tiefe={l.tiefe}
      style={{ display: 'block', paddingInlineStart: l.tiefe * EINZUG_PX }}
    >
      <KraeftebaumZelle
        zeile={z}
        einsatzId={ctx.einsatzId}
        gesperrt={ctx.sprungGesperrt}
        onName={onOeffne ? () => onOeffne(l.key) : undefined}
        abschnitt={abschnitt}
      />
    </span>
  );
}

function AuftragZeile({ zeile: z, ctx }: { zeile: RasterZeile; ctx: EinheitenSpaltenKontext }) {
  const { rollen } = useRollen();
  if (ctx.auftraege === 'gesperrt') return <Klein>{MODUL_AUFTRAEGE_GESPERRT}</Klein>;
  if (ctx.auftraege === 'fehler') return <Klein>Aufträge nicht abrufbar</Klein>;
  if (ctx.auftraege === 'laden') return <Klein>…</Klein>;
  const a = z.auftrag;
  if (!a) return <Klein>kein Auftrag</Klein>;
  const text = [a.nr != null ? `Nr. ${a.nr}` : null, a.text].filter(Boolean).join(' ');
  return (
    <span
      data-lfh="einheit-auftrag"
      style={{ display: 'block', ...schriftStil('textKlein'), color: rollen.text2 }}
    >
      <KennungsLink to={auftraegePfad(ctx.einsatzId, { auftrag: a.id })} title={text}>
        <span
          style={{
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {text}
        </span>
      </KennungsLink>
      {a.ueberfaellig && <span style={{ color: rollen.alarmText }}> · überfällig</span>}
    </span>
  );
}

export function LageZelle({ zeile: z, ctx }: { zeile: RasterZeile; ctx: EinheitenSpaltenKontext }) {
  const { rollen } = useRollen();
  if (!echteEinheit(z)) return null;
  const l = lagewort(z.einheitStatus);
  const hinweise = ctx.hinweise.get(z.key) ?? [];
  const erster = hinweise[0];
  return (
    <span data-lfh="einheit-lage" style={{ display: 'block', minWidth: 0 }}>
      <span style={{ display: 'block' }}>
        <span data-lfh="lagewort">{l.wort}</span>
        {l.zusatz && (
          <span style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}>
            {', '}
            {l.zusatz}
          </span>
        )}
      </span>
      <AuftragZeile zeile={z} ctx={ctx} />
      {erster && (
        <Klein farbe={statusFlaeche(rollen, erster.rolle).text}>
          <span data-lfh="einheit-hinweis" data-ton={erster.rolle}>
            {erster.text}
          </span>
          {hinweise.length > 1 && ` +${hinweise.length - 1}`}
        </Klein>
      )}
    </span>
  );
}

export function FahrzeugChips({ zeile: z }: { zeile: RasterZeile }) {
  const { token, rollen } = useRollen();
  const { chips, mehr } = fahrzeugChips(z);
  if (chips.length === 0) return null;
  return (
    <span
      data-lfh="einheit-fahrzeuge"
      style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: token.marginXXS }}
    >
      {chips.map((c) => (
        <Status
          key={c.key}
          groesse="klein"
          ton={c.ton}
          code={c.code ?? undefined}
          wort={c.kurz}
          title={`${c.name}: ${c.wort}`}
        />
      ))}
      {mehr > 0 && (
        <span style={{ ...monoStil('monoKlein'), color: rollen.gedaempft }}>+{mehr}</span>
      )}
    </span>
  );
}

export function KraefteZelle({
  zeile: z,
  personalBekannt,
}: {
  zeile: RasterZeile;
  personalBekannt: boolean;
}) {
  const { rollen } = useRollen();
  if (z.art !== 'einheit') return null;
  if (!personalBekannt || !z.staerke) return <span style={monoStil('mono')}>—</span>;
  const mitUnter = (z.children ?? []).some((k) => k.art === 'einheit');
  return (
    <span data-lfh="einheit-kraefte" style={{ display: 'block' }}>
      <span style={monoStil('mono', 500)}>{z.staerke.gesamt}</span>
      <span style={{ display: 'block', ...monoStil('monoKlein'), color: rollen.gedaempft }}>
        {staerkeText(z.staerke)}
      </span>
      {mitUnter && <Klein>mit Untereinheiten</Klein>}
    </span>
  );
}

/** „vor 12 min“, „überfällig 40 min“, „Keine Rückmeldung“; nie ein „—“ ohne Wort. */
export function rueckmeldungText(r: RueckmeldungAnzeige, jetzt: Dayjs): string {
  if (r.zustand === 'keine') return 'Keine Rückmeldung';
  if (r.zustand === 'ueberfaellig')
    return r.seitMin != null ? `überfällig ${dauer(r.seitMin, { tage: true })}` : 'überfällig';
  if (!r.letzte) return 'Keine Rückmeldung';
  return relativ(jetzt.diff(dayjs.utc(r.letzte.ereigniszeit), 'minute'), 'vor');
}

export function RueckmeldungKurz({
  zeile: z,
  ctx,
}: {
  zeile: RasterZeile;
  ctx: Pick<EinheitenSpaltenKontext, 'rueckmeldung' | 'jetzt' | 'onRueckmeldung'>;
}) {
  const { rollen } = useRollen();
  if (!echteEinheit(z)) return null;
  const { zustand, jeZeile } = ctx.rueckmeldung;
  if (zustand === 'gesperrt') return <span style={{ color: rollen.gedaempft }}>—</span>;
  if (zustand === 'fehler') return <span style={{ color: rollen.gedaempft }}>nicht abrufbar</span>;
  const r = jeZeile.get(z.key);
  if (zustand === 'laden' || !r) return <span style={{ color: rollen.gedaempft }}>…</span>;
  const problem = r.zustand !== 'aktuell';
  const text = rueckmeldungText(r, ctx.jetzt);
  // Ein Hinweis trägt seinen Ausweg (LLH-2274): der Wert selbst öffnet die Erfassung.
  if (problem && ctx.onRueckmeldung) {
    const oeffne = ctx.onRueckmeldung;
    return (
      <Button
        type="link"
        data-lfh="einheit-rueckmeldung"
        data-zustand={r.zustand}
        aria-label={`${text}, Rückmeldung ${z.bezeichnung} erfassen`}
        onClick={(e) => {
          // Die Zeile öffnet sonst den Seitenblick.
          e.stopPropagation();
          oeffne(z);
        }}
        style={{
          ...schriftStil('textKlein'),
          color: rollen.alarmText,
          whiteSpace: 'nowrap',
          paddingInline: 0,
          height: 'auto',
        }}
      >
        {text}
      </Button>
    );
  }
  return (
    <span
      data-lfh="einheit-rueckmeldung"
      data-zustand={r.zustand}
      style={{
        ...schriftStil('textKlein'),
        color: problem ? rollen.alarmText : rollen.text2,
        whiteSpace: 'nowrap',
      }}
    >
      {text}
    </span>
  );
}
