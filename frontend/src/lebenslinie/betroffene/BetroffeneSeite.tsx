import { useQuery } from '@tanstack/react-query';
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate, useParams } from 'react-router';
import { useUhr } from '../../abloesung/useUhr';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { abrufZustand, geladeneDaten, isStandVeraltet } from '../../api/abrufZustand';
import { ladeEinsatz } from '../../api/einsaetze';
import { listePersonen, registrierAnzeige } from '../../api/einsatzPerson';
import { listeUhs } from '../../api/einsatzUhs';
import { einsatzKeys } from '../../api/queryKeys';
import { useServerStand } from '../../api/serverStand';
import type { Person } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { einsatzRechteGrund, modulSperre, zielmodulGrund } from '../../components/nurAnsicht';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { modulName } from '../../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../../einsatz/schreibrecht';
import { useModulFreigaben, useSprungSperreStand } from '../../einsatz/useSprungSperre';
import type { PersonEintragArt } from '../../offline/personEintrag';
import { datenstandAufServeruhr } from '../../offline/serveruhr';
import { useVorgemerktePersonEintraege } from '../../offline/useVorgemerkteSchreibaktionen';
import { OHNE_VERBINDUNG_NICHT_AENDERBAR, useOhneVerbindung } from '../../offline/verbindung';
import { istAngetroffen } from '../../personen/personenBilanz';
import { gefundenePersonen } from '../../personen/personenFilter';
import { lagekartePfad, personDetailPfad, personenPfad } from '../../routing/deeplinks';
import { Seite, Taste, Zustandszeile } from '../bausteine';
import { sichtungKurz } from '../bausteine/sichtungText';
import { useSchritte } from '../kraefte/SchritteContext';
import { useEntwurfZiele } from '../kraefte/useEntwurf';
import { AkteOhneDing } from '../liste/AkteOhneDing';
import { GehalteneZeilen } from '../liste/GehalteneZeilen';
import { AlterStand, OhneListe } from '../liste/ListenStand';
import type { HalteZeile } from '../liste/useGehalteneZeilen';
import { betroffeneAngaben } from './BetroffeneGerippe';
import { handlungZiel } from './blickHandlung';
import { buildListe, frageText, OHNE_SICHTUNG } from './fragen';
import { buildGruppen, ZUERST, type Gliederung } from './gruppen';
import { PersonErfassen } from './PersonErfassen';
import { PersonZeile } from './PersonZeile';
import { findSichtungSperre, Seitenblick } from './Seitenblick';
import { sichtenZiel } from './Sichten';
import { Sichtungsleiste } from './Sichtungsleiste';
import { useBetroffeneAdresse } from './useBetroffeneAdresse';
import { useBetroffeneErfassen } from './useBetroffeneErfassen';
import { useErfasste } from './useErfasste';
import { usePersonSchritte } from './usePersonSchritte';
import { useVorgemerkte, Vorgemerkte } from './Vorgemerkte';
import { buildPersonText } from './zeilenText';
import '../liste/Listenseite.css';

const WAS = modulName('personen');
const GLIEDERN: readonly { wert: Gliederung; text: string }[] = [
  { wert: 'sichtung', text: 'Nach Sichtung gliedern' },
  { wert: 'ort', text: 'Nach Ort gliedern' },
  { wert: 'ohne', text: 'Nicht gliedern' },
];

const ANGEFANGEN = [
  ['Begründung', sichtenZiel],
  ['Notiz', (e: number, p: number) => handlungZiel(e, p, 'notiz')],
  ['Verbleib', (e: number, p: number) => handlungZiel(e, p, 'verbleib')],
  ['Übergabe', (e: number, p: number) => handlungZiel(e, p, 'uebergabe')],
  ['Hilfsstelle', (e: number, p: number) => handlungZiel(e, p, 'hilfsstelle')],
] as const;
const EINTRAG: Record<Exclude<PersonEintragArt, 'sichtung'>, string> = {
  anlass: 'Anlass',
  verbleib: 'Verbleib',
  transport: 'Transport',
  massnahme: 'Maßnahme',
  verletzung: 'Verletzung',
  notiz: 'Notiz',
};

type Ziel = `person-${number}`;
const toZiel = (p: Pick<Person, 'id'>): Ziel => `person-${p.id}`;

const nenntNeues = (neue: readonly Ziel[], weitere: readonly Ziel[]): string => {
  const zaehle = (n: number, wort: string) => `${n} ${wort} ${n === 1 ? 'Person' : 'Personen'}`;
  if (neue.length === 0) return zaehle(weitere.length, 'weitere');
  return [zaehle(neue.length, 'neue'), weitere.length > 0 && `${weitere.length} weitere`]
    .filter(Boolean)
    .join(', ');
};

/** Die Betroffenen: wer noch nicht gesichtet ist, zuerst. */
export default function BetroffeneSeite() {
  const einsatzId = Number(useParams().id);
  // Suche, Erfasste und was als neu gilt, gehören zu einem Einsatz.
  return <Betroffene key={einsatzId} einsatzId={einsatzId} />;
}

function Betroffene({ einsatzId }: { einsatzId: number }) {
  const navigate = useNavigate();
  const { konventionen } = useAnzeigeKonventionen();
  const uhr = useUhr();
  const zeit = useCallback((utc: string) => zeitKurz(utc, konventionen, uhr), [konventionen, uhr]);
  const ohneNetz = useOhneVerbindung();
  const benutzerId = useAuth().benutzer?.id;

  const adresse = useBetroffeneAdresse(einsatzId);
  const { eingrenzung, sichtung, gliederung } = adresse;
  // Nie in der Adresse und nirgends gemerkt: Gesucht wird meist ein Name.
  const [suchtext, setSuchtext] = useState('');
  const suche = useDeferredValue(suchtext).trim();

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const query = useQuery({
    queryKey: einsatzKeys.personen(einsatzId),
    queryFn: () => listePersonen(einsatzId),
  });
  const sprungSperre = useSprungSperreStand(einsatzId);
  const freigaben = useModulFreigaben(einsatzId);
  const isUhsFrei = sprungSperre('unfallhilfsstellen') === 'frei';
  const uhsQuery = useQuery({
    queryKey: einsatzKeys.uhs(einsatzId),
    queryFn: () => listeUhs(einsatzId),
    enabled: isUhsFrei,
  });
  // Eine abgeschaltete Abfrage kann noch Namen aus der Zeit vor der Sperre halten.
  const uhsListe = isUhsFrei ? geladeneDaten(uhsQuery) : undefined;
  const uhsNamen = useMemo(
    () => new Map((uhsListe ?? []).map((u) => [u.id, u.bezeichnung])),
    [uhsListe],
  );
  const uhsName = (id: number) => uhsNamen.get(id);

  const zustand = abrufZustand(query);
  const personen = zustand === 'daten' ? query.data : undefined;
  // Nimmt jemand anders die Person inzwischen wieder auf, geht der Rückweg des Austragens.
  const { checkBetroffene } = useSchritte().wege;
  const geladenAt = useServerStand([einsatzKeys.personen(einsatzId)]);
  useEffect(() => {
    if (!personen) return;
    const je = new Map(personen.map((p) => [p.id, p]));
    checkBetroffene({ geladenAt, person: (id) => je.get(id) });
  }, [checkBetroffene, geladenAt, personen]);

  const wahl = { eingrenzung, sichtung, suche };
  const liste = personen && buildListe(personen, wahl);
  const gezeigt = liste?.gezeigt ?? [];
  const vorgemerkte = useVorgemerkte(einsatzId);

  const erfassen = useBetroffeneErfassen(einsatzQuery);
  const erfasste = useErfasste(einsatzId, benutzerId);
  const handleErfasst = (neu: Person) => {
    erfasste.add(neu.registrier_nr);
    // Wer jemanden erfasst, will ihn auch sehen.
    if (buildListe([neu], wahl).gezeigt.length > 0) return;
    setSuchtext('');
    adresse.setSichtung(null);
  };

  /** Zählt weiter, wenn die Person selbst neu geladen hat: Das steht dann gleich da. */
  const [runde, setRunde] = useState(0);
  const reload = () => void query.refetch().finally(() => setRunde((alt) => alt + 1));

  const schritte = usePersonSchritte(einsatzId);
  // Nach einem Schritt steht die Person in einer anderen Gruppe, und an ihrer Stelle eine andere: Der
  // zweite Tipp eines Doppeltipps träfe sie.
  const riegel = useBestaetigungsRiegel();
  const [fertige, setFertige] = useState(0);
  useLayoutEffect(() => {
    if (fertige > 0) riegel.angefragt();
  }, [fertige, riegel]);

  /** Was ein Tipp auf die Zeile öffnet: den Seitenblick. Er lädt die Person nicht und wird nicht protokolliert. */
  const openPerson = (id: number) => {
    if (!riegel.gesperrt()) adresse.openBlick(id);
  };
  /** Die Akte von heute: Der Server hält jeden Aufruf fest. */
  const openAkte = (id: number) => void navigate(personDetailPfad(einsatzId, id));

  const { platz, blickId, hasBlick } = adresse;
  const imBlick = personen?.find((p) => p.id === blickId);
  // Storniert sie jemand, fehlt sie in der nächsten Liste. Der Seitenblick hält dann ihren letzten Stand, aber
  // nur neben einer geladenen: Nach 403 darf nichts von ihr stehen bleiben.
  const [letzte, setLetzte] = useState(imBlick);
  const naechste = imBlick ?? (personen && letzte?.id === blickId ? letzte : undefined);
  if (naechste !== letzte) setLetzte(naechste);
  /** Eben angelegt kennt sie ein alter Stand noch nicht: Erst der neue entscheidet. */
  const isOhnePerson =
    hasBlick && (blickId === null || (!!personen && !naechste && !query.isFetching));

  /** In der Folge, wie sie gerade am Schirm steht: Solange die Liste stillhält, gilt ihre, nicht die neue. */
  const blaettere = (richtung: 1 | -1) => {
    const ids = [...document.querySelectorAll('.ll-listenseite .ll-zeilen-zeile')].map((z) =>
      Number(z.id.slice('person-'.length)),
    );
    const ziel = ids[ids.indexOf(blickId ?? 0) + richtung];
    if (ziel) adresse.openBlick(ziel, { ersetzt: true });
  };

  const vorgemerkteEintraege = useVorgemerktePersonEintraege(benutzerId, einsatzId);
  /** „SK I vorgemerkt, Notiz vorgemerkt“; je Art die letzte. In die Zahlen geht sie erst, wenn der Server sie hat. */
  const findVorgemerkt = (id: number): string | null => {
    const je = new Map(
      vorgemerkteEintraege
        .filter((x) => x.aktion.person_id === id)
        .map(({ aktion, antrag }) => [
          aktion.art,
          `${aktion.art === 'sichtung' ? sichtungKurz(aktion.daten.kategorie) : EINTRAG[aktion.art]} ${antrag ? 'beantragt' : 'vorgemerkt'}`,
        ]),
    );
    return [...je.values()].join(', ') || null;
  };
  const entwurfZiele = useEntwurfZiele();
  /** „Notiz, Verbleib angefangen“. */
  const findAngefangen = (id: number): string | null => {
    const was = ANGEFANGEN.filter(([, ziel]) => entwurfZiele.has(ziel(einsatzId, id)));
    return was.length > 0 ? `${was.map(([name]) => name).join(', ')} angefangen` : null;
  };

  const umfeld = {
    uhsName,
    zeit,
    hasGeschwaerztes: (einsatzQuery.data?.teilschwaerzungen ?? 0) > 0,
  };
  const toZeile = (p: Person): HalteZeile<Ziel> => ({
    key: toZiel(p),
    id: toZiel(p),
    inhalt: (
      <PersonZeile
        {...buildPersonText(p, umfeld)}
        status={istAngetroffen(p) ? null : p.status}
        sichtung={p.aktuelle_sichtung ?? null}
        vorgemerkt={findVorgemerkt(p.id)}
        angefangen={findAngefangen(p.id)}
      />
    ),
  });

  const renderLeer = (l: NonNullable<typeof liste>): ReactNode => {
    if (personen?.every((p) => p.storniert_at))
      return (
        <>
          <p>
            {vorgemerkte.length > 0
              ? 'Der Server hat noch keine Person.'
              : 'Noch keine Person erfasst.'}
          </p>
          {erfassen.gesperrt ? (
            <p>{erfassen.gesperrt}</p>
          ) : (
            <>
              <Taste onClick={() => erfassen.setOffen('erfassen')}>Person erfassen</Taste>
              <Taste onClick={() => erfassen.setOffen('vermisst')}>Vermisst melden</Taste>
            </>
          )}
        </>
      );
    if (suche)
      return (
        <p>
          Die Suche trifft niemanden.
          {!l.isFundortGeladen && ' Fundorte sind nicht geladen und nicht durchsucht.'}
        </p>
      );
    if (sichtung)
      return (
        <>
          <p>
            {sichtung === OHNE_SICHTUNG
              ? 'Niemand ohne Sichtung.'
              : `Niemand mit ${frageText(sichtung)}.`}
          </p>
          <Taste onClick={() => adresse.setSichtung(null)}>Alle zeigen</Taste>
        </>
      );
    // Was ein Link eingrenzt, steht mit „0 von 4“ schon darüber.
    return l.hinweis ? null : <p>Alle sind abgeschlossen.</p>;
  };

  const renderAbgeschlossene = ({ abgeschlossene: n }: NonNullable<typeof liste>) =>
    n > 0 && (
      <div className="ll-listenseite-zeile ll-listenseite-unten">
        <p>
          {n} Abgeschlossene {eingrenzung.isMitAbgeschlossenen ? 'mitgezeigt' : 'nicht gezeigt'}
        </p>
        <Taste onClick={() => adresse.setMitAbgeschlossenen(!eingrenzung.isMitAbgeschlossenen)}>
          {eingrenzung.isMitAbgeschlossenen ? 'Ausblenden' : 'Zeigen'}
        </Taste>
      </div>
    );

  const renderListe = (): ReactNode => {
    if (!personen || !liste)
      return zustand === 'laden' ? (
        <Zustandszeile zustand="laedt" text={WAS} />
      ) : (
        <OhneListe
          zustand={zustand === 'daten' ? 'fehler' : zustand}
          was={WAS}
          query={query}
          isOhneNetz={ohneNetz}
          onErneut={reload}
        />
      );
    const drin = new Set(gezeigt.map((p) => p.id));
    const alle = personen.filter((p) => !p.storniert_at);
    return (
      <GehalteneZeilen<Ziel>
        gruppen={buildGruppen(gezeigt, gliederung, uhsName).map((g) => ({
          key: g.key,
          titel: g.titel,
          zahl: g.personen.length,
          zeilen: g.personen.map(toZeile),
        }))}
        uebrige={alle.filter((p) => !drin.has(p.id)).map(toZeile)}
        sofort={ZUERST[gliederung]}
        alle={alle.map(toZiel)}
        bekannte={new Set(alle.filter((p) => p.erfasst_von === benutzerId).map(toZiel))}
        ansicht={JSON.stringify([wahl, gliederung])}
        schritt={`${runde}, ${erfasste.nummern.length}`}
        nennt={nenntNeues}
        aktiv={naechste ? toZiel(naechste) : null}
        onWahl={(ziel) => openPerson(Number(ziel.slice('person-'.length)))}
        unten={renderAbgeschlossene(liste)}
        leer={
          gezeigt.length === 0 && <div className="ll-listenseite-zeile">{renderLeer(liste)}</div>
        }
      />
    );
  };

  const isAlt = zustand === 'daten' && (isStandVeraltet(query) || ohneNetz);
  const stand = `Stand ${zeitKurz(datenstandAufServeruhr(query.dataUpdatedAt), konventionen)}`;
  const inhalt = (
    <div className="ll-listenseite">
      <Sichtungsleiste
        zahlen={liste?.zahlen ?? null}
        zustand={zustand}
        aktiv={sichtung}
        onWahl={adresse.setSichtung}
        suche={{
          wert: suchtext,
          onWert: setSuchtext,
          ergebnis:
            !suche || !liste
              ? ''
              : gezeigt.length === 0
                ? 'kein Treffer'
                : `${gezeigt.length} von ${liste.gesamt}`,
        }}
      />
      {erfasste.nummern.length > 0 && (
        <div className="ll-listenseite-zeile">
          <p role="status">Erfasst als {erfasste.nummern.map(registrierAnzeige).join(', ')}</p>
          <Taste onClick={erfasste.clear}>Hinweis schließen</Taste>
        </div>
      )}
      {isAlt && (
        <AlterStand
          stand={ohneNetz ? `${stand}, ohne Netz` : stand}
          query={{ error: null, isFetching: query.isFetching }}
          isOhneNetz={ohneNetz}
          onErneut={reload}
        />
      )}
      {isOhnePerson && (
        <div className="ll-listenseite-zeile">
          <p role="status">Die Person aus dem Link steht nicht in der Liste.</p>
          {blickId !== null && (
            <>
              <Taste onClick={() => openAkte(blickId)}>Akte öffnen</Taste>
              <span>wird protokolliert</span>
            </>
          )}
          <Taste onClick={platz.close}>Hinweis schließen</Taste>
        </div>
      )}
      {liste?.hinweis && (
        <div className="ll-listenseite-zeile">
          <p role="status">{liste.hinweis}</p>
          <Taste onClick={adresse.clearEingrenzung}>aufheben</Taste>
        </div>
      )}
      <Vorgemerkte personen={vorgemerkte} zeit={zeit} />
      {renderListe()}
      <PersonErfassen
        einsatzId={einsatzId}
        art={erfassen.offen}
        onZu={() => erfassen.setOffen(null)}
        onErfasst={handleErfasst}
        reload={erfasste.reload}
      />
    </div>
  );

  const einsatz = einsatzQuery.data;
  const renderBlick = () => {
    if (!hasBlick || isOhnePerson) return null;
    if (!naechste)
      return (
        <AkteOhneDing
          key={blickId}
          was="Person"
          zustand={zustand}
          fehler={query.error}
          onErneut={reload}
        />
      );
    const isWeg = !!personen && !imBlick;
    const direktSperre = ohneNetz
      ? OHNE_VERBINDUNG_NICHT_AENDERBAR
      : einsatz && !darfImEinsatzSchreiben(einsatz, 'personen')
        ? einsatzRechteGrund(einsatz, 'personen')
        : undefined;
    const isAbzugleichen =
      naechste.status === 'vermisst' && !naechste.storniert_at && !isWeg && !erfassen.gesperrt;
    return (
      <Seitenblick
        key={naechste.id}
        einsatzId={einsatzId}
        person={naechste}
        personen={personen ?? null}
        umfeld={umfeld}
        lage={{
          sperre: findSichtungSperre(naechste, isWeg) ?? erfassen.gesperrt ?? null,
          isLadend: erfassen.isLadend,
          ohneNetz,
          isAntrag: einsatz?.spiegel != null,
          direktSperre,
          uhsSperre: direktSperre ?? zielmodulGrund(einsatz, 'unfallhilfsstellen', freigaben),
        }}
        gefundene={isAbzugleichen && !erfassen.isLadend ? gefundenePersonen(personen ?? []) : null}
        karte={{
          onOeffnen: () =>
            void navigate(
              lagekartePfad(einsatzId, {
                // Nicht in die Akte: Die stünde im Protokoll.
                platzieren: { typ: 'person', id: naechste.id, zurueck: 'blick' },
              }),
            ),
          gesperrt:
            sprungSperre('lagekarte') === 'gesperrt'
              ? (modulSperre([modulName('lagekarte')]) ?? undefined)
              : undefined,
        }}
        schritte={schritte}
        vorgemerkt={findVorgemerkt(naechste.id)}
        vorgemerkteSichtungen={vorgemerkteEintraege.flatMap(({ aktion }) =>
          aktion.art === 'sichtung' && aktion.person_id === naechste.id
            ? [aktion.daten.kategorie]
            : [],
        )}
        onAkte={() => openAkte(naechste.id)}
        onBlaettern={blaettere}
        onFertig={() => setFertige((alt) => alt + 1)}
      />
    );
  };

  const go = (wohin: Parameters<typeof personenPfad>[1]) => () =>
    void navigate(personenPfad(einsatzId, wohin));
  return (
    <Seite
      {...betroffeneAngaben(
        {
          // Am Handy geht der Seitenblick nach dem Sichten zu, und sie steht, wo eben seine Taste war.
          onClick: () => !riegel.gesperrt() && erfassen.setOffen('erfassen'),
          gesperrt: erfassen.gesperrt,
          laeuft: erfassen.isLadend,
          ruhig: hasBlick && !isOhnePerson,
        },
        [
          {
            text: 'Vermisst melden',
            onWahl: () => erfassen.setOffen('vermisst'),
            gesperrt: erfassen.isLadend ? 'lädt' : erfassen.gesperrt,
          },
          ...GLIEDERN.filter((g) => g.wert !== gliederung).map(({ wert, text }) => ({
            text,
            onWahl: () => adresse.setGliederung(wert),
          })),
          { text: 'Karte', onWahl: go({ ansicht: 'karte' }) },
          {
            text: 'Vermisste abgleichen',
            onWahl: go({ bisher: true, filter: 'vermisst' }),
          },
          { text: 'Transport anmelden', onWahl: go({ ansicht: 'anmeldung' }) },
          { text: 'Drucken und exportieren', onWahl: go({ bisher: true }) },
        ],
      )}
      inhalt={inhalt}
      adresse={platz}
      zeile={naechste && toZiel(naechste)}
      platz={renderBlick()}
    />
  );
}
