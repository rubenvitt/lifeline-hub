import { Alert, App, Button, Flex, Popconfirm, Typography } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import {
  dokumentAnlageDateiPfad,
  entferneDokumentAnlage,
  legeDokumentAnlageAb,
  listeDokumentAnlagen,
  type AnlagenDokument,
} from '../api/dokumentAnlagen';
import { einsatzKeys } from '../api/queryKeys';
import type { DokumentAnlage } from '../api/types';
import { AnhangVorschauGruppe } from '../components/AnhangVorschau';
import DownloadAnker from '../components/DownloadAnker';
import { Paneel, PaneelZeile, Stapel, useRollen } from '../components/instrument';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { IconMuelleimer } from '../icons';
import { useOhneVerbindung } from '../offline/verbindung';
import SkizzenAufnahme, { type SkizzenBild } from '../fernmeldewesen/SkizzenAufnahme';
import SchreibweisePfeil from '../components/druck/SchreibweisePfeil';
import type { Schreibweise } from '../anzeige/schreibweise';
import { useModulFreigabe } from '../einsatz/useModulFreigabe';
import { DruckUebung } from '../components/druck/Druckkopf';
import type { Einsatzart } from '../api/types';
import { isUebung } from '../einsatz/einsatzart';
import './dokumentAnlagen.css';

/** Höchstzahl je Dokument, wie `MAX_ANLAGEN` im Server (`vorlagendokument/anlage.rs`). */
export const MAX_ANLAGEN = 10;

const anlagenKey = (dokument: AnlagenDokument, einsatzId: number, dokumentId: number) =>
  dokument === 'lageberichte'
    ? einsatzKeys.lageberichtAnlagen(einsatzId, dokumentId)
    : einsatzKeys.befehlAnlagen(einsatzId, dokumentId);

const anlageName = (a: Pick<DokumentAnlage, 'nummer' | 'titel'>) =>
  `Anlage ${a.nummer}: ${a.titel}`;

interface Props {
  dokument: AnlagenDokument;
  einsatzId: number;
  dokumentId: number;
  einsatzbezeichnung: string;
  /** Einsatzart des Einsatzes: eine Übung trägt „ÜBUNG“ im Titel jedes Anlageblatts (LLH-1725). */
  einsatzart?: Einsatzart | null;
  /** Entwurf und Schreibrecht: Anlagen anfügen und entfernen. */
  schreibt: boolean;
  /** Klasse der Seite für Bedienung, die nicht aufs Papier gehört. */
  ohneDruckKlasse: string;
}

/**
 * Bild-Anlagen an Lagebericht und Befehl (LFH-1028): am Schirm das Paneel „Anlagen“, auf Papier
 * je Anlage ein eigenes Blatt (A4 quer, `dokumentAnlagen.css`) hinter dem Text. Die Druckfassung
 * hängt immer im DOM, damit das Bild zum Druck schon geladen ist; am Schirm blendet CSS sie aus.
 *
 * Anfügen und Entfernen gibt es nur im Entwurf; die Freigabe friert die Anlagen ein. Die
 * Fernmeldeskizze anfügen kann nur, wer das Fernmeldewesen sieht (LLH-1180, nicht mehr den Stab),
 * und nur mit Verbindung (die Skizze ist nicht offline). Ohne Anlage und ohne diese Möglichkeit steht nichts.
 */
export default function DokumentAnlagen({
  dokument,
  einsatzId,
  dokumentId,
  einsatzbezeichnung,
  einsatzart,
  schreibt,
  ohneDruckKlasse,
}: Props) {
  const uebung = isUebung({ einsatzart });
  const { message } = App.useApp();
  const { token } = useRollen();
  const qc = useQueryClient();
  const key = anlagenKey(dokument, einsatzId, dokumentId);
  const query = useQuery({
    queryKey: key,
    queryFn: () => listeDokumentAnlagen(dokument, einsatzId, dokumentId),
  });
  const fernmeldewesen = useModulFreigabe(einsatzId, 'fernmeldewesen');
  const ohneVerbindung = useOhneVerbindung();
  /** Läuft eine Aufnahme, in welcher Schreibweise ihre Zeiten stehen (LLH-2435); sonst `null`. */
  const [nimmtAuf, setNimmtAuf] = useState<Schreibweise | null>(null);
  /**
   * Grund, warum sich die Skizze im Browser nicht zeichnen ließ (lokal, kein Serveraufruf). Ein
   * Programmfehler beim Zeichnen steht als „Skizze nicht gezeichnet“, nicht mit seinem Wortlaut.
   */
  const [skizzenFehler, setSkizzenFehler] = useState<string | null>(null);

  const ablegen = useMutation({
    mutationFn: (bild: SkizzenBild) =>
      legeDokumentAnlageAb(dokument, einsatzId, dokumentId, {
        art: 'fernmeldeskizze',
        titel: 'Fernmeldeskizze',
        standAt: bild.standAt,
        datei: bild.datei,
        dateiname: 'fernmeldeskizze.png',
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: key });
      message.success('Fernmeldeskizze angefügt');
    },
    // Kein `onError`: der Grund steht beim Knopf (`anfuegenFehler`, LFH-1077).
  });
  const entfernen = useMutation({
    mutationFn: (anlageId: number) =>
      entferneDokumentAnlage(dokument, einsatzId, dokumentId, anlageId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: key });
      message.success('Anlage entfernt');
    },
  });

  const anlagen = query.data ?? [];
  const darfAnfuegen = schreibt && fernmeldewesen.zustand === 'frei' && !ohneVerbindung;
  const laeuft = nimmtAuf !== null || ablegen.isPending;

  /** Ein neuer Versuch räumt den Grund des vorigen, gleich ob er beim Zeichnen oder beim Server lag. */
  const starteAufnahme = (wahl: Schreibweise) => {
    setSkizzenFehler(null);
    ablegen.reset();
    setNimmtAuf(wahl);
  };

  /**
   * Ein Anfügen, ein Grund (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“): der Server
   * lehnte ab oder die Skizze ließ sich nicht zeichnen. Er steht beim Knopf — im Paneel oder, ohne
   * Anlage, in der Zeile mit dem Knopf — bis zum nächsten Versuch; auch dann, wenn der Knopf
   * inzwischen fehlt (offline, Freigabe weg).
   */
  const anfuegenFehlt = ablegen.error != null || skizzenFehler != null;
  const anfuegenFehler =
    ablegen.error != null ? (
      <SpeicherFehler fehler={ablegen.error} titel="Fernmeldeskizze nicht angefügt" />
    ) : skizzenFehler != null ? (
      <Alert
        type="error"
        showIcon
        title="Fernmeldeskizze nicht angefügt"
        description={skizzenFehler}
      />
    ) : null;

  // Das Bild ist fertig, wenn es angefügt ist: seine Zeiten in der Schreibweise des Einsatzes, der
  // Pfeil bietet eine andere (LLH-2435).
  const anfuegen = darfAnfuegen ? (
    <SchreibweisePfeil
      onWahl={starteAufnahme}
      name="Schreibweise der Fernmeldeskizze wählen"
      gesperrt={laeuft || anlagen.length >= MAX_ANLAGEN}
    >
      <Button
        onClick={() => starteAufnahme('einsatz')}
        loading={laeuft}
        disabled={anlagen.length >= MAX_ANLAGEN}
        data-lfh="anlage-skizze-anfuegen"
      >
        Fernmeldeskizze anfügen
      </Button>
    </SchreibweisePfeil>
  ) : null;

  const aufnahme = nimmtAuf ? (
    <SkizzenAufnahme
      schreibweise={nimmtAuf}
      einsatzId={einsatzId}
      einsatzbezeichnung={einsatzbezeichnung}
      uebung={uebung}
      onBild={(bild) => {
        setNimmtAuf(null);
        ablegen.mutate(bild);
      }}
      onFehler={(e) => {
        setNimmtAuf(null);
        setSkizzenFehler(typeof e === 'string' ? e : 'Skizze nicht gezeichnet');
      }}
    />
  ) : null;

  if (anlagen.length === 0) {
    if (!anfuegen && !anfuegenFehlt) return null;
    return (
      <Flex
        vertical
        className={ohneDruckKlasse}
        gap={token.marginXS}
        style={{ marginBlock: token.marginSM }}
      >
        {(anfuegen || aufnahme) && (
          <Stapel richtung="zeile" abstand="xs">
            {anfuegen}
            {aufnahme}
          </Stapel>
        )}
        {anfuegenFehler}
      </Flex>
    );
  }

  const fehlerId = entfernen.isError ? entfernen.variables : undefined;
  const fehlerAnlage = anlagen.find((a) => a.id === fehlerId);
  const pfad = (a: DokumentAnlage) =>
    dokumentAnlageDateiPfad(dokument, einsatzId, dokumentId, a.id);

  return (
    <>
      <div className={ohneDruckKlasse} style={{ marginBlockStart: token.marginMD }}>
        <Paneel
          titel="Anlagen"
          meta={`${anlagen.length} ${anlagen.length === 1 ? 'Anlage' : 'Anlagen'}`}
          aktion={anfuegen ?? undefined}
        >
          <SpeicherFehler
            fehler={entfernen.error}
            titel={fehlerAnlage ? `${anlageName(fehlerAnlage)} nicht entfernt` : 'Nicht entfernt'}
          />
          {anfuegenFehler}
          <AnhangVorschauGruppe>
            {anlagen.map((a) => (
              <div key={a.id} data-lfh="dokument-anlage-zeile" data-anlage-id={a.id}>
                <PaneelZeile>
                  <Stapel richtung="zeile" abstand="md" ausrichten="mitte" verteilen="between">
                    <DownloadAnker
                      href={pfad(a)}
                      dateiname={a.dateiname}
                      text={anlageName(a)}
                      mime={a.mime}
                      vorschauKennung={anlageName(a)}
                      zusatz={
                        <>
                          Stand <ZeitAnzeige wert={a.stand_at} />
                        </>
                      }
                      zugaenglicherName={`${anlageName(a)} herunterladen`}
                    />
                    {schreibt && (
                      <Popconfirm
                        title="Anlage entfernen?"
                        okText="Entfernen"
                        cancelText="Abbrechen"
                        okButtonProps={{ danger: true }}
                        onConfirm={() => entfernen.mutate(a.id)}
                      >
                        <Button
                          type="text"
                          danger
                          loading={entfernen.isPending && entfernen.variables === a.id}
                          aria-label={`${anlageName(a)} entfernen`}
                          icon={
                            <span aria-hidden="true">
                              <IconMuelleimer />
                            </span>
                          }
                        />
                      </Popconfirm>
                    )}
                  </Stapel>
                </PaneelZeile>
              </div>
            ))}
          </AnhangVorschauGruppe>
        </Paneel>
        {aufnahme}
      </div>
      <DokumentAnlagenBlaetter anlagen={anlagen} pfad={pfad} uebung={uebung} />
    </>
  );
}

/**
 * Die Druckfassung der Anlagen: je Anlage ein Blatt A4 quer. Auch die Einsatzakte (LLH-1835)
 * setzt sie hinter Befehle und Lageberichte, mit den Anlagen ihres Schnappschusses.
 */
export function DokumentAnlagenBlaetter({
  anlagen,
  pfad,
  uebung,
}: {
  anlagen: readonly DokumentAnlage[];
  pfad: (a: DokumentAnlage) => string;
  uebung: boolean;
}) {
  return (
    <div className="dokument-anlagen-druck">
      {anlagen.map((a) => (
        <section key={a.id} data-lfh="druck-anlage" className="dokument-anlage-blatt">
          <div data-lfh="titelblock">
            <Typography.Title level={2}>
              {anlageName(a)}, Stand <ZeitAnzeige wert={a.stand_at} />
              {/* Das Blatt hat keinen Druckkopf; ohne Marke sähe eine abgetrennte Anlage einer
                  Übung aus wie die eines Realeinsatzes (LLH-1725). */}
              {uebung && <DruckUebung />}
            </Typography.Title>
            <img src={pfad(a)} alt={anlageName(a)} />
          </div>
        </section>
      ))}
    </div>
  );
}
