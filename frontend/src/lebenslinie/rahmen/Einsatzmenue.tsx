import type { ReactNode, RefObject } from 'react';
import { dauerZwischen } from '../../anzeige/dauer';
import type { EinsatzAnzeige } from '../../api/types';
import { useMinutenTakt } from '../../components/useMinutenTakt';
import { einsatzKennung } from '../../einsatz/einsatzKennung';
import { fuehrungBeiKurz } from '../../instanz/fuehrungText';
import { oeffneWand, WAND_FENSTER } from '../../arbeitsplatz/wand';
import { useModulFreigaben } from '../../einsatz/useSprungSperre';
import { einsaetzePfad, einsatzEinstellungenPfad, wandPfad } from '../../routing/deeplinks';
import { handleLinkKlick } from '../../routing/linkModifier';
import { einsatzStatus } from '../../theme/statusFarben';
import { Blatt } from './Blatt';
import { EinsatzMarke } from './EinsatzMarke';
import { kopieVon } from './einsatzAngaben';
import { useEinsatzwechsel } from './useEinsatzwechsel';
import type { Hand, Licht } from './useUmstaende';
import './Einsatzmenue.css';

interface EinsatzmenueProps {
  knopf: RefObject<HTMLElement | null>;
  licht: Licht;
  hand: Hand;
  einsatz: EinsatzAnzeige;
  modul: string | null;
  onNavigate: (pfad: string) => void;
  onSchliessen: () => void;
}

/** Das Menü am Einsatznamen: was für ein Einsatz es ist, und der Weg in einen anderen. */
export function Einsatzmenue({
  knopf,
  licht,
  hand,
  einsatz,
  modul,
  onNavigate,
  onSchliessen,
}: EinsatzmenueProps) {
  const jetzt = useMinutenTakt();
  const einsaetze = useEinsatzwechsel(einsatz.id, modul);
  const dauer = dauerZwischen(einsatz.begonnen_at, einsatz.abgeschlossen_at, jetzt);
  const nummer = einsatzKennung(einsatz);
  const kopie = kopieVon(einsatz);
  // Die Wand zeigt einen Ausschnitt des Lagebilds (LLH-2730): nur mit dessen Leserecht.
  const wand = useModulFreigaben(einsatz.id)?.['lage-dashboard']?.zugriff === true;

  const punkt = (text: ReactNode, pfad: string, neben?: string | null, isAktuell = false) => (
    <a
      key={pfad}
      className="ll-punkt"
      href={pfad}
      aria-current={isAktuell ? 'true' : undefined}
      onClick={(e) => handleLinkKlick(e, () => (isAktuell ? onSchliessen() : onNavigate(pfad)))}
    >
      <span className="ll-punkt-text">
        {text}
        {neben && <span className="ll-punkt-neben">{neben}</span>}
      </span>
    </a>
  );

  return (
    <Blatt
      art="einsatz"
      knopf={knopf}
      lage="links"
      titel={einsatz.bezeichnung}
      licht={licht}
      hand={hand}
      onSchliessen={onSchliessen}
    >
      <dl className="ll-einsatzmenue-daten">
        <dt>Status</dt>
        <dd>{einsatzStatus[einsatz.status].label}</dd>
        {nummer && (
          <>
            <dt>Einsatznummer</dt>
            <dd className="ll-einsatzmenue-nummer">{nummer}</dd>
          </>
        )}
        {dauer && (
          <>
            <dt>Einsatzdauer</dt>
            <dd>{dauer}</dd>
          </>
        )}
        {kopie !== null && (
          <>
            <dt>Kopie</dt>
            <dd>{fuehrungBeiKurz(kopie)}</dd>
          </>
        )}
      </dl>
      <nav aria-label="Einsatz wechseln">
        <h4 className="ll-einsatzmenue-titel">Einsatz wechseln</h4>
        {einsaetze.map((e) => {
          const text = e.isUebung ? (
            <>
              <EinsatzMarke art="uebung" /> {e.text}
            </>
          ) : (
            e.text
          );
          return punkt(text, e.pfad, e.neben, e.id === einsatz.id);
        })}
        {punkt('Alle Einsätze', einsaetzePfad())}
      </nav>
      <nav aria-label="Dieser Einsatz">
        <h4 className="ll-einsatzmenue-titel">Dieser Einsatz</h4>
        {punkt('Zugang zum Einsatz', einsatzEinstellungenPfad(einsatz.id, 'zugriff'))}
        {punkt('Einstellungen', einsatzEinstellungenPfad(einsatz.id))}
        {wand && (
          <a
            className="ll-punkt"
            href={wandPfad(einsatz.id)}
            target={WAND_FENSTER}
            onClick={(e) => {
              e.preventDefault();
              oeffneWand(einsatz.id);
              onSchliessen();
            }}
          >
            <span className="ll-punkt-text">Wand öffnen</span>
          </a>
        )}
      </nav>
    </Blatt>
  );
}
