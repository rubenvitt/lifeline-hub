import { useRef, useState } from 'react';
import { App, Button, Input, Modal, Switch } from 'antd';
import { ZahlFeld } from '../../components/ZahlFeld';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import AdminPage from '../../components/AdminPage';
import KopierbarerText from '../../components/KopierbarerText';
import Geheimfeld from '../../components/Geheimfeld';
import {
  BearbeitbaresPaneel,
  Datenfeld,
  Datenraster,
  Knopfreihe,
  Paneel,
  PaneelZeile,
  Stapel,
  Status,
  Textstufe,
  monoStil,
  useRollen,
  type BearbeitbaresFeld,
  schriftStil,
} from '../../components/instrument';
import { SeitenFehler, SeitenLeer, SeitenSkeleton } from '../../components/SeitenZustand';
import { RechteHinweis, SeitenHinweise, SpeicherFehler } from '../../components/SpeicherHinweis';
import { NUR_ADMIN } from '../../components/nurAnsicht';
import { ListenRueckweg } from '../../components/ListenRueckweg';
import { pflicht } from '../../components/pflichtRegel';
import { useAuth } from '../../auth/AuthContext';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { zahlText } from '../../anzeige/zahl';
import { formatKalenderdatum } from '../../anzeige/kalenderdatum';
import { heuteInZone } from '../../anzeige/zeitEingabe';
import { ApiError, isVeraltet } from '../../api/client';
import {
  SOFORT_ODER_NIE,
  adapterFehlerText,
  adapterVersuchText,
  checkAdapter,
  deleteAdapter,
  deleteGeheimnis,
  haltAdapter,
  loadAdapterListe,
  loadAdapterVersuche,
  resubmitAdapter,
  resumeAdapter,
  setGeheimnis,
  updateAdapter,
  type AdapterPatch,
} from '../../api/adapter';
import { ADAPTER_GEHEIMNIS_MAX, ADAPTER_NAME_MAX } from '../../api/eingabegrenzen';
import { globalKeys } from '../../api/queryKeys';
import type { AdapterAnzeige, AdapterArtAnzeige, AdapterPruefErgebnis } from '../../api/types';
import { ANBINDUNGEN_ABRUF_MS, anbindungenPath } from './anbindungAnzeige';
import {
  MATRIX_VERIFIZIERUNG_HINWEIS,
  adapterZustandAnzeige,
  einstellungenVon,
  einstellungenVonAdapter,
  einstellungsRegeln,
  entferneAdapter,
  hostWechsel,
  isVersandArt,
  letzteUebergabeAnzeige,
  speicherHinweisText,
  uebernimmAdapter,
  type HostWechsel,
} from './adapterAnzeige';
import { ADAPTER_LAN_WARNUNG, INTERVALL_MAX_S } from './AdapterPaneel';
import SchnappschussHinweis from '../../stammdaten/SchnappschussHinweis';
import AdapterVeranstaltungen from './AdapterVeranstaltungen';
import AdapterWebhook from './AdapterWebhook';
import AdapterDiveraFahrzeuge from './AdapterDiveraFahrzeuge';
import { FreigabeDialog } from './EinwurfAlarmDialoge';
import { Select } from '../../components/Select';
import PostfachBeispielmail, { PostfachAbgewiesen } from './PostfachBeispielmail';
import {
  POSTFACH,
  auswahlText,
  auswahlVon,
  auswahlVorgabe,
  isFreitextFeld,
} from './postfachAnzeige';

/** Art „Stammdaten-Abruf“ (LLH-1194): legt Schnappschüsse zum Prüfen an. */
const STAMMDATEN_ABRUF = 'stammdaten_abruf';
/** Art „Veranstaltungen (Schnittstelle v1)“ (LLH-2097): zeigt ihre Ablage (LLH-2335). */
const VERANSTALTUNGEN_ABRUF = 'veranstaltungen_abruf';
/** Art „HiOrg-Server (EFS)“ (LLH-1634): Veranstaltungen und Schnappschüsse des Personals. */
const HIORG_EFS = 'hiorg_efs';
/** Arten, die Veranstaltungen ablegen. */
const VERANSTALTUNGS_ARTEN = new Set([VERANSTALTUNGEN_ABRUF, HIORG_EFS]);
/** Art „Divera 24/7 · Fahrzeugstatus“ (LLH-2670): zeigt die Fahrzeuge mit ihrer Zuordnung. */
const DIVERA_FMS = 'divera_fms';
/** Arten, die Stammdaten-Schnappschüsse zum Prüfen anlegen. */
const SCHNAPPSCHUSS_ARTEN = new Set([STAMMDATEN_ABRUF, HIORG_EFS]);

/** Art „Matrix“ (LLH-2094): Konto des Ausgangs; trägt den Hinweis zur Verifizierung. */
const MATRIX = 'matrix';

/** Art „Threema Gateway“ (LLH-2096): die Prüfung liefert das Guthaben als Anzahl. */
const THREEMA = 'threema';

/** Formularwerte: Name, Intervall und je Einstellungsfeld `e_<name>` (flach für das Paneel). */
type Werte = Record<string, unknown> & { name: string; intervall_s: number };

const feldName = (name: string) => `e_${name}`;

function werteVon(a: AdapterAnzeige, art: AdapterArtAnzeige | undefined): Werte {
  const e = einstellungenVonAdapter(a);
  const werte: Werte = { name: a.name, intervall_s: a.intervall_s };
  for (const f of art?.felder ?? []) werte[feldName(f.name)] = e[f.name] ?? null;
  return werte;
}

/**
 * Nur Geändertes: Name getrimmt, Intervall, und die Einstellungen als Ganzes, sobald sich eine
 * ändert (der Server ersetzt sie gemeinsam). Rein und exportiert für den Test.
 */
export function adapterPatch(
  art: AdapterArtAnzeige | undefined,
  vorher: Werte,
  nachher: Werte,
): AdapterPatch {
  const patch: AdapterPatch = {};
  const name = String(nachher.name ?? '').trim();
  if (name !== vorher.name) patch.name = name;
  // Eine Versand-Art prüft im festen Takt der Art; ihr Intervall ist nicht bearbeitbar (LLH-2126).
  if (!isVersandArt(art) && nachher.intervall_s !== vorher.intervall_s)
    patch.intervall_s = nachher.intervall_s;
  if (art) {
    const von = (w: Werte) =>
      einstellungenVon(
        art.felder,
        Object.fromEntries(art.felder.map((f) => [f.name, w[feldName(f.name)]])),
      );
    const alt = von(vorher);
    const neu = von(nachher);
    if (JSON.stringify(alt) !== JSON.stringify(neu)) patch.einstellungen = neu;
  }
  return patch;
}

/** Abbruch der Rückfrage „Neues Ziel“: das Paneel bleibt offen und nennt den Grund. */
const ZIEL_NICHT_BESTAETIGT = 'Nicht gespeichert: das neue Ziel ist nicht bestätigt.';

/**
 * Ansicht eines Adapters `/admin/einstellungen/anbindungen/adapter/:adapterId` (LLH-2018, Entwurf
 * `docs/design/2026-11-22-adapter/Main.dc.html`). Kopf mit „Verbindung prüfen“,
 * „Anhalten“/„Fortsetzen“ und „Löschen …“; Paneele Zustand, Einstellungen
 * (`BearbeitbaresPaneel`, CAS über `geaendert_at`), Geheimnisse (`Geheimfeld` je Platz), Netz
 * (LAN-Ausnahme mit Rückfrage) und Letzte Versuche. Den Datensatz liefert die Liste der Seite
 * davor (ein Abruf, ein Cache-Fach), alle 30 s frisch. Trägt eine Änderung ein neues Ziel ein,
 * fragt die Seite vorher: der Server entfernt dann die Geheimnisse. Schreiben nur der
 * System-Admin, nie am gekoppelten ELW.
 */
export default function AdapterAnsicht() {
  const { adapterId } = useParams();
  const { benutzer } = useAuth();
  const isAdmin = benutzer?.system_rolle === 'admin';
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { token, rollen } = useRollen();
  const { konventionen: konv } = useAnzeigeKonventionen();
  /** Ergebnis von „Verbindung prüfen“ samt Stand, für den es galt; ein neuer Stand verwirft es. */
  const [pruefung, setPruefung] = useState<{
    ergebnis: AdapterPruefErgebnis;
    stand: string;
  } | null>(null);
  const [lanFrage, setLanFrage] = useState(false);
  const [loeschFrage, setLoeschFrage] = useState(false);
  const [freigabeOffen, setFreigabeOffen] = useState(false);
  const [freigabeWegFrage, setFreigabeWegFrage] = useState(false);
  const [zielFrage, setZielFrage] = useState<HostWechsel[] | null>(null);
  const zielAntwort = useRef<((ja: boolean) => void) | null>(null);

  const listeQ = useQuery({
    queryKey: globalKeys.adapter(),
    queryFn: loadAdapterListe,
    refetchInterval: ANBINDUNGEN_ABRUF_MS,
  });
  const versucheQ = useQuery({
    queryKey: globalKeys.adapterVersuche(adapterId ?? ''),
    queryFn: () => loadAdapterVersuche(adapterId ?? ''),
    refetchInterval: ANBINDUNGEN_ABRUF_MS,
    enabled: adapterId != null && listeQ.data?.adapter.some((a) => a.id === adapterId) === true,
  });
  const versucheNeu = () =>
    void qc.invalidateQueries({ queryKey: globalKeys.adapterVersuche(adapterId ?? '') });

  const pruefen = useMutation({
    ...SOFORT_ODER_NIE,
    mutationFn: ({ id }: { id: string; stand: string }) => checkAdapter(id),
    onSuccess: (ergebnis, { stand }) => {
      setPruefung({ ergebnis, stand });
      versucheNeu();
    },
  });
  const zustandWechsel = useMutation({
    ...SOFORT_ODER_NIE,
    mutationFn: ({ id, anhalten }: { id: string; anhalten: boolean }) =>
      anhalten ? haltAdapter(id) : resumeAdapter(id),
    onSuccess: (a) => uebernimmAdapter(qc, a),
  });
  const lan = useMutation({
    ...SOFORT_ODER_NIE,
    mutationFn: ({ a, an }: { a: AdapterAnzeige; an: boolean }) =>
      updateAdapter(a.id, { lan_erlaubt: an, basis_geaendert_at: a.geaendert_at }),
    onSuccess: (a) => {
      uebernimmAdapter(qc, a);
      setLanFrage(false);
    },
  });
  // Freigabe des Aufgabenträgers an einem Adapter, der Alarme abruft (LLH-1193, G2).
  const freigabe = useMutation({
    ...SOFORT_ODER_NIE,
    mutationFn: ({ id, wert }: { id: string; wert: { stelle: string; am: string } | null }) =>
      updateAdapter(id, { freigabe: wert }),
    onSuccess: (a) => {
      uebernimmAdapter(qc, a);
      setFreigabeOffen(false);
      setFreigabeWegFrage(false);
    },
  });
  const { message } = App.useApp();
  // „Erneut vorlegen“ (LLH-1194): sichtbar wird es erst beim nächsten Abruf, deshalb die Meldung.
  const erneutVorlegen = useMutation({
    ...SOFORT_ODER_NIE,
    mutationFn: (id: string) => resubmitAdapter(id),
    onSuccess: () => message.success('Wird beim nächsten Abruf erneut zum Prüfen vorgelegt'),
  });
  const loeschen = useMutation({
    ...SOFORT_ODER_NIE,
    mutationFn: (id: string) => deleteAdapter(id),
    onSuccess: (_, id) => {
      entferneAdapter(qc, id);
      void navigate(anbindungenPath());
    },
  });

  const liste = listeQ.data;
  const adapter = liste?.adapter.find((a) => a.id === adapterId);

  if (!liste) {
    if (listeQ.fetchStatus === 'paused') {
      return (
        <AdminPage titel="Adapter">
          <SeitenLeer
            titel="Ohne Verbindung nicht geladen"
            hinweis="Die Adapter lädt die Seite, sobald der Server wieder erreichbar ist."
          />
        </AdminPage>
      );
    }
    return listeQ.isError ? (
      <AdminPage titel="Adapter">
        <SeitenFehler
          text="Adapter nicht ladbar"
          ursache={listeQ.error}
          onWiederholen={() => void listeQ.refetch()}
          laedt={listeQ.isFetching}
        />
      </AdminPage>
    ) : (
      <SeitenSkeleton />
    );
  }
  if (!adapter) {
    return (
      <AdminPage titel="Adapter">
        <SeitenLeer
          titel="Adapter nicht gefunden"
          hinweis="Die Kennung gehört zu keinem Adapter dieser Organisation."
          aktion={{ label: 'Zu den Anbindungen', pfad: anbindungenPath() }}
        />
      </AdminPage>
    );
  }

  const art = liste.arten.find((x) => x.code === adapter.art);
  const gesperrt = liste.gesperrt_grund ?? null;
  const darfSchreiben = isAdmin && gesperrt == null;
  const grund = !isAdmin ? NUR_ADMIN : gesperrt != null ? 'am Hub anbinden' : undefined;
  const zeit = (w: string) => zeitKurz(w, konv);
  const versand = isVersandArt(art);
  const zustand = adapterZustandAnzeige(adapter, versand);
  // „Art unbekannt“ überdeckt „angehalten“ im Zustand; der Zeitpunkt sagt es trotzdem.
  const angehalten =
    adapter.angehalten_at != null ||
    adapter.zustand === 'aus' ||
    adapter.zustand === 'braucht_eingriff';
  const pruefErgebnis = pruefung?.stand === adapter.geaendert_at ? pruefung.ergebnis : null;
  const speicherText = speicherHinweisText(liste.speicher);
  const geheimnisseGesperrt =
    liste.speicher === 'fehlt' ? 'Geheimnisspeicher ohne Schlüssel' : undefined;
  const einstellungen = einstellungenVonAdapter(adapter);
  const zeigtEinstellungen = adapter.einstellungen != null;

  const fragZiel = (wechsel: HostWechsel[]) =>
    new Promise<boolean>((resolve) => {
      zielAntwort.current = resolve;
      setZielFrage(wechsel);
    });
  const beantworteZiel = (ja: boolean) => {
    zielAntwort.current?.(ja);
    zielAntwort.current = null;
    setZielFrage(null);
  };

  const speichern = async (patch: AdapterPatch, basis: string | undefined) => {
    if (patch.einstellungen && art) {
      // Gegen den Stand des Servers, nicht den Cache: nach einem Konflikt oder einem eben gesetzten
      // Geheimnis wäre der bis zu 30 s alt, und die Rückfrage fehlte, wo der Server löscht.
      const frisch = await qc.fetchQuery({
        queryKey: globalKeys.adapter(),
        queryFn: loadAdapterListe,
        staleTime: 0,
      });
      const jetzt = frisch.adapter.find((a) => a.id === adapter.id) ?? adapter;
      const wechsel = jetzt.geheimnisse.some((g) => g.is_gesetzt)
        ? hostWechsel(art.felder, einstellungenVonAdapter(jetzt), patch.einstellungen)
        : [];
      if (wechsel.length > 0 && !(await fragZiel(wechsel))) {
        throw new ApiError(0, ZIEL_NICHT_BESTAETIGT);
      }
    }
    const a = await updateAdapter(adapter.id, {
      ...patch,
      ...(basis !== undefined ? { basis_geaendert_at: basis } : {}),
    });
    uebernimmAdapter(qc, a);
  };

  const felder: BearbeitbaresFeld<Werte>[] = [
    {
      name: 'name',
      label: 'Name',
      anzeige: adapter.name,
      eingabe: <Input maxLength={ADAPTER_NAME_MAX} autoComplete="off" />,
      regeln: [
        pflicht('Name', { whitespace: true }),
        { max: ADAPTER_NAME_MAX, message: `Höchstens ${ADAPTER_NAME_MAX} Zeichen` },
      ],
    },
    ...(versand
      ? []
      : [
          {
            name: 'intervall_s',
            label: 'Intervall',
            anzeige: <span style={monoStil('mono')}>{`${adapter.intervall_s} s`}</span>,
            eingabe: (
              <ZahlFeld min={art?.intervall_min_s ?? 1} max={INTERVALL_MAX_S} ganz einheit="s" />
            ),
            regeln: [pflicht('Intervall')],
          },
        ]),
    ...(zeigtEinstellungen && art
      ? art.felder
          // Die Bezeichnungen des Freitexts nur beim Profil Freitext (LLH-1195).
          .filter(
            (f) =>
              !(adapter.art === POSTFACH && isFreitextFeld(f.name)) ||
              (einstellungen.profil ?? 'freitext') === 'freitext',
          )
          .map((f): BearbeitbaresFeld<Werte> => {
            const auswahl = auswahlVon(adapter.art, f.name);
            const wert = einstellungen[f.name] ?? auswahlVorgabe(adapter.art, f.name);
            return {
              name: feldName(f.name),
              label: f.bezeichnung,
              breit: f.typ === 'url' || f.typ === 'host',
              mono: f.typ !== 'text' && auswahl == null,
              anzeige:
                wert == null
                  ? '—'
                  : auswahl
                    ? auswahlText(adapter.art, f.name, String(wert))
                    : String(wert),
              eingabe: auswahl ? (
                <Select options={auswahl} />
              ) : f.typ === 'zahl' ? (
                <ZahlFeld />
              ) : (
                <Input maxLength={f.max > 0 ? f.max : undefined} autoComplete="off" />
              ),
              regeln: einstellungsRegeln(f, art.http_im_lan),
            };
          })
      : []),
  ];

  const nebenFehler = pruefen.error ?? zustandWechsel.error ?? lan.error ?? erneutVorlegen.error;
  const istAbruf = SCHNAPPSCHUSS_ARTEN.has(adapter.art);

  return (
    <AdminPage
      pfad={[
        { title: <ListenRueckweg to={anbindungenPath()}>Anbindungen</ListenRueckweg> },
        { title: adapter.name },
      ]}
      titel={
        <span
          style={{ display: 'inline-flex', gap: token.marginXS, alignItems: 'center' }}
          data-lfh="adapter-titel"
        >
          {adapter.name}
          <Status groesse="klein" ton={zustand.ton} wort={zustand.wort} />
        </span>
      }
      aktionen={
        isAdmin && (
          <Knopfreihe>
            <Button
              disabled={gesperrt != null || art == null}
              loading={pruefen.isPending}
              onClick={() => pruefen.mutate({ id: adapter.id, stand: adapter.geaendert_at })}
            >
              Verbindung prüfen
            </Button>
            <Button
              disabled={gesperrt != null}
              loading={zustandWechsel.isPending}
              onClick={() => zustandWechsel.mutate({ id: adapter.id, anhalten: !angehalten })}
            >
              {angehalten ? 'Fortsetzen' : 'Anhalten'}
            </Button>
            {istAbruf && (
              <Button
                disabled={gesperrt != null}
                loading={erneutVorlegen.isPending}
                onClick={() => erneutVorlegen.mutate(adapter.id)}
              >
                Erneut vorlegen
              </Button>
            )}
            <Button
              danger
              disabled={gesperrt != null}
              onClick={() => {
                loeschen.reset();
                setLoeschFrage(true);
              }}
            >
              Löschen …
            </Button>
          </Knopfreihe>
        )
      }
      hinweis={
        <SeitenHinweise
          rechteFehlt={!isAdmin}
          rechteText={NUR_ADMIN}
          fehler={nebenFehler}
          fehlerTitel="Nicht ausgeführt"
        />
      }
    >
      {gesperrt && (
        <div style={{ marginBlockEnd: token.margin }}>
          <RechteHinweis sichtbar marke="Am Hub anbinden" text={gesperrt} />
        </div>
      )}
      {listeQ.isError && (
        <div style={{ marginBlockEnd: token.margin }}>
          <SeitenFehler
            text="Stand nicht aktuell: neu laden gescheitert"
            ursache={listeQ.error}
            onWiederholen={() => void listeQ.refetch()}
            laedt={listeQ.isFetching}
          />
        </div>
      )}
      <Stapel abstand="md">
        {istAbruf && <SchnappschussHinweis adapterId={adapter.id} />}
        {adapter.art === MATRIX && (
          <Paneel titel="Verifizierung" koerperPolster>
            <span data-lfh="adapter-matrix-verifizierung">
              <Textstufe stufe="textKlein" ton="gedaempft">
                {MATRIX_VERIFIZIERUNG_HINWEIS}
              </Textstufe>
            </span>
          </Paneel>
        )}
        {adapter.art === THREEMA && (
          <ThreemaGuthaben guthaben={pruefErgebnis?.anzahl ?? adapter.letzte_anzahl} />
        )}
        {adapter.art === THREEMA && <ThreemaCallback adapterId={adapter.id} />}
        <Paneel
          titel="Zustand"
          fuss={
            pruefErgebnis && (
              <div data-lfh="adapter-pruefung" role="status">
                <Stapel richtung="zeile" umbruch abstand="sm" ausrichten="mitte">
                  <Status
                    groesse="klein"
                    ton={pruefErgebnis.erfolg ? 'normal' : 'achtung'}
                    wort={`Verbindung prüfen: ${adapterVersuchText({ ...pruefErgebnis, probe: false }, versand).replace(/^abgerufen/, 'erreichbar')}`}
                  />
                  <span style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}>
                    <span style={monoStil('monoKlein')}>{`${pruefErgebnis.dauer_ms} ms`}</span>
                    {versand ? null : ' · nichts übernommen'}
                  </span>
                </Stapel>
              </div>
            )
          }
        >
          <Datenraster spalten={4} beschriftung="Zustand">
            <Datenfeld label="Zustand">
              <Stapel abstand="xxs" ausrichten="start">
                <Status groesse="klein" ton={zustand.ton} wort={zustand.wort} />
                <span style={{ color: rollen.gedaempft }}>
                  {adapter.zustand === 'braucht_eingriff' && adapter.angehalten_grund
                    ? `angehalten: ${adapterFehlerText(adapter.angehalten_grund, adapter.letzter_fehler?.status)}`
                    : adapter.fehler_seit
                      ? `seit ${zeit(adapter.fehler_seit)}, ${adapter.fehlversuche} Fehlversuche`
                      : adapter.angehalten_at
                        ? `angehalten ${zeit(adapter.angehalten_at)}`
                        : null}
                </span>
              </Stapel>
            </Datenfeld>
            <Datenfeld label={versand ? 'Zuletzt geprüft' : 'Zuletzt erfolgreich'}>
              {adapter.letzter_erfolg_at ? (
                <Stapel abstand="xxs">
                  <span style={monoStil('mono')}>{zeit(adapter.letzter_erfolg_at)}</span>
                  {adapter.letzte_anzahl != null && !versand && (
                    <span style={{ color: rollen.gedaempft }}>
                      {adapter.letzte_anzahl === 1
                        ? '1 Eintrag'
                        : `${adapter.letzte_anzahl} Einträge`}
                    </span>
                  )}
                </Stapel>
              ) : (
                'noch nie'
              )}
            </Datenfeld>
            {versand && <LetzteUebergabe adapter={adapter} zeit={zeit} />}
            <Datenfeld label="Letzter Fehler">
              {adapter.letzter_fehler ? (
                <Stapel abstand="xxs">
                  <span>
                    {adapterFehlerText(adapter.letzter_fehler.art, adapter.letzter_fehler.status)}
                  </span>
                  <span style={{ ...monoStil('monoKlein'), color: rollen.gedaempft }}>
                    {zeit(adapter.letzter_fehler.at)}
                  </span>
                </Stapel>
              ) : (
                'keiner'
              )}
            </Datenfeld>
            {adapter.art === POSTFACH && (
              <PostfachAbgewiesen abgewiesen={adapter.abgewiesen} zeit={zeit} />
            )}
            <Datenfeld label={versand ? 'Nächste Prüfung' : 'Nächster Versuch'}>
              {art == null ? (
                'ruft nicht ab'
              ) : angehalten ? (
                'angehalten'
              ) : adapter.naechster_abruf_at ? (
                <span style={monoStil('mono')}>{zeit(adapter.naechster_abruf_at)}</span>
              ) : (
                'sofort'
              )}
            </Datenfeld>
            <Datenfeld label="Art">
              {adapter.art_bezeichnung ?? adapter.art}{' '}
              <span style={{ ...monoStil('monoFein', 500), color: rollen.schwach }}>
                {adapter.art}
              </span>
            </Datenfeld>
            <Datenfeld label="Angelegt">{zeit(adapter.angelegt_at)}</Datenfeld>
          </Datenraster>
        </Paneel>

        {art?.is_alarm && (
          <Paneel
            titel="Freigabe"
            koerperPolster
            aktion={
              darfSchreiben && (
                <Knopfreihe>
                  <Button
                    onClick={() => {
                      freigabe.reset();
                      setFreigabeOffen(true);
                    }}
                  >
                    {adapter.freigabe ? 'Freigabe ändern …' : 'Freigabe vermerken …'}
                  </Button>
                  {adapter.freigabe && (
                    <Button
                      danger
                      onClick={() => {
                        freigabe.reset();
                        setFreigabeWegFrage(true);
                      }}
                    >
                      Freigabe entfernen …
                    </Button>
                  )}
                </Knopfreihe>
              )
            }
          >
            <div data-lfh="adapter-freigabe">
              {adapter.freigabe ? (
                <Datenraster spalten={3} beschriftung="Freigabe">
                  <Datenfeld label="Stelle">{adapter.freigabe.stelle}</Datenfeld>
                  <Datenfeld label="Freigegeben am" mono>
                    {formatKalenderdatum(adapter.freigabe.am)}
                  </Datenfeld>
                  <Datenfeld label="Vermerkt">
                    <Stapel abstand="xxs">
                      <span style={monoStil('mono')}>{zeit(adapter.freigabe.vermerkt_at)}</span>
                      {adapter.freigabe.vermerkt_von_name && (
                        <span style={{ color: rollen.gedaempft }}>
                          {adapter.freigabe.vermerkt_von_name}
                        </span>
                      )}
                    </Stapel>
                  </Datenfeld>
                </Datenraster>
              ) : (
                <Status groesse="klein" ton="achtung" wort="ohne Freigabe" />
              )}
            </div>
          </Paneel>
        )}

        {art?.nimmt_ausloeser && (
          <AdapterWebhook adapter={adapter} darfSchreiben={darfSchreiben} zeit={zeit} />
        )}

        <BearbeitbaresPaneel<Werte, AdapterPatch>
          key={adapter.id}
          titel="Einstellungen"
          datensatz={adapter}
          werte={werteVon(adapter, art)}
          felder={felder}
          patch={(vorher, nachher) => adapterPatch(art, vorher, nachher)}
          onSpeichern={speichern}
          onNeuLaden={() => void listeQ.refetch()}
          darfSchreiben={darfSchreiben && art != null}
          grund={grund ?? (art == null ? 'Art unbekannt' : undefined)}
          isSperrkonflikt={isVeraltet}
          modus="paneel"
          spalten={2}
        />

        {adapter.art === POSTFACH && (
          <PostfachBeispielmail adapterId={adapter.id} darfPruefen={isAdmin && art != null} />
        )}

        <Paneel
          titel="Geheimnisse"
          meta={
            liste.speicher_fingerabdruck ? (
              <span>
                Schlüssel <span style={monoStil('monoKlein')}>{liste.speicher_fingerabdruck}</span>
              </span>
            ) : undefined
          }
          koerperPolster
        >
          <Stapel abstand="xs">
            {speicherText && (
              <div data-lfh="adapter-speicher">
                <RechteHinweis sichtbar marke="Geheimnisspeicher" text={speicherText} />
              </div>
            )}
            {adapter.geheimnisse.length === 0 ? (
              <span style={{ color: rollen.gedaempft }}>
                {art == null
                  ? 'Die Art kennt dieser Server nicht; ihre Plätze sind unbekannt.'
                  : 'Diese Art braucht keine Geheimnisse.'}
              </span>
            ) : (
              adapter.geheimnisse.map((platz) => (
                <Geheimfeld
                  key={platz.name}
                  platz={platz}
                  darfSchreiben={darfSchreiben}
                  gesperrt={geheimnisseGesperrt}
                  maxLaenge={ADAPTER_GEHEIMNIS_MAX}
                  onSetzen={async (wert) => {
                    await setGeheimnis(adapter.id, platz.name, wert);
                    void qc.invalidateQueries({ queryKey: globalKeys.adapter() });
                  }}
                  onEntfernen={async () => {
                    await deleteGeheimnis(adapter.id, platz.name);
                    void qc.invalidateQueries({ queryKey: globalKeys.adapter() });
                  }}
                />
              ))
            )}
          </Stapel>
        </Paneel>

        <Paneel titel="Netz" koerperPolster>
          <Stapel richtung="zeile" abstand="sm" ausrichten="start">
            <Switch
              id="adapter-lan"
              checked={adapter.lan_erlaubt}
              disabled={!darfSchreiben || art == null}
              loading={lan.isPending}
              aria-label="Ziel im lokalen Netz erlauben"
              onChange={(an) => {
                lan.reset();
                if (an) setLanFrage(true);
                else lan.mutate({ a: adapter, an: false });
              }}
            />
            <Stapel abstand="xxs">
              <label htmlFor="adapter-lan">Ziel im lokalen Netz erlauben</label>
              <span style={{ color: rollen.gedaempft }}>{ADAPTER_LAN_WARNUNG}</span>
            </Stapel>
          </Stapel>
        </Paneel>

        {VERANSTALTUNGS_ARTEN.has(adapter.art) && <AdapterVeranstaltungen adapterId={adapter.id} />}
        {adapter.art === DIVERA_FMS && (
          <AdapterDiveraFahrzeuge adapterId={adapter.id} darfSchreiben={darfSchreiben} />
        )}
        <Verlauf versuche={versucheQ} zeit={zeit} versand={versand} />
      </Stapel>

      <Modal
        open={zielFrage != null}
        title="Neues Ziel: Geheimnisse werden entfernt"
        okText="Speichern und entfernen"
        cancelText="Abbrechen"
        onOk={() => beantworteZiel(true)}
        onCancel={() => beantworteZiel(false)}
        destroyOnHidden
      >
        {zielFrage && (
          <Stapel abstand="sm">
            <Datenraster spalten={2} beschriftung="Ziel">
              {zielFrage.map((w) => (
                <Datenfeld key={w.feld} label={w.feld} mono breit>
                  {`${w.bisher ?? 'bisher keins'} → ${w.neu}`}
                </Datenfeld>
              ))}
            </Datenraster>
            <span>
              Die gespeicherten Geheimnisse gingen sonst an einen anderen Server. Nach dem Speichern
              sind sie entfernt und müssen neu gesetzt werden:{' '}
              {adapter.geheimnisse
                .filter((g) => g.is_gesetzt)
                .map((g) => g.bezeichnung)
                .join(', ')}
              .
            </span>
          </Stapel>
        )}
      </Modal>

      <FreigabeDialog
        zugang={freigabeOffen ? adapter : null}
        heute={heuteInZone(konv.zeitzone)}
        laeuft={freigabe.isPending}
        fehler={freigabe.error}
        onOk={(a, wert) => freigabe.mutate({ id: a.id, wert })}
        onAbbrechen={() => setFreigabeOffen(false)}
      />
      <Modal
        open={freigabeWegFrage}
        title={`Freigabe von ${adapter.name} entfernen?`}
        okText="Freigabe entfernen"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: freigabe.isPending }}
        cancelButtonProps={{ disabled: freigabe.isPending }}
        onOk={() => freigabe.mutate({ id: adapter.id, wert: null })}
        onCancel={() => {
          if (!freigabe.isPending) setFreigabeWegFrage(false);
        }}
        destroyOnHidden
      >
        <p>Neue Alarme werden nur noch abgelegt, ohne Einsatzvorschlag.</p>
        <SpeicherFehler fehler={freigabe.error} titel="Freigabe nicht entfernt" />
      </Modal>

      <Modal
        open={lanFrage}
        title="Ziel im lokalen Netz erlauben?"
        okText="Erlauben"
        cancelText="Abbrechen"
        okButtonProps={{ loading: lan.isPending }}
        onOk={() => lan.mutate({ a: adapter, an: true })}
        onCancel={() => setLanFrage(false)}
        destroyOnHidden
      >
        <p>
          Der Adapter darf dann auch Adressen im lokalen Netz abrufen, etwa einen Server der Wache.
          Loopback und Link-Local bleiben gesperrt. Nur einschalten, wenn das Ziel wirklich dort
          steht.
        </p>
        <SpeicherFehler fehler={lan.error} titel="Nicht geändert" />
      </Modal>

      <Modal
        open={loeschFrage}
        title={`${adapter.name} löschen?`}
        okText="Löschen"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: loeschen.isPending }}
        cancelButtonProps={{ disabled: loeschen.isPending }}
        onOk={() => loeschen.mutate(adapter.id)}
        onCancel={() => {
          if (!loeschen.isPending) setLoeschFrage(false);
        }}
        destroyOnHidden
      >
        <p>
          Der Adapter ruft danach nichts mehr ab. Seine Geheimnisse und sein Verlauf werden mit
          gelöscht.
        </p>
        <SpeicherFehler fehler={loeschen.error} titel="Nicht gelöscht" />
      </Modal>
    </AdminPage>
  );
}

/**
 * Paneel „Letzte Versuche“: Abrufe und Prüfungen, neueste zuerst, ohne Rumpf der Antwort. Bei
 * einer Versand-Art „Letzte Prüfungen“, denn ihr Lauf prüft nur die Verbindung (LLH-2126).
 */
function Verlauf({
  versuche: q,
  zeit,
  versand,
}: {
  versuche: ReturnType<typeof useQuery<Awaited<ReturnType<typeof loadAdapterVersuche>>>>;
  zeit: (w: string) => string;
  versand: boolean;
}) {
  const { rollen } = useRollen();
  const versuche = q.data ?? [];
  return (
    <Paneel
      titel={versand ? 'Letzte Prüfungen' : 'Letzte Versuche'}
      meta={q.data ? `${versuche.length} von höchstens 50` : undefined}
    >
      {q.isError && (
        <PaneelZeile>
          <SeitenFehler
            text={q.data ? 'Stand nicht aktuell: neu laden gescheitert' : 'Verlauf nicht ladbar'}
            ursache={q.error}
            onWiederholen={() => void q.refetch()}
            laedt={q.isFetching}
          />
        </PaneelZeile>
      )}
      {!q.data ? (
        !q.isError && (
          <PaneelZeile>
            <span style={{ color: rollen.gedaempft }}>
              {q.fetchStatus === 'paused'
                ? 'Ohne Verbindung nicht geladen.'
                : 'Verlauf wird geladen …'}
            </span>
          </PaneelZeile>
        )
      ) : versuche.length === 0 ? (
        <PaneelZeile>
          <span style={{ color: rollen.gedaempft }}>
            {versand ? 'Noch keine Prüfung.' : 'Noch kein Abruf.'}
          </span>
        </PaneelZeile>
      ) : (
        versuche.map((v, i) => (
          <PaneelZeile key={`${v.at}-${i}`}>
            <div data-lfh="adapter-versuch">
              <Stapel richtung="zeile" umbruch abstand="md" ausrichten="baseline">
                <span style={monoStil('monoKlein')}>{zeit(v.at)}</span>
                <span style={{ color: v.erfolg ? rollen.text : rollen.achtungText }}>
                  {adapterVersuchText(v, versand)}
                </span>
                <span
                  style={{ ...monoStil('monoKlein'), color: rollen.gedaempft }}
                >{`${v.dauer_ms} ms`}</span>
              </Stapel>
            </div>
          </PaneelZeile>
        ))
      )}
    </Paneel>
  );
}

/** Der letzte Zustellversuch aus dem Ausgang, nur an einer Versand-Anbindung (LLH-2160). */
function LetzteUebergabe({
  adapter,
  zeit,
}: {
  adapter: AdapterAnzeige;
  zeit: (w: string) => string;
}) {
  const { rollen } = useRollen();
  const u = adapter.letzte_uebergabe;
  const anzeige = letzteUebergabeAnzeige(u);
  return (
    <Datenfeld label="Letzte Übergabe">
      {u && anzeige ? (
        <Stapel abstand="xxs" ausrichten="start">
          <Status groesse="klein" ton={anzeige.ton} wort={anzeige.wort} />
          <span style={{ ...monoStil('monoKlein'), color: rollen.gedaempft }}>{zeit(u.at)}</span>
        </Stapel>
      ) : (
        'noch keine'
      )}
    </Datenfeld>
  );
}

/**
 * Die Callback-URL eines Threema-Gateways (LLH-2159): Threema schickt Empfangs- und
 * Lesebestätigungen nur dorthin. Die Adresse ist die, unter der dieser Hub gerade geöffnet ist;
 * ob sie von außen erreichbar ist, kann der Hub nicht prüfen.
 */
function ThreemaCallback({ adapterId }: { adapterId: string }) {
  const url = `${window.location.origin}/api/integrations/${adapterId}/threema-callback`;
  return (
    <Paneel titel="Callback-URL" koerperPolster>
      <span data-lfh="adapter-threema-callback">
        <Stapel abstand="xxs">
          <KopierbarerText text={url} bezeichnung="Callback-URL">
            <span style={monoStil('mono')}>{url}</span>
          </KopierbarerText>
          <Textstufe stufe="textKlein" ton="gedaempft">
            Im Adminbereich von Threema bei dieser Gateway-ID als Callback eintragen und eingehende
            Nachrichten einschalten. Threema erreicht den Hub nur über HTTPS mit einem öffentlichen
            Zertifikat; ohne das bleiben Versände bei „übergeben“.
          </Textstufe>
        </Stapel>
      </span>
    </Paneel>
  );
}

/**
 * Das Guthaben eines Threema-Gateways (LLH-2096): die Anzahl der letzten Prüfung von Hand oder
 * des letzten Laufs. Bei 0 scheitert jeder Versand; der Hinweis sagt es vorher.
 */
function ThreemaGuthaben({ guthaben }: { guthaben: number | null | undefined }) {
  return (
    <Paneel titel="Guthaben" koerperPolster>
      <span data-lfh="adapter-threema-guthaben">
        <Stapel abstand="xxs">
          <span style={monoStil('mono')}>
            {guthaben == null ? 'noch nicht geprüft' : `${zahlText(guthaben)} Credits`}
          </span>
          {guthaben === 0 && (
            <Textstufe stufe="textKlein" ton="alarm">
              Kein Guthaben: jeder Versand scheitert, bis Credits nachgekauft sind.
            </Textstufe>
          )}
        </Stapel>
      </span>
    </Paneel>
  );
}
