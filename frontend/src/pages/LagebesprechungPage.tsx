import { App, Breadcrumb, Button, Flex } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { abrufZustand, isNichtGeladen, type AbrufZustand } from '../api/abrufZustand';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { fetchLagebesprechungStand } from '../api/lagebesprechung';
import type { EinsatzAnzeige, LagebesprechungStand } from '../api/types';
import { einsatzKeys } from '../api/queryKeys';
import { useFehlerOhneDaten } from '../api/useFehlerOhneDaten';
import EinsatzSeite from '../components/EinsatzSeite';
import { useViewport } from '../components/useViewport';
import { IconPfeileAuswaerts } from '../icons';
import { Paneel } from '../components/instrument';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { RechteHinweis } from '../components/SpeicherHinweis';
import { SeitenFehler } from '../components/SeitenZustand';
import { modulName } from '../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import LagebesprechungGrossbild, {
  type TerminAbruf,
} from '../lagebesprechung/LagebesprechungGrossbild';
import LagebesprechungHistorie from '../lagebesprechung/LagebesprechungHistorie';
import { useVorbereitung } from '../lagebesprechung/useVorbereitung';
import LagebesprechungModal from '../lagebesprechung/LagebesprechungModal';
import TerminPaneel from '../lagebesprechung/TerminPaneel';
import VorbereitungPaneel from '../lagebesprechung/VorbereitungPaneel';
import { zeigeAbschlussToast } from '../lagebesprechung/abschlussToast';
import { useLinkAuftrag } from '../routing/useLinkAuftrag';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';

/**
 * Modul „Lagebesprechung“ (LLH-1111): Termin, Vorbereitung, Abschluss und Verlauf an einem Ort,
 * mit eigener Freigabe und unabhängig vom Stab (Spec `lagebesprechung`, design.md D7).
 *
 * Drei Paneele: „Termin“ (nächster Termin groß mit Zustand, Schnellwahl), „Vorbereitung“ (LFH-550,
 * derselbe Lagestand wie im Dashboard) und „Verlauf“ (alle Besprechungen, neueste zuerst).
 *
 * Der Kopf trägt genau eine Primäraktion „Lagebesprechung abschließen“. Sie öffnet ein Modal;
 * ohne Schreibrecht steht sie gesperrt da, und `neueZeile` der Kommandopalette trägt denselben
 * Riegel.
 *
 * Live: das Ereignis `lagebesprechung` invalidiert Stand und Verlauf, `einsatz` den Stand mit dem
 * Kopf (eine Terminwahrheit, LFH-555).
 */
export default function LagebesprechungPage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const neuAuftrag = useLinkAuftrag();
  const [isAbschlussOffen, setIsAbschlussOffen] = useState(false);
  // Großbild (LLH-1747, Spec `grossbild-ansicht`): nur im React-State, für jede Person, die die
  // Seite sehen darf; die Seite bleibt darunter stehen.
  const [isGrossbild, setIsGrossbild] = useState(false);
  const { abBreite } = useViewport();

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const standQuery = useQuery({
    queryKey: einsatzKeys.lagebesprechung(einsatzId),
    queryFn: () => fetchLagebesprechungStand(einsatzId),
  });
  // Vor den frühen Returns (Hook-Reihenfolge). Der Fehler ohne Stand bleibt stehen, solange ein
  // neuer Versuch läuft (LLH-1581).
  const standFehler = useFehlerOhneDaten(standQuery);
  // Modul-Freigaben vom Server (LFH-669): Rechteweiche der Vorbereitung und ihre Übernahme.
  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
  });

  // Vor den frühen Returns (Hook-Reihenfolge): der `?neu=1`-Leser darunter braucht das Recht, bevor
  // der Einsatz sicher geladen ist. `darfImEinsatzSchreiben` liefert für `undefined` false.
  const darfSchreiben = darfImEinsatzSchreiben(einsatzQuery.data, 'lagebesprechung');
  const hasStand = standQuery.data != null;
  // Ohne Stand fehlte der bestehende Termin zur Vorbelegung — ein unverändertes Absenden schickte
  // `naechste_at: null` und löschte ihn.
  const canAbschliessen = darfSchreiben && hasStand;
  const openAbschluss = useCallback(() => setIsAbschlussOffen(true), []);

  // Fällt das Recht (oder der Stand) bei offener Maske weg, hängt der Render sie aus — der Merker
  // bliebe aber stehen, und kämen die Rechte zurück, stünde die Maske ungefragt wieder auf.
  useEffect(() => {
    if (isAbschlussOffen && !canAbschliessen) setIsAbschlussOffen(false);
  }, [isAbschlussOffen, canAbschliessen]);

  // Schnellaktion: ?neu=1 öffnet den Abschluss (Kommandopalette). Das Literal
  // `searchParams.get('neu')` muss in dieser Datei stehen: `schnellaktionen.guard.test.ts` ordnet
  // den Leser über den Dateinamen dem Modul zu. Warten, bis Einsatz und Stand geladen sind;
  // Parameter immer räumen (apply-then-clean), die Maske nur mit Schreibrecht und Stand öffnen.
  // Einmal je Verlaufseintrag (`useLinkAuftrag`, LLH-1530): Bis der Router die Räumung committet,
  // steht `?neu=1` noch in `searchParams`, und ein neuer Stand öffnete die geschlossene Maske sonst
  // ein zweites Mal.
  useEffect(() => {
    if (searchParams.get('neu') !== '1') return;
    if (neuAuftrag.verbraucht()) return;
    if (einsatzQuery.isLoading || standQuery.isLoading) return;
    if (darfSchreiben && hasStand) setIsAbschlussOffen(true);
    neuAuftrag.raeume('neu');
  }, [
    searchParams,
    neuAuftrag,
    einsatzQuery.isLoading,
    standQuery.isLoading,
    darfSchreiben,
    hasStand,
  ]);

  if (einsatzQuery.isLoading) return <ModulGerippeSeite modulKey="lagebesprechung" />;
  if (!einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        ursache={einsatzQuery.error}
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }
  const einsatz = einsatzQuery.data;
  const anzahl = standQuery.data?.anzahl_lagebesprechungen;

  return (
    <EinsatzSeite
      dataUpdatedAt={standQuery.dataUpdatedAt}
      titel={modulName('lagebesprechung')}
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            { title: modulName('lagebesprechung') },
          ]}
        />
      }
      // Gesperrt statt versteckt: der Hinweis darunter nennt den Grund.
      aktionen={(haupt) =>
        (haupt || abBreite('md')) && (
          <Flex gap="small" wrap>
            {abBreite('md') && (
              <Button icon={<IconPfeileAuswaerts />} onClick={() => setIsGrossbild(true)}>
                Großbild
              </Button>
            )}
            {haupt}
          </Flex>
        )
      }
      haupt={
        <Button type="primary" disabled={!canAbschliessen} onClick={openAbschluss}>
          Lagebesprechung abschließen
        </Button>
      }
      isHauptImKopf={!darfSchreiben}
      // Derselbe Riegel wie am Knopf — die Palette ist ein zweiter Weg auf dieselbe Aktion.
      neueZeile={canAbschliessen ? openAbschluss : undefined}
      hinweis={
        !darfSchreiben && (
          <RechteHinweis sichtbar text={einsatzRechteGrund(einsatz, 'lagebesprechung')} />
        )
      }
    >
      {standFehler.gescheitert ? (
        <SeitenFehler
          text="Stand der Lagebesprechung konnte nicht geladen werden"
          ursache={standFehler.fehler}
          laedt={standFehler.laedt}
          onWiederholen={() => void standQuery.refetch()}
        />
      ) : (
        <TerminPaneel
          einsatzId={einsatzId}
          stand={standQuery.data}
          zustand={standQuery.isLoading ? 'laden' : isNichtGeladen(standQuery) ? 'fehler' : 'daten'}
          darfSchreiben={darfSchreiben}
        />
      )}

      <VorbereitungPaneel
        einsatzId={einsatzId}
        einsatz={einsatz}
        freigaben={freigabenQuery.data}
        besprechung={standQuery.data}
        besprechungZustand={abrufZustand(standQuery)}
        besprechungStand={standQuery.dataUpdatedAt}
      />

      <Paneel
        titel="Verlauf"
        meta={anzahl != null ? `${anzahl} abgeschlossen` : undefined}
        koerperPolster
      >
        <LagebesprechungHistorie einsatzId={einsatzId} />
      </Paneel>

      {/* Montiert = offen: die Maske friert Vorbelegung und Basis beim Montieren ein, und jede
          Öffnung hat eine frische Mutation ohne alten Fehler. Der Toast nimmt das `navigate`
          dieser Seite — `<AntApp>` liegt außerhalb des Routers. */}
      {isGrossbild && (
        <GrossbildAnsicht
          einsatzId={einsatzId}
          einsatz={einsatz}
          stand={standQuery.data}
          // `abrufZustand`, nicht `isLoading`: eine ohne Netz pausierte Abfrage ist nicht `isLoading`
          // und stünde sonst als „0 abgeschlossen“ da (Review vor dem PR).
          standAbruf={
            standQuery.data == null && standQuery.fetchStatus === 'paused'
              ? 'ohne-netz'
              : abrufZustand(standQuery)
          }
          besprechungZustand={abrufZustand(standQuery)}
          besprechungStand={standQuery.dataUpdatedAt}
          onVerlassen={() => setIsGrossbild(false)}
        />
      )}

      {isAbschlussOffen && darfSchreiben && standQuery.data && (
        <LagebesprechungModal
          einsatzId={einsatzId}
          stand={standQuery.data}
          onAbgeschlossen={(eigene) =>
            zeigeAbschlussToast(message, { einsatzId, eigene, navigate })
          }
          onSchliessen={() => setIsAbschlussOffen(false)}
        />
      )}
    </EinsatzSeite>
  );
}

/**
 * Das Großbild mit seinen Vorbereitungszeilen: `useVorbereitung` läuft nur, solange es offen ist,
 * und teilt sich die Abfragen mit dem Paneel „Vorbereitung“ darunter.
 */
function GrossbildAnsicht({
  einsatzId,
  einsatz,
  stand,
  standAbruf,
  besprechungZustand,
  besprechungStand,
  onVerlassen,
}: {
  einsatzId: number;
  einsatz: EinsatzAnzeige;
  stand: LagebesprechungStand | undefined;
  standAbruf: TerminAbruf;
  besprechungZustand: AbrufZustand;
  besprechungStand: number;
  onVerlassen: () => void;
}) {
  const vorbereitung = useVorbereitung({
    einsatzId,
    besprechung: stand,
    besprechungZustand,
    besprechungStand,
  });
  return (
    <LagebesprechungGrossbild
      einsatz={einsatz}
      stand={stand}
      standAbruf={standAbruf}
      vorbereitung={vorbereitung}
      onVerlassen={onVerlassen}
    />
  );
}
