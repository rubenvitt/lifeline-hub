import dayjs from 'dayjs';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import type { Auftrag, BefehlKopf } from '../../api/types';
import { auftragZeile, type AuftragPhase } from '../../auftraege/auftragVerlaufKern';
import {
  findOhneQuittung,
  getBefehlSchritt,
  getSchritt,
  isQuittungUeberfaellig,
  isVollzugUeberfaellig,
} from './schritt';
import type { StandUhr } from './zeilenText';

/** Was in den Spalten der breiten Liste steht, davor die Zeile selbst. */
export const SPALTEN = ['Auftrag', 'Erteilt', 'Quittiert', 'Vollzogen', 'Abgenommen'] as const;

export interface Spalte {
  /** Der Name aus `SPALTEN`, oder wie der Schritt an diesem Ding heißt. */
  name: string;
  /** Die Uhrzeit, oder dass er fehlt; leer, solange er noch nicht dran ist. */
  text: string;
  /** Der Schritt steht aus. Wo seine Taste sitzt, steht der Text nicht daneben. */
  fehlt?: 'handeln' | 'ruhig';
}

const ausstehend = (name: string, isUeberfaellig = false): Spalte =>
  isUeberfaellig
    ? { name, text: 'überfällig', fehlt: 'handeln' }
    : { name, text: 'fehlt', fehlt: 'ruhig' };

/** Bis wann welche Phase ging, weiß der Kern des Verlaufs; eine übersprungene fehlt dort. */
export function buildAuftragSpalten(a: Auftrag, zeit: StandUhr['zeit']): Spalte[] {
  const { phasen } = auftragZeile(a);
  const at = (ton: AuftragPhase) => {
    const bis = phasen.find((p) => p.ton === ton)?.bis;
    return bis == null ? null : zeit(alsBackendZeit(dayjs(bis)));
  };
  const schritt = getSchritt(a);
  const isVorbei = schritt === 'abnahme' || schritt === 'abgenommen';
  const quittiert = at('quittung');
  const vollzogen = at('bearbeitung');
  return [
    { name: 'Erteilt', text: zeit(a.erteilt_at) },
    schritt === 'quittung'
      ? ausstehend('Quittiert', isQuittungUeberfaellig(a))
      : { name: 'Quittiert', text: quittiert ?? (isVorbei ? 'ohne' : '') },
    schritt === 'laeuft' || isVollzugUeberfaellig(a)
      ? ausstehend('Vollzogen', isVollzugUeberfaellig(a))
      : { name: 'Vollzogen', text: vollzogen ?? '' },
    schritt === 'abnahme'
      ? ausstehend('Abgenommen')
      : { name: 'Abgenommen', text: at('abnahme') ?? '' },
  ];
}

/** Vollzug und Abnahme kennt ein Befehl nicht. */
export function buildBefehlSpalten(b: BefehlKopf, zeit: StandUhr['zeit']): Spalte[] {
  const schritt = getBefehlSchritt(b);
  const quittungen = b.verteiler.flatMap((e) => e.quittiert_at ?? []).sort();
  const letzte =
    findOhneQuittung(b.verteiler).length === 0 ? quittungen[quittungen.length - 1] : undefined;
  return [
    b.freigegeben_at
      ? { name: 'Freigegeben', text: zeit(b.freigegeben_at) }
      : ausstehend('Freigegeben'),
    schritt === 'quittung'
      ? ausstehend('Quittiert')
      : {
          name: 'Quittiert',
          text: letzte
            ? zeit(letzte)
            : schritt === 'entwurf' || b.verteiler.length === 0
              ? ''
              : 'ohne',
        },
    { name: 'Vollzogen', text: '' },
    { name: 'Abgenommen', text: '' },
  ];
}
