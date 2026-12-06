import { Button } from 'antd';
import DemoMarke from '../components/DemoMarke';
import AdminPage from '../components/AdminPage';
import { Stapel, Status, monoStil } from '../components/instrument';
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
import { listeKategorien, listeMaterial, setzeDienststatus } from '../api/material';
import type { Material, MaterialArt } from '../api/types';
import MaterialFormModal from './MaterialFormModal';
import { globalKeys } from '../api/queryKeys';
import { STAMMDATEN_RECHTE_TEXT } from './rechteText';
import { ART_LABEL } from '../kraefte/materialPosten';
import { loadEinheitVorlagen } from '../api/einheitVorlagen';
import { KennungsLink } from '../components/kennungsLink';
import { einheitVorlageDetailPath } from './stammdatenDetail';
import { vorlagenJeMaterial, type MaterialVerweis } from './vorlagenVerweise';
import { AufFahrzeug } from './VorlagenPaneel';
import { HerkunftAbzeichen, useStammdatenHerkunft } from '../instanz/herkunft';
import {
  DIENSTSTATUS_FEHLER,
  dienststatusMenue,
  dienststatusSpalten,
  useDienststatusMutation,
  type DienststatusOptionen,
} from './dienststatus';

export default function MaterialTab() {
  const { benutzer } = useAuth();
  const herkunft = useStammdatenHerkunft();
  const istAdmin = benutzer?.system_rolle === 'admin';
  const { istSchmal } = useViewport();
  const [modalOffen, setModalOffen] = useState(false);
  const [bearbeite, setBearbeite] = useState<Material | null>(null);

  const materialQuery = useQuery({
    queryKey: globalKeys.materialListe('alle'),
    queryFn: () => listeMaterial(false),
  });
  const kategorienQuery = useQuery({
    queryKey: globalKeys.materialKategorien(),
    queryFn: listeKategorien,
  });

  // Rückrichtung der Einheiten-Vorlagen (LLH-2416): dieselbe Query wie die Vorlagen-Verwaltung.
  const vorlagenQuery = useQuery({
    queryKey: globalKeys.einheitVorlagenListe('alle'),
    queryFn: () => loadEinheitVorlagen('alle'),
  });
  const inVorlagen = vorlagenJeMaterial(vorlagenQuery.data ?? []);

  const dienststatusMutation = useDienststatusMutation(setzeDienststatus, globalKeys.material());

  const posten = materialQuery.data ?? [];
  // Kategorie und Träger filtern mit den Werten der Zeilen (LLH-1096); ohne Wert kein Trichter.
  const kategorieWerte = werteAus(posten, (m) => m.kategorie);
  const traegerWerte = werteAus(posten, (m) => m.traegerorganisation);
  const artFolge = Object.keys(ART_LABEL) as MaterialArt[];

  // Eine Beschreibung für Aktionsspalte und Kontextmenü (LLH-1599, `dienststatus.tsx`).
  const dienstOptionen: DienststatusOptionen<Material> = {
    vomHub: (z) => herkunft.istVomHub('material', z.id),
    mutation: dienststatusMutation,
    istAdmin,
    schmal: istSchmal,
    kennung: (m) => `Material ${m.bezeichnung}`,
    onBearbeiten: (m) => {
      setBearbeite(m);
      setModalOffen(true);
    },
  };

  // Gleiche Bauform wie Fahrzeuge und Personal (LFH-980): Träger fällt unter `lg` weg, der
  // Spaltenschalter zählt ihn.
  const spalten: KatalogSpalte<Material>[] = [
    {
      title: 'Bezeichnung',
      dataIndex: 'bezeichnung',
      key: 'bezeichnung',
      // Unter `md` gedeckelt, damit Status und Aktionen rechts daneben im Bild bleiben (LFH-980).
      width: istSchmal ? KENNUNG_SCHMAL_BREITE : undefined,
      /**
       * Leitspalte: an der Bezeichnung wird ein Materialposten gesucht, nicht an der DB-Kennung —
       * dieselbe Spalte, die `KatalogTabelle` als menschenlesbare Kennung fixiert. `numeric: true`,
       * weil Bezeichnungen Größen tragen („B-Schlauch 5 m" vs. „… 20 m") [abgeleitet].
       *
       * KEIN `defaultSortOrder`: das Backend liefert bereits `ORDER BY bezeichnung`. Die Sortierung
       * ist ein Angebot — absteigend und mit `de`-Kollation statt SQLites BINARY-Vergleich.
       */
      sorter: (a, b) => a.bezeichnung.localeCompare(b.bezeichnung, 'de', { numeric: true }),
      // LFH-733: die Marke steht neben der Bezeichnung; `dataIndex` hält den Suchkorpus beim Rohwert.
      render: (_, m) => (
        <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="mitte">
          <span style={{ overflowWrap: 'anywhere' }}>{m.bezeichnung}</span>
          {m.ist_demo && <DemoMarke />}
          <HerkunftAbzeichen
            herkunft={herkunft.herkunft('material', m.id)}
            quelle={herkunft.quelle}
          />
        </Stapel>
      ),
    },
    {
      title: 'Kategorie',
      dataIndex: 'kategorie',
      key: 'kategorie',
      sorter: nachText((m: Material) => m.kategorie),
      filters: kategorieWerte.length > 0 ? kategorieWerte : undefined,
      onFilter: (wert, m) => m.kategorie === wert,
      render: (t) => t ?? '—',
    },
    {
      // Art des Stamms (LLH-1224): Vorgabe jeder neuen Disposition. Filterwerte fest aus dem
      // Wire-Enum, nicht aus den geladenen Zeilen (Begründung in `SprechgruppenTab`).
      title: 'Art',
      dataIndex: 'art',
      key: 'art',
      filters: artFolge.map((a) => ({ text: ART_LABEL[a], value: a })),
      onFilter: (wert, m) => m.art === wert,
      sorter: nachZahl((m: Material) => artFolge.indexOf(m.art)),
      render: (a: MaterialArt) => ART_LABEL[a],
    },
    {
      title: 'Bestandsnummer',
      dataIndex: 'bestandsnummer',
      key: 'bestandsnummer',
      sorter: nachText((m: Material) => m.bestandsnummer),
      render: (t) => (t ? <span style={monoStil('mono')}>{t}</span> : '—'),
    },
    {
      title: 'Träger',
      dataIndex: 'traegerorganisation',
      key: 'traeger',
      abBreite: 'lg',
      sorter: nachText((m: Material) => m.traegerorganisation),
      filters: traegerWerte.length > 0 ? traegerWerte : undefined,
      onFilter: (wert, m) => m.traegerorganisation === wert,
      render: (t) => t ?? '—',
    },
    {
      // Rückrichtung der Einheiten-Vorlagen (LLH-2416, `frontend/AGENTS.md`, „Eine Verknüpfung
      // steht an beiden Enden“, Punkt 5): je Position der Vorlage ein Link, Menge und Ort. Nur
      // lesend, geändert wird an der Vorlage. Fällt unter `lg` weg wie der Träger. Die feste
      // Breite lässt die Zelle umbrechen; inhaltsgetrieben (`max-content`) schöbe eine lange
      // Zeile die Tabelle unter die feste Status-Spalte.
      title: 'Vorlagen',
      key: 'vorlagen',
      abBreite: 'lg',
      width: 280,
      sorter: nachZahl((m: Material) => inVorlagen.get(m.id)?.length ?? 0),
      render: (_, m) => <VorlagenZelle verweise={inVorlagen.get(m.id) ?? []} />,
    },
    ...dienststatusSpalten<Material>(dienstOptionen),
  ];

  // Stand in der Adresse (LLH-1096); Einstieg bleibt die Reihenfolge des Servers.
  const gedaechtnis = useListenGedaechtnis('stammdaten-material', spalten, {
    ausDaten: ['kategorie', 'traeger'],
  });

  return (
    <AdminPage
      titel="Material"
      aktionen={
        /* Der Knopf steht ohne Recht gesperrt, den Grund nennt der Hinweis (LFH-345): ein fehlender
           Knopf ist von „diese Seite kann das gar nicht" nicht zu unterscheiden, „ausgegraut" allein
           wäre eine Ein-Kanal-Aussage (WCAG 1.4.1). Der Slot liegt AUSSERHALB jedes `<form>`
           (`AdminPage`) — hier steht deshalb ein Modal-Öffner, nie ein `htmlType="submit"`. */
        <Button
          type="primary"
          disabled={!istAdmin}
          onClick={() => {
            setBearbeite(null);
            setModalOffen(true);
          }}
        >
          Material anlegen
        </Button>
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
         kein Material" einen leeren Katalog, wenn bloß die Verbindung abgerissen ist. */}
      {/* Ohne Netz angehalten ist nicht leer, sondern nicht geladen (LLH-2376). */}
      {materialQuery.isError || angehaltenOhneStand(materialQuery) ? (
        <SeitenFehler
          text="Material konnte nicht geladen werden"
          ursache={materialQuery.error}
          onWiederholen={() => void materialQuery.refetch()}
        />
      ) : (
        <KatalogTabelle
          rowKey="id"
          zeilenMenue={dienststatusMenue(dienstOptionen)}
          loading={materialQuery.isLoading}
          dataSource={posten}
          columns={spalten}
          gedaechtnis={gedaechtnis}
          mehrzahl="Posten"
          locale={{ emptyText: 'Noch kein Material' }}
          // Durchsucht werden die vier Spalten mit Datenbezug (Bezeichnung, Kategorie, Bestandsnummer,
          // Träger); die Statusspalte ist render-only. Der Platzhalter nennt alle vier: das Feld wächst
          // mit ihm (`suchfeldStil`, LFH-980).
          suche={{ platzhalter: 'Bezeichnung, Kategorie, Bestandsnr. oder Träger' }}
          spaltenSchalter={{ bezeichnung: 'Material' }}
        />
      )}
      <MaterialFormModal
        offen={modalOffen}
        material={bearbeite}
        kategorien={kategorienQuery.data ?? []}
        onClose={() => setModalOffen(false)}
      />
    </AdminPage>
  );
}

/** Die Vorlagen eines Materials: „Betreuungsgruppe · Menge 20 · auf GW-Bt 1“, eine Zeile je Position. */
function VorlagenZelle({ verweise }: { verweise: readonly MaterialVerweis[] }) {
  if (verweise.length === 0) return <>—</>;
  return (
    <Stapel abstand="xs">
      {verweise.map((v, i) => (
        <Stapel
          key={`${v.vorlageId}-${i}`}
          richtung="zeile"
          umbruch
          abstand="xs"
          ausrichten="mitte"
        >
          <KennungsLink to={einheitVorlageDetailPath(v.vorlageId)}>{v.name}</KennungsLink>
          {!v.aktiv && <Status groesse="klein" ton="neutral" wort="Inaktiv" />}
          <span>· Menge {v.menge}</span>
          {v.fahrzeug ? (
            <>
              <span aria-hidden>·</span>
              <AufFahrzeug fahrzeug={v.fahrzeug} />
            </>
          ) : (
            <span>· an der Einheit</span>
          )}
        </Stapel>
      ))}
    </Stapel>
  );
}
