import { App, Button, Popconfirm } from 'antd';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { einsatzKeys } from '../../api/queryKeys';
import { ApiError } from '../../api/client';
import { eingangDateiPfad, verwirfEingang } from '../../api/dokumentEingang';
import type { DocumentInboxItem } from '../../api/types';
import {
  Knopfreihe,
  MetaZeile,
  Paneel,
  PaneelZeile,
  Stapel,
  Textstufe,
  useRollen,
} from '../../components/instrument';
import ZeitAnzeige from '../../anzeige/ZeitAnzeige';
import DownloadAnker from '../../components/DownloadAnker';
import { ZeilenFehler } from '../../components/SpeicherHinweis';
import { useZeilenFehler } from '../../components/useZeilenFehler';
import DokumentAblegenModal from '../DokumentAblegenModal';
import { eingangHerkunft } from './herkunft';

/**
 * Der Dokumenten-Eingang für Einsatzleitung und Führungspersonal (LLH-2292, Spec „Oberfläche“):
 * über der Dokumentenliste, nur solange offene Eingänge liegen (Muster `MeldungVorschlaege`).
 * „Übernehmen“ öffnet den Ablege-Dialog vorbefüllt und schickt `accept`; „Verwerfen“ fragt nach,
 * denn ein verworfener Eingang lässt sich nicht mehr übernehmen.
 */
export default function EingangFlaeche({
  einsatzId,
  eingaenge,
}: {
  einsatzId: number;
  /** Die offenen Eingänge, älteste zuerst. */
  eingaenge: readonly DocumentInboxItem[];
}) {
  const { token } = useRollen();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [uebernahme, setUebernahme] = useState<DocumentInboxItem | null>(null);

  const zeilenFehler = useZeilenFehler<number>();
  const verwerfen = useMutation({
    mutationFn: (eingangId: number) => verwirfEingang(einsatzId, eingangId),
    onMutate: (eingangId) => zeilenFehler.beginne(eingangId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.dokumentEingang(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
      message.success('Eingang verworfen');
    },
    onError: (e, eingangId) => {
      zeilenFehler.melde(eingangId, e, 'Verwerfen fehlgeschlagen');
      if (e instanceof ApiError && e.status === 409)
        void qc.invalidateQueries({ queryKey: einsatzKeys.dokumentEingang(einsatzId) });
    },
  });

  return (
    <>
      {eingaenge.length > 0 && (
        <Paneel titel={`Eingang (${eingaenge.length})`} style={{ marginBottom: token.margin }}>
          {eingaenge.map((e) => {
            const grund = zeilenFehler.grund(e.id);
            const herkunft = eingangHerkunft(e);
            const dateiname = e.file_name ?? 'Datei';
            return (
              <PaneelZeile key={e.id}>
                <Stapel abstand="xs">
                  <MetaZeile>
                    <MetaZeile.Teil mono>
                      <ZeitAnzeige wert={e.received_at} rolle="kurz" />
                    </MetaZeile.Teil>
                    <MetaZeile.Teil>{herkunft}</MetaZeile.Teil>
                  </MetaZeile>
                  <DownloadAnker
                    href={eingangDateiPfad(einsatzId, e.id)}
                    dateiname={dateiname}
                    groesse={e.size ?? undefined}
                    mime={e.mime}
                    vorschauKennung={`Eingang von ${herkunft}`}
                    zugaenglicherName={`${dateiname}, Eingang von ${herkunft}, herunterladen`}
                  />
                  {e.note && <Textstufe als="div">{e.note}</Textstufe>}
                  {grund && <ZeilenFehler fehler={grund.fehler} fallback={grund.fallback} />}
                  <Knopfreihe aria-label={`Eingang von ${herkunft}`}>
                    <Button type="primary" onClick={() => setUebernahme(e)}>
                      Übernehmen
                    </Button>
                    <Popconfirm
                      title="Eingang verwerfen?"
                      description="Er lässt sich danach nicht mehr übernehmen."
                      okText="Verwerfen"
                      cancelText="Abbrechen"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => verwerfen.mutate(e.id)}
                    >
                      <Button danger loading={verwerfen.isPending && verwerfen.variables === e.id}>
                        Verwerfen
                      </Button>
                    </Popconfirm>
                  </Knopfreihe>
                </Stapel>
              </PaneelZeile>
            );
          })}
        </Paneel>
      )}
      {uebernahme && (
        <DokumentAblegenModal
          key={uebernahme.id}
          einsatzId={einsatzId}
          offen
          ausEingang={uebernahme}
          onSchliessen={() => setUebernahme(null)}
        />
      )}
    </>
  );
}
