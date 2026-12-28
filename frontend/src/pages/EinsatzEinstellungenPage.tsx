import { Breadcrumb, theme } from 'antd';
import { use, useCallback, useId } from 'react';
import { Segmentleiste } from '../components/instrument';
import {
  Link,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
  useOutletContext,
  useParams,
  useSearchParams,
} from 'react-router';
import { useQuery } from '@tanstack/react-query';
import EinsatzSeite from '../components/EinsatzSeite';
import { SeitenFehler } from '../components/SeitenZustand';
import { ladeEinsatz, ladeEinstellungen } from '../api/einsaetze';
import { einsatzKeys } from '../api/queryKeys';
import { useAuth } from '../auth/AuthContext';
import { darfEinsatzVerwalten } from '../einsatz/schreibrecht';
import {
  EINSTELLUNGEN_SEKTIONEN,
  einsatzEinstellungenPfad,
  type EinstellungenSektion,
} from '../routing/deeplinks';
import type { EinsatzEinstellungen } from '../api/types';
import {
  einsatzRechteGrund,
  fehlendesRechtGrund,
  type FehlendesRecht,
} from '../components/nurAnsicht';
import { RechteHinweis } from '../components/SpeicherHinweis';
import { modulName } from '../einsatz/modulRegistry';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';

/**
 * Datenkontext der Einstellungs-Sektionen.
 *
 * **Bewusst ein Hook, kein `useOutletContext`.** Jede Sektion stellt ihre Queries selbst und hat
 * ihren eigenen Lade-/Fehler-Riegel. Das schließt eine Falle: `Form initialValues` wird genau
 * einmal beim Mount gelesen. Eine Sektion, die ohne Daten montiert, zeigt ein leeres Formular, und
 * der nächste Klick auf Speichern schickt einen Vollersatz-PUT aus lauter `null`. TanStack führt
 * gleiche Query-Keys zusammen, der doppelte Aufruf kostet keinen zweiten Request.
 */
interface EinstellungenDaten {
  laedt: boolean;
  einsatz?: Awaited<ReturnType<typeof ladeEinsatz>>;
  einstellungen?: EinsatzEinstellungen;
  /** Einsatz läuft noch — abgeschlossene Einsätze sind eingefroren. */
  istAktiv: boolean;
  /** Verwaltungsrecht am Einsatz (`darfEinsatzVerwalten`, schließt „aktiv" ein): der Admin nur
      der Einsatz-Org. */
  darfBearbeiten: boolean;
  /**
   * Grund des `RechteHinweis` einer Sektion: am Spiegel die führende Instanz, abgeschlossen der
   * Abschluss, sonst das fehlende Recht `fehlt` (Vorgabe: die Einstellungen selbst, also
   * `incident:edit`; LLH-2282). Ein Rechte-Grund unter dem Band des Spiegels widerspräche ihm
   * (LLH-1675).
   */
  rechteGrund: (fehlt?: FehlendesRecht) => string;
  neuLaden: () => void;
}

export function useEinstellungenDaten(einsatzId: number): EinstellungenDaten {
  const { benutzer } = useAuth();
  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const einstellungenQuery = useQuery({
    queryKey: einsatzKeys.einstellungen(einsatzId),
    queryFn: () => ladeEinstellungen(einsatzId),
  });
  return {
    laedt: einsatzQuery.isLoading || einstellungenQuery.isLoading,
    einsatz: einsatzQuery.data,
    einstellungen: einstellungenQuery.data,
    istAktiv: einsatzQuery.data?.status === 'aktiv',
    darfBearbeiten: darfEinsatzVerwalten(einsatzQuery.data, benutzer),
    rechteGrund: (fehlt = 'einsatz-einstellungen') =>
      einsatzQuery.data ? einsatzRechteGrund(einsatzQuery.data, fehlt) : fehlendesRechtGrund(fehlt),
    neuLaden: () => {
      void einsatzQuery.refetch();
      void einstellungenQuery.refetch();
    },
  };
}

/**
 * Erklärt die fehlende Berechtigung auf allen Sektionen mit Verwaltungsrecht gleich. Ausgegraut
 * allein nennt keinen Grund; der Text steht einmal, damit er nicht auseinanderläuft.
 */
export const RECHTE_TEXT = fehlendesRechtGrund('incident:edit');

/**
 * Einmal-Auftrag an die Sektionen (LFH-1170): `mitgliedAufnehmen` kommt aus `?neu=1`, dem Ziel der
 * Schnellaktion „Mitglied aufnehmen“. Gelesen wird im Layout, weil der Schnellaktionen-Guard den
 * Leser über den Dateinamen dem Modul `einsatz-einstellungen` zuordnet.
 *
 * Der Context trägt nur dieses Signal und keine Daten; die Falle aus {@link useEinstellungenDaten}
 * (ein Formular, das ohne Daten montiert) betrifft ihn nicht.
 */
export interface EinstellungenAuftrag {
  mitgliedAufnehmen: boolean;
  /** Räumt den Auftrag aus der Adresse (`replace`): ein Neuladen öffnet nicht noch einmal. */
  clearAuftrag: () => void;
}

const KEIN_AUFTRAG: EinstellungenAuftrag = { mitgliedAufnehmen: false, clearAuftrag: () => {} };

/** Der Auftrag des Layouts; außerhalb des Layouts (Einzeltests einer Sektion) keiner. */
export function useEinstellungenAuftrag(): EinstellungenAuftrag {
  return useOutletContext<EinstellungenAuftrag | undefined>() ?? KEIN_AUFTRAG;
}

/** Aktive Sektion aus dem Pfad: `/einsaetze/1/einstellungen/verhalten` → `verhalten`. */
function sektionAus(pathname: string): EinstellungenSektion {
  // Kein `.at(-1)`: `tsconfig.lib` steht auf ES2020, die Methode bricht dort den Typecheck.
  const teile = pathname.split('/').filter(Boolean);
  const letztes = teile[teile.length - 1];
  const treffer = EINSTELLUNGEN_SEKTIONEN.find((s) => s.key === letztes);
  return treffer?.key ?? EINSTELLUNGEN_SEKTIONEN[0].key;
}

/**
 * Sektions-Layout der Einsatz-Einstellungen: drei Formular-Sektionen, die sich einen
 * Vollersatz-Merge teilen (`einstellungen/einsatzEinstellungenForm.ts`), und die Modulliste als
 * eigene Sektion — sie speichert je Zeile sofort und gehört nicht unter einen Speichern-Knopf.
 *
 * **Der Kopf-Aktionen-Slot bleibt leer.** Die Speichern-Leiste liegt sticky am unteren Rand der
 * Sektion und damit im `<form>`; nur so sendet Enter ab (ein Knopf im Kopf-Slot liegt außerhalb des
 * `<form>`).
 *
 * Die aktive Sektion kommt aus der URL, nicht aus eigenem State (Muster `AdminLayout`) — ein
 * zweiter Zustand ginge bei jedem Deeplink auseinander.
 *
 * Im neuen Rahmen fehlt der Reiter „Umstände“ (LLH-2688): Licht, Hand und Helligkeit stehen dort
 * allein im Blatt „Umstände“ des Kopfs. Eine Adresse auf den Reiter führt auf die erste Sektion.
 */
export default function EinsatzEinstellungenPage() {
  const { id } = useParams();
  const { token } = theme.useToken();
  const einsatzId = Number(id);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const daten = useEinstellungenDaten(einsatzId);
  const aktiv = sektionAus(pathname);
  const isNeuerRahmen = use(NeuerRahmenContext) !== null;
  const sektionen = isNeuerRahmen
    ? EINSTELLUNGEN_SEKTIONEN.filter((s) => s.key !== 'anzeige')
    : EINSTELLUNGEN_SEKTIONEN;
  const panelId = useId();
  const [suche, setSuche] = useSearchParams();
  // `setSuche` wechselt mit jeder Suche (react-router), also auch dieses Callback. Keine Schleife:
  // der Effekt der Sektion ruft es nur, solange `mitgliedAufnehmen` gilt, und das räumt es selbst.
  const clearAuftrag = useCallback(
    () =>
      setSuche(
        (vorher) => {
          const rest = new URLSearchParams(vorher);
          rest.delete('neu');
          return rest;
        },
        { replace: true },
      ),
    [setSuche],
  );
  const auftrag: EinstellungenAuftrag = {
    mitgliedAufnehmen: suche.get('neu') === '1',
    clearAuftrag,
  };

  if (isNeuerRahmen && aktiv === 'anzeige') {
    return <Navigate to={einsatzEinstellungenPfad(einsatzId, sektionen[0]!.key)} replace />;
  }
  if (daten.laedt) return <ModulGerippeSeite modulKey="einsatz-einstellungen" />;
  if (!daten.einsatz) {
    return (
      <SeitenFehler
        text="Einstellungen nicht ladbar oder kein Zugriff"
        onWiederholen={daten.neuLaden}
      />
    );
  }

  return (
    <EinsatzSeite
      titel={modulName('einsatz-einstellungen')}
      // Der Pfad nennt den Einsatz (LFH-954); ein Satz „Einstellungen für …“ darunter wiederholte ihn.
      breadcrumb={
        <Breadcrumb
          items={[
            { title: <Link to="/einsaetze">Einsätze</Link> },
            { title: daten.einsatz.bezeichnung },
            { title: modulName('einsatz-einstellungen') },
          ]}
        />
      }
      // Reine Formularseite: ausdrücklich die schmale Lesebreite.
      breite="schmal"
      // Abgeschlossen ist alles eingefroren außer der Aufbewahrungsfrist: dort stünde „Nur Ansicht“
      // falsch, die Sektion nennt den Grund am gesperrten Feld selbst. Ebenso nicht in „Anzeige“
      // (LLH-1730): die Wahl gilt dem Gerät, nicht dem Einsatz. Bedingt statt `sichtbar`: ein
      // gesetzter `hinweis` reserviert in `EinsatzSeite` auch leer seinen Abstand.
      hinweis={
        !daten.istAktiv && aktiv !== 'aufbewahrung' && aktiv !== 'anzeige' ? (
          <RechteHinweis sichtbar text={daten.rechteGrund()} />
        ) : undefined
      }
    >
      {/* Die Reiter als Segmentleiste im Tablist-Modus. Die aktive Sektion kommt aus der URL;
          ein Wechsel (Klick oder Pfeiltaste) navigiert auf die Sektions-Route. Das eine
          Reiterfeld darunter trägt den `<Outlet>`: ein leeres Feld je inaktivem Reiter wäre für
          Hilfsmittel eine Beschriftung ohne Gegenstand. */}
      <Segmentleiste
        rolle="tablist"
        beschriftung="Einstellungsbereiche"
        wert={aktiv}
        onWechsel={(key) => navigate(einsatzEinstellungenPfad(einsatzId, key))}
        optionen={sektionen.map((s) => ({
          wert: s.key,
          label: s.label,
          steuert: panelId,
        }))}
        style={{ marginBottom: token.marginLG }}
      />
      <div
        role="tabpanel"
        id={panelId}
        aria-label={EINSTELLUNGEN_SEKTIONEN.find((s) => s.key === aktiv)?.label}
      >
        <Outlet context={auftrag} />
      </div>
    </EinsatzSeite>
  );
}
