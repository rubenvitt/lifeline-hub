import { Breadcrumb } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useId, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { ZUSTAND_GRUND, type Quelle } from '../api/abrufZustand';
import { ladeEinsatz } from '../api/einsaetze';
import {
  aendereVerbindung,
  benenneKommunikationsStelleUm,
  entferneKommunikationsStelle,
  entferneVerbindung,
  legeKommunikationsStelleAn,
  legeKommunikationsStelleEinzelnAn,
  legeVerbindungAn,
} from '../api/kommunikationsplan';
import { einsatzKeys } from '../api/queryKeys';
import type {
  KommunikationsStelle,
  NeueKommunikationsStelle,
  NeueVerbindung,
  SkizzenVerbindung,
  VerbindungPatch,
} from '../api/types';
import { useAuth } from '../auth/AuthContext';
import type { WeitereAktionen } from '../components/Datensicht';
import { gemeinsamerDatenstand } from '../components/Datenstand';
import EinsatzSeite from '../components/EinsatzSeite';
import Druckkopf from '../components/druck/Druckkopf';
import { useDruckNebenwege } from '../components/druck/useDruckNebenwege';
import { useDruckModus } from '../components/druck/useDruckModus';
import { useRollen } from '../components/instrument';
import { MenueAusloeser } from '../components/MenueAusloeser';
import type { MenueEintrag } from '../components/MenueAusloeser';
import { SeitenFehler } from '../components/SeitenZustand';
import { SpeicherFehler } from '../components/SpeicherHinweis';
import { useViewport } from '../components/useViewport';
import { modulName } from '../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { modulFreigabeAnzeige, useModulFreigabe } from '../einsatz/useModulFreigabe';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';
import EinheitAnlegenModal from '../fernmeldewesen/EinheitAnlegenModal';
import { EingabeAmOrtBereich } from '../fernmeldewesen/eingabeAmOrt/EingabeAmOrt';
import FernmeldewesenReiter from '../fernmeldewesen/FernmeldewesenReiter';
import { baueFernmeldenetz } from '../fernmeldewesen/fernmeldeskizze';
import { funkplanLuecken } from '../fernmeldewesen/funkplan';
import {
  BezeichnungModal,
  StelleAnlegenModal,
  StelleEntfernenRueckfrage,
  VerbindungModal,
  type StelleVorbelegung,
} from '../fernmeldewesen/KommunikationsplanDialoge';
import {
  brauchtRueckfrage,
  entfernText,
  entfernUmfang,
  leitstellenVorschlag,
  type VerbindungsAnzeige,
} from '../fernmeldewesen/kommunikationsplan';
import { countLuecken } from '../fernmeldewesen/luecken';
import OrganigrammAnsicht, {
  type OrganigrammHandlungen,
} from '../fernmeldewesen/OrganigrammAnsicht';
import {
  baueOrganigramm,
  lueckenZiele,
  sichtAuf,
  type OrgEinheit,
  type OrgExtern,
  type OrgFunktion,
  type OrgVerbindung,
} from '../fernmeldewesen/organigramm';
import PlanKopf, { type PlanKopfProps } from '../fernmeldewesen/PlanKopf';
import {
  ausschnittOptionen,
  bildeAusschnitt,
  lueckenImAusschnitt,
} from '../fernmeldewesen/ausschnitt';
import { KEIN_SCHREIBRECHT_IM_EINSATZ } from '../fernmeldewesen/skizze/bedienung';
import SprechgruppeZuordnenDialog from '../fernmeldewesen/SprechgruppeZuordnenDialog';
import { FASSUNG_NICHT_AENDERBAR, useFassungAmPlan } from '../fernmeldewesen/useFassungAmPlan';
import { useFassungsSicht } from '../fernmeldewesen/useFassungen';
import { useLueckenFolgeListe } from '../fernmeldewesen/useLueckenFolge';
import { useNetzQuellen } from '../fernmeldewesen/useNetzQuellen';
import { usePlanSicht } from '../fernmeldewesen/usePlanSicht';
import { skizzenRechte, useSkizzenAktionen } from '../fernmeldewesen/useSkizzenAktionen';
import QuittungsZeile from '../kraefte/tafel/QuittungsZeile';
import { namenAus } from '../kraefte/tafel/umgliedernKern';
import { useUmgliedern } from '../kraefte/tafel/useUmgliedern';
import { OHNE_VERBINDUNG_NICHT_AENDERBAR, useOhneVerbindung } from '../offline/verbindung';
import { datenstandAufServeruhr } from '../offline/serveruhr';
import AbschnittAnlegenModal from './einsatzabschnitte/AbschnittAnlegenModal';
import { useExterneStellen } from '../stammdaten/externeStellenVorschlaege';
import { zeitpunkt } from '../anzeige/zeitDarstellung';
import './kommunikationsplanPrint.css';

/**
 * Kommunikationsplan des Sachgebiets S6 als Organigramm (LLH-2601; zuvor Tabelle, LFH-848):
 * alle Wege je Führungsebene wie das Muster der FwDV 800 (Anlage 1), Startseite des Moduls
 * Fernmeldewesen (`kommunikationsplanPfad`). Entwurf LLH-2309 (Bilder K1, H1), Umsetzung
 * `/mnt/project-files/LLH-2601/entwurf.md`.
 *
 * - **Eine Rechnung:** Aufbau und Lücken aus dem Fernmeldenetz (`baueFernmeldenetz`), das auch die
 *   Skizze zeichnet; das Organigramm (`fernmeldewesen/organigramm.ts`) zählt nichts selbst. Der
 *   Kopf (`PlanKopf`, LLH-2603) zählt über `countLuecken` im Ausschnitt; ‹ › springt über die
 *   Ziele des Organigramms und klappt am Handy die Zeile der Lücke auf.
 * - **Bearbeiten am Ort** (LLH-2600): Klick auf Feld oder Lücke öffnet die Eingabe dort. Gepflegte
 *   Stellen (externe Stellen, Führungsfunktionen) behalten ihr ⋮ und ihre Masken
 *   (`KommunikationsplanDialoge.tsx`). „Stelle hinzufügen ▾“: Abschnitt, Einheit, externe Stelle,
 *   je nach dem Recht ihres Moduls. Umgliedern im ⋮ einer Einheit über den Weg der Kräfte
 *   (`useUmgliedern`, LLH-2541) mit Quittung und Rückgängig, kein Ziehen.
 * - **Ohne Netz** lesbar (Unter-Key in `LAGEBILD_OFFLINE`), die Bedienung ist gesperrt.
 * - **Kein Lagebericht**: Rufnummern gehören nicht in einen verteilten Bericht. Druck ja, quer.
 */

const SEITE = { titel: 'Kommunikationsplan', mitArtikel: 'der Kommunikationsplan' };

type Dialog =
  | { art: 'stelle'; vorbelegung?: StelleVorbelegung }
  | { art: 'verbindung'; stelle: KommunikationsStelle; kennung: string; basis?: VerbindungsAnzeige }
  | { art: 'bezeichnung'; stelle: KommunikationsStelle; kennung: string }
  | { art: 'entfernen'; stelle: KommunikationsStelle; text: string }
  | { art: 'abschnitt' }
  | { art: 'einheit'; abschnittId: number | null }
  | { art: 'zuordnen'; sprechgruppeId: number };

type StellenAktion = 'bezeichnung' | 'entfernen' | `bearbeiten-${number}` | `weg-${number}`;

/** Kann die Bezeichnung einer gepflegten Stelle geändert werden? Extern, FHP und Fachberater. */
function hatBezeichnung(s: KommunikationsStelle): boolean {
  return (
    s.stellenart !== 'funktion' ||
    s.funktion === 'fuehrungshilfspersonal' ||
    s.funktion === 'fachberater'
  );
}

function alleVerbindungen(x: OrgExtern | OrgFunktion): OrgVerbindung[] {
  const v = x.verbindungen;
  return [...v.festnetz, ...v.mobil, ...v.email, ...v.weitere];
}

function kennungVon(x: OrgExtern | OrgFunktion): string {
  return 'kennung' in x ? x.kennung : x.bezeichnung;
}

function alsAnzeige(v: OrgVerbindung): VerbindungsAnzeige {
  return {
    schluessel: v.schluessel,
    id: v.id,
    mittel: v.mittel,
    mittelLabel: v.mittelLabel,
    wert: v.wert,
    hinweis: v.hinweis,
    verweis: v.verweis,
  };
}

function stellenMenueEintraege(x: OrgExtern | OrgFunktion): MenueEintrag<StellenAktion>[] {
  const text = (v: OrgVerbindung) => `${v.mittelLabel} ${v.wert}`;
  const liste = alleVerbindungen(x);
  return [
    ...liste.map((v) => ({ key: `bearbeiten-${v.id}` as const, label: `${text(v)} bearbeiten` })),
    ...liste.map((v) => ({ key: `weg-${v.id}` as const, label: `${text(v)} entfernen` })),
    ...(hatBezeichnung(x.stelle)
      ? [{ key: 'bezeichnung' as const, label: 'Bezeichnung ändern' }]
      : []),
    { key: 'entfernen' as const, label: 'Stelle entfernen', gefahr: true as const },
  ];
}

export default function KommunikationsplanPage() {
  const reiterflaecheId = useId();
  const { id } = useParams();
  const einsatzId = Number(id);
  const { token } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const druckt = useDruckModus();
  const ohneVerbindung = useOhneVerbindung();
  const queryClient = useQueryClient();
  const { benutzer } = useAuth();
  const { abBreite } = useViewport();
  const handy = !druckt && !abBreite('md');

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const freigabe = useModulFreigabe(einsatzId, 'fernmeldewesen');
  const live = useNetzQuellen(einsatzId, freigabe, ohneVerbindung);
  // Eine angesehene Fassung (`?fassung=<n>`, LLH-2604) tauscht die Quellen; die Seite ist dann
  // lesend.
  const fassungsSicht = useFassungsSicht(einsatzId);
  const ansehen = fassungsSicht.nummer != null;
  const quellen = fassungsSicht.quellen ?? live;
  const {
    abschnitte,
    einheiten,
    fahrzeuge,
    mitglieder,
    sprechgruppen,
    fuehrungsstelle,
    stellen,
    skizze,
    freigaben,
  } = quellen;
  const planKey = einsatzKeys.fernmeldewesenKommunikationsplan(einsatzId);

  // ── Das Netz EINMAL, daraus das Organigramm ─────────────────────────────────────────────────
  const darfSchreiben = darfImEinsatzSchreiben(einsatzQuery.data, 'fernmeldewesen');
  const bedienbar = darfSchreiben && !ohneVerbindung && !druckt && !ansehen;
  // Die Rechte je Modul bestimmen, was angeboten wird; ohne Netz steht es gesperrt da. Das Netz
  // bekommt sie nur, wenn wirklich geschrieben werden kann (`schreibbar`).
  const rechteImEinsatz = useMemo(
    () =>
      darfSchreiben && !druckt && !ansehen
        ? skizzenRechte(einsatzQuery.data, benutzer, freigaben)
        : undefined,
    [darfSchreiben, druckt, ansehen, einsatzQuery.data, benutzer, freigaben],
  );
  const rechte = bedienbar ? rechteImEinsatz : undefined;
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
        skizze,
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
      skizze,
      rechte,
    ],
  );
  const organigramm = useMemo(
    () => baueOrganigramm(netz, { abschnitte, einheiten, fuehrungsstelle, stellen }),
    [netz, abschnitte, einheiten, fuehrungsstelle, stellen],
  );

  // ── Kopf: Ausschnitt, „Nur Lücken“, Zähler, ‹ › (LLH-2603) ─────────────────────────────────
  const sicht = usePlanSicht();
  const ausschnitt = useMemo(
    () =>
      bildeAusschnitt(
        { abschnitte, einheiten, fuehrungsstelle, stellen, skizze },
        sicht.ausschnitt,
      ),
    [abschnitte, einheiten, fuehrungsstelle, stellen, skizze, sicht.ausschnitt],
  );
  const luecken = useMemo(
    () =>
      funkplanLuecken({ abschnitte, einheiten, sprechgruppen, fuehrungsstelle, stellen, skizze }),
    [abschnitte, einheiten, sprechgruppen, fuehrungsstelle, stellen, skizze],
  );
  const lueckenImKopf = useMemo(() => {
    const imA = lueckenImAusschnitt(luecken, netz.luecken, ausschnitt);
    return countLuecken(imA.luecken, imA.netz);
  }, [luecken, netz.luecken, ausschnitt]);
  const ausschnittWahl = useMemo(
    () => ausschnittOptionen(abschnitte.zustand === 'daten' ? abschnitte.daten : []),
    [abschnitte],
  );
  const gezeigt = useMemo(
    () => sichtAuf(organigramm, { ausschnitt, nurLuecken: sicht.nurLuecken }),
    [organigramm, ausschnitt, sicht.nurLuecken],
  );

  // Am Handy aufklappbare Zeilen, zu beim Öffnen; im Druck und mit „Nur Lücken“ alles offen.
  const [offen, setOffen] = useState<ReadonlySet<string>>(new Set());
  const umschalten = useCallback(
    (key: string) =>
      setOffen((alt) => {
        const neu = new Set(alt);
        if (neu.has(key)) neu.delete(key);
        else neu.add(key);
        return neu;
      }),
    [],
  );
  const ziele = useMemo(() => lueckenZiele(gezeigt), [gezeigt]);
  const springe = useCallback((z: (typeof ziele)[number]) => {
    if (z.aufklappen)
      setOffen((alt) => (alt.has(z.aufklappen!) ? alt : new Set(alt).add(z.aufklappen!)));
    // Nach dem Aufklappen steht das Element erst im nächsten Bild.
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-luecke="${CSS.escape(z.schluessel)}"]`);
      el?.focus();
      el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    });
  }, []);
  const folge = useLueckenFolgeListe(ziele, springe);
  const offenAmHandy = useMemo(() => {
    if (!sicht.nurLuecken) return offen;
    return new Set([...offen, ...ziele.flatMap((z) => (z.aufklappen ? [z.aufklappen] : []))]);
  }, [offen, sicht.nurLuecken, ziele]);

  // ── Schreiben der gepflegten Stellen: jede Antwort ist der ganze Plan (setQueryData) ─────────
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const schliessen = () => setDialog(null);
  const mitAntwort = {
    onSuccess: (neu: KommunikationsStelle[]) => queryClient.setQueryData(planKey, neu),
  };
  // Die Rufnummer aus dem Katalog (LLH-1165) wird die erste Verbindung der neuen Stelle. Scheitert
  // nur sie, steht die Stelle schon: die Maske schließt, der Grund steht über dem Plan.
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
      const neu = await legeKommunikationsStelleEinzelnAn(einsatzId, body);
      try {
        return await legeVerbindungAn(einsatzId, neu.id, verbindung);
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

  const skizzenVerbindungen: Quelle<SkizzenVerbindung> = useMemo(
    () => ({ zustand: skizze.zustand, daten: skizze.daten?.verbindungen ?? [] }),
    [skizze],
  );
  // Katalog „Externe Stellen“ (LLH-1165): nur Komfort. Fehlt er, fehlt der Vorschlag, nicht mehr.
  const externeStellen = useExterneStellen();
  const leitstelleVorschlag = useMemo(
    () =>
      organigramm.leitstelleFehlt && stellen.zustand === 'daten'
        ? leitstellenVorschlag(stellen.daten, externeStellen.data ?? [])
        : undefined,
    [organigramm.leitstelleFehlt, stellen, externeStellen.data],
  );

  // ── Umgliedern im ⋮ einer Einheit (LLH-2541) ────────────────────────────────────────────────
  const abschnittDaten = useMemo(
    () => (abschnitte.zustand === 'daten' ? abschnitte.daten : []),
    [abschnitte],
  );
  const einheitDaten = useMemo(
    () => (einheiten.zustand === 'daten' ? einheiten.daten : []),
    [einheiten],
  );
  const namen = useMemo(
    () =>
      namenAus(einheitDaten, fahrzeuge.zustand === 'daten' ? fahrzeuge.daten : [], abschnittDaten),
    [einheitDaten, fahrzeuge, abschnittDaten],
  );
  const umgliedern = useUmgliedern(einsatzId, namen);
  const skizzenAktionen = useSkizzenAktionen(
    einsatzId,
    darfSchreiben && !ohneVerbindung && !ansehen,
  );

  const gesperrt = ohneVerbindung ? OHNE_VERBINDUNG_NICHT_AENDERBAR : null;
  const recht = rechteImEinsatz ?? {};
  const handlungen: OrganigrammHandlungen = useMemo(() => {
    if (!darfSchreiben || druckt || ansehen) return {};
    const stellenMenue: WeitereAktionen<OrgExtern | OrgFunktion> | undefined = recht.fernmeldewesen
      ? {
          eintraege: (x) => {
            const e = stellenMenueEintraege(x);
            return gesperrt ? e.map((y) => ({ ...y, gesperrt: true as const })) : e;
          },
          zugaenglicherName: (x) => `Weitere Aktionen zu ${kennungVon(x)}`,
          onWahl: (key, x) => {
            stelleEntfernen.reset();
            verbindungEntfernen.reset();
            const kennung = kennungVon(x);
            const aktion = key as StellenAktion;
            if (aktion === 'bezeichnung') {
              oeffne({ art: 'bezeichnung', stelle: x.stelle, kennung });
            } else if (aktion === 'entfernen') {
              // Ohne Verbindungen, Kanäle und Skizzen-Verbindungen ist nichts verloren. Ist die
              // Skizze nicht geladen, ist das unbekannt: Rückfrage.
              const umfang = entfernUmfang(x.stelle, skizzenVerbindungen);
              if (!brauchtRueckfrage(umfang)) stelleEntfernen.mutate(x.stelle.id);
              else
                setDialog({
                  art: 'entfernen',
                  stelle: x.stelle,
                  text: entfernText(kennung, umfang),
                });
            } else if (aktion.startsWith('bearbeiten-')) {
              const vid = Number(aktion.slice('bearbeiten-'.length));
              const v = alleVerbindungen(x).find((y) => y.id === vid);
              oeffne({
                art: 'verbindung',
                stelle: x.stelle,
                kennung,
                basis: v ? alsAnzeige(v) : undefined,
              });
            } else {
              verbindungEntfernen.mutate(Number(aktion.slice('weg-'.length)));
            }
          },
        }
      : undefined;
    const einheitJeId = new Map(einheitDaten.map((e) => [e.id, e]));
    const einheitMenue: WeitereAktionen<OrgEinheit> | undefined = recht.einheiten
      ? {
          eintraege: (e) => {
            const daten = einheitJeId.get(e.id);
            // Eine Untereinheit folgt ihrer oberen Einheit; sie hat keinen eigenen Abschnitt.
            if (!daten || daten.ueber_einheit_id != null) return [];
            const ziele: MenueEintrag[] = [
              ...abschnittDaten.map((a) => ({
                key: `ab-${a.id}`,
                label: a.kurzbezeichnung?.trim() ? `${a.kurzbezeichnung} · ${a.name}` : a.name,
                ...(daten.abschnitt_id === a.id ? { gesperrt: true as const } : {}),
              })),
              {
                key: 'ab-ohne',
                label: 'Ohne Abschnitt',
                ...(daten.abschnitt_id == null ? { gesperrt: true as const } : {}),
              },
            ];
            return [
              {
                key: 'umgliedern',
                label: 'In Abschnitt …',
                unter: ziele,
                ...(gesperrt ? { gesperrt: true as const } : {}),
              },
            ];
          },
          zugaenglicherName: (e) => `Aktionen zu ${e.bezeichnung}`,
          laeuft: () => umgliedern.laeuft,
          onWahl: (key, e) => {
            const daten = einheitJeId.get(e.id);
            if (!daten) return;
            const nach = key === 'ab-ohne' ? null : Number(key.slice(3));
            umgliedern.fuehreAus({
              art: 'abschnitt',
              eid: e.id,
              name: e.bezeichnung,
              von: daten.abschnitt_id ?? null,
              nach,
            });
          },
        }
      : undefined;
    return {
      stellenMenue,
      einheitMenue,
      gesperrt,
      onVerbindung: recht.fernmeldewesen
        ? (x) => oeffne({ art: 'verbindung', stelle: x.stelle, kennung: kennungVon(x) })
        : undefined,
      onEinheitAnlegen: recht.einheiten
        ? (abschnittId) => oeffne({ art: 'einheit', abschnittId })
        : undefined,
      onExterneStelle: recht.fernmeldewesen ? () => oeffne({ art: 'stelle' }) : undefined,
      onLeitstelle: recht.fernmeldewesen
        ? () =>
            oeffne({
              art: 'stelle',
              vorbelegung: {
                stellenart: 'leitstelle',
                ...(leitstelleVorschlag
                  ? {
                      bezeichnung: leitstelleVorschlag.bezeichnung,
                      rufnummer: leitstelleVorschlag.rufnummer ?? '',
                    }
                  : {}),
              },
            })
        : undefined,
      onZuordnen: skizzenAktionen
        ? (sprechgruppeId) => oeffne({ art: 'zuordnen', sprechgruppeId })
        : undefined,
    };
    // Die Mutationen sind identitätsstabil genug; neu gebaut wird mit Recht, Netz, Daten und
    // Vorschlag.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [
    darfSchreiben,
    druckt,
    ansehen,
    gesperrt,
    recht.fernmeldewesen,
    recht.einheiten,
    einheitDaten,
    abschnittDaten,
    skizzenVerbindungen,
    leitstelleVorschlag,
    skizzenAktionen,
    umgliedern.laeuft,
    umgliedern.fuehreAus,
  ]);

  // ── Fassungen (LLH-2604): Kopf, „Fassungen“, „Ausgeben …“ ───────────────────────────────────
  const lueckenFuer = useCallback(
    (kennung: string | null) => {
      const a = bildeAusschnitt(
        { abschnitte, einheiten, fuehrungsstelle, stellen, skizze },
        kennung,
      );
      const imA = lueckenImAusschnitt(luecken, netz.luecken, a);
      return countLuecken(imA.luecken, imA.netz);
    },
    [abschnitte, einheiten, fuehrungsstelle, stellen, skizze, luecken, netz.luecken],
  );
  const fassung = useFassungAmPlan({
    einsatzId,
    frei: freigabe.zustand === 'frei',
    sicht: fassungsSicht,
    live,
    plan: 'kommunikationsplan',
    ausschnitt: ausschnitt?.kennung ?? null,
    setAusschnitt: sicht.setAusschnitt,
    ausschnittOptionen: ausschnittWahl,
    darfSchreiben,
    ohneVerbindung,
    lueckenFuer,
  });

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

  const datenstand = gemeinsamerDatenstand(...quellen.zeitstempel);
  const entfernFehler = stelleEntfernen.error ?? verbindungEntfernen.error;
  const grund = ansehen ? null : !darfSchreiben ? KEIN_SCHREIBRECHT_IM_EINSATZ : null;
  // Ein Kopf, zwei Orte: am Schirm in der Zeile der Reiter, im Druck auf dem Blatt (LLH-2603).
  const planKopf: PlanKopfProps = {
    fassung: fassung.kopf,
    grund,
    luecken: lueckenImKopf,
    folge,
    nurLuecken: sicht.nurLuecken,
    onNurLuecken: sicht.setNurLuecken,
    ausschnitt: {
      wert: ausschnitt?.kennung ?? null,
      optionen: ausschnittWahl,
      onWechsel: sicht.setAusschnitt,
    },
  };
  const hinzufuegen: MenueEintrag<'abschnitt' | 'einheit' | 'stelle'>[] = [
    {
      key: 'abschnitt',
      label: 'Abschnitt',
      ...(!recht.einsatzabschnitte ? { gesperrt: true as const } : {}),
    },
    { key: 'einheit', label: 'Einheit', ...(!recht.einheiten ? { gesperrt: true as const } : {}) },
    {
      key: 'stelle',
      label: 'Externe Stelle',
      ...(!recht.fernmeldewesen || stellen.zustand !== 'daten' ? { gesperrt: true as const } : {}),
    },
  ];

  return (
    // Druckwurzel (LFH-22): Mechanik in `druck/druck.css`, Eigenheiten in
    // `kommunikationsplanPrint.css`.
    <div className="kommunikationsplan-print-root" data-lfh="druckwurzel">
      <EinsatzSeite
        titel={modulName('fernmeldewesen')}
        dataUpdatedAt={datenstand}
        weitere={{
          name: 'Weitere Aktionen zum Kommunikationsplan',
          eintraege: [...fassung.nebenwege, ...druckWege],
        }}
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
          <span style={{ display: 'inline-flex', gap: token.marginXS }}>
            {fassung.knoepfe}
            {darfSchreiben && !ansehen && (
              <MenueAusloeser
                label="Stelle hinzufügen"
                zugaenglicherName="Stelle hinzufügen"
                eintraege={hinzufuegen}
                gesperrt={ohneVerbindung}
                onWahl={(key) =>
                  oeffne(
                    key === 'abschnitt'
                      ? { art: 'abschnitt' }
                      : key === 'einheit'
                        ? { art: 'einheit', abschnittId: null }
                        : { art: 'stelle' },
                  )
                }
              />
            )}
          </span>
        }
      >
        <FernmeldewesenReiter
          einsatzId={einsatzId}
          aktiv="kommunikationsplan"
          className="kommunikationsplan-no-print"
          flaecheId={reiterflaecheId}
          zusatz={<PlanKopf {...planKopf} sichtbarkeit="schirm" />}
        />
        <div
          role="tabpanel"
          id={reiterflaecheId}
          aria-label="Kommunikationsplan"
          className="kommunikationsplan-blatt"
        >
          <Druckkopf
            dokumentart="Kommunikationsplan"
            einsatz={einsatz}
            sichtbarkeit="druck"
            zeilen={[
              {
                etikett: 'Stand',
                wert: zeitpunkt(fassung.stand ?? datenstandAufServeruhr(datenstand), konventionen),
              },
            ]}
          />
          <div style={{ marginBlockEnd: token.margin }}>
            <PlanKopf {...planKopf} sichtbarkeit="druck" />
          </div>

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
          {netz.fehlend.length > 0 && (
            <p className="lfh-org__gedaempft" data-lfh="kommunikationsplan-fehlend">
              {netz.fehlend.map((f) => `${f.name} ${ZUSTAND_GRUND[f.zustand]}`).join(' · ')}
            </p>
          )}
          {umgliedern.quittung && (
            <div className="kommunikationsplan-no-print" style={{ marginBlockEnd: token.margin }}>
              <QuittungsZeile
                quittung={umgliedern.quittung}
                onRueckgaengig={umgliedern.rueckgaengig}
                onSchliessen={umgliedern.schliesse}
              />
            </div>
          )}

          {/* Im Druck ohne Eingabe am Ort: kein „+ Mobil“, Nummern als Text, Lücken als Marke. */}
          {druckt ? (
            <OrganigrammAnsicht o={gezeigt} handlungen={handlungen} handy={false} />
          ) : (
            <EingabeAmOrtBereich
              einsatzId={einsatzId}
              nurLesen={ansehen ? FASSUNG_NICHT_AENDERBAR : null}
            >
              <OrganigrammAnsicht
                o={gezeigt}
                handlungen={handlungen}
                handy={handy}
                offen={offenAmHandy}
                onUmschalten={umschalten}
              />
            </EingabeAmOrtBereich>
          )}
        </div>
      </EinsatzSeite>

      {fassung.dialog}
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
      {dialog?.art === 'abschnitt' && (
        <AbschnittAnlegenModal
          open
          einsatzId={einsatzId}
          abschnitte={[...abschnittDaten]}
          onAngelegt={() => undefined}
          onClose={schliessen}
        />
      )}
      {dialog?.art === 'einheit' && (
        <EinheitAnlegenModal
          einsatzId={einsatzId}
          abschnitte={abschnittDaten}
          abschnittId={dialog.abschnittId}
          onSchliessen={schliessen}
        />
      )}
      {dialog?.art === 'zuordnen' && (
        <SprechgruppeZuordnenDialog
          einsatzId={einsatzId}
          netz={netz}
          sprechgruppeId={dialog.sprechgruppeId}
          aktionen={skizzenAktionen}
          gesperrtGrund={
            skizzenAktionen
              ? null
              : ohneVerbindung
                ? OHNE_VERBINDUNG_NICHT_AENDERBAR
                : KEIN_SCHREIBRECHT_IM_EINSATZ
          }
          onSchliessen={schliessen}
        />
      )}
    </div>
  );
}
