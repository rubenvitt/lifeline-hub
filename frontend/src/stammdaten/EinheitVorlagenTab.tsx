import { StaerkeSchreibweise } from '../anzeige/KuerzelErklaerung';
import { STAERKE_AUSGESCHRIEBEN } from '../anzeige/staerke';
import { Button } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import AdminPage from '../components/AdminPage';
import DemoMarke from '../components/DemoMarke';
import { Kennung, Status, schriftStil, Stapel } from '../components/instrument';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import KatalogTabelle, {
  KENNUNG_SCHMAL_BREITE,
  type KatalogSpalte,
} from '../components/KatalogTabelle';
import { KennungsLink } from '../components/kennungsLink';
import { SeitenFehler } from '../components/SeitenZustand';
import { useViewport } from '../components/useViewport';
import { useListenGedaechtnis } from '../components/listenGedaechtnis';
import { useAuth } from '../auth/AuthContext';
import { angehaltenOhneStand } from '../api/abrufZustand';
import { loadEinheitVorlagen } from '../api/einheitVorlagen';
import { globalKeys } from '../api/queryKeys';
import type { EinheitVorlage } from '../api/types';
import { STAMMDATEN_RECHTE_TEXT } from './rechteText';
import { einheitVorlageDetailPath } from './stammdatenDetail';
import { orderAsTree, qualiSollTextVon, sollText, type VorlageRow } from './einheitVorlagenBaum';
import { HerkunftAbzeichen, useStammdatenHerkunft } from '../instanz/herkunft';
import EinheitVorlageFormModal from './EinheitVorlageFormModal';

/** Einzug je Stufe der Unterstellung. */
const INDENT_PX = 20;

/**
 * Sektion „Einheiten-Vorlagen“ (LLH-1042, Spec `einheit-vorlagen`): stehende Einheiten mit
 * Untereinheiten, Stamm-Fahrzeugen und Stammbesetzung. Die Liste steht als Baum (Untereinheiten
 * eingerückt unter ihrer Vorlage) und trägt deshalb keinen Sortierer; gesucht wird über Name,
 * Typ, Unterstellung und Fahrzeuge. Gepflegt wird auf der Detailseite, angelegt im Dialog.
 */
export default function EinheitVorlagenTab() {
  const herkunft = useStammdatenHerkunft();
  const { benutzer } = useAuth();
  const isAdmin = benutzer?.system_rolle === 'admin';
  const { istSchmal } = useViewport();
  const navigate = useNavigate();
  const [modalOpen, setModalOpen] = useState(false);

  const vorlagenQuery = useQuery({
    queryKey: globalKeys.einheitVorlagenListe('alle'),
    queryFn: () => loadEinheitVorlagen('alle'),
  });
  const vorlagen = vorlagenQuery.data ?? [];
  const names = new Map(vorlagen.map((v) => [v.id, v.name]));
  const parentName = (v: EinheitVorlage) =>
    v.ueber_vorlage_id != null ? names.get(v.ueber_vorlage_id) : undefined;
  const rows = orderAsTree(vorlagen);

  /**
   * Ein Baum (Unterstellung eingerückt, `orderAsTree`): keine Sortierung, ihre Folge ist die Aussage
   * (Spec `tabellen-sortieren-filtern`, „Baum ohne Sortieren und Filtern“, LLH-1096). Der Aktiv-Filter
   * stand schon vorher da und blendet nur Zeilen aus; er bleibt und steht wie überall in der Adresse.
   */
  const columns: KatalogSpalte<VorlageRow>[] = [
    {
      title: 'Name',
      key: 'name',
      width: istSchmal ? KENNUNG_SCHMAL_BREITE : undefined,
      // Für die Suche: die Zeile trägt den Namen nur verschachtelt.
      dataIndex: ['vorlage', 'name'],
      render: (_, { vorlage, depth }) => (
        <div data-tiefe={depth} style={{ paddingInlineStart: depth * INDENT_PX }}>
          <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="mitte">
            <KennungsLink
              to={einheitVorlageDetailPath(vorlage.id)}
              style={{ overflowWrap: 'anywhere' }}
            >
              {vorlage.name}
            </KennungsLink>
            {vorlage.ist_demo && <DemoMarke />}
            <HerkunftAbzeichen
              herkunft={herkunft.herkunft('einheit_vorlage', vorlage.id)}
              quelle={herkunft.quelle}
            />
          </Stapel>
        </div>
      ),
    },
    { title: 'Typ', key: 'typ', dataIndex: ['vorlage', 'typ_label'] },
    {
      title: 'Unter',
      key: 'unter',
      abBreite: 'lg',
      suchText: ({ vorlage }) => parentName(vorlage),
      render: (_, { vorlage }) => parentName(vorlage) ?? '—',
    },
    {
      title: 'Fahrzeuge',
      key: 'fahrzeuge',
      suchText: ({ vorlage }) => vorlage.fahrzeuge.map((f) => f.funkrufname).join(' '),
      render: (_, { vorlage }) =>
        vorlage.fahrzeuge.length === 0 ? (
          '—'
        ) : (
          <Stapel richtung="zeile" umbruch abstand="sm" ausrichten="mitte">
            {vorlage.fahrzeuge.map((f) => (
              <Kennung key={f.fahrzeug_id} stufe="monoKlein">
                {f.funkrufname}
              </Kennung>
            ))}
          </Stapel>
        ),
    },
    {
      title: (
        <>
          Soll (<StaerkeSchreibweise />)
        </>
      ),
      // Klartext für Spaltenschalter und feste Kopfbreite (`etikettVon`), der Titel ist ein Knoten.
      etikett: 'Soll (F/UF/M//Σ)',
      key: 'soll',
      // Das Qualifikationssoll folgt in Satzschrift (LLH-1553).
      render: (_, { vorlage }) => {
        const quali = qualiSollTextVon(vorlage);
        return (
          <>
            <span
              // Gemischt („1/2/6//9 (Vorgabe)“): Textschrift mit gleich breiten Ziffern (ADR-0094).
              style={{ ...schriftStil('textKlein'), fontVariantNumeric: 'tabular-nums' }}
              title={vorlage.soll ? STAERKE_AUSGESCHRIEBEN : undefined}
            >
              {sollText(vorlage)}
            </span>
            {quali ? ` · ${quali}` : null}
          </>
        );
      },
    },
    {
      title: 'Aktiv',
      key: 'aktiv',
      immerSichtbar: true,
      fixed: 'right',
      filters: [
        { text: 'Aktiv', value: true },
        { text: 'Inaktiv', value: false },
      ],
      onFilter: (value, { vorlage }) => vorlage.aktiv === value,
      render: (_, { vorlage }) =>
        vorlage.aktiv ? (
          <Status groesse="klein" ton="normal" wort="Aktiv" />
        ) : (
          <Status groesse="klein" ton="neutral" wort="Inaktiv" />
        ),
    },
  ];

  const gedaechtnis = useListenGedaechtnis('stammdaten-einheiten', columns);

  return (
    <AdminPage
      titel="Einheiten-Vorlagen"
      aktionen={
        /* Ohne Recht gesperrt statt versteckt; den Grund nennt der Hinweis (LFH-345). */
        <Button type="primary" disabled={!isAdmin} onClick={() => setModalOpen(true)}>
          Vorlage anlegen
        </Button>
      }
      hinweis={<SeitenHinweise rechteFehlt={!isAdmin} rechteText={STAMMDATEN_RECHTE_TEXT} />}
    >
      {/* Ohne Netz angehalten ist nicht leer, sondern nicht geladen (LLH-2376). */}
      {vorlagenQuery.isError || angehaltenOhneStand(vorlagenQuery) ? (
        <SeitenFehler
          text="Einheiten-Vorlagen konnten nicht geladen werden"
          ursache={vorlagenQuery.error}
          onWiederholen={() => void vorlagenQuery.refetch()}
        />
      ) : (
        <KatalogTabelle
          rowKey={(r) => r.vorlage.id}
          loading={vorlagenQuery.isLoading}
          dataSource={rows}
          columns={columns}
          gedaechtnis={gedaechtnis}
          mehrzahl="Vorlagen"
          locale={{ emptyText: 'Noch keine Einheiten-Vorlagen' }}
          suche={{ platzhalter: 'Name, Typ, Unterstellung oder Fahrzeug' }}
          spaltenSchalter={{ bezeichnung: 'Einheiten-Vorlagen' }}
        />
      )}
      <EinheitVorlageFormModal
        open={modalOpen}
        vorlagen={vorlagen}
        onClose={() => setModalOpen(false)}
        onCreated={(v) => void navigate(einheitVorlageDetailPath(v.id))}
      />
    </AdminPage>
  );
}
