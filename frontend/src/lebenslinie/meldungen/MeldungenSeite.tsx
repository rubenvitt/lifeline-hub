import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPath, useLocation, useParams } from 'react-router';
import { useUhr } from '../../abloesung/useUhr';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { abrufZustand, geladeneDaten, isStandVeraltet } from '../../api/abrufZustand';
import { fehlerText } from '../../api/client';
import { ladeEinsatz } from '../../api/einsaetze';
import { listeLageMeldungen } from '../../api/meldungen';
import { einsatzKeys } from '../../api/queryKeys';
import { useServerStand } from '../../api/serverStand';
import type { Meldung } from '../../api/types';
import { loadUebernahmen } from '../../api/uebernahmen';
import { useAuth } from '../../auth/AuthContext';
import { KEINE_BERECHTIGUNG } from '../../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../../einsatz/schreibrecht';
import { useSprungSperre } from '../../einsatz/useSprungSperre';
import { datenstandAufServeruhr } from '../../offline/serveruhr';
import { useOhneVerbindung } from '../../offline/verbindung';
import { Fragenleiste, Seite, Taste, Zeilen, Zustandszeile } from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { ZeileBestaetigen } from './EmpfangBestaetigen';
import {
  buildFragen,
  eingrenzungText,
  filterMeldungen,
  findMeldungen,
  passtZurFrage,
  type FrageKey,
} from './fragen';
import { buildGruppen, GRUPPE_TITEL } from './gruppen';
import { MeldungAkte } from './MeldungAkte';
import { meldungenAngaben, SUCHE } from './MeldungenGerippe';
import { MeldungZeile } from './MeldungZeile';
import { findNaechste, getBearbeiter, getNaechsterSchritt } from './naechsterSchritt';
import { getSperre, UEBER_FUNK } from './sperre';
import { useAuftragStand, useMeldungen, useOffeneMeldung } from './useMeldungen';
import { useMeldungenAdresse, type Sicht } from './useMeldungenAdresse';
import { useMeldungSchritte } from './useMeldungSchritte';
import './MeldungenSeite.css';

const zeileId = (id: number) => `meldung-${id}`;

/** Was unter einer Frage steht, die niemanden trifft. */
const LEER: Record<FrageKey, string> = {
  neu: 'Alles gelesen.',
  ohne_bearbeiter: 'Keine gelesene Meldung ohne Bearbeiter.',
  in_arbeit: 'Nichts in Arbeit.',
  lage: 'Keine offene Lagemeldung.',
  erledigt: 'Noch nichts erledigt.',
};

/**
 * Der Eingang der Meldungen: was zu tun ist, zuerst. Dieselbe Seite steht an zwei Adressen; unter
 * `/lagemeldungen` ist die Frage „Lage“ gestellt.
 */
export default function MeldungenSeite({ sicht }: { sicht: Sicht }) {
  const einsatzId = Number(useParams().id);
  const { konventionen } = useAnzeigeKonventionen();
  const uhr = useUhr();
  const jetzt = useMemo(() => uhr.toDate(), [uhr]);
  const zeit = (utc: string) => zeitKurz(utc, konventionen, uhr);
  const isGesperrt = useSprungSperre(einsatzId);
  const ohneNetz = useOhneVerbindung();
  const [suchtext, setSuchtext] = useState('');

  const adresse = useMeldungenAdresse(einsatzId, sicht);
  const { frage, eingrenzung, platz, meldungId } = adresse;
  const { offene, erledigte, ueberfaellige, zahlen, erledigtGesamt } = useMeldungen(
    einsatzId,
    frage,
    eingrenzung,
  );
  const offeneZustand = abrufZustand(offene.query);
  const offen = useOffeneMeldung(
    einsatzId,
    meldungId,
    [offene.liste, erledigte.liste, ueberfaellige.liste],
    offeneZustand === 'laden',
  );
  const isNichtGefunden = adresse.hasMeldung && (meldungId === null || offen.isNichtGefunden);

  // Was die Frage trifft, dann, was der Link eingrenzt, zuletzt die Suche.
  const isErledigt = frage === 'erledigt';
  const quelle = isErledigt ? erledigte : offene;
  const zustand = isErledigt ? abrufZustand(erledigte.query) : offeneZustand;
  const erledigtZahl = geladeneDaten(zahlen)?.erledigt ?? null;
  const getroffen = isErledigt
    ? erledigte.liste
    : [...offene.liste, ...ueberfaellige.liste].filter(
        // Die erledigten darunter bringt nur der Link; keine Frage nach offenen träfe sie.
        (m) => !m.ist_offen || passtZurFrage(frage, m),
      );
  const eingegrenzt = filterMeldungen(getroffen, eingrenzung);
  const gezeigt = findMeldungen(eingegrenzt, suchtext);
  const isSuchend = suchtext.trim() !== '';
  const isVollstaendig =
    zustand === 'daten' &&
    (eingrenzung.nur !== 'bestaetigung' || abrufZustand(ueberfaellige.query) === 'daten');
  const hinweis = eingrenzungText(
    eingrenzung,
    isErledigt ? erledigtZahl : isVollstaendig ? eingegrenzt.length : null,
    isErledigt ? erledigtGesamt : isVollstaendig ? getroffen.length : null,
  );

  const { data: einsatz } = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const benutzerId = useAuth().benutzer?.id;
  const darf = !!einsatz && darfImEinsatzSchreiben(einsatz, 'meldungen');
  const uebernahmen = useQuery({
    queryKey: einsatzKeys.uebernahmen(einsatzId),
    queryFn: () => loadUebernahmen(einsatzId),
  });
  const uebernahmeVon = (m: Meldung) =>
    geladeneDaten(uebernahmen)?.find(
      (u) => u.reference_type === 'meldung' && u.reference_id === m.id,
    );
  const bearbeiterVon = (m: Meldung) => getBearbeiter(m, uebernahmeVon(m), benutzerId);
  const auftragVon = useAuftragStand(
    einsatzId,
    offen.meldung ? [...offene.liste, offen.meldung] : offene.liste,
  );
  const lagemeldungen = useQuery({
    queryKey: einsatzKeys.lagemeldungen(einsatzId),
    queryFn: () => listeLageMeldungen(einsatzId),
    // Text und Ort, wie sie in der Lage stehen, und seit wann.
    enabled: !!offen.meldung?.lagerelevant && !isGesperrt('lagemeldungen'),
  });
  const schritte = useMeldungSchritte(einsatzId);
  const gruppen = buildGruppen(gezeigt, jetzt);
  const [vorige, setVorige] = useState<{ id: number; fuer: number } | null>(null);
  const { pathname, search } = useLocation();
  const adresseVon = (id: number) => {
    const ziel = new URLSearchParams(search);
    ziel.set('meldung', String(id));
    return createPath({ pathname, search: `${ziel}` });
  };

  // Steht nicht mehr da, was ein Schritt hinterließ, gibt es nichts mehr zurückzunehmen.
  const { checkMeldungen } = useSchritte().wege;
  const geladenAt = useServerStand([einsatzKeys.meldungenPhase(einsatzId, 'offen', 'alle')]);
  useEffect(() => {
    if (offeneZustand !== 'daten') return;
    const je = new Map(offene.liste.map((m) => [m.id, m]));
    checkMeldungen({ geladenAt, offene: (id) => je.get(id) });
  }, [checkMeldungen, geladenAt, offeneZustand, offene.liste]);

  const fragen = buildFragen({
    offene:
      offeneZustand === 'daten'
        ? filterMeldungen(offene.liste, { richtung: eingrenzung.richtung })
        : offeneZustand,
    erledigt: erledigtZahl === null ? toUnbekannt(abrufZustand(zahlen)) : { zahl: erledigtZahl },
    gesperrt: (key) =>
      isGesperrt(key === 'lage' ? 'lagemeldungen' : 'meldungen') ? KEINE_BERECHTIGUNG : undefined,
  });

  const nachladbar = [erledigte, ueberfaellige].find(
    ({ query }, i) => query.hasNextPage && (i === 0 ? isErledigt : !isErledigt),
  );
  const unten = nachladbar && (
    <div className="ll-meldungen-unten">
      <Taste
        laeuft={nachladbar.query.isFetchingNextPage}
        laeuftText="Lädt"
        gesperrt={ohneNetz ? 'ohne Netz' : undefined}
        onClick={() => void nachladbar.query.fetchNextPage()}
      >
        Ältere laden
      </Taste>
    </div>
  );

  const renderLeer = (): ReactNode => {
    if (isSuchend || hinweis) return <Zustandszeile zustand="gefiltertLeer" text="Meldungen" />;
    if (frage) return <p>{LEER[frage]}</p>;
    if (erledigtZahl === null) return <p>Nichts offen.</p>;
    if (erledigtZahl === 0) return <p>Noch keine Meldung.</p>;
    const zuletzt = erledigte.liste[0]?.erledigt_at;
    return (
      <>
        <p>{zuletzt ? `Nichts offen, zuletzt erledigt ${zeit(zuletzt)}.` : 'Nichts offen.'}</p>
        <Taste onClick={() => adresse.setFrage('erledigt')}>Erledigte zeigen</Taste>
      </>
    );
  };

  const erneut = (
    <Taste
      laeuft={quelle.query.isFetching}
      laeuftText="Lädt"
      onClick={() => void Promise.all([quelle.query.refetch(), zahlen.refetch()])}
    >
      Erneut laden
    </Taste>
  );
  const renderListe = (): ReactNode => {
    if (zustand === 'laden') return <Zustandszeile zustand="laedt" text="Meldungen" />;
    if (zustand === 'gesperrt') return <Zustandszeile zustand="keineFreigabe" text="Meldungen" />;
    if (zustand === 'fehler')
      return (
        <div className="ll-meldungen-zeile">
          <Zustandszeile zustand="nichtGeladen" text="Meldungen" />
          {quelle.query.error && <p>{fehlerText(quelle.query.error)}</p>}
          {!ohneNetz && erneut}
        </div>
      );
    if (gezeigt.length === 0)
      return (
        <>
          <div className="ll-meldungen-zeile">{renderLeer()}</div>
          {unten}
        </>
      );
    return (
      <Zeilen<number>
        gruppen={gruppen.map(({ key, meldungen }) => ({
          key,
          titel: GRUPPE_TITEL[key],
          // Von den erledigten sind nie alle geladen: Es zählt der Server, nur die Suche zählt selbst.
          zahl: isErledigt && !isSuchend ? erledigtZahl : meldungen.length,
          zeilen: meldungen.map((m: Meldung) => ({
            key: m.id,
            id: zeileId(m.id),
            inhalt: (
              <MeldungZeile
                meldung={m}
                bearbeiter={bearbeiterVon(m) ?? undefined}
                auftrag={auftragVon(m)}
                jetzt={jetzt}
                zeit={zeit}
              />
            ),
            neben: key === 'zuerst' && darf && m.bestaetigung_pflicht && !m.ist_bestaetigt && (
              <ZeileBestaetigen
                meldung={m}
                gesperrt={ohneNetz ? UEBER_FUNK : undefined}
                ziel={adresseVon(m.id)}
                bestaetige={schritte.bestaetige}
              />
            ),
          })),
        }))}
        aktiv={isNichtGefunden ? null : meldungId}
        onWahl={(id) => platz.open(`?meldung=${id}`)}
        unten={unten}
      />
    );
  };

  const isAlt = isStandVeraltet(quelle.query);
  const inhalt = (
    <div className="ll-meldungen">
      <Fragenleiste
        fragen={fragen}
        aktiv={frage}
        onFrage={(key) => adresse.setFrage(key as FrageKey | null)}
        suche={{
          beispiel: SUCHE,
          wert: suchtext,
          onWert: setSuchtext,
          laedt: zustand === 'laden',
          ergebnis: !isSuchend
            ? ''
            : gezeigt.length === 0
              ? 'kein Treffer'
              : `${gezeigt.length} von ${eingegrenzt.length}`,
        }}
      />
      {isNichtGefunden && (
        <div className="ll-meldungen-zeile">
          {/* An der Stelle der Zeile, die es nicht gibt: Geht die Akte zu, landet der Fokus hier. */}
          <p role="status" id={meldungId === null ? undefined : zeileId(meldungId)} tabIndex={-1}>
            Diese Meldung gibt es in diesem Einsatz nicht.
          </p>
          <Taste onClick={platz.close}>Hinweis schließen</Taste>
        </div>
      )}
      {zustand === 'daten' && (isAlt || ohneNetz) && (
        <div className="ll-meldungen-zeile">
          <Zustandszeile
            zustand="alt"
            text={`Stand ${zeitKurz(datenstandAufServeruhr(quelle.query.dataUpdatedAt), konventionen)}${ohneNetz ? ', ohne Netz' : ''}`}
          />
          {!ohneNetz && erneut}
        </div>
      )}
      {hinweis && (
        <div className="ll-meldungen-zeile">
          <p role="status">{hinweis}</p>
          <Taste onClick={adresse.clearEingrenzung}>aufheben</Taste>
        </div>
      )}
      {isSuchend && isErledigt && erledigte.query.hasNextPage && (
        <p className="ll-meldungen-zeile">
          Die Suche trifft nur die {erledigte.liste.length} geladenen von {erledigtZahl ?? '—'}.
        </p>
      )}
      {renderListe()}
    </div>
  );

  return (
    <Seite
      {...meldungenAngaben(sicht)}
      inhalt={inhalt}
      adresse={platz}
      zeile={meldungId === null ? undefined : zeileId(meldungId)}
      platz={
        meldungId !== null &&
        !isNichtGefunden && (
          <MeldungAkte
            key={meldungId}
            einsatzId={einsatzId}
            isOhneNetz={ohneNetz}
            meldung={offen.meldung}
            zustand={offen.zustand}
            fehler={offen.fehler}
            onErneut={offen.erneut}
            jetzt={jetzt}
            zeit={zeit}
            adresse={adresseVon(meldungId)}
            getBearbeiter={bearbeiterVon}
            getAuftrag={auftragVon}
            getSchritt={(m) => getNaechsterSchritt(m, uebernahmeVon(m), { darf, benutzerId })}
            getSperre={(m) => (einsatz ? getSperre(einsatz, ohneNetz, m) : null)}
            schritte={schritte}
            lage={geladeneDaten(lagemeldungen)?.find((l) => l.meldung_id === meldungId)}
            naechste={findNaechste(gruppen, meldungId)}
            onNaechste={(id, von) => {
              setVorige({ id: von, fuer: id });
              platz.open(`?meldung=${id}`, { ersetzt: true });
            }}
            vorige={vorige?.fuer === meldungId ? vorige.id : null}
          />
        )
      }
    />
  );
}

/** Eine Zahl, die fehlt, obwohl ihr Abruf nicht scheiterte, gibt es nicht; dann gilt sie als ladend. */
const toUnbekannt = (z: ReturnType<typeof abrufZustand>) => (z === 'daten' ? 'laden' : z);
