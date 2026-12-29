import { Button, Popconfirm } from 'antd';
import KatalogTabelle, { type KatalogSpalte } from '../components/KatalogTabelle';
import { SeitenFehler } from '../components/SeitenZustand';
import { ZeilenFehler } from '../components/SpeicherHinweis';
import { useZeilenFehler } from '../components/useZeilenFehler';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { isNichtGeladen } from '../api/abrufZustand';
import { listeOnlineQuellen, loescheOnlineQuelle, type OnlineQuelle } from '../api/onlineQuellen';
import { invalidiereKarte } from './invalidiereKarte';
import OnlineQuelleFormModal from './OnlineQuelleFormModal';
import AusKatalogModal from './AusKatalogModal';
import { globalKeys } from '../api/queryKeys';
import type { StatusDarstellung } from '../theme/statusFarben';
import { Status } from '../components/instrument/Status';
import { Marke } from '../components/instrument/Marke';
import { Knopfreihe, Stapel, Textstufe } from '../components/instrument';
import { ladeKarteConfig } from '../api/karte';
import { istBetreiber } from '../einsatz/schreibrecht';

/** Server ohne Internet (`ohne_internet` in `/api/map/config`, LLH-2738). */
export const ONLINE_QUELLEN_OHNE_INTERNET = 'Online-Quellen: auf diesem Server abgeschaltet';

/** Schalter einer Quelle (LFH-1022: Statusrolle statt antd-Preset `green`). */
const QUELLE_AKTIV: StatusDarstellung = { rolle: 'normal', label: 'aktiv' };
const QUELLE_INAKTIV: StatusDarstellung = { rolle: 'neutral', label: 'inaktiv' };
/** Direkte http-Quelle: die scharfe App-CSP lässt fremde Hosts nur über https zu (LLH-2234). */
const QUELLE_HTTP_DIREKT: StatusDarstellung = { rolle: 'achtung', label: 'lädt nicht (http)' };
const QUELLE_HTTP_DIREKT_GRUND =
  'Der Browser blockt direkte http-Quellen. Proxy einschalten oder auf https umstellen.';

/** Eine Quelle, die der Browser selbst über http laden müsste — das blockt die App-CSP. */
function istHttpDirekt(q: OnlineQuelle): boolean {
  return !q.proxy && /^http:\/\//i.test(q.url.trim());
}

/**
 * Verwaltungstabelle der Online-Basemap-Quellen. Lesen für alle Admin-Bereichs-Berechtigten;
 * Schreiben nur der Betreiber (LLH-2222).
 */
export default function OnlineQuellenVerwaltung() {
  const { benutzer } = useAuth();
  const betreiber = istBetreiber(benutzer);
  const qc = useQueryClient();
  const [formOffen, setFormOffen] = useState(false);
  const [bearbeite, setBearbeite] = useState<OnlineQuelle | null>(null);
  const [katalogOffen, setKatalogOffen] = useState(false);

  // LLH-2738: Ohne Internet bleiben die Quellen bearbeitbar, die Lagekarte zeigt sie nicht.
  const configQuery = useQuery({ queryKey: globalKeys.karteConfig(), queryFn: ladeKarteConfig });
  const ohneInternet = configQuery.data?.ohne_internet === true;
  const quellenQuery = useQuery({
    queryKey: globalKeys.adminKarteBereich('online-quellen'),
    queryFn: listeOnlineQuellen,
  });
  // `data` ist referenzstabil, der Set-useMemo unten läuft also nicht je Render neu.
  const quellen = useMemo(() => quellenQuery.data ?? [], [quellenQuery.data]);

  const vorhandeneUrls = useMemo(() => new Set(quellen.map((q) => q.url)), [quellen]);
  const naechsteSortier = quellen.reduce((max, q) => Math.max(max, q.sortier), 0) + 1;

  // Eine Ablehnung steht an der Zeile, an der gelöscht wurde (`ZeilenFehler` in der
  // Aktionsspalte), kein Toast (`frontend/AGENTS.md`, „Rückwege und Fehler“, LFH-1077). Je Quelle
  // gemerkt, aus den Callbacks der Mutation (`components/useZeilenFehler.ts`); Bearbeiten an der
  // Zeile räumt ihren Grund.
  const zeilen = useZeilenFehler<number>();
  const loeschenMutation = useMutation({
    mutationFn: (id: number) => loescheOnlineQuelle(id),
    onMutate: (id) => zeilen.beginne(id),
    onError: (e, id) => zeilen.melde(id, e, 'Löschen fehlgeschlagen'),
    onSuccess: () => invalidiereKarte(qc),
  });

  const spalten: KatalogSpalte<OnlineQuelle>[] = [
    {
      title: 'Name',
      dataIndex: 'name',
      key: 'name',
      /**
       * Leitspalte: am Namen sucht ein Mensch die Quelle, nie an der DB-Kennung.
       * KEIN `defaultSortOrder`: das Backend liefert `ORDER BY sortier, id`, und `sortier` ist die vom
       * Admin gesetzte Reihenfolge des Basemap-Switchers. Sie bleibt Vorgabe; alphabetisch ist ein
       * Angebot, das der dritte Kopfklick zurücknimmt.
       */
      sorter: (a, b) => a.name.localeCompare(b.name, 'de'),
    },
    {
      title: 'Typ',
      dataIndex: 'typ',
      key: 'typ',
      /**
       * BEWUSST OHNE `filters`: das Etikett zeigt den Drahtwert selbst, der `dataIndex` trägt ihn in
       * die Freitextsuche — „raster" tippen siebt bereits. Gegenstück ist „Aktiv", dessen
       * Wahrheitswert keine Suche erreicht.
       */
      // Neutral (LFH-891): der Typ ist eine Kennzeichnung, das Wort trägt ihn; Blau bedient.
      render: (t: OnlineQuelle['typ']) => <Marke>{t}</Marke>,
    },
    {
      title: 'URL',
      dataIndex: 'url',
      key: 'url',
      /**
       * Eine Kachel-URL ist 60–200 Zeichen lang und trägt ihre Aussage vorn; umgebrochen triebe sie
       * die Zeilenhöhe. `showTitle` hält den vollen Wert erreichbar. Kein eigenes `render`, damit
       * Klasse, Kappung und Titel an EINEM Knoten sitzen.
       *
       * DIE KAPPUNG SITZT AN DER ZELLE, NICHT AN DER SPALTE: unter `scroll={{ x: 'max-content' }}`
       * mit fixierter erster Spalte wählt rc-table `table-layout: auto`, und dort ist eine
       * Spaltenbreite nur ein Wunsch (im Browser gemessen: trotz `<col width="280">` ungekürzt;
       * antds `.ant-table-cell-ellipsis` senkt den Platzbedarf nicht). `maxWidth` bindet — und eine
       * zusätzliche `width` wäre ein Verstoß gegen `components/feld.guard.test.ts`.
       */
      ellipsis: { showTitle: true },
      onCell: () => ({ style: { maxWidth: 280 } }),
      // Gekappter Freitext mit der schwächsten Vergleichsaussage — fällt unter `lg` weg und wird vom
      // Spaltenschalter mitgezählt.
      abBreite: 'lg',
    },
    {
      title: 'Attribution',
      dataIndex: 'attribution',
      key: 'attribution',
      // Freitext wie die URL — gleiche Bauform, gleiche Begründung.
      ellipsis: { showTitle: true },
      onCell: () => ({ style: { maxWidth: 200 } }),
      render: (a: string | null) => a ?? '—',
      abBreite: 'lg',
    },
    {
      title: 'Sortierung',
      dataIndex: 'sortier',
      key: 'sortier',
      // Numerisch vergleichen: nur so steht 5 vor 40.
      sorter: (a, b) => a.sortier - b.sortier,
    },
    {
      title: 'Aktiv',
      key: 'aktiv',
      /**
       * Die geschlossene Achse dieser Tabelle, wirklich in den Daten: die Verwaltungsliste kommt
       * ungefiltert (der Switcher-Pfad siebt `WHERE aktiv = 1`), und „erscheint sie in der
       * Lagekarte?" ist die erste Frage an diese Tabelle.
       *
       * KEIN `dataIndex`: der Filter braucht ihn nicht, zöge aber „true" in die Freitextsuche. Ein
       * Wahrheitswert ist über die Suche nicht erreichbar, der Filter ist sein einziger Zugang.
       * Die Werte sind Wahrheitswerte — antd typisiert das Filterargument als `React.Key | boolean`.
       */
      filters: [
        { text: 'aktiv', value: true },
        { text: 'inaktiv', value: false },
      ],
      onFilter: (wert, q) => q.aktiv === wert,
      render: (_, q) => (
        <Stapel richtung="zeile" umbruch abstand="sm" ausrichten="mitte">
          <Status darstellung={q.aktiv ? QUELLE_AKTIV : QUELLE_INAKTIV} />
          {istHttpDirekt(q) && (
            <Status darstellung={QUELLE_HTTP_DIREKT} title={QUELLE_HTTP_DIREKT_GRUND} />
          )}
        </Stapel>
      ),
    },
    ...(betreiber
      ? ([
          {
            title: 'Aktionen',
            key: 'aktionen',
            // Die Zeilenaktionen sind kein Vergleichsgegenstand — nicht abwählbar.
            immerSichtbar: true,
            render: (_, q: OnlineQuelle) => {
              const grund = zeilen.grund(q.id);
              return (
                <Stapel abstand="xxs" ausrichten="start">
                  <Knopfreihe umbruch={false}>
                    <Button
                      onClick={() => {
                        zeilen.beginne(q.id);
                        setBearbeite(q);
                        setFormOffen(true);
                      }}
                    >
                      Bearbeiten
                    </Button>
                    <Popconfirm
                      title="Quelle löschen?"
                      okText="Löschen"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => loeschenMutation.mutate(q.id)}
                    >
                      <Button danger>Löschen</Button>
                    </Popconfirm>
                  </Knopfreihe>
                  {grund && <ZeilenFehler fehler={grund.fehler} fallback={grund.fallback} />}
                </Stapel>
              );
            },
          },
        ] as KatalogSpalte<OnlineQuelle>[])
      : []),
  ];

  return (
    <>
      {ohneInternet && (
        <div style={{ marginBottom: 'var(--lfh-luft-3)' }}>
          <Textstufe stufe="textKlein" ton="gedaempft">
            {ONLINE_QUELLEN_OHNE_INTERNET}
          </Textstufe>
        </div>
      )}
      {betreiber && (
        <div style={{ marginBottom: 'var(--lfh-luft-3)' }}>
          <Knopfreihe>
            <Button
              type="primary"
              onClick={() => {
                setBearbeite(null);
                setFormOffen(true);
              }}
            >
              Quelle hinzufügen
            </Button>
            <Button onClick={() => setKatalogOffen(true)}>Aus Katalog hinzufügen</Button>
          </Knopfreihe>
        </div>
      )}
      {/* Wiederholt wird GENAU diese Query: `invalidiereKarte` zöge Katalog und Karten-Config mit, die
         nicht gescheitert sind. */}
      {/* Ohne Netz angehalten ist nicht leer, sondern nicht geladen (LLH-2376). */}
      {isNichtGeladen(quellenQuery) ? (
        <SeitenFehler
          text="Online-Quellen konnten nicht geladen werden"
          ursache={quellenQuery.error}
          onWiederholen={() => void quellenQuery.refetch()}
        />
      ) : (
        <KatalogTabelle
          rowKey="id"
          loading={quellenQuery.isLoading}
          dataSource={quellen}
          columns={spalten}
          locale={{ emptyText: 'Noch keine Online-Quellen' }}
          // Durchsucht werden Name, Typ, URL, Attribution und (technisch) Sortierung; „Aktiv" bleibt dem
          // Filter vorbehalten. Der Platzhalter nennt die drei Felder, nach denen getippt wird.
          suche={{ platzhalter: 'Name, URL oder Attribution' }}
          // Umschaltbarer Spaltensatz mit Zähler; Name ist Spalte 0 und nie abwählbar.
          spaltenSchalter={{ bezeichnung: 'Online-Quellen' }}
        />
      )}
      <OnlineQuelleFormModal
        offen={formOffen}
        quelle={bearbeite}
        naechsteSortier={naechsteSortier}
        onClose={() => setFormOffen(false)}
      />
      <AusKatalogModal
        offen={katalogOffen}
        vorhandeneUrls={vorhandeneUrls}
        naechsteSortier={naechsteSortier}
        onClose={() => setKatalogOffen(false)}
      />
    </>
  );
}
