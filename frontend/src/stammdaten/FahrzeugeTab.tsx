import { StaerkeSchreibweise } from '../anzeige/KuerzelErklaerung';
import { Button } from 'antd';
import DemoMarke from '../components/DemoMarke';
import AdminPage from '../components/AdminPage';
import { Stapel, monoStil } from '../components/instrument';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import KatalogTabelle, {
  KENNUNG_SCHMAL_BREITE,
  type KatalogSpalte,
} from '../components/KatalogTabelle';
import { useViewport } from '../components/useViewport';
import { nachText, nachZahl, werteAus } from '../components/katalogVergleich';
import { useListenGedaechtnis } from '../components/listenGedaechtnis';
import { SeitenFehler } from '../components/SeitenZustand';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { angehaltenOhneStand } from '../api/abrufZustand';
import { ladeFahrzeugVorschlaege, listeFahrzeuge, setzeDienststatus } from '../api/fahrzeuge';
import type { Fahrzeug } from '../api/types';
import FahrzeugFormModal from './FahrzeugFormModal';
import { globalKeys } from '../api/queryKeys';
import StammdatenEinlesen from './StammdatenEinlesen';
import { STAMMDATEN_RECHTE_TEXT } from './rechteText';
import { fahrzeugDetailPfad } from './stammdatenDetail';
import {
  DIENSTSTATUS_FEHLER,
  dienststatusMenue,
  dienststatusSpalten,
  useDienststatusMutation,
  type DienststatusOptionen,
} from './dienststatus';
import { STAERKE_AUSGESCHRIEBEN, staerkeSumme, staerkeText } from '../anzeige/staerke';
import { HerkunftAbzeichen, useStammdatenHerkunft } from '../instanz/herkunft';
import { KennungsLink } from '../components/kennungsLink';

export default function FahrzeugeTab() {
  const { benutzer } = useAuth();
  const herkunft = useStammdatenHerkunft();
  const istAdmin = benutzer?.system_rolle === 'admin';
  const { istSchmal } = useViewport();
  const [modalOffen, setModalOffen] = useState(false);
  const [bearbeite, setBearbeite] = useState<Fahrzeug | null>(null);

  const fahrzeugeQuery = useQuery({
    queryKey: globalKeys.fahrzeugeListe('alle'),
    queryFn: () => listeFahrzeuge(false),
  });
  const vorschlaegeQuery = useQuery({
    queryKey: globalKeys.fahrzeugVorschlaege(),
    queryFn: ladeFahrzeugVorschlaege,
  });

  const dienststatusMutation = useDienststatusMutation(setzeDienststatus, globalKeys.fahrzeuge());

  const fahrzeuge = fahrzeugeQuery.data ?? [];
  // Typ und Träger filtern mit den Werten der Zeilen (LLH-1096, Muster der Einsatzliste); ohne Wert
  // kein Trichter.
  const typWerte = werteAus(fahrzeuge, (f) => f.fahrzeugtyp);
  const traegerWerte = werteAus(fahrzeuge, (f) => f.traegerorganisation);

  // Eine Beschreibung für Aktionsspalte und Kontextmenü (LLH-1599, `dienststatus.tsx`).
  const dienstOptionen: DienststatusOptionen<Fahrzeug> = {
    vomHub: (z) => herkunft.istVomHub('fahrzeug', z.id),
    mutation: dienststatusMutation,
    istAdmin,
    schmal: istSchmal,
    kennung: (f) => `Fahrzeug ${f.funkrufname}`,
    onBearbeiten: (f) => {
      setBearbeite(f);
      setModalOffen(true);
    },
  };

  // Träger und Kennzeichen sind nachrangig und fallen unter `lg` weg; der Spaltenschalter zählt
  // sie und holt sie zurück (LFH-980).
  const spalten: KatalogSpalte<Fahrzeug>[] = [
    {
      title: 'Funkrufname',
      dataIndex: 'funkrufname',
      key: 'funkrufname',
      // Unter `md` gedeckelt, damit Status und Aktionen rechts daneben im Bild bleiben (LFH-980).
      width: istSchmal ? KENNUNG_SCHMAL_BREITE : undefined,
      /**
       * Leitspalte: am Funkrufname wird ein Fahrzeug gesucht, nie an der DB-Kennung — dieselbe
       * Spalte, die `KatalogTabelle` als menschenlesbare Kennung fixiert.
       *
       * `numeric: true`, weil Funkrufnamen durchnummeriert sind; rein lexikografisch stünde
       * „Florian 10" vor „Florian 2" [abgeleitet].
       *
       * KEIN `defaultSortOrder`: das Backend liefert bereits `ORDER BY funkrufname`. Die Sortierung
       * ist ein Angebot — absteigend, und mit `de`-Kollation statt SQLites BINARY-Vergleich.
       */
      sorter: (a, b) => a.funkrufname.localeCompare(b.funkrufname, 'de', { numeric: true }),
      /**
       * Die Leitspalte führt auf die Detailseite. Ein Anker-Riegel ist NICHT nötig: `KatalogTabelle`
       * kennt kein `onZeileKlick` — das betrifft nur `Datensicht`, wo Zeilenklick und Link
       * gleichzeitig feuern könnten.
       */
      render: (_, f) => (
        <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="mitte">
          <KennungsLink
            to={fahrzeugDetailPfad(f.id)}
            data-schrift="kennung"
            style={{ ...monoStil('mono'), overflowWrap: 'anywhere' }}
          >
            {f.funkrufname}
          </KennungsLink>
          {f.ist_demo && <DemoMarke />}
          <HerkunftAbzeichen
            herkunft={herkunft.herkunft('fahrzeug', f.id)}
            quelle={herkunft.quelle}
          />
        </Stapel>
      ),
    },
    {
      title: 'Typ',
      dataIndex: 'fahrzeugtyp',
      key: 'fahrzeugtyp',
      sorter: nachText((f: Fahrzeug) => f.fahrzeugtyp),
      filters: typWerte.length > 0 ? typWerte : undefined,
      onFilter: (wert, f) => f.fahrzeugtyp === wert,
      render: (t) => t ?? '—',
    },
    {
      title: 'Träger',
      dataIndex: 'traegerorganisation',
      key: 'traeger',
      abBreite: 'lg',
      sorter: nachText((f: Fahrzeug) => f.traegerorganisation),
      filters: traegerWerte.length > 0 ? traegerWerte : undefined,
      onFilter: (wert, f) => f.traegerorganisation === wert,
      render: (t) => t ?? '—',
    },
    {
      title: 'Kennzeichen',
      dataIndex: 'kennzeichen',
      key: 'kennzeichen',
      abBreite: 'lg',
      sorter: nachText((f: Fahrzeug) => f.kennzeichen),
      render: (t) => (t ? <span style={monoStil('monoKlein')}>{t}</span> : '—'),
    },
    {
      title: (
        <>
          Stärke <StaerkeSchreibweise />
        </>
      ),
      // Klartext für Spaltenschalter und feste Kopfbreite (`etikettVon`), der Titel ist ein Knoten.
      etikett: 'Stärke F/UF/M//Σ',
      key: 'staerke',
      // Nach der Gesamtstärke (Σ), wie sie hinter „//“ steht.
      sorter: nachZahl((f: Fahrzeug) => staerkeSumme(f.staerke)),
      render: (_, f) => (
        <span style={monoStil('monoKlein')} title={f.staerke ? STAERKE_AUSGESCHRIEBEN : undefined}>
          {staerkeText(f.staerke)}
        </span>
      ),
    },
    ...dienststatusSpalten<Fahrzeug>(dienstOptionen),
  ];

  /**
   * Sortierung, Kopffilter und Suche stehen in der Adresse (LLH-1096, `components/listenGedaechtnis.ts`).
   * Keine Vorgabesortierung: die Reihenfolge des Servers ist der Einstieg (siehe Leitspalte).
   */
  const gedaechtnis = useListenGedaechtnis('stammdaten-fahrzeuge', spalten, {
    ausDaten: ['fahrzeugtyp', 'traeger'],
  });

  return (
    <AdminPage
      titel="Fahrzeuge"
      aktionen={
        /* Der Knopf steht ohne Recht gesperrt, den Grund nennt der Hinweis (LFH-345): ein fehlender
           Knopf ist von „diese Seite kann das gar nicht" nicht zu unterscheiden, „ausgegraut" allein
           wäre eine Ein-Kanal-Aussage (WCAG 1.4.1). Der Slot liegt AUSSERHALB jedes `<form>`
           (`AdminPage`) — hier steht deshalb ein Modal-Öffner, nie ein `htmlType="submit"`. */
        <>
          <StammdatenEinlesen disabled={!istAdmin} />
          <Button
            type="primary"
            disabled={!istAdmin}
            onClick={() => {
              setBearbeite(null);
              setModalOffen(true);
            }}
          >
            Fahrzeug anlegen
          </Button>
        </>
      }
      hinweis={
        <SeitenHinweise
          fehler={dienststatusMutation.error}
          {...DIENSTSTATUS_FEHLER}
          rechteFehlt={!istAdmin}
          rechteText={STAMMDATEN_RECHTE_TEXT}
        />
      }
    >
      {/* Der Fehler tauscht die Tabelle aus (LFH-331): `Datensicht` führt den Kartenzweig an
         `Liste`, und `ListeProps` kennt keinen Fehlerbegriff. Ohne diese Weiche behauptete „Noch
         keine Fahrzeuge" einen leeren Katalog, wenn bloß die Verbindung abgerissen ist. */}
      {/* Ohne Netz angehalten ist nicht leer, sondern nicht geladen (LLH-2376). */}
      {fahrzeugeQuery.isError || angehaltenOhneStand(fahrzeugeQuery) ? (
        <SeitenFehler
          text="Fahrzeuge konnten nicht geladen werden"
          ursache={fahrzeugeQuery.error}
          onWiederholen={() => void fahrzeugeQuery.refetch()}
        />
      ) : (
        <KatalogTabelle
          rowKey="id"
          zeilenMenue={dienststatusMenue(dienstOptionen)}
          loading={fahrzeugeQuery.isLoading}
          dataSource={fahrzeuge}
          columns={spalten}
          gedaechtnis={gedaechtnis}
          mehrzahl="Fahrzeugen"
          locale={{ emptyText: 'Noch keine Fahrzeuge' }}
          // Durchsucht werden die vier Spalten mit Datenbezug (Funkrufname, Typ, Träger, Kennzeichen);
          // Stärke und Status sind render-only. Der Platzhalter nennt alle vier: das Feld wächst mit
          // ihm (`suchfeldStil`), eine ausgeblendete Spalte bleibt durchsuchbar.
          suche={{ platzhalter: 'Funkrufname, Typ, Träger oder Kennzeichen' }}
          spaltenSchalter={{ bezeichnung: 'Fahrzeuge' }}
        />
      )}
      <FahrzeugFormModal
        offen={modalOffen}
        fahrzeug={bearbeite}
        vorschlaege={
          vorschlaegeQuery.data ?? { fahrzeugtyp: [], traegerorganisation: [], standort: [] }
        }
        onClose={() => setModalOffen(false)}
      />
    </AdminPage>
  );
}
