import { Button, Modal } from 'antd';
import AdminPage from '../components/AdminPage';
import { Knopfreihe, Status, monoStil, schriftStil, Stapel } from '../components/instrument';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import KatalogTabelle, {
  KENNUNG_SCHMAL_BREITE,
  type KatalogSpalte,
} from '../components/KatalogTabelle';
import type { WeitereAktionen } from '../components/Datensicht';
import { ZeilenMenueAusloeser } from '../components/ZeilenMenueAusloeser';
import { useViewport } from '../components/useViewport';
import { nachText, werteAus } from '../components/katalogVergleich';
import { useListenGedaechtnis } from '../components/listenGedaechtnis';
import { HerkunftAbzeichen, VomHubGesperrt, useStammdatenHerkunft } from '../instanz/herkunft';
import { SeitenFehler } from '../components/SeitenZustand';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { angehaltenOhneStand } from '../api/abrufZustand';
import {
  deaktiviereSprechgruppe,
  listeSprechgruppen,
  listeSprechgruppenAuchLokal,
} from '../api/sprechgruppen';
import type { Sprechgruppe } from '../api/types';
import SprechgruppeFormModal from './SprechgruppeFormModal';
import { globalKeys } from '../api/queryKeys';
import { STAMMDATEN_RECHTE_TEXT } from './rechteText';
import { Marke } from '../components/instrument/Marke';

export default function SprechgruppenTab() {
  const { benutzer } = useAuth();
  const istAdmin = benutzer?.system_rolle === 'admin';
  const qc = useQueryClient();
  const [modalOffen, setModalOffen] = useState(false);
  const [bearbeite, setBearbeite] = useState<Sprechgruppe | null>(null);
  // Die Rückfrage steht als EIN Modal außerhalb der Zeilen (LFH-980): im Aktionsmenü unter `md`
  // kann keine Blase am Knopf hängen, und beide Formen fragen gleich.
  const [zuDeaktivieren, setZuDeaktivieren] = useState<Sprechgruppe | null>(null);
  const { istSchmal } = useViewport();
  // Eine Sprechgruppe des Katalogs vom Hub ist nur lesbar (kjezbk06, design.md D6); die
  // Sprechgruppen im Einsatz verteilt der Hub nicht.
  const herkunft = useStammdatenHerkunft();

  const sprechgruppenQuery = useQuery({
    queryKey: globalKeys.sprechgruppenAlle(),
    queryFn: () => listeSprechgruppen(false),
  });
  // Altbestand (LLH-1645): Katalog-Sprechgruppen, deren Name ein Einsatz zugleich als
  // Einsatz-Sprechgruppe trägt. Nur erkannt; die Route nennt Einsätze und ist deshalb Admins
  // vorbehalten. Scheitert der Abruf, fehlt nur die Marke.
  const auchLokalQuery = useQuery({
    queryKey: globalKeys.sprechgruppenAuchLokal(),
    queryFn: listeSprechgruppenAuchLokal,
    enabled: istAdmin,
  });
  const auchLokal = new Map<number, string[]>();
  for (const paar of auchLokalQuery.data ?? []) {
    auchLokal.set(paar.sprechgruppe_id, [
      ...(auchLokal.get(paar.sprechgruppe_id) ?? []),
      `„${paar.einsatz}“`,
    ]);
  }

  // KEIN `onError` (LFH-473): ein Toast wäre nach drei Sekunden weg, danach sagte nichts mehr, dass
  // und warum das Deaktivieren scheiterte. Der Fehler steht im `SeitenHinweise`-Slot unten.
  const deaktivierenMutation = useMutation({
    mutationFn: (id: number) => deaktiviereSprechgruppe(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: globalKeys.sprechgruppen() }),
    // Auch bei Ablehnung schließt die Rückfrage: der Fehler steht im Seitenhinweis.
    onSettled: () => setZuDeaktivieren(null),
  });

  const bearbeiten = (sg: Sprechgruppe) => {
    setBearbeite(sg);
    setModalOffen(true);
  };

  // Der Hinweis ist nachrangig und fällt unter `lg` weg; Status und Aktionen stehen rechts fixiert
  // und sind nicht abwählbar (LFH-980).
  const sprechgruppen = sprechgruppenQuery.data ?? [];
  // Netz und Sicherheit filtern mit den Werten der Zeilen (LLH-1096); ohne Wert kein Trichter.
  const netzWerte = werteAus(sprechgruppen, (sg) => sg.netz);
  const sicherheitWerte = werteAus(sprechgruppen, (sg) => sg.sicherheit);

  /**
   * Aktionen einer Zeile, EINE Quelle für das schmale ⋮ und das Kontextmenü auf jeder Breite
   * (LLH-1599, `KatalogTabelle.zeilenMenue`). Breit stehen dieselben Handlungen als Knöpfe in der
   * Aktionsspalte; der Test der Seite hält beide gleich (design.md D4).
   */
  const zeilenMenue: WeitereAktionen<Sprechgruppe> = {
    // Vom Hub gepflegt: keine Aktionen, auch nicht im Kontextmenü.
    eintraege: (sg) =>
      herkunft.istVomHub('sprechgruppe', sg.id)
        ? []
        : [
            { key: 'bearbeiten', label: 'Bearbeiten' },
            ...(sg.aktiv
              ? [{ key: 'deaktivieren', label: 'Deaktivieren', gefahr: true as const }]
              : []),
          ],
    zugaenglicherName: (sg) => `Aktionen zu Sprechgruppe ${sg.bezeichnung}`,
    onWahl: (aktion, sg) => (aktion === 'bearbeiten' ? bearbeiten(sg) : setZuDeaktivieren(sg)),
  };

  const spalten: KatalogSpalte<Sprechgruppe>[] = [
    {
      title: 'Bezeichnung',
      dataIndex: 'bezeichnung',
      key: 'bezeichnung',
      // Leitspalte: an der Bezeichnung sucht ein Mensch die Sprechgruppe. `numeric: true`, weil
      // die Bezeichner mit Zahlen beginnen (412_F_DRK) und ein rein zeichenweiser Vergleich
      // 42_… vor 412_… einsortierte. Ohne `defaultSortOrder` — die Voreinstellung bleibt die
      // fachliche Reihenfolge des Backends (`sprechgruppe/repo.rs`:
      // ORDER BY betriebsart, sortier, bezeichnung), die TMO und DMO gruppiert hält.
      sorter: (a, b) => a.bezeichnung.localeCompare(b.bezeichnung, 'de', { numeric: true }),
      // Unter `md` gedeckelt, damit Status und Aktionen rechts daneben im Bild bleiben (LFH-980).
      width: istSchmal ? KENNUNG_SCHMAL_BREITE : undefined,
      render: (b: string, sg) => (
        <Stapel richtung="zeile" abstand="sm" umbruch ausrichten="mitte">
          <span style={{ overflowWrap: 'anywhere' }}>{b}</span>
          <HerkunftAbzeichen
            herkunft={herkunft.herkunft('sprechgruppe', sg.id)}
            quelle={herkunft.quelle}
          />
          {/* Die Einsätze stehen in der Marke selbst, nicht nur im Titel: ohne Mauszeiger
             (Touch, Tastatur) wäre ein Titel nicht zu lesen. */}
          {auchLokal.has(sg.id) && (
            <Marke style={{ whiteSpace: 'normal' }}>
              auch lokal in {auchLokal.get(sg.id)?.join(', ')}
            </Marke>
          )}
        </Stapel>
      ),
    },
    {
      title: 'Betriebsart',
      dataIndex: 'betriebsart',
      key: 'betriebsart',
      // Die Filterwerte stehen fest aus dem Wire-Enum `Betriebsart` ("TMO" | "DMO") und werden
      // NICHT aus den geladenen Zeilen abgeleitet: sonst verschwände genau der Filterwert aus
      // der Liste, dessen Zeilen man gerade sucht, weil keine geladene Zeile ihn trägt.
      filters: [
        { text: 'TMO', value: 'TMO' },
        { text: 'DMO', value: 'DMO' },
      ],
      onFilter: (wert, sg) => sg.betriebsart === wert,
      sorter: nachText((sg: Sprechgruppe) => sg.betriebsart),
      // Eine Betriebsart ist eine KENNUNG, kein Zustand — Mono statt einer Etikettfarbe, die
      // TMO und DMO Bedeutungen andichtete (blau = Bedienung, orange = Achtung).
      render: (ba: string) => <span style={monoStil('monoKlein', 500)}>{ba}</span>,
    },
    // Netz und Sicherheit (LFH-1030): Freitext wie „Gateway“ oder „offen“, deshalb Textschrift
    // (ADR-0094); nur die Betriebsart ist eine Kennung.
    {
      title: 'Netz',
      dataIndex: 'netz',
      key: 'netz',
      abBreite: 'lg',
      sorter: nachText((sg: Sprechgruppe) => sg.netz),
      filters: netzWerte.length > 0 ? netzWerte : undefined,
      onFilter: (wert, sg) => sg.netz === wert,
      render: (n?: string) =>
        n ? <span style={{ ...schriftStil('textKlein'), fontWeight: 500 }}>{n}</span> : '—',
    },
    {
      title: 'Sicherheit',
      dataIndex: 'sicherheit',
      key: 'sicherheit',
      abBreite: 'lg',
      sorter: nachText((sg: Sprechgruppe) => sg.sicherheit),
      filters: sicherheitWerte.length > 0 ? sicherheitWerte : undefined,
      onFilter: (wert, sg) => sg.sicherheit === wert,
      render: (n?: string) =>
        n ? <span style={{ ...schriftStil('textKlein'), fontWeight: 500 }}>{n}</span> : '—',
    },
    {
      title: 'Hinweis',
      dataIndex: 'hinweis',
      key: 'hinweis',
      abBreite: 'lg',
      // Weder Sortierung noch Filter (LLH-1096): Freitext ist kein Vergleichswert, die Suche deckt ihn.
      /**
       * Die einzige Freitextspalte — ungekürzt trieb sie die Zeilenhöhe. `showTitle` hält den vollen
       * Wert erreichbar, und der Hinweis steht namentlich im Suchplatzhalter. Gekappt wird an der
       * ZELLE, nicht über eine Spaltenbreite: unter `table-layout: auto`, das `KatalogTabelle` mit
       * `scroll={{ x: 'max-content' }}` erzwingt, ist eine Spaltenbreite wirkungslos (Herleitung in
       * `karten/OnlineQuellenVerwaltung.tsx`).
       */
      ellipsis: { showTitle: true },
      onCell: () => ({ style: { maxWidth: 240 } }),
      render: (h: string | null) => h ?? '—',
    },
    {
      title: 'Aktiv',
      key: 'aktiv',
      immerSichtbar: true,
      fixed: 'right',
      // Zweite Filterachse: der Tab lädt bewusst auch die deaktivierten (`listeSprechgruppen(false)`);
      // wer nur den Bestand im Funkbetrieb sehen will, blendet sie hier weg.
      //
      // OHNE `dataIndex`: `onFilter` und `render` bekommen den ganzen Datensatz, ein Bezug trüge nur
      // den Drahtwert in den Suchkorpus — „al" träfe jede inaktive Zeile („false"), „ru" jede
      // aktive („true"). Bauform wie die Status-Spalte in `pages/BenutzerPage.tsx`.
      filters: [
        { text: 'Aktiv', value: true },
        { text: 'Inaktiv', value: false },
      ],
      onFilter: (wert, sg) => sg.aktiv === wert,
      // Status als getönte Fläche mit Wort, nicht als antd-Farbetikett.
      render: (_, sg) =>
        sg.aktiv ? (
          <Status groesse="klein" ton="normal" wort="Aktiv" />
        ) : (
          <Status groesse="klein" ton="neutral" wort="Inaktiv" />
        ),
    },
    ...(istAdmin
      ? [
          {
            title: 'Aktionen',
            key: 'aktionen',
            immerSichtbar: true,
            fixed: 'right' as const,
            render: (_: unknown, sg: Sprechgruppe) =>
              herkunft.istVomHub('sprechgruppe', sg.id) ? (
                <VomHubGesperrt />
              ) : istSchmal ? (
                // Unter `md` passen zwei Knöpfe neben Kennung und Status nicht in 390 px.
                <ZeilenMenueAusloeser menue={zeilenMenue} zeile={sg} />
              ) : (
                <Knopfreihe umbruch={false}>
                  <Button onClick={() => bearbeiten(sg)}>Bearbeiten</Button>
                  {sg.aktiv && (
                    <Button danger onClick={() => setZuDeaktivieren(sg)}>
                      Deaktivieren
                    </Button>
                  )}
                </Knopfreihe>
              ),
          },
        ]
      : []),
  ];

  // Stand in der Adresse (LLH-1096); Einstieg bleibt die fachliche Reihenfolge des Servers.
  const gedaechtnis = useListenGedaechtnis('stammdaten-sprechgruppen', spalten, {
    ausDaten: ['netz', 'sicherheit'],
  });

  return (
    <AdminPage
      titel="Sprechgruppen"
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
          Sprechgruppe anlegen
        </Button>
      }
      hinweis={
        <SeitenHinweise
          fehler={deaktivierenMutation.error}
          fehlerTitel="Nicht deaktiviert"
          fehlerFallback="Deaktivieren fehlgeschlagen"
          rechteFehlt={!istAdmin}
          rechteText={STAMMDATEN_RECHTE_TEXT}
        />
      }
    >
      {/* Der Fehler tauscht die Tabelle aus (LFH-331): `Datensicht` führt den Kartenzweig an
         `Liste`, und `ListeProps` kennt keinen Fehlerbegriff. Ohne diese Weiche behauptete „Noch
         keine Sprechgruppen" einen leeren Katalog, wenn bloß die Verbindung abgerissen ist. */}
      {/* Ohne Netz angehalten ist nicht leer, sondern nicht geladen (LLH-2376). */}
      {sprechgruppenQuery.isError || angehaltenOhneStand(sprechgruppenQuery) ? (
        <SeitenFehler
          text="Sprechgruppen konnten nicht geladen werden"
          ursache={sprechgruppenQuery.error}
          onWiederholen={() => void sprechgruppenQuery.refetch()}
        />
      ) : (
        <KatalogTabelle
          rowKey="id"
          loading={sprechgruppenQuery.isLoading}
          dataSource={sprechgruppen}
          columns={spalten}
          gedaechtnis={gedaechtnis}
          mehrzahl="Sprechgruppen"
          locale={{ emptyText: 'Noch keine Sprechgruppen' }}
          suche={{ platzhalter: 'Bezeichnung, Betriebsart, Netz oder Hinweis' }}
          spaltenSchalter={{ bezeichnung: 'Sprechgruppen' }}
          zeilenMenue={istAdmin ? zeilenMenue : undefined}
        />
      )}
      <Modal
        open={zuDeaktivieren != null}
        title={
          zuDeaktivieren
            ? `Sprechgruppe ${zuDeaktivieren.bezeichnung} deaktivieren?`
            : 'Sprechgruppe deaktivieren?'
        }
        // Der Knopf nennt die Handlung, nie nur „Ja“ oder „OK“.
        okText="Sprechgruppe deaktivieren"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: deaktivierenMutation.isPending }}
        onOk={() => zuDeaktivieren && deaktivierenMutation.mutate(zuDeaktivieren.id)}
        onCancel={() => setZuDeaktivieren(null)}
        destroyOnHidden
      />
      <SprechgruppeFormModal
        offen={modalOffen}
        sprechgruppe={bearbeite}
        onClose={() => setModalOffen(false)}
      />
    </AdminPage>
  );
}
