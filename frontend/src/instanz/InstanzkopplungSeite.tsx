import { useState } from 'react';
import { Alert, App, Button, Form, Input, Modal, Spin, Tooltip, Typography } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IconKreuz, IconPlus } from '../icons';
import AdminPage from '../components/AdminPage';
import {
  Datenfeld,
  Datenraster,
  Feld,
  Knopfreihe,
  Paneel,
  monoStil,
  schriftStil,
  useRollen,
} from '../components/instrument';
import { Liste, ListenEintrag, ListenEintragMeta } from '../components/Liste';
import { MenueAusloeser, type MenueEintrag } from '../components/MenueAusloeser';
import KopierbarerText from '../components/KopierbarerText';
import { ErfassungsModal } from '../components/Erfassung';
import { SeitenHinweise, SpeicherFehler } from '../components/SpeicherHinweis';
import { NUR_ADMIN } from '../components/nurAnsicht';
import { useAuth } from '../auth/AuthContext';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../anzeige/zeitDarstellung';
import {
  confirmUnterschriftsschluessel,
  gegenzeichne,
  loadInstanzUebersicht,
  rejectUnterschriftsschluessel,
  redeemKopplungscode,
  registriereUnterschriftsschluessel,
  issueKopplungscode,
  type KopplungscodeEingabe,
  gleicheStammdatenNeuAb,
  meldeElwVerloren,
  searchInstanzenImNetz,
  widerrufeKopplung,
  widerrufeUnterschriftsschluessel,
} from '../api/instanz';
import { globalKeys } from '../api/queryKeys';
import type {
  InstanzGefunden,
  InstanzKopplungAnzeige,
  InstanzLanAntwort,
  InstanzSpiegelEinsatz,
  KopplungscodeAntwort,
  UnterschriftSchluesselAnzeige,
} from '../api/types';
import { EinsaetzeBeimGegenueber } from './EinsaetzeBeimGegenueber';
import { KontoKonflikte } from './KontoKonflikte';
import {
  LAN_AUS,
  MEHRFACH_ANGEKUENDIGT,
  NICHT_ALLE_GEZEIGT,
  VOR_ORT_CHIP,
  VOR_ORT_ERKLAERUNG,
  codeAusstellenSperre,
  codeVorOrtSperre,
  gefundenZeile,
  iosPushGesperrtText,
  kopplungHinweise,
  kopplungZustandZeile,
  richtungText,
  schluesselZeile,
  spiegelEinsatzZeile,
  stammdatenZeile,
  zertifikatWarnt,
  zertifikatZeile,
} from './instanzText';
import { Marke } from '../components/instrument/Marke';
import { pflicht } from '../components/pflichtRegel';

/** Längste Bezeichnung eines Unterschriftsschlüssels (`routes::instanz::BEZEICHNUNG_MAX`). */
const BEZEICHNUNG_MAX = 80;

interface EinloesenWerte {
  adresse?: string;
  code?: string;
}

interface AusstellenWerte {
  adresse?: string;
}

interface RegistrierenWerte {
  bezeichnung?: string;
}

interface BestaetigenWerte {
  ende?: string;
}

/**
 * Admin-Sektion `/admin/einstellungen/instanzkopplung` (LLH-1490, Specs `instanz-kopplung` und
 * `org-admin-unterschrift`): diese Instanz mit einer anderen koppeln (etwa ELW und Hub), die
 * Kopplungen der eigenen Org sehen und widerrufen, Unterschriftsschlüssel der Org-Admins
 * registrieren, gegenzeichnen und widerrufen. Lesen darf, wer die Verwaltung sieht; handeln nur
 * der System-Admin.
 *
 * Der Kopplungscode steht genau einmal im Dialog nach dem Ausstellen; der Server speichert nur
 * Ableitungen. „Zuletzt gesehen“ frischt ein Abruf alle 30 s auf.
 */
export default function InstanzkopplungSeite() {
  const { benutzer } = useAuth();
  const isAdmin = benutzer?.system_rolle === 'admin';
  const qc = useQueryClient();
  const { message } = App.useApp();
  const { token, rollen } = useRollen();
  const { konventionen: konv } = useAnzeigeKonventionen();
  const [einloesenOffen, setEinloesenOffen] = useState(false);
  // LLH-2233: Vor einem Standardcode fragt ein Dialog die Adresse, an die er gebunden wird.
  const [ausstellenOffen, setAusstellenOffen] = useState(false);
  const [registrierenOffen, setRegistrierenOffen] = useState(false);
  const [neuerCode, setNeuerCode] = useState<KopplungscodeAntwort | null>(null);
  const [widerrufKopplung, setWiderrufKopplung] = useState<InstanzKopplungAnzeige | null>(null);
  // „ELW verloren“ (LLH-1493): die Kopplung, für die die Rückfrage offen ist.
  const [verlorenKopplung, setVerlorenKopplung] = useState<InstanzKopplungAnzeige | null>(null);
  const [widerrufSchluessel, setWiderrufSchluessel] =
    useState<UnterschriftSchluesselAnzeige | null>(null);
  const [bestaetigenSchluessel, setBestaetigenSchluessel] =
    useState<UnterschriftSchluesselAnzeige | null>(null);
  const [zurueckweisenSchluessel, setZurueckweisenSchluessel] =
    useState<UnterschriftSchluesselAnzeige | null>(null);
  const [bestaetigenForm] = Form.useForm<BestaetigenWerte>();
  const [einloesenForm] = Form.useForm<EinloesenWerte>();
  const [ausstellenForm] = Form.useForm<AusstellenWerte>();
  const [registrierenForm] = Form.useForm<RegistrierenWerte>();

  const uebersichtQ = useQuery({
    queryKey: globalKeys.instanzkopplung(),
    queryFn: loadInstanzUebersicht,
    refetchInterval: 30_000,
  });
  const reload = () => qc.invalidateQueries({ queryKey: globalKeys.instanzkopplung() });

  // `networkMode: 'always'` (Review LLH-1497): im Einsatz-LAN ohne Internet meldet der Browser
  // womöglich „offline“; Ausstellen, Suchen und Einlösen gehen trotzdem hinaus, statt still zu
  // pausieren — scheitern sie, sagt es der Fehler.
  const codeAusstellen = useMutation({
    networkMode: 'always',
    mutationFn: (eingabe: KopplungscodeEingabe) => issueKopplungscode(eingabe),
    onSuccess: (c) => setNeuerCode(c),
  });
  // LAN-Entdeckung (LLH-1497): auf Knopfdruck, die Suche dauert einige Sekunden.
  const imNetz = useMutation({ networkMode: 'always', mutationFn: searchInstanzenImNetz });
  const einloesen = useMutation({
    networkMode: 'always',
    mutationFn: (w: { adresse: string; code: string }) => redeemKopplungscode(w.adresse, w.code),
    onSuccess: (k) => {
      void reload();
      message.success(`Gekoppelt mit ${k.gegenueber_name}`);
    },
  });
  const kopplungWiderrufen = useMutation({
    mutationFn: (k: InstanzKopplungAnzeige) => widerrufeKopplung(k.id),
    onSuccess: (k) => {
      void reload();
      setWiderrufKopplung(null);
      message.success(`Kopplung mit ${k.gegenueber_name} widerrufen`);
    },
  });
  const elwVerloren = useMutation({
    mutationFn: (k: InstanzKopplungAnzeige) => meldeElwVerloren(k.id),
    onSuccess: (a) => {
      void reload();
      setVerlorenKopplung(null);
      message.success(
        `${a.kopplung.gegenueber_name} als verloren gemeldet, ${a.konten} ${a.konten === 1 ? 'Konto' : 'Konten'} gesperrt`,
      );
    },
  });
  const stammdatenNeu = useMutation({
    mutationFn: (k: InstanzKopplungAnzeige) => gleicheStammdatenNeuAb(k.id),
    onSuccess: (k) => {
      void reload();
      void qc.invalidateQueries({ queryKey: globalKeys.stammdatenHerkunft() });
      message.success(`Stammdaten von ${k.gegenueber_name} neu abgeglichen`);
    },
  });
  const registrieren = useMutation({
    mutationFn: (bezeichnung: string) => registriereUnterschriftsschluessel(bezeichnung),
    onSuccess: () => void reload(),
  });
  const gegenzeichnen = useMutation({
    mutationFn: (s: UnterschriftSchluesselAnzeige) => gegenzeichne(s.id),
    onSuccess: (s) => {
      void reload();
      message.success(`Schlüssel von ${s.benutzer_name} gegengezeichnet`);
    },
  });
  const schluesselWiderrufen = useMutation({
    mutationFn: (s: UnterschriftSchluesselAnzeige) => widerrufeUnterschriftsschluessel(s.id),
    onSuccess: () => {
      void reload();
      setWiderrufSchluessel(null);
    },
  });

  const bestaetigen = useMutation({
    mutationFn: (w: { s: UnterschriftSchluesselAnzeige; ende: string }) =>
      confirmUnterschriftsschluessel(w.s.id, w.ende),
    onSuccess: (s) => {
      void reload();
      message.success(`Schlüssel von ${s.benutzer_name} bestätigt`);
    },
  });
  const zurueckweisen = useMutation({
    mutationFn: (s: UnterschriftSchluesselAnzeige) => rejectUnterschriftsschluessel(s.id),
    onSuccess: (s) => {
      void reload();
      setZurueckweisenSchluessel(null);
      message.success(`Schlüssel von ${s.benutzer_name} zurückgewiesen`);
    },
  });

  const zeit = (wert: string) => zeitKurz(wert, konv);
  const u = uebersichtQ.data;
  const sperre = u ? codeAusstellenSperre(u) : undefined;
  const sperreVorOrt = u ? codeVorOrtSperre(u) : undefined;

  return (
    <AdminPage
      titel="Instanzkopplung"
      breite="schmal"
      aktionen={
        isAdmin && (
          <Knopfreihe>
            <Tooltip title={sperre}>
              <Button
                type="primary"
                icon={<IconPlus />}
                disabled={
                  !u ||
                  sperre != null ||
                  (codeAusstellen.isPending && codeAusstellen.variables?.art === 'vor_ort')
                }
                onClick={() => setAusstellenOffen(true)}
                data-lfh="instanz-code-ausstellen"
              >
                Code ausstellen
              </Button>
            </Tooltip>
            <Tooltip title={sperreVorOrt ?? VOR_ORT_ERKLAERUNG}>
              <Button
                disabled={
                  !u ||
                  sperreVorOrt != null ||
                  (codeAusstellen.isPending && codeAusstellen.variables?.art === 'standard')
                }
                loading={codeAusstellen.isPending && codeAusstellen.variables?.art === 'vor_ort'}
                onClick={() => codeAusstellen.mutate({ art: 'vor_ort' })}
                data-lfh="instanz-code-vor-ort"
              >
                Code vor Ort
              </Button>
            </Tooltip>
            <Button onClick={() => setEinloesenOffen(true)} data-lfh="instanz-code-einloesen">
              Code einlösen
            </Button>
          </Knopfreihe>
        )
      }
      hinweis={<SeitenHinweise rechteFehlt={!isAdmin} rechteText={NUR_ADMIN} />}
    >
      {uebersichtQ.isLoading ? (
        <Spin />
      ) : !u ? (
        <Alert type="error" title="Instanzkopplung nicht ladbar" showIcon />
      ) : (
        <>
          {isAdmin && sperre && (
            <Alert
              type="info"
              showIcon
              style={{ marginBlockEnd: token.marginMD }}
              title={sperre}
              data-lfh="instanz-sperre"
            />
          )}
          {u.ios_push_relais_gesperrt_seit != null && (
            <Alert
              type="warning"
              showIcon
              role="status"
              style={{ marginBlockEnd: token.marginMD }}
              title={iosPushGesperrtText(zeit(u.ios_push_relais_gesperrt_seit))}
              data-lfh="instanz-ios-push-gesperrt"
            />
          )}
          {/* Ein Standardcode zeigt seinen Fehler im Dialog „Kopplungscode ausstellen“ (LLH-2233);
              hier nur der von „Code vor Ort“, der ohne Dialog ausgestellt wird. */}
          <SpeicherFehler
            fehler={codeAusstellen.variables?.art === 'vor_ort' ? codeAusstellen.error : null}
            titel="Kein Code ausgestellt"
          />
          <SpeicherFehler fehler={stammdatenNeu.error} titel="Nicht abgeglichen" />

          <Paneel titel="Diese Instanz" koerperPolster>
            <Datenraster spalten={2}>
              <Datenfeld label="Name">{u.name}</Datenfeld>
              <Datenfeld label="Stand" mono>
                {u.softwarestand} · Protokoll {u.protokoll}
              </Datenfeld>
              <Datenfeld label="Fingerabdruck" mono breit>
                <KopierbarerText text={u.fingerabdruck} bezeichnung="Fingerabdruck">
                  <span data-lfh="instanz-fingerabdruck">{u.fingerabdruck}</span>
                </KopierbarerText>
              </Datenfeld>
            </Datenraster>
          </Paneel>

          <Paneel
            titel="Gekoppelte Instanzen"
            meta={u.kopplungen.length}
            koerperPolster
            style={{ marginBlockStart: token.marginMD }}
          >
            <Liste<InstanzKopplungAnzeige>
              bordered
              dataSource={u.kopplungen}
              rowKey={(k) => k.id}
              emptyText="Noch keine Kopplung"
              renderItem={(k) => {
                const hinweise = kopplungHinweise(
                  k,
                  u.datentraeger_bestaetigt,
                  zeit,
                  u.fuehrung_an,
                );
                const stammdaten = stammdatenZeile(k);
                const aktiv = k.org.widerrufen_at == null;
                // Stammdaten (LLH-1493): an der meldenden Seite neu abgleichen, solange die
                // Zuordnung gilt. An der erreichten „ELW verloren“ auch nach dem Widerruf, solange
                // dort gelieferte Passwörter gelten; danach räumt die Meldung sie.
                // Über eine Direktkopplung gehen weder Stammdaten noch Passwörter (LLH-1497).
                const standard = k.art === 'standard';
                const verlorenMoeglich =
                  standard &&
                  k.richtung === 'wird_gemeldet' &&
                  (aktiv || k.org.stammdaten.konten_mit_geheimnis > 0);
                const zertifikat = zertifikatZeile(k);
                const eintraege: MenueEintrag[] = [
                  ...(aktiv && standard && k.richtung === 'meldet_sich'
                    ? [{ key: 'abgleichen', label: 'Stammdaten erneut abgleichen' }]
                    : []),
                  ...(verlorenMoeglich
                    ? [{ key: 'verloren', label: 'ELW verloren …', gefahr: true as const }]
                    : []),
                  ...(aktiv
                    ? [
                        {
                          key: 'widerrufen',
                          icon: <IconKreuz />,
                          label: 'Widerrufen …',
                          gefahr: true as const,
                        },
                      ]
                    : []),
                ];
                const laeuft =
                  kopplungWiderrufen.isPending || stammdatenNeu.isPending || elwVerloren.isPending;
                return (
                  <ListenEintrag
                    actions={
                      isAdmin && eintraege.length > 0
                        ? [
                            <MenueAusloeser
                              key="aktionen"
                              gesperrt={laeuft}
                              laeuft={laeuft}
                              zugaenglicherName={`Aktionen zur Kopplung mit ${k.gegenueber_name}`}
                              eintraege={eintraege}
                              onWahl={(wahl) => {
                                if (wahl === 'abgleichen') {
                                  stammdatenNeu.mutate(k);
                                } else if (wahl === 'verloren') {
                                  elwVerloren.reset();
                                  setVerlorenKopplung(k);
                                } else {
                                  kopplungWiderrufen.reset();
                                  setWiderrufKopplung(k);
                                }
                              }}
                            />,
                          ]
                        : undefined
                    }
                  >
                    <ListenEintragMeta
                      title={
                        <span data-lfh="instanz-kopplung-titel">
                          {k.gegenueber_name} · {richtungText(k)}
                          {!standard && (
                            <Tooltip title={VOR_ORT_ERKLAERUNG}>
                              <Marke
                                style={{ marginInlineStart: token.marginXS }}
                                data-lfh="instanz-kopplung-vor-ort"
                              >
                                {VOR_ORT_CHIP}
                              </Marke>
                            </Tooltip>
                          )}
                        </span>
                      }
                      description={
                        <div>
                          <div
                            style={{ color: rollen.gedaempft }}
                            data-lfh="instanz-kopplung-zustand"
                          >
                            {kopplungZustandZeile(k, zeit)}
                          </div>
                          <div style={{ ...monoStil('monoKlein'), color: rollen.gedaempft }}>
                            {k.gegenueber_fingerabdruck}
                            {k.gegenueber_adresse ? ` · ${k.gegenueber_adresse}` : ''}
                          </div>
                          {zertifikat && (
                            <div
                              style={{
                                color: zertifikatWarnt(k) ? rollen.achtungText : rollen.gedaempft,
                              }}
                              data-lfh="instanz-kopplung-zertifikat"
                            >
                              {zertifikat}
                            </div>
                          )}
                          {stammdaten && (
                            <div
                              style={{ color: rollen.gedaempft }}
                              data-lfh="instanz-kopplung-stammdaten"
                            >
                              {stammdaten}
                            </div>
                          )}
                          {hinweise.map((h) => (
                            <div
                              key={h}
                              style={{ color: rollen.achtungText }}
                              data-lfh="instanz-kopplung-hinweis"
                            >
                              {h}
                            </div>
                          ))}
                          <KontoKonflikte
                            kopplung={k}
                            isAdmin={isAdmin && aktiv && standard}
                            eigeneId={benutzer?.id}
                          />
                          <SpiegelEinsaetze
                            gegenstelle={k.gegenueber_name}
                            einsaetze={k.spiegel.einsaetze}
                            zeit={zeit}
                          />
                        </div>
                      }
                    />
                  </ListenEintrag>
                );
              }}
            />
          </Paneel>

          <Paneel
            titel="Unterschriftsschlüssel"
            meta={u.schluessel.length}
            koerperPolster
            style={{ marginBlockStart: token.marginMD }}
            aktion={
              isAdmin && u.passkeys_eingerichtet ? (
                <Button
                  icon={<IconPlus />}
                  onClick={() => setRegistrierenOffen(true)}
                  data-lfh="instanz-schluessel-registrieren"
                >
                  Eigenen registrieren
                </Button>
              ) : undefined
            }
          >
            <Typography.Paragraph style={{ color: rollen.gedaempft }}>
              Ein Passkey nur zum Unterschreiben, nicht zur Anmeldung. Gekoppelte Instanzen prüfen
              damit Erklärungen eines Admins, etwa eine Notübernahme. Zwei Schlüssel je
              Organisation, damit einer verloren gehen darf.
            </Typography.Paragraph>
            <Liste<UnterschriftSchluesselAnzeige>
              bordered
              dataSource={u.schluessel}
              rowKey={(s) => s.id}
              emptyText="Noch kein Unterschriftsschlüssel"
              renderItem={(s) => {
                const eintraege: MenueEintrag[] = [];
                if (s.zustand === 'wartet_auf_gegenzeichnung' && u.eigener_schluessel) {
                  eintraege.push({ key: 'gegenzeichnen', label: 'Gegenzeichnen' });
                }
                // LLH-1605: ein nachgelieferter Schlüssel gilt erst nach dem Abgleich mit dem
                // Inhaber; dafür braucht es keinen eigenen Unterschriftsschlüssel.
                if (s.zustand === 'wartet_auf_bestaetigung') {
                  eintraege.push({ key: 'bestaetigen', label: 'Bestätigen …' });
                  eintraege.push({
                    key: 'zurueckweisen',
                    icon: <IconKreuz />,
                    label: 'Zurückweisen …',
                    gefahr: true,
                  });
                }
                if (s.herkunft === 'lokal' && s.zustand !== 'widerrufen') {
                  eintraege.push({
                    key: 'widerrufen',
                    icon: <IconKreuz />,
                    label: 'Widerrufen …',
                    gefahr: true,
                  });
                }
                return (
                  <ListenEintrag
                    actions={
                      isAdmin && eintraege.length > 0
                        ? [
                            <MenueAusloeser
                              key="aktionen"
                              gesperrt={
                                gegenzeichnen.isPending ||
                                schluesselWiderrufen.isPending ||
                                zurueckweisen.isPending
                              }
                              laeuft={gegenzeichnen.isPending}
                              zugaenglicherName={`Aktionen zum Schlüssel ${s.bezeichnung} von ${s.benutzer_name}`}
                              eintraege={eintraege}
                              onWahl={(key) => {
                                if (key === 'gegenzeichnen') {
                                  gegenzeichnen.mutate(s);
                                } else if (key === 'bestaetigen') {
                                  bestaetigen.reset();
                                  bestaetigenForm.resetFields();
                                  setBestaetigenSchluessel(s);
                                } else if (key === 'zurueckweisen') {
                                  zurueckweisen.reset();
                                  setZurueckweisenSchluessel(s);
                                } else {
                                  schluesselWiderrufen.reset();
                                  setWiderrufSchluessel(s);
                                }
                              }}
                            />,
                          ]
                        : undefined
                    }
                  >
                    <ListenEintragMeta
                      title={
                        <span data-lfh="instanz-schluessel-titel">
                          {s.benutzer_name} · {s.bezeichnung}
                        </span>
                      }
                      description={
                        <div>
                          <div style={{ color: rollen.gedaempft }}>{schluesselZeile(s, zeit)}</div>
                          <div style={{ ...monoStil('monoKlein'), color: rollen.gedaempft }}>
                            {s.fingerabdruck}
                          </div>
                        </div>
                      }
                    />
                  </ListenEintrag>
                );
              }}
            />
            <SpeicherFehler fehler={gegenzeichnen.error} titel="Nicht gegengezeichnet" />
          </Paneel>

          <EinsaetzeBeimGegenueber darfBedienen={isAdmin} />
        </>
      )}

      <ErfassungsModal<AusstellenWerte>
        offen={ausstellenOffen}
        titel="Kopplungscode ausstellen"
        form={ausstellenForm}
        erfassenText="Ausstellen"
        laeuft={codeAusstellen.isPending}
        initialValues={{ adresse: window.location.origin }}
        speicherung={codeAusstellen}
        speicherFehlerTitel="Nicht ausgestellt"
        onErfassen={(w) =>
          codeAusstellen.mutateAsync({ art: 'standard', adresse: (w.adresse ?? '').trim() })
        }
        onFertig={() => setAusstellenOffen(false)}
        onAbbrechen={() => setAusstellenOffen(false)}
      >
        <Feld
          label="Adresse dieser Instanz"
          name="adresse"
          extra="Unter dieser Adresse löst die andere Instanz den Code ein. Ein Einlösen über eine andere Adresse scheitert."
          rules={[pflicht('Adresse', { whitespace: true })]}
        >
          <Input placeholder="https://hub.example.org" inputMode="url" />
        </Feld>
      </ErfassungsModal>

      <ErfassungsModal<EinloesenWerte>
        offen={einloesenOffen}
        titel="Code einlösen"
        form={einloesenForm}
        erfassenText="Koppeln"
        laeuft={einloesen.isPending}
        onErfassen={(w) =>
          einloesen.mutateAsync({
            adresse: (w.adresse ?? '').trim(),
            code: (w.code ?? '').trim(),
          })
        }
        onFertig={() => {
          imNetz.reset();
          setEinloesenOffen(false);
        }}
        onAbbrechen={() => {
          einloesen.reset();
          imNetz.reset();
          setEinloesenOffen(false);
        }}
      >
        <ImNetzGefunden
          laeuft={imNetz.isPending}
          antwort={imNetz.data}
          fehler={imNetz.error}
          onSuchen={() => imNetz.mutate()}
          onWahl={(adresse) => einloesenForm.setFieldValue('adresse', adresse)}
        />
        <Feld
          label="Adresse der anderen Instanz"
          name="adresse"
          rules={[pflicht('Adresse', { whitespace: true })]}
        >
          <Input placeholder="https://hub.example.org" inputMode="url" />
        </Feld>
        <Feld
          label="Kopplungscode"
          name="code"
          rules={[pflicht('Kopplungscode', { whitespace: true })]}
        >
          <Input
            placeholder="ABCD-EFGH-JKMN-PQRS"
            style={monoStil('monoGross')}
            autoComplete="off"
          />
        </Feld>
        <SpeicherFehler fehler={einloesen.error} titel="Nicht gekoppelt" />
      </ErfassungsModal>

      <ErfassungsModal<BestaetigenWerte>
        offen={bestaetigenSchluessel != null}
        titel={
          bestaetigenSchluessel
            ? `Schlüssel von ${bestaetigenSchluessel.benutzer_name} bestätigen`
            : ''
        }
        form={bestaetigenForm}
        erfassenText="Bestätigen"
        laeuft={bestaetigen.isPending}
        // Hält den Dialog bis zur Antwort offen und zeigt die Ablehnung darin (LFH-1077).
        speicherung={bestaetigen}
        speicherFehlerTitel="Nicht bestätigt"
        onErfassen={(w) =>
          bestaetigenSchluessel
            ? bestaetigen.mutateAsync({
                s: bestaetigenSchluessel,
                ende: (w.ende ?? '').trim().toUpperCase(),
              })
            : Promise.resolve()
        }
        onFertig={() => setBestaetigenSchluessel(null)}
        onAbbrechen={() => {
          bestaetigen.reset();
          setBestaetigenSchluessel(null);
        }}
      >
        {bestaetigenSchluessel && (
          <>
            <Typography.Paragraph>
              Die gekoppelte Instanz hat diesen Schlüssel geliefert. Gilt er hier, kann sein Inhaber
              für die Organisation unterschreiben, etwa eine Notübernahme. Bitte den Inhaber anrufen
              und nach den letzten vier Zeichen seines Fingerabdrucks fragen. Der Inhaber nennt sie,
              nicht umgekehrt.
            </Typography.Paragraph>
            <Datenraster spalten={2}>
              <Datenfeld label="Inhaber">{bestaetigenSchluessel.benutzer_name}</Datenfeld>
              <Datenfeld label="Bezeichnung">{bestaetigenSchluessel.bezeichnung}</Datenfeld>
              <Datenfeld label="Fingerabdruck" mono breit>
                {bestaetigenSchluessel.fingerabdruck}
              </Datenfeld>
              <Datenfeld label="Gegengezeichnet von" breit>
                {bestaetigenSchluessel.gegengezeichnet_von ?? '—'}
                {bestaetigenSchluessel.unterzeichner_fingerabdruck
                  ? ` (${bestaetigenSchluessel.unterzeichner_fingerabdruck})`
                  : ''}
              </Datenfeld>
              <Datenfeld label="Erklärt">
                {bestaetigenSchluessel.erklaert_at ? zeit(bestaetigenSchluessel.erklaert_at) : '—'}
              </Datenfeld>
            </Datenraster>
            <div style={{ marginBlockStart: token.marginMD }}>
              <Feld
                label="Letzte vier Zeichen des Fingerabdrucks"
                name="ende"
                breite="kurz"
                rules={[
                  pflicht('Fingerabdruck', {
                    whitespace: true,
                    zusatz: 'die letzten vier Zeichen',
                  }),
                  { len: 4, message: 'Genau vier Zeichen' },
                ]}
                normalize={(w: string) => w.toUpperCase()}
              >
                <Input maxLength={4} style={monoStil('monoGross')} autoComplete="off" />
              </Feld>
            </div>
          </>
        )}
      </ErfassungsModal>

      <Modal
        open={zurueckweisenSchluessel != null}
        title={
          zurueckweisenSchluessel
            ? `Schlüssel ${zurueckweisenSchluessel.bezeichnung} von ${zurueckweisenSchluessel.benutzer_name} zurückweisen?`
            : ''
        }
        okText="Zurückweisen"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: zurueckweisen.isPending }}
        onOk={() => zurueckweisenSchluessel && zurueckweisen.mutate(zurueckweisenSchluessel)}
        // Solange es läuft, führt kein Weg hinaus: ein Fehlschlag ginge sonst still verloren.
        onCancel={() => {
          if (!zurueckweisen.isPending) setZurueckweisenSchluessel(null);
        }}
        cancelButtonProps={{ disabled: zurueckweisen.isPending }}
        closable={zurueckweisen.isPending ? { disabled: true } : true}
        mask={{ closable: !zurueckweisen.isPending }}
        keyboard={!zurueckweisen.isPending}
        destroyOnHidden
      >
        <p>
          Der Schlüssel wird hier nie gültig, auch wenn die gekoppelte Instanz ihn erneut liefert.
          Zurückweisen, wenn der Inhaber ihn nicht kennt oder die Zeichen nicht passen.
        </p>
        <SpeicherFehler fehler={zurueckweisen.error} titel="Nicht zurückgewiesen" />
      </Modal>

      <ErfassungsModal<RegistrierenWerte>
        offen={registrierenOffen}
        titel="Unterschriftsschlüssel registrieren"
        form={registrierenForm}
        erfassenText="Registrieren"
        laeuft={registrieren.isPending}
        onErfassen={(w) => registrieren.mutateAsync((w.bezeichnung ?? '').trim())}
        onFertig={() => setRegistrierenOffen(false)}
        onAbbrechen={() => {
          registrieren.reset();
          setRegistrierenOffen(false);
        }}
      >
        <Feld
          label="Bezeichnung"
          name="bezeichnung"
          rules={[
            pflicht('Bezeichnung', { whitespace: true }),
            { max: BEZEICHNUNG_MAX, message: `Höchstens ${BEZEICHNUNG_MAX} Zeichen` },
          ]}
        >
          <Input placeholder="Sicherheitsschlüssel blau" maxLength={BEZEICHNUNG_MAX} />
        </Feld>
        <SpeicherFehler fehler={registrieren.error} titel="Nicht registriert" />
      </ErfassungsModal>

      <Modal
        open={neuerCode != null}
        title="Kopplungscode"
        // Der Code kommt nie wieder vom Server: kein Schließen per Klick daneben oder Escape.
        mask={{ closable: false }}
        keyboard={false}
        footer={
          <Button type="primary" onClick={() => setNeuerCode(null)}>
            Fertig
          </Button>
        }
        onCancel={() => setNeuerCode(null)}
        destroyOnHidden
      >
        {neuerCode && (
          <div data-lfh="instanz-code">
            <p>
              Nur jetzt sichtbar, gültig bis {zeit(neuerCode.laeuft_ab_at)}, einmal einlösbar. An
              der anderen Instanz unter „Code einlösen“ mit dieser Adresse eingeben:
            </p>
            <div style={{ marginBlockEnd: token.marginSM }}>
              <KopierbarerText text={neuerCode.code} bezeichnung="Code">
                <span style={{ ...monoStil(20, 500) }} data-lfh="instanz-code-text">
                  {neuerCode.code}
                </span>
              </KopierbarerText>
            </div>
            <KopierbarerText
              text={neuerCode.adresse ?? window.location.origin}
              bezeichnung="Adresse"
            >
              <Typography.Text style={{ color: rollen.gedaempft, wordBreak: 'break-all' }}>
                {neuerCode.adresse ?? window.location.origin}
              </Typography.Text>
            </KopierbarerText>
            <p style={{ marginBlockStart: token.marginSM }}>
              Nach dem Koppeln zeigt die andere Instanz diesen Fingerabdruck. Er muss gleich sein:
            </p>
            <span style={monoStil('mono')}>{neuerCode.fingerabdruck}</span>
            {neuerCode.art === 'vor_ort' && (
              <Alert
                type="info"
                showIcon
                style={{ marginBlockStart: token.marginSM }}
                title={VOR_ORT_ERKLAERUNG}
                data-lfh="instanz-code-vor-ort-hinweis"
              />
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={widerrufKopplung != null}
        title={
          widerrufKopplung ? `Kopplung mit ${widerrufKopplung.gegenueber_name} widerrufen?` : ''
        }
        okText="Widerrufen"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: kopplungWiderrufen.isPending }}
        onOk={() => widerrufKopplung && kopplungWiderrufen.mutate(widerrufKopplung)}
        // Solange der Widerruf läuft, führt kein Weg hinaus: ein Fehlschlag ginge sonst still verloren.
        onCancel={() => {
          if (!kopplungWiderrufen.isPending) setWiderrufKopplung(null);
        }}
        cancelButtonProps={{ disabled: kopplungWiderrufen.isPending }}
        closable={kopplungWiderrufen.isPending ? { disabled: true } : true}
        mask={{ closable: !kopplungWiderrufen.isPending }}
        keyboard={!kopplungWiderrufen.isPending}
        destroyOnHidden
      >
        <p>
          Die eigene Organisation wird aus der Kopplung genommen. Die andere Instanz erfährt es,
          sobald eine Meldung durchgeht; ein neuer Code koppelt wieder.
        </p>
        <SpeicherFehler fehler={kopplungWiderrufen.error} titel="Nicht widerrufen" />
      </Modal>

      <Modal
        open={verlorenKopplung != null}
        title={verlorenKopplung ? `${verlorenKopplung.gegenueber_name} als verloren melden?` : ''}
        okText="Als verloren melden"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: elwVerloren.isPending }}
        onOk={() => verlorenKopplung && elwVerloren.mutate(verlorenKopplung)}
        // Solange die Meldung läuft, führt kein Weg hinaus: ein Fehlschlag ginge sonst still verloren.
        onCancel={() => {
          if (!elwVerloren.isPending) setVerlorenKopplung(null);
        }}
        cancelButtonProps={{ disabled: elwVerloren.isPending }}
        closable={elwVerloren.isPending ? { disabled: true } : true}
        mask={{ closable: !elwVerloren.isPending }}
        keyboard={!elwVerloren.isPending}
        destroyOnHidden
      >
        <p>
          Die Kopplung wird für die eigene Organisation widerrufen.
          {verlorenKopplung && verlorenKopplung.org.stammdaten.konten_mit_geheimnis > 0
            ? ` Die ${verlorenKopplung.org.stammdaten.konten_mit_geheimnis} Konten, deren Passwort dort lag, verlieren Passwort und zweiten Faktor, ihre Sitzungen enden.`
            : ' Dort lagen keine Passwörter der eigenen Organisation.'}
        </p>
        <p>
          Wieder hinein kommt man per Passkey oder mit einem Einmalpasswort aus der
          Benutzerverwaltung.
        </p>
        <SpeicherFehler fehler={elwVerloren.error} titel="Nicht gemeldet" />
      </Modal>

      <Modal
        open={widerrufSchluessel != null}
        title={
          widerrufSchluessel
            ? `Schlüssel ${widerrufSchluessel.bezeichnung} von ${widerrufSchluessel.benutzer_name} widerrufen?`
            : ''
        }
        okText="Widerrufen"
        cancelText="Abbrechen"
        okButtonProps={{ danger: true, loading: schluesselWiderrufen.isPending }}
        onOk={() => widerrufSchluessel && schluesselWiderrufen.mutate(widerrufSchluessel)}
        // Solange der Widerruf läuft, führt kein Weg hinaus: ein Fehlschlag ginge sonst still verloren.
        onCancel={() => {
          if (!schluesselWiderrufen.isPending) setWiderrufSchluessel(null);
        }}
        cancelButtonProps={{ disabled: schluesselWiderrufen.isPending }}
        closable={schluesselWiderrufen.isPending ? { disabled: true } : true}
        mask={{ closable: !schluesselWiderrufen.isPending }}
        keyboard={!schluesselWiderrufen.isPending}
        destroyOnHidden
      >
        <p>Gekoppelte Instanzen nehmen keine Unterschrift mit diesem Schlüssel mehr an.</p>
        <SpeicherFehler fehler={schluesselWiderrufen.error} titel="Nicht widerrufen" />
      </Modal>
    </AdminPage>
  );
}

/**
 * Abschnitt „Einsätze“ einer Kopplung (LLH-1492, Spec `einsatz-spiegel`, „Die Seite
 * Instanzkopplung zeigt den Abgleich“): die hier gespiegelten und die von hier gelieferten Einsätze
 * der eigenen Org, jüngste zuerst, je mit Stand, letztem Abgleich und Hinweis. Leer steht „keine“.
 */
function SpiegelEinsaetze({
  gegenstelle,
  einsaetze,
  zeit,
}: {
  gegenstelle: string;
  einsaetze: readonly InstanzSpiegelEinsatz[];
  zeit: (wert: string) => string;
}) {
  const { token, rollen } = useRollen();
  return (
    <section
      aria-label={`Einsätze mit ${gegenstelle}`}
      data-lfh="instanz-kopplung-einsaetze"
      style={{ marginBlockStart: token.marginXS }}
    >
      <Typography.Text strong>Einsätze</Typography.Text>
      {einsaetze.length === 0 ? (
        <span style={{ color: rollen.gedaempft }}> · keine</span>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {einsaetze.map((e) => (
            <li
              key={`${e.gespiegelt ? 's' : 'l'}-${e.einsatz_id}`}
              data-lfh="instanz-spiegel-einsatz"
            >
              <span>{e.bezeichnung}</span>
              <span style={{ color: rollen.gedaempft }}> · {spiegelEinsatzZeile(e, zeit)}</span>
              {e.hinweis && <div style={{ color: rollen.achtungText }}>{e.hinweis}</div>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * „Im Netz gefunden“ im Dialog „Code einlösen“ (LLH-1497, Spec `instanz-entdeckung`): auf Knopfdruck
 * einige Sekunden suchen, ein Klick übernimmt die Adresse. Eine Ankündigung begründet kein
 * Vertrauen: geprüft wird wie bei einer eingetippten Adresse, und der Fingerabdruck steht zum
 * Abgleich mit dem Code-Dialog der anderen Instanz daneben.
 */
function ImNetzGefunden({
  laeuft,
  antwort,
  fehler,
  onSuchen,
  onWahl,
}: {
  laeuft: boolean;
  antwort?: InstanzLanAntwort;
  fehler: Error | null;
  onSuchen: () => void;
  onWahl: (adresse: string) => void;
}) {
  const { token, rollen } = useRollen();
  return (
    <div style={{ marginBlockEnd: token.marginLG }} data-lfh="instanz-im-netz">
      <Button onClick={onSuchen} loading={laeuft} data-lfh="instanz-im-netz-suchen">
        Im Netz suchen
      </Button>
      <SpeicherFehler fehler={fehler} titel="Suche nicht möglich" />
      {antwort?.aus && (
        <Alert
          type="info"
          showIcon
          style={{ marginBlockStart: token.marginSM }}
          title={LAN_AUS}
          data-lfh="instanz-im-netz-aus"
        />
      )}
      {antwort && !antwort.aus && (
        <Liste<InstanzGefunden>
          bordered
          style={{ marginBlockStart: token.marginSM }}
          dataSource={antwort.gefunden}
          // Eine Ankündigung derselben Instanz aus einer anderen Quelle ist ein eigener Eintrag,
          // auch mit gleichen Adressen (LLH-2181): Schlüssel ist die Stelle in der Antwort.
          rowKey={(g) => String(antwort.gefunden.indexOf(g))}
          emptyText="Nichts gefunden"
          renderItem={(g) => (
            <ListenEintrag>
              <ListenEintragMeta
                title={<span data-lfh="instanz-im-netz-name">{g.name || g.kennung}</span>}
                description={
                  <>
                    {/* Gemischt (Fingerabdruck, „Protokoll 3“): Textschrift (ADR-0094). */}
                    <span
                      style={{
                        ...schriftStil('textKlein'),
                        fontVariantNumeric: 'tabular-nums',
                        color: rollen.gedaempft,
                      }}
                    >
                      {gefundenZeile(g)}
                    </span>
                    {g.mehrfach && (
                      <Alert
                        type="warning"
                        showIcon
                        style={{ marginBlockStart: token.marginXS }}
                        title={MEHRFACH_ANGEKUENDIGT}
                        data-lfh="instanz-im-netz-mehrfach"
                      />
                    )}
                    {/* Keine Adresse wird still gewählt: je Adresse ein Knopf (LLH-2181). */}
                    {g.adressen.map((adresse) => (
                      <div
                        key={adresse}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: token.marginXS,
                          marginBlockStart: token.marginXS,
                        }}
                      >
                        <span
                          style={{ ...monoStil('monoKlein'), overflowWrap: 'anywhere' }}
                          data-schrift="kennung"
                        >
                          {adresse}
                        </span>
                        <Button
                          onClick={() => onWahl(adresse)}
                          aria-label={`${adresse} übernehmen`}
                          data-lfh="instanz-im-netz-waehlen"
                        >
                          Übernehmen
                        </Button>
                      </div>
                    ))}
                  </>
                }
              />
            </ListenEintrag>
          )}
        />
      )}
      {/* Mehr Instanzen angekündigt, als die Liste zeigt (LLH-2341). */}
      {antwort && !antwort.aus && antwort.gekuerzt && (
        <div
          style={{
            ...schriftStil('textKlein'),
            color: rollen.gedaempft,
            marginBlockStart: token.marginXS,
          }}
          data-lfh="instanz-im-netz-gekuerzt"
        >
          {NICHT_ALLE_GEZEIGT}
        </div>
      )}
    </div>
  );
}
