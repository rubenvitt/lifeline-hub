/**
 * Dienstzeit je Kraft gegen den Höchstdienst (LLH-2362, Entwurf
 * `docs/superpowers/specs/2026-12-10-z10846it-einsatzdauer-balken-design.md`): unter „Laufend“
 * der Ablösung, damit es keine Karte verschiebt. Je Kraft im Dienst ein Balken ab 0, der
 * Höchstdienst gestrichelt, rechts Dauer und Wort der Einstufung (zweiter Kanal neben der Farbe).
 *
 * Länge und Wort kommen aus `dienststrecke` (dieselbe Rechnung wie `stufeEin`), Auswahl, Folge und
 * Wortlaut aus `dienstzeitKern.ts`. Die Abrufe teilen die Query-Keys mit Kräfteübersicht und
 * Personal, damit die Live-Ereignisse sie auffrischen; die Uhr der Seite lässt die Balken laufen.
 * „Einheiten | Personen“ steht in der Adresse (`?dienstzeit=`), der Aufklappzustand lokal.
 */
import { isNichtGeladen } from '../api/abrufZustand';
import { Button } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { Dayjs } from 'dayjs';
import { dauer } from '../anzeige/dauer';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../anzeige/zeitDarstellung';
import { listeEinheiten } from '../api/einheiten';
import { listeEinsatzPersonal } from '../api/einsatzPersonal';
import {
  ladeZeitachseGrenzwerte,
  listeEinheitenPerioden,
  listePersonalPerioden,
} from '../api/kraefteZeitachse';
import { einsatzKeys } from '../api/queryKeys';
import type { SchichtplanGrenzwerte } from '../api/types';
import {
  Paneel,
  PaneelZustand,
  Segmentleiste,
  monoStil,
  schriftStil,
  useRollen,
  type PaneelDatenzustand,
} from '../components/instrument';
import { Ablesungsband, Diagramm, Zeitachse, zeileAn } from '../components/instrument/diagramm';
import { MODUL_EINHEITEN_GESPERRT, MODUL_PERSONAL_GESPERRT } from '../components/nurAnsicht';
import { EINSTUFUNG_WORT } from '../kraefte/zeitachse';
import { useAdressWert } from '../routing/useAdressWert';
import {
  DIENSTZEIT_ZUERST,
  dienstzeitAussage,
  dienstzeitZeilen,
  keinerImDienst,
  minutenX,
  restText,
  skalaBis,
  stundenMarken,
  type DienstzeitArt,
  type DienstzeitQuelle,
  type DienstzeitZeile,
} from './dienstzeitKern';

const ART_ERLAUBT: Record<DienstzeitArt, true> = { einheiten: true, personen: true };
const TITEL = 'Dienstzeit';

interface Props {
  einsatzId: number;
  einheitenFrei: boolean;
  personalFrei: boolean;
  jetzt: Dayjs;
}

export default function DienstzeitPaneel({ einsatzId, einheitenFrei, personalFrei, jetzt }: Props) {
  const [art, setArt] = useAdressWert<DienstzeitArt>('dienstzeit', ART_ERLAUBT, 'einheiten');
  const [alle, setAlle] = useState(false);
  const { konventionen } = useAnzeigeKonventionen();
  // Gesperrt gewählt (Adresse von früher): die freie Art gilt.
  const wirksam: DienstzeitArt =
    art === 'personen'
      ? personalFrei
        ? 'personen'
        : 'einheiten'
      : einheitenFrei
        ? 'einheiten'
        : 'personen';
  const eh = wirksam === 'einheiten' && einheitenFrei;
  const ps = wirksam === 'personen' && personalFrei;

  const einheitenQ = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: eh,
  });
  const einheitenPeriodenQ = useQuery({
    queryKey: einsatzKeys.kraefteZeitachseEinheiten(einsatzId),
    queryFn: () => listeEinheitenPerioden(einsatzId),
    enabled: eh,
  });
  const personalQ = useQuery({
    queryKey: einsatzKeys.personal(einsatzId),
    queryFn: () => listeEinsatzPersonal(einsatzId),
    enabled: ps,
  });
  const personalPeriodenQ = useQuery({
    queryKey: einsatzKeys.kraefteZeitachsePersonal(einsatzId),
    queryFn: () => listePersonalPerioden(einsatzId),
    enabled: ps,
  });
  const grenzwerteQ = useQuery({
    queryKey: einsatzKeys.kraefteZeitachseGrenzwerte(
      einsatzId,
      wirksam === 'einheiten' ? 'einheiten' : 'personal',
    ),
    queryFn: () =>
      ladeZeitachseGrenzwerte(einsatzId, wirksam === 'einheiten' ? 'einheiten' : 'personal'),
    enabled: eh || ps,
  });

  if (!einheitenFrei && !personalFrei) return null;

  const abrufe =
    wirksam === 'einheiten'
      ? [einheitenQ, einheitenPeriodenQ, grenzwerteQ]
      : [personalQ, personalPeriodenQ, grenzwerteQ];
  const grenzwerte = grenzwerteQ.data;
  let quellen: DienstzeitQuelle[] | null = null;
  if (wirksam === 'einheiten' && einheitenQ.data && einheitenPeriodenQ.data) {
    const je = new Map(einheitenPeriodenQ.data.map((p) => [p.einheit_id, p.perioden]));
    quellen = einheitenQ.data
      .filter((e) => !e.aufgeloest_at)
      .map((e) => ({ id: e.id, name: e.name, perioden: je.get(e.id) }));
  } else if (wirksam === 'personen' && personalQ.data && personalPeriodenQ.data) {
    const je = new Map(personalPeriodenQ.data.map((p) => [p.personal_id, p.perioden]));
    quellen = personalQ.data.map((ep) => ({ id: ep.id, name: ep.name, perioden: je.get(ep.id) }));
  }
  const zeilen =
    quellen && grenzwerte ? dienstzeitZeilen(quellen, grenzwerte, jetzt.valueOf()) : [];
  const zustand: PaneelDatenzustand = abrufe.some((q) => isNichtGeladen(q))
    ? 'fehler'
    : !quellen || !grenzwerte
      ? 'laden'
      : zeilen.length === 0
        ? 'leer'
        : 'daten';
  const gezeigt = alle ? zeilen : zeilen.slice(0, DIENSTZEIT_ZUERST);

  return (
    <Paneel
      titel={TITEL}
      meta={
        grenzwerte
          ? `Höchstdienst ${dauer(grenzwerte.max_dienst_minuten)} · Mindestruhe ${dauer(grenzwerte.min_ruhe_minuten)}`
          : undefined
      }
      aktion={
        <Segmentleiste
          beschriftung="Kräfte"
          wert={wirksam}
          onWechsel={(w) => {
            setArt(w);
            setAlle(false);
          }}
          optionen={[
            {
              wert: 'einheiten',
              label: 'Einheiten',
              gesperrt: einheitenFrei ? undefined : MODUL_EINHEITEN_GESPERRT,
            },
            {
              wert: 'personen',
              label: 'Personen',
              gesperrt: personalFrei ? undefined : MODUL_PERSONAL_GESPERRT,
            },
          ]}
        />
      }
      fuss={
        zustand === 'daten' && zeilen.length > DIENSTZEIT_ZUERST ? (
          <Button type="link" data-lfh="dienstzeit-alle" onClick={() => setAlle((a) => !a)}>
            {alle ? 'weniger zeigen' : `alle ${zeilen.length} zeigen`}
          </Button>
        ) : undefined
      }
    >
      <PaneelZustand
        zustand={zustand}
        titel={TITEL}
        leerText={keinerImDienst(wirksam)}
        onNeuladen={() => abrufe.forEach((q) => void q.refetch())}
      >
        {grenzwerte && zeilen.length > 0 && (
          <Dienstzeitbild
            zeilen={gezeigt}
            grenzwerte={grenzwerte}
            bis={skalaBis(zeilen, grenzwerte)}
            aussage={dienstzeitAussage(zeilen, wirksam, grenzwerte)}
            zeit={(utc) => zeitKurz(utc, konventionen, jetzt)}
          />
        )}
      </PaneelZustand>
    </Paneel>
  );
}

const ZEILE = 28;
const BALKEN = 12;
/** Platz der Stundenmarken über den Zeilen und der Grenzbeschriftung darunter. */
const OBEN = 18;
const UNTEN = 16;
const ERSATZ_BREITE = 480;

function Dienstzeitbild({
  zeilen,
  grenzwerte,
  bis,
  aussage,
  zeit,
}: {
  zeilen: readonly DienstzeitZeile[];
  grenzwerte: SchichtplanGrenzwerte;
  /** Rechter Rand der Achse in Minuten, über alle Zeilen (auch die eingeklappten). */
  bis: number;
  aussage: string;
  zeit: (utc: string) => string;
}) {
  const { token, rollen } = useRollen();
  const n = zeilen.length;
  const feldHoehe = n * ZEILE;
  const max = grenzwerte.max_dienst_minuten;
  const spalte = {
    display: 'grid',
    gridAutoRows: ZEILE,
    listStyle: 'none',
    margin: 0,
    padding: `${OBEN}px 0 0`,
  } as const;

  return (
    <div
      data-lfh="dienstzeit"
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(5rem, min(12rem, 25%)) minmax(0, 1fr) auto',
        columnGap: token.paddingSM,
        padding: `${token.paddingXS}px ${token.paddingSM}px ${token.paddingSM}px`,
      }}
    >
      <ul style={spalte}>
        {zeilen.map((z) => (
          <li
            key={z.id}
            data-lfh="dienstzeit-name"
            style={{
              ...schriftStil('textKlein'),
              fontWeight: 500,
              alignSelf: 'center',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {z.name}
          </li>
        ))}
      </ul>
      <Diagramm
        kennung="dienstzeit-bild"
        aussage={aussage}
        hoehe={OBEN + feldHoehe + UNTEN}
        ersatzBreite={ERSATZ_BREITE}
        anzahl={n}
        richtung="senkrecht"
        stelleAn={(_x, y) => zeileAn(y, OBEN, ZEILE, n)}
        anker={(i, f) => ({
          x: minutenX(zeilen[i].strecke.streckeMinuten, bis, f.breite),
          y: OBEN + i * ZEILE + 4,
        })}
        ablesung={(i) => {
          const z = zeilen[i];
          const s = z.strecke;
          const ruheKurz =
            s.ruheMinuten != null &&
            s.ruheMinuten > 0 &&
            s.ruheMinuten < grenzwerte.min_ruhe_minuten;
          return {
            kopf: z.name,
            wert: dauer(s.streckeMinuten),
            zeilen: [
              ...(s.wort ? [{ wort: EINSTUFUNG_WORT[s.wort], wert: '' }] : []),
              { wort: 'im Dienst seit', wert: zeit(s.streckeBeginnAt) },
              { wort: 'Höchstwert', wert: dauer(max) },
              { wort: restText(z, grenzwerte), wert: '' },
              ...(ruheKurz
                ? [
                    { wort: 'Ruhe davor', wert: dauer(s.ruheMinuten!) },
                    { wort: 'Mindestruhe', wert: dauer(grenzwerte.min_ruhe_minuten) },
                  ]
                : []),
            ],
          };
        }}
      >
        {({ breite, aktiv }) => {
          const gx = minutenX(max, bis, breite);
          const marken = stundenMarken(bis);
          return (
            <>
              {marken.map((m) => {
                const x = minutenX(m, bis, breite);
                return (
                  <line
                    key={m}
                    x1={x}
                    x2={x}
                    y1={OBEN - 4}
                    y2={OBEN + feldHoehe}
                    stroke={rollen.linie}
                    strokeWidth={1}
                  />
                );
              })}
              <Zeitachse
                y={2}
                breite={breite}
                eintraege={marken.map((m) => ({
                  x: minutenX(m, bis, breite),
                  text: m === 0 ? '0' : dauer(m),
                }))}
              />
              <g transform={`translate(0 ${OBEN})`}>
                {aktiv != null && (
                  <Ablesungsband x={0} y={aktiv * ZEILE + 2} breite={breite} hoehe={ZEILE - 4} />
                )}
                {zeilen.map((z, i) => {
                  const x = minutenX(z.strecke.streckeMinuten, bis, breite);
                  const y = i * ZEILE + (ZEILE - BALKEN) / 2;
                  return (
                    <g key={z.id} data-lfh="dienstzeit-balken" data-wort={z.strecke.wort ?? ''}>
                      <rect
                        x={0}
                        y={y}
                        width={Math.min(x, gx)}
                        height={BALKEN}
                        rx={2}
                        fill={rollen.text2}
                      />
                      {x > gx && (
                        <rect
                          data-lfh="dienstzeit-ueber"
                          x={gx}
                          y={y}
                          width={x - gx}
                          height={BALKEN}
                          rx={2}
                          fill={rollen.achtung}
                        />
                      )}
                    </g>
                  );
                })}
                <g data-lfh="dienstzeit-grenze">
                  <line
                    x1={gx}
                    x2={gx}
                    y1={-4}
                    y2={feldHoehe}
                    stroke={rollen.text}
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                  />
                  <text
                    x={gx}
                    y={feldHoehe + 12}
                    textAnchor={gx > breite - 60 ? 'end' : 'middle'}
                    fill={rollen.text}
                    style={monoStil('monoFein')}
                  >
                    {`Höchstdienst ${dauer(max)}`}
                  </text>
                </g>
              </g>
            </>
          );
        }}
      </Diagramm>
      <ul style={spalte}>
        {zeilen.map((z) => (
          <li
            key={z.id}
            data-lfh="dienstzeit-dauer"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: token.marginXS,
              whiteSpace: 'nowrap',
            }}
          >
            <span style={{ ...monoStil('monoKlein'), color: rollen.text }}>
              {dauer(z.strecke.streckeMinuten)}
            </span>
            {z.strecke.wort && (
              <span
                data-lfh="dienstzeit-wort"
                style={{ ...schriftStil('textKlein'), fontWeight: 600, color: rollen.achtungText }}
              >
                {EINSTUFUNG_WORT[z.strecke.wort]}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
