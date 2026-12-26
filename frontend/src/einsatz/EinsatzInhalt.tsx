import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { use, type ReactNode } from 'react';
import { Outlet, useLocation } from 'react-router';
import { NetzFehler } from '../api/client';
import { ladeEinstellungen, ladeMitglieder } from '../api/einsaetze';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzAnzeige, ModulFreigaben } from '../api/types';
import { EinsatzAnzeigeProvider } from '../anzeige/AnzeigeKonventionenContext';
import { SeitenSackgasse, SeitenSkeleton } from '../components/SeitenZustand';
import { sprungzielInhalt } from '../components/SprungZumInhalt';
import { einsaetzePfad, einsatzEinstellungenPfad, einsatzModulPfad } from '../routing/deeplinks';
import UnwetterHinweis from '../wetter/UnwetterHinweis';
import {
  ArbeitsmodusProvider,
  EinsatzRahmenProvider,
  ImEinsatzRahmenProvider,
} from './EinsatzRahmenKontext';
import ModulGesperrt from './ModulGesperrt';
import {
  freiesRueckwegModul,
  istModulAusblendbar,
  istModulGesperrt,
  modulZielRoute,
  type ModulEintrag,
} from './modulRegistry';
import ModulWechselGerippe from './ModulWechselGerippe';
import { NeuerRahmenContext } from './neuerRahmen';
import { NichtGefundenProvider } from './nichtGefundenContext';
import { sackgasseBeiFehler } from './sackgasse';
import {
  darfModuleVerwalten,
  liestModul,
  mitgliedVerwaltetModule,
  mitgliedVerwaltetZugriff,
} from './schreibrecht';
import type { EinsatzRahmenKern } from './useEinsatzRahmen';

/**
 * Was in jedem Einsatzrahmen an der Stelle der Seite steht: die Kontexte des Rahmens, der
 * Modulwächter und das `<Outlet />`. Beide Rahmen legen es in ihr Inhaltsgebiet, damit eine Seite
 * im neuen Rahmen dasselbe vorfindet wie im alten.
 */
export default function EinsatzInhalt({
  einsatzId,
  kern,
  nachSeite,
}: {
  einsatzId: number;
  kern: EinsatzRahmenKern;
  /** Steht direkt nach der Seite oder ihrer Sperre, nicht nach einem Gerippe (`SeiteContext`). */
  nachSeite?: ReactNode;
}) {
  const {
    einsatz,
    benutzer,
    freigaben: modulFreigaben,
    freigabenQuery: modulFreigabenQuery,
    modul: aktuellesModul,
    arbeitsmodus,
    nichtGefundenMarke,
  } = kern;
  const ort = useLocation();
  // Eine neue Seite steht schon jetzt mit Titel und Tasten da; kämen sie nach, rückte sie.
  const neuesGerippe = use(NeuerRahmenContext)?.gerippe(ort);
  return (
    <EinsatzAnzeigeProvider einsatzId={einsatzId}>
      <EinsatzRahmenProvider value={einsatz}>
        {/* Auch während des Ladens: die Seite zeigt unter `md` nur den Rückweg (LLH-1728, D6). */}
        <ImEinsatzRahmenProvider value>
          <ArbeitsmodusProvider value={arbeitsmodus}>
            <NichtGefundenProvider value={nichtGefundenMarke}>
              {/* Neue Unwetterwarnung am Einsatzort → ein Hinweis in der AlarmZentrale (LFH-663).
               Im Rahmen, weil nur er für den ganzen Einsatz steht; im Provider, weil der Text
               Zeitzone und Zeitformat des Einsatzes trägt. */}
              <UnwetterHinweis
                einsatzId={einsatzId}
                benutzer={benutzer}
                freigaben={modulFreigaben}
              />
              {/* Modulwächter (LFH-888, Spec `modul-freigabe`, D1 in
               `openspec/changes/archive/2026-10-04-lfh-888-modulwaechter-gesperrte-sprungziele/design.md`):
               meldet der Server für das Modul der Route `zugriff: false`, steht der Hinweis an der
               Stelle der Seite — auch für Unterrouten (`modulAusPfad`). Solange die Freigaben laden, wartet der
               Rahmen (sonst ginge beim Kaltstart die Anfrage der Seite an ein gesperrtes Modul
               raus); Einsatzdaten und Einstellungen sind nie gesperrt und warten nicht. Ein
               gescheiterter oder pausierter Abruf (offline) sperrt nicht, dann bleibt der
               403-Zustand der Seite das Netz. */}
              {aktuellesModul &&
              istModulAusblendbar(aktuellesModul.key) &&
              modulFreigabenQuery.isLoading ? (
                (neuesGerippe ?? (
                  <div data-testid="modulwaechter-laedt">
                    <SeitenSkeleton />
                  </div>
                ))
              ) : aktuellesModul && istModulGesperrt(aktuellesModul, modulFreigaben) ? (
                <>
                  <GesperrtesModul
                    einsatzId={einsatzId}
                    modul={aktuellesModul}
                    freigaben={modulFreigaben!}
                    darfFreigabenVerwalten={darfModuleVerwalten(einsatz, benutzer)}
                    liestNicht={!liestModul(einsatz, benutzer, aktuellesModul.key)}
                  />
                  {nachSeite}
                </>
              ) : (
                // Modulwechsel zeigt sofort Kopf und Gerippe (LLH-1838, Spec
                // `seiten-zustaende`): nach Wächter und Sperre, damit beide Vorrang behalten.
                <ModulWechselGerippe modul={aktuellesModul}>
                  <Outlet />
                  {nachSeite}
                </ModulWechselGerippe>
              )}
            </NichtGefundenProvider>
          </ArbeitsmodusProvider>
        </ImEinsatzRahmenProvider>
      </EinsatzRahmenProvider>
    </EinsatzAnzeigeProvider>
  );
}

/**
 * Der Wächter-Hinweis mit Rückweg (LFH-888, design.md D3): das freie Standardmodul, sonst der
 * Überblick, sonst das erste freie Modul. Der Knopf erscheint erst nach dem Laden der
 * Einstellungen — sonst zeigte er kurz auf den Überblick und wechselte unter dem Zeigefinger
 * (wie `ModulStub`).
 */
function GesperrtesModul({
  einsatzId,
  modul,
  freigaben,
  darfFreigabenVerwalten,
  liestNicht,
}: {
  einsatzId: number;
  modul: ModulEintrag;
  freigaben: ModulFreigaben;
  /** `darfModuleVerwalten`: dann führt ein zweiter Knopf zu Einstellungen › Module (LFH-1078). */
  darfFreigabenVerwalten: boolean;
  /** Die eigene Rolle liest das Modul nicht (LLH-2526, `liestModul`). */
  liestNicht: boolean;
}) {
  const { data, isLoading } = useQuery({
    queryKey: einsatzKeys.einstellungen(einsatzId),
    queryFn: () => ladeEinstellungen(einsatzId),
  });
  // Wen man fragt (LLH-1819): die Mitglieder, die Module freigeben (`incident:modules`, LLH-2282).
  // Nur wer nicht selbst
  // freigibt, braucht sie. Lädt die Liste noch oder scheitert sie (etwa ohne Netz), steht der Satz
  // ohne Namen.
  const mitgliederQuery = useQuery({
    queryKey: einsatzKeys.mitglieder(einsatzId),
    queryFn: () => ladeMitglieder(einsatzId),
    enabled: !darfFreigabenVerwalten || liestNicht,
  });
  const einsatzleitung = mitgliederQuery.data
    ?.filter(mitgliedVerwaltetModule)
    .map((m) => m.anzeigename);
  const ziel = freiesRueckwegModul(freigaben, data?.standard_modul);
  return (
    <ModulGesperrt
      modul={modul}
      ausgeblendet={freigaben[modul.key]?.sichtbar === false}
      liestNicht={liestNicht}
      zugriffVerwalter={mitgliederQuery.data
        ?.filter(mitgliedVerwaltetZugriff)
        .map((m) => m.anzeigename)}
      rueckweg={
        isLoading
          ? undefined
          : {
              pfad: einsatzModulPfad(einsatzId, modulZielRoute(ziel)),
              label: `${ziel.label} öffnen`,
            }
      }
      freigabenPfad={
        darfFreigabenVerwalten ? einsatzEinstellungenPfad(einsatzId, 'module') : undefined
      }
      einsatzleitung={einsatzleitung}
    />
  );
}

/**
 * Steht anstelle des ganzen Rahmens: die Kindseite liest denselben Einsatz aus demselben Cache
 * und stellte sonst eine zweite Fehlermeldung daneben. Hinter einem kaputten Einsatz führt die
 * ganze Navigation ins Leere, deshalb die Großform statt eines Banners.
 * Wann, sagt `isNichtGeladen` (`api/abrufZustand.ts`), NICHT „keine Daten": während des Abrufs ist
 * `einsatz` regulär leer.
 * Ohne Netz und ohne vorgehaltenen Einsatz hält TanStack den Abruf an, statt ihn scheitern zu
 * lassen (LLH-2376): auch das ist „nicht geladen", sonst meldete jede Kindseite „Einsatz nicht
 * gefunden oder kein Zugriff". Grund ist dann der Netzfehler; mit dem Netz lädt der Einsatz
 * von selbst.
 * Auch die Sackgasse ist das Ziel des Sprunglinks (`SprungZumInhalt.tsx`): ohne Rahmen gäbe es
 * sonst keins, und „Zum Inhalt springen“ täte nichts. Ein schlichtes `main` ohne Polsterung: die
 * Sackgasse steht wie vorher.
 */
export function EinsatzNichtGeladen({
  einsatzQuery,
}: {
  einsatzQuery: UseQueryResult<EinsatzAnzeige>;
}) {
  // Fehlendes Recht und „gibt es nicht“ bieten keinen Neuversuch; der 403 nennt, wer den
  // Zugriff vergibt (LLH-1819, `sackgasse.ts`).
  const lage = sackgasseBeiFehler(einsatzQuery.error ?? new NetzFehler());
  return (
    <main {...sprungzielInhalt}>
      <SeitenSackgasse
        titel={lage.titel}
        hinweis={lage.hinweis}
        neutral={lage.gesperrt}
        onWiederholen={lage.wiederholbar ? () => void einsatzQuery.refetch() : undefined}
        rueckweg={{ pfad: einsaetzePfad(), label: 'Zur Einsatzliste' }}
      />
    </main>
  );
}
