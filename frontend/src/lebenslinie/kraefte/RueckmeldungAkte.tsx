import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useRef, useState } from 'react';
import type { AbrufZustand } from '../../api/abrufZustand';
import { ApiError } from '../../api/client';
import { ladeEinstellungen } from '../../api/einsaetze';
import { ETB_INHALT_MAX } from '../../api/eingabegrenzen';
import { einsatzKeys } from '../../api/queryKeys';
import type {
  EinsatzAnzeige,
  LetzteRueckmeldung,
  MeldungMeldeweg,
  NeueMeldung,
} from '../../api/types';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { anderesJahrGrund } from '../../anzeige/anderesJahrGrund';
import { zeitMitTagwort } from '../../anzeige/zeitDarstellung';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { deuteZeit, GRUND } from '../../anzeige/zeitParser';
import { zukunftGrund } from '../../anzeige/zukunftGrund';
import { useAuth } from '../../auth/AuthContext';
import { useUngewoehnlich } from '../../components/ungewoehnlich';
import { useMinutenTakt } from '../../components/useMinutenTakt';
import { istSpiegel } from '../../einsatz/schreibrecht';
import { useStandardRufname } from '../../etb/useStandardRufname';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import { MELDEWEG_WORT, RUECKMELDUNG_INHALT } from '../../meldungen/rueckmeldung';
import { erfasseMeldungOfflineFaehig } from '../../offline/schreiben';
import { serverJetzt } from '../../offline/serveruhr';
import { useOhneVerbindung } from '../../offline/verbindung';
import { vorgemerktText } from '../../offline/vorgemerktText';
import { KONTEXT_FUNKRUFNAME, merkeZuletzt } from '../../stammdaten/zuletztVerwendet';
import { kraefteuebersichtPfad } from '../../routing/deeplinks';
import { Akte, Feld, scheiterText, Taste, useQuittung, Wahl, Zustandszeile } from '../bausteine';
import { useUmstaende } from '../rahmen/useUmstaende';
import { EntwurfZeile } from './EntwurfZeile';
import { rueckmeldungFolge, zitatText } from './folge';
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

interface RueckmeldungAkteProps {
  einsatz: EinsatzAnzeige;
  /** Fehlt, solange die Einheiten laden, und wenn es sie nicht mehr gibt; ein begonnenes Formular bleibt. */
  zeile: RasterZeile | undefined;
  zustand: AbrufZustand;
  /** „1815, fällig 2015“ */
  frist: string;
  letzte: LetzteRueckmeldung | undefined;
  gesperrt?: string;
}

const ZUSTAND = { laden: 'laedt', fehler: 'nichtGeladen', gesperrt: 'keineFreigabe' } as const;

/** Eine Rückmeldung der Einheit eintragen, im Seitenplatz neben der Tafel. */
export function RueckmeldungAkte({ zeile, zustand, gesperrt, ...rest }: RueckmeldungAkteProps) {
  const { ding, fehlt } = useLetzterStand(zeile);
  if (ding)
    return (
      <RueckmeldungFormular
        zeile={ding}
        gesperrt={
          !fehlt
            ? gesperrt
            : zustand === 'daten'
              ? 'Einheit wurde aufgelöst'
              : unbekanntText('Einheiten', zustand)
        }
        {...rest}
      />
    );
  return (
    <Akte titel="Rückmeldung" kopf={null} fuss={null}>
      {zustand === 'daten' ? (
        <p className="ll-akte-satz">Diese Einheit gibt es nicht mehr.</p>
      ) : (
        <Zustandszeile zustand={ZUSTAND[zustand]} text="Einheiten" />
      )}
    </Akte>
  );
}

const WEGE = (Object.keys(MELDEWEG_WORT) as MeldungMeldeweg[]).map((wert) => ({
  wert,
  text: MELDEWEG_WORT[wert],
}));

interface Eingaben {
  text: string;
  weg: MeldungMeldeweg;
  zeitText: string;
}

/** Der häufigste Fall steht schon da: Dann genügt ein Druck. */
const LEER: Eingaben = { text: RUECKMELDUNG_INHALT, weg: 'funk', zeitText: 'jetzt' };

const isJetzt = (text: string) => /^\s*(j|jetzt)?\s*$/i.test(text);

function RueckmeldungFormular({
  einsatz,
  zeile,
  frist,
  letzte,
  gesperrt,
}: Omit<RueckmeldungAkteProps, 'zeile' | 'zustand'> & { zeile: RasterZeile }) {
  const { id: einsatzId } = einsatz;
  const { benutzer } = useAuth();
  const qc = useQueryClient();
  const melde = useQuittung();
  const { konventionen } = useAnzeigeKonventionen();
  const eigeneStelle = useStandardRufname().standard;
  const isOffline = useOhneVerbindung();
  const isFussKnapp = useIsFussKnapp();
  const { hand } = useUmstaende();
  const jetzt = dayjs(useMinutenTakt());
  const einstellungen = useQuery({
    queryKey: einsatzKeys.einstellungen(einsatzId),
    queryFn: () => ladeEinstellungen(einsatzId),
  }).data;

  const ziel = `${kraefteuebersichtPfad(einsatzId)}?rueckmeldung=${zeile.einheitId}`;
  const entwurf = useEntwurf(ziel, LEER);
  const { text, weg, zeitText } = entwurf.werte;
  const [fehlt, setFehlt] = useState<{ feld: 'text' | 'zeit'; grund: string } | null>(null);
  /** Hält auch zwischen zwei Drücken vor dem nächsten Bild. */
  const unterwegs = useRef(false);
  const { flaeche, beginSenden, meldeErfolg, meldeAblehnung, track, isUnterwegs, isEbenGeoeffnet } =
    useFormular({
      ziel,
      hasFehler: fehlt !== null,
      isTippbereit: true,
    });

  const deutung = isJetzt(zeitText)
    ? { ok: true as const, zeitpunkt: null }
    : deuteZeit(zeitText, {
        zone: konventionen.zeitzone,
        jetzt: serverJetzt(),
        art: 'ereignis',
      });
  const zeit = deutung.ok ? deutung.zeitpunkt : null;
  const ungewoehnlich = useUngewoehnlich(
    zeit,
    (z) => zukunftGrund(z, serverJetzt()) ?? anderesJahrGrund(z, konventionen, serverJetzt()),
    (a, b) => a?.valueOf() === b?.valueOf(),
  );

  const { bezeichnung: name } = zeile;
  const mutation = useMutation({
    // Die Funktion merkt ohne Netz selbst vor; die Vorgabe hielte die Mutation an.
    networkMode: 'always',
    mutationFn: (daten: NeueMeldung) => {
      if (!benutzer) throw new Error('Nicht angemeldet');
      return track(() => erfasseMeldungOfflineFaehig(benutzer.id, einsatzId, daten));
    },
    onSuccess: (ergebnis, daten) => {
      meldeErfolg();
      melde({
        text:
          ergebnis.zustand === 'vorgemerkt'
            ? vorgemerktText(ergebnis.grund, `Rückmeldung von ${name}`)
            : ergebnis.zustand === 'beantragt'
              ? `Beantragt: Rückmeldung von ${name}`
              : `Rückmeldung ${name} eingetragen, Meldung ${ergebnis.daten.lfd_nr}`,
      });
      entwurf.verwerfen();
      merkeZuletzt(KONTEXT_FUNKRUFNAME, daten.absender, daten.empfaenger ?? undefined);
      // Darunter liegen auch die Rückmeldungen je Einheit.
      if (ergebnis.zustand === 'gesendet')
        void qc.invalidateQueries({ queryKey: einsatzKeys.meldungen(einsatzId) });
    },
    onError: (e) => {
      entwurf.reject(scheiterText('Nicht eingetragen', e), {
        isNeueKennung: e instanceof ApiError && e.status === 409,
      });
      meldeAblehnung(scheiterText(`Rückmeldung ${name} nicht eingetragen`, e));
    },
    onSettled: () => {
      unterwegs.current = false;
    },
  });

  const change = (neu: Partial<Eingaben>) => {
    setFehlt(null);
    entwurf.change(neu);
  };
  const submit = () => {
    if (unterwegs.current || isUnterwegs || gesperrt || isEbenGeoeffnet()) return;
    const inhalt = text.trim();
    if (!inhalt) return setFehlt({ feld: 'text', grund: 'Text fehlt' });
    if (inhalt.length > ETB_INHALT_MAX)
      return setFehlt({
        feld: 'text',
        grund: `Zu lang: ${inhalt.length} von höchstens ${ETB_INHALT_MAX} Zeichen`,
      });
    if (!deutung.ok)
      return setFehlt({
        feld: 'zeit',
        grund:
          deutung.grund === GRUND.unlesbar ? 'Zeit nicht lesbar. Beispiel: 1405' : deutung.grund,
      });
    if (!ungewoehnlich.vorAbsenden(zeit)) return;
    setFehlt(null);
    unterwegs.current = true;
    beginSenden();
    entwurf.reject(null);
    mutation.mutate({
      einheit_id: zeile.einheitId ?? undefined,
      absender: zeile.funkrufname?.trim() || name,
      empfaenger: eigeneStelle?.an || undefined,
      meldeweg: weg,
      inhalt,
      meldungsart: 'rueckmeldung',
      prioritaet: 'normal',
      richtung: 'intern',
      ereigniszeit: alsBackendZeit(zeit ?? serverJetzt()),
      bestaetigung_pflicht: false,
      client_id: entwurf.kennung,
    });
  };

  const auto = einstellungen
    ? (einstellungen.auto_etb_eintraege ?? einstellungen.org_defaults?.auto_etb_eintraege)
    : undefined;
  /** Auch aus einem früheren Formular: Es ist derselbe Entwurf, und mit der Antwort endet er. */
  const laeuft = mutation.isPending || isUnterwegs;
  const ablehnung = entwurf.grund;
  // Der Fokus bleibt dabei an der Taste, denn ihr zweiter Druck bestätigt. Das Feld kann außer Sicht sein.
  const nachfrage = !ungewoehnlich.bereit
    ? null
    : zukunftGrund(zeit, serverJetzt())
      ? 'Zeit liegt in der Zukunft'
      : `Zeit ${ungewoehnlich.grund}`;
  const meldung = ablehnung ? kurzText(ablehnung) : (fehlt?.grund ?? nachfrage);
  const zeitGrund = fehlt?.feld === 'zeit' ? fehlt.grund : nachfrage;
  // Mit Handschuh steht sie immer unter den Feldern: Im Fuß nähme sie am Tablet zwei Zeilen Platz.
  const isFolgeImFormular = (isFussKnapp && !!meldung) || hand === 'handschuh';
  const folge = rueckmeldungFolge({
    isSpiegel: istSpiegel(einsatz),
    isOffline,
    autoEtb: einstellungen && auto !== 0,
    weg,
    zeit: deutung.ok ? zeitMitTagwort(zeit ?? jetzt, konventionen, jetzt) : null,
  });
  return (
    <Akte
      titel={`Rückmeldung ${name}`}
      kopf={frist}
      fuss={
        <FormularFuss
          flaeche={flaeche}
          meldung={meldung}
          folge={folge}
          isFolgeImFormular={isFolgeImFormular}
        >
          <Taste
            haupt
            // Den eigenen Weg über den Server sperrt schon `laeuft`.
            gesperrt={laeuft ? undefined : gesperrt}
            laeuft={laeuft}
            laeuftText="Wird gespeichert"
            kuerzel="Strg+Enter"
            onClick={submit}
          >
            {ungewoehnlich.bereit ? 'Trotzdem eintragen' : 'Rückmeldung eintragen'}
          </Taste>
        </FormularFuss>
      }
    >
      <div ref={flaeche} className="ll-formular">
        <FormularMeldung ablehnung={ablehnung} />
        <EntwurfZeile
          seit={entwurf.seitVorher}
          laeuft={laeuft}
          onVerwerfen={() => entwurf.verwerfen()}
        />
        <Feld
          name="Wortlaut"
          mehrzeilig
          wert={text}
          vorschlag={RUECKMELDUNG_INHALT}
          onWert={(neu) => change({ text: neu })}
          onUebernehmen={submit}
          laeuft={laeuft}
          fehler={fehlt?.feld === 'text' ? fehlt.grund : undefined}
          grundImFuss={meldung === fehlt?.grund}
        />
        <Wahl
          name="Weg"
          wert={weg}
          optionen={WEGE}
          laeuft={laeuft}
          onWahl={(neu) => change({ weg: neu })}
        />
        <Feld
          name="Zeit"
          art="zeit"
          wert={zeitText}
          onWert={(neu) => change({ zeitText: neu })}
          onUebernehmen={submit}
          laeuft={laeuft}
          fehler={
            fehlt?.feld === 'zeit'
              ? fehlt.grund
              : ungewoehnlich.grund
                ? `Zeit ${ungewoehnlich.grund}`
                : undefined
          }
          grundImFuss={zeitGrund !== null && meldung === zeitGrund}
        />
        {letzte && <p className="ll-akte-satz">Zuletzt {zitatText(letzte)}</p>}
        {isFolgeImFormular && <FormularFolgen titel="Was daraus wird" saetze={[folge]} />}
      </div>
    </Akte>
  );
}
