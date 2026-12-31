import { useRef, useState } from 'react';
import { AUFTRAG_EMPFAENGER_MAX, AUFTRAG_TEXT_MAX } from '../../api/eingabegrenzen';
import type { Auftrag } from '../../api/types';
import { berichtigungAus, vorbelegungAus } from '../../auftraege/auftragBerichtigungKern';
import { alleEmpfaenger } from '../../auftraege/auftragFormularKern';
import { useFunktionsVorschlaege } from '../../fuehrung/useFunktionsVorschlaege';
import { AngabeKonflikt, Feld, konfliktText, Taste } from '../bausteine';
import { EntwurfZeile } from '../kraefte/EntwurfZeile';
import type { AuftragLage } from './auftragLage';
import { EmpfaengerFeld } from './EmpfaengerFeld';
import { pruefeLaenge } from './pruefeLaenge';
import type { AuftragSchritte } from './useAuftragSchritte';
import { useFokusImTeil, useSchreibTeil, type Geoeffnet } from './useSchreibTeil';
import { auftragName, joinNamen } from './zeilenText';

interface Eingaben {
  text: string;
  empfaenger: string[];
  extern: string;
}

const eingabenAus = (a: Auftrag): Eingaben => {
  const { werte } = vorbelegungAus(a);
  return { text: werte.text, empfaenger: werte.empfaenger, extern: werte.externBezeichnung };
};
/** Woran die Seite merkt, dass jemand anders inzwischen dasselbe geändert hat. */
const toKey = ({ text, empfaenger, extern }: Eingaben): string =>
  JSON.stringify([text.trim(), [...empfaenger].sort(), extern.trim()]);

/** Wortlaut und Empfänger in einem Formular: Sie gehören zusammen, und beide gehen nur bis zur ersten Quittung. */
export function AuftragBerichtigen({
  lage,
  berichtige,
  geoeffnet,
  onZu,
}: {
  lage: AuftragLage;
  berichtige: AuftragSchritte['berichtige'];
  geoeffnet: Geoeffnet;
  onZu: () => void;
}) {
  const { einsatzId, auftrag: a, gesperrt, laeuft } = lage;
  const flaeche = useRef<HTMLDivElement>(null);
  const [isGeprueft, setIsGeprueft] = useState(false);
  const vorschlaege = useFunktionsVorschlaege(einsatzId);
  const { werte, grund, seitVorher, change, hasEntwurf, close, send } = useSchreibTeil(
    lage,
    'berichtigen',
    { ...eingabenAus(a), suche: '', gesehen: toKey(eingabenAus(a)), isKonflikt: false },
    onZu,
  );
  useFokusImTeil(flaeche, 'berichtigen', geoeffnet);
  const { text, empfaenger, extern, suche, gesehen, isKonflikt } = werte;
  const { empfaengerAenderbar, werte: davor } = vorbelegungAus(a);
  const isExtern = davor.externBezeichnung !== '';
  const { katalog } = vorschlaege;
  const nachher = { ...davor, text, empfaenger, externBezeichnung: extern };
  const darf = a.berichtigbar;
  // Ohne Katalog ginge eine Funktion als freier Text hinaus.
  const isOhneKatalog =
    katalog.length === 0 && empfaenger.some((wert) => wert.startsWith('funktion:'));

  const textFehler = text.trim() === '' ? 'Auftrag fehlt' : pruefeLaenge(text, AUFTRAG_TEXT_MAX);
  const anFehler = !empfaengerAenderbar
    ? undefined
    : suche.trim()
      ? `„${suche.trim()}“ ist nicht gewählt`
      : alleEmpfaenger(nachher, katalog).length === 0
        ? 'Empfänger fehlt'
        : undefined;

  const submit = () => {
    if (gesperrt || laeuft || !darf || isOhneKatalog) return;
    setIsGeprueft(true);
    if (textFehler || anFehler) return;
    const neu = toKey(werte);
    if (neu === gesehen) return close();
    void send(
      `${auftragName(a)} nicht berichtigt`,
      () =>
        berichtige(a, {
          valueOf: (x) => toKey(eingabenAus(x)),
          neu,
          gesehen,
          buildPatch: (frisch) => {
            const jetzt = vorbelegungAus(frisch);
            return berichtigungAus(
              jetzt.werte,
              { ...jetzt.werte, text, empfaenger, externBezeichnung: extern },
              katalog,
              jetzt.empfaengerAenderbar,
            );
          },
          describe: (x) =>
            `„${x.auftrag_text}“ an ${joinNamen(x.empfaenger.map((e) => e.snap_anzeige))}`,
        }),
      (e) =>
        e instanceof AngabeKonflikt
          ? {
              grund: konfliktText({}, e.stand.text ?? ''),
              werte: { gesehen: e.stand.wert ?? '', isKonflikt: true },
            }
          : undefined,
    );
  };

  return (
    <div
      ref={flaeche}
      role="group"
      aria-label="Text und Empfänger berichtigen"
      data-dran={darf || undefined}
    >
      <div className="ll-formular">
        <EntwurfZeile seit={seitVorher} laeuft={laeuft} onVerwerfen={close} />
        {!darf && (
          <p className="ll-akte-satz">
            Nach der ersten Quittung lassen sich Text und Empfänger nicht mehr ändern. Der Text ist
            nicht gesendet.
          </p>
        )}
        <Feld
          name="Auftrag"
          mehrzeilig
          wert={text}
          onWert={(neu) => change({ text: neu })}
          onUebernehmen={submit}
          gesperrt={darf ? undefined : 'nur lesen'}
          laeuft={laeuft}
          fehler={isGeprueft && darf ? textFehler : undefined}
        />
        {darf && empfaengerAenderbar && (
          <EmpfaengerFeld
            einsatzId={einsatzId}
            vorschlaege={vorschlaege}
            werte={empfaenger}
            suche={suche}
            onEingabe={change}
            bisher={a.empfaenger}
            max={AUFTRAG_EMPFAENGER_MAX}
            isNurSuche
            laeuft={laeuft}
            fehler={isGeprueft ? anFehler : undefined}
          />
        )}
        {darf && empfaengerAenderbar && isExtern && (
          <Feld
            name="Externe Stelle"
            wert={extern}
            onWert={(neu) => change({ extern: neu })}
            onUebernehmen={submit}
            laeuft={laeuft}
          />
        )}
        {darf && !empfaengerAenderbar && (
          <p className="ll-akte-satz">
            Diese Empfänger lassen sich hier nicht ändern. Dafür den Auftrag aufheben und neu
            erteilen.
          </p>
        )}
        {grund && (
          <p role="alert" className="ll-akte-satz ll-akte-ablehnung">
            {grund}
          </p>
        )}
        <div className="ll-akte-reihe">
          {darf && (
            <Taste
              haupt
              gesperrt={gesperrt ?? (isOhneKatalog ? 'Funktionen laden noch' : undefined)}
              laeuft={laeuft}
              onClick={submit}
            >
              {isKonflikt ? 'Trotzdem berichtigen' : 'Berichtigen'}
            </Taste>
          )}
          {seitVorher === undefined && (
            <Taste laeuft={laeuft} onClick={close}>
              {hasEntwurf ? 'Verwerfen' : 'Abbrechen'}
            </Taste>
          )}
        </div>
      </div>
    </div>
  );
}
