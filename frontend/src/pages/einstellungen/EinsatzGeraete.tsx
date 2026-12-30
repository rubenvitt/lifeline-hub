import { isNichtGeladen } from '../../api/abrufZustand';
import { useEffect, useState } from 'react';
import { Alert, App, Button, Form, Input, Modal, Typography } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router';
import type { Dayjs } from 'dayjs';
import { QRCodeSVG } from 'qrcode.react';
import { IconKreuz, IconPlus, IconSchluessel, IconUhr } from '../../icons';
import { Feld, Formularpaneel, MetaZeile, monoStil, useRollen } from '../../components/instrument';
import { Liste, ListenEintrag, ListenEintragMeta } from '../../components/Liste';
import { HERVORGEHOBEN, type WeitereAktionen } from '../../components/Datensicht';
import { DeeplinkHinweis } from '../../components/DeeplinkHinweis';
import { ZeilenMenueAusloeser } from '../../components/ZeilenMenueAusloeser';
import { useZeilenMenueKontext } from '../../components/useDatensatzKontextMenue';
import { Select } from '../../components/Select';
import KopierbarerText from '../../components/KopierbarerText';
import { ErfassungsModal } from '../../components/Erfassung';
import FormularEingehaengt from '../../components/FormularEingehaengt';
import { useFormularEingehaengt } from '../../components/useFormularEingehaengt';
import { SeitenFehler, SeitenLeer, SeitenSkeleton } from '../../components/SeitenZustand';
import { SeitenHinweise, SpeicherFehler } from '../../components/SpeicherHinweis';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { ZeitpunktEingabe } from '../../anzeige/ZeitpunktEingabe';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import {
  ladeGeraete,
  legeKopplungAn,
  stelleCodeAus,
  verlaengereKopplung,
  widerrufeKopplung,
  type NeueKopplung,
} from '../../api/geraete';
import { listeUhs } from '../../api/einsatzUhs';
import { ladeBetreuung } from '../../api/betreuung';
import { listeBr } from '../../api/einsatzBereitstellungsraum';
import { listeAbschnitte } from '../../api/einsatzabschnitte';
import { listeEinheiten } from '../../api/einheiten';
import { ladeVerpflegung } from '../../api/verpflegung';
import { einsatzKeys } from '../../api/queryKeys';
import type {
  Funktionsansicht,
  GeraeteUebersicht,
  KopplungAnzeige,
  KopplungMitCode,
} from '../../api/types';
import {
  darfLeitungsaktion,
  fuehrtHier,
  hatRecht,
  istSpiegel,
  liegtInRechtegrenze,
  rechtegrenze,
} from '../../einsatz/schreibrecht';
import { useAuth } from '../../auth/AuthContext';
import { fehlendesRechtGrund } from '../../components/nurAnsicht';
import { modulRegistry } from '../../einsatz/modulRegistry';
import { koppelnAdresse, parseRouteId } from '../../routing/deeplinks';
import { deeplinkStand, useQueryParamSelektion } from '../../routing/useQueryParamSelektion';
import { useEinstellungenDaten } from '../EinsatzEinstellungenPage';
import {
  ANSICHT_LABEL,
  ANSICHT_SPERRHINWEIS,
  ANSICHT_ZWECK,
  STATUS_WORT,
  codeGruppiert,
  endeFehler,
  istBeendet,
  OHNE_STELLE,
  OHNE_STELLE_LABEL,
  sperrSatz,
  STELLENART_FELD,
  stelleIdAusWahl,
  stellenFeldVon,
  stellenOptionen,
  verlaengernVorbelegung,
  type StellenWert,
} from './geraeteKern';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import EinsatzAnbindungen from './EinsatzAnbindungen';
import EinsatzLagebildExtern from './EinsatzLagebildExtern';
import EinsatzHelfer from './EinsatzHelfer';
import HelferAlarmPaneel from './HelferAlarmPaneel';
import { pflicht } from '../../components/pflichtRegel';

/**
 * Ohne eines der Rechte dieser Sektion (Geräte, Helfer, Freigaben nach außen; LLH-2282) lädt sie
 * nichts (der Server lässt nur sie zu, auch keinen Admin): ein Leerzustand mit Grund, kein „Nur
 * Ansicht“ — es gibt nichts anzusehen.
 */
export const RECHTE_TEXT = fehlendesRechtGrund('incident:devices');

/** Ohne das Recht auf die Geräte: keine Liste, keine Ansichten. */
const OHNE_GERAETE: GeraeteUebersicht = { kopplungen: [], sperren: [], ansichten: [] };
/** Grund an einer Ansicht über der eigenen Rechtegrenze (LLH-2525). */
export const ANSICHT_UEBER_GRENZE = 'mehr Rechte als die eigenen';

interface AnlegenWerte {
  ansicht?: Funktionsansicht;
  stelle_id?: StellenWert;
  bezeichnung?: string;
}

interface VerlaengernWerte {
  ende: Dayjs | null;
}

function modulName(key: string): string {
  return modulRegistry.find((m) => m.key === key)?.label ?? key;
}

/**
 * Sektion `…/einstellungen/geraete` — Gerätekopplung (LFH-892, Spec `geraete-kopplung`).
 *
 * Mit dem Recht `incident:devices` koppelt man hier UHS-Tablet, UHS-Laptop oder Lagemonitor an
 * diesen Einsatz. Das Anlegen gibt einen Code aus, der 10 Minuten gilt und genau einmal einlösbar ist; er steht
 * einmal als Text und als QR im Dialog und ist danach nicht mehr abrufbar (der Server speichert
 * nur seinen Hash). Für einen weiteren Versuch stellt „Neuen Code ausstellen" einen frischen aus.
 *
 * Speicherweg sofort, wie die Pegel: jede Handlung ist ein eigener Aufruf, kein Entwurf. Widerruf
 * ist unumkehrbar und fragt deshalb zurück (LFH-363); Verlängern und Neu-Ausstellen nicht.
 *
 * Rechte (LLH-2282): jeder Teil fragt sein Recht, wie der Server (`EinsatzLeitungszugriff<R>`,
 * auch kein System-Admin ohne Mitgliedschaft): die Geräte `incident:devices`, die Helfer-App
 * `incident:helpers`, Anbindungen und Lagebild für Externe `incident:sharing`. Fehlen alle drei,
 * lädt die Sektion nichts und nennt den Grund.
 *
 * `?einheit=<id>` ist der Auftrag „Gerät koppeln“ aus dem Einheiten-Detail (LLH-1579): die Maske
 * öffnet mit Ansicht „Einheit“ und dieser Einheit; der Auftrag verfällt danach.
 *
 * `?kopplung=<id>` ist der Auftrag „Verlängern“ aus dem Eingang „Kopplung läuft ab“ (LLH-2429,
 * `frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“): die Zeile ist hervorgehoben und im
 * Bild, „Verlängern“ öffnet sich für sie. Eine beendete Kopplung oder eine Person, die nicht
 * koppeln darf (Spiegel), sieht nur die Zeile; eine unbekannte Kennung nennt die Hinweisleiste.
 */
export default function EinsatzGeraete() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const qc = useQueryClient();
  const { message } = App.useApp();
  const { token, rollen } = useRollen();
  const { konventionen: konv } = useAnzeigeKonventionen();
  const daten = useEinstellungenDaten(einsatzId);
  const geraeteLesen = hatRecht(daten.einsatz, 'incident:devices');
  const helferLesen = hatRecht(daten.einsatz, 'incident:helpers');
  const freigabenLesen = hatRecht(daten.einsatz, 'incident:sharing');
  // Koppeln und Widerrufen schreiben einen ETB-Eintrag; am Spiegel sperrt das die Datenbank
  // (LLH-1492).
  const darfKoppeln = darfLeitungsaktion(daten.einsatz, 'incident:devices');
  // Eine Ansicht mit mehr Rechten, als man selbst im Einsatz hat, koppelt der Server nicht
  // (`fordere_innerhalb_rechtegrenze`, LLH-2282); die Oberfläche bietet sie nicht an (LLH-2525).
  const { benutzer } = useAuth();
  const grenze = rechtegrenze(daten.einsatz, benutzer);
  const darfHelfer = darfLeitungsaktion(daten.einsatz, 'incident:helpers');
  // Lagebild für Externe (LLH-1496) und Anbindungen (LLH-1638): die Freigabe gilt an dieser
  // Instanz, auch am Spiegel (der ETB-Eintrag geht dort als Antrag); führt eine andere Instanz
  // ohne Spiegel hier, lehnt der Server ab.
  const darfFreigeben =
    freigabenLesen && daten.istAktiv && (istSpiegel(daten.einsatz) || fuehrtHier(daten.einsatz));

  const [anlegenOffen, setAnlegenOffen] = useState(false);
  const [anlegenVorbelegung, setAnlegenVorbelegung] = useState<AnlegenWerte | undefined>();
  const [anzeigeCode, setAnzeigeCode] = useState<KopplungMitCode | null>(null);
  const [verlaengernFuer, setVerlaengernFuer] = useState<KopplungAnzeige | null>(null);
  const [widerrufFuer, setWiderrufFuer] = useState<KopplungAnzeige | null>(null);
  const [anlegenForm] = Form.useForm<AnlegenWerte>();
  const [verlaengernForm] = Form.useForm<VerlaengernWerte>();
  const gewaehlteAnsicht = Form.useWatch('ansicht', anlegenForm);

  const geraeteQ = useQuery({
    queryKey: einsatzKeys.geraete(einsatzId),
    queryFn: () => ladeGeraete(einsatzId),
    enabled: geraeteLesen,
  });
  // Die Stellen lädt die Maske erst, wenn eine Ansicht ihrer Art gewählt ist (LFH-1040).
  const stellenFeld = stellenFeldVon(geraeteQ.data?.ansichten ?? [], gewaehlteAnsicht);
  const stellenart = stellenFeld?.art ?? null;
  const uhsQ = useQuery({
    queryKey: einsatzKeys.uhs(einsatzId),
    queryFn: () => listeUhs(einsatzId),
    enabled: darfKoppeln && stellenart === 'uhs',
  });
  const betreuungQ = useQuery({
    queryKey: einsatzKeys.betreuung(einsatzId),
    queryFn: () => ladeBetreuung(einsatzId),
    enabled: darfKoppeln && stellenart === 'betreuungsstelle',
  });
  const brQ = useQuery({
    queryKey: einsatzKeys.br(einsatzId),
    queryFn: () => listeBr(einsatzId),
    enabled: darfKoppeln && stellenart === 'bereitstellungsraum',
  });
  const abschnitteQ = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: darfKoppeln && stellenart === 'einsatzabschnitt',
  });
  // Verpflegungsstellen (LLH-1048): `stellen` aus der einen Lesequelle der Verpflegung, ohne
  // stornierte; geplant und aktiv nimmt der Server an.
  const verpflegungQ = useQuery({
    queryKey: einsatzKeys.verpflegung(einsatzId),
    queryFn: () => ladeVerpflegung(einsatzId),
    enabled: darfKoppeln && stellenart === 'verpflegungsstelle',
  });
  // Einheiten (LLH-1579): die aktiven; eine aufgelöste lehnt der Server ab.
  const einheitenQ = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: darfKoppeln && stellenart === 'einheit',
  });

  // Vorbelegen ist kein Reset (`frontend/AGENTS.md`, Erfassung): erst wenn das Formular hängt,
  // und nicht als `initialValues`, sonst setzten Abbrechen und Erfolg auf die Einheit zurück und
  // ein späteres „Gerät koppeln“ begänne nicht leer.
  const anlegenFormular = useFormularEingehaengt();
  useEffect(() => {
    if (!anlegenFormular.da || !anlegenVorbelegung) return;
    anlegenForm.setFieldsValue(anlegenVorbelegung);
    setAnlegenVorbelegung(undefined);
  }, [anlegenFormular.da, anlegenVorbelegung, anlegenForm]);

  /** Übernimmt eine geänderte Kopplung in die geladene Übersicht. */
  const uebernimm = (k: KopplungAnzeige) =>
    qc.setQueryData<GeraeteUebersicht>(einsatzKeys.geraete(einsatzId), (alt) =>
      alt
        ? {
            ...alt,
            kopplungen: alt.kopplungen.some((x) => x.id === k.id)
              ? alt.kopplungen.map((x) => (x.id === k.id ? k : x))
              : [...alt.kopplungen, k],
          }
        : alt,
    );

  const anlegen = useMutation({
    mutationFn: (werte: NeueKopplung) => legeKopplungAn(einsatzId, werte),
    onSuccess: (antwort) => {
      uebernimm(antwort.kopplung);
      setAnzeigeCode(antwort);
    },
  });
  const neuerCode = useMutation({
    mutationFn: (k: KopplungAnzeige) => stelleCodeAus(einsatzId, k.id),
    onSuccess: (antwort) => {
      uebernimm(antwort.kopplung);
      setAnzeigeCode(antwort);
    },
  });
  const verlaengern = useMutation({
    mutationFn: (v: { k: KopplungAnzeige; ende: Dayjs }) =>
      verlaengereKopplung(einsatzId, v.k.id, alsBackendZeit(v.ende)),
    onSuccess: (k) => {
      uebernimm(k);
      message.success(`${k.anzeigename} verlängert`);
    },
  });
  const widerrufen = useMutation({
    mutationFn: (k: KopplungAnzeige) => widerrufeKopplung(einsatzId, k.id),
    onSuccess: (k) => {
      uebernimm(k);
      setWiderrufFuer(null);
      message.success(`${k.anzeigename} widerrufen`);
    },
  });

  /** Liegt die Ansicht über der eigenen Rechtegrenze? Eine Ansicht, die die Übersicht nicht
   *  anbietet (Helfer per Einladung), entscheidet der Server. */
  const ueberGrenze = (ansicht: Funktionsansicht) => {
    const auswahl = geraeteQ.data?.ansichten.find((a) => a.ansicht === ansicht);
    return auswahl != null && !liegtInRechtegrenze(auswahl.rechte, grenze);
  };

  // Link-Aufträge (`frontend/AGENTS.md`, Deeplink-Muster): einmal anwenden, dann räumt der Hook
  // den Parameter über `useLinkAuftrag`; trägt die Adresse beide, bauen die Räumungen aufeinander
  // auf (LLH-2483). Ohne das Recht auf die Geräte gibt es keine Liste: die Aufträge verfallen
  // still, die Sektion nennt ihren Grund.
  const auftragStand = geraeteLesen ? deeplinkStand([geraeteQ]) : !daten.laedt;
  /** Die Kopplung, für die ein Sprung „Verlängern“ öffnet; `undefined` ohne Dialog. */
  const verlaengerbar = (kid: number) => {
    const k = geraeteQ.data?.kopplungen.find((x) => x.id === kid);
    return k && darfKoppeln && !istBeendet(k) && !ueberGrenze(k.ansicht) ? k : undefined;
  };

  // Auftrag aus „Kopplung läuft ab“ (LLH-2429): Zeile hervorheben, „Verlängern“ öffnen.
  const [hervorgehobenId, setHervorgehobenId] = useState<number | null>(null);
  const [scrollZiel, setScrollZiel] = useState<number | null>(null);
  const kopplungHinweis = useQueryParamSelektion('kopplung', auftragStand, (kid) => {
    if (!geraeteLesen) return;
    if (!geraeteQ.data?.kopplungen.some((x) => x.id === kid)) return false;
    setHervorgehobenId(kid);
    setScrollZiel(kid);
    const k = verlaengerbar(kid);
    if (k) {
      verlaengern.reset();
      setVerlaengernFuer(k);
    }
  });

  // Auftrag aus dem Einheiten-Detail (LLH-1579): „Gerät koppeln“ mit der Einheit. Öffnet der Sprung
  // auf eine Kopplung „Verlängern“, verfällt er still: genau ein Dialog, die ablaufende Kopplung
  // geht vor (LLH-2483).
  useQueryParamSelektion('einheit', auftragStand, (eid, params) => {
    if (!darfKoppeln) return;
    const kid = parseRouteId(params.get('kopplung') ?? undefined);
    if (kid != null && verlaengerbar(kid)) return;
    setAnlegenVorbelegung({ ansicht: 'einheit', stelle_id: eid });
    setAnlegenOffen(true);
  });
  // Einmal ins Bild rollen, sobald die Zeile steht.
  useEffect(() => {
    if (scrollZiel == null) return;
    const zeile = document.querySelector(`[data-kopplung-id="${scrollZiel}"]`);
    if (!zeile) return;
    zeile.scrollIntoView?.({ block: 'center' });
    setScrollZiel(null);
  }, [scrollZiel, geraeteQ.data]);

  /**
   * Aktionen einer Kopplung, EINE Quelle für ⋮ und Kontextmenü (LLH-1599, design.md D3). Läuft
   * eine Aktion, ist jeder Auslöser gesperrt und zeigt das (wie bisher).
   */
  const geraetLaeuft = neuerCode.isPending || verlaengern.isPending || widerrufen.isPending;
  const kopplungMenue: WeitereAktionen<KopplungAnzeige> | undefined = darfKoppeln
    ? {
        eintraege: (k) =>
          istBeendet(k)
            ? []
            : [
                // Neuer Code und Verlängern prüfen die Rechtegrenze wie das Koppeln (LLH-2525).
                ...(ueberGrenze(k.ansicht)
                  ? []
                  : [
                      { key: 'code', icon: <IconSchluessel />, label: 'Neuen Code ausstellen' },
                      { key: 'verlaengern', icon: <IconUhr />, label: 'Verlängern …' },
                    ]),
                { key: 'widerrufen', icon: <IconKreuz />, label: 'Widerrufen …', gefahr: true },
              ],
        zugaenglicherName: (k) => `Aktionen zu Gerät ${k.anzeigename}`,
        laeuft: () => geraetLaeuft,
        onWahl: (key, k) => {
          if (key === 'code') neuerCode.mutate(k);
          else if (key === 'verlaengern') {
            verlaengern.reset();
            setVerlaengernFuer(k);
          } else if (key === 'widerrufen') {
            widerrufen.reset();
            setWiderrufFuer(k);
          }
        },
      }
    : undefined;
  const kontext = useZeilenMenueKontext(kopplungMenue, {
    finde: (id) => geraeteQ.data?.kopplungen.find((k) => k.id === id),
    schluessel: (k) => k.id,
  });

  if (daten.laedt || (geraeteLesen && geraeteQ.isLoading)) return <SeitenSkeleton />;
  if (!geraeteLesen && !helferLesen && !freigabenLesen) {
    return <SeitenLeer titel={RECHTE_TEXT} />;
  }
  if (geraeteLesen && (isNichtGeladen(geraeteQ) || !geraeteQ.data)) {
    return (
      <SeitenFehler
        text="Geräte nicht ladbar"
        ursache={geraeteQ.error}
        onWiederholen={() => void geraeteQ.refetch()}
      />
    );
  }

  const { kopplungen, sperren, ansichten } = geraeteQ.data ?? OHNE_GERAETE;
  const stellenAuswahl = stellenart
    ? stellenOptionen(
        {
          uhs: uhsQ.data,
          betreuungsstellen: betreuungQ.data?.stellen,
          bereitstellungsraeume: brQ.data,
          abschnitte: abschnitteQ.data,
          verpflegungsstellen: verpflegungQ.data?.stellen,
          einheiten: einheitenQ.data,
        },
        stellenart,
      )
    : [];
  const stellenLaedt =
    uhsQ.isLoading ||
    betreuungQ.isLoading ||
    brQ.isLoading ||
    abschnitteQ.isLoading ||
    verpflegungQ.isLoading ||
    einheitenQ.isLoading;
  const sperre = sperrSatz(sperren, gewaehlteAnsicht, modulName);

  return (
    <>
      <SeitenHinweise fehler={neuerCode.error ?? verlaengern.error} />
      {geraeteLesen && (
        <Formularpaneel
          titel="Gekoppelte Geräte"
          dataUpdatedAt={geraeteQ.dataUpdatedAt}
          aktion={
            darfKoppeln && (
              <Button
                type="primary"
                icon={<IconPlus />}
                onClick={() => {
                  setAnlegenVorbelegung(undefined);
                  setAnlegenOffen(true);
                }}
              >
                Gerät koppeln
              </Button>
            )
          }
        >
          <DeeplinkHinweis lage={kopplungHinweis} sache="Kopplung" />
          <Liste<KopplungAnzeige>
            // Ohne `unterEbene`: eine Einstellungsliste, keine eigenständigen Gegenstände (LFH-826).
            bordered
            dataSource={kopplungen}
            rowKey={(k) => k.id}
            emptyText="Noch kein Gerät gekoppelt"
            renderItem={(k) => (
              // Hülle für das Kontextmenü: `ListenEintrag` nimmt keine Ereignis-Props (LLH-1599 D3).
              // Die Marke der `Datensicht`-Karte trägt die Hervorhebung nach dem Sprung
              // (`?kopplung=`, LLH-2429): dieselbe Regel in `index.css` wie an jeder anderen Zeile.
              <div
                data-lfh="datensicht-karte"
                data-kopplung-id={k.id}
                className={k.id === hervorgehobenId ? HERVORGEHOBEN : undefined}
                {...(kopplungMenue ? kontext.ausloeser(k) : {})}
              >
                <ListenEintrag
                  actions={
                    kopplungMenue && !istBeendet(k)
                      ? [<ZeilenMenueAusloeser key="aktionen" menue={kopplungMenue} zeile={k} />]
                      : undefined
                  }
                >
                  <ListenEintragMeta
                    title={<span data-lfh="geraet-titel">{k.anzeigename}</span>}
                    description={
                      <div data-lfh="geraet-zustand">
                        <MetaZeile>
                          <MetaZeile.Teil>{ANSICHT_LABEL[k.ansicht]}</MetaZeile.Teil>
                          <MetaZeile.Teil>{STATUS_WORT[k.status]}</MetaZeile.Teil>
                          <MetaZeile.Teil>
                            {k.status === 'widerrufen' ? (
                              <>
                                {`von ${k.widerrufen_von_name ?? '—'} um `}
                                <MetaZeile.Zahl>{zeitKurz(k.widerrufen_at, konv)}</MetaZeile.Zahl>
                              </>
                            ) : (
                              <>
                                {'bis '}
                                <MetaZeile.Zahl>{zeitKurz(k.laeuft_ab_at, konv)}</MetaZeile.Zahl>
                              </>
                            )}
                          </MetaZeile.Teil>
                          <MetaZeile.Teil>
                            {k.letzter_zugriff_at ? (
                              <>
                                {'zuletzt '}
                                <MetaZeile.Zahl>
                                  {zeitKurz(k.letzter_zugriff_at, konv)}
                                </MetaZeile.Zahl>
                              </>
                            ) : null}
                          </MetaZeile.Teil>
                          <MetaZeile.Teil>{`angelegt von ${k.erstellt_von_name}`}</MetaZeile.Teil>
                        </MetaZeile>
                      </div>
                    }
                  />
                </ListenEintrag>
              </div>
            )}
          />
          {kontext.menue}
        </Formularpaneel>
      )}

      {/* Helfer-App: Einladen und Bestätigen schreiben wie das Koppeln einen ETB-Eintrag. */}
      {/* Helfer-Alarm (LLH-2567): Alarm in den Einsatz und Rückmeldungen, über der Helferliste. */}
      {daten.einsatz && helferLesen && (
        <HelferAlarmPaneel
          einsatzId={einsatzId}
          darf={darfHelfer}
          spiegel={istSpiegel(daten.einsatz)}
        />
      )}
      {daten.einsatz && helferLesen && (
        <EinsatzHelfer einsatzId={einsatzId} einsatz={daten.einsatz} darf={darfHelfer} />
      )}

      {freigabenLesen && <EinsatzAnbindungen einsatzId={einsatzId} darf={darfFreigeben} />}

      {freigabenLesen && <EinsatzLagebildExtern einsatzId={einsatzId} darf={darfFreigeben} />}

      <ErfassungsModal<AnlegenWerte>
        offen={anlegenOffen}
        titel="Gerät koppeln"
        form={anlegenForm}
        erfassenText="Koppeln"
        laeuft={anlegen.isPending}
        onErfassen={(w) =>
          anlegen.mutateAsync({
            ansicht: w.ansicht as Funktionsansicht,
            stelle_id: stelleIdAusWahl(stellenFeldVon(ansichten, w.ansicht), w.stelle_id),
            bezeichnung: (w.bezeichnung ?? '').trim(),
          })
        }
        onFertig={() => setAnlegenOffen(false)}
        onAbbrechen={() => {
          anlegen.reset();
          setAnlegenOffen(false);
        }}
      >
        <FormularEingehaengt onWechsel={anlegenFormular.melde} />
        <Feld
          label="Ansicht"
          name="ansicht"
          rules={[pflicht('Ansicht')]}
          extra={
            gewaehlteAnsicht ? (
              <>
                <div>{ANSICHT_ZWECK[gewaehlteAnsicht]}</div>
                {ANSICHT_SPERRHINWEIS[gewaehlteAnsicht] && (
                  <div>{ANSICHT_SPERRHINWEIS[gewaehlteAnsicht]}</div>
                )}
              </>
            ) : undefined
          }
        >
          <Select<Funktionsansicht>
            placeholder="Ansicht wählen"
            // Wechselt die Person zu einer Ansicht anderer Stellenart, verwirft das die gewählte
            // Stelle. Hier statt `preserve={false}` am Stellenfeld: das räumte den Wert auch, wenn
            // StrictMode das frisch eingehängte Feld probeweise abbaut, und verlor so die
            // Vorbelegung aus `?einheit=` (LLH-2620). `setFieldsValue` löst kein `onChange` aus.
            onChange={(neu) => {
              if (stellenFeldVon(ansichten, neu)?.art !== stellenFeld?.art) {
                anlegenForm.setFieldValue('stelle_id', undefined);
              }
            }}
            options={ansichten.map(({ ansicht }) => {
              const gesperrt = ueberGrenze(ansicht);
              return {
                value: ansicht,
                label: gesperrt
                  ? `${ANSICHT_LABEL[ansicht]} · ${ANSICHT_UEBER_GRENZE}`
                  : ANSICHT_LABEL[ansicht],
                disabled: gesperrt,
              };
            })}
          />
        </Feld>
        {stellenFeld && (
          <Feld
            // Je Art ein eigenes Feld; die gewählte Stelle verwirft `onChange` der Ansicht.
            key={stellenFeld.art}
            label={STELLENART_FELD[stellenFeld.art].label}
            name="stelle_id"
            // Wahlweise (Verpflegung, LLH-1048): Vorgabe „ohne Stelle (einsatzweit)“ als eigene
            // Option, kein Pflichtfeld und kein Löschkreuz (Handschuh).
            initialValue={stellenFeld.pflicht ? undefined : OHNE_STELLE}
            rules={
              stellenFeld.pflicht ? [pflicht(STELLENART_FELD[stellenFeld.art].label)] : undefined
            }
          >
            <Select<StellenWert>
              placeholder={STELLENART_FELD[stellenFeld.art].platzhalter}
              loading={stellenLaedt}
              options={
                stellenFeld.pflicht
                  ? stellenAuswahl
                  : [{ value: OHNE_STELLE, label: OHNE_STELLE_LABEL }, ...stellenAuswahl]
              }
              notFoundContent={STELLENART_FELD[stellenFeld.art].leer}
            />
          </Feld>
        )}
        <Feld
          label="Gerätebezeichnung"
          name="bezeichnung"
          rules={[
            pflicht('Gerätebezeichnung', { whitespace: true }),
            { max: 60, message: 'Höchstens 60 Zeichen' },
          ]}
        >
          <Input placeholder="Tablet 1" maxLength={60} />
        </Feld>
        {sperre && (
          <Alert
            type="warning"
            showIcon
            data-lfh="geraet-sperre"
            title={sperre}
            style={{ marginBlockEnd: token.margin }}
          />
        )}
        <SpeicherFehler fehler={anlegen.error} titel="Nicht gekoppelt" />
      </ErfassungsModal>

      <ErfassungsModal<VerlaengernWerte>
        offen={verlaengernFuer != null}
        titel={verlaengernFuer ? `Verlängern — ${verlaengernFuer.anzeigename}` : 'Verlängern'}
        form={verlaengernForm}
        initialValues={{ ende: verlaengernVorbelegung() }}
        erfassenText="Verlängern"
        laeuft={verlaengern.isPending}
        onErfassen={(w) => {
          const k = verlaengernFuer;
          if (!k || !w.ende) return Promise.reject(new Error('Ende angeben'));
          return verlaengern.mutateAsync({ k, ende: w.ende });
        }}
        onFertig={() => setVerlaengernFuer(null)}
        onAbbrechen={() => setVerlaengernFuer(null)}
      >
        <Feld
          label="Neues Ende"
          name="ende"
          rules={[
            {
              validator: (_, wert: Dayjs | null) => {
                const fehler = endeFehler(wert);
                return fehler ? Promise.reject(new Error(fehler)) : Promise.resolve();
              },
            },
          ]}
        >
          <ZeitpunktEingabe art="frist" style={{ width: '100%' }} />
        </Feld>
        <SpeicherFehler fehler={verlaengern.error} titel="Nicht verlängert" />
      </ErfassungsModal>

      <Modal
        open={widerrufFuer != null}
        title={widerrufFuer ? `${widerrufFuer.anzeigename} widerrufen?` : 'Widerrufen?'}
        okText="Widerrufen"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: widerrufen.isPending }}
        onOk={() => widerrufFuer && widerrufen.mutate(widerrufFuer)}
        onCancel={() => setWiderrufFuer(null)}
        destroyOnHidden
      >
        <p>Das Gerät verliert sofort jeden Zugriff; seine Einträge bleiben.</p>
        <SpeicherFehler fehler={widerrufen.error} titel="Nicht widerrufen" />
      </Modal>

      <Modal
        open={anzeigeCode != null}
        title={anzeigeCode ? `Code für ${anzeigeCode.kopplung.anzeigename}` : 'Code'}
        footer={
          <Button type="primary" onClick={() => setAnzeigeCode(null)}>
            Fertig
          </Button>
        }
        onCancel={() => setAnzeigeCode(null)}
        destroyOnHidden
      >
        {anzeigeCode && (
          <div data-lfh="kopplungscode">
            <p>
              {`Gültig bis ${zeitKurz(anzeigeCode.code.laeuft_ab_at, konv)}, einmal einlösbar, nur jetzt sichtbar.`}
            </p>
            <div
              style={{
                // Wie im Profil: Grund und Ruhezone trägt das SVG selbst, die Hülle nur die Rolle.
                background: rollen.flaeche,
                width: 'fit-content',
                marginBlockEnd: token.marginSM,
              }}
            >
              <QRCodeSVG
                value={koppelnAdresse(window.location.origin, anzeigeCode.code.code)}
                size={200}
                marginSize={4}
              />
            </div>
            <div style={{ marginBlockEnd: token.marginSM }}>
              <KopierbarerText text={anzeigeCode.code.code} bezeichnung="Kopplungscode">
                <span
                  data-lfh="kopplungscode-text"
                  style={{ ...monoStil(24, 500), letterSpacing: '0.1em' }}
                >
                  {codeGruppiert(anzeigeCode.code.code)}
                </span>
              </KopierbarerText>
            </div>
            <Typography.Text style={{ color: rollen.gedaempft }}>
              {koppelnAdresse(window.location.origin, '').replace(/#$/, '')}
            </Typography.Text>
          </div>
        )}
      </Modal>
    </>
  );
}
