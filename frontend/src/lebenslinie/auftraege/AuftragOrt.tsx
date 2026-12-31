import { useLayoutEffect, useRef, useState } from 'react';
import { ortFelder, ortsfeldAusGespeichert } from '../../anzeige/ortsfeldFormular';
import type { OrtsfeldWert } from '../../anzeige/ortsfeldWert';
import { AUFTRAG_BEFEHLSFELD_MAX } from '../../api/eingabegrenzen';
import type { Auftrag } from '../../api/types';
import { READ_LABEL } from '../../auftraege/auftragsschemaKern';
import { AngabeKonflikt, konfliktText, Taste } from '../bausteine';
import { AkteWert } from '../kraefte/AkteAngabe';
import { EntwurfZeile } from '../kraefte/EntwurfZeile';
import { OrtFeld } from '../meldungen/OrtFeld';
import type { AuftragLage } from './auftragLage';
import { pruefeLaenge } from './pruefeLaenge';
import type { AuftragSchritte } from './useAuftragSchritte';
import { useFokusImTeil, useIsTeilOffen, useSchreibTeil, type Geoeffnet } from './useSchreibTeil';
import { auftragName } from './zeilenText';

interface AuftragOrtProps {
  lage: AuftragLage;
  berichtige: AuftragSchritte['berichtige'];
  darf: boolean;
}

const NAME = READ_LABEL.ort;
const ortVon = (a: Auftrag): OrtsfeldWert => ortsfeldAusGespeichert(a.ort, a.ort_lat, a.ort_lon);
/** Text und Punkt sind eine Angabe: Wer nur den Punkt verschiebt, hat den Ort geändert. */
const toKey = (ort: OrtsfeldWert): string => JSON.stringify(ortFelder(ort));

/** Das Ziel, änderbar am Wort wie eine `Angabe`, nur mit Adresssuche und Karte. */
export function AuftragOrt({ lage, berichtige, darf }: AuftragOrtProps) {
  const { auftrag: a, gesperrt, laeuft } = lage;
  const [geoeffnet, setGeoeffnet] = useState<Geoeffnet>(null);
  const wert = useRef<HTMLButtonElement>(null);
  const isOffen = useIsTeilOffen(lage, 'ort', geoeffnet);
  const ort = a.ort?.trim();
  const warOffen = useRef(isOffen);
  useLayoutEffect(() => {
    if (warOffen.current && !isOffen && document.activeElement === document.body)
      wert.current?.focus();
    warOffen.current = isOffen;
  }, [isOffen]);
  if (isOffen)
    return (
      <Formular
        lage={lage}
        berichtige={berichtige}
        darf={darf}
        geoeffnet={geoeffnet}
        onZu={() => setGeoeffnet(null)}
      />
    );
  if (!darf) return ort ? <AkteWert name={NAME}>{a.ort}</AkteWert> : null;
  return (
    <div className="ll-angabe">
      <span className="ll-angabe-name">{NAME}</span>
      <span className="ll-angabe-platz">
        <button
          ref={wert}
          type="button"
          className="ll-angabe-wert"
          aria-label={`${NAME} ${ort ?? 'eintragen'}`}
          aria-disabled={gesperrt || laeuft ? true : undefined}
          onClick={() => {
            if (!gesperrt && !laeuft) setGeoeffnet({ teil: 'ort' });
          }}
        >
          <span>{ort ?? 'eintragen'}</span>
        </button>
        {gesperrt && <span className="ll-angabe-grund">{gesperrt}</span>}
      </span>
    </div>
  );
}

function Formular({
  lage,
  berichtige,
  darf,
  geoeffnet,
  onZu,
}: AuftragOrtProps & { geoeffnet: Geoeffnet; onZu: () => void }) {
  const { einsatzId, auftrag: a, gesperrt, laeuft } = lage;
  const flaeche = useRef<HTMLDivElement>(null);
  const { werte, grund, seitVorher, change, close, send } = useSchreibTeil(
    lage,
    'ort',
    { ort: ortVon(a), gesehen: toKey(ortVon(a)), isKonflikt: false },
    onZu,
  );
  useFokusImTeil(flaeche, 'ort', geoeffnet);
  const { ort, gesehen, isKonflikt } = werte;
  const zuLang = pruefeLaenge(ort.text, AUFTRAG_BEFEHLSFELD_MAX);

  const submit = () => {
    if (gesperrt || laeuft || zuLang || !darf) return;
    if (toKey(ort) === gesehen) return close();
    const { text, lat, lon } = ortFelder(ort);
    void send(
      `${auftragName(a)}, ${NAME} nicht geändert`,
      () =>
        berichtige(a, {
          valueOf: (x) => toKey(ortVon(x)),
          neu: toKey(ort),
          gesehen,
          // Ohne Ort leert der Server den Punkt mit.
          buildPatch: () =>
            text === null ? { ort: null } : { ort: text, ort_lat: lat, ort_lon: lon },
          describe: (x) => x.ort?.trim() || 'ohne Angabe',
        }),
      (e) =>
        e instanceof AngabeKonflikt
          ? {
              grund: konfliktText({}, e.stand.text ?? 'ohne Angabe'),
              werte: { gesehen: e.stand.wert ?? '', isKonflikt: true },
            }
          : undefined,
    );
  };
  return (
    <div ref={flaeche} role="group" aria-label={NAME} data-dran={darf || undefined}>
      <div className="ll-formular">
        <EntwurfZeile seit={seitVorher} laeuft={laeuft} onVerwerfen={close} />
        <OrtFeld
          einsatzId={einsatzId}
          name={NAME}
          etikett={`Ziel von ${auftragName(a)}`}
          wert={ort}
          onWert={(neu) => change({ ort: neu })}
          laeuft={laeuft}
          sucheGesperrt={gesperrt}
          fehler={zuLang}
        />
        {!darf && (
          <p className="ll-akte-satz">
            Der Ort lässt sich nach der ersten Quittung nicht mehr ändern.
          </p>
        )}
        {grund && (
          <p role="alert" className="ll-akte-satz ll-akte-ablehnung">
            {grund}
          </p>
        )}
        <div className="ll-akte-reihe">
          {darf && (
            <Taste haupt gesperrt={gesperrt} laeuft={laeuft} onClick={submit}>
              {isKonflikt ? 'Trotzdem übernehmen' : 'Übernehmen'}
            </Taste>
          )}
          {seitVorher === undefined && (
            <Taste laeuft={laeuft} onClick={close}>
              Abbrechen
            </Taste>
          )}
        </div>
      </div>
    </div>
  );
}
