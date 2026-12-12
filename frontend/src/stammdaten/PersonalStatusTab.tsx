import { Collapse, Input, Switch, type TableColumnsType } from 'antd';
import { Feld, monoStil } from '../components/instrument';
import { nachZahl } from '../components/katalogVergleich';
import { Select } from '../components/Select';
import {
  aktualisiereStatus,
  deaktiviereStatus,
  legeStatusAn,
  listePersonalStatus,
} from '../api/personalStatus';
import type { PersonalStatus, StatusKategorie, ZeitachseMarke } from '../api/types';
import { globalKeys } from '../api/queryKeys';
import { leerZuNull } from '../api/patchTriState';
import { statusKategorie } from '../theme/statusFarben';
import KatalogVerwaltung from './KatalogVerwaltung';
import { markeFeld, markeHinweis, markeSpalte } from './zeitachseMarke';
import { Status } from '../components/instrument/Status';
import { ZahlFeld } from '../components/ZahlFeld';
import { pflicht } from '../components/pflichtRegel';

interface FormWerte {
  label: string;
  kategorie: StatusKategorie;
  farbe?: string;
  sortier: number;
  zeitachse_marke?: ZeitachseMarke;
  pause?: boolean;
}

const kategorien = Object.keys(statusKategorie) as StatusKategorie[];

const spalten: TableColumnsType<PersonalStatus> = [
  {
    title: 'Label',
    dataIndex: 'label',
    key: 'label',
    /**
     * Leitspalte: an ihr sucht ein Mensch den Status. Kein `defaultSortOrder` — die fachliche
     * Reihenfolge ist `sortier` und kommt vom Server (`ORDER BY sortier, id`); sie bleibt der
     * Einstieg, das Alphabet ist ein Angebot.
     */
    sorter: (a, b) => a.label.localeCompare(b.label, 'de'),
  },
  {
    title: 'Kategorie',
    dataIndex: 'kategorie',
    key: 'kategorie',
    /**
     * Die Filterwerte kommen aus derselben Quelle wie die Anzeige (`theme/statusFarben`). Der
     * gefilterte Wert ist der DRAHTWERT (`nicht_verfuegbar`), der angezeigte sein Label — deshalb
     * ist die Kategorie ein Filter und steht nicht im Suchplatzhalter: die Freitextsuche liest
     * Rohwerte, „nicht verfügbar" fände dort nichts.
     */
    filters: kategorien.map((k) => ({ text: statusKategorie[k].label, value: k })),
    onFilter: (wert, s) => s.kategorie === wert,
    // In der Folge der Kategorien, nicht nach dem Wort (LLH-1096).
    sorter: nachZahl((s: PersonalStatus) => kategorien.indexOf(s.kategorie)),
    render: (k: StatusKategorie) => <Status darstellung={statusKategorie[k]} />,
  },
  {
    title: 'Farbe',
    dataIndex: 'farbe',
    key: 'farbe',
    // Der gepflegte Code als Wert (Mono), keine Farbfläche: `status_farbe` ist ungeprüfter
    // Freitext, sein Kontrast ist nicht zugesichert (siehe `Status`, Mandantenfarbe).
    render: (f: string | null) => (f ? <span style={monoStil('monoKlein')}>{f}</span> : '—'),
  },
  markeSpalte,
  {
    // LLH-1555: welcher Status im Schichtplan „Pause“ ist (höchstens einer).
    title: 'Schichtplan',
    dataIndex: 'pause',
    key: 'pause',
    render: (p: boolean) => (p ? 'Pause' : '—'),
  },
  {
    title: 'Sortierung',
    dataIndex: 'sortier',
    key: 'sortier',
    sorter: nachZahl((s: PersonalStatus) => s.sortier),
    render: (n: number) => <span style={monoStil('monoKlein')}>{n}</span>,
  },
];

const vorbelegung = (s: PersonalStatus): FormWerte => ({
  label: s.label,
  kategorie: s.kategorie,
  farbe: s.farbe ?? undefined,
  sortier: s.sortier,
  zeitachse_marke: s.zeitachse_marke ?? undefined,
  pause: s.pause,
});

/**
 * Schnellerfassung: Pflicht ist allein das Label, Kategorie „gebunden“, Farbe leer. Die
 * Sortierung liegt 10 hinter dem Bestand: der erste „gebunden“ nach Sortierung ist der
 * Anfangsstatus neuer Dispositionen, ein neuer Status darf ihn nicht unbemerkt ablösen
 * (LLH-2370). Der Bestand kommt frisch vom Server, nicht aus dem Zwischenspeicher.
 */
const legeAn = async (label: string) => {
  const bestand = await listePersonalStatus();
  const sortier = Math.max(0, ...bestand.map((s) => s.sortier)) + 10;
  return legeStatusAn({ label, kategorie: 'gebunden', farbe: null, sortier });
};

const aktualisiere = (id: number, werte: FormWerte) =>
  aktualisiereStatus(id, {
    label: werte.label.trim(),
    kategorie: werte.kategorie,
    farbe: leerZuNull(werte.farbe),
    sortier: werte.sortier ?? 0,
    // Vollersatz: leer entfernt die Marke (LFH-552).
    zeitachse_marke: werte.zeitachse_marke ?? null,
    pause: werte.pause ?? false,
  });

const felder = (
  <>
    <Feld label="Label" name="label" rules={[pflicht('Label', { whitespace: true })]}>
      <Input />
    </Feld>
    <Feld label="Kategorie" name="kategorie" rules={[pflicht('Kategorie')]}>
      <Select options={kategorien.map((k) => ({ value: k, label: statusKategorie[k].label }))} />
    </Feld>
    <Feld label="Farbe (Hex, optional)" name="farbe">
      <Input placeholder="#22aa55" />
    </Feld>
    <Feld label="Sortierung" name="sortier" breite="kurz">
      <ZahlFeld min={0} />
    </Feld>
    {/* Die Marke (LFH-552) und der Schalter „Pause“ (LLH-1555) liegen eingeklappt: vier Felder
        stehen schon offen, ein fünftes sprengte das Feldbudget. Ohne `forceRender` — die
        Vorbelegung erreicht sie trotzdem. */}
    <Collapse
      ghost
      style={{ marginInline: 'calc(-1 * var(--lfh-luft-2))' }}
      items={[
        {
          key: 'weitere',
          label: 'Weitere Angaben',
          children: (
            <>
              {markeFeld}
              <Feld label="Pause im Schichtplan" name="pause" valuePropName="checked">
                <Switch />
              </Feld>
            </>
          ),
        },
      ]}
    />
  </>
);

export default function PersonalStatusTab() {
  return (
    <KatalogVerwaltung<PersonalStatus, FormWerte>
      herkunftArt="personal_status"
      listenSeite="stammdaten-personal-status"
      mehrzahl="Status"
      titel="Personal-Status"
      queryKey={globalKeys.personalStatus()}
      liste={listePersonalStatus}
      legeAn={legeAn}
      aktualisiere={aktualisiere}
      deaktiviere={deaktiviereStatus}
      vorbelegung={vorbelegung}
      spalten={spalten}
      schnell={{
        beschriftung: 'Neuer Personal-Status',
        platzhalter: 'z. B. dienstbereit',
        knopfText: 'Anlegen',
      }}
      ladefehlerText="Personal-Status konnte nicht geladen werden"
      leerText="Kein Status"
      bearbeitenTitel="Status bearbeiten"
      deaktivierenFrage="Status deaktivieren?"
      deaktivierenKnopf="Status deaktivieren"
      felder={felder}
      vorTabelle={markeHinweis}
    />
  );
}
