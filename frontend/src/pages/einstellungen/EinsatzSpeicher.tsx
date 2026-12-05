import { Alert } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { SeitenFehler, SeitenLeer, SeitenSkeleton } from '../../components/SeitenZustand';
import KatalogTabelle, { type KatalogSpalte } from '../../components/KatalogTabelle';
import { Balken, Paneel, Stapel, Textstufe, useRollen } from '../../components/instrument';
import ZeitAnzeige from '../../anzeige/ZeitAnzeige';
import { einsatzKeys } from '../../api/queryKeys';
import { ladeSpeicherBelegung, type StorageFile } from '../../api/speicherBelegung';
import type { components } from '../../api/types.generated';
import { useModulFreigaben } from '../../einsatz/useSprungSperre';
import { istKeyFreigegeben } from '../../einsatz/modulRegistry';
import { formatGroesse } from '../../karten/formatGroesse';
import { SPEICHER_ABLAGEN } from './speicherAblagen';

type StorageAreaUsage = components['schemas']['StorageAreaUsage'];
/** Eine Datei mit ihrem Platz in der Liste: der Server gibt keine Kennung mit. */
type DateiZeile = StorageFile & { nr: number };

/**
 * Sektion `…/einstellungen/speicher` (LLH-2459): wie viel der Einsatz belegt, in welchen Ablagen
 * es liegt, die größten Dateien und je Ablage der Weg zum Aufräumen. Die Sektion löscht nichts;
 * entfernt wird am Ort der Ablage, und „Entfernen“ sagt je Ablage, ob das Platz frei gibt. Ziel
 * des Hinweises „Viel Speicher belegt“.
 *
 * Am Spiegel gilt die Grenze der führenden Instanz: dort steht ihr Name statt Grenze, Balken und
 * Spalte „Entfernen“ (Entscheidung 5 des Entwurfs
 * `docs/superpowers/specs/2026-12-05-zxsgyyag-speicherbelegung-einsatz-design.md`).
 */
export default function EinsatzSpeicher() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { rollen } = useRollen();
  const freigaben = useModulFreigaben(einsatzId);
  const query = useQuery({
    queryKey: einsatzKeys.speicherBelegung(einsatzId),
    queryFn: () => ladeSpeicherBelegung(einsatzId),
    // Wer nach dem Aufräumen zurückkommt, sieht den neuen Stand, nicht den des letzten Besuchs.
    refetchOnMount: 'always',
  });

  if (query.isLoading) return <SeitenSkeleton />;
  if (!query.data) {
    return (
      <SeitenFehler
        text="Speicherbelegung nicht ladbar oder kein Zugriff"
        onWiederholen={() => void query.refetch()}
      />
    );
  }

  const belegung = query.data;
  const grenze = belegung.notice_threshold_bytes ?? null;
  const istSpiegel = belegung.mirror_of != null;
  const ueberGrenze = grenze != null && belegung.used_bytes >= grenze;
  const darfOeffnen = (modul: string | null) =>
    modul != null && istKeyFreigegeben(modul, freigaben);

  const ablageSpalten: KatalogSpalte<StorageAreaUsage>[] = [
    {
      title: 'Ablage',
      key: 'ablage',
      render: (_, z) => SPEICHER_ABLAGEN[z.area].label,
    },
    {
      title: 'Größe',
      key: 'groesse',
      zahl: true,
      render: (_, z) => formatGroesse(z.bytes),
    },
    {
      title: 'Dateien',
      key: 'dateien',
      zahl: true,
      render: (_, z) => z.files,
    },
    ...(istSpiegel
      ? []
      : [
          {
            title: 'Entfernen',
            key: 'entfernen',
            render: (_: unknown, z: StorageAreaUsage) => SPEICHER_ABLAGEN[z.area].entfernen,
          },
        ]),
    {
      title: '',
      key: 'oeffnen',
      etikett: 'Öffnen',
      immerSichtbar: true,
      render: (_, z) => {
        const ablage = SPEICHER_ABLAGEN[z.area];
        const ziel = ablage.ziel(einsatzId);
        if (!ziel || !darfOeffnen(ablage.modul)) return null;
        return (
          <Link to={ziel} aria-label={`${ablage.label} öffnen`}>
            Öffnen
          </Link>
        );
      },
    },
  ];

  const dateiSpalten: KatalogSpalte<DateiZeile>[] = [
    {
      title: 'Datei',
      key: 'datei',
      render: (_, d) => d.name ?? `Datei in ${SPEICHER_ABLAGEN[d.area].label}`,
    },
    {
      title: 'Ablage',
      key: 'ablage',
      render: (_, d) => SPEICHER_ABLAGEN[d.area].label,
    },
    {
      title: 'Größe',
      key: 'groesse',
      zahl: true,
      render: (_, d) => formatGroesse(d.bytes),
    },
    {
      title: 'Abgelegt',
      key: 'zeit',
      zahl: true,
      render: (_, d) => <ZeitAnzeige wert={d.created_at} />,
    },
    {
      title: '',
      key: 'oeffnen',
      etikett: 'Öffnen',
      immerSichtbar: true,
      render: (_, d) => {
        const ablage = SPEICHER_ABLAGEN[d.area];
        // Ohne Leserecht kommt kein Name: dann auch kein Sprung (Entscheidung 4).
        if (d.name == null && !ablage.sprungOhneBesitzer) return null;
        if (d.owner_id == null && !ablage.sprungOhneBesitzer) return null;
        const ziel = ablage.ziel(einsatzId, d.owner_id);
        if (!ziel || !darfOeffnen(ablage.modul)) return null;
        return (
          <Link to={ziel} aria-label={`${d.name ?? ablage.label} öffnen`}>
            Öffnen
          </Link>
        );
      },
    },
  ];

  return (
    <Stapel abstand="lg">
      {istSpiegel ? (
        <Alert
          type="info"
          showIcon
          title={`Diesen Einsatz führt ${belegung.mirror_of}. Die Speicherwarnung gilt für den Server dort; aufräumen lässt sich nur dort. Die Zahlen unten sind die Kopie auf diesem Server.`}
        />
      ) : null}
      <Paneel
        titel="Speicher"
        meta={
          grenze != null
            ? `Belegt ${formatGroesse(belegung.used_bytes)} · Hinweis ab ${formatGroesse(grenze)}`
            : `Belegt ${formatGroesse(belegung.used_bytes)}`
        }
        koerperPolster
      >
        <Stapel abstand="sm">
          {grenze != null && (
            <Balken
              wert={belegung.used_bytes}
              max={grenze}
              hoehe={6}
              farbe={ueberGrenze ? rollen.alarm : rollen.normal}
              beschriftung={
                ueberGrenze ? 'Belegung über der Hinweisgrenze' : 'Belegung unter der Hinweisgrenze'
              }
              label={ueberGrenze ? 'über der Grenze' : undefined}
            />
          )}
          {!istSpiegel && (
            <Textstufe ton="gedaempft">
              Dateien liegen auf dem Server dieses Einsatzes. Entfernen gibt nur dort Platz frei, wo
              es dabeisteht.
            </Textstufe>
          )}
        </Stapel>
      </Paneel>
      {belegung.areas.length === 0 ? (
        <SeitenLeer titel="Noch keine Dateien" />
      ) : (
        <>
          <Paneel titel="Ablagen">
            <KatalogTabelle<StorageAreaUsage>
              rowKey="area"
              size="small"
              pagination={false}
              columns={ablageSpalten}
              dataSource={belegung.areas}
              mehrzahl="Ablagen"
            />
          </Paneel>
          {belegung.largest_files.length > 0 && (
            <Paneel titel="Größte Dateien">
              <KatalogTabelle<DateiZeile>
                rowKey="nr"
                size="small"
                pagination={false}
                columns={dateiSpalten}
                dataSource={belegung.largest_files.map((d, nr) => ({ ...d, nr }))}
                mehrzahl="Dateien"
              />
            </Paneel>
          )}
        </>
      )}
    </Stapel>
  );
}
