import { useId, useState } from 'react';
import { Alert, App, Button, Spin, Typography, theme } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthContext';
import { ladeBetreuung } from '../api/betreuung';
import { ladeEinsatz } from '../api/einsaetze';
import { angehaltenOhneStand } from '../api/abrufZustand';
import { einsatzKeys } from '../api/queryKeys';
import type { Betreuungsstelle, BelegungsmeldungEingabe } from '../api/types';
import { BelegungMeldenDialog } from '../betreuung/BetreuungDialoge';
import MeldeVerlauf from '../betreuung/MeldeVerlauf';
import { verlaufRuecknahme } from '../betreuung/StellenBlock';
import StelleBelegung from '../betreuung/StelleBelegung';
import { NAMENTLICH_SPERRE, personenZahl } from '../betreuung/betreuungText';
import RegistrierungPaneel from '../betreuung/registrierung/RegistrierungPaneel';
import EinsatzSeite from '../components/EinsatzSeite';
import { gemeinsamerDatenstand } from '../components/Datenstand';
import { Paneel, Segmentleiste, Stapel } from '../components/instrument';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { darfBeantragen, darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { erfasseBelegungOfflineFaehig } from '../offline/schreiben';
import GeraetMeldungen from './GeraetMeldungen';
import { vorgemerktDauer, vorgemerktText } from '../offline/vorgemerktText';

const BEREICH_NAME = {
  belegung: 'Belegung',
  registrierung: 'Registrierung',
  meldungen: 'Meldungen',
} as const;
type Bereich = keyof typeof BEREICH_NAME;
const BEREICHE = Object.keys(BEREICH_NAME) as Bereich[];

function BelegungBereich({
  einsatzId,
  stelle,
  namentlich,
  darfSchreiben,
}: {
  einsatzId: number;
  stelle: Betreuungsstelle;
  namentlich: number | undefined;
  darfSchreiben: boolean;
}) {
  return (
    <Stapel abstand="md">
      <StelleBelegung stelle={stelle} namentlich={namentlich} />
      <Paneel titel="Meldeverlauf" koerperPolster>
        <MeldeVerlauf
          einsatzId={einsatzId}
          art="stelle"
          objektId={stelle.id}
          {...verlaufRuecknahme(stelle, darfSchreiben)}
        />
      </Paneel>
    </Stapel>
  );
}

/**
 * Bereich „Stelle“ der Betreuungsstelle (LFH-1041, Spec `funktionsansichten`): Belegung der eigenen
 * Stelle in Zahlen mit Meldeverlauf und „Belegung melden“, die Registrierung der eigenen Stelle
 * (LLH-1612, derselbe Baustein wie an der Detailseite; der Server lässt nur die eigene Stelle zu),
 * dazu Meldungen an die Einsatzleitung. An einer namentlich geführten Stelle ist „Belegung melden“
 * gesperrt mit Grund: die Belegung kommt aus der Registrierung.
 * Stammdaten und Status der Stelle bleiben bei der Einsatzleitung. Die Mengenmeldung ist führend;
 * „davon namentlich“ zählt nur die hier Aufgenommenen.
 */
export default function GeraetBetreuungsstellePage() {
  const { token } = theme.useToken();
  const { geraet, benutzer } = useAuth();
  const einsatzId = geraet?.einsatz_id ?? 0;
  const stelleId = geraet?.stelle_id ?? null;
  const qc = useQueryClient();
  const { message } = App.useApp();
  const [bereich, setBereich] = useState<Bereich>('belegung');
  const [meldenOffen, setMeldenOffen] = useState(false);
  const feld = useId();
  const meldenGrundId = useId();

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: geraet != null,
  });
  const betreuungQuery = useQuery({
    queryKey: einsatzKeys.betreuung(einsatzId),
    queryFn: () => ladeBetreuung(einsatzId),
    enabled: geraet != null,
  });
  const stelle = betreuungQuery.data?.stellen.find((s) => s.id === stelleId);
  const namentlich = betreuungQuery.data?.namentlich
    ? (betreuungQuery.data.namentlich.find((n) => n.stelle_id === stelleId)?.anzahl ?? 0)
    : undefined;
  const darfSchreiben = darfImEinsatzSchreiben(einsatzQuery.data, 'betreuung');
  // Belegung, Registrierung, Abmeldung und Meldung: am Spiegel ein Antrag (LLH-1492, D13).
  const darfErfassen = darfBeantragen(einsatzQuery.data, 'betreuung');
  const personenFrei = betreuungQuery.data?.namentlich != null;
  const namentlichGefuehrt = stelle?.belegungsart === 'namentlich';

  const belegungMut = useMutation({
    // Die Funktion merkt ohne Netz selbst vor; TanStacks Vorgabe hielte die Mutation an
    // (LFH-705, design.md D6).
    networkMode: 'always',
    mutationFn: ({ ziel, body }: { ziel: Betreuungsstelle; body: BelegungsmeldungEingabe }) => {
      if (!benutzer) throw new Error('Nicht angemeldet');
      return erfasseBelegungOfflineFaehig(benutzer.id, einsatzId, ziel, body);
    },
    onSuccess: (ergebnis, { ziel, body }) => {
      if (ergebnis.zustand === 'vorgemerkt') {
        message.warning(
          vorgemerktText(ergebnis.grund, `Belegungsmeldung ${ziel.bezeichnung}`),
          vorgemerktDauer(ergebnis.grund),
        );
        return;
      }
      if (ergebnis.zustand === 'beantragt') {
        message.info(`Beantragt: Belegungsmeldung ${ziel.bezeichnung}`);
        return;
      }
      void qc.invalidateQueries({ queryKey: einsatzKeys.betreuung(einsatzId) });
      message.success(`Belegung gemeldet: ${personenZahl(body.belegt)} untergebracht`);
    },
  });

  return (
    <EinsatzSeite
      titel="Stelle"
      meta={stelle?.bezeichnung ?? geraet?.stelle ?? undefined}
      dataUpdatedAt={gemeinsamerDatenstand(
        einsatzQuery.dataUpdatedAt,
        betreuungQuery.dataUpdatedAt,
      )}
      aktionen={
        darfErfassen &&
        stelle &&
        stelle.status !== 'geschlossen' && (
          <>
            <Button
              type="primary"
              disabled={namentlichGefuehrt}
              aria-describedby={namentlichGefuehrt ? meldenGrundId : undefined}
              onClick={() => setMeldenOffen(true)}
            >
              Belegung melden
            </Button>
            {/* Der Grund steht sichtbar daneben (LFH-1078). */}
            {namentlichGefuehrt && (
              <Typography.Text id={meldenGrundId} type="secondary">
                {NAMENTLICH_SPERRE}
              </Typography.Text>
            )}
          </>
        )
      }
    >
      {/* Ohne Netz angehalten ist die Stelle nicht geladen, nicht „nicht mehr vorhanden“
          (LLH-2376). */}
      {betreuungQuery.isError || angehaltenOhneStand(betreuungQuery) ? (
        <Alert type="error" showIcon title="Stelle konnte nicht geladen werden" />
      ) : betreuungQuery.isLoading ? (
        <Spin />
      ) : !stelle ? (
        <Alert type="warning" showIcon title="Stelle nicht mehr vorhanden" />
      ) : (
        <>
          <Segmentleiste
            rolle="tablist"
            beschriftung="Belegung, Registrierung und Meldungen"
            wert={bereich}
            onWechsel={setBereich}
            optionen={BEREICHE.map((b) => ({ wert: b, label: BEREICH_NAME[b], steuert: feld }))}
            style={{ marginBottom: token.margin }}
          />
          <div role="tabpanel" id={feld} aria-label={BEREICH_NAME[bereich]}>
            {bereich === 'belegung' ? (
              <BelegungBereich
                einsatzId={einsatzId}
                stelle={stelle}
                namentlich={namentlich}
                darfSchreiben={darfSchreiben}
              />
            ) : bereich === 'registrierung' ? (
              <RegistrierungPaneel
                einsatzId={einsatzId}
                stelle={stelle}
                personenFrei={personenFrei}
                darfSchreiben={darfErfassen}
                rechteGrund={
                  einsatzQuery.data ? einsatzRechteGrund(einsatzQuery.data, 'betreuung') : undefined
                }
              />
            ) : (
              <GeraetMeldungen
                einsatzId={einsatzId}
                absender={[stelle.bezeichnung, geraet?.bezeichnung].filter(Boolean).join(' · ')}
                schreibgeschuetzt={!darfErfassen}
              />
            )}
          </div>
          {meldenOffen && (
            <BelegungMeldenDialog
              stelle={stelle}
              laeuft={belegungMut.isPending}
              fehler={belegungMut.error}
              onErfassen={(body) => belegungMut.mutateAsync({ ziel: stelle, body })}
              onSchliessen={() => setMeldenOffen(false)}
            />
          )}
        </>
      )}
    </EinsatzSeite>
  );
}
