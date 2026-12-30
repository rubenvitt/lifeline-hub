import { Fragment, useState, type CSSProperties, type ReactNode } from 'react';
import { Breadcrumb, Button, Input, Popover, type GlobalToken } from 'antd';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dauerSekunden, restMinSek, uebungszeit } from '../../../anzeige/dauer';
import { useAnzeigeKonventionen } from '../../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../../anzeige/zeitDarstellung';
import { ladeEinsatz } from '../../../api/einsaetze';
import { einsatzKeys } from '../../../api/queryKeys';
import type {
  AuswertungEinlage,
  AuswertungEreignis,
  AuswertungKennzahl,
  AuswertungReaktion,
  AuswertungSchritt,
  EinsatzAnzeige,
  Reaktion,
  UebungAuswertung,
  UebungEintrag,
} from '../../../api/types';
import { ladeAuswertung, ladeUebungen, setzeErfasst, setzeReaktion } from '../../../api/uebung';
import { druckansichtNebenweg } from '../../../components/druck/useDruckNebenwege';
import EinsatzSeite from '../../../components/EinsatzSeite';
import { ListenRueckweg } from '../../../components/ListenRueckweg';
import {
  Augenbraue,
  augenbraueStil,
  FELD_KLASSE,
  Kennzahl,
  Kennzahlenband,
  monoStil,
  Paneel,
  Segmentleiste,
  Stapel,
  Textstufe,
  Wortlaut,
  schriftStil,
  useRollen,
  useTrenner,
} from '../../../components/instrument';
import { Select } from '../../../components/Select';
import { SeitenFehler, SeitenSkeleton } from '../../../components/SeitenZustand';
import { RechteHinweis, SpeicherFehler } from '../../../components/SpeicherHinweis';
import { useViewport } from '../../../components/useViewport';
import { modulName } from '../../../einsatz/modulRegistry';
import { useHandyRahmen } from '../../../einsatz/neuerRahmen';
import { ohneRecht } from '../../../einsatz/rollenVokabular';
import { hatRecht } from '../../../einsatz/schreibrecht';
import {
  auswertungDruckPfad,
  auswertungPfad,
  einsatzdatenPfad,
  regiePfad,
} from '../../../routing/deeplinks';
import { REAKTION, WEG } from '../../../stammdaten/drehbuch/drehbuchText';
import type { Farbrollen } from '../../../theme/tokens';
import { ZUSTAND } from '../UebungPaneel';
import {
  eingangWort,
  erfasstText,
  istOffen,
  laengsteText,
  nachweisText,
  reaktionText,
  schrittDauer,
  schrittZeit,
} from './auswertungModell';
import { einlageNr, empfaenger } from './regieModell';

/**
 * Auswertung der Übung (LLH-2724, Trainingsmodus 10/11): je Einlage und je Meldung einer
 * gespielten Stelle, wann sie einging, erfasst, gesichtet, bearbeitet und erledigt wurde, die
 * erwarteten Reaktionen mit Nachweis und die Zusammenfassung. Lesbar auch nach dem Ende und dem
 * Abschluss, nur mit „Übung leiten“; ohne das Recht „Nur Ansicht“ ohne Inhalt. Zeiten stehen in
 * Übungszeit, die Uhrzeit im Hinweis. Offenes in der Bedienfarbe, nie rot.
 */
export default function AuswertungPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const navigate = useNavigate();
  const [suche] = useSearchParams();
  const gewaehlt = Number(suche.get('uebung')) || undefined;
  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const einsatz = einsatzQuery.data;
  const darf = einsatz ? hatRecht(einsatz, 'incident:exercise') : false;
  const uebungen = useQuery({
    queryKey: einsatzKeys.uebungen(einsatzId),
    queryFn: () => ladeUebungen(einsatzId),
    enabled: darf,
  });
  const uebungId = gewaehlt ?? uebungen.data?.[0]?.id;
  const uebungTitel = uebungen.data?.find((u) => u.id === uebungId)?.title;

  if (einsatzQuery.isLoading) return <SeitenSkeleton />;
  if (!einsatz) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        ursache={einsatzQuery.error}
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }

  return (
    <EinsatzSeite
      breite="voll"
      titel="Auswertung"
      meta={uebungTitel ? [uebungTitel] : undefined}
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            {
              title: (
                <ListenRueckweg to={einsatzdatenPfad(einsatzId)}>
                  {modulName('einsatzdaten')}
                </ListenRueckweg>
              ),
            },
            { title: <ListenRueckweg to={regiePfad(einsatzId)}>Regie</ListenRueckweg> },
            { title: 'Auswertung' },
          ]}
        />
      }
      dataUpdatedAt={einsatzQuery.dataUpdatedAt}
      weitere={
        darf && uebungId != null
          ? {
              name: 'Weitere Aktionen zur Auswertung',
              eintraege: [
                druckansichtNebenweg({
                  ziel: auswertungDruckPfad(einsatzId, uebungId),
                  navigate,
                }),
              ],
            }
          : undefined
      }
    >
      {!darf ? (
        <RechteHinweis sichtbar text={ohneRecht('incident:exercise')} />
      ) : uebungen.isError ? (
        <SeitenFehler
          text="Übungen nicht geladen"
          ursache={uebungen.error}
          onWiederholen={() => void uebungen.refetch()}
        />
      ) : !uebungen.data ? (
        <SeitenSkeleton />
      ) : uebungId == null ? (
        <Textstufe ton="gedaempft">Keine Übung in diesem Einsatz</Textstufe>
      ) : (
        <AuswertungInhalt
          einsatz={einsatz}
          uebungId={uebungId}
          uebungen={uebungen.data}
          onWahl={(u) => navigate(auswertungPfad(einsatzId, u), { replace: true })}
        />
      )}
    </EinsatzSeite>
  );
}

function AuswertungInhalt({
  einsatz,
  uebungId,
  uebungen,
  onWahl,
}: {
  einsatz: EinsatzAnzeige;
  uebungId: number;
  uebungen: readonly UebungEintrag[];
  onWahl: (uebungId: number) => void;
}) {
  const qc = useQueryClient();
  const einsatzId = einsatz.id;
  const abfrage = useQuery({
    queryKey: einsatzKeys.uebungAuswertung(einsatzId, uebungId),
    queryFn: () => ladeAuswertung(einsatzId, uebungId),
  });
  const aenderung = useMutation({
    mutationFn: (fn: () => Promise<UebungAuswertung>) => fn(),
    onSuccess: (neu) => qc.setQueryData(einsatzKeys.uebungAuswertung(einsatzId, uebungId), neu),
    onError: () =>
      qc.invalidateQueries({ queryKey: einsatzKeys.uebungAuswertung(einsatzId, uebungId) }),
  });

  const a = abfrage.data;
  if (abfrage.isError) {
    return (
      <SeitenFehler
        text="Auswertung nicht geladen"
        ursache={abfrage.error}
        onWiederholen={() => void abfrage.refetch()}
      />
    );
  }
  if (!a) return <SeitenSkeleton />;
  const steuert = a.editable && !aenderung.isPending;
  const aktionen: Aktionen = {
    steuert,
    kandidaten: a.candidates,
    onErfasst: (nr, z) => aenderung.mutate(() => setzeErfasst(einsatzId, uebungId, nr, z)),
    onReaktion: (nr, art, met, note) =>
      aenderung.mutate(() =>
        setzeReaktion(einsatzId, uebungId, nr, art, met == null ? {} : { met, note }),
      ),
  };

  return (
    <Stapel abstand="md">
      {uebungen.length > 1 && (
        <Stapel richtung="zeile" abstand="sm" ausrichten="mitte">
          <label htmlFor="auswertung-uebung">
            <Augenbraue>Übung</Augenbraue>
          </label>
          <div
            className={FELD_KLASSE}
            style={{ width: '100%', maxWidth: 'var(--lfh-feld-mittel)' }}
          >
            <Select
              id="auswertung-uebung"
              value={uebungId}
              onChange={onWahl}
              options={uebungen.map((u) => ({ value: u.id, label: <UebungLabel uebung={u} /> }))}
            />
          </div>
        </Stapel>
      )}
      <StandZeile auswertung={a} />
      <SpeicherFehler fehler={aenderung.error} titel="Nicht geändert" />
      <Zusammenfassung auswertung={a} />
      <EinlagenPaneel einlagen={a.injects} aktionen={aktionen} />
      <EreignissePaneel ereignisse={a.events} />
    </Stapel>
  );
}

function UebungLabel({ uebung }: { uebung: UebungEintrag }) {
  const trenner = useTrenner();
  const { konventionen } = useAnzeigeKonventionen();
  const von = uebung.started_at ? zeitKurz(uebung.started_at, konventionen) : '';
  const bis = uebung.ended_at ? zeitKurz(uebung.ended_at, konventionen) : '';
  const zeit = von ? `${von}${bis ? `–${bis}` : ''}` : ZUSTAND[uebung.state];
  return (
    <span>
      <span style={monoStil('mono')}>{zeit}</span>
      {uebung.title ? `${trenner}${uebung.title}` : ''}
    </span>
  );
}

/** Stand der Uhr während der Übung, und ob die Zeiten Näherungen sind. */
function StandZeile({ auswertung }: { auswertung: UebungAuswertung }) {
  const { exercise } = auswertung;
  const trenner = useTrenner();
  const teile: ReactNode[] = [];
  if (exercise.state !== 'beendet') {
    teile.push(
      <span key="stand">
        Stand <span style={monoStil('mono')}>{uebungszeit(exercise.exercise_time_ms)}</span>
        {trenner}
        {ZUSTAND[exercise.state]}
      </span>,
    );
  }
  if (!auswertung.clock_exact) teile.push(<span key="naeherung">Zeiten genähert</span>);
  if (!auswertung.editable) teile.push(<span key="lesen">Nur Ansicht</span>);
  if (teile.length === 0) return null;
  return (
    <div data-lfh="auswertung-stand">
      <Textstufe ton="gedaempft">
        <Stapel richtung="zeile" abstand="md" umbruch>
          {teile}
        </Stapel>
      </Textstufe>
    </div>
  );
}

/** Median als Zahl mit Einheit für die Kennzahl: „1:39“ min, ab einer Stunde „1 h 05 min“. */
function median(k: AuswertungKennzahl): { wert: string; einheit?: string } {
  if (k.median_ms == null) return { wert: '–' };
  if (k.median_ms >= 3_600_000) return { wert: dauerSekunden(k.median_ms) };
  return { wert: restMinSek(k.median_ms / 1000), einheit: 'min' };
}

function kennzahlNotiz(k: AuswertungKennzahl, trenner: string): string {
  if (k.median_ms == null) return '–';
  return `längste ${laengsteText(k.longest.slice(0, 3), trenner)}`;
}

function Zusammenfassung({ auswertung }: { auswertung: UebungAuswertung }) {
  const { token } = useRollen();
  const amHandy = useHandyRahmen() !== null;
  const s = auswertung.summary;
  const trenner = useTrenner();
  const einlagenNotiz = [
    `digital ${s.digital}`,
    `vorgelesen ${s.read_out}`,
    `übersprungen ${s.skipped}`,
    `nicht gelaufen ${s.not_run}`,
  ].join(trenner);
  return (
    <Paneel titel="Zusammenfassung">
      <div data-lfh="auswertung-zusammenfassung">
        <Kennzahlenband
          beschriftung="Zusammenfassung der Übung"
          notizZeilen={3}
          // Die Zeile am Handy hat keinen eigenen Rand und klebte sonst an der Kante des Paneels.
          style={amHandy ? { marginInline: token.padding } : undefined}
        >
          <Kennzahl titel="Einlagen" wert={s.injects} notiz={einlagenNotiz} />
          <Kennzahl titel="Ereignisse" wert={s.events} notiz="gespielter Stellen" />
          <Kennzahl
            titel="Erwartet erfüllt"
            wert={s.reactions_met}
            einheit={`von ${s.reactions_expected}`}
          />
          <Kennzahl
            titel="Offen geblieben"
            wert={s.open_items}
            ton={s.open_items > 0 ? 'bedien' : undefined}
          />
          <Kennzahl
            titel={`Bis gesichtet${trenner}Median`}
            wort="Median bis gesichtet"
            {...median(s.to_seen)}
            notiz={<Wortlaut>{kennzahlNotiz(s.to_seen, trenner)}</Wortlaut>}
          />
          <Kennzahl
            titel={`Bis erledigt${trenner}Median`}
            wort="Median bis erledigt"
            {...median(s.to_done)}
            notiz={<Wortlaut>{kennzahlNotiz(s.to_done, trenner)}</Wortlaut>}
          />
        </Kennzahlenband>
      </div>
    </Paneel>
  );
}

interface Aktionen {
  steuert: boolean;
  kandidaten: UebungAuswertung['candidates'];
  onErfasst: (nr: number, z: { report_id?: number; etb_id?: number; none?: boolean }) => void;
  onReaktion: (nr: number, art: Reaktion, met: boolean | null, note?: string) => void;
}

const SPALTEN = [
  'Nr.',
  'T+ Plan',
  'Weg',
  'Von → An',
  'Eingang',
  'Erfasst',
  'Gesichtet',
  'Bearb.',
  'Erledigt',
];

function EinlagenPaneel({
  einlagen,
  aktionen,
}: {
  einlagen: readonly AuswertungEinlage[];
  aktionen: Aktionen;
}) {
  const { abBreite } = useViewport();
  // Quer hat ein Handy die Breite, aber neun Spalten stehen darin nur mit Rollen zur Seite.
  const amHandy = useHandyRahmen() !== null;
  const tabelle = abBreite('md') && !amHandy;
  return (
    <Paneel titel="Einlagen" meta={einlagen.length}>
      <div data-lfh="auswertung-einlagen">
        {einlagen.length === 0 ? (
          <Leer>Noch keine Einlage gelaufen</Leer>
        ) : tabelle ? (
          <Tabelle kopf={SPALTEN}>
            {einlagen.map((e) => (
              <EinlageZeilen key={e.nr} einlage={e} aktionen={aktionen} spalten={SPALTEN.length} />
            ))}
          </Tabelle>
        ) : (
          einlagen.map((e) => <EinlageKarte key={e.nr} einlage={e} aktionen={aktionen} />)
        )}
      </div>
    </Paneel>
  );
}

function Leer({ children }: { children: ReactNode }) {
  const { token } = useRollen();
  return (
    <div style={{ padding: `${token.paddingSM}px ${token.padding}px` }}>
      <Textstufe ton="gedaempft">{children}</Textstufe>
    </div>
  );
}

function Tabelle({ kopf, children }: { kopf: readonly string[]; children: ReactNode }) {
  const { rollen, token } = useRollen();
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            {kopf.map((k) => (
              <th
                key={k}
                scope="col"
                style={{
                  ...augenbraueStil(rollen),
                  textAlign: 'left',
                  padding: `${token.paddingXS}px ${token.paddingSM}px`,
                  borderBottom: `1px solid ${rollen.linie}`,
                  whiteSpace: 'nowrap',
                }}
              >
                {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function useZelle(): CSSProperties {
  const { token } = useRollen();
  return {
    ...schriftStil('text'),
    padding: `${token.paddingXS}px ${token.paddingSM}px`,
    verticalAlign: 'top',
  };
}

/** Übungszeit eines Schritts, die Uhrzeit im Hinweis; ohne Schritt in der Bedienfarbe „offen“. */
function Zeit({ schritt, offen }: { schritt?: AuswertungSchritt | null; offen?: boolean }) {
  const { rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  if (!schritt) {
    return offen ? (
      <span style={{ color: rollen.bedienText }}>offen</span>
    ) : (
      <span style={{ color: rollen.gedaempft }}>–</span>
    );
  }
  return (
    <span title={zeitKurz(schritt.at, konventionen)} style={monoStil('mono')}>
      {schrittZeit(schritt)}
    </span>
  );
}

function EinlageZeilen({
  einlage: e,
  aktionen,
  spalten,
}: {
  einlage: AuswertungEinlage;
  aktionen: Aktionen;
  spalten: number;
}) {
  const { rollen } = useRollen();
  const zelle = useZelle();
  const gelaufen = e.state === 'eingespielt';
  const offen = istOffen(e);
  return (
    <>
      <tr data-lfh="auswertung-einlage" style={{ borderTop: `1px solid ${rollen.linie}` }}>
        <td style={{ ...zelle, ...monoStil('mono') }}>{einlageNr(e.nr)}</td>
        <td style={{ ...zelle, ...monoStil('mono') }}>{uebungszeit(e.at_ms)}</td>
        <td style={zelle}>{WEG[e.channel]}</td>
        <td style={zelle}>
          {e.from} → {empfaenger(e)}
        </td>
        <td style={zelle}>
          {gelaufen ? (
            <Stapel abstand="xs">
              <Zeit schritt={e.received} />
              <Textstufe stufe="textKlein" ton="gedaempft">
                {eingangWort(e)}
              </Textstufe>
            </Stapel>
          ) : (
            <Textstufe ton="gedaempft">
              {e.state === 'uebersprungen' ? 'übersprungen' : 'nicht gelaufen'}
            </Textstufe>
          )}
        </td>
        <td style={zelle}>{gelaufen ? <ErfasstZelle einlage={e} aktionen={aktionen} /> : null}</td>
        <td style={zelle}>{gelaufen && <Zeit schritt={e.seen} offen={offen && !e.seen} />}</td>
        <td style={zelle}>{gelaufen && <Zeit schritt={e.in_progress} />}</td>
        <td style={zelle}>{gelaufen && <Zeit schritt={e.done} offen={offen} />}</td>
      </tr>
      {(e.reactions.length > 0 || gelaufen) && (
        <tr>
          <td />
          <td colSpan={spalten - 1} style={{ ...zelle, paddingTop: 0 }}>
            <Unterzeile einlage={e} aktionen={aktionen} />
          </td>
        </tr>
      )}
    </>
  );
}

/** Erwartete Reaktionen und Dauern unter der Zeile. */
function Unterzeile({ einlage: e, aktionen }: { einlage: AuswertungEinlage; aktionen: Aktionen }) {
  const trenner = useTrenner();
  const gelaufen = e.state === 'eingespielt';
  return (
    <Stapel richtung="zeile" abstand="md" umbruch ausrichten="mitte">
      {e.reactions.length > 0 && (
        <Stapel richtung="zeile" abstand="sm" umbruch ausrichten="mitte">
          <Augenbraue>Erwartet</Augenbraue>
          {e.reactions.map((r) => (
            <ReaktionMarke
              key={r.kind}
              nr={e.nr}
              reaktion={r}
              aktionen={aktionen}
              aenderbar={gelaufen}
            />
          ))}
        </Stapel>
      )}
      {gelaufen && (
        <Textstufe stufe="textKlein" ton="gedaempft">
          bis gesichtet {schrittDauer(e.seen)}
          {trenner}bis erledigt {schrittDauer(e.done)}
        </Textstufe>
      )}
    </Stapel>
  );
}

function ReaktionMarke({
  nr,
  reaktion: r,
  aktionen,
  aenderbar,
}: {
  nr: number;
  reaktion: AuswertungReaktion;
  aktionen: Aktionen;
  aenderbar: boolean;
}) {
  const { rollen, token } = useRollen();
  const farbe =
    r.state === 'offen'
      ? rollen.bedienText
      : r.state === 'erfuellt'
        ? rollen.text
        : rollen.gedaempft;
  const zeichen = r.state === 'erfuellt' ? <span aria-hidden="true">✓ </span> : null;
  const text = reaktionText(r, REAKTION[r.kind], useTrenner());
  const marke = (
    <span
      data-lfh="auswertung-reaktion"
      data-stand={r.state}
      title={r.note ?? undefined}
      style={{
        ...schriftStil('textKlein'),
        color: farbe,
        border: `1px solid ${r.state === 'offen' ? rollen.bedien : rollen.linie}`,
        padding: `0 ${token.paddingXXS}px`,
      }}
    >
      {zeichen}
      {text}
    </span>
  );
  if (!aktionen.steuert || !aenderbar) return marke;
  return <ReaktionSetzen nr={nr} reaktion={r} aktionen={aktionen} marke={marke} />;
}

const HAND = [
  { wert: 'regel' as const, label: 'Regel' },
  { wert: 'erfuellt' as const, label: 'Erfüllt' },
  { wert: 'offen' as const, label: 'Offen' },
];

/** Reaktion von Hand: Regel, erfüllt oder offen, mit kurzer Notiz. */
function ReaktionSetzen({
  nr,
  reaktion: r,
  aktionen,
  marke,
}: {
  nr: number;
  reaktion: AuswertungReaktion;
  aktionen: Aktionen;
  marke: ReactNode;
}) {
  const { token } = useRollen();
  const amHandy = useHandyRahmen() !== null;
  const trenner = useTrenner();
  const [offen, setOffen] = useState(false);
  const vorher = r.source === 'regie' ? (r.state === 'erfuellt' ? 'erfuellt' : 'offen') : 'regel';
  const [wahl, setWahl] = useState<'regel' | 'erfuellt' | 'offen'>(vorher);
  const [notiz, setNotiz] = useState(r.note ?? '');
  return (
    <Popover
      open={offen}
      onOpenChange={(o) => {
        setOffen(o);
        if (o) {
          setWahl(vorher);
          setNotiz(r.note ?? '');
        }
      }}
      trigger="click"
      title={`${REAKTION[r.kind]}${trenner}Einlage ${einlageNr(nr)}`}
      content={
        <Stapel abstand="sm">
          <Segmentleiste
            beschriftung={`Stand der Reaktion ${REAKTION[r.kind]}`}
            optionen={HAND}
            wert={wahl}
            onWechsel={setWahl}
          />
          {wahl !== 'regel' && (
            <Input
              aria-label="Notiz"
              placeholder="Notiz"
              maxLength={500}
              value={notiz}
              onChange={(ev) => setNotiz(ev.target.value)}
            />
          )}
          <Button
            type="primary"
            onClick={() => {
              aktionen.onReaktion(
                nr,
                r.kind,
                wahl === 'regel' ? null : wahl === 'erfuellt',
                notiz.trim() || undefined,
              );
              setOffen(false);
            }}
          >
            Übernehmen
          </Button>
        </Stapel>
      }
    >
      <button
        type="button"
        aria-label={`${REAKTION[r.kind]} von Hand setzen`}
        style={{
          background: 'none',
          border: 0,
          padding: 0,
          cursor: 'pointer',
          ...(amHandy ? { minHeight: token.controlHeight, minWidth: token.controlHeight } : {}),
        }}
      >
        {marke}
      </button>
    </Popover>
  );
}

const VORSCHLAG = '__vorschlag';
const KEINE = '__keine';

/** „Erfasst“: digital, die zugeordnete Meldung bzw. der ETB-Eintrag; die Regie hängt um. */
function ErfasstZelle({
  einlage: e,
  aktionen,
}: {
  einlage: AuswertungEinlage;
  aktionen: Aktionen;
}) {
  const { rollen } = useRollen();
  const trenner = useTrenner();
  const c = e.captured;
  const text = erfasstText(e);
  if (!aktionen.steuert || !c || c.source === 'digital') {
    return (
      <Stapel abstand="xs">
        <span
          style={c?.record || c?.source === 'digital' ? undefined : { color: rollen.bedienText }}
        >
          {c?.source === 'digital' || c?.record ? text : 'nicht erfasst'}
        </span>
        {c?.step && <Zeit schritt={c.step} />}
      </Stapel>
    );
  }
  const wert =
    c.source === 'regie' ? (c.record ? `${c.record.kind}:${c.record.id}` : KEINE) : VORSCHLAG;
  const optionen = [
    {
      value: VORSCHLAG,
      label: `${c.source === 'regel' && c.record ? nachweisText(c.record) : 'keiner'}${trenner}Vorschlag`,
    },
    { value: KEINE, label: 'nicht erfasst' },
    ...aktionen.kandidaten
      .filter((k) => k.inject_nr == null || k.inject_nr === e.nr)
      .map((k) => ({
        value: `${k.record.kind}:${k.record.id}`,
        label: [nachweisText(k.record), schrittZeit(k.step), k.from].join(trenner),
      })),
  ];
  return (
    <Stapel abstand="xs">
      <div className={FELD_KLASSE} style={{ width: '100%', maxWidth: 'var(--lfh-feld-schmal)' }}>
        <Select
          aria-label={`Erfasst zu Einlage ${einlageNr(e.nr)}`}
          value={wert}
          popupMatchSelectWidth={false}
          options={optionen}
          onChange={(v: string) => {
            if (v === VORSCHLAG) aktionen.onErfasst(e.nr, {});
            else if (v === KEINE) aktionen.onErfasst(e.nr, { none: true });
            else {
              const [art, id] = v.split(':');
              aktionen.onErfasst(
                e.nr,
                art === 'etb' ? { etb_id: Number(id) } : { report_id: Number(id) },
              );
            }
          }}
        />
      </div>
      {c.step && <Zeit schritt={c.step} />}
    </Stapel>
  );
}

function kartenStil(rollen: Farbrollen, token: GlobalToken): CSSProperties {
  return {
    borderTop: `1px solid ${rollen.linie}`,
    padding: `${token.paddingSM}px ${token.padding}px`,
    display: 'flex',
    flexDirection: 'column',
    gap: token.marginXS,
  };
}

/** Beschriftete Zeiten einer Karte, je Zeile eine. */
function Felder({ felder }: { felder: readonly (readonly [string, ReactNode])[] }) {
  const { rollen, token } = useRollen();
  return (
    <dl
      style={{
        display: 'grid',
        gridTemplateColumns: 'max-content 1fr',
        columnGap: token.marginMD,
        rowGap: token.marginXXS,
        margin: 0,
      }}
    >
      {felder.map(([titel, inhalt]) => (
        <Fragment key={titel}>
          <dt style={augenbraueStil(rollen)}>{titel}</dt>
          <dd style={{ ...schriftStil('text'), margin: 0 }}>{inhalt}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

/** Unter `md` und am Handy: je Einlage eine Karte. */
function EinlageKarte({
  einlage: e,
  aktionen,
}: {
  einlage: AuswertungEinlage;
  aktionen: Aktionen;
}) {
  const { rollen, token } = useRollen();
  const gelaufen = e.state === 'eingespielt';
  const offen = istOffen(e);
  return (
    <article
      data-lfh="auswertung-einlage-karte"
      aria-label={`Einlage ${einlageNr(e.nr)}`}
      style={kartenStil(rollen, token)}
    >
      <Stapel richtung="zeile" abstand="sm" umbruch ausrichten="mitte">
        <span style={monoStil('monoGross')}>{einlageNr(e.nr)}</span>
        <span style={monoStil('mono')}>{uebungszeit(e.at_ms)}</span>
        <Textstufe stufe="textKlein" ton="gedaempft">
          {WEG[e.channel]}
        </Textstufe>
        <Textstufe>
          {e.from} → {empfaenger(e)}
        </Textstufe>
      </Stapel>
      {gelaufen ? (
        <Felder
          felder={[
            [eingangWort(e), <Zeit schritt={e.received} />],
            ['Erfasst', <ErfasstZelle einlage={e} aktionen={aktionen} />],
            ['Gesichtet', <Zeit schritt={e.seen} offen={offen && !e.seen} />],
            ['Bearb.', <Zeit schritt={e.in_progress} />],
            ['Erledigt', <Zeit schritt={e.done} offen={offen} />],
          ]}
        />
      ) : (
        <Textstufe ton="gedaempft">
          {e.state === 'uebersprungen' ? 'übersprungen' : 'nicht gelaufen'}
        </Textstufe>
      )}
      <Unterzeile einlage={e} aktionen={aktionen} />
    </article>
  );
}

const EREIGNIS_SPALTEN = ['T+', 'Stelle', 'Meldung', 'Gesichtet', 'Bearb.', 'Erledigt', 'Dauer'];

/** Am Handy: je Ereignis eine Karte. */
function EreignisKarte({ ereignis: v }: { ereignis: AuswertungEreignis }) {
  const { rollen, token } = useRollen();
  return (
    <article
      data-lfh="auswertung-ereignis-karte"
      aria-label={nachweisText(v.report)}
      style={kartenStil(rollen, token)}
    >
      <Stapel richtung="zeile" abstand="sm" umbruch ausrichten="mitte">
        <Zeit schritt={v.received} />
        <Textstufe>{v.station}</Textstufe>
        <span style={monoStil('mono')}>{nachweisText(v.report)}</span>
      </Stapel>
      <Textstufe>{v.text}</Textstufe>
      <Felder
        felder={[
          ['Gesichtet', <Zeit schritt={v.seen} offen={!v.done && !v.seen} />],
          ['Bearb.', <Zeit schritt={v.in_progress} />],
          ['Erledigt', <Zeit schritt={v.done} offen={!v.done} />],
          ['Dauer', `${schrittDauer(v.seen)} / ${schrittDauer(v.done)}`],
        ]}
      />
    </article>
  );
}

function EreignissePaneel({ ereignisse }: { ereignisse: readonly AuswertungEreignis[] }) {
  const zelle = useZelle();
  const { rollen } = useRollen();
  const amHandy = useHandyRahmen() !== null;
  return (
    <Paneel titel="Ereignisse gespielter Stellen" meta={ereignisse.length}>
      <div data-lfh="auswertung-ereignisse">
        {ereignisse.length === 0 ? (
          <Leer>Keine Meldungen gespielter Stellen</Leer>
        ) : amHandy ? (
          ereignisse.map((v) => <EreignisKarte key={v.report.id} ereignis={v} />)
        ) : (
          <Tabelle kopf={EREIGNIS_SPALTEN}>
            {ereignisse.map((v) => (
              <tr key={v.report.id} style={{ borderTop: `1px solid ${rollen.linie}` }}>
                <td style={zelle}>
                  <Zeit schritt={v.received} />
                </td>
                <td style={zelle}>{v.station}</td>
                <td style={zelle}>
                  <Stapel abstand="xs">
                    <span style={monoStil('mono')}>{nachweisText(v.report)}</span>
                    <Textstufe stufe="textKlein" ton="gedaempft">
                      {v.text}
                    </Textstufe>
                  </Stapel>
                </td>
                <td style={zelle}>
                  <Zeit schritt={v.seen} offen={!v.done && !v.seen} />
                </td>
                <td style={zelle}>
                  <Zeit schritt={v.in_progress} />
                </td>
                <td style={zelle}>
                  <Zeit schritt={v.done} offen={!v.done} />
                </td>
                <td style={{ ...zelle, ...monoStil('monoKlein') }}>
                  {schrittDauer(v.seen)} / {schrittDauer(v.done)}
                </td>
              </tr>
            ))}
          </Tabelle>
        )}
      </div>
    </Paneel>
  );
}
