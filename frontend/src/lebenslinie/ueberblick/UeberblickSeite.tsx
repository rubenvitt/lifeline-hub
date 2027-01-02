import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { useUhr } from '../../abloesung/useUhr';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { istSprungGesperrt, KEINE_BERECHTIGUNG } from '../../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../../einsatz/schreibrecht';
import { useModulWahl } from '../../einsatz/useModulWahl';
import { markenPfad, type Marke } from '../../fuehrung/naechsteMarken';
import { datenstandAufServeruhr } from '../../offline/serveruhr';
import { useOhneVerbindung } from '../../offline/verbindung';
import {
  sichtAusUrl,
  VORGANGS_SICHT_PARAM,
  type VorgangsSicht,
} from '../../pages/fuehrung/offeneVorgaenge';
import type { StartPunkt } from '../../pages/fuehrung/startliste';
import {
  isStartlisteAusgeblendet,
  saveStartlisteAusgeblendet,
} from '../../pages/fuehrung/startlisteSpeicher';
import { ueberblickRechteText } from '../../pages/fuehrung/ueberblickDaten';
import { einsatzModulPfad, lageberichtePfad } from '../../routing/deeplinks';
import { Zeile } from '../auftraege/AuftragZeile';
import { satz, type ZeilenStand } from '../auftraege/zeilenText';
import { Seite, Taste, Zustandszeile } from '../bausteine';
import { GehalteneZeilen } from '../liste/GehalteneZeilen';
import { AlterStand } from '../liste/ListenStand';
import type { HalteGruppe, HalteZeile } from '../liste/useGehalteneZeilen';
import { LageSpalte } from './LageSpalte';
import type { Sache } from './sachen';
import { SichtWahl, ueberblickAngaben } from './UeberblickGerippe';
import { useSachen } from './useSachen';
import { useSacheTasten } from './useSacheTasten';
import { getZiel } from './ziel';
import '../liste/Listenseite.css';
import './Ueberblick.css';

/** So viele gelbe und farblose Zeilen stehen gleich da. Rot steht immer ganz da. */
const OFFEN_MAX = 7;
const TERMINE_MAX = 4;
/** So lange wartet Rotes auf den Rest. Meist ist dann alles da, und die Folge stimmt von Anfang an. */
const GEDULD_MS = 1000;
/** Das Wort zum Zeichen, wo der Satz den Zustand schon sagt. */
const WORT = { handeln: 'jetzt handeln', beachten: 'beachten', ruhig: '' } as const;
const TON = { alarm: 'handeln', achtung: 'beachten', neutral: 'ruhig' } as const;

function sortVorab(offen: readonly Sache[], vorab: readonly string[]): Sache[] {
  const readStelle = ({ key, stand }: Sache) => {
    if (stand !== 'handeln') return Infinity;
    const i = vorab.indexOf(key);
    return i < 0 ? vorab.length : i;
  };
  const stellen = new Map(offen.map((s) => [s, readStelle(s)]));
  return [...offen].sort((a, b) => {
    const [x, y] = [stellen.get(a)!, stellen.get(b)!];
    return x === y ? 0 : x - y;
  });
}

/** Was jetzt jemand tun muss, und ob sich schon jemand kümmert. */
export default function UeberblickSeite() {
  const einsatzId = Number(useParams().id);
  return <Ueberblick key={einsatzId} einsatzId={einsatzId} />;
}

function Ueberblick({ einsatzId }: { einsatzId: number }) {
  const { waehle } = useModulWahl();
  const { konventionen } = useAnzeigeKonventionen();
  const jetzt = useUhr();
  const zeit = useCallback(
    (utc: string) => zeitKurz(utc, konventionen, jetzt),
    [konventionen, jetzt],
  );
  const isOhneNetz = useOhneVerbindung();
  const [suche, setSuche] = useSearchParams();
  const sicht = sichtAusUrl(suche.get(VORGANGS_SICHT_PARAM));
  const changeSicht = (neu: VorgangsSicht) =>
    setSuche(
      (alt) => {
        const naechste = new URLSearchParams(alt);
        if (neu === 'meine') naechste.set(VORGANGS_SICHT_PARAM, 'meine');
        else naechste.delete(VORGANGS_SICHT_PARAM);
        return naechste;
      },
      { replace: true },
    );

  // Erst der State, dann der Speicher: Ist er gesperrt, bleibt sie bis zum Neuladen weg.
  const [isStartlisteAus, setIsStartlisteAus] = useState(() => isStartlisteAusgeblendet(einsatzId));
  const daten = useSachen(einsatzId, { sicht, jetzt, isStartlisteAus });
  const { inArbeit, ruhe, einsatz, freigaben, termine, startPunkte } = daten;
  const tasten = useSacheTasten(einsatzId, { einsatz, freigaben, isOhneNetz });

  const [isOffenGanz, setIsOffenGanz] = useState(false);
  const [isTermineGanz, setIsTermineGanz] = useState(false);
  /** Zählt weiter, wenn die Person selbst etwas an der Liste getan hat: Es steht dann gleich da. */
  const [runde, setRunde] = useState(0);
  const change = (tu: () => void) => () => {
    tu();
    setRunde((alt) => alt + 1);
  };
  /** Was beim Laden nach und nach kommt, ist nicht neu. */
  const [erste, setErste] = useState<readonly string[] | null>(null);
  const alle = [...daten.offen, ...inArbeit].map((s) => s.key);
  if (!erste && !ruhe.laedt) setErste(alle);
  const isGanz = !daten.isLadend && (!ruhe.laedt || erste !== null);
  // Was die Liste gleich ablöst, rückte nach. Die Zahl steht schon an der Glocke.
  const sicher = isGanz ? daten.offen : daten.offen.filter((s) => !s.isVorlaeufig);
  const rote = sicher.filter((s) => s.stand === 'handeln').map((s) => s.key);
  const rot = rote.length;
  const [isGeduldVorbei, setIsGeduldVorbei] = useState(false);
  useEffect(() => {
    const uhr = setTimeout(() => setIsGeduldVorbei(true), GEDULD_MS);
    return () => clearTimeout(uhr);
  }, []);
  // Danach steht Rotes allein da: Gelbes und Termine rückten sonst nach.
  const isBereit = isGanz || (isGeduldVorbei && rot > 0);
  /** Rotes in der Folge, in der es beim Laden kam: Späteres steht darunter und schiebt nichts weg. */
  const [vorab, setVorab] = useState<readonly string[]>([]);
  const spaetere = isGanz || !isBereit ? [] : rote.filter((key) => !vorab.includes(key));
  if (spaetere.length > 0) setVorab([...vorab, ...spaetere]);
  // Kommt danach ein neuer Alarm, gilt wieder die Folge nach Dringlichkeit.
  const isVorab = vorab.length > 0 && (!erste || rote.every((key) => erste.includes(key)));
  const offen = isVorab ? sortVorab(sicher, vorab) : sicher;

  const ziele = new Map<string, string>();
  const toZeile = (
    key: string,
    ziel: string | undefined,
    teil: { zeit: string; text: string; dazu: string; staende: ZeilenStand[] },
    neben?: ReactNode,
  ): HalteZeile<string> => {
    if (ziel) ziele.set(key, ziel);
    return {
      key,
      id: key,
      neben,
      inhalt: <Zeile {...teil} spalten={[]} isMitTaste={!!neben} />,
      // Ohne Taste: Was inzwischen jemand anders erledigt hat, fasst hier niemand mehr an.
      danach: (
        <Zeile
          {...teil}
          staende={[{ art: 'ruhig', text: 'nicht mehr offen' }]}
          spalten={[]}
          isMitTaste={false}
        />
      ),
    };
  };
  const toSachenZeile = (s: Sache) => {
    const ziel = getZiel(einsatzId, s, freigaben);
    const wort = s.wort || WORT[s.stand];
    const wer =
      s.bearbeiter &&
      `${s.bearbeiter.isIch ? 'bei mir' : `bei ${s.bearbeiter.wer}`}${
        s.bearbeiter.seit ? ` seit ${zeit(s.bearbeiter.seit)}` : ''
      }`;
    const frist =
      s.ding.typ === 'meldung' &&
      !s.ding.meldung.ist_bestaetigt &&
      s.ding.meldung.bestaetigung_frist_at;
    return toZeile(
      s.key,
      ziel,
      {
        zeit: s.seit ? zeit(s.seit) : '',
        text: s.satz,
        dazu: satz(
          wer,
          frist && `bestätigen bis ${zeit(frist)}`,
          s.dazu,
          !ziel && 'Modul nicht freigegeben',
        ),
        staende: wort ? [{ art: s.stand, text: wort, inArbeit: inArbeit.includes(s) }] : [],
      },
      tasten.render(s),
    );
  };
  const toTermin = (m: Marke) =>
    toZeile(
      `termin-${m.key}`,
      markenPfad(einsatzId, m, {
        wetterPegelFrei: !istSprungGesperrt('wetter-pegel', freigaben),
        lagebesprechungGesperrt: istSprungGesperrt('lagebesprechung', freigaben),
      }),
      { zeit: zeit(m.zeit), text: m.text, dazu: '', staende: [{ art: TON[m.ton], text: m.wort }] },
    );

  const gezeigt = isOffenGanz ? offen : offen.slice(0, rot + (isGanz ? OFFEN_MAX : 0));
  const verdeckt = isGanz ? offen.slice(gezeigt.length) : [];
  const termineGezeigt = isTermineGanz ? termine : termine.slice(0, TERMINE_MAX);

  const standText = daten.standAt
    ? `Stand ${zeitKurz(datenstandAufServeruhr(daten.standAt), konventionen)}`
    : 'Stand unbekannt';
  const erneut = () => void daten.erneut();
  const renderRuhe = (): ReactNode => {
    if (ruhe.fehlend.length > 0)
      return (
        <div className="ll-listenseite-zeile">
          <Zustandszeile zustand="nichtGeladen" text={ruhe.fehlend.join(', ')} />
          {!isOhneNetz && (
            <Taste laeuft={daten.isErneutLadend} laeuftText="Lädt" onClick={erneut}>
              Erneut laden
            </Taste>
          )}
        </div>
      );
    if (ruhe.laedt) return <Zustandszeile zustand="laedt" text="Weiteres" />;
    if (offen.length > 0) return null;
    return (
      <p>
        {sicht === 'meine' ? 'Für die eigene Stelle wartet nichts' : 'Nichts wartet'}, {standText}.
      </p>
    );
  };
  const ruheText = renderRuhe();

  /** Eine Sofortmeldung wartet nicht hinter dem Einrichten. */
  const start = startPunkte.length > 0 ? [buildStartgruppe()] : [];
  const gruppen: HalteGruppe<string>[] = [
    ...(offen.length === 0 ? start : []),
    {
      key: 'offen',
      titel: 'Offen',
      zahl: ruhe.isRuhig ? offen.length : null,
      zeilen: gezeigt.map(toSachenZeile),
      unten: (verdeckt.length > 0 || ruheText) && (
        <>
          {verdeckt.length > 0 && (
            <Taste onClick={change(() => setIsOffenGanz(true))}>
              {verdeckt.length} weitere zeigen
            </Taste>
          )}
          {ruheText}
        </>
      ),
    },
    ...(inArbeit.length > 0
      ? [
          {
            key: 'arbeit',
            titel: 'In Arbeit',
            zahl: inArbeit.length,
            zeilen: inArbeit.map(toSachenZeile),
          },
        ]
      : []),
    ...(offen.length > 0 ? start : []),
    {
      key: 'termine',
      titel: 'Nächste Termine',
      zeilen: termineGezeigt.map(toTermin),
      unten:
        termine.length === 0 ? (
          <p>
            {daten.termineFehlend.length > 0
              ? `Noch nicht geladen: ${daten.termineFehlend.join(', ')}.`
              : 'Kein Termin.'}
          </p>
        ) : (
          termine.length > termineGezeigt.length && (
            <Taste onClick={change(() => setIsTermineGanz(true))}>Alle Termine</Taste>
          )
        ),
    },
  ];

  function buildStartgruppe(): HalteGruppe<string> {
    const nenne = (zustand: StartPunkt['zustand'], toText: (p: StartPunkt) => string) =>
      startPunkte.filter((p) => p.zustand === zustand).map(toText);
    const erledigt = nenne('erledigt', (p) =>
      [p.titel, p.wert, p.zusatz && `(${p.zusatz})`].filter(Boolean).join(' '),
    );
    const ohneWeg = [
      ...nenne('gesperrt', (p) => `${p.titel}: ${p.grund}`),
      ...nenne('unbekannt', (p) => `${p.titel}: ${p.grund}`),
    ];
    return {
      key: 'start',
      titel: 'Einsatz starten',
      zeilen: startPunkte
        .filter((p) => p.zustand === 'offen')
        .map((p) =>
          toZeile(`start-${p.schluessel}`, p.ziel, {
            zeit: '',
            text: p.titel,
            dazu: '',
            staende: [{ art: 'ruhig', text: 'fehlt noch' }],
          }),
        ),
      unten: (
        <>
          {erledigt.length > 0 && <p>Erledigt: {erledigt.join(', ')}.</p>}
          {ohneWeg.length > 0 && <p>{ohneWeg.join(', ')}.</p>}
          <Taste
            onClick={change(() => {
              setIsStartlisteAus(true);
              saveStartlisteAusgeblendet(einsatzId);
            })}
          >
            Ausblenden
          </Taste>
        </>
      ),
    };
  }

  const openZeile = (key: string) => {
    const ziel = ziele.get(key);
    if (ziel && !tasten.isRuhe()) waehle(ziel);
  };
  const buildWeg = (modul: string, pfad: string) => ({
    onWahl: () => waehle(pfad),
    gesperrt: istSprungGesperrt(modul, freigaben) ? KEINE_BERECHTIGUNG : undefined,
  });
  return (
    <Seite
      {...ueberblickAngaben(
        buildWeg('lage-dashboard', einsatzModulPfad(einsatzId, 'lage-dashboard')),
        buildWeg('lageberichte', lageberichtePfad(einsatzId)),
      )}
      inhalt={
        <div className="ll-listenseite ll-ueberblick" aria-busy={isGanz ? undefined : true}>
          <SichtWahl sicht={sicht} onSicht={changeSicht} />
          {(isOhneNetz || daten.isAlt) && (
            <AlterStand
              stand={isOhneNetz ? `${standText}, ohne Netz` : standText}
              query={{ error: null, isFetching: daten.isErneutLadend }}
              isOhneNetz={isOhneNetz}
              onErneut={erneut}
            />
          )}
          {isBereit ? (
            <div className="ll-ueberblick-spalten">
              <div>
                <GehalteneZeilen<string>
                  gruppen={isGanz ? gruppen : gruppen.filter((g) => g.key === 'offen')}
                  uebrige={verdeckt.map(toSachenZeile)}
                  sofort="offen"
                  alle={alle}
                  bekannte={new Set(erste ?? alle)}
                  ansicht={sicht}
                  schritt={String(runde)}
                  nennt={(neue, weitere) =>
                    [
                      neue.length > 0 && `${neue.length} neu`,
                      weitere.length > 0 && `${weitere.length} weitere`,
                    ]
                      .filter(Boolean)
                      .join(', ')
                  }
                  aktiv={null}
                  onWahl={openZeile}
                />
              </div>
              <div>
                {isGanz && (
                  <LageSpalte
                    einsatzId={einsatzId}
                    daten={daten}
                    jetzt={jetzt}
                    zeit={zeit}
                    onZiel={waehle}
                  />
                )}
                {einsatz && !darfImEinsatzSchreiben(einsatz, null) && (
                  <p className="ll-ueberblick-text">Nur lesen, {ueberblickRechteText(einsatz)}.</p>
                )}
              </div>
            </div>
          ) : (
            <Zustandszeile zustand="laedt" text="Überblick" />
          )}
        </div>
      }
    />
  );
}
