import { Button, Popconfirm } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import AdminPage from '../components/AdminPage';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import KatalogTabelle, { type KatalogSpalte } from '../components/KatalogTabelle';
import { useListenGedaechtnis } from '../components/listenGedaechtnis';
import { SeitenFehler } from '../components/SeitenZustand';
import { Knopfreihe, Marke, Stapel, Textstufe, monoStil } from '../components/instrument';
import { HerkunftAbzeichen, VomHubGesperrt, useStammdatenHerkunft } from '../instanz/herkunft';
import { useAuth } from '../auth/AuthContext';
import { angehaltenOhneStand } from '../api/abrufZustand';
import { globalKeys } from '../api/queryKeys';
import { listeZeichenBegriffe, loescheZeichenBegriff } from '../api/zeichenBegriffe';
import type { ZeichenBegriff } from '../api/types';
import { ZeichenAufPlatte } from '../pages/lagekarte/FreiesZeichenPicker';
import { freiesZeichen } from '../zeichen/freiesZeichen';
import { orgSpec } from '../zeichen/wortkatalog';
import ZeichenBegriffFormModal from './ZeichenBegriffFormModal';
import { STAMMDATEN_RECHTE_TEXT } from './rechteText';

const BILD = 32;

/**
 * Stammdaten „Zeichenbegriffe“ (LLH-2579): eigene Begriffe der Organisation, die die Schnellwahl der
 * Lagekarte neben dem festen Wortkatalog findet. Pflege nur Admins; ein Begriff vom Hub ist nur
 * lesbar.
 */
export default function ZeichenBegriffeTab() {
  const { benutzer } = useAuth();
  const istAdmin = benutzer?.system_rolle === 'admin';
  const qc = useQueryClient();
  const [modalOffen, setModalOffen] = useState(false);
  const [bearbeite, setBearbeite] = useState<ZeichenBegriff | null>(null);
  const herkunft = useStammdatenHerkunft();

  const query = useQuery({
    queryKey: globalKeys.zeichenBegriffe(),
    queryFn: listeZeichenBegriffe,
  });

  // KEIN `onError` (LFH-473): der Fehler steht im `SeitenHinweise`-Slot.
  const loeschen = useMutation({
    mutationFn: (id: number) => loescheZeichenBegriff(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: globalKeys.zeichenBegriffe() }),
  });

  const spalten: KatalogSpalte<ZeichenBegriff>[] = [
    {
      title: 'Zeichen',
      key: 'zeichen',
      render: (_, b: ZeichenBegriff) =>
        orgSpec(b.zeichen_spec) ? (
          <ZeichenAufPlatte
            drawing={freiesZeichen({ zeichen_spec: b.zeichen_spec }).drawing}
            size={BILD}
          />
        ) : (
          // Zeichnet nicht mehr (etwa nach einem Bibliothekswechsel): die Schnellwahl lässt ihn aus.
          <Marke title="Die Schnellwahl zeigt diesen Begriff nicht">zeichnet nicht</Marke>
        ),
    },
    {
      title: 'Kürzel',
      dataIndex: 'kuerzel',
      key: 'kuerzel',
      defaultSortOrder: 'ascend',
      sorter: (a, b) => a.kuerzel.localeCompare(b.kuerzel, 'de'),
      render: (kuerzel: string, b: ZeichenBegriff) => (
        <Stapel richtung="zeile" umbruch abstand="sm" ausrichten="mitte">
          <span style={monoStil('mono')}>{kuerzel}</span>
          <HerkunftAbzeichen
            herkunft={herkunft.herkunft('zeichen_begriff', b.id)}
            quelle={herkunft.quelle}
          />
        </Stapel>
      ),
    },
    {
      title: 'Name',
      dataIndex: 'name',
      key: 'name',
      sorter: (a, b) => a.name.localeCompare(b.name, 'de'),
      suchText: (b: ZeichenBegriff) => [b.name, b.beschreibung ?? '', ...b.suchwoerter].join(' '),
      render: (name: string, b: ZeichenBegriff) => (
        <>
          <div>{name}</div>
          {b.beschreibung && (
            <Textstufe als="div" stufe="textKlein" ton="gedaempft">
              {b.beschreibung}
            </Textstufe>
          )}
        </>
      ),
    },
    {
      title: 'Suchwörter',
      key: 'suchwoerter',
      render: (_, b: ZeichenBegriff) => b.suchwoerter.join(', '),
    },
    ...(istAdmin
      ? ([
          {
            title: 'Aktionen',
            key: 'aktionen',
            render: (_, b: ZeichenBegriff) =>
              herkunft.istVomHub('zeichen_begriff', b.id) ? (
                <VomHubGesperrt />
              ) : (
                <Knopfreihe umbruch={false}>
                  <Button
                    onClick={() => {
                      setBearbeite(b);
                      setModalOffen(true);
                    }}
                  >
                    Bearbeiten
                  </Button>
                  <Popconfirm
                    title="Begriff löschen?"
                    okText="Begriff löschen"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => loeschen.mutate(b.id)}
                  >
                    <Button danger>Löschen</Button>
                  </Popconfirm>
                </Knopfreihe>
              ),
          },
        ] as KatalogSpalte<ZeichenBegriff>[])
      : []),
  ];

  const gedaechtnis = useListenGedaechtnis('stammdaten-zeichenbegriffe', spalten);

  return (
    <AdminPage
      titel="Zeichenbegriffe"
      aktionen={
        <Button
          type="primary"
          disabled={!istAdmin}
          onClick={() => {
            setBearbeite(null);
            setModalOffen(true);
          }}
        >
          Begriff anlegen
        </Button>
      }
      hinweis={
        <SeitenHinweise
          fehler={loeschen.error}
          fehlerTitel="Nicht gelöscht"
          fehlerFallback="Löschen fehlgeschlagen"
          rechteFehlt={!istAdmin}
          rechteText={STAMMDATEN_RECHTE_TEXT}
        />
      }
    >
      {/* Ohne Netz angehalten ist nicht leer, sondern nicht geladen (LLH-2376). */}
      {query.isError || angehaltenOhneStand(query) ? (
        <SeitenFehler
          text="Zeichenbegriffe konnten nicht geladen werden"
          ursache={query.error}
          onWiederholen={() => void query.refetch()}
        />
      ) : (
        <KatalogTabelle
          rowKey="id"
          loading={query.isLoading}
          dataSource={query.data ?? []}
          columns={spalten}
          gedaechtnis={gedaechtnis}
          mehrzahl="Begriffen"
          suche={{ platzhalter: 'Kürzel, Name oder Suchwort' }}
          locale={{ emptyText: 'Keine eigenen Begriffe' }}
        />
      )}
      <ZeichenBegriffFormModal
        offen={modalOffen}
        begriff={bearbeite}
        onClose={() => setModalOffen(false)}
      />
    </AdminPage>
  );
}
