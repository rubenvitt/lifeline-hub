import { Button, Flex } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { fehlerText } from '../../api/client';
import {
  nimmMaterialStatuswechselZurueck,
  setzeMaterialStatus,
  updateDisposition,
} from '../../api/einsatzMaterial';
import { MATERIAL_BEMERKUNG_MAX } from '../../api/eingabegrenzen';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinsatzMaterial, MaterialStatus } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { BemerkungZelle } from '../../components/BemerkungZelle';
import EinsatzSeite from '../../components/EinsatzSeite';
import { Augenbraue, monoStil, schriftStil, useRollen } from '../../components/instrument';
import { Status } from '../../components/instrument/Status';
import { materialStatusOptionen } from '../../kraefte/materialPosten';
import { materialStatusKurz, ruecknahmeFehlerText } from '../../kraefte/useStatusQuittung';
import { useOnline } from '../../offline/useOnline';
import { materialStatus } from '../../theme/statusFarben';
import { useStehendeQuittung } from './stehendeQuittung';

/** Höhe einer Statusfläche (Entwurf LLH-2298 Board 3): groß genug für den Handschuh. */
const STATUSFLAECHE_HOEHE = 112;

/** Grund gesperrter Statusflächen ohne Netz (Entwurf Board 4). */
export const OHNE_VERBINDUNG = 'Ohne Verbindung nicht änderbar';

/**
 * Status eines Geräts am Gerät (LLH-2536, Entwurf LLH-2298 Board 3 „Gerät: Status setzen“): die
 * Status der Art als große Wahl, der aktuelle gedrückt. Ein Tipp setzt ihn (PATCH nur mit
 * `status`, die Routenliste lässt am Gerät nur `status` und `bemerkung` zu); den ETB-Eintrag
 * schreibt der Server.
 *
 * Die Quittung „Absaugpumpe: einsatzbereit → defekt · Rückgängig“ steht unten STEHEND, solange der
 * Server zurücknimmt (zehn Minuten, `useStehendeQuittung`), nicht als verschwindender Hinweis
 * (vgl. LLH-2325). Ohne Netz sind die Flächen gesperrt („Ohne Verbindung nicht änderbar“): ein
 * Status ist kein Zählwert, ein später nachgereichter Wechsel überschriebe, was die Führung
 * inzwischen weiß. Die Bemerkung wie in der Materialliste (`BemerkungZelle`).
 */
export default function MaterialGeraetStatus({
  em,
  breadcrumb,
  kopfAktion,
}: {
  em: EinsatzMaterial;
  breadcrumb?: ReactNode;
  kopfAktion?: ReactNode;
}) {
  const { geraet } = useAuth();
  const einsatzId = geraet?.einsatz_id ?? em.einsatz_id;
  const { token, rollen } = useRollen();
  const { zeitKurz } = useAnzeigeKonventionen();
  const online = useOnline();
  const qc = useQueryClient();
  const grundId = useId();
  const statusId = useId();
  const { quittung, bisMs, setze, loesche } = useStehendeQuittung(einsatzId, em.id);
  const [fehler, setFehler] = useState<string | null>(null);

  const neuLaden = async () => {
    void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
    await qc.invalidateQueries({ queryKey: einsatzKeys.material(einsatzId) });
  };

  const wechsel = useMutation({
    mutationFn: (status: MaterialStatus) => setzeMaterialStatus(einsatzId, em.id, status),
    onMutate: () => setFehler(null),
    onSuccess: async (antwort) => {
      await neuLaden();
      const beleg = antwort.status_ruecknahme;
      if (beleg) {
        setze({
          emId: em.id,
          name: em.bezeichnung,
          vorher: beleg.vorher_status ?? null,
          neu: beleg.status,
          beleg,
        });
      }
    },
    onError: (e) => {
      setFehler(fehlerText(e, 'Status nicht geändert'));
      void neuLaden();
    },
  });

  const ruecknahme = useMutation({
    mutationFn: () => nimmMaterialStatuswechselZurueck(einsatzId, em.id, quittung!.beleg),
    onMutate: () => setFehler(null),
    onSuccess: async () => {
      loesche();
      await neuLaden();
    },
    onError: (e) => {
      setFehler(ruecknahmeFehlerText(em.bezeichnung, e));
      // Nicht mehr möglich heißt: der Rückweg ist zu, die Quittung geht.
      loesche();
      void neuLaden();
    },
  });

  const gesperrt = !online || wechsel.isPending || ruecknahme.isPending;
  const aktuell = wechsel.isPending ? (wechsel.variables ?? em.status) : em.status;

  return (
    <EinsatzSeite
      titel={em.bezeichnung}
      beschreibung={em.kategorie ?? undefined}
      breadcrumb={breadcrumb}
      aktionen={kopfAktion}
    >
      <Flex vertical gap={token.marginLG} data-lfh="material-geraet-status">
        <section aria-labelledby={statusId}>
          <Flex align="center" gap={token.marginSM} style={{ minHeight: token.controlHeight }}>
            <Augenbraue als="h2" id={statusId}>
              Status
            </Augenbraue>
          </Flex>
          <div
            role="group"
            aria-labelledby={statusId}
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))',
              gap: token.marginSM,
            }}
          >
            {materialStatusOptionen(em.art).map((s) => {
              const gewaehlt = s === aktuell;
              return (
                <Button
                  key={s}
                  data-lfh="material-statusflaeche"
                  aria-pressed={gewaehlt}
                  aria-describedby={!online ? grundId : undefined}
                  disabled={gesperrt}
                  loading={wechsel.isPending && wechsel.variables === s}
                  type={gewaehlt ? 'primary' : 'default'}
                  style={{
                    minHeight: STATUSFLAECHE_HOEHE,
                    height: 'auto',
                    justifyContent: 'flex-start',
                    whiteSpace: 'normal',
                    textAlign: 'start',
                  }}
                  onClick={() => {
                    if (!gewaehlt) wechsel.mutate(s);
                  }}
                >
                  <Status darstellung={materialStatus[s]} />
                </Button>
              );
            })}
          </div>
          {/* Fester Platz: der Grund ohne Netz oder eine Ablehnung verschiebt keine Fläche. */}
          <div
            id={grundId}
            data-lfh="material-status-grund"
            role={fehler ? 'alert' : undefined}
            style={{
              ...schriftStil('textKlein'),
              color: fehler ? rollen.alarm : rollen.text2,
              minHeight: 18,
              marginBlockStart: token.marginXS,
            }}
          >
            {fehler ?? (!online ? OHNE_VERBINDUNG : '')}
          </div>
        </section>

        <section aria-label="Bemerkung">
          <Augenbraue als="h2">Bemerkung</Augenbraue>
          <BemerkungZelle
            wert={em.bemerkung}
            kennung={em.bezeichnung}
            darfSchreiben={online}
            max={MATERIAL_BEMERKUNG_MAX}
            onSpeichern={async (bemerkung, { beimOeffnen }) => {
              await updateDisposition(
                einsatzId,
                em.id,
                { bemerkung },
                { erwartet: { bemerkung: beimOeffnen } },
              );
              await neuLaden();
            }}
          />
        </section>

        {quittung && (
          <div
            data-lfh="material-status-quittung"
            role="status"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: token.marginSM,
              padding: token.paddingSM,
              border: `1px solid ${rollen.linie}`,
              background: rollen.paneel,
            }}
          >
            <span style={{ ...schriftStil('text'), color: rollen.text }}>
              {quittung.name}: {materialStatusKurz(quittung.vorher)} →{' '}
              {materialStatusKurz(quittung.neu)}
            </span>
            <Button
              aria-label={`Rückgängig: ${quittung.name}`}
              loading={ruecknahme.isPending}
              disabled={!online || wechsel.isPending}
              onClick={() => ruecknahme.mutate()}
            >
              Rückgängig
            </Button>
            {bisMs != null && (
              <span style={{ ...schriftStil('textKlein'), color: rollen.text2 }}>
                bis <span style={monoStil('mono')}>{zeitKurz(alsBackendZeit(dayjs(bisMs)))}</span>
              </span>
            )}
          </div>
        )}
      </Flex>
    </EinsatzSeite>
  );
}
