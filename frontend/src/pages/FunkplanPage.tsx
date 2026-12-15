import { Breadcrumb, Button, Flex, Space, Typography } from 'antd';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type Key,
  type ReactNode,
} from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import type { AbrufZustand } from '../api/abrufZustand';
import { legeBefehlAn } from '../api/befehle';
import { ladeEinsatz } from '../api/einsaetze';
import { listeEinsatzPersonal } from '../api/einsatzPersonal';
import { legeLageberichtAn } from '../api/lageberichte';
import { einsatzKeys } from '../api/queryKeys';
import { useAuth } from '../auth/AuthContext';
import Datensicht, { spaltenFuer, type Kartenplan } from '../components/Datensicht';
import { useListenGedaechtnis } from '../components/listenGedaechtnis';
import { gemeinsamerDatenstand } from '../components/Datenstand';
import EinsatzSeite from '../components/EinsatzSeite';
import Druckkopf from '../components/druck/Druckkopf';
import { useDruckNebenwege } from '../components/druck/useDruckNebenwege';
import { useDruckModus } from '../components/druck/useDruckModus';
import {
  Kennung,
  Paneel,
  PaneelZeile,
  Stapel,
  monoStil,
  schriftStil,
  useRollen,
} from '../components/instrument';
import { SeitenFehler, SeitenSkeleton } from '../components/SeitenZustand';
import { SpeicherFehler, ZeilenFehler } from '../components/SpeicherHinweis';
import { VERBINDUNGSMITTEL_LABEL, verbindungsVerweis } from '../components/verbindungen';
import { istKeyFreigegeben } from '../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { OHNE_VERBINDUNG_NICHT_AENDERBAR, useOhneVerbindung } from '../offline/verbindung';
import { NichtGeladenZelle } from '../offline/NichtGeladen';
import {
  einheitDetailPfad,
  einsatzabschnittePfad,
  einsatzdatenPfad,
  fahrzeugePfad,
  kommunikationsplanPfad,
  befehlDetailPfad,
  lageberichtDetailPfad,
  parseFunkplanAnsicht,
  type EinheitFeld,
  type FunkplanAnsicht,
} from '../routing/deeplinks';
import { baueFernmeldenetz, type Fernmeldenetz } from '../fernmeldewesen/fernmeldeskizze';
import FernmeldeskizzeBild from '../fernmeldewesen/FernmeldeskizzeBild';
import SprechgruppeBearbeitenDialog from '../fernmeldewesen/SprechgruppeBearbeitenDialog';
import SprechgruppeEntfernenDialog from '../fernmeldewesen/SprechgruppeEntfernenDialog';
import SprechgruppeZuordnenDialog from '../fernmeldewesen/SprechgruppeZuordnenDialog';
import {
  KanalTeilnehmerKontext,
  kanalAktion,
  kanalWeitere,
  kanalZeichen,
  useKanalTeilnehmer,
  type KanalBedienung,
} from '../fernmeldewesen/kanalBedienung';
import { KEIN_SCHREIBRECHT_IM_EINSATZ, rechtGrund } from '../fernmeldewesen/skizze/bedienung';
import { bedingungszeichenText } from '../fernmeldewesen/skizzenZeichen';
import {
  DRUCKFORMAT_VORGABE,
  skizzenDruckKlasse,
  type Druckformat,
} from '../fernmeldewesen/skizze/druckformat';
import { Befehlsstapel } from '../fernmeldewesen/skizzenBefehle';
import {
  GEGENSTELLE_HINWEIS,
  fehlendeQuellen,
  strukturVollstaendig,
  aufklappbareSchluessel,
  baueFunkplan,
  funkplanLuecken,
  gegenstelleHinweis,
  rendereFunkplanMarkdown,
  type FunkplanQuellen,
  type FunkplanZeile,
} from '../fernmeldewesen/funkplan';
import { ZUSTAND_GRUND } from '../api/abrufZustand';
import { countLuecken, type Luecke, type Verbindung } from '../fernmeldewesen/luecken';
import { anzahl } from '../anzeige/anzahl';
import type { SkizzenAktionen } from '../fernmeldewesen/skizzenAktionen';
import {
  HERKUNFT_LABEL,
  baueSprechgruppenplan,
  fehlendText,
  sprechgruppenplanLeerText,
  type Herkunft,
  type SprechgruppenZeile,
  type TeilnehmerAngabe,
} from '../fernmeldewesen/sprechgruppenplan';
import { linkZeilenzielStil } from '../components/linkZeilenziel';
import { aktionsSpalte } from '../components/aktionsSpalte';
import { MenueAusloeser } from '../components/MenueAusloeser';
import { leseTextSchrift } from '../components/textBreite';
import { useDichte } from '../theme/ThemeModeProvider';
import type { Dichte } from '../theme/tokens';
import { skizzenRechte, useSkizzenAktionen } from '../fernmeldewesen/useSkizzenAktionen';
import {
  AmOrt,
  EingabeAmOrtBereich,
  LueckeAmOrt,
  useEingabeAmOrt,
} from '../fernmeldewesen/eingabeAmOrt/EingabeAmOrt';
import type { AngabenFeld } from '../fernmeldewesen/eingabeAmOrt/kommunikationsangaben';
import { useNetzQuellen, useQuelle } from '../fernmeldewesen/useNetzQuellen';
import { modulFreigabeAnzeige, useModulFreigabe } from '../einsatz/useModulFreigabe';
import { modulName } from '../einsatz/modulRegistry';
import FernmeldewesenReiter, {
  FERNMELDEWESEN_REITER,
} from '../fernmeldewesen/FernmeldewesenReiter';
import { zeitpunkt } from '../anzeige/zeitDarstellung';
import './funkplanPrint.css';
import { isUebung } from '../einsatz/einsatzart';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';
import { datenstandAufServeruhr, serverJetzt } from '../offline/serveruhr';

/**
 * Funkplan des Sachgebiets S6 (FwDV 100 Anlage 5, LFH-548): eine schreibgeschützte, aus dem
 * Bestand abgeleitete Tabelle Abschnitt → Einheit → Fahrzeug. Herleitung:
 * `openspec/changes/archive/2026-09-30-lfh-548-funkplan/design.md`.
 *
 * - **Ort:** Startseite des Moduls Fernmeldewesen (`funkplanPfad`, LLH-1180), Reiter „Funkplan“,
 *   „Fernmeldeskizze“ und „Sprechgruppen“ (`fernmeldewesen/FernmeldewesenReiter.tsx`). Sperre und
 *   Sichtbarkeit sind die des Fernmeldewesens, nicht mehr die des Stabs (LFH-548 D1 abgelöst).
 * - **Daten:** fünf bestehende Listen, jede mit eigener Rechteweiche. Eine gesperrte Liste ist
 *   kein leerer Bestand: ihre Ebene fehlt, und der Grund steht oberhalb der Tabelle (D2). Eine
 *   Liste eines fremden Moduls läuft nur bei Freigabe des Servers (LFH-669, Spec
 *   `modul-freigabe`); ist ihr Modul gesperrt, geht sie ohne Anfrage durch dieselbe Weiche wie
 *   ein 403. Die Sprechgruppen gehören keinem Modul (`PFAD_KEY`), ebenso die eigene
 *   Führungsstelle als sechste Quelle (LFH-849, gepflegt auf den Einsatzdaten): erfasst steht
 *   sie als erste Zeile, sonst nennt das Lücken-Paneel sie.
 * - **Form:** `form="tabelle"` in jeder Breite (Vergleichsfläche, `NUR_TABELLE`). Kein Suchen,
 *   Sortieren oder Filtern, die Ordnung ist der Baum (D3, D4). Bearbeitet wird am Datensatz, jede
 *   Zeile führt über ihre Kennung dorthin (D7).
 * - **Telefon** (Festnetz und Mobil aus den Verbindungen des Datensatzes, LLH-1134) ist
 *   personenbezogen: am Schirm ab `xl`, im Druck immer, im Lagebericht nie (D5, Entscheidung
 *   30.09.2026). Funk steht getrennt davon in Rufname, TMO und DMO.
 * - **Drei Darstellungen** (LFH-625, `openspec/changes/archive/2026-10-01-lfh-625-fernmeldeskizze/design.md` D1, D6;
 *   LFH-848, `openspec/changes/archive/2026-10-04-lfh-848-kommunikationsplan/design.md` D8): „Tabelle“, „Skizze“
 *   (Fernmeldeskizze, `fernmeldewesen/FernmeldeskizzeBild.tsx`) und „Sprechgruppen“ (Kanalbelegung,
 *   `fernmeldewesen/sprechgruppenplan.ts`). Dieselben Quellen, dasselbe Lücken-Paneel, dieselbe Übernahme
 *   (sie schreibt immer die Tabelle); eine Druckwurzel, der Druckkopf nennt die aktive
 *   Darstellung. Die Tabelle klappt, die Sprechgruppen sind flach.
 * - **Taktische Fernmeldeskizze** (LFH-893, `openspec/changes/archive/2026-10-05-lfh-893-taktische-fernmeldeskizze/
 *   design.md`): zwei weitere Quellen mit eigener Weiche — die Stellen des Kommunikationsplans und
 *   die Daten der Skizze (ohne Netz aus dem vorgehaltenen Stand, LLH-2315; ohne ihn „nicht
 *   geladen“). Das Netz
 *   (`baueFernmeldenetz`) entsteht EINMAL und speist Skizze, Lücken-Paneel und Übernahme; das
 *   Paneel trägt dazu „Sprechgruppen mit nur einem Teilnehmer“ und die Lücke „Leitstelle“. In der
 *   Skizze wählt ein Klick auf einen Betroffenen das Element. Bearbeitet wird nur mit
 *   Schreibrecht und Verbindung (`useSkizzenAktionen`, sonst schreibgeschützt). Der Druck der
 *   Skizze hängt die Funkplan-Tabelle als Anlage ab neuer Seite an (`data-lfh="druck-anlage"`).
 * - **Lücken tragen ihren Ausweg** (LLH-2432,
 *   `docs/superpowers/specs/2026-12-04-w3usu761-funkplan-luecken-feldsprung-design.md`): ein
 *   Treffer an Abschnitt oder Einheit führt mit Feldmarke (`?feld=`) auf das Feld, an dem die
 *   Angabe fehlt. Die beiden Sprechgruppen-Lücken handeln am Treffer: der Dialog
 *   `fernmeldewesen/SprechgruppeZuordnenDialog.tsx` ordnet über denselben Einzelweg zu wie die
 *   Skizze.
 * - **Eingabe am Ort** (LLH-2600, `fernmeldewesen/eingabeAmOrt/EingabeAmOrt.tsx`): in der Tabelle
 *   öffnen Rufname, TMO/DMO und Telefon der Führungsstelle, eines Abschnitts oder einer Einheit
 *   die Eingabe an der Zelle, eine fehlende Angabe steht dort als Lücke. Die Lücken an Abschnitt
 *   und Einheit öffnen im Paneel dieselbe Eingabe statt des Sprungs mit Feldmarke; ohne Recht
 *   bleibt der Sprung. Fahrzeugzeilen und der Druck bleiben Text.
 */

type SpalteKey = 'stelle' | 'rufname' | 'leitung' | 'tmo' | 'dmo' | 'telefon';

function Mono({ children }: { children: ReactNode }) {
  return <span style={monoStil('monoKlein')}>{children}</span>;
}

/** Rufname, Sprechgruppe, Fahrzeug: Kennungen in Mono (ADR-0094, `Kennung`). */
function Ruf({ children }: { children: ReactNode }) {
  return <Kennung stufe="monoKlein">{children}</Kennung>;
}

/** Leerzelle: „—" als Text, gedämpft. Mit Grund, wenn die Quelle fehlt. */
function Leer({ grund }: { grund?: string }) {
  const { rollen } = useRollen();
  return <span style={{ color: rollen.gedaempft }}>—{grund ? ` · ${grund}` : ''}</span>;
}

function Untereinander({ werte }: { werte: string[] }) {
  if (werte.length === 0) return <Leer />;
  return (
    <Flex vertical>
      {werte.map((w) => (
        <Ruf key={w}>{w}</Ruf>
      ))}
    </Flex>
  );
}

/** Festnetz und Mobil untereinander, je mit Mittel; wählbar über `tel:` (LLH-1134). */
function TelefonZelle({ zeile: z }: { zeile: FunkplanZeile }) {
  // Ohne Netz nicht geladen ist nicht leer (LLH-2492, gekürzte Führungsstelle).
  if (z.telefonNichtGeladen) return <NichtGeladenZelle />;
  if (z.telefon.length === 0) return <Leer />;
  return (
    <Flex vertical>
      {z.telefon.map((v) => {
        const verweis = verbindungsVerweis(v.mittel, v.wert);
        const nummer = <Mono>{v.wert}</Mono>;
        return (
          <span key={v.id}>
            {VERBINDUNGSMITTEL_LABEL[v.mittel]} {verweis ? <a href={verweis}>{nummer}</a> : nummer}
          </span>
        );
      })}
    </Flex>
  );
}

function StelleZelle({ zeile: z }: { zeile: FunkplanZeile }) {
  const { rollen } = useRollen();
  if (z.art === 'sammel') {
    return <span style={{ color: rollen.gedaempft, fontStyle: 'italic' }}>{z.stelle}</span>;
  }
  return (
    // Umbrechend: die Kennung wird gelesen, nicht verglichen. Ein langer Fahrzeug-Funkrufname
    // (gemessen 245 px in Mono 12) bricht in der 240er-Spalte um, statt die Summe zu sprengen,
    // und zwar hängend unter seinem eigenen Textanfang: der Baum-Zweig von `Datensicht` stellt
    // den Text als eigenen Block neben Einzug und Symbol (LFH-977).
    // Mindestbreite: Mit den Lücken der Eingabe am Ort (LLH-2600) wachsen TMO und Telefon mit
    // Handschuh über ihre Zahlbreite; ohne sie schrumpfte die Stelle bis „Rett|ungs|staff|el“.
    <span style={{ overflowWrap: 'anywhere', display: 'inline-block', minWidth: '9em' }}>
      {z.art === 'fahrzeug' ? <Ruf>{z.stelle}</Ruf> : z.stelle}
      {z.stelleZusatz && (
        <>
          {' · '}
          <span style={{ color: rollen.gedaempft }}>{z.stelleZusatz}</span>
        </>
      )}
    </span>
  );
}

function LeitungZelle({ zeile: z }: { zeile: FunkplanZeile }) {
  if (z.art === 'sammel') return null;
  if (z.leitung.art === 'name') return <>{z.leitung.namen.join(', ')}</>;
  if (z.leitung.art === 'zustand') {
    return <Leer grund={`Personal ${ZUSTAND_GRUND[z.leitung.zustand]}`} />;
  }
  return <Leer />;
}

/**
 * Eine Zelle der Tabelle als Auslöser der Eingabe am Ort (LLH-2600): an Führungsstelle, Abschnitt
 * und Einheit; Fahrzeugzeilen und der Druck bleiben Text. Fehlt die Angabe, steht die Lücke da;
 * sie zählt nur, wo das Paneel sie zählt (Einheit: Funkrufname, Sprechgruppe, Telefon; Abschnitt:
 * Sprechgruppe).
 */
function AmOrtZelle({
  zeile: z,
  feld,
  druckt,
  leer,
  children,
}: {
  zeile: FunkplanZeile;
  feld: AngabenFeld;
  druckt: boolean;
  leer: boolean;
  children: ReactNode;
}) {
  const traeger = z.art === 'fuehrungsstelle' || z.art === 'abschnitt' || z.art === 'einheit';
  if (!traeger || druckt) return <>{children}</>;
  if (leer) {
    const zaehlt = z.art === 'einheit' || (z.art === 'abschnitt' && feld === 'sprechgruppe');
    return <LueckeAmOrt stelle={z.key} feld={feld} {...(zaehlt ? {} : { art: null })} />;
  }
  return (
    <AmOrt stelle={z.key} feld={feld}>
      {children}
    </AmOrt>
  );
}

/**
 * Spalten. Breiten aus der Messung vor dem Bau (design.md D4, Nachtrag): Σ Zahlbreiten 810 +
 * `mindestBreite` 160 = 970 px bei 1050 px Contentbreite am Fükw mit offenem Panel (LLH-1134:
 * „Telefon“ 200 statt „Kommunikationsmittel“ 110 und „Erreichbarkeit“ 140). Genau EINE
 * fließende Spalte (Leiter/Führer), alle übrigen mit Zahlbreite (LFH-523).
 */
function funkplanSpalten(druckt: boolean) {
  return spaltenFuer<FunkplanZeile>()([
    {
      title: 'Stelle',
      key: 'stelle' as SpalteKey,
      width: 240,
      immerSichtbar: true,
      render: (_t, z) => <StelleZelle zeile={z} />,
    },
    {
      title: 'Rufname/OPTA',
      key: 'rufname' as SpalteKey,
      width: 150,
      render: (_t, z) =>
        z.art === 'sammel' ? null : (
          <AmOrtZelle zeile={z} feld="rufname" druckt={druckt} leer={!z.rufname}>
            {z.rufname ? <Ruf>{z.rufname}</Ruf> : <Leer />}
          </AmOrtZelle>
        ),
    },
    {
      title: 'Leiter/Führer',
      key: 'leitung' as SpalteKey,
      mindestBreite: 160,
      render: (_t, z) => <LeitungZelle zeile={z} />,
    },
    {
      title: 'TMO',
      key: 'tmo' as SpalteKey,
      width: 110,
      render: (_t, z) =>
        z.art === 'sammel' || z.art === 'fahrzeug' ? null : (
          <AmOrtZelle
            zeile={z}
            feld="sprechgruppe"
            druckt={druckt}
            leer={z.tmo.length === 0 && z.dmo.length === 0}
          >
            <Untereinander werte={z.tmo} />
          </AmOrtZelle>
        ),
    },
    {
      title: 'DMO',
      key: 'dmo' as SpalteKey,
      width: 110,
      render: (_t, z) =>
        z.art === 'sammel' || z.art === 'fahrzeug' ? null : (
          // Fehlen beide, steht die eine Lücke in TMO; DMO bleibt „—“.
          <AmOrtZelle zeile={z} feld="sprechgruppe" druckt={druckt} leer={false}>
            <Untereinander werte={z.dmo} />
          </AmOrtZelle>
        ),
    },
    {
      title: 'Telefon',
      key: 'telefon' as SpalteKey,
      width: 200,
      // Personenbezogen: am Schirm erst ab `xl`. `abBreite` misst die Fensterbreite, nicht
      // `@media print` — im Druck deshalb ohne, sonst verlöre ein Ausdruck aus schmalem Fenster
      // die Spalte (D5; beide Druckwege laufen über `beforeprint`).
      ...(druckt ? {} : { abBreite: 'xl' as const }),
      render: (_t, z) =>
        z.art === 'sammel' || z.art === 'fahrzeug' ? null : (
          <AmOrtZelle
            zeile={z}
            feld="telefon"
            druckt={druckt}
            leer={z.telefon.length === 0 && !z.telefonNichtGeladen}
          >
            <TelefonZelle zeile={z} />
          </AmOrtZelle>
        ),
    },
  ]);
}

type SprechgruppenSpalteKey =
  'sprechgruppe' | 'bedingung' | 'hinweis' | 'herkunft' | 'teilnehmer' | 'aktionen';

/** Die Marke „Gelöst“: gedämpft, ohne Fläche und Rand, kein Bedienziel mehr. */
const geloestStil = (farbe: string) =>
  ({
    color: farbe,
    background: 'transparent',
    borderColor: 'transparent',
    boxShadow: 'none',
    cursor: 'default',
  }) as const;

/**
 * Teilnehmer einer Sprechgruppe: je Stelle der Verweis auf ihren Datensatz und ihr Rufname. Mit
 * Bedienung (LLH-2413) trägt jeder ein ⋮ mit „Aus ‹Zeichen› lösen“; die selbst gelöste Stelle hält
 * ihren Platz als „Gelöst · Rückgängig“ (`fernmeldewesen/kanalBedienung.tsx`).
 */
function TeilnehmerZelle({ zeile }: { zeile: SprechgruppenZeile }) {
  const angabe = zeile.teilnehmer;
  const { token, rollen } = useRollen();
  const bedienung = useContext(KanalTeilnehmerKontext);
  // Ohne alle Strukturquellen ist „keine“ nicht belegt: der Grund steht da (design.md D8).
  if (angabe.art === 'unbekannt') return <Leer grund={fehlendText(angabe.fehlend)} />;
  if (angabe.teilnehmer.length === 0) return <span style={{ color: rollen.gedaempft }}>keine</span>;
  const zeichen = kanalZeichen(zeile);
  return (
    <Flex vertical>
      {angabe.teilnehmer.map((t) => {
        const p = bedienung?.posten(zeile, t);
        const isGeloest = p != null && bedienung != null && bedienung.isGeloest(p);
        const grund = p != null && bedienung != null ? bedienung.grund(p) : null;
        const stelle = bedienung?.bedienung.netz.stellen.find((st) => st.key === t.key);
        // Kein Schreibweg: die Kanalbelegung nennt den Grund einmal, im Eintrag steht kein Recht
        // (ohne Weg sind alle Stellen „nicht schreibbar“); mit Weg steht am Datensatz ohne Recht
        // sein Grund im Eintrag.
        const rechtText =
          bedienung?.bedienung.aktionen != null && stelle && !stelle.schreibbar
            ? rechtGrund(stelle.recht)
            : null;
        const isGesperrt =
          bedienung != null && (bedienung.bedienung.aktionen === null || !!rechtText);
        // Am Platzhalter stehen Rufname und Marke unsichtbar und träge weiter: fielen sie weg,
        // passte eine umgebrochene Zeile wieder in eine, und alles darunter rückte hoch.
        const nurPlatz = isGeloest ? ({ visibility: 'hidden' } as const) : undefined;
        return (
          <Flex key={t.key} wrap align="center" style={{ overflowWrap: 'anywhere' }}>
            <span style={isGeloest ? { color: rollen.gedaempft } : undefined}>
              {t.ziel && !isGeloest ? (
                <Link to={t.ziel} style={linkZeilenzielStil(token)}>
                  {t.name}
                </Link>
              ) : (
                // Eine Komponente lebt nur in der Skizze: kein Pflegeort außerhalb.
                <span style={linkZeilenzielStil(token)}>{t.name}</span>
              )}
            </span>
            {/* Rufname und Marke teilen ein Gitterfeld mit „Rückgängig“: der Rückweg steht in der
                gehaltenen Zeile, aber nie an der Stelle des Auslösers, den ein zweiter Tipp träfe. */}
            <span style={{ display: 'inline-grid' }}>
              <span style={{ gridArea: '1 / 1', ...nurPlatz }}>
                {t.rufname && <Ruf>{t.rufname}</Ruf>}
                {/* Eine geplante Teilnahme ist keine Tatsache (LFH-893 D7): das Wort steht da. */}
                {t.status === 'geplant' && <span style={{ color: rollen.gedaempft }}>geplant</span>}
              </span>
              {isGeloest && p && bedienung && (
                <span style={{ gridArea: '1 / 1' }}>
                  <Button
                    aria-label={`Rückgängig: ${t.name} zurück zu ${zeichen}`}
                    loading={bedienung.isRueckgaengigLaufend(p)}
                    onClick={() => bedienung.rueckgaengig(p)}
                  >
                    Rückgängig
                  </Button>
                </span>
              )}
            </span>
            {p && bedienung && (
              <span
                style={{ display: 'inline-grid', justifyItems: 'end', marginInlineStart: 'auto' }}
              >
                <span style={{ gridArea: '1 / 1', ...nurPlatz }}>
                  <MenueAusloeser
                    eintraege={[
                      {
                        key: 'loesen',
                        label: `Aus ${zeichen} lösen${rechtText ? ` (${rechtText})` : ''}`,
                        ...(isGesperrt ? { gesperrt: true as const } : {}),
                      },
                    ]}
                    zugaenglicherName={`Aktionen zu ${t.name} (${zeichen})`}
                    gesperrt={isGeloest}
                    laeuft={bedienung.isLaufend(p)}
                    onWahl={() => bedienung.loese(p)}
                  />
                </span>
                {isGeloest && (
                  <span style={{ gridArea: '1 / 1' }}>
                    <Button
                      aria-label={`${t.name} gelöst`}
                      aria-disabled
                      style={geloestStil(rollen.gedaempft)}
                    >
                      Gelöst
                    </Button>
                  </span>
                )}
              </span>
            )}
            {grund && (
              <div style={{ flexBasis: '100%' }}>
                <ZeilenFehler fehler={grund.fehler} fallback={grund.fallback} />
              </div>
            )}
          </Flex>
        );
      })}
      {angabe.art === 'unvollstaendig' && (
        <span style={{ color: rollen.gedaempft }}>
          {`unvollständig · ${fehlendText(angabe.fehlend)}`}
        </span>
      )}
    </Flex>
  );
}

/**
 * Spalten der Darstellung „Sprechgruppen“ (design.md D8). Gegen dieselbe Fläche gewählt wie die
 * Tabelle (LFH-548 D4: 1050 px Contentbreite am Fükw mit offenem Panel, ~992 px Tabellenfläche):
 * Σ Zahlbreiten 590 + ⋮-Spalte 90 (kompakt, die Dichte am Fükw) + `mindestBreite` 300 = 980 px. Die
 * Aktionsspalte trägt nur das ⋮, „Teilnehmer hinzufügen …“ steht als sein erster Eintrag
 * (LLH-2413); ein Knopf daneben (284 px) sprengte die Fläche. EINE fließende Spalte (Teilnehmer,
 * LFH-523); Kennung und Hinweis brechen um, statt die Summe zu sprengen. Im Druck neutralisiert
 * `druck/druck.css` die Breiten (A4 ohne Überhang, `e2e/funkplan-druck.spec.ts`).
 */
const BETRIEBSART_WERTE = (['TMO', 'DMO'] as const).map((b) => ({ text: b, value: b }));
const HERKUNFT_WERTE = (Object.keys(HERKUNFT_LABEL) as Herkunft[]).map((h) => ({
  text: HERKUNFT_LABEL[h],
  value: h,
}));

/**
 * Sortieren und Filtern (LLH-1096, Muster der Schadenliste): jede Spalte mit vergleichbarem Wert
 * sortiert, die Betriebsart (in „Bedingung“) und die Herkunft filtern. Ohne Sortierung gilt die
 * Folge des Plans (TMO vor DMO, `sprechgruppenOrdnung.ts`).
 */
function sprechgruppenSpalten(
  /** `null` im Druck und ohne Bedienung: keine Aktionsspalte, keine ⋮ (LLH-2413). */
  bedienung: KanalBedienung | null,
  anzeige: { dichte: Dichte; schrift: string },
) {
  const aktionen = bedienung
    ? aktionsSpalte<SprechgruppenZeile>({
        weitere: kanalWeitere(bedienung, { mitZuordnen: true }),
        ...anzeige,
      })
    : null;
  return spaltenFuer<SprechgruppenZeile>()([
    {
      title: 'Sprechgruppe',
      key: 'sprechgruppe' as SprechgruppenSpalteKey,
      width: 160,
      immerSichtbar: true,
      sortWert: (z) => z.bezeichnung,
      render: (_t, z) => (
        <span style={{ overflowWrap: 'anywhere' }}>
          <Ruf>{z.bezeichnung}</Ruf>
        </span>
      ),
    },
    {
      // Betriebsart, Netz und Sicherheit wie unter dem Bedingungszeichen (LFH-1030); die Breite
      // kommt vom Hinweis (100 + 220 → 160 + 160), die Summe bleibt.
      title: 'Bedingung',
      key: 'bedingung' as SprechgruppenSpalteKey,
      width: 160,
      sortWert: (z) => z.bedingung,
      filter: { werte: BETRIEBSART_WERTE, trifft: (z, w) => z.betriebsart === w },
      render: (_t, z) => (
        <span style={{ overflowWrap: 'anywhere' }}>
          {/* Betriebsart, Netz, Sicherheit: Wörter, Textschrift (ADR-0094). */}
          <span style={{ ...schriftStil('textKlein'), fontVariantNumeric: 'tabular-nums' }}>
            {z.bedingung}
          </span>
        </span>
      ),
    },
    {
      title: 'Hinweis',
      key: 'hinweis' as SprechgruppenSpalteKey,
      width: 160,
      sortWert: (z) => z.hinweis,
      render: (_t, z) =>
        z.hinweis ? <span style={{ overflowWrap: 'anywhere' }}>{z.hinweis}</span> : <Leer />,
    },
    {
      title: 'Herkunft',
      key: 'herkunft' as SprechgruppenSpalteKey,
      width: 110,
      sortWert: (z) => HERKUNFT_LABEL[z.herkunft],
      filter: { werte: HERKUNFT_WERTE, trifft: (z, w) => z.herkunft === w },
      render: (_t, z) => HERKUNFT_LABEL[z.herkunft],
    },
    {
      title: 'Teilnehmer',
      key: 'teilnehmer' as SprechgruppenSpalteKey,
      mindestBreite: 300,
      // Nach ihrer Zahl; ohne Strukturquelle ist sie unbekannt und steht hinten.
      sortWert: (z) => (z.teilnehmer.art === 'unbekannt' ? null : z.teilnehmer.teilnehmer.length),
      render: (_t, z) => <TeilnehmerZelle zeile={z} />,
    },
    ...(aktionen ? [aktionen] : []),
  ]);
}

/**
 * Die Darstellung „Sprechgruppen“ samt Listengedächtnis (LLH-1096, `components/listenGedaechtnis.ts`):
 * Sortierung und Kopffilter stehen in der Adresse. Der Hook steht hier und nicht in der Seite, weil
 * nur diese Darstellung eine flache Liste ist; in Tabelle und Skizze schriebe er sonst einen
 * gemerkten Stand in die Adresse, der dort nichts bedeutet. Die Spalten hängen an keinen Daten.
 */
function SprechgruppenSicht({
  einsatzId,
  spalten,
  daten,
  ladend,
  leerText,
  bedienung,
}: {
  einsatzId: number;
  spalten: ReturnType<typeof sprechgruppenSpalten>;
  daten: readonly SprechgruppenZeile[];
  ladend: boolean;
  leerText: ReactNode;
  /** `null` im Druck und im Lagebericht: dann ist die Kanalbelegung nur Anzeige. */
  bedienung: KanalBedienung | null;
}) {
  const { token, rollen } = useRollen();
  const gedaechtnis = useListenGedaechtnis<SprechgruppenSpalteKey>('sprechgruppen', spalten, {
    einsatzId,
  });
  const kanal = useKanalTeilnehmer(einsatzId, daten, bedienung);
  // Dieselben Aktionen wie in der Spalte: Kontextmenü und Karte lesen sie hier.
  const karte = useMemo<Kartenplan<SprechgruppenZeile, SprechgruppenSpalteKey>>(
    () => ({
      // Die Sprechgruppe hat keine eigene Seite: zugeordnet wird an Führungsstelle,
      // Abschnitt und Einheit, dorthin führen die Teilnehmer.
      art: 'plan',
      titel: { spalte: 'sprechgruppe' },
      sekundaer: ['bedingung', 'herkunft', 'teilnehmer'],
      ...(bedienung ? { aktion: kanalAktion(bedienung), weitere: kanalWeitere(bedienung) } : {}),
    }),
    [bedienung],
  );
  return (
    // Vergleichsfläche wie die Tabelle („wer funkt auf 311?“), seit LLH-2413 auch das Ende
    // „Sprechgruppe“ der Verknüpfung: Teilnehmer hinzufügen und lösen, einsatzlokale bearbeiten
    // und entfernen. Zwei Sichten in einer Datei: der `key` trennt ihren Zustand
    // (`datensicht.guard`).
    <div data-lfh="kanalbelegung" {...kanal.rootProps}>
      {bedienung?.aktionen === null && bedienung.gesperrtGrund && (
        <div style={{ color: rollen.gedaempft, marginBottom: token.marginXS }}>
          {bedienung.gesperrtGrund}
        </div>
      )}
      <KanalTeilnehmerKontext.Provider value={kanal.kontext}>
        <Datensicht
          key="sprechgruppen"
          bezeichnung="Sprechgruppen"
          form="tabelle"
          spalten={spalten}
          daten={kanal.daten}
          zeilenSchluessel="key"
          ladend={ladend}
          leerText={leerText}
          mehrzahl="Sprechgruppen"
          gedaechtnis={gedaechtnis}
          karte={karte}
        />
      </KanalTeilnehmerKontext.Provider>
    </div>
  );
}

/** Höchstens so viele Betroffene je Lücke, danach „+n weitere". */
const TREFFER_DECKEL = 5;

/** Ein Betroffener einer Lücke; `element` ist sein Schlüssel in der Skizze (`ab-1`, `sg-3` …). */
interface LueckenTreffer {
  key: Key;
  name: string;
  ziel: string | null;
  element?: string;
  /**
   * ID der Sprechgruppe, deren Lücke der Dialog „zuordnen“ schließt (LLH-2432); `zeichen` nennt
   * sie im Namen des Knopfes („DMO 505 zuordnen“).
   */
  zuordnen?: number;
  zeichen?: string;
  /** Öffnet die Eingabe am Treffer (LLH-2600); ohne Recht bleibt `ziel`. */
  amOrt?: { stelle: string; feld: AngabenFeld };
}

/** Ein Treffer, der die Eingabe am Ort an sich selbst öffnet (LLH-2600). */
function AmOrtTreffer({ name, stelle, feld }: { name: string; stelle: string; feld: AngabenFeld }) {
  const amOrt = useEingabeAmOrt();
  const ref = useRef<HTMLSpanElement>(null);
  return (
    <span ref={ref} style={{ display: 'inline-flex' }}>
      <WahlKnopf
        name={name}
        onWahl={() => {
          const knopf = ref.current?.querySelector('button');
          if (knopf) amOrt.oeffne({ stelle, feld, anker: knopf });
        }}
      />
    </span>
  );
}

/**
 * Wahl statt Verweis (LFH-893, Spec „Lücken am Bild“): in der Skizze wählt der Betroffene sein
 * Element, statt die Seite zu verlassen. Ein Knopf mit der Trefffläche der Lücken-Verweise.
 */
function WahlKnopf({
  name,
  onWahl,
  handlung,
  gesperrt = false,
}: {
  name: string;
  onWahl: () => void;
  /**
   * Zugänglicher Name, wenn der Knopf nicht wählt, sondern handelt („DMO 505 zuordnen“,
   * LLH-2432); er enthält den sichtbaren Namen (WCAG 2.5.3).
   */
  handlung?: string;
  /** Gesperrt steht er ohne Unterstreichung da; den Grund nennt die Zeile der Lücke. */
  gesperrt?: boolean;
}) {
  const { token, rollen } = useRollen();
  return (
    <button
      type="button"
      onClick={onWahl}
      aria-label={handlung}
      disabled={gesperrt}
      style={{
        ...linkZeilenzielStil(token),
        background: 'none',
        border: 'none',
        font: 'inherit',
        color: gesperrt ? rollen.gedaempft : 'inherit',
        cursor: gesperrt ? 'not-allowed' : 'pointer',
        textDecoration: gesperrt ? 'none' : 'underline',
      }}
    >
      {name}
    </button>
  );
}

function LueckenZeile<T>({
  titel,
  luecke,
  treffer,
  letzte = false,
  onWahl,
  onZuordnen,
  zuordnenGrund = null,
  druckt = false,
}: {
  titel: string;
  luecke: Luecke<T>;
  treffer: (x: T) => LueckenTreffer;
  letzte?: boolean;
  /** Nur in der Skizze: ein Betroffener mit `element` wählt sein Element. */
  onWahl?: (element: string) => void;
  /**
   * Öffnet den Dialog „zuordnen“ für einen Treffer mit `zuordnen` (LLH-2432). Fehlt der Weg
   * (kein Schreibrecht, ohne Verbindung), stehen diese Treffer gesperrt da und die Zeile nennt
   * `zuordnenGrund` einmal, sichtbar und nicht je Treffer (M16).
   */
  onZuordnen?: (sprechgruppeId: number) => void;
  zuordnenGrund?: string | null;
  /** Im Druck bleibt ein Zuordnen-Treffer Text. */
  druckt?: boolean;
}) {
  const { token, rollen } = useRollen();
  const amOrt = useEingabeAmOrt();
  const gezeigt = luecke.treffer.slice(0, TREFFER_DECKEL).map(treffer);
  const rest = luecke.treffer.length - gezeigt.length;
  // Rangfolge je Treffer: in der Skizze wählt er sein Element, sonst handelt er (Dialog), sonst
  // führt er weg oder bleibt Text.
  const hasAction = (t: LueckenTreffer) => !druckt && !(onWahl && t.element) && t.zuordnen != null;
  const showGrund = !onZuordnen && zuordnenGrund != null && gezeigt.some(hasAction);
  return (
    <PaneelZeile style={letzte ? { borderBlockEnd: 'none' } : undefined}>
      <div data-lfh="funkplan-luecke">
        <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="baseline">
          <span>{titel}</span>
          {luecke.zustand === 'daten' ? (
            <span style={monoStil('monoGross', 500)}>{luecke.treffer.length}</span>
          ) : (
            <>
              <span style={monoStil('monoGross', 500)}>—</span>
              <span style={{ color: rollen.gedaempft }}>{ZUSTAND_GRUND[luecke.zustand]}</span>
            </>
          )}
          {showGrund && <span style={{ color: rollen.gedaempft }}>{zuordnenGrund}</span>}
        </Stapel>
        {gezeigt.length > 0 && (
          <Flex wrap align="center">
            {gezeigt.map((t) =>
              onWahl && t.element ? (
                <WahlKnopf key={t.key} name={t.name} onWahl={() => onWahl(t.element!)} />
              ) : hasAction(t) ? (
                <WahlKnopf
                  key={t.key}
                  name={t.name}
                  handlung={`${t.zeichen ?? t.name} zuordnen`}
                  gesperrt={!onZuordnen}
                  onWahl={() => onZuordnen?.(t.zuordnen!)}
                />
              ) : t.amOrt && !druckt && amOrt.recht(t.amOrt.stelle, t.amOrt.feld).darf ? (
                <AmOrtTreffer
                  key={t.key}
                  name={t.name}
                  stelle={t.amOrt.stelle}
                  feld={t.amOrt.feld}
                />
              ) : t.ziel ? (
                <Link key={t.key} to={t.ziel} style={linkZeilenzielStil(token)}>
                  {t.name}
                </Link>
              ) : (
                <span
                  key={t.key}
                  style={{ ...linkZeilenzielStil(token), ...monoStil('monoKlein') }}
                >
                  {t.name}
                </span>
              ),
            )}
            {rest > 0 && <span style={{ color: rollen.gedaempft }}>+{rest} weitere</span>}
          </Flex>
        )}
      </div>
    </PaneelZeile>
  );
}

/**
 * Leertext der Tabelle: „kein Bestand“ nur, wenn alle drei Strukturquellen geladen sind. Sonst
 * steht der Grund da, gruppiert nach Grund („Abschnitte, Einheiten: nicht freigegeben“).
 */
function leerTextFuer(quellen: FunkplanQuellen): string {
  if (strukturVollstaendig(quellen))
    return 'Weder Abschnitte noch Einheiten noch Fahrzeuge im Einsatz';
  const struktur = fehlendeQuellen(quellen).filter((f) => f.quelle !== 'personal');
  const jeGrund = new Map<string, string[]>();
  for (const f of struktur) {
    const grund = ZUSTAND_GRUND[f.zustand];
    jeGrund.set(grund, [...(jeGrund.get(grund) ?? []), f.name]);
  }
  return `Keine Zeilen darstellbar — ${[...jeGrund]
    .map(([grund, namen]) => `${namen.join(', ')}: ${grund}`)
    .join(' · ')}`;
}

/** Was der Seitenkopf zählt; eine gesperrte Liste zählt nicht mit (keine „0"). */
const FUNKPLAN_SEITE = { titel: 'Funkplan', mitArtikel: 'der Funkplan' };

const UMFANG: { quelle: 'abschnitte' | 'einheiten' | 'fahrzeuge'; wort: string }[] = [
  { quelle: 'abschnitte', wort: 'Abschnitte' },
  { quelle: 'einheiten', wort: 'Einheiten' },
  { quelle: 'fahrzeuge', wort: 'Fahrzeuge' },
];

/**
 * Die Skizze mit ihren Quellzuständen (LFH-625 D5, LFH-893): ohne Abschnitte gibt es keine
 * Fläche, nur den Grund. Jede übrige fehlende Quelle (Einheiten, externe Stellen, Daten der
 * Skizze) nennt die Fläche selbst, einmal, aus `netz.fehlend` (Review O5).
 */
function SkizzenBereich({
  abschnitte,
  netz,
  aktionen,
  einsatzbezeichnung,
  uebung,
  gewaehlt,
  onWahl,
  druckFormat,
  onDruckFormat,
  druckt,
  befehle,
  onHalten,
  sprechgruppenplan,
  schreibGrund,
}: {
  abschnitte: AbrufZustand;
  netz: Fernmeldenetz;
  aktionen: SkizzenAktionen | null;
  /** Warum `aktionen` fehlt (ohne Verbindung, Schreibrecht entzogen); steht in den Dialogen. */
  schreibGrund: string | null;
  einsatzbezeichnung: string;
  uebung: boolean;
  gewaehlt: string | null;
  onWahl: (key: string | null) => void;
  druckFormat: Druckformat;
  onDruckFormat: (f: Druckformat) => void;
  druckt: boolean;
  befehle: Befehlsstapel;
  onHalten: (halten: boolean) => void;
  /** Die Kanalbelegung: die Skizze liest daraus die Vollständigkeit der Teilnehmer (LLH-2413). */
  sprechgruppenplan: readonly SprechgruppenZeile[];
}) {
  const { rollen } = useRollen();
  if (abschnitte === 'laden') return <SeitenSkeleton />;
  if (abschnitte !== 'daten') {
    return (
      <Typography.Paragraph style={{ color: rollen.gedaempft }}>
        {`Keine Skizze darstellbar — Abschnitte: ${ZUSTAND_GRUND[abschnitte]}`}
      </Typography.Paragraph>
    );
  }
  return (
    <FernmeldeskizzeBild
      netz={netz}
      aktionen={aktionen}
      einsatzbezeichnung={einsatzbezeichnung}
      uebung={uebung}
      gewaehlt={gewaehlt}
      onWahl={onWahl}
      druckFormat={druckFormat}
      onDruckFormat={onDruckFormat}
      druckt={druckt}
      befehle={befehle}
      onHalten={onHalten}
      sprechgruppenplan={sprechgruppenplan}
      schreibGrund={schreibGrund}
    />
  );
}

export default function FunkplanPage() {
  const reiterflaecheId = useId();
  const { id } = useParams();
  const einsatzId = Number(id);
  const { benutzer } = useAuth();
  const navigate = useNavigate();
  const { token, rollen } = useRollen();
  const { konventionen, konventionenOhneGeraet: gespeichert } = useAnzeigeKonventionen();
  const druckt = useDruckModus();

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  // Die Sperre des Fernmeldewesens (LLH-1180, design.md D6): die Listen des Funkplans hängen an
  // ANDEREN Modulen, kein Endpunkt der Tabelle prüft das Fernmeldewesen, und der Rahmen rendert die
  // Seite bei gescheitertem Freigabeabruf. Fail-closed über `useModulFreigabe`.
  const freigabe = useModulFreigabe(einsatzId, 'fernmeldewesen');
  // Modulgrenze (LFH-669): eine Liste läuft erst, wenn das Fernmeldewesen frei ist (sonst zeigt die
  // Seite ohnehin nichts) UND der Server ihr Modul freigibt. Keys nach `PFAD_KEY`. Die Quellen des
  // Netzes teilt die Seite mit der Skizze als Anlage (`fernmeldewesen/useNetzQuellen.ts`).
  const ohneVerbindung = useOhneVerbindung();
  const netzQuellen = useNetzQuellen(einsatzId, freigabe, ohneVerbindung);
  const {
    abschnitte,
    einheiten,
    fahrzeuge,
    mitglieder,
    sprechgruppen,
    fuehrungsstelle,
    stellen,
    freigaben,
  } = netzQuellen;
  const skizzenDaten = netzQuellen.skizze;
  const frei = (key: string) =>
    freigabe.zustand === 'frei' && istKeyFreigegeben(key, freigabe.freigaben);
  const personalFrei = frei('personal');
  const personalQuery = useQuery({
    queryKey: einsatzKeys.personal(einsatzId),
    queryFn: () => listeEinsatzPersonal(einsatzId),
    enabled: personalFrei,
  });
  const personal = useQuelle(personalQuery, personalFrei);
  const quellen: FunkplanQuellen = useMemo(
    () => ({ abschnitte, einheiten, fahrzeuge, personal, sprechgruppen, fuehrungsstelle }),
    [abschnitte, einheiten, fahrzeuge, personal, sprechgruppen, fuehrungsstelle],
  );
  const zeilen = useMemo(() => baueFunkplan(quellen), [quellen]);
  // Mit Stellen und Skizze: Paneel und Bild zählen dieselben Träger (Review O2).
  const luecken = useMemo(
    () => funkplanLuecken({ ...quellen, stellen, skizze: skizzenDaten }),
    [quellen, stellen, skizzenDaten],
  );

  // Das Netz EINMAL (LFH-893): Skizze, Lücken-Paneel und Übernahme lesen dasselbe. Die Rechte je
  // Quelle bestimmen, was die Fläche anbietet; ohne Verbindung bietet sie nichts an.
  const darfSkizzeSchreiben =
    darfImEinsatzSchreiben(einsatzQuery.data, 'fernmeldewesen') && !ohneVerbindung;
  const rechte = useMemo(
    () => (darfSkizzeSchreiben ? skizzenRechte(einsatzQuery.data, benutzer, freigaben) : undefined),
    [darfSkizzeSchreiben, einsatzQuery.data, benutzer, freigaben],
  );
  const netz = useMemo(
    () =>
      baueFernmeldenetz({
        einsatzId,
        abschnitte,
        einheiten,
        fahrzeuge,
        mitglieder,
        fuehrungsstelle,
        sprechgruppen,
        stellen,
        skizze: skizzenDaten,
        rechte,
      }),
    [
      einsatzId,
      abschnitte,
      einheiten,
      fahrzeuge,
      mitglieder,
      fuehrungsstelle,
      sprechgruppen,
      stellen,
      skizzenDaten,
      rechte,
    ],
  );
  const aktionen = useSkizzenAktionen(einsatzId, darfSkizzeSchreiben);
  // Das in der Skizze gewählte Element; das Lücken-Paneel setzt es von außen (Spec „Lücken am Bild“).
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  // Die Sprechgruppe, für die der Dialog „zuordnen“ offen ist (LLH-2432).
  const [zuordnenId, setZuordnenId] = useState<number | null>(null);
  const schliesseZuordnen = useCallback(() => setZuordnenId(null), []);
  // Die einsatzlokale Sprechgruppe, die bearbeitet bzw. entfernt wird (LLH-2413).
  const [bearbeitenId, setBearbeitenId] = useState<number | null>(null);
  const schliesseBearbeiten = useCallback(() => setBearbeitenId(null), []);
  const [entfernenId, setEntfernenId] = useState<number | null>(null);
  const schliesseEntfernen = useCallback(() => setEntfernenId(null), []);
  // Papierformat und Rückgängig-Stapel der Skizze leben in der Seite: beide überdauern einen
  // Wechsel der Darstellung, der Stapel gilt je Einsatz.
  const [druckFormat, setDruckFormat] = useState<Druckformat>(DRUCKFORMAT_VORGABE);
  const [stapelJeEinsatz] = useState(() => new Map<number, Befehlsstapel>());
  const befehle = useMemo(() => {
    const da = stapelJeEinsatz.get(einsatzId);
    if (da) return da;
    const neu = new Befehlsstapel();
    stapelJeEinsatz.set(einsatzId, neu);
    return neu;
  }, [stapelJeEinsatz, einsatzId]);

  // Zugeklappt statt aufgeklappt gemerkt: der Plan wird gelesen, also startet er offen, und eine
  // live hinzukommende Einheit steht ebenfalls offen da.
  const [zugeklappt, setZugeklappt] = useState<ReadonlySet<Key>>(new Set());

  // Ruhige Fläche (LFH-1037 D2): solange die Skizze hält, schrumpft das Lücken-Paneel nicht. Was
  // wächst, gleicht die Skizze per Bildlauf aus; ein Schrumpfen ganz oben auf der Seite nicht.
  const blatt = useRef<HTMLDivElement | null>(null);
  const [lueckenHoehe, setLueckenHoehe] = useState<number | null>(null);
  const onSkizzeHaelt = useCallback((halten: boolean) => {
    const p = blatt.current?.querySelector(':scope > [data-lfh="paneel"]');
    setLueckenHoehe(halten && p ? p.getBoundingClientRect().height : null);
  }, []);

  const aufklappbar = useMemo(() => aufklappbareSchluessel(zeilen), [zeilen]);
  const aufgeklappt = aufklappbar.filter((k) => !zugeklappt.has(k));

  // Ein Wortlaut für Lagebericht und Befehl: Baum, Lücken und Kommunikationsskizze. Das
  // Telefon kennt das Markdown nicht. Zeiten ohne die Wahl am Gerät (LLH-2435): der Text wird
  // gespeichert und gedruckt.
  const funkplanText = () => {
    const stand = zeitpunkt(serverJetzt(), gespeichert);
    const gueltigAbRoh = netz.schriftfeld?.gueltig_ab;
    const gueltigAb = gueltigAbRoh ? zeitpunkt(gueltigAbRoh, gespeichert) : null;
    const text = rendereFunkplanMarkdown(zeilen, stand, luecken, quellen, { netz, gueltigAb });
    return { titel: `Funkplan ${stand}`, text };
  };
  // EIN Aufruf mit Startinhalt (Spec `dokument-uebernahme`): das Dokument entsteht mit Text oder
  // gar nicht.
  const uebernehmen = useMutation({
    mutationFn: async () => {
      const { titel, text } = funkplanText();
      const lb = await legeLageberichtAn(einsatzId, {
        vorlage: 'freitext',
        titel,
        abschnitte: [{ schluessel: 'text', text }],
      });
      return lb.id;
    },
    onSuccess: (lbId) => navigate(lageberichtDetailPfad(einsatzId, lbId)),
  });
  // LFH-1027: Kommunikationsunterlagen ergänzen den Befehl (DV 800 Nr. 1.5.1.1). Nur LADEF hat
  // den Abschnitt „Führung und Kommunikation“; die übrigen bleiben leer.
  const inBefehl = useMutation({
    mutationFn: async () => {
      const { titel, text } = funkplanText();
      const b = await legeBefehlAn(einsatzId, {
        vorlage: 'befehl_ladef',
        titel,
        abschnitte: [{ schluessel: 'fuehrung_kommunikation', text }],
      });
      return b.id;
    },
    onSuccess: (bId) => navigate(befehlDetailPfad(einsatzId, bId)),
  });

  const spalten = useMemo(() => funkplanSpalten(druckt), [druckt]);

  // ── Darstellung (LFH-625 D1, D6; LLH-1432) ──────────────────────────────────────────────────
  // Die Darstellung ist ZUSTAND der Adresse (`?ansicht=`, wie `?reiter=` der Aufträge): Zurück aus
  // einem Teilnehmer oder einer Lücke landet im selben Reiter, die Sprechgruppen samt Sortierung
  // und Filter ihres Gedächtnisses, und ein geteilter Link zeigt dieselbe Darstellung. Aus der
  // Adresse gelesen steht sie schon im ersten Bild (Review LFH-625). Der Reiterwechsel schreibt per
  // `replace`: Zurück führt aus der Seite, nicht durch die Reiter. Die Vorgabe „Funkplan“ steht
  // ohne Parameter; ein unbrauchbarer Wert wird geräumt, sonst stünde er im geteilten Link wieder.
  const [searchParams, setSearchParams] = useSearchParams();
  const ansicht = parseFunkplanAnsicht(searchParams) ?? 'tabelle';
  const setzeAnsicht = (a: FunkplanAnsicht) =>
    setSearchParams(
      (alt) => {
        const naechste = new URLSearchParams(alt);
        if (a === 'tabelle') naechste.delete('ansicht');
        else naechste.set('ansicht', a);
        return naechste;
      },
      { replace: true },
    );
  const ansichtRaeumen = searchParams.has('ansicht') && ansicht === 'tabelle';
  useEffect(() => {
    if (!ansichtRaeumen) return;
    setSearchParams(
      (alt) => {
        const rest = new URLSearchParams(alt);
        rest.delete('ansicht');
        return rest;
      },
      { replace: true },
    );
  }, [ansichtRaeumen, setSearchParams]);

  // Warum der Schreibweg fehlt (LLH-2432): ohne Verbindung mit dem Wortlaut aus `offline/`.
  const zuordnenGrund = aktionen
    ? null
    : ohneVerbindung
      ? OHNE_VERBINDUNG_NICHT_AENDERBAR
      : KEIN_SCHREIBRECHT_IM_EINSATZ;
  // Die Bedienung der Kanalbelegung (LLH-2413); im Druck keine Aktionen, die Spalte entfällt.
  const kanalBedienung = useMemo<KanalBedienung | null>(
    () =>
      druckt
        ? null
        : {
            aktionen,
            gesperrtGrund: zuordnenGrund,
            netz,
            onZuordnen: setZuordnenId,
            onBearbeiten: setBearbeitenId,
            onEntfernen: setEntfernenId,
          },
    [druckt, aktionen, zuordnenGrund, netz],
  );
  const { dichte } = useDichte();
  const schrift = useMemo(leseTextSchrift, []);
  const sgSpalten = useMemo(
    () => sprechgruppenSpalten(kanalBedienung, { dichte, schrift }),
    [kanalBedienung, dichte, schrift],
  );

  // Kanalbelegung (LFH-848 D8): nur gebaut, solange sie gezeigt wird. Teilnehmer sind auch
  // externe Stellen und Komponenten (LFH-893).
  const sprechgruppenplan = useMemo(
    () =>
      // Auch die Skizze liest daraus, ob die Teilnehmer einer Sprechgruppe vollständig bekannt
      // sind, bevor sie „Entfernen“ anbietet (LLH-2413): dieselbe Rechnung, keine eigene.
      ansicht === 'sprechgruppen' || ansicht === 'skizze'
        ? baueSprechgruppenplan(quellen, einsatzId, { stellen, skizze: skizzenDaten })
        : [],
    [ansicht, quellen, einsatzId, stellen, skizzenDaten],
  );

  // Drucken im Seitenkopf (LLH-1836, `druck/AGENTS.md`, „Wortlaut und Platz“). Erst nach
  // committetem Aufklappen drucken — `useDrucken` löst den Dialog nach dem Commit aus. Die Anlage
  // der Skizze steht ohnehin ganz offen.
  const druckWege = useDruckNebenwege({ vorDemDruck: () => setZugeklappt(new Set()) });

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
  // Fail-closed: kein Endpunkt der Tabelle prüft das Fernmeldewesen, die Freigabe ist die einzige
  // Sperre. Ohne ermittelte Freigabe wird nichts gezeigt (Review LFH-548).
  if (freigabe.zustand !== 'frei') {
    return modulFreigabeAnzeige(freigabe, 'fernmeldewesen', FUNKPLAN_SEITE, einsatzId);
  }
  // Die Übernahme legt einen Lagebericht an: Schreibrecht im Einsatz UND das Modul Lageberichte
  // freigegeben (Freigaben vom Server, LFH-669). Solange eine Quelle lädt, stünde „lädt“ im
  // unveränderlichen Bericht.
  const darfUebernehmen =
    darfImEinsatzSchreiben(einsatz, 'lageberichte') &&
    istKeyFreigegeben('lageberichte', freigabe.freigaben);
  // Befehle hängen am Modul Aufträge (`src/routes/befehl.rs`, `MODUL_KEY`).
  const darfInBefehl =
    darfImEinsatzSchreiben(einsatz, 'auftraege') &&
    istKeyFreigegeben('auftraege', freigabe.freigaben);
  const quellenLaden = [...Object.values(quellen), stellen, skizzenDaten].some(
    (q) => q.zustand === 'laden',
  );

  // Ein gesperrtes Modul zählt nicht zum Stand: sein Cache-Zeitstempel gehört zu nichts Gezeigtem.
  const datenstand = gemeinsamerDatenstand(
    ...netzQuellen.zeitstempel,
    personalFrei ? personalQuery.dataUpdatedAt : undefined,
  );

  // Skizze und Sprechgruppen zeigen keinen Fahrzeugbestand (die Skizze nur Führungsmittel im
  // Kasten, LFH-1029), also zählt ihr Umfang ihn auch nicht (Review LFH-625). Die Sprechgruppen
  // zählen ihre Zeilen vorweg.
  const umfang = [
    ...(ansicht === 'sprechgruppen' ? [`${sprechgruppenplan.length} Sprechgruppen`] : []),
    ...UMFANG.filter(
      (u) =>
        quellen[u.quelle].zustand === 'daten' &&
        (ansicht === 'tabelle' || u.quelle !== 'fahrzeuge'),
    ).map((u) => `${quellen[u.quelle].daten.length} ${u.wort}`),
  ].join(' · ');

  const gegenstelle = gegenstelleHinweis(quellen);

  // Nur Gescheitertes und Gesperrtes: Ladendes kündigt die Tabelle selbst an.
  const fehlend = fehlendeQuellen(quellen).filter((f) => f.zustand !== 'laden');

  const abschnittZiel = (aid: number) => einsatzabschnittePfad(einsatzId, { abschnitt: aid });
  // Beide Enden stehen da, sonst läse sich der Treffer wie „ohne Sprechgruppe“. Der Verweis führt
  // zur unteren Stelle: dort wird die Sprechgruppe zugeordnet.
  // Ziele der Lücken (LLH-2432, `frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“): der
  // Treffer springt per Feldmarke auf das Feld, an dem die Angabe fehlt. Die Titel der Tabelle
  // führen weiter auf den Datensatz ({@link abschnittZiel}).
  const lueckeAbschnittZiel = (aid: number) =>
    einsatzabschnittePfad(einsatzId, { abschnitt: aid, feld: 'sprechgruppen' });
  const lueckeEinheitZiel = (eid: number, feld: EinheitFeld) =>
    einheitDetailPfad(einsatzId, eid, { feld });
  const verbindungTreffer = (v: Verbindung): LueckenTreffer => ({
    key: `${v.unten.art}-${v.unten.id}`,
    name: `${v.unten.name} → ${v.oben.name}`,
    ziel:
      v.unten.art === 'abschnitt'
        ? lueckeAbschnittZiel(v.unten.id)
        : lueckeEinheitZiel(v.unten.id, 'sprechgruppen'),
    element: `${v.unten.art === 'abschnitt' ? 'ab' : 'eh'}-${v.unten.id}`,
  });
  const funkplanKarte: Kartenplan<FunkplanZeile, SpalteKey> = {
    art: 'plan',
    titel: {
      spalte: 'stelle',
      ziel: (z) =>
        z.art === 'fuehrungsstelle'
          ? einsatzdatenPfad(einsatzId)
          : z.id == null
            ? null
            : z.art === 'abschnitt'
              ? abschnittZiel(z.id)
              : z.art === 'einheit'
                ? einheitDetailPfad(einsatzId, z.id)
                : z.art === 'fahrzeug'
                  ? fahrzeugePfad(einsatzId, { fahrzeug: z.id })
                  : null,
    },
    sekundaer: ['rufname', 'tmo', 'dmo'],
  };

  // In der Skizze wählt ein Betroffener sein Element (Spec „Lücken am Bild“), sonst führt er weg.
  const onLueckenWahl = ansicht === 'skizze' ? setGewaehlt : undefined;
  // Die Sprechgruppen-Lücken handeln am Treffer (LLH-2432). Ohne Schreibweg stehen die Treffer
  // gesperrt da, und die Zeile nennt, warum: ohne Verbindung mit dem Wortlaut aus `offline/`.
  const onZuordnen = aktionen ? setZuordnenId : undefined;
  const bearbeitenSprechgruppe =
    bearbeitenId == null
      ? null
      : (netz.sprechgruppen.find((g) => g.id === bearbeitenId && g.einsatz_lokal) ?? null);
  const entfernenAngabe: TeilnehmerAngabe = sprechgruppenplan.find((z) => z.id === entfernenId)
    ?.teilnehmer ?? { art: 'unbekannt', fehlend: [] };

  // Lücke „Leitstelle“ (LFH-848, LFH-893): dieselbe Regel wie im Kommunikationsplan. Ohne Stellen
  // fehlt alles, sonst nur die Skizze; geladen und verbunden steht keine Zeile.
  const leitstelle = netz.luecken.leitstelle;
  // Die Zahl im Kopf des Paneels: dieselbe Rechnung wie das Werkzeug „Funkplan“ der Stab-Seite
  // (LLH-1124). Fehlt eine Quelle, steht keine Teilsumme da; die Zeilen nennen den Grund.
  const lueckenZahl = countLuecken(luecken, netz.luecken).anzahl;
  const leitstelleZeigen = leitstelle.zustand !== 'daten' || leitstelle.fehlt;
  const leitstelleName =
    leitstelle.element != null
      ? (netz.stellen.find((st) => st.key === leitstelle.element)?.bezeichnung ?? null)
      : null;

  return (
    // Druckwurzel (LFH-22): Mechanik in `druck/druck.css`, Eigenheiten in `funkplanPrint.css`.
    <div className="funkplan-print-root" data-lfh="druckwurzel">
      <EingabeAmOrtBereich einsatzId={einsatzId}>
        <EinsatzSeite
          titel={modulName('fernmeldewesen')}
          meta={umfang || undefined}
          dataUpdatedAt={datenstand}
          weitere={{ name: 'Weitere Aktionen zum Fernmeldewesen', eintraege: druckWege }}
          breadcrumb={
            <Breadcrumb
              items={[
                { title: <Link to="/einsaetze">Einsätze</Link> },
                { title: einsatz.bezeichnung },
                { title: modulName('fernmeldewesen') },
              ]}
            />
          }
        >
          {/* Die Reiter ersetzen die Segmentleiste „Darstellung“ (LLH-1180, design.md D5). Auch ohne
            Schreibrecht: lesen kann jeder alle Darstellungen. */}
          <FernmeldewesenReiter
            einsatzId={einsatzId}
            aktiv={ansicht}
            onDarstellung={setzeAnsicht}
            className="funkplan-no-print"
            flaecheId={reiterflaecheId}
          />
          {/* Das Blatt: Druckkopf, Lücken und Darstellung. In der Skizze trägt es die Klasse des
            Papierformats (A3/A4 quer, `fernmeldewesen/skizze/skizzeDruck.css`); die Anlage steht dahinter. */}
          <div
            ref={blatt}
            role="tabpanel"
            id={reiterflaecheId}
            aria-label={FERNMELDEWESEN_REITER.find((r) => r.key === ansicht)?.label}
            data-lfh="funkplan-blatt"
            className={ansicht === 'skizze' ? skizzenDruckKlasse(druckFormat) : undefined}
          >
            <Druckkopf
              dokumentart={ansicht === 'skizze' ? 'Fernmeldeskizze' : 'Funkplan'}
              titel={ansicht === 'sprechgruppen' ? 'Sprechgruppen' : undefined}
              einsatz={einsatz}
              sichtbarkeit="druck"
              zeilen={[
                {
                  etikett: 'Stand',
                  wert: zeitpunkt(datenstandAufServeruhr(datenstand), konventionen),
                },
                ...(umfang ? [{ etikett: 'Umfang', wert: umfang }] : []),
              ]}
            />

            {/* ── Lücken ── im ersten Bild (1366 × 768, Panel offen). Jede Zahl aus denselben
            Listen wie die Tabelle; ohne Daten „—" mit Grund, nie „0". */}
            <Paneel
              titel="Lücken"
              meta={lueckenZahl != null ? anzahl(lueckenZahl, 'Lücke', 'Lücken') : undefined}
              style={{
                marginBlockEnd: token.margin,
                // Nur in der Skizze: wechselt die Darstellung beim Halten, meldet niemand dessen Ende.
                minHeight: (ansicht === 'skizze' ? lueckenHoehe : null) ?? undefined,
              }}
            >
              <LueckenZeile
                titel="Abschnitte ohne Sprechgruppe"
                luecke={luecken.abschnitteOhneSprechgruppe}
                treffer={(a) => ({
                  key: a.id,
                  name: a.name,
                  ziel: lueckeAbschnittZiel(a.id),
                  element: `ab-${a.id}`,
                  amOrt: { stelle: `ab-${a.id}`, feld: 'sprechgruppe' },
                })}
                onWahl={onLueckenWahl}
              />
              <LueckenZeile
                titel="Einheiten ohne Sprechgruppe"
                luecke={luecken.einheitenOhneSprechgruppe}
                treffer={(e) => ({
                  key: e.id,
                  name: e.name,
                  ziel: lueckeEinheitZiel(e.id, 'sprechgruppen'),
                  element: `eh-${e.id}`,
                  amOrt: { stelle: `eh-${e.id}`, feld: 'sprechgruppe' },
                })}
                onWahl={onLueckenWahl}
              />
              <LueckenZeile
                titel="Einheiten ohne Funkrufname"
                luecke={luecken.einheitenOhneFunkrufname}
                treffer={(e) => ({
                  key: e.id,
                  name: e.name,
                  ziel: lueckeEinheitZiel(e.id, 'funkrufname'),
                  element: `eh-${e.id}`,
                  amOrt: { stelle: `eh-${e.id}`, feld: 'rufname' },
                })}
                onWahl={onLueckenWahl}
              />
              <LueckenZeile
                titel="Einheiten ohne Telefon"
                luecke={luecken.einheitenOhneTelefon}
                treffer={(e) => ({
                  key: e.id,
                  name: e.name,
                  ziel: lueckeEinheitZiel(e.id, 'telefon'),
                  element: `eh-${e.id}`,
                  amOrt: { stelle: `eh-${e.id}`, feld: 'telefon' },
                })}
                onWahl={onLueckenWahl}
              />
              <LueckenZeile
                titel="Verbindungen ohne gemeinsame Sprechgruppe"
                luecke={luecken.verbindungenOhneGemeinsameSprechgruppe}
                treffer={verbindungTreffer}
                onWahl={onLueckenWahl}
              />
              <LueckenZeile
                titel="Einsatzlokale Sprechgruppen ohne Zuordnung"
                luecke={luecken.lokaleSprechgruppenOhneZuordnung}
                // Eine Sprechgruppe hat keine eigene Seite. Ihre Lücke schließt, wer sie Stellen
                // zuordnet: die Handlung steht am Treffer (LLH-2432, „Ein Hinweis trägt seinen
                // Ausweg“), der Dialog nimmt mehrere Stellen in einem Zug.
                treffer={(s) => ({
                  key: s.id,
                  name: s.bezeichnung,
                  ziel: null,
                  element: `sg-${s.id}`,
                  zuordnen: s.id,
                  zeichen: bedingungszeichenText(s.betriebsart, s.bezeichnung),
                })}
                onWahl={onLueckenWahl}
                onZuordnen={onZuordnen}
                zuordnenGrund={zuordnenGrund}
                druckt={druckt}
              />
              {/* LFH-893: dieselbe Kanalbelegung wie die Schienen der Skizze; eine einsatzlokale ohne
              Teilnehmer zählt nur oben bei „ohne Zuordnung“. */}
              <LueckenZeile
                titel="Sprechgruppen mit nur einem Teilnehmer"
                luecke={netz.luecken.schienenMitEinemTeilnehmer}
                treffer={(s) => ({
                  key: s.id,
                  name: s.bezeichnung,
                  ziel: null,
                  element: `sg-${s.id}`,
                  zuordnen: s.id,
                  zeichen: bedingungszeichenText(s.betriebsart, s.bezeichnung),
                })}
                onWahl={onLueckenWahl}
                onZuordnen={onZuordnen}
                zuordnenGrund={zuordnenGrund}
                druckt={druckt}
                letzte={gegenstelle == null && !leitstelleZeigen}
              />
              {leitstelleZeigen && (
                <PaneelZeile style={gegenstelle == null ? { borderBlockEnd: 'none' } : undefined}>
                  <div data-lfh="funkplan-luecke">
                    <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="baseline">
                      {leitstelle.zustand === 'daten' ? (
                        <>
                          <span>Leitstelle: keine Verbindung erfasst</span>
                          {onLueckenWahl && leitstelle.element && leitstelleName && (
                            <WahlKnopf
                              name={leitstelleName}
                              onWahl={() => onLueckenWahl(leitstelle.element!)}
                            />
                          )}
                          <Link
                            to={kommunikationsplanPfad(einsatzId)}
                            style={linkZeilenzielStil(token)}
                          >
                            im Kommunikationsplan erfassen
                          </Link>
                        </>
                      ) : (
                        <>
                          <span>Leitstelle</span>
                          <span style={monoStil('monoGross', 500)}>—</span>
                          <span style={{ color: rollen.gedaempft }}>
                            {stellen.zustand !== 'daten'
                              ? `Kommunikationsplan ${ZUSTAND_GRUND[leitstelle.zustand]}`
                              : `Fernmeldeskizze ${ZUSTAND_GRUND[leitstelle.zustand]}`}
                          </span>
                        </>
                      )}
                    </Stapel>
                  </div>
                </PaneelZeile>
              )}
              {/* LFH-849: solange die eigene Führungsstelle nicht erfasst ist (oder nicht vorliegt),
              steht sie als benannte Lücke da, mit dem Weg zu ihrem Pflegeort. Erfasst ist sie
              die erste Zeile des Plans. */}
              {gegenstelle != null && (
                <PaneelZeile style={{ borderBlockEnd: 'none' }}>
                  <div data-lfh="funkplan-luecke">
                    <Stapel richtung="zeile" umbruch abstand="xs" ausrichten="baseline">
                      <span>{GEGENSTELLE_HINWEIS}</span>
                      <span style={monoStil('monoGross', 500)}>—</span>
                      <span style={{ color: rollen.gedaempft }}>{gegenstelle}</span>
                      {/* In derselben Zeile, mit der Trefffläche der übrigen Lücken-Verweise. */}
                      {quellen.fuehrungsstelle.zustand === 'daten' && (
                        <Link
                          to={einsatzdatenPfad(einsatzId, { paneel: 'fuehrungsstelle' })}
                          style={linkZeilenzielStil(token)}
                        >
                          auf Einsatzdaten erfassen
                        </Link>
                      )}
                    </Stapel>
                  </div>
                </PaneelZeile>
              )}
            </Paneel>

            {fehlend.length > 0 && (
              <Typography.Paragraph data-lfh="funkplan-quellen" style={{ color: rollen.gedaempft }}>
                {fehlend.map((f) => `${f.name}: ${ZUSTAND_GRUND[f.zustand]}`).join(' · ')}
              </Typography.Paragraph>
            )}

            {/* Ohne die Liste des Einsatzes fehlen nur die lokalen Sprechgruppen ohne Zuordnung; die
            zugeordneten stehen an Abschnitt und Einheit. Ladendes kündigt die Tabelle an. */}
            {ansicht === 'sprechgruppen' &&
              (sprechgruppen.zustand === 'fehler' || sprechgruppen.zustand === 'gesperrt') && (
                <Typography.Paragraph
                  data-lfh="sprechgruppen-quelle"
                  style={{ color: rollen.gedaempft }}
                >
                  {`Sprechgruppen des Einsatzes: ${ZUSTAND_GRUND[sprechgruppen.zustand]}`}
                </Typography.Paragraph>
              )}

            {/* ── Werkzeugzeile ── außerhalb des Primitivs, nur hier trägt `.funkplan-no-print`. */}
            <Space className="funkplan-no-print" wrap style={{ marginBlockEnd: token.margin }}>
              {darfUebernehmen && (
                <Button
                  loading={uebernehmen.isPending || quellenLaden}
                  disabled={quellenLaden}
                  onClick={() => uebernehmen.mutate()}
                >
                  In Lagebericht übernehmen
                </Button>
              )}
              {darfInBefehl && (
                <Button
                  loading={inBefehl.isPending || quellenLaden}
                  disabled={quellenLaden}
                  onClick={() => inBefehl.mutate()}
                >
                  In Befehl übernehmen
                </Button>
              )}
            </Space>
            {uebernehmen.error != null && (
              <div className="funkplan-no-print" style={{ marginBlockEnd: token.margin }}>
                <SpeicherFehler
                  fehler={uebernehmen.error}
                  titel="Nicht in den Lagebericht übernommen"
                  fallback="Übernahme fehlgeschlagen"
                />
              </div>
            )}
            {inBefehl.error != null && (
              <div className="funkplan-no-print" style={{ marginBlockEnd: token.margin }}>
                <SpeicherFehler
                  fehler={inBefehl.error}
                  titel="Nicht in den Befehl übernommen"
                  fallback="Übernahme fehlgeschlagen"
                />
              </div>
            )}

            {ansicht === 'skizze' ? (
              <SkizzenBereich
                abschnitte={quellen.abschnitte.zustand}
                netz={netz}
                aktionen={aktionen}
                einsatzbezeichnung={einsatz.bezeichnung}
                uebung={isUebung(einsatz)}
                gewaehlt={gewaehlt}
                onWahl={setGewaehlt}
                druckFormat={druckFormat}
                onDruckFormat={setDruckFormat}
                druckt={druckt}
                befehle={befehle}
                onHalten={onSkizzeHaelt}
                sprechgruppenplan={sprechgruppenplan}
                schreibGrund={zuordnenGrund}
              />
            ) : ansicht === 'sprechgruppen' ? (
              <SprechgruppenSicht
                einsatzId={einsatzId}
                spalten={sgSpalten}
                daten={sprechgruppenplan}
                ladend={
                  quellen.abschnitte.zustand === 'laden' ||
                  quellen.einheiten.zustand === 'laden' ||
                  quellen.sprechgruppen.zustand === 'laden' ||
                  quellen.fuehrungsstelle.zustand === 'laden'
                }
                leerText={sprechgruppenplanLeerText(quellen)}
                bedienung={kanalBedienung}
              />
            ) : (
              /*
               * Weder Sortierung noch Kopffilter (LLH-1096, Ausnahme wie das Meldebild): die Tabelle
               * ist ein Baum der Führungsorganisation (Führungsstelle → Abschnitt → Einheit →
               * Fahrzeug), und im Baummodus verbietet `Datensicht` beides. Die Folge IST die
               * Aussage (wer wem untersteht, auf welchem Kanal), ein Filter rissen Kinder aus ihrer
               * Elternzeile. Vergleichen nach Betriebsart und Herkunft geht in „Sprechgruppen“;
               * Stellen ohne Sprechgruppe nennt das Lücken-Paneel.
               */
              <Datensicht
                key="funkplan"
                bezeichnung="Funkplan"
                form="tabelle"
                spalten={spalten}
                daten={zeilen}
                zeilenSchluessel="key"
                ladend={
                  quellen.abschnitte.zustand === 'laden' ||
                  quellen.einheiten.zustand === 'laden' ||
                  quellen.fahrzeuge.zustand === 'laden'
                }
                leerText={leerTextFuer(quellen)}
                baum={{
                  kinder: 'children',
                  aufgeklappt,
                  onAufgeklappt: (offen) =>
                    setZugeklappt(new Set(aufklappbar.filter((k) => !offen.includes(k)))),
                }}
                karte={funkplanKarte}
              />
            )}
          </div>

          {/* Anlage nur auf Papier (Spec „Druck als eigenes Druckstück“): die Funkplan-Tabelle ganz
            offen ab neuer Seite (`druck/druck.css`, `druck-anlage`), außerhalb des Skizzenblatts,
            also im Hochformat der übrigen Druckstücke. */}
          {ansicht === 'skizze' && druckt && (
            <div data-lfh="druck-anlage">
              <Typography.Title level={2}>Anlage: Funkplan</Typography.Title>
              <Datensicht
                key="funkplan-anlage"
                bezeichnung="Funkplan (Anlage)"
                form="tabelle"
                spalten={spalten}
                daten={zeilen}
                zeilenSchluessel="key"
                ladend={false}
                leerText={leerTextFuer(quellen)}
                baum={{ kinder: 'children', aufgeklappt: aufklappbar, onAufgeklappt: () => {} }}
                karte={funkplanKarte}
              />
            </div>
          )}
          {/* Montiert nur, solange er offen ist: Auswahl und Ablehnung beginnen je Öffnen leer. Fällt
            der Schreibweg weg, bleibt er stehen und nennt den Grund; öffnen lässt er sich dann nicht. */}
          {zuordnenId != null && (
            <SprechgruppeZuordnenDialog
              einsatzId={einsatzId}
              netz={netz}
              sprechgruppeId={zuordnenId}
              aktionen={aktionen}
              gesperrtGrund={zuordnenGrund}
              onSchliessen={schliesseZuordnen}
            />
          )}
          {/* Dieselbe Regel für Bearbeiten und Entfernen (LLH-2413): montiert nur, solange offen.
            Eine Sprechgruppe, die es nicht mehr gibt, zeigt keinen Dialog. */}
          {bearbeitenId != null && bearbeitenSprechgruppe && (
            <SprechgruppeBearbeitenDialog
              sprechgruppe={bearbeitenSprechgruppe}
              aktionen={aktionen}
              gesperrtGrund={zuordnenGrund}
              onSchliessen={schliesseBearbeiten}
            />
          )}
          {entfernenId != null && (
            <SprechgruppeEntfernenDialog
              einsatzId={einsatzId}
              netz={netz}
              sprechgruppeId={entfernenId}
              angabe={entfernenAngabe}
              aktionen={aktionen}
              gesperrtGrund={zuordnenGrund}
              onSchliessen={schliesseEntfernen}
            />
          )}
        </EinsatzSeite>
      </EingabeAmOrtBereich>
    </div>
  );
}
