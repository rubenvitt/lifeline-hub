import { Button } from 'antd';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import type { AbrufZustand } from '../../api/abrufZustand';
import { dauer, relativ } from '../../anzeige/dauer';
import { NUR_VORLESER, schriftStil, useRollen } from '../../components/instrument';
import { istRueckmeldungAlarm, RUECKMELDUNG_WORT } from '../../meldungen/rueckmeldung';
import type { RasterZeile, RueckmeldungAnzeige } from '../meldebildRaster';

/**
 * Die letzte Rückmeldung einer Einheit, kurz (früher eine Spalte der Einheitenliste, LLH-2241;
 * heute Fuß der Karte auf der Kräfte-Tafel, LLH-2540, und Feld im Arbeitsplatz der Einheit).
 */
export interface RueckmeldungKontext {
  rueckmeldung: { zustand: AbrufZustand; jeZeile: ReadonlyMap<string, RueckmeldungAnzeige> };
  jetzt: Dayjs;
  /**
   * Ausweg einer fehlenden oder überfälligen Rückmeldung (LLH-2274): öffnet die vorbelegte
   * Erfassung. Ohne Recht fehlt er, der Wert bleibt Text.
   */
  onRueckmeldung?: (z: RasterZeile) => void;
}

function echteEinheit(z: RasterZeile): boolean {
  return z.art === 'einheit' && z.einheitId != null;
}

/**
 * „vor 12 min“, „überfällig 40 min“, „Keine Rückmeldung“; „—“ nur ohne Rückmeldepflicht
 * (LLH-2612), dann trägt {@link RueckmeldungKurz} das Wort für Vorleser und Tooltip.
 */
export function rueckmeldungText(r: RueckmeldungAnzeige, jetzt: Dayjs): string {
  if (r.zustand === 'ohne_pflicht') return '—';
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
  ctx: RueckmeldungKontext;
}) {
  const { rollen } = useRollen();
  if (!echteEinheit(z)) return null;
  const { zustand, jeZeile } = ctx.rueckmeldung;
  if (zustand === 'gesperrt') return <span style={{ color: rollen.gedaempft }}>—</span>;
  if (zustand === 'fehler') return <span style={{ color: rollen.gedaempft }}>nicht abrufbar</span>;
  const r = jeZeile.get(z.key);
  if (zustand === 'laden' || !r) return <span style={{ color: rollen.gedaempft }}>…</span>;
  const problem = istRueckmeldungAlarm(r.zustand);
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
          // Die Karte öffnet sonst den Arbeitsplatz.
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
      title={r.zustand === 'ohne_pflicht' ? RUECKMELDUNG_WORT.ohne_pflicht : undefined}
    >
      <RueckmeldungWert zustand={r.zustand} text={text} />
    </span>
  );
}

/** Der Text; ohne Rückmeldepflicht der Strich, das Wort für Vorleser daneben (LLH-2612). */
export function RueckmeldungWert({
  zustand,
  text,
}: {
  zustand: RueckmeldungAnzeige['zustand'];
  text: string;
}) {
  if (zustand !== 'ohne_pflicht') return <>{text}</>;
  // `position: relative` hält das absolut gesetzte Vorleserwort in der Karte: ohne eigenen
  // Bezugsrahmen entkäme es dem quer rollenden Tafelbereich und weitete die Seite auf (390 px).
  return (
    <span style={{ position: 'relative' }}>
      <span aria-hidden>{text}</span>
      <span style={NUR_VORLESER}>{RUECKMELDUNG_WORT.ohne_pflicht}</span>
    </span>
  );
}
