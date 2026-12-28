import type { ReactNode } from 'react';
import type { EinsatzRahmenKern } from '../../einsatz/useEinsatzRahmen';
import BenutzerMenu from '../../components/BenutzerMenu';
import CommandPaletteTrigger from '../../components/CommandPaletteTrigger';
import { KopfGrundProvider } from '../../components/kopfGrund';
import { SyncAnzeige, Uhr } from '../../components/Kopfleiste';
import { isUebung } from '../../einsatz/einsatzart';
import { IconChevronRunter, IconMond, IconSonne } from '../../icons';
import { AlarmZeichen } from './AlarmZeichen';
import type { BlattArt } from './Blatt';
import { BlattKnopf } from './BlattKnopf';
import { EinsatzMarke } from './EinsatzMarke';
import { kopieVon, nameNebenMarke } from './einsatzAngaben';
import type { Hand, Licht } from './useUmstaende';
import './Kopf.css';

interface KopfProps {
  einsatzId: number;
  kern: EinsatzRahmenKern;
  licht: Licht;
  hand: Hand;
  /** Am Handy stehen Suche, Umstände und das eigene Menü im Modulblatt. */
  isHandy: boolean;
  offen: BlattArt | null;
  onBlatt: (art: BlattArt, knopf: HTMLElement) => void;
  /** Die Bereiche, wo sie im Kopf Platz haben. */
  children?: ReactNode;
  /** „Eintragen“, wo unten kein Platz dafür ist. */
  eintragen?: ReactNode;
}

/**
 * So viele Zeichen am Ende eines langen Namens kürzt der Kopf nicht: Dort stehen Ort und Nummer. Ist
 * selbst dafür kein Platz, bleibt nur der gekürzte Anfang, nie das Ende allein (`Kopf.css`).
 */
const NAME_ENDE = 8;
const LANGER_NAME = 16;

/**
 * Der Kopf: welcher Einsatz, ob Übung oder Kopie eines anderen Hubs, die Bereiche, Suche, Alarme,
 * Eingänge, Verbindung, Uhr, Umstände, eigene Stelle. Er bleibt eine Zeile; gekürzt wird nur der
 * Name, in der Mitte.
 */
export function Kopf({
  einsatzId,
  kern,
  licht,
  hand,
  isHandy,
  offen,
  onBlatt,
  children,
  eintragen,
}: KopfProps) {
  const { einsatz } = kern;
  const name = einsatz ? nameNebenMarke(einsatz) : '…';
  const schnitt = name.length > LANGER_NAME ? name.length - NAME_ENDE : name.length;

  return (
    <KopfGrundProvider value={licht === 'tag' ? 'hell' : 'dunkel'}>
      <header className="ll ll-kopf" data-lfh="ll-rahmen-kopf" data-licht={licht} data-hand={hand}>
        <div className="ll-kopf-kennung">
          <BlattKnopf
            art="einsatz"
            klasse="ll-kopf-taste ll-kopf-name"
            isOffen={offen === 'einsatz'}
            name={`Einsatz ${einsatz?.bezeichnung ?? 'lädt'}`}
            onUmschalten={(knopf) => einsatz && onBlatt('einsatz', knopf)}
          >
            <span className="ll-rahmen-einsatz" title={einsatz?.bezeichnung}>
              <span className="ll-kopf-name-anfang">{name.slice(0, schnitt)}</span>
              <span>{name.slice(schnitt)}</span>
            </span>
            {!(isHandy && hand === 'handschuh') && <IconChevronRunter />}
          </BlattKnopf>
          <span className="ll-kopf-marken">
            {isUebung(einsatz) && <EinsatzMarke art="uebung" />}
            {kopieVon(einsatz) !== null && <EinsatzMarke art="kopie" />}
          </span>
        </div>
        {children}
        {!isHandy && (
          <div className="ll-kopf-suche">
            <CommandPaletteTrigger />
          </div>
        )}
        {eintragen}
        <AlarmZeichen einsatzId={einsatzId} isOffen={offen === 'alarme'} onBlatt={onBlatt} />
        <div className="ll-kopf-alt">
          <SyncAnzeige liveErwartet kompakt={isHandy} />
          <div className="ll-kopf-uhr">
            <Uhr zelle={{ padding: 0 }} trenner="keiner" />
          </div>
        </div>
        {!isHandy && (
          <>
            <BlattKnopf
              art="umstaende"
              klasse="ll-kopf-taste ll-kopf-umstaende"
              isOffen={offen === 'umstaende'}
              onUmschalten={(knopf) => onBlatt('umstaende', knopf)}
            >
              {licht === 'tag' ? <IconSonne /> : <IconMond />}
              <span className="ll-kopf-umstaende-wort">Umstände</span>
            </BlattKnopf>
            <div className="ll-kopf-alt">
              <BenutzerMenu
                funktion={einsatz?.meine_funktion}
                hasFixedWidth
                hasUmstaende={false}
                hilfeDaneben
                hilfeZurSeite
              />
            </div>
          </>
        )}
      </header>
    </KopfGrundProvider>
  );
}
