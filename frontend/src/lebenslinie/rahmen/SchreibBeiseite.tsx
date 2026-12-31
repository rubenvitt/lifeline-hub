import { useEffect, useRef } from 'react';
import { Aufklapper, Rueckfrage, Taste } from '../bausteine';
import type { useSchreibzeile } from './useSchreibzeile';

type Beiseite = ReturnType<typeof useSchreibzeile>['beiseite'];

interface BeiseiteProps {
  beiseite: Beiseite;
  /** `id` der Liste, für `aria-controls`. */
  liste: string;
  isOffen: boolean;
  onOffen: (isOffen: boolean) => void;
}

/** „1 beiseite“ holt den einen gleich zurück, „3 beiseite“ zeigt sie zur Wahl. */
export function BeiseiteTaste({ beiseite, liste, isOffen, onOffen }: BeiseiteProps) {
  const zahl = beiseite.liste.length;
  if (zahl === 0) return null;
  if (zahl === 1)
    return <Taste onClick={() => beiseite.show(beiseite.liste[0].id)}>1 beiseite</Taste>;
  return (
    <Aufklapper offen={isOffen} flaeche={liste} onUmschalten={() => onOffen(!isOffen)}>
      {zahl} beiseite
    </Aufklapper>
  );
}

/** Was beiseiteliegt, der zuletzt weggelegte zuerst: Uhrzeit und Anfang des Textes. */
export function BeiseiteListe({ beiseite, liste, isOffen, onOffen }: BeiseiteProps) {
  const flaeche = useRef<HTMLUListElement>(null);
  const isDa = isOffen && beiseite.liste.length > 1;
  // Mit Handschuh ginge sie unter dem Rand des Blatts auf.
  useEffect(() => {
    if (isDa) flaeche.current?.scrollIntoView?.({ block: 'nearest' });
  }, [isDa]);
  if (!isDa) return null;
  return (
    <ul ref={flaeche} id={liste} aria-label="Beiseite" className="ll-schreibbeiseite-liste">
      {beiseite.liste.map((e) => (
        <li key={e.id}>
          <Taste
            onClick={() => {
              onOffen(false);
              beiseite.show(e.id);
            }}
          >
            <span className="ll-schreibbeiseite-eintrag">
              <span className="ll-schreibdazu-satz">{e.zeit}</span> {e.text}
              {e.isAbgelehnt && <span className="ll-schreibdazu-satz"> nicht eingetragen</span>}
            </span>{' '}
            <span>Zurückholen</span>
          </Taste>
          <Rueckfrage
            taste="Verwerfen"
            frage={`„${e.text}“ verwerfen?`}
            folge="Text, Angaben und Dateien sind dann weg."
            onJa={() => beiseite.discard(e.id)}
          />
        </li>
      ))}
    </ul>
  );
}
