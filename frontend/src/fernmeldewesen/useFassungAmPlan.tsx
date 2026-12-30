import { Button, Drawer, Popover } from 'antd';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { AbrufZustand } from '../api/abrufZustand';
import type { FernmeldeFassungDokument, FernmeldePlan } from '../api/types';
import { useDrucken } from '../components/druck/useDrucken';
import { useNebenwegeImMenue, type Nebenweg } from '../components/EinsatzSeite';
import { useRollen } from '../components/instrument';
import { useMinutenTakt } from '../components/useMinutenTakt';
import { funkplanPfad, kommunikationsplanPfad } from '../routing/deeplinks';
import { bildeAusschnitt, type AusschnittOption } from './ausschnitt';
import FassungAusgebenDialog, { PLAN_NAME } from './FassungAusgebenDialog';
import { FassungenListe, FassungImKopf } from './Fassungen';
import { fassungQuellen } from './fassungQuellen';
import { fassungStatus, geltendFuerSicht } from './fassungStand';
import { aenderungenSeit } from './fassungVergleich';
import {
  FASSUNG_PARAM,
  useFassungDokument,
  useFassungenListe,
  useFassungenVorhalten,
  useFassungImCache,
  type FassungsSicht,
} from './useFassungen';
import type { NetzQuellen } from './useNetzQuellen';
import { AUSSCHNITT_PARAM } from './usePlanSicht';

/** Grund an Lücken und gesperrten Schreibwegen, solange eine Fassung angesehen wird. */
export const FASSUNG_NICHT_AENDERBAR = 'Fassung, nicht änderbar';

/**
 * Die Fassungen an einer Plan-Seite (LLH-2604): Angabe im Plankopf, Knöpfe „Fassungen“ und
 * „Ausgeben …“ im Seitenkopf, der Dialog und der Druck nach dem Ausgeben. Kommunikationsplan,
 * Funkplan und Skizze teilen ihn; die Seite holt vorher mit `useFassungsSicht` die Quellen
 * (angesehene Fassung oder live) und rechnet damit wie bisher.
 */
export interface FassungAmPlanEingabe {
  einsatzId: number;
  /** Fernmeldewesen freigegeben (sonst keine Abfrage). */
  frei: boolean;
  sicht: FassungsSicht;
  /** Die Live-Quellen (`useNetzQuellen`), auch während eine Fassung angesehen wird. */
  live: NetzQuellen;
  plan: FernmeldePlan;
  /** Der Ausschnitt der Seite (`ab-<id>` oder `null`). */
  ausschnitt: string | null;
  setAusschnitt: (kennung: string | null) => void;
  ausschnittOptionen: readonly AusschnittOption[];
  /** Schreibrecht im Fernmeldewesen (ohne Rücksicht auf die Verbindung). */
  darfSchreiben: boolean;
  ohneVerbindung: boolean;
  /** Lücken im Ausschnitt, gerechnet auf den Live-Quellen. */
  lueckenFuer: (kennung: string | null) => { zustand: AbrufZustand; anzahl: number | null };
}

export interface FassungAmPlan {
  /** Wird eine Fassung angesehen? Dann ist die Seite lesend. */
  ansehen: boolean;
  /** Inhalt für `PlanKopfProps.fassung`. */
  kopf: ReactNode;
  /** „Fassungen“ und „Ausgeben …“ als Knöpfe im Seitenkopf; leer, wo der Kopf bündelt. */
  knoepfe: ReactNode;
  /**
   * Dieselben Wege für „Weitere“, wo der Kopf seine Nebenwege bündelt (unter `md`, Stufen 48/72):
   * dort stünden drei Knöpfe nebeneinander über den Rand (`frontend/AGENTS.md`, Aktionen).
   * „Fassungen“ öffnet dann die Liste in einem Drawer (nur ansehen).
   */
  nebenwege: Nebenweg[];
  /** Der Dialog „Ausgeben“, solange offen. */
  dialog: ReactNode;
  /** Stand der angesehenen Fassung (Serverzeit) für den Druckkopf. */
  stand: string | null;
}

function planPfad(einsatzId: number, plan: FernmeldePlan): string {
  if (plan === 'kommunikationsplan') return kommunikationsplanPfad(einsatzId);
  return funkplanPfad(einsatzId, plan === 'skizze' ? { ansicht: 'skizze' } : {});
}

function mitFassung(pfad: string, nummer: number, ausschnitt: string | null): string {
  const [basis, query = ''] = pfad.split('?');
  const p = new URLSearchParams(query);
  p.set(FASSUNG_PARAM, String(nummer));
  if (ausschnitt) p.set(AUSSCHNITT_PARAM, ausschnitt);
  return `${basis}?${p.toString()}`;
}

export function useFassungAmPlan({
  einsatzId,
  frei,
  sicht,
  live,
  plan,
  ausschnitt,
  setAusschnitt,
  ausschnittOptionen,
  darfSchreiben,
  ohneVerbindung,
  lueckenFuer,
}: FassungAmPlanEingabe): FassungAmPlan {
  const { token } = useRollen();
  const navigate = useNavigate();
  const jetzt = useMinutenTakt();
  const liste = useFassungenListe(einsatzId, frei);
  const fassungen = useMemo(() => liste.data ?? [], [liste.data]);
  const status = useMemo(() => fassungStatus(fassungen, jetzt), [fassungen, jetzt]);
  const ansehen = sicht.nummer != null;

  // Ohne Netz (LLH-2606): die geltenden und kommenden Fassungen aller Ausschnitte vorhalten; in der
  // Liste lässt sich ohne Netz nur ansehen, was im Cache liegt.
  const vorzuhalten = useMemo(
    () => fassungen.filter((f) => status.get(f.nummer) !== 'abgeloest').map((f) => f.nummer),
    [fassungen, status],
  );
  useFassungenVorhalten(einsatzId, vorzuhalten);
  const imCache = useFassungImCache(einsatzId);

  // Arbeitsstand: die geltende Fassung der Sicht und wie viel sich seitdem geändert hat.
  const geltend = ansehen ? null : geltendFuerSicht(fassungen, ausschnitt, jetzt);
  const geltendDokument = useFassungDokument(einsatzId, geltend?.nummer);
  const seitdem = useMemo(() => {
    if (!geltendDokument.data) return null;
    const alt = fassungQuellen(geltendDokument.data.daten);
    const zeilen = aenderungenSeit(alt, live, {
      alt: bildeAusschnitt(alt, ausschnitt)?.elemente,
      neu: bildeAusschnitt(live, ausschnitt)?.elemente,
    });
    return zeilen?.length ?? null;
  }, [geltendDokument.data, live, ausschnitt]);

  // Nach dem Ausgeben: die neue Fassung ansehen und drucken, sobald sie dasteht.
  // Wechselt die Seite dafür (Plan der Seite nicht ausgegeben), reist der Wunsch im
  // Navigationszustand mit.
  const location = useLocation();
  const mitgereist = (location.state as { fassungDrucken?: number } | null)?.fassungDrucken;
  const { drucken } = useDrucken();
  const [druckFuer, setDruckFuer] = useState<number | null>(mitgereist ?? null);
  useEffect(() => {
    if (druckFuer == null || sicht.nummer !== druckFuer || sicht.zustand !== 'daten') return;
    setDruckFuer(null);
    drucken();
    // Der Wunsch gilt einmal: Zurück und Neuladen drucken nicht erneut.
    if (mitgereist != null) {
      void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }
  }, [druckFuer, sicht.nummer, sicht.zustand, drucken, mitgereist, navigate, location]);

  const [dialogOffen, setDialogOffen] = useState(false);
  const [listeOffen, setListeOffen] = useState(false);
  const imMenue = useNebenwegeImMenue();

  const zeige = (
    nummer: number,
    abschnitt: string | null,
    plaene: readonly FernmeldePlan[],
    druck = false,
  ) => {
    setListeOffen(false);
    if (plaene.includes(plan)) {
      if (druck) setDruckFuer(nummer);
      sicht.setNummer(nummer);
      setAusschnitt(abschnitt);
      return;
    }
    navigate(mitFassung(planPfad(einsatzId, plaene[0] ?? plan), nummer, abschnitt), {
      state: druck ? { fassungDrucken: nummer } : undefined,
    });
  };

  const angesehen = sicht.fassung;
  const planFehlt = angesehen != null && !angesehen.plaene.includes(plan);
  const kopf = (
    <>
      <FassungImKopf
        angesehen={angesehen}
        angesehenStatus={angesehen ? status.get(angesehen.nummer) : undefined}
        geltend={geltend}
        seitdem={seitdem}
        stand={null}
        onZumArbeitsstand={() => sicht.setNummer(undefined)}
      />
      {planFehlt && <span data-lfh="fassung-ohne-plan">· {PLAN_NAME[plan]} nicht ausgegeben</span>}
      {ansehen && sicht.zustand === 'fehler' && (
        <span data-lfh="fassung-fehler">Fassung {sicht.nummer} nicht geladen</span>
      )}
    </>
  );

  const ausgebenGesperrt = ohneVerbindung || ansehen || !liste.data;
  const fassungsListe = (
    <FassungenListe
      fassungen={fassungen}
      status={status}
      angesehen={sicht.nummer}
      nichtGeladen={ohneVerbindung ? (n) => !imCache(n) : undefined}
      onAnsehen={(n) => {
        const f = fassungen.find((x) => x.nummer === n);
        if (f) zeige(n, f.ausschnitt ?? null, f.plaene);
      }}
    />
  );
  const nebenwege: Nebenweg[] = imMenue
    ? [
        {
          key: 'fassungen',
          label: 'Fassungen …',
          onWahl: () => setListeOffen(true),
          ...(liste.data ? {} : { gesperrt: true as const }),
        },
        ...(darfSchreiben
          ? [
              {
                key: 'fassung-ausgeben',
                label: 'Ausgeben …',
                onWahl: () => setDialogOffen(true),
                ...(ausgebenGesperrt ? { gesperrt: true as const } : {}),
              },
            ]
          : []),
      ]
    : [];
  const knoepfe = imMenue ? (
    <Drawer
      title="Fassungen"
      open={listeOffen}
      onClose={() => setListeOffen(false)}
      placement="bottom"
      size="auto"
      destroyOnHidden
      // Sonst stünden Kopf und Schließen bei viel Inhalt über dem oberen Rand.
      styles={{ section: { maxHeight: '100dvh' }, body: { paddingBlock: token.paddingSM } }}
    >
      {fassungsListe}
    </Drawer>
  ) : (
    <span style={{ display: 'inline-flex', gap: token.marginXS }}>
      <Popover
        trigger="click"
        open={listeOffen}
        onOpenChange={setListeOffen}
        placement="bottomRight"
        title="Fassungen"
        content={<div style={{ minWidth: 360 }}>{fassungsListe}</div>}
      >
        <Button data-lfh="fassungen-knopf" disabled={!liste.data}>
          Fassungen
        </Button>
      </Popover>
      {darfSchreiben && (
        <Button
          data-lfh="fassung-ausgeben"
          disabled={ausgebenGesperrt}
          onClick={() => setDialogOffen(true)}
        >
          Ausgeben …
        </Button>
      )}
    </span>
  );

  const dialog =
    dialogOffen && !ansehen ? (
      <FassungAusgebenDialog
        einsatzId={einsatzId}
        live={live}
        fassungen={fassungen}
        plan={plan}
        ausschnitt={ausschnitt}
        ausschnittOptionen={ausschnittOptionen}
        lueckenFuer={lueckenFuer}
        onAusgegeben={(dok: FernmeldeFassungDokument) => {
          setDialogOffen(false);
          zeige(dok.nummer, dok.ausschnitt ?? null, dok.plaene, true);
        }}
        onSchliessen={() => setDialogOffen(false)}
      />
    ) : null;

  return { ansehen, kopf, knoepfe, nebenwege, dialog, stand: angesehen?.stand_at ?? null };
}
