import { memo, type ReactNode } from 'react';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import { uhrzeit, zeitKurz } from '../../anzeige/zeitDarstellung';
import { serverText } from '../../anzeige/serverText';
import type { EtbOrdnung } from '../../api/etb';
import type { EtbEintragAnzeige } from '../../api/types';
import Fundstellen from '../../components/Fundstellen';
import { MarkdownText } from '../../components/Markdown';
import { vonAnAnzeige } from '../../etb/etbSpalten';
import type { EtbDokument } from '../../etb/EtbDokumente';
import { MELDEWEG_OPTIONEN } from '../../etb/schnellerfassungModell';
import { vermerkeVon, type VermerkKontext } from '../../etb/vermerke';
import { nachtragText, type SystemBuendel } from '../../etb/zeitachseModell';
import { etbTyp } from '../../theme/statusFarben';
import { isGegliedert, zeitText, type EtbPosten, type PufferPosten } from './etbPosten';
import './EtbZeile.css';

export interface EtbZeileProps {
  posten: EtbPosten;
  einsatzId: number;
  ordnung: EtbOrdnung;
  konventionen: AnzeigeKonventionen;
  /** Was er berichtigt (`Berichtigungsindex.grundeintrag`). */
  grundeintrag: VermerkKontext['grundeintrag'];
  dokumente?: readonly EtbDokument[];
  /** Wonach gesucht wird: Der Fund ist markiert, und nichts davon ist abgeschnitten. */
  begriff?: string;
  isOffen?: boolean;
  /** Seit dem letzten Lesen dazugekommen. Nur, wo die Linie „Neu seit“ nicht stehen kann. */
  isNeu?: boolean;
}

/** Die Arten, nach denen andere handeln (Regel 5): fett, nie farbig. */
const WICHTIG: ReadonlySet<string> = new Set(['anordnung', 'entscheidung']);

const wegText = (weg?: string | null) =>
  MELDEWEG_OPTIONEN.find((option) => option.value === weg)?.label;

/** „Deichwache Nord an Führungsstab, Funk“, wie gespeichert. Was fehlt, fehlt auch hier. */
function werText({
  von,
  an,
  meldeweg,
}: Partial<Pick<EtbEintragAnzeige, 'von' | 'an' | 'meldeweg'>>): string {
  const wer = vonAnAnzeige(von, an);
  const kern =
    wer == null
      ? ''
      : wer.art === 'vermerk'
        ? `Vermerk ${wer.stelle}`
        : wer.von && wer.an
          ? `${wer.von} an ${wer.an}`
          : wer.von
            ? `von ${wer.von}`
            : `an ${wer.an}`;
  return [kern, wegText(meldeweg)].filter(Boolean).join(', ');
}

/** „232350dez25“ passt nicht in die Spalte der Zeit und bricht vor dem Monat um. */
function Zeit({ text }: { text: string }) {
  const teile = /^(\d{6})(\D.*)$/.exec(text);
  if (!teile) return text;
  return (
    <>
      {teile[1]}
      <wbr />
      {teile[2]}
    </>
  );
}

/** Zwischen den Angaben steht ein Leerzeichen: So liest es auch vor und bricht dort um. */
function Zeile({
  zeit,
  nr,
  art,
  wer,
  text,
  dazu,
  ...lage
}: {
  zeit: string;
  nr?: number;
  art: string;
  wer: string;
  text: ReactNode;
  dazu: ReactNode;
  isWichtig?: boolean;
  isLeise?: boolean;
  isGanz?: boolean;
  /** Umbrüche des Textes zählen nicht. */
  isFliessend?: boolean;
}) {
  return (
    <span
      className="ll-etb-zeile"
      data-wichtig={lage.isWichtig ? '' : undefined}
      data-leise={lage.isLeise ? '' : undefined}
    >
      <span className="ll-etb-kopf">
        <span className="ll-etb-zeit">
          <Zeit text={zeit} />
        </span>{' '}
        <span className="ll-etb-nr">{nr}</span> <span className="ll-etb-art">{art}</span>{' '}
        <span className="ll-etb-wer">{wer}</span>
      </span>{' '}
      <span className="ll-etb-inhalt">
        <span
          className="ll-etb-text"
          data-ganz={lage.isGanz ? '' : undefined}
          data-fliessend={lage.isFliessend ? '' : undefined}
        >
          {text}
        </span>
        {dazu && <> {dazu}</>}
      </span>
    </span>
  );
}

function Vorgemerkt({
  posten,
  konventionen,
  isOffen,
}: {
  posten: PufferPosten;
  konventionen: AnzeigeKonventionen;
  isOffen?: boolean;
}) {
  const { eintrag, erstellt_at } = posten.puffer;
  const stand =
    posten.art === 'abgelehnt'
      ? `abgelehnt: ${posten.puffer.grund}`
      : posten.puffer.antrag
        ? 'beantragt'
        : 'vorgemerkt';
  return (
    <Zeile
      zeit={zeitKurz(eintrag.ereigniszeit ?? erstellt_at, konventionen)}
      art={etbTyp[eintrag.typ].label}
      wer={werText(eintrag)}
      text={eintrag.inhalt}
      dazu={<span className="ll-etb-dazu">{stand}</span>}
      isWichtig={WICHTIG.has(eintrag.typ)}
      isGanz={isOffen}
    />
  );
}

function Buendel({
  posten,
  konventionen,
}: {
  posten: SystemBuendel;
  konventionen: AnzeigeKonventionen;
}) {
  const eintraege = posten.zeilen.map((z) => z.eintrag);
  const spanne = (werte: readonly (string | number)[]) => [...new Set(werte)].join(' bis ');
  const nummern = eintraege.map((e) => e.lfd_nr);
  const zeiten = eintraege.map((e) => e.ereigniszeit).sort();
  return (
    <span className="ll-etb-zeile" data-leise="">
      {spanne([uhrzeit(zeiten[0], konventionen), uhrzeit(zeiten[zeiten.length - 1], konventionen)])}{' '}
      {eintraege.length} Systemeinträge, Nr. {Math.min(...nummern)} bis {Math.max(...nummern)}
    </span>
  );
}

/**
 * Ein Eintrag als Zeile. Schmal ist der Kopf fortlaufender Text über die ganze Breite, breit stehen die
 * Angaben in einer Flucht. Von und An brechen um, sie enden nie mit „…“. Alles ist Text: Die Zeile ist
 * selbst die Taste, die ihn öffnet, und darin stehen die Verweise.
 */
export const EtbZeile = memo(function EtbZeile({
  posten,
  einsatzId,
  ordnung,
  konventionen,
  grundeintrag,
  dokumente,
  begriff,
  isOffen,
  isNeu,
}: EtbZeileProps) {
  if (posten.art === 'buendel') return <Buendel posten={posten} konventionen={konventionen} />;
  if (posten.art !== 'eintrag')
    return <Vorgemerkt posten={posten} konventionen={konventionen} isOffen={isOffen} />;

  const { eintrag: e } = posten;
  const isSystem = e.typ === 'system';
  const isGegliedertHier = isGegliedert(e);
  const wortlaut = serverText(e.inhalt, e.zeitstellen, konventionen);
  // Offen steht ein gegliedertes Dokument unter der Zeile: In einer Taste gäbe es weder Titel noch Listen.
  const text = !isGegliedertHier ? (
    <Fundstellen text={wortlaut} begriff={begriff} />
  ) : isOffen ? null : (
    <MarkdownText fundstellen={begriff}>{wortlaut}</MarkdownText>
  );
  const worte = vermerkeVon(e, { einsatzId, grundeintrag, konventionen, dokumente }).map((v) =>
    v.schluessel === 'nachtrag'
      ? nachtragText(e.ereigniszeit, e.received_at, konventionen)
      : v.text,
  );
  return (
    <Zeile
      zeit={zeitText(e, ordnung, konventionen)}
      nr={e.lfd_nr}
      art={etbTyp[e.typ].label}
      wer={werText(e)}
      text={text}
      isFliessend={isGegliedertHier}
      dazu={
        (isNeu || worte.length > 0) && (
          <span className="ll-etb-dazu">
            {isNeu && <span className="ll-etb-neu">neu</span>}
            {isNeu && worte.length > 0 && ', '}
            {worte.join(', ')}
          </span>
        )
      }
      isWichtig={WICHTIG.has(e.typ)}
      isLeise={isSystem}
      isGanz={isOffen || isSystem || !!begriff}
    />
  );
});
