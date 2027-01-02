import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { deuteZeit, GRUND } from '../../anzeige/zeitParser';
import { zukunftGrund } from '../../anzeige/zukunftGrund';
import { abrufZustand, geladeneDaten } from '../../api/abrufZustand';
import { ladeBetreuung } from '../../api/betreuung';
import { ladeEinsatz } from '../../api/einsaetze';
import {
  ladeKrankenhaeuser,
  ladeTransportmittel,
  registrierAnzeige,
} from '../../api/einsatzPerson';
import { EINSATZNUMMER_MAX } from '../../api/eingabegrenzen';
import { einsatzKeys } from '../../api/queryKeys';
import type { Person, VerbleibArt } from '../../api/types';
import { zielmodulGrund } from '../../components/nurAnsicht';
import { useModulFreigaben, useSprungSperreStand } from '../../einsatz/useSprungSperre';
import { serverJetzt } from '../../offline/serveruhr';
import { FACHRICHTUNG_WORT } from '../../personen/personMeta';
import {
  ENTLASSEN_AN_OPTIONEN,
  GEGEN_RAT_OPTIONEN,
  rettungsmittelOptionen,
  sichtbareVerbleibAngaben,
  stellenOptionen,
  uebergabeBody,
  UNTERSCHRIFT_OPTIONEN,
  VERBLEIB_ART_OPTIONEN,
  verbleibAusRettungsmittel,
  verbleibBody,
  verbleibStartwerte,
  zielMitZielklinik,
  zielNachArtwechsel,
  zielNachStellenwahl,
  type VerbleibFormWerte,
} from '../../personen/verbleibErfassungKern';
import { pruefeLaenge } from '../auftraege/pruefeLaenge';
import { Feld, Klappe, Taste, Wahl } from '../bausteine';
import { EntwurfZeile } from '../kraefte/EntwurfZeile';
import { useEntwurf, useHasEntwurf } from '../kraefte/useEntwurf';
import { betroffenWeg } from '../kraefte/useRueckwege';
import { eintragVerb, handlungZiel, INS_TAGEBUCH, type HandlungArgs } from './blickHandlung';
import { VorschlagFeld } from './VorschlagFeld';

/** Der Inhalt und der Fuß einer offenen Handlung. */
export interface HandlungTeile {
  inhalt: ReactNode;
  fuss: ReactNode;
}

/** Was die Taste sagt und was danach geschah. */
const TEXT: Record<VerbleibArt, (nr: string) => readonly [string, string]> = {
  transport: (nr) => [`${nr} auf Transport setzen`, `${nr} auf Transport gesetzt`],
  notunterkunft: (nr) => [`${nr} in Notunterkunft melden`, `${nr} in Notunterkunft gemeldet`],
  entlassung: (nr) => [`${nr} vor Ort entlassen`, `${nr} vor Ort entlassen`],
  vor_ort: (nr) => [`${nr} vor Ort belassen`, `${nr} vor Ort belassen`],
  verstorben: (nr) => [
    `${nr}: Verbleib des Leichnams eintragen`,
    `${nr}: Verbleib des Leichnams eingetragen`,
  ],
};
const ARTEN = VERBLEIB_ART_OPTIONEN.map(({ value, label }) => ({ wert: value, text: label }));
const nameArt = (art: VerbleibArt) => ARTEN.find((a) => a.wert === art)!.text;

const toOptionen = <T,>(alle: readonly { value: T; label: string }[]) => [
  ...alle.map(({ value, label }) => ({ wert: value as T | null, text: label })),
  { wert: null, text: 'ohne Angabe' },
];
const ENTLASSEN_AN = toOptionen(ENTLASSEN_AN_OPTIONEN);
const GEGEN_RAT = toOptionen(GEGEN_RAT_OPTIONEN);
const UNTERSCHRIFT = toOptionen(UNTERSCHRIFT_OPTIONEN);

const buildStart = (p: Person): VerbleibFormWerte =>
  verbleibStartwerte(verbleibAusRettungsmittel(p), p.transport_zielklinik);
const leerZuNichts = (text: string | undefined) => text?.trim() || undefined;

/** Fahrzeuge und Krankenhäuser zum Antippen; ohne sie geht es mit dem getippten Wort. */
function useTransportVorschlaege(einsatzId: number, person: Person, enabled: boolean) {
  const fahrzeuge = useQuery({
    queryKey: einsatzKeys.personenTransportmittel(einsatzId),
    queryFn: () => ladeTransportmittel(einsatzId),
    enabled,
  });
  const haeuser = useQuery({
    queryKey: einsatzKeys.personenKrankenhaeuser(einsatzId),
    queryFn: () => ladeKrankenhaeuser(einsatzId),
    enabled,
  });
  const fach = person.transport_fachrichtung;
  const passt = (h: { specialties: readonly string[] }) => !!fach && h.specialties.includes(fach);
  const alle = (enabled && geladeneDaten(haeuser)) || [];
  return {
    fahrzeuge: rettungsmittelOptionen(enabled ? geladeneDaten(fahrzeuge) : undefined).flatMap((g) =>
      g.options.map(({ value, label, einsatzFahrzeugId }) => ({
        key: `${g.label} ${value}`,
        wert: value,
        dazu: [
          label.startsWith(`${value} · `) && label.slice(value.length + 3),
          einsatzFahrzeugId !== undefined && 'im Einsatz',
        ]
          .filter(Boolean)
          .join(', '),
        einsatzFahrzeugId,
      })),
    ),
    haeuser: [...alle.filter(passt), ...alle.filter((h) => !passt(h))].map((h) => ({
      key: String(h.id),
      wert: h.name,
      dazu: [h.location, passt(h) && FACHRICHTUNG_WORT[fach!]].filter(Boolean).join(', '),
    })),
  };
}

/** Die Stellen der Betreuung, nur für die Notunterkunft und nur, wer das Modul lesen darf. */
function useStellen(einsatzId: number, isGefragt: boolean) {
  const isFrei = useSprungSperreStand(einsatzId)('betreuung') === 'frei';
  const enabled = isGefragt && isFrei;
  const query = useQuery({
    queryKey: einsatzKeys.betreuung(einsatzId),
    queryFn: () => ladeBetreuung(einsatzId),
    enabled,
  });
  // Der Einsatz steht im Speicher der Seite; fehlt er, entscheidet der Server.
  const { data: einsatz } = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: false,
  });
  const freigaben = useModulFreigaben(einsatzId);
  return {
    stellen: (enabled && geladeneDaten(query)?.stellen) || [],
    isNichtDa: enabled && abrufZustand(query) === 'fehler',
    /** Die Aufnahme belegt die Stelle: Ohne das Recht dort geht der Verbleib ohne sie. */
    grund: zielmodulGrund(einsatz, 'betreuung', freigaben),
  };
}

/** Den Verbleib eintragen: erst die Art, dann nur, was zu ihr gehört. */
export function useVerbleib({
  einsatzId,
  person: p,
  lage,
  schritte,
  handlung: { run, laeuftAn },
  riegel,
  isOffen,
  onEnde,
  uhsName,
}: HandlungArgs & {
  /** In welcher Hilfsstelle sie liegt; `null`, wenn in keiner. */
  uhsName: string | null;
}): HandlungTeile {
  const nr = registrierAnzeige(p.registrier_nr);
  const ziel = handlungZiel(einsatzId, p.id, 'verbleib');
  const start = buildStart(p);
  const entwurf = useEntwurf<VerbleibFormWerte>(ziel, start);
  // Die Vorbelegung folgt der Liste, bis jemand etwas ändert.
  const werte = useHasEntwurf(ziel) ? entwurf.werte : start;
  const change = (neu: Partial<VerbleibFormWerte>) => entwurf.change({ ...werte, ...neu });
  const { art } = werte;
  /** Welche Stelle ein Ziel von Hand gelöst hat: Der Verbleib nennte sonst die eine und belegte die andere. */
  const [geloest, setGeloest] = useState<string | null>(null);

  const vorschlaege = useTransportVorschlaege(einsatzId, p, isOffen && art === 'transport');
  const { stellen, isNichtDa, grund } = useStellen(einsatzId, isOffen && art === 'notunterkunft');
  const findStelle = (id: number | null | undefined) => stellen.find((s) => s.id === id);

  const sachen = [betroffenWeg(p.id)];
  const laeuft = laeuftAn(sachen);
  const chooseArt = (neu: VerbleibArt) => {
    if (riegel.gesperrt()) return;
    setGeloest(null);
    const isOhneStelle = neu !== 'notunterkunft' && werte.betreuungsstelle_id != null;
    const bisher = isOhneStelle
      ? zielNachArtwechsel({
          art: neu,
          ziel: werte.ziel,
          gewaehlt: findStelle(werte.betreuungsstelle_id),
        })
      : werte.ziel;
    change({
      art: neu,
      ziel: zielMitZielklinik({ art: neu, ziel: bisher, zielklinik: p.transport_zielklinik }),
      ...(isOhneStelle && { betreuungsstelle_id: null }),
    });
  };
  const changeZiel = (neu: string) => {
    const isStelle = werte.betreuungsstelle_id != null;
    if (isStelle) setGeloest(findStelle(werte.betreuungsstelle_id)?.bezeichnung ?? 'Die Stelle');
    change({ ziel: neu, ...(isStelle && { betreuungsstelle_id: null }) });
  };
  const chooseStelle = (id: number | null) => {
    setGeloest(null);
    change({
      betreuungsstelle_id: id,
      ziel: zielNachStellenwahl({
        ziel: werte.ziel,
        vorher: findStelle(werte.betreuungsstelle_id),
        neu: findStelle(id),
      }),
    });
  };

  const angaben = sichtbareVerbleibAngaben(art, werte);
  const nummerFehler = angaben.einsatznummer
    ? pruefeLaenge(werte.leitstelle_einsatznummer ?? null, EINSATZNUMMER_MAX)
    : undefined;
  const findLuecke = (): string | undefined => {
    if (!art) return 'Art wählen';
    if (art === 'transport' && !werte.transportmittel?.trim()) return 'Rettungsmittel fehlt';
    if (art === 'notunterkunft' && werte.betreuungsstelle_id != null && grund) return grund;
    return nummerFehler && 'Einsatznummer zu lang';
  };
  const send = async () => {
    if (!art || riegel.gesperrt()) return;
    const daten = verbleibBody(
      {
        ...werte,
        art,
        ziel: leerZuNichts(werte.ziel),
        transportmittel: leerZuNichts(werte.transportmittel),
        notiz: leerZuNichts(werte.notiz),
      },
      !grund,
    );
    const isGelungen = await run({
      vorgang: 'verbleib',
      sachen,
      betrifft: () => sachen,
      send: () =>
        schritte.setzeVerbleib(p, daten, {
          gesendet: TEXT[art](nr)[1],
          was: `${nr}: ${nameArt(art)}`,
        }),
      scheitert: `Verbleib von ${nr} nicht eingetragen`,
    });
    if (isGelungen) entwurf.clear();
    onEnde(isGelungen);
  };

  const verb = eintragVerb(lage);
  const weitere = [
    angaben.einsatznummer && werte.leitstelle_einsatznummer,
    angaben.gegenRat && werte.gegen_rat,
    werte.notiz?.trim(),
  ].some(Boolean);
  const isAustritt = uhsName !== null && !!art && art !== 'vor_ort';
  return {
    inhalt: (
      <>
        <EntwurfZeile seit={entwurf.seitVorher} laeuft={laeuft} onVerwerfen={entwurf.clear} />
        <Wahl
          name="Art"
          wert={art ?? null}
          optionen={ARTEN}
          onWahl={chooseArt}
          laeuft={laeuft}
          ohneEntwurf
        />
        {art === 'transport' && (
          <>
            <VorschlagFeld
              name="Rettungsmittel"
              wert={werte.transportmittel ?? ''}
              // Eingetippt ist es ein fremdes Fahrzeug, auch wenn der Name ähnlich klingt.
              onWert={(transportmittel) => change({ transportmittel, einsatz_fahrzeug_id: null })}
              onWahl={(o) =>
                change({
                  transportmittel: o.wert,
                  einsatz_fahrzeug_id: o.einsatzFahrzeugId ?? null,
                })
              }
              optionen={vorschlaege.fahrzeuge}
              laeuft={laeuft}
            />
            {werte.einsatz_fahrzeug_id != null && (
              <p className="ll-akte-satz ll-akte-neben">
                Fahrzeug aus dem Einsatz: Die Übergabe wird später quittiert.
              </p>
            )}
          </>
        )}
        {art === 'notunterkunft' && (stellen.length > 0 || werte.betreuungsstelle_id != null) && (
          <Wahl
            name="Betreuungsstelle, freiwillig"
            wert={werte.betreuungsstelle_id ?? null}
            optionen={[
              ...stellenOptionen([...stellen]).map(({ value }) => {
                const s = findStelle(value)!;
                return {
                  wert: value as number | null,
                  text: s.bezeichnung,
                  zusatz: s.status === 'geschlossen' ? 'geschlossen' : undefined,
                  gesperrt: grund,
                };
              }),
              // Ihr Name ist mit dem Recht an der Betreuung weg, die Wahl nicht.
              ...(werte.betreuungsstelle_id != null && !findStelle(werte.betreuungsstelle_id)
                ? [
                    {
                      wert: werte.betreuungsstelle_id as number | null,
                      text: 'gewählte Stelle',
                      gesperrt: grund,
                    },
                  ]
                : []),
              { wert: null, text: 'ohne Stelle' },
            ]}
            onWahl={chooseStelle}
            laeuft={laeuft}
            ohneEntwurf
          />
        )}
        {isNichtDa && (
          <p className="ll-akte-satz">
            Betreuungsstellen nicht geladen. Das Ziel lässt sich eintippen.
          </p>
        )}
        {art && (
          <VorschlagFeld
            name="Ziel"
            wert={werte.ziel ?? ''}
            onWert={changeZiel}
            onWahl={(o) => change({ ziel: o.wert })}
            optionen={art === 'transport' ? vorschlaege.haeuser : []}
            laeuft={laeuft}
          />
        )}
        {art === 'notunterkunft' && geloest && (
          <p role="status" className="ll-akte-satz ll-akte-neben">
            {geloest} ist nicht mehr gewählt.
          </p>
        )}
        {angaben.entlassenAn && (
          <Wahl
            name="Entlassen an"
            wert={werte.entlassen_an ?? null}
            optionen={ENTLASSEN_AN}
            onWahl={(neu) => change({ entlassen_an: neu })}
            laeuft={laeuft}
            ohneEntwurf
          />
        )}
        {art && (
          <Klappe
            key={art}
            titel="Weitere Angaben"
            zusatz={weitere ? 'ausgefüllt' : undefined}
            offen={!!start.leitstelle_einsatznummer}
          >
            <div className="ll-blick-weitere">
              {angaben.einsatznummer && (
                <Feld
                  name="Einsatznummer der Leitstelle"
                  wert={werte.leitstelle_einsatznummer ?? ''}
                  onWert={(neu) => change({ leitstelle_einsatznummer: neu })}
                  fehler={nummerFehler}
                  laeuft={laeuft}
                  ohneEntwurf
                />
              )}
              {angaben.gegenRat && (
                <Wahl
                  name="Gegen Rat"
                  wert={werte.gegen_rat ?? null}
                  optionen={GEGEN_RAT}
                  onWahl={(neu) => change({ gegen_rat: neu })}
                  laeuft={laeuft}
                  ohneEntwurf
                />
              )}
              {angaben.unterschrift && (
                <Wahl
                  name="Unterschrift"
                  wert={werte.unterschrift ?? null}
                  optionen={UNTERSCHRIFT}
                  onWahl={(neu) => change({ unterschrift: neu })}
                  laeuft={laeuft}
                  ohneEntwurf
                />
              )}
              <Feld
                name="Bemerkung"
                wert={werte.notiz ?? ''}
                onWert={(neu) => change({ notiz: neu })}
                laeuft={laeuft}
                ohneEntwurf
              />
            </div>
          </Klappe>
        )}
      </>
    ),
    fuss: (
      <>
        <Taste haupt gesperrt={findLuecke()} laeuft={laeuft} onClick={() => void send()}>
          {!art
            ? `Verbleib ${verb ?? 'eintragen'}`
            : verb
              ? `${nr}: ${nameArt(art)} ${verb}`
              : TEXT[art](nr)[0]}
        </Taste>
        {art && (
          <p className="ll-akte-folge ll-akte-neben ll-blick-folge">
            {INS_TAGEBUCH}
            {isAustritt && ` Trägt auch aus ${uhsName} aus.`}
          </p>
        )}
      </>
    ),
  };
}

interface UebergabeWerte {
  um: string;
  ziel: string;
}

/** Einen Transport mit einem Fahrzeug aus dem Einsatz abschließen; Ziel und Fahrzeug stehen schon fest. */
export function useUebergabe({
  einsatzId,
  person: p,
  lage,
  schritte,
  handlung: { run, laeuftAn },
  riegel,
  onEnde,
}: HandlungArgs): HandlungTeile {
  const nr = registrierAnzeige(p.registrier_nr);
  const ziel = handlungZiel(einsatzId, p.id, 'uebergabe');
  const start = { um: '', ziel: p.aktuelles_verbleib_ziel ?? '' };
  const entwurf = useEntwurf<UebergabeWerte>(ziel, start);
  const werte = useHasEntwurf(ziel) ? entwurf.werte : start;
  const { konventionen } = useAnzeigeKonventionen();
  const [fehler, setFehler] = useState<string>();
  const change = (neu: Partial<UebergabeWerte>) => {
    setFehler(undefined);
    entwurf.change({ ...werte, ...neu });
  };
  const sachen = [betroffenWeg(p.id)];
  const laeuft = laeuftAn(sachen);

  /** Leer heißt jetzt; `null`, wenn die Zeit nicht gilt. */
  const readZeit = (): { zeitpunkt_at?: string } | null => {
    if (!werte.um.trim()) return {};
    const jetzt = serverJetzt();
    const deutung = deuteZeit(werte.um, { zone: konventionen.zeitzone, jetzt, art: 'ereignis' });
    const grund = deutung.ok
      ? zukunftGrund(deutung.zeitpunkt, jetzt) && 'Zeit liegt in der Zukunft'
      : deutung.grund === GRUND.unlesbar
        ? 'Zeit nicht lesbar. Beispiel: 1405'
        : deutung.grund;
    setFehler(grund ?? undefined);
    if (grund || !deutung.ok) return null;
    return deutung.zeitpunkt ? { zeitpunkt_at: alsBackendZeit(deutung.zeitpunkt) } : {};
  };
  const send = async () => {
    if (riegel.gesperrt()) return;
    const zeit = readZeit();
    if (!zeit) return;
    const isGelungen = await run({
      vorgang: 'uebergabe',
      sachen,
      betrifft: () => sachen,
      send: () =>
        schritte.setzeVerbleib(p, uebergabeBody(p, { ziel: werte.ziel, ...zeit }), {
          gesendet: `${nr}: Übergabe quittiert`,
          was: `${nr}: Übergabe`,
        }),
      scheitert: `Übergabe von ${nr} nicht quittiert`,
    });
    if (isGelungen) entwurf.clear();
    onEnde(isGelungen);
  };
  return {
    inhalt: (
      <>
        <EntwurfZeile seit={entwurf.seitVorher} laeuft={laeuft} onVerwerfen={entwurf.clear} />
        <Feld
          name="Übergeben um"
          art="zeit"
          beispiel="jetzt"
          wert={werte.um}
          onWert={(um) => change({ um })}
          fehler={fehler}
          laeuft={laeuft}
          ohneEntwurf
        />
        <Feld
          name="Ziel"
          // Leer gilt das bisherige (`uebergabeBody`), so wie „jetzt“ bei der Zeit.
          beispiel={p.aktuelles_verbleib_ziel ?? undefined}
          wert={werte.ziel}
          onWert={(neu) => change({ ziel: neu })}
          laeuft={laeuft}
          ohneEntwurf
        />
      </>
    ),
    fuss: (
      <>
        <Taste haupt laeuft={laeuft} onClick={() => void send()}>
          Übergabe von {nr} {eintragVerb(lage) ?? 'quittieren'}
        </Taste>
        <p className="ll-akte-folge ll-akte-neben ll-blick-folge">{INS_TAGEBUCH}</p>
      </>
    ),
  };
}
