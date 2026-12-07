import { dauer } from '../../anzeige/dauer';
import type { ReactNode } from 'react';
import type { EinsatzAnzeige } from '../../api/types';
import {
  GROSS_BEZUG,
  GROSS_FEHLER,
  GROSS_LADEN,
  GrossKennzahl,
  GrossZeile,
  GrossZeilen,
  GrossbildFlaeche,
  grossMass,
} from '../../components/grossbild';
import { AlarmZeile, useRollen } from '../../components/instrument';
import { modulName } from '../../einsatz/modulRegistry';
import type { AlarmZeilenDaten } from '../../lage/useAlarmZeile';
import { sichtung, warnstufeBalkenFarbe } from '../../theme/statusFarben';
import { sichtungsfarben } from '../../theme/tokens';
import { NICHT_FREIGEGEBEN } from './fuehrungsZahlen';
import type { KennzahlAnzeige } from './kennzahlAnzeige';
import { KENNZAHL_PLAETZE, warnstufeTon, type Quellzustand } from './lagebild';
import KachelGrenze from '../../components/KachelGrenze';
import { WARNSTUFE_RANG, type GefahrenZeile, type SichtungsZeile } from './lageVerdichtung';
import { VERLAUF_STUNDEN, type Verlauf } from './verlauf';

/**
 * So viele Gefahrentypen passen bei 1920 × 1080 unter Alarmzeile und Band, samt „+ n weitere“ und
 * zwei Zeilen Hinweis; der Rest steht als „+ n weitere“. Fünf schnitten seit der Alarmzeile den
 * Hinweis unten ab (LLH-1931, design.md D3 der Change `t14j0wpt-alarmzeile-grossbild`).
 */
export const GEFAHREN_HOECHSTENS = 4;
/**
 * So viele Stunden des Verlaufs, jüngste zuerst. Vier Zeilen samt „Spitze …“ ragen seit der
 * Alarmzeile bei 16:9 um rund 30 px über die untere Reihe (LLH-1931, D3).
 */
export const VERLAUF_ZEILEN = 3;
/** Zeilen eines Hinweissatzes; Gebietsnamen dürfen 200 Zeichen lang sein. */
const SATZ_HOECHSTENS_ZEILEN = 2;
/**
 * Ab mehr Sichtungszeilen zwei Spaltenpaare, damit nichts unten abreißt. Seit der Alarmzeile
 * passen fünf (SK I–IV und „ohne Sichtung“) nicht mehr untereinander (LLH-1931, D3, mit Ruben am
 * 17.11.2026).
 */
const SICHTUNG_EINSPALTIG_HOECHSTENS = 4;
/** Längere Werte (Stärke „0/12/58//70“) stehen in der kleinen Zahl, sonst sprengen sie die Spalte. */
const LANG_AB_ZEICHEN = 7;

interface LagebildGrossbildProps {
  einsatz: EinsatzAnzeige | undefined;
  /** Uhrzeit des Lagebilds und Datenstand, wie im Seitenkopf. */
  meta: string;
  /** `null`, solange das Lagebild noch nicht steht. */
  kennzahlen: KennzahlAnzeige[] | null;
  sanitaetsdienst: boolean;
  gefahren: {
    zustand: Quellzustand;
    zeilen: readonly GefahrenZeile[];
    gebiete: number;
    beurteilung: string | null;
  };
  verlauf: { zustand: Quellzustand; verlauf: Verlauf };
  sichtung: {
    zustand: Quellzustand;
    zeilen: readonly SichtungsZeile[];
    erfasst: number;
    ohneSichtung: number;
  };
  fuehrung: readonly KennzahlAnzeige[];
  /**
   * Die Alarmzeile der Seite, wie `useAlarmZeile` sie dort liefert (LLH-1931, ADR-0057, design.md D1
   * der Change `t14j0wpt-alarmzeile-grossbild`): kein zweiter Abruf, keine zweite Uhr.
   */
  alarm: Pick<AlarmZeilenDaten, 'eintraege' | 'stand' | 'fehlend'>;
  onVerlassen: () => void;
}

/**
 * Lagebild im Großbild (LLH-1747, Spec `grossbild-ansicht`, „Inhalt des Großbilds im Lagebild“;
 * design.md D5 in `openspec/changes/archive/2026-11-16-ckl1wbvz-grossbild-lage/`).
 *
 * Die Seite reicht ihre schon berechneten Werte herein, das Großbild rechnet nichts selbst: das Band
 * und der Stand (Lagebericht, UHS) kommen als {@link KennzahlAnzeige} aus `kennzahlAnzeige.ts`, Gefahren,
 * Sichtung und Verlauf aus denselben Verdichtungen wie die Paneele. Aufteilung bei 16:9: ganz oben die
 * Alarmzeile „Handlungsbedarf“ der Seite in der Größe `grossbild`, ohne Sprünge (LLH-1931), das Band in
 * drei Spalten und zwei Reihen, darunter Gefahren (oder der Verlauf in der Reihe
 * „Sanitätsdienst“), Sichtung und Stand. Der Meldungsstrom fehlt: ETB-Text ist aus 3 m
 * kein Lagewert.
 */
export default function LagebildGrossbild({
  einsatz,
  meta,
  kennzahlen,
  sanitaetsdienst,
  gefahren,
  verlauf,
  sichtung: sichtungsDaten,
  fuehrung,
  alarm,
  onVerlassen,
}: LagebildGrossbildProps) {
  return (
    <GrossbildFlaeche
      titel={modulName('lage-dashboard')}
      meta={meta}
      einsatz={einsatz}
      onVerlassen={onVerlassen}
    >
      <KachelGrenze titel="Handlungsbedarf" form="gross" neuversuch={meta}>
        <div style={{ flexShrink: 0 }}>
          <AlarmZeile daten={alarm} groesse="grossbild" />
        </div>
      </KachelGrenze>
      <KachelGrenze
        titel="Lage in Zahlen"
        form="gross"
        neuversuch={meta}
        ersatzStil={{ flexShrink: 0 }}
      >
        <div
          role="group"
          aria-label="Lage in Zahlen"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            columnGap: grossMass(GROSS_BEZUG.luft),
            rowGap: grossMass(GROSS_BEZUG.fuge),
            flexShrink: 0,
          }}
        >
          {kennzahlen == null
            ? Array.from({ length: KENNZAHL_PLAETZE }, (_, i) => (
                <GrossKennzahl key={i} titel={' '} wert="" zustand="laden" />
              ))
            : kennzahlen.map((k) => (
                <GrossKennzahl
                  key={k.titel}
                  titel={k.titel}
                  wert={k.wert}
                  einheit={k.einheit}
                  notiz={k.notiz}
                  notizBeschreibung={k.notizBeschreibung}
                  ton={k.ton}
                  zustand={k.zustand}
                  groesse={String(k.wert).length >= LANG_AB_ZEICHEN ? 'zahlKlein' : 'zahl'}
                />
              ))}
        </div>
      </KachelGrenze>
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.15fr)',
          columnGap: grossMass(48),
        }}
      >
        <KachelGrenze
          titel={sanitaetsdienst ? 'Verlauf' : 'Gefahrenmatrix'}
          form="gross"
          neuversuch={meta}
        >
          {sanitaetsdienst ? <VerlaufBlock {...verlauf} /> : <GefahrenBlock {...gefahren} />}
        </KachelGrenze>
        <KachelGrenze titel="Sichtung" form="gross" neuversuch={meta}>
          <SichtungsBlock {...sichtungsDaten} />
        </KachelGrenze>
        {/* Stand: Lagebericht und UHS; Aufträge und Meldungen zeigt nur der Überblick (LLH-1743),
            ihr Überfällig-Signal trägt die Alarmzeile oben (LLH-1931). */}
        <KachelGrenze titel="Stand" form="gross" neuversuch={meta}>
          <Block titel="Stand">
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                columnGap: grossMass(GROSS_BEZUG.luft),
                rowGap: grossMass(GROSS_BEZUG.fuge),
              }}
            >
              {fuehrung.map((k) => (
                <GrossKennzahl
                  key={k.titel}
                  titel={k.titel}
                  wert={k.wert}
                  notiz={k.notiz}
                  notizBeschreibung={k.notizBeschreibung}
                  ton={k.ton}
                  zustand={k.zustand}
                  groesse="zahlKlein"
                />
              ))}
            </div>
          </Block>
        </KachelGrenze>
      </div>
    </GrossbildFlaeche>
  );
}

/** Ein Block der unteren Reihe: Überschrift (Augenbraue im Großbild) und Inhalt. */
function Block({
  titel,
  zusatz,
  children,
}: {
  titel: string;
  zusatz?: string;
  children: ReactNode;
}) {
  const { rollen } = useRollen();
  return (
    <section
      aria-label={titel}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: grossMass(14),
        minWidth: 0,
        minHeight: 0,
        overflow: 'hidden',
      }}
    >
      <h2
        style={{
          margin: 0,
          paddingBottom: grossMass(10),
          borderBottom: `1px solid ${rollen.linie}`,
          fontSize: grossMass(GROSS_BEZUG.text),
          lineHeight: 1.2,
          fontWeight: 700,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
          color: rollen.gedaempft,
        }}
      >
        {zusatz ? `${titel} · ${zusatz}` : titel}
      </h2>
      {children}
    </section>
  );
}

/**
 * Satz statt Inhalt, wenn ein Block nichts zeigen kann (nie eine 0), oder ein Hinweis darunter. Mit
 * `zeilen` endet ein langer Satz mit „…“, der ganze Text steht im `title` und im DOM: sonst schnitte
 * der Block ihn unten still ab.
 */
function Satz({ children, ton, zeilen }: { children: string; ton?: 'achtung'; zeilen?: number }) {
  const { rollen } = useRollen();
  return (
    <span
      title={zeilen != null ? children : undefined}
      style={{
        fontSize: grossMass(GROSS_BEZUG.text),
        lineHeight: 1.2,
        color: ton === 'achtung' ? rollen.achtungText : rollen.gedaempft,
        ...(zeilen != null && {
          display: '-webkit-box',
          WebkitLineClamp: zeilen,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
          overflowWrap: 'anywhere',
        }),
      }}
    >
      {children}
    </span>
  );
}

function zustandsSatz(z: Quellzustand, leer: string): string | null {
  switch (z) {
    case 'laden':
      return GROSS_LADEN;
    case 'fehler':
      return GROSS_FEHLER;
    case 'gesperrt':
      return NICHT_FREIGEGEBEN;
    case 'leer':
      return leer;
    case 'daten':
      return null;
  }
}

function GefahrenBlock({
  zustand,
  zeilen,
  gebiete,
  beurteilung,
}: LagebildGrossbildProps['gefahren']) {
  const { token } = useRollen();
  const satz = zustandsSatz(zustand, 'Keine Gefahren bewertet.');
  // Absteigend nach Warnstufe; bei Gleichstand bleibt die Folge der Matrix.
  const geordnet = [...zeilen].sort((a, b) => WARNSTUFE_RANG[b.stufe] - WARNSTUFE_RANG[a.stufe]);
  const gezeigt = geordnet.slice(0, GEFAHREN_HOECHSTENS);
  const weitere = geordnet.length - gezeigt.length;
  return (
    <Block
      titel="Gefahren"
      zusatz={
        zustand === 'daten' ? `${gebiete} ${gebiete === 1 ? 'Gebiet' : 'Gebiete'}` : undefined
      }
    >
      {satz != null ? (
        <Satz>{satz}</Satz>
      ) : (
        <>
          <GrossZeilen beschriftung="Gefahren je Typ">
            {gezeigt.map((z) => {
              const ton = warnstufeTon(z.stufe);
              return (
                <GrossZeile
                  key={z.typ}
                  bezeichnung={z.label}
                  marke={warnstufeBalkenFarbe(z.stufe, token) ?? undefined}
                  wert={z.stufe}
                  art="wort"
                  ton={ton === 'alarm' || ton === 'achtung' ? ton : 'neutral'}
                />
              );
            })}
          </GrossZeilen>
          {weitere > 0 && <Satz>{`+ ${weitere} weitere`}</Satz>}
        </>
      )}
      {zustand === 'daten' && beurteilung && (
        <Satz ton="achtung" zeilen={SATZ_HOECHSTENS_ZEILEN}>
          {beurteilung}
        </Satz>
      )}
    </Block>
  );
}

function SichtungsBlock({
  zustand,
  zeilen,
  erfasst,
  ohneSichtung,
}: LagebildGrossbildProps['sichtung']) {
  const satz = zustandsSatz(zustand, 'Noch keine Personen erfasst.');
  const anzahl = zeilen.length + (ohneSichtung > 0 ? 1 : 0);
  return (
    <Block titel="Sichtung" zusatz={zustand === 'daten' ? `${erfasst} erfasst` : undefined}>
      {satz != null ? (
        <Satz>{satz}</Satz>
      ) : (
        <GrossZeilen
          beschriftung="Sichtung je Kategorie"
          spalten={anzahl > SICHTUNG_EINSPALTIG_HOECHSTENS ? 2 : 1}
        >
          {zeilen.map((z) => {
            const darstellung = sichtung[z.kategorie];
            return (
              <GrossZeile
                key={z.kategorie}
                bezeichnung={darstellung.label}
                marke={darstellung.farbe ? sichtungsfarben[darstellung.farbe] : undefined}
                wert={z.wert}
              />
            );
          })}
          {ohneSichtung > 0 && <GrossZeile bezeichnung="ohne Sichtung" wert={ohneSichtung} />}
        </GrossZeilen>
      )}
    </Block>
  );
}

function VerlaufBlock({ zustand, verlauf }: LagebildGrossbildProps['verlauf']) {
  const leer = zustand === 'daten' && verlauf.imFenster === 0 ? 'leer' : zustand;
  const satz = zustandsSatz(leer, `Keine Kontakte in den letzten ${VERLAUF_STUNDEN} Stunden.`);
  const juengste = [...verlauf.stunden].reverse().slice(0, VERLAUF_ZEILEN);
  return (
    <Block titel="Verlauf" zusatz={zustand === 'daten' ? dauer(VERLAUF_STUNDEN * 60) : undefined}>
      {satz != null ? (
        <Satz>{satz}</Satz>
      ) : (
        <>
          <GrossZeilen beschriftung="Kontakte je Stunde">
            {juengste.map((s) => (
              <GrossZeile
                key={s.stunde}
                bezeichnung={s.laufend ? `${s.stunde} Uhr · laufend` : `${s.stunde} Uhr`}
                wert={s.gesamt}
              />
            ))}
          </GrossZeilen>
          {verlauf.spitze && (
            <Satz>{`Spitze ${verlauf.spitze.stunde} Uhr · ${verlauf.spitze.gesamt}`}</Satz>
          )}
        </>
      )}
    </Block>
  );
}
