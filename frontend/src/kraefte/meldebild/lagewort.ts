import type { EinheitStatus, StatusWert } from '../../api/types';
import type { StatusTon } from '../../components/instrument/statusFlaeche';
import { einheitStatusAnzeige, fmsWort, statusWertAnzeige } from '../meldebildRaster';
import { OHNE_STATUS } from '../statusAchse';

/**
 * Die Lage einer Einheit in Worten (LLH-2241, design.md D7): „Am Einsatzort“, bei gemischten
 * Fahrzeugen „Am Einsatzort“ mit Zusatz „1 Fz auf Anfahrt“ statt „gemischt · 1× S3 · 1× S4“.
 * Der FMS-Code steht am Fahrzeug-Chip, nicht hier.
 */
export interface Lagewort {
  wort: string;
  /** Die übrigen Fahrzeuge gezählt, klein gesetzt; `null`, wenn alle im Wort aufgehen. */
  zusatz: string | null;
  ton: StatusTon;
}

const OHNE: Lagewort = { wort: OHNE_STATUS.label, zusatz: null, ton: 'neutral' };

/** Gebunden vor frei bei Gleichstand (die Einheit ist dann im Einsatz). */
const KATEGORIE_RANG: Record<StatusWert['kategorie'], number> = {
  gebunden: 0,
  verfuegbar: 1,
  nicht_verfuegbar: 2,
};

function klein(wort: string): string {
  return wort.charAt(0).toLocaleLowerCase('de') + wort.slice(1);
}

type Anteil = { anzahl: number; status: StatusWert | null };

/** Häufigster zuerst; Gleichstand: gebunden vor frei, dann die höhere FMS-Ziffer. */
function vorrang(a: Anteil, b: Anteil): number {
  if (a.anzahl !== b.anzahl) return b.anzahl - a.anzahl;
  if (!a.status || !b.status) return a.status ? -1 : b.status ? 1 : 0;
  const k = KATEGORIE_RANG[a.status.kategorie] - KATEGORIE_RANG[b.status.kategorie];
  if (k !== 0) return k;
  const fms = (b.status.fms_anker ?? -1) - (a.status.fms_anker ?? -1);
  return fms !== 0 ? fms : a.status.sortier - b.status.sortier;
}

function wortVon(s: StatusWert): string {
  return fmsWort(s.label, s.fms_anker);
}

export function lagewort(s: EinheitStatus | null | undefined): Lagewort {
  if (!s) return OHNE;
  if ((s.quelle === 'fahrzeuge' || s.quelle === 'hand') && s.status) {
    const a = einheitStatusAnzeige(s);
    return { wort: a.wort, zusatz: null, ton: a.ton };
  }
  if (s.quelle !== 'gemischt') return OHNE;

  const anteile: Anteil[] = s.verteilung.map((a) => ({
    anzahl: a.anzahl,
    status: a.status ?? null,
  }));
  // Ein nicht einsatzbereites Fahrzeug nennt der Hinweis der Einheit (D3), nicht das Lagewort.
  const zaehlend = anteile.filter((a) => a.status?.kategorie !== 'nicht_verfuegbar');
  if (zaehlend.length === 0) {
    const fuehrend = [...anteile].sort(vorrang)[0];
    if (!fuehrend?.status) return OHNE;
    const a = statusWertAnzeige(fuehrend.status);
    return { wort: wortVon(fuehrend.status), zusatz: null, ton: a.ton };
  }
  const [fuehrend, ...rest] = [...zaehlend].sort(vorrang);
  const zusatz =
    rest.length > 0
      ? rest
          .map((a) => `${a.anzahl} Fz ${a.status ? klein(wortVon(a.status)) : OHNE_STATUS.label}`)
          .join(', ')
      : null;
  if (!fuehrend.status) return { ...OHNE, zusatz };
  return {
    wort: wortVon(fuehrend.status),
    zusatz,
    ton: statusWertAnzeige(fuehrend.status).ton,
  };
}
