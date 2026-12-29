import dayjs from 'dayjs';
import { useRef, useState } from 'react';
import type { AbrufZustand } from '../../api/abrufZustand';
import { fehlerText } from '../../api/client';
import type { Nachforderung } from '../../api/types';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { useMinutenTakt } from '../../components/useMinutenTakt';
import { istErwartet } from '../../kraefte/erwartet';
import { useMaterialOrtKontext } from '../../kraefte/MaterialOrtAngabe';
import { buildOrtOptions } from '../../kraefte/materialOrtWahl';
import { ART_OPTIONEN } from '../../kraefte/materialPosten';
import {
  bereinigeZeilen,
  bestehendeEinheit,
  checkEinheiten,
  restAnzahl,
} from '../../nachforderungen/einheitUebernahme';
import {
  ALS_LABEL,
  ALS_REIHE,
  alsFehlt,
  alsSperre,
  eintreffenBody,
  eintreffenVorbelegung,
  type EintreffenWerte,
} from '../../nachforderungen/eintreffen';
import { nachforderungKurzname } from '../../nachforderungen/nachforderungName';
import { useEintreffenKontext, useEintreffenMelden } from '../../nachforderungen/useEintreffen';
import { verbleibOptionen } from '../../nachforderungen/verbleib';
import { kraefteuebersichtPfad } from '../../routing/deeplinks';
import {
  Akte,
  Feld,
  Klappe,
  Taste,
  useAkteEntwurf,
  useQuittung,
  Wahl,
  Zustandszeile,
} from '../bausteine';
import { EntwurfZeile } from './EntwurfZeile';
import { eintreffenFolge } from './folge';
import {
  FormularFolgen,
  FormularFuss,
  FormularMeldung,
  kurzText,
  useIsFussKnapp,
} from './FormularFuss';
import { unbekanntText } from './kraefteText';
import { useEntwurf } from './useEntwurf';
import { useFormular } from './useFormular';
import { useLetzterStand } from './useLetzterStand';
import { wahlOptionen } from './wahlOptionen';
import { ENDGUELTIG } from './zuordnen';

interface EintreffenAkteProps {
  einsatzId: number;
  /** Fehlt, solange die Nachforderungen laden, und wenn es sie nicht mehr gibt. */
  nachforderung: Nachforderung | undefined;
  zustand: AbrufZustand;
  gesperrt?: string;
  /** Der neue Stand ist geladen: die erste Einheit, die damit kam, `null`, wenn es keine war. */
  onEingetroffen?: (einheitId: number | null) => void;
}

const ZUSTAND = { laden: 'laedt', fehler: 'nichtGeladen', gesperrt: 'keineFreigabe' } as const;

/** Das Eintreffen einer Nachforderung eintragen, im Seitenplatz neben der Tafel. */
export function EintreffenAkte({ nachforderung, zustand, gesperrt, ...rest }: EintreffenAkteProps) {
  const { ding, fehlt } = useLetzterStand(
    nachforderung && istErwartet(nachforderung) ? nachforderung : undefined,
  );
  const isEingetragen = nachforderung?.status === 'eingetroffen';
  if (ding)
    return (
      <EintreffenFormular
        nachforderung={ding}
        gesperrt={
          !fehlt
            ? gesperrt
            : isEingetragen
              ? 'schon eingetragen'
              : zustand === 'daten'
                ? 'wird nicht mehr erwartet'
                : unbekanntText('Nachforderungen', zustand)
        }
        {...rest}
      />
    );
  return (
    <Akte titel={nachforderung ? titelVon(nachforderung) : 'Eintreffen'} kopf={null} fuss={null}>
      {nachforderung || zustand === 'daten' ? (
        <p className="ll-akte-satz">
          {!nachforderung
            ? 'Diese Nachforderung gibt es nicht mehr.'
            : isEingetragen
              ? 'Das Eintreffen ist schon eingetragen.'
              : 'Diese Nachforderung wird nicht erwartet.'}
        </p>
      ) : (
        <Zustandszeile zustand={ZUSTAND[zustand]} text="Nachforderungen" />
      )}
    </Akte>
  );
}

const titelVon = (n: Nachforderung) => `Eintreffen: ${nachforderungKurzname(n)}`;

/** Was jemand geändert hat. Das Übrige folgt der Vorbelegung, auch wenn sie erst danach lädt. */
type Getippt = Partial<Omit<EintreffenWerte, 'einheiten' | 'menge'>> & {
  /** Je Zeile eine, auch mit Komma getrennt. */
  einheiten?: string;
  menge?: string;
};
const UNVERAENDERT: Getippt = {};

function EintreffenFormular({
  einsatzId,
  nachforderung: n,
  gesperrt,
  onEingetroffen,
}: Omit<EintreffenAkteProps, 'nachforderung' | 'zustand'> & { nachforderung: Nachforderung }) {
  const melde = useQuittung();
  const { begin } = useAkteEntwurf();
  const { konventionen } = useAnzeigeKonventionen();
  const jetzt = dayjs(useMinutenTakt());
  const { kontext, isBereit } = useEintreffenKontext(einsatzId, true);
  const { quellen } = useMaterialOrtKontext(einsatzId, true).kontext;
  const isFussKnapp = useIsFussKnapp();

  const ziel = `${kraefteuebersichtPfad(einsatzId)}?eintreffen=${n.id}`;
  const entwurf = useEntwurf<Getippt>(ziel, UNVERAENDERT);
  const getippt = entwurf.werte;
  const [fehlt, setFehlt] = useState<{ feld: 'einheiten' | 'menge'; grund: string } | null>(null);
  /** Hält auch zwischen zwei Drücken vor dem nächsten Bild. */
  const unterwegs = useRef(false);
  const { flaeche, beginSenden, meldeErfolg, meldeAblehnung, track, isUnterwegs, isEbenGeoeffnet } =
    useFormular({
      ziel,
      hasFehler: fehlt !== null,
    });

  const mutation = useEintreffenMelden(einsatzId, {
    onGemeldet: () => {
      meldeErfolg();
      melde({ text: `Eintreffen eingetragen: ${nachforderungKurzname(n)}` });
      entwurf.verwerfen();
    },
    onGeladen: (neu) =>
      onEingetroffen?.(neu.einheit_ids.find((id) => !n.einheit_ids.includes(id)) ?? null),
  });

  const change = (neu: Getippt) => {
    entwurf.change(neu);
    setFehlt(null);
  };

  const vorbelegt = eintreffenVorbelegung(n, kontext);
  const einheitenText = getippt.einheiten ?? vorbelegt.einheiten.join('\n');
  const mengeText = getippt.menge ?? String(vorbelegt.menge);
  const werte: EintreffenWerte = {
    ...vorbelegt,
    ...getippt,
    einheiten: einheitenText.split(/[\n,]/),
    menge: Number(mengeText),
  };
  const einheiten = bereinigeZeilen(werte.einheiten);
  const verknuepft = einheiten.filter((z) => bestehendeEinheit(z, kontext.einheiten) !== null);
  const isGeraet = werte.art === 'geraet';

  const submit = async () => {
    if (unterwegs.current || isUnterwegs || gesperrt || !isBereit || isEbenGeoeffnet()) return;
    if (werte.als == null) return;
    if (werte.als === 'einheiten') {
      const grund = checkEinheiten(werte.einheiten, restAnzahl(n));
      if (grund) return setFehlt({ feld: 'einheiten', grund });
    }
    if (werte.als === 'material' && !isGeraet && !/^\s*[1-9]\d*\s*$/.test(mengeText))
      return setFehlt({ feld: 'menge', grund: 'Menge ist eine ganze Zahl ab 1' });
    setFehlt(null);
    // Unverändert vorbelegt hat noch kein Feld eine Eingabe gemeldet: Geschlossen verließe die Akte den
    // Baum samt ihrer Sperre, und wieder geöffnet ginge dasselbe noch einmal hinaus.
    begin();
    unterwegs.current = true;
    beginSenden();
    entwurf.reject(null);
    try {
      const eingabe = eintreffenBody(werte, kontext.einheiten);
      await track(() => mutation.mutateAsync({ id: n.id, eingabe }));
    } catch (e) {
      entwurf.reject(`Nicht eingetragen: ${fehlerText(e)}`);
      meldeAblehnung(`${titelVon(n)} nicht eingetragen: ${fehlerText(e)}`);
    } finally {
      unterwegs.current = false;
    }
  };

  const typen = [
    { value: null, label: 'ohne Typ' },
    ...kontext.typen.map((t) => ({ value: t.id, label: t.label })),
  ];
  const verbleibe = verbleibOptionen(
    kontext.raeume,
    kontext.abschnitte,
    kontext.raeumeFrei,
    kontext.abschnitteFrei,
  );
  /** Auch aus einem früheren Formular: Es ist derselbe Entwurf, und mit der Antwort endet er. */
  const laeuft = mutation.isPending || isUnterwegs;
  const ablehnung = entwurf.grund;
  const meldung = ablehnung ? kurzText(ablehnung) : fehlt?.grund;
  const folge =
    isBereit && werte.als != null
      ? `${eintreffenFolge({
          als: werte.als,
          einheiten: einheiten.length,
          zeit: zeitKurz(jetzt, konventionen, jetzt),
        })}. ${ENDGUELTIG}`
      : null;
  const kopf = [
    n.bezeichnung?.trim(),
    n.eintreffen_erwartet_at && `erwartet ${zeitKurz(n.eintreffen_erwartet_at, konventionen)}`,
  ].filter(Boolean);
  return (
    <Akte
      titel={titelVon(n)}
      kopf={kopf.join(', ')}
      fuss={
        <FormularFuss flaeche={flaeche} meldung={meldung} folge={folge}>
          <Taste
            haupt
            gesperrt={
              laeuft
                ? undefined
                : (gesperrt ??
                  (isBereit ? (alsFehlt(werte.als) ?? undefined) : 'Freigaben laden noch'))
            }
            laeuft={laeuft}
            laeuftText="Wird gespeichert"
            kuerzel="Strg+Enter"
            onClick={() => void submit()}
          >
            Eintreffen eintragen
          </Taste>
        </FormularFuss>
      }
    >
      {isBereit && (
        <div ref={flaeche} className="ll-formular">
          <FormularMeldung ablehnung={ablehnung} />
          <EntwurfZeile
            seit={entwurf.seitVorher}
            laeuft={laeuft}
            onVerwerfen={() => entwurf.verwerfen()}
          />
          <Wahl
            name="Als"
            wert={werte.als}
            optionen={ALS_REIHE.map((als) => ({
              wert: als,
              text: ALS_LABEL[als],
              gesperrt: alsSperre(als, n, kontext) ?? undefined,
            }))}
            laeuft={laeuft}
            onWahl={(als) => change({ als })}
          />
          {werte.als === 'einheiten' && (
            <>
              <Feld
                name="Einheiten, je Zeile eine"
                mehrzeilig
                wert={einheitenText}
                onWert={(neu) => change({ einheiten: neu })}
                onUebernehmen={() => void submit()}
                laeuft={laeuft}
                fehler={fehlt?.feld === 'einheiten' ? fehlt.grund : undefined}
                grundImFuss={meldung === fehlt?.grund}
              />
              {verknuepft.length > 0 && (
                <p className="ll-akte-satz">
                  Schon im Einsatz, wird verknüpft: {verknuepft.join(', ')}
                </p>
              )}
              <Auswahl
                titel="Verbleib"
                name="Eingeteilt in"
                optionen={verbleibe}
                wert={werte.verbleib}
                laeuft={laeuft}
                onWahl={(verbleib) => change({ verbleib })}
              />
              <Auswahl
                titel="Typ"
                name="Einheitstyp"
                optionen={typen}
                wert={werte.typ_id}
                laeuft={laeuft}
                onWahl={(typ_id) => change({ typ_id })}
              />
            </>
          )}
          {werte.als === 'material' && (
            <>
              <Wahl
                name="Art"
                wert={werte.art}
                optionen={ART_OPTIONEN.map(({ wert, label }) => ({ wert, text: label }))}
                laeuft={laeuft}
                onWahl={(art) => change({ art })}
              />
              {isGeraet ? (
                <p className="ll-akte-satz">Menge 1. Ein Gerät steht je Stück im Einsatz.</p>
              ) : (
                <Feld
                  name="Menge"
                  art="zahl"
                  wert={mengeText}
                  onWert={(menge) => change({ menge })}
                  onUebernehmen={() => void submit()}
                  laeuft={laeuft}
                  fehler={fehlt?.feld === 'menge' ? fehlt.grund : undefined}
                  grundImFuss={meldung === fehlt?.grund}
                />
              )}
              <Auswahl
                titel="Ort"
                name="Liegt bei"
                optionen={buildOrtOptions(quellen)}
                wert={werte.ort}
                laeuft={laeuft}
                onWahl={(ort) => change({ ort })}
              />
            </>
          )}
          {isFussKnapp && meldung && folge && (
            <FormularFolgen titel="Was daraus wird" saetze={[folge]} />
          )}
        </div>
      )}
    </Akte>
  );
}

/** Eine Wahl, deren Möglichkeiten zu viele sind, um offen dazustehen. Der Stand steht am Titel. */
function Auswahl<T>({
  titel,
  name,
  optionen,
  wert,
  laeuft,
  onWahl,
}: {
  titel: string;
  name: string;
  optionen: Parameters<typeof wahlOptionen<T>>[0];
  wert: T;
  laeuft: boolean;
  onWahl: (wert: T) => void;
}) {
  const liste = wahlOptionen(optionen);
  return (
    <Klappe titel={titel} zusatz={liste.find((o) => o.wert === wert)?.text}>
      <Wahl name={name} wert={wert} optionen={liste} laeuft={laeuft} onWahl={onWahl} />
    </Klappe>
  );
}
