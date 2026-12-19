/**
 * Kräfteverlauf eines Einsatzes (LLH-2297, Entwurf `/mnt/project-files/LLH-2297/entwurf.md`,
 * freigegeben 08.12.2026): oben die Stärke als Stufenlinie mit „vor Ort“ hell darunter, je Einheit
 * eine Zeile mit ihren Perioden, darunter die Ereignisse der Einheiten, neueste oben.
 *
 * Ein eigenständiger Baustein: er holt seine Listen selbst (derselbe Cache wie Kräfteübersicht,
 * Personal und Einsatzbericht) und hängt an keiner Seite. Heute zeigt ihn die Kräfteübersicht als
 * Darstellung „Verlauf“ (`?ansicht=verlauf`); beim Neuentwurf (LLH-2294) zieht er mit um.
 *
 * Gerechnet wird nur im Kern (`verlaufKern.ts`). Gezeichnet mit dem Diagramm-Baukasten
 * (ADR-0139): ein Bild mit Aussage, Ablesung je voller Stunde, am Beginn und jetzt. Die Namen im
 * Bild sind `aria-hidden`; wer eine Einheit sucht, findet sie in der Liste darunter, dort öffnet
 * ihr Name den Arbeitsplatz der Einheit.
 */
import { Button } from 'antd';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useUhr } from '../../abloesung/useUhr';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import {
  schlechtesterZustand,
  zustandNachFreigabe,
  ZUSTAND_GRUND,
  type AbrufZustand,
} from '../../api/abrufZustand';
import { listeEinheiten } from '../../api/einheiten';
import { listeEinheitenPerioden, listePersonalPerioden } from '../../api/kraefteZeitachse';
import { einsatzKeys } from '../../api/queryKeys';
import {
  Kennzahl,
  Kennzahlenband,
  Paneel,
  PaneelZustand,
  Zeitachseneintrag,
  monoStil,
  schriftStil,
  useRollen,
  type PaneelDatenzustand,
} from '../../components/instrument';
import {
  Ablesungslinie,
  Diagramm,
  Grundlinie,
  Legende,
  Spannenbalken,
  Verlaufspfad,
  naechsterPunkt,
  spannenGeometrie,
  stufenPfad,
  stundenTicks,
  wertskala,
  zeitX,
  type LegendenFarbe,
  type Zeitfenster,
} from '../../components/instrument/diagramm';
import { freigabeVon } from '../../einsatz/modulRegistry';
import { useModulFreigabenStand } from '../../einsatz/useSprungSperre';
import { ART_WORT } from '../zeitachse';
import {
  ART_PARTIZIP,
  PHASE_WORT,
  ablesestellen,
  bildeVerlauf,
  einheitenAn,
  hoechststand,
  msWire,
  staerkeAn,
  stundenSchritt,
  verlaufFenster,
  wireMs,
  type Kraefteverlauf as Verlauf,
  type Staerkestufe,
  type VerlaufPhase,
} from './verlaufKern';

/** Breite vor der ersten Messung (und in jsdom). */
const ERSATZ_BREITE = 900;
/** Höhe der Stärke-Fläche, Zeilenhöhe und Balkenhöhe in px. */
const STAERKE_HOEHE = 110;
const OBEN = 8;
const ABSTAND = 20;
const ZEILE = 28;
const BALKEN = 14;
/** Raum unter den Zeilen für die Stundenmarken. */
const ACHSE = 22;

/** Spalten links (Namen) und rechts (Ende), aus der gemessenen Breite. Rein. */
export function spalten(breite: number): { namen: number; ende: number; feld: number } {
  const namen = Math.round(Math.min(180, Math.max(96, breite * 0.22)));
  const ende = Math.round(Math.min(132, Math.max(84, breite * 0.16)));
  return { namen, ende, feld: Math.max(40, breite - namen - ende) };
}

/** Oberkante der ersten Einheitenzeile. */
const ZEILEN_OBEN = OBEN + STAERKE_HOEHE + ABSTAND;

function hoeheFuer(zeilen: number): number {
  return ZEILEN_OBEN + Math.max(1, zeilen) * ZEILE + ACHSE;
}

/** Punkte einer Reihe im Fenster: Stand am Beginn, jede Stufe darin, Stand am Ende. Rein. */
export function reihenPunkte(
  stufen: readonly Staerkestufe[],
  fenster: Zeitfenster,
  wert: (s: { imEinsatz: number; vorOrt: number }) => number,
  x: (t: number) => number,
  y: (w: number) => number,
): { x: number; y: number }[] {
  const punkte = [{ x: x(fenster.von), y: y(wert(staerkeAn(stufen, fenster.von))) }];
  for (const s of stufen) {
    if (s.t <= fenster.von || s.t > fenster.bis) continue;
    punkte.push({ x: x(s.t), y: y(wert(s)) });
  }
  punkte.push({ x: x(fenster.bis), y: y(wert(staerkeAn(stufen, fenster.bis))) });
  return punkte;
}

export interface KraefteverlaufProps {
  einsatzId: number;
  /** Abschluss des Einsatzes (Wirestring); ohne ihn endet der Verlauf jetzt. */
  abgeschlossenAt?: string | null;
  /** Öffnet den Arbeitsplatz der Einheit; ohne steht der Name als Text. */
  onEinheit?: (einheitId: number) => void;
}

export default function Kraefteverlauf({
  einsatzId,
  abgeschlossenAt,
  onEinheit,
}: KraefteverlaufProps) {
  const { token } = useRollen();
  const { freigaben, gescheitert, wiederholen } = useModulFreigabenStand(einsatzId);
  const frei = {
    einheiten: freigabeVon('einheiten', freigaben),
    personal: freigabeVon('personal', freigaben),
  };
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: frei.einheiten === true,
  });
  const einheitenPeriodenQuery = useQuery({
    queryKey: einsatzKeys.kraefteZeitachseEinheiten(einsatzId),
    queryFn: () => listeEinheitenPerioden(einsatzId),
    enabled: frei.einheiten === true,
  });
  const personalPeriodenQuery = useQuery({
    queryKey: einsatzKeys.kraefteZeitachsePersonal(einsatzId),
    queryFn: () => listePersonalPerioden(einsatzId),
    enabled: frei.personal === true,
  });
  const einheitenZustand = schlechtesterZustand(
    zustandNachFreigabe(einheitenQuery, frei.einheiten, gescheitert),
    zustandNachFreigabe(einheitenPeriodenQuery, frei.einheiten, gescheitert),
  );
  const personalZustand = zustandNachFreigabe(personalPeriodenQuery, frei.personal, gescheitert);

  const jetzt = useUhr().valueOf();
  const ende = wireMs(abgeschlossenAt) ?? jetzt;
  const verlauf = useMemo(
    () =>
      bildeVerlauf({
        einheiten: einheitenQuery.data ?? [],
        einheitenPerioden: einheitenPeriodenQuery.data ?? [],
        personen: personalZustand === 'daten' ? (personalPeriodenQuery.data ?? []) : null,
      }),
    [einheitenQuery.data, einheitenPeriodenQuery.data, personalPeriodenQuery.data, personalZustand],
  );

  const neuladen = () => {
    if (gescheitert) wiederholen();
    if (frei.einheiten === true) {
      void einheitenQuery.refetch();
      void einheitenPeriodenQuery.refetch();
    }
    if (frei.personal === true) void personalPeriodenQuery.refetch();
  };

  const fenster = verlaufFenster(verlauf.beginn, ende);
  const paneelZustand: PaneelDatenzustand =
    einheitenZustand === 'laden'
      ? 'laden'
      : einheitenZustand === 'fehler'
        ? 'fehler'
        : fenster == null
          ? 'leer'
          : 'daten';

  return (
    <div
      data-lfh="kraefteverlauf"
      style={{ display: 'flex', flexDirection: 'column', gap: token.margin }}
    >
      <VerlaufKennzahlen
        verlauf={verlauf}
        ende={ende}
        einheitenZustand={einheitenZustand}
        personalZustand={personalZustand}
      />
      <Paneel titel="Kräfteverlauf" meta={fenster ? <FensterMeta fenster={fenster} /> : undefined}>
        <PaneelZustand
          zustand={einheitenZustand === 'gesperrt' ? 'leer' : paneelZustand}
          titel="Kräfteverlauf"
          leerText={
            einheitenZustand === 'gesperrt'
              ? `Einheiten ${ZUSTAND_GRUND.gesperrt}`
              : 'Noch keine Kraft alarmiert oder eingetroffen'
          }
          onNeuladen={neuladen}
        >
          {fenster && (
            <div style={{ padding: token.paddingSM }}>
              <VerlaufDiagramm verlauf={verlauf} fenster={fenster} laufend={ende === jetzt} />
            </div>
          )}
        </PaneelZustand>
      </Paneel>
      {fenster && verlauf.ereignisse.length > 0 && (
        <Paneel
          titel="Ereignisse der Einheiten"
          meta={<span style={monoStil('mono')}>{verlauf.ereignisse.length}</span>}
        >
          <EreignisListe verlauf={verlauf} onEinheit={onEinheit} />
        </Paneel>
      )}
    </div>
  );
}

function FensterMeta({ fenster }: { fenster: Zeitfenster }) {
  const { konventionen } = useAnzeigeKonventionen();
  return (
    <span style={monoStil('mono')}>
      {zeitKurz(msWire(fenster.von), konventionen)}–{zeitKurz(msWire(fenster.bis), konventionen)}
    </span>
  );
}

function VerlaufKennzahlen({
  verlauf,
  ende,
  einheitenZustand,
  personalZustand,
}: {
  verlauf: Verlauf;
  ende: number;
  einheitenZustand: AbrufZustand;
  personalZustand: AbrufZustand;
}) {
  const { konventionen } = useAnzeigeKonventionen();
  const kennzahlZustand = (z: AbrufZustand) =>
    z === 'laden' ? 'laden' : z === 'fehler' ? 'fehler' : 'daten';
  const stand = verlauf.stufen ? staerkeAn(verlauf.stufen, ende) : null;
  const spitze = verlauf.stufen ? hoechststand(verlauf.stufen, ende) : null;
  const imEinsatz = einheitenAn(verlauf.zeilen, ende);
  const ohnePersonal = personalZustand === 'gesperrt' ? `Personal ${ZUSTAND_GRUND.gesperrt}` : null;
  return (
    <Kennzahlenband beschriftung="Kräfteverlauf in Zahlen" notizZeilen={1} notizZeilenSchmal={2}>
      <Kennzahl
        titel="Stärke jetzt"
        wert={stand ? String(stand.imEinsatz) : '—'}
        notiz={ohnePersonal ?? (stand ? `davon vor Ort ${stand.vorOrt}` : undefined)}
        zustand={kennzahlZustand(personalZustand)}
      />
      <Kennzahl
        titel="Höchststand"
        wert={spitze ? String(spitze.wert) : '—'}
        notiz={
          ohnePersonal ?? (spitze ? `um ${zeitKurz(msWire(spitze.t), konventionen)}` : undefined)
        }
        zustand={kennzahlZustand(personalZustand)}
      />
      <Kennzahl
        titel="Einheiten im Einsatz"
        wert={einheitenZustand === 'gesperrt' ? '—' : String(imEinsatz)}
        notiz={
          einheitenZustand === 'gesperrt'
            ? `Einheiten ${ZUSTAND_GRUND.gesperrt}`
            : `von ${verlauf.zeilen.length} bisher`
        }
        zustand={kennzahlZustand(einheitenZustand)}
      />
    </Kennzahlenband>
  );
}

function VerlaufDiagramm({
  verlauf,
  fenster,
  laufend,
}: {
  verlauf: Verlauf;
  fenster: Zeitfenster;
  /** Der Verlauf endet jetzt (nicht am Abschluss): Jetzt-Linie. */
  laufend: boolean;
}) {
  const { rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const zeit = (t: number) => zeitKurz(msWire(t), konventionen);
  const stellen = ablesestellen(fenster, konventionen);
  const stufen = verlauf.stufen;
  const werte = stufen ? stufen.map((s) => s.imEinsatz) : [];
  // Oben eine ganze Zahl mit etwas Luft: „9,9“ Personen gibt es nicht.
  const oben = Math.ceil(Math.max(0, ...werte) * 1.1);
  const skala = wertskala(werte, STAERKE_HOEHE, { abNull: true, mindestOben: 4, zusatz: [oben] });
  const hoehe = hoeheFuer(verlauf.zeilen.length);
  const grund = OBEN + STAERKE_HOEHE;
  const xIn = (breite: number) => {
    const s = spalten(breite);
    return (t: number) => s.namen + zeitX(fenster, t, s.feld);
  };
  const yStaerke = (w: number) => OBEN + skala.y(w);

  const spitze = stufen ? hoechststand(stufen, fenster.bis) : null;
  const aussage = [
    'Kräfteverlauf',
    stufen
      ? `Stärke ${zeit(fenster.bis)}: ${staerkeAn(stufen, fenster.bis).imEinsatz}` +
        (spitze ? `, höchste ${spitze.wert} um ${zeit(spitze.t)}` : '')
      : null,
    `${verlauf.zeilen.length} ${verlauf.zeilen.length === 1 ? 'Einheit' : 'Einheiten'} seit ${zeit(fenster.von)}`,
  ]
    .filter(Boolean)
    .join(', ');

  const farbe = (ton: VerlaufPhase) => phasenFarbe(rollen, ton);

  const meta = { ...schriftStil('meta'), fill: rollen.schwach } as const;

  return (
    <>
      <Diagramm
        kennung="kraefteverlauf-bild"
        aussage={aussage}
        hoehe={hoehe}
        ersatzBreite={ERSATZ_BREITE}
        anzahl={stellen.length}
        stelleAn={(x, _y, f) => {
          const zu = xIn(f.breite);
          return naechsterPunkt(
            stellen.map((t) => zu(t)),
            x,
          );
        }}
        anker={(i, f) => {
          const t = stellen[i];
          const y = stufen ? yStaerke(staerkeAn(stufen, t).imEinsatz) : OBEN;
          return { x: xIn(f.breite)(t), y };
        }}
        ablesung={(i) => {
          const t = stellen[i];
          const einheiten = einheitenAn(verlauf.zeilen, t);
          const kopf = i === stellen.length - 1 && laufend ? `jetzt ${zeit(t)}` : zeit(t);
          if (!stufen) {
            return {
              kopf,
              wert: String(einheiten),
              zeilen: [],
              text: `${kopf}: ${einheiten} Einheiten`,
            };
          }
          const s = staerkeAn(stufen, t);
          return {
            kopf,
            wert: String(s.imEinsatz),
            zeilen: [
              { wort: PHASE_WORT.vor_ort, wert: String(s.vorOrt) },
              { wort: PHASE_WORT.alarmiert, wert: String(s.imEinsatz - s.vorOrt) },
              { wort: 'Einheiten', wert: String(einheiten) },
            ],
            text:
              `${kopf}: Stärke ${s.imEinsatz}, vor Ort ${s.vorOrt}, ` +
              `alarmiert ${s.imEinsatz - s.vorOrt}, ${einheiten} Einheiten`,
          };
        }}
      >
        {({ breite, aktiv }) => {
          const sp = spalten(breite);
          const x = xIn(breite);
          const unten = ZEILEN_OBEN + verlauf.zeilen.length * ZEILE;
          const schritt = stundenSchritt(fenster, sp.feld);
          const ticks = stundenTicks(fenster, konventionen, schritt);
          const zeilen = spannenGeometrie(
            verlauf.zeilen.map((z) => z.phasen),
            fenster,
            fenster.bis,
            sp.feld,
            { zeilenHoehe: ZEILE, balkenHoehe: BALKEN },
          );
          const jetztX = laufend ? x(fenster.bis) : null;
          return (
            <g>
              {/* Stundenraster über Stärke und Zeilen. */}
              {ticks.map((t) => (
                <line
                  key={t.t}
                  x1={x(t.t)}
                  x2={x(t.t)}
                  y1={OBEN}
                  y2={unten}
                  stroke={rollen.linie}
                  strokeWidth={1}
                />
              ))}
              {ticks.map((t) => (
                <text
                  key={`b${t.t}`}
                  x={x(t.t)}
                  y={unten + 6}
                  textAnchor="middle"
                  dominantBaseline="hanging"
                  fill={rollen.schwach}
                  style={monoStil('monoFein')}
                >
                  {t.stunde}
                </text>
              ))}

              {/* Stärke: Wortmarke, Skala, Fläche vor Ort, Linie im Einsatz. */}
              <text x={0} y={OBEN} dominantBaseline="hanging" style={meta}>
                Stärke
              </text>
              {stufen && (
                <>
                  <text
                    x={sp.namen - 8}
                    y={yStaerke(skala.oben)}
                    textAnchor="end"
                    dominantBaseline="hanging"
                    fill={rollen.schwach}
                    style={monoStil('monoFein')}
                  >
                    {skala.oben}
                  </text>
                  <text
                    x={sp.namen - 8}
                    y={grund}
                    textAnchor="end"
                    fill={rollen.schwach}
                    style={monoStil('monoFein')}
                  >
                    0
                  </text>
                  <path
                    data-lfh="kraefteverlauf-vor-ort"
                    d={`${stufenPfad(
                      reihenPunkte(stufen, fenster, (s) => s.vorOrt, x, yStaerke),
                    )} V ${grund} H ${x(fenster.von)} Z`}
                    fill={rollen.flaeche3}
                    stroke="none"
                  />
                  <g transform={`translate(${sp.namen} 0)`}>
                    <Grundlinie y={grund} breite={sp.feld} rolle="linieStark" />
                  </g>
                  <Verlaufspfad
                    kennung="kraefteverlauf-staerke"
                    d={stufenPfad(reihenPunkte(stufen, fenster, (s) => s.imEinsatz, x, yStaerke))}
                  />
                </>
              )}
              {!stufen && (
                <text x={sp.namen} y={OBEN + STAERKE_HOEHE / 2} style={meta}>
                  Stärke: Personal {ZUSTAND_GRUND.gesperrt}
                </text>
              )}

              {/* Je Einheit eine Zeile: Name links, Balken, Ende rechts. */}
              {verlauf.zeilen.map((z, i) => {
                const y = ZEILEN_OBEN + i * ZEILE;
                return (
                  <g key={z.einheitId} data-lfh="kraefteverlauf-zeile">
                    <text
                      x={0}
                      y={y + ZEILE / 2}
                      dominantBaseline="central"
                      fill={z.aufgeloest ? rollen.gedaempft : rollen.text}
                      style={schriftStil('text')}
                    >
                      {kuerze(z.name, sp.namen - 12)}
                    </text>
                    <text
                      x={breite}
                      y={y + ZEILE / 2}
                      textAnchor="end"
                      dominantBaseline="central"
                      style={meta}
                    >
                      {z.ende ? `${ART_PARTIZIP[z.ende.art]} ${zeit(z.ende.t)}` : 'im Einsatz'}
                    </text>
                  </g>
                );
              })}
              <g transform={`translate(${sp.namen} ${ZEILEN_OBEN})`}>
                <Spannenbalken zeilen={zeilen} farbe={farbe} />
              </g>

              {jetztX != null && (
                <line
                  data-lfh="diagramm-jetzt"
                  x1={jetztX}
                  x2={jetztX}
                  y1={OBEN}
                  y2={unten}
                  stroke={rollen.text}
                  strokeWidth={1.5}
                />
              )}
              {aktiv != null && (
                <g transform={`translate(${x(stellen[aktiv])} 0)`}>
                  <Ablesungslinie x={0} hoehe={unten} />
                </g>
              )}
            </g>
          );
        }}
      </Diagramm>
      <VerlaufLegende laufend={laufend} />
    </>
  );
}

/** Kürzt einen Namen auf etwa `px` Breite (Schätzung 7,2 px je Zeichen). Rein. */
export function kuerze(name: string, px: number): string {
  const max = Math.max(4, Math.floor(px / 7.2));
  return name.length <= max ? name : `${name.slice(0, max - 1)}…`;
}

/** Farbe der Spanne je Phase, im Bild und in der Legende. */
function phasenFarbe(rollen: ReturnType<typeof useRollen>['rollen'], ton: VerlaufPhase) {
  return ton === 'vor_ort'
    ? { fuellung: rollen.steuerRahmen, kante: rollen.gedaempft }
    : { fuellung: rollen.flaeche3, kante: rollen.steuerRahmen };
}

/** Einträge der Legende: die zwei Phasen, die offene Spanne, die Fläche der Stärke vor Ort. */
const LEGENDE = ['alarmiert', 'vor_ort', 'laufend', 'staerke'] as const;
type LegendenEintrag = (typeof LEGENDE)[number];
const LEGENDE_WORT: Record<LegendenEintrag, string> = {
  alarmiert: PHASE_WORT.alarmiert,
  vor_ort: PHASE_WORT.vor_ort,
  laufend: 'noch im Einsatz',
  staerke: 'Stärke vor Ort',
};

function VerlaufLegende({ laufend }: { laufend: boolean }) {
  const { token, rollen } = useRollen();
  const farbe = (k: LegendenEintrag): LegendenFarbe => {
    if (k === 'alarmiert' || k === 'vor_ort') return phasenFarbe(rollen, k);
    if (k === 'laufend')
      return { fuellung: 'transparent', kante: rollen.gedaempft, gestrichelt: true };
    return rollen.flaeche3;
  };
  return (
    <div style={{ marginTop: token.marginXS }}>
      <Legende
        kennung="kraefteverlauf-legende"
        folge={LEGENDE.filter((k) => laufend || k !== 'laufend')}
        wort={(k) => LEGENDE_WORT[k]}
        farbe={farbe}
      />
    </div>
  );
}

function EreignisListe({
  verlauf,
  onEinheit,
}: {
  verlauf: Verlauf;
  onEinheit?: (einheitId: number) => void;
}) {
  const { rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const farben = { kante: rollen.linieStark, wort: rollen.gedaempft };
  return (
    <ol data-lfh="kraefteverlauf-ereignisse" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {[...verlauf.ereignisse].reverse().map((e, i) => {
        const zahlen = [
          e.personen != null
            ? `${e.personen > 0 ? '+' : e.personen < 0 ? '−' : '±'}${Math.abs(e.personen)}`
            : null,
          e.staerkeDanach != null ? `Stärke ${e.staerkeDanach}` : null,
        ].filter(Boolean);
        return (
          <Zeitachseneintrag
            key={`${e.t}-${e.einheitId}-${e.art}-${i}`}
            als="li"
            data-lfh="kraefteverlauf-ereignis"
            zeit={<span style={monoStil('mono')}>{zeitKurz(msWire(e.t), konventionen)}</span>}
            farben={farben}
            typwort={ART_WORT[e.art]}
            meta={
              zahlen.length ? <span style={monoStil('mono')}>{zahlen.join(' · ')}</span> : undefined
            }
          >
            {onEinheit && !e.aufgeloest ? (
              <Button
                type="link"
                style={{ padding: 0, height: 'auto' }}
                onClick={() => onEinheit(e.einheitId)}
              >
                {e.name}
              </Button>
            ) : (
              <span style={{ color: e.aufgeloest ? rollen.gedaempft : undefined }}>
                {e.name}
                {e.aufgeloest ? ' (aufgelöst)' : ''}
              </span>
            )}
          </Zeitachseneintrag>
        );
      })}
    </ol>
  );
}
