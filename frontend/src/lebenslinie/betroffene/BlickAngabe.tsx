import { useState } from 'react';
import { PERSON_ZUSTAND_MAX, VERLAUFSNOTIZ_MAX } from '../../api/eingabegrenzen';
import { registrierAnzeige } from '../../api/einsatzPerson';
import { pruefeLaenge } from '../auftraege/pruefeLaenge';
import { Angabe, Feld, Taste } from '../bausteine';
import { useIsLetzteEingabe } from '../bausteine/letzteEingabe';
import { useSchritte } from '../kraefte/SchritteContext';
import { useEntwurf } from '../kraefte/useEntwurf';
import type { Senden } from '../kraefte/useFormular';
import { betroffenWeg } from '../kraefte/useRueckwege';
import { eintragVerb, handlungZiel, NICHT_INS_TAGEBUCH, type HandlungArgs } from './blickHandlung';

/** Der Zustand, am Wort geändert. Nur für Personen, deren Zustand geladen und lesbar ist. */
export function BlickZustand({
  person: p,
  anzeige,
  lage,
  schritte,
  onSenden,
}: Pick<HandlungArgs, 'person' | 'lage' | 'schritte'> & {
  /** Was geschlossen dasteht, wenn nichts eingetragen ist. */
  anzeige: string;
  onSenden: Senden;
}) {
  const { wege } = useSchritte();
  const [isOffen, setIsOffen] = useState(false);
  const sache = `${betroffenWeg(p.id)}-zustand`;
  return (
    <Angabe
      name="Zustand"
      wert={p.zustand ?? null}
      anzeige={p.zustand?.trim() ? undefined : anzeige}
      gesperrt={lage.direktSperre}
      laeuft={wege.isBelegt(sache)}
      pruefe={(neu) => pruefeLaenge(neu, PERSON_ZUSTAND_MAX)}
      hinweis={isOffen ? NICHT_INS_TAGEBUCH : undefined}
      onOffen={setIsOffen}
      onUebernehmen={(neu, gesehen) =>
        onSenden({
          vorgang: 'zustand',
          send: () => wege.track([sache], () => schritte.setzeZustand(p, neu, gesehen)),
          ablehnung: (grund) => `${registrierAnzeige(p.registrier_nr)}, Zustand: ${grund}`,
          betrifft: () => [sache],
        })
      }
    />
  );
}

/** Eine Notiz zur Person: Feld und Taste stehen gleich da, sonst wäre es ein Griff mehr als früher. */
export function BlickNotiz({
  einsatzId,
  person: p,
  lage,
  schritte,
  handlung: { run, laeuftAn },
  isNachrangig,
}: Pick<HandlungArgs, 'einsatzId' | 'person' | 'lage' | 'schritte' | 'handlung'> & {
  /** Zuletzt wurde anderswo gewählt: Dann gehört die gefüllte Taste dorthin. */
  isNachrangig: boolean;
}) {
  const entwurf = useEntwurf(handlungZiel(einsatzId, p.id, 'notiz'), { text: '' });
  const { text } = entwurf.werte;
  const [fehler, setFehler] = useState<string>();
  const isBegonnen = text.trim() !== '';
  const isLetzte = useIsLetzteEingabe(isBegonnen ? text : null);
  const sachen = [`${betroffenWeg(p.id)}-notiz`];
  const laeuft = laeuftAn(sachen);

  const notiere = async () => {
    if (!isBegonnen) return;
    const zuLang = pruefeLaenge(text, VERLAUFSNOTIZ_MAX);
    setFehler(zuLang);
    if (zuLang) return;
    const isGelungen = await run({
      vorgang: 'notiz',
      sachen,
      betrifft: () => sachen,
      send: () => schritte.notiere(p, text.trim()),
      scheitert: `Notiz zu ${registrierAnzeige(p.registrier_nr)} nicht eingetragen`,
    });
    if (isGelungen) entwurf.clear();
  };
  return (
    <div className="ll-blick-notiz">
      <Feld
        name="Notiz"
        wert={text}
        mehrzeilig
        onWert={(neu) => {
          setFehler(undefined);
          if (neu) entwurf.change({ text: neu });
          else entwurf.clear();
        }}
        onUebernehmen={() => void notiere()}
        laeuft={laeuft}
        fehler={fehler}
        // Der Text überlebt das Schließen in `useEntwurf`; die Akte muss dafür nicht stehen bleiben.
        ohneEntwurf
      />
      {isBegonnen && (
        <>
          <Taste haupt={isLetzte && !isNachrangig} laeuft={laeuft} onClick={() => void notiere()}>
            Notiz {eintragVerb(lage) ?? 'eintragen'}
          </Taste>
          <p className="ll-akte-satz ll-akte-neben">{NICHT_INS_TAGEBUCH}</p>
        </>
      )}
    </div>
  );
}
