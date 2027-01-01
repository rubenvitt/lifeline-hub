import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useState } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { nachKartenpunkt, nachTextaenderung, type OrtsfeldWert } from '../../anzeige/ortsfeldWert';
import { adressAussage, adressBegriff } from '../../anzeige/ortssuche';
import { useEinsatzortPunkt } from '../../anzeige/useEinsatzortPunkt';
import { sucheOrtImEinsatz } from '../../api/ortSuche';
import { einsatzKeys } from '../../api/queryKeys';
import { useAuth } from '../../auth/AuthContext';
import { Feld, Taste } from '../bausteine';
import './OrtFeld.css';

/** Karte und Bibliothek dazu kommen erst, wenn jemand sie aufmacht. */
const KarteWaehlen = lazy(() =>
  import('../../anzeige/KarteWaehlen').then((m) => ({ default: m.KarteWaehlen })),
);

interface OrtFeldProps {
  einsatzId: number;
  name: string;
  /** Wofür der Ort steht: „Ort der Lagemeldung“. So heißt der Kartendialog. */
  etikett: string;
  wert: OrtsfeldWert;
  onWert: (wert: OrtsfeldWert) => void;
  /** Warum gerade keine Adresse gesucht werden kann: „ohne Netz“. Tippen geht weiter. */
  sucheGesperrt?: string;
  laeuft?: boolean;
  fehler?: string;
}

/**
 * Ein Ort als Text, mit Punkt, wo es einen gibt: getippte Koordinate, gesuchte Adresse oder von der Karte.
 * Dieselben Regeln wie `anzeige/Ortsfeld`: Gesucht wird nur auf Druck, nie beim Tippen, und am
 * gekoppelten Gerät gar nicht.
 */
export function OrtFeld({
  einsatzId,
  name,
  etikett,
  wert,
  onWert,
  sucheGesperrt,
  laeuft,
  fehler,
}: OrtFeldProps) {
  const { formatKoordinate } = useAnzeigeKonventionen();
  const isGeraet = useAuth().geraet != null;
  const umgebung = useEinsatzortPunkt(einsatzId);
  const [gesucht, setGesucht] = useState<string | null>(null);
  const [isKarteOffen, setIsKarteOffen] = useState(false);
  const begriff = adressBegriff(wert.text);
  const suche = useQuery({
    queryKey: einsatzKeys.einsatzortSuche(einsatzId, gesucht ?? ''),
    queryFn: () => sucheOrtImEinsatz(einsatzId, gesucht!),
    enabled: gesucht !== null && !sucheGesperrt,
    retry: false,
  });
  const aussage = gesucht !== null && adressAussage(gesucht, suche.data, suche.isError);
  const treffer = (gesucht !== null && suche.data?.treffer) || [];
  const search = () => {
    if (begriff === null || isGeraet || sucheGesperrt) return;
    if (gesucht === begriff) void suche.refetch();
    setGesucht(begriff);
  };
  const { koordinate } = wert;

  return (
    <div className="ll-ortfeld">
      <Feld
        name={name}
        wert={wert.text}
        onWert={(text) => {
          setGesucht(null);
          onWert(nachTextaenderung(wert, text, formatKoordinate));
        }}
        onUebernehmen={search}
        laeuft={laeuft}
        fehler={fehler}
      />
      {koordinate && (
        <p className="ll-akte-satz">
          Punkt auf der Karte: {formatKoordinate(koordinate.lat, koordinate.lon)}
        </p>
      )}
      <div className="ll-akte-reihe">
        {!isGeraet && begriff !== null && !koordinate && (
          <Taste
            gesperrt={sucheGesperrt}
            laeuft={laeuft || suche.isFetching}
            laeuftText="Sucht"
            onClick={search}
          >
            Adresse suchen
          </Taste>
        )}
        <Taste laeuft={laeuft} onClick={() => setIsKarteOffen(true)}>
          Auf Karte wählen
        </Taste>
      </div>
      {aussage && (
        <p role="status" className="ll-akte-satz">
          {aussage}
        </p>
      )}
      {treffer.length > 0 && (
        <ul className="ll-ortfeld-treffer" aria-label="Treffer">
          {treffer.map((t) => (
            <li key={`${t.lat},${t.lon},${t.name}`}>
              <Taste
                laeuft={laeuft}
                onClick={() => {
                  setGesucht(null);
                  onWert({
                    text: t.kurz ?? t.name,
                    koordinate: { lat: t.lat, lon: t.lon },
                    quelle: 'adresse',
                  });
                }}
              >
                {t.name}
              </Taste>
            </li>
          ))}
        </ul>
      )}
      {isKarteOffen && (
        <Suspense fallback={null}>
          <KarteWaehlen
            offen
            etikett={etikett}
            punkt={koordinate}
            umgebung={umgebung}
            onUebernehmen={(punkt) => {
              onWert(nachKartenpunkt(wert, punkt, formatKoordinate));
              setIsKarteOffen(false);
            }}
            onAbbrechen={() => setIsKarteOffen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
