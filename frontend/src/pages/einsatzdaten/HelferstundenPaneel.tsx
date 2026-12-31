import { useQuery } from '@tanstack/react-query';
import { Button, Space } from 'antd';
import { useMemo } from 'react';
import { ohneStand } from '../../api/abrufZustand';
import { ladeHelferstunden, ladeHelferstundenExport } from '../../api/helferstunden';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinsatzAnzeige, HelferstundenPerson } from '../../api/types';
import { dauer } from '../../anzeige/dauer';
import ZeitAnzeige from '../../anzeige/ZeitAnzeige';
import KatalogTabelle, { type KatalogSpalte } from '../../components/KatalogTabelle';
import { MenueAusloeser } from '../../components/MenueAusloeser';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { schreibweiseVarianten } from '../../components/schreibweiseVarianten';
import { useCsvExport } from '../../components/useCsvExport';
import {
  Marke,
  Paneel,
  PaneelZustand,
  Stapel,
  Textstufe,
  useRollen,
} from '../../components/instrument';
import { freigabeDesModuls } from '../../druck/einsatzbericht/quellen';
import { useModulFreigaben } from '../../einsatz/useSprungSperre';

/** Eine Zeile der Tabelle: eine Periode einer Person. */
interface Zeile {
  schluessel: string;
  name: string;
  beginn: string;
  ende: string;
  minuten: number;
  bisAbschluss: boolean;
  ohneKennung: boolean;
}

function zeilen(personen: readonly HelferstundenPerson[]): Zeile[] {
  return personen.flatMap((p) =>
    p.periods.map((periode, i) => ({
      schluessel: `${p.personnel_id}-${i}`,
      name: p.name,
      beginn: periode.start_at,
      ende: periode.end_at,
      minuten: periode.minutes,
      bisAbschluss: periode.until_closure,
      ohneKennung: !p.has_source_id,
    })),
  );
}

const SPALTEN: KatalogSpalte<Zeile>[] = [
  { key: 'name', title: 'Name', dataIndex: 'name', mindestBreite: 160 },
  {
    key: 'beginn',
    title: 'Beginn',
    width: 150,
    zahl: true,
    render: (_: unknown, z: Zeile) => <ZeitAnzeige wert={z.beginn} />,
  },
  {
    key: 'ende',
    title: 'Ende',
    width: 150,
    zahl: true,
    render: (_: unknown, z: Zeile) => <ZeitAnzeige wert={z.ende} />,
  },
  {
    key: 'dauer',
    title: 'Dauer',
    width: 120,
    align: 'right',
    zahl: true,
    render: (_: unknown, z: Zeile) => dauer(z.minuten),
  },
  {
    key: 'vermerk',
    title: 'Vermerk',
    width: 220,
    render: (_: unknown, z: Zeile) => (
      <Space size="small" wrap>
        {z.bisAbschluss && <Marke>bis Abschluss</Marke>}
        {z.ohneKennung && <Marke>ohne Kennung</Marke>}
      </Space>
    ),
  },
];

/**
 * Paneel „Helferstunden“ der Einsatzdaten (LLH-2115, Teil 1): nach dem Abschluss je Person ihre
 * Perioden ab der Alarmierung bis zur Entlassung, offene bis zum Abschluss („bis Abschluss“).
 * Pausen zählen mit. Gerechnet wird am Server (`crates/lifeline-einsatz/src/helferstunden`), die
 * Summe stimmt mit den Helferstunden des Einsatzberichts überein. „CSV exportieren“ gibt dieselben
 * Zeilen als Datei aus, zum Nachtragen im Personalsystem.
 *
 * Nur am abgeschlossenen Einsatz und nur, wer das Modul Personal lesen darf: der Server antwortet
 * sonst mit 422 bzw. 403. Eine Person ohne Kennung aus den Stammdaten (Spontankraft) trägt die
 * Marke „ohne Kennung“; sie lässt sich später nicht zurückbuchen.
 */
export default function HelferstundenPaneel({ einsatz }: { einsatz: EinsatzAnzeige }) {
  const freigaben = useModulFreigaben(einsatz.id);
  const abgeschlossenAt = einsatz.status === 'abgeschlossen' ? einsatz.abgeschlossen_at : null;
  const lesbar = freigaben != null && freigabeDesModuls('personal', freigaben) === 'abrufen';
  if (abgeschlossenAt == null || !lesbar) return null;
  return <HelferstundenInhalt einsatzId={einsatz.id} abgeschlossenAt={abgeschlossenAt} />;
}

function HelferstundenInhalt({
  einsatzId,
  abgeschlossenAt,
}: {
  einsatzId: number;
  abgeschlossenAt: string;
}) {
  const { token } = useRollen();
  const query = useQuery({
    queryKey: einsatzKeys.helferstunden(einsatzId, abgeschlossenAt),
    queryFn: () => ladeHelferstunden(einsatzId),
  });
  const csvExport = useCsvExport(einsatzId, 'helferstunden', ladeHelferstundenExport);
  const daten = query.data;
  const liste = useMemo(() => zeilen(daten?.persons ?? []), [daten]);

  const zustand = ohneStand(query)
    ? 'fehler'
    : daten == null
      ? 'laden'
      : liste.length === 0
        ? 'leer'
        : 'daten';
  const varianten = schreibweiseVarianten('der CSV-Datei', csvExport.exportieren);

  return (
    <Paneel
      titel="Helferstunden"
      style={{ marginTop: token.marginLG }}
      meta={
        daten && liste.length > 0 ? (
          <span data-lfh="helferstunden-summe">
            {daten.persons.length} {daten.persons.length === 1 ? 'Person' : 'Personen'} ·{' '}
            {dauer(daten.minutes)}
          </span>
        ) : undefined
      }
      aktion={
        liste.length > 0 ? (
          <Space.Compact>
            <Button loading={csvExport.laeuft} onClick={() => csvExport.exportieren()}>
              CSV exportieren
            </Button>
            <MenueAusloeser
              winkel
              eintraege={varianten.eintraege.map((v) => ({ key: v.key, label: v.label }))}
              zugaenglicherName={varianten.name}
              gesperrt={csvExport.laeuft}
              onWahl={(key) => varianten.eintraege.find((v) => v.key === key)?.onWahl()}
            />
          </Space.Compact>
        ) : undefined
      }
      fuss={
        daten && daten.without_timeline > 0 ? (
          <Textstufe stufe="meta" ton="gedaempft">
            {daten.without_timeline} ohne Zeitachse
          </Textstufe>
        ) : undefined
      }
    >
      <PaneelZustand
        zustand={zustand}
        titel="Helferstunden"
        leerText="Keine Person mit Zeitachse"
        onNeuladen={() => void query.refetch()}
      >
        <Stapel abstand="sm">
          {csvExport.fehler != null && (
            <SpeicherFehler
              fehler={csvExport.fehler}
              titel="Export fehlgeschlagen"
              fallback="Keine Verbindung zum Server — Export nicht möglich"
            />
          )}
          <KatalogTabelle<Zeile>
            rowKey="schluessel"
            pagination={false}
            dataSource={liste}
            columns={SPALTEN}
          />
        </Stapel>
      </PaneelZustand>
    </Paneel>
  );
}
