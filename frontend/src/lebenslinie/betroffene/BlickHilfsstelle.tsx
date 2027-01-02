import { useQuery } from '@tanstack/react-query';
import { abrufZustand, geladeneDaten } from '../../api/abrufZustand';
import { registrierAnzeige } from '../../api/einsatzPerson';
import { ladeUhs, listeUhs } from '../../api/einsatzUhs';
import { einsatzKeys } from '../../api/queryKeys';
import type { Person } from '../../api/types';
import { belegtePlaetze } from '../../pages/uhs/uhsLage';
import {
  istUnveraendert,
  OHNE_PLATZ,
  platzWahlOptionen,
  uhsWahlOptionen,
  vorgewaehlterPlatz,
} from '../../personen/uhsAufnahmeKern';
import { Feld, Taste, Wahl, Zustandszeile } from '../bausteine';
import { EntwurfZeile } from '../kraefte/EntwurfZeile';
import { useEntwurf } from '../kraefte/useEntwurf';
import { betroffenWeg } from '../kraefte/useRueckwege';
import { handlungZiel, INS_TAGEBUCH, type HandlungArgs } from './blickHandlung';
import type { HandlungTeile } from './BlickVerbleib';
import { NurAktiviert } from './usePersonSchritte';

interface AufnahmeWerte {
  uhsId: number | null;
  /** `null`, solange die Vorwahl gilt: der für sie reservierte Platz, sonst der Wartebereich. */
  platz: number | null;
  notiz: string;
}

/** „Bett 2 · belegt“ in Name und Grund. */
const splitLabel = (label: string): [string, string | undefined] => {
  const i = label.lastIndexOf(' · ');
  return i < 0 ? [label, undefined] : [label.slice(0, i), label.slice(i + 3)];
};

/** In eine Hilfsstelle aufnehmen oder in eine andere verlegen. Aufgenommen wird erst mit der Taste. */
export function useHilfsstelle({
  einsatzId,
  person: p,
  lage,
  schritte,
  handlung: { run, laeuftAn },
  riegel,
  isOffen,
  onEnde,
  personen,
}: HandlungArgs & {
  /** Alle der Liste: Wer wo liegt, belegt seinen Platz. `null`, solange sie nicht geladen ist. */
  personen: readonly Person[] | null;
}): HandlungTeile {
  const nr = registrierAnzeige(p.registrier_nr);
  const entwurf = useEntwurf<AufnahmeWerte>(handlungZiel(einsatzId, p.id, 'hilfsstelle'), {
    uhsId: null,
    platz: null,
    notiz: '',
  });
  const { uhsId, notiz } = entwurf.werte;

  const listeQuery = useQuery({
    queryKey: einsatzKeys.uhs(einsatzId),
    queryFn: () => listeUhs(einsatzId),
    enabled: isOffen,
  });
  const stand = abrufZustand(listeQuery);
  const liste = (isOffen && geladeneDaten(listeQuery)) || [];
  const uhs = liste.find((u) => u.id === uhsId);
  const isGefragt = isOffen && uhsId !== null;
  const detailQuery = useQuery({
    queryKey: einsatzKeys.uhsDetail(einsatzId, uhsId ?? 0),
    queryFn: () => ladeUhs(einsatzId, uhsId!),
    enabled: isGefragt,
  });
  const plaetze = (isGefragt && geladeneDaten(detailQuery)?.plaetze) || null;

  const aktuell =
    p.aktuelle_uhs_id == null
      ? null
      : { uhsId: p.aktuelle_uhs_id, platzId: p.aktueller_platz_id ?? null };
  const platz = entwurf.werte.platz ?? vorgewaehlterPlatz(plaetze ?? [], p.id);
  const platzOptionen = platzWahlOptionen({
    plaetze: plaetze ?? [],
    belegt: uhsId === null ? new Set() : belegtePlaetze({ id: uhsId }, personen ?? []),
    personId: p.id,
    uhsId,
    aktuell,
  }).map(({ value, label, disabled }) => {
    const [text, dazu] = splitLabel(label);
    return {
      wert: value,
      text,
      zusatz: disabled ? undefined : dazu,
      gesperrt: disabled ? (dazu ?? 'nicht frei') : undefined,
    };
  });

  const sachen = [betroffenWeg(p.id)];
  const laeuft = laeuftAn(sachen);
  const isGeplant = uhs?.status === 'geplant';
  const verb = aktuell ? 'verlegen' : 'aufnehmen';
  const findLuecke = (): string | undefined => {
    if (!uhs) return 'Hilfsstelle wählen';
    if (istUnveraendert(aktuell, uhs.id, platz)) return 'liegt schon dort';
    const gewaehlt = platzOptionen.find((o) => o.wert === platz);
    if (!gewaehlt) return 'Platz ist nicht geladen';
    return gewaehlt.gesperrt && `${gewaehlt.text} ${gewaehlt.gesperrt}`;
  };
  const send = async () => {
    if (!uhs || riegel.gesperrt()) return;
    const isGelungen = await run({
      vorgang: 'hilfsstelle',
      sachen,
      betrifft: () => sachen,
      send: () =>
        schritte.nimmAuf(p, {
          uhs,
          platzId: platz === OHNE_PLATZ ? null : platz,
          notiz: notiz.trim() || null,
        }),
      scheitert: `${nr} nicht ${aktuell ? 'verlegt' : 'aufgenommen'}`,
      nennt: (e) => (e instanceof NurAktiviert ? e.message : undefined),
    });
    if (isGelungen) entwurf.clear();
    onEnde(isGelungen);
  };

  return {
    inhalt: (
      <>
        <EntwurfZeile seit={entwurf.seitVorher} laeuft={laeuft} onVerwerfen={entwurf.clear} />
        {stand !== 'daten' ? (
          <Zustandszeile
            zustand={stand === 'laden' ? 'laedt' : 'nichtGeladen'}
            text="Hilfsstellen"
          />
        ) : liste.some((u) => u.status !== 'aufgeloest' && !u.storniert_at) ? (
          <Wahl
            name="Hilfsstelle"
            wert={uhsId}
            optionen={uhsWahlOptionen(liste).map(({ value, geplant }) => ({
              wert: value as number | null,
              text: liste.find((u) => u.id === value)!.bezeichnung,
              zusatz: geplant ? 'geplant' : undefined,
            }))}
            onWahl={(neu) => {
              if (!riegel.gesperrt()) entwurf.change({ uhsId: neu, platz: null });
            }}
            laeuft={laeuft}
            ohneEntwurf
          />
        ) : (
          <p className="ll-akte-satz">Es gibt noch keine Hilfsstelle, die jemanden aufnimmt.</p>
        )}
        {uhs && (
          <>
            {isGefragt && !plaetze && abrufZustand(detailQuery) === 'fehler' && (
              <p className="ll-akte-satz">
                Plätze nicht geladen: nur der Wartebereich ist wählbar.
              </p>
            )}
            {!personen && (
              <p className="ll-akte-satz">
                Belegung nicht geladen: ein Platz kann schon belegt sein.
              </p>
            )}
            <Wahl
              name="Platz"
              wert={platz}
              optionen={[
                ...platzOptionen.filter((o) => !o.gesperrt),
                ...platzOptionen.filter((o) => o.gesperrt),
              ]}
              onWahl={(neu) => entwurf.change({ platz: neu })}
              laeuft={laeuft}
              ohneEntwurf
            />
            <Feld
              name="Bemerkung, freiwillig"
              wert={notiz}
              onWert={(neu) => entwurf.change({ notiz: neu })}
              laeuft={laeuft}
              ohneEntwurf
            />
          </>
        )}
      </>
    ),
    fuss: (
      <>
        <Taste
          haupt
          // Ohne Verbindung bleibt die Wahl stehen, bis es wieder geht.
          gesperrt={lage.uhsSperre ?? findLuecke()}
          laeuft={laeuft}
          onClick={() => void send()}
        >
          {!uhs
            ? `${nr} ${verb}`
            : isGeplant
              ? `${uhs.bezeichnung} aktivieren und ${nr} ${verb}`
              : `${nr} in ${uhs.bezeichnung} ${verb}`}
        </Taste>
        {uhs && <p className="ll-akte-folge ll-akte-neben ll-blick-folge">{INS_TAGEBUCH}</p>}
      </>
    ),
  };
}
