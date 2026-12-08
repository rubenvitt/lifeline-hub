import { Alert, Form, Input } from 'antd';
import { Select } from '../../components/Select';
import type { Dayjs } from 'dayjs';
import { ApiError } from '../../api/client';
import type { SchichtplanErzeugenBody } from '../../api/types';
import { ZeitraumEingabe, type Zeitraum } from '../../anzeige/ZeitpunktEingabe';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { ABLOESUNG_RHYTHMUS_MAX_MINUTEN } from '../../api/eingabegrenzen';
import { ErfassungsModal, type Speicherung } from '../../components/Erfassung';
import {
  trotzdemText,
  UngewoehnlichHinweis,
  useUngewoehnlich,
} from '../../components/ungewoehnlich';
import { einsatzVorgabe, mitVorgabe } from '../../components/vorgabeText';
import { Feld } from '../../components/instrument';
import { dauerMinuten, dauerRegel } from '../dauer';
import { langeLaengeGrund } from './blockZeit';
import type { RasterZeile } from './raster';
import { MINDEST_MS } from './raster';
import { PAUSE, postenAuswahl, postenEingabe } from './schichtplanZeilen';
import { pflicht } from '../../components/pflichtRegel';

/**
 * „Schichten erzeugen“ (LLH-1584, Server LLH-1552): füllt einen Zeitraum an einem Posten mit
 * gleich langen Blöcken. Ohne Länge teilt der Server nach dem Schichtmodell des Einsatzes
 * (Rhythmus oder Wechselzeiten); der Platzhalter nennt es. Ohne Schichtmodell ist die Länge
 * Pflicht.
 *
 * Keine Vorschau: die Zerlegung rechnet nur der Server (`abloesung::schichtplan::zerlegung`,
 * Abstimmung 08.11.2026). Alles oder nichts: überschneidet sich eine erzeugte Schicht mit einem
 * Block, legt der Server nichts an und nennt je Block eine Zeile; die stehen im Dialog, der offen
 * bleibt. Die Pause ist kein Posten zum Erzeugen.
 *
 * Vorplanung (LLH-1586): dort gibt es kein Schichtmodell; ohne Länge teilt der Server nach der
 * Schichtlänge des gewählten Postens (`laengeVorgabe`). Hat der Posten keine, ist die Länge Pflicht.
 *
 * LLH-2424: Eine eingegebene Länge über 24 h ist ungewöhnlich, nicht gesperrt; der Dialog fragt
 * einmal nach. Kommt die Länge aus dem Schichtmodell oder vom Posten, fragt er nicht: der Wert
 * wurde dort gesetzt, wo er herkommt.
 */

/**
 * Grenzen der Länge wie der Server (`zerlegung::pruefe_laenge`: `BLOCK_MIN_MINUTEN` bis
 * `abloesung::RHYTHMUS_MAX_MINUTEN`, Raster 5 min).
 */
const LAENGE_MIN = 10;
const LAENGE_MAX = ABLOESUNG_RHYTHMUS_MAX_MINUTEN;

export interface ErzeugenWerte {
  posten: string;
  zeit: Zeitraum | null;
  laenge?: string;
}

interface SchichtenErzeugenDialogProps {
  zeilen: readonly RasterZeile[];
  /** Kurzform des Schichtmodells des Einsatzes („4 h“, „Wechsel 0600/1800“); `null` = keins. */
  schichtmodell: string | null;
  /** Schichtlänge je Zeile (Vorplanung: die des Postens, „4 h“); geht dem Schichtmodell vor. */
  laengeVorgabe?: ReadonlyMap<string, string>;
  darfSchreiben: boolean;
  laeuft: boolean;
  speicherung: Speicherung;
  onErzeugen: (body: SchichtplanErzeugenBody) => Promise<unknown>;
  onSchliessen: () => void;
}

function zeitraumGueltig(z: Zeitraum | null | undefined): z is [Dayjs, Dayjs] {
  return !!z && !!z[0] && !!z[1];
}

/** Die Zeilen einer Ablehnung „überschneidet sich mit …“, sonst leer. */
export function konfliktZeilen(fehler: unknown): string[] {
  if (!(fehler instanceof ApiError)) return [];
  return fehler.zeilen.filter((z) => z.art === 'planschicht').map((z) => z.grund);
}

export default function SchichtenErzeugenDialog({
  zeilen,
  schichtmodell,
  laengeVorgabe,
  darfSchreiben,
  laeuft,
  speicherung,
  onErzeugen,
  onSchliessen,
}: SchichtenErzeugenDialogProps) {
  const [form] = Form.useForm<ErzeugenWerte>();
  // Gesperrte Zeilen (LLH-2525) fehlen, ihr Grund steht unter dem Feld.
  const auswahl = postenAuswahl(zeilen.filter((z) => z.schluessel !== PAUSE));
  const konflikte = konfliktZeilen(speicherung.error);
  // Mit Konflikten nennt der Dialog Meldung und Zeilen in einem Hinweis; die Hülle zeigt dann
  // keinen zweiten.
  const huelle: Speicherung = konflikte.length > 0 ? { ...speicherung, error: null } : speicherung;
  const posten = Form.useWatch('posten', form);
  const postenLaenge = posten != null ? laengeVorgabe?.get(posten) : undefined;
  const isLaengePflicht = schichtmodell == null && postenLaenge == null;
  const laengePlatzhalter =
    postenLaenge != null
      ? mitVorgabe(postenLaenge)
      : schichtmodell != null
        ? einsatzVorgabe(schichtmodell)
        : undefined;

  const lang = useUngewoehnlich<number | null>(
    dauerMinuten(Form.useWatch('laenge', form)),
    langeLaengeGrund,
  );

  const erzeugen = (w: ErzeugenWerte) => {
    if (!zeitraumGueltig(w.zeit)) return Promise.reject(new Error('Zeit fehlt'));
    const posten = postenEingabe(w.posten);
    if (!posten) return Promise.reject(new Error('Posten fehlt'));
    if (!lang.vorAbsenden(dauerMinuten(w.laenge))) {
      form.focusField('laenge');
      return Promise.reject(new Error('Rückfrage'));
    }
    const body: SchichtplanErzeugenBody = {
      posten,
      von: alsBackendZeit(w.zeit[0]),
      bis: alsBackendZeit(w.zeit[1]),
    };
    const laenge = dauerMinuten(w.laenge);
    if (laenge != null) body.laenge_minuten = laenge;
    return onErzeugen(body);
  };

  return (
    <ErfassungsModal<ErzeugenWerte>
      offen
      titel="Blöcke erzeugen"
      form={form}
      initialValues={{ zeit: null }}
      erfassenText={trotzdemText(lang, 'Blöcke erzeugen', 'erzeugen')}
      laeuft={laeuft}
      gesperrt={!darfSchreiben}
      speicherung={huelle}
      speicherFehlerTitel="Keine Blöcke erzeugt"
      onErfassen={erzeugen}
      onFertig={onSchliessen}
      onAbbrechen={onSchliessen}
    >
      <Feld<ErzeugenWerte>
        name="posten"
        label="Posten"
        extra={darfSchreiben ? auswahl.grund : undefined}
        rules={[pflicht('Posten')]}
      >
        <Select placeholder="Posten wählen…" options={auswahl.optionen} />
      </Feld>
      <Feld<ErzeugenWerte>
        name="zeit"
        label="Zeit"
        rules={[
          {
            validator: (_, z: Zeitraum | null) => {
              if (!zeitraumGueltig(z)) return Promise.reject(new Error('Beginn und Ende angeben'));
              if (z[1].valueOf() - z[0].valueOf() < MINDEST_MS)
                return Promise.reject(new Error('Mindestens 10 Minuten'));
              if (z.some((t) => t.minute() % 5 !== 0 || t.second() !== 0 || t.millisecond() !== 0))
                return Promise.reject(new Error('Auf volle 5 Minuten'));
              return Promise.resolve();
            },
          },
        ]}
      >
        <ZeitraumEingabe art="frist" />
      </Feld>
      <Feld<ErzeugenWerte>
        name="laenge"
        label="Länge je Schicht"
        required={isLaengePflicht}
        extra={lang.grund && <UngewoehnlichHinweis>{lang.grund}</UngewoehnlichHinweis>}
        // Die Pflicht hängt am Posten (dessen Schichtlänge ist die Vorgabe): ein Wechsel prüft neu.
        dependencies={['posten']}
        rules={[
          dauerRegel({
            pflicht: isLaengePflicht,
            min: LAENGE_MIN,
            max: LAENGE_MAX,
            pflichtText: 'Länge fehlt',
          }),
          {
            validator: (_, wert: string | undefined) => {
              const m = dauerMinuten(wert);
              return m != null && m % 5 !== 0
                ? Promise.reject(new Error('Auf volle 5 Minuten'))
                : Promise.resolve();
            },
          },
        ]}
      >
        <Input placeholder={laengePlatzhalter} autoComplete="off" />
      </Feld>
      {konflikte.length > 0 && (
        <Alert
          type="error"
          showIcon
          data-lfh="schichtplan-erzeugen-konflikte"
          title="Keine Blöcke erzeugt"
          description={
            <ul style={{ margin: 0, paddingInlineStart: '1.2em' }}>
              {konflikte.map((k) => (
                <li key={k}>{k}</li>
              ))}
            </ul>
          }
        />
      )}
    </ErfassungsModal>
  );
}
