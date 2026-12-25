import type { ReactNode } from 'react';
import type { EinsatzRahmenKern } from '../../einsatz/useEinsatzRahmen';
import { EinsatzAnzeigeProvider } from '../../anzeige/AnzeigeKonventionenContext';
import EingaengeKnopf from '../../alarm/EingaengeKnopf';
import BenutzerMenu from '../../components/BenutzerMenu';
import CommandPaletteTrigger from '../../components/CommandPaletteTrigger';
import { KopfGrundProvider } from '../../components/kopfGrund';
import { SyncAnzeige, Uhr } from '../../components/Kopfleiste';
import AlarmZentrale from '../../einsatz/AlarmZentrale';
import { isUebung } from '../../einsatz/einsatzart';
import { darfImEinsatzSchreiben } from '../../einsatz/schreibrecht';
import { IconChevronRunter, IconMond, IconSonne } from '../../icons';
import type { BlattArt } from './Blatt';
import { BlattKnopf } from './BlattKnopf';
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
}

/** So viele Zeichen am Ende eines langen Namens bleiben immer stehen, dort stehen Ort und Nummer. */
const NAME_ENDE = 8;
const LANGER_NAME = 16;

/** Der Name ohne vorangestelltes „Übung“: Das Wort steht als Marke daneben. */
function nameImKopf(name: string, isEineUebung: boolean): string {
  return (isEineUebung && name.replace(/^übung(?![\p{L}\d])[\s:,–-]*/iu, '')) || name;
}

/**
 * Der Kopf: welcher Einsatz, ob Übung, die Bereiche, Suche, Alarme, Eingänge, Verbindung, Uhr,
 * Umstände, eigene Stelle. Er bleibt eine Zeile; gekürzt wird nur der Name, in der Mitte.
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
}: KopfProps) {
  const { einsatz, freigaben, ungelesen } = kern;
  const isEineUebung = isUebung(einsatz);
  const name = einsatz ? nameImKopf(einsatz.bezeichnung, isEineUebung) : '…';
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
            <IconChevronRunter />
          </BlattKnopf>
          {isEineUebung && <span className="ll-kopf-uebung">ÜBUNG</span>}
        </div>
        {children}
        {!isHandy && (
          <div className="ll-kopf-suche">
            <CommandPaletteTrigger />
          </div>
        )}
        <div className="ll-kopf-alt">
          <EingaengeKnopf einsatzId={einsatzId} />
          <EinsatzAnzeigeProvider einsatzId={einsatzId}>
            <AlarmZentrale
              einsatzId={einsatzId}
              darfSichten={darfImEinsatzSchreiben(einsatz, 'meldungen')}
              eingaengeUngelesen={ungelesen}
              modulFreigaben={freigaben}
            />
          </EinsatzAnzeigeProvider>
          <SyncAnzeige liveErwartet kompakt={isHandy} />
          <EinsatzAnzeigeProvider einsatzId={einsatzId}>
            <div className="ll-kopf-uhr">
              <Uhr zelle={{ padding: 0 }} trenner="keiner" />
            </div>
          </EinsatzAnzeigeProvider>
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
              Umstände
            </BlattKnopf>
            <div className="ll-kopf-alt">
              <BenutzerMenu
                funktion={einsatz?.meine_funktion}
                hasFixedWidth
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
