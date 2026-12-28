import { App, Button, Form, Input } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import AdminPage from '../components/AdminPage';
import { ListenRueckweg } from '../components/ListenRueckweg';
import { SeitenFehler, SeitenLeer, SeitenSkeleton } from '../components/SeitenZustand';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import VerlassenRueckfrage from '../components/VerlassenRueckfrage';
import { Select } from '../components/Select';
import { speichereDatei } from '../components/dateiSpeichern';
import KatalogTabelle from '../components/KatalogTabelle';
import {
  FELD_KLASSE,
  Feld,
  Knopfreihe,
  Paneel,
  Stapel,
  Textstufe,
  monoStil,
} from '../components/instrument';
import { angehaltenOhneStand } from '../api/abrufZustand';
import {
  ladeDrehbuch,
  ladeDrehbuchDatei,
  legeDrehbuchAn,
  speichereDrehbuch,
} from '../api/drehbuch';
import { globalKeys } from '../api/queryKeys';
import type { Drehbuch, DrehbuchEinlage, DrehbuchRolle, Rollenart } from '../api/types';
import { uebungszeit } from '../anzeige/dauer';
import { useStammdatenHerkunft, VOM_HUB_TEXT } from '../instanz/herkunft';
import { parseRouteId } from '../routing/deeplinks';
import DrehbuchEinlageDialog from './drehbuch/DrehbuchEinlageDialog';
import { DREHBUCH_GRENZEN, REAKTION, STELLENART, STELLENARTEN, WEG } from './drehbuch/drehbuchText';
import { drehbuchDetailPfad, drehbuchListePfad } from './stammdatenDetail';

const LEER: Drehbuch = {
  format: 'lifeline-hub/drehbuch',
  version: 1,
  title: '',
  cast: [],
  injects: [],
};

/** Einlagen nach Übungszeit, bei Gleichstand in Eingabereihenfolge, wie der Server sie hält. */
function sortiert(injects: DrehbuchEinlage[]): DrehbuchEinlage[] {
  return injects
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.at_ms - b.e.at_ms || a.i - b.i)
    .map(({ e }) => e);
}

const gleich = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Editor eines Drehbuchs (LLH-2716) als eigene Seite: Kopf, Besetzung, Einlagen nach Übungszeit.
 * Gespeichert wird als Ganzes; der Server prüft und schreibt das Dokument kanonisch zurück.
 * `…/neu` legt beim ersten Speichern an.
 */
export default function DrehbuchEditorPage() {
  const { drehbuchId } = useParams();
  const neu = drehbuchId === 'neu';
  const id = neu ? null : parseRouteId(drehbuchId);
  const query = useQuery({
    queryKey: globalKeys.drehbuch(id ?? 0),
    queryFn: () => ladeDrehbuch(id ?? 0),
    enabled: id != null,
  });

  if (!neu && id == null) return <Navigate to={drehbuchListePfad()} replace />;
  if (neu) return <Editor key="neu" id={null} start={LEER} />;
  if (query.isError || angehaltenOhneStand(query)) {
    const fehlt =
      query.error instanceof Error && 'status' in query.error && query.error.status === 404;
    return (
      <AdminPage titel="Drehbuch">
        {fehlt ? (
          <SeitenLeer
            titel="Drehbuch nicht gefunden"
            hinweis="Nicht gefunden: entfernt oder nicht in dieser Organisation."
            aktion={{ label: 'Zu den Drehbüchern', pfad: drehbuchListePfad() }}
          />
        ) : (
          <SeitenFehler
            text="Drehbuch konnte nicht geladen werden"
            ursache={query.error}
            onWiederholen={() => void query.refetch()}
          />
        )}
      </AdminPage>
    );
  }
  if (!query.data) return <SeitenSkeleton />;
  // `key`: ein anderes Drehbuch baut den Stand neu auf.
  return <Editor key={query.data.id} id={query.data.id} start={query.data.script} />;
}

function Editor({ id, start }: { id: number | null; start: Drehbuch }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const herkunft = useStammdatenHerkunft();
  const vomHub = id != null && herkunft.istVomHub('uebung_drehbuch', id);
  const [doc, setDoc] = useState<Drehbuch>(start);
  const [basis, setBasis] = useState(() => JSON.stringify(start));
  const [dialog, setDialog] = useState<{ nr: number | null } | null>(null);
  const ungespeichert = !vomHub && JSON.stringify(doc) !== basis;

  const speichern = useMutation({
    mutationFn: (d: Drehbuch) => (id == null ? legeDrehbuchAn(d) : speichereDrehbuch(id, d)),
    onSuccess: (g) => {
      setDoc(g.script);
      setBasis(JSON.stringify(g.script));
      void qc.invalidateQueries({ queryKey: globalKeys.drehbuecher() });
      message.success('Gespeichert');
      if (id == null) void navigate(drehbuchDetailPfad(g.id), { replace: true });
    },
    // KEIN `onError`-Toast: der Grund steht im Hinweis über dem Formular (LFH-1077).
  });
  const auslesen = useMutation({
    mutationFn: async () => {
      if (id == null) return;
      const { datei, dateiname } = await ladeDrehbuchDatei(id);
      speichereDatei(datei, dateiname ?? 'drehbuch.json');
    },
  });

  const setze = (teil: Partial<Drehbuch>) => setDoc((d) => ({ ...d, ...teil }));
  const setzeRolle = (i: number, teil: Partial<DrehbuchRolle>) =>
    setDoc((d) => {
      const alt = d.cast[i];
      const cast = d.cast.map((r, j) => (j === i ? { ...r, ...teil } : r));
      // Umbenennen zieht die Absender der Einlagen mit.
      const injects =
        teil.role !== undefined
          ? d.injects.map((e) =>
              e.from.role != null && gleich(e.from.role, alt.role)
                ? { ...e, from: { role: teil.role } }
                : e,
            )
          : d.injects;
      return { ...d, cast, injects };
    });

  const einlagen = doc.injects.map((e, i) => ({ ...e, nr: i + 1 }));
  const dauer = doc.injects.reduce((m, e) => Math.max(m, e.at_ms), 0);
  const titel = doc.title.trim() || 'Neues Drehbuch';

  return (
    <div>
      <VerlassenRueckfrage ungespeichert={ungespeichert} />
      <AdminPage
        breite="voll"
        pfad={[
          { title: <ListenRueckweg to={drehbuchListePfad()}>Drehbücher</ListenRueckweg> },
          { title: titel },
        ]}
        titel={titel}
        aktionen={
          <Knopfreihe>
            {id != null && (
              <Button loading={auslesen.isPending} onClick={() => auslesen.mutate()}>
                Auslesen
              </Button>
            )}
            {!vomHub && (
              <Button
                type="primary"
                disabled={!ungespeichert}
                loading={speichern.isPending}
                onClick={() => speichern.mutate(doc)}
              >
                Speichern
              </Button>
            )}
          </Knopfreihe>
        }
        hinweis={
          <SeitenHinweise
            fehler={speichern.error ?? auslesen.error}
            fehlerTitel="Nicht gespeichert"
            fehlerFallback="Speichern fehlgeschlagen"
            rechteFehlt={vomHub}
            rechteText={VOM_HUB_TEXT}
          />
        }
      >
        <Stapel abstand="md">
          <Textstufe ton="gedaempft">Nur erfundene Orte, Namen und Funkrufnamen.</Textstufe>
          <Paneel titel="Kopf" koerperPolster>
            <Form layout="vertical" component="div">
              <Stapel richtung="zeile" abstand="md" umbruch>
                <Feld label="Titel" htmlFor="drehbuch-titel" zeile="voll" required>
                  <Input
                    id="drehbuch-titel"
                    value={doc.title}
                    maxLength={DREHBUCH_GRENZEN.titel}
                    disabled={vomHub}
                    onChange={(e) => setze({ title: e.target.value })}
                  />
                </Feld>
                <Feld label="Startwert" htmlFor="drehbuch-startwert" zeile="schmal">
                  <Input
                    id="drehbuch-startwert"
                    value={doc.seed == null ? '' : String(doc.seed)}
                    inputMode="numeric"
                    style={monoStil('mono')}
                    disabled={vomHub}
                    onChange={(e) => {
                      const roh = e.target.value.replace(/\D/g, '');
                      setze({ seed: roh === '' ? undefined : Number(roh) });
                    }}
                  />
                </Feld>
              </Stapel>
              <Feld label="Beschreibung" htmlFor="drehbuch-beschreibung" abstand="ohne">
                <Input.TextArea
                  id="drehbuch-beschreibung"
                  value={doc.description ?? ''}
                  maxLength={DREHBUCH_GRENZEN.beschreibung}
                  autoSize={{ minRows: 2, maxRows: 6 }}
                  disabled={vomHub}
                  onChange={(e) => setze({ description: e.target.value || undefined })}
                />
              </Feld>
            </Form>
          </Paneel>

          <Paneel
            titel="Besetzung"
            meta={<span style={monoStil('monoKlein')}>{doc.cast.length}</span>}
            aktion={
              !vomHub && (
                <Button
                  disabled={doc.cast.length >= DREHBUCH_GRENZEN.rollen}
                  onClick={() =>
                    setze({ cast: [...doc.cast, { role: '', kind: 'einheit' as Rollenart }] })
                  }
                >
                  Rolle hinzufügen
                </Button>
              )
            }
          >
            <KatalogTabelle<DrehbuchRolle & { i: number }>
              rowKey="i"
              pagination={false}
              dataSource={doc.cast.map((r, i) => ({ ...r, i }))}
              locale={{ emptyText: 'Keine Rollen' }}
              columns={[
                {
                  title: 'Rolle',
                  key: 'role',
                  render: (_, r) => (
                    <Input
                      aria-label="Rolle"
                      value={r.role}
                      maxLength={DREHBUCH_GRENZEN.rolle}
                      disabled={vomHub}
                      onChange={(e) => setzeRolle(r.i, { role: e.target.value })}
                    />
                  ),
                },
                {
                  title: 'Stellenart',
                  key: 'kind',
                  render: (_, r) => (
                    <div className={FELD_KLASSE}>
                      <Select
                        aria-label="Stellenart"
                        value={r.kind}
                        disabled={vomHub}
                        options={STELLENARTEN.map((k) => ({ value: k, label: STELLENART[k] }))}
                        onChange={(kind: Rollenart) =>
                          setzeRolle(r.i, {
                            kind,
                            suggest: kind === 'leitstelle' ? undefined : r.suggest,
                          })
                        }
                      />
                    </div>
                  ),
                },
                {
                  title: 'Vorschlag',
                  key: 'suggest',
                  render: (_, r) =>
                    r.kind === 'leitstelle' ? null : (
                      <Input
                        aria-label="Vorschlag"
                        value={r.suggest ?? ''}
                        maxLength={DREHBUCH_GRENZEN.empfaenger}
                        placeholder="Stelle im Einsatz"
                        disabled={vomHub}
                        onChange={(e) => setzeRolle(r.i, { suggest: e.target.value || undefined })}
                      />
                    ),
                },
                ...(vomHub
                  ? []
                  : [
                      {
                        title: '',
                        key: 'weg',
                        render: (_: unknown, r: DrehbuchRolle & { i: number }) => (
                          <Button
                            type="text"
                            onClick={() => setze({ cast: doc.cast.filter((_, j) => j !== r.i) })}
                          >
                            Entfernen
                          </Button>
                        ),
                      },
                    ]),
              ]}
            />
          </Paneel>

          <Paneel
            titel="Einlagen"
            meta={
              <span style={monoStil('monoKlein')}>
                {doc.injects.length} · {uebungszeit(dauer)}
              </span>
            }
            aktion={
              !vomHub && (
                <Button
                  disabled={doc.injects.length >= DREHBUCH_GRENZEN.einlagen}
                  onClick={() => setDialog({ nr: null })}
                >
                  Einlage hinzufügen
                </Button>
              )
            }
          >
            <KatalogTabelle<DrehbuchEinlage & { nr: number }>
              rowKey="nr"
              pagination={false}
              dataSource={einlagen}
              locale={{ emptyText: 'Keine Einlagen' }}
              columns={[
                {
                  title: 'Nr',
                  dataIndex: 'nr',
                  key: 'nr',
                  render: (nr: number) => <span style={monoStil('mono')}>{nr}</span>,
                },
                {
                  title: 'Zeit',
                  dataIndex: 'at_ms',
                  key: 'at_ms',
                  render: (ms: number) => <span style={monoStil('mono')}>{uebungszeit(ms)}</span>,
                },
                { title: 'Weg', key: 'channel', render: (_, e) => WEG[e.channel] },
                {
                  title: 'Absender',
                  key: 'from',
                  render: (_, e) => e.from.role ?? e.from.name,
                },
                {
                  title: 'Wortlaut',
                  dataIndex: 'text',
                  key: 'text',
                  render: (text: string) => (text.length > 140 ? `${text.slice(0, 140)}…` : text),
                },
                {
                  title: 'Erwartet',
                  key: 'expect',
                  render: (_, e) => (e.expect ?? []).map((r) => REAKTION[r]).join(' · '),
                },
                {
                  title: '',
                  key: 'bearbeiten',
                  render: (_, e) => (
                    <Button type="text" onClick={() => setDialog({ nr: e.nr })}>
                      {vomHub ? 'Ansehen' : 'Bearbeiten'}
                    </Button>
                  ),
                },
              ]}
            />
          </Paneel>
        </Stapel>
      </AdminPage>
      <DrehbuchEinlageDialog
        offen={dialog != null}
        nr={dialog?.nr ?? doc.injects.length + 1}
        einlage={dialog?.nr != null ? doc.injects[dialog.nr - 1] : null}
        rollen={doc.cast.map((r) => r.role).filter((r) => r.trim() !== '')}
        nurLesen={vomHub}
        onClose={() => setDialog(null)}
        onUebernehmen={(einlage) => {
          const nr = dialog?.nr;
          const injects =
            nr == null
              ? [...doc.injects, einlage]
              : doc.injects.map((e, i) => (i === nr - 1 ? einlage : e));
          setze({ injects: sortiert(injects) });
          setDialog(null);
        }}
        onEntfernen={
          dialog?.nr != null
            ? () => {
                setze({ injects: doc.injects.filter((_, i) => i !== (dialog.nr ?? 0) - 1) });
                setDialog(null);
              }
            : undefined
        }
      />
    </div>
  );
}
