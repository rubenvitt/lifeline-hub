import { IconHochladen, IconMuelleimer, IconPosteingang, IconStift } from '../icons';
import { SeitenAnfang } from '../components/SeitenAnfang';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Breadcrumb, Button, Modal, Popconfirm, Typography } from 'antd';
import { isNichtGeladen } from '../api/abrufZustand';
import { einsatzKeys } from '../api/queryKeys';
import { ladeEinsatz } from '../api/einsaetze';
import { dokumentDownloadPfad, entferneDokument, listeDokumente } from '../api/dokumente';
import type { Dokument } from '../api/types';
import {
  darfImEinsatzErfassen,
  darfImEinsatzSchreiben,
  darfOriginalLaden,
} from '../einsatz/schreibrecht';
import { ladeDokumentEingang } from '../api/dokumentEingang';
import EingangFlaeche from '../dokumente/eingang/EingangFlaeche';
import InDenEingangModal from '../dokumente/eingang/InDenEingangModal';
import MeineEingaenge from '../dokumente/eingang/MeineEingaenge';
import QrAnzeige from '../dokumente/eingang/QrAnzeige';
import { isBildMime, originalPfad } from '../api/anhangFassung';
import { useAuth } from '../auth/AuthContext';
import Datensicht, {
  HERVORGEHOBEN,
  scrolleZurZeile,
  spaltenFuer,
  type Kartenplan,
} from '../components/Datensicht';
import { DeeplinkHinweis } from '../components/DeeplinkHinweis';
import { deeplinkStand, useQueryParamSelektion } from '../routing/useQueryParamSelektion';
import { SeitenFehler, SeitenStandVeraltet } from '../components/SeitenZustand';
import { SeitenHinweise } from '../components/SpeicherHinweis';
import EinsatzSeite from '../components/EinsatzSeite';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { formatGroesse } from '../karten/formatGroesse';
import { DOKUMENT_KATEGORIEN, DOKUMENT_KATEGORIE_REIHENFOLGE } from '../dokumente/kategorien';
import DokumentAblegenModal from '../dokumente/DokumentAblegenModal';
import DokumentBearbeitenModal from '../dokumente/DokumentBearbeitenModal';
import DownloadAnker from '../components/DownloadAnker';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { modulName } from '../einsatz/modulRegistry';
import { useLinkAuftrag } from '../routing/useLinkAuftrag';
import { useTrenner } from '../components/instrument/kette';
import Knopfreihe from '../components/instrument/Knopfreihe';
import Textstufe from '../components/instrument/Textstufe';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';

/**
 * Dokumentenablage eines Einsatzes (LFH-632), strukturgleich zu `SchaedenPage`.
 *
 * ── Der Titel ist ein nativer Download-Anker, in beiden Zweigen ──
 *
 * `titel.ziel` rendert einen react-router-`<Link>`, also eine Client-Navigation; ein Ziel unter
 * `/api/…/datei` liefe in den Router statt in den Download. `titel.ziel` bleibt deshalb ungesetzt.
 *
 * Ohne `ziel` nimmt der Kartenzweig den Titel aus demselben Spalten-`render` wie die Tabelle
 * (`zelle(titelSpalte, …)` in `Datensicht`). Deshalb trägt das `render` der Titelspalte den echten
 * `<a href download>` — Lesende und Schreibende bekommen den Download in Tabelle und Karte. Die
 * Regel „trägt `titel.ziel` einen Wert, darf das `render` keinen Anker erzeugen" greift nicht: es
 * gibt keinen zweiten Link. Ein `onZeileKlick` gibt es nicht; eine Zeile, deren Klick eine Datei
 * zieht, wäre eine Überraschung.
 *
 * Der Anker trägt die Höhe aus `controlHeight` selbst (`components/DownloadAnker`): ein
 * Inline-`<a>` erbt keine Steuerhöhe.
 *
 * ── Bearbeiten und Entfernen ──
 *
 * Zwei ändernde Zeilenaktionen, also noch keine Bündelung (sie greift ab drei, LFH-365). In der
 * Tabelle stehen „Bearbeiten“ (neutral) und „Entfernen“ (rot) in `<Space size="middle">` — Rot
 * steht nicht bündig neben Neutralem. „Bearbeiten“ öffnet `DokumentBearbeitenModal` (LFH-656):
 * Titel, Kategorie und Bezug, die Datei bleibt.
 *
 * Entfernen ist für die Oberfläche unumkehrbar (kein Wiederherstellen-Weg), deshalb Rückfrage mit
 * rotem OK-Knopf. Der Kartenplan kennt genau eine Primäraktion: das ist „Bearbeiten“ (häufiger,
 * umkehrbar); „Entfernen“ steht als Gefahr-Eintrag in `weitere`. Dessen Rückfrage ist ein
 * `<Modal>` auf Seitenebene, außerhalb der Zeilen-`map` (Bündelungsregel), nicht ein
 * `Popconfirm` im Menü. `zugaenglicherName` trägt je Aktion den Titel, damit n Karten nicht n
 * gleichnamige Knöpfe liefern.
 *
 * Zwischen Bestätigung und Serverantwort (LFH-654, Prüfliste LFH-632 Zeile 1 · 3) bleibt die Zeile
 * stehen: ihr Entfernen-Auslöser lädt — in der Tabelle der Mülleimer, in der Karte der Menü-Knopf
 * (`WeitereAktionen.laeuft`) —, und neben dem Titel steht „wird entfernt“ als Text — NEBEN dem
 * Anker, damit sein zugänglicher Name gleich bleibt. Kein optimistisches Ausblenden: die Zeilen
 * darunter rückten unter dem Zeiger weg (Kriterium 12). Die Menge `entferntGerade` räumt erst,
 * wenn die Liste nach dem Erfolg neu geladen ist (`onSuccess` wartet auf die Invalidierung), sonst
 * stünde die Zeile kurz ohne Zusatz da.
 */

const rechteText = (einsatz: Parameters<typeof einsatzRechteGrund>[0]) =>
  einsatzRechteGrund(einsatz, 'dokumente');

/** Grund, warum „QR-Code für Externe“ gesperrt ist (Spec LLH-2292, „TLS-Bereitschaft“). */
export const OHNE_HTTPS =
  'Dieser Server ist nicht über HTTPS erreichbar; Externe könnten ihre Dateien unverschlüsselt senden.';

/** Derselbe Grund in wenigen Wörtern, sichtbar neben dem gesperrten Knopf. */
export const OHNE_HTTPS_KURZ = 'nur über HTTPS';

/** EIN Folgesatz vor dem unumkehrbaren Schritt (LFH-1078). */
const ENTFERNEN_TEXT = 'ETB-Nachweis bleibt.';

function bezugText(d: Dokument): string | null {
  return (
    d.bezug_abschnitt_name ??
    d.bezug_einheit_name ??
    (d.bezug_etb_lfd_nr != null ? `ETB ${d.bezug_etb_lfd_nr}` : null)
  );
}

/**
 * Das eine Spaltenregister (Bauform `SchaedenPage`). Funktion von `einsatzId` (Download-Pfad) und
 * Schreibrecht (Aktionsspalte), durch `spaltenFuer<Dokument>()` geführt, nie annotiert — sonst
 * weitete sich `K` auf `string` und der Kartenplan nähme Tippfehler an.
 *
 * Der Titel fließt (`mindestBreite`, LFH-523), alle übrigen Spalten tragen eine Zahlbreite: so
 * bricht ein langer Titel samt „Original (mit Standort)“ um, und die Aktionen stehen auf dem
 * Fükw-Schirm (1440 px) ohne Querscrollen im Bild (LFH-1149). Wer eine Breite ändert, misst neu
 * (`e2e/gate1-ueberlauf.spec.ts`, „Tabellen am Führungsarbeitsplatz“).
 */
const dokumentSpalten = (
  einsatzId: number,
  darfSchreiben: boolean,
  onBearbeiten: (d: Dokument) => void,
  onEntfernen: (d: Dokument) => void,
  entferntGerade: ReadonlySet<number>,
  darfOriginal: boolean,
  trenner: string,
) =>
  spaltenFuer<Dokument>()([
    {
      title: 'Titel',
      key: 'titel',
      immerSichtbar: true,
      mindestBreite: 220,
      sortWert: (d) => d.titel,
      suchText: (d) => `${d.titel} ${d.dateiname}`,
      render: (_, d) => {
        const anker = (
          <DownloadAnker
            href={dokumentDownloadPfad(einsatzId, d.id)}
            dateiname={d.dateiname}
            text={d.titel}
            originalHref={
              darfOriginal && isBildMime(d.mime)
                ? originalPfad(dokumentDownloadPfad(einsatzId, d.id))
                : undefined
            }
            originalKennung={`${d.dateiname}, Dokument ${d.titel}`}
            mime={d.mime}
            vorschauKennung={`Dokument ${d.titel}`}
          />
        );
        return entferntGerade.has(d.id) ? (
          <span>
            {anker}
            <span>{trenner}wird entfernt</span>
          </span>
        ) : (
          anker
        );
      },
    },
    {
      title: 'Kategorie',
      key: 'kategorie',
      width: 120,
      sortWert: (d) => DOKUMENT_KATEGORIE_REIHENFOLGE.indexOf(d.kategorie),
      filter: {
        werte: DOKUMENT_KATEGORIE_REIHENFOLGE.map((k) => ({
          text: DOKUMENT_KATEGORIEN[k].label,
          value: k,
        })),
        trifft: (d, wert) => d.kategorie === wert,
      },
      render: (_, d) => DOKUMENT_KATEGORIEN[d.kategorie].label,
    },
    {
      title: 'Bezug',
      key: 'bezug',
      width: 130,
      abBreite: 'lg',
      sortWert: (d) => bezugText(d),
      suchText: (d) => bezugText(d),
      filter: {
        werte: [
          { text: 'mit Bezug', value: 'mit' },
          { text: 'ohne Bezug', value: 'ohne' },
        ],
        trifft: (d, wert) => (bezugText(d) != null) === (wert === 'mit'),
      },
      render: (_, d) => bezugText(d) ?? <Typography.Text type="secondary">—</Typography.Text>,
    },
    {
      title: 'Datei',
      key: 'datei',
      // 264 statt 290 seit der 90-px-Rail (LLH-2279): bei 1440 px lief die Tabelle mit Aktionen
      // sonst 10 px über (`e2e/gate1-ueberlauf.spec.ts`, „Dokumente ohne Tabellenüberlauf“).
      width: 264,
      abBreite: 'xl',
      sortWert: (d) => d.groesse,
      render: (_, d) => `${d.dateiname}${trenner}${formatGroesse(d.groesse)}`,
    },
    {
      title: 'Abgelegt',
      key: 'abgelegt',
      width: 225,
      sortWert: (d) => d.abgelegt_at,
      suchText: (d) => d.abgelegt_von_name,
      render: (_, d) => (
        <span>
          {d.abgelegt_von_name ?? '—'}
          {trenner}
          <ZeitAnzeige wert={d.abgelegt_at} />
        </span>
      ),
    },
    ...(darfSchreiben
      ? [
          {
            title: 'Aktionen',
            key: 'aktionen' as const,
            width: 100,
            immerSichtbar: true,
            render: (_: unknown, d: Dokument) => (
              <Knopfreihe umbruch={false}>
                <Button
                  type="text"
                  icon={<IconStift />}
                  aria-label={`Dokument ${d.titel} bearbeiten`}
                  onClick={() => onBearbeiten(d)}
                />
                <Popconfirm
                  title="Dokument entfernen?"
                  description={ENTFERNEN_TEXT}
                  okText="Entfernen"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => onEntfernen(d)}
                  disabled={entferntGerade.has(d.id)}
                >
                  <Button
                    danger
                    type="text"
                    icon={<IconMuelleimer />}
                    loading={entferntGerade.has(d.id)}
                    aria-label={`Dokument ${d.titel} entfernen`}
                  />
                </Popconfirm>
              </Knopfreihe>
            ),
          },
        ]
      : []),
  ]);

type DokumentSpaltenKey = ReturnType<typeof dokumentSpalten>[number]['key'];

const dokumentKarte = (
  darfSchreiben: boolean,
  onBearbeiten: (d: Dokument) => void,
  onEntfernenWahl: (d: Dokument) => void,
  entferntGerade: ReadonlySet<number>,
): Kartenplan<Dokument, DokumentSpaltenKey> => ({
  art: 'plan',
  // KEIN `ziel` — siehe Dateikopf: der Download-Anker kommt aus dem Spalten-`render`.
  titel: { spalte: 'titel' },
  status: (d) => ({ rolle: 'neutral', label: DOKUMENT_KATEGORIEN[d.kategorie].label }),
  sekundaer: ['bezug', 'datei', 'abgelegt'],
  aktion: darfSchreiben
    ? {
        etikett: 'Bearbeiten',
        zugaenglicherName: (d) => `Dokument ${d.titel} bearbeiten`,
        onKlick: onBearbeiten,
      }
    : undefined,
  // Ohne Schreibrecht liefert `eintraege` nichts — dann gibt es keinen Auslöser (Datensicht).
  weitere: {
    eintraege: () =>
      darfSchreiben ? [{ key: 'entfernen', label: 'Entfernen', gefahr: true }] : [],
    zugaenglicherName: (d) => `Aktionen zu Dokument ${d.titel}`,
    onWahl: (_key, d) => onEntfernenWahl(d),
    laeuft: (d) => entferntGerade.has(d.id),
  },
});

export default function DokumentePage() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const { benutzer } = useAuth();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const neuAuftrag = useLinkAuftrag();
  const [ablegenOffen, setAblegenOffen] = useState(false);
  const [entferntGerade, setEntferntGerade] = useState<ReadonlySet<number>>(() => new Set());
  const [inBearbeitung, setInBearbeitung] = useState<Dokument | null>(null);
  /** Rückfrage „Entfernen“ aus dem Kartenmenü (die Tabelle fragt per `Popconfirm`). */
  const [zuEntfernen, setZuEntfernen] = useState<Dokument | null>(null);
  const [inDenEingangOffen, setInDenEingangOffen] = useState(false);
  const [qrOffen, setQrOffen] = useState(false);

  // Live gehalten über den Einsatz-Stream (`dokument`-Ereignis → 'einsatz-dokumente').
  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const dokumenteQuery = useQuery({
    queryKey: einsatzKeys.dokumente(einsatzId),
    queryFn: () => listeDokumente(einsatzId),
  });
  // Dokumenten-Eingang (LLH-2292): Führung sichtet alle, Mitarbeit sieht ihre eigenen. Der
  // Beobachter bekäme 403 und fragt nicht.
  const darfErfassenRoh = darfImEinsatzErfassen(einsatzQuery.data, 'dokumente');
  const eingangQuery = useQuery({
    queryKey: einsatzKeys.dokumentEingang(einsatzId),
    queryFn: () => ladeDokumentEingang(einsatzId),
    enabled: darfErfassenRoh,
  });

  /*
   * `?dokument=<id>` ist Zeilenmarke (LLH-2459, Sprung aus der Sektion „Speicher“): das Dokument
   * wird hervorgehoben und ins Bild gerollt. Gibt es es nicht (mehr), steht über der Liste die
   * Hinweisleiste (LLH-1827), geprüft gegen den frischen Stand.
   */
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const deeplinkHinweis = useQueryParamSelektion(
    'dokument',
    deeplinkStand([dokumenteQuery]),
    (did) => {
      if (!(dokumenteQuery.data ?? []).some((d) => d.id === did)) return false;
      setHighlightId(did);
    },
  );
  useEffect(() => {
    if (highlightId == null) return;
    scrolleZurZeile(highlightId);
  }, [highlightId]);

  const entfernenMutation = useMutation({
    mutationFn: (dokumentId: number) => entferneDokument(einsatzId, dokumentId),
    // Optionsebene statt Aufruf-Rückruf: bei zwei laufenden Löschungen räumt jede ihre eigene ID.
    onMutate: (dokumentId) => setEntferntGerade((alt) => new Set(alt).add(dokumentId)),
    onSettled: (_daten, _fehler, dokumentId) =>
      setEntferntGerade((alt) => {
        const neu = new Set(alt);
        neu.delete(dokumentId);
        return neu;
      }),
    onSuccess: async () => {
      message.success('Dokument entfernt');
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
      await qc.invalidateQueries({ queryKey: einsatzKeys.dokumente(einsatzId) });
    },
  });
  const { mutate: entfernen } = entfernenMutation;

  const darfSchreibenRoh = darfImEinsatzSchreiben(einsatzQuery.data, 'dokumente');
  const darfOriginal = darfOriginalLaden(einsatzQuery.data, benutzer);
  const trenner = useTrenner();
  const spalten = useMemo(
    () =>
      dokumentSpalten(
        einsatzId,
        darfSchreibenRoh,
        setInBearbeitung,
        (d) => entfernen(d.id),
        entferntGerade,
        darfOriginal,
        trenner,
      ),
    [einsatzId, darfSchreibenRoh, entfernen, entferntGerade, darfOriginal, trenner],
  );
  const karte = useMemo(
    () => dokumentKarte(darfSchreibenRoh, setInBearbeitung, setZuEntfernen, entferntGerade),
    [darfSchreibenRoh, entferntGerade],
  );

  // Schnellaktion: ?neu=1 öffnet den Dialog (Command-Palette). Param immer löschen, Dialog nur mit
  // Schreibrecht. Einmal je Verlaufseintrag (`useLinkAuftrag`, LLH-1558), geräumt aus einer Kopie
  // statt der Instanz, die Render und andere Effekte lesen.
  useEffect(() => {
    if (searchParams.get('neu') !== '1') return;
    if (neuAuftrag.verbraucht()) return;
    if (einsatzQuery.isLoading) return;
    if (darfSchreibenRoh) setAblegenOffen(true);
    neuAuftrag.raeume('neu');
  }, [searchParams, neuAuftrag, einsatzQuery.isLoading, darfSchreibenRoh]);

  // Seitenzustand — nur `einsatzQuery`: ohne Einsatz gibt es keinen Rahmen.
  if (einsatzQuery.isLoading) {
    return <ModulGerippeSeite modulKey="dokumente" />;
  }
  if (!einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        ursache={einsatzQuery.error}
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }
  const einsatz = einsatzQuery.data;
  const darfSchreiben = darfImEinsatzSchreiben(einsatz, 'dokumente');
  // Mitarbeit legt in den Eingang statt in die Dokumente.
  const legtInDenEingang = !darfSchreiben && darfImEinsatzErfassen(einsatz, 'dokumente');
  const eingaenge = eingangQuery.data?.items ?? [];
  const offeneEingaenge = eingaenge.filter((e) => e.status === 'open');
  const qrBereit = eingangQuery.data?.qr_ready === true;

  // Listenzustand — an der Stelle der Liste, gemessen an der Vollmenge.
  const alle = dokumenteQuery.data ?? [];
  // Ohne Netz angehalten und ohne Stand: nicht geladen, nicht leer (LLH-2376).
  const listeGescheitert = isNichtGeladen(dokumenteQuery);
  const standVeraltet = dokumenteQuery.isError && !listeGescheitert;

  /*
   * Startfläche der leeren Ablage (LLH-2640, Variante A): ablegen oder Externe über den QR-Eingang
   * schicken lassen. Der QR-Weg steht nur, wenn der Server ihn trägt (HTTPS); sonst nennt der
   * Kopfknopf den Grund. Was im Eingang liegt, zeigt die Fläche „Eingang“ darüber. Mitarbeit legt
   * nur in den Eingang und behält den Leertext: ihr Weg füllt diese Liste nicht.
   */
  const anfang = !legtInDenEingang && (
    <SeitenAnfang
      titel="Noch keine Dokumente abgelegt"
      gesperrt={darfSchreiben ? null : rechteText(einsatz.status)}
      einstiege={[
        { label: 'Datei ablegen', icon: IconHochladen, onClick: () => setAblegenOffen(true) },
        ...(darfSchreiben && qrBereit
          ? [{ label: 'QR-Eingang öffnen', icon: IconPosteingang, onClick: () => setQrOffen(true) }]
          : []),
      ]}
    />
  );

  return (
    <EinsatzSeite
      dataUpdatedAt={dokumenteQuery.dataUpdatedAt}
      // Leer steht keine Null: die Startfläche sagt, dass nichts abgelegt ist (LLH-2640).
      meta={
        dokumenteQuery.isSuccess && alle.length > 0
          ? `${alle.length} ${alle.length === 1 ? 'Dokument' : 'Dokumente'}`
          : undefined
      }
      titel={modulName('dokumente')}
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: einsatz.bezeichnung },
            { title: modulName('dokumente') },
          ]}
        />
      }
      // Gesperrt statt fehlend: der Rechte-Hinweis darüber nennt den Grund.
      aktionen={
        !legtInDenEingang &&
        darfSchreiben && (
          <>
            {eingangQuery.isSuccess && !qrBereit && (
              // Der Grund steht sichtbar am Knopf, nicht nur im Tooltip (Touch, LFH-1078).
              <Textstufe stufe="meta" ton="gedaempft" title={OHNE_HTTPS}>
                {OHNE_HTTPS_KURZ}
              </Textstufe>
            )}
            <Button
              disabled={!qrBereit}
              title={eingangQuery.isSuccess && !qrBereit ? OHNE_HTTPS : undefined}
              onClick={() => setQrOffen(true)}
            >
              QR-Code für Externe
            </Button>
          </>
        )
      }
      haupt={
        legtInDenEingang ? (
          <Button type="primary" onClick={() => setInDenEingangOffen(true)}>
            In den Eingang legen
          </Button>
        ) : (
          <Button type="primary" disabled={!darfSchreiben} onClick={() => setAblegenOffen(true)}>
            Dokument ablegen
          </Button>
        )
      }
      isHauptImKopf={!darfSchreiben && !legtInDenEingang}
      neueZeile={darfSchreiben ? () => setAblegenOffen(true) : undefined}
      hinweis={
        <SeitenHinweise
          fehler={entfernenMutation.error}
          fehlerTitel="Nicht entfernt"
          rechteFehlt={!darfSchreiben && !legtInDenEingang}
          rechteText={rechteText(einsatz.status)}
        />
      }
    >
      {listeGescheitert ? (
        <SeitenFehler
          text="Dokumente konnten nicht geladen werden"
          ursache={dokumenteQuery.error}
          onWiederholen={() => void dokumenteQuery.refetch()}
        />
      ) : (
        <>
          <DeeplinkHinweis lage={deeplinkHinweis} sache="Dokument" />
          {darfSchreiben && <EingangFlaeche einsatzId={einsatzId} eingaenge={offeneEingaenge} />}
          {legtInDenEingang && <MeineEingaenge eingaenge={eingaenge} />}
          {standVeraltet && (
            <SeitenStandVeraltet
              deckt={[einsatzKeys.dokumente(einsatzId)]}
              onWiederholen={() => void dokumenteQuery.refetch()}
            />
          )}
          <Datensicht
            bezeichnung="Dokumente"
            form="auto"
            spalten={spalten}
            daten={alle}
            zeilenSchluessel={(d) => d.id}
            ladend={dokumenteQuery.isLoading}
            leerText="Noch keine Dokumente abgelegt"
            anfang={anfang}
            suche={{ platzhalter: 'Titel, Dateiname, Verfasser' }}
            standardSortierung={{ spalte: 'abgelegt', richtung: 'ab' }}
            karte={karte}
            zeilenKlasse={(d) => (d.id === highlightId ? HERVORGEHOBEN : undefined)}
          />
        </>
      )}

      <DokumentAblegenModal
        einsatzId={einsatzId}
        offen={ablegenOffen}
        onSchliessen={() => setAblegenOffen(false)}
      />
      {legtInDenEingang && (
        <InDenEingangModal
          einsatzId={einsatzId}
          offen={inDenEingangOffen}
          onSchliessen={() => setInDenEingangOffen(false)}
        />
      )}
      {qrOffen && darfSchreiben && (
        <QrAnzeige
          einsatzId={einsatzId}
          einsatzName={einsatz.bezeichnung}
          eingaenge={eingaenge}
          onSchliessen={() => setQrOffen(false)}
        />
      )}
      <DokumentBearbeitenModal
        einsatzId={einsatzId}
        dokument={darfSchreiben ? inBearbeitung : null}
        onSchliessen={() => setInBearbeitung(null)}
      />
      <Modal
        open={zuEntfernen !== null}
        title="Dokument entfernen?"
        okText="Entfernen"
        okButtonProps={{ danger: true }}
        onOk={() => {
          if (zuEntfernen) entfernen(zuEntfernen.id);
          setZuEntfernen(null);
        }}
        onCancel={() => setZuEntfernen(null)}
      >
        {zuEntfernen && `„${zuEntfernen.titel}“: ${ENTFERNEN_TEXT}`}
      </Modal>
    </EinsatzSeite>
  );
}
