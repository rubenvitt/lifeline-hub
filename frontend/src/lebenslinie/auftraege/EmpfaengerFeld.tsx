import { useQuery } from '@tanstack/react-query';
import { listeAbschnitte } from '../../api/einsatzabschnitte';
import { listeEinheiten } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import type { AuftragEmpfaenger } from '../../api/types';
import { abschnittTag, einheitTag, empfaengerTag } from '../../fuehrung/empfaengerKern';
import {
  bezeichnungsOptionen,
  funktionsOptionen,
  type FunktionsVorschlaege,
} from '../../fuehrung/funktionsOptionenKern';
import { Feld, Haekchen, Taste } from '../bausteine';

interface EmpfaengerFeldProps {
  einsatzId: number;
  vorschlaege: FunktionsVorschlaege;
  /** Wie `fuehrung/empfaengerKern.ts` sie kodiert: `einheit:4`, `funktion:s3` oder freier Text. */
  werte: readonly string[];
  /** Was im Suchfeld steht. Das Formular kennt es: Nicht Gewähltes ginge sonst still verloren. */
  suche: string;
  onEingabe: (neu: { empfaenger?: string[]; suche: string }) => void;
  /** Wen der Auftrag schon hat: Ihre Namen stehen fest, auch wenn es die Einheit nicht mehr gibt. */
  bisher?: readonly AuftragEmpfaenger[];
  max: number;
  /** Ohne Suchwort steht kein Vorschlag da: Beim Berichtigen ist meist schon gewählt. */
  isNurSuche?: boolean;
  laeuft?: boolean;
  fehler?: string;
}

interface Option {
  wert: string;
  name: string;
}
/** So viele stehen ohne Rollen da; der Rest kommt mit dem Tippen. */
const HOECHSTENS = 6;

/** Wer den Auftrag bekommt: Abschnitte, Einheiten, Funktionen und Freitext in einer Liste. */
export function EmpfaengerFeld({
  einsatzId,
  vorschlaege,
  werte,
  suche,
  onEingabe,
  bisher = [],
  max,
  isNurSuche = false,
  laeuft,
  fehler,
}: EmpfaengerFeldProps) {
  const { data: abschnitte = [] } = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
  });
  const { data: einheiten = [] } = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
  });
  const getippt = suche.trim();
  const toOption = (o: { value: string; label: string }): Option => ({
    wert: o.value,
    name: o.label,
  });
  const alle: Option[] = [
    ...abschnitte.map((a) => ({ wert: abschnittTag(a.id), name: a.name })),
    ...einheiten.map((e) => ({ wert: einheitTag(e.id), name: e.name })),
    ...funktionsOptionen(vorschlaege).map(toOption),
  ];
  const namen = new Map([
    ...bisher.map((e) => [empfaengerTag(e), e.snap_anzeige] as const),
    ...alle.map((o) => [o.wert, o.name] as const),
  ]);
  const passende = alle.filter(
    (o) => !werte.includes(o.wert) && o.name.toLowerCase().includes(getippt.toLowerCase()),
  );
  const isVoll = werte.length >= max;
  const isStill = isVoll || (isNurSuche && !getippt);
  const gezeigt = isStill ? [] : passende.slice(0, HOECHSTENS);
  const toggle = (wert: string, an: boolean) => {
    if (an && isVoll) return;
    onEingabe({
      empfaenger: an ? [...werte, wert] : werte.filter((w) => w !== wert),
      suche: an ? '' : suche,
    });
  };
  const eigene = [
    ...bezeichnungsOptionen(vorschlaege, getippt).map(toOption),
    { wert: getippt, name: `„${getippt}“ als Freitext` },
  ].filter((o) => getippt && !werte.includes(o.wert));

  return (
    <div role="group" aria-label="Empfänger" className="ll-auftrag-an">
      {werte.map((wert) => (
        <Haekchen
          key={wert}
          name={namen.get(wert) ?? wert}
          an
          laeuft={laeuft}
          onWert={() => toggle(wert, false)}
        />
      ))}
      <Feld
        name="Empfänger suchen oder eintippen"
        wert={suche}
        ohneEntwurf
        onWert={(neu) => onEingabe({ suche: neu })}
        // Enter nimmt nur, was eindeutig ist; Freitext geht nie ungefragt mit.
        onUebernehmen={() => {
          if (getippt && passende.length === 1) toggle(passende[0].wert, true);
        }}
        laeuft={laeuft}
        fehler={isVoll ? `Höchstens ${max} Empfänger` : fehler}
      />
      {gezeigt.map((o) => (
        <Haekchen
          key={o.wert}
          name={o.name}
          an={false}
          laeuft={laeuft}
          onWert={() => toggle(o.wert, true)}
        />
      ))}
      {!isStill && passende.length > gezeigt.length && (
        <p className="ll-akte-neben">{passende.length - gezeigt.length} weitere über die Suche</p>
      )}
      {!isVoll && eigene.length > 0 && (
        <div className="ll-akte-reihe">
          {eigene.map((o) => (
            <Taste key={o.wert} laeuft={laeuft} onClick={() => toggle(o.wert, true)}>
              {o.name}
            </Taste>
          ))}
        </div>
      )}
    </div>
  );
}
