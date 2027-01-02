import type { Dayjs } from 'dayjs';
import type { ReactNode } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { ZUSTAND_GRUND, type AbrufZustand, geladeneDaten } from '../../api/abrufZustand';
import { juengsteBerichtigung } from '../../etb/berichtigung';
import { verfasserText } from '../../etb/verfasser';
import { istSprungGesperrt } from '../../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../../einsatz/schreibrecht';
import { grundWort } from '../../kraefte/meldebildRaster';
import { abschnittGruende, folgeText } from '../../pages/fuehrung/ueberblickDaten';
import { UNBESTAETIGT } from '../../pages/gefahren/beurteilung';
import { pegelNotizKurz, PEGEL_STAND_UNBEKANNT } from '../../pegel/pegelKennzahl';
import {
  einsatzabschnittePfad,
  einsatzModulPfad,
  etbPfad,
  kraefteuebersichtPfad,
  pegelZielPfad,
} from '../../routing/deeplinks';
import type { AbschnittLagezustand } from '../../api/types';
import { abschnittLagezustand } from '../../theme/statusFarben';
import { Zeile } from '../auftraege/AuftragZeile';
import { satz, type ZeilenStand } from '../auftraege/zeilenText';
import { Taste, Zeilen } from '../bausteine';
import type { ZeilenGruppe } from '../bausteine/Zeilen';
import type { SachenDaten } from './useSachen';

const ART_JE_LAGE = { planmaessig: 'ruhig', angespannt: 'beachten', kritisch: 'handeln' } as const;
/** So viele stehen da; alle zeigt das Einsatztagebuch. */
const ENTSCHEIDUNGEN_MAX = 5;

const toLage = (lage: AbschnittLagezustand | null, davor: string): ZeilenStand[] =>
  lage ? [{ art: ART_JE_LAGE[lage], text: `${davor}${abschnittLagezustand[lage].label}` }] : [];
/** Sonst gälte hier die überholte Fassung. */
const toBerichtigt = (nr: number | undefined): ZeilenStand[] =>
  nr === undefined ? [] : [{ art: 'beachten', text: `berichtigt durch Nr. ${nr}` }];

interface LageSpalteProps {
  einsatzId: number;
  daten: SachenDaten;
  jetzt: Dayjs;
  zeit: (utc: string) => string;
  onZiel: (pfad: string) => void;
}

/** Was daneben gilt: die Abschnitte, was entschieden ist, Warnstufe und Pegel. */
export function LageSpalte({ einsatzId, daten, jetzt, zeit, onZiel }: LageSpalteProps) {
  const { serverText } = useAnzeigeKonventionen();
  const { abschnitte, entscheidungen, warnung, freigaben, einsatz } = daten;
  const ziele = new Map<string, string>();
  const toZeile = (
    key: string,
    ziel: string | undefined,
    teil: { zeit?: string; text: string; dazu?: string; staende?: ZeilenStand[] },
  ) => {
    if (ziel) ziele.set(key, ziel);
    return {
      key,
      inhalt: (
        <Zeile
          zeit={teil.zeit ?? ''}
          text={teil.text}
          dazu={teil.dazu ?? ''}
          staende={teil.staende ?? []}
          spalten={[]}
          isMitTaste={false}
        />
      ),
    };
  };
  /** Was fehlt, steht an seiner Stelle; Gesperrtes nennt die Seite gesammelt. */
  const renderFehlt = (zustand: AbrufZustand, leer: ReactNode): ReactNode =>
    zustand === 'daten' ? leer : zustand === 'gesperrt' ? null : <p>{ZUSTAND_GRUND[zustand]}</p>;

  const darfAnlegen = darfImEinsatzSchreiben(einsatz, 'einsatzabschnitte');
  const abschnittZeilen = abschnitte.zustand === 'daten' ? abschnitte.zeilen : [];
  const pegel = daten.terminQuellen.pegel;
  const pegelText =
    pegel.data && pegel.data.length > 0 ? pegelNotizKurz(pegel.data, jetzt.valueOf()) : null;
  const hasPegelStand = geladeneDaten(pegel) !== undefined;
  const isWarnung = warnung.zustand === 'daten' && warnung.anzahlAktiv + warnung.nichtBeurteilt > 0;

  const gruppen: ZeilenGruppe<string>[] = [
    {
      key: 'lage',
      titel: 'Lage',
      unten: renderFehlt(
        warnung.zustand,
        !isWarnung && !pegelText ? (
          <p>
            Keine Warnstufe,{' '}
            {hasPegelStand ? 'kein Pegel festgelegt' : `Pegel: ${PEGEL_STAND_UNBEKANNT}`}.
          </p>
        ) : !hasPegelStand ? (
          <p>Pegel: {PEGEL_STAND_UNBEKANNT}.</p>
        ) : null,
      ),
      zeilen: [
        ...(isWarnung
          ? [
              toZeile('warnstufe', einsatzModulPfad(einsatzId, 'gefahrenzonen'), {
                text: `Warnstufe ${warnung.wort}`,
                staende:
                  warnung.nichtBeurteilt > 0
                    ? [{ art: 'beachten', text: `${warnung.nichtBeurteilt} ${UNBESTAETIGT}` }]
                    : [],
              }),
            ]
          : []),
        ...(pegelText
          ? [
              toZeile(
                'pegel',
                pegelZielPfad(einsatzId, !istSprungGesperrt('wetter-pegel', freigaben)),
                { text: pegelText },
              ),
            ]
          : []),
      ],
    },
    {
      key: 'abschnitte',
      titel: 'Abschnitte',
      zahl: abschnitte.zustand === 'daten' ? abschnittZeilen.length : null,
      unten: renderFehlt(
        abschnitte.zustand,
        abschnittZeilen.length === 0 ? (
          <>
            <p>Noch kein Abschnitt.</p>
            {darfAnlegen && (
              <Taste onClick={() => onZiel(einsatzabschnittePfad(einsatzId, { neu: true }))}>
                Abschnitt anlegen
              </Taste>
            )}
          </>
        ) : null,
      ),
      zeilen: abschnittZeilen.map((a) =>
        toZeile(
          a.key,
          a.abschnittId === null
            ? kraefteuebersichtPfad(einsatzId)
            : einsatzabschnittePfad(einsatzId, { abschnitt: a.abschnittId }),
          {
            text: a.name,
            dazu: satz(
              a.leiter,
              `Stärke ${a.staerkeText}`,
              a.auftraege.length > 0 && `${folgeText(a.auftraege.length)} offen`,
              a.letzteRueckmeldung && `zuletzt gemeldet ${zeit(a.letzteRueckmeldung.ereigniszeit)}`,
            ),
            staende: [
              ...toLage(a.lagezustand, ''),
              ...toLage(a.unterLage, 'Unterabschnitt '),
              ...abschnittGruende(a, jetzt).map((g) => ({
                art:
                  g.art === 'rueckmeldung_ueberfaellig'
                    ? ('handeln' as const)
                    : ('beachten' as const),
                text: grundWort(g),
              })),
            ],
          },
        ),
      ),
    },
    {
      key: 'entscheidungen',
      titel: 'Zuletzt entschieden',
      unten: renderFehlt(
        entscheidungen.zustand,
        entscheidungen.eintraege.length === 0 ? <p>Noch keine Entscheidung.</p> : null,
      ),
      zeilen: entscheidungen.eintraege.slice(0, ENTSCHEIDUNGEN_MAX).map((e) =>
        toZeile(`entscheidung-${e.id}`, etbPfad(einsatzId, { eintrag: e.id }), {
          zeit: zeit(e.ereigniszeit),
          text: serverText(e.inhalt, e.zeitstellen),
          dazu: satz(`Nr. ${e.lfd_nr}`, verfasserText(e, ', '), folgeText(e.folgeauftraege.length)),
          staende: toBerichtigt(juengsteBerichtigung(e)?.lfd_nr),
        }),
      ),
    },
  ].filter((g) => g.zeilen.length > 0 || g.unten);

  return (
    <div className="ll-ueberblick-lage">
      <Zeilen
        gruppen={gruppen}
        aktiv={null}
        onWahl={(key) => {
          const ziel = ziele.get(key);
          if (ziel) onZiel(ziel);
        }}
      />
      {daten.gesperrt.length > 0 && (
        <p className="ll-ueberblick-text">Nicht freigegeben: {daten.gesperrt.join(', ')}.</p>
      )}
    </div>
  );
}
