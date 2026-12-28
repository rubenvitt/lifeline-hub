import { isNichtGeladen } from '../api/abrufZustand';
import { useState } from 'react';
import { Button, Input, Modal } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { WeitereAktionen } from '../components/Datensicht';
import { Liste, ListenEintrag, ListenEintragMeta } from '../components/Liste';
import { ZeilenMenueAusloeser } from '../components/ZeilenMenueAusloeser';
import { useZeilenMenueKontext } from '../components/useDatensatzKontextMenue';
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
 *
 * Das Paneel steht in der 340-px-Spalte links; zwei Knöpfe je Zeile ließen Name und Gerätezahl
 * keinen Platz (LLH-2599). Umbenennen und Löschen stehen daher im ⋮ der Zeile und im
 * Kontextmenü, aus einer Beschreibung (`frontend/AGENTS.md`, „Kontextmenü nur über den
 * Baustein“); die Rückfrage zum Löschen ist ein Dialog, keine `Popconfirm`.
 */
export default function HelferGruppenPaneel({
  abfrage,
}: {
  abfrage: ReturnType<typeof useHelferGruppen>;
}) {
  const qc = useQueryClient();
  const [neu, setNeu] = useState('');
  const [umbenennen, setUmbenennen] = useState<{ gruppe: HelferGruppe; name: string } | null>(null);
  const [loeschFrage, setLoeschFrage] = useState<HelferGruppe | null>(null);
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
      setLoeschFrage(null);
      neuLaden();
      // Die Geräte verlieren die Gruppe; ihre Spalte „Gruppen“ liest die Liste neu.
      void qc.invalidateQueries({ queryKey: globalKeys.helferGeraete() });
    },
  });

  const gruppen = abfrage.data ?? [];
  const name = neu.trim();

  /** Aktionen einer Gruppe, EINE Quelle für ⋮ und Kontextmenü (LLH-1599). */
  const menue: WeitereAktionen<HelferGruppe> = {
    eintraege: () => [
      { key: 'umbenennen', label: 'Umbenennen …' },
      { key: 'loeschen', label: 'Löschen …', gefahr: true },
    ],
    zugaenglicherName: (g) => `Aktionen zu Gruppe ${g.name}`,
    laeuft: (g) => loeschen.isPending && loeschen.variables === g.id,
    onWahl: (key, g) => {
      if (key === 'umbenennen') {
        umbenannt.reset();
        setUmbenennen({ gruppe: g, name: g.name });
      } else {
        loeschen.reset();
        setLoeschFrage(g);
      }
    },
  };
  const kontext = useZeilenMenueKontext(menue, {
    finde: (id) => gruppen.find((g) => g.id === id),
    schluessel: (g) => g.id,
  });

  return (
    <Paneel titel="Gruppen" meta={gruppen.length || undefined} koerperPolster>
      <Stapel abstand="md">
        <Textstufe als="p" stufe="textKlein" ton="schwach">
          Alarmiert wird je Gruppe. Ein Gerät ohne Gruppe wird nie alarmiert.
        </Textstufe>
        {isNichtGeladen(abfrage) ? (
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
                <div data-lfh="helfer-gruppe" {...kontext.ausloeser(g)}>
                  <ListenEintrag
                    actions={[<ZeilenMenueAusloeser key="aktionen" menue={menue} zeile={g} />]}
                  >
                    <ListenEintragMeta
                      title={
                        <span data-lfh="helfer-gruppe-name" style={{ overflowWrap: 'anywhere' }}>
                          {g.name}
                        </span>
                      }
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
                </div>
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
        <SpeicherFehler fehler={anlegen.error} />
      </Stapel>
      {kontext.menue}

      <Modal
        open={loeschFrage != null}
        title={loeschFrage ? `Gruppe ${loeschFrage.name} löschen?` : ''}
        // Der Knopf nennt die Handlung, nie nur „Ja“ oder „OK“.
        okText="Löschen"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: loeschen.isPending }}
        onOk={() => loeschFrage && loeschen.mutate(loeschFrage.id)}
        onCancel={() => {
          setLoeschFrage(null);
          loeschen.reset();
        }}
        destroyOnHidden
      >
        <Stapel abstand="sm">
          <Textstufe als="p">Die Geräte bleiben freigeschaltet, nur ohne diese Gruppe.</Textstufe>
          <SpeicherFehler fehler={loeschen.error} />
        </Stapel>
      </Modal>

      <Modal
        open={umbenennen != null}
        title="Gruppe umbenennen"
        mask={{ closable: false }}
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
