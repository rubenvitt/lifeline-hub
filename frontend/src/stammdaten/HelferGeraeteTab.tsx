import { useState, type ReactNode } from 'react';
import { Alert, Button, Checkbox, Modal } from 'antd';
import { QRCodeSVG } from 'qrcode.react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import AdminPage from '../components/AdminPage';
import KatalogTabelle, { type KatalogSpalte } from '../components/KatalogTabelle';
import KopierbarerText from '../components/KopierbarerText';
import DruckKnopf from '../components/druck/DruckKnopf';
import type { WeitereAktionen } from '../components/Datensicht';
import { ZeilenMenueAusloeser } from '../components/ZeilenMenueAusloeser';
import { Liste, ListenEintrag, ListenEintragMeta } from '../components/Liste';
import { SeitenFehler, SeitenSkeleton } from '../components/SeitenZustand';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import { useViewport } from '../components/useViewport';
import {
  Datenfeld,
  Datenraster,
  Knopfreihe,
  Marke,
  MetaZeile,
  monoStil,
  Paneel,
  Stapel,
  Textstufe,
  useRollen,
} from '../components/instrument';
import { angehaltenOhneStand } from '../api/abrufZustand';
import {
  confirmHelferGeraet,
  createOrgQr,
  deactivateHelferGeraet,
  deleteHelferGeraet,
  loadOrgQrStand,
  orgQrAdresse,
  orgQrHost,
  reactivateHelferGeraet,
  rejectHelferGeraet,
  revokeOrgQr,
} from '../api/helferGeraete';
import { setHelferGeraetGruppen } from '../api/helferAlarm';
import { globalKeys } from '../api/queryKeys';
import type { HelferGeraetAnzeige, HelferGeraetEinladung } from '../api/types';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../anzeige/zeitDarstellung';
import { codeGruppiert } from '../pages/einstellungen/geraeteKern';
import '../pages/einstellungen/helferEinladungPrint.css';
import { STAMMDATEN_RECHTE_TEXT } from './rechteText';
import { useHelferGeraete, useHelferGruppen } from './useHelferGeraete';
import HelferGruppenPaneel from './HelferGruppenPaneel';
import { SpeicherFehler } from '../components/SpeicherHinweis';

/** Eine Handlung an einem Gerät; `id` ist die Kennung des Geräts. */
type GeraeteAktion = 'confirm' | 'reject' | 'deactivate' | 'reactivate' | 'delete';

const AKTIONEN: Record<GeraeteAktion, (id: number) => Promise<void>> = {
  confirm: confirmHelferGeraet,
  reject: rejectHelferGeraet,
  deactivate: deactivateHelferGeraet,
  reactivate: reactivateHelferGeraet,
  delete: deleteHelferGeraet,
};

/** Was die Rückfrage gerade fragt; `null` = keine. */
type Frage =
  | { art: 'sperren'; geraet: HelferGeraetAnzeige }
  | { art: 'entfernen'; geraet: HelferGeraetAnzeige }
  | { art: 'qr-ersetzen' }
  | { art: 'qr-widerrufen' };

const FRAGE_TEXT = {
  sperren: { ok: 'Gerät sperren', folge: 'Das Gerät meldet sich nicht mehr an.' },
  entfernen: { ok: 'Gerät entfernen', folge: 'Das Gerät muss sich neu beantragen.' },
  'qr-ersetzen': {
    ok: 'Org-QR ersetzen',
    folge: 'Gedruckte QR-Codes des bisherigen Org-QR werden ungültig.',
  },
  'qr-widerrufen': {
    ok: 'Org-QR widerrufen',
    folge: 'Freigeschaltete Geräte bleiben.',
  },
} as const;

/** Neueste zuerst; der Zeitpunkt steht im SQLite-Format und sortiert als Text. */
function neuesteZuerst(
  liste: HelferGeraetAnzeige[],
  zeit: (g: HelferGeraetAnzeige) => string | null | undefined,
): HelferGeraetAnzeige[] {
  return [...liste].sort((a, b) => (zeit(b) ?? '').localeCompare(zeit(a) ?? ''));
}

function Zahl({ children }: { children: ReactNode }) {
  return <span style={monoStil('mono')}>{children}</span>;
}

/**
 * Verwaltung → Stammdaten → „Helfergeräte“ (Helfer-App, LLH-2393): Geräte, die sich mit dem Org-QR
 * oder aus der App beantragt haben. Beantragte schaltet der Org-Admin frei oder lehnt sie ab,
 * freigeschaltete kann er sperren oder entfernen, gesperrte wieder freischalten.
 *
 * Der Org-QR: der Server speichert nur einen Hash, den Code trägt allein die Antwort auf das
 * Anlegen. Deshalb steht der QR samt Code nur nach dem Erstellen oder Ersetzen auf der Seite
 * (Zustand dieser Komponente) und ist druckbar; nach einem Neuladen zeigt das Feld nur „gültig
 * seit“. Entwurf: `docs/design/2026-12-03-helfergeraete/Main.dc.html`.
 */
export default function HelferGeraeteTab() {
  const qc = useQueryClient();
  const { token, rollen } = useRollen();
  const { istSchmal } = useViewport();
  const { konventionen: konv } = useAnzeigeKonventionen();
  const { abfrage, darf } = useHelferGeraete();
  const standQ = useQuery({
    queryKey: globalKeys.helferGeraeteOrgQr(),
    queryFn: loadOrgQrStand,
    enabled: darf,
  });

  const [frage, setFrage] = useState<Frage | null>(null);
  // Der Code des Org-QR gelangt nur über die Antwort auf das Anlegen hierher.
  const [neuerQr, setNeuerQr] = useState<HelferGeraetEinladung | null>(null);
  const [druckOffen, setDruckOffen] = useState(false);
  // Gruppen eines Geräts wählen (LLH-2567); beim Freischalten schaltet derselbe Dialog frei.
  const [gruppenFuer, setGruppenFuer] = useState<{
    geraet: HelferGeraetAnzeige;
    freischalten: boolean;
    ids: number[];
  } | null>(null);
  const gruppenQ = useHelferGruppen();
  const gruppenName = new Map((gruppenQ.data ?? []).map((x) => [x.id, x.name]));

  const neuLaden = () => {
    void qc.invalidateQueries({ queryKey: globalKeys.helferGeraete() });
  };
  const aktion = useMutation({
    mutationFn: (v: { art: GeraeteAktion; id: number }) => AKTIONEN[v.art](v.id),
    onSuccess: neuLaden,
    onSettled: () => setFrage(null),
  });
  const gruppenSpeichern = useMutation({
    mutationFn: async (v: {
      geraet: HelferGeraetAnzeige;
      freischalten: boolean;
      ids: number[];
    }) => {
      if (v.freischalten) await confirmHelferGeraet(v.geraet.id);
      if (!v.freischalten || v.ids.length > 0) await setHelferGeraetGruppen(v.geraet.id, v.ids);
    },
    onSuccess: () => setGruppenFuer(null),
    // Auch nach einem Fehler: das Freischalten kann schon gegolten haben.
    onSettled: () => {
      neuLaden();
      void qc.invalidateQueries({ queryKey: globalKeys.helferGruppen() });
    },
  });
  const qrErstellen = useMutation({
    mutationFn: createOrgQr,
    onSuccess: (e) => {
      setNeuerQr(e);
      void qc.invalidateQueries({ queryKey: globalKeys.helferGeraeteOrgQr() });
    },
    onSettled: () => setFrage(null),
  });
  const qrWiderrufen = useMutation({
    mutationFn: revokeOrgQr,
    onSuccess: () => {
      setNeuerQr(null);
      void qc.invalidateQueries({ queryKey: globalKeys.helferGeraeteOrgQr() });
    },
    onSettled: () => setFrage(null),
  });

  const geraete = abfrage.data ?? [];
  const beantragt = neuesteZuerst(
    geraete.filter((g) => g.state === 'pending'),
    (g) => g.requested_at,
  );
  const freigeschaltet = geraete.filter((g) => g.state === 'approved');
  const gesperrt = neuesteZuerst(
    geraete.filter((g) => g.state === 'blocked'),
    (g) => g.switched_at ?? g.requested_at,
  );

  const zeit = (wert: string | null | undefined) => zeitKurz(wert, konv);
  const laeuft = aktion.isPending;
  const tue = (art: GeraeteAktion, g: HelferGeraetAnzeige) => aktion.mutate({ art, id: g.id });

  const name = (g: HelferGeraetAnzeige) => (
    <Stapel richtung="zeile" abstand="sm" ausrichten="mitte" umbruch>
      <span style={{ overflowWrap: 'anywhere' }}>{g.name}</span>
      {g.shared && <Marke>geteilt</Marke>}
    </Stapel>
  );

  const zeilenMenue: WeitereAktionen<HelferGeraetAnzeige> = {
    eintraege: () => [
      { key: 'gruppen', label: 'Gruppen …' },
      { key: 'sperren', label: 'Sperren …' },
      { key: 'entfernen', label: 'Entfernen …', gefahr: true },
    ],
    zugaenglicherName: (g) => `Aktionen zu ${g.name}`,
    onWahl: (key, g) =>
      key === 'gruppen'
        ? setGruppenFuer({ geraet: g, freischalten: false, ids: g.group_ids })
        : setFrage({ art: key === 'sperren' ? 'sperren' : 'entfernen', geraet: g }),
    laeuft: (g) => laeuft && aktion.variables?.id === g.id,
  };

  const spalten: KatalogSpalte<HelferGeraetAnzeige>[] = [
    {
      title: 'Name',
      dataIndex: 'name',
      key: 'name',
      sorter: (a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }),
      render: (_, g) => name(g),
    },
    { title: 'Gerät', dataIndex: 'device_name', key: 'geraet', abBreite: 'md' },
    {
      title: 'Gruppen',
      key: 'gruppen',
      render: (_, g) =>
        g.group_ids.length > 0 ? (
          <Stapel richtung="zeile" abstand="xs" umbruch>
            {g.group_ids.map((id) => (
              <Marke key={id}>{gruppenName.get(id) ?? `#${id}`}</Marke>
            ))}
          </Stapel>
        ) : (
          <Textstufe stufe="textKlein" ton="schwach">
            keine, wird nie alarmiert
          </Textstufe>
        ),
    },
    {
      title: 'Zuletzt gesehen',
      key: 'zuletzt',
      sorter: (a, b) => (a.last_seen_at ?? '').localeCompare(b.last_seen_at ?? ''),
      render: (_, g) =>
        g.last_seen_at ? (
          <span style={monoStil('monoKlein', 500)}>{zeit(g.last_seen_at)}</span>
        ) : (
          <Textstufe stufe="textKlein" ton="schwach">
            noch nie
          </Textstufe>
        ),
    },
    {
      title: 'Aktionen',
      key: 'aktionen',
      immerSichtbar: true,
      fixed: 'right',
      render: (_, g) => <ZeilenMenueAusloeser menue={zeilenMenue} zeile={g} />,
    },
  ];

  const paneelZahl = (n: number) => <span style={monoStil('monoKlein')}>{n}</span>;

  const antrag = (g: HelferGeraetAnzeige, ton: 'beantragt' | 'gesperrt') => (
    <ListenEintrag
      key={g.id}
      gestapelt={istSchmal}
      actions={
        ton === 'beantragt'
          ? [
              <Button
                key="ja"
                type="primary"
                disabled={laeuft}
                onClick={() => setGruppenFuer({ geraet: g, freischalten: true, ids: [] })}
              >
                Freischalten …
              </Button>,
              <Button key="nein" danger disabled={laeuft} onClick={() => tue('reject', g)}>
                Ablehnen
              </Button>,
            ]
          : [
              <Button key="wieder" disabled={laeuft} onClick={() => tue('reactivate', g)}>
                Wieder freischalten
              </Button>,
              <Button
                key="weg"
                danger
                disabled={laeuft}
                onClick={() => setFrage({ art: 'entfernen', geraet: g })}
              >
                Entfernen …
              </Button>,
            ]
      }
    >
      <ListenEintragMeta title={name(g)} />
      <MetaZeile>
        {g.device_name}
        <MetaZeile.Teil>
          {ton}{' '}
          <MetaZeile.Zahl>
            {zeit(ton === 'beantragt' ? g.requested_at : (g.switched_at ?? g.requested_at))}
          </MetaZeile.Zahl>
        </MetaZeile.Teil>
      </MetaZeile>
    </ListenEintrag>
  );

  // ── Org-QR ──
  // Die Knöpfe stehen erst mit bekanntem Stand (oder einem eben erstellten QR): solange er lädt
  // oder fehlt, ersetzte „Org-QR erstellen“ einen gültigen, gedruckten QR ohne Rückfrage.
  const stand = standQ.data ?? null;
  const standBekannt = standQ.isSuccess || neuerQr != null;
  const hatQr = neuerQr != null || stand != null;
  const adresse = neuerQr ? orgQrAdresse(neuerQr.code, neuerQr.url) : null;
  // Adresse und Org-Code zum Eintippen in der Helfer-App („Adresse eingeben“, LLH-2530).
  const vonHand = neuerQr && adresse && (
    <Datenraster spalten={2}>
      <Datenfeld label="Adresse" mono>
        <KopierbarerText text={orgQrHost(adresse)} bezeichnung="Adresse">
          <span data-schrift="kennung">{orgQrHost(adresse)}</span>
        </KopierbarerText>
      </Datenfeld>
      <Datenfeld label="Org-Code" mono>
        <KopierbarerText text={neuerQr.code} bezeichnung="Org-Code">
          <span style={{ ...monoStil('datenwertKlein'), letterSpacing: '0.1em' }}>
            {codeGruppiert(neuerQr.code)}
          </span>
        </KopierbarerText>
      </Datenfeld>
    </Datenraster>
  );
  // Wie bei der Gerätekopplung: Grund und Ruhezone trägt das SVG selbst.
  const qrGrund = { background: rollen.flaeche, width: 'fit-content', lineHeight: 0 } as const;
  const qrFeld = (
    <Paneel titel="Org-QR" koerperPolster>
      <Stapel abstand="md" ausrichten="start">
        {neuerQr && adresse && (
          <Stapel abstand="sm" ausrichten="start">
            <div role="img" aria-label="QR-Code der Organisation" style={qrGrund}>
              <QRCodeSVG value={adresse} size={168} marginSize={4} aria-hidden="true" />
            </div>
            {vonHand}
          </Stapel>
        )}
        {stand && (
          <MetaZeile>
            <MetaZeile.Teil>
              gültig seit <MetaZeile.Zahl>{zeit(stand.created_at)}</MetaZeile.Zahl>
            </MetaZeile.Teil>
            <MetaZeile.Teil>
              <MetaZeile.Zahl>{stand.redemptions}</MetaZeile.Zahl> eingelöst
            </MetaZeile.Teil>
          </MetaZeile>
        )}
        {standBekannt ? (
          <Knopfreihe>
            {!hatQr && (
              <Button
                type="primary"
                loading={qrErstellen.isPending}
                onClick={() => qrErstellen.mutate()}
              >
                Org-QR erstellen
              </Button>
            )}
            {neuerQr && <Button onClick={() => setDruckOffen(true)}>Drucken …</Button>}
            {hatQr && <Button onClick={() => setFrage({ art: 'qr-ersetzen' })}>Ersetzen …</Button>}
            {hatQr && (
              <Button danger onClick={() => setFrage({ art: 'qr-widerrufen' })}>
                Widerrufen …
              </Button>
            )}
          </Knopfreihe>
        ) : (
          standQ.isError && (
            <SeitenFehler
              text="Org-QR nicht ladbar"
              ursache={standQ.error}
              laedt={standQ.isFetching}
              onWiederholen={() => void standQ.refetch()}
            />
          )
        )}
      </Stapel>
    </Paneel>
  );

  const bestaetigen = () => {
    if (!frage) return;
    if (frage.art === 'qr-ersetzen') qrErstellen.mutate();
    else if (frage.art === 'qr-widerrufen') qrWiderrufen.mutate();
    else
      aktion.mutate({
        art: frage.art === 'sperren' ? 'deactivate' : 'delete',
        id: frage.geraet.id,
      });
  };
  const frageTitel = !frage
    ? ''
    : frage.art === 'qr-ersetzen'
      ? 'Org-QR ersetzen?'
      : frage.art === 'qr-widerrufen'
        ? 'Org-QR widerrufen?'
        : `${frage.geraet.name} ${frage.art === 'sperren' ? 'sperren' : 'entfernen'}?`;
  const frageLaeuft = laeuft || qrErstellen.isPending || qrWiderrufen.isPending;
  // Obergrenze offener Anträge der Organisation (LLH-2398): ab ihr weist der Server neue Anträge
  // ab. Ausweg, wenn die Anträge nicht von der eigenen Mannschaft stammen: den Org-QR ersetzen.
  // Ohne gültigen Org-QR kommt kein neuer Antrag, dann auch kein Hinweis.
  const antraegeVoll = stand != null && beantragt.length >= stand.pending_limit;

  const listen = (
    <Stapel abstand="md">
      {beantragt.length > 0 && (
        <Paneel titel="Beantragt" meta={paneelZahl(beantragt.length)} koerperPolster>
          <Stapel abstand="md">
            {antraegeVoll && (
              <Alert
                type="warning"
                showIcon
                title={
                  <>
                    <Zahl>{stand?.pending_limit}</Zahl> offene Anträge: neue Anträge aus der App
                    werden abgewiesen.
                  </>
                }
                action={
                  <Button onClick={() => setFrage({ art: 'qr-ersetzen' })}>
                    Org-QR ersetzen …
                  </Button>
                }
              />
            )}
            <Liste dataSource={beantragt} renderItem={(g) => antrag(g, 'beantragt')} />
          </Stapel>
        </Paneel>
      )}
      {freigeschaltet.length > 0 && (
        <Paneel titel="Freigeschaltet" meta={paneelZahl(freigeschaltet.length)}>
          <KatalogTabelle
            rowKey="id"
            dataSource={freigeschaltet}
            columns={spalten}
            mehrzahl="Geräten"
            zeilenMenue={zeilenMenue}
          />
        </Paneel>
      )}
      {gesperrt.length > 0 && (
        <Paneel titel="Gesperrt" meta={paneelZahl(gesperrt.length)} koerperPolster>
          <Liste dataSource={gesperrt} renderItem={(g) => antrag(g, 'gesperrt')} />
        </Paneel>
      )}
    </Stapel>
  );

  return (
    <AdminPage
      titel="Helfergeräte"
      beschreibung={
        darf && abfrage.data ? (
          <>
            <Zahl>{freigeschaltet.length}</Zahl> freigeschaltet · <Zahl>{beantragt.length}</Zahl>{' '}
            beantragt · <Zahl>{gesperrt.length}</Zahl> gesperrt
          </>
        ) : undefined
      }
      hinweis={
        <SeitenHinweise
          fehler={aktion.error ?? qrErstellen.error ?? qrWiderrufen.error ?? null}
          fehlerTitel="Nicht gespeichert"
          fehlerFallback="Aktion fehlgeschlagen"
          rechteFehlt={!darf}
          rechteText={STAMMDATEN_RECHTE_TEXT}
        />
      }
    >
      {!darf ? null : abfrage.isError || angehaltenOhneStand(abfrage) ? (
        <SeitenFehler
          text="Helfergeräte konnten nicht geladen werden"
          ursache={abfrage.error}
          onWiederholen={() => void abfrage.refetch()}
        />
      ) : abfrage.isLoading ? (
        <SeitenSkeleton />
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: istSchmal ? 'minmax(0, 1fr)' : '340px minmax(0, 1fr)',
            gap: token.margin,
            alignItems: 'start',
          }}
        >
          <Stapel abstand="md">
            {qrFeld}
            <HelferGruppenPaneel abfrage={gruppenQ} />
          </Stapel>
          {listen}
        </div>
      )}

      <Modal
        open={frage != null}
        title={frageTitel}
        // Der Knopf nennt die Handlung, nie nur „Ja“ oder „OK“.
        okText={frage ? FRAGE_TEXT[frage.art].ok : ''}
        cancelText="Abbrechen"
        okButtonProps={{ danger: frage?.art !== 'qr-ersetzen', loading: frageLaeuft }}
        onOk={bestaetigen}
        onCancel={() => setFrage(null)}
        destroyOnHidden
      >
        {frage && <Textstufe als="p">{FRAGE_TEXT[frage.art].folge}</Textstufe>}
      </Modal>

      <Modal
        open={gruppenFuer != null}
        mask={{ closable: false }}
        title={
          gruppenFuer
            ? gruppenFuer.freischalten
              ? `${gruppenFuer.geraet.name} freischalten`
              : `Gruppen von ${gruppenFuer.geraet.name}`
            : ''
        }
        okText={gruppenFuer?.freischalten ? 'Freischalten' : 'Speichern'}
        cancelText="Abbrechen"
        okButtonProps={{ loading: gruppenSpeichern.isPending }}
        onOk={() => gruppenFuer && gruppenSpeichern.mutate(gruppenFuer)}
        onCancel={() => {
          setGruppenFuer(null);
          gruppenSpeichern.reset();
        }}
        destroyOnHidden
      >
        {gruppenFuer && (
          <Stapel abstand="md">
            {(gruppenQ.data ?? []).length === 0 ? (
              <Textstufe als="p" ton="schwach">
                Noch keine Gruppen. Gruppen entstehen im Paneel „Gruppen“.
              </Textstufe>
            ) : (
              <Checkbox.Group
                aria-label="Gruppen"
                value={gruppenFuer.ids}
                onChange={(ids) => setGruppenFuer({ ...gruppenFuer, ids: ids as number[] })}
              >
                <Stapel abstand="xs">
                  {(gruppenQ.data ?? []).map((x) => (
                    <Checkbox key={x.id} value={x.id}>
                      {x.name}
                    </Checkbox>
                  ))}
                </Stapel>
              </Checkbox.Group>
            )}
            {gruppenFuer.ids.length === 0 && (
              <Alert type="info" showIcon title="Ohne Gruppe wird das Gerät nie alarmiert." />
            )}
            <SpeicherFehler fehler={gruppenSpeichern.error} />
          </Stapel>
        )}
      </Modal>

      <Modal
        open={druckOffen && neuerQr != null}
        title="Helfergeräte anmelden"
        footer={
          <Knopfreihe fuss>
            <DruckKnopf ohneOrganisation />
            <Button type="primary" onClick={() => setDruckOffen(false)}>
              Fertig
            </Button>
          </Knopfreihe>
        }
        onCancel={() => setDruckOffen(false)}
        destroyOnHidden
      >
        {neuerQr && adresse && (
          // Druckwurzel (`frontend/src/druck/AGENTS.md`): nur solange der Code bekannt ist.
          <div
            data-lfh="druckwurzel"
            className="helfer-einladung-print-root"
            data-testid="org-qr-blatt"
          >
            <Stapel abstand="sm">
              <Textstufe als="h2">Helfergeräte anmelden</Textstufe>
              <div style={qrGrund}>
                <QRCodeSVG value={adresse} size={200} marginSize={4} />
              </div>
              {vonHand}
            </Stapel>
          </div>
        )}
      </Modal>
    </AdminPage>
  );
}
