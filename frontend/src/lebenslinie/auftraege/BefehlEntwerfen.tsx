import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { BefehlAnzeige, BefehlVorlageKey } from '../../api/types';
import { NEW_SELECTABLE } from '../../befehle/vorlagen';
import { auftraegePfad, befehlDetailPfad } from '../../routing/deeplinks';
import { Akte, Feld, scheiterText, Taste, useAkteEntwurf, useQuittung, Wahl } from '../bausteine';
import { EntwurfZeile } from '../kraefte/EntwurfZeile';
import { FormularFuss, FormularMeldung, kurzText } from '../kraefte/FormularFuss';
import { useEntwurf } from '../kraefte/useEntwurf';
import { useFormular } from '../kraefte/useFormular';
import { EntwurfUngewiss, useBefehlEntwerfen, type Versuch } from './useBefehlEntwerfen';
import { befehlName } from './zeilenText';
import '../kraefte/KraefteSeite.css';
import '../kraefte/Schritte.css';

interface Eingaben {
  vorlage: BefehlVorlageKey;
  titel: string;
  ungewiss: Versuch | null;
}

const SCHEMATA = NEW_SELECTABLE.map((v) => ({ wert: v.schluessel, text: v.label }));
const LEER: Eingaben = { vorlage: NEW_SELECTABLE[0].schluessel, titel: '', ungewiss: null };

/** „Befehl entwerfen“: Schema und Titel. Geschrieben und freigegeben wird auf seiner Vollseite. */
export function BefehlEntwerfen({
  einsatzId,
  isOhneNetz,
}: {
  einsatzId: number;
  isOhneNetz: boolean;
}) {
  const navigate = useNavigate();
  const melde = useQuittung();
  const { begin } = useAkteEntwurf();
  const legeAn = useBefehlEntwerfen(einsatzId);
  // Am Einsatz, nicht an Filter oder Suche der Liste.
  const ziel = `${auftraegePfad(einsatzId)}?entwerfen=1`;
  const entwurf = useEntwurf<Eingaben>(ziel, LEER);
  const { werte, grund } = entwurf;
  const [pruefung, setPruefung] = useState(0);
  /** Hält auch zwischen zwei Drücken vor dem nächsten Bild. */
  const isZu = useRef(false);
  const fehler = pruefung > 0 && !werte.titel.trim() ? 'Titel fehlt' : undefined;
  const {
    flaeche,
    senden,
    track,
    isUnterwegs: laeuft,
    isEbenGeoeffnet,
  } = useFormular({ ziel, hasFehler: !!fehler, pruefung, isTippbereit: true });

  const submit = async () => {
    if (isZu.current || laeuft || isOhneNetz || isEbenGeoeffnet()) return;
    setPruefung((n) => n + 1);
    const titel = werte.titel.trim();
    if (!titel) return;
    isZu.current = true;
    begin();
    entwurf.reject(null);
    const scheitert = 'Nicht angelegt';
    let neu: BefehlAnzeige | undefined;
    try {
      await track(() =>
        senden({
          vorgang: 'entwerfen',
          send: async () => {
            neu = await legeAn({ vorlage: werte.vorlage, titel }, werte.ungewiss);
          },
          ablehnung: (warum, e) =>
            e instanceof EntwurfUngewiss
              ? `${befehlName({ titel })}: ${e.message}`
              : scheiterText(`${befehlName({ titel })} nicht angelegt`, e, warum),
        }),
      );
    } catch (e) {
      if (e instanceof EntwurfUngewiss)
        entwurf.reject(e.message, { werte: { ungewiss: e.versuch } });
      else entwurf.reject(scheiterText(scheitert, e), { werte: { ungewiss: null } });
      return;
    } finally {
      isZu.current = false;
    }
    const { id } = neu!;
    melde({ text: `${befehlName({ titel })} als Entwurf angelegt` });
    // Statt des Formulars: „Zurück“ führt von der Vollseite zur Liste, nicht in ein leeres.
    entwurf.verwerfen(() => void navigate(befehlDetailPfad(einsatzId, id), { replace: true }));
  };

  return (
    <Akte
      titel="Neuer Befehl"
      kopf={null}
      ersetztHaupt
      fuss={
        <FormularFuss
          flaeche={flaeche}
          meldung={grund ? kurzText(grund) : (fehler ?? null)}
          folge={null}
        >
          <Taste
            haupt
            gesperrt={!laeuft && isOhneNetz ? 'ohne Netz' : undefined}
            laeuft={laeuft}
            laeuftText="Wird angelegt"
            onClick={() => void submit()}
          >
            Entwurf anlegen
          </Taste>
        </FormularFuss>
      }
    >
      <div ref={flaeche} className="ll-formular">
        <FormularMeldung ablehnung={grund} />
        <EntwurfZeile
          seit={entwurf.seitVorher}
          laeuft={laeuft}
          onVerwerfen={() => entwurf.verwerfen()}
        />
        <Wahl
          name="Schema"
          wert={werte.vorlage}
          optionen={SCHEMATA}
          laeuft={laeuft}
          onWahl={(vorlage) => entwurf.change({ vorlage })}
        />
        <Feld
          name="Titel"
          wert={werte.titel}
          onWert={(titel) => entwurf.change({ titel })}
          onUebernehmen={() => void submit()}
          laeuft={laeuft}
          fehler={fehler}
          grundImFuss={!!fehler && !grund}
        />
        <p className="ll-akte-satz">Text, Verteiler und Freigabe folgen auf seiner Seite.</p>
      </div>
    </Akte>
  );
}
