import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useRef, useState } from 'react';
import type { AbrufZustand } from '../../api/abrufZustand';
import { ApiError, fehlerText } from '../../api/client';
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
import { zeitKurz } from '../../anzeige/zeitDarstellung';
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
import { neueClientId } from '../../offline/clientId';
import { erfasseMeldungOfflineFaehig } from '../../offline/schreiben';
import { serverJetzt } from '../../offline/serveruhr';
import { useOhneVerbindung } from '../../offline/verbindung';
import { vorgemerktText } from '../../offline/vorgemerktText';
import { KONTEXT_FUNKRUFNAME, merkeZuletzt } from '../../stammdaten/zuletztVerwendet';
import { kraefteuebersichtPfad } from '../../routing/deeplinks';
import { Akte, Feld, Taste, useAkteEntwurf, useQuittung, Wahl, Zustandszeile } from '../bausteine';
import { rueckmeldungFolge, WEG } from './folge';
import { unbekanntText } from './kraefteText';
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
/** Reicht, um die Meldung wiederzuerkennen; der ganze Wortlaut steht im ETB. */
const ZITAT_MAX = 120;
const zitat = (text: string) =>
  text.length > ZITAT_MAX ? `${text.slice(0, ZITAT_MAX).trimEnd()}…` : text;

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
  const { begin, verwerfen } = useAkteEntwurf();
  const { konventionen } = useAnzeigeKonventionen();
  const eigeneStelle = useStandardRufname().standard;
  const isOffline = useOhneVerbindung();
  const jetzt = dayjs(useMinutenTakt());
  const einstellungen = useQuery({
    queryKey: einsatzKeys.einstellungen(einsatzId),
    queryFn: () => ladeEinstellungen(einsatzId),
  }).data;

  const [text, setText] = useState('');
  const [weg, setWeg] = useState<MeldungMeldeweg>('funk');
  const [zeitText, setZeitText] = useState('jetzt');
  const [fehlt, setFehlt] = useState<{ feld: 'text' | 'zeit'; grund: string } | null>(null);
  /** Bleibt über einen Fehler hinweg gleich, damit ein zweiter Versuch nichts verdoppelt. */
  const [clientId, setClientId] = useState(neueClientId);
  /** Hält auch zwischen zwei Drücken vor dem nächsten Bild. */
  const unterwegs = useRef(false);
  const { flaeche, beginSenden, meldeErfolg, meldeAblehnung, track, isUnterwegs } = useFormular({
    ziel: `${kraefteuebersichtPfad(einsatzId)}?rueckmeldung=${zeile.einheitId}`,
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
  const zukunft = useUngewoehnlich(
    zeit,
    (z) => zukunftGrund(z, serverJetzt()),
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
      verwerfen();
      merkeZuletzt(KONTEXT_FUNKRUFNAME, daten.absender, daten.empfaenger ?? undefined);
      // Darunter liegen auch die Rückmeldungen je Einheit.
      if (ergebnis.zustand === 'gesendet')
        void qc.invalidateQueries({ queryKey: einsatzKeys.meldungen(einsatzId) });
    },
    onError: (e) => {
      // Die Kennung steht schon für eine andere Meldung; mit ihr käme diese nie durch.
      if (e instanceof ApiError && e.status === 409) setClientId(neueClientId());
      meldeAblehnung(`Rückmeldung ${name} nicht eingetragen: ${fehlerText(e)}`);
    },
    onSettled: () => {
      unterwegs.current = false;
    },
  });

  const change = () => {
    setFehlt(null);
    if (mutation.isError) mutation.reset();
  };
  const submit = () => {
    if (unterwegs.current || isUnterwegs || gesperrt) return;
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
    if (!zukunft.vorAbsenden(zeit)) return;
    setFehlt(null);
    unterwegs.current = true;
    beginSenden();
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
      client_id: clientId,
    });
  };

  const auto = einstellungen
    ? (einstellungen.auto_etb_eintraege ?? einstellungen.org_defaults?.auto_etb_eintraege)
    : undefined;
  const laeuft = mutation.isPending;
  /** Auch die eines früheren Formulars: Bis sie durch ist, lässt sich tippen, aber nicht senden. */
  const isWartend = laeuft || isUnterwegs;
  const ablehnung = mutation.isError ? `Nicht eingetragen: ${fehlerText(mutation.error)}` : null;
  return (
    <Akte
      titel={`Rückmeldung ${name}`}
      kopf={frist}
      fuss={
        <>
          {ablehnung && (
            <p className="ll-akte-folge ll-akte-ablehnung" role="alert">
              {ablehnung}
            </p>
          )}
          <p className="ll-akte-folge">
            {rueckmeldungFolge({
              isSpiegel: istSpiegel(einsatz),
              isOffline,
              autoEtb: einstellungen && auto !== 0,
              weg,
              zeit: deutung.ok ? zeitKurz(zeit ?? jetzt, konventionen, jetzt) : null,
            })}
          </p>
          <Taste
            haupt
            // Den eigenen Weg über den Server sperrt schon `laeuft`.
            gesperrt={isWartend ? undefined : gesperrt}
            laeuft={isWartend}
            laeuftText="Wird gespeichert"
            kuerzel="Strg+Enter"
            onClick={submit}
          >
            {zukunft.bereit ? 'Trotzdem eintragen' : 'Rückmeldung eintragen'}
          </Taste>
        </>
      }
    >
      <div ref={flaeche} className="ll-formular">
        {/* Zuerst, weil es der häufigste Fall ist und mit Handschuh sonst darunter verschwände. */}
        <div>
          <Taste
            laeuft={laeuft}
            onClick={() => {
              if (text.includes(RUECKMELDUNG_INHALT)) return;
              change();
              begin();
              setText([text.trim(), RUECKMELDUNG_INHALT].filter(Boolean).join(', '));
            }}
          >
            {RUECKMELDUNG_INHALT}
          </Taste>
        </div>
        <Feld
          name="Wortlaut"
          mehrzeilig
          wert={text}
          onWert={(neu) => {
            change();
            setText(neu);
          }}
          onUebernehmen={submit}
          laeuft={laeuft}
          fehler={fehlt?.feld === 'text' ? fehlt.grund : undefined}
        />
        <Wahl name="Weg" wert={weg} optionen={WEGE} laeuft={laeuft} onWahl={setWeg} />
        <Feld
          name="Zeit"
          art="zeit"
          wert={zeitText}
          onWert={(neu) => {
            change();
            setZeitText(neu);
          }}
          onUebernehmen={submit}
          laeuft={laeuft}
          fehler={
            fehlt?.feld === 'zeit'
              ? fehlt.grund
              : zukunft.grund
                ? `Zeit ${zukunft.grund}`
                : undefined
          }
        />
        {letzte && (
          <p className="ll-akte-satz">
            Zuletzt {WEG[letzte.meldeweg]}: „{zitat(letzte.inhalt)}“
          </p>
        )}
      </div>
    </Akte>
  );
}
