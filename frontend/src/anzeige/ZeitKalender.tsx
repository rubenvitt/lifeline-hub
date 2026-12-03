/**
 * Kalender als Nebenweg der Zeiteingabe (Spec `zeiteingabe`, „Kalender als Nebenweg“;
 * `openspec/changes/archive/2026-10-17-ri685cfi-zeiteingabe-tippen-schnellwahl/design.md`, D5): ein Monatsblatt für
 * den Tag, darunter die Uhrzeit als Text und die Schnellwahl. Ein Tag-Klick wählt nur; übernommen
 * wird mit Enter im Uhrzeitfeld oder „Übernehmen“. Keine Scrollspalten, kein „OK“ je Feld.
 *
 * Gerechnet wird mit Kalendertagen `YYYY-MM-DD` der Anzeigezone; den Zeitpunkt bildet
 * `uhrzeitAmTag` (eine Sommerzeitregel für Feld und Kalender). antds `Calendar` sieht nur ein
 * browserlokales `Dayjs` dieses Tages, nie einen Zeitpunkt.
 */
import { Button, Calendar, Input, type InputRef } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import type { Zeitdarstellung } from '../api/types';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { monoStil, Stapel, useRollen } from '../components/instrument';
import { IconChevronRechts } from '../icons';
import './dayjsSprache';
import { ZeitSchnellwahlKnoepfe } from './ZeitSchnellwahlKnoepfe';
import { parseUhrzeit, uhrzeitAmTag } from './uhrzeit';
import type { ZeitArt } from './zeitParser';
import { GRUND } from './zeitParser';
import { heuteInZone, tagInZone } from './zeitEingabe';
import { uhrzeit as uhrzeitText, ZEITDARSTELLUNG_VORGABE } from './zeitDarstellung';

const TAG = 'YYYY-MM-DD';

/** Klasse der Fußzeile; die Regel steht in `ZeitpunktEingabe.css`. */
export const ZEIT_FUSS = 'lfh-zeit-fuss';

export interface ZeitKalenderProps {
  /** Geltender Wert des Felds; ohne Wert öffnet der Kalender auf heute und der aktuellen Minute. */
  wert: Dayjs | null | undefined;
  zone: string | null;
  zonenHinweis: string | null;
  /** Schreibweise der Uhrzeit im Feld, wie die übrigen Zeiten (`1430` bzw. `14:30`, LLH-2278). */
  darstellung?: Zeitdarstellung;
  jetzt: () => Dayjs;
  art?: ZeitArt;
  keineZukunftstage?: boolean;
  nurTag?: boolean;
  /**
   * Das Uhrzeitfeld nimmt beim Öffnen den Fokus (Tastatur und Maus). Auf einem Touchgerät nicht:
   * die Bildschirmtastatur ginge auf und deckte das Blatt.
   */
  fokusUhrzeit?: boolean;
  /**
   * Feste Breite am Feld; ohne Angabe füllt der Kalender seinen Behälter (Blatt). antds
   * Mini-Kalender nimmt 100 % und dehnte ein Popover mit `width: max-content` sonst bis zur
   * Schirmbreite.
   */
  breite?: number;
  onUebernehmen: (zeitpunkt: Dayjs) => void;
  onAbbrechen: () => void;
}

export function ZeitKalender({
  wert,
  zone,
  zonenHinweis,
  darstellung = ZEITDARSTELLUNG_VORGABE,
  jetzt,
  art,
  keineZukunftstage,
  nurTag,
  fokusUhrzeit = true,
  breite,
  onUebernehmen,
  onAbbrechen,
}: ZeitKalenderProps) {
  const { token, rollen } = useRollen();
  const start = wert ?? jetzt();
  const heute = heuteInZone(zone, jetzt());
  const [tag, setTag] = useState(() => tagInZone(start, zone));
  /** Gewählter Tag im Monat; beim Blättern bleibt er, auch über einen kürzeren Monat hinweg. */
  const [tagImMonat, setTagImMonat] = useState(() => dayjs(tagInZone(start, zone)).date());
  const startUhrzeit = uhrzeitText(start, { zeitzone: zone, zeitdarstellung: darstellung });
  const [uhrzeit, setUhrzeit] = useState(startUhrzeit);
  const [grund, setGrund] = useState<string | null>(null);
  const uhrRef = useRef<InputRef>(null);
  const grundId = useId();

  useEffect(() => {
    if (fokusUhrzeit) uhrRef.current?.focus({ preventScroll: true, cursor: 'all' });
  }, [fokusUhrzeit]);

  function uebernehmen(amTag = tag) {
    // Unverändert übernommen bleibt der Wert, wie er ist (mit seinen Sekunden): sonst zählte ein
    // „Übernehmen“ ohne Änderung als neuer Zeitpunkt (Spec: „Unverändertes Speichern …“).
    if (wert && amTag === tagInZone(wert, zone) && (nurTag || uhrzeit === startUhrzeit)) {
      onUebernehmen(wert);
      return;
    }
    // Der Kalender sperrt Zukunftstage nur beim Klick; geblättert oder vorbelegt prüft es hier.
    if (keineZukunftstage && amTag > heute) {
      setGrund(GRUND.zukunft);
      return;
    }
    if (nurTag) {
      onUebernehmen(uhrzeitAmTag(amTag, '00:00', zone));
      return;
    }
    const hhmm = parseUhrzeit(uhrzeit);
    if (!hhmm) {
      setGrund(GRUND.uhrzeit);
      uhrRef.current?.focus();
      return;
    }
    onUebernehmen(uhrzeitAmTag(amTag, hhmm, zone));
  }

  function tasten(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onAbbrechen();
    }
  }

  const monat = dayjs(tag);
  const blaettern = (n: number) => {
    const ziel = monat.add(n, 'month');
    let neu = ziel.date(Math.min(tagImMonat, ziel.daysInMonth())).format(TAG);
    // Ohne Zukunftstage nie über heute hinaus; der Folgemonat ist dann gesperrt.
    if (keineZukunftstage && neu > heute) neu = heute;
    setTag(neu);
    setGrund(null);
  };
  const folgemonatGesperrt =
    !!keineZukunftstage && monat.add(1, 'month').startOf('month').format(TAG) > heute;

  return (
    <div
      role="dialog"
      aria-label={nurTag ? 'Tag wählen' : 'Tag und Uhrzeit wählen'}
      onKeyDown={tasten}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: token.marginSM,
        minWidth: 0,
        width: breite,
      }}
    >
      <Calendar
        fullscreen={false}
        value={monat}
        disabledDate={keineZukunftstage ? (d: Dayjs) => d.format(TAG) > heute : undefined}
        onSelect={(d, info) => {
          const neu = d.format(TAG);
          setTag(neu);
          setTagImMonat(d.date());
          setGrund(null);
          if (nurTag && info.source === 'date') uebernehmen(neu);
        }}
        headerRender={() => (
          <Stapel richtung="zeile" ausrichten="mitte" verteilen="between" abstand="xs">
            <Button
              type="text"
              aria-label="Vormonat"
              icon={<IconChevronRechts style={{ transform: 'rotate(180deg)' }} />}
              onClick={() => blaettern(-1)}
            />
            <span style={{ fontWeight: 500 }}>{monat.locale('de').format('MMMM YYYY')}</span>
            <Button
              type="text"
              aria-label="Folgemonat"
              disabled={folgemonatGesperrt}
              icon={<IconChevronRechts />}
              onClick={() => blaettern(1)}
            />
          </Stapel>
        )}
      />
      {!nurTag && (
        <Stapel richtung="zeile" ausrichten="mitte" umbruch abstand="xs">
          <Input
            ref={uhrRef}
            aria-label="Uhrzeit"
            inputMode="numeric"
            autoComplete="off"
            value={uhrzeit}
            status={grund === GRUND.uhrzeit ? 'error' : undefined}
            aria-invalid={grund === GRUND.uhrzeit ? true : undefined}
            aria-describedby={grund ? grundId : undefined}
            style={{ ...monoStil(16), width: '8ch', flex: '0 0 auto', boxSizing: 'content-box' }}
            onChange={(e) => {
              setUhrzeit(e.target.value);
              setGrund(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                uebernehmen();
              }
            }}
          />
          {grund && (
            <span id={grundId} style={{ color: rollen.alarmText }}>
              {grund}
            </span>
          )}
        </Stapel>
      )}
      {nurTag && grund && (
        <span id={grundId} style={{ color: rollen.alarmText }}>
          {grund}
        </span>
      )}
      {zonenHinweis && (
        <span style={{ color: rollen.gedaempft }}>
          Zeiten in <span style={monoStil('monoKlein')}>{zonenHinweis}</span>
        </span>
      )}
      {/* Die Fußzeile klebt im Blatt unten, wenn der Inhalt rollt (`ZeitpunktEingabe.css`). */}
      <Stapel
        className={ZEIT_FUSS}
        richtung="zeile"
        ausrichten="mitte"
        verteilen="between"
        umbruch
        abstand="xs"
      >
        <ZeitSchnellwahlKnoepfe art={art} onWahl={onUebernehmen} />
        <Button type="primary" onClick={() => uebernehmen()}>
          Übernehmen
        </Button>
      </Stapel>
    </div>
  );
}
