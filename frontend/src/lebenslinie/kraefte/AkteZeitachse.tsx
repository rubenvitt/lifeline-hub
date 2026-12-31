import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Dayjs } from 'dayjs';
import { useLayoutEffect, useRef, useState } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { dauer } from '../../anzeige/dauer';
import { anderesJahrGrund } from '../../anzeige/anderesJahrGrund';
import { zeitKurz, zeitMitTagwort, zeitpunkt } from '../../anzeige/zeitDarstellung';
import { alsBackendZeit, alsZeitpunkt, tagInZone } from '../../anzeige/zeitEingabe';
import { deuteZeit, GRUND } from '../../anzeige/zeitParser';
import { isNichtGeladen } from '../../api/abrufZustand';
import { ZEITACHSE_GRUND_MAX, ZEITACHSE_NOTIZ_MAX } from '../../api/eingabegrenzen';
import {
  berichtigeEreignis,
  ladeZeitachse,
  streicheEreignis,
  trageNach,
  tragePeriodeNach,
} from '../../api/kraefteZeitachse';
import { einsatzKeys } from '../../api/queryKeys';
import type { Zeitachse, ZeitachseEreignis, ZeitachseNachtragBody } from '../../api/types';
import { grenzeText, istZuLang } from '../../components/zeichenGrenze';
import { ART_WORT, HERKUNFT_WORT, kraftDauern, NACHTRAG_ARTEN } from '../../kraefte/zeitachse';
import { serverJetzt } from '../../offline/serveruhr';
import { Klappe, scheiterText, Taste, Wahl, Zustandszeile } from '../bausteine';
import type { Senden } from './useFormular';
import { useLetzterStand } from './useLetzterStand';
import { useReload } from './useReload';
import { zeitWeg, type Rueckwege } from './useRueckwege';
import { ZeitForm, type Mangel, type Werte } from './ZeitForm';
import { ENDGUELTIG } from './zuordnen';
import './AkteZeitachse.css';

interface AkteZeitachseProps {
  einsatzId: number;
  einheit: { id: number; name: string };
  jetztMs: number;
  /** Fehlt, wo es nur zu lesen gibt: ohne Schreibrecht und an einer aufgelösten Einheit. */
  schreiben?: { gesperrt?: string; wege: Rueckwege; onSenden: Senden };
  /** Ein Verweis führt hierher. */
  offen?: boolean;
}

/** Wohin der Fokus nach einem Formular geht: zu einem Ereignis, sonst zu „Nachtragen“. */
type FokusZiel = number | 'nachtragen';

/** Trägt etwas an der Zeitachse ein; nennt die Ereignisse, die es vorher nicht gab. */
type Eintragen = (
  vorgang: string,
  scheitert: string,
  send: () => Promise<Zeitachse>,
) => Promise<number[]>;

interface FormLage {
  gesperrt?: string;
  laeuft: boolean;
  eintragen: Eintragen;
  onZu: (ziel: FokusZiel) => void;
}

const herkunftText = (e: ZeitachseEreignis) =>
  e.quelle === 'einheit' && e.ursprung_einheit_name
    ? `über ${e.ursprung_einheit_name}`
    : HERKUNFT_WORT[e.quelle];

/** Steht vor jedem Eintrag. */
const FUER_ALLE = `Gilt auch für die Personen der Einheit. ${ENDGUELTIG}`;

const zuLang = (feld: string, wert: string, grenze: number): Mangel | null =>
  istZuLang(wert, grenze) ? { feld, grund: `höchstens ${grenzeText(grenze)} Zeichen` } : null;

const pruefeGrund = ({ Grund }: Werte): Mangel | null =>
  Grund?.trim()
    ? zuLang('Grund', Grund, ZEITACHSE_GRUND_MAX)
    : { feld: 'Grund', grund: 'Grund fehlt' };

/** Liest getippte Zeiten. Ein Ereignis liegt nie in der Zukunft. */
function useZeiten() {
  const { konventionen } = useAnzeigeKonventionen();
  const deute = (text: string | undefined) =>
    /^\s*(j|jetzt)\s*$/i.test(text ?? '')
      ? { ok: true as const, zeitpunkt: serverJetzt() }
      : deuteZeit(text ?? '', {
          zone: konventionen.zeitzone,
          jetzt: serverJetzt(),
          art: 'ereignis',
          keineZukunftstage: true,
        });
  /** Erst nach `mangelAn` rufen. */
  const wire = (text: string) => {
    const deutung = deute(text);
    if (!deutung.ok || !deutung.zeitpunkt) throw new Error(GRUND.unlesbar);
    return alsBackendZeit(deutung.zeitpunkt);
  };
  const isHeute = (z: Dayjs) =>
    tagInZone(z, konventionen.zeitzone) === tagInZone(serverJetzt(), konventionen.zeitzone);
  return {
    kurz: (utc: string) => zeitKurz(utc, konventionen),
    /** Zum Ändern im Feld: heute nur die Uhrzeit, sonst mit vollem Tag, damit er derselbe bleibt. */
    imFeld: (utc: string) =>
      isHeute(alsZeitpunkt(utc)!) ? zeitKurz(utc, konventionen) : zeitpunkt(utc, konventionen),
    wire,
    mangelAn: (feld: string, text: string | undefined): Mangel | null => {
      const deutung = deute(text);
      if (!deutung.ok)
        return {
          feld,
          grund:
            deutung.grund === GRUND.unlesbar ? 'Zeit nicht lesbar. Beispiel: 1405' : deutung.grund,
        };
      return deutung.zeitpunkt ? null : { feld, grund: 'Zeit fehlt' };
    },
    /** „Eintreffen 261810“; `null`, solange dort keine Zeit steht. */
    gelesen: (feld: string, text: string | undefined) => {
      const deutung = deute(text);
      return deutung.ok && deutung.zeitpunkt
        ? `${feld} ${zeitMitTagwort(deutung.zeitpunkt, konventionen)}`
        : null;
    },
    /** Das erste dieser Felder, dessen Zeit in einem anderen Jahr liegt. */
    ungewoehnlichAn: (werte: Werte, felder: readonly string[]): Mangel | null => {
      for (const feld of felder) {
        const deutung = deute(werte[feld]);
        const grund = deutung.ok
          ? anderesJahrGrund(deutung.zeitpunkt, konventionen, serverJetzt())
          : null;
        if (grund) return { feld, grund: `Zeit ${grund}` };
      }
      return null;
    },
  };
}

function Berichtigen({
  ereignis,
  was,
  einheit,
  einsatzId,
  eintragen,
  onZu,
  ...lage
}: FormLage & {
  ereignis: ZeitachseEreignis;
  /** „Eintreffen 1810“ */
  was: string;
  einheit: number;
  einsatzId: number;
}) {
  const zeiten = useZeiten();
  const [start] = useState({ Zeit: zeiten.imFeld(ereignis.zeitpunkt_at), Grund: '' });
  const ziel = useRef<FokusZiel>(ereignis.id);
  return (
    <ZeitForm
      {...lage}
      titel={`${was} berichtigen`}
      felder={[{ name: 'Zeit', art: 'zeit' }, { name: 'Grund' }]}
      start={start}
      pruefe={(w) =>
        zeiten.mangelAn('Zeit', w.Zeit) ??
        (w.Zeit.trim() === start.Zeit ? { feld: 'Zeit', grund: 'steht schon so da' } : null) ??
        pruefeGrund(w)
      }
      ungewoehnlich={(w) =>
        w.Zeit.trim() === start.Zeit ? null : zeiten.ungewoehnlichAn(w, ['Zeit'])
      }
      folge={(w) => {
        const neu = w.Zeit.trim() !== start.Zeit && zeiten.gelesen(ART_WORT[ereignis.art], w.Zeit);
        return `${neu ? `Danach ${neu}. ` : ''}${FUER_ALLE}`;
      }}
      taste="Berichtigen"
      scheitert="Nicht berichtigt"
      onSend={async (w) => {
        const [neu] = await eintragen(`zeit-${ereignis.id}`, `${was} nicht berichtigt`, () =>
          berichtigeEreignis(einsatzId, 'einheit', einheit, ereignis.id, {
            zeitpunkt_at: zeiten.wire(w.Zeit),
            grund: w.Grund.trim(),
          }),
        );
        ziel.current = neu ?? 'nachtragen';
      }}
      onZu={() => onZu(ziel.current)}
    />
  );
}

function Streichen({
  ereignis,
  was,
  einheit,
  einsatzId,
  eintragen,
  onZu,
  ...lage
}: Parameters<typeof Berichtigen>[0]) {
  const ziel = useRef<FokusZiel>(ereignis.id);
  return (
    <ZeitForm
      {...lage}
      titel={`${was} streichen`}
      felder={[{ name: 'Grund' }]}
      start={{ Grund: '' }}
      pruefe={pruefeGrund}
      folge={() =>
        `Bleibt durchgestrichen stehen, auch bei den Personen der Einheit. ${ENDGUELTIG}`
      }
      taste="Streichen"
      scheitert="Nicht gestrichen"
      onSend={async (w) => {
        await eintragen(`zeit-${ereignis.id}`, `${was} nicht gestrichen`, () =>
          streicheEreignis(einsatzId, 'einheit', einheit, ereignis.id, w.Grund.trim()),
        );
        ziel.current = 'nachtragen';
      }}
      onZu={() => onZu(ziel.current)}
    />
  );
}

const PUNKT = [
  {
    name: 'Ereignis',
    optionen: NACHTRAG_ARTEN.map((art) => ({ wert: art as string, text: ART_WORT[art] })),
  },
  { name: 'Zeit', art: 'zeit' as const },
  { name: 'Notiz' },
];
const RAUM = [
  { name: 'Alarmierung', art: 'zeit' as const },
  { name: 'Eintreffen', art: 'zeit' as const },
  { name: 'Entlassung', art: 'zeit' as const },
  { name: 'Notiz' },
];

/** Beide teilen sich, was getippt ist: Wer zwischen ihnen wechselt, verliert nichts. */
const START = { Zeit: 'jetzt' };

/** Ein Ereignis, oder ein ganzer Einsatzzeitraum in einem Schritt. */
function Nachtragen({
  einheit,
  einsatzId,
  eintragen,
  onZu,
  ...lage
}: FormLage & { einheit: number; einsatzId: number }) {
  const zeiten = useZeiten();
  const [isRaum, setIsRaum] = useState(false);
  const ziel = useRef<FokusZiel>('nachtragen');
  const notizVon = (w: Werte) => w.Notiz?.trim() || undefined;
  const zeitVon = (text: string | undefined) => (text?.trim() ? zeiten.wire(text) : undefined);
  const gemeinsam = {
    ...lage,
    taste: 'Nachtragen',
    scheitert: 'Nicht nachgetragen',
    onZu: () => onZu(ziel.current),
  };
  const send = async (tu: () => Promise<Zeitachse>) => {
    const neue = await eintragen('zeit-neu', 'Zeitachse nicht nachgetragen', tu);
    ziel.current = neue[neue.length - 1] ?? 'nachtragen';
  };
  return (
    <>
      <Wahl
        name="Was nachtragen?"
        wert={isRaum}
        optionen={[
          { wert: false, text: 'Zeitpunkt' },
          { wert: true, text: 'Zeitraum' },
        ]}
        ohneEntwurf
        laeuft={lage.laeuft}
        onWahl={setIsRaum}
      />
      {isRaum ? (
        <ZeitForm
          {...gemeinsam}
          titel="Zeitraum nachtragen"
          felder={RAUM}
          start={START}
          pruefe={(w) =>
            (!w.Alarmierung?.trim() && !w.Eintreffen?.trim()
              ? { feld: 'Eintreffen', grund: 'Alarmierung oder Eintreffen fehlt' }
              : null) ??
            (w.Alarmierung?.trim() ? zeiten.mangelAn('Alarmierung', w.Alarmierung) : null) ??
            (w.Eintreffen?.trim() ? zeiten.mangelAn('Eintreffen', w.Eintreffen) : null) ??
            zeiten.mangelAn('Entlassung', w.Entlassung) ??
            zuLang('Notiz', w.Notiz ?? '', ZEITACHSE_NOTIZ_MAX)
          }
          ungewoehnlich={(w) =>
            zeiten.ungewoehnlichAn(w, ['Alarmierung', 'Eintreffen', 'Entlassung'])
          }
          folge={(w) => {
            const alle = ['Alarmierung', 'Eintreffen', 'Entlassung']
              .map((name) => zeiten.gelesen(name, w[name]))
              .filter(Boolean);
            return `${alle.length > 0 ? `${alle.join(', ')}. ` : ''}${FUER_ALLE}`;
          }}
          onSend={(w) =>
            send(() =>
              tragePeriodeNach(einsatzId, 'einheit', einheit, {
                alarmierung_at: zeitVon(w.Alarmierung),
                eintreffen_at: zeitVon(w.Eintreffen),
                entlassung_at: zeiten.wire(w.Entlassung),
                notiz: notizVon(w),
              }),
            )
          }
        />
      ) : (
        <ZeitForm
          {...gemeinsam}
          titel="Zeitpunkt nachtragen"
          felder={PUNKT}
          start={START}
          pruefe={(w) =>
            (w.Ereignis ? null : { feld: 'Ereignis', grund: 'Ereignis fehlt' }) ??
            zeiten.mangelAn('Zeit', w.Zeit) ??
            zuLang('Notiz', w.Notiz ?? '', ZEITACHSE_NOTIZ_MAX)
          }
          ungewoehnlich={(w) => zeiten.ungewoehnlichAn(w, ['Zeit'])}
          folge={(w) => {
            const art = w.Ereignis as ZeitachseNachtragBody['art'] | undefined;
            const gelesen = art && zeiten.gelesen(ART_WORT[art], w.Zeit);
            return `${gelesen ? `${gelesen}. ` : ''}${FUER_ALLE}`;
          }}
          onSend={(w) =>
            send(() =>
              trageNach(einsatzId, 'einheit', einheit, {
                art: w.Ereignis as ZeitachseNachtragBody['art'],
                zeitpunkt_at: zeiten.wire(w.Zeit),
                notiz: notizVon(w),
              }),
            )
          }
        />
      )}
    </>
  );
}

/** Ein Ereignis. Was sich an ihm ändern lässt, steht erst da, wenn es offen ist. */
function Ereignis({
  ereignis: e,
  form,
  einheit,
  einsatzId,
}: {
  ereignis: ZeitachseEreignis;
  form?: FormLage;
  einheit: number;
  einsatzId: number;
}) {
  const { kurz } = useZeiten();
  const [offen, setOffen] = useState<'zu' | 'offen' | 'berichtigen' | 'streichen'>('zu');
  const isGestrichen = e.gestrichen_at != null;
  // Was eine Ablösung eintrug, hebt nur deren Rücknahme auf.
  const isAenderbar = form && !isGestrichen && e.art !== 'abloesung' && e.quelle !== 'abloesung';
  const wort = ART_WORT[e.art];
  const Zeile = isGestrichen ? 's' : 'span';
  const inhalt = (
    <>
      <Zeile className="ll-zeitachse-uhr">{kurz(e.zeitpunkt_at)}</Zeile>{' '}
      <Zeile>
        {wort} <span className="ll-akte-neben">{herkunftText(e)}</span>
      </Zeile>
    </>
  );
  const Formular = offen === 'berichtigen' ? Berichtigen : offen === 'streichen' ? Streichen : null;
  return (
    <li>
      {isAenderbar ? (
        <button
          type="button"
          className="ll-zeitachse-zeile ll-waehlbar"
          data-ereignis={e.id}
          aria-expanded={offen !== 'zu'}
          // Ein begonnenes Formular geht mit „Abbrechen“ zu, nicht mit einem Druck daneben.
          onClick={() => !Formular && setOffen(offen === 'zu' ? 'offen' : 'zu')}
        >
          {inhalt}
        </button>
      ) : (
        <div className="ll-zeitachse-zeile">{inhalt}</div>
      )}
      {e.notiz && <p className="ll-zeitachse-dazu">{e.notiz}</p>}
      {isGestrichen && (
        <p className="ll-zeitachse-dazu ll-akte-neben">{`gestrichen: ${e.streichgrund ?? ''}`}</p>
      )}
      {offen === 'offen' && isAenderbar && (
        <div className="ll-zeitachse-tasten">
          <Taste
            gesperrt={form.gesperrt}
            laeuft={form.laeuft}
            onClick={() => setOffen('berichtigen')}
          >
            Zeit berichtigen
          </Taste>
          <Taste
            gesperrt={form.gesperrt}
            laeuft={form.laeuft}
            onClick={() => setOffen('streichen')}
          >
            Streichen
          </Taste>
        </div>
      )}
      {Formular && form && (
        <Formular
          {...form}
          gesperrt={isGestrichen && !form.laeuft ? 'inzwischen gestrichen' : form.gesperrt}
          ereignis={e}
          was={`${wort} ${kurz(e.zeitpunkt_at)}`}
          einheit={einheit}
          einsatzId={einsatzId}
          onZu={(ziel) => {
            setOffen('zu');
            form.onZu(ziel);
          }}
        />
      )}
    </li>
  );
}

/** Wann die Einheit alarmiert wurde, eintraf und ging, und was daran berichtigt wurde. */
export function AkteZeitachse({
  einsatzId,
  einheit,
  jetztMs,
  schreiben,
  offen,
}: AkteZeitachseProps) {
  const queryClient = useQueryClient();
  const reload = useReload(einsatzId);
  const queryKey = einsatzKeys.kraefteZeitachseEinheit(einsatzId, einheit.id);
  const query = useQuery({
    queryKey,
    queryFn: () => ladeZeitachse(einsatzId, 'einheit', einheit.id),
  });
  const teil = useRef<HTMLDivElement>(null);
  const [isNachtragen, setIsNachtragen] = useState(false);
  const fokus = useRef<FokusZiel | null>(null);
  // Das berichtigte Ereignis kommt erst mit dem nächsten Bild; so lange bleibt das Ziel gemerkt.
  useLayoutEffect(() => {
    if (fokus.current === null) return;
    if (document.activeElement !== document.body) {
      fokus.current = null;
      return;
    }
    const ziel = teil.current?.querySelector<HTMLElement>(
      fokus.current === 'nachtragen'
        ? '[data-nachtragen] button'
        : `[data-ereignis="${fokus.current}"]`,
    );
    if (!ziel) return;
    fokus.current = null;
    // Das Formular darüber ist weg: Was entstand, steht sonst außerhalb des Bilds.
    ziel.focus();
  });

  const eintragen: Eintragen = async (vorgang, scheitert, send) => {
    const { wege, onSenden } = schreiben!;
    let neue: number[] = [];
    await onSenden({
      vorgang,
      send: () =>
        wege.track(zeitWeg(einheit.id), async () => {
          const vorher = queryClient.getQueryData<Zeitachse>(queryKey)?.ereignisse ?? [];
          const antwort = await send();
          neue = antwort.ereignisse
            .filter((e) => e.gestrichen_at == null && !vorher.some((v) => v.id === e.id))
            .map((e) => e.id);
          queryClient.setQueryData(queryKey, antwort);
          void reload();
        }),
      ablehnung: (grund, e) => `${einheit.name}, ${scheiterText(scheitert, e, grund)}`,
    });
    return neue;
  };
  const form: FormLage | undefined = schreiben && {
    gesperrt: schreiben.gesperrt,
    laeuft: schreiben.wege.isBelegt(zeitWeg(einheit.id)),
    eintragen,
    onZu: (ziel) => {
      fokus.current = ziel;
    },
  };

  // Eine verborgene Akte verliert ihre Daten nach einer Weile; ein begonnenes Formular bliebe nicht stehen.
  const { ding: achse } = useLetzterStand(query.data);
  const ereignisse = achse?.ereignisse;
  const { gesamtMinuten } = kraftDauern(achse?.perioden, jetztMs);
  return (
    <div ref={teil}>
      <Klappe
        titel="Zeitachse"
        teil="zeitachse"
        offen={offen}
        zahl={ereignisse?.filter((e) => e.gestrichen_at == null).length}
      >
        <div className="ll-zeitachse">
          {gesamtMinuten !== null && (
            <p className="ll-akte-satz">{`Im Einsatz insgesamt ${dauer(gesamtMinuten)}`}</p>
          )}
          {ereignisse ? (
            ereignisse.length > 0 ? (
              <ul className="ll-akte-liste">
                {ereignisse.map((e) => (
                  <Ereignis
                    key={e.id}
                    ereignis={e}
                    form={form}
                    einheit={einheit.id}
                    einsatzId={einsatzId}
                  />
                ))}
              </ul>
            ) : (
              <p className="ll-akte-satz">keine Ereignisse</p>
            )
          ) : (
            <Zustandszeile
              zustand={isNichtGeladen(query) ? 'nichtGeladen' : 'laedt'}
              text="Zeitachse"
            />
          )}
          {form &&
            (isNachtragen ? (
              <Nachtragen
                {...form}
                einheit={einheit.id}
                einsatzId={einsatzId}
                onZu={(ziel) => {
                  setIsNachtragen(false);
                  form.onZu(ziel);
                }}
              />
            ) : (
              <span data-nachtragen>
                <Taste
                  gesperrt={form.gesperrt}
                  laeuft={form.laeuft}
                  onClick={() => setIsNachtragen(true)}
                >
                  Nachtragen
                </Taste>
              </span>
            ))}
        </div>
      </Klappe>
    </div>
  );
}
