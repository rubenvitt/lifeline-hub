import { isNichtGeladen } from '../api/abrufZustand';
import { Alert, Button, Flex, Modal } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import HelferListe from '../abloesung/schichtplan/HelferListe';
import { ApiError } from '../api/client';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { tagUndUhrzeit } from '../anzeige/zeitDarstellung';
import {
  updatePlanungHelfer,
  loadPlanung,
  createPlanungHelfer,
  deletePlanung,
  deletePlanungHelfer,
  loadPlanungMappe,
} from '../api/planungen';
import { globalKeys } from '../api/queryKeys';
import AdminPage from '../components/AdminPage';
import { Segmentleiste, useRollen } from '../components/instrument';
import { MenueAusloeser } from '../components/MenueAusloeser';
import { OffeneBearbeitungProvider } from '../components/offeneBearbeitung';
import { SeitenFehler, SeitenLeer, SeitenSkeleton } from '../components/SeitenZustand';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import {
  parsePlanungReiter,
  einsatzPfad,
  parseRouteId,
  planungDruckPfad,
  planungKartePfad,
  planungenPfad,
  type PlanungReiter,
} from '../routing/deeplinks';
import PlanungAblauf from './PlanungAblauf';
import PlanungKopf from './PlanungKopf';
import PlanungPostenListe from './PlanungPostenListe';
import PlanungSchichtplan from './PlanungSchichtplan';
import { useAusgabeNebenwege } from '../abloesung/schichtplan/ausgabe/useSchichtplanAusgabe';
import { mappeDateiname } from '../abloesung/schichtplan/ausgabe/mappeDateiname';
import { NebenwegeImKopf, useNebenwegeImMenue } from '../components/EinsatzSeite';
import PlanungKopieDialog from './PlanungKopieDialog';
import PlanungUebernahmeDialog from './PlanungUebernahmeDialog';
import { ListenRueckweg } from '../components/ListenRueckweg';

/** Name der Reiterfläche je Reiter, ohne die Zahl im Wortlaut des Reiters. */
const REITER_NAME: Record<PlanungReiter, string> = {
  plan: 'Plan',
  posten: 'Posten',
  helfer: 'Helfer',
  ablauf: 'Ablauf',
};

/**
 * Eine Planung ohne Einsatz (LLH-1586, Spec `vorplanung`): der Kopf wird in der Ansicht
 * bearbeitet, darunter die Reiter „Plan“, „Posten“, „Helfer“ (Abstimmung 08.11.2026) und „Ablauf“
 * mit den Programmpunkten (LLH-1583). Der
 * Reiter steht als `?reiter=` in der Adresse, ohne Verlaufsschritt. „Planung löschen“ liegt im
 * Menü des Kopfs und fragt einmal nach. Live kommt die Planung über das Org-Ereignis `planung`.
 * „In Einsatz übernehmen“ (LLH-1587) öffnet den Dialog mit Vorschau; danach ist die Planung
 * schreibgeschützt und nennt oben, wann und in welchen Einsatz sie ging.
 */
export default function PlanungPage() {
  const { planungId: roh } = useParams();
  const planungId = parseRouteId(roh);
  const [params, setParams] = useSearchParams();
  const reiter = parsePlanungReiter(params);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { token } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const [loeschenOffen, setLoeschenOffen] = useState(false);
  const [isUebernahmeOpen, setUebernahmeOpen] = useState(false);
  const [isKopieOpen, setKopieOpen] = useState(false);
  const reiterflaecheId = useId();
  // Unter md und in den Stufen 48 / 72 stehen die Ausgabewege im Menü der Planung (LLH-1786).
  const nebenwegeImMenue = useNebenwegeImMenue();

  const query = useQuery({
    queryKey: globalKeys.planung(planungId ?? 0),
    queryFn: () => loadPlanung(planungId as number),
    enabled: planungId != null,
  });
  const loeschenMut = useMutation({
    mutationFn: () => deletePlanung(planungId as number),
    onSuccess: () => {
      setLoeschenOffen(false);
      qc.removeQueries({ queryKey: globalKeys.planung(planungId as number) });
      void qc.invalidateQueries({ queryKey: globalKeys.planungen(), exact: true });
      void navigate(planungenPfad());
    },
  });

  const waehleReiter = (r: string) => {
    const neu = new URLSearchParams(params);
    if (r === 'plan') neu.delete('reiter');
    else neu.set('reiter', r);
    setParams(neu, { replace: true });
  };

  const planung = query.data;
  // Ausgabe wie im Einsatz (LLH-1593) im Seitenkopf, solange der Reiter „Plan“ steht (LLH-1836).
  // Wer die Planung lesen darf, sieht auch das Personal; „Excel“ ist deshalb nie gesperrt.
  const ausgabe = useAusgabeNebenwege({
    druckPfad: planungDruckPfad(planungId ?? 0),
    schluessel: `planung-${planungId}`,
    ladeMappe: (schreibweise) => loadPlanungMappe(planungId as number, schreibweise),
    dateiname: () => mappeDateiname(planung?.kopf.bezeichnung ?? '', `planung-${planungId}`),
    personalFrei: true,
  });
  const pfad = [
    { title: <ListenRueckweg to={planungenPfad()}>Planungen</ListenRueckweg> },
    { title: planung?.kopf.bezeichnung ?? 'Planung' },
  ];

  if (planungId == null || (query.error instanceof ApiError && query.error.status === 404)) {
    return (
      <AdminPage titel="Planung" pfad={pfad}>
        <SeitenLeer titel="Diese Planung gibt es nicht" />
      </AdminPage>
    );
  }
  if (!planung) {
    return (
      <AdminPage titel="Planung" pfad={pfad}>
        {isNichtGeladen(query) ? (
          <SeitenFehler
            text="Planung konnte nicht geladen werden"
            ursache={query.error}
            onWiederholen={() => void query.refetch()}
          />
        ) : (
          <SeitenSkeleton />
        )}
      </AdminPage>
    );
  }

  // Übernommen (LLH-1587): nur noch lesen und löschen.
  const uebernahme = planung.kopf.uebernahme;
  const readOnly = uebernahme != null;
  // Ausgabewege nur beim Reiter „Plan“ (LLH-1836).
  const ausgabeWege = reiter === 'plan' ? ausgabe.nebenwege : [];
  const reiterInhalt: Record<PlanungReiter, ReactNode> = {
    plan: (
      <PlanungSchichtplan planung={planung} readOnly={readOnly} ausgabeFehler={ausgabe.fehler} />
    ),
    posten: <PlanungPostenListe planung={planung} readOnly={readOnly} />,
    helfer: (
      <HelferListe
        dataLfh="planung-helfer"
        helfer={planung.helfer}
        bloecke={planung.bloecke}
        readOnly={readOnly}
        api={{
          create: (body) => createPlanungHelfer(planung.kopf.id, body),
          update: (helferId, body) => updatePlanungHelfer(planung.kopf.id, helferId, body),
          delete: (helferId) => deletePlanungHelfer(planung.kopf.id, helferId),
        }}
        cache={{
          invalidate: () => qc.invalidateQueries({ queryKey: globalKeys.planung(planung.kopf.id) }),
        }}
      />
    ),
    ablauf: <PlanungAblauf planung={planung} readOnly={readOnly} />,
  };

  return (
    <AdminPage
      titel={planung.kopf.bezeichnung}
      pfad={pfad}
      aktionen={
        <Flex gap={token.marginSM} align="center">
          {/* In `kompakt` ab `md` als Knöpfe; sonst im Menü der Planung, kein zweiter Auslöser
              (LLH-1836): `NebenwegeImKopf` bündelte dort mit demselben Namen ein zweites Menü. */}
          {!nebenwegeImMenue && (
            <NebenwegeImKopf
              name={`Aktionen zu ${planung.kopf.bezeichnung}`}
              eintraege={ausgabeWege}
            />
          )}
          {/* Karte der Planung (LLH-2582): auch nach der Übernahme, dann nur lesend. */}
          <Button onClick={() => void navigate(planungKartePfad(planung.kopf.id))}>Karte</Button>
          {!readOnly && (
            <Button type="primary" onClick={() => setUebernahmeOpen(true)}>
              In Einsatz übernehmen
            </Button>
          )}
          <MenueAusloeser<string>
            eintraege={[
              ...(nebenwegeImMenue
                ? ausgabeWege.map((w) =>
                    w.laeuft
                      ? { key: w.key, label: `${w.label} (läuft …)`, gesperrt: true as const }
                      : {
                          key: w.key,
                          label: w.label,
                          ...(w.gesperrt ? { gesperrt: w.gesperrt } : {}),
                        },
                  )
                : []),
              // Auch nach der Übernahme (LLH-2299): Rückweg nach der Übernahme in den falschen Einsatz.
              { key: 'kopieren', label: 'Als Kopie anlegen' },
              { key: 'loeschen', label: 'Planung löschen', gefahr: true },
            ]}
            zugaenglicherName={`Aktionen zu ${planung.kopf.bezeichnung}`}
            laeuft={loeschenMut.isPending}
            onWahl={(key) => {
              if (key === 'kopieren') {
                setKopieOpen(true);
                return;
              }
              if (key !== 'loeschen') {
                ausgabeWege.find((w) => w.key === key)?.onWahl();
                return;
              }
              loeschenMut.reset();
              setLoeschenOffen(true);
            }}
          />
        </Flex>
      }
    >
      {uebernahme && (
        <Alert
          type="info"
          showIcon
          data-lfh="planung-uebernommen"
          style={{ marginBottom: token.margin }}
          title={
            <>
              Am {tagUndUhrzeit(uebernahme.at, konventionen)} in Einsatz{' '}
              <Link to={einsatzPfad(uebernahme.einsatz_id)}>
                {uebernahme.einsatznummer ?? uebernahme.einsatz_id}
              </Link>{' '}
              übernommen
            </>
          }
          description="Schreibgeschützt · Soll, Ist, Offen und Konflikte vom Stand der Übernahme"
        />
      )}
      {/* Eine offene Bearbeitung je Seite: der Kopf sperrt, solange er offen ist, nichts anderes
          in Dialogen; der Merker schützt vor dem Verlassen mit Ungespeichertem. */}
      <OffeneBearbeitungProvider aktiv>
        <div style={{ marginBottom: token.margin }}>
          <PlanungKopf
            planung={planung}
            readOnly={readOnly}
            onNeuLaden={() => void query.refetch()}
          />
        </div>
        {/* Fläche umschalten: Segmentleiste als Reiter (Spec `bedien-umschalten`). Nur die aktive
            Fläche steht im Baum, wie vorher mit `destroyOnHidden`. */}
        <Segmentleiste<PlanungReiter>
          rolle="tablist"
          beschriftung="Bereiche der Planung"
          wert={reiter}
          onWechsel={waehleReiter}
          optionen={[
            { wert: 'plan', label: 'Plan', steuert: reiterflaecheId },
            {
              wert: 'posten',
              label: `Posten · ${planung.posten.length}`,
              steuert: reiterflaecheId,
            },
            {
              wert: 'helfer',
              label: `Helfer · ${planung.helfer.length}`,
              steuert: reiterflaecheId,
            },
            {
              wert: 'ablauf',
              label: `Ablauf · ${planung.programmpunkte.length}`,
              steuert: reiterflaecheId,
            },
          ]}
          style={{ marginBottom: token.margin }}
        />
        <div role="tabpanel" id={reiterflaecheId} aria-label={REITER_NAME[reiter]}>
          {reiterInhalt[reiter]}
        </div>
      </OffeneBearbeitungProvider>
      {isUebernahmeOpen && (
        <PlanungUebernahmeDialog planung={planung} onClose={() => setUebernahmeOpen(false)} />
      )}
      {isKopieOpen && <PlanungKopieDialog planung={planung} onClose={() => setKopieOpen(false)} />}
      <Modal
        open={loeschenOffen}
        title={`${planung.kopf.bezeichnung} löschen?`}
        okText="Planung löschen"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: loeschenMut.isPending }}
        onOk={() => loeschenMut.mutate()}
        onCancel={() => setLoeschenOffen(false)}
        destroyOnHidden
      >
        <p style={{ margin: 0 }}>Posten, Blöcke, Helfer und Ablauf werden mitgelöscht.</p>
        {loeschenMut.error != null && (
          <SpeicherFehler fehler={loeschenMut.error} titel="Planung nicht gelöscht" />
        )}
      </Modal>
    </AdminPage>
  );
}
