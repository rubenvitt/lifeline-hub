import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { IconPersonengruppe, IconSchloss, IconZahnrad } from '../../icons';
import { handleLinkKlick } from '../../routing/linkModifier';
import { Taste } from '../bausteine';
import { Blatt } from './Blatt';
import type { Bereich, BereichKey, ModulPunkt } from './navigation';
import type { Hand, Licht } from './useUmstaende';
import './Modulblatt.css';

interface ModulblattProps {
  knopf: RefObject<HTMLElement | null>;
  licht: Licht;
  hand: Hand;
  bereiche: readonly Bereich[];
  /** `alle` nebeneinander am Rechner, `einer` am Handy, `wahl` am Handy mit Handschuh. */
  form: 'alle' | 'einer' | 'wahl';
  /** Der Bereich, der zuerst dasteht. */
  start: BereichKey;
  /** Das Modul, auf dem man steht. */
  modul: string | null;
  /** „Zugang und Einrichtung“, unter Führung. */
  einrichtung: string;
  /** Fehlt ohne das Recht dazu. */
  onHelferAlarm?: () => void;
  onNavigate: (pfad: string, modul?: string) => void;
  onSchliessen: () => void;
  /** Was am Handy im Kopf keinen Platz hat. */
  children?: ReactNode;
}

/** Alle Module mit Zahl, Sperre und Grund. Ausgeblendete fehlen. */
export function Modulblatt({
  knopf,
  licht,
  hand,
  bereiche,
  form,
  start,
  modul,
  einrichtung,
  onHelferAlarm,
  onNavigate,
  onSchliessen,
  children,
}: ModulblattProps) {
  const [gewaehlt, setGewaehlt] = useState(start);
  const [hasAlle, setHasAlle] = useState(form === 'alle');
  const bereich = bereiche.find((b) => b.key === gewaehlt) ?? bereiche[0];
  const gezeigt = hasAlle ? bereiche : [bereich];
  // Mit Handschuh nimmt ihm die Haupttaste unten den Platz: Hier steht er vor der Wahl des Bereichs.
  const ueberblick =
    form === 'wahl'
      ? bereiche.flatMap((b) => b.punkte).find((p) => p.key === 'ueberblick')
      : undefined;

  // Am Tablet hochkant stehen die Bereiche in zwei Reihen, das Blatt rollt.
  const startRef = useRef<HTMLElement>(null);
  useEffect(() => {
    // Der Aufruf gibt in Chromium ein Promise zurück, kein Aufräumen.
    void startRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  const spalte = (b: Bereich) => (
    <section
      key={b.key}
      ref={form === 'alle' && b.key === start ? startRef : undefined}
      aria-label={b.text}
    >
      {hasAlle && <h4 className="ll-modulblatt-bereich">{b.text}</h4>}
      {b.punkte
        .filter((p) => p !== ueberblick)
        .map((p) => (
          <Punkt
            key={p.key}
            punkt={p}
            isAktuell={p.key === modul}
            hasBeschreibung={form === 'alle'}
            onNavigate={onNavigate}
          />
        ))}
      {b.punkte.length === 0 && <p className="ll-modulblatt-hinweis">Alle Module ausgeblendet</p>}
      {b.key === 'fuehrung' && (
        <a
          className="ll-punkt"
          href={einrichtung}
          aria-current={modul === 'einsatz-einstellungen' ? 'page' : undefined}
          onClick={(e) => handleLinkKlick(e, () => onNavigate(einrichtung))}
        >
          <IconZahnrad />
          <span className="ll-punkt-text">Zugang und Einrichtung</span>
        </a>
      )}
      {b.key === 'kraefte' && onHelferAlarm && (
        <button type="button" className="ll-punkt" onClick={onHelferAlarm}>
          <IconPersonengruppe />
          <span className="ll-punkt-text">Helfer alarmieren</span>
        </button>
      )}
    </section>
  );

  return (
    <Blatt
      art="module"
      knopf={knopf}
      lage={form === 'wahl' ? 'ganz' : 'breit'}
      titel={hasAlle || form === 'wahl' ? 'Bereiche' : bereich.text}
      licht={licht}
      hand={hand}
      onSchliessen={onSchliessen}
    >
      {ueberblick && (
        <Punkt
          punkt={ueberblick}
          isAktuell={ueberblick.key === modul}
          hasBeschreibung={false}
          onNavigate={onNavigate}
        />
      )}
      {form === 'wahl' && !hasAlle && (
        <div className="ll-modulblatt-wahl" role="group" aria-label="Bereich wählen">
          {bereiche.map((b) => {
            const Icon = b.key === gewaehlt ? b.icon.gefuellt : b.icon.umriss;
            return (
              <button
                key={b.key}
                type="button"
                className="ll-punkt"
                aria-current={b.key === gewaehlt ? 'true' : undefined}
                onClick={() => setGewaehlt(b.key)}
              >
                <Icon />
                <span className="ll-punkt-text">{b.text}</span>
              </button>
            );
          })}
        </div>
      )}
      {gezeigt.some((b) => b.punkte.some((p) => p.isNichtGeladen)) && (
        <p className="ll-modulblatt-hinweis">Ohne Netz: Gestrichelte Module sind nicht geladen.</p>
      )}
      <nav className="ll-modulblatt-spalten" aria-label="Alle Module">
        {gezeigt.map(spalte)}
      </nav>
      {children && (
        <div className="ll-modulblatt-mehr">
          {form === 'einer' && !hasAlle && (
            <Taste onClick={() => setHasAlle(true)}>Alle Bereiche</Taste>
          )}
          {children}
        </div>
      )}
    </Blatt>
  );
}

function Punkt({
  punkt,
  isAktuell,
  hasBeschreibung,
  onNavigate,
}: {
  punkt: ModulPunkt;
  isAktuell: boolean;
  hasBeschreibung: boolean;
  onNavigate: (pfad: string, modul?: string) => void;
}) {
  const neben =
    punkt.gesperrt ??
    (punkt.isNichtGeladen
      ? 'nicht geladen'
      : isAktuell && hasBeschreibung
        ? punkt.beschreibung
        : undefined);
  const inhalt = (
    <>
      {punkt.gesperrt && <IconSchloss />}
      <span className="ll-punkt-text">
        <span className="ll-punkt-name">{punkt.text}</span>
        {neben && <span className="ll-punkt-neben">{neben}</span>}
      </span>
      {punkt.zahl !== undefined && (
        <span className="ll-punkt-zahl" aria-hidden="true">
          {punkt.zahl?.wert ?? '—'}
        </span>
      )}
    </>
  );
  if (punkt.gesperrt)
    return (
      <a className="ll-punkt" role="link" aria-disabled="true" tabIndex={0}>
        {inhalt}
      </a>
    );
  return (
    <a
      className="ll-punkt"
      href={punkt.pfad}
      aria-current={isAktuell ? 'page' : undefined}
      aria-description={punkt.zahl?.beschreibung}
      data-nicht-geladen={punkt.isNichtGeladen ? '' : undefined}
      onClick={(e) => handleLinkKlick(e, () => onNavigate(punkt.pfad, punkt.key))}
    >
      {inhalt}
    </a>
  );
}
