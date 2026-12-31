import { useId, useLayoutEffect, useRef } from 'react';
import { Feld, Wahl } from '../bausteine';
import type { buildErledigenOptionen, FristEingabe } from './neuerAuftragKern';

interface FristWahlProps {
  name: string;
  wert: FristEingabe;
  onWert: (wert: FristEingabe) => void;
  optionen: ReturnType<typeof buildErledigenOptionen>;
  /** Was die Wahl jetzt bedeutet: „Also bis 1430“. */
  deutung?: string;
  laeuft?: boolean;
  fehler?: string;
}

/** Bis wann: ein Druck für das Übliche, sonst eine Uhrzeit. */
export function FristWahl({
  name,
  wert,
  onWert,
  optionen,
  deutung,
  laeuft,
  fehler,
}: FristWahlProps) {
  const id = useId();
  const flaeche = useRef<HTMLDivElement>(null);
  const isUhr = wert.wahl === 'uhr';
  /** Nur nach dem Druck auf „Uhrzeit“: Ein wieder geöffnetes Formular lässt den Fokus, wo er ist. */
  const isGedrueckt = useRef(false);
  useLayoutEffect(() => {
    if (isUhr && isGedrueckt.current) flaeche.current?.querySelector('input')?.focus();
    isGedrueckt.current = false;
  });
  const isAnUhr = isUhr && !!fehler;
  const satz = fehler && !isAnUhr ? fehler : undefined;
  return (
    <div
      ref={flaeche}
      className="ll-frist"
      tabIndex={-1}
      data-fehler={satz ? '' : undefined}
      aria-label={satz ? name : undefined}
      role={satz ? 'group' : undefined}
      aria-describedby={satz ? `${id}-fehler` : undefined}
    >
      <Wahl
        name={name}
        wert={wert.wahl}
        optionen={optionen}
        hinweis={deutung && !isUhr ? `${id}-deutung` : undefined}
        laeuft={laeuft}
        onWahl={(wahl) => {
          isGedrueckt.current = true;
          onWert({ ...wert, wahl });
        }}
      />
      {isUhr && (
        <Feld
          name={`${name}, Uhrzeit`}
          art="zeit"
          beispiel="1405"
          wert={wert.uhr}
          onWert={(uhr) => onWert({ ...wert, uhr })}
          hinweis={deutung ? `${id}-deutung` : undefined}
          laeuft={laeuft}
          fehler={fehler}
        />
      )}
      {deutung && (
        <p id={`${id}-deutung`} className="ll-akte-neben">
          {deutung}
        </p>
      )}
      {satz && (
        <span id={`${id}-fehler`} role="alert" className="ll-feld-fehler">
          {satz}
        </span>
      )}
    </div>
  );
}
