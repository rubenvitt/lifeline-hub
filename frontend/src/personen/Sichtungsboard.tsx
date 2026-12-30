import { Typography } from 'antd';
import { useMemo, useRef, type CSSProperties } from 'react';
import { Link } from 'react-router';
import { registrierAnzeige } from '../api/einsatzPerson';
import type { Person } from '../api/types';
import { vorText } from '../anzeige/dauer';
import { MetaZeile, Stapel, monoStil, useRollen } from '../components/instrument';
import { useMinutenTakt } from '../components/useMinutenTakt';
import {
  useZuflussSchleuse,
  useZuflussSteuerung,
  type ZuflussSteuerung,
} from '../components/useZuflussSchleuse';
import { useViewport } from '../components/useViewport';
import { gehalteneFolge } from '../pages/uhs/dringlichkeit';
import { personDetailPfad } from '../routing/deeplinks';
import { kontamination as KONTAMINATION, sichtung } from '../theme/statusFarben';
import { sichtungsflaechen } from '../theme/tokens';
import { SICHTUNGSBILD_REIHE, type SichtungsbildSchluessel } from './personenBilanz';
import { rasterSchluessel } from './personenFilter';
import {
  geschlechtAlter,
  nameText,
  seitWert,
  SkTag,
  verbleibText,
  type PersonenBedienung,
} from './personenSpalten';
import PrioritaetMarke from './PrioritaetMarke';
import ZeilenSichtung from './ZeilenSichtung';
import { Status } from '../components/instrument/Status';
import { innenkante } from '../theme/randkante';

/**
 * Sichtungsboard (LLH-1332, Change `y4l621ih-patientenverbleib-uebergabe`, design.md D9, Spec
 * `sichtungsboard`): die Ansicht „Sichtungsraster“ der Betroffenenseite als Überblick nach EINER
 * Achse, kein Umschalten derselben Liste zwischen Tabelle und Karten (`frontend/AGENTS.md`, „Kein
 * Nutzerschalter Tabelle ↔ Karte“).
 *
 * - Eine Bahn je Kategorie in der festen Folge des Sichtungsbilds, ALLE immer: eine stehende Folge
 *   springt bei Live-Updates nicht. Der Kopf zeigt die BBK-Fläche (`sichtungsflaechen`, Kontrast
 *   gerechnet) mit Wort und Zahl; „unverletzt“ und „ohne Sichtung“ ohne Farbe.
 * - Innerhalb der Spalte die am längsten zurückliegende Sichtung oben (`seitWert`, wie das alte
 *   Raster).
 * - Die Karte führt zur Detailseite (Link über Kennung und Name); die Sichtungsmarke daneben ist
 *   der Auslöser der Nachsichtung (`ZeilenSichtung`, derselbe Schreibweg wie die Zeile), ohne
 *   Schreibrecht nur Anzeige. Kein Klickziel im Klickziel.
 * - Die Zuflussschleuse hält Menge, Spalte (`gruppeVon`) und Folge, solange Zeiger oder Fokus im
 *   Board sind oder eine Nachsichtung offen ist (`halten`); Neue warten hinten in ihrer Spalte.
 * - Eine waagrechte Bahn je Kategorie (LLH-2420, B2, Variante A „Bahnen“, freigegeben 03.12.2026):
 *   ab `md` der Kopf links, die Karten rechts mit fester Mindestbreite, die in der Bahn umbrechen;
 *   unter `md` steht der Kopf über den Karten. Eine leere Bahn ist eine schmale Zeile. Dieselbe
 *   Form an jeder Breite, kein Einklappen; die Seite rollt nie seitlich.
 */

const personSchluessel = (p: Person) => p.id;

function wort(k: SichtungsbildSchluessel): string {
  return k === 'ohne' ? 'ohne Sichtung' : sichtung[k].label;
}

interface SichtungsboardProps {
  einsatzId: number;
  /** Die Menge der Zeilen-Ansicht (Statusfilter, Lücken, Abgeschlossene). */
  personen: readonly Person[];
  uhsName: (id: number) => string | undefined;
  /** Bedienung wie in der Liste; ohne sie ist die Sichtung reine Anzeige. */
  bedienung?: PersonenBedienung;
  /** Ein Popover, Menü oder Dialog der Seite ist offen: das Board hält still. */
  halten?: boolean;
  /** Steht über den Spalten, wenn die Menge leer ist (derselbe Satz wie in den Zeilen). */
  leerText?: string;
}

export default function Sichtungsboard({
  einsatzId,
  personen,
  uhsName,
  bedienung,
  halten = false,
  leerText,
}: SichtungsboardProps) {
  const { token, rollen } = useRollen();
  // Kopf links neben den Karten ab `md`, darunter über ihnen (LLH-2420).
  const nebeneinander = useViewport().abBreite('md');
  const wurzel = useRef<HTMLDivElement | null>(null);
  const sortiert = useMemo(
    () =>
      [...personen].sort(
        (a, b) => seitWert(a).localeCompare(seitWert(b)) || a.registrier_nr - b.registrier_nr,
      ),
    [personen],
  );
  const zufluss: ZuflussSteuerung<Person> = useZuflussSteuerung<Person>();
  const bereich = useZuflussSchleuse(zufluss, {
    zeilen: sortiert,
    schluessel: personSchluessel,
    aktiv: true,
    gruppeVon: rasterSchluessel,
    mitGerippe: false,
    wurzel,
    halten,
  });
  const stand = zufluss.stand;
  const gezeigt =
    stand.art === 'gefroren' ? gehalteneFolge(stand.folge, sortiert, personSchluessel) : sortiert;
  const spalteVon = (p: Person): string =>
    (stand.art === 'gefroren' ? stand.gruppeVon.get(p.id) : undefined) ?? rasterSchluessel(p);
  const je = new Map<string, Person[]>(SICHTUNGSBILD_REIHE.map((k) => [k, []]));
  for (const p of gezeigt) je.get(spalteVon(p))?.push(p);

  const karten = (k: SichtungsbildSchluessel) => (
    <div
      style={{
        display: 'grid',
        // Feste Mindestbreite statt Spaltenanteil (LLH-2420, B2): Kennung und Name stehen ganz,
        // die Karten brechen in der Bahn um — am Fükw vier, am Tablet drei, am Handy eine.
        gridTemplateColumns: `repeat(auto-fill, minmax(min(${KARTE_MINDESTBREITE}px, 100%), 1fr))`,
        gap: token.marginXS,
        padding: token.paddingXS,
        minWidth: 0,
      }}
    >
      {je.get(k)!.map((p) => (
        <BoardKarte
          key={p.id}
          p={p}
          einsatzId={einsatzId}
          uhsName={uhsName}
          bedienung={bedienung}
        />
      ))}
    </div>
  );

  return (
    <>
      {personen.length === 0 && leerText && (
        <Typography.Paragraph type="secondary">{leerText}</Typography.Paragraph>
      )}
      <div
        ref={wurzel}
        {...bereich}
        data-testid="sichtungsboard"
        aria-label="Betroffene nach Sichtungskategorie"
        role="region"
        style={{ display: 'flex', flexDirection: 'column', gap: token.marginXS }}
      >
        {SICHTUNGSBILD_REIHE.map((k) => {
          const zahl = je.get(k)!.length;
          const nebenKopf = nebeneinander && zahl > 0;
          return (
            <section
              key={k}
              data-testid="board-spalte"
              data-sichtung={k}
              aria-label={`${wort(k)}, ${zahl}`}
              style={{
                display: 'grid',
                // Die Bahn: Kopf links, Karten rechts; unter `md` und leer steht der Kopf allein
                // über der ganzen Breite (eine schmale Zeile).
                gridTemplateColumns: nebenKopf
                  ? `${BAHNKOPF_BREITE}px minmax(0, 1fr)`
                  : 'minmax(0, 1fr)',
                background: rollen.flaeche,
                border: `1px solid ${rollen.linie}`,
                minWidth: 0,
              }}
            >
              <BahnKopf k={k} zahl={zahl} hoch={nebenKopf} />
              {zahl > 0 && karten(k)}
            </section>
          );
        })}
      </div>
    </>
  );
}

/** Mindestbreite einer Karte: Kennung, Sichtungsmarke und Name stehen ungekürzt (LLH-2420). */
const KARTE_MINDESTBREITE = 232;
/** Breite des Bahnkopfs links neben den Karten. */
const BAHNKOPF_BREITE = 140;

/**
 * Kopf einer Bahn: BBK-Fläche mit Wort und Zahl (zweiter Kanal). `hoch` steht er links neben den
 * Karten (Kürzel, Wort, große Zahl), sonst als eine Zeile über der Breite (leer, unter `md`).
 */
function BahnKopf({ k, zahl, hoch }: { k: SichtungsbildSchluessel; zahl: number; hoch: boolean }) {
  const { token, rollen } = useRollen();
  const farbe = k === 'ohne' ? null : sichtung[k].farbe;
  const flaeche = farbe ? sichtungsflaechen[farbe] : null;
  // Leere Bahnen tragen die Farbe nur als Kante: eine volle Fläche für „0“ zöge den Blick dorthin,
  // wo nichts ist.
  const leer = zahl === 0;
  const stil: CSSProperties = {
    margin: 0,
    display: 'flex',
    flexDirection: hoch ? 'column' : 'row',
    alignItems: hoch ? 'flex-start' : 'center',
    justifyContent: hoch ? 'flex-start' : 'space-between',
    gap: hoch ? token.marginXXS : token.marginXS,
    padding: `${token.paddingXS}px ${token.paddingSM}px`,
    background: leer ? rollen.flaeche : (flaeche?.flaeche ?? rollen.flaeche3),
    color: leer ? rollen.gedaempft : (flaeche?.schrift ?? rollen.text),
    boxShadow: leer && flaeche ? innenkante(flaeche.flaeche, 4) : undefined,
    fontSize: token.fontSize,
    fontWeight: 600,
    minWidth: 0,
  };
  return (
    <h2 style={stil}>
      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{wort(k)}</span>
      <span data-testid="board-zahl" style={monoStil(hoch ? 'datenwertKlein' : 'mono', 500)}>
        {zahl}
      </span>
    </h2>
  );
}

/** Eine Person als Karte. */
function BoardKarte({
  p,
  einsatzId,
  uhsName,
  bedienung,
}: {
  p: Person;
  einsatzId: number;
  uhsName: (id: number) => string | undefined;
  bedienung?: PersonenBedienung;
}) {
  const { token, rollen } = useRollen();
  const jetzt = useMinutenTakt();
  const kennung = registrierAnzeige(p.registrier_nr);
  const name = nameText(p);
  const aufenthalt =
    verbleibText(p, uhsName) ?? (p.antreff_ort ? `Fundort ${p.antreff_ort}` : null);
  const sichtungBedienbar =
    bedienung?.rueckmeldung != null &&
    (bedienung.darfSichten ?? bedienung.darfSchreiben) &&
    !p.storniert_at &&
    p.status !== 'vermisst';
  const zeit = p.aktuelle_sichtung_at
    ? `gesichtet ${vorText(p.aktuelle_sichtung_at, jetzt)}`
    : `erfasst ${vorText(p.erfasst_at, jetzt)}`;
  const ga = geschlechtAlter(p);
  return (
    <article
      data-testid="board-karte"
      style={{
        // Die Sichtungsmarke schwebt oben rechts, die Zeile der Kennung hält ihre Höhe: der Name
        // darunter hat die ganze Breite der Karte (LLH-2420, B2; vorher „Mu…“ neben der Marke).
        display: 'flow-root',
        padding: `${token.paddingXS}px ${token.paddingSM}px`,
        background: rollen.flaeche2,
        border: `1px solid ${rollen.linie}`,
        minWidth: 0,
      }}
    >
      <span style={{ float: 'right', marginInlineStart: token.marginXS }}>
        {sichtungBedienbar ? (
          <ZeilenSichtung
            p={p}
            einsatzId={einsatzId}
            rueckmeldung={bedienung!.rueckmeldung!}
            vorgemerkt={bedienung?.vorgemerkt?.get(p.id)?.has('sichtung') ?? false}
          />
        ) : (
          <SkTag p={p} />
        )}
      </span>
      {/* Das Bedienziel der Karte: Kennung und Name führen zur Detailseite. */}
      <Link to={personDetailPfad(einsatzId, p.id)} style={{ display: 'block', color: rollen.text }}>
        <span
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            columnGap: token.marginXS,
            minHeight: token.controlHeight,
          }}
        >
          <span style={{ ...monoStil(token.fontSize, 500), color: rollen.bedienText }}>
            {kennung}
          </span>
          {p.pat_nummer && (
            <span style={{ ...monoStil(token.fontSizeSM), color: rollen.text2 }}>
              PAT {p.pat_nummer}
            </span>
          )}
        </span>
        <span style={{ display: 'block', clear: 'right', fontWeight: 600 }}>
          {name ?? 'unbekannt'}
          {ga && (
            <span style={{ fontWeight: 400, fontSize: token.fontSizeSM, color: rollen.gedaempft }}>
              {' '}
              {ga}
            </span>
          )}
        </span>
      </Link>
      {p.zustand && (
        <Typography.Text
          ellipsis={{ tooltip: p.zustand }}
          style={{ display: 'block', color: rollen.text2 }}
        >
          {p.zustand}
        </Typography.Text>
      )}
      <MetaZeile>
        <MetaZeile.Teil>{zeit}</MetaZeile.Teil>
        {aufenthalt && <MetaZeile.Teil>{aufenthalt}</MetaZeile.Teil>}
      </MetaZeile>
      {(p.transport_prioritaet || p.kontamination) && (
        <Stapel als="span" richtung="zeile" umbruch abstand="xxs">
          <PrioritaetMarke prioritaet={p.transport_prioritaet} />
          {p.kontamination && <Status darstellung={KONTAMINATION} />}
        </Stapel>
      )}
    </article>
  );
}
