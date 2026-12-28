import { Button, Form, Input, Modal, Popconfirm } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import AdminPage from '../components/AdminPage';
import { SeitenHinweise, SpeicherFehler } from '../components/SpeicherHinweis';
import KatalogTabelle, { type KatalogSpalte } from '../components/KatalogTabelle';
import { useListenGedaechtnis } from '../components/listenGedaechtnis';
import { SeitenFehler } from '../components/SeitenZustand';
import { speichereDatei } from '../components/dateiSpeichern';
import { Feld, Knopfreihe, Stapel, monoStil } from '../components/instrument';
import { HerkunftAbzeichen, VomHubGesperrt, useStammdatenHerkunft } from '../instanz/herkunft';
import { angehaltenOhneStand } from '../api/abrufZustand';
import { ApiError } from '../api/client';
import {
  ladeDrehbuchDatei,
  ladeDrehbuecher,
  legeDrehbuchAn,
  loescheDrehbuch,
} from '../api/drehbuch';
import { globalKeys } from '../api/queryKeys';
import type { DrehbuchKopf } from '../api/types';
import { uebungszeit } from '../anzeige/dauer';
import { besetzungText } from './drehbuch/besetzungText';
import { DREHBUCH_GRENZEN } from './drehbuch/drehbuchText';
import { drehbuchDetailPfad } from './stammdatenDetail';

/** Eine eingelesene Datei, deren Titel es schon gibt: sie wartet auf einen neuen. */
interface Wartend {
  dokument: Record<string, unknown>;
  titel: string;
}

/**
 * Stammdaten „Drehbücher“ (LLH-2716): Drehbücher des Trainingsmodus der Organisation. Lesen und
 * pflegen dürfen System-Admin und Führungskraft (die Verwaltung); Übende sollen sie nicht vorher
 * lesen. Eine Datei liest der Server ein und prüft sie; ein Drehbuch vom Hub ist nur lesbar.
 */
export default function DrehbuecherTab() {
  const qc = useQueryClient();
  const herkunft = useStammdatenHerkunft();
  const dateiFeld = useRef<HTMLInputElement>(null);
  const [wartend, setWartend] = useState<Wartend | null>(null);

  const query = useQuery({ queryKey: globalKeys.drehbuecher(), queryFn: ladeDrehbuecher });
  const neu = () => qc.invalidateQueries({ queryKey: globalKeys.drehbuecher() });

  // KEIN `onError` (LFH-473): der Fehler steht im `SeitenHinweise`-Slot.
  const einlesen = useMutation({
    mutationFn: (dokument: Record<string, unknown>) => legeDrehbuchAn(dokument),
    onSuccess: () => {
      setWartend(null);
      void neu();
    },
    onError: (e, dokument) => {
      // Titel schon vergeben: neuen Titel erfragen statt abzubrechen.
      if (e instanceof ApiError && e.status === 409 && typeof dokument.title === 'string') {
        const titel = dokument.title;
        setWartend((w) => w ?? { dokument, titel: `${titel} (2)` });
      }
    },
  });
  const loeschen = useMutation({ mutationFn: loescheDrehbuch, onSuccess: () => void neu() });
  const auslesen = useMutation({
    mutationFn: async (id: number) => {
      const { datei, dateiname } = await ladeDrehbuchDatei(id);
      speichereDatei(datei, dateiname ?? 'drehbuch.json');
    },
  });

  async function dateiGewaehlt(datei: File | undefined) {
    if (dateiFeld.current) dateiFeld.current.value = '';
    if (!datei) return;
    let dokument: unknown;
    try {
      dokument = JSON.parse(await datei.text());
    } catch {
      einlesen.reset();
      dokument = null;
    }
    if (dokument == null || typeof dokument !== 'object' || Array.isArray(dokument)) {
      // Der Server sagt, was fehlt; eine Nicht-JSON-Datei kommt gar nicht erst an.
      einlesen.mutate({ format: null });
      return;
    }
    einlesen.mutate(dokument as Record<string, unknown>);
  }

  const spalten: KatalogSpalte<DrehbuchKopf>[] = [
    {
      title: 'Titel',
      dataIndex: 'title',
      key: 'title',
      defaultSortOrder: 'ascend',
      sorter: (a, b) => a.title.localeCompare(b.title, 'de'),
      suchText: (d) => [d.title, d.description ?? '', ...d.cast.map((r) => r.role)].join(' '),
      render: (title: string, d) => (
        <Stapel richtung="zeile" umbruch abstand="sm" ausrichten="mitte">
          <Link to={drehbuchDetailPfad(d.id)}>{title}</Link>
          <HerkunftAbzeichen
            herkunft={herkunft.herkunft('uebung_drehbuch', d.id)}
            quelle={herkunft.quelle}
          />
        </Stapel>
      ),
    },
    {
      title: 'Besetzung',
      key: 'cast',
      render: (_, d) => besetzungText(d.cast),
    },
    {
      title: 'Einlagen',
      dataIndex: 'inject_count',
      key: 'inject_count',
      align: 'right',
      sorter: (a, b) => a.inject_count - b.inject_count,
      render: (n: number) => <span style={monoStil('mono')}>{n}</span>,
    },
    {
      title: 'Dauer',
      dataIndex: 'duration_ms',
      key: 'duration_ms',
      align: 'right',
      sorter: (a, b) => a.duration_ms - b.duration_ms,
      render: (ms: number) => <span style={monoStil('mono')}>{uebungszeit(ms)}</span>,
    },
    {
      title: 'Aktionen',
      key: 'aktionen',
      render: (_, d) => (
        <Knopfreihe umbruch={false}>
          <Button
            loading={auslesen.isPending && auslesen.variables === d.id}
            onClick={() => auslesen.mutate(d.id)}
          >
            Auslesen
          </Button>
          {herkunft.istVomHub('uebung_drehbuch', d.id) ? (
            <VomHubGesperrt />
          ) : (
            <Popconfirm
              title="Drehbuch löschen?"
              okText="Drehbuch löschen"
              okButtonProps={{ danger: true }}
              onConfirm={() => loeschen.mutate(d.id)}
            >
              <Button danger>Löschen</Button>
            </Popconfirm>
          )}
        </Knopfreihe>
      ),
    },
  ];

  const gedaechtnis = useListenGedaechtnis('stammdaten-drehbuecher', spalten);
  const titelLeer = (wartend?.titel.trim() ?? '') === '';

  return (
    <AdminPage
      titel="Drehbücher"
      aktionen={
        <Knopfreihe>
          <Button loading={einlesen.isPending} onClick={() => dateiFeld.current?.click()}>
            Einlesen
          </Button>
          <Link to={drehbuchDetailPfad('neu')}>
            <Button type="primary">Neues Drehbuch</Button>
          </Link>
          <input
            ref={dateiFeld}
            type="file"
            accept=".json,application/json"
            hidden
            aria-label="Drehbuch-Datei"
            onChange={(e) => void dateiGewaehlt(e.target.files?.[0])}
          />
        </Knopfreihe>
      }
      hinweis={
        <SeitenHinweise
          fehler={wartend ? null : (einlesen.error ?? loeschen.error ?? auslesen.error)}
          fehlerTitel={einlesen.error ? 'Nicht eingelesen' : 'Nicht ausgeführt'}
          fehlerFallback="Fehlgeschlagen"
        />
      }
    >
      {/* Ohne Netz angehalten ist nicht leer, sondern nicht geladen (LLH-2376). */}
      {query.isError || angehaltenOhneStand(query) ? (
        <SeitenFehler
          text="Drehbücher konnten nicht geladen werden"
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
          mehrzahl="Drehbüchern"
          suche={{ platzhalter: 'Titel oder Rolle' }}
          locale={{ emptyText: 'Keine Drehbücher' }}
        />
      )}
      <Modal
        open={wartend != null}
        title="Titel schon vergeben"
        mask={{ closable: false }}
        okText="Einlesen"
        cancelText="Abbrechen"
        okButtonProps={{ disabled: titelLeer, loading: einlesen.isPending }}
        onCancel={() => {
          setWartend(null);
          einlesen.reset();
        }}
        onOk={() =>
          wartend && einlesen.mutate({ ...wartend.dokument, title: wartend.titel.trim() })
        }
        destroyOnHidden
      >
        <SpeicherFehler fehler={einlesen.error} titel="Nicht eingelesen" />
        <Form layout="vertical" component="div">
          <Feld label="Titel" htmlFor="drehbuch-titel-neu">
            <Input
              id="drehbuch-titel-neu"
              value={wartend?.titel ?? ''}
              maxLength={DREHBUCH_GRENZEN.titel}
              onChange={(e) => setWartend((w) => (w ? { ...w, titel: e.target.value } : w))}
            />
          </Feld>
        </Form>
      </Modal>
    </AdminPage>
  );
}
