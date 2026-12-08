import { Breadcrumb, Button, Flex, Space, Typography } from 'antd';
import { useMutation, useQuery, useQueryClient, type FetchStatus } from '@tanstack/react-query';
import { useId, useMemo, useState, type Key, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { abrufZustand, type AbrufZustand } from '../api/abrufZustand';
import { mitgliederAbfrage } from '../fuehrung/besetzungAusMitgliedern';
import { ladeEinsatz, ladeFuehrungsstelle } from '../api/einsaetze';
import { listeEinheiten } from '../api/einheiten';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { ladeFernmeldeskizze } from '../api/fernmeldeskizze';
import {
  aendereVerbindung,
  benenneKommunikationsStelleUm,
  entferneKommunikationsStelle,
  entferneVerbindung,
  ladeKommunikationsplan,
  legeKommunikationsStelleAn,
  legeKommunikationsStelleEinzelnAn,
  legeVerbindungAn,
} from '../api/kommunikationsplan';
import { einsatzKeys } from '../api/queryKeys';
import type {
  KommunikationsStelle,
  MitgliedAnzeige,
  NeueKommunikationsStelle,
  NeueVerbindung,
  SkizzenVerbindung,
  VerbindungPatch,
} from '../api/types';
import Datensicht, {
  spaltenFuer,
  type PrimaerAktion,
  type WeitereAktionen,
} from '../components/Datensicht';
import { gemeinsamerDatenstand } from '../components/Datenstand';
import EinsatzSeite from '../components/EinsatzSeite';
import Druckkopf from '../components/druck/Druckkopf';
import { useDruckNebenwege } from '../components/druck/useDruckNebenwege';
import { useDruckModus } from '../components/druck/useDruckModus';
import {
  NUR_VORLESER,
  Paneel,
  PaneelZeile,
  Stapel,
  monoStil,
  useRollen,
} from '../components/instrument';
import type { MenueEintrag } from '../components/MenueAusloeser';
import { ZeilenMenueAusloeser } from '../components/ZeilenMenueAusloeser';
import { SeitenFehler } from '../components/SeitenZustand';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { istKeyFreigegeben } from '../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { useOhneVerbindung } from '../offline/verbindung';
import { NichtGeladenZelle } from '../offline/NichtGeladen';
import { ZUSTAND_GRUND } from '../api/abrufZustand';
import {
  BezeichnungModal,
  StelleAnlegenModal,
  StelleEntfernenRueckfrage,
  VerbindungModal,
  type StelleVorbelegung,
} from '../fernmeldewesen/KommunikationsplanDialoge';
import {
  baueKommunikationsplan,
  brauchtRueckfrage,
  entfernText,
  entfernUmfang,
  leitstellenVorschlag,
  type KommunikationsGruppe,
  type KommunikationsZeile,
  type VerbindungsAnzeige,
} from '../fernmeldewesen/kommunikationsplan';
import { leitstelleOhneVerbindung } from '../fernmeldewesen/luecken';
import { type Quelle } from '../api/abrufZustand';
import { modulFreigabeAnzeige, useModulFreigabe } from '../einsatz/useModulFreigabe';
import { modulName } from '../einsatz/modulRegistry';
import FernmeldewesenReiter from '../fernmeldewesen/FernmeldewesenReiter';
import { linkZeilenzielStil } from '../components/linkZeilenziel';
import { useExterneStellen } from '../stammdaten/externeStellenVorschlaege';
import { zeitpunkt } from '../anzeige/zeitDarstellung';
import './kommunikationsplanPrint.css';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';
import { datenstandAufServeruhr } from '../offline/serveruhr';

/**
 * Kommunikationsplan des Sachgebiets S6 (LFH-848): wer über welche Verbindung außerhalb des
 * Funks erreichbar ist. Herleitung: `openspec/changes/archive/2026-10-04-lfh-848-kommunikationsplan/design.md`.
 *
 * - **Ort:** Reiter „Kommunikationsplan“ des Moduls Fernmeldewesen (`kommunikationsplanPfad`,
 *   LLH-1180), Einstieg auch in der S6-Kachel. Sperre und Sichtbarkeit sind die des
 *   Fernmeldewesens, fail-closed über `useModulFreigabe` (design.md D6). Die Besetzung steht als
 *   Nebentext aus den Mitgliedern (i6k6mzed, D7), ohne eigenes Modulrecht; fehlen sie, steht „—“
 *   mit Grund.
 * - **Daten:** gepflegte Stellen (Funktionen und externe Stellen) vom Server; Abschnitte,
 *   Einheiten und die eigene Führungsstelle (LFH-1148) abgeleitet aus ihren eigenen Angaben,
 *   gepflegt wird dort (D4, D7). Die Besetzung ist nur Nebentext, Kontaktangaben des Personals
 *   kommen nie vor.
 * - **Form:** `form="tabelle"` in jeder Breite (Vergleichsfläche „welche Nummer hat …?“), die vier
 *   Gruppen als Baumknoten. Die Verbindungen sind hier der Inhalt und immer sichtbar (D5).
 * - **Kein Lagebericht** (D6): ein Bericht wird verteilt und fortgeschrieben, Rufnummern gehören
 *   nicht hinein. Druck ja.
 * - **Ohne Netz** lesbar (Unter-Key in `LAGEBILD_OFFLINE`), die Bedienung ist gesperrt (D9).
 * - **Fernmeldeskizze** (LFH-893, `openspec/changes/archive/2026-10-05-lfh-893-taktische-fernmeldeskizze/`): die
 *   Kanäle einer externen Stelle stehen als Nebentext (gepflegt in der Skizze); die Verbindungen
 *   der Skizze sind eine eigene Quelle mit Weiche. Sie belegen die Leitstelle als verbunden
 *   (`leitstelleOhneVerbindung`) und zählen in der Rückfrage beim Entfernen mit.
 * - **Katalog „Externe Stellen“** (LLH-1165): „Stelle hinzufügen“ schlägt die aktiven Stellen vor
 *   und übernimmt Bezeichnung und Rufnummer als Text; fehlt dem Plan jede Leitstelle, bietet die
 *   Lücke die zuständige Leitstelle an. Ohne Katalog bleibt alles Freitext.
 */

/** Eine Zeile der Tabelle: ein Gruppenknoten oder eine Stelle darunter. */
interface PlanZeile {
  key: string;
  gruppe?: KommunikationsGruppe;
  zeile?: KommunikationsZeile;
  children?: PlanZeile[];
}

type SpalteKey = 'stelle' | 'besetzung' | 'verbindungen' | 'aktionen';

const SEITE = { titel: 'Kommunikationsplan', mitArtikel: 'der Kommunikationsplan' };

/** Wie `FunkplanPage`: Fehler MIT Daten ist ein Stand; ohne Freigabe `gesperrt` ohne Altstand. */
function useQuelle<T>(
  q: {
    data: T[] | undefined;
    error: unknown;
    isError: boolean;
    isPending: boolean;
    fetchStatus: FetchStatus;
  },
  frei = true,
): Quelle<T> {
  const zustand: AbrufZustand = !frei ? 'gesperrt' : q.data != null ? 'daten' : abrufZustand(q);
  const data = frei ? q.data : undefined;
  return useMemo(() => ({ zustand, daten: data ?? [] }), [zustand, data]);
}

function Gedaempft({ children }: { children: ReactNode }) {
  const { rollen } = useRollen();
  return <span style={{ color: rollen.gedaempft }}>{children}</span>;
}

/** Leertext eines Gruppenknotens: der Grund, wenn die Quelle fehlt, sonst „keine“. */
function gruppenLeer(g: KommunikationsGruppe): string {
  if (g.zustand !== 'daten') return `— · ${ZUSTAND_GRUND[g.zustand]}`;
  if (g.art === 'abschnitte' || g.art === 'einheiten') return 'keine mit Kommunikationsangaben';
  return 'keine erfasst';
}

/** Ist die Zeile eine Führungsfunktion? Nur dort steht die Besetzung in eigener Spalte. */
function istFunktion(z: KommunikationsZeile): boolean {
  return z.art === 'gepflegt' && z.stelle.stellenart === 'funktion';
}

function StelleZelle({ zeile: p }: { zeile: PlanZeile }) {
  const { token } = useRollen();
  if (p.gruppe) return <Typography.Text strong>{p.gruppe.titel}</Typography.Text>;
  const z = p.zeile!;
  return (
    <span style={{ overflowWrap: 'anywhere' }}>
      <span>{z.kennung}</span>
      {!istFunktion(z) && z.nebentext && (
        <>
          {' · '}
          <Gedaempft>{z.nebentext}</Gedaempft>
        </>
      )}
      {/* Kanäle externer Stellen (LFH-893): Kennungen in Mono, je eine eigene Angabe. */}
      {z.kanaele.length > 0 && (
        <Flex wrap data-lfh="stelle-kanaele" gap={token.marginXS}>
          {z.kanaele.map((k) => (
            <span key={k} style={monoStil('monoKlein')}>
              <Gedaempft>{k}</Gedaempft>
            </span>
          ))}
        </Flex>
      )}
    </span>
  );
}

function VerbindungenZelle({
  verbindungen,
  nichtGeladen,
}: {
  verbindungen: VerbindungsAnzeige[];
  /** Ohne Netz nicht geladen ist nicht leer (LLH-2492, gekürzte Führungsstelle). */
  nichtGeladen?: boolean;
}) {
  const { token } = useRollen();
  if (nichtGeladen) return <NichtGeladenZelle />;
  if (verbindungen.length === 0) return <Gedaempft>—</Gedaempft>;
  return (
    <Stapel abstand="xxs">
      {verbindungen.map((v) => (
        <Stapel key={v.schluessel} richtung="zeile" umbruch abstand="xs" ausrichten="baseline">
          {v.mittelLabel && <Gedaempft>{v.mittelLabel}</Gedaempft>}
          {v.wert &&
            (v.verweis ? (
              // Ein Bedienziel wie die Zeilenziele des Stabs: Höhe aus `controlHeight` (Gate 3).
              <a
                href={v.verweis}
                data-schrift="kennung"
                style={{
                  ...linkZeilenzielStil(token),
                  ...monoStil('monoGross'),
                  overflowWrap: 'anywhere',
                }}
              >
                {v.wert}
              </a>
            ) : (
              <span
                data-schrift="kennung"
                style={{ ...monoStil('monoGross'), overflowWrap: 'anywhere' }}
              >
                {v.wert}
              </span>
            ))}
          {v.hinweis && <Gedaempft>{v.hinweis}</Gedaempft>}
        </Stapel>
      ))}
    </Stapel>
  );
}

/** Kann die Bezeichnung einer gepflegten Stelle geändert werden? Extern, FHP und Fachberater. */
function hatBezeichnung(s: KommunikationsStelle): boolean {
  return (
    s.stellenart !== 'funktion' ||
    s.funktion === 'fuehrungshilfspersonal' ||
    s.funktion === 'fachberater'
  );
}

type MenueAktion = 'bezeichnung' | 'entfernen' | `bearbeiten-${number}` | `weg-${number}`;

function menueFuer(z: KommunikationsZeile & { art: 'gepflegt' }): MenueEintrag<MenueAktion>[] {
  const text = (v: VerbindungsAnzeige) => [v.mittelLabel, v.wert].filter(Boolean).join(' ');
  return [
    ...z.verbindungen.map((v) => ({
      key: `bearbeiten-${v.id!}` as const,
      label: `${text(v)} bearbeiten`,
    })),
    ...z.verbindungen.map((v) => ({
      key: `weg-${v.id!}` as const,
      label: `${text(v)} entfernen`,
    })),
    ...(hatBezeichnung(z.stelle)
      ? [{ key: 'bezeichnung' as const, label: 'Bezeichnung ändern' }]
      : []),
    { key: 'entfernen' as const, label: 'Stelle entfernen', gefahr: true as const },
  ];
}

/** Grund am gesperrten Knopf ohne Netz; dass die Seite offline ist, zeigt der Datenstand im Kopf. */
const OFFLINE_GRUND = 'Offline';

type Gepflegt = KommunikationsZeile & { art: 'gepflegt' };

/** Die gepflegte Zeile hinter einer Planzeile; Gruppen und abgeleitete Zeilen tragen keine Aktion. */
function gepflegtVon(p: PlanZeile): Gepflegt | null {
  return p.zeile?.art === 'gepflegt' ? (p.zeile as Gepflegt) : null;
}

/**
 * Aktionen einer gepflegten Stelle, EINE Quelle für Aktionsspalte und Kontextmenü (LLH-1599,
 * Spec `datensatz-aktionsmenue`, design.md D7): „+ Verbindung“ als Primäraktion, dann das ⋮.
 * Ohne Netz steht beides gesperrt, im Kontextmenü wie am Knopf. Ohne Schreibrecht oder im Druck
 * gibt es keine Aktionen.
 */
function planAktionen(
  mitAktionen: boolean,
  gesperrt: boolean,
  onVerbindung: (z: Gepflegt) => void,
  onMenue: (aktion: MenueAktion, z: Gepflegt) => void,
): { aktion?: PrimaerAktion<PlanZeile>; weitere?: WeitereAktionen<PlanZeile> } {
  if (!mitAktionen) return {};
  return {
    aktion: {
      etikett: '+ Verbindung',
      zugaenglicherName: (p) => `Verbindung zu ${p.zeile?.kennung ?? ''} hinzufügen`,
      sichtbar: (p) => gepflegtVon(p) != null,
      gesperrt: () => gesperrt,
      onKlick: (p) => {
        const z = gepflegtVon(p);
        if (z) onVerbindung(z);
      },
    },
    weitere: {
      eintraege: (p) => {
        const z = gepflegtVon(p);
        if (!z) return [];
        const eintraege = menueFuer(z);
        return gesperrt ? eintraege.map((e) => ({ ...e, gesperrt: true as const })) : eintraege;
      },
      zugaenglicherName: (p) => `Weitere Aktionen zu ${p.zeile?.kennung ?? ''}`,
      onWahl: (key, p) => {
        const z = gepflegtVon(p);
        if (z) onMenue(key as MenueAktion, z);
      },
    },
  };
}

/**
 * Spalten. Gewählt gegen die Fläche des Funkplans (LFH-548 D4: 1050 px Contentbreite am Fükw mit
 * offenem Panel): Σ Zahlbreiten 600 + `mindestBreite` 300 = 900 px. EINE fließende Spalte
 * (Verbindungen, LFH-523); Kennung und Werte brechen um. Ohne Schreibrecht und im Druck fehlt
 * die Aktionsspalte.
 */
function planSpalten(gesperrt: boolean, { aktion, weitere }: ReturnType<typeof planAktionen>) {
  const sperrGrund = gesperrt ? OFFLINE_GRUND : undefined;
  return spaltenFuer<PlanZeile>()([
    {
      title: 'Stelle',
      key: 'stelle' as SpalteKey,
      width: 260,
      immerSichtbar: true,
      render: (_t, p) => <StelleZelle zeile={p} />,
    },
    {
      title: 'Besetzung',
      key: 'besetzung' as SpalteKey,
      width: 180,
      render: (_t, p) =>
        p.zeile && istFunktion(p.zeile) && p.zeile.nebentext ? (
          // Ohne geladene Mitglieder: „—“ mit Grund am Zeiger und für Vorleser.
          <span style={{ overflowWrap: 'anywhere' }} title={p.zeile.nebentextGrund}>
            {p.zeile.nebentext}
            {p.zeile.nebentextGrund && (
              <span style={NUR_VORLESER}>{` (${p.zeile.nebentextGrund})`}</span>
            )}
          </span>
        ) : null,
    },
    {
      title: 'Verbindungen',
      key: 'verbindungen' as SpalteKey,
      mindestBreite: 300,
      render: (_t, p) =>
        p.gruppe ? (
          p.gruppe.zeilen.length === 0 ? (
            <Gedaempft>{gruppenLeer(p.gruppe)}</Gedaempft>
          ) : null
        ) : (
          <VerbindungenZelle
            verbindungen={p.zeile!.verbindungen}
            nichtGeladen={p.zeile!.verbindungenNichtGeladen}
          />
        ),
    },
    ...(aktion && weitere
      ? [
          {
            title: 'Aktionen',
            key: 'aktionen' as SpalteKey,
            width: 160,
            render: (_t: unknown, p: PlanZeile) => {
              // Abgeleitete Zeilen werden an ihrem Datensatz gepflegt: keine Aktion.
              if (!gepflegtVon(p)) return null;
              return (
                // `middle`: ≥ 16 px zwischen zwei Zielen im Handschuh-Betrieb (LFH-653).
                <Space wrap size="middle">
                  <Button
                    aria-label={aktion.zugaenglicherName?.(p)}
                    disabled={gesperrt}
                    title={sperrGrund}
                    onClick={() => aktion.onKlick(p)}
                  >
                    {aktion.etikett}
                  </Button>
                  <ZeilenMenueAusloeser menue={weitere} zeile={p} gesperrt={gesperrt} />
                </Space>
              );
            },
          },
        ]
      : []),
  ]);
}

type Dialog =
  | { art: 'stelle'; vorbelegung?: StelleVorbelegung }
  | { art: 'verbindung'; stelle: KommunikationsStelle; kennung: string; basis?: VerbindungsAnzeige }
  | { art: 'bezeichnung'; stelle: KommunikationsStelle; kennung: string }
  | { art: 'entfernen'; stelle: KommunikationsStelle; text: string };

export default function KommunikationsplanPage() {
  const reiterflaecheId = useId();
  const { id } = useParams();
  const einsatzId = Number(id);
  const { token } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const druckt = useDruckModus();
  const ohneVerbindung = useOhneVerbindung();
  const queryClient = useQueryClient();

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const freigabe = useModulFreigabe(einsatzId, 'fernmeldewesen');
  const modulFrei = freigabe.zustand === 'frei';
  const frei = (key: string) => modulFrei && istKeyFreigegeben(key, freigabe.freigaben);
  const abschnitteFrei = frei('einsatzabschnitte');
  const einheitenFrei = frei('einheiten');

  const planKey = einsatzKeys.fernmeldewesenKommunikationsplan(einsatzId);
  const stellenQuery = useQuery({
    queryKey: planKey,
    queryFn: () => ladeKommunikationsplan(einsatzId),
    enabled: modulFrei,
  });
  // Nur für den Nebentext der Sachgebiete (i6k6mzed, D7), ohne eigenes Modulrecht; ohne Netz
  // nicht gespeichert (D9) → „nicht geladen“.
  const mitgliederQuery = useQuery({ ...mitgliederAbfrage(einsatzId), enabled: modulFrei });
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    enabled: abschnitteFrei,
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: einheitenFrei,
  });

  // Die eigene Führungsstelle (LFH-849, LFH-1148): Teil der Kopfdaten, kein Modul; live über
  // `einsatz`. Gekürzt auf der Platte (LLH-2492): ohne Netz fehlen Adresse und Verbindungen, die
  // Zeile nennt sie „nicht geladen“. Ohne Stand auf der Platte gilt sie als nicht geladen.
  const fuehrungsstelleQuery = useQuery({
    queryKey: einsatzKeys.fuehrungsstelle(einsatzId),
    queryFn: () => ladeFuehrungsstelle(einsatzId),
  });

  // Die Verbindungen der Fernmeldeskizze (LFH-893), eigene Quelle mit Weiche. Nicht auf der
  // Platte: ohne Netz pausiert die Abfrage, dann gilt sie als nicht geladen.
  const skizzeQuery = useQuery({
    queryKey: einsatzKeys.fernmeldewesenSkizze(einsatzId),
    queryFn: () => ladeFernmeldeskizze(einsatzId),
    enabled: modulFrei,
  });
  const skizzeZustand: AbrufZustand =
    skizzeQuery.data != null ? 'daten' : ohneVerbindung ? 'fehler' : abrufZustand(skizzeQuery);
  const skizzeVerbindungen = skizzeQuery.data?.verbindungen;
  const skizzenVerbindungen: Quelle<SkizzenVerbindung> = useMemo(
    () => ({ zustand: skizzeZustand, daten: skizzeVerbindungen ?? [] }),
    [skizzeZustand, skizzeVerbindungen],
  );

  const stellen = useQuelle(stellenQuery);
  const abschnitte = useQuelle(abschnitteQuery, abschnitteFrei);
  const einheiten = useQuelle(einheitenQuery, einheitenFrei);
  // Die Mitglieder liegen ohne Benutzernamen auf der Platte (LLH-2492). Fehlt ihr Stand, pausiert
  // die Abfrage ohne Netz und bliebe für immer „lädt“; die Mitglieder sind dann nicht geladen.
  const mitgliederZustand: AbrufZustand = !modulFrei
    ? 'gesperrt'
    : mitgliederQuery.data != null
      ? 'daten'
      : ohneVerbindung
        ? 'fehler'
        : abrufZustand(mitgliederQuery);
  const mitgliederDaten = modulFrei ? mitgliederQuery.data : undefined;
  const mitglieder: Quelle<MitgliedAnzeige> = useMemo(
    () => ({ zustand: mitgliederZustand, daten: mitgliederDaten ?? [] }),
    [mitgliederZustand, mitgliederDaten],
  );
  const fuehrungsstelleZustand: AbrufZustand =
    fuehrungsstelleQuery.data != null
      ? 'daten'
      : ohneVerbindung
        ? 'fehler'
        : abrufZustand(fuehrungsstelleQuery);
  const fuehrungsstelleDaten = fuehrungsstelleQuery.data ?? null;
  const plan = useMemo(
    () =>
      baueKommunikationsplan({
        einsatzId,
        stellen,
        abschnitte,
        einheiten,
        mitglieder,
        fuehrungsstelle: { zustand: fuehrungsstelleZustand, daten: fuehrungsstelleDaten },
      }),
    [
      einsatzId,
      stellen,
      abschnitte,
      einheiten,
      mitglieder,
      fuehrungsstelleZustand,
      fuehrungsstelleDaten,
    ],
  );
  const luecke = useMemo(
    () => leitstelleOhneVerbindung(stellen, skizzenVerbindungen),
    [stellen, skizzenVerbindungen],
  );
  // Katalog „Externe Stellen“ (LLH-1165): nur Komfort. Fehlt er, fehlt der Vorschlag, nicht mehr.
  const externeStellen = useExterneStellen();
  const vorschlag = useMemo(
    () =>
      luecke.fehlt && stellen.zustand === 'daten'
        ? leitstellenVorschlag(stellen.daten, externeStellen.data ?? [])
        : undefined,
    [luecke.fehlt, stellen, externeStellen.data],
  );
  const zeilen: PlanZeile[] = useMemo(
    () =>
      plan.map((g) => ({
        key: `gruppe-${g.art}`,
        gruppe: g,
        children:
          g.zeilen.length > 0 ? g.zeilen.map((z) => ({ key: z.schluessel, zeile: z })) : undefined,
      })),
    [plan],
  );

  const flach = useMemo(
    () => zeilen.flatMap((g) => [{ key: g.key, gruppe: g.gruppe }, ...(g.children ?? [])]),
    [zeilen],
  );

  // Zugeklappt statt aufgeklappt gemerkt: der Plan wird gelesen, also steht er offen.
  const [zugeklappt, setZugeklappt] = useState<ReadonlySet<Key>>(new Set());
  const aufklappbar = zeilen.filter((p) => p.children).map((p) => p.key);
  const aufgeklappt = aufklappbar.filter((k) => !zugeklappt.has(k));

  // ── Schreiben: jede Antwort ist der ganze Plan nach dem Commit (setQueryData) ─────────────
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const schliessen = () => setDialog(null);
  const mitAntwort = {
    onSuccess: (neu: KommunikationsStelle[]) => queryClient.setQueryData(planKey, neu),
  };
  // Die Rufnummer aus dem Katalog (LLH-1165) wird die erste Verbindung der neuen Stelle. Scheitert
  // nur sie, steht die Stelle schon: die Maske schließt (ein zweites „Anlegen“ gäbe eine Dublette),
  // und der Grund steht über dem Plan.
  const [rufnummerFehler, setRufnummerFehler] = useState<unknown>(null);
  const stelleAnlegen = useMutation({
    mutationFn: async ({
      body,
      verbindung,
    }: {
      body: NeueKommunikationsStelle;
      verbindung?: NeueVerbindung;
    }): Promise<KommunikationsStelle[] | undefined> => {
      if (!verbindung) return legeKommunikationsStelleAn(einsatzId, body);
      const stelle = await legeKommunikationsStelleEinzelnAn(einsatzId, body);
      try {
        return await legeVerbindungAn(einsatzId, stelle.id, verbindung);
      } catch (e) {
        setRufnummerFehler(e);
        await queryClient.invalidateQueries({ queryKey: planKey });
        return undefined;
      }
    },
    onSuccess: (neu) => {
      if (neu) queryClient.setQueryData(planKey, neu);
    },
  });
  const umbenennen = useMutation({
    mutationFn: ({ sid, bezeichnung }: { sid: number; bezeichnung: string }) =>
      benenneKommunikationsStelleUm(einsatzId, sid, bezeichnung),
    ...mitAntwort,
  });
  const stelleEntfernen = useMutation({
    mutationFn: (sid: number) => entferneKommunikationsStelle(einsatzId, sid),
    onSuccess: (neu: KommunikationsStelle[]) => {
      queryClient.setQueryData(planKey, neu);
      // Der Server räumt die Verbindungen der Stelle in der Skizze mit (LFH-893 D3).
      void queryClient.invalidateQueries({ queryKey: einsatzKeys.fernmeldewesenSkizze(einsatzId) });
    },
  });
  const verbindungAnlegen = useMutation({
    mutationFn: ({ sid, body }: { sid: number; body: NeueVerbindung }) =>
      legeVerbindungAn(einsatzId, sid, body),
    ...mitAntwort,
  });
  const verbindungAendern = useMutation({
    mutationFn: ({ vid, patch }: { vid: number; patch: VerbindungPatch }) =>
      aendereVerbindung(einsatzId, vid, patch),
    ...mitAntwort,
  });
  const verbindungEntfernen = useMutation({
    mutationFn: (vid: number) => entferneVerbindung(einsatzId, vid),
    ...mitAntwort,
  });
  const oeffne = (d: Dialog) => {
    for (const m of [stelleAnlegen, umbenennen, verbindungAnlegen, verbindungAendern]) m.reset();
    setRufnummerFehler(null);
    setDialog(d);
  };

  const darfSchreiben = darfImEinsatzSchreiben(einsatzQuery.data, 'fernmeldewesen');
  const mitAktionen = darfSchreiben && !druckt;
  const aktionen = useMemo(
    () =>
      planAktionen(
        mitAktionen,
        ohneVerbindung,
        (z) => oeffne({ art: 'verbindung', stelle: z.stelle, kennung: z.kennung }),
        (aktion, z) => {
          stelleEntfernen.reset();
          verbindungEntfernen.reset();
          if (aktion === 'bezeichnung') {
            oeffne({ art: 'bezeichnung', stelle: z.stelle, kennung: z.kennung });
          } else if (aktion === 'entfernen') {
            // Ohne Verbindungen, Kanäle und Skizzen-Verbindungen ist nichts verloren, was ein Feld
            // nicht wiederbrächte. Ist die Skizze nicht geladen, ist das unbekannt: Rückfrage.
            const umfang = entfernUmfang(z.stelle, skizzenVerbindungen);
            if (!brauchtRueckfrage(umfang)) stelleEntfernen.mutate(z.stelle.id);
            else {
              setDialog({
                art: 'entfernen',
                stelle: z.stelle,
                text: entfernText(z.kennung, umfang),
              });
            }
          } else if (aktion.startsWith('bearbeiten-')) {
            const vid = Number(aktion.slice('bearbeiten-'.length));
            const basis = z.verbindungen.find((v) => v.id === vid);
            oeffne({ art: 'verbindung', stelle: z.stelle, kennung: z.kennung, basis });
          } else {
            verbindungEntfernen.mutate(Number(aktion.slice('weg-'.length)));
          }
        },
      ),
    // Die Mutationen sind identitätsstabil genug; neu gebaut wird mit Recht, Netz, Druck und den
    // Verbindungen der Skizze (sie bestimmen die Rückfrage beim Entfernen).
    // oxlint-disable-next-line react-hooks/exhaustive-deps
    [mitAktionen, ohneVerbindung, skizzenVerbindungen],
  );
  const spalten = useMemo(() => planSpalten(ohneVerbindung, aktionen), [ohneVerbindung, aktionen]);

  // Drucken im Seitenkopf (LLH-1836, `druck/AGENTS.md`, „Wortlaut und Platz“).
  const druckWege = useDruckNebenwege();

  if (einsatzQuery.isLoading) return <ModulGerippeSeite modulKey="fernmeldewesen" />;
  if (einsatzQuery.isError || !einsatzQuery.data) {
    return (
      <SeitenFehler
        text="Einsatz nicht gefunden oder kein Zugriff"
        ursache={einsatzQuery.error}
        onWiederholen={() => void einsatzQuery.refetch()}
      />
    );
  }
  const einsatz = einsatzQuery.data;
  if (freigabe.zustand !== 'frei') {
    return modulFreigabeAnzeige(freigabe, 'fernmeldewesen', SEITE, einsatzId);
  }

  const datenstand = gemeinsamerDatenstand(
    stellenQuery.dataUpdatedAt,
    skizzeQuery.dataUpdatedAt,
    fuehrungsstelleQuery.dataUpdatedAt,
    abschnitteFrei ? abschnitteQuery.dataUpdatedAt : undefined,
    einheitenFrei ? einheitenQuery.dataUpdatedAt : undefined,
  );
  const umfang =
    stellen.zustand === 'daten'
      ? `${stellen.daten.length} ${stellen.daten.length === 1 ? 'gepflegte Stelle' : 'gepflegte Stellen'}`
      : undefined;
  const sperrGrund = ohneVerbindung ? OFFLINE_GRUND : undefined;
  const entfernFehler = stelleEntfernen.error ?? verbindungEntfernen.error;

  return (
    // Druckwurzel (LFH-22): Mechanik in `druck/druck.css`, Eigenheiten in
    // `kommunikationsplanPrint.css`.
    <div className="kommunikationsplan-print-root" data-lfh="druckwurzel">
      <EinsatzSeite
        titel={modulName('fernmeldewesen')}
        meta={umfang}
        dataUpdatedAt={datenstand}
        weitere={{ name: 'Weitere Aktionen zum Kommunikationsplan', eintraege: druckWege }}
        breadcrumb={
          <Breadcrumb
            items={[
              { title: <Link to="/einsaetze">Einsätze</Link> },
              { title: einsatz.bezeichnung },
              { title: modulName('fernmeldewesen') },
            ]}
          />
        }
        aktionen={
          darfSchreiben ? (
            <Button
              type="primary"
              disabled={ohneVerbindung || stellen.zustand !== 'daten'}
              title={sperrGrund}
              onClick={() => oeffne({ art: 'stelle' })}
            >
              Stelle hinzufügen
            </Button>
          ) : undefined
        }
      >
        <FernmeldewesenReiter
          einsatzId={einsatzId}
          aktiv="kommunikationsplan"
          className="kommunikationsplan-no-print"
          flaecheId={reiterflaecheId}
        />
        <div role="tabpanel" id={reiterflaecheId} aria-label="Kommunikationsplan">
          <Druckkopf
            dokumentart="Kommunikationsplan"
            einsatz={einsatz}
            sichtbarkeit="druck"
            zeilen={[
              {
                etikett: 'Stand',
                wert: zeitpunkt(datenstandAufServeruhr(datenstand), konventionen),
              },
            ]}
          />

          {/* ── Lücke „Leitstelle“ ── im ersten Bild. Ohne geladene Stellen „—“ mit Grund. */}
          {(luecke.fehlt || luecke.zustand !== 'daten') && luecke.zustand !== 'laden' && (
            <Paneel titel="Lücken" style={{ marginBlockEnd: token.margin }}>
              <PaneelZeile style={{ borderBlockEnd: 'none' }}>
                <Flex
                  wrap
                  align="baseline"
                  gap={token.marginXS}
                  data-lfh="kommunikationsplan-luecke"
                >
                  {luecke.zustand === 'daten' ? (
                    <>
                      <span>Leitstelle: keine Verbindung erfasst</span>
                      {vorschlag && darfSchreiben && (
                        <Button
                          className="kommunikationsplan-no-print"
                          disabled={ohneVerbindung}
                          title={sperrGrund}
                          onClick={() =>
                            oeffne({
                              art: 'stelle',
                              vorbelegung: {
                                stellenart: 'leitstelle',
                                bezeichnung: vorschlag.bezeichnung,
                                rufnummer: vorschlag.rufnummer ?? '',
                              },
                            })
                          }
                        >
                          {`${vorschlag.bezeichnung} hinzufügen`}
                        </Button>
                      )}
                    </>
                  ) : (
                    <>
                      <span>Leitstelle</span>
                      <span style={monoStil('monoGross', 500)}>—</span>
                      {/* Ohne Stellen fehlt alles; sonst fehlt nur die Skizze (Spec-Delta). */}
                      <Gedaempft>
                        {stellen.zustand !== 'daten'
                          ? ZUSTAND_GRUND[luecke.zustand]
                          : `Fernmeldeskizze ${ZUSTAND_GRUND[luecke.zustand]}`}
                      </Gedaempft>
                    </>
                  )}
                </Flex>
              </PaneelZeile>
            </Paneel>
          )}

          {rufnummerFehler != null && (
            <div className="kommunikationsplan-no-print" style={{ marginBlockEnd: token.margin }}>
              <SpeicherFehler fehler={rufnummerFehler} titel="Rufnummer nicht übernommen" />
            </div>
          )}
          {entfernFehler != null && (
            <div className="kommunikationsplan-no-print" style={{ marginBlockEnd: token.margin }}>
              <SpeicherFehler fehler={entfernFehler} titel="Nicht entfernt" />
            </div>
          )}

          {/*
            Weder Sortierung noch Kopffilter (LLH-1096, Ausnahme wie Meldebild und Funkplan): der Plan
            ist ein Baum aus vier Gruppen, und im Baummodus verbietet `Datensicht` beides. Die Gruppen
            SIND die Achse Stellenart (Führungsstelle und Führungsfunktionen, externe Stellen, Abschnitte,
            Einheiten), eine leere Gruppe nennt ihren Grund; zugeklappt wird statt gefiltert. Ein
            Filter nach Verbindungsmittel risse Stellen aus ihrer Gruppe, und den Grund einer leeren
            Gruppe sähe man nicht mehr.
          */}
          <Datensicht
            bezeichnung="Kommunikationsplan"
            form="tabelle"
            spalten={spalten}
            // Im Druck flach: alles steht da, und kein Aufklappsymbol landet auf dem Papier.
            daten={druckt ? flach : zeilen}
            zeilenSchluessel="key"
            ladend={stellen.zustand === 'laden'}
            baum={
              druckt
                ? undefined
                : {
                    kinder: 'children',
                    aufgeklappt,
                    onAufgeklappt: (offen) =>
                      setZugeklappt(new Set(aufklappbar.filter((k) => !offen.includes(k)))),
                  }
            }
            karte={{
              art: 'plan',
              titel: {
                spalte: 'stelle',
                // Abgeleitete Zeilen führen zu ihrem Datensatz, die Führungsstelle zu Einsatzdaten.
                ziel: (p) => (p.zeile && p.zeile.art !== 'gepflegt' ? p.zeile.ziel : null),
              },
              sekundaer: ['besetzung', 'verbindungen'],
              // Kontextmenü der gepflegten Stellen (LLH-1599 D7); der Kartenzweig rendert bei
              // `form="tabelle"` nie, die Karten bekommen also keinen zweiten Knopf.
              ...aktionen,
            }}
          />
        </div>
      </EinsatzSeite>

      {dialog?.art === 'stelle' && (
        <StelleAnlegenModal
          stellen={stellen.daten}
          vorbelegung={dialog.vorbelegung}
          laeuft={stelleAnlegen.isPending}
          fehler={stelleAnlegen.error}
          onAnlegen={(body, verbindung) => stelleAnlegen.mutateAsync({ body, verbindung })}
          onSchliessen={schliessen}
        />
      )}
      {dialog?.art === 'verbindung' && (
        <VerbindungModal
          kennung={dialog.kennung}
          basis={dialog.basis}
          laeuft={verbindungAnlegen.isPending || verbindungAendern.isPending}
          fehler={verbindungAnlegen.error ?? verbindungAendern.error}
          onAnlegen={(body) => verbindungAnlegen.mutateAsync({ sid: dialog.stelle.id, body })}
          onAendern={(patch) => verbindungAendern.mutateAsync({ vid: dialog.basis!.id!, patch })}
          onSchliessen={schliessen}
        />
      )}
      {dialog?.art === 'bezeichnung' && (
        <BezeichnungModal
          stelle={dialog.stelle}
          kennung={dialog.kennung}
          laeuft={umbenennen.isPending}
          fehler={umbenennen.error}
          onSpeichern={(bezeichnung) =>
            umbenennen.mutateAsync({ sid: dialog.stelle.id, bezeichnung })
          }
          onSchliessen={schliessen}
        />
      )}
      {dialog?.art === 'entfernen' && (
        <StelleEntfernenRueckfrage
          text={dialog.text}
          laeuft={stelleEntfernen.isPending}
          onEntfernen={() => stelleEntfernen.mutate(dialog.stelle.id, { onSettled: schliessen })}
          onSchliessen={schliessen}
        />
      )}
    </div>
  );
}
