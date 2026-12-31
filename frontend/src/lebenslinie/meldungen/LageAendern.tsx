import { useState } from 'react';
import { ETB_INHALT_MAX, MELDUNG_LAGE_ORT_MAX } from '../../api/eingabegrenzen';
import type { LageMeldung } from '../../api/types';
import { ortFelder, ortsfeldAusGespeichert } from '../../anzeige/ortsfeldFormular';
import type { OrtsfeldWert } from '../../anzeige/ortsfeldWert';
import { grenzeText, istZuLang } from '../../components/zeichenGrenze';
import { istLeer, lageAenderung } from '../../meldungen/meldungKorrekturKern';
import { Feld, Klappe, scheiterText, Taste } from '../bausteine';
import { EntwurfZeile } from '../kraefte/EntwurfZeile';
import { useEntwurf, useHasEntwurf } from '../kraefte/useEntwurf';
import { meldungWeg } from '../kraefte/useRueckwege';
import type { LageAngaben } from './lageSicht';
import { OrtFeld } from './OrtFeld';
import { lageAendernZiel, type TeilLage } from './teilLage';
import { LageGeaendert, type MeldungFolgen } from './useMeldungFolgen';

interface LageAendernProps {
  lage: TeilLage;
  /** Fehlt, wenn sie inzwischen niemand mehr in der Lage findet; das Getippte bleibt trotzdem. */
  eintrag: LageMeldung | undefined;
  /** Die Adresse der Akte: Darunter bleibt das Getippte. */
  adresse: string;
  aendereLage: MeldungFolgen['aendereLage'];
}

interface Eingaben {
  /** Getipptes; `null`: Es gilt, was dasteht. */
  text: string | null;
  ort: OrtsfeldWert | null;
  /** Was die Person vor Augen hatte, als sie begann, nach einem Konflikt der fremde Stand. */
  gesehen: LageAngaben | null;
  isKonflikt: boolean;
}

const UNVERAENDERT: Eingaben = { text: null, ort: null, gesehen: null, isKonflikt: false };
const zuLang = (text: string, max: number) =>
  istZuLang(text, max) ? `Zu lang: höchstens ${grenzeText(max)} Zeichen` : undefined;

/** Text und Ort ändern, wie sie in der Lage stehen. Der Wortlaut der Meldung bleibt. */
export function LageAendern(props: LageAendernProps) {
  // Danach beginnt es neu, mit dem gespeicherten Stand und zugeklappt.
  const [runde, setRunde] = useState(0);
  return <Formular key={runde} {...props} onFertig={() => setRunde(runde + 1)} />;
}

function Formular({
  lage: { einsatzId, meldung: m, gesperrt, laeuft, wege, senden },
  eintrag,
  adresse,
  aendereLage,
  onFertig,
}: LageAendernProps & { onFertig: () => void }) {
  const ziel = lageAendernZiel(adresse);
  const hasEntwurf = useHasEntwurf(ziel);
  const { werte, grund, seitVorher, change, reject, verwerfen } = useEntwurf(ziel, UNVERAENDERT);
  const [isOffen] = useState(hasEntwurf);
  const jetzt: LageAngaben = {
    text: eintrag?.text ?? '',
    ort: eintrag?.ort,
    lat: eintrag?.lat,
    lon: eintrag?.lon,
  };
  const gesehen = werte.gesehen ?? jetzt;
  const text = werte.text ?? gesehen.text;
  const ort = werte.ort ?? ortsfeldAusGespeichert(gesehen.ort, gesehen.lat, gesehen.lon);
  const textFehler = zuLang(text, ETB_INHALT_MAX);
  const ortFehler = zuLang(ort.text, MELDUNG_LAGE_ORT_MAX);

  const close = () => {
    verwerfen(() => undefined);
    onFertig();
  };
  const submit = async () => {
    if (gesperrt || laeuft || textFehler || ortFehler) return;
    const neu = { text, ort: ortFelder(ort) };
    if (istLeer(lageAenderung(gesehen, neu))) return close();
    reject(null);
    try {
      await senden({
        vorgang: 'lage-aendern',
        send: () => wege.track([meldungWeg(m.id)], () => aendereLage(m, neu, gesehen)),
        ablehnung: (g, e) =>
          scheiterText(
            `Nr. ${m.lfd_nr} nicht in der Lage geändert`,
            e,
            e instanceof LageGeaendert ? e.message : g,
          ),
        betrifft: () => [meldungWeg(m.id)],
      });
      close();
    } catch (e) {
      if (e instanceof LageGeaendert) {
        // Beides festhalten: Der fremde Stand gilt ab jetzt als gesehen, das Getippte bleibt.
        const { text: fremd, ort: fremdOrt, lat: b, lon: l } = e.frisch;
        reject(e.message, {
          werte: {
            text: werte.text,
            ort: werte.ort,
            gesehen: { text: fremd, ort: fremdOrt, lat: b, lon: l },
            isKonflikt: true,
          },
        });
      } else reject(scheiterText('Nicht geändert', e));
    }
  };

  return (
    <Klappe titel="Text und Ort ändern" offen={isOffen}>
      <div className="ll-formular">
        <EntwurfZeile seit={seitVorher} laeuft={laeuft} onVerwerfen={close} />
        <Feld
          name="Text für die Lage"
          mehrzeilig
          beispiel="Leer gilt der Wortlaut"
          wert={text}
          onWert={(neu) => change((alt) => ({ text: neu, gesehen: alt.gesehen ?? jetzt }))}
          onUebernehmen={() => void submit()}
          laeuft={laeuft}
          fehler={textFehler}
        />
        <OrtFeld
          einsatzId={einsatzId}
          name="Ort"
          etikett="Ort der Lagemeldung"
          wert={ort}
          onWert={(neu) => change((alt) => ({ ort: neu, gesehen: alt.gesehen ?? jetzt }))}
          laeuft={laeuft}
          sucheGesperrt={gesperrt}
          fehler={ortFehler}
        />
        {eintrag?.is_neu === false && text.trim() !== gesehen.text && (
          <p className="ll-akte-satz">Mit neuem Text ist sie wieder einzuarbeiten.</p>
        )}
        {grund && (
          <p role="alert" className="ll-akte-satz ll-akte-ablehnung">
            {grund}
          </p>
        )}
        <div>
          <Taste
            haupt={hasEntwurf}
            gesperrt={laeuft ? undefined : gesperrt}
            laeuft={laeuft}
            onClick={() => void submit()}
          >
            {werte.isKonflikt ? 'Trotzdem ändern' : 'Ändern'}
          </Taste>
        </div>
      </div>
    </Klappe>
  );
}
