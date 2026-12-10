import { useId, useMemo, useState, type ReactNode } from 'react';
import { App, Button, Space, Typography } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  bucheMaterialBewegung,
  setzeMaterialStatus,
  type MaterialBewegungEingabe,
} from '../api/einsatzMaterial';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzMaterial, MaterialStatus } from '../api/types';
import { FELD_KLASSE, Stapel, monoStil, schriftStil, useRollen } from '../components/instrument';
import type { WeitereAktionen } from '../components/Datensicht';
import { KennungsLink } from '../components/kennungsLink';
import { MODUL_MATERIAL_GESPERRT } from '../components/nurAnsicht';
import { Select } from '../components/Select';
import { SpeicherFehler, ZeilenFehler } from '../components/SpeicherHinweis';
import { sprungGesperrtText } from '../components/Sprung';
import StatusWahl from '../components/StatusWahl';
import { useZeilenMenueKontext } from '../components/useDatensatzKontextMenue';
import { useHoldGeloest } from '../components/useHoldGeloest';
import { ZeilenMenueAusloeser } from '../components/ZeilenMenueAusloeser';
import { useZeilenFehler } from '../components/useZeilenFehler';
import { modulName } from '../einsatz/modulRegistry';
import { schliesseRueckgaengig, zeigeRueckgaengig } from '../kommunikation/rueckgaengig';
import { useSprungSperre } from '../einsatz/useSprungSperre';
import { materialPfad } from '../routing/deeplinks';
import MaterialAdhocDialog from './MaterialAdhocDialog';
import MaterialAusgabeModal from './MaterialAusgabeModal';
import MaterialHierherModal from './MaterialHierherModal';
import { useMaterialOrtKontext } from './MaterialOrtAngabe';
import {
  buildZuordnenOptions,
  zuordnenLeerText,
  type OrtPosten,
  type ZuordnenPosten,
} from './materialOrtWahl';
import {
  hoechsteTeilmenge,
  materialDarstellung,
  materialStatusWahl,
  mengeText,
  ORT_FELD,
  ortText,
  ortVon,
  ZUGEORDNET,
  type MaterialOrtRef,
} from './materialPosten';
import { materialKopfzahl } from './materialVerdichtungKern';
import { useMaterialOrt } from './useMaterialOrt';
import { useMaterialStatusQuittung } from './useStatusQuittung';
import { mittelZeile, useMittelMarke } from './arbeitsplatz/mittelMarke';

/**
 * Material an EINEM Ort — Einheit, Fahrzeug, UHS oder Bereitstellungsraum — mit EINEM Baustein
 * (LLH-1225, design.md D8, Spec `material-am-ort`). Die Posten kommen aus der Quelle des
 * Aufrufers (Einheit-DTO, UHS-Detail, Materialliste), normiert auf {@link MaterialAmOrtPosten}.
 *
 * - Zeile: Bezeichnung, Kategorie gedämpft, Menge („30 von 50 übrig“, `mengeText`), Status über
 *   `materialDarstellung`. Die Statusanzeige ist der Auslöser der Statuswahl (LLH-1133,
 *   `StatusWahl`, derselbe Schreibweg `setzeMaterialStatus` und dieselben Einträge wie die
 *   Materialliste); eine Ablehnung steht an der Zeile. Bei Verbrauchsgut mit Rest „Ausgeben“
 *   (derselbe Dialog wie die Materialliste), rechts das Lösen in Rot mit Abstand und ohne
 *   Rückfrage (LFH-363: die gelöste Zuordnung ist umkehrbar, über die Auswahl darunter und über
 *   „Rückgängig“ im Hinweis). Die gelöste Zeile hält ihre Stelle als „Gelöst“, bis die Bedienung
 *   den Baustein verlassen hat ({@link useHoldGeloest}, LLH-1254).
 * - Kopfzahl „n Posten · k Ausfall“ aus der einen Material-Zählung; ohne Zeile nur der Leertext.
 * - „Material zuordnen …“: wählen schreibt, Gruppen „Ohne Ort“ und „An anderem Ort“
 *   ({@link buildZuordnenOptions}). Ein aufteilbares Verbrauchsgut fragt zuerst die Menge
 *   ({@link MaterialHierherModal}, vorbelegt mit der ganzen Menge; t1hvaqzu, design.md D6): die
 *   ganze Menge holt den Posten, eine kleinere teilt ihn auf und setzt den Teil hierher. Zuordnen,
 *   Teilmenge und Lösen laufen über den EINEN Schreibweg ({@link useMaterialOrt}, Recht Material,
 *   nie die Route eines Zielmoduls).
 * - „Material erfassen“ (LLH-1133 D4): Ad-hoc-Material ohne Stamm mit diesem Ort in EINEM
 *   Request, im geteilten Dialog der Materialliste ({@link MaterialAdhocDialog}).
 * - Ein beendeter Ort sperrt nur das Zuordnen, Erfassen und Ausgeben, mit Kurzgrund daneben;
 *   Lösen und Status bleiben (LLH-1224 D13): sie ändern den Posten, nicht den Ort.
 * - Rechte (D9): bedienen nur mit Schreibrecht UND Freigabe Material. Ohne Freigabe zeigt der
 *   Baustein die Posten und die Auswahl gesperrt mit „Modul Material gesperrt“; ohne Schreibrecht
 *   (auch am Gerät) nur die Posten.
 * - Posten unbekannt (`posten={null}`, LLH-2415): Fahrzeug und BR haben kein eigenes Material im
 *   DTO, ohne Freigabe fehlt ihnen die Quelle. Der Baustein steht trotzdem da (M16, „Fehlende
 *   Berechtigung wird benannt“): statt Leertext und Kopfzahl der Grund, einmal — mit Schreibrecht
 *   neben der gesperrten Auswahl, sonst allein. Ein „Keine Beladung“ behauptete einen Leerstand.
 */

/** Ein Posten am Ort, wie ihn jede Quelle liefern kann (das Einheit-DTO trägt keine Kategorie). */
export type MaterialAmOrtPosten = Pick<
  EinsatzMaterial,
  'id' | 'bezeichnung' | 'menge' | 'ausgegeben' | 'art' | 'status'
> & { kategorie?: string | null };

export interface MaterialAmOrtProps {
  einsatzId: number;
  ort: MaterialOrtRef;
  /** `null`: die Posten sind unbekannt (keine Quelle ohne Freigabe Material, LLH-2415). */
  posten: readonly MaterialAmOrtPosten[] | null;
  /** Die Materialliste als Angebot der Auswahl; nur mit Freigabe Material abgefragt. */
  angebot?: { data: readonly ZuordnenPosten[] | undefined; isError: boolean };
  /** Schreibrecht im Einsatz, an einem Gerät `false`. */
  darfSchreiben: boolean;
  /** Freigabe des Moduls Material. */
  materialFrei: boolean;
  /** Wortlaut des Lösens je Ort: „Aus Einheit lösen“, „Vom Fahrzeug lösen“, „Lösen“. */
  loesenText: string;
  /** Kurzgrund eines beendeten Orts („UHS aufgelöst“); sperrt Zuordnen und Ausgeben. */
  sperrgrund?: string | null;
  /** Überschrift über den Zeilen („Beladung“); ohne sie steht nur die Kopfzahl. */
  titel?: string;
  /** Die Kopfzahl im Baustein; aus, wenn der Rahmen sie trägt (Meta des Paneels). */
  kopfzahl?: boolean;
  leerText?: string;
  /**
   * Eine Handlung je Zeile ohne Schreibrecht, etwa „Weitergeben“ am BR-Gerät (LLH-2537); fehlt
   * sie oder gibt `null`, bleibt die Zeile ohne Bedienung.
   */
  zeilenAktion?: (p: MaterialAmOrtPosten) => ReactNode;
}

/** Zugänglicher Name des Lösens mit der Bezeichnung: „Trage vom Fahrzeug lösen“. */
function loesenName(bezeichnung: string, loesenText: string): string {
  return `${bezeichnung} ${loesenText.charAt(0).toLowerCase()}${loesenText.slice(1)}`;
}

/**
 * Die Auswahl füllt ihre Zeile bis zur Feldstufe `mittel` (schmal die ganze Breite), ein Grund
 * daneben bricht darunter. Ihre Einträge brechen um statt abzuschneiden: der Ort steht am Ende des Etiketts
 * („Wolldecke · 30 von 50 übrig · Staffel A“) und unterscheidet gleichnamige Posten
 * (Prüfliste Teil II).
 */
const AUSWAHL_HUELLE = {
  flex: '1 1 240px',
  maxWidth: 'var(--lfh-feld-mittel)',
  minWidth: 0,
} as const;
const wrapLabel = (o: { label?: ReactNode }) => (
  <span style={{ whiteSpace: 'normal' }}>{o.label}</span>
);

/** Die Marke „Gelöst“: gedämpft, ohne Fläche und Rand, kein Bedienziel mehr. */
const geloestStyle = (farbe: string) =>
  ({
    color: farbe,
    background: 'transparent',
    borderColor: 'transparent',
    boxShadow: 'none',
    cursor: 'default',
  }) as const;

export default function MaterialAmOrt({
  einsatzId,
  ort,
  posten: postenQuelle,
  angebot,
  darfSchreiben,
  materialFrei,
  loesenText,
  sperrgrund = null,
  titel,
  kopfzahl = true,
  leerText = 'Kein Material',
  zeilenAktion,
}: MaterialAmOrtProps) {
  // Markiertes Mittel im Arbeitsplatz der Einheit (`?mittel=`, LLH-2559); sonst nie gesetzt.
  const markiert = useMittelMarke();
  const qc = useQueryClient();
  const { message } = App.useApp();
  const { token, rollen } = useRollen();
  const { setOrt, teileAufNach } = useMaterialOrt(einsatzId);
  const grundId = useId();
  const isBedienbar = darfSchreiben && materialFrei;
  const isPostenUnbekannt = postenQuelle == null;
  const posten = useMemo(() => postenQuelle ?? [], [postenQuelle]);

  /** Der Posten mit dem Ort-Feld dieses Orts: daraus baut `setOrt` das Lösen. */
  const amOrt = (id: number): OrtPosten => ({
    id,
    einheit_id: null,
    einsatz_fahrzeug_id: null,
    uhs_id: null,
    br_id: null,
    [ORT_FELD[ort.art]]: ort.id,
  });

  const zeilen = useZeilenFehler<number>();
  const halten = useHoldGeloest(posten, `${einsatzId}:${ort.art}:${ort.id}`);
  const zuordnenFehler = useZeilenFehler<'zuordnen'>();
  // Was gerade gelöst wird, je Posten: die Rückmeldung steht am Knopf vor der Antwort.
  const [loesend, setLoesend] = useState<ReadonlySet<number>>(() => new Set());
  const mark = (id: number, an: boolean) =>
    setLoesend((alt) => {
      const neu = new Set(alt);
      if (an) neu.add(id);
      else neu.delete(id);
      return neu;
    });

  const loesen = useMutation({
    mutationFn: (p: MaterialAmOrtPosten) => setOrt(amOrt(p.id), null),
    onMutate: (p) => {
      zeilen.beginne(p.id);
      mark(p.id, true);
    },
    onSuccess: (_d, p) => {
      halten.add(p);
      // An einem beendeten Ort lehnt der Server das Wieder-Zuordnen sicher ab: dort kein Rückweg
      // (`kommunikation/rueckgaengig.tsx`, „Nur dort zeigen, wo der Server einen Rückweg hat“).
      if (sperrgrund) void message.success(`${p.bezeichnung} gelöst`);
      else zeigeRueckgaengig(message, `${p.bezeichnung} gelöst`, () => rueckgaengig.mutate(p));
    },
    onError: (e, p) => zeilen.melde(p.id, e, 'Lösen fehlgeschlagen'),
    onSettled: (_d, _e, p) => mark(p.id, false),
  });
  // „Rückgängig“ ordnet über den einen Schreibweg wieder diesem Ort zu (design.md D5), aber nur,
  // wenn der Posten nicht inzwischen woanders liegt (LLH-1924). Der Grund einer Ablehnung steht
  // über dem Block, nicht an der Zeile: der Platzhalter fiele mit ihm weg.
  const rueckgaengig = useMutation({
    mutationFn: (p: MaterialAmOrtPosten) =>
      setOrt(
        { id: p.id, einheit_id: null, einsatz_fahrzeug_id: null, uhs_id: null, br_id: null },
        ort,
        { nurWennFrei: true },
      ),
    onSuccess: (_d, p) => halten.release(p.id),
  });
  const zuordnen = useMutation({
    mutationFn: (p: ZuordnenPosten) => setOrt(p, ort),
    onMutate: () => zuordnenFehler.beginne('zuordnen'),
    onSuccess: (_d, p) => void message.success(`${p.bezeichnung} zugeordnet`),
    onError: (e) => zuordnenFehler.melde('zuordnen', e, 'Zuordnen fehlgeschlagen'),
  });
  // Die Mengenfrage beim Zuordnen (t1hvaqzu, design.md D6): ein Dialog für alle Posten, mit dem
  // Stand beim Öffnen; die Ablehnung steht in ihm.
  // Entfällt der Posten live aus dem Angebot, bleibt der Dialog mit dem Stand beim Öffnen offen
  // und trägt die Ablehnung (Muster der Materialliste).
  const [hierherFuer, setHierherFuer] = useState<{
    p: ZuordnenPosten;
    bisherText: string;
  } | null>(null);
  const hierherPosten =
    hierherFuer == null
      ? null
      : (angebot?.data?.find((p) => p.id === hierherFuer.p.id) ?? hierherFuer.p);
  const hierher = useMutation({
    mutationFn: (v: { p: ZuordnenPosten; menge: number }) =>
      v.menge === v.p.menge ? setOrt(v.p, ort) : teileAufNach(v.p, v.menge, ort),
    onSuccess: (_d, v) =>
      void message.success(
        v.menge === v.p.menge
          ? `${v.p.bezeichnung} zugeordnet`
          : `${v.menge} ${v.p.bezeichnung} zugeordnet`,
      ),
  });
  const waehle = (p: ZuordnenPosten, bisherText: string) => {
    if (hoechsteTeilmenge(p) < 1) {
      zuordnen.mutate(p);
      return;
    }
    hierher.reset();
    setHierherFuer({ p, bisherText });
  };

  /**
   * Gleicht nach einer Änderung am Posten ab: die Einheit trägt ihr Material im DTO, UHS und
   * Bereitstellungsraum im Detail, das Fahrzeug liest die Materialliste. Erfüllt, wenn alle neu im
   * Cache stehen — bis dahin zeigt die Zeile den gewählten Stand.
   */
  const syncOrt = () => {
    void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
    return Promise.all([
      qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) }),
      ort.art === 'uhs'
        ? qc.invalidateQueries({ queryKey: einsatzKeys.uhsDetail(einsatzId, ort.id) })
        : ort.art === 'bereitstellungsraum'
          ? qc.invalidateQueries({ queryKey: einsatzKeys.brDetail(einsatzId, ort.id) })
          : undefined,
      qc.invalidateQueries({ queryKey: einsatzKeys.material(einsatzId) }),
    ]);
  };

  // Status am Ort (LLH-1133): derselbe Weg wie die Materialliste, die Ablehnung an der Zeile.
  const quittiereStatus = useMaterialStatusQuittung(einsatzId);
  const statusWechsel = useMutation({
    mutationFn: async (v: { p: MaterialAmOrtPosten; status: MaterialStatus }) => {
      const antwort = await setzeMaterialStatus(einsatzId, v.p.id, v.status);
      await syncOrt();
      // Die Quittung mit Rückweg (LLH-1986), erst wenn der Ort den neuen Stand zeigt.
      quittiereStatus(antwort);
    },
    onMutate: (v) => zeilen.beginne(v.p.id),
    onError: (e, v) => zeilen.melde(v.p.id, e, 'Status nicht geändert'),
  });

  // „Ausgeben“ (D5): derselbe Dialog wie die Materialliste, als Bewegung (LLH-2535).
  const [ausgabeFuer, setAusgabeFuer] = useState<number | null>(null);
  const ausgabePosten =
    ausgabeFuer == null ? null : (posten.find((p) => p.id === ausgabeFuer) ?? null);
  const ausgabe = useMutation({
    mutationFn: (v: { p: MaterialAmOrtPosten; bewegung: MaterialBewegungEingabe }) =>
      bucheMaterialBewegung(einsatzId, v.p.id, v.bewegung),
    onSuccess: (_d, v) => {
      message.success(`${v.p.bezeichnung}: ${v.bewegung.quantity} ausgegeben`);
      return syncOrt();
    },
  });

  /** Bietet die Zeile neben dem Lösen „Ausgeben“? Dann steht das Lösen im ⋮ (LLH-1924). */
  const isAusgebbar = (p: MaterialAmOrtPosten) =>
    isBedienbar && !sperrgrund && p.art === 'verbrauchsgut' && p.ausgegeben < p.menge;
  const gehalten = new Set(halten.rows.filter((r) => r.isGeloest).map((r) => r.p.id));
  /**
   * Das Lösen einer Zeile, EINE Quelle für ⋮ und Kontextmenü (LLH-1924, `frontend/AGENTS.md`,
   * „Kontextmenü nur über den Baustein“). Gelöst bietet sie nichts mehr.
   */
  const zeilenMenue: WeitereAktionen<MaterialAmOrtPosten> = {
    eintraege: (p) => (gehalten.has(p.id) ? [] : [{ key: 'loesen', label: loesenText }]),
    zugaenglicherName: (p) => `Aktionen zu ${p.bezeichnung}`,
    laeuft: (p) => loesend.has(p.id),
    onWahl: (key, p) => {
      if (key === 'loesen' && !gehalten.has(p.id) && !loesend.has(p.id)) loesen.mutate(p);
    },
  };
  const kontext = useZeilenMenueKontext(isBedienbar ? zeilenMenue : undefined, {
    finde: (id) => posten.find((p) => p.id === id),
    schluessel: (p) => p.id,
  });

  const zuordnenGrund = zuordnenFehler.grund('zuordnen');
  // Ohne Zeile sagt der Leertext alles; „0 Posten“ daneben wäre derselbe Leerzustand zweimal
  // (LLH-1255). Ein Platzhalter „Gelöst“ ist eine Zeile: dort bleibt die Kopfzahl, sonst rückte
  // ohne Titel alles darunter hoch.
  const showKopfzahl = kopfzahl && halten.rows.length > 0;
  const sperre = !materialFrei ? MODUL_MATERIAL_GESPERRT : sperrgrund;
  const [erfassenOffen, setErfassenOffen] = useState(false);
  // Neben der Auswahl; gesperrt nennt die Auswahl daneben den Grund, der Knopf verweist darauf.
  const erfassenKnopf = (
    <Button
      disabled={sperre != null}
      aria-describedby={sperre != null ? grundId : undefined}
      onClick={() => setErfassenOffen(true)}
    >
      Material erfassen
    </Button>
  );

  return (
    <div data-lfh="material-am-ort" {...halten.rootProps}>
      {kontext.menue}
      {(titel || showKopfzahl) && (
        <Space size={token.marginXS} style={{ marginBottom: token.marginXS }}>
          {titel && <Typography.Text type="secondary">{titel}</Typography.Text>}
          {showKopfzahl && (
            <span
              data-testid="material-am-ort-kopf"
              // „5 Posten · 1 Ausfall“ trägt Wörter: Textschrift (ADR-0094).
              style={{
                ...schriftStil('textKlein'),
                fontVariantNumeric: 'tabular-nums',
                color: rollen.gedaempft,
              }}
            >
              {materialKopfzahl(posten)}
            </span>
          )}
        </Space>
      )}
      {rueckgaengig.isError && (
        <div style={{ marginBottom: token.marginSM, maxWidth: 420 }}>
          <SpeicherFehler
            fehler={rueckgaengig.error}
            titel={`${rueckgaengig.variables?.bezeichnung ?? 'Posten'} nicht zurückgenommen`}
            fallback="Rückgängig fehlgeschlagen"
          />
        </div>
      )}
      {/* Unbekannt nennt die Auswahl darunter den Grund; ohne sie steht er hier, allein. */}
      {halten.rows.length === 0 && !(isPostenUnbekannt && darfSchreiben) && (
        <div>
          <Typography.Text type="secondary">
            {isPostenUnbekannt ? (sperre ?? MODUL_MATERIAL_GESPERRT) : leerText}
          </Typography.Text>
        </div>
      )}
      {halten.rows.map(({ p, isGeloest }) => {
        const grund = zeilen.grund(p.id);
        // Bis der Abgleich steht, zeigt die Zeile den gewählten Status.
        const isStatusPending = statusWechsel.isPending && statusWechsel.variables?.p.id === p.id;
        const statusStand = isStatusPending ? { ...p, status: statusWechsel.variables.status } : p;
        const ausgebbar = isAusgebbar(p);
        // Am Platzhalter stehen Status und „Ausgeben“ unsichtbar und träge weiter: fielen sie weg,
        // passte eine umgebrochene Zeile wieder in eine, und alles darunter rückte hoch.
        const nurPlatz = isGeloest ? ({ visibility: 'hidden' } as const) : undefined;
        return (
          <div
            key={p.id}
            // Eigene Zeilenwurzel für den Palettenweg „Status setzen“ (`components/StatusWahl.tsx`):
            // sonst wäre in der Fahrzeugkarte die Karte die Zeile, und der letzte Posten gewänne
            // gegen die Statuswahl des Fahrzeugs.
            data-row-key={`material-${p.id}`}
            data-lfh="material-am-ort-zeile"
            {...mittelZeile(`em-${p.id}`, markiert)}
            data-geloest={isGeloest || undefined}
            style={{
              color: isGeloest ? rollen.gedaempft : undefined,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              columnGap: token.margin,
              rowGap: token.marginSM,
              flexWrap: 'wrap',
              // Bedienziel-Boden einer handgebauten Zeile (LFH-365); zwei Zeilen stehen `marginSM`
              // auseinander, Lösen über Lösen hält so den Aktionsabstand (≥ 8 / ≥ 16).
              minHeight: token.controlHeight,
              paddingBlock: token.marginSM / 2,
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: token.marginXS,
              }}
            >
              {/* Die Zeile hat einen Regler: das Kontextmenü nur am Namen (LLH-1599). Der Name
                  führt auf den Posten in der Materialliste (LLH-2275, Zeilenmarke `?material=`);
                  auf dem Link bleibt das Browsermenü, die Kontextmenü-Taste öffnet auch dort, und
                  das Lösen steht ohnehin sichtbar in der Zeile. Die gehaltene Zeile bleibt träge. */}
              <span {...(isGeloest ? {} : kontext.ausloeser(p))}>
                {materialFrei && !isGeloest ? (
                  <KennungsLink to={materialPfad(einsatzId, { material: p.id })}>
                    {p.bezeichnung}
                  </KennungsLink>
                ) : (
                  p.bezeichnung
                )}
              </span>
              {p.kategorie && <Typography.Text type="secondary">{p.kategorie}</Typography.Text>}
              {/* Eine Zahl bricht nicht um. Mit Ausgabe steht „30 von 50 übrig“ (`mengeText`), das
                  Wörter trägt: dann Textschrift (ADR-0094). */}
              <span
                style={{
                  ...(p.art !== 'geraet' && p.ausgegeben > 0
                    ? { ...schriftStil('text'), fontVariantNumeric: 'tabular-nums' }
                    : monoStil('mono')),
                  whiteSpace: 'nowrap',
                }}
              >
                {mengeText(p)}
              </span>
              {/* Statuswahl und „Rückgängig“ teilen ein Gitterfeld (LLH-1722, Spec `material-am-ort`):
                  der Rückweg steht in der gehaltenen Zeile, aber nie an der Stelle des Lösen-Knopfs,
                  den ein zweiter Tipp träfe. */}
              <span style={{ display: 'inline-grid' }}>
                <span style={{ gridArea: '1 / 1', ...nurPlatz }}>
                  {/* Gesperrt meldet die Statuswahl ihre Palettenebene ab. */}
                  <StatusWahl
                    darstellung={materialDarstellung(statusStand)}
                    aktuell={statusStand.status}
                    optionen={materialStatusWahl(p.art)}
                    kennung={p.bezeichnung}
                    darfSchreiben={isBedienbar}
                    laeuft={isStatusPending}
                    gesperrt={statusWechsel.isPending || isGeloest}
                    onWaehlen={(status) => {
                      if (!statusWechsel.isPending && status !== p.status) {
                        statusWechsel.mutate({ p, status });
                      }
                    }}
                  />
                </span>
                {isGeloest && isBedienbar && !sperrgrund && (
                  <span style={{ gridArea: '1 / 1' }}>
                    <Button
                      aria-label={`Rückgängig: ${p.bezeichnung} zurück an diesen Ort`}
                      loading={rueckgaengig.isPending && rueckgaengig.variables?.id === p.id}
                      onClick={() => {
                        if (rueckgaengig.isPending) return;
                        // Derselbe Rückweg wie im Hinweis: der schließt sich (Review LLH-1924).
                        schliesseRueckgaengig(message);
                        rueckgaengig.mutate(p);
                      }}
                    >
                      Rückgängig
                    </Button>
                  </span>
                )}
              </span>
            </span>
            {isBedienbar && (
              <Space size="middle" wrap>
                {ausgebbar && (
                  <Button
                    aria-label={`${p.bezeichnung} ausgeben`}
                    style={nurPlatz}
                    onClick={() => {
                      if (isGeloest) return;
                      ausgabe.reset();
                      setAusgabeFuer(p.id);
                    }}
                  >
                    Ausgeben
                  </Button>
                )}
                {/* Neben „Ausgeben“ steht das Lösen im ⋮, als einzige Handlung als Knopf (LLH-1924,
                    Spec `material-am-ort`, „Material am Ort lösen“). Gelöst steht „Gelöst“ träge
                    an der Stelle des ⋮; ein zweiter Tipp trifft nichts. */}
                {ausgebbar ? (
                  <span style={{ display: 'inline-grid', justifyItems: 'end' }}>
                    <span style={{ gridArea: '1 / 1', ...nurPlatz }}>
                      <ZeilenMenueAusloeser menue={zeilenMenue} zeile={p} gesperrt={isGeloest} />
                    </span>
                    {isGeloest && (
                      <span style={{ gridArea: '1 / 1' }}>
                        <Button
                          aria-label={`${p.bezeichnung} gelöst`}
                          aria-disabled
                          style={geloestStyle(rollen.gedaempft)}
                        >
                          Gelöst
                        </Button>
                      </span>
                    )}
                  </span>
                ) : (
                  /* Gelöst bleibt es DERSELBE Knopf, träge (`aria-disabled`, nicht `disabled`): der Fokus
                    bleibt, und ein zweiter Tipp trifft nichts. Kein Wechsel von `type`: antd hängt den
                    Knopf dann neu ein, und der Fokus fiele auf `body`. Beide Wörter liegen im selben
                    Gitterfeld, so ist die Marke nie schmaler als der Knopf (design.md D2). */
                  <Button
                    danger={!isGeloest}
                    aria-label={
                      isGeloest ? `${p.bezeichnung} gelöst` : loesenName(p.bezeichnung, loesenText)
                    }
                    aria-disabled={isGeloest || undefined}
                    loading={!isGeloest && loesend.has(p.id)}
                    style={isGeloest ? geloestStyle(rollen.gedaempft) : undefined}
                    onClick={() => {
                      if (!isGeloest) loesen.mutate(p);
                    }}
                  >
                    <span style={{ display: 'inline-grid' }}>
                      <span
                        style={{ gridArea: '1 / 1', visibility: isGeloest ? 'hidden' : undefined }}
                      >
                        {loesenText}
                      </span>
                      <span
                        style={{ gridArea: '1 / 1', visibility: isGeloest ? undefined : 'hidden' }}
                      >
                        Gelöst
                      </span>
                    </span>
                  </Button>
                )}
              </Space>
            )}
            {!isBedienbar && !isGeloest && zeilenAktion?.(p)}
            {grund && (
              <div style={{ flexBasis: '100%' }}>
                <ZeilenFehler fehler={grund.fehler} fallback={grund.fallback} />
              </div>
            )}
          </div>
        );
      })}
      {darfSchreiben && (
        <div style={{ marginTop: token.marginSM }}>
          {sperre != null || !angebot ? (
            <Stapel richtung="zeile" umbruch ausrichten="mitte" abstand="xs">
              <div className={FELD_KLASSE} style={AUSWAHL_HUELLE}>
                <Select
                  placeholder="Material zuordnen …"
                  aria-label="Material zuordnen"
                  value={null}
                  disabled
                  aria-describedby={sperre ? grundId : undefined}
                />
              </div>
              {erfassenKnopf}
              {sperre && (
                <Typography.Text type="secondary" id={grundId}>
                  {sperre}
                </Typography.Text>
              )}
            </Stapel>
          ) : (
            <ZuordnenAuswahl
              einsatzId={einsatzId}
              ort={ort}
              angebot={angebot}
              laeuft={zuordnen.isPending || hierher.isPending}
              onWaehlen={waehle}
              erfassen={erfassenKnopf}
            />
          )}
        </div>
      )}
      {zuordnenGrund && (
        <div style={{ marginTop: token.marginSM, maxWidth: 420 }}>
          <SpeicherFehler
            fehler={zuordnenGrund.fehler}
            titel="Nicht zugeordnet"
            fallback={zuordnenGrund.fallback}
          />
        </div>
      )}
      {isBedienbar && !sperrgrund && (
        <MaterialAdhocDialog
          einsatzId={einsatzId}
          ort={ort}
          offen={erfassenOffen}
          onSchliessen={() => setErfassenOffen(false)}
        />
      )}
      {isBedienbar && !sperrgrund && (
        <MaterialHierherModal
          posten={hierherPosten}
          bisherText={hierherFuer?.bisherText ?? ''}
          laeuft={hierher.isPending}
          speicherung={hierher}
          onHolen={(menge) =>
            hierherPosten ? hierher.mutateAsync({ p: hierherPosten, menge }) : Promise.resolve()
          }
          onSchliessen={() => setHierherFuer(null)}
        />
      )}
      {/* Außerhalb der Zeilen-`map`: ein Dialog für alle Posten (`frontend/AGENTS.md`, „Aktionen“). */}
      {isBedienbar && (
        <MaterialAusgabeModal
          posten={ausgabePosten}
          modus="ausgeben"
          laeuft={ausgabe.isPending}
          speicherung={ausgabe}
          onSpeichern={(bewegung) =>
            ausgabePosten ? ausgabe.mutateAsync({ p: ausgabePosten, bewegung }) : Promise.resolve()
          }
          onSchliessen={() => setAusgabeFuer(null)}
        />
      )}
    </div>
  );
}

interface ZuordnenAuswahlProps {
  einsatzId: number;
  ort: MaterialOrtRef;
  angebot: NonNullable<MaterialAmOrtProps['angebot']>;
  laeuft: boolean;
  /** Der gewählte Posten und sein bisheriger Ort im Wortlaut der Auswahl. */
  onWaehlen: (p: ZuordnenPosten, bisherText: string) => void;
  /** „Material erfassen“ neben der Auswahl. */
  erfassen: ReactNode;
}

/**
 * Die bedienbare Auswahl. Eigene Komponente, damit die Namen der anderen Orte (Listen der Module,
 * nur mit Leserecht) erst geladen werden, wenn die Person zuordnen darf.
 */
function ZuordnenAuswahl({
  einsatzId,
  ort,
  angebot,
  laeuft,
  onWaehlen,
  erfassen,
}: ZuordnenAuswahlProps) {
  const grundId = useId();
  const { kontext } = useMaterialOrtKontext(einsatzId, false, angebot.data);
  const materialGesperrt = useSprungSperre(einsatzId)('material');
  const optionen = useMemo(
    () => (angebot.data ? buildZuordnenOptions(angebot.data, ort, kontext.namen) : []),
    [angebot.data, ort, kontext.namen],
  );
  // Ein gescheiterter Abruf ohne Daten meldet sich; scheitert nur ein Abgleich im Hintergrund,
  // bleiben die alten Daten maßgeblich. Solange die Liste lädt, steht nichts daneben.
  const fehler = angebot.data === undefined && angebot.isError;
  const leer = angebot.data !== undefined && optionen.length === 0;
  return (
    <Stapel richtung="zeile" umbruch ausrichten="mitte" abstand="xs">
      <div className={FELD_KLASSE} style={AUSWAHL_HUELLE}>
        <Select<string>
          placeholder="Material zuordnen …"
          aria-label="Material zuordnen"
          value={null}
          loading={laeuft || angebot.data === undefined}
          disabled={fehler || leer}
          aria-describedby={fehler || leer ? grundId : undefined}
          options={optionen}
          optionRender={wrapLabel}
          onSelect={(wert) => {
            const p = angebot.data?.find((x) => String(x.id) === wert);
            if (!p) return;
            // Ohne Leserecht am bisherigen Ort hieße die Ergebniszeile sonst „…, zugeordnet 30“.
            const bisher = ortText(ortVon(p), kontext.namen);
            onWaehlen(p, bisher === ZUGEORDNET ? 'am bisherigen Ort' : bisher);
          }}
        />
      </div>
      {erfassen}
      {fehler && (
        <Typography.Text type="danger" id={grundId}>
          Material konnte nicht geladen werden
        </Typography.Text>
      )}
      {leer && (
        // Ein Sprung ist keine Handlung (LFH-616): EIN Link mit „›“, kein Knopf. Erfasst wird
        // daneben am Ort (LLH-1133); der Sprung führt nur noch in die Materialliste.
        <Typography.Text type="secondary" id={grundId}>
          {zuordnenLeerText(angebot.data ?? [])} –{' '}
          {materialGesperrt ? (
            sprungGesperrtText(modulName('material'))
          ) : (
            <KennungsLink to={materialPfad(einsatzId)}>
              {modulName('material')}{' '}
              <span aria-hidden="true" className="lfh-sprung-zeichen">
                ›
              </span>
            </KennungsLink>
          )}
        </Typography.Text>
      )}
    </Stapel>
  );
}
