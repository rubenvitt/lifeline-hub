import type { WetterEndeArt, WetterWarnstufe, WetterWarnungsverlauf } from '../../api/types';
import { dwdWarnstufe } from '../../theme/statusFarben';

/**
 * Kapitel Amtliche Wetterwarnungen der Einsatzakte (LLH-2621, Entwurf
 * `docs/superpowers/specs/2026-12-19-sdtbxe4q-akte-wetterwarnungen-design.md`): je festgehaltener
 * Fassung eine Zeile, in der Reihenfolge des Servers (nach Beginn), auch die ersetzten. Rein, damit
 * der Test die Texte ohne DOM prüft.
 */
export interface WetterwarnungsZeile {
  schluessel: string;
  stufe: WetterWarnstufe;
  stufeLabel: string;
  ereignis: string;
  zeitraum: string;
  /** Ende-Art in Worten, z. B. „aufgehoben 19.12. 17:40“. */
  ende: string;
  /** Nur, wenn sie von der Warnzelle des Einsatzorts abweicht. */
  warnzelle: string | null;
  ueberschrift: string;
  beschreibung: string | null;
}

const ENDE: Record<WetterEndeArt, string> = {
  abgelaufen: 'abgelaufen',
  aufgehoben: 'aufgehoben',
  ersetzt: 'ersetzt',
  gilt_noch: 'gilt noch',
  galt_bei_abschluss: 'galt bei Abschluss noch',
};

export function wetterwarnungsZeilen(
  verlauf: WetterWarnungsverlauf,
  zeitpunkt: (utc: string) => string,
): WetterwarnungsZeile[] {
  return verlauf.eintraege.map((e, i) => {
    const w = e.warnung;
    const mitZeit = e.ende_art === 'aufgehoben' || e.ende_art === 'ersetzt';
    return {
      schluessel: w.kennung ?? String(i),
      stufe: w.stufe,
      stufeLabel: dwdWarnstufe[w.stufe].label,
      ereignis: w.ereignis,
      zeitraum: `${w.beginn ? zeitpunkt(w.beginn) : 'ab Ausgabe'} – ${
        w.ende ? zeitpunkt(w.ende) : 'ohne Ende'
      }`,
      ende:
        mitZeit && e.beendet_at
          ? `${ENDE[e.ende_art]} ${zeitpunkt(e.beendet_at)}`
          : ENDE[e.ende_art],
      warnzelle: w.warnzelle && w.warnzelle !== verlauf.warnzelle_einsatzort ? w.warnzelle : null,
      ueberschrift: w.ueberschrift,
      beschreibung: w.beschreibung ?? null,
    };
  });
}
