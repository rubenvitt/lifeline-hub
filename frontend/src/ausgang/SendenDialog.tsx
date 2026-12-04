import { Alert, Checkbox, Form, Skeleton, Typography, theme } from 'antd';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { adminSektionPfad, anbindungenPfad } from '../admin/adminPfade';
import { ApiError } from '../api/client';
import { useKanaeleSammlung } from '../api/externeStellen';
import {
  ANBINDUNG_GRUENDE,
  AUSGANG_FEHLER_TEXT,
  anbindungKanaele,
  anbindungTexte,
  ausgangKanal,
  useSendeVersaende,
  useVersaende,
  versandFehler,
  type AusgangKanal,
  type QuelleFilter,
} from '../api/ausgang';
import type { AusgangFehler, KanalArt, KanalMitStelle } from '../api/types';
import { zahlText } from '../anzeige/zahl';
import { schreibweiseParam, type Schreibweise } from '../anzeige/schreibweise';
import SchreibweiseWahl from '../anzeige/SchreibweiseWahl';
import { useAuth } from '../auth/AuthContext';
import { ErfassungsModal } from '../components/Erfassung';
import { Feld, Textstufe, schriftStil } from '../components/instrument';
import { neueClientId } from '../offline/clientId';
import { useOnline } from '../offline/useOnline';
import { empfaengerVorschlag } from './empfaengerVorschlag';
import { KANAL_REIHENFOLGE, kanalKurz } from './kanalAnzeige';

interface FormWerte {
  kanaele: number[];
}

const VORSCHAU_ZEILEN = 3;

/** Rangfolge, in der je Stelle eine Adresse für eine gesperrte nachrückt; Fax nie. */
const RUECKFALL: readonly KanalArt[] = ['matrix', 'threema', 'email'];

function groesse(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${zahlText(bytes / (1024 * 1024), { stellen: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} kB`;
}

/** Schlüssel einer Adresse, wie der Server den Doppelversand vergleicht: Kanal und Adresse. */
function adresseSchluessel(kanal: KanalArt, adresse: string): string {
  return `${kanal}\u0000${adresse}`;
}

/**
 * Die Adressen je Stelle, Stellen nach Namen, in einer Stelle nach Kanal: Gesendet wird an eine
 * Stelle, und ihre Mail-, Fax- und Matrix-Adresse stehen so beieinander statt verstreut.
 */
function nachStelle(kanaele: readonly KanalMitStelle[]): KanalMitStelle[][] {
  const gruppen = new Map<number, KanalMitStelle[]>();
  for (const k of kanaele) {
    const gruppe = gruppen.get(k.agency_id);
    if (gruppe) gruppe.push(k);
    else gruppen.set(k.agency_id, [k]);
  }
  const rang = (k: KanalMitStelle) => KANAL_REIHENFOLGE.indexOf(k.channel.channel);
  return [...gruppen.values()]
    .map((g) => [...g].sort((a, b) => rang(a) - rang(b)))
    .sort((a, b) => a[0].agency_name.localeCompare(b[0].agency_name, 'de'));
}

/**
 * Senden eines freigegebenen Lageberichts, Befehls oder einer Nachforderung per E-Mail, Fax,
 * Matrix oder Threema (LLH-2093, LLH-2095, LLH-2094, LLH-2096): Adressen der aktiven Externen Stellen zum
 * Anhaken, je Stelle beisammen unter ihrem Namen (Kanal als Wort davor), die Stellen des Verteilers bzw. der Adressat sind mit je einer
 * Adresse vorbelegt, nie mit einer Faxnummer, damit eine Stelle nicht doppelt Post bekommt. Fehlt
 * die Anbindung eines Kanals, sind nur dessen Adressen gesperrt, mit Grund je Kanal (LLH-2147), und
 * je Stelle rückt für eine gesperrte Adresse die nächste freie nach (Matrix, Threema, Mail); eine
 * Faxnummer wählt man bewusst, sie rückt nie nach und für sie rückt nichts nach. Nur online; ein
 * Versand wird nie vorgemerkt.
 *
 * Adressen, an die diese Quelle schon ging, sind nicht vorbelegt und als „gesendet“ markiert
 * (LLH-2201, ADR-0122): bei Lagebericht und Befehl ist die Quelle die Fassung, die Adresse ist
 * gesperrt; bei der Nachforderung bleibt sie wählbar, denn ein geänderter Text ist eine neue
 * Fassung, und der Server antwortet bei gleichem Text 409 `doppelt`.
 *
 * „Schreibweise“ (LLH-2435): die Zeiten in Betreff, Text und PDF-Kopf, Vorgabe die des Einsatzes;
 * die Wahl am Gerät wirkt hier nie. Der Server speichert die aufgelöste Wahl am Versand.
 */
export default function SendenDialog({
  offen,
  onClose,
  einsatzId,
  quelle,
  vorschlagNamen,
  betreff,
  vorschauText,
  anhaenge,
}: {
  offen: boolean;
  onClose: () => void;
  einsatzId: number;
  quelle: QuelleFilter;
  /** Namen aus dem Verteiler (`extern_bezeichnung`) bzw. `adressat_bezeichnung`. */
  vorschlagNamen: readonly string[];
  /** Betreff, soweit der Client ihn kennt; der Server baut den endgültigen. */
  betreff?: string;
  /** Der freigegebene Text; gezeigt werden die ersten Zeilen. */
  vorschauText?: string;
  anhaenge?: { anzahl: number; bytes: number };
}) {
  const { token } = theme.useToken();
  const { benutzer } = useAuth();
  const istAdmin = benutzer?.system_rolle === 'admin';
  const online = useOnline();
  const [form] = Form.useForm<FormWerte>();
  const gewaehlt = Form.useWatch('kanaele', form) as number[] | undefined;
  const kanaeleQuery = useKanaeleSammlung();
  const sende = useSendeVersaende(einsatzId, quelle);
  const kanaele = kanaeleQuery.data;
  const versaendeQuery = useVersaende(einsatzId, quelle);
  const versaende = versaendeQuery.data;
  const versaendeGeladen = versaende !== undefined || versaendeQuery.isError;
  const schonGesendet = useMemo(
    () => new Set((versaende ?? []).map((v) => adresseSchluessel(v.channel, v.address))),
    [versaende],
  );
  const istGesendet = (k: KanalMitStelle) =>
    schonGesendet.has(adresseSchluessel(k.channel.channel, k.channel.address));
  /** Bei Lagebericht und Befehl ist die Quelle die Fassung: an eine gesendete Adresse nicht noch einmal. */
  const gesendetSperrt = quelle.kind !== 'nachforderung';
  /** Grund je Kanal, warum seine Adressen gesperrt sind, nachdem der Server die Anbindung ablehnte. */
  const [sperren, setSperren] = useState<Partial<Record<AusgangKanal, string>>>({});
  /** Kanäle der zuletzt gesendeten Adressen: nach ihnen richtet sich der Wortlaut einer Ablehnung. */
  const [gesendet, setGesendet] = useState<KanalArt[]>([]);

  // Ein Schlüssel je Öffnen: ein zweiter Versuch derselben Eingabe legt keine zweite Mail an.
  // `offen` ist der Auslöser; der Wert hängt nur an der Öffnung.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const clientId = useMemo(() => neueClientId(), [offen]);
  // Je Öffnen von vorn mit „Einsatz“: die Wahl gilt nur für die Öffnung, in der sie fiel.
  const [schreibweiseWahl, setSchreibweiseWahl] = useState<{ fuer: string; wert: Schreibweise }>({
    fuer: clientId,
    wert: 'einsatz',
  });
  const schreibweise: Schreibweise =
    schreibweiseWahl.fuer === clientId ? schreibweiseWahl.wert : 'einsatz';

  // Vorbelegung genau einmal je Öffnen, sobald die Adressen da sind; eine spätere Antwort
  // überschreibt keine Auswahl der Person.
  const vorbelegtFuer = useRef<string | null>(null);
  useEffect(() => {
    if (!offen || !kanaele || !versaendeGeladen || vorbelegtFuer.current === clientId) return;
    vorbelegtFuer.current = clientId;
    setSperren({});
    const offenFuer = kanaele.filter(
      (k) => !schonGesendet.has(adresseSchluessel(k.channel.channel, k.channel.address)),
    );
    form.setFieldValue('kanaele', [...empfaengerVorschlag(offenFuer, vorschlagNamen)]);
  }, [offen, kanaele, versaendeGeladen, schonGesendet, clientId, form, vorschlagNamen]);

  const keineAdresse = kanaele !== undefined && kanaele.length === 0;
  const grund = !online
    ? 'Ohne Netz nicht möglich'
    : keineAdresse
      ? 'Keine Adresse hinterlegt'
      : null;
  const gesperrt = grund !== null || kanaele === undefined || (gewaehlt ?? []).length === 0;

  const fehler = versandFehler(sende.error, gesendet);
  const anbindungGestoert =
    sende.error instanceof ApiError &&
    !!sende.error.grund &&
    ANBINDUNG_GRUENDE.has(sende.error.grund);

  /**
   * Eine Ablehnung wegen der Anbindung eines oder mehrerer Kanäle sperrt deren Adressen, nicht den
   * Dialog. Je Stelle, der eine gesperrte Adresse außer einer Faxnummer abgewählt wurde, rückt die
   * nächste freie Adresse nach (`RUECKFALL`), sofern die Stelle nicht schon eine davon gewählt hat.
   */
  const merkeSperren = (e: unknown, arten: readonly KanalArt[]) => {
    if (!(e instanceof ApiError) || !e.grund || !ANBINDUNG_GRUENDE.has(e.grund)) return;
    const texte = anbindungTexte(e, arten);
    const neu = anbindungKanaele(e, arten);
    if (neu.length === 0) return;
    const alle = { ...sperren };
    for (const k of neu) alle[k] = texte[k] ?? AUSGANG_FEHLER_TEXT[k][e.grund as AusgangFehler];
    setSperren(alle);
    const gesperrt = (k: KanalMitStelle) => ausgangKanal(k.channel.channel) in alle;
    const kanalVon = (id: number) => kanaele?.find((k) => k.channel.id === id);
    const gewaehlteIds = (form.getFieldValue('kanaele') as number[] | undefined) ?? [];
    const rest = gewaehlteIds.filter((id) => {
      const k = kanalVon(id);
      return k !== undefined && !gesperrt(k);
    });
    const betroffen = new Set(
      gewaehlteIds.flatMap((id) => {
        const k = kanalVon(id);
        return k && gesperrt(k) && k.channel.channel !== 'fax' ? [k.agency_id] : [];
      }),
    );
    for (const stelleId of betroffen) {
      const ersatz = (kanaele ?? [])
        .filter(
          (k) =>
            k.agency_id === stelleId &&
            k.channel.channel !== 'fax' &&
            !gesperrt(k) &&
            !istGesendet(k),
        )
        .sort(
          (a, b) => RUECKFALL.indexOf(a.channel.channel) - RUECKFALL.indexOf(b.channel.channel),
        );
      if (ersatz.length > 0 && !ersatz.some((k) => rest.includes(k.channel.id))) {
        rest.push(ersatz[0].channel.id);
      }
    }
    form.setFieldValue('kanaele', rest);
  };

  const vorschau = (vorschauText ?? '')
    .split('\n')
    .filter((z) => z.trim() !== '')
    .slice(0, VORSCHAU_ZEILEN);

  return (
    <ErfassungsModal<FormWerte>
      offen={offen}
      titel="Senden"
      form={form}
      erfassenText="Senden"
      laeuft={sende.isPending}
      gesperrt={gesperrt}
      speicherung={{ error: fehler, isPending: sende.isPending, reset: sende.reset }}
      speicherFehlerTitel="Nicht gesendet"
      speicherFehlerFallback="Senden fehlgeschlagen"
      onErfassen={(w) => {
        const arten = w.kanaele.flatMap((id) => {
          const art = kanaele?.find((k) => k.channel.id === id)?.channel.channel;
          return art ? [art] : [];
        });
        setGesendet(arten);
        return sende
          .mutateAsync({
            client_id: clientId,
            recipients: w.kanaele.map((channel_id) => ({ channel_id })),
            time_notation: schreibweiseParam(schreibweise),
          })
          .catch((e: unknown) => {
            merkeSperren(e, arten);
            throw e;
          });
      }}
      onFertig={onClose}
      onAbbrechen={onClose}
    >
      {kanaele === undefined ? (
        <Skeleton active paragraph={{ rows: 2 }} title={false} />
      ) : keineAdresse ? (
        <Alert
          type="warning"
          showIcon
          title="Keine Adresse hinterlegt"
          description={
            istAdmin ? (
              <Link to={adminSektionPfad('stammdaten', 'externe-stellen')}>
                Adressen bei den Externen Stellen eintragen
              </Link>
            ) : undefined
          }
        />
      ) : (
        <Feld label="An" name="kanaele">
          <Checkbox.Group style={{ display: 'flex', flexDirection: 'column', gap: token.marginSM }}>
            {nachStelle(kanaele).map((gruppe) => (
              <div
                key={gruppe[0].agency_id}
                role="group"
                aria-label={gruppe[0].agency_name}
                data-lfh="senden-stelle"
                style={{ display: 'flex', flexDirection: 'column', gap: token.marginXXS }}
              >
                <Textstufe stufe="textKlein" ton="text2">
                  {gruppe[0].agency_name}
                </Textstufe>
                {gruppe.map((k) => {
                  const sperrgrund = sperren[ausgangKanal(k.channel.channel)];
                  const gesendetSchon = istGesendet(k);
                  return (
                    <Checkbox
                      key={k.channel.id}
                      value={k.channel.id}
                      disabled={sperrgrund !== undefined || (gesendetSperrt && gesendetSchon)}
                      aria-label={`${kanalKurz(k.channel.channel)} ${k.agency_name} · ${k.channel.address}`}
                    >
                      <Textstufe stufe="textKlein" ton="gedaempft">
                        {kanalKurz(k.channel.channel)}
                      </Textstufe>{' '}
                      {k.channel.address}
                      {k.channel.label ? ` (${k.channel.label})` : ''}
                      {sperrgrund !== undefined ? (
                        <Typography.Text type="danger" style={schriftStil('textKlein')}>
                          {' '}
                          · {sperrgrund}
                        </Typography.Text>
                      ) : (
                        gesendetSchon && (
                          <Typography.Text type="secondary" style={schriftStil('textKlein')}>
                            {' '}
                            · gesendet
                          </Typography.Text>
                        )
                      )}
                    </Checkbox>
                  );
                })}
              </div>
            ))}
          </Checkbox.Group>
        </Feld>
      )}

      {!keineAdresse && (
        <Feld label="Schreibweise">
          <SchreibweiseWahl
            wert={schreibweise}
            onWechsel={(wert) => setSchreibweiseWahl({ fuer: clientId, wert })}
          />
        </Feld>
      )}

      {grund && !keineAdresse && (
        <Typography.Text type="danger" role="status" style={{ display: 'block' }}>
          {grund}
        </Typography.Text>
      )}
      {anbindungGestoert && istAdmin && (
        <Link to={anbindungenPfad()} style={{ display: 'block', marginBottom: token.marginXS }}>
          Zu den Anbindungen
        </Link>
      )}

      {(betreff || vorschau.length > 0 || anhaenge) && (
        <div data-lfh="senden-vorschau" style={{ marginTop: token.marginSM }}>
          {betreff && (
            <Typography.Text strong style={{ display: 'block' }}>
              {betreff}
            </Typography.Text>
          )}
          {vorschau.map((z, i) => (
            <Typography.Text
              key={i}
              type="secondary"
              style={{ display: 'block', ...schriftStil('textKlein'), overflowWrap: 'anywhere' }}
            >
              {z}
            </Typography.Text>
          ))}
          {anhaenge && anhaenge.anzahl > 0 && (
            <Typography.Text
              type="secondary"
              style={{ display: 'block', ...schriftStil('textKlein') }}
            >
              {anhaenge.anzahl} {anhaenge.anzahl === 1 ? 'Anhang' : 'Anhänge'},{' '}
              {groesse(anhaenge.bytes)}
            </Typography.Text>
          )}
        </div>
      )}
    </ErfassungsModal>
  );
}
