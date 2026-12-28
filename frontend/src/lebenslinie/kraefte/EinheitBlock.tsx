import { useId, type ReactNode } from 'react';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { Nachforderung } from '../../api/types';
import type { ErwarteteZeile } from '../../kraefte/erwartet';
import EinheitZeichen from '../../kraefte/EinheitZeichen';
import type { Hinweis } from '../../kraefte/meldebild/hinweise';
import { lagewort } from '../../kraefte/meldebild/lagewort';
import type { RasterZeile, RueckmeldungAnzeige } from '../../kraefte/meldebildRaster';
import type { FrageTreffer } from '../../kraefte/tafel/fragen';
import { useZiehbar } from '../../kraefte/tafel/TafelZiehen';
import { Kennung, Klappe, Stand, Taste, Verweis, WIRD_GESPEICHERT } from '../bausteine';
import {
  auftragText,
  erwartetText,
  hasHandlungsbedarf,
  hinweisTexte,
  mittelText,
  nachfahren,
  passenText,
  rueckmeldungText,
  standText,
  unbekanntText,
  untereinheiten,
  type FaelligText,
} from './kraefteText';
import { blockId, einheitZeileId } from './sprungziele';
import type { Vorbehalt } from './useRueckwege';
import { VorbehaltZeile } from './VorbehaltZeile';
import type { ZielAngaben } from './zielAngaben';
import type { VerschiebeSchritt, VerschiebeZiele } from './verschiebeZiele';
import '../bausteine/NurVorlesen.css';
import './EinheitBlock.css';

/** Was alle Blöcke der Tafel teilen. */
export interface BlockLage {
  /** Uhrzeit in der Schreibweise des Einsatzes. */
  zeit: (utc: string) => string;
  auftraege: AbrufZustand;
  fahrzeuge: AbrufZustand;
  rueckmeldungen: AbrufZustand;
  isStaerkeBekannt: boolean;
  /** Je Schlüssel der Zeile (`eh-6`). */
  rueckmeldung: ReadonlyMap<string, RueckmeldungAnzeige>;
  hinweise: ReadonlyMap<string, readonly Hinweis[]>;
  /** Kurze Kennung je Fahrzeug, wo sie genügt (`buildKurznamen`). */
  kurznamen: ReadonlyMap<string, string>;
  /** Frist der ersten Rückmeldung je Einheit, ab dem Eintreffen. */
  fristen: ReadonlyMap<number, { faellig_at: string }>;
  /** Was zur Frage passt; `null` ohne Frage. */
  treffer: FrageTreffer | null;
  /**
   * Was die Suche fand: je Schlüssel des Blocks, wer oder was darin passt, und der Treffer, bei dem
   * sie gerade steht; `null` ohne Suche.
   */
  gefunden: { namen: ReadonlyMap<string, readonly string[]>; aktuell: string | null } | null;
  /** Die Einheit im Seitenplatz. */
  gewaehlt: number | null;
  onOpen: (einheitId: number) => void;
  /** Was nach dem Zurücknehmen offenblieb, wo die Akte es nicht zeigt. */
  vorbehalt: (einheitId: number) => Vorbehalt | undefined;
  onVorbehaltZu: (einheitId: number) => void;
  /** Solange jemand wählt, wohin eine Einheit kommt: Ein Druck auf einen Block setzt sie darunter. */
  zielwahl: {
    ziele: VerschiebeZiele;
    angaben: ZielAngaben;
    /** An der Einheit läuft noch ein Schritt: So lange nimmt kein Ziel etwas an. */
    laeuft: boolean;
    onZiel: (schritt: VerschiebeSchritt) => void;
  } | null;
  /** Der Abschnitt jeder Einheit, die sich mit der Maus ziehen lässt. */
  ziehbar: ReadonlyMap<number, number | null>;
}

/** So viele Hinweise stehen am Block, der Rest als Zahl. */
const HINWEISE = 2;

/** Ab der Fälligkeit mit Zeichen und Fläche, davor ruhig. Am Handy steht auf der Tafel nur `kurz`. */
export function Faellig({ text, isFaellig, kurz = text }: FaelligText) {
  const ganz =
    kurz === text ? (
      text
    ) : (
      <span>
        <span className="ll-einheit-weit">{text.slice(0, text.length - kurz.length)}</span>
        {kurz}
      </span>
    );
  return isFaellig ? <Stand art="handeln">{ganz}</Stand> : <>{ganz}</>;
}

/** Der Auftrag; ist er überfällig, steht das mit Zeichen davor. */
export function Auftrag({ zeile, zustand }: { zeile: RasterZeile; zustand: AbrufZustand }) {
  return (
    <>
      {zeile.auftrag?.ueberfaellig && (
        <>
          <Stand art="handeln">überfällig</Stand>{' '}
        </>
      )}
      {auftragText(zeile.auftrag, zustand)}
    </>
  );
}

/** „S4 11-1  S3 83-2“; ohne Freigabe oder Daten der Grund, nie „ohne Fahrzeug“. */
export function Fahrzeuge({
  zeile,
  zustand,
  kurznamen,
}: {
  zeile: RasterZeile;
  zustand: AbrufZustand;
  /** Nur für die Tafel; ohne sie steht jeder Funkrufname ganz. */
  kurznamen?: ReadonlyMap<string, string>;
}) {
  if (zustand !== 'daten') return <>{unbekanntText('Fahrzeuge', zustand)}</>;
  const fahrzeuge = (zeile.children ?? []).filter((z) => z.art === 'fahrzeug');
  if (fahrzeuge.length === 0) return <>ohne Fahrzeug</>;
  return fahrzeuge.map(({ key, bezeichnung, status }) => (
    <span key={key} className="ll-einheit-fahrzeug">
      {(status && 'code' in status && status.code) || status?.wort || 'ohne Status'}{' '}
      <Kennung>{kurznamen?.get(key) ?? bezeichnung}</Kennung>
    </span>
  ));
}

/**
 * Steht unter dieser Einheit, was offen im Seitenplatz ist, wo die Suche gerade steht oder was nach
 * einem Zurücknehmen offenblieb? Eine Frage
 * klappt nichts auf: Auf der Tafel rückte sonst alles darunter.
 */
const hasGesuchtes = (zeile: RasterZeile, lage: BlockLage): boolean =>
  untereinheiten(zeile).some(
    (z) =>
      z.einheitId === lage.gewaehlt ||
      z.key === lage.gefunden?.aktuell ||
      lage.vorbehalt(z.einheitId!) !== undefined ||
      hasGesuchtes(z, lage),
  );

const zaehlePassende = (zeile: RasterZeile, treffer: FrageTreffer): number =>
  untereinheiten(zeile).reduce(
    (n, z) => n + (treffer.einheitIds.has(z.einheitId!) ? 1 : 0) + zaehlePassende(z, treffer),
    0,
  );

/** So viele Namen nennt ein Treffer, der Rest als Zahl. */
const NAMEN = 3;

/** Was die Zeilen eines Blocks tragen, damit Suche und Frage ihn finden, rahmen und dämpfen. */
const blockAngaben = (key: string, lage: BlockLage, isGedaempft: boolean) => ({
  id: blockId(key),
  className: 'll-einheit-zeilen',
  // Den Fokus bekommt der Block nur, um zu zeigen, wo man ist (`useNeueEinheit`).
  'data-fokus-frei': '',
  'data-gedaempft': isGedaempft ? '' : undefined,
  'data-treffer': lage.treffer && !isGedaempft ? '' : undefined,
  'data-gefunden': lage.gefunden?.namen.has(key)
    ? lage.gefunden.aktuell === key
      ? 'aktuell'
      : ''
    : undefined,
});

/** Wer oder was in diesem Block zur Suche passt. */
function Gefunden({ blockKey, lage }: { blockKey: string; lage: BlockLage }) {
  const namen = lage.gefunden?.namen.get(blockKey) ?? [];
  if (namen.length === 0) return null;
  const rest = namen.length - NAMEN;
  return (
    <div className="ll-einheit-gefunden">
      {namen.slice(0, NAMEN).join('; ')}
      {rest > 0 && ` und ${rest} weitere`}
    </div>
  );
}

interface EinheitBlockProps {
  zeile: RasterZeile;
  lage: BlockLage;
  /** Steht in einer Spalte mit vielen Einheiten: kurz, solange hier nichts zu tun ist. */
  isVoll?: boolean;
}

/** Eine Einheit auf der Tafel, darunter eingerückt, was ihr untersteht. */
export function EinheitBlock({ zeile, lage, isVoll = false }: EinheitBlockProps) {
  const einheitId = zeile.einheitId!;
  const isKurz = isVoll && !hasHandlungsbedarf(zeile, lage);
  const unter = untereinheiten(zeile);
  const hinweise = hinweisTexte(zeile, lage.hinweise.get(zeile.key) ?? [], lage.kurznamen);
  const isGedaempft = lage.treffer !== null && !lage.treffer.einheitIds.has(einheitId);
  /** Wie viele darunter zur Frage passen; `null` ohne Frage. */
  const passende = lage.treffer && zaehlePassende(zeile, lage.treffer);
  const rueckmeldung = rueckmeldungText(
    lage.rueckmeldung.get(zeile.key),
    lage.fristen.get(einheitId)?.faellig_at,
    lage.rueckmeldungen,
    lage.zeit,
  );
  const liste = unter.length > 0 && (
    <ul className="ll-einheiten">
      {unter.map((z) => (
        <EinheitBlock key={z.key} zeile={z} lage={lage} isVoll={isVoll} />
      ))}
    </ul>
  );

  const { zielwahl } = lage;
  const ziel = zielwahl?.ziele.einheiten.get(einheitId);
  // Kein Ziel ist nur, was verschoben wird.
  const zielGrund = zielwahl && (ziel ? ziel.grund : 'wird verschoben');
  const isWartend = zielwahl?.laeuft && !zielGrund;
  const grundId = useId();
  const von = lage.ziehbar.get(einheitId);
  const { ref, griff } = useZiehbar(
    von === undefined ? null : { art: 'karte', eid: einheitId, name: zeile.bezeichnung, von },
  );

  return (
    <li className="ll-einheit">
      <div
        {...blockAngaben(zeile.key, lage, isGedaempft)}
        data-ziel={zielwahl && !zielGrund && !isWartend ? '' : undefined}
      >
        <div className="ll-einheit-kopf">
          <button
            ref={ref}
            type="button"
            id={einheitZeileId(einheitId)}
            className="ll-einheit-name"
            data-ziehbar={von === undefined ? undefined : ''}
            aria-current={lage.gewaehlt === einheitId ? 'true' : undefined}
            aria-disabled={zielGrund || isWartend ? true : undefined}
            aria-description={isWartend ? WIRD_GESPEICHERT : undefined}
            aria-describedby={zielGrund ? grundId : undefined}
            onPointerDown={griff.onPointerDown}
            onClick={() => {
              if (!zielwahl) lage.onOpen(einheitId);
              else if (ziel && !ziel.grund && !zielwahl.laeuft) zielwahl.onZiel(ziel.schritt);
            }}
          >
            <EinheitZeichen tz={zeile.tz} ohneRahmen />
            <span>{zeile.bezeichnung}</span>
          </button>
          <span className="ll-einheit-staerke">
            <span className="ll-nur-vorlesen">Stärke </span>
            {lage.isStaerkeBekannt ? (zeile.staerke?.gesamt ?? 0) : '—'}
          </span>
        </div>
        {zielGrund && (
          <div id={grundId} className="ll-einheit-rueckmeldung">
            {zielGrund}
          </div>
        )}
        <Gefunden blockKey={zeile.key} lage={lage} />
        <VorbehaltZeile
          vorbehalt={lage.vorbehalt(einheitId)}
          // Der ganze Block ist dann das Ziel und liegt über ihnen.
          isNurText={zielwahl != null}
          onZu={() => lage.onVorbehaltZu(einheitId)}
          onVerlust={() =>
            document.getElementById(einheitZeileId(einheitId))?.focus({ preventScroll: true })
          }
        />
        <div className="ll-einheit-stand">
          <span data-abweichend={lagewort(zeile.einheitStatus).zusatz ? '' : undefined}>
            {standText(zeile.einheitStatus)}
            {zeile.abgestelltAus && `, abgestellt aus ${zeile.abgestelltAus}`}
          </span>
          <span
            className="ll-einheit-auftrag"
            data-faellig={zeile.auftrag?.ueberfaellig ? '' : undefined}
          >
            <Auftrag zeile={zeile} zustand={lage.auftraege} />
          </span>
        </div>
        {!isKurz && (
          <>
            <div className="ll-einheit-fahrzeuge">
              <Fahrzeuge zeile={zeile} zustand={lage.fahrzeuge} kurznamen={lage.kurznamen} />
            </div>
            <div
              className="ll-einheit-rueckmeldung"
              data-weit={rueckmeldung.kurz === '' ? '' : undefined}
            >
              <Faellig {...rueckmeldung} />
            </div>
          </>
        )}
        {zeile.isNichtUebernommen && (
          <div>
            <Stand art="beachten">noch nicht übernommen</Stand>
          </div>
        )}
        {!isKurz &&
          hinweise.slice(0, HINWEISE).map((text) => (
            <div key={text}>
              <Stand art="beachten">{text}</Stand>
            </div>
          ))}
        {!isKurz && hinweise.length > HINWEISE && (
          <div className="ll-einheit-rueckmeldung">
            {hinweise.length - HINWEISE === 1
              ? '1 weiterer Hinweis'
              : `${hinweise.length - HINWEISE} weitere Hinweise`}
          </div>
        )}
      </div>
      {isKurz && liste ? (
        <div
          className="ll-einheit-unter"
          data-gedaempft={passende === 0 ? '' : undefined}
          data-treffer={passende ? '' : undefined}
        >
          <Klappe
            titel="Untereinheiten"
            zahl={unter.length}
            zusatz={passende === null ? undefined : passenText(passende)}
            offen={hasGesuchtes(zeile, lage)}
          >
            {liste}
          </Klappe>
        </div>
      ) : (
        liste
      )}
    </li>
  );
}

interface ErwartetBlockProps {
  zeile: ErwarteteZeile<Nachforderung>;
  lage: BlockLage;
  onEintreffen: (nachforderungId: number) => void;
  /** Warum das Eintreffen hier niemand eintragen kann. */
  gesperrt?: string;
}

/** Was noch kommt: gestrichelt, denn es ist noch nicht da. */
export function ErwartetBlock({ zeile, lage, onEintreffen, gesperrt }: ErwartetBlockProps) {
  const { id } = zeile.nachforderung;
  const isGedaempft = lage.treffer !== null && !lage.treffer.nachforderungIds.has(id);
  return (
    <li className="ll-erwartet">
      <div {...blockAngaben(zeile.schluessel, lage, isGedaempft)}>
        <div>
          <Faellig {...erwartetText(zeile, lage.zeit)} />
        </div>
        <strong className="ll-erwartet-titel">{zeile.titel}</strong>
        <div className="ll-einheit-rueckmeldung">{[...zeile.wer, zeile.stufe].join(', ')}</div>
      </div>
      <Taste gesperrt={gesperrt} onClick={() => onEintreffen(id)}>
        Eintreffen eintragen
      </Taste>
    </li>
  );
}

/** Trifft die Frage jemanden oder etwas ohne Einheit? */
export const passtNichtEingeteilt = (zeile: RasterZeile, treffer: FrageTreffer): boolean =>
  nachfahren(zeile).some(
    (z) =>
      treffer.mittelKeys.has(z.key) ||
      (z.art === 'person' && z.mittelId !== null && treffer.personalIds.has(z.mittelId)),
  );

/** Personen, Fahrzeuge und Material ohne Einheit; `ziel` führt dorthin, wo sie eingeteilt werden. */
export function NichtEingeteiltBlock({
  zeile,
  lage,
  ziel,
}: {
  zeile: RasterZeile;
  lage: BlockLage;
  ziel: string | null;
}): ReactNode {
  const { treffer } = lage;
  return (
    <li className="ll-einheit">
      <div
        {...blockAngaben(
          zeile.key,
          lage,
          treffer !== null && !passtNichtEingeteilt(zeile, treffer),
        )}
      >
        <strong className="ll-erwartet-titel">Nicht eingeteilt</strong>
        <Gefunden blockKey={zeile.key} lage={lage} />
        <div>{mittelText(zeile)}</div>
        {hinweisTexte(zeile, lage.hinweise.get(zeile.key) ?? [], lage.kurznamen).map((text) => (
          <div key={text}>
            <Stand art="beachten">{text}</Stand>
          </div>
        ))}
      </div>
      {ziel && <Verweis ziel={ziel}>Einteilen</Verweis>}
    </li>
  );
}
