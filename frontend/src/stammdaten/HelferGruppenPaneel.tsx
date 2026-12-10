import { useState } from 'react';
import { Button, Input, Modal, Popconfirm } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Liste, ListenEintrag, ListenEintragMeta } from '../components/Liste';
import { MetaZeile, Paneel, Stapel, Textstufe } from '../components/instrument';
import { SeitenFehler } from '../components/SeitenZustand';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { createHelferGruppe, deleteHelferGruppe, renameHelferGruppe } from '../api/helferAlarm';
import { globalKeys } from '../api/queryKeys';
import type { HelferGruppe } from '../api/types';
import type { useHelferGruppen } from './useHelferGeraete';

/** Höchstlänge eines Gruppennamens, wie am Server (`helfer::gruppe::NAME_MAX`). */
export const GRUPPE_NAME_MAX = 100;

/**
 * Paneel „Gruppen“ der Seite Helfergeräte (LLH-2567, ADR-0176): Gruppen anlegen, umbenennen,
 * löschen. Alarmiert wird je Gruppe; ein Gerät ohne Gruppe wird nie alarmiert. Löschen nimmt die
 * Gruppe nur von den Geräten, die Geräte bleiben freigeschaltet.
 */
export default function HelferGruppenPaneel({
  abfrage,
}: {
  abfrage: ReturnType<typeof useHelferGruppen>;
}) {
  const qc = useQueryClient();
  const [neu, setNeu] = useState('');
  const [umbenennen, setUmbenennen] = useState<{ gruppe: HelferGruppe; name: string } | null>(null);
  const neuLaden = () => void qc.invalidateQueries({ queryKey: globalKeys.helferGruppen() });

  const anlegen = useMutation({
    mutationFn: (name: string) => createHelferGruppe(name),
    onSuccess: () => {
      setNeu('');
      neuLaden();
    },
  });
  const umbenannt = useMutation({
    mutationFn: (v: { id: number; name: string }) => renameHelferGruppe(v.id, v.name),
    onSuccess: () => {
      setUmbenennen(null);
      neuLaden();
    },
  });
  const loeschen = useMutation({
    mutationFn: (id: number) => deleteHelferGruppe(id),
    onSuccess: () => {
      neuLaden();
      // Die Geräte verlieren die Gruppe; ihre Spalte „Gruppen“ liest die Liste neu.
      void qc.invalidateQueries({ queryKey: globalKeys.helferGeraete() });
    },
  });

  const gruppen = abfrage.data ?? [];
  const name = neu.trim();

  return (
    <Paneel titel="Gruppen" meta={gruppen.length || undefined} koerperPolster>
      <Stapel abstand="md">
        <Textstufe als="p" stufe="textKlein" ton="schwach">
          Alarmiert wird je Gruppe. Ein Gerät ohne Gruppe wird nie alarmiert.
        </Textstufe>
        {abfrage.isError ? (
          <SeitenFehler
            text="Gruppen nicht ladbar"
            ursache={abfrage.error}
            onWiederholen={() => void abfrage.refetch()}
          />
        ) : (
          gruppen.length > 0 && (
            <Liste<HelferGruppe>
              bordered
              size="small"
              dataSource={gruppen}
              rowKey={(g) => g.id}
              renderItem={(g) => (
                <ListenEintrag
                  actions={[
                    <Button
                      key="umbenennen"
                      size="small"
                      onClick={() => setUmbenennen({ gruppe: g, name: g.name })}
                    >
                      Umbenennen …
                    </Button>,
                    <Popconfirm
                      key="loeschen"
                      title={`Gruppe ${g.name} löschen?`}
                      description="Die Geräte bleiben freigeschaltet, nur ohne diese Gruppe."
                      okText="Löschen"
                      cancelText="Abbrechen"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => loeschen.mutate(g.id)}
                    >
                      <Button
                        size="small"
                        danger
                        loading={loeschen.isPending && loeschen.variables === g.id}
                      >
                        Löschen …
                      </Button>
                    </Popconfirm>,
                  ]}
                >
                  <ListenEintragMeta
                    title={<span data-lfh="helfer-gruppe-name">{g.name}</span>}
                    description={
                      <MetaZeile>
                        <MetaZeile.Teil>
                          <MetaZeile.Zahl>{g.device_count}</MetaZeile.Zahl>
                          {g.device_count === 1 ? ' Gerät' : ' Geräte'}
                        </MetaZeile.Teil>
                      </MetaZeile>
                    }
                  />
                </ListenEintrag>
              )}
            />
          )
        )}
        <Stapel richtung="zeile" abstand="sm">
          <Input
            aria-label="Name der neuen Gruppe"
            placeholder="Neue Gruppe, z. B. Sanität"
            value={neu}
            maxLength={GRUPPE_NAME_MAX}
            onChange={(e) => setNeu(e.target.value)}
            onPressEnter={() => name && anlegen.mutate(name)}
          />
          <Button disabled={!name} loading={anlegen.isPending} onClick={() => anlegen.mutate(name)}>
            Anlegen
          </Button>
        </Stapel>
        <SpeicherFehler fehler={anlegen.error ?? loeschen.error ?? null} />
      </Stapel>

      <Modal
        open={umbenennen != null}
        title="Gruppe umbenennen"
        okText="Umbenennen"
        cancelText="Abbrechen"
        okButtonProps={{
          disabled: !umbenennen?.name.trim(),
          loading: umbenannt.isPending,
        }}
        onOk={() =>
          umbenennen && umbenannt.mutate({ id: umbenennen.gruppe.id, name: umbenennen.name.trim() })
        }
        onCancel={() => {
          setUmbenennen(null);
          umbenannt.reset();
        }}
        destroyOnHidden
      >
        <Stapel abstand="sm">
          <Input
            aria-label="Neuer Name"
            value={umbenennen?.name ?? ''}
            maxLength={GRUPPE_NAME_MAX}
            onChange={(e) => umbenennen && setUmbenennen({ ...umbenennen, name: e.target.value })}
          />
          <SpeicherFehler fehler={umbenannt.error} />
        </Stapel>
      </Modal>
    </Paneel>
  );
}
