import type { Dayjs } from 'dayjs';
import { useState } from 'react';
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
import type { LageFilter } from '../../lagemeldungen/zeitachse';
import { Feld, Taste, Wahl } from '../bausteine';
import { getZeitraumArt } from './lageSicht';

type Art = ZeitfensterArt | 'alle' | 'eigen';

interface LageEingrenzenProps {
  id: string;
  filter: LageFilter;
  bezug: Zeitbezug;
  onFilter: (neu: { von?: string; bis?: string; ort?: string; herkunft?: string }) => void;
}

/**
 * Zeitraum, Ort und Quelle der Lagemeldungen. Jede Wahl gilt mit dem Antippen und steht in der Adresse;
 * „Letzte Stunde“ mit festen Grenzen, beim nächsten Aufklappen steht sie darum unter „Von, bis“.
 */
export function LageEingrenzen({ id, filter, bezug, onFilter }: LageEingrenzenProps) {
  const [isEigen, setIsEigen] = useState(false);
  const art: Art = isEigen ? 'eigen' : (getZeitraumArt(filter, bezug) ?? 'alle');

  const chooseZeitraum = (neu: Art) => {
    setIsEigen(neu === 'eigen');
    if (neu === 'eigen') return;
    onFilter({
      von: neu === 'alle' ? undefined : zeitfensterWahl(neu, bezug)?.von,
      bis: undefined,
    });
  };

  return (
    <div id={id} className="ll-meldungen-eingrenzen">
      <Wahl<Art>
        name="Zeitraum"
        wert={art}
        ohneEntwurf
        optionen={[
          { wert: 'alle', text: 'Alle' },
          ...zeitfensterArten({ mitLb: !!bezug.letzteLb }).map((wert) => ({
            wert,
            text: ZEITFENSTER_LABEL[wert],
            zusatz:
              wert === 'seitLb' && bezug.letzteLb ? zeitraumZeit(bezug.letzteLb, bezug) : undefined,
          })),
          { wert: 'eigen', text: 'Von, bis' },
        ]}
        onWahl={chooseZeitraum}
      />
      {art === 'eigen' && <EigenerZeitraum filter={filter} bezug={bezug} onFilter={onFilter} />}
      <Wahl
        name="Ort"
        wert={filter.ort}
        ohneEntwurf
        optionen={[
          { wert: 'alle', text: 'Alle' },
          { wert: 'mit', text: 'Mit Punkt auf der Karte' },
          { wert: 'ohne', text: 'Ohne Punkt auf der Karte' },
        ]}
        onWahl={(ort) => onFilter({ ort })}
      />
      <Wahl
        name="Quelle"
        wert={filter.herkunft}
        ohneEntwurf
        optionen={[
          { wert: 'alle', text: 'Alle' },
          { wert: 'geraet', text: 'Von einem Gerät' },
          { wert: 'uebernommen', text: 'Aus anderen Meldungen' },
        ]}
        onWahl={(herkunft) => onFilter({ herkunft })}
      />
    </div>
  );
}

const read = (text: string, bezug: Zeitbezug, nach?: Dayjs | null) =>
  deuteZeit(text, { zone: bezug.zone, jetzt: bezug.jetzt, art: 'ereignis', bezug: nach });

/** Zwei Zeiten, wie überall getippt: „1330“, mit Tag „141330“. Eine leere Grenze ist offen. */
function EigenerZeitraum({
  filter: { von, bis },
  bezug,
  onFilter,
}: Pick<LageEingrenzenProps, 'filter' | 'bezug' | 'onFilter'>) {
  const zeit = (wire: string | undefined) => (wire ? zeitraumZeit(wire, bezug) : '');
  const [text, setText] = useState({ von: zeit(von), bis: zeit(bis) });
  const [fehler, setFehler] = useState<{ von?: string; bis?: string }>({});

  const submit = () => {
    const ab = read(text.von, bezug);
    const ende = read(text.bis, bezug, ab.ok ? ab.zeitpunkt : undefined);
    const neu = {
      von: ab.ok ? undefined : ab.grund,
      bis: !ende.ok
        ? ende.grund
        : ab.ok && ab.zeitpunkt && ende.zeitpunkt?.isBefore(ab.zeitpunkt)
          ? 'liegt vor dem Beginn'
          : undefined,
    };
    setFehler(neu);
    if (!ab.ok || !ende.ok || neu.bis) return;
    /** Was unverändert dasteht, behält seine Sekunden. */
    const wire = (alt: string | undefined, getippt: string, zeitpunkt: Dayjs | null) =>
      alt && getippt === zeit(alt) && alsZeitpunkt(alt)
        ? alt
        : zeitpunkt
          ? alsBackendZeit(zeitpunkt)
          : undefined;
    onFilter({ von: wire(von, text.von, ab.zeitpunkt), bis: wire(bis, text.bis, ende.zeitpunkt) });
  };

  return (
    <div className="ll-meldungen-zeitraum">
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
