import { Button, Modal, Space } from 'antd';
import AdminPage from '../components/AdminPage';
import { Kennung, Stapel, Status, Textstufe, monoStil } from '../components/instrument';
import { Marke } from '../components/instrument/Marke';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import KatalogTabelle, {
  KENNUNG_SCHMAL_BREITE,
  type KatalogSpalte,
} from '../components/KatalogTabelle';
import type { WeitereAktionen } from '../components/Datensicht';
import { ZeilenMenueAusloeser } from '../components/ZeilenMenueAusloeser';
import { useViewport } from '../components/useViewport';
import { nachText, nachZahl } from '../components/katalogVergleich';
import { useListenGedaechtnis } from '../components/listenGedaechtnis';
import { HerkunftAbzeichen, VomHubGesperrt, useStammdatenHerkunft } from '../instanz/herkunft';
import { SeitenFehler } from '../components/SeitenZustand';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { angehaltenOhneStand } from '../api/abrufZustand';
import {
  updateExterneStelle,
  fetchExterneStellen,
  useKanaeleSammlung,
} from '../api/externeStellen';
import type { ExterneStelle, ExterneStelleArt, Fachrichtung, KanalArt } from '../api/types';
import { FACHRICHTUNG_WORT } from '../personen/personMeta';
import { KANAL_REIHENFOLGE, kanalKurz } from '../ausgang/kanalAnzeige';
import { globalKeys } from '../api/queryKeys';
import { STAMMDATEN_RECHTE_TEXT } from './rechteText';
import ExterneStelleFormModal from './ExterneStelleFormModal';
import { EXTERNE_STELLE_ARTEN, EXTERNE_STELLE_ART_LABEL } from './externeStellenVorschlaege';

/**
 * Katalog „Externe Stellen“ (LFH-1194, design.md D10): Leitstellen, Behörden, Polizei,
 * Hilfsorganisationen und Krankenhäuser (LLH-2551) der Organisation. Kein Löschen; Deaktivieren lässt sich zurücknehmen.
 * Bauform wie `SprechgruppenTab` (Filterachsen Art und Aktiv, Rückfrage als ein Modal). Eine
 * Stelle vom Hub ist nur lesbar (kjezbk06, design.md D6).
 */
export default function ExterneStellenTab() {
  const { benutzer } = useAuth();
  const istAdmin = benutzer?.system_rolle === 'admin';
  const qc = useQueryClient();
  const [modalOffen, setModalOffen] = useState(false);
  const [bearbeite, setBearbeite] = useState<ExterneStelle | null>(null);
  const [zuDeaktivieren, setZuDeaktivieren] = useState<ExterneStelle | null>(null);
  const { istSchmal } = useViewport();
  const herkunft = useStammdatenHerkunft();

  const stellenQuery = useQuery({
    queryKey: globalKeys.externeStellenListe('alle'),
    queryFn: () => fetchExterneStellen('alle'),
  });
  // Adressen je Stelle und Kanal für den Hinweis in der Liste (LLH-2093, Fax LLH-2095, Matrix LLH-2094); nur aktive Stellen.
  const kanaeleQuery = useKanaeleSammlung();
  const anzahlJeKanal = new Map<KanalArt, Map<number, number>>();
  for (const k of kanaeleQuery.data ?? []) {
    const zaehler = anzahlJeKanal.get(k.channel.channel) ?? new Map<number, number>();
    zaehler.set(k.agency_id, (zaehler.get(k.agency_id) ?? 0) + 1);
    anzahlJeKanal.set(k.channel.channel, zaehler);
  }
  /** „2 Mail, 1 Matrix, 1 Fax“, je Kanal ein Posten; leer, wenn die Stelle keine Adresse hat. */
  const adressenText = (id: number) =>
    KANAL_REIHENFOLGE.filter((art) => anzahlJeKanal.get(art)?.has(id))
      .map((art) => `${anzahlJeKanal.get(art)?.get(id)} ${kanalKurz(art)}`)
      .join(', ');
  // Kommt die zuständige Leitstelle vom Hub, folgt die Markierung dem Hub (kjezbk06, D4).
  const zustaendigVomHub = (stellenQuery.data ?? []).some(
    (s) => s.zustaendig && herkunft.istVomHub('externe_stelle', s.id),
  );

  // KEIN `onError`-Toast (LFH-473): der Fehler steht im `SeitenHinweise`-Slot.
  const aktivMutation = useMutation({
    mutationFn: ({ id, aktiv }: { id: number; aktiv: boolean }) =>
      updateExterneStelle(id, { aktiv }),
    onSuccess: () => qc.invalidateQueries({ queryKey: globalKeys.externeStellen() }),
    onSettled: () => setZuDeaktivieren(null),
  });

  const bearbeiten = (s: ExterneStelle) => {
    setBearbeite(s);
    setModalOffen(true);
  };

  /**
   * Aktionen einer Zeile, EINE Quelle für das schmale ⋮ und das Kontextmenü auf jeder Breite
   * (LLH-1599, `KatalogTabelle.zeilenMenue`). Breit stehen dieselben Handlungen als Knöpfe in der
   * Aktionsspalte; der Test der Seite hält beide gleich (design.md D4).
   */
  const zeilenMenue: WeitereAktionen<ExterneStelle> = {
    // Vom Hub gepflegt: keine Aktionen, auch nicht im Kontextmenü.
    eintraege: (s) =>
      herkunft.istVomHub('externe_stelle', s.id)
        ? []
        : [
            { key: 'bearbeiten', label: 'Bearbeiten' },
            s.aktiv
              ? { key: 'deaktivieren', label: 'Deaktivieren', gefahr: true }
              : { key: 'aktivieren', label: 'Aktivieren' },
          ],
    zugaenglicherName: (s) => `Aktionen zu ${s.bezeichnung}`,
    onWahl: (aktion, s) => {
      if (aktion === 'bearbeiten') bearbeiten(s);
      else if (aktion === 'deaktivieren') setZuDeaktivieren(s);
      else aktivMutation.mutate({ id: s.id, aktiv: true });
    },
  };

  const spalten: KatalogSpalte<ExterneStelle>[] = [
    {
      title: 'Bezeichnung',
      dataIndex: 'bezeichnung',
      key: 'bezeichnung',
      // Ohne `defaultSortOrder`: die Voreinstellung bleibt die fachliche Reihenfolge des
      // Backends (Art, zuständige vorn, Name).
      sorter: (a, b) => a.bezeichnung.localeCompare(b.bezeichnung, 'de'),
      width: istSchmal ? KENNUNG_SCHMAL_BREITE : undefined,
      render: (_: string, s) => (
        <span style={{ overflowWrap: 'anywhere' }}>
          {s.bezeichnung}
          {s.zustaendig && (
            <>
              {' '}
              <Status groesse="klein" ton="normal" wort="zuständig" />
            </>
          )}
          {adressenText(s.id) !== '' && (
            <>
              {' '}
              <Textstufe stufe="textKlein" ton="gedaempft">
                {adressenText(s.id)}
              </Textstufe>
            </>
          )}
          {herkunft.quelle && (
            <>
              {' '}
              <HerkunftAbzeichen
                herkunft={herkunft.herkunft('externe_stelle', s.id)}
                quelle={herkunft.quelle}
              />
            </>
          )}
        </span>
      ),
    },
    {
      title: 'Art',
      dataIndex: 'art',
      key: 'art',
      // Filterwerte fest aus dem Wire-Enum, nicht aus den geladenen Zeilen (Begründung in
      // `SprechgruppenTab`).
      filters: EXTERNE_STELLE_ARTEN.map((art) => ({
        text: EXTERNE_STELLE_ART_LABEL[art],
        value: art,
      })),
      onFilter: (wert, s) => s.art === wert,
      // In der Folge des Katalogs, wie der Server die Stellen ordnet, nicht nach dem Wort.
      sorter: nachZahl((s: ExterneStelle) => EXTERNE_STELLE_ARTEN.indexOf(s.art)),
      render: (art: ExterneStelleArt) => EXTERNE_STELLE_ART_LABEL[art],
    },
    // Krankenhaus (LLH-2551): Fachrichtungen als Marken, der Ort als Text; bei anderen Arten leer.
    {
      title: 'Fachrichtungen',
      key: 'fachrichtungen',
      abBreite: 'lg',
      // Filterwerte fest aus dem Katalog; trifft, wer die Fachrichtung unter seinen hat. Ohne
      // Sortierung, eine Menge hat keine Folge (wie die Qualifikationen am Personal).
      filters: (Object.keys(FACHRICHTUNG_WORT) as Fachrichtung[]).map((f) => ({
        text: FACHRICHTUNG_WORT[f],
        value: f,
      })),
      onFilter: (wert, s) => (s.fachrichtungen ?? []).includes(wert as Fachrichtung),
      render: (_: unknown, s: ExterneStelle) =>
        s.fachrichtungen?.length ? (
          <Stapel richtung="zeile" abstand="xs" umbruch>
            {s.fachrichtungen.map((f) => (
              <Marke key={f}>{FACHRICHTUNG_WORT[f]}</Marke>
            ))}
          </Stapel>
        ) : (
          '—'
        ),
    },
    {
      title: 'Ort',
      dataIndex: 'ort',
      key: 'ort',
      abBreite: 'lg',
      sorter: nachText((s: ExterneStelle) => s.ort),
      render: (o?: string) => o ?? '—',
    },
    {
      title: 'Rufnummer',
      dataIndex: 'rufnummer',
      key: 'rufnummer',
      abBreite: 'lg',
      sorter: nachText((s: ExterneStelle) => s.rufnummer),
      render: (r?: string) => (r ? <span style={monoStil('monoKlein', 500)}>{r}</span> : '—'),
    },
    {
      title: 'Funkrufname',
      dataIndex: 'funkrufname',
      key: 'funkrufname',
      abBreite: 'lg',
      sorter: nachText((s: ExterneStelle) => s.funkrufname),
      render: (f?: string) =>
        f ? (
          <Kennung stufe="monoKlein" gewicht={500}>
            {f}
          </Kennung>
        ) : (
          '—'
        ),
    },
    {
      title: 'Aktiv',
      key: 'aktiv',
      immerSichtbar: true,
      fixed: 'right',
      // OHNE `dataIndex` (Begründung in `SprechgruppenTab`).
      filters: [
        { text: 'Aktiv', value: true },
        { text: 'Inaktiv', value: false },
      ],
      onFilter: (wert, s) => s.aktiv === wert,
      render: (_, s) =>
        s.aktiv ? (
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
            render: (_: unknown, s: ExterneStelle) =>
              herkunft.istVomHub('externe_stelle', s.id) ? (
                <VomHubGesperrt />
              ) : istSchmal ? (
                <ZeilenMenueAusloeser menue={zeilenMenue} zeile={s} />
              ) : (
                <Space size="middle">
                  <Button onClick={() => bearbeiten(s)}>Bearbeiten</Button>
                  {s.aktiv ? (
                    <Button danger onClick={() => setZuDeaktivieren(s)}>
                      Deaktivieren
                    </Button>
                  ) : (
                    <Button
                      loading={aktivMutation.isPending && aktivMutation.variables?.id === s.id}
                      onClick={() => aktivMutation.mutate({ id: s.id, aktiv: true })}
                    >
                      Aktivieren
                    </Button>
                  )}
                </Space>
              ),
          },
        ]
      : []),
  ];

  // Stand in der Adresse (LLH-1096); Einstieg bleibt die fachliche Reihenfolge des Servers.
  const gedaechtnis = useListenGedaechtnis('stammdaten-externe-stellen', spalten);

  return (
    <AdminPage
      titel="Externe Stellen"
      aktionen={
        /* Ohne Recht gesperrt, den Grund nennt der Hinweis (LFH-345, Begründung in
           `SprechgruppenTab`). */
        <Button
          type="primary"
          disabled={!istAdmin}
          onClick={() => {
            setBearbeite(null);
            setModalOffen(true);
          }}
        >
          Externe Stelle anlegen
        </Button>
      }
      hinweis={
        <SeitenHinweise
          fehler={aktivMutation.error}
          fehlerTitel="Nicht geändert"
          fehlerFallback="Ändern fehlgeschlagen"
          rechteFehlt={!istAdmin}
          rechteText={STAMMDATEN_RECHTE_TEXT}
        />
      }
    >
      {/* Ohne Netz angehalten ist nicht leer, sondern nicht geladen (LLH-2376). */}
      {stellenQuery.isError || angehaltenOhneStand(stellenQuery) ? (
        <SeitenFehler
          text="Externe Stellen konnten nicht geladen werden"
          ursache={stellenQuery.error}
          onWiederholen={() => void stellenQuery.refetch()}
        />
      ) : (
        <KatalogTabelle
          rowKey="id"
          loading={stellenQuery.isLoading}
          dataSource={stellenQuery.data ?? []}
          columns={spalten}
          gedaechtnis={gedaechtnis}
          mehrzahl="Stellen"
          locale={{ emptyText: 'Noch keine externen Stellen' }}
          suche={{ platzhalter: 'Bezeichnung, Ort, Rufnummer oder Funkrufname' }}
          spaltenSchalter={{ bezeichnung: 'Externe Stellen' }}
          zeilenMenue={istAdmin ? zeilenMenue : undefined}
        />
      )}
      <Modal
        open={zuDeaktivieren != null}
        title={
          zuDeaktivieren
            ? `${zuDeaktivieren.bezeichnung} deaktivieren?`
            : 'Externe Stelle deaktivieren?'
        }
        okText="Stelle deaktivieren"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: aktivMutation.isPending }}
        onOk={() => zuDeaktivieren && aktivMutation.mutate({ id: zuDeaktivieren.id, aktiv: false })}
        onCancel={() => setZuDeaktivieren(null)}
        destroyOnHidden
      >
        {zuDeaktivieren?.zustaendig
          ? 'Sie ist die zuständige Leitstelle; die Markierung entfällt. Bestehende Einsätze behalten ihre meldende Stelle.'
          : 'Sie erscheint nicht mehr als Vorschlag. Bestehende Einsätze behalten ihre meldende Stelle.'}
      </Modal>
      <ExterneStelleFormModal
        offen={modalOffen}
        stelle={bearbeite}
        zustaendigVomHub={zustaendigVomHub}
        onClose={() => setModalOffen(false)}
      />
    </AdminPage>
  );
}
