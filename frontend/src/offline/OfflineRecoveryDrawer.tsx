import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Popconfirm,
  Typography,
} from 'antd';
import Knopfreihe from '../components/instrument/Knopfreihe';
import { QueryClientContext, useQuery } from '@tanstack/react-query';
import {
  Fragment,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { anzahl } from '../anzeige/anzahl';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { datum, zeitpunkt } from '../anzeige/zeitDarstellung';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import { verwerfeAbgelehntenAntrag } from '../api/spiegelAntraege';
import type { AbgelehnterAntragAnzeige } from '../api/types';
import { ladeVerpflegung } from '../api/verpflegung';
import { SpeicherFehler, ZeilenFehler } from '../components/SpeicherHinweis';
import { Stapel } from '../components/instrument';
import { useZeilenFehler, type ZeilenGrund } from '../components/useZeilenFehler';
import {
  OFFLINE_QUEUE_EVENT,
  abgelehntEntfernen,
  abgelehntLaden,
  abgelehntOhneAnhaengeWiederholen,
  abgelehntWiederholen,
  queueNichtZugeordnetAlleVerwerfen,
  queueNichtZugeordnetZaehlen,
  schreibaktionAbgelehntVerwerfen,
  schreibaktionAbgelehntWiederholen,
  schreibaktionenAbgelehntLaden,
  type AbgelehnteSchreibaktion,
  type AbgelehnterEintrag,
  type OfflineSchreibaktion,
} from './queue';
import { discardFruehereKopplung, useFruehereKopplungCount } from './fruehereKopplung';
import NichtGesendetListe, {
  aktionWortErinnerung,
  materialbewegungText,
} from './NichtGesendetListe';
import { useOfflineQueueZaehler } from './useOfflineQueueZaehler';
import { PERSON_EINTRAG_ABGELEHNT } from './personEintrag';
import { ANLIEGEN_LABEL } from '../infotelefon/labels';
import { useAbgelehnteAntraegeAusCache } from '../einsatz/spiegel/abgelehnteAntraege';
import {
  antragArtWort,
  antragDatenText,
  antragEinsatzText,
  antragKopierText,
} from '../einsatz/spiegel/spiegelText';
import { aktuelleSpeicherKennung } from '../auth/identitaet';

interface OfflineRecoveryDrawerProps {
  open: boolean;
  onClose: () => void;
  benutzerId?: number;
  einsatzId?: number;
  /** Gerätesitzung: zeigt Einträge früherer Kopplungen dieses Geräts (LLH-1331). */
  geraet?: boolean;
}

/** Kartentitel einer abgelehnten Schreibaktion; exhaustiv über die Art. Stand- und
 *  Belegungsmeldungen, Ausgaben, Eintreffen und Einträge einer Person nennen ihr Objekt — `bezirk_id: 3` im Inhalt sagt
 *  niemandem etwas. */
function aktionsTitel(aktion: OfflineSchreibaktion): string {
  switch (aktion.art) {
    case 'person':
      return 'Abgelehnte Personenerfassung';
    case 'meldung':
      return 'Abgelehnte Meldung';
    case 'stand':
      return `Abgelehnte Standmeldung: ${aktion.bezeichnung}`;
    case 'belegung':
      return `Abgelehnte Belegungsmeldung: ${aktion.bezeichnung}`;
    case 'registrierung':
      // LLH-1612: Stelle und Zahl der Personen; Namen stehen im Inhalt darunter.
      return `Abgelehnte Registrierung: ${aktion.bezeichnung} · ${aktion.daten.personen.length} ${
        aktion.daten.personen.length === 1 ? 'Person' : 'Personen'
      }`;
    case 'abmeldung':
      return `Abgelehnte Abmeldung: ${aktion.bezeichnung}`;
    case 'ausgabe':
      return `Abgelehnte Verpflegungsausgabe: ${aktion.bezeichnung}`;
    case 'materialbewegung':
      // LLH-2536: Menge und Posten („Nicht gebucht: 3 × Rettungsdecke“); der Grund (mehr als übrig,
      // nicht mehr an der eigenen Stelle) steht darunter.
      return `Nicht gebucht: ${materialbewegungText(aktion)}`;
    case 'eintreffen':
      // LLH-1075 Teil III: Kraft und Raum; der Grund (Raum aufgelöst, schon in einem Raum,
      // schon im Einsatz) steht darunter.
      return `Abgelehntes Eintreffen: ${aktion.name} · ${aktion.bezeichnung}`;
    case 'eingaenge_gelesen':
      // LLH-1422: der Grund (Einsatz nicht mehr lesbar) steht darunter.
      return 'Abgelehnt: Eingänge „Alle gelesen“';
    case 'benachrichtigung_quittiert':
      // LLH-1477: ein einzelner Eingang; der Grund steht darunter.
      return 'Abgelehnt: Eingang gelesen';
    case 'schaden':
      // LLH-2495: Typ und Ort; der Grund (Einsatz abgeschlossen, Geschädigte unbekannt) darunter.
      return `Abgelehnter Schaden: ${aktion.bezeichnung}`;
    case 'erinnerung_abschluss':
      // LLH-2495, ADR-0166: der Grund (inzwischen abgeschlossen, wieder geöffnet) steht darunter.
      return `Abgelehnt: ${aktionWortErinnerung(aktion)}`;
    case 'sichtung':
    case 'verbleib':
    case 'notiz':
    case 'transport':
    case 'anlass':
    case 'massnahme':
    case 'verletzung':
      // LLH-1138: Art und Registriernummer; der Grund (storniert, nicht anwesend) steht darunter.
      return `${PERSON_EINTRAG_ABGELEHNT[aktion.art]}: ${aktion.bezeichnung}`;
    case 'anruf':
      // LLH-2494: das Anliegen; der Grund (Einsatz abgeschlossen, Rechte) steht darunter, der
      // Anrufer im Inhalt.
      return `Abgelehnter Anruf: ${ANLIEGEN_LABEL[aktion.daten.anliegen] ?? aktion.daten.anliegen}`;
    default: {
      const nie: never = aktion;
      return `Abgelehnte Offline-Aktion ${JSON.stringify(nie)}`;
    }
  }
}

/** Anzeige einer Stelle, die die Verpflegung nicht (mehr) kennt oder nicht laden kann. */
const UNBEKANNTE_STELLE = 'unbekannte Stelle';

/** Name der Verpflegungsstelle einer abgelehnten Ausgabe (LLH-1298) aus `stellen[]` der
 *  Verpflegung, die auch aufgelöste Stellen führt; eine stornierte oder fremde Kennung und eine
 *  Verpflegung, die nicht lädt, heißen `UNBEKANNTE_STELLE`. `undefined`, solange sie lädt. */
function useStellenName(einsatzId: number, stelleId: number): string | undefined {
  const { data, isError, fetchStatus } = useQuery({
    queryKey: einsatzKeys.verpflegung(einsatzId),
    queryFn: () => ladeVerpflegung(einsatzId),
  });
  if (data) return data.stellen.find((s) => s.id === stelleId)?.bezeichnung ?? UNBEKANNTE_STELLE;
  // Ohne Netz pausiert die Abfrage und käme nie an.
  return isError || fetchStatus === 'paused' ? UNBEKANNTE_STELLE : undefined;
}

/** Gibt den Stellennamen an die Karte weiter; nur Ausgaben an einer Stelle fragen die
 *  Verpflegung ab. */
function MitStellenName({
  einsatzId,
  stelleId,
  children,
}: {
  einsatzId: number;
  stelleId: number;
  children: (stelle: string | undefined) => ReactNode;
}) {
  return children(useStellenName(einsatzId, stelleId));
}

function vollstaendigerInhalt(daten: unknown): ReactNode {
  return (
    <Typography.Text
      code
      style={{ display: 'block', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
    >
      {JSON.stringify(daten, null, 2)}
    </Typography.Text>
  );
}

const dateien = (anzahl: number) => (anzahl === 1 ? '1 Datei' : `${anzahl} Dateien`);

/** Folge vor dem unumkehrbaren Schritt in einem Satz (LFH-1078): nachreichen nur per Berichtigung. */
function ohneAnhaengeHinweis(anzahl: number): string {
  return `${dateien(anzahl)} ${anzahl === 1 ? 'fehlt' : 'fehlen'} dann, nachreichen nur per Berichtigung.`;
}

function RecoveryCard({
  titel,
  einsatzId,
  zeitpunkt,
  grund,
  stelle,
  anhaenge = 0,
  daten,
  aktionen,
  fehler,
}: {
  titel: string;
  einsatzId: number;
  zeitpunkt?: string;
  grund: string;
  /** Verpflegungsstelle einer Ausgabe (LLH-1298), statt nur `verpflegungsstelle_id` im Inhalt. */
  stelle?: string;
  /** Anzahl der `anhang_ids` eines ETB-Eintrags (LFH-746). */
  anhaenge?: number;
  daten: unknown;
  aktionen: ReactNode;
  /** Grund der letzten gescheiterten Aktion an dieser Karte (LFH-1077). */
  fehler: ZeilenGrund | null;
}) {
  return (
    <Card size="small" title={titel} extra={aktionen}>
      {fehler && <ZeilenFehler fehler={fehler.fehler} fallback={fehler.fallback} />}
      <Descriptions
        size="small"
        column={1}
        items={[
          { key: 'einsatz', label: 'Einsatz', children: `#${einsatzId}` },
          ...(zeitpunkt ? [{ key: 'zeitpunkt', label: 'Vorgemerkt', children: zeitpunkt }] : []),
          ...(stelle ? [{ key: 'stelle', label: 'Stelle', children: stelle }] : []),
          {
            key: 'grund',
            label: 'Grund',
            children: <Typography.Text type="danger">{grund}</Typography.Text>,
          },
          ...(anhaenge > 0
            ? [
                {
                  key: 'anhaenge',
                  label: 'Anhänge',
                  children: dateien(anhaenge),
                },
              ]
            : []),
          { key: 'inhalt', label: 'Vollständiger Inhalt', children: vollstaendigerInhalt(daten) },
        ]}
      />
    </Card>
  );
}

/**
 * Ein abgelehnter Antrag nach der Verwahrung (LLH-1648): der Einsatz ist kein Spiegel mehr und
 * abgeschlossen, „Neu erfassen“ entfällt. Einsatz mit Nummer und Stichwort, die Daten ungekürzt,
 * der Grund und bis wann der Antrag bleibt.
 */
function AntragKarte({
  antrag: a,
  aktionen,
  fehler,
}: {
  antrag: AbgelehnterAntragAnzeige;
  aktionen: ReactNode;
  fehler: ZeilenGrund | null;
}) {
  const { konventionen } = useAnzeigeKonventionen();
  const daten = antragDatenText(a, { voll: true });
  return (
    <Card
      size="small"
      title={`Abgelehnter Antrag: ${antragArtWort(a.art)}`}
      extra={aktionen}
      data-lfh="abgelehnter-antrag"
    >
      {fehler && <ZeilenFehler fehler={fehler.fehler} fallback={fehler.fallback} />}
      <Descriptions
        size="small"
        column={1}
        items={[
          { key: 'einsatz', label: 'Einsatz', children: antragEinsatzText(a) },
          { key: 'erfasst', label: 'Erfasst', children: zeitpunkt(a.erfasst_at, konventionen) },
          ...(daten ? [{ key: 'daten', label: 'Daten', children: daten }] : []),
          ...(a.grund
            ? [
                {
                  key: 'grund',
                  label: 'Grund',
                  children: <Typography.Text type="danger">{a.grund}</Typography.Text>,
                },
              ]
            : []),
          { key: 'frist', label: 'Bleibt', children: `bis ${datum(a.frist_bis, konventionen)}` },
          { key: 'inhalt', label: 'Vollständiger Inhalt', children: vollstaendigerInhalt(a.daten) },
        ]}
      />
    </Card>
  );
}

/** Die Aktion fand ihren Eintrag nicht mehr (anderer Tab, schon gesendet). */
class NichtMehrVorhanden extends Error {}

/** Globale Recovery-Oberfläche für fachlich abgelehnte Aktionen. Von den
 * quarantänisierten v1-v3-Zeilen ohne sichere Benutzerzuordnung werden nur die
 * Anzahl und eine bestätigte Gesamt-Löschaktion angeboten — niemals Rohdaten. */
export default function OfflineRecoveryDrawer({
  open,
  onClose,
  benutzerId,
  einsatzId,
  geraet = false,
}: OfflineRecoveryDrawerProps) {
  const { message } = App.useApp();
  const fruehereKopplung = useFruehereKopplungCount(
    benutzerId ?? null,
    open && geraet && benutzerId != null,
  );
  const scopeKey = `${benutzerId ?? 'anonym'}:${einsatzId ?? 'alle'}`;
  const [etb, setEtb] = useState<AbgelehnterEintrag[]>([]);
  const [schreibaktionen, setSchreibaktionen] = useState<AbgelehnteSchreibaktion[]>([]);
  const [nichtZugeordnet, setNichtZugeordnet] = useState(0);
  /** Die Speicherkennung, unter der gezählt wurde (LLH-2205): Verwerfen nimmt dieselbe, damit nur
   *  verschwindet, was die Zahl zeigte — lernt der Tab sie dazwischen, zählte sonst Fremdes mit. */
  const gezaehltFuer = useRef<string | undefined>(undefined);
  const [laedt, setLaedt] = useState(false);
  const [aktionLaeuft, setAktionLaeuft] = useState<string | null>(null);
  const [geladenerScope, setGeladenerScope] = useState<string | null>(null);
  const [ladeFehler, setLadeFehler] = useState<unknown>(null);
  const ladeGeneration = useRef(0);
  // Gründe je Karte (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“); der Titel nennt eine
  // Karte, die nach dem Fehler nicht mehr in der Liste steht.
  const zeilen = useZeilenFehler<string>();
  const { leere } = zeilen;
  const titelJeZeile = useRef(new Map<string, string>());
  const aktuellerScope = useRef(scopeKey);
  aktuellerScope.current = scopeKey;
  // Abgelehnte Anträge nach der Verwahrung (LLH-1648): aus dem Cache, geladen von der
  // Betriebszeile. Eine Gerätesitzung hat keine.
  const queryClient = useContext(QueryClientContext);
  const { konventionen } = useAnzeigeKonventionen();
  const alleAntraege = useAbgelehnteAntraegeAusCache(geraet ? undefined : benutzerId);
  const sichtbareAntraege =
    einsatzId == null ? alleAntraege : alleAntraege.filter((a) => a.einsatz_id === einsatzId);
  const kopierenMoeglich = typeof navigator.clipboard?.writeText === 'function';
  // Ausstehendes zeigt `NichtGesendetListe`; der Leerzustand gilt erst ohne es (LLH-1758).
  const { ausstehend } = useOfflineQueueZaehler(benutzerId, einsatzId);

  // Öffnen und ein Wechsel von Benutzer oder Einsatz räumen alte Gründe.
  useEffect(() => {
    if (open) leere();
  }, [leere, open, scopeKey]);

  /** Lädt die Liste; ein Fehler steht im Drawer, bis das nächste Laden beginnt. */
  const laden = useCallback(async () => {
    const generation = ++ladeGeneration.current;
    setLadeFehler(null);
    if (benutzerId == null) {
      setEtb([]);
      setSchreibaktionen([]);
      setNichtZugeordnet(0);
      setGeladenerScope(scopeKey);
      setLaedt(false);
      return;
    }
    setLaedt(true);
    const kennung = aktuelleSpeicherKennung();
    try {
      const [etbEintraege, fachaktionen, legacy] = await Promise.all([
        abgelehntLaden(benutzerId, einsatzId, kennung),
        schreibaktionenAbgelehntLaden(benutzerId, einsatzId, kennung),
        queueNichtZugeordnetZaehlen(kennung),
      ]);
      if (ladeGeneration.current !== generation) return;
      setEtb(etbEintraege);
      setSchreibaktionen(fachaktionen);
      setNichtZugeordnet(legacy);
      gezaehltFuer.current = kennung;
      setGeladenerScope(scopeKey);
    } catch (e) {
      if (ladeGeneration.current === generation) setLadeFehler(e);
    } finally {
      if (ladeGeneration.current === generation) setLaedt(false);
    }
  }, [benutzerId, einsatzId, scopeKey]);

  useEffect(() => {
    if (!open) return;
    const neuLaden = () => void laden();
    neuLaden();
    window.addEventListener(OFFLINE_QUEUE_EVENT, neuLaden);
    return () => window.removeEventListener(OFFLINE_QUEUE_EVENT, neuLaden);
  }, [laden, open]);

  const ausfuehren = async (
    zeile: { schluessel: string; titel: string },
    schluessel: string,
    aktion: () => Promise<boolean>,
    erfolg: string,
  ) => {
    const scope = scopeKey;
    zeilen.beginne(zeile.schluessel);
    setAktionLaeuft(schluessel);
    try {
      if (!(await aktion())) throw new NichtMehrVorhanden();
      await laden();
      message.success(erfolg);
    } catch (e) {
      // Nach einem Wechsel von Benutzer oder Einsatz meldet eine späte Ablehnung nicht hier.
      if (aktuellerScope.current !== scope) return;
      titelJeZeile.current.set(zeile.schluessel, zeile.titel);
      const weg = e instanceof NichtMehrVorhanden;
      zeilen.melde(zeile.schluessel, e, weg ? 'Eintrag nicht mehr vorhanden' : 'Nicht ausgeführt');
      // Ein anderer Tab hat ihn schon gesendet oder verworfen, sein Ereignis kommt hier nicht an:
      // neu laden. Fehlt die Karte danach, steht der Grund über der Liste (`ohneKarte`).
      if (weg) void laden();
    } finally {
      setAktionLaeuft(null);
    }
  };

  const knoepfe = (
    zeile: { schluessel: string; titel: string },
    wiederholen: () => Promise<boolean>,
    verwerfen: () => Promise<boolean>,
    ohneAnhaenge?: { anzahl: number; senden: () => Promise<boolean> },
  ) => {
    const { schluessel } = zeile;
    return (
      <Knopfreihe umbruch={false}>
        <Button
          type="primary"
          loading={aktionLaeuft === `${schluessel}:retry`}
          onClick={() =>
            void ausfuehren(zeile, `${schluessel}:retry`, wiederholen, 'Aktion erneut vorgemerkt')
          }
        >
          Erneut versuchen
        </Button>
        {ohneAnhaenge && (
          // LFH-746: Nach der Karenz des Verwaisten-Sweeps sind die Dateien weg, „Erneut versuchen“
          // liefe wieder in dieselbe 400. Die Rückfrage sagt, was fehlen wird; der Eintrag ist
          // danach append-only.
          <Popconfirm
            title="Ohne Anhänge senden?"
            description={ohneAnhaengeHinweis(ohneAnhaenge.anzahl)}
            okText="Nur den Text senden"
            cancelText="Abbrechen"
            onConfirm={() =>
              ausfuehren(
                zeile,
                `${schluessel}:ohne-anhaenge`,
                ohneAnhaenge.senden,
                'Eintrag ohne Anhänge erneut vorgemerkt',
              )
            }
          >
            <Button loading={aktionLaeuft === `${schluessel}:ohne-anhaenge`}>
              Ohne Anhänge senden
            </Button>
          </Popconfirm>
        )}
        <Popconfirm
          title="Offline-Aktion endgültig verwerfen?"
          okText="Endgültig verwerfen"
          cancelText="Abbrechen"
          okButtonProps={{ danger: true }}
          onConfirm={() =>
            ausfuehren(zeile, `${schluessel}:discard`, verwerfen, 'Offline-Aktion verworfen')
          }
        >
          <Button danger loading={aktionLaeuft === `${schluessel}:discard`}>
            Verwerfen
          </Button>
        </Popconfirm>
      </Knopfreihe>
    );
  };
  /** Verwirft einen abgelehnten Antrag am Server und lädt die Liste neu, auch nach einem 404. */
  const antragVerwerfen = async (antragId: number): Promise<boolean> => {
    try {
      await verwerfeAbgelehntenAntrag(antragId);
      return true;
    } finally {
      if (benutzerId != null)
        await queryClient?.invalidateQueries({
          queryKey: globalKeys.abgelehnteAntraegeVon(benutzerId),
        });
    }
  };
  const antragKopieren = (a: AbgelehnterAntragAnzeige, zeile: { schluessel: string }) => {
    // Beide Ausgänge melden sich: `writeText` kann vorhanden sein und trotzdem ablehnen. Der Grund
    // steht an der Karte (LFH-1077), nicht als Toast.
    zeilen.beginne(zeile.schluessel);
    navigator.clipboard.writeText(antragKopierText(a, (w) => zeitpunkt(w, konventionen))).then(
      () => void message.success('Antrag kopiert'),
      (e: unknown) => zeilen.melde(zeile.schluessel, e, 'Nicht kopiert'),
    );
  };
  const alsAktuellerBenutzer = (
    aktion: (aktuellerBenutzerId: number) => Promise<boolean>,
  ): Promise<boolean> => (benutzerId == null ? Promise.resolve(false) : aktion(benutzerId));

  const scopeAktuell = geladenerScope === scopeKey;
  const sichtbareEtb = scopeAktuell ? etb : [];
  const sichtbareSchreibaktionen = scopeAktuell ? schreibaktionen : [];
  const sichtbareNichtZugeordnet = scopeAktuell ? nichtZugeordnet : 0;
  const legacyZeile = { schluessel: 'legacy', titel: 'Alte Offline-Daten ohne Zuordnung' };
  const legacyGrund = zeilen.grund(legacyZeile.schluessel);
  const fruehereZeile = { schluessel: 'fruehere-kopplung', titel: 'Aus früherer Kopplung' };
  const fruehereGrund = zeilen.grund(fruehereZeile.schluessel);
  const sichtbareZeilen = new Set([
    ...(sichtbareNichtZugeordnet > 0 ? [legacyZeile.schluessel] : []),
    ...(fruehereKopplung > 0 ? [fruehereZeile.schluessel] : []),
    ...sichtbareAntraege.map((a) => `antrag:${a.id}`),
    ...sichtbareEtb.map((e) => `etb:${e.id}`),
    ...sichtbareSchreibaktionen.map((e) => `schreiben:${e.id}`),
  ]);
  // Gründe, deren Karte nach dem Fehler nicht mehr in der Liste steht.
  const ohneKarte = zeilen.gemeldet().filter((s) => !sichtbareZeilen.has(s));
  const leer =
    !laedt &&
    ladeFehler == null &&
    sichtbareEtb.length === 0 &&
    sichtbareSchreibaktionen.length === 0 &&
    sichtbareNichtZugeordnet === 0 &&
    fruehereKopplung === 0 &&
    sichtbareAntraege.length === 0;

  return (
    <Drawer
      title="Offline-Aktionen wiederherstellen"
      open={open}
      onClose={onClose}
      size="large"
      loading={laedt}
      destroyOnHidden
    >
      <Stapel abstand="md">
        <SpeicherFehler
          fehler={ladeFehler}
          titel="Nicht geladen"
          fallback="Offline-Daten konnten nicht geladen werden"
        />
        {/* Was noch nicht beim Server ist, vor dem Abgelehnten (LLH-1758). */}
        <NichtGesendetListe benutzerId={benutzerId} einsatzId={einsatzId} />
        {ohneKarte.map((s) => {
          const grund = zeilen.grund(s);
          return (
            grund && (
              <ZeilenFehler
                key={s}
                fehler={grund.fehler}
                fallback={grund.fallback}
                kennung={titelJeZeile.current.get(s)}
              />
            )
          );
        })}
        {fruehereKopplung > 0 && benutzerId != null && (
          <Alert
            type="warning"
            showIcon
            title="Aus früherer Kopplung"
            description={
              <Stapel abstand="xs" ausrichten="start">
                {/* Passende Kopplungen (gleicher Einsatz, Ansicht und Stelle) übernimmt die neue
                    Sitzung von selbst (LLH-1331, D3); hier steht nur, was nicht passt. */}
                <Typography.Text>
                  {`${anzahl(fruehereKopplung, 'Eintrag', 'Einträge')} · nicht übertragbar`}
                </Typography.Text>
                <Popconfirm
                  title="Einträge früherer Kopplung endgültig verwerfen?"
                  okText="Endgültig verwerfen"
                  cancelText="Abbrechen"
                  okButtonProps={{ danger: true }}
                  onConfirm={() =>
                    ausfuehren(
                      fruehereZeile,
                      'fruehere-kopplung:discard-all',
                      async () => (await discardFruehereKopplung(benutzerId)) > 0,
                      'Einträge früherer Kopplung verworfen',
                    )
                  }
                >
                  <Button danger loading={aktionLaeuft === 'fruehere-kopplung:discard-all'}>
                    Verwerfen
                  </Button>
                </Popconfirm>
                {fruehereGrund && (
                  <ZeilenFehler fehler={fruehereGrund.fehler} fallback={fruehereGrund.fallback} />
                )}
              </Stapel>
            }
          />
        )}
        {sichtbareNichtZugeordnet > 0 && (
          <Alert
            type="warning"
            showIcon
            title="Alte Offline-Daten ohne Zuordnung"
            description={
              <Stapel abstand="xs" ausrichten="start">
                <Typography.Text>
                  {`${anzahl(sichtbareNichtZugeordnet, 'Offline-Aktion', 'Offline-Aktionen')} · Inhalt nicht einsehbar, nicht übernehmbar`}
                </Typography.Text>
                <Popconfirm
                  title="Alle alten Offline-Daten ohne Zuordnung endgültig verwerfen?"
                  description="Zugeordnete Offline-Daten bleiben erhalten."
                  okText="Alle alten Offline-Daten endgültig verwerfen"
                  cancelText="Abbrechen"
                  okButtonProps={{ danger: true }}
                  onConfirm={() =>
                    ausfuehren(
                      legacyZeile,
                      'legacy:discard-all',
                      async () =>
                        (await queueNichtZugeordnetAlleVerwerfen(gezaehltFuer.current)) > 0,
                      'Alte Offline-Daten ohne Zuordnung verworfen',
                    )
                  }
                >
                  <Button danger loading={aktionLaeuft === 'legacy:discard-all'}>
                    Alle alten Offline-Daten verwerfen
                  </Button>
                </Popconfirm>
                {legacyGrund && (
                  <ZeilenFehler fehler={legacyGrund.fehler} fallback={legacyGrund.fallback} />
                )}
              </Stapel>
            }
          />
        )}

        {sichtbareAntraege.map((a) => {
          const zeile = {
            schluessel: `antrag:${a.id}`,
            titel: `Abgelehnter Antrag: ${antragArtWort(a.art)}`,
          };
          return (
            <AntragKarte
              key={zeile.schluessel}
              antrag={a}
              fehler={zeilen.grund(zeile.schluessel)}
              aktionen={
                <Knopfreihe umbruch={false}>
                  {kopierenMoeglich && (
                    <Button onClick={() => antragKopieren(a, zeile)}>Kopieren</Button>
                  )}
                  <Popconfirm
                    title="Antrag endgültig verwerfen?"
                    okText="Endgültig verwerfen"
                    cancelText="Abbrechen"
                    okButtonProps={{ danger: true }}
                    onConfirm={() =>
                      ausfuehren(
                        zeile,
                        `${zeile.schluessel}:discard`,
                        () => antragVerwerfen(a.id),
                        'Antrag verworfen',
                      )
                    }
                  >
                    <Button danger loading={aktionLaeuft === `${zeile.schluessel}:discard`}>
                      Verwerfen
                    </Button>
                  </Popconfirm>
                </Knopfreihe>
              }
            />
          );
        })}

        {sichtbareEtb.map((eintrag) => {
          if (eintrag.id == null) return null;
          const anhaenge = eintrag.eintrag.anhang_ids?.length ?? 0;
          const zeile = { schluessel: `etb:${eintrag.id}`, titel: 'Abgelehnter ETB-Eintrag' };
          return (
            <RecoveryCard
              key={zeile.schluessel}
              titel={zeile.titel}
              einsatzId={eintrag.einsatz_id}
              zeitpunkt={eintrag.erstellt_at}
              grund={eintrag.grund}
              anhaenge={anhaenge}
              daten={eintrag.eintrag}
              fehler={zeilen.grund(zeile.schluessel)}
              aktionen={knoepfe(
                zeile,
                () => alsAktuellerBenutzer((id) => abgelehntWiederholen(id, eintrag.id!)),
                () => alsAktuellerBenutzer((id) => abgelehntEntfernen(id, eintrag.id!)),
                anhaenge > 0
                  ? {
                      anzahl: anhaenge,
                      senden: () =>
                        alsAktuellerBenutzer((id) =>
                          abgelehntOhneAnhaengeWiederholen(id, eintrag.id!),
                        ),
                    }
                  : undefined,
              )}
            />
          );
        })}

        {sichtbareSchreibaktionen.map((eintrag) => {
          if (eintrag.id == null) return null;
          const schluessel = `schreiben:${eintrag.id}`;
          const karte = (stelle?: string) => {
            const grundTitel = aktionsTitel(eintrag.aktion);
            const zeile = { schluessel, titel: stelle ? `${grundTitel} · ${stelle}` : grundTitel };
            return (
              <RecoveryCard
                titel={zeile.titel}
                einsatzId={eintrag.einsatz_id}
                zeitpunkt={eintrag.erstellt_at}
                grund={eintrag.grund}
                stelle={stelle}
                daten={eintrag.aktion.daten}
                fehler={zeilen.grund(zeile.schluessel)}
                aktionen={knoepfe(
                  zeile,
                  () =>
                    alsAktuellerBenutzer((id) =>
                      schreibaktionAbgelehntWiederholen(id, eintrag.id!),
                    ),
                  () =>
                    alsAktuellerBenutzer((id) => schreibaktionAbgelehntVerwerfen(id, eintrag.id!)),
                )}
              />
            );
          };
          const stelleId =
            eintrag.aktion.art === 'ausgabe'
              ? eintrag.aktion.daten.verpflegungsstelle_id
              : undefined;
          return stelleId != null ? (
            <MitStellenName key={schluessel} einsatzId={eintrag.einsatz_id} stelleId={stelleId}>
              {karte}
            </MitStellenName>
          ) : (
            <Fragment key={schluessel}>{karte()}</Fragment>
          );
        })}

        {leer && ausstehend === 0 && (
          <Empty description="Keine wiederherzustellenden Offline-Aktionen" />
        )}
      </Stapel>
    </Drawer>
  );
}
