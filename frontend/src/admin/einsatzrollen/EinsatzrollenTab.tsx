import { isNichtGeladen } from '../../api/abrufZustand';
import { useMemo, useRef, useState } from 'react';
import { Alert, App, Button, Form, Input, Modal } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import AdminPage from '../../components/AdminPage';
import { AuswahlZiel } from '../../components/ListeDetail';
import { SeitenHinweise, SpeicherFehler } from '../../components/SpeicherHinweis';
import SpeicherKnopf from '../../components/SpeicherKnopf';
import VerlassenRueckfrage, { VerlassenDialog } from '../../components/VerlassenRueckfrage';
import {
  AenderungsstandProvider,
  useAenderungsstandMerken,
} from '../../components/aenderungsstand';
import {
  Feld,
  Knopfreihe,
  Marke,
  monoStil,
  Paneel,
  Stapel,
  Textstufe,
  useRollen,
} from '../../components/instrument';
import { pflicht } from '../../components/pflichtRegel';
import { useSpeicherLeiste } from '../../components/speicherLeiste';
import { useFormularVerlassenSchutz } from '../../components/useFormularVerlassenSchutz';
import { useViewport } from '../../components/useViewport';
import { useAuth } from '../../auth/AuthContext';
import { EINSATZROLLE_BESCHREIBUNG_MAX, EINSATZROLLE_NAME_MAX } from '../../api/eingabegrenzen';
import { rolleVergebenVon } from '../../api/client';
import {
  acknowledgeEinsatzrolle,
  createEinsatzrolle,
  deleteEinsatzrolle,
  loadEinsatzrollen,
  loadRechteKatalog,
  unbekannteRechteVon,
  updateEinsatzrolle,
} from '../../api/einsatzrollen';
import { globalKeys } from '../../api/queryKeys';
import type { IncidentRole, IncidentRoleBody, PermissionCatalog } from '../../api/types';
import { einsatzEinstellungenPfad } from '../../routing/deeplinks';
import { STAMMDATEN_RECHTE_TEXT } from '../../stammdaten/rechteText';
import RechteBaum from './RechteBaum';
import RechteMatrix from './RechteMatrix';
import {
  baumGruppen,
  inKatalogFolge,
  matrixKategorien,
  nurLesen,
  zusammenfassung,
} from './rechteMenge';

/**
 * Verwaltung → Stammdaten → Einsatzrollen (LLH-2282, Entwurf §10,
 * `docs/design/2026-12-07-einsatzrollen/`): links die Rollen, rechts die gewählte mit Name,
 * Kurzbeschreibung, Matrix der Module, Baum der übrigen Rechte und der Zeile „Darf“.
 *
 * - Die vier mitgelieferten Rollen stehen gesperrt da; „Kopieren“ legt aus ihnen (und aus jeder
 *   eigenen) einen Entwurf an.
 * - „Neue Rolle“ und „Kopieren“ öffnen keinen Dialog, sondern einen Entwurf im selben Formular: die
 *   Rechte gehören zur Rolle, und Matrix und Baum passen in keinen Dialog. Gespeichert wird er
 *   erst mit „Speichern“ (POST).
 * - Die Wahl steht im Suchparameter `rolle` (Schlüssel der mitgelieferten, ID der eigenen,
 *   `neu` für den Entwurf); ein Wechsel mit ungespeicherten Änderungen fragt nach.
 * - Die Rechte liegen als Liste in Katalogfolge im Formularspeicher (`permissions`): so zählt der
 *   Änderungsstand sie als eine Änderung, und gesendet wird in der Folge des Katalogs.
 * - Neue Rechte seit dem Katalogstand der Rolle (`new_permissions`, LLH-2528) tragen in Matrix und
 *   Baum die Marke „neu“; der Hinweis darüber trägt „Bestätigen“ (hebt nur den Stand) als Ausweg.
 *   Unbearbeitete Änderungen im Formular bleiben dabei stehen.
 */

const NEU = 'neu';

interface FormWerte {
  name: string;
  description?: string;
  permissions: string[];
}

/** Der Schlüssel einer Rolle im Suchparameter. */
function rollenSchluessel(r: IncidentRole): string {
  return r.builtin ?? String(r.id);
}

/** Zugänglicher Name des Listeneintrags: Name und Kennzeichen, wie sichtbar. */
function eintragsName(r: IncidentRole): string {
  if (r.builtin) return `${r.name} · mitgeliefert`;
  return r.catalog_outdated ? `${r.name} · Neue Rechte` : r.name;
}

interface Entwurf {
  nr: number;
  name: string;
  description: string;
  permissions: string[];
}

export default function EinsatzrollenTab() {
  const { benutzer } = useAuth();
  const istAdmin = benutzer?.system_rolle === 'admin';
  const { token } = useRollen();
  const { abBreite } = useViewport();
  const [params, setParams] = useSearchParams();
  const rollen = useQuery({ queryKey: globalKeys.einsatzrollen(), queryFn: loadEinsatzrollen });
  const katalog = useQuery({
    queryKey: globalKeys.einsatzrollenKatalog(),
    queryFn: loadRechteKatalog,
  });

  const [entwurf, setEntwurf] = useState<Entwurf | null>(null);
  const entwurfNr = useRef(0);
  const [wechsel, setWechsel] = useState<(() => void) | null>(null);

  const liste = useMemo(() => rollen.data ?? [], [rollen.data]);
  const wahl = params.get('rolle');
  const gewaehlt: IncidentRole | null =
    wahl === NEU ? null : (liste.find((r) => rollenSchluessel(r) === wahl) ?? liste[0] ?? null);
  const imEntwurf = wahl === NEU;
  const aktuellerEntwurf: Entwurf = entwurf ?? {
    nr: 0,
    name: '',
    description: '',
    permissions: [],
  };
  const formSchluessel = imEntwurf
    ? `${NEU}-${aktuellerEntwurf.nr}`
    : gewaehlt
      ? rollenSchluessel(gewaehlt)
      : null;
  const darfBearbeiten = istAdmin && (imEntwurf || (gewaehlt != null && !gewaehlt.builtin));
  const schutz = useFormularVerlassenSchutz({ aktiv: darfBearbeiten, schluessel: formSchluessel });

  /** Ein Wechsel in der Seite: mit ungespeicherten Änderungen erst nach Rückfrage. */
  function nachRueckfrage(tun: () => void) {
    if (schutz.ungespeichert) setWechsel(() => tun);
    else tun();
  }

  function waehle(schluessel: string | null) {
    setParams(
      (alt) => {
        const neu = new URLSearchParams(alt);
        if (schluessel === null) neu.delete('rolle');
        else neu.set('rolle', schluessel);
        return neu;
      },
      { replace: false },
    );
  }

  function neuerEntwurf(vorlage: IncidentRole | null) {
    nachRueckfrage(() => {
      entwurfNr.current += 1;
      setEntwurf({
        nr: entwurfNr.current,
        name: vorlage ? `${vorlage.name} (Kopie)` : '',
        description: vorlage?.description ?? '',
        // Eine neue Rolle liest alle Module (LLH-2526, Entwurf §4); „Kopieren“ übernimmt die Menge.
        permissions: vorlage?.permissions ?? (katalog.data ? nurLesen(katalog.data) : []),
      });
      waehle(NEU);
    });
  }

  const zweispaltig = abBreite('lg');

  return (
    <AdminPage
      titel="Einsatzrollen"
      aktionen={
        <Button disabled={!istAdmin} onClick={() => neuerEntwurf(null)}>
          Neue Rolle
        </Button>
      }
      hinweis={<SeitenHinweise rechteFehlt={!istAdmin} rechteText={STAMMDATEN_RECHTE_TEXT} />}
    >
      <VerlassenRueckfrage ungespeichert={schutz.ungespeichert} />
      <VerlassenDialog
        offen={wechsel !== null}
        onBleiben={() => setWechsel(null)}
        onVerwerfen={() => {
          const tun = wechsel;
          setWechsel(null);
          tun?.();
        }}
      />
      {isNichtGeladen(rollen) || isNichtGeladen(katalog) ? (
        <Alert type="error" showIcon title="Einsatzrollen nicht ladbar" />
      ) : null}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: zweispaltig ? 'minmax(0, 1fr) minmax(0, 2fr)' : 'minmax(0, 1fr)',
          gap: token.paddingLG,
          alignItems: 'start',
        }}
      >
        <Paneel titel="Rollen" meta={rollen.data ? String(liste.length) : undefined}>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-label="Einsatzrollen">
            {liste.map((r) => {
              const aktiv =
                !imEntwurf && gewaehlt != null && rollenSchluessel(r) === formSchluessel;
              return (
                <li key={rollenSchluessel(r)}>
                  <AuswahlZiel
                    name={eintragsName(r)}
                    onClick={() => nachRueckfrage(() => waehle(rollenSchluessel(r)))}
                    {...(aktiv ? { 'aria-current': 'true' as const } : {})}
                    style={{
                      paddingBlock: token.paddingXS,
                      paddingInline: token.padding,
                      ...(aktiv ? { background: token.controlItemBgActive } : {}),
                    }}
                  >
                    <Stapel abstand="xxs">
                      <Stapel richtung="zeile" abstand="xs" umbruch ausrichten="mitte">
                        <Textstufe stufe="kartentitel">{r.name}</Textstufe>
                        {r.builtin ? <Marke>mitgeliefert</Marke> : null}
                        {r.catalog_outdated ? <Marke>Neue Rechte</Marke> : null}
                      </Stapel>
                      <Textstufe stufe="textKlein" ton="text2">
                        {r.summary}
                      </Textstufe>
                    </Stapel>
                  </AuswahlZiel>
                </li>
              );
            })}
          </ul>
        </Paneel>
        {katalog.data && (imEntwurf || gewaehlt) ? (
          <RollenFormular
            key={formSchluessel}
            rolle={imEntwurf ? null : gewaehlt}
            entwurf={imEntwurf ? aktuellerEntwurf : null}
            katalog={katalog.data}
            istAdmin={istAdmin}
            schutz={schutz}
            onKopieren={(r) => neuerEntwurf(r)}
            onGespeichert={(r) => {
              setEntwurf(null);
              waehle(rollenSchluessel(r));
            }}
            onGeloescht={() => waehle(null)}
          />
        ) : null}
      </div>
    </AdminPage>
  );
}

interface RollenFormularProps {
  /** Die gewählte Rolle; `null` im Entwurf. */
  rolle: IncidentRole | null;
  entwurf: Entwurf | null;
  katalog: PermissionCatalog;
  istAdmin: boolean;
  schutz: ReturnType<typeof useFormularVerlassenSchutz>;
  onKopieren: (vorlage: IncidentRole) => void;
  onGespeichert: (rolle: IncidentRole) => void;
  onGeloescht: () => void;
}

function RollenFormular({
  rolle,
  entwurf,
  katalog,
  istAdmin,
  schutz,
  onKopieren,
  onGespeichert,
  onGeloescht,
}: RollenFormularProps) {
  const qc = useQueryClient();
  const { message } = App.useApp();
  const [form] = Form.useForm<FormWerte>();
  const speicherLeiste = useSpeicherLeiste();
  const stand = useAenderungsstandMerken();
  const [loeschenOffen, setLoeschenOffen] = useState(false);

  const mitgeliefert = rolle?.builtin != null;
  const darf = istAdmin && !mitgeliefert;
  const kategorien = useMemo(() => matrixKategorien(katalog), [katalog]);
  const neu = useMemo(() => new Set(rolle?.new_permissions ?? []), [rolle]);
  const gruppen = useMemo(() => baumGruppen(katalog), [katalog]);

  const ausgang = useMemo<FormWerte>(
    () =>
      rolle
        ? {
            name: rolle.name,
            description: rolle.description ?? '',
            permissions: inKatalogFolge(new Set(rolle.permissions), katalog),
          }
        : { name: '', description: '', permissions: [] },
    [rolle, katalog],
  );
  const start = useMemo<FormWerte>(
    () =>
      entwurf
        ? {
            name: entwurf.name,
            description: entwurf.description,
            permissions: inKatalogFolge(new Set(entwurf.permissions), katalog),
          }
        : ausgang,
    // Nur beim Einhängen: das Formular wird je Rolle und Entwurf neu aufgebaut (`key`).
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const liste = Form.useWatch('permissions', { form, preserve: true }) as string[] | undefined;
  const menge = useMemo(() => new Set(liste ?? start.permissions), [liste, start]);

  function setzeRechte(neu: Set<string>) {
    form.setFieldValue('permissions', inKatalogFolge(neu, katalog));
    schutz.geaendert();
  }

  const speichern = useMutation({
    mutationFn: (daten: IncidentRoleBody) =>
      rolle?.id != null ? updateEinsatzrolle(rolle.id, daten) : createEinsatzrolle(daten),
    onSuccess: (antwort) => {
      // Die Antwort gleich in die Liste: eine neue Rolle steht so schon zur Wahl, bevor der
      // Abruf danach sie an ihren Platz sortiert.
      inListe(antwort);
      message.success(rolle ? 'Rolle gespeichert' : 'Rolle angelegt');
      void qc.invalidateQueries({ queryKey: globalKeys.einsatzrollen() });
    },
  });

  /** Die Antwort an die Stelle der Rolle in der Liste (Anlegen, Speichern, Bestätigen). */
  function inListe(antwort: IncidentRole) {
    qc.setQueryData<IncidentRole[]>(globalKeys.einsatzrollen(), (alt) => {
      if (!alt) return alt;
      const da = alt.some((r) => r.id != null && r.id === antwort.id);
      return da ? alt.map((r) => (r.id === antwort.id ? antwort : r)) : [...alt, antwort];
    });
  }

  const bestaetigen = useMutation({
    mutationFn: () => acknowledgeEinsatzrolle(rolle?.id as number),
    onSuccess: (antwort) => {
      inListe(antwort);
      void qc.invalidateQueries({ queryKey: globalKeys.einsatzrollen() });
    },
  });

  const loeschen = useMutation({
    mutationFn: () => deleteEinsatzrolle(rolle?.id as number),
    onSuccess: () => {
      setLoeschenOffen(false);
      message.success('Rolle gelöscht');
      void qc.invalidateQueries({ queryKey: globalKeys.einsatzrollen() });
      onGeloescht();
    },
  });

  function absenden(werte: FormWerte) {
    const fassung = schutz.fassung();
    const permissions = (form.getFieldValue('permissions') as string[] | undefined) ?? [];
    const daten: IncidentRoleBody = {
      name: werte.name.trim(),
      description: werte.description?.trim() || null,
      permissions,
    };
    const merke = stand.binde();
    speichern.mutate(daten, {
      onSuccess: (antwort) => {
        schutz.gespeichert(fassung);
        merke({ name: daten.name, description: daten.description ?? '', permissions });
        if (!rolle) onGespeichert(antwort);
      },
    });
  }

  const unbekannt = unbekannteRechteVon(speichern.error);
  const vergebenIn = rolleVergebenVon(loeschen.error);
  const titel = rolle ? rolle.name : 'Neue Rolle';

  return (
    <Paneel
      titel={titel}
      meta={mitgeliefert ? 'mitgeliefert' : undefined}
      aktion={
        rolle ? (
          <Knopfreihe>
            <Button disabled={!istAdmin} onClick={() => onKopieren(rolle)}>
              Kopieren
            </Button>
            {darf ? (
              <Button
                danger
                onClick={() => {
                  loeschen.reset();
                  setLoeschenOffen(true);
                }}
              >
                Löschen
              </Button>
            ) : null}
          </Knopfreihe>
        ) : undefined
      }
      koerperPolster
    >
      <Form<FormWerte>
        form={form}
        layout="vertical"
        disabled={!darf}
        initialValues={start}
        onValuesChange={schutz.geaendert}
        onFinish={absenden}
      >
        <AenderungsstandProvider ausgangswerte={ausgang} merkeRef={stand.merkeRef}>
          <Stapel abstand="md">
            {rolle?.catalog_outdated ? (
              <div data-fehler={bestaetigen.isError ? '' : undefined}>
                <Alert
                  type="warning"
                  showIcon
                  title="Neue Rechte seit der letzten Bearbeitung"
                  description={
                    <Stapel abstand="xxs">
                      {neu.size > 0 ? (
                        <span>{neu.size === 1 ? '1 neues Recht' : `${neu.size} neue Rechte`}</span>
                      ) : null}
                      <SpeicherFehler fehler={bestaetigen.error} titel="Nicht bestätigt" />
                    </Stapel>
                  }
                  action={
                    darf ? (
                      <Button loading={bestaetigen.isPending} onClick={() => bestaetigen.mutate()}>
                        Bestätigen
                      </Button>
                    ) : undefined
                  }
                />
              </div>
            ) : null}
            <div>
              <Feld
                label="Name"
                name="name"
                breite="mittel"
                rules={[
                  pflicht('Name', { whitespace: true }),
                  {
                    max: EINSATZROLLE_NAME_MAX,
                    message: `Höchstens ${EINSATZROLLE_NAME_MAX} Zeichen.`,
                  },
                ]}
              >
                <Input />
              </Feld>
              <Feld
                label="Kurzbeschreibung"
                name="description"
                rules={[
                  {
                    max: EINSATZROLLE_BESCHREIBUNG_MAX,
                    message: `Höchstens ${EINSATZROLLE_BESCHREIBUNG_MAX} Zeichen.`,
                  },
                ]}
              >
                <Input.TextArea autoSize={{ minRows: 1, maxRows: 4 }} />
              </Feld>
            </div>
            <Textstufe als="p">
              <Textstufe ton="text2">Darf: </Textstufe>
              {zusammenfassung(menge)}
            </Textstufe>
            <RechteMatrix
              kategorien={kategorien}
              menge={menge}
              onChange={setzeRechte}
              gesperrt={!darf}
              neu={neu}
            />
            <RechteBaum
              gruppen={gruppen}
              menge={menge}
              onChange={setzeRechte}
              gesperrt={!darf}
              neu={neu}
            />
            {unbekannt ? (
              <div data-fehler>
                <Alert
                  type="error"
                  showIcon
                  title="Unbekannte Rechte"
                  description={
                    <Stapel abstand="xxs" als="ul" aria-label="Unbekannte Rechte">
                      {unbekannt.map((k) => (
                        <li key={k} style={{ listStyle: 'none' }}>
                          <span style={monoStil('mono')}>{k}</span>
                        </li>
                      ))}
                    </Stapel>
                  }
                />
              </div>
            ) : (
              <SpeicherFehler fehler={speichern.error} />
            )}
          </Stapel>
          {mitgeliefert ? null : (
            <div {...speicherLeiste}>
              <SpeicherKnopf disabled={!darf} loading={speichern.isPending} />
            </div>
          )}
        </AenderungsstandProvider>
      </Form>
      {rolle && darf ? (
        <Modal
          open={loeschenOffen}
          title={`Rolle „${rolle.name}“ löschen?`}
          okText="Rolle löschen"
          cancelText="Abbrechen"
          okButtonProps={{ danger: true, loading: loeschen.isPending }}
          onOk={() => loeschen.mutate()}
          onCancel={() => setLoeschenOffen(false)}
        >
          <Stapel abstand="md">
            <span>
              Abgeschlossene Einsätze behalten die Rolle mit ihren Rechten. Vergeben in einem
              laufenden Einsatz lässt sie sich nicht löschen.
            </span>
            {vergebenIn ? (
              <div data-fehler>
                <Alert
                  type="error"
                  showIcon
                  title="Nicht gelöscht: vergeben in laufenden Einsätzen"
                  description={
                    <Stapel abstand="xxs" als="ul" aria-label="Einsätze mit dieser Rolle">
                      {vergebenIn.map((e) => (
                        <li key={e.id} style={{ listStyle: 'none' }}>
                          <Link to={einsatzEinstellungenPfad(e.id, 'zugriff')}>{e.name}</Link>
                        </li>
                      ))}
                    </Stapel>
                  }
                />
              </div>
            ) : (
              <SpeicherFehler fehler={loeschen.error} titel="Nicht gelöscht" />
            )}
          </Stapel>
        </Modal>
      ) : null}
    </Paneel>
  );
}
