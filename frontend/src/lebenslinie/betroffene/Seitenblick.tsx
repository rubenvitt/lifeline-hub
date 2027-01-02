import { use, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { registrierAnzeige } from '../../api/einsatzPerson';
import type { Person, Sichtungskategorie } from '../../api/types';
import { istAngetroffen } from '../../personen/personenBilanz';
import { goOhneDruck } from '../../routing/platzAdresse';
import { Akte, Menue, Sichtung, Taste } from '../bausteine';
import type { MenuePunkt } from '../bausteine/Menue';
import { PlatzLageContext } from '../bausteine/platzLage';
import { AkteTeil } from '../kraefte/AkteTeil';
import { AkteWert } from '../kraefte/AkteAngabe';
import { RueckwegZeile } from '../kraefte/RueckwegZeile';
import { useSchritte } from '../kraefte/SchritteContext';
import { useHasEntwurf } from '../kraefte/useEntwurf';
import { useFormular } from '../kraefte/useFormular';
import { useHandlung } from '../kraefte/useHandlung';
import { useKeepFocus } from '../kraefte/useKeepFocus';
import { betroffenWeg } from '../kraefte/useRueckwege';
import { VorbehaltZeile } from '../kraefte/VorbehaltZeile';
import { useTasten } from '../liste/useTasten';
import { BlickAbgleich } from './BlickAbgleich';
import { BlickNotiz, BlickZustand } from './BlickAngabe';
import { handlungZiel, type BlickLage } from './blickHandlung';
import { useHilfsstelle } from './BlickHilfsstelle';
import { useUebergabe, useVerbleib } from './BlickVerbleib';
import { HILFSSTELLE } from './gruppen';
import { sichtenZiel, useSichten } from './Sichten';
import type { PersonSchritte } from './usePersonSchritte';
import {
  buildKopf,
  buildPersonAngaben,
  buildTitel,
  isZustandLesbar,
  type Umfeld,
} from './zeilenText';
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

/** Was an die Stelle der Sichtung tritt. */
type Handlung = 'verbleib' | 'uebergabe' | 'hilfsstelle';

interface SeitenblickProps {
  einsatzId: number;
  /** Aus der Liste, auch ihr letzter Stand darin. */
  person: Person;
  /** Alle der Liste; `null`, solange sie nicht geladen ist. */
  personen: readonly Person[] | null;
  umfeld: Umfeld;
  lage: BlickLage;
  schritte: PersonSchritte;
  /** „SK I vorgemerkt, Notiz vorgemerkt“. */
  vorgemerkt: string | null;
  /** Welche Sichtungen davon noch unterwegs sind. */
  vorgemerkteSichtungen: readonly Sichtungskategorie[];
  /** Wer die vermisste Person sein kann; `null`, wo es nichts abzugleichen gibt. */
  gefundene: readonly Person[] | null;
  /** Setzt die Person auf der Karte; `grund`, wenn das Modul gesperrt ist. */
  karte: { onOeffnen: () => void; gesperrt?: string };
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
 *
 * Zuerst steht die Sichtung. Eine Handlung tritt an ihre Stelle und bekommt den Fuß, bis sie eingetragen ist
 * oder jemand zurückgeht; die Wahl der Sichtung wartet so lange.
 */
export function Seitenblick({
  einsatzId,
  person: p,
  personen,
  umfeld,
  lage,
  schritte,
  vorgemerkt,
  vorgemerkteSichtungen,
  gefundene,
  karte,
  onAkte,
  onBlaettern,
  onFertig,
}: SeitenblickProps) {
  const { isStatt, isHandy = false, onSchliessen } = use(PlatzLageContext);
  const nr = registrierAnzeige(p.registrier_nr);
  const { wege } = useSchritte();
  const { flaeche, senden, beginSenden, meldeErfolg } = useFormular({
    ziel: sichtenZiel(einsatzId, p.id),
    hasFehler: false,
  });
  const handlung = useHandlung(wege, senden);

  const [offene, setOffene] = useState<Handlung | null>(null);
  const [isAbgleich, setIsAbgleich] = useState(false);
  // Wird sie gefunden, geht der Dialog weg und kommt nicht von selbst wieder.
  if (isAbgleich && !gefundene) setIsAbgleich(false);
  // Eine begonnene Angabe hält ihn über das Schließen hinaus: Auch dann beginnt er mit der Sichtung.
  useLayoutEffect(() => setOffene(null), []);
  /** `null`, sobald er nicht mehr im Bild ist, gleich ob geschlossen oder nur verborgen. */
  const imBild = useRef<{ close?: () => void } | null>(null);
  useLayoutEffect(() => {
    imBild.current = { close: isStatt ? onSchliessen : undefined };
    return () => {
      imBild.current = null;
    };
  });
  const handleEnde = (isGelungen: boolean) => {
    onFertig();
    if (!isGelungen) return;
    setOffene(null);
    // An Stelle der Liste führt jeder Schritt dorthin zurück, sonst wäre es ein Griff mehr als früher. Kommt
    // die Antwort erst, wenn schon jemand anders offen ist, bleibt der.
    const close = imBild.current?.close;
    if (close) goOhneDruck(close);
  };

  const weg = betroffenWeg(p.id);
  const vorbehalt = wege.vorbehalt(weg);
  const isNotiz = useHasEntwurf(handlungZiel(einsatzId, p.id, 'notiz'));
  const isVerbleibBegonnen = useHasEntwurf(handlungZiel(einsatzId, p.id, 'verbleib'));
  const gemeinsam = { einsatzId, person: p, lage, schritte, handlung, onEnde: handleEnde };
  const uhsName =
    p.aktuelle_uhs_id == null ? null : (umfeld.uhsName(p.aktuelle_uhs_id) ?? `der ${HILFSSTELLE}`);
  const sichten = useSichten({
    ...gemeinsam,
    eigene: vorgemerkteSichtungen,
    verlaesst: [
      uhsName,
      p.aktuelle_verbleib_art === 'notunterkunft' &&
        p.aktuelle_verbleib_betreuungsstelle_id != null &&
        'der Betreuungsstelle',
    ]
      .filter(Boolean)
      .join(' und '),
    zeit: umfeld.zeit,
    stelle: [
      offene,
      lage.isLadend,
      isNotiz,
      p.aktuelle_uhs_id,
      p.versorgung,
      wege.get(weg)?.text,
      wege.ungewiss(weg),
      vorbehalt?.text,
    ].join(' '),
  });
  const { riegel } = sichten;
  const teile = {
    verbleib: useVerbleib({
      ...gemeinsam,
      riegel,
      isOffen: offene === 'verbleib',
      uhsName,
    }),
    uebergabe: useUebergabe({ ...gemeinsam, riegel, isOffen: offene === 'uebergabe' }),
    hilfsstelle: useHilfsstelle({
      ...gemeinsam,
      riegel,
      isOffen: offene === 'hilfsstelle',
      personen,
    }),
  };
  // Fällt das Recht oder die Person weg, steht der Grund an der Stelle der Sichtung. Das Begonnene bleibt.
  const offen = lage.sperre ? null : offene;

  const press = (tu: () => void) => () => {
    if (!riegel.gesperrt()) tu();
  };
  const openAkte = press(onAkte);
  const focusInhalt = () =>
    flaeche.current?.closest<HTMLElement>('.ll-akte')?.focus({ preventScroll: true });
  const open = (neu: Handlung | null) =>
    press(() => {
      setOffene(neu);
      focusInhalt();
    });
  const zeige = useRef(offen);
  useEffect(() => {
    if (zeige.current === offen) return;
    zeige.current = offen;
    flaeche.current?.scrollIntoView?.({ block: 'start' });
  }, [offen, flaeche]);
  const laeuft = handlung.laeuftAn([weg]);
  useKeepFocus(laeuft, focusInhalt);

  const trageAus = async () => {
    const isGelungen = await handlung.run({
      vorgang: 'austragen',
      sachen: [weg],
      betrifft: () => [weg],
      send: () => schritte.trageAus(p, uhsName!),
      scheitert: `${nr} nicht ausgetragen`,
    });
    handleEnde(isGelungen);
  };

  useTasten(
    TASTEN,
    () => flaeche.current?.closest('.ll-akte'),
    (taste) => {
      // Mitten in einer Handlung führt keine heraus, schon gar nicht in die protokollierte Akte.
      if (offen) return false;
      const kategorie = KATEGORIE[taste];
      if (kategorie) return sichten.chooseMitTaste(kategorie);
      if (taste === 'enter') {
        openAkte();
        return true;
      }
      onBlaettern(taste === 'arrowdown' ? 1 : -1);
      return true;
    },
  );

  /** Solange der Dialog des Abgleichs offen ist, steht dessen Ablehnung in ihm. */
  const isHierZuSagen = (grund: string) => !isAbgleich || grund !== handlung.grundVon('abgleich');
  const darf = !lage.sperre && !lage.isLadend;
  const mehr: MenuePunkt[] = [
    ...(darf
      ? [
          {
            text: 'Auf Lagekarte verorten',
            onWahl: karte.onOeffnen,
            gesperrt: lage.direktSperre ?? karte.gesperrt,
          },
        ]
      : []),
    ...(gefundene
      ? [
          {
            text: 'Abgleich vorschlagen',
            onWahl: () => setIsAbgleich(true),
            gesperrt: lage.direktSperre,
          },
        ]
      : []),
  ];

  const renderVerbleibTasten = () => (
    <>
      <div className="ll-blick-tasten">
        {p.versorgung === 'unterwegs' && (
          <Taste laeuft={laeuft} onClick={open('uebergabe')}>
            Übergabe quittieren
          </Taste>
        )}
        <Taste laeuft={laeuft} onClick={open('verbleib')}>
          Verbleib erfassen{isVerbleibBegonnen && ', angefangen'}
        </Taste>
        <Taste gesperrt={lage.uhsSperre} laeuft={laeuft} onClick={open('hilfsstelle')}>
          {uhsName ? 'Verlegen' : 'In Hilfsstelle aufnehmen'}
        </Taste>
        {uhsName && (
          <Taste gesperrt={lage.uhsSperre} laeuft={laeuft} onClick={press(() => void trageAus())}>
            Austragen
          </Taste>
        )}
      </div>
      {uhsName && !lage.uhsSperre && (
        <p className="ll-akte-satz ll-akte-neben">Austragen gilt sofort und kommt ins Tagebuch.</p>
      )}
      <RueckwegZeile
        wege={wege}
        eintrag={weg}
        onSenden={senden}
        onUeberholt={(vorgang) => {
          beginSenden(vorgang);
          meldeErfolg(vorgang);
        }}
        gesperrt={lage.uhsSperre}
        onVerlust={focusInhalt}
      />
      <VorbehaltZeile
        vorbehalt={vorbehalt}
        onZu={() => wege.closeVorbehalt(weg)}
        onVerlust={focusInhalt}
      />
    </>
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
      mehr={mehr}
      fuss={
        <>
          {[...new Set(handlung.gruende)].filter(isHierZuSagen).map((grund) => (
            <p key={grund} role="alert" className="ll-akte-folge ll-akte-ablehnung">
              {grund}
            </p>
          ))}
          {offen ? teile[offen].fuss : sichten.fuss}
          <div className="ll-seitenblick-akte">
            <Taste onClick={openAkte}>Akte öffnen</Taste>
            <span>wird protokolliert</span>
            {!isHandy && mehr.length > 0 && <Menue punkte={mehr} />}
          </div>
        </>
      }
    >
      <div ref={flaeche} className="ll-seitenblick">
        {offen ? (
          <div className="ll-blick-handlung">
            <div>
              <Taste onClick={open(null)}>Zurück zum Sichten</Taste>
            </div>
            {teile[offen].inhalt}
          </div>
        ) : (
          <>
            {sichten.inhalt}
            <div className="ll-akte-teil">
              {buildPersonAngaben(p, umfeld).map(({ name, wert }) => (
                <div key={name} className="ll-blick-angabe">
                  {name === 'Zustand' && darf && isZustandLesbar(p) ? (
                    <BlickZustand
                      person={p}
                      anzeige={wert}
                      lage={lage}
                      schritte={schritte}
                      onSenden={senden}
                    />
                  ) : (
                    <AkteWert name={name}>{wert}</AkteWert>
                  )}
                  {name === 'Verbleib' && darf && renderVerbleibTasten()}
                </div>
              ))}
              {darf && <BlickNotiz {...gemeinsam} isNachrangig={sichten.isGewaehlt} />}
            </div>
            <AkteTeil titel="In der Akte">
              {darf && (
                <div className="ll-blick-tasten">
                  {['Maßnahme', 'Verletzung', 'Transport'].map((was) => (
                    <Taste key={was} onClick={openAkte}>
                      {was}
                    </Taste>
                  ))}
                </div>
              )}
              <p className="ll-akte-satz ll-akte-neben">
                {darf && 'Jede öffnet die Akte, das wird protokolliert. '}
                Adresse, Melder, Verlauf und Maßnahmen stehen in der Akte.
              </p>
            </AkteTeil>
          </>
        )}
      </div>
      {isAbgleich && gefundene && (
        <BlickAbgleich
          vermisst={p}
          gefundene={gefundene}
          schritte={schritte}
          handlung={handlung}
          onZu={() => setIsAbgleich(false)}
        />
      )}
    </Akte>
  );
}
