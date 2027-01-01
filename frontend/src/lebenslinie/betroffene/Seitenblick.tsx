import { use, useRef } from 'react';
import { registrierAnzeige } from '../../api/einsatzPerson';
import type { Person, Sichtungskategorie } from '../../api/types';
import { istAngetroffen } from '../../personen/personenBilanz';
import { Akte, Sichtung, Taste } from '../bausteine';
import { PlatzLageContext } from '../bausteine/platzLage';
import { AkteWert } from '../kraefte/AkteAngabe';
import { useTasten } from '../liste/useTasten';
import { useSichten, type SichtenLage } from './Sichten';
import type { PersonSchritte } from './usePersonSchritte';
import { buildKopf, buildPersonAngaben, buildTitel, type Umfeld } from './zeilenText';
import '../kraefte/EinheitAkte.css';
import '../kraefte/Schritte.css';
import './Seitenblick.css';

/** Warum jemand nicht zu sichten ist, so wie es der Server sieht. */
export function findSichtungSperre(p: Person, isWeg: boolean): string | null {
  const nr = registrierAnzeige(p.registrier_nr);
  if (isWeg) return `${nr} steht nicht mehr in der Liste`;
  if (p.storniert_at) return `${nr} ist storniert`;
  return istAngetroffen(p) ? null : `${nr} ist ${p.status}, gesichtet wird nur, wer da ist`;
}

const KATEGORIE: Readonly<Record<string, Sichtungskategorie>> = {
  '1': 'sk1',
  '2': 'sk2',
  '3': 'sk3',
  '4': 'sk4',
  t: 'tot',
  u: 'unverletzt',
};
const TASTEN: ReadonlySet<string> = new Set([
  ...Object.keys(KATEGORIE),
  'arrowup',
  'arrowdown',
  'enter',
]);

interface SeitenblickProps {
  einsatzId: number;
  /** Aus der Liste, auch ihr letzter Stand darin. */
  person: Person;
  umfeld: Umfeld;
  lage: SichtenLage;
  schritte: PersonSchritte;
  /** „SK I vorgemerkt“. */
  vorgemerkt: string | null;
  /** Öffnet die Akte; der Server hält es fest. */
  onAkte: () => void;
  /** Zur nächsten oder vorigen Zeile. */
  onBlaettern: (richtung: 1 | -1) => void;
  /** Ein Schritt ist zu Ende, die Liste kann sich geändert haben. */
  onFertig: () => void;
}

/**
 * Eine Person neben der Liste, ganz aus deren Stand. Er lädt sie nie einzeln: Jeder solche Abruf schriebe
 * eine Zeile ins Protokoll der Zugriffe. Was nur dort steht, nennt er und führt zur Akte.
 */
export function Seitenblick({
  einsatzId,
  person: p,
  umfeld,
  lage,
  schritte,
  vorgemerkt,
  onAkte,
  onBlaettern,
  onFertig,
}: SeitenblickProps) {
  const { isStatt } = use(PlatzLageContext);
  const sichten = useSichten({
    einsatzId,
    person: p,
    lage,
    schritte,
    zeit: umfeld.zeit,
    onFertig,
    isStatt,
  });
  const openAkte = () => {
    if (!sichten.isRuhe()) onAkte();
  };
  const inhalt = useRef<HTMLDivElement>(null);
  useTasten(
    TASTEN,
    () => inhalt.current?.closest('.ll-akte'),
    (taste, ziel) => {
      const kategorie = KATEGORIE[taste];
      if (kategorie) return sichten.chooseMitTaste(kategorie);
      if (taste === 'enter') {
        // Auf einer Taste drückt sie diese.
        if (ziel.closest('button, a')) return false;
        openAkte();
        return true;
      }
      onBlaettern(taste === 'arrowdown' ? 1 : -1);
      return true;
    },
  );

  return (
    <Akte
      titel={buildTitel(p, umfeld)}
      kopf={
        <span className="ll-seitenblick-lage">
          {istAngetroffen(p) ? (
            <Sichtung kategorie={p.aktuelle_sichtung ?? null} isKurz />
          ) : (
            <span>{p.status}</span>
          )}
          <span>{[buildKopf(p, umfeld), vorgemerkt].filter(Boolean).join(', ')}</span>
        </span>
      }
      fuss={
        <>
          {sichten.fuss}
          <div className="ll-seitenblick-akte">
            <Taste onClick={openAkte}>Akte öffnen</Taste>
            <span>wird protokolliert</span>
          </div>
        </>
      }
    >
      <div ref={inhalt} className="ll-seitenblick">
        {sichten.inhalt}
        <div className="ll-akte-teil">
          {buildPersonAngaben(p, umfeld).map(({ name, wert }) => (
            <AkteWert key={name} name={name}>
              {wert}
            </AkteWert>
          ))}
          <p className="ll-akte-satz ll-akte-neben">
            Adresse, Melder, Verlauf und Maßnahmen stehen in der Akte.
          </p>
        </div>
      </div>
    </Akte>
  );
}
