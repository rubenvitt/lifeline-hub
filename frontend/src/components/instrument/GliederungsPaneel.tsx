import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import DashboardPaneel, { type DashboardPaneelBasis } from './DashboardPaneel';
import { listenZeileStil } from './ListenPaneel';
import { schriftStil, useRollen } from './rollenwerte';
import './gliederungsPaneel.css';

/**
 * GliederungsPaneel — die Gliederung des Einsatzes, je Teil eine Zeile mit Lagekante, Kopf,
 * Inhalt und Zahlspalte (Regel „Dashboard-Baukasten“, `frontend/AGENTS.md`, LLH-1140). Abnehmer:
 * Einsatzabschnitte im Überblick (Lagezustand, Stärke, Einheiten je Status).
 *
 * Jede Zeile führt als Ganzes auf ihren Teil: der Link steht am Titel, seine Fläche deckt über
 * `::after` die ganze Zeile (`gliederungsPaneel.css`, Bezug ist die Zeile mit
 * `position: relative`). So darf der Kopf ein eigenes Ziel tragen (LLH-2430: die Gründe einer
 * Abschnittszeile springen in die Kräfteübersicht), ohne dass ein Link im anderen steckt; jeder
 * weitere Link oder Knopf der Zeile liegt über der Fläche. Der Linkname bildet sich weiter aus
 * dem Inhalt der Zeile in DOM-Reihenfolge (Kopf · Inhalt · Zahl, über `aria-labelledby`). Die
 * Zeile ist ein handgebautes Bedienziel (`listenZeileStil`, LFH-365).
 *
 * LAGEKANTE: Farbe nur als 3-px-Rand (`kante.farbe`, aufgelöste Rolle), das Wort steht im Kopf
 * (zweiter Kanal, WCAG 1.4.1). Ohne Beurteilung (`kante: null`) durchsichtig — eine graue Kante
 * sähe aus wie eine Stufe „neutral“.
 *
 * GEOMETRIE in `gliederungsPaneel.css` (Container-Abfrage auf die Paneelbreite): breit
 * Kante · Kopf · Inhalt · Zahl, schmal Kopf und Zahl oben, Inhalt darunter.
 *
 * `vorspann` steht über den Zeilen (etwa die Legende der Statusverteilung: am Handy läge ein Fuß
 * weit unter der ersten Zeile, LFH-962). `kennung` setzt `data-lfh` der Zeile und
 * `<kennung>-kante`.
 */

/** Klassen der Geometrie — exportiert, damit Tests und Aufrufer sie nicht nachschreiben. */
export const GLIEDERUNG_KLASSE = {
  liste: 'lfh-gliederung',
  zeile: 'lfh-gliederung__zeile',
  ziel: 'lfh-gliederung__ziel',
  kante: 'lfh-gliederung__kante',
  kopf: 'lfh-gliederung__kopf',
  inhalt: 'lfh-gliederung__inhalt',
  zahl: 'lfh-gliederung__zahl',
} as const;

export interface Gliederungszeile {
  schluessel: string | number;
  ziel: string;
  /** Name des Teils: Inhalt und Name des Links der Zeile. */
  titel: ReactNode;
  /** Lagekante: aufgelöste Farbe und Rolle (`data-rolle`); `null` = nicht beurteilt. */
  kante: { farbe: string; rolle: string } | null;
  /** Leitung, Lagezustand als Wort; darf eigene Ziele tragen, sie liegen über der Zeilenfläche. */
  kopf?: ReactNode;
  /** Auftrag, Rückmeldung o. ä. */
  inhalt?: ReactNode;
  /** Stärke, Verteilung — rechtsbündig. */
  zahl: ReactNode;
}

export default function GliederungsPaneel({
  zeilen,
  vorspann,
  kennung = 'gliederung',
  ...basis
}: DashboardPaneelBasis & {
  zeilen: readonly Gliederungszeile[];
  vorspann?: ReactNode;
  kennung?: string;
}) {
  const { token, rollen } = useRollen();
  const basisId = useId();
  return (
    <DashboardPaneel {...basis}>
      {vorspann}
      <ul className={GLIEDERUNG_KLASSE.liste} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {zeilen.map((z, i) => (
          <li
            key={z.schluessel}
            data-lfh={kennung}
            className={GLIEDERUNG_KLASSE.zeile}
            // `display` inline, weil `listenZeileStil` Flex setzt; `relative` bindet die Fläche
            // des Links an die Zeile.
            style={{
              ...listenZeileStil(rollen, token),
              display: 'grid',
              paddingBlock: token.padding,
              position: 'relative',
            }}
          >
            <span
              aria-hidden="true"
              data-lfh={`${kennung}-kante`}
              data-rolle={z.kante?.rolle}
              className={GLIEDERUNG_KLASSE.kante}
              style={{ background: z.kante ? z.kante.farbe : 'transparent' }}
            />
            <span
              id={`${basisId}-${i}-kopf`}
              className={GLIEDERUNG_KLASSE.kopf}
              style={{
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: token.marginXS,
              }}
            >
              <Link
                to={z.ziel}
                data-lfh={`${kennung}-ziel`}
                className={GLIEDERUNG_KLASSE.ziel}
                aria-labelledby={`${basisId}-${i}-kopf ${basisId}-${i}-inhalt ${basisId}-${i}-zahl`}
                style={{
                  ...schriftStil('text'),
                  fontWeight: 500,
                  color: rollen.text,
                  textDecoration: 'none',
                  overflowWrap: 'anywhere',
                }}
              >
                {z.titel}
              </Link>
              {z.kopf}
            </span>
            <span
              id={`${basisId}-${i}-inhalt`}
              className={GLIEDERUNG_KLASSE.inhalt}
              style={{
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: token.marginSM,
                fontSize: 12,
                lineHeight: 1.45,
                color: rollen.gedaempft,
                overflowWrap: 'anywhere',
              }}
            >
              {z.inhalt}
            </span>
            <span
              id={`${basisId}-${i}-zahl`}
              className={GLIEDERUNG_KLASSE.zahl}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-end',
                gap: token.marginSM,
              }}
            >
              {z.zahl}
            </span>
          </li>
        ))}
      </ul>
    </DashboardPaneel>
  );
}
