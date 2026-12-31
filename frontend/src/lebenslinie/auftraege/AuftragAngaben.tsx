import { lazy, Suspense, useState } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { deuteZeit, GRUND } from '../../anzeige/zeitParser';
import { AUFTRAG_BEFEHLSFELD_MAX } from '../../api/eingabegrenzen';
import type { Auftrag, AuftragPatch, AuftragPrioritaet } from '../../api/types';
import { READ_LABEL, READ_ORDER, type SchemaFeld } from '../../auftraege/auftragsschemaKern';
import { PRIO_META } from '../../kommunikation/phase';
import { serverJetzt } from '../../offline/serveruhr';
import { lagekartePfad } from '../../routing/deeplinks';
import { Angabe, Klappe, Verweis } from '../bausteine';
import { AkteWert } from '../kraefte/AkteAngabe';
import { AkteTeil } from '../kraefte/AkteTeil';
import { useHasEntwurf } from '../kraefte/useEntwurf';
import { auftragWeg } from '../kraefte/useRueckwege';
import { teilZiel, type AuftragLage } from './auftragLage';
import { AuftragOrt } from './AuftragOrt';
import { pruefeLaenge } from './pruefeLaenge';
import type { AuftragSchritte } from './useAuftragSchritte';
import { auftragName } from './zeilenText';

/** Karte und Bibliothek dazu kommen erst mit einem Auftrag, der einen Punkt hat. */
const Kartenausschnitt = lazy(() =>
  import('../../anzeige/Kartenausschnitt').then((m) => ({ default: m.Kartenausschnitt })),
);
const KARTE_HOEHE = 160;

interface TeilProps {
  lage: AuftragLage;
  berichtige: AuftragSchritte['berichtige'];
}

/** Eine Angabe des Auftrags, änderbar am Wort. Sie schickt nur sich selbst. */
function AuftragAngabe({
  lage: { auftrag: a, gesperrt, laeuft, wege, senden },
  berichtige,
  name,
  darf,
  valueOf,
  toWert = (neu) => neu,
  buildPatch,
  leer,
  pruefe,
  hinweis,
  optionen,
  onOffen,
}: TeilProps & {
  name: string;
  /** Der Server nimmt sie jetzt an, und die Person darf es. */
  darf: boolean;
  valueOf: (a: Auftrag) => string | null;
  /** Wie das Getippte danach dasteht. */
  toWert?: (neu: string | null) => string | null;
  buildPatch: (neu: string | null) => AuftragPatch;
  /** Was dasteht, solange nichts eingetragen ist. */
  leer?: string;
  pruefe?: (neu: string | null) => string | undefined;
  hinweis?: string;
  optionen?: readonly { wert: string; text: string }[];
  onOffen?: (isOffen: boolean) => void;
}) {
  // Erst beim Ändern: Unter jeder geschlossenen Zeile stünde sonst derselbe Satz.
  const [isOffen, setIsOffen] = useState(false);
  const wert = valueOf(a);
  // Quittiert jemand, während sie offen ist, bleibt sie mit dem Getippten stehen.
  if (!darf && !isOffen) {
    const text = optionen?.find((o) => o.wert === wert)?.text ?? wert ?? leer;
    return text === undefined ? null : <AkteWert name={name}>{text}</AkteWert>;
  }
  return (
    <Angabe
      name={name}
      wert={wert}
      anzeige={wert === null ? leer : undefined}
      optionen={optionen}
      gesperrt={darf ? gesperrt : 'nicht mehr änderbar'}
      laeuft={laeuft}
      hinweis={isOffen ? hinweis : undefined}
      pruefe={pruefe}
      onOffen={(offen) => {
        setIsOffen(offen);
        onOffen?.(offen);
      }}
      onUebernehmen={(neu, gesehen) =>
        senden({
          vorgang: `angabe-${name}`,
          send: () =>
            wege.track([auftragWeg(a.id)], () =>
              berichtige(a, {
                valueOf,
                neu: toWert(neu),
                gesehen,
                buildPatch: () => buildPatch(neu),
              }),
            ),
          ablehnung: (grund) => `${auftragName(a)}, ${name}: ${grund}`,
        })
      }
    />
  );
}

/** Bis wann er zu quittieren und bis wann er zu erledigen ist. Beide gehen auch noch nach der Quittung. */
export function AuftragFristen({ lage, berichtige }: TeilProps) {
  const { auftrag: a, zeit } = lage;
  const { konventionen } = useAnzeigeKonventionen();
  const read = (text: string | null) =>
    deuteZeit(text ?? '', {
      zone: konventionen.zeitzone,
      jetzt: serverJetzt(),
      art: 'frist',
    });
  const toUtc = (text: string | null): string | null => {
    const deutung = read(text);
    return deutung.ok && deutung.zeitpunkt ? alsBackendZeit(deutung.zeitpunkt) : null;
  };
  const renderFrist = (name: string, feld: 'frist_at' | 'erledigungsfrist_at') => (
    <AuftragAngabe
      lage={lage}
      berichtige={berichtige}
      name={name}
      darf={lage.darf && (a.berichtigbar || a.fristen_aenderbar)}
      valueOf={(x) => (x[feld] ? zeit(x[feld]) : null)}
      toWert={(neu) => {
        const utc = toUtc(neu);
        return utc && zeit(utc);
      }}
      buildPatch={(neu) => ({ [feld]: toUtc(neu) })}
      leer="ohne Frist"
      pruefe={(neu) => {
        const deutung = read(neu);
        if (deutung.ok) return undefined;
        return deutung.grund === GRUND.unlesbar
          ? 'Zeit nicht lesbar. Beispiel: 1405'
          : `Zeit gilt nicht: ${deutung.grund}`;
      }}
      hinweis="Zum Beispiel 1405, 141405 oder +30."
    />
  );
  return (
    <AkteTeil titel="Fristen">
      {renderFrist('Quittieren bis', 'frist_at')}
      {renderFrist('Erledigen bis', 'erledigungsfrist_at')}
    </AkteTeil>
  );
}

/** Was jeder Auftrag nennen sollte: Sie stehen offen da, auch leer. */
const IMMER: readonly SchemaFeld[] = ['mittel', 'ort'];
type Platz = 'offen' | 'weitere';
const isGesetzt = (a: Auftrag, feld: SchemaFeld) => !!a[feld]?.trim();

/** Wie dringend er ist, womit, wo und wie er auszuführen ist. Änderbar nur bis zur ersten Quittung. */
export function AuftragAngaben({
  lage,
  berichtige,
  isKarteFrei,
}: TeilProps & {
  /** Darf die Person die Lagekarte lesen? */
  isKarteFrei: boolean;
}) {
  const { auftrag: a, einsatzId } = lage;
  const darf = lage.darf && a.berichtigbar;
  const hasOrtEntwurf = useHasEntwurf(teilZiel(einsatzId, a.id, 'ort'));
  /** Wo steht, was gerade jemand ändert: Es bleibt dort, bis es fertig ist, sonst ginge das Getippte mit. */
  const [inArbeit, setInArbeit] = useState<ReadonlyMap<SchemaFeld, Platz>>(new Map());
  const platzVon = (feld: SchemaFeld): Platz | null => {
    const jetzt = inArbeit.get(feld);
    if (jetzt) return jetzt;
    if (isGesetzt(a, feld) || (feld === 'ort' && hasOrtEntwurf)) return 'offen';
    if (!darf) return null;
    return IMMER.includes(feld) ? 'offen' : 'weitere';
  };
  const offen = READ_ORDER.filter((feld) => platzVon(feld) === 'offen');
  const weitere = READ_ORDER.filter((feld) => platzVon(feld) === 'weitere');
  const punkt = a.ort_lat != null && a.ort_lon != null ? { lat: a.ort_lat, lon: a.ort_lon } : null;
  if (offen.length + weitere.length === 0 && !punkt) return null;

  const renderFeld = (feld: SchemaFeld) =>
    feld === 'ort' ? (
      <AuftragOrt key={feld} lage={lage} berichtige={berichtige} darf={darf} />
    ) : (
      <AuftragAngabe
        key={feld}
        lage={lage}
        berichtige={berichtige}
        name={READ_LABEL[feld]}
        darf={darf}
        valueOf={(x) => (isGesetzt(x, feld) ? x[feld]! : null)}
        buildPatch={(neu) => ({ [feld]: neu })}
        pruefe={(neu) => pruefeLaenge(neu, AUFTRAG_BEFEHLSFELD_MAX)}
        onOffen={(isOffen) => {
          const platz = platzVon(feld);
          setInArbeit((alt) => {
            const neu = new Map(alt);
            if (isOffen && platz) neu.set(feld, platz);
            else neu.delete(feld);
            return neu;
          });
        }}
      />
    );
  return (
    <AkteTeil titel="Angaben">
      {darf && (
        <AuftragAngabe
          lage={lage}
          berichtige={berichtige}
          name="Dringlichkeit"
          darf
          valueOf={(x) => x.prioritaet}
          buildPatch={(neu) => ({ prioritaet: neu as AuftragPrioritaet })}
          optionen={Object.entries(PRIO_META).map(([wert, { label }]) => ({ wert, text: label }))}
          hinweis="Gilt sofort. Zurück geht es nur mit einer neuen Wahl."
        />
      )}
      {offen.map(renderFeld)}
      {punkt && isKarteFrei && (
        <div className="ll-auftrag-karte">
          <Suspense fallback={<div className="ll-auftrag-karte-platz" />}>
            <Kartenausschnitt
              punkt={punkt}
              etikett={`Ziel von ${auftragName(a)}`}
              hoehe={KARTE_HOEHE}
            />
          </Suspense>
          <Verweis ziel={lagekartePfad(einsatzId, { zentrum: punkt })}>
            Auf der Lagekarte zeigen
          </Verweis>
        </div>
      )}
      {weitere.length > 0 && <Klappe titel="Weitere Angaben">{weitere.map(renderFeld)}</Klappe>}
    </AkteTeil>
  );
}
