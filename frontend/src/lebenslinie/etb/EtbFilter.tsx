import type { Dayjs } from 'dayjs';
import { useState } from 'react';
import { zahlText } from '../../anzeige/zahl';
import {
  ZEITFENSTER_LABEL,
  zeitfensterArten,
  zeitfensterWahl,
  zeitraumZeit,
  type Zeitbezug,
  type ZeitfensterArt,
} from '../../anzeige/zeitfenster';
import { alsBackendZeit, alsZeitpunkt } from '../../anzeige/zeitEingabe';
import { deuteZeit } from '../../anzeige/zeitParser';
import type { EtbFilterWerte, EtbOrdnung } from '../../api/etb';
import type { EtbZaehler } from '../../api/types';
import { segmentZahl, typSegmente, type TypSegment } from '../../etb/zeitachseModell';
import { LEERER_FILTER } from '../../lagemeldungen/zeitachse';
import { etbTyp } from '../../theme/statusFarben';
import { Feld, Haekchen, Taste, Wahl } from '../bausteine';
import { getZeitraumArt } from '../meldungen/lageSicht';

interface FilterProps {
  filter: EtbFilterWerte;
  onFilter: (teil: Partial<EtbFilterWerte>) => void;
}

interface AnsichtProps extends FilterProps {
  /** Wie viele Einträge jede Art zeigte; fehlt sie, steht keine Zahl da. */
  jeTyp: EtbZaehler['je_typ'] | undefined;
  /** Wie viele Systemeinträge es dazu gibt. */
  systemZahl: number | undefined;
  ordnung: EtbOrdnung;
  onOrdnung: (neu: EtbOrdnung) => void;
  /** Warum die andere Reihenfolge gerade nicht geht. */
  ordnungGesperrt: string | undefined;
}

/** Art, Systemeinträge und Reihenfolge. Jede Wahl gilt mit dem Antippen. */
export function AnsichtWahl({
  filter,
  onFilter,
  jeTyp,
  systemZahl,
  ordnung,
  onOrdnung,
  ordnungGesperrt,
}: AnsichtProps) {
  const gesperrt = (o: EtbOrdnung) => (o === ordnung ? undefined : ordnungGesperrt);
  return (
    <>
      <Wahl<TypSegment>
        name="Art"
        wert={filter.typ ?? 'alle'}
        ohneEntwurf
        optionen={typSegmente(filter.typ).map((wert) => {
          const zahl = segmentZahl(jeTyp, wert);
          return {
            wert,
            text: wert === 'alle' ? 'Alle' : etbTyp[wert].label,
            zusatz: zahl === undefined ? undefined : zahlText(zahl),
          };
        })}
        onWahl={(typ) => onFilter({ typ: typ === 'alle' ? undefined : typ })}
      />
      <Haekchen
        name="Systemeinträge zeigen"
        neben={systemZahl === undefined ? undefined : zahlText(systemZahl)}
        an={!filter.ohne_system}
        onWert={(an) =>
          onFilter({
            ohne_system: an ? undefined : true,
            ...(filter.typ === 'system' ? { typ: undefined } : {}),
          })
        }
      />
      <Wahl<EtbOrdnung>
        name="Reihenfolge"
        wert={ordnung}
        ohneEntwurf
        optionen={[
          { wert: 'nr', text: 'nach Nummer', gesperrt: gesperrt('nr') },
          { wert: 'zeit', text: 'nach Zeit', gesperrt: gesperrt('zeit') },
        ]}
        onWahl={onOrdnung}
      />
    </>
  );
}

type Art = ZeitfensterArt | 'alle' | 'eigen';

interface EingrenzenProps extends FilterProps {
  bezug: Zeitbezug;
  /** `undefined`: nicht freigegeben oder nicht geladen. */
  einheiten: readonly { id: number; name: string }[] | undefined;
}

/** Zeitraum und Einheit. Nur „Von, bis“ gilt erst mit „Übernehmen“. */
export function Eingrenzen({ filter, onFilter, bezug, einheiten }: EingrenzenProps) {
  const [isEigen, setIsEigen] = useState(false);
  const art: Art = isEigen
    ? 'eigen'
    : (getZeitraumArt({ ...LEERER_FILTER, von: filter.von, bis: filter.bis }, bezug) ?? 'alle');
  const optionen = buildEinheiten(einheiten, filter.einheit_id);

  return (
    <>
      <Wahl<Art>
        name="Zeitraum"
        wert={art}
        ohneEntwurf
        optionen={[
          { wert: 'alle', text: 'Ganzer Einsatz' },
          ...zeitfensterArten({ mitLb: !!bezug.letzteLb }).map((wert) => ({
            wert,
            text: ZEITFENSTER_LABEL[wert],
            zusatz:
              wert === 'seitLb' && bezug.letzteLb ? zeitraumZeit(bezug.letzteLb, bezug) : undefined,
          })),
          { wert: 'eigen', text: 'Von, bis' },
        ]}
        onWahl={(neu) => {
          setIsEigen(neu === 'eigen');
          if (neu === 'eigen') return;
          onFilter({
            von: neu === 'alle' ? undefined : zeitfensterWahl(neu, bezug)?.von,
            bis: undefined,
          });
        }}
      />
      {art === 'eigen' && <VonBis filter={filter} bezug={bezug} onFilter={onFilter} />}
      {optionen.length > 1 && (
        <Wahl<number | null>
          name="Einheit"
          wert={filter.einheit_id ?? null}
          ohneEntwurf
          optionen={optionen}
          onWahl={(id) => onFilter({ einheit_id: id ?? undefined })}
        />
      )}
    </>
  );
}

function buildEinheiten(
  einheiten: EingrenzenProps['einheiten'],
  gewaehlt: number | undefined,
): { wert: number | null; text: string }[] {
  const liste = [...(einheiten ?? [])];
  // Der Filter gilt auch ohne ihren Namen: Sie bleibt als gewählt zu sehen und abwählbar.
  if (gewaehlt != null && !liste.some((e) => e.id === gewaehlt))
    liste.push({ id: gewaehlt, name: 'Eine Einheit ohne lesbaren Namen' });
  const oft = (name: string) => liste.filter((e) => e.name === name).length > 1;
  return [
    { wert: null, text: 'Alle Einheiten' },
    ...liste.map((e, i) => ({ wert: e.id, text: oft(e.name) ? `${e.name} (${i + 1})` : e.name })),
  ];
}

const read = (text: string, bezug: Zeitbezug, nach?: Dayjs | null) =>
  deuteZeit(text, { zone: bezug.zone, jetzt: bezug.jetzt, art: 'ereignis', bezug: nach });

/** Zwei Zeiten, wie überall getippt: „1330“, mit Tag „141330“. Eine leere Grenze ist offen. */
function VonBis({
  filter: { von, bis },
  bezug,
  onFilter,
}: Pick<EingrenzenProps, 'filter' | 'bezug' | 'onFilter'>) {
  const zeit = (wire: string | undefined) => (wire ? zeitraumZeit(wire, bezug) : '');
  const [text, setText] = useState({ von: zeit(von), bis: zeit(bis) });
  const [fehler, setFehler] = useState<{ von?: string; bis?: string }>({});

  const submit = () => {
    const ab = read(text.von, bezug);
    const ende = read(text.bis, bezug, ab.ok ? ab.zeitpunkt : undefined);
    const isVerkehrt =
      ab.ok && ende.ok && !!ab.zeitpunkt && !!ende.zeitpunkt?.isBefore(ab.zeitpunkt);
    setFehler({
      von: ab.ok ? undefined : ab.grund,
      bis: !ende.ok ? ende.grund : isVerkehrt ? 'liegt vor dem Beginn' : undefined,
    });
    if (!ab.ok || !ende.ok || isVerkehrt) return;
    /** Was unverändert dasteht, behält seine Sekunden. */
    const wire = (alt: string | undefined, getippt: string, zeitpunkt: Dayjs | null) => {
      if (alt && getippt === zeit(alt) && alsZeitpunkt(alt)) return alt;
      return zeitpunkt ? alsBackendZeit(zeitpunkt) : undefined;
    };
    onFilter({ von: wire(von, text.von, ab.zeitpunkt), bis: wire(bis, text.bis, ende.zeitpunkt) });
  };

  return (
    <div className="ll-etb-vonbis">
      {(['von', 'bis'] as const).map((grenze) => (
        <Feld
          key={grenze}
          name={grenze === 'von' ? 'Von' : 'Bis'}
          art="zeit"
          beispiel="1330"
          ohneEntwurf
          wert={text[grenze]}
          onWert={(neu) => {
            setText((alt) => ({ ...alt, [grenze]: neu }));
            setFehler({});
          }}
          onUebernehmen={submit}
          fehler={fehler[grenze]}
        />
      ))}
      <Taste onClick={submit}>Übernehmen</Taste>
    </div>
  );
}
