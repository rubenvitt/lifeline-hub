import { useState, type ReactNode } from 'react';
import { Breadcrumb, Button, Popconfirm, Switch } from 'antd';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useUhr } from '../../../abloesung/useUhr';
import { uebungszeit } from '../../../anzeige/dauer';
import { ladeBesetzung } from '../../../api/drehbuch';
import { ladeEinsatz, ladeEinstellungen } from '../../../api/einsaetze';
import { einsatzKeys } from '../../../api/queryKeys';
import type { EinsatzAnzeige, UebungAnzeige, UebungEinlagen } from '../../../api/types';
import {
  beendeUebung,
  bereiteUebungVor,
  halteUebungAn,
  ladeEinlagen,
  ladeUebungen,
  setzeSelbstlauf,
  setzeUebungFort,
  springeInUebung,
  springeZurNaechstenEinlage,
  starteUebung,
} from '../../../api/uebung';
import { druckansichtNebenweg } from '../../../components/druck/useDruckNebenwege';
import EinsatzSeite from '../../../components/EinsatzSeite';
import HauptPlatz from '../../../components/HauptPlatz';
import { ListenRueckweg } from '../../../components/ListenRueckweg';
import {
  monoStil,
  Paneel,
  PaneelLink,
  Stapel,
  Status,
  Textstufe,
  schriftStil,
  useRollen,
  useTrenner,
} from '../../../components/instrument';
import { SeitenFehler, SeitenSkeleton } from '../../../components/SeitenZustand';
import { RechteHinweis, SpeicherFehler } from '../../../components/SpeicherHinweis';
import { ZahlFeld } from '../../../components/ZahlFeld';
import { isUebung } from '../../../einsatz/einsatzart';
import { modulName } from '../../../einsatz/modulRegistry';
import { useRuhigeGestalt } from '../../../einsatz/neuerRahmen';
import { ohneRecht } from '../../../einsatz/rollenVokabular';
import { darfLeitungsaktion, hatRecht } from '../../../einsatz/schreibrecht';
import { uebungszeitJetzt } from '../../../einsatz/uebungUhr';
import { serverJetztMs } from '../../../offline/serveruhr';
import { useViewport } from '../../../components/useViewport';
import { auswertungPfad, einsatzdatenPfad, regieplanPfad } from '../../../routing/deeplinks';
import { DrehbuchVorbereiten, UebungBesetzungAnzeige } from '../UebungDrehbuch';
import { TRAININGSMODUS_AUS, ZUSTAND } from '../UebungPaneel';
import RegieEinlagen from './RegieEinlagen';
import { naechsteEinlage } from './regieModell';

/**
 * Regie der Übung (LLH-2717, Trainingsmodus Teil 3): Übungsuhr, Einlagen und Stellen auf einer
 * eigenen Seite unter den Einsatzdaten. Steuern darf, wer „Übung leiten“ hat
 * (`incident:exercise`); alle anderen sehen Zustand und Uhr mit „Nur Ansicht“, die Einlagen nicht
 * (Wortlaut und Regie-Notiz sind nie für Übende). Ab `lg` stehen die Stellen rechts neben den
 * Einlagen, darunter untereinander.
 */
export default function RegiePage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const navigate = useNavigate();
  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });

  if (einsatzQuery.isLoading) return <SeitenSkeleton />;
  const einsatz = einsatzQuery.data;
  if (!einsatz) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        ursache={einsatzQuery.error}
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }

  const nebenwege = isUebung(einsatz)
    ? [
        druckansichtNebenweg({
          ziel: regieplanPfad(einsatzId),
          navigate,
          dokument: 'Regieplan',
        }),
        ...(hatRecht(einsatz, 'incident:exercise')
          ? [
              {
                key: 'auswertung',
                label: 'Auswertung',
                ziel: auswertungPfad(einsatzId),
                onWahl: () => navigate(auswertungPfad(einsatzId)),
              },
            ]
          : []),
      ]
    : [];

  return (
    <EinsatzSeite
      breite="voll"
      titel="Regie"
      meta={<DrehbuchTitel einsatz={einsatz} />}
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
            { title: 'Regie' },
          ]}
        />
      }
      dataUpdatedAt={einsatzQuery.dataUpdatedAt}
      weitere={
        nebenwege.length > 0
          ? { name: 'Weitere Aktionen zur Regie', eintraege: nebenwege }
          : undefined
      }
    >
      <RegieInhalt einsatz={einsatz} />
    </EinsatzSeite>
  );
}

/** Titel des Drehbuchs als Meta im Seitenkopf; nur für die, die die Übung leiten. */
function DrehbuchTitel({ einsatz }: { einsatz: EinsatzAnzeige }) {
  const darf = hatRecht(einsatz, 'incident:exercise') && einsatz.exercise != null;
  const besetzung = useQuery({
    queryKey: einsatzKeys.uebungBesetzung(einsatz.id),
    queryFn: () => ladeBesetzung(einsatz.id),
    enabled: darf,
  });
  return besetzung.data?.script_title ?? null;
}

function RegieInhalt({ einsatz }: { einsatz: EinsatzAnzeige }) {
  const { token } = useRollen();
  const { abBreite } = useViewport();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const id = einsatz.id;
  const uebung = einsatz.exercise ?? null;
  const hasRight = hatRecht(einsatz, 'incident:exercise');
  // Auf einem Spiegel steuert die führende Instanz; hier steht nur Zustand und Uhr.
  const darf = darfLeitungsaktion(einsatz, 'incident:exercise');
  const aktiv = isUebung(einsatz) && einsatz.status === 'aktiv';
  const einstellungen = useQuery({
    queryKey: einsatzKeys.einstellungen(id),
    queryFn: () => ladeEinstellungen(id),
    enabled: aktiv,
  });
  // Beendete Übungen des Einsatzes: ohne offene Übung der Weg in ihre Auswertung (LLH-2724).
  const vergangene = useQuery({
    queryKey: einsatzKeys.uebungen(id),
    queryFn: () => ladeUebungen(id),
    enabled: aktiv && hasRight && uebung == null,
  });
  const einlagen = useQuery({
    queryKey: einsatzKeys.uebungEinlagen(id),
    queryFn: () => ladeEinlagen(id),
    enabled: aktiv && hasRight && uebung != null,
  });
  const action = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    // Auch nach einer Ablehnung (etwa 422, weil jemand anderes schon angehalten hat) Kopf und
    // Einlagen neu holen; bis der Kopf da ist, bleiben die Knöpfe gesperrt.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.uebungBesetzung(id) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.uebungEinlagen(id) });
      return qc.invalidateQueries({ queryKey: einsatzKeys.einsatz(id) });
    },
  });
  const selbstlauf = useMutation({
    mutationFn: (an: boolean) => setzeSelbstlauf(id, an),
    onSuccess: (neu) => qc.setQueryData<UebungEinlagen>(einsatzKeys.uebungEinlagen(id), neu),
  });

  if (!isUebung(einsatz)) {
    return <Textstufe ton="gedaempft">Regie gibt es nur in einer Übung</Textstufe>;
  }
  if (einsatz.status !== 'aktiv') {
    return (
      <Stapel richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
        <Textstufe ton="gedaempft">Der Einsatz ist abgeschlossen</Textstufe>
        {hasRight && <Link to={auswertungPfad(id)}>Auswertung</Link>}
      </Stapel>
    );
  }

  const schalterAus = einstellungen.data?.org_defaults?.trainingsmodus === false;
  const busy = action.isPending;
  const steuert = darf && !schalterAus && !busy;
  const run = (fn: () => Promise<unknown>) => action.mutate(fn);
  const zweiSpalten = abBreite('lg');

  return (
    <Stapel abstand="md">
      {!hasRight && <RechteHinweis sichtbar text={ohneRecht('incident:exercise')} />}
      {darf && schalterAus && <RechteHinweis sichtbar text={TRAININGSMODUS_AUS} />}
      {!uebung ? (
        <Paneel
          titel="Übung"
          koerperPolster
          aktion={
            (vergangene.data?.length ?? 0) > 0 ? (
              <PaneelLink label="Auswertung" onKlick={() => navigate(auswertungPfad(id))} />
            ) : undefined
          }
        >
          <Stapel abstand="sm">
            <Textstufe>Keine Übung vorbereitet</Textstufe>
            {darf && (
              <DrehbuchVorbereiten
                einsatzId={id}
                gesperrt={!steuert}
                laeuft={busy}
                onVorbereiten={(drehbuch) => run(() => bereiteUebungVor(id, drehbuch))}
              />
            )}
            <SpeicherFehler fehler={action.error} titel="Nicht geändert" />
          </Stapel>
        </Paneel>
      ) : (
        <>
          <UhrPaneel
            einsatzId={id}
            uebung={uebung}
            darf={darf}
            auswertung={hasRight}
            steuert={steuert}
            busy={busy}
            run={run}
            naechsteMs={
              einlagen.data
                ? naechsteEinlage(einlagen.data.injects, uhrStand(uebung))?.at_ms
                : undefined
            }
            fehler={action.error}
            selbstlauf={
              hasRight && einlagen.data ? (
                <Stapel richtung="zeile" abstand="sm" ausrichten="mitte">
                  <Switch
                    id="regie-selbstlauf"
                    checked={einlagen.data.self_run}
                    disabled={!steuert || selbstlauf.isPending}
                    loading={selbstlauf.isPending}
                    onChange={(an) => selbstlauf.mutate(an)}
                  />
                  <label htmlFor="regie-selbstlauf">
                    <Textstufe>Selbstlauf</Textstufe>
                  </label>
                  <SpeicherFehler fehler={selbstlauf.error} titel="Selbstlauf nicht geändert" />
                </Stapel>
              ) : null
            }
          />
          <div
            data-lfh="regie-spalten"
            style={{
              display: 'grid',
              gridTemplateColumns: zweiSpalten ? 'minmax(0, 5fr) minmax(0, 2fr)' : '1fr',
              gap: token.marginMD,
              alignItems: 'start',
            }}
          >
            {hasRight && (
              <RegieEinlagen einsatzId={id} uebung={uebung} abfrage={einlagen} steuert={steuert} />
            )}
            {hasRight && (
              <Paneel titel="Stellen" koerperPolster>
                <UebungBesetzungAnzeige einsatzId={id} uebung={uebung} darf={darf} inRegie />
              </Paneel>
            )}
          </div>
        </>
      )}
    </Stapel>
  );
}

/** Übungszeit beim Zeichnen, ohne die Seite jede Sekunde neu zu zeichnen (Knopftext). */
function uhrStand(uebung: UebungAnzeige): number {
  return uebungszeitJetzt(uebung, serverJetztMs());
}

function UhrPaneel({
  einsatzId,
  uebung,
  darf,
  auswertung,
  steuert,
  busy,
  run,
  naechsteMs,
  fehler,
  selbstlauf,
}: {
  einsatzId: number;
  uebung: UebungAnzeige;
  darf: boolean;
  /** Zeigt den Weg in die Auswertung (wer „Übung leiten“ hat, auch am Spiegel; Stand jetzt). */
  auswertung: boolean;
  steuert: boolean;
  busy: boolean;
  run: (fn: () => Promise<unknown>) => void;
  naechsteMs: number | undefined;
  fehler: unknown;
  selbstlauf: ReactNode;
}) {
  const id = einsatzId;
  const [springen, setSpringen] = useState(false);
  const navigate = useNavigate();
  const trenner = useTrenner();
  const laeuftOderSteht = uebung.state === 'laeuft' || uebung.state === 'pausiert';
  return (
    <Paneel
      titel="Übungsuhr"
      koerperPolster
      aktion={
        auswertung ? (
          <PaneelLink label="Auswertung" onKlick={() => navigate(auswertungPfad(id))} />
        ) : undefined
      }
    >
      <Stapel abstand="sm">
        <Stapel richtung="zeile" abstand="md" ausrichten="mitte" umbruch>
          <Stapel richtung="zeile" abstand="sm" ausrichten="mitte">
            <GrosseUhr uebung={uebung} />
            <Status
              ton={uebung.state === 'laeuft' ? 'normal' : 'neutral'}
              wort={ZUSTAND[uebung.state]}
            />
          </Stapel>
          {darf && (
            <div style={{ flex: '1 1 auto', minWidth: 0 }}>
              <Stapel richtung="zeile" abstand="sm" umbruch>
                {uebung.state === 'vorbereitet' && (
                  <HauptPlatz>
                    <Button
                      type="primary"
                      disabled={!steuert}
                      loading={busy}
                      onClick={() => run(() => starteUebung(id))}
                    >
                      Starten
                    </Button>
                  </HauptPlatz>
                )}
                {uebung.state === 'laeuft' && (
                  <Button disabled={!steuert} onClick={() => run(() => halteUebungAn(id))}>
                    Anhalten
                  </Button>
                )}
                {uebung.state === 'pausiert' && (
                  <HauptPlatz>
                    <Button
                      type="primary"
                      disabled={!steuert}
                      onClick={() => run(() => setzeUebungFort(id))}
                    >
                      Fortsetzen
                    </Button>
                  </HauptPlatz>
                )}
                {laeuftOderSteht && naechsteMs != null && (
                  <Button
                    disabled={!steuert}
                    onClick={() => run(() => springeZurNaechstenEinlage(id))}
                  >
                    Zur nächsten Einlage{trenner}
                    {uebungszeit(naechsteMs)}
                  </Button>
                )}
                {laeuftOderSteht && (
                  <Button
                    disabled={!steuert}
                    aria-expanded={springen}
                    onClick={() => setSpringen((s) => !s)}
                  >
                    Springen …
                  </Button>
                )}
                <span style={{ flex: 1 }} />
                <Popconfirm
                  title="Übung beenden?"
                  okText="Beenden"
                  cancelText="Abbrechen"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => run(() => beendeUebung(id))}
                >
                  <Button danger disabled={busy}>
                    Beenden…
                  </Button>
                </Popconfirm>
              </Stapel>
            </div>
          )}
        </Stapel>
        {darf && laeuftOderSteht && springen && (
          <Springen
            gesperrt={!steuert}
            onSpringen={(ms) => {
              run(() => springeInUebung(id, ms));
              setSpringen(false);
            }}
          />
        )}
        {selbstlauf}
        <SpeicherFehler fehler={fehler} titel="Nicht geändert" />
      </Stapel>
    </Paneel>
  );
}

/** Die Übungsuhr in Mono, im bisherigen Rahmen groß; im Lauf sekündlich nach der Serveruhr. */
function GrosseUhr({ uebung }: { uebung: UebungAnzeige }) {
  return uebung.state === 'laeuft' ? (
    <LaufendeUhr uebung={uebung} />
  ) : (
    <UhrWert ms={uebung.exercise_time_ms} />
  );
}

function LaufendeUhr({ uebung }: { uebung: UebungAnzeige }) {
  const jetzt = useUhr(1000);
  return <UhrWert ms={uebungszeitJetzt(uebung, jetzt.valueOf())} />;
}

function UhrWert({ ms }: { ms: number }) {
  const isRuhig = useRuhigeGestalt();
  return (
    <span
      data-lfh="regie-uhr"
      style={isRuhig ? monoStil('monoGross', 500) : schriftStil('datenwertGross')}
    >
      {uebungszeit(ms)}
    </span>
  );
}

/** Springen auf eine Übungszeit, nur vorwärts (der Server lehnt rückwärts ab). */
function Springen({
  gesperrt,
  onSpringen,
}: {
  gesperrt: boolean;
  onSpringen: (ms: number) => void;
}) {
  const [stunden, setStunden] = useState<number | null>(null);
  const [minuten, setMinuten] = useState<number | null>(null);
  // Ein ungültiger Wert bleibt im Feld stehen, ohne `onChange`: gesprungen wird dann nicht.
  const [stundenGrund, setStundenGrund] = useState<string | null>(null);
  const [minutenGrund, setMinutenGrund] = useState<string | null>(null);
  const gueltig =
    stundenGrund == null && minutenGrund == null && (stunden != null || minuten != null);
  return (
    <div data-lfh="uebung-springen">
      <Stapel richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
        <Textstufe>Springen auf</Textstufe>
        <ZahlFeld
          aria-label="Stunden"
          min={0}
          max={720}
          ganz
          einheit="Stunden"
          suffix="h"
          value={stunden}
          onChange={(v) => setStunden(v ?? null)}
          onGrund={setStundenGrund}
          disabled={gesperrt}
        />
        <ZahlFeld
          aria-label="Minuten"
          min={0}
          max={59}
          ganz
          einheit="Minuten"
          suffix="min"
          value={minuten}
          onChange={(v) => setMinuten(v ?? null)}
          onGrund={setMinutenGrund}
          disabled={gesperrt}
        />
        <Button
          disabled={gesperrt || !gueltig}
          onClick={() => onSpringen(((stunden ?? 0) * 60 + (minuten ?? 0)) * 60_000)}
        >
          Springen
        </Button>
      </Stapel>
    </div>
  );
}
