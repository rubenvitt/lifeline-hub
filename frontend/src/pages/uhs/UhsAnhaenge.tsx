import { useState } from 'react';
import { Alert, Collapse } from 'antd';
import { useQuery } from '@tanstack/react-query';
import {
  entferneUhsAnhang,
  ladeUhsAnhangZugriffe,
  legeUhsAnhangAb,
  listeUhsAnhaenge,
  uhsAnhangDownloadPfad,
} from '../../api/einsatzUhs';
import { angehaltenOhneStand } from '../../api/abrufZustand';
import { einsatzKeys } from '../../api/queryKeys';
import type { AnhangZugriff, Uhs } from '../../api/types';
import ErfassungsAnhaenge from '../../components/erfassungsAnhaenge/ErfassungsAnhaenge';
import KatalogTabelle, { type KatalogSpalte } from '../../components/KatalogTabelle';
import ZeitAnzeige from '../../anzeige/ZeitAnzeige';

/** Steht im Ablegen-Dialog (Spec `uhs-anhaenge`, „Hinweis auf die Protokollierung“). */
export const UHS_ABLAGE_HINWEIS = 'Abrufe werden protokolliert.';

const FASSUNG: Record<AnhangZugriff['fassung'], string> = {
  bereinigt: 'bereinigt',
  original: 'Original (mit Standort)',
};

interface Props {
  einsatzId: number;
  uhs: Pick<Uhs, 'id' | 'bezeichnung' | 'storniert_at'>;
  /** Schreibrecht im Einsatz (Rolle + aktiver Einsatz), wie die übrigen Aktionen der Seite. */
  darfSchreiben: boolean;
  /** Nur die Einsatzleitung sieht das Zugriffsprotokoll (Server: sonst 403). */
  zeigeZugriffe: boolean;
}

/**
 * Reiter „Dateien“ der UHS-Detailseite (LFH-758, Spec `uhs-anhaenge`): Fotos, Unterlagen und der
 * Plan einer Unfallhilfsstelle. Die UHS-Hülle um `ErfassungsAnhaenge`; jeder Download steht
 * serverseitig im Zugriffsprotokoll, darauf weist der Ablegen-Dialog hin. Die Einsatzleitung
 * sieht darunter „Zugriffe“.
 */
export default function UhsAnhaenge({ einsatzId, uhs, darfSchreiben, zeigeZugriffe }: Props) {
  return (
    <ErfassungsAnhaenge
      einsatzId={einsatzId}
      bezug={`UHS ${uhs.bezeichnung}`}
      darfSchreiben={darfSchreiben}
      gesperrt={!!uhs.storniert_at}
      zeilenKennung="uhs-anhang-zeile"
      hinweis={UHS_ABLAGE_HINWEIS}
      vorschau={false}
      quelle={{
        queryKey: einsatzKeys.uhsAnhaenge(einsatzId, uhs.id),
        liste: () => listeUhsAnhaenge(einsatzId, uhs.id),
        ablegen: (datei, onFortschritt) => legeUhsAnhangAb(einsatzId, uhs.id, datei, onFortschritt),
        entfernen: (id) => entferneUhsAnhang(einsatzId, uhs.id, id),
        downloadPfad: (id) => uhsAnhangDownloadPfad(einsatzId, uhs.id, id),
      }}
    >
      {/* `key`: beim Wechsel der UHS (Switcher, gleiche Route) beginnt der Bereich zugeklappt —
          das Protokoll der nächsten UHS lädt erst auf ihren eigenen Klick. */}
      {zeigeZugriffe && <UhsAnhangZugriffe key={uhs.id} einsatzId={einsatzId} uhsId={uhs.id} />}
    </ErfassungsAnhaenge>
  );
}

/**
 * „Zugriffe“: das Protokoll der Datei-Abrufe dieser UHS, auch entfernter Dateien. Lädt erst beim
 * Aufklappen und ohne Wiederholung — wie das Personen-Audit; der Key ist bewusst nicht live
 * (`NICHT_LIVE_KEYS`). Die Einsicht selbst wird nicht protokolliert.
 */
function UhsAnhangZugriffe({ einsatzId, uhsId }: { einsatzId: number; uhsId: number }) {
  const [offen, setOffen] = useState(false);
  const query = useQuery({
    queryKey: einsatzKeys.uhsAnhangZugriffe(einsatzId, uhsId),
    queryFn: () => ladeUhsAnhangZugriffe(einsatzId, uhsId),
    enabled: offen,
    retry: false,
  });
  // Ohne Netz angehalten und ohne Stand: nicht geladen, nicht „Noch keine Zugriffe“ (LLH-2376).
  const nichtGeladen = query.isError || angehaltenOhneStand(query);
  const spalten: KatalogSpalte<AnhangZugriff>[] = [
    {
      title: 'Wann',
      dataIndex: 'zugriff_at',
      key: 'zugriff_at',
      render: (v: string) => <ZeitAnzeige wert={v} rolle="zeitpunkt" />,
    },
    { title: 'Wer', dataIndex: 'benutzer_name', key: 'benutzer_name' },
    { title: 'Datei', dataIndex: 'dateiname', key: 'dateiname' },
    {
      title: 'Fassung',
      dataIndex: 'fassung',
      key: 'fassung',
      render: (f: AnhangZugriff['fassung']) => FASSUNG[f],
    },
  ];
  return (
    <Collapse
      ghost
      activeKey={offen ? ['zugriffe'] : []}
      onChange={(k: string | string[]) =>
        setOffen((Array.isArray(k) ? k : [k]).includes('zugriffe'))
      }
      items={[
        {
          key: 'zugriffe',
          label: 'Zugriffe',
          children: nichtGeladen ? (
            <Alert type="error" showIcon title="Zugriffe konnten nicht geladen werden" />
          ) : (
            <KatalogTabelle<AnhangZugriff>
              rowKey="id"
              pagination={false}
              loading={query.isLoading}
              dataSource={query.data ?? []}
              columns={spalten}
              locale={{ emptyText: 'Noch keine Zugriffe' }}
            />
          ),
        },
      ]}
    />
  );
}
