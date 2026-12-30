import { useState } from 'react';
import { Alert, App, Button, Form, Input, Modal, Radio, Spin } from 'antd';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { Dayjs } from 'dayjs';
import { IconKreuz, IconPlus } from '../../icons';
import { Paneel, Status, monoStil, useRollen, Feld, Stapel } from '../../components/instrument';
import { Liste, ListenEintrag, ListenEintragMeta } from '../../components/Liste';
import type { WeitereAktionen } from '../../components/Datensicht';
import { ZeilenMenueAusloeser } from '../../components/ZeilenMenueAusloeser';
import { useZeilenMenueKontext } from '../../components/useDatensatzKontextMenue';
import { ErfassungsModal } from '../../components/Erfassung';
import KopierbarerText from '../../components/KopierbarerText';
import { SeitenFehler } from '../../components/SeitenZustand';
import { RechteHinweis, SpeicherFehler, ZeilenFehler } from '../../components/SpeicherHinweis';
import { useZeilenFehler } from '../../components/useZeilenFehler';
import { useAuth } from '../../auth/AuthContext';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz, zeitpunkt } from '../../anzeige/zeitDarstellung';
import { ZeitpunktEingabe } from '../../anzeige/ZeitpunktEingabe';
import { alsBackendZeit, heuteInZone } from '../../anzeige/zeitEingabe';
import { formatKalenderdatum } from '../../anzeige/kalenderdatum';
import { SCOPE_TEXT } from '../../api/anbindungen';
import {
  EINWURF_ZWECKE,
  aendereEinwurfZugang,
  createEinwurfZugang,
  loeseProbealarmAus,
  einwurfAdresse,
  loadEinwurfZugaenge,
  widerrufeEinwurfZugang,
  wechsleEinwurfSchluessel,
  type EinwurfZugangPatch,
  type EinwurfZugangEingabe,
  type EinwurfZweck,
} from '../../api/einwurfZugaenge';
import { ANBINDUNG_NAME_MAX } from '../../api/eingabegrenzen';
import { globalKeys } from '../../api/queryKeys';
import { OHNE_VERBINDUNG_NICHT_AENDERBAR, useOhneVerbindung } from '../../offline/verbindung';
import type {
  EinwurfTransport,
  EinwurfZugaengeListe,
  EinwurfZugangAnzeige,
  EinwurfZugangSchluessel,
} from '../../api/types';
import { RechteText } from './AnbindungDialoge';
import { ANBINDUNGEN_ABRUF_MS } from './anbindungAnzeige';
import { pflicht } from '../../components/pflichtRegel';
import {
  DEUTUNG_TEXT,
  PROFIL_TEXT,
  deutungAuffaellig,
} from '../../einsatzvorschlag/einsatzvorschlagText';
import { FreigabeDialog, ProfilDialog } from './EinwurfAlarmDialoge';

interface FormWerte {
  name?: string;
  scope?: EinwurfZweck;
  gueltig_bis?: Dayjs | null;
}

function eingabe(w: FormWerte): EinwurfZugangEingabe {
  return {
    name: (w.name ?? '').trim(),
    scope: w.scope ?? 'alarmmeldungen:write',
    gueltig_bis: w.gueltig_bis ? alsBackendZeit(w.gueltig_bis) : null,
  };
}

/** Wort und Ton des Zustands, rein und exportiert für den Test. */
export function einwurfZustand(z: Pick<EinwurfZugangAnzeige, 'widerrufen_at' | 'is_abgelaufen'>): {
  wort: string;
  ton: 'normal' | 'neutral' | 'achtung';
} {
  if (z.widerrufen_at) return { wort: 'widerrufen', ton: 'neutral' };
  if (z.is_abgelaufen) return { wort: 'abgelaufen', ton: 'achtung' };
  return { wort: 'aktiv', ton: 'normal' };
}

/**
 * Was die Seite zur Transportlage sagt (Spec `einwurf-zugang`): `http` nimmt Schlüssel und Inhalt
 * unverschlüsselt an, `keiner` lehnt jeden Einwurf ab. `tls` und `proxy` sind der Normalfall und
 * brauchen keinen Hinweis.
 */
export function transportHinweis(
  transport: EinwurfTransport,
): { titel: string; text: string } | null {
  if (transport === 'http') {
    return {
      titel: 'Einwürfe ohne TLS erlaubt',
      text: 'Schlüssel und Inhalt kommen unverschlüsselt an (--einwurf-allow-http).',
    };
  }
  if (transport === 'keiner') {
    return {
      titel: 'Einwürfe werden abgelehnt',
      text: 'Die Instanz kennt keinen Weg mit TLS: weder --tls noch --trusted-proxies.',
    };
  }
  return null;
}

/**
 * Die Seite ist über http geöffnet, der Server nimmt Einwürfe aber nur über https an
 * (Transportlage `proxy`): Die Adresse im Dialog beginnt dann mit `http://` und gäbe beim
 * Absender 403, nachdem der Schlüssel im Klartext über die Leitung ging. Rein und exportiert
 * für den Test.
 */
export function adresseBrauchtHttps(transport: EinwurfTransport, protokoll: string): boolean {
  return protokoll === 'http:' && transport !== 'http';
}

/** Profil, Freigabe und Probealarm gibt es nur am lebenden Zugang für Alarmmeldungen. */
export function istAlarmzugang(
  z: Pick<EinwurfZugangAnzeige, 'scope' | 'widerrufen_at' | 'is_abgelaufen'>,
): boolean {
  return z.scope === 'alarmmeldungen:write' && !z.widerrufen_at && !z.is_abgelaufen;
}

/**
 * Wechsel, Widerruf und Anlegen gehen sofort hinaus oder scheitern sofort, nie später: Eine
 * angehaltene Mutation ginge sonst bei der Rückkehr des Netzes hinaus, auch nach Verlassen der
 * Seite, und der neue Schlüssel landete im Nichts, während der alte schon nicht mehr gilt
 * (`frontend/src/offline/AGENTS.md`, „Schreiben ohne Netz“; Muster `FuehrungPaneel`).
 */
const SOFORT_ODER_NIE = { networkMode: 'always' } as const;

/** Setzt die Antwort einer eigenen Änderung in die Liste und lässt sie danach neu laden. */
function uebernimmZugang(qc: QueryClient, z: EinwurfZugangAnzeige): void {
  qc.setQueryData<EinwurfZugaengeListe>(globalKeys.einwurfZugaenge(), (alt) =>
    alt
      ? {
          ...alt,
          zugaenge: alt.zugaenge.some((x) => x.id === z.id)
            ? alt.zugaenge.map((x) => (x.id === z.id ? z : x))
            : [z, ...alt.zugaenge],
        }
      : alt,
  );
  void qc.invalidateQueries({ queryKey: globalKeys.einwurfZugaenge() });
}

/**
 * Die Adresse mit Schlüssel, genau einmal sichtbar. Schließen nur über „Fertig“: ein Escape oder
 * ein Klick neben den Dialog verlöre den Schlüssel, bevor er beim Absender eingetragen ist.
 */
function AdresseDialog({
  neu,
  transport,
  onFertig,
}: {
  neu: EinwurfZugangSchluessel | null;
  transport: EinwurfTransport | undefined;
  onFertig: () => void;
}) {
  const { rollen } = useRollen();
  const adresse = neu
    ? einwurfAdresse(window.location.origin, neu.schluessel, neu.zugang.scope)
    : '';
  return (
    <Modal
      open={neu != null}
      title={neu ? `Adresse für ${neu.zugang.name}` : 'Adresse'}
      closable={false}
      mask={{ closable: false }}
      keyboard={false}
      footer={
        <Button type="primary" onClick={onFertig}>
          Fertig
        </Button>
      }
      destroyOnHidden
    >
      {neu && (
        <div data-lfh="einwurf-adresse">
          <Stapel abstand="sm">
            <span style={{ color: rollen.gedaempft }}>Nur jetzt sichtbar.</span>
            {transport && adresseBrauchtHttps(transport, window.location.protocol) && (
              <Alert
                type="warning"
                showIcon
                title="Adresse beginnt mit http"
                description="Der Server nimmt Einwürfe nur über https an."
              />
            )}
            <KopierbarerText text={adresse} bezeichnung="Adresse">
              <span
                data-lfh="einwurf-adresse-text"
                data-schrift="kennung"
                style={{ ...monoStil('mono', 500), wordBreak: 'break-all' }}
              >
                {adresse}
              </span>
            </KopierbarerText>
            <KopierbarerText text={neu.schluessel} bezeichnung="Schlüssel">
              <span
                style={{
                  ...monoStil('monoKlein', 500),
                  color: rollen.gedaempft,
                  wordBreak: 'break-all',
                }}
              >
                {neu.schluessel}
              </span>
            </KopierbarerText>
          </Stapel>
        </div>
      )}
    </Modal>
  );
}

/** Rückfrage vor Wechsel oder Widerruf; solange die Aktion läuft, bleibt der Dialog offen. */
function Rueckfrage({
  zugang,
  titel,
  okText,
  folge,
  fehlerTitel,
  laeuft,
  fehler,
  onOk,
  onAbbrechen,
}: {
  zugang: EinwurfZugangAnzeige | null;
  titel: (name: string) => string;
  okText: string;
  /** Ein Satz zur Folge des unumkehrbaren Schritts. */
  folge: string;
  fehlerTitel: string;
  laeuft: boolean;
  fehler: unknown;
  onOk: (z: EinwurfZugangAnzeige) => void;
  onAbbrechen: () => void;
}) {
  return (
    <Modal
      open={zugang != null}
      title={zugang ? titel(zugang.name) : okText}
      okText={okText}
      cancelText="Abbrechen"
      okButtonProps={{ danger: true, loading: laeuft }}
      cancelButtonProps={{ disabled: laeuft }}
      closable={!laeuft}
      mask={{ closable: !laeuft }}
      keyboard={!laeuft}
      onOk={() => zugang && onOk(zugang)}
      onCancel={() => {
        if (!laeuft) onAbbrechen();
      }}
      destroyOnHidden
    >
      <p>{folge}</p>
      <SpeicherFehler fehler={fehler} titel={fehlerTitel} />
    </Modal>
  );
}

/**
 * Profil, Freigabe und Deutung der letzten Meldung eines Zugangs für Alarmmeldungen (LLH-1192).
 * Ohne Freigabe wird jede Meldung nur abgelegt; das steht als Status an der Zeile.
 */
function AlarmAngaben({ z, zeit }: { z: EinwurfZugangAnzeige; zeit: (wert: string) => string }) {
  const { token } = useRollen();
  const deutung = z.letzte_deutung ?? null;
  return (
    <span
      data-lfh="einwurf-alarm"
      style={{
        display: 'inline-flex',
        gap: token.marginXS,
        alignItems: 'center',
        flexWrap: 'wrap',
      }}
    >
      <span data-lfh="einwurf-profil">{PROFIL_TEXT[z.profil]}</span>
      <span aria-hidden>·</span>
      {z.freigabe ? (
        <span data-lfh="einwurf-freigabe">
          Freigabe {z.freigabe.stelle} · {formatKalenderdatum(z.freigabe.am)}
        </span>
      ) : (
        <span data-lfh="einwurf-freigabe">
          <Status groesse="klein" ton="achtung" wort="ohne Freigabe" />
        </span>
      )}
      {deutung && (
        <>
          <span aria-hidden>·</span>
          <span data-lfh="einwurf-deutung">
            {z.letzte_meldung_at
              ? `letzte Meldung ${zeit(z.letzte_meldung_at)}: `
              : 'letzte Meldung: '}
            {deutungAuffaellig(deutung) ? (
              <Status groesse="klein" ton="achtung" wort={DEUTUNG_TEXT[deutung]} />
            ) : (
              DEUTUNG_TEXT[deutung]
            )}
          </span>
        </>
      )}
    </span>
  );
}

/**
 * Paneel „Einwurf-Zugänge“ der Seite „Anbindungen“ (LLH-1654, Spec `einwurf-zugang`, ADR-0023):
 * Zugänge für Absender, die nur eine URL aufrufen können. Anlegen, Schlüssel wechseln und
 * widerrufen nur der System-Admin; lesen, wer in die Verwaltung darf. Die Adresse mit Schlüssel
 * steht genau einmal im Dialog. Es gibt keine eigene Ansicht: Name, Zweck und Frist ändert, wer
 * widerruft und neu anlegt.
 */
export default function EinwurfZugaenge() {
  const { benutzer } = useAuth();
  const istAdmin = benutzer?.system_rolle === 'admin';
  const qc = useQueryClient();
  const { message } = App.useApp();
  const { token, rollen } = useRollen();
  const { konventionen: konv } = useAnzeigeKonventionen();
  const [anlegenOffen, setAnlegenOffen] = useState(false);
  const [neu, setNeu] = useState<EinwurfZugangSchluessel | null>(null);
  const [wechselFuer, setWechselFuer] = useState<EinwurfZugangAnzeige | null>(null);
  const [widerrufFuer, setWiderrufFuer] = useState<EinwurfZugangAnzeige | null>(null);
  const [profilFuer, setProfilFuer] = useState<EinwurfZugangAnzeige | null>(null);
  const [freigabeFuer, setFreigabeFuer] = useState<EinwurfZugangAnzeige | null>(null);
  const [freigabeWegFuer, setFreigabeWegFuer] = useState<EinwurfZugangAnzeige | null>(null);
  const [form] = Form.useForm<FormWerte>();
  const ohneNetz = useOhneVerbindung();

  const listeQ = useQuery({
    queryKey: globalKeys.einwurfZugaenge(),
    queryFn: loadEinwurfZugaenge,
    refetchInterval: ANBINDUNGEN_ABRUF_MS,
  });

  const anlegen = useMutation({
    ...SOFORT_ODER_NIE,
    mutationFn: createEinwurfZugang,
    onSuccess: (antwort) => {
      uebernimmZugang(qc, antwort.zugang);
      setNeu(antwort);
    },
  });
  const wechseln = useMutation({
    ...SOFORT_ODER_NIE,
    mutationFn: (z: EinwurfZugangAnzeige) => wechsleEinwurfSchluessel(z.id),
    onSuccess: (antwort) => {
      uebernimmZugang(qc, antwort.zugang);
      setWechselFuer(null);
      setNeu(antwort);
    },
  });
  const widerrufen = useMutation({
    ...SOFORT_ODER_NIE,
    mutationFn: (z: EinwurfZugangAnzeige) => widerrufeEinwurfZugang(z.id),
    onSuccess: (z) => {
      uebernimmZugang(qc, z);
      setWiderrufFuer(null);
      message.success(`${z.name} widerrufen`);
    },
  });

  // Ein gescheiterter Probealarm steht an seiner Zeile, nicht als Meldung (LFH-1077).
  const zeilenFehler = useZeilenFehler<string>();
  const aendern = useMutation({
    ...SOFORT_ODER_NIE,
    mutationFn: ({ z, aenderung }: { z: EinwurfZugangAnzeige; aenderung: EinwurfZugangPatch }) =>
      aendereEinwurfZugang(z.id, aenderung),
    onSuccess: (z) => {
      uebernimmZugang(qc, z);
      setProfilFuer(null);
      setFreigabeFuer(null);
      setFreigabeWegFuer(null);
    },
  });
  // Der Probealarm erscheint als Einsatzvorschlag auf „Einsätze“ (Marke „Probe“).
  const probealarm = useMutation({
    ...SOFORT_ODER_NIE,
    mutationFn: (z: EinwurfZugangAnzeige) => loeseProbealarmAus(z.id),
    onSuccess: (_v, z) => {
      void qc.invalidateQueries({ queryKey: globalKeys.einsatzvorschlaege() });
      void qc.invalidateQueries({ queryKey: globalKeys.einwurfZugaenge() });
      message.success(`Probealarm von ${z.name} auf „Einsätze“`);
    },
    onMutate: (z) => zeilenFehler.beginne(z.id),
    onError: (e, z) => zeilenFehler.melde(z.id, e, 'Probealarm nicht ausgelöst'),
  });

  const liste = listeQ.data;
  const zugaenge = liste?.zugaenge ?? [];
  const gesperrt = liste?.gesperrt_grund ?? null;
  const hinweis = liste ? transportHinweis(liste.transport) : null;
  // Ohne Netz und ohne Cache bleibt die Abfrage pausiert (die Liste liegt bewusst nicht auf der
  // Platte): dann sagt das Paneel das, statt endlos zu laden.
  const ohneNetzUngeladen = liste == null && listeQ.isPending && listeQ.fetchStatus === 'paused';
  const zeit = (wert: string) => zeitKurz(wert, konv);
  // Frist und Widerruf mit Monat und Jahr: Die Zeile ist die einzige Stelle, die sie zeigt, und
  // „gültig bis“ liegt oft Monate entfernt.
  const zeitVoll = (wert: string) => zeitpunkt(wert, konv);

  /** Ohne Netz stehen die Einträge da, aber gesperrt (Spec `datensatz-aktionsmenue`). */
  const ohneNetzGesperrt = ohneNetz ? ({ gesperrt: true } as const) : {};

  /** Aktionen eines Zugangs, EINE Quelle für ⋮ und Kontextmenü (LLH-1599). */
  const menue: WeitereAktionen<EinwurfZugangAnzeige> | undefined = istAdmin
    ? {
        // Ein abgelaufener Zugang bekommt keinen neuen Schlüssel: Die neue Adresse gälte nicht,
        // und „gültig bis“ lässt sich nicht ändern. Dafür wird widerrufen und neu angelegt.
        eintraege: (z) =>
          z.widerrufen_at
            ? []
            : [
                ...(istAlarmzugang(z) && !gesperrt
                  ? [
                      { key: 'probealarm', label: 'Probealarm auslösen', ...ohneNetzGesperrt },
                      { key: 'profil', label: 'Profil ändern …', ...ohneNetzGesperrt },
                      {
                        key: 'freigabe',
                        label: z.freigabe ? 'Freigabe ändern …' : 'Freigabe vermerken …',
                        ...ohneNetzGesperrt,
                      },
                      ...(z.freigabe
                        ? [
                            {
                              key: 'freigabe-weg',
                              label: 'Freigabe entfernen …',
                              gefahr: true as const,
                              ...ohneNetzGesperrt,
                            },
                          ]
                        : []),
                    ]
                  : []),
                ...(gesperrt || z.is_abgelaufen
                  ? []
                  : [{ key: 'wechseln', label: 'Schlüssel wechseln …', ...ohneNetzGesperrt }]),
                {
                  key: 'widerrufen',
                  icon: <IconKreuz />,
                  label: 'Widerrufen …',
                  gefahr: true,
                  ...ohneNetzGesperrt,
                },
              ],
        zugaenglicherName: (z) => `Aktionen zu Einwurf-Zugang ${z.name}`,
        laeuft: () =>
          wechseln.isPending || widerrufen.isPending || aendern.isPending || probealarm.isPending,
        onWahl: (key, z) => {
          if (key === 'probealarm') {
            probealarm.mutate(z);
          } else if (key === 'profil' || key === 'freigabe' || key === 'freigabe-weg') {
            aendern.reset();
            if (key === 'profil') setProfilFuer(z);
            else if (key === 'freigabe') setFreigabeFuer(z);
            else setFreigabeWegFuer(z);
          } else if (key === 'wechseln') {
            wechseln.reset();
            setWechselFuer(z);
          } else {
            widerrufen.reset();
            setWiderrufFuer(z);
          }
        },
      }
    : undefined;
  const kontext = useZeilenMenueKontext(menue, {
    finde: (id) => zugaenge.find((z) => z.id === id),
    schluessel: (z) => z.id,
  });

  return (
    <div data-lfh="einwurf-zugaenge" style={{ marginBlockStart: token.margin }}>
      <Paneel
        titel="Einwurf-Zugänge"
        meta={liste != null ? zugaenge.length : undefined}
        aktion={
          istAdmin ? (
            <Button
              icon={<IconPlus />}
              disabled={liste == null || gesperrt != null || ohneNetz}
              aria-describedby={
                ohneNetz ? 'einwurf-ohne-netz' : gesperrt ? 'einwurf-gesperrt' : undefined
              }
              onClick={() => {
                anlegen.reset();
                setAnlegenOffen(true);
              }}
            >
              Einwurf-Zugang anlegen
            </Button>
          ) : null
        }
        koerperPolster
      >
        {ohneNetz && (
          <div
            id="einwurf-ohne-netz"
            data-lfh="einwurf-ohne-netz"
            style={{ marginBlockEnd: token.marginSM }}
          >
            <RechteHinweis sichtbar text={OHNE_VERBINDUNG_NICHT_AENDERBAR} />
          </div>
        )}
        {gesperrt && (
          <div
            id="einwurf-gesperrt"
            data-lfh="einwurf-gesperrt"
            style={{ marginBlockEnd: token.marginSM }}
          >
            <RechteHinweis sichtbar marke="Am Hub anbinden" text={gesperrt} />
          </div>
        )}
        {liste == null ? (
          ohneNetzUngeladen ? (
            <span data-lfh="einwurf-ungeladen" style={{ color: rollen.gedaempft }}>
              Einwurf-Zugänge ohne Verbindung nicht geladen
            </span>
          ) : listeQ.isError ? (
            <SeitenFehler
              text="Einwurf-Zugänge nicht ladbar"
              ursache={listeQ.error}
              onWiederholen={() => void listeQ.refetch()}
              laedt={listeQ.isFetching}
            />
          ) : (
            <Spin />
          )
        ) : (
          <>
            {listeQ.isError && (
              <div style={{ marginBlockEnd: token.marginSM }}>
                <SeitenFehler
                  text="Stand nicht aktuell: neu laden gescheitert"
                  ursache={listeQ.error}
                  onWiederholen={() => void listeQ.refetch()}
                  laedt={listeQ.isFetching}
                />
              </div>
            )}
            {hinweis && (
              <div data-lfh="einwurf-transport" style={{ marginBlockEnd: token.marginSM }}>
                <Alert type="warning" showIcon title={hinweis.titel} description={hinweis.text} />
              </div>
            )}
            <Liste<EinwurfZugangAnzeige>
              bordered
              dataSource={zugaenge}
              rowKey={(z) => z.id}
              emptyText="Noch kein Einwurf-Zugang"
              renderItem={(z) => {
                const zustand = einwurfZustand(z);
                const widerrufenAm = z.widerrufen_at != null;
                return (
                  <div data-lfh="einwurf-eintrag" {...(menue ? kontext.ausloeser(z) : {})}>
                    <ListenEintrag
                      actions={
                        menue && !widerrufenAm
                          ? [<ZeilenMenueAusloeser key="aktionen" menue={menue} zeile={z} />]
                          : undefined
                      }
                    >
                      <ListenEintragMeta
                        title={
                          <span
                            style={{
                              display: 'inline-flex',
                              gap: token.marginXS,
                              alignItems: 'center',
                              flexWrap: 'wrap',
                            }}
                          >
                            <span data-lfh="einwurf-name">{z.name}</span>
                            <Status groesse="klein" ton={zustand.ton} wort={zustand.wort} />
                          </span>
                        }
                        description={
                          <span style={{ color: rollen.gedaempft }}>
                            <Stapel als="span" abstand="xxs">
                              <RechteText scopes={[z.scope]} />
                              <span>
                                {z.zuletzt_genutzt_at
                                  ? `zuletzt genutzt ${zeit(z.zuletzt_genutzt_at)}`
                                  : 'noch nie genutzt'}
                                {z.gueltig_bis && ` · gültig bis ${zeitVoll(z.gueltig_bis)}`}
                                {z.schluessel_gewechselt_at &&
                                  !widerrufenAm &&
                                  ` · Schlüssel gewechselt ${zeit(z.schluessel_gewechselt_at)}`}
                                {z.widerrufen_at &&
                                  ` · widerrufen ${zeitVoll(z.widerrufen_at)}${z.widerrufen_von_name ? ` von ${z.widerrufen_von_name}` : ''}`}
                              </span>
                              {z.scope === 'alarmmeldungen:write' && (
                                <AlarmAngaben z={z} zeit={zeit} />
                              )}
                              {zeilenFehler.grund(z.id) && (
                                <ZeilenFehler
                                  fehler={zeilenFehler.grund(z.id)!.fehler}
                                  fallback={zeilenFehler.grund(z.id)!.fallback}
                                />
                              )}
                            </Stapel>
                          </span>
                        }
                      />
                    </ListenEintrag>
                  </div>
                );
              }}
            />
          </>
        )}
        {kontext.menue}
      </Paneel>

      <ErfassungsModal<FormWerte>
        offen={anlegenOffen}
        titel="Einwurf-Zugang anlegen"
        form={form}
        initialValues={{ scope: 'alarmmeldungen:write' }}
        erfassenText="Anlegen und Adresse zeigen"
        laeuft={anlegen.isPending}
        speicherung={anlegen}
        speicherFehlerTitel="Nicht angelegt"
        onErfassen={(w) => anlegen.mutateAsync(eingabe(w))}
        onFertig={() => setAnlegenOffen(false)}
        onAbbrechen={() => setAnlegenOffen(false)}
      >
        <Feld
          label="Name"
          name="name"
          rules={[
            pflicht('Name', { whitespace: true }),
            { max: ANBINDUNG_NAME_MAX, message: `Höchstens ${ANBINDUNG_NAME_MAX} Zeichen` },
          ]}
        >
          <Input placeholder="BOSWatch Wache 1" maxLength={ANBINDUNG_NAME_MAX} />
        </Feld>
        <Feld label="Zweck" name="scope" rules={[pflicht('Zweck')]}>
          <Radio.Group>
            <Stapel abstand="xxs">
              {EINWURF_ZWECKE.map((s) => (
                <Radio key={s} value={s}>
                  {SCOPE_TEXT[s]}{' '}
                  <span style={{ ...monoStil('monoFein', 500), color: rollen.schwach }}>{s}</span>
                </Radio>
              ))}
            </Stapel>
          </Radio.Group>
        </Feld>
        <Feld label="Gültig bis" name="gueltig_bis">
          <ZeitpunktEingabe art="frist" placeholder="bis zum Widerruf" style={{ width: '100%' }} />
        </Feld>
      </ErfassungsModal>

      <Rueckfrage
        zugang={wechselFuer}
        titel={(name) => `Schlüssel von ${name} wechseln?`}
        okText="Schlüssel wechseln"
        folge="Der bisherige Schlüssel gilt ab sofort nicht mehr, der Absender braucht die neue Adresse."
        fehlerTitel="Schlüssel nicht gewechselt"
        laeuft={wechseln.isPending}
        fehler={wechseln.error}
        onOk={(z) => wechseln.mutate(z)}
        onAbbrechen={() => setWechselFuer(null)}
      />
      <Rueckfrage
        zugang={widerrufFuer}
        titel={(name) => `${name} widerrufen?`}
        okText="Widerrufen"
        folge="Der Absender kommt ab sofort nicht mehr herein."
        fehlerTitel="Nicht widerrufen"
        laeuft={widerrufen.isPending}
        fehler={widerrufen.error}
        onOk={(z) => widerrufen.mutate(z)}
        onAbbrechen={() => setWiderrufFuer(null)}
      />
      <ProfilDialog
        zugang={profilFuer}
        laeuft={aendern.isPending}
        fehler={aendern.error}
        onOk={(z, profil) => aendern.mutate({ z, aenderung: { profil } })}
        onAbbrechen={() => setProfilFuer(null)}
      />
      <FreigabeDialog
        zugang={freigabeFuer}
        heute={heuteInZone(konv.zeitzone)}
        laeuft={aendern.isPending}
        fehler={aendern.error}
        onOk={(z, freigabe) => aendern.mutate({ z, aenderung: { freigabe } })}
        onAbbrechen={() => setFreigabeFuer(null)}
      />
      <Rueckfrage
        zugang={freigabeWegFuer}
        titel={(name) => `Freigabe von ${name} entfernen?`}
        okText="Freigabe entfernen"
        folge="Neue Alarmmeldungen werden nur noch abgelegt, ohne Einsatzvorschlag."
        fehlerTitel="Freigabe nicht entfernt"
        laeuft={aendern.isPending}
        fehler={aendern.error}
        onOk={(z) => aendern.mutate({ z, aenderung: { freigabe: null } })}
        onAbbrechen={() => setFreigabeWegFuer(null)}
      />
      <AdresseDialog neu={neu} transport={liste?.transport} onFertig={() => setNeu(null)} />
    </div>
  );
}
