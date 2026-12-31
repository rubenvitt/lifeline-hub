import { http, HttpResponse } from 'msw';
import type { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { AdresseSteht } from '../test/adresseSteht';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { setzeViewportBreite } from '../test/viewport';
import { formatiere } from '../anzeige/koordinaten';
import { EinsatzAnzeigeProvider } from '../anzeige/AnzeigeKonventionenContext';
import { offeneRueckfrage } from '../test/rueckfrage';
import type { KarteServerConfig } from '../api/karte';
import type { KartenflaecheProps } from './lagekarte/Kartenflaeche';
import { OBJEKT_GRUPPEN } from './lagekarte/objektsuche';
import LagekartePage, { kopfMeta, quellenMeldung } from './LagekartePage';
import { merkeZuletztVerwendet } from './lagekarte/zuletztVerwendet';
import { wortkatalog } from '../zeichen/wortkatalog';
import { einsatzFixture, freigabenFixture } from '../test/fixtures';
import { rechteFuer } from '../test/rechte';
import {
  ArbeitsmodusProvider,
  EinsatzRahmenProvider,
  type Arbeitsmodus,
} from '../einsatz/EinsatzRahmenKontext';

// URL.createObjectURL / revokeObjectURL fehlen in jsdom → Stubs direkt auf URL setzen (spyOn geht
// nicht, die Methoden existieren nicht).
(URL as unknown as Record<string, unknown>).createObjectURL = vi.fn(() => 'blob:mock-bild');
(URL as unknown as Record<string, unknown>).revokeObjectURL = vi.fn();

// Kartenflaeche mocken: kein WebGL. Der Stub exponiert Buttons, die die Callbacks mit festen Werten
// feuern; der Prop-Typ kommt vom echten Interface, ein Umbenennen bricht den Mock beim Kompilieren.
// Der imperative Handle trägt „Letzten Punkt zurück" und die erste Esc-Stufe, die über die
// Karten-Ref laufen.
const kartenHandle = vi.hoisted(() => ({
  punktZurueck: vi.fn(() => true),
  zeichnungVerwerfen: vi.fn(),
  // Esc beendet vor dem Verwerfen einen laufenden Zug an den Griffen (LLH-1891).
  zugBeenden: vi.fn(),
  // Abschnittsfokus (LLH-1057): Anflug auf einen Rahmen, gibt die Kamera davor zurück.
  fokussiere: vi.fn(() => ({ center: [8.5, 50] as [number, number], zoom: 9, bearing: 0 })),
  stelleKameraHer: vi.fn(),
}));

const PEGEL_UUID = vi.hoisted(() => '47174d8f-1b8e-4599-8a59-b580dd55bc87');
const KONTEXT_PUNKT = vi.hoisted(() => ({ lng: 8.6, lat: 50.1, quelle: 'maus' as const }));
/** Das Zeichen des Rettungswagens aus dem Wortkatalog (Kachel „Zuletzt“, LLH-2576). */
const RTW_SPEC = wortkatalog().find((e) => e.id === 'rtw')!.zeichenSpec;

/** Jede `flaechen`-Prop, die die Karte bekommt, in Render-Folge (LFH-945: Identität). */
const flaechenProps = vi.hoisted(() => [] as unknown[]);

/** Picker-Kosten (LFH-836): das Aufwärmen des Vokabulars, beobachtet statt gerechnet. */
const aufwaermen = vi.hoisted(() => ({ abbrechen: vi.fn(), start: vi.fn() }));
vi.mock('./lagekarte/zeichenWahl', async (original) => ({
  ...(await original<typeof import('./lagekarte/zeichenWahl')>()),
  waermeVokabularAuf: () => {
    aufwaermen.start();
    return aufwaermen.abbrechen;
  },
}));

vi.mock('./lagekarte/Kartenflaeche', async () => {
  const { forwardRef, useImperativeHandle } = await import('react');
  return {
    default: forwardRef(function KartenStub(props: Partial<KartenflaecheProps>, ref) {
      useImperativeHandle(ref, () => kartenHandle as never, []);
      flaechenProps.push(props.flaechen);
      return (
        <div data-testid="kartenflaeche-stub">
          {/* Stand der laufenden Figur, wie die echte Karte ihn bei jedem Klick meldet. */}
          <button
            onClick={() =>
              props.onZeichnenStandAenderung?.({ punkte: 3, bereit: true, kannZurueck: true })
            }
          >
            stand-3
          </button>
          <button
            onClick={() =>
              props.onZeichnenStandAenderung?.({ punkte: 0, bereit: false, kannZurueck: false })
            }
          >
            stand-0
          </button>
          <div data-testid="attribution">{props.attribution ?? ''}</div>
          <div data-testid="bilder-count">{(props.bilder ?? []).length}</div>
          <div data-testid="startansicht">
            {props.startAnsicht === undefined ? 'offen' : JSON.stringify(props.startAnsicht)}
          </div>
          {/* bbox-Pfad: ob die Seite einen Ausschnitt hören will, und ein Auslöser, der einen
              Ausschnitt meldet wie die echte Karte nach `moveend`. */}
          {/* Anflugziel: der Koordinatensprung der Sprungpalette kommt als ?zentrum= an und
              muss hier als Ziel ankommen. */}
          <div data-testid="flyto">{JSON.stringify(props.flyToZiel ?? null)}</div>
          {/* Eigenposition (LFH-766): gezeichneter Punkt, eigener Anflug und eine Bedienung der
              Kamera, wie die echte Karte sie aus `movestart` meldet. */}
          <div data-testid="eigenposition">{JSON.stringify(props.eigenposition ?? null)}</div>
          <div data-testid="eigenposition-anflug">
            {JSON.stringify(props.eigenpositionAnflug ?? null)}
          </div>
          <button onClick={() => props.onBedienung?.()}>karte-bedienen</button>
          {/* Suchnadel der Ortssuche (LFH-638): was die Karte als Nadel zeichnen soll. */}
          <div data-testid="suchnadel">{JSON.stringify(props.suchnadel ?? null)}</div>
          <div data-testid="bbox-callback">{props.onBboxAenderung ? 'an' : 'aus'}</div>
          {/* Die echte Karte meldet Zoom und bbox im selben Zug (`Kartenflaeche.tsx`,
              `verarbeite`) — sonst bliebe eine zoom-gebundene Ebene (Energie) ohne gemeldeten
              Zoom fälschlich aus. */}
          <button
            onClick={() => {
              props.onZoomAenderung?.(10);
              props.onBboxAenderung?.('7.01,51.51,7.12,51.58');
            }}
          >
            bbox-melden
          </button>
          <button onClick={() => props.onKarteKlick?.({ lng: 8.6, lat: 50.1 })}>karte-klick</button>
          {/* Klick auf einen PEGELONLINE-Punkt der Fachebene (Schnellweg „Pegel festlegen“). */}
          <button
            onClick={() =>
              props.onFachebeneKlick?.(
                { titel: 'HANN. MÜNDEN', gewaesser: 'WESER', uuid: PEGEL_UUID },
                'pegelonline',
              )
            }
          >
            fachebene-pegel-klick
          </button>
          {/* Messen: welche Form die Karte bekommt, und ein Auslöser, der eine abgeschlossene
              Strecke von ~111 m meldet wie terra-draw beim Doppelklick. */}
          <div data-testid="messen">{props.messen ?? 'aus'}</div>
          <div data-testid="flaechenwahl">{props.flaechenwahl ? 'an' : 'aus'}</div>
          {/* Kreis (LLH-1043): Vorschau, wie die Karte sie bekommt. */}
          <div data-testid="kreis">{JSON.stringify(props.kreis ?? null)}</div>
          {/* Kontextmenü (LFH-776): an/aus, die Einträge an einer festen Stelle und ihre Wahl. */}
          <div data-testid="kontextmenue">
            {props.kontextmenue
              ? (props.kontextmenue.inhalt(KONTEXT_PUNKT).items ?? [])
                  .map((i) => (i && 'label' in i ? String(i.label) : ''))
                  .join('|')
              : 'aus'}
          </div>
          {props.kontextmenue &&
            ['kopieren', 'messen', 'kreis'].map((key) => (
              <button key={key} onClick={() => props.kontextmenue?.onWaehlen(key, KONTEXT_PUNKT)}>
                kontext-{key}
              </button>
            ))}
          {/* Langer Druck mit Schreibrecht: Schnellwahl am Punkt statt Menü (LLH-2576). */}
          <div data-testid="kontext-ort">{props.kontextmenue?.ort ? 'an' : 'aus'}</div>
          {props.kontextmenue?.ort && (
            <button
              onClick={() =>
                props.kontextmenue?.ort?.oeffnen(KONTEXT_PUNKT, {
                  x: 200,
                  y: 150,
                  breite: 1024,
                  hoehe: 700,
                })
              }
            >
              kontext-langer-druck
            </button>
          )}
          {props.kontextmenue?.ort && (
            <button onClick={() => props.kontextmenue?.ort?.schliessen()}>karte-bewegt</button>
          )}
          {props.messen && (
            <button
              onClick={() =>
                props.onMessung?.(
                  {
                    type: 'LineString',
                    coordinates: [
                      [9, 52],
                      [9, 52.001],
                    ],
                  },
                  true,
                )
              }
            >
              mess-fertig
            </button>
          )}
          {(props.markers ?? []).map((m) => (
            <button
              key={m.schluessel}
              data-gedaempft={m.gedaempft ? 'ja' : undefined}
              onClick={() => props.onMarkerKlick?.(m.schluessel)}
            >
              marker-{m.schluessel}
            </button>
          ))}
          {/* Polygon-Zeichnen: nur im aktiven Zeichenmodus feuerbar (spiegelt den echten Flow). */}
          {props.zeichnen && (
            <button
              onClick={() =>
                props.onFlaecheGezeichnet?.({
                  type: 'Polygon',
                  coordinates: [
                    [
                      [8.6, 50.1],
                      [8.7, 50.1],
                      [8.7, 50.2],
                      [8.6, 50.1],
                    ],
                  ],
                })
              }
            >
              flaeche-fertig
            </button>
          )}
          {/* Klick auf eine gerenderte Abschnittsfläche → onFlaecheKlick. */}
          {(props.flaechen ?? []).map((f) => (
            <button key={f.id} onClick={() => props.onFlaecheKlick?.(f.id)}>
              flaeche-{f.id}
            </button>
          ))}
          {/* Zone zeichnen: feuert je nach Modus eine Linien- oder Polygon-Geometrie. */}
          {props.zoneZeichnen && (
            <button
              onClick={() =>
                props.onZoneGezeichnet?.(
                  props.zoneZeichnen === 'linie'
                    ? {
                        type: 'LineString',
                        coordinates: [
                          [8.6, 50.1],
                          [8.7, 50.2],
                        ],
                      }
                    : {
                        type: 'Polygon',
                        coordinates: [
                          [
                            [8.6, 50.1],
                            [8.7, 50.1],
                            [8.7, 50.2],
                            [8.6, 50.1],
                          ],
                        ],
                      },
                )
              }
            >
              zone-fertig
            </button>
          )}
          {/* Klick auf eine gerenderte Zone → onZoneKlick. */}
          {(props.zonen ?? []).map((z) => (
            <button key={z.id} onClick={() => props.onZoneKlick?.(z.id)}>
              zone-{z.id}
            </button>
          ))}
        </div>
      );
    }),
  };
});

const eventSourceUrls: string[] = [];
class FakeEventSource {
  url: string;
  closed = false;
  constructor(url: string) {
    this.url = url;
    eventSourceUrls.push(url);
  }
  addEventListener() {}
  removeEventListener() {}
  close() {
    this.closed = true;
  }
}
beforeEach(() => {
  eventSourceUrls.length = 0;
  vi.stubGlobal('EventSource', FakeEventSource);
});
afterEach(() => vi.unstubAllGlobals());

const EINSATZ = einsatzFixture({
  bezeichnung: 'Test',
  einsatzort: 'ELW',
  einsatzort_lat: 50.0,
  einsatzort_lon: 8.5,
});

const UHS_NICHT_VERORTET = {
  id: 5,
  einsatz_id: 1,
  abschnitt_id: null,
  typ: 'behandlungsplatz',
  bezeichnung: 'BHP 50',
  standort: null,
  notiz: null,
  status: 'aktiv',
  lat: null,
  lon: null,
  erfasst_at: '',
  erfasst_von: 1,
  geaendert_at: '',
  geaendert_von: 1,
  storniert_at: null,
};

const SCHADEN_VERORTET = {
  id: 9,
  einsatz_id: 1,
  registrier_nr: 3,
  status: 'offen',
  typ: 'sachschaden',
  ausmass: 'gross',
  ort: 'Hauptstr.',
  lat: 51.0,
  lon: 7.0,
  beschreibung: '',
  geschaedigt_person_id: null,
  geschaedigt_personal_id: null,
  geschaedigt_organisation_id: null,
  geschaedigt_kontakt: null,
  uebergeben_an: null,
  uebergeben_at: null,
  abschluss_grund: null,
  abschluss_at: null,
  erfasst_at: '',
  erfasst_von: 1,
  geaendert_at: '',
  geaendert_von: 1,
  storniert_at: null,
  storniert_von: null,
  geschaedigt_registrier_nr: null,
  geschaedigt_storniert_at: null,
  geschaedigt_personal_name: null,
  geschaedigt_organisation_name: null,
};

const LAGEMELDUNG_VERORTET = {
  id: 4,
  einsatz_id: 1,
  meldung_id: 12,
  text: 'Brücke gesperrt',
  lat: 50.3,
  lon: 8.7,
  erstellt_von_id: 1,
  erstellt_at: '2026-06-12 09:00:00',
  ereigniszeit: '2026-06-12 08:30:00',
  meldung_lfd_nr: 5,
  meldung_absender: 'Florian Nord 1',
};

// --- Taktische Mock-Objekte --- Nur die Felder, die der Code liest. Bewusst nicht als voller Typ
// annotiert: HttpResponse.json prüft nicht gegen den Interface-Typ.

const EINHEIT_NICHT_VERORTET = {
  id: 2,
  name: 'Zug 1',
  typ_label: 'Zug',
  lat: null as number | null,
  lon: null as number | null,
  tz_fachaufgabe: null,
  tz_organisation: null,
  // Pflichtfeld — das Paneel „Ausgewählt" liest es.
  status: { quelle: 'ohne', verteilung: [] },
};

const EINHEIT_VERORTET = {
  id: 1,
  name: 'Gruppe A',
  typ_label: 'Gruppe',
  lat: 50.1,
  lon: 8.6,
  tz_fachaufgabe: null,
  tz_organisation: null,
  // Pflichtfeld — das Paneel „Ausgewählt" liest es.
  status: { quelle: 'ohne', verteilung: [] },
};

const ABSCHNITT_OHNE_FLAECHE = {
  id: 3,
  name: 'EA Nord',
  flaeche_geojson: null as string | null,
  tz_fachaufgabe: null,
  tz_organisation: null,
};

const FUEHRUNGSKRAFT_VERORTET = {
  id: 7,
  einsatz_id: 1,
  name: 'Zugführer',
  lat: 50.2,
  lon: 8.5,
  tz_fachaufgabe: null,
  tz_organisation: null,
  ist_einheitsfuehrer: true,
  ist_abschnittsleiter: false,
};

// Betroffene Person mit Fundort. Name und Vorname sind absichtlich gesetzt: die Lagekarte darf sie
// nie zeigen, und nur ein gesetzter Name kann das belegen.
const PERSON_VERORTET = {
  id: 11,
  einsatz_id: 1,
  registrier_nr: 42,
  status: 'betroffen',
  name: 'Kowalski',
  vorname: 'Anna',
  geschlecht: null,
  geburtsdatum: null,
  alter_geschaetzt: null,
  herkunft_adresse: null,
  antreff_ort: null,
  melder_kontakt: null,
  notiz: null,
  aktuelle_sichtung: 'sk2',
  antreff_lat: 50.05,
  antreff_lon: 8.55,
  erfasst_at: '',
  erfasst_von: 1,
  geaendert_at: '',
  geaendert_von: 1,
  storniert_at: null,
};

const ORG_DRK = { id: 1, name: 'DRK', tz_organisation: 'hilfsorganisation' };

// Einsatz-Einstellungen: die Seite liest davon nichts, die Query läuft aber (Render-Kontext). Ohne
// Handler stünde `einstellungenQuery` in jedem Test auf `isError`.
const EINSTELLUNGEN = {
  einsatz_id: 1,
  standard_modul: null,
  basemap_modus: null,
  karten_zoom_start: null,
  fachebenen_sichtbar: null,
  zeitzone: null,
  zeitdarstellung: null,
  einheiten: null,
  koordinatenformat: null,
  org_defaults: { org_id: 1 },
};

function basisHandler(
  extra: ReturnType<typeof http.get>[] = [],
  config: KarteServerConfig = {
    online_styles: [],
    offline_verfuegbar: false,
    offline_tiles_url: null,
    offline_attribution: null,
    // Pflichtfeld im generierten Schema — leere Liste = keine Region bereit.
    offline_regionen: [],
    karten_bau_verfuegbar: false,
    fachebenen_abgeschaltet: [],
  },
) {
  // extra zuerst: MSW nimmt den ersten Treffer → Tests überschreiben einzelne GET-Defaults gezielt.
  server.use(
    ...extra,
    http.get('/api/incidents/1', () => HttpResponse.json(EINSATZ)),
    http.get('/api/incidents/1/uhs', () => HttpResponse.json([UHS_NICHT_VERORTET])),
    http.get('/api/incidents/1/damages/marker', () => HttpResponse.json([SCHADEN_VERORTET])),
    http.get('/api/incidents/1/units', () => HttpResponse.json([])),
    http.get('/api/incidents/1/vehicles', () => HttpResponse.json([])),
    // Fahrzeugstatus-Katalog für den Sprechwunsch im Paneel „Ausgewählt“ (eon26eat D2).
    http.get('/api/vehicle-statuses', () => HttpResponse.json([])),
    http.get('/api/incidents/1/sectors', () => HttpResponse.json([])),
    http.get('/api/incidents/1/zones', () => HttpResponse.json([])),
    http.get('/api/incidents/1/free-symbols', () => HttpResponse.json([])),
    http.get('/api/incidents/1/map/commanders', () => HttpResponse.json([])),
    http.get('/api/incidents/1/situation/reports', () => HttpResponse.json([])),
    http.get('/api/incidents/1/reports/check-ins', () =>
      HttpResponse.json({ frist_min: 60, einheiten: [], abschnitte: [] }),
    ),
    http.get('/api/incidents/1/hazard-areas', () => HttpResponse.json([])),
    // Ebene „Betroffene": der MSW-Default meldet jedes Modul frei (`test/server.ts`), die Query
    // läuft in jedem Test — ohne diese zwei Handler stünde „Betroffene" überall im Ausfallbanner.
    http.get('/api/incidents/1/persons', () => HttpResponse.json([])),
    http.get('/api/incidents/1/care', () => HttpResponse.json({ stellen: [] })),
    http.get('/api/incidents/1/evacuation', () => HttpResponse.json({ bezirke: [] })),
    http.get('/api/organization', () =>
      HttpResponse.json({ id: 1, name: 'Org', tz_organisation: null }),
    ),
    http.get('/api/map/config', () => HttpResponse.json(config)),
    http.get('/api/incidents/1/settings', () => HttpResponse.json(EINSTELLUNGEN)),
    http.get('/api/incidents/1/situation-snapshots', () => HttpResponse.json([])),
    http.get('/api/incidents/1/map/background-images', () => HttpResponse.json([])),
    // Standardansicht mit basemap_modus=null → useKartenAnsicht hydratisiert auf den
    // config-Verfügbarkeits-Default.
    http.get('/api/incidents/1/map-views', () =>
      HttpResponse.json([
        {
          id: 1,
          einsatz_id: 1,
          name: 'Standard',
          reihenfolge: 0,
          ist_standard: true,
          erstellt_at: '',
          geaendert_at: '',
        },
      ]),
    ),
  );
}

/**
 * Die Leiste mit der Ansicht „Objekte“ vorn (LLH-1028) — gemerkt wie nach einem Tipp aufs Segment.
 * Ohne gemerkte Wahl steht „Ebenen“ vorn; die Objektliste liegt in „Objekte“. Die Gruppen der
 * Objektliste stehen ohne Begriff zu (LLH-1033); die Blöcke hier prüfen ihre Zeilen.
 */
function objekteVorn() {
  localStorage.setItem('lfh:lagekarte:leiste-ansicht', 'objekte');
  localStorage.setItem(
    'lfh:lagekarte:objekte-gruppen',
    JSON.stringify(Object.fromEntries(OBJEKT_GRUPPEN.map((g) => [g.typ, true]))),
  );
}

/**
 * Startet einen Eintrag des Werkzeugmenüs an der Karte (LLH-1038): Knopf „Zeichenwerkzeuge“, dann
 * der Eintrag (Typname für die Vorgabeform, „<Typ> als Kreis“ usw.).
 */
async function waehleWerkzeug(user: ReturnType<typeof userEvent.setup>, eintrag: string) {
  await user.click(await screen.findByRole('button', { name: 'Zeichenwerkzeuge' }));
  const menue = await screen.findByRole('dialog', { name: 'Zeichenwerkzeuge' });
  await user.click(within(menue).getByRole('button', { name: eintrag }));
}

/** Die Zeile der Objektliste mit diesem Namen (samt Zeilenaktion). */
async function objektZeile(name: string): Promise<HTMLElement> {
  return (await screen.findByText(name, { selector: 'span' })).closest(
    '.listen-eintrag',
  ) as HTMLElement;
}

/** Die Gruppe „Betroffene & Versorgung“ des Ebenenbaums offen (Vorgabe: zu). */
function betroffeneOffen() {
  localStorage.setItem('lfh:lagekarte:ebenen-gruppen', JSON.stringify({ betroffene: true }));
}

/** Ein gesicherter Stand für die Auswahl „Stand“ der Zeitachse. */
const STAND_A = {
  id: 3,
  einsatz_id: 1,
  bezeichnung: 'Stand A',
  notiz: null,
  stand_at: '2026-07-24 08:00:00',
  schema_version: 1,
  erstellt_von: 1,
  erstellt_at: '2026-07-24 08:00:00',
};

/** Option der Auswahl „Stand“ (Zeitachse) im offenen Dropdown. */
function standOption(titel: string): Promise<HTMLElement> {
  return waitFor(() => {
    const o = document.querySelector<HTMLElement>(
      `.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option[title="${titel}"]`,
    );
    expect(o).not.toBeNull();
    return o!;
  });
}

function renderSeite(route = '/einsaetze/1/lagekarte') {
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/lagekarte" element={<LagekartePage />} />
    </Routes>,
    { route },
  );
}

// URL-Sonde: spiegelt den Query-String in ein data-testid, damit Tests die
// apply-then-clean-Bereinigung an der URL beobachten.
/**
 * Platzier-Modus an: die Koordinaten-Karte der Leiste steht, und die Kartenspalte trägt das
 * Fadenkreuz (LFH-1083) — beide nur, solange `platzierungZiel` gesetzt ist.
 */
function platzierModusAn(): boolean {
  const karte = document.querySelector('[data-lfh="platzieren-hinweis"]') != null;
  const fadenkreuz =
    document.querySelector('[data-lfh="kartenspalte"]')?.classList.contains('lfh-karte-setzen') ??
    false;
  if (karte !== fadenkreuz) throw new Error(`Leiste ${karte}, Fadenkreuz ${fadenkreuz}`);
  return karte;
}

function LocationSonde() {
  const location = useLocation();
  return <div data-testid="location-search">{location.search}</div>;
}

function renderSeiteMitSonde(route: string) {
  return renderMitProviders(
    <>
      <Routes>
        <Route path="/einsaetze/:id/lagekarte" element={<LagekartePage />} />
      </Routes>
      <LocationSonde />
    </>,
    { route },
  );
}

/**
 * Das Warn-Overlay der Lagekarte: fehlt eine Domänen-Quelle, fehlen ihre Objekte, und eine Karte
 * ohne Objekt sieht aus wie eine Lage ohne Objekt. Deshalb nennt es die Quelle namentlich.
 *
 * Das Paar „ist da" / „ist nicht da" belegt zugleich, dass die Handler für gefahrengebiete,
 * einstellungen und lage-snapshots nötig sind: ohne sie stünden drei Quellen in jedem Test auf
 * Fehler (`onUnhandledFrame: 'error'` + `retry: false`), und der Negativfall wäre unerreichbar.
 */
describe('quellenMeldung', () => {
  it('zählt bis drei Namen auf', () => {
    expect(quellenMeldung(['Zonen'])).toBe('Lagebild unvollständig: Zonen');
    expect(quellenMeldung(['Zonen', 'Personal', 'Fahrzeuge'])).toBe(
      'Lagebild unvollständig: Zonen, Personal, Fahrzeuge',
    );
  });

  it('kürzt darüber hinaus — die vierte Quelle wird zur Zahl', () => {
    // Die Einzahl steht ausgeschrieben da: „und 1 weitere" ist kein deutscher Satz, und dieser
    // Grenzfall wird über die Seite nie erreicht.
    expect(quellenMeldung(['A', 'B', 'C', 'D'])).toBe(
      'Lagebild unvollständig: A, B, C und eine weitere',
    );
    expect(quellenMeldung(['A', 'B', 'C', 'D', 'E'])).toBe(
      'Lagebild unvollständig: A, B, C und 2 weitere',
    );
  });
});

describe('LagekartePage · Warn-Overlay bei fehlender Quelle (AK6)', () => {
  it('zeigt bei vollständig geladenem Lagebild KEIN Warn-Overlay', async () => {
    basisHandler();
    objekteVorn();
    renderSeite();
    expect(await screen.findByRole('button', { name: /^Nicht verortet/ })).toBeInTheDocument();
    expect(screen.queryByTestId('lagebild-unvollstaendig')).not.toBeInTheDocument();
  });

  it('nennt die gescheiterte Quelle namentlich und trägt KEINEN Schließen-Knopf', async () => {
    basisHandler([http.get('/api/incidents/1/uhs', () => new HttpResponse(null, { status: 500 }))]);
    renderSeite();
    const overlay = await screen.findByTestId('lagebild-unvollstaendig');
    expect(overlay).toHaveTextContent('Lagebild unvollständig: Unfallhilfsstellen');
    // Positiver Partner zur Negativen im Historien-Test unten; sonst wäre der Live-Satz ungepinnt.
    // Der Titel kann die Wendung nicht erzeugen („Lagebild unvollständig: <Quellen>").
    expect(overlay).toHaveTextContent('unvollständig, nicht leer');
    // Das Overlay ist nicht wegklickbar. Geprüft wird die Abwesenheit jedes Knopfes — „bleibt nach
    // einem Klick stehen" wäre nicht widerlegbar.
    expect(within(overlay).queryByRole('button')).not.toBeInTheDocument();
  });

  it('kürzt bei Totalausfall auf drei Namen plus Restzähler', async () => {
    // Backend weg: alle elf Lagebild-Quellen scheitern. Eine vollständige Aufzählung wäre im Fükw
    // unlesbar; die Zahl trägt „alles", die Namen den Einstieg.
    basisHandler(
      [
        '/api/incidents/1',
        '/api/incidents/1/uhs',
        '/api/incidents/1/damages/marker',
        '/api/incidents/1/units',
        '/api/incidents/1/vehicles',
        '/api/incidents/1/sectors',
        '/api/incidents/1/zones',
        '/api/incidents/1/free-symbols',
        '/api/incidents/1/hazard-areas',
        '/api/incidents/1/situation/reports',
        '/api/incidents/1/map/commanders',
      ].map((pfad) => http.get(pfad, () => new HttpResponse(null, { status: 500 }))),
    );
    renderSeite();
    const overlay = await screen.findByTestId('lagebild-unvollstaendig');
    // Der Hinweis steht mit dem ersten Ausfall; die übrigen Quellen scheitern je für sich danach.
    await waitFor(() =>
      expect(overlay).toHaveTextContent(
        'Lagebild unvollständig: Einsatzdaten, Unfallhilfsstellen, Schäden und 8 weitere',
      ),
    );
  });

  it('sagt im Historien-Modus, dass die Karte LEER ist — nicht bloß unvollständig', async () => {
    // Scheitert das Snapshot-Dokument, sind alle Rohlisten undefined: die Karte ist nicht
    // lückenhaft, sondern leer, und „unvollständig, nicht leer" wäre falsch. Im Historien-Modus
    // gibt es keinen Ersatzstand.
    basisHandler([
      http.get(
        '/api/incidents/1/situation-snapshots/3',
        () => new HttpResponse(null, { status: 500 }),
      ),
    ]);
    renderSeite('/einsaetze/1/lagekarte?snapshot=3');
    const overlay = await screen.findByTestId('lagebild-unvollstaendig');
    expect(overlay).toHaveTextContent('Gesicherter Stand');
    expect(overlay).toHaveTextContent('die Karte ist leer, nicht aktuell');
    expect(overlay).not.toHaveTextContent('unvollständig, nicht leer');
  });
});

/**
 * Die zwei Sektionen mit eigener Query. Sie stehen nicht im Overlay (das spricht für das Lagebild):
 * eine leere Bilderliste sähe aus wie „kein Lageplan hinterlegt", und `AnsichtSwitcher` rendert bei
 * leerer Liste nichts.
 */
describe('LagekartePage · Fehler-Slots der Sidebar', () => {
  it('verdrahtet den Slot der Objektliste mit denselben Lagebild-Quellen wie das Overlay', async () => {
    // Derselbe 500er wie im Overlay-Test: `Sidebar.test.tsx` reicht den Slot als Prop herein und
    // sieht nicht, ob die Seite ihn füllt.
    basisHandler([http.get('/api/incidents/1/uhs', () => new HttpResponse(null, { status: 500 }))]);
    objekteVorn();
    renderSeite();
    expect(
      await screen.findByText('Objektlisten konnten nicht geladen werden'),
    ).toBeInTheDocument();
    // Die unterscheidende Zusicherung: ohne Verdrahtung behauptete die Marke „Alles verortet“ über
    // ungeladene Daten; mit ihr steht sie mit „—“.
    expect(screen.queryByText('Alles verortet')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nicht verortet' })).toHaveTextContent('—');
  });

  it('meldet die gescheiterte Bilder-Query in ihrer Sektion', async () => {
    basisHandler([
      http.get(
        '/api/incidents/1/map/background-images',
        () => new HttpResponse(null, { status: 500 }),
      ),
    ]);
    renderSeite();
    expect(
      await screen.findByText('Bild-Hintergründe konnten nicht geladen werden'),
    ).toBeInTheDocument();
    // Kein Lagebild-Fehler → kein Overlay. Der Slot ersetzt es nicht, er ergänzt es.
    expect(screen.queryByTestId('lagebild-unvollstaendig')).not.toBeInTheDocument();
  });

  it('meldet die gescheiterte Ansichts-Query in ihrer Sektion', async () => {
    basisHandler([
      http.get('/api/incidents/1/map-views', () => new HttpResponse(null, { status: 500 })),
    ]);
    renderSeite();
    expect(
      await screen.findByText('Kartenansichten konnten nicht geladen werden'),
    ).toBeInTheDocument();
  });

  it('ohne Fehler trägt die Sidebar keinen der drei Slots', async () => {
    basisHandler();
    objekteVorn();
    renderSeite();
    expect(await screen.findByRole('button', { name: /^Nicht verortet/ })).toBeInTheDocument();
    expect(screen.queryByText('Objektlisten konnten nicht geladen werden')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Bild-Hintergründe konnten nicht geladen werden'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Kartenansichten konnten nicht geladen werden'),
    ).not.toBeInTheDocument();
  });
});

describe('LagekartePage', () => {
  it('wärmt das Vokabular des Zeichen-Pickers auf, sobald die Karte steht, und bricht beim Verlassen ab (LFH-836)', async () => {
    aufwaermen.start.mockClear();
    aufwaermen.abbrechen.mockClear();
    basisHandler();
    const { unmount } = renderSeite();
    await screen.findByTestId('kartenflaeche-stub');
    await waitFor(() => expect(aufwaermen.start).toHaveBeenCalledTimes(1));
    expect(aufwaermen.abbrechen).not.toHaveBeenCalled();
    unmount();
    expect(aufwaermen.abbrechen).toHaveBeenCalledTimes(1);
  });

  it('zeigt die Objektliste mit der Zahl der nicht verorteten an der Marke', async () => {
    basisHandler();
    objekteVorn();
    renderSeite();
    // Die Zahl steht als Mono-Ziffer an der Marke und ist ihre Beschreibung (der Name bleibt fest).
    expect(
      await screen.findByRole('button', { name: 'Nicht verortet', description: '1' }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/BHP 50/)).toBeInTheDocument();
  });

  it('startet auf dem Einsatzort statt auf der Deutschland-Übersicht', async () => {
    basisHandler();
    renderSeite();
    // EINSATZ trägt einsatzort 50.0/8.5; der verortete Schaden liegt woanders und darf den
    // Ausschnitt nicht bestimmen.
    await waitFor(() =>
      expect(JSON.parse(screen.getByTestId('startansicht').textContent ?? 'null')).toEqual({
        art: 'punkt',
        lng: 8.5,
        lat: 50.0,
        zoom: 14,
      }),
    );
  });

  /*
   * Das Gate wartet auch auf die Ansichten-Query: kam sie langsamer, entschiede die Karte ohne
   * Ansicht, und die Startansicht wird genau einmal verbraucht (`Kartenflaeche`).
   */
  it('wartet mit der Startansicht auf eine langsame Ansichten-Abfrage', async () => {
    let freigeben: () => void = () => {};
    const freigabe = new Promise<void>((r) => (freigeben = r));
    basisHandler([
      http.get('/api/incidents/1/map-views', async () => {
        await freigabe;
        return HttpResponse.json([
          {
            id: 1,
            einsatz_id: 1,
            name: 'Standard',
            reihenfolge: 0,
            ist_standard: true,
            zentrum_lat: 49.4,
            zentrum_lon: 8.7,
            zoom: 12,
            erstellt_at: '',
            geaendert_at: '',
          },
        ]);
      }),
    ]);
    objekteVorn();
    renderSeite();
    // Die Marker-Quellen sind da (die Liste steht) — die Ansichten noch nicht.
    expect(
      await screen.findByRole('button', { name: 'Nicht verortet', description: '1' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('startansicht')).toHaveTextContent('offen');
    freigeben();
    await waitFor(() =>
      expect(JSON.parse(screen.getByTestId('startansicht').textContent ?? 'null')).toEqual({
        art: 'punkt',
        lng: 8.7,
        lat: 49.4,
        zoom: 12,
      }),
    );
  });

  it('öffnet selbst KEINE SSE-Verbindung (der Live-Stream ist ins EinsatzLayout gehoben)', async () => {
    // Das EinsatzLayout besitzt die eine Verbindung pro Einsatz (HTTP/1.1-Limit von 6); die Seite
    // darf keine eigene öffnen.
    basisHandler();
    objekteVorn();
    renderSeite();
    expect(await screen.findByRole('button', { name: /^Nicht verortet/ })).toBeInTheDocument();
    expect(eventSourceUrls).toHaveLength(0);
  });

  it('öffnet über „Fremdebene hinzufügen …“ den Dialog (nur mit Schreibrecht)', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByRole('button', { name: /Fremdebene hinzufügen …/ }));
    expect(await screen.findByRole('radio', { name: 'Adresse' })).toBeInTheDocument();
  });

  it('platziert ein Objekt: Objekt wählen → Karten-Klick → PATCH mit lat/lon', async () => {
    let patchBody: unknown = null;
    basisHandler([
      http.patch('/api/incidents/1/uhs/5', async ({ request }) => {
        patchBody = await request.json();
        return HttpResponse.json({ ...UHS_NICHT_VERORTET, lat: 50.1, lon: 8.6 });
      }),
    ]);
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    await user.click(await screen.findByRole('button', { name: 'Platzieren' }));
    await user.click(await screen.findByText('karte-klick'));
    await waitFor(() =>
      expect(patchBody).toEqual({ lat: 50.1, lon: 8.6, erwartet: { lat: null, lon: null } }),
    );
  });

  it('verschiebt den Einsatzort: Verschieben → Karten-Klick → Teil-PATCH nur mit der Koordinate', async () => {
    let patchBody: Record<string, unknown> | null = null;
    basisHandler([
      http.patch('/api/incidents/1', async ({ request }) => {
        patchBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...EINSATZ, einsatzort_lat: 50.1, einsatzort_lon: 8.6 });
      }),
    ]);
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    // Einsatzort ist verortet → Knopf „Verschieben".
    await user.click(await screen.findByRole('button', { name: 'Verschieben' }));
    await user.click(await screen.findByText('karte-klick'));
    await waitFor(() => expect(patchBody).not.toBeNull());
    // Nur das Koordinatenpaar (LFH-1006): jede weitere Kopfzeile aus dem Seitenstand überschriebe
    // die gleichzeitige Änderung einer anderen Person, etwa die Leitstellen-Nr. Als Altwert geht
    // der Ort beim Start des Verschiebens mit (Feld-CAS, LLH-1945).
    expect(patchBody).toEqual({
      einsatzort_lat: 50.1,
      einsatzort_lon: 8.6,
      erwartet: { einsatzort_lat: EINSATZ.einsatzort_lat, einsatzort_lon: EINSATZ.einsatzort_lon },
    });
  });

  it('Marker-Tipp wählt aus, ohne die Karte anzufliegen (LLH-1751)', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('marker-schaden-9'));
    await screen.findByRole('link', { name: /Im Fachmodul öffnen/ });
    expect(screen.getByTestId('flyto')).toHaveTextContent('null');
  });

  it('ein Treffer der Objektliste wählt aus und fliegt hin (LLH-1751)', async () => {
    basisHandler();
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    await user.click(await screen.findByRole('button', { name: 'S-003' }));
    expect(screen.getByTestId('flyto')).toHaveTextContent('{"lng":7,"lat":51}');
  });

  it('ein Ansichtswechsel in der durch eine Auswahl geöffneten Leiste hält sie offen (LLH-1751)', async () => {
    // Leiste zu (gemerkt, wie bei Touch die Vorgabe): nur die Auswahl öffnet sie.
    localStorage.setItem('lfh:lagekarte:leiste-offen:ab-lg', '0');
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    const leiste = () => document.getElementById('lagekarte-leiste')!;
    await user.click(await screen.findByText('marker-schaden-9'));
    await waitFor(() => expect(leiste()).not.toHaveAttribute('hidden'));
    await user.click(screen.getByRole('tab', { name: 'Objekte' }));
    // Die Auswahl endet (Esc schließt sie); die Person arbeitet in „Objekte“ weiter.
    await user.click(screen.getByRole('tab', { name: 'Auswahl' }));
    await user.click(screen.getByRole('button', { name: 'Zurück zu Objekte' }));
    expect(leiste()).not.toHaveAttribute('hidden');
    expect(screen.getByRole('tab', { name: 'Objekte' })).toHaveAttribute('aria-selected', 'true');
  });

  it('ohne Ansichtswechsel schließt das Ende der Auswahl die Leiste wieder', async () => {
    localStorage.setItem('lfh:lagekarte:leiste-offen:ab-lg', '0');
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    const leiste = () => document.getElementById('lagekarte-leiste')!;
    await user.click(await screen.findByText('marker-schaden-9'));
    await waitFor(() => expect(leiste()).not.toHaveAttribute('hidden'));
    await user.click(screen.getByRole('button', { name: /^Zurück zu / }));
    await waitFor(() => expect(leiste()).toHaveAttribute('hidden'));
  });

  it('Marker-Klick öffnet den Inspector mit Modul-Link', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('marker-schaden-9'));
    const link = await screen.findByRole('link', { name: /Im Fachmodul öffnen/ });
    expect(link).toHaveAttribute('href', '/einsaetze/1/schaeden/9');
  });

  it('rendert freie taktische Zeichen als Marker (Datenpfad: Query → alleVerortet → sichtbar) (LFH-170)', async () => {
    basisHandler([
      http.get('/api/incidents/1/free-symbols', () =>
        HttpResponse.json([
          {
            id: 42,
            einsatz_id: 1,
            lat: 50.1,
            lon: 8.6,
            grundzeichen: 'stelle',
            organisation: null,
            fachaufgabe: null,
            symbol: null,
            einheit: null,
            funktion: null,
            farbe: null,
            label: 'Sammelplatz',
            erstellt_von: 1,
            erstellt_at: '',
            geaendert_at: '',
          },
        ]),
      ),
    ]);
    renderSeite();
    expect(await screen.findByText('marker-freies_zeichen-42')).toBeInTheDocument();
  });

  it('Marker-Klick auf ein freies Zeichen öffnet den FreiesZeichenInspector (kein Fach-Modul-Link) (LFH-170)', async () => {
    basisHandler([
      http.get('/api/incidents/1/free-symbols', () =>
        HttpResponse.json([
          {
            id: 42,
            einsatz_id: 1,
            lat: 50.1,
            lon: 8.6,
            grundzeichen: 'stelle',
            organisation: null,
            fachaufgabe: null,
            symbol: null,
            einheit: null,
            funktion: null,
            farbe: null,
            label: 'Sammelplatz',
            erstellt_von: 1,
            erstellt_at: '',
            geaendert_at: '',
          },
        ]),
      ),
    ]);
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('marker-freies_zeichen-42'));
    // FreiesZeichenInspector (LLH-2577): Bezeichnung offen, darunter „Zeichen tauschen …“; KEIN
    // „Im Fach-Modul öffnen".
    expect(await screen.findByLabelText('Bezeichnung')).toHaveValue('Sammelplatz');
    expect(screen.getByRole('button', { name: 'Zeichen tauschen …' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Im Fachmodul öffnen/ })).not.toBeInTheDocument();
  });

  it('Marker-Klick während Platzieren öffnet keinen Inspector und lässt den Platzier-Modus intakt (LFH-208)', async () => {
    // Ein Marker-Klick während aktiver Platzierung darf kein Auswahl-Panel öffnen; der
    // Platzier-Modus bleibt intakt.
    let patchBody: unknown = null;
    basisHandler([
      http.patch('/api/incidents/1/uhs/5', async ({ request }) => {
        patchBody = await request.json();
        return HttpResponse.json({ ...UHS_NICHT_VERORTET, lat: 50.1, lon: 8.6 });
      }),
    ]);
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    await user.click(await screen.findByRole('button', { name: 'Platzieren' }));
    await user.click(await screen.findByText('marker-schaden-9'));
    expect(screen.queryByRole('link', { name: /Im Fachmodul öffnen/ })).not.toBeInTheDocument();
    // Platzier-Modus intakt: der nächste Karten-Klick verortet weiterhin.
    await user.click(screen.getByText('karte-klick'));
    await waitFor(() =>
      expect(patchBody).toEqual({ lat: 50.1, lon: 8.6, erwartet: { lat: null, lon: null } }),
    );
  });

  it('rendert verortete Lagemeldungen als Marker; Klick öffnet Inspector mit Backlink zur Quell-Meldung', async () => {
    basisHandler([
      http.get('/api/incidents/1/situation/reports', () =>
        HttpResponse.json([LAGEMELDUNG_VERORTET]),
      ),
    ]);
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('marker-lagemeldung-4'));
    // Kurzinfo der Meldung im Inspector + Rückverweis auf die Meldungen-Ansicht.
    expect(await screen.findByText('Florian Nord 1')).toBeInTheDocument();
    expect(screen.getByText('Brücke gesperrt')).toBeInTheDocument();
    const link = await screen.findByRole('link', { name: /Zur Quell-Meldung/ });
    // Deeplink auf die Quell-Meldung: meldung_id, nicht LageMeldung-id.
    expect(link).toHaveAttribute('href', '/einsaetze/1/meldungen?meldung=12');
    // Lagemeldungs-Marker sind kartenseitig read-only (Verorten nur beim Übergeben).
    expect(screen.queryByRole('button', { name: /Verortung löschen/ })).not.toBeInTheDocument();
  });

  it('Basemap-Umschalter: von Online auf „Ohne Karte“ wechseln, Marker bleiben sichtbar', async () => {
    basisHandler([], {
      online_styles: [
        { name: 'Online', url: 'https://x/style.json', typ: 'vektor', attribution: '© X' },
      ],
      offline_verfuegbar: true,
      offline_tiles_url: '/api/map/offline/tiles/{z}/{x}/{y}?v=abc',
      offline_attribution: null,
      offline_regionen: [],
      karten_bau_verfuegbar: false,
      fachebenen_abgeschaltet: [],
    });
    const user = userEvent.setup();
    renderSeite();
    // Default ist 'online' (online_style_url gesetzt). Die Kartengrundlage ist eine Segmentleiste
    // über der Karte; je Online-Stil ein Segment, benannt nach dem Stil.
    expect(await screen.findByText('marker-schaden-9')).toBeInTheDocument();
    const grundlage = screen.getByRole('radiogroup', { name: 'Kartengrundlage' });
    expect(within(grundlage).getByRole('radio', { name: 'Online' })).toBeChecked();
    expect(within(grundlage).getByRole('radio', { name: 'Ohne Karte' })).not.toBeChecked();
    await user.click(within(grundlage).getByRole('radio', { name: 'Ohne Karte' }));
    expect(within(grundlage).getByRole('radio', { name: 'Ohne Karte' })).toBeChecked();
    expect(within(grundlage).getByRole('radio', { name: 'Online' })).not.toBeChecked();
    // Marker bleiben ohne Karte sichtbar (Spec-Garantie):
    expect(screen.getByText('marker-schaden-9')).toBeInTheDocument();
  });

  it('Schmutzig-Erkennung: Basemap-Wechsel blendet „In dieser Ansicht speichern" ein (LFH-319)', async () => {
    basisHandler([], {
      online_styles: [
        { name: 'Online', url: 'https://x/style.json', typ: 'vektor', attribution: '© X' },
      ],
      offline_verfuegbar: true,
      offline_tiles_url: '/api/map/offline/tiles/{z}/{x}/{y}?v=abc',
      offline_attribution: null,
      offline_regionen: [],
      karten_bau_verfuegbar: false,
      fachebenen_abgeschaltet: [],
    });
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    // Frisch hydratisiert = deckungsgleich mit der Ansicht → noch kein Speichern-Button.
    expect(screen.queryByRole('button', { name: 'In dieser Ansicht speichern' })).toBeNull();
    // Basemap auf „Ohne Karte" wechseln → der Zustand weicht von der gespeicherten Ansicht ab.
    await user.click(screen.getByRole('radio', { name: 'Ohne Karte' }));
    expect(
      await screen.findByRole('button', { name: 'In dieser Ansicht speichern' }),
    ).toBeInTheDocument();
  });

  it('Basemap-Umschalter: ohne Config sind Online/Offline gesperrt, „Ohne Karte“ aktiv', async () => {
    // Default-Config: leer → nur „Ohne Karte" verfügbar. Gesperrt statt ausgeblendet: dass es
    // keine Online-/Offline-Karte gibt, ist eine Aussage über die Installation — der Grund steht
    // am Segment (LFH-971: als Beschreibung und beim Antippen, nie nur als `title`).
    basisHandler();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    const online = screen.getByRole('radio', { name: 'Online' });
    expect(online).toHaveAttribute('aria-disabled', 'true');
    expect(online).toHaveAccessibleDescription(
      'Online-Karte nicht konfiguriert (Verwaltung › Karten)',
    );
    expect(screen.getByRole('radio', { name: 'Offline' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('radio', { name: 'Ohne Karte' })).not.toHaveAttribute('aria-disabled');
    expect(screen.getByRole('radio', { name: 'Ohne Karte' })).toBeChecked();
  });

  it('Basemap-Umschalter: ohne Karte steht der Hinweis an der Leiste, ohne Aufklappen (LFH-971)', async () => {
    basisHandler();
    renderSeite();
    // Vorher stand er nur im zugeklappten Paneel „Kartengrundlage" der Leiste.
    expect(
      await screen.findByText(/Keine Kartengrundlage konfiguriert \(Verwaltung › Karten\)/),
    ).toBeInTheDocument();
  });

  it('Basemap-Umschalter: am Handschirm steht der Hinweis „Ohne Karte“ auf der Karte (LFH-971)', async () => {
    setzeViewportBreite(390);
    basisHandler();
    renderSeite();
    // Die Leiste mit der Grundlage-Wahl ist dort zu; der Hinweis steht trotzdem genau einmal.
    expect(
      await screen.findByText(/Keine Kartengrundlage konfiguriert \(Verwaltung › Karten\)/),
    ).toBeInTheDocument();
    expect(document.querySelectorAll('[data-lfh="grundlage-hinweis"]')).toHaveLength(1);
  });

  it('Basemap-Umschalter: bei verfügbarer Config sind passende Buttons aktiv und kein Hinweis „Ohne Karte“', async () => {
    basisHandler([], {
      online_styles: [
        { name: 'Online', url: 'https://x/style.json', typ: 'vektor', attribution: '© X' },
      ],
      offline_verfuegbar: true,
      offline_tiles_url: '/api/map/offline/tiles/{z}/{x}/{y}?v=abc',
      offline_attribution: null,
      offline_regionen: [],
      karten_bau_verfuegbar: false,
      fachebenen_abgeschaltet: [],
    });
    renderSeite();
    await screen.findByText('marker-schaden-9');
    expect(screen.getByRole('radio', { name: 'Online' })).not.toHaveAttribute('aria-disabled');
    expect(screen.getByRole('radio', { name: 'Offline' })).not.toHaveAttribute('aria-disabled');
    // Default-Modus ist 'online' → kein Hinweis „Ohne Karte". Ab `lg` steht die Wahl über der
    // Karte, und das Paneel hätte nichts zu sagen: es fehlt (LFH-1083).
    expect(screen.queryByRole('button', { name: 'Kartengrundlage' })).toBeNull();
    expect(
      screen.queryByText(/Ohne Hintergrundkarte|Keine Kartengrundlage/),
    ).not.toBeInTheDocument();
  });

  it('Basemap-Umschalter: nur Offline konfiguriert → Online disabled, Offline aktiv', async () => {
    basisHandler([], {
      online_styles: [],
      offline_verfuegbar: true,
      offline_tiles_url: '/api/map/offline/tiles/{z}/{x}/{y}?v=abc',
      offline_attribution: null,
      offline_regionen: [],
      karten_bau_verfuegbar: false,
      fachebenen_abgeschaltet: [],
    });
    renderSeite();
    await screen.findByText('marker-schaden-9');
    expect(screen.getByRole('radio', { name: 'Online' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('radio', { name: 'Offline' })).not.toHaveAttribute('aria-disabled');
    // defaultModus springt auf 'offline'
    expect(screen.getByRole('radio', { name: 'Offline' })).toBeChecked();
  });

  // --- Taktische Gliederung ---

  it('zeigt die taktischen Layer-Toggles und ein nicht-verortetes taktisches Objekt in der Liste', async () => {
    basisHandler([
      http.get('/api/incidents/1/units', () => HttpResponse.json([EINHEIT_NICHT_VERORTET])),
      http.get('/api/organization', () => HttpResponse.json(ORG_DRK)),
    ]);
    objekteVorn();
    localStorage.removeItem('lfh:lagekarte:leiste-ansicht');
    renderSeite();
    // Layer-Switch-Labels vorhanden (taktische Ebenen).
    expect(await screen.findByText('Einheiten')).toBeInTheDocument();
    expect(screen.getByText('Fahrzeuge')).toBeInTheDocument();
    expect(screen.getByText('Personal')).toBeInTheDocument();
    expect(screen.getByText('Abschnitte')).toBeInTheDocument();
    // Nicht-verortete Einheit erscheint mit ihrem Namen in der Gruppe „Einheiten“ der Objektliste.
    const zeile = await objektZeile('Zug 1');
    expect(zeile.closest('[data-paneel="objekte-einheit"]')).not.toBeNull();
    expect(
      within(zeile).getByRole('button', { name: 'Platzieren', hidden: true }),
    ).toBeInTheDocument();
  });

  it('LFH-616: Messen über den Kartenknopf — Wert im Fuß, Escape beendet', async () => {
    basisHandler([]);
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByRole('button', { name: 'Messen' }));
    expect(screen.getByTestId('messen')).toHaveTextContent('strecke');
    expect(screen.getByRole('button', { name: 'Messen' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByText('mess-fertig'));
    expect(document.querySelector('[data-lfh="messwert"]')).toHaveTextContent('111 m');

    // Formwechsel geht an die Karte, der Modus bleibt.
    await user.click(screen.getByRole('radio', { name: 'Fläche' }));
    expect(screen.getByTestId('messen')).toHaveTextContent('flaeche');

    await user.keyboard('{Escape}');
    expect(screen.getByTestId('messen')).toHaveTextContent('aus');
    expect(document.querySelector('[data-lfh="mess-steuerung"]')).toBeNull();
  });

  it('LFH-812: das Flächen-Auswahlmenü ist im exklusiven Modus aus', async () => {
    basisHandler([]);
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByRole('button', { name: 'Messen' }));
    expect(screen.getByTestId('flaechenwahl')).toHaveTextContent('aus');
    await user.keyboard('{Escape}');
    expect(screen.getByTestId('messen')).toHaveTextContent('aus');
    expect(screen.getByTestId('flaechenwahl')).toHaveTextContent('an');
  });

  it('LFH-776: Kontextmenü — Einträge mit Schreibrecht, aus im exklusiven Modus, Wahl wirkt', async () => {
    let angelegt: unknown = null;
    basisHandler([
      http.post('/api/incidents/1/free-symbols', async ({ request }) => {
        angelegt = await request.json();
        return HttpResponse.json({ id: 9 });
      }),
    ]);
    const user = userEvent.setup();
    renderSeite();
    await waitFor(() =>
      expect(screen.getByTestId('kontextmenue')).toHaveTextContent(
        'Koordinate kopieren|Messen ab hier|Kreis hier …',
      ),
    );

    // „Messen ab hier“ startet eine Strecke; im Modus ist das Menü aus.
    await user.click(screen.getByText('kontext-messen'));
    expect(screen.getByTestId('messen')).toHaveTextContent('strecke');
    expect(screen.getByTestId('kontextmenue')).toHaveTextContent('aus');
    await user.keyboard('{Escape}');
    expect(screen.getByTestId('kontextmenue')).not.toHaveTextContent('aus');

    // Der lange Druck öffnet die Schnellwahl am Punkt; eine Kachel legt dort an und schließt sie.
    merkeZuletztVerwendet({ zeichen_spec: RTW_SPEC });
    await user.click(screen.getByText('kontext-langer-druck'));
    const wahl = await screen.findByRole('dialog', { name: 'Hier setzen' });
    expect(within(wahl).getByText(/50[,.]1/)).toBeInTheDocument();
    expect(document.querySelector('[data-lfh="schnellwahl-ort"]')).not.toBeNull();
    await user.click(within(wahl).getByRole('button', { name: /Rettungswagen/ }));
    await waitFor(() =>
      expect(angelegt).toMatchObject({
        lat: KONTEXT_PUNKT.lat,
        lon: KONTEXT_PUNKT.lng,
        zeichen_spec: RTW_SPEC,
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Hier setzen' })).toBeNull());
    expect(document.querySelector('[data-lfh="schnellwahl-ort"]')).toBeNull();
  });

  it('LLH-2576: Schnellwahl am Punkt — Ablehnung bleibt darin, Ortsaktionen im Fuß, Kartenbewegung schließt', async () => {
    let versuche = 0;
    basisHandler([
      http.post('/api/incidents/1/free-symbols', () => {
        versuche += 1;
        return HttpResponse.json({ error: 'Zeichen abgelehnt' }, { status: 422 });
      }),
    ]);
    const user = userEvent.setup();
    merkeZuletztVerwendet({ zeichen_spec: RTW_SPEC });
    renderSeite();
    await user.click(await screen.findByText('kontext-langer-druck'));
    let wahl = await screen.findByRole('dialog', { name: 'Hier setzen' });
    await user.click(within(wahl).getByRole('button', { name: /Rettungswagen/ }));
    await waitFor(() => expect(versuche).toBe(1));
    expect(await within(wahl).findByText('Zeichen nicht angelegt')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Hier setzen' })).toBe(wahl);

    // Kartenbewegung schließt; ein neuer Druck beginnt ohne den alten Fehler.
    await user.click(screen.getByText('karte-bewegt'));
    expect(screen.queryByRole('dialog', { name: 'Hier setzen' })).toBeNull();
    await user.click(screen.getByText('kontext-langer-druck'));
    wahl = await screen.findByRole('dialog', { name: 'Hier setzen' });
    expect(within(wahl).queryByText('Zeichen nicht angelegt')).toBeNull();

    // „Messen ab hier“ im Fuß: die Wahl schließt, die Messung beginnt an der Stelle.
    const ortsaktionen = within(wahl).getByRole('group', { name: 'An dieser Stelle' });
    expect(
      within(ortsaktionen)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Koordinate kopieren', 'Messen ab hier', 'Kreis hier …']);
    await user.click(within(ortsaktionen).getByRole('button', { name: 'Messen ab hier' }));
    expect(screen.queryByRole('dialog', { name: 'Hier setzen' })).toBeNull();
    expect(screen.getByTestId('messen')).toHaveTextContent('strecke');
    // Im exklusiven Modus gibt es keine Schnellwahl am Punkt.
    expect(screen.getByTestId('kontext-ort')).toHaveTextContent('aus');
  });

  it('platziert eine Einheit: wählen → Karten-Klick → PATCH /position mit lat/lon', async () => {
    let body: unknown = null;
    basisHandler([
      http.get('/api/incidents/1/units', () => HttpResponse.json([EINHEIT_NICHT_VERORTET])),
      http.patch('/api/incidents/1/units/2/position', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...EINHEIT_NICHT_VERORTET, lat: 50.1, lon: 8.6 });
      }),
    ]);
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    // Mehrere „Platzieren"-Knöpfe (UHS BHP 50 + Einheit Zug 1) → über das List-Item der Einheit
    // eindeutig treffen.
    const item = await objektZeile('Zug 1');
    await user.click(within(item).getByRole('button', { name: 'Platzieren' }));
    await user.click(await screen.findByText('karte-klick'));
    await waitFor(() => expect(body).toMatchObject({ lat: 50.1, lon: 8.6 }));
  });

  it('zeichnet eine Abschnittsfläche: Fläche zeichnen → fertig → PATCH /flaeche mit Polygon-GeoJSON', async () => {
    let body: { flaeche_geojson?: string } | null = null;
    basisHandler([
      http.get('/api/incidents/1/sectors', () => HttpResponse.json([ABSCHNITT_OHNE_FLAECHE])),
      http.patch('/api/incidents/1/sectors/3/area', async ({ request }) => {
        body = (await request.json()) as { flaeche_geojson?: string };
        return HttpResponse.json({
          ...ABSCHNITT_OHNE_FLAECHE,
          flaeche_geojson: body.flaeche_geojson,
        });
      }),
    ]);
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    await user.click(await screen.findByRole('button', { name: 'Fläche zeichnen' }));
    // Der Stub blendet "flaeche-fertig" nur im aktiven Zeichenmodus ein.
    await user.click(await screen.findByText('flaeche-fertig'));
    await waitFor(() => expect(body).not.toBeNull());
    expect(typeof body!.flaeche_geojson).toBe('string');
    const poly = JSON.parse(body!.flaeche_geojson as string);
    expect(poly.type).toBe('Polygon');
    expect(Array.isArray(poly.coordinates)).toBe(true);
  });

  it('rendert verortetes Personal als taktische Zeichen (alle über karte/fuehrungskraefte, LFH-276)', async () => {
    basisHandler([
      http.get('/api/incidents/1/map/commanders', () =>
        HttpResponse.json([FUEHRUNGSKRAFT_VERORTET]),
      ),
    ]);
    renderSeite();
    // Verortetes Personal erzeugt marker-fuehrung-<id> (Marker-Typ bleibt 'fuehrung').
    expect(await screen.findByText('marker-fuehrung-7')).toBeInTheDocument();
    // Personal kommt ausschließlich über karte/fuehrungskraefte — es gibt keinen eigenen
    // 'personal'-Markertyp.
    expect(screen.queryByText(/^marker-personal-/)).not.toBeInTheDocument();
  });

  it('Marker-Klick auf eine verortete Einheit öffnet den Inspector mit Fach-Modul-Link', async () => {
    basisHandler([http.get('/api/incidents/1/units', () => HttpResponse.json([EINHEIT_VERORTET]))]);
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('marker-einheit-1'));
    const link = await screen.findByRole('link', { name: /Im Fachmodul öffnen/ });
    // Deeplink mit Listen-Selektion der Einheit.
    expect(link).toHaveAttribute('href', '/einsaetze/1/einheiten?einheit=1');
  });

  it('Online-Sub-Switcher: zwischen zwei Views wechseln aktualisiert die Attribution', async () => {
    basisHandler([], {
      online_styles: [
        { name: 'Liberty', url: 'https://x/liberty', typ: 'vektor', attribution: '© Liberty' },
        { name: 'TopPlus', url: 'https://x/{z}/{y}/{x}.png', typ: 'raster', attribution: '© BKG' },
      ],
      offline_verfuegbar: false,
      offline_tiles_url: null,
      offline_attribution: null,
      offline_regionen: [],
      karten_bau_verfuegbar: false,
      fachebenen_abgeschaltet: [],
    });
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    // Default-View ist der erste (Liberty) → dessen Attribution liegt an.
    expect(screen.getByTestId('attribution')).toHaveTextContent('© Liberty');
    // Jeder Online-Stil ist ein eigenes Segment der Kartengrundlage.
    const grundlage = screen.getByRole('radiogroup', { name: 'Kartengrundlage' });
    expect(within(grundlage).getByRole('radio', { name: 'Liberty' })).toBeChecked();
    await user.click(within(grundlage).getByRole('radio', { name: 'TopPlus' }));
    await waitFor(() => expect(screen.getByTestId('attribution')).toHaveTextContent('© BKG'));
    expect(within(grundlage).getByRole('radio', { name: 'TopPlus' })).toBeChecked();
  });

  // --- Gefahren- & Absperrzonen ---

  it('zeichnet eine Polygon-Zone: Typ Gefahrengebiet → zeichnen → bestätigen → POST mit geometrie_typ Polygon', async () => {
    // onZoneGezeichnet persistiert nicht direkt — erst „Speichern" in der Bestätigungs-Phase löst
    // den POST aus.
    let body: { typ?: string; geometrie_typ?: string; geometrie?: string } | null = null;
    basisHandler([
      http.post('/api/incidents/1/zones', async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json({
          id: 5,
          einsatz_id: 1,
          typ: body!.typ,
          geometrie_typ: body!.geometrie_typ,
          geometrie: body!.geometrie,
          label: null,
          farbe: null,
          notiz: null,
          erstellt_von: 1,
          erstellt_at: '',
          geaendert_at: '',
        });
      }),
    ]);
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    await user.click(await screen.findByText('zone-fertig'));
    await user.click(await screen.findByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body!.typ).toBe('gefahrengebiet');
    expect(body!.geometrie_typ).toBe('Polygon');
    expect(JSON.parse(body!.geometrie as string).type).toBe('Polygon');
  });

  it('zeichnet eine Linien-Zone: Absperrgrenze → zeichnen → bestätigen → POST mit geometrie_typ LineString', async () => {
    let body: { typ?: string; geometrie_typ?: string } | null = null;
    basisHandler([
      http.post('/api/incidents/1/zones', async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json({
          id: 6,
          einsatz_id: 1,
          typ: 'absperrgrenze',
          geometrie_typ: 'LineString',
          geometrie: '{}',
          label: null,
          farbe: null,
          notiz: null,
          erstellt_von: 1,
          erstellt_at: '',
          geaendert_at: '',
        });
      }),
    ]);
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    await waehleWerkzeug(user, 'Absperrgrenze');
    await user.click(await screen.findByText('zone-fertig'));
    await user.click(await screen.findByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body!.typ).toBe('absperrgrenze');
    expect(body!.geometrie_typ).toBe('LineString');
  });

  it('öffnet den Inspector per Klick und ändert das Label (PATCH)', async () => {
    let patch: { label?: string } | null = null;
    const ZONE_FREI = {
      id: 7,
      einsatz_id: 1,
      typ: 'freie_skizze',
      geometrie_typ: 'Polygon',
      geometrie: '{"type":"Polygon","coordinates":[[[8.6,50.1],[8.7,50.1],[8.7,50.2],[8.6,50.1]]]}',
      label: 'Skizze',
      farbe: '#00ff00',
      notiz: null,
      erstellt_von: 1,
      erstellt_at: '',
      geaendert_at: '',
    };
    basisHandler([
      http.get('/api/incidents/1/zones', () => HttpResponse.json([ZONE_FREI])),
      http.patch('/api/incidents/1/zones/7', async ({ request }) => {
        patch = (await request.json()) as typeof patch;
        return HttpResponse.json({ ...ZONE_FREI, label: patch!.label });
      }),
    ]);
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('zone-7'));
    const labelInput = await screen.findByLabelText('Label');
    await user.clear(labelInput);
    await user.type(labelInput, 'Neu');
    await user.tab(); // onBlur löst PATCH aus
    await waitFor(() => expect(patch).not.toBeNull());
    expect(patch!.label).toBe('Neu');
  });

  it('Reverse-Deeplink ?gefahrengebiet= selektiert die zugehörige Zone (LFH-155)', async () => {
    const ZONE_GG = {
      id: 7,
      einsatz_id: 1,
      typ: 'gefahrengebiet',
      geometrie_typ: 'Polygon',
      geometrie: '{"type":"Polygon","coordinates":[[[8.6,50.1],[8.7,50.1],[8.7,50.2],[8.6,50.1]]]}',
      label: 'GG-Zone',
      farbe: null,
      notiz: null,
      gefahrengebiet_id: 10,
      erstellt_von: 1,
      erstellt_at: '',
      geaendert_at: '',
    };
    const GEBIET = {
      id: 10,
      einsatz_id: 1,
      label: 'Nord',
      zonen_ids: [7],
      hoechste_warnstufe: 'keine',
    };
    basisHandler([
      http.get('/api/incidents/1/zones', () => HttpResponse.json([ZONE_GG])),
      http.get('/api/incidents/1/hazard-areas', () => HttpResponse.json([GEBIET])),
    ]);
    renderSeite('/einsaetze/1/lagekarte?gefahrengebiet=10');
    // Der ZonenInspector der zugehörigen Zone öffnet sich (Gefahrengebiet-Gruppen-Select).
    expect(await screen.findByLabelText('Gehört zu Gefahrengebiet')).toBeInTheDocument();
  });

  it('Deeplink ?evakuierungsbezirk= wählt eine Fläche des Bezirks, beschriftet und räumt (LFH-673)', async () => {
    const ZONE_EB = {
      id: 8,
      einsatz_id: 1,
      typ: 'evakuierungsbezirk',
      geometrie_typ: 'Polygon',
      geometrie: '{"type":"Polygon","coordinates":[[[8.6,50.1],[8.7,50.1],[8.7,50.2],[8.6,50.1]]]}',
      label: null,
      farbe: null,
      notiz: null,
      gefahrengebiet_id: null,
      evakuierungsbezirk_id: 5,
      erstellt_von: 1,
      erstellt_at: '',
      geaendert_at: '',
    };
    const UFER = {
      id: 5,
      einsatz_id: 1,
      bezeichnung: 'Uferstraße 12–40',
      plan_personen: 640,
      plan_erhebung: 'geschaetzt',
      raeumung: 'laeuft',
      flaechen: 1,
      angelegt_at: '',
    };
    basisHandler([
      http.get('/api/incidents/1/zones', () => HttpResponse.json([ZONE_EB])),
      http.get('/api/incidents/1/evacuation', () => HttpResponse.json({ bezirke: [UFER] })),
    ]);
    renderSeiteMitSonde('/einsaetze/1/lagekarte?evakuierungsbezirk=5');
    expect(await screen.findByLabelText('Gehört zu Evakuierungsbezirk')).toBeInTheDocument();
    expect(
      await screen.findByRole('link', { name: 'Evakuierung zu Uferstraße 12–40' }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('evakuierungsbezirk'),
    );
  });

  it('Deeplink ?evakuierungsbezirk=: Fläche in einer anderen Ansicht → erst Ansicht wechseln, dann wählen (LFH-673)', async () => {
    const ZONE_NORD = {
      id: 8,
      einsatz_id: 1,
      typ: 'evakuierungsbezirk',
      geometrie_typ: 'Polygon',
      geometrie: '{"type":"Polygon","coordinates":[[[8.6,50.1],[8.7,50.1],[8.7,50.2],[8.6,50.1]]]}',
      label: null,
      farbe: null,
      notiz: null,
      gefahrengebiet_id: null,
      evakuierungsbezirk_id: 5,
      ansicht_id: 2,
      erstellt_von: 1,
      erstellt_at: '',
      geaendert_at: '',
    };
    basisHandler([
      http.get('/api/incidents/1/zones', () => HttpResponse.json([ZONE_NORD])),
      http.get('/api/incidents/1/map-views', () =>
        HttpResponse.json([
          {
            id: 1,
            einsatz_id: 1,
            name: 'Standard',
            reihenfolge: 0,
            ist_standard: true,
            erstellt_at: '',
            geaendert_at: '',
          },
          {
            id: 2,
            einsatz_id: 1,
            name: 'Nord',
            reihenfolge: 1,
            ist_standard: false,
            erstellt_at: '',
            geaendert_at: '',
          },
        ]),
      ),
    ]);
    renderSeiteMitSonde('/einsaetze/1/lagekarte?evakuierungsbezirk=5');
    expect(await screen.findByLabelText('Gehört zu Evakuierungsbezirk')).toBeInTheDocument();
    await waitFor(() => {
      const ort = screen.getByTestId('location-search').textContent ?? '';
      expect(ort).toContain('ansicht=2');
      expect(ort).not.toContain('evakuierungsbezirk');
    });
  });

  it('Deeplink ?evakuierungsbezirk=: unbrauchbar oder ohne Fläche wird geräumt (LFH-673)', async () => {
    basisHandler();
    const { unmount } = renderSeiteMitSonde('/einsaetze/1/lagekarte?evakuierungsbezirk=abc');
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('evakuierungsbezirk'),
    );
    unmount();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?evakuierungsbezirk=77');
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('evakuierungsbezirk'),
    );
    expect(screen.queryByLabelText('Gehört zu Evakuierungsbezirk')).not.toBeInTheDocument();
  });

  it('Deeplink ?platzieren=betreuungsstelle: ohne Modul Betreuung kein Platziermodus (LFH-673)', async () => {
    basisHandler([
      http.get('/api/incidents/1/module-access', () =>
        HttpResponse.json(freigabenFixture({ betreuung: { sichtbar: false, zugriff: false } })),
      ),
    ]);
    renderSeiteMitSonde('/einsaetze/1/lagekarte?platzieren=betreuungsstelle:4');
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('platzieren'),
    );
    expect(platzierModusAn()).toBe(false);
  });

  it('Reverse-Deeplink ?gefahrengebiet=: räumt den Param aus der URL (apply-then-clean) und die Selektion bleibt bestehen (LFH-155)', async () => {
    const ZONE_GG = {
      id: 7,
      einsatz_id: 1,
      typ: 'gefahrengebiet',
      geometrie_typ: 'Polygon',
      geometrie: '{"type":"Polygon","coordinates":[[[8.6,50.1],[8.7,50.1],[8.7,50.2],[8.6,50.1]]]}',
      label: 'GG-Zone',
      farbe: null,
      notiz: null,
      gefahrengebiet_id: 10,
      erstellt_von: 1,
      erstellt_at: '',
      geaendert_at: '',
    };
    const GEBIET = {
      id: 10,
      einsatz_id: 1,
      label: 'Nord',
      zonen_ids: [7],
      hoechste_warnstufe: 'keine',
    };
    basisHandler([
      http.get('/api/incidents/1/zones', () => HttpResponse.json([ZONE_GG])),
      http.get('/api/incidents/1/hazard-areas', () => HttpResponse.json([GEBIET])),
    ]);
    renderSeiteMitSonde('/einsaetze/1/lagekarte?gefahrengebiet=10');
    // Zone selektiert → Inspector offen (Sonde startet mit ?gefahrengebiet=10).
    expect(await screen.findByLabelText('Gehört zu Gefahrengebiet')).toBeInTheDocument();
    // apply-then-clean: der Param ist nach dem Anwenden aus der URL geräumt.
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('gefahrengebiet'),
    );
    // Idempotenz (StrictMode-fest): der erneute Effekt-Lauf mit geräumtem Param selektiert nicht
    // erneut — die Selektion bleibt.
    expect(screen.getByLabelText('Gehört zu Gefahrengebiet')).toBeInTheDocument();
  });

  /**
   * Platzier-Auftrag von außen. Der Effekt räumt den Parameter (apply-then-clean), aber
   * `darfSchreiben` kennt kein „noch unbekannt" — für einen noch nicht geladenen Einsatz liefert
   * `darfImEinsatzSchreiben` `false`. Ohne Lade-Riegel löschte der erste Commit den Auftrag, und
   * der Deeplink wäre wirkungslos.
   *
   * Genau das ist der Fall eines Deeplinks — F5, neuer Tab, geteilter Link. Der In-App-Weg über die
   * Schadensdetailseite verdeckt ihn, weil `darfSchreiben` dort schon im ersten Render steht.
   */
  it('Deeplink ?platzieren= räumt den Param und startet den Platzier-Modus (LFH-340)', async () => {
    basisHandler();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?platzieren=schaden:10');

    // Der Modus ist an der Koordinaten-Karte der Sidebar und am Fadenkreuz der Kartenspalte
    // ablesbar — beide stehen nur, solange `platzierungZiel` gesetzt ist.
    await waitFor(() => expect(platzierModusAn()).toBe(true));
    // apply-then-clean: erst nach dem Anwenden ist der Param weg.
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('platzieren'),
    );
  });

  /**
   * Koordinatensprung: die Sprungpalette schickt `?zentrum=<lat>,<lon>`. Die Karte fliegt die
   * Stelle an und räumt den Parameter — sonst zöge ein Neuladen die Karte wieder dorthin. Auch ein
   * Beobachter darf das: Anfliegen ist Lesen.
   */
  it('Deeplink ?zentrum= fliegt die Stelle an und räumt den Param (LFH-619)', async () => {
    basisHandler([
      http.get('/api/incidents/1', () =>
        HttpResponse.json({
          ...EINSATZ,
          meine_rolle: 'beobachter',
          meine_rechte: rechteFuer('beobachter'),
        }),
      ),
    ]);
    renderSeiteMitSonde('/einsaetze/1/lagekarte?zentrum=52.52,13.405');

    await waitFor(() =>
      expect(screen.getByTestId('flyto')).toHaveTextContent('{"lng":13.405,"lat":52.52}'),
    );
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('zentrum'),
    );
  });

  it('Deeplink ?zentrum= setzt die Suchnadel mit der Koordinate; „Suchnadel entfernen“ räumt sie (LFH-638)', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?zentrum=52.52,13.405');
    const band = await screen.findByRole('region', { name: 'Suchnadel' });
    // Ohne Einstellung WGS84 — dieselbe Beschriftung wie die Koordinatenanzeige der Karte.
    expect(band).toHaveTextContent(formatiere(52.52, 13.405, 'wgs84'));
    expect(JSON.parse(screen.getByTestId('suchnadel').textContent ?? 'null')).toMatchObject({
      lat: 52.52,
      lon: 13.405,
    });
    await user.click(screen.getByRole('button', { name: 'Suchnadel entfernen' }));
    expect(screen.getByTestId('suchnadel')).toHaveTextContent('null');
    expect(screen.queryByRole('region', { name: 'Suchnadel' })).toBeNull();
    // Entfernen fliegt nirgends hin: das Anflugziel bleibt das des Sprungs.
    expect(screen.getByTestId('flyto')).toHaveTextContent('{"lng":13.405,"lat":52.52}');
  });

  it('Ortssuche in der Leiste: Koordinate tippen, Treffer wählen → Anflug und Nadel; eine neue ersetzt die alte, Neuladen räumt (LFH-638)', async () => {
    basisHandler();
    const user = userEvent.setup();
    objekteVorn();
    const { unmount } = renderSeite();
    const feld = await screen.findByLabelText('Kartenobjekte suchen');
    await user.type(feld, '52.52194, 13.41321');
    await user.click(screen.getByRole('button', { name: formatiere(52.52194, 13.41321, 'wgs84') }));
    expect(screen.getByTestId('flyto')).toHaveTextContent('{"lng":13.41321,"lat":52.52194}');
    expect(screen.getByRole('region', { name: 'Suchnadel' })).toHaveTextContent(
      formatiere(52.52194, 13.41321, 'wgs84'),
    );

    await user.clear(feld);
    await user.type(feld, '48.13743, 11.57549');
    await user.click(screen.getByRole('button', { name: formatiere(48.13743, 11.57549, 'wgs84') }));
    expect(screen.getAllByRole('region', { name: 'Suchnadel' })).toHaveLength(1);
    expect(JSON.parse(screen.getByTestId('suchnadel').textContent ?? 'null')).toMatchObject({
      lat: 48.13743,
      lon: 11.57549,
    });

    // Nicht gespeichert: nach dem Neuladen steht keine Nadel.
    unmount();
    renderSeite();
    await screen.findByLabelText('Kartenobjekte suchen');
    expect(screen.getByTestId('suchnadel')).toHaveTextContent('null');
  });

  it('Deeplink ?ort= bei 390 px: Text im Suchfeld, Leiste offen, Adresssuche läuft, Param geräumt (LFH-638)', async () => {
    setzeViewportBreite(390);
    const anfragen: string[] = [];
    basisHandler([
      http.get('/api/incidents/1/map/place-search', ({ request }) => {
        anfragen.push(new URL(request.url).searchParams.get('q') ?? '');
        return HttpResponse.json({
          zustand: 'ok',
          treffer: [
            { lat: 51.1, lon: 10.4, name: 'Hauptstraße 12, A' },
            { lat: 48.1, lon: 11.5, name: 'Hauptstraße 12, B' },
          ],
        });
      }),
    ]);
    renderSeiteMitSonde('/einsaetze/1/lagekarte?ort=Hauptstra%C3%9Fe%2012');
    expect(await screen.findByRole('button', { name: 'Hauptstraße 12, B' })).toBeInTheDocument();
    // Das Suchfeld steht in „Objekte“: der Link holt die Ansicht nach vorn (LLH-1028).
    expect(screen.getByRole('tab', { name: 'Objekte' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByLabelText('Kartenobjekte suchen')).toHaveValue('Hauptstraße 12');
    expect(screen.getByRole('heading', { name: 'Adresse' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Kartenleiste' })).toBeVisible();
    expect(anfragen).toEqual(['Hauptstraße 12']);
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('ort='),
    );
  });

  it('Deeplink ?ort= mit genau einem Treffer: ein Wechsel der Ansicht fliegt nicht erneut (LFH-638)', async () => {
    let anfragen = 0;
    basisHandler([
      http.get('/api/incidents/1/map/place-search', () => {
        anfragen += 1;
        return HttpResponse.json({
          zustand: 'ok',
          treffer: [{ lat: 51.1, lon: 10.4, name: 'Rathaus, Musterstadt' }],
        });
      }),
    ]);
    const user = userEvent.setup();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?ort=Rathaus');
    await waitFor(() =>
      expect(screen.getByTestId('flyto')).toHaveTextContent('{"lng":10.4,"lat":51.1}'),
    );
    // Die Person sucht danach selbst weiter …
    const feld = screen.getByLabelText('Kartenobjekte suchen');
    await user.clear(feld);
    await user.type(feld, '48.13743, 11.57549');
    await user.click(screen.getByRole('button', { name: formatiere(48.13743, 11.57549, 'wgs84') }));
    // … und wechselt die Ansicht hin und zurück: die Suche bleibt montiert und behält ihren Begriff.
    await user.click(screen.getByRole('tab', { name: 'Ebenen' }));
    await user.click(screen.getByRole('tab', { name: 'Objekte' }));
    expect(screen.getByLabelText('Kartenobjekte suchen')).toHaveValue('48.13743, 11.57549');
    expect(screen.getByTestId('flyto')).toHaveTextContent('{"lng":11.57549,"lat":48.13743}');
    expect(anfragen).toBe(1);
  });

  it('Deeplink ?zentrum=: ein unbrauchbarer Wert fliegt nichts an und wird trotzdem geräumt', async () => {
    basisHandler();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?zentrum=52.52');

    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('zentrum'),
    );
    expect(screen.getByTestId('flyto')).toHaveTextContent('null');
  });

  it('Deeplink ?platzieren=: ein Beobachter kommt nicht in den Platzier-Modus', async () => {
    // Der Modus endet in einem PATCH; ohne Schreibrecht wäre der Klick eine Einladung in einen 403.
    // Der Param wird trotzdem geräumt, damit ein Neuladen ihn nicht wieder aufgreift.
    basisHandler([
      http.get('/api/incidents/1', () =>
        HttpResponse.json({
          ...EINSATZ,
          meine_rolle: 'beobachter',
          meine_rechte: rechteFuer('beobachter'),
        }),
      ),
    ]);
    renderSeiteMitSonde('/einsaetze/1/lagekarte?platzieren=schaden:10');

    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('platzieren'),
    );
    expect(platzierModusAn()).toBe(false);
  });

  it('Deeplink ?platzieren=betreuungsstelle: startet den Platzier-Modus und räumt (LFH-673)', async () => {
    basisHandler();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?platzieren=betreuungsstelle:4');
    await waitFor(() => expect(platzierModusAn()).toBe(true));
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('platzieren'),
    );
  });

  it('Deeplink ?platzieren=betreuungsstelle: ein Beobachter kommt nicht in den Modus (LFH-673)', async () => {
    basisHandler([
      http.get('/api/incidents/1', () =>
        HttpResponse.json({
          ...EINSATZ,
          meine_rolle: 'beobachter',
          meine_rechte: rechteFuer('beobachter'),
        }),
      ),
    ]);
    renderSeiteMitSonde('/einsaetze/1/lagekarte?platzieren=betreuungsstelle:4');
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('platzieren'),
    );
    expect(platzierModusAn()).toBe(false);
  });

  it('Deeplink ?platzieren=bereitstellungsraum: startet den Platzier-Modus und räumt (LLH-1107)', async () => {
    basisHandler();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?platzieren=bereitstellungsraum:6');
    await waitFor(() => expect(platzierModusAn()).toBe(true));
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('platzieren'),
    );
  });

  it('Deeplink ?platzieren=bereitstellungsraum: ohne Modul Bereitstellungsräume kein Platziermodus (LLH-1107)', async () => {
    basisHandler([
      http.get('/api/incidents/1/module-access', () =>
        HttpResponse.json(freigabenFixture({ bereitstellungsraeume: { zugriff: false } })),
      ),
    ]);
    renderSeiteMitSonde('/einsaetze/1/lagekarte?platzieren=bereitstellungsraum:6');
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('platzieren'),
    );
    expect(platzierModusAn()).toBe(false);
  });

  it('Deeplink ?platzieren=tier: startet den Platzier-Modus und räumt (LLH-1123)', async () => {
    basisHandler();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?platzieren=tier:4&zurueck=1');
    await waitFor(() => expect(platzierModusAn()).toBe(true));
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('platzieren'),
    );
    expect(screen.getByTestId('location-search')).not.toHaveTextContent('zurueck');
  });

  it('Deeplink ?platzieren=tier: ohne Modul Tiere kein Platziermodus, der Auftrag wird geräumt (LLH-1123)', async () => {
    basisHandler([
      http.get('/api/incidents/1/module-access', () =>
        HttpResponse.json(freigabenFixture({ tiere: { zugriff: false } })),
      ),
    ]);
    renderSeiteMitSonde('/einsaetze/1/lagekarte?platzieren=tier:4');
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('platzieren'),
    );
    expect(platzierModusAn()).toBe(false);
  });

  it('Deeplink ?platzieren=person: startet den Platzier-Modus und räumt (LFH-670)', async () => {
    basisHandler();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?platzieren=person:5');
    await waitFor(() => expect(platzierModusAn()).toBe(true));
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('platzieren'),
    );
  });

  it('Deeplink ?platzieren=person: ohne Modul Personen kein Platziermodus (LFH-670)', async () => {
    // Schreibrecht im Einsatz reicht nicht: der PATCH einer Person verlangt das Modul, ohne es endete
    // der Klick auf die Karte in einem 403.
    basisHandler([
      http.get('/api/incidents/1/module-access', () =>
        HttpResponse.json(freigabenFixture({ personen: { sichtbar: false, zugriff: false } })),
      ),
    ]);
    renderSeiteMitSonde('/einsaetze/1/lagekarte?platzieren=person:5');
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('platzieren'),
    );
    expect(platzierModusAn()).toBe(false);
  });

  it('hebt eine Zone auf (DELETE)', async () => {
    let geloescht = false;
    const ZONE_FREI = {
      id: 7,
      einsatz_id: 1,
      typ: 'freie_skizze',
      geometrie_typ: 'Polygon',
      geometrie: '{"type":"Polygon","coordinates":[[[8.6,50.1],[8.7,50.1],[8.7,50.2],[8.6,50.1]]]}',
      label: 'Skizze',
      farbe: '#00ff00',
      notiz: null,
      erstellt_von: 1,
      erstellt_at: '',
      geaendert_at: '',
    };
    basisHandler([
      http.get('/api/incidents/1/zones', () => HttpResponse.json([ZONE_FREI])),
      http.delete('/api/incidents/1/zones/7', () => {
        geloescht = true;
        return new HttpResponse(null, { status: 204 });
      }),
    ]);
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('zone-7'));
    await user.click(await screen.findByRole('button', { name: 'Zone aufheben' }));
    // Rückfrage vor dem harten Löschen: ohne Bestätigung geht kein DELETE raus.
    const rueckfrage = await offeneRueckfrage();
    expect(geloescht).toBe(false);
    await user.click(within(rueckfrage).getByRole('button', { name: 'Zone aufheben' }));
    await waitFor(() => expect(geloescht).toBe(true));
  });

  // --- Bild-Hintergründe ---

  it('Smoke: Bild in der Liste → Blob-URL wird geladen → BildOverlay landet an Kartenflaeche', async () => {
    const BILD = {
      id: 3,
      einsatz_id: 1,
      name: 'lageplan.png',
      mime: 'image/png',
      groesse: 12345,
      ecken_json: JSON.stringify([
        [9.0, 50.0],
        [9.1, 50.0],
        [9.1, 49.9],
        [9.0, 49.9],
      ]),
      opazitaet: 80,
      sichtbar: true,
      reihenfolge: 1,
      hochgeladen_von: 1,
      erstellt_at: '',
      geaendert_at: '',
    };
    basisHandler([
      http.get('/api/incidents/1/map/background-images', () => HttpResponse.json([BILD])),
      // Kein `new Blob(...)` als Body: jsdoms Blob hat kein `stream()`, undicis `extractBody` ruft
      // es aber beim Bau der Response. Der Handler stürbe still im MSW-Lookup, und der Test
      // scheiterte an einer leeren Anzeige, als wäre die Komponente kaputt. Den MIME-Typ trägt der
      // Header.
      http.get(
        '/api/incidents/1/map/background-images/3/download',
        () =>
          new HttpResponse(new TextEncoder().encode('pixeldata'), {
            status: 200,
            headers: { 'Content-Type': 'image/png' },
          }),
      ),
    ]);
    renderSeite();
    // Blob-URL geladen → bilder-count an Kartenflaeche steigt auf 1.
    await waitFor(() => {
      expect(screen.getByTestId('bilder-count')).toHaveTextContent('1');
    });
  });

  it('Refetch mit weiterhin vorhandenem Bild: bestehende Blob-URL wird NICHT revoked, nur neue geladen; entferntes Bild wird revoked', async () => {
    // Der Cleanup des Blob-URL-Effekts läuft vor jedem Re-Run (jedem Refetch der Bilderliste). Ein
    // pauschales revoke machte aktive Bilder unbrauchbar. Belegt: ein Refetch, in dem A bleibt,
    // revoked A nicht — einer, in dem A fehlt, schon.
    const erstelle = vi.mocked(URL.createObjectURL as (b: Blob) => string);
    const revoke = vi.mocked(URL.revokeObjectURL as (u: string) => void);
    erstelle.mockReset();
    revoke.mockReset();
    // Distinkte URLs je Aufruf (A=erster, B=zweiter); der globale Stub liefert sonst für alle
    // denselben String.
    let n = 0;
    erstelle.mockImplementation(() => `blob:url-${++n}`);

    const bild = (id: number, name: string) => ({
      id,
      einsatz_id: 1,
      name,
      mime: 'image/png',
      groesse: 12345,
      ecken_json: JSON.stringify([
        [9.0, 50.0],
        [9.1, 50.0],
        [9.1, 49.9],
        [9.0, 49.9],
      ]),
      opazitaet: 80,
      sichtbar: true,
      reihenfolge: 1,
      hochgeladen_von: 1,
      erstellt_at: '',
      geaendert_at: '',
    });
    const A = bild(3, 'a.png');
    const B = bild(4, 'b.png');

    let bilderListe = [A];
    basisHandler([
      http.get('/api/incidents/1/map/background-images', () => HttpResponse.json(bilderListe)),
      // Beide Downloads liefern Pixeldaten, die id steckt im Pfad. Kein `new Blob(...)` als Body
      // (siehe Smoke-Test).
      http.get(
        '/api/incidents/1/map/background-images/:bildId/download',
        () =>
          new HttpResponse(new TextEncoder().encode('pixeldata'), {
            status: 200,
            headers: { 'Content-Type': 'image/png' },
          }),
      ),
    ]);
    const { client, unmount } = renderSeite();

    // revoke läuft über Array.forEach(URL.revokeObjectURL) → der Mock zeichnet (index, array) mit
    // auf. Daher gegen das erste Argument prüfen.
    const wurdeRevoked = (url: string) => revoke.mock.calls.some((c) => c[0] === url);

    // 1) A geladen → genau ein createObjectURL-Aufruf (A's URL).
    await waitFor(() => expect(screen.getByTestId('bilder-count')).toHaveTextContent('1'));
    expect(erstelle).toHaveBeenCalledTimes(1);
    const urlVonA = 'blob:url-1';

    // 2) Refetch mit erweiterter Liste [A, B] (neue Array-Ref → Effekt läuft erneut, samt Cleanup).
    bilderListe = [A, B];
    await client.invalidateQueries({ queryKey: ['einsatz-kartenbilder', 1] });

    // B wird geladen → zwei Overlays.
    await waitFor(() => expect(screen.getByTestId('bilder-count')).toHaveTextContent('2'));
    // Diskriminierend: A's aktive URL darf beim Refetch nicht freigegeben worden sein.
    expect(revoke).not.toHaveBeenCalled();
    // A wurde nicht erneut geladen (Guard greift): genau A + B.
    expect(erstelle).toHaveBeenCalledTimes(2);

    // 3) Refetch mit entferntem A (nur noch B) → A's URL wird inkrementell revoked.
    bilderListe = [B];
    await client.invalidateQueries({ queryKey: ['einsatz-kartenbilder', 1] });
    await waitFor(() => expect(screen.getByTestId('bilder-count')).toHaveTextContent('1'));
    await waitFor(() => expect(wurdeRevoked(urlVonA)).toBe(true));
    // Kein weiterer Load durch das Entfernen.
    expect(erstelle).toHaveBeenCalledTimes(2);

    // 4) Unmount → der eigene Unmount-Effekt gibt die dann aktive URL (B = 'blob:url-2') frei.
    expect(wurdeRevoked('blob:url-2')).toBe(false);
    unmount();
    expect(wurdeRevoked('blob:url-2')).toBe(true);
  });
});

// --- Zwei-Phasen-Zeichnen (Overlay + Speicher-Bestätigung) ---

/** msw-POST-Handler für /zonen, der Aufrufe zählt und den letzten Body aufzeichnet. */
function erstelleZonenPostSpy() {
  let anzahl = 0;
  let letzterBody: { typ?: string; geometrie_typ?: string; geometrie?: string } | null = null;
  const handler = http.post('/api/incidents/1/zones', async ({ request }) => {
    anzahl += 1;
    letzterBody = (await request.json()) as typeof letzterBody;
    return HttpResponse.json({
      id: 5,
      einsatz_id: 1,
      typ: letzterBody!.typ,
      geometrie_typ: letzterBody!.geometrie_typ,
      geometrie: letzterBody!.geometrie,
      label: null,
      farbe: null,
      notiz: null,
      erstellt_von: 1,
      erstellt_at: '',
      geaendert_at: '',
    });
  });
  return { handler, count: () => anzahl, lastBody: () => letzterBody! };
}

describe('LagekartePage · Abschnittsflächen behalten ihre Identität (LFH-945)', () => {
  it('ein Rerender ohne Flächenänderung gibt der Karte dieselbe Flächenliste', async () => {
    const abschnitt = {
      ...ABSCHNITT_OHNE_FLAECHE,
      flaeche_geojson: JSON.stringify({
        type: 'Polygon',
        coordinates: [
          [
            [8.6, 50.1],
            [8.7, 50.1],
            [8.7, 50.2],
            [8.6, 50.1],
          ],
        ],
      }),
    };
    basisHandler([http.get('/api/incidents/1/sectors', () => HttpResponse.json([abschnitt]))]);
    const ansicht = renderSeite();
    await screen.findByRole('button', { name: 'flaeche-3' });
    const vorher = flaechenProps[flaechenProps.length - 1];
    const renders = flaechenProps.length;

    // Rerender der Seite wie bei einem Eigenpositions-Fix oder einer Live-Invalidierung anderer
    // Daten: die Karte darf keine neue Liste sehen, sonst setzte sie die Flächen neu.
    ansicht.rerender(
      <Routes>
        <Route path="/einsaetze/:id/lagekarte" element={<LagekartePage />} />
      </Routes>,
    );
    expect(flaechenProps.length).toBeGreaterThan(renders);
    expect(flaechenProps[flaechenProps.length - 1]).toBe(vorher);
  });
});

describe('LagekartePage · bbox-Pfad für bbox-abhängige Ebenen (LFH-81)', () => {
  it('KRITIS aus, Energie an → der Ausschnitt wird gemeldet und die Ebene damit abgefragt', async () => {
    const angefragt: (string | null)[] = [];
    basisHandler([
      http.get('/api/map/overlays/energie', ({ request }) => {
        angefragt.push(new URL(request.url).searchParams.get('bbox'));
        return HttpResponse.json({
          quelle: 'energie',
          status: 'ok',
          attribution: '© OpenStreetMap-Beitragende (ODbL)',
          features: { type: 'FeatureCollection', features: [] },
        });
      }),
    ]);
    const user = userEvent.setup();
    renderSeite();
    // Ohne sichtbare bbox-Ebene hört die Seite keinen Ausschnitt — die Karte spart sich die
    // Meldung.
    expect(await screen.findByTestId('bbox-callback')).toHaveTextContent('aus');

    // Fachebenen und ihre Untergruppe starten zugeklappt — erst aufklappen, dann liegt der Schalter
    // im Baum.
    await user.click(await screen.findByRole('button', { name: /^Fachebenen/ }));
    await user.click(await screen.findByRole('button', { name: /^Verkehr & Infrastruktur/ }));
    await user.click(await screen.findByRole('switch', { name: 'Energieanlagen' }));

    // Die tragende Aussage: der Ausschnitt hängt nicht an KRITIS allein.
    await waitFor(() => expect(screen.getByTestId('bbox-callback')).toHaveTextContent('an'));
    await user.click(await screen.findByRole('button', { name: 'bbox-melden' }));
    // Gerastert wie bei KRITIS (0,05°-Gitter nach außen) — derselbe Schlüssel für benachbarte
    // Ausschnitte.
    await waitFor(() => expect(angefragt).toContain('7,51.5,7.15,51.6'));
  });
});

describe('LagekartePage · vom Betreiber abgeschaltete Fachebene (LLH-2104)', () => {
  const leer = (quelle: string) =>
    HttpResponse.json({
      quelle,
      status: 'leer',
      attribution: 'Quelle',
      features: { type: 'FeatureCollection', features: [] },
    });

  // Gespeicherte Ansicht mit NINA und DWD an; DWD ist der Taktgeber, an dem der Test erkennt,
  // dass die Fachebenen abgefragt wurden.
  function mitAnsicht(abgeschaltet: string[], angefragt: string[]) {
    basisHandler(
      [
        http.get('/api/map/overlays/nina', () => {
          angefragt.push('nina');
          return leer('nina');
        }),
        http.get('/api/map/overlays/dwd', () => {
          angefragt.push('dwd');
          return leer('dwd');
        }),
        http.get('/api/incidents/1/map-views', () =>
          HttpResponse.json([
            {
              id: 1,
              einsatz_id: 1,
              name: 'Standard',
              reihenfolge: 0,
              ist_standard: true,
              erstellt_at: '',
              geaendert_at: '',
              fachebenen_sichtbar: { nina: true, dwd: true },
            },
          ]),
        ),
      ],
      {
        online_styles: [],
        offline_verfuegbar: false,
        offline_tiles_url: null,
        offline_attribution: null,
        offline_regionen: [],
        karten_bau_verfuegbar: false,
        fachebenen_abgeschaltet: abgeschaltet,
      },
    );
  }

  it('Gegenprobe: eingeschaltet fragt die Seite NINA aus der gespeicherten Ansicht ab', async () => {
    const angefragt: string[] = [];
    mitAnsicht([], angefragt);
    renderSeite();
    await waitFor(() => expect(angefragt).toContain('nina'));
  });

  it('abgeschaltet fragt die Seite NINA nie ab, obwohl die Ansicht sie gespeichert hat', async () => {
    const angefragt: string[] = [];
    mitAnsicht(['nina'], angefragt);
    renderSeite();
    await waitFor(() => expect(angefragt).toContain('dwd'));
    expect(angefragt).not.toContain('nina');
  });
});

describe('LFH-145: Zeichnen-Abschluss + Bestätigung', () => {
  beforeEach(objekteVorn);

  it('Zone zeichnen → Overlay „zeichnen" sichtbar', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    expect(await screen.findByText('Gefahrengebiet · Fläche')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abschließen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeInTheDocument();
  });

  it('nach Abschluss (Stub) → Phase „bestaetigen", noch NICHT persistiert', async () => {
    const spy = erstelleZonenPostSpy();
    basisHandler([spy.handler]);
    const user = userEvent.setup();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    await user.click(await screen.findByText('zone-fertig'));
    expect(await screen.findByRole('button', { name: 'Speichern' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verwerfen' })).toBeInTheDocument();
    expect(spy.count()).toBe(0);
  });

  it('Speichern → POST /zonen mit der Geometrie', async () => {
    const spy = erstelleZonenPostSpy();
    basisHandler([spy.handler]);
    const user = userEvent.setup();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    await user.click(await screen.findByText('zone-fertig'));
    await user.click(await screen.findByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(spy.count()).toBe(1));
    expect(spy.lastBody().typ).toBe('gefahrengebiet');
  });

  it('Verwerfen → kein POST, Overlay weg', async () => {
    const spy = erstelleZonenPostSpy();
    basisHandler([spy.handler]);
    const user = userEvent.setup();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    await user.click(await screen.findByText('zone-fertig'));
    await user.click(await screen.findByRole('button', { name: 'Verwerfen' }));
    expect(spy.count()).toBe(0);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Speichern' })).not.toBeInTheDocument(),
    );
  });

  it('Abbrechen in Phase zeichnen → kein POST, Overlay weg', async () => {
    const spy = erstelleZonenPostSpy();
    basisHandler([spy.handler]);
    const user = userEvent.setup();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    await user.click(await screen.findByRole('button', { name: 'Abbrechen' }));
    expect(spy.count()).toBe(0);
    await waitFor(() =>
      expect(screen.queryByText('Gefahrengebiet · Fläche')).not.toBeInTheDocument(),
    );
  });

  it('neuer Zeichenstart während offener Bestätigung räumt die alte Bestätigung weg (kein hängendes Overlay)', async () => {
    // Gefahrengebiet fertigzeichnen (→ Bestätigung), dann ohne Speichern/Verwerfen einen anderen
    // Zonentyp starten: die alte Bestätigung darf nicht hängen bleiben.
    const spy = erstelleZonenPostSpy();
    basisHandler([spy.handler]);
    const user = userEvent.setup();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    await user.click(await screen.findByText('zone-fertig'));
    expect(await screen.findByRole('button', { name: 'Speichern' })).toBeInTheDocument();

    await waehleWerkzeug(user, 'Absperrgrenze');
    // Zurück in Phase „zeichnen" für den neuen Entwurf, keine hängende Bestätigung.
    expect(screen.queryByRole('button', { name: 'Speichern' })).not.toBeInTheDocument();
    expect(await screen.findByText('Absperrgrenze · Linie')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abschließen' })).toBeInTheDocument();
    expect(spy.count()).toBe(0);
  });
});

/** Schlanker Seitenkopf, die Karte führt, die rechte Leiste trägt Ebenen + Auswahl. */
describe('kopfMeta', () => {
  it('nennt verortete und — wenn es sie gibt — nicht verortete Objekte', () => {
    expect(kopfMeta(12, 0, false)).toBe('12 verortet');
    expect(kopfMeta(12, 3, false)).toBe('12 verortet · 3 nicht verortet');
  });

  it('behauptet im Fehlerfall keine Zahl', () => {
    expect(kopfMeta(0, 0, true)).toBe('— verortet');
  });
});

describe('LagekartePage · Neuentwurf S5', () => {
  it('trägt Titel und Mono-Meta im Seitenkopf', async () => {
    basisHandler();
    renderSeite();
    await waitFor(() => expect(screen.queryByTestId('modul-gerippe')).not.toBeInTheDocument());
    expect(await screen.findByRole('heading', { level: 1, name: 'Lagekarte' })).toBeInTheDocument();
    // Schaden 9 ist verortet, UHS 5 (BHP 50) nicht.
    const meta = document.querySelector('[data-lfh="seitenkopf-meta"]') as HTMLElement;
    await waitFor(() => expect(meta).toHaveTextContent('verortet · 1 nicht verortet'));
  });

  // LLH-1033: den Einsatzort ohne Koordinate führt die Objektliste (Zeile, Marke), die Kopfzahl
  // nicht — sonst hinge sie an einer zweiten Quelle, und die Kopfzeile bräche am Handschirm um.
  it('Kopfzahl zählt den Einsatzort ohne Koordinate nicht mit', async () => {
    basisHandler([
      http.get('/api/incidents/1', () =>
        HttpResponse.json({ ...EINSATZ, einsatzort_lat: null, einsatzort_lon: null }),
      ),
    ]);
    renderSeite();
    // Vorbedingung: der Einsatz ist geladen, die Objektliste führt den Einsatzort ohne Ort.
    await waitFor(() =>
      expect(document.querySelector('[data-paneel="objekte-einsatzort"]')).toBeInTheDocument(),
    );
    const meta = document.querySelector('[data-lfh="seitenkopf-meta"]') as HTMLElement;
    await waitFor(() => expect(meta).toHaveTextContent('verortet · 1 nicht verortet'));
  });

  // LLH-1953: ohne Punkt schweigt die Karte nicht, sie nennt den fehlenden Einsatzort im Fuß.
  it('nennt den Einsatzort ohne Koordinate im Kartenfuß, mit Platzieren und Sprung', async () => {
    basisHandler([
      http.get('/api/incidents/1', () =>
        HttpResponse.json({ ...EINSATZ, einsatzort_lat: null, einsatzort_lon: null }),
      ),
    ]);
    const user = userEvent.setup();
    renderSeite();
    const region = await screen.findByRole('region', { name: 'Einsatzort' });
    expect(region.closest('[data-lfh="einsatzort-band"]')).not.toBeNull();
    expect(region).toHaveTextContent('Einsatzort nicht verortet');
    expect(region).toHaveTextContent('ELW');
    const band = document.querySelector<HTMLElement>('[data-lfh="einsatzort-band"]')!;
    expect(await within(band).findByRole('link', { name: 'Adresse eintragen' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einsatzdaten?paneel=einsatzort',
    );
    // Platzieren ist ein Kartenmodus: das Modus-Band übernimmt, der Hinweis tritt zurück.
    await user.click(within(band).getByRole('button', { name: 'Auf der Karte setzen' }));
    await waitFor(() => expect(document.querySelector('[data-lfh="einsatzort-band"]')).toBeNull());
  });

  it('zeigt mit gesetztem Einsatzort kein Einsatzort-Band', async () => {
    basisHandler();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    expect(document.querySelector('[data-lfh="einsatzort-band"]')).toBeNull();
  });

  it('lässt den Sprung weg, wenn die Einsatzdaten gesperrt sind', async () => {
    basisHandler([
      http.get('/api/incidents/1', () =>
        HttpResponse.json({ ...EINSATZ, einsatzort_lat: null, einsatzort_lon: null }),
      ),
      http.get('/api/incidents/1/module-access', () =>
        HttpResponse.json(freigabenFixture({ einsatzdaten: { zugriff: false } })),
      ),
    ]);
    renderSeite();
    const band = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-lfh="einsatzort-band"]');
      expect(el).not.toBeNull();
      return el!;
    });
    await within(band).findByRole('button', { name: 'Auf der Karte setzen' });
    expect(within(band).queryByRole('link')).toBeNull();
  });

  it('zeigt im gesicherten Stand kein Einsatzort-Band', async () => {
    const ohneOrt = { ...EINSATZ, einsatzort_lat: null, einsatzort_lon: null };
    basisHandler([
      http.get('/api/incidents/1', () => HttpResponse.json(ohneOrt)),
      http.get('/api/incidents/1/situation-snapshots', () => HttpResponse.json([STAND_A])),
      http.get('/api/incidents/1/situation-snapshots/3', () =>
        HttpResponse.json({ ...STAND_A, daten: { einsatz: ohneOrt } }),
      ),
    ]);
    renderSeite('/einsaetze/1/lagekarte?snapshot=3');
    await screen.findByText('Historischer Stand — schreibgeschützt');
    expect(document.querySelector('[data-lfh="einsatzort-band"]')).toBeNull();
  });

  it('zeigt im gesicherten Stand die eingefrorenen Fremdebenen als Zeile, ohne Menü (LLH-2130)', async () => {
    const sha = 'b'.repeat(64);
    const fremd = {
      id: 4,
      name: 'Pegel damals',
      color: 'fremd-2',
      source: 'url',
      url_host: 'geo.example.org',
      feature_count: 1,
      dropped_count: 0,
      sha256: sha,
    };
    basisHandler([
      http.get('/api/incidents/1/situation-snapshots', () => HttpResponse.json([STAND_A])),
      http.get('/api/incidents/1/situation-snapshots/3', () =>
        HttpResponse.json({ ...STAND_A, daten: { einsatz: EINSATZ, fremdebenen: [fremd] } }),
      ),
      http.get(`/api/incidents/1/situation-snapshots/3/foreign-layers/${sha}/data`, () =>
        HttpResponse.json({ type: 'FeatureCollection', features: [] }),
      ),
    ]);
    renderSeite('/einsaetze/1/lagekarte?snapshot=3');
    await screen.findByText('Historischer Stand — schreibgeschützt');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Ebenen' }));
    if (!screen.queryByRole('switch', { name: 'Pegel damals' })) {
      await user.click(await screen.findByRole('button', { name: /^Fremdebenen/ }));
    }
    const zeile = await screen.findByRole('switch', { name: 'Pegel damals' });
    expect(zeile).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Pegel damals.*Aktionen|Aktionen.*Pegel damals/ }),
    ).toBeNull();
  });

  it('zeigt die Drohnenquellen nur live, im gesicherten Stand weder Zeile noch Abfrage (LLH-2106)', async () => {
    const abgefragt = vi.fn();
    const quellen = http.get('/api/incidents/1/drone/sources', () => {
      abgefragt();
      return HttpResponse.json([]);
    });
    const stand = [
      http.get('/api/incidents/1/situation-snapshots', () => HttpResponse.json([STAND_A])),
      http.get('/api/incidents/1/situation-snapshots/3', () =>
        HttpResponse.json({ ...STAND_A, daten: { einsatz: EINSATZ } }),
      ),
    ];
    // Die Gruppe „Fachebenen“ merkt sich ihren Zustand über die Seite hinaus: nur zugeklappt öffnen.
    const ebenenOeffnen = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(await screen.findByRole('tab', { name: 'Ebenen' }));
      if (!screen.queryByRole('button', { name: /^Drohne / })) {
        await user.click(await screen.findByRole('button', { name: /^Fachebenen/ }));
      }
      await screen.findByRole('button', { name: /^Drohne / });
    };

    basisHandler([quellen, ...stand]);
    const live = renderSeite();
    await ebenenOeffnen(userEvent.setup());
    await waitFor(() => expect(abgefragt).toHaveBeenCalled());
    expect(document.querySelector('[data-lfh="drohnen-quellen"]')).not.toBeNull();
    expect(screen.getByRole('switch', { name: 'Drohnenlage (Suchlage)' })).toBeInTheDocument();
    live.unmount();

    abgefragt.mockClear();
    renderSeite('/einsaetze/1/lagekarte?snapshot=3');
    await screen.findByText('Historischer Stand — schreibgeschützt');
    await ebenenOeffnen(userEvent.setup());
    expect(document.querySelector('[data-lfh="drohnen-quellen"]')).toBeNull();
    expect(abgefragt).not.toHaveBeenCalled();
  });

  it('nennt ohne Schreibrecht nur den fehlenden Einsatzort, ohne Knöpfe', async () => {
    basisHandler([
      http.get('/api/incidents/1', () =>
        HttpResponse.json({
          ...EINSATZ,
          einsatzort: null,
          einsatzort_lat: null,
          einsatzort_lon: null,
          status: 'abgeschlossen',
        }),
      ),
    ]);
    renderSeite();
    const region = await screen.findByRole('region', { name: 'Einsatzort' });
    expect(region).toHaveTextContent('Einsatzort fehlt');
    const band = document.querySelector<HTMLElement>('[data-lfh="einsatzort-band"]')!;
    expect(within(band).queryByRole('button')).toBeNull();
    expect(within(band).queryByRole('link')).toBeNull();
  });

  // LFH-723: die Karte führt ihren Datenstand wie jede Seite des Lagebilds — ohne Verbindung
  // mit „offline", damit ein vorgehaltener Stand nicht als aktueller gelesen wird.
  it('führt im Seitenkopf den Datenstand, ohne Verbindung mit „offline"', async () => {
    basisHandler();
    renderSeite();
    await waitFor(() => expect(screen.queryByTestId('modul-gerippe')).not.toBeInTheDocument());
    const kopf = await waitFor(() => {
      const el = document.querySelector('[data-lfh="seitenkopf"]') as HTMLElement | null;
      expect(el).not.toBeNull();
      return el!;
    });
    await waitFor(() => expect(within(kopf).getByText(/^Stand \d{4}$/)).toBeInTheDocument());
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    expect(await within(kopf).findByText(/^Stand \d{4} · offline$/)).toBeInTheDocument();
    onLine.mockRestore();
    window.dispatchEvent(new Event('online'));
  });

  it('Marker-Klick füllt die Ansicht „Auswahl“ der Leiste, nicht eine Karte über der Karte', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('marker-schaden-9'));
    const paneel = screen.getByRole('tabpanel', { name: 'Auswahl' });
    expect(
      await within(paneel).findByRole('link', { name: /Im Fachmodul öffnen/ }),
    ).toHaveAttribute('href', '/einsaetze/1/schaeden/9');
    expect(screen.getByRole('tab', { name: 'Auswahl' })).toHaveAttribute('aria-selected', 'true');
    // Schließen hebt die Auswahl auf: das Segment geht, die gemerkte Ansicht steht wieder vorn.
    await user.click(within(paneel).getByRole('button', { name: 'Schließen' }));
    expect(screen.queryByRole('tab', { name: 'Auswahl' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Ebenen' })).toHaveAttribute('aria-selected', 'true');
  });

  it('„Ebenen“ lässt die Auswahl bestehen; Rückweg und Esc heben sie auf (LLH-1033)', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('marker-schaden-9'));
    await user.click(screen.getByRole('tab', { name: 'Ebenen' }));
    expect(screen.getByRole('tab', { name: 'Ebenen' })).toHaveAttribute('aria-selected', 'true');
    // Die Auswahl bleibt als Segment, ihr Inhalt verborgen.
    await user.click(screen.getByRole('tab', { name: 'Auswahl' }));
    expect(screen.getByRole('tabpanel', { name: 'Auswahl' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Zurück zu Ebenen' }));
    expect(screen.queryByRole('tab', { name: 'Auswahl' })).toBeNull();
    // Esc: dieselbe Wirkung wie der Rückweg.
    await user.click(screen.getByText('marker-schaden-9'));
    expect(screen.getByRole('tab', { name: 'Auswahl' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tab', { name: 'Auswahl' })).toBeNull();
  });

  it('Esc im Suchfeld hebt die Auswahl nicht auf (LLH-1033)', async () => {
    basisHandler();
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    await user.click(await screen.findByText('marker-schaden-9'));
    await user.click(screen.getByRole('tab', { name: 'Objekte' }));
    await user.click(screen.getByLabelText('Kartenobjekte suchen'));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('tab', { name: 'Auswahl' })).toBeInTheDocument();
  });

  it('eine Zeile der Objektliste holt die Auswahl nach vorn (LLH-1033)', async () => {
    basisHandler();
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    await user.click(await screen.findByRole('button', { name: 'S-003' }));
    expect(screen.getByRole('tab', { name: 'Auswahl' })).toHaveAttribute('aria-selected', 'true');
    expect(
      await within(screen.getByRole('tabpanel', { name: 'Auswahl' })).findByRole('link', {
        name: /Im Fachmodul öffnen/,
      }),
    ).toHaveAttribute('href', '/einsaetze/1/schaeden/9');
    // Der Rückweg benennt die gemerkte Ansicht.
    expect(screen.getByRole('button', { name: 'Zurück zu Objekte' })).toBeInTheDocument();
  });

  // LLH-1038: der Knopf öffnet das Werkzeugmenü an der Karte; die Leiste bleibt, wie sie ist.
  it('„Zeichenwerkzeuge“ öffnet das Werkzeugmenü an der Karte und lässt die Leiste stehen', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    expect(screen.getByRole('tab', { name: 'Ebenen' })).toHaveAttribute('aria-selected', 'true');
    const knopf = screen.getByRole('button', { name: 'Zeichenwerkzeuge' });
    await user.click(knopf);
    const menue = await screen.findByRole('dialog', { name: 'Zeichenwerkzeuge' });
    // Im Kartenfuß, nicht in der Leiste.
    expect(menue.closest('[data-lfh="karten-fuss"]')).not.toBeNull();
    expect(menue.closest('#lagekarte-leiste')).toBeNull();
    expect(knopf).toHaveAttribute('aria-expanded', 'true');
    expect(knopf).toHaveAttribute('aria-controls', menue.id);
    expect(screen.getByRole('tab', { name: 'Ebenen' })).toHaveAttribute('aria-selected', 'true');
    expect(localStorage.getItem('lfh:lagekarte:leiste-ansicht')).toBeNull();
    // Messen steht nicht im Menü — es bleibt der eigene Knopf.
    expect(within(menue).queryByRole('button', { name: /Mess/ })).toBeNull();
    // Ein zweiter Tipp auf den Knopf klappt es zu.
    await user.click(knopf);
    expect(screen.queryByRole('dialog', { name: 'Zeichenwerkzeuge' })).toBeNull();
    expect(knopf).toHaveAttribute('aria-expanded', 'false');
  });

  it('ein Eintrag startet den Modus und schließt das Menü', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    await waehleWerkzeug(user, 'Absperrbereich');
    expect(await screen.findByText('Absperrbereich · Fläche')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Zeichenwerkzeuge' })).toBeNull();
  });

  it('der Kreis einer Flächenart startet das Kreis-Band', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    await waehleWerkzeug(user, 'Absperrbereich als Kreis');
    expect(await screen.findByRole('spinbutton', { name: /Radius/ })).toBeInTheDocument();
  });

  // Spec `lagekarte-zeichnen`, „Das Werkzeugmenü hängt am Knopf“: Esc schließt nur das Menü.
  it('Esc schließt das Menü und lässt den laufenden Zeichenmodus stehen', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    await waehleWerkzeug(user, 'Gefahrengebiet');
    expect(await screen.findByRole('button', { name: 'Abschließen' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Zeichenwerkzeuge' }));
    expect(await screen.findByRole('dialog', { name: 'Zeichenwerkzeuge' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Zeichenwerkzeuge' })).toBeNull();
    // Der Modus läuft weiter; erst das nächste Esc (ohne Figur) beendet ihn.
    expect(screen.getByRole('button', { name: 'Abschließen' })).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Zeichenwerkzeuge' }));
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Abschließen' })).not.toBeInTheDocument(),
    );
  });

  // LLH-2575: der Knopf „Zeichen“ öffnet die Schnellwahl; „rtw“ + Enter startet den Stempel.
  it('„Zeichen“ öffnet die Schnellwahl im Kartenfuß; „rtw“ + Enter startet den Stempel', async () => {
    setzeViewportBreite(1440);
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    const knopf = screen.getByRole('button', { name: 'Zeichen setzen' });
    expect(knopf).toHaveAttribute('aria-keyshortcuts', 'Z');
    await user.click(knopf);
    const wahl = await screen.findByRole('dialog', { name: 'Zeichen setzen' });
    expect(wahl.closest('[data-lfh="karten-fuss"]')).not.toBeNull();
    expect(knopf).toHaveAttribute('aria-controls', wahl.id);
    await user.keyboard('rtw{Enter}');
    expect(screen.queryByRole('dialog', { name: 'Zeichen setzen' })).toBeNull();
    // Ab `lg` steht die Bedienung des Stempels im Modus-Band der Leiste.
    expect(await screen.findByText('Stempel · Rettungswagen')).toBeInTheDocument();
    expect(document.querySelector('[data-lfh="kartenspalte"]')).toHaveClass('lfh-karte-stempel');
    // Esc beendet den Stempel.
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByText('Stempel · Rettungswagen')).toBeNull());
  });

  it('Taste Z öffnet die Schnellwahl, nicht beim Schreiben und nicht mit Strg', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    await user.keyboard('{Control>}z{/Control}');
    expect(screen.queryByRole('dialog', { name: 'Zeichen setzen' })).toBeNull();
    await user.click(screen.getByRole('textbox', { name: 'Ebene suchen' }));
    await user.keyboard('z');
    expect(screen.queryByRole('dialog', { name: 'Zeichen setzen' })).toBeNull();
    await user.click(document.body);
    (document.activeElement as HTMLElement | null)?.blur();
    await user.keyboard('z');
    expect(await screen.findByRole('dialog', { name: 'Zeichen setzen' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Zeichen suchen' })).toHaveFocus();
  });

  it('Werkzeugmenü und Schnellwahl schließen einander; das Menü führt kein taktisches Zeichen', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    await user.click(screen.getByRole('button', { name: 'Zeichen setzen' }));
    expect(await screen.findByRole('dialog', { name: 'Zeichen setzen' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Zeichenwerkzeuge' }));
    const menue = await screen.findByRole('dialog', { name: 'Zeichenwerkzeuge' });
    expect(screen.queryByRole('dialog', { name: 'Zeichen setzen' })).toBeNull();
    expect(within(menue).queryByRole('button', { name: 'Weitere …' })).toBeNull();
  });

  it('„Eigenes Zeichen zusammensetzen …“ öffnet den Baukasten (LLH-2578)', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    await user.click(screen.getByRole('button', { name: 'Zeichen setzen' }));
    await user.click(
      await screen.findByRole('button', { name: 'Eigenes Zeichen zusammensetzen …' }),
    );
    // Die Seite trägt mehr Overlays als der Einzeltest; antd setzt dabei `aria-hidden` an Hüllen,
    // deshalb über die Modal-Klasse statt über die Rolle.
    await waitFor(() =>
      expect(
        [...document.querySelectorAll<HTMLElement>('.ant-modal')].some((m) =>
          m.textContent?.includes('Eigenes Zeichen'),
        ),
      ).toBe(true),
    );
  });

  it('LLH-2576: „Eigenes Zeichen …“ aus der Schnellwahl am Punkt legt dort an, ohne Stempel', async () => {
    let angelegt: unknown = null;
    basisHandler([
      http.post('/api/incidents/1/free-symbols', async ({ request }) => {
        angelegt = await request.json();
        return HttpResponse.json({ id: 9 });
      }),
    ]);
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('kontext-langer-druck'));
    const wahl = await screen.findByRole('dialog', { name: 'Hier setzen' });
    await user.click(
      within(wahl).getByRole('button', { name: 'Eigenes Zeichen zusammensetzen …' }),
    );
    // Der Baukasten (LLH-2578) mit Zweck „hier“: Hauptknopf „Setzen“ statt „Stempeln“.
    const dialog = await waitFor(() => {
      const el = [...document.querySelectorAll<HTMLElement>('.ant-modal')].find((m) =>
        m.textContent?.includes('Eigenes Zeichen'),
      );
      expect(el).toBeDefined();
      return el!;
    });
    expect(within(dialog).queryByRole('button', { name: 'Stempeln', hidden: true })).toBeNull();
    const art = within(dialog).getByRole('radiogroup', { name: 'Was ist es?', hidden: true });
    await user.click(within(art).getByText('Einheit').closest<HTMLElement>('[role="radio"]')!);
    await user.click(within(dialog).getByRole('button', { name: 'Setzen', hidden: true }));
    await waitFor(() =>
      expect(angelegt).toMatchObject({ lat: KONTEXT_PUNKT.lat, lon: KONTEXT_PUNKT.lng }),
    );
    // Kein Stempel: kein Band „Stempel · …“, kein exklusiver Modus.
    expect(screen.getByTestId('kontext-ort')).toHaveTextContent('an');
  });

  it('ohne Schreibrecht: kein Knopf „Zeichenwerkzeuge“, „Messen“ steht da', async () => {
    basisHandler([
      http.get('/api/incidents/1', () =>
        HttpResponse.json({
          ...EINSATZ,
          meine_rolle: 'beobachter',
          meine_rechte: rechteFuer('beobachter'),
        }),
      ),
    ]);
    renderSeite();
    await screen.findByText('marker-schaden-9');
    expect(screen.getByRole('button', { name: 'Messen' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Zeichenwerkzeuge' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Zeichen setzen' })).toBeNull();
  });

  it('ein gesicherter Stand schließt das Werkzeugmenü; zurück in Live bleibt es zu', async () => {
    // Ohne `pointerdown` (nur `mouseDown`/`click`): ein Druck neben das Menü schlösse es ohnehin.
    localStorage.setItem('lfh:lagekarte:zeitachse-eingeklappt', '0');
    basisHandler([
      http.get('/api/incidents/1/situation-snapshots', () => HttpResponse.json([STAND_A])),
      // Der Stand trägt nur den Einsatz: genug für die Zeitachse, die zurück in Live führt.
      http.get('/api/incidents/1/situation-snapshots/3', () =>
        HttpResponse.json({ ...STAND_A, daten: { einsatz: EINSATZ } }),
      ),
    ]);
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    await user.click(screen.getByRole('button', { name: 'Zeichenwerkzeuge' }));
    expect(screen.getByRole('dialog', { name: 'Zeichenwerkzeuge' })).toBeInTheDocument();

    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Stand' }));
    fireEvent.click(await standOption('Stand A'));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Zeichenwerkzeuge' })).toBeNull(),
    );
    expect(screen.queryByRole('dialog', { name: 'Zeichenwerkzeuge' })).toBeNull();

    // Zurück per Klick: das Menü ist schon zu.
    await user.click(await screen.findByRole('combobox', { name: 'Stand' }));
    await user.click(await standOption('Live'));
    const knopf = await screen.findByRole('button', { name: 'Zeichenwerkzeuge' });
    expect(knopf).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('dialog', { name: 'Zeichenwerkzeuge' })).toBeNull();
  });

  it('die Ansicht der Leiste wechselt per Segment und bleibt nach dem Neuladen (LLH-1028)', async () => {
    basisHandler();
    const user = userEvent.setup();
    const { unmount } = renderSeite();
    await user.click(await screen.findByRole('tab', { name: 'Objekte' }));
    expect(screen.getByLabelText('Kartenobjekte suchen')).toBeVisible();
    expect(screen.queryByRole('switch', { name: 'Schäden' })).not.toBeInTheDocument();
    unmount();
    renderSeite();
    expect(await screen.findByRole('tab', { name: 'Objekte' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  // Bei 390 px halbierte die offene Leiste die Karte, und der Fuß deckte den Rest — es blieb keine
  // Karte zum Tippen. Unter `lg` gibt die Werkzeugwahl die Karte deshalb frei. Als Paar: ab `lg`
  // steht die Leiste daneben und bleibt.
  it.each([
    { breite: 390, leisteBleibt: false },
    { breite: 1024, leisteBleibt: true },
  ])(
    'Werkzeugwahl bei $breite px: Leiste bleibt = $leisteBleibt',
    async ({ breite, leisteBleibt }) => {
      setzeViewportBreite(breite);
      // Unter `lg` ist die Leiste per Vorgabe zu; offen gemerkt, damit die Freigabe zu sehen ist.
      localStorage.setItem('lfh:lagekarte:leiste-offen:unter-lg', '1');
      basisHandler();
      const user = userEvent.setup();
      renderSeite();
      await screen.findByText('marker-schaden-9');
      const leiste = () => screen.queryByRole('tablist', { name: 'Ansicht der Leiste' });
      await waehleWerkzeug(user, 'Gefahrengebiet');
      // Der Zeichenmodus läuft in beiden Fällen.
      expect(await screen.findByRole('button', { name: 'Abschließen' })).toBeInTheDocument();
      if (leisteBleibt) {
        expect(leiste()).toBeInTheDocument();
      } else {
        expect(leiste()).not.toBeInTheDocument();
        // Und sie lässt sich zurückholen — eigene Wahl, kein Sperrzustand.
        await user.click(screen.getByRole('button', { name: 'Leiste einblenden' }));
        expect(
          await screen.findByRole('tablist', { name: 'Ansicht der Leiste' }),
        ).toBeInTheDocument();
      }
    },
  );

  // LFH-765: Die Freigabe hängt am laufenden Modus, nicht an der Sitzung. Bei 768 px ist die Leiste
  // per Vorgabe offen — nach dem Modus ist sie wieder da, nicht für die Sitzung zu.
  it('nach dem Zeichenmodus bekommt die Leiste bei 768 px ihren vorherigen Zustand (LFH-765)', async () => {
    setzeViewportBreite(768);
    basisHandler();
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    await waehleWerkzeug(user, 'Gefahrengebiet');
    expect(await screen.findByRole('button', { name: 'Abschließen' })).toBeInTheDocument();
    expect(screen.queryByRole('tablist', { name: 'Ansicht der Leiste' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Abbrechen' }));
    expect(await screen.findByRole('tab', { name: 'Objekte' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Leiste ausblenden' })).toBeInTheDocument();
  });

  // Messen startet über den Kartenknopf, nicht aus der Leiste — die Freigabe gilt trotzdem.
  it('Messen gibt bei 768 px die Karte frei und die Leiste danach zurück (LFH-765)', async () => {
    setzeViewportBreite(768);
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    expect(screen.getByRole('button', { name: 'Leiste ausblenden' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Messen' }));
    expect(await screen.findByRole('button', { name: 'Leiste einblenden' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Beenden' }));
    expect(await screen.findByRole('button', { name: 'Leiste ausblenden' })).toBeInTheDocument();
  });

  // Der Stift während eines Modus öffnet das Menü an der Karte; die Leiste bleibt im Modus zu
  // (LFH-765) — bis LLH-1038 holte er sie für den Modus zurück.
  it('Stift während Messen bei 390 px: Menü an der Karte, Leiste bleibt zu (LFH-765)', async () => {
    setzeViewportBreite(390);
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    expect(screen.getByRole('button', { name: 'Leiste einblenden' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Messen' }));
    await user.click(screen.getByRole('button', { name: 'Zeichenwerkzeuge' }));
    expect(await screen.findByRole('dialog', { name: 'Zeichenwerkzeuge' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Leiste einblenden' })).toBeInTheDocument();
    // Esc schließt erst das Menü; das Messen läuft weiter.
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Zeichenwerkzeuge' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Beenden' })).toBeInTheDocument();
  });

  it('hängt die Maßstabsleiste als Band in den Kartenfuß, nicht frei über die Karte', async () => {
    basisHandler();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    const band = document.querySelector('[data-lfh="massstab"]') as HTMLElement;
    // Geschwister im Fluss des Fußes — die Positionierung gehört dem Rahmen.
    expect(band.parentElement?.dataset.lfh).toBe('karten-fuss');
    expect(band.style.position).toBe('');
  });
});

/**
 * Ebene „Betroffene". Die Zugriffsgrenze sitzt an der Datenquelle, nicht am Schalter: eine geteilte
 * Ansicht mit eingeschalteter Ebene darf für jemanden ohne das Modul „Personen" nichts zeigen.
 * Deshalb Paare mit/ohne Zugriff bei derselben Ansicht.
 */
describe('LagekartePage · Ebene „Betroffene" (LFH-648)', () => {
  it('Bestandsansicht ohne Schalterwert: keine Personen-Marker, obwohl eine Person verortet ist', async () => {
    // Die Vorgabe „aus" (LAYER_DEFAULT.person = false) schließt Personen aus.
    basisHandler([
      http.get('/api/incidents/1/persons', () => HttpResponse.json([PERSON_VERORTET])),
    ]);
    renderSeite();
    // Warten, bis die übrigen Marker stehen — sonst wäre die Negativaussage trivial.
    expect(await screen.findByText('marker-schaden-9')).toBeInTheDocument();
    expect(screen.queryByText(/^marker-person-/)).not.toBeInTheDocument();
  });

  /** Dieselbe geteilte Ansicht in jedem Fall: „Betroffene" ist eingeschaltet. */
  const ANSICHT_BETROFFENE_AN = http.get('/api/incidents/1/map-views', () =>
    HttpResponse.json([
      {
        id: 1,
        einsatz_id: 1,
        name: 'Standard',
        reihenfolge: 0,
        ist_standard: true,
        layer_sichtbar: { person: true },
        erstellt_at: '',
        geaendert_at: '',
      },
    ]),
  );

  it('mit Zugriff: die eingeschaltete Ebene zeichnet die Person — ohne Namen', async () => {
    basisHandler([
      ANSICHT_BETROFFENE_AN,
      http.get('/api/incidents/1/persons', () => HttpResponse.json([PERSON_VERORTET])),
    ]);
    renderSeite();
    expect(await screen.findByText('marker-person-11')).toBeInTheDocument();
    expect(screen.queryByText(/Kowalski|Anna/)).not.toBeInTheDocument();
  });

  // Objektsuche: die Leiste bekommt `suchbareMarker`, nicht `alleVerortet` — das Paar belegt die
  // Verdrahtung samt Modulsperre an der Seite.
  it('mit Zugriff und eingeschalteter Ebene: die Objektsuche führt die Person (LFH-716)', async () => {
    basisHandler([
      ANSICHT_BETROFFENE_AN,
      http.get('/api/incidents/1/persons', () => HttpResponse.json([PERSON_VERORTET])),
    ]);
    objekteVorn();
    renderSeite();
    expect(await screen.findByText('marker-person-11')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /^R-042 · / })).toBeInTheDocument();
  });

  it('403 trotz eingeschalteter Ebene: die Objektsuche führt keine Person (LFH-716)', async () => {
    betroffeneOffen();
    basisHandler([
      ANSICHT_BETROFFENE_AN,
      http.get('/api/incidents/1/persons', () => new HttpResponse(null, { status: 403 })),
    ]);
    objekteVorn();
    renderSeite();
    expect(await screen.findByText('Keine Berechtigung')).toBeInTheDocument();
    // Gegenprobe, dass die Liste gefüllt ist — sonst wäre die Abwesenheit trivial.
    expect(screen.getByRole('button', { name: 'S-003' })).toBeInTheDocument();
    expect(screen.queryByText(/^R-042/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Betroffene \d/ })).not.toBeInTheDocument();
  });

  it('403 trotz eingeschalteter Ebene: kein Personen-Marker und KEIN Ausfallhinweis', async () => {
    betroffeneOffen();
    basisHandler([
      ANSICHT_BETROFFENE_AN,
      http.get('/api/incidents/1/persons', () => new HttpResponse(null, { status: 403 })),
    ]);
    objekteVorn();
    renderSeite();
    expect(await screen.findByText('marker-schaden-9')).toBeInTheDocument();
    // Die Zeile kippt erst nach der Antwort auf „gesperrt" — sonst wäre die Negativaussage vor dem
    // 403 trivial.
    expect(await screen.findByText('Keine Berechtigung')).toBeInTheDocument();
    expect(screen.queryByText(/^marker-person-/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('lagebild-unvollstaendig')).not.toBeInTheDocument();
  });

  it('Modul ausgeblendet trotz eingeschalteter Ebene: kein Marker, keine Zeile, kein Request', async () => {
    let anfragen = 0;
    basisHandler([
      ANSICHT_BETROFFENE_AN,
      http.get('/api/incidents/1/module-access', () =>
        HttpResponse.json(freigabenFixture({ personen: { sichtbar: false, zugriff: false } })),
      ),
      http.get('/api/incidents/1/persons', () => {
        anfragen += 1;
        return HttpResponse.json([PERSON_VERORTET]);
      }),
    ]);
    renderSeite();
    expect(await screen.findByText('marker-schaden-9')).toBeInTheDocument();
    expect(await screen.findByRole('switch', { name: 'Schäden' })).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: /Betroffene/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/^marker-person-/)).not.toBeInTheDocument();
    expect(anfragen).toBe(0);
  });

  it('Benutzer ohne Zugriff speichert die geteilte Ansicht: „Betroffene" bleibt eingeschaltet', async () => {
    betroffeneOffen();
    // Das Flag gehört der geteilten Ansicht. Würde es für Benutzer ohne Recht auf `false`
    // „bereinigt", überschriebe das Speichern die Wahl der Führungskraft.
    let body: Record<string, unknown> | null = null;
    basisHandler([
      ANSICHT_BETROFFENE_AN,
      http.get('/api/incidents/1/persons', () => new HttpResponse(null, { status: 403 })),
      http.patch('/api/incidents/1/map-views/1', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ id: 1, einsatz_id: 1, name: 'Standard', ist_standard: true });
      }),
    ]);
    const user = userEvent.setup();
    renderSeite();
    // Vorbedingung: der Zugriff ist wirklich gesperrt, nicht bloß noch nicht geladen.
    expect(await screen.findByText('Keine Berechtigung')).toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: 'Schäden' }));
    await user.click(await screen.findByRole('button', { name: /In dieser Ansicht speichern/ }));
    await waitFor(() => expect(body).not.toBeNull());
    const layer = body!.layer_sichtbar as Record<string, boolean>;
    expect(layer.schaden).toBe(false);
    expect(layer.person).toBe(true);
  });

  it('Ausfall der Personenliste (500): Hinweis nennt „Betroffene", Kopfzahl und Objektlisten bleiben', async () => {
    betroffeneOffen();
    basisHandler([
      ANSICHT_BETROFFENE_AN,
      http.get('/api/incidents/1/persons', () => new HttpResponse(null, { status: 500 })),
    ]);
    renderSeite();
    const overlay = await screen.findByTestId('lagebild-unvollstaendig');
    expect(overlay).toHaveTextContent('Lagebild unvollständig: Betroffene');
    // Personen stehen weder in der Kopfzahl noch in „Nicht verortet" — ihr Ausfall darf dort keine
    // Zahl zu „—" machen. Die übrigen Quellen kommen je mit eigenem Abruf, auch nach dem Hinweis.
    expect(await screen.findByText('1 verortet · 1 nicht verortet')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Schäden' })).toHaveTextContent('Schäden1');
    expect(screen.getByRole('switch', { name: 'Betroffene' })).toHaveTextContent('Betroffene—');
    // Die Objektliste führt Betroffene bei eingeschalteter Ebene — ohne ihre Liste ist sie
    // unvollständig, kein Gruppenkopf behauptet eine Zahl. Die Marke zählt Personen nicht.
    const objekte = document.querySelector('[data-paneel="objekte"]') as HTMLElement;
    expect(
      within(objekte).getByRole('button', { name: /^Schäden/, hidden: true }),
    ).toHaveTextContent('Schäden —/—');
    expect(
      within(objekte).getByRole('button', { name: 'Nicht verortet', hidden: true }),
    ).toHaveTextContent('Nicht verortet1');
  });

  it('ohne eingeschaltete Ebene macht ein Ausfall der Personenliste die Suche nicht unvollständig', async () => {
    basisHandler([
      http.get('/api/incidents/1/persons', () => new HttpResponse(null, { status: 500 })),
    ]);
    renderSeite();
    const kopf = await screen.findByRole('button', { name: /^Schäden/, hidden: true });
    expect(kopf).toHaveTextContent('Schäden 1/1');
  });

  it('die Kopfzahl „verortet" zählt Betroffene nicht mit', async () => {
    basisHandler([
      ANSICHT_BETROFFENE_AN,
      http.get('/api/incidents/1/persons', () => HttpResponse.json([PERSON_VERORTET])),
    ]);
    renderSeite();
    expect(await screen.findByText('marker-person-11')).toBeInTheDocument();
    // Ein Schaden ist verortet, die UHS nicht — die Person darf die „1" nicht zur „2" machen.
    // Schäden und UHS kommen mit eigenen Abrufen, womöglich nach der Person. Erst der Schaden:
    // stünde er noch aus, zeigte eine mitgezählte Person dieselbe „1".
    expect(await screen.findByText('marker-schaden-9')).toBeInTheDocument();
    expect(await screen.findByText('1 verortet · 1 nicht verortet')).toBeInTheDocument();
  });

  it('ein Klick auf den Personen-Marker füllt „Ausgewählt" mit Registriernummer und Sichtung', async () => {
    basisHandler([
      ANSICHT_BETROFFENE_AN,
      http.get('/api/incidents/1/persons', () => HttpResponse.json([PERSON_VERORTET])),
    ]);
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('marker-person-11'));
    // In der Ansicht „Auswahl“ — dieselbe Beschriftung steht auch in der Objektliste.
    const paneel = screen.getByRole('tabpanel', { name: 'Auswahl' });
    expect(await within(paneel).findByText('R-042 · SK II')).toBeInTheDocument();
    expect(screen.queryByText(/Kowalski|Anna/)).not.toBeInTheDocument();
    // Item-Route, nicht die Einsatzdaten des `default`-Zweigs.
    const link = await screen.findByRole('link', { name: /Im Fachmodul öffnen/ });
    expect(link).toHaveAttribute('href', '/einsaetze/1/personen/11');
  });
});

/**
 * Verortungsauftrag von außen (LLH-1125, Spec `lagekarte-verortungsauftrag`): die Ebene des Auftrags
 * ist eingeblendet, ohne den Schalter oder die Ansicht zu ändern; nach dem Tipp steht „<Kennung>
 * verortet“ mit Rückweg. Die Person hat noch keinen Fundort, wie im echten Ablauf.
 */
describe('LagekartePage · Verortungsauftrag mit Rückweg (LLH-1125)', () => {
  const PERSON_OHNE_ORT = { ...PERSON_VERORTET, antreff_lat: null, antreff_lon: null };

  function auftragsHandler(extra: ReturnType<typeof http.get>[] = []) {
    // Die Liste liefert nach dem PATCH den neuen Fundort, wie der Server nach der Invalidierung.
    let verortet = false;
    basisHandler([
      ...extra,
      http.get('/api/incidents/1/persons', () =>
        HttpResponse.json([verortet ? PERSON_VERORTET : PERSON_OHNE_ORT]),
      ),
      http.patch('/api/incidents/1/persons/11', () => {
        verortet = true;
        return HttpResponse.json(PERSON_VERORTET);
      }),
    ]);
  }

  function renderMitDetail(route: string) {
    return renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/lagekarte" element={<LagekartePage />} />
          <Route path="/einsaetze/:id/personen/:personId" element={<div>Detail der Person</div>} />
        </Routes>
        <LocationSonde />
      </>,
      { route },
    );
  }

  it('zeichnet die Betroffenen bei ausgeschalteter Ebene, ohne Schalter und Ansicht zu ändern', async () => {
    betroffeneOffen();
    auftragsHandler();
    const user = userEvent.setup();
    renderMitDetail('/einsaetze/1/lagekarte?platzieren=person:11&zurueck=1');
    await waitFor(() => expect(platzierModusAn()).toBe(true));
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent(/platzieren|zurueck/),
    );
    await user.click(screen.getByText('karte-klick'));

    expect(await screen.findByText('marker-person-11')).toBeInTheDocument();
    // Die verortete Person steht als Auswahl vorn; „Ebenen“ lässt sie bestehen.
    await user.click(screen.getByRole('tab', { name: 'Ebenen' }));
    // Der Schalter steht weiter auf aus und sagt, dass die Ebene nur eingeblendet ist.
    const schalter = screen.getByRole('switch', { name: 'Betroffene' });
    expect(schalter).toHaveAttribute('aria-checked', 'false');
    expect(schalter).toHaveTextContent('eingeblendet');
    // Die Ansicht gilt nicht als geändert: nichts zu speichern.
    expect(
      screen.queryByRole('button', { name: /In dieser Ansicht speichern/ }),
    ).not.toBeInTheDocument();
  });

  it('ab lg: die Leiste meldet „R-042 verortet“ und führt mit „Zurück zu R-042“ ins Detail', async () => {
    auftragsHandler();
    const user = userEvent.setup();
    renderMitDetail('/einsaetze/1/lagekarte?platzieren=person:11&zurueck=1');
    await waitFor(() => expect(platzierModusAn()).toBe(true));
    await user.click(screen.getByText('karte-klick'));

    const leiste = screen.getByRole('complementary', { name: 'Kartenleiste' });
    expect(await within(leiste).findByText('R-042 verortet')).toBeInTheDocument();
    // Kein Toast mehr: die Rückmeldung steht am Ort.
    expect(screen.queryByText('Objekt verortet')).not.toBeInTheDocument();
    // Hervorgehoben über die vorhandene Auswahl, angeflogen.
    const paneel = screen.getByRole('tabpanel', { name: 'Auswahl' });
    expect(await within(paneel).findByText('R-042 · SK II')).toBeInTheDocument();
    expect(screen.getByTestId('flyto')).toHaveTextContent('{"lng":8.6,"lat":50.1}');
    // Je Breite genau ein Knopf je Handlung: ab `lg` steht kein Fuß-Band.
    expect(screen.getAllByRole('button', { name: 'Zurück zu R-042' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Auf der Karte bleiben' })).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Zurück zu R-042' }));
    expect(await screen.findByText('Detail der Person')).toBeInTheDocument();
  });

  it('ab lg bei eingeklappter Leiste: die Rückmeldung hält die Leiste offen, auch wenn das Nachladen scheitert', async () => {
    // Die gemerkte Wahl „Leiste zu“ (Fükw) und eine Personenliste, die nach dem PATCH nicht mehr
    // lädt: ohne Auswahl hinge die Leiste sonst an nichts, und „Zurück zu …“ stünde nirgends.
    localStorage.setItem('lfh:lagekarte:leiste-offen:ab-lg', '0');
    let verortet = false;
    basisHandler([
      http.get('/api/incidents/1/persons', () =>
        verortet
          ? HttpResponse.json({ error: 'Netz weg' }, { status: 503 })
          : HttpResponse.json([PERSON_OHNE_ORT]),
      ),
      http.patch('/api/incidents/1/persons/11', () => {
        verortet = true;
        return HttpResponse.json(PERSON_VERORTET);
      }),
    ]);
    const user = userEvent.setup();
    renderMitDetail('/einsaetze/1/lagekarte?platzieren=person:11&zurueck=1');
    await waitFor(() => expect(platzierModusAn()).toBe(true));
    await user.click(screen.getByText('karte-klick'));

    // Ohne nachgeladene Liste fehlt die Kennung: die Meldung sagt dann „Objekt verortet“, der
    // Rückweg steht trotzdem (er hängt an Typ und Kennung des Auftrags, nicht an der Liste).
    const leiste = await screen.findByRole('complementary', { name: 'Kartenleiste' });
    expect(await within(leiste).findByText(/^(R-042|Objekt) verortet$/)).toBeInTheDocument();
    expect(within(leiste).getByRole('button', { name: /^Zurück/ })).toBeVisible();
    await user.click(within(leiste).getByRole('button', { name: /^Zurück/ }));
    expect(await screen.findByText('Detail der Person')).toBeInTheDocument();
    localStorage.removeItem('lfh:lagekarte:leiste-offen:ab-lg');
  });

  it('„Auf der Karte bleiben“ schließt die Rückmeldung, die Ebene bleibt gezeichnet', async () => {
    auftragsHandler();
    const user = userEvent.setup();
    renderMitDetail('/einsaetze/1/lagekarte?platzieren=person:11&zurueck=1');
    await waitFor(() => expect(platzierModusAn()).toBe(true));
    await user.click(screen.getByText('karte-klick'));
    await user.click(await screen.findByRole('button', { name: 'Auf der Karte bleiben' }));

    expect(screen.queryByText('R-042 verortet')).not.toBeInTheDocument();
    expect(await screen.findByText('marker-person-11')).toBeInTheDocument();
  });

  it('ohne Herkunft (kein ?zurueck=1) steht die Rückmeldung ohne „Zurück zu …“', async () => {
    auftragsHandler();
    const user = userEvent.setup();
    renderMitDetail('/einsaetze/1/lagekarte?platzieren=person:11');
    await waitFor(() => expect(platzierModusAn()).toBe(true));
    await user.click(screen.getByText('karte-klick'));
    expect(await screen.findByText('R-042 verortet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Zurück zu R-042/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Auf der Karte bleiben' })).toBeInTheDocument();
  });

  it('bei 390 px trägt das Fuß-Band die Handlungen, die Leiste nur den Zustand', async () => {
    setzeViewportBreite(390);
    auftragsHandler();
    const user = userEvent.setup();
    renderMitDetail('/einsaetze/1/lagekarte?platzieren=person:11&zurueck=1');
    await waitFor(() => expect(platzierModusAn()).toBe(true));
    await user.click(screen.getByText('karte-klick'));

    const band = await screen.findByTestId('verortet-rueckmeldung');
    expect(band.closest('[data-lfh="karten-fuss"]')).not.toBeNull();
    expect(within(band).getByText('R-042 verortet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Zurück zu R-042' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Auf der Karte bleiben' })).toHaveLength(1);
  });

  it('ohne Modul „Personen“ kein Modus und kein Personenmarker', async () => {
    auftragsHandler([
      http.get('/api/incidents/1/module-access', () =>
        HttpResponse.json(freigabenFixture({ personen: { sichtbar: true, zugriff: false } })),
      ),
    ]);
    renderMitDetail('/einsaetze/1/lagekarte?platzieren=person:11&zurueck=1');
    expect(await screen.findByText('marker-schaden-9')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('platzieren'),
    );
    expect(platzierModusAn()).toBe(false);
    expect(screen.queryByText(/^marker-person-/)).not.toBeInTheDocument();
  });
});

/**
 * Korrigierbares Zeichnen (LFH-712). Der Stub meldet den Zeichenstand wie die echte Karte; „Letzten
 * Punkt zurück" und die erste Esc-Stufe laufen über den Karten-Handle.
 */
describe('LFH-712: Letzten Punkt zurück und zweistufiges Esc', () => {
  const quittungen = () =>
    Array.from(document.querySelectorAll('.ant-message')).filter((m) =>
      (m.textContent ?? '').includes('Zeichnung verworfen'),
    ).length;

  beforeEach(() => {
    kartenHandle.punktZurueck.mockClear();
    kartenHandle.zeichnungVerwerfen.mockClear();
    objekteVorn();
  });

  it('Knopf und Zähler folgen dem gemeldeten Stand; der Klick geht an die Karte', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    const zurueck = await screen.findByRole('button', { name: 'Letzten Punkt zurück' });
    expect(zurueck).toBeDisabled();
    expect(screen.getByText('0 Punkte')).toBeInTheDocument();

    await user.click(screen.getByText('stand-3'));
    expect(zurueck).toBeEnabled();
    expect(screen.getByText('3 Punkte')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abschließen' })).toBeEnabled();

    await user.click(zurueck);
    expect(kartenHandle.punktZurueck).toHaveBeenCalledTimes(1);
  });

  it('erstes Esc verwirft die Figur mit Quittung, der Modus bleibt; zweites Esc beendet', async () => {
    const spy = erstelleZonenPostSpy();
    basisHandler([spy.handler]);
    const user = userEvent.setup();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    await user.click(await screen.findByText('stand-3'));
    // Fokus auf einem Knopf der Steuerung, nicht auf der Karte: die Taste wirkt trotzdem.
    screen.getByRole('button', { name: 'Letzten Punkt zurück' }).focus();

    await user.keyboard('{Escape}');
    expect(kartenHandle.zeichnungVerwerfen).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(quittungen()).toBe(1));
    expect(screen.getByText('Gefahrengebiet · Fläche')).toBeInTheDocument();

    // Die Karte meldet den geleerten Stand zurück (wie `verwerfen()` im Adapter).
    await user.click(screen.getByText('stand-0'));
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByText('Gefahrengebiet · Fläche')).not.toBeInTheDocument(),
    );
    // Die zweite Stufe verwirft nichts mehr — also auch keine zweite Quittung.
    expect(kartenHandle.zeichnungVerwerfen).toHaveBeenCalledTimes(1);
    expect(quittungen()).toBe(1);
    expect(spy.count()).toBe(0);
  });

  it('Esc in der Bestätigungsphase führt zurück ins Zeichnen, ohne zu speichern', async () => {
    const spy = erstelleZonenPostSpy();
    basisHandler([spy.handler]);
    const user = userEvent.setup();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    await user.click(await screen.findByText('zone-fertig'));
    expect(await screen.findByRole('button', { name: 'Speichern' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: 'Speichern' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abschließen' })).toBeInTheDocument();
    expect(screen.getByText('Gefahrengebiet · Fläche')).toBeInTheDocument();
    await waitFor(() => expect(quittungen()).toBe(1));
    expect(spy.count()).toBe(0);
  });

  it('Esc bei offenem Menü schließt nur das Menü, die Figur bleibt (Review)', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    await user.click(await screen.findByText('stand-3'));
    // Ein offenes antd-Menü schließt über einen eigenen window-keydown ohne preventDefault —
    // nachgestellt als sichtbares Dropdown im Portal.
    const menue = document.createElement('div');
    menue.className = 'ant-dropdown';
    document.body.appendChild(menue);
    screen.getByRole('button', { name: 'Letzten Punkt zurück' }).focus();
    await user.keyboard('{Escape}');
    menue.remove();
    expect(kartenHandle.zeichnungVerwerfen).not.toHaveBeenCalled();
    expect(screen.getByText('3 Punkte')).toBeInTheDocument();
  });

  it('eine gehaltene Esc-Taste läuft nicht durch beide Stufen', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    await user.click(await screen.findByText('stand-3'));
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'Escape', repeat: true });
    expect(kartenHandle.zeichnungVerwerfen).toHaveBeenCalledTimes(1);
    // Die Wiederholung beendet den Modus nicht.
    expect(screen.getByText('Gefahrengebiet · Fläche')).toBeInTheDocument();
  });

  it('Esc in einem Eingabefeld lässt die Figur stehen', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    await user.click(await screen.findByText('stand-3'));
    const feld = document.createElement('input');
    document.body.appendChild(feld);
    feld.focus();
    await user.keyboard('{Escape}');
    feld.remove();
    expect(kartenHandle.zeichnungVerwerfen).not.toHaveBeenCalled();
    expect(screen.getByText('3 Punkte')).toBeInTheDocument();
  });

  it('Esc ohne Figur in einer Serie mit Gespeichertem beendet, die Zone bleibt gespeichert', async () => {
    const spy = erstelleZonenPostSpy();
    basisHandler([spy.handler]);
    const user = userEvent.setup();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    await user.click(await screen.findByText('zone-fertig'));
    await user.click(await screen.findByRole('button', { name: 'Speichern' }));
    expect(await screen.findByText('1 gespeichert')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByText('Gefahrengebiet · Fläche')).not.toBeInTheDocument(),
    );
    expect(spy.count()).toBe(1);
    expect(quittungen()).toBe(0);
  });
});

describe('LFH-712: Eigenposition', () => {
  const ursprung = {
    sicher: Object.getOwnPropertyDescriptor(window, 'isSecureContext'),
    geo: Object.getOwnPropertyDescriptor(navigator, 'geolocation'),
  };
  afterEach(() => {
    if (ursprung.sicher) Object.defineProperty(window, 'isSecureContext', ursprung.sicher);
    else delete (window as { isSecureContext?: boolean }).isSecureContext;
    if (ursprung.geo) Object.defineProperty(navigator, 'geolocation', ursprung.geo);
    else delete (navigator as { geolocation?: unknown }).geolocation;
  });

  /** Standortquelle, deren Meldungen der Test selbst auslöst. */
  function steuerbareOrtung() {
    let melde: ((p: GeolocationPosition) => void) | null = null;
    const watchPosition = vi.fn((ok: (p: GeolocationPosition) => void) => {
      melde = ok;
      return 1;
    });
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { watchPosition, clearWatch: vi.fn() },
    });
    const meldePosition = (lat: number, lon: number, accuracy = 20) =>
      act(() =>
        melde?.({ coords: { latitude: lat, longitude: lon, accuracy }, timestamp: 0 } as never),
      );
    return { watchPosition, meldePosition };
  }

  it('erster Standort fliegt an, ein weiterer verschiebt die Karte nicht', async () => {
    const { watchPosition, meldePosition } = steuerbareOrtung();
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    const knopf = await screen.findByRole('button', { name: 'Eigenposition' });
    await user.click(knopf);
    expect(knopf).toHaveAttribute('aria-pressed', 'true');
    expect(watchPosition).toHaveBeenCalled();

    // LFH-766: eigener Anflug mit Genauigkeit (Kreis ins Bild), nicht das Ziel der Auswahl.
    meldePosition(52.1, 9.3, 2000);
    await waitFor(() =>
      expect(screen.getByTestId('eigenposition-anflug')).toHaveTextContent(
        '{"lat":52.1,"lon":9.3,"genauigkeit":2000}',
      ),
    );
    expect(screen.getByTestId('flyto')).toHaveTextContent('null');
    meldePosition(52.2, 9.4);
    expect(screen.getByTestId('eigenposition-anflug')).toHaveTextContent('"lat":52.1');
    expect(screen.getByTestId('eigenposition')).toHaveTextContent('"lat":52.2');
  });

  it('LFH-766: Bedienung vor dem ersten Standort → kein Anflug, der Punkt erscheint', async () => {
    const { meldePosition } = steuerbareOrtung();
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByRole('button', { name: 'Eigenposition' }));
    await user.click(screen.getByRole('button', { name: 'karte-bedienen' }));

    meldePosition(52.1, 9.3);
    await waitFor(() => expect(screen.getByTestId('eigenposition')).toHaveTextContent('52.1'));
    expect(screen.getByTestId('eigenposition-anflug')).toHaveTextContent('null');
  });

  it('LFH-766: Kartenmodus vor dem ersten Standort, schon wieder beendet → kein Anflug', async () => {
    const { meldePosition } = steuerbareOrtung();
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByRole('button', { name: 'Eigenposition' }));
    await user.click(screen.getByRole('button', { name: 'Messen' }));
    expect(screen.getByTestId('messen')).toHaveTextContent('strecke');
    await user.click(screen.getByRole('button', { name: 'Messen' }));
    expect(screen.getByTestId('messen')).toHaveTextContent('aus');

    meldePosition(52.1, 9.3);
    await waitFor(() => expect(screen.getByTestId('eigenposition')).toHaveTextContent('52.1'));
    expect(screen.getByTestId('eigenposition-anflug')).toHaveTextContent('null');
  });

  it('LFH-766: Aus- und wieder Einschalten vergisst die Bedienung → Anflug', async () => {
    const { meldePosition } = steuerbareOrtung();
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    const knopf = await screen.findByRole('button', { name: 'Eigenposition' });
    await user.click(knopf);
    await user.click(screen.getByRole('button', { name: 'karte-bedienen' }));
    await user.click(knopf);
    expect(knopf).toHaveAttribute('aria-pressed', 'false');
    await user.click(knopf);

    meldePosition(52.1, 9.3);
    await waitFor(() =>
      expect(screen.getByTestId('eigenposition-anflug')).toHaveTextContent('"lat":52.1'),
    );
  });

  it('ohne sicheren Kontext gesperrt, der Grund steht am Knopf', async () => {
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false });
    basisHandler();
    renderSeite();
    const knopf = await screen.findByRole('button', { name: 'Eigenposition' });
    expect(knopf).toHaveAttribute('aria-disabled', 'true');
    expect(document.getElementById(knopf.getAttribute('aria-describedby') ?? '')).toHaveTextContent(
      /https/,
    );
  });
});

/**
 * Zeichnen per Link (LFH-825, Spec `lagekarte-zeichnen`): `?zeichnen=<zonentyp>[:flaeche|:linie]`
 * betritt den Zonen-Zeichenmodus wie der Knopf im Paneel. Anwenden, dann räumen — wie
 * `?platzieren=`, mit demselben Lade-Riegel.
 */
describe('LFH-825: Zeichnen per Link', () => {
  beforeEach(objekteVorn);

  it('startet das Gefahrengebiet als Fläche und räumt den Param', async () => {
    basisHandler();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?zeichnen=gefahrengebiet');
    expect(await screen.findByText('Gefahrengebiet · Fläche')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('zeichnen'),
    );
  });

  it('nimmt die Form der freien Skizze aus dem Auftrag', async () => {
    basisHandler();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?zeichnen=freie_skizze%3Alinie');
    expect(await screen.findByText('Freie Skizze · Linie')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('zeichnen'),
    );
  });

  it.each([
    ['unpassende Form', 'absperrgrenze%3Aflaeche'],
    ['unbekannter Typ', 'tier'],
  ])('%s: kein Zeichenmodus, Param geräumt', async (_fall, wert) => {
    basisHandler();
    renderSeiteMitSonde(`/einsaetze/1/lagekarte?zeichnen=${wert}`);
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('zeichnen'),
    );
    // Die Seite steht: der Knopf „Zeichenwerkzeuge“ ist da, der Modus nicht.
    expect(await screen.findByRole('button', { name: 'Zeichenwerkzeuge' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Abschließen' })).not.toBeInTheDocument();
  });

  it('ein Beobachter kommt nicht in den Zeichenmodus, der Param wird trotzdem geräumt', async () => {
    basisHandler([
      http.get('/api/incidents/1', () =>
        HttpResponse.json({
          ...EINSATZ,
          meine_rolle: 'beobachter',
          meine_rechte: rechteFuer('beobachter'),
        }),
      ),
    ]);
    renderSeiteMitSonde('/einsaetze/1/lagekarte?zeichnen=gefahrengebiet');
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('zeichnen'),
    );
    expect(screen.queryByText('Gefahrengebiet · Fläche')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Abschließen' })).not.toBeInTheDocument();
  });

  /**
   * Kaltstart (neuer Tab, F5): solange der Einsatz lädt, ist `darfSchreiben` noch `false`. Ohne
   * Lade-Riegel räumte der Effekt den Auftrag in diesem Moment und stiege aus.
   */
  it('wartet, bis der Einsatz geladen ist, statt den Auftrag zu verwerfen', async () => {
    let freigeben!: () => void;
    const einsatzDa = new Promise<void>((r) => {
      freigeben = r;
    });
    basisHandler([
      http.get('/api/incidents/1', async () => {
        await einsatzDa;
        return HttpResponse.json(EINSATZ);
      }),
    ]);
    renderSeiteMitSonde('/einsaetze/1/lagekarte?zeichnen=gefahrengebiet');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(screen.getByTestId('location-search')).toHaveTextContent('zeichnen=gefahrengebiet');
    freigeben();
    expect(await screen.findByText('Gefahrengebiet · Fläche')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('zeichnen'),
    );
  });

  it('Esc ohne Punkt beendet den per Link gestarteten Modus (LFH-712)', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?zeichnen=gefahrengebiet');
    expect(await screen.findByText('Gefahrengebiet · Fläche')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByText('Gefahrengebiet · Fläche')).not.toBeInTheDocument(),
    );
  });
});

/**
 * Kreis um einen Punkt (LLH-1043, Spec `lagekarte-zeichnen`): Link mit Vorbelegung,
 * Kontextmenü „Kreis hier …“, „Übernehmen“ sendet Mitte und Radius statt einer Geometrie.
 */
describe('LLH-1043: Kreis', () => {
  it('Link mit :kreis belegt Radius und Mitte vor und räumt alle drei Parameter', async () => {
    basisHandler();
    renderSeiteMitSonde(
      '/einsaetze/1/lagekarte?zeichnen=evakuierungsbezirk%3Akreis&radius=300&mitte=54.1%2C9.5',
    );
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="kreis-steuerung"]')).not.toBeNull(),
    );
    expect(screen.getByRole('spinbutton', { name: 'Radius in Metern' })).toHaveValue('300');
    expect(JSON.parse(screen.getByTestId('kreis').textContent!)).toMatchObject({
      mitte: { lat: 54.1, lon: 9.5 },
      radiusM: 300,
    });
    await waitFor(() => {
      const such = screen.getByTestId('location-search').textContent ?? '';
      expect(such).not.toMatch(/zeichnen|radius|mitte/);
    });
    // Kein terra-draw-Zeichnen und keine Zeichnen-Steuerung im Kreis-Modus.
    expect(screen.queryByText('zone-fertig')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Abschließen' })).not.toBeInTheDocument();
  });

  it('ein unbrauchbarer Radius fällt einzeln weg, der Kreis-Modus startet', async () => {
    basisHandler();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?zeichnen=absperrbereich%3Akreis&radius=80000');
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="kreis-steuerung"]')).not.toBeNull(),
    );
    expect(screen.getByRole('spinbutton', { name: 'Radius in Metern' })).toHaveValue('');
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('radius'),
    );
  });

  it('„Kreis hier …“ setzt die Mitte, „Übernehmen“ sendet den Kreis', async () => {
    let body: Record<string, unknown> | null = null;
    basisHandler([
      http.post('/api/incidents/1/zones', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          id: 5,
          einsatz_id: 1,
          typ: body.typ,
          geometrie_typ: 'Polygon',
          geometrie: '{"type":"Polygon","coordinates":[]}',
          label: null,
          farbe: null,
          notiz: null,
          erstellt_von: 1,
          erstellt_at: '',
          geaendert_at: '',
        });
      }),
    ]);
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('kontext-kreis'));
    const uebernehmen = await screen.findByRole('button', { name: 'Übernehmen' });
    // Ohne Radius ist nichts zu übernehmen.
    expect(uebernehmen).toBeDisabled();
    await user.click(screen.getByRole('button', { name: '300 m' }));
    await user.click(screen.getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toMatchObject({
      typ: 'absperrbereich',
      kreis: { mitte_lat: KONTEXT_PUNKT.lat, mitte_lon: KONTEXT_PUNKT.lng, radius_m: 300 },
    });
    expect(body!.geometrie).toBeUndefined();
  });

  it('Esc verwirft erst die Mitte, dann endet der Modus (D7)', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('kontext-kreis'));
    await screen.findByRole('button', { name: 'Übernehmen' });
    expect(JSON.parse(screen.getByTestId('kreis').textContent!).mitte).not.toBeNull();
    kartenHandle.zugBeenden.mockClear();
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(JSON.parse(screen.getByTestId('kreis').textContent!).mitte).toBeNull(),
    );
    // Ein laufender Zug am Griff endet mit dem Verwerfen und meldet danach nichts (LLH-1891).
    expect(kartenHandle.zugBeenden).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-lfh="kreis-steuerung"]')).not.toBeNull();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(document.querySelector('[data-lfh="kreis-steuerung"]')).toBeNull());
  });

  it('das Werkzeugmenü startet den Kreis je Flächentyp, die Absperrgrenze hat keinen', async () => {
    basisHandler();
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByRole('button', { name: 'Zeichenwerkzeuge' }));
    const menue = await screen.findByRole('dialog', { name: 'Zeichenwerkzeuge' });
    expect(
      within(menue).getByRole('button', { name: 'Absperrbereich als Kreis' }),
    ).toBeInTheDocument();
    expect(within(menue).queryByRole('button', { name: 'Absperrgrenze als Kreis' })).toBeNull();
    await user.click(within(menue).getByRole('button', { name: 'Gefahrengebiet als Kreis' }));
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="kreis-steuerung"]')).not.toBeNull(),
    );
    // Tipp auf die Karte setzt die Mitte.
    await user.click(screen.getByText('karte-klick'));
    expect(JSON.parse(screen.getByTestId('kreis').textContent!).mitte).toEqual({
      lat: 50.1,
      lon: 8.6,
    });
  });
});

/**
 * Zeichnen mit Bezirk (LLH-1069, Spec `betreuung-lagekarte`): `?zeichnen=evakuierungsbezirk&bezirk=<id>`
 * aus dem Modul Evakuierung. Die Karte prüft den Bezirk gegen ihre Bezirksliste, belegt Bezeichnung
 * und Zuordnung vor, legt die Zone in EINEM POST an und bietet danach „Zurück zu Bezirk …“ an.
 * Ungültig, unbekannt/fremd/storniert (fehlt in der Liste), ohne Schreibrecht oder ohne Modul
 * Evakuierung: kein Modus, beide Parameter geräumt, keine Zuordnung.
 */
describe('LLH-1069: Gebiet eines Bezirks per Link zeichnen', () => {
  const UFER = {
    id: 5,
    einsatz_id: 1,
    bezeichnung: 'Uferstraße 12–40',
    plan_personen: 640,
    plan_erhebung: 'geschaetzt',
    raeumung: 'angeordnet',
    flaechen: 0,
    angelegt_at: '',
  };
  const mitBezirken = (bezirke: unknown[] = [UFER]) =>
    http.get('/api/incidents/1/evacuation', () => HttpResponse.json({ bezirke }));
  const ort = () => screen.getByTestId('location-search');
  const geraeumt = () =>
    waitFor(() => {
      expect(ort()).not.toHaveTextContent('zeichnen');
      expect(ort()).not.toHaveTextContent('bezirk');
    });

  function renderMitRueckweg(route: string) {
    return renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/lagekarte" element={<LagekartePage />} />
          <Route
            path="/einsaetze/:id/evakuierung/:bezirkId"
            element={<div data-testid="bezirk-ziel">Bezirksseite</div>}
          />
        </Routes>
        <LocationSonde />
      </>,
      { route },
    );
  }

  it('startet den Modus mit Bezug, POST mit Bezeichnung und Zuordnung, dann „Zurück zu Bezirk …“', async () => {
    let body: Record<string, unknown> | null = null;
    basisHandler([
      mitBezirken(),
      http.post('/api/incidents/1/zones', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ id: 9, ...body });
      }),
    ]);
    const user = userEvent.setup();
    renderMitRueckweg('/einsaetze/1/lagekarte?zeichnen=evakuierungsbezirk&bezirk=5');
    expect(await screen.findByText('Bezirk Uferstraße 12–40 · Fläche')).toBeInTheDocument();
    await geraeumt();
    // Eine Fläche je Auftrag: kein Serienschalter.
    expect(screen.queryByRole('switch', { name: 'Weitere zeichnen' })).not.toBeInTheDocument();

    await user.click(await screen.findByText('zone-fertig'));
    await user.click(await screen.findByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toMatchObject({
      typ: 'evakuierungsbezirk',
      geometrie_typ: 'Polygon',
      label: 'Uferstraße 12–40',
      evakuierungsbezirk_id: 5,
    });

    expect(
      await screen.findByText('Gebiet für Bezirk Uferstraße 12–40 gespeichert'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Zurück zu Bezirk Uferstraße 12–40' }));
    expect(await screen.findByTestId('bezirk-ziel')).toBeInTheDocument();
  });

  it('ein Kreis mit Bezug (LLH-1043, LLH-1346) sendet Kreis, Bezeichnung und Zuordnung, ohne Serie', async () => {
    let body: Record<string, unknown> | null = null;
    basisHandler([
      mitBezirken(),
      http.post('/api/incidents/1/zones', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ id: 9, ...body });
      }),
    ]);
    const user = userEvent.setup();
    renderMitRueckweg(
      '/einsaetze/1/lagekarte?zeichnen=evakuierungsbezirk%3Akreis&bezirk=5&radius=300&mitte=54.1%2C9.5',
    );
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="kreis-steuerung"]')).not.toBeNull(),
    );
    await geraeumt();
    expect(ort()).not.toHaveTextContent(/radius|mitte/);
    expect(screen.queryByRole('switch', { name: 'Weitere zeichnen' })).not.toBeInTheDocument();
    // Der Kopf nennt den Bezirk; die Art steht fest (LLH-1346).
    const band = document.querySelector<HTMLElement>('[data-lfh="kreis-steuerung"]')!;
    expect(within(band).getByText('Bezirk Uferstraße 12–40 · Kreis')).toBeInTheDocument();
    expect(within(band).queryByRole('combobox', { name: 'Art' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toMatchObject({
      typ: 'evakuierungsbezirk',
      kreis: { mitte_lat: 54.1, mitte_lon: 9.5, radius_m: 300 },
      label: 'Uferstraße 12–40',
      evakuierungsbezirk_id: 5,
    });
    expect(body!.geometrie).toBeUndefined();
    expect(
      await screen.findByText('Gebiet für Bezirk Uferstraße 12–40 gespeichert'),
    ).toBeInTheDocument();
  });

  /**
   * Das Räumen der Adresse ist eine Navigation, und bis sie gerendert ist, sehen weitere Renders
   * noch den Auftrag. Hier bleibt die Adresse stehen, und nach dem Speichern kommt die Bezirksliste
   * neu (Live-Ereignis): Der Auftrag ist verbraucht und startet den Modus nicht noch einmal.
   */
  it('eine noch nicht gerenderte Räumung startet den Modus nicht neu', async () => {
    let flaechen = 0;
    basisHandler([
      http.get('/api/incidents/1/evacuation', () =>
        HttpResponse.json({ bezirke: [{ ...UFER, flaechen }] }),
      ),
      http.post('/api/incidents/1/zones', () => {
        flaechen += 1;
        return HttpResponse.json({ id: 9 });
      }),
    ]);
    const user = userEvent.setup();
    const { client } = renderMitProviders(
      <AdresseSteht>
        <Routes>
          <Route path="/einsaetze/:id/lagekarte" element={<LagekartePage />} />
        </Routes>
      </AdresseSteht>,
      { route: '/einsaetze/1/lagekarte?zeichnen=evakuierungsbezirk&bezirk=5' },
    );
    expect(await screen.findByText('Bezirk Uferstraße 12–40 · Fläche')).toBeInTheDocument();
    await user.click(await screen.findByText('zone-fertig'));
    await user.click(await screen.findByRole('button', { name: 'Speichern' }));
    expect(
      await screen.findByText('Gebiet für Bezirk Uferstraße 12–40 gespeichert'),
    ).toBeInTheDocument();

    await act(() => client.invalidateQueries({ queryKey: ['einsatz-evakuierung', 1] }));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.getByText('Gebiet für Bezirk Uferstraße 12–40 gespeichert')).toBeInTheDocument();
    expect(screen.queryByText('Bezirk Uferstraße 12–40 · Fläche')).not.toBeInTheDocument();
  });

  it('„Auf der Karte bleiben“ schließt die Rückmeldung', async () => {
    basisHandler([
      mitBezirken(),
      http.post('/api/incidents/1/zones', () => HttpResponse.json({ id: 9 })),
    ]);
    const user = userEvent.setup();
    renderMitRueckweg('/einsaetze/1/lagekarte?zeichnen=evakuierungsbezirk&bezirk=5');
    await user.click(await screen.findByText('zone-fertig'));
    await user.click(await screen.findByRole('button', { name: 'Speichern' }));
    await user.click(await screen.findByRole('button', { name: 'Auf der Karte bleiben' }));
    await waitFor(() =>
      expect(
        screen.queryByText('Gebiet für Bezirk Uferstraße 12–40 gespeichert'),
      ).not.toBeInTheDocument(),
    );
    expect(screen.queryByTestId('bezirk-ziel')).not.toBeInTheDocument();
  });

  it.each([
    ['unbrauchbare Kennung', 'zeichnen=evakuierungsbezirk&bezirk=abc'],
    ['unbekannter, fremder oder stornierter Bezirk', 'zeichnen=evakuierungsbezirk&bezirk=77'],
    ['Bezug an einem anderen Typ', 'zeichnen=gefahrengebiet&bezirk=5'],
    ['Bezug ohne Auftrag', 'bezirk=5'],
  ])('%s: kein Zeichenmodus, beide Parameter geräumt', async (_fall, query) => {
    basisHandler([mitBezirken()]);
    renderSeiteMitSonde(`/einsaetze/1/lagekarte?${query}`);
    await geraeumt();
    expect(await screen.findByRole('button', { name: 'Zeichenwerkzeuge' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Abschließen' })).not.toBeInTheDocument();
    expect(screen.queryByText(/· Fläche$/)).not.toBeInTheDocument();
  });

  it('ohne Schreibrecht: kein Modus, Parameter geräumt', async () => {
    basisHandler([
      mitBezirken(),
      http.get('/api/incidents/1', () =>
        HttpResponse.json({
          ...EINSATZ,
          meine_rolle: 'beobachter',
          meine_rechte: rechteFuer('beobachter'),
        }),
      ),
    ]);
    renderSeiteMitSonde('/einsaetze/1/lagekarte?zeichnen=evakuierungsbezirk&bezirk=5');
    await geraeumt();
    expect(screen.queryByText('Bezirk Uferstraße 12–40 · Fläche')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Abschließen' })).not.toBeInTheDocument();
  });

  it('ohne Freigabe des Moduls Evakuierung: kein Modus, Parameter geräumt', async () => {
    basisHandler([
      mitBezirken(),
      http.get('/api/incidents/1/module-access', () =>
        HttpResponse.json(freigabenFixture({ evakuierung: { sichtbar: false, zugriff: false } })),
      ),
    ]);
    objekteVorn();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?zeichnen=evakuierungsbezirk&bezirk=5');
    await geraeumt();
    expect(await screen.findByRole('button', { name: 'Zeichenwerkzeuge' })).toBeInTheDocument();
    expect(screen.queryByText('Bezirk Uferstraße 12–40 · Fläche')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Abschließen' })).not.toBeInTheDocument();
  });

  it('wartet auf die Bezirksliste, statt den Auftrag beim Kaltstart zu verwerfen', async () => {
    let freigeben!: () => void;
    const listeDa = new Promise<void>((r) => {
      freigeben = r;
    });
    basisHandler([
      http.get('/api/incidents/1/evacuation', async () => {
        await listeDa;
        return HttpResponse.json({ bezirke: [UFER] });
      }),
    ]);
    objekteVorn();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?zeichnen=evakuierungsbezirk&bezirk=5');
    expect(await screen.findByRole('button', { name: 'Zeichenwerkzeuge' })).toBeInTheDocument();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(ort()).toHaveTextContent('bezirk=5');
    freigeben();
    expect(await screen.findByText('Bezirk Uferstraße 12–40 · Fläche')).toBeInTheDocument();
    await geraeumt();
  });
});

/**
 * Speicherfehler an der Karte (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“): Zeichnen,
 * Verorten und die Inspektoren melden eine Ablehnung im Hinweis über der Karte, Dialoge in sich,
 * das Paneel „Kartenansicht“ am Paneel. Kein Fehler-Toast; der nächste Versuch räumt.
 */
describe('LFH-1077: Speicherfehler an der Karte', () => {
  const ablehnen = (text: string) => HttpResponse.json({ error: text }, { status: 422 });
  const hinweis = () => screen.queryByTestId('karten-speicherfehler');
  const toasts = () => document.querySelectorAll('.ant-message-notice').length;
  const fehlerToasts = () => document.querySelectorAll('.ant-message-error').length;

  it('Zone anlegen abgelehnt: Grund über der Karte, kein Toast; der nächste Versuch räumt', async () => {
    let versuch = 0;
    let freigeben: () => void = () => {};
    basisHandler([
      http.post('/api/incidents/1/zones', async () => {
        versuch += 1;
        if (versuch === 1) return ablehnen('Geometrie ungültig');
        await new Promise<void>((r) => (freigeben = r));
        return HttpResponse.json({ id: 5 });
      }),
    ]);
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    await user.click(await screen.findByText('zone-fertig'));
    await user.click(await screen.findByRole('button', { name: 'Speichern' }));

    await waitFor(() => expect(hinweis()).toHaveTextContent('Geometrie ungültig'));
    expect(hinweis()).toHaveTextContent('Zone nicht angelegt');
    expect(toasts()).toBe(0);

    await waehleWerkzeug(user, 'Gefahrengebiet');
    await user.click(await screen.findByText('zone-fertig'));
    await user.click(await screen.findByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(versuch).toBe(2));
    expect(hinweis()).toBeNull();
    act(() => freigeben());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull());
    expect(fehlerToasts()).toBe(0);
  });

  it('Verorten abgelehnt: Grund über der Karte, kein Toast', async () => {
    basisHandler([
      http.get('/api/incidents/1/units', () => HttpResponse.json([EINHEIT_NICHT_VERORTET])),
      http.patch('/api/incidents/1/units/2/position', () => ablehnen('Einheit aufgelöst')),
    ]);
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    const item = await objektZeile('Zug 1');
    await user.click(within(item).getByRole('button', { name: 'Platzieren' }));
    await user.click(await screen.findByText('karte-klick'));
    await waitFor(() => expect(hinweis()).toHaveTextContent('Einheit aufgelöst'));
    expect(hinweis()).toHaveTextContent('Nicht verortet');
    expect(toasts()).toBe(0);
  });

  it('Abschnittsfläche abgelehnt: Grund über der Karte, kein Toast', async () => {
    basisHandler([
      http.get('/api/incidents/1/sectors', () => HttpResponse.json([ABSCHNITT_OHNE_FLAECHE])),
      http.patch('/api/incidents/1/sectors/3/area', () => ablehnen('Fläche zu groß')),
    ]);
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    await user.click(await screen.findByRole('button', { name: 'Fläche zeichnen' }));
    await user.click(await screen.findByText('flaeche-fertig'));
    await waitFor(() => expect(hinweis()).toHaveTextContent('Fläche zu groß'));
    expect(hinweis()).toHaveTextContent('Fläche nicht gespeichert');
    expect(toasts()).toBe(0);
  });

  it('Zone aufheben abgelehnt: Grund über der Karte, kein Toast', async () => {
    const ZONE_FREI = {
      id: 7,
      einsatz_id: 1,
      typ: 'freie_skizze',
      geometrie_typ: 'Polygon',
      geometrie: '{"type":"Polygon","coordinates":[[[8.6,50.1],[8.7,50.1],[8.7,50.2],[8.6,50.1]]]}',
      label: 'Skizze',
      farbe: '#00ff00',
      notiz: null,
      erstellt_von: 1,
      erstellt_at: '',
      geaendert_at: '',
    };
    basisHandler([
      http.get('/api/incidents/1/zones', () => HttpResponse.json([ZONE_FREI])),
      http.delete('/api/incidents/1/zones/7', () => ablehnen('Zone gehört zu einem Gebiet')),
    ]);
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('zone-7'));
    await user.click(await screen.findByRole('button', { name: 'Zone aufheben' }));
    const rueckfrage = await offeneRueckfrage();
    await user.click(within(rueckfrage).getByRole('button', { name: 'Zone aufheben' }));
    await waitFor(() => expect(hinweis()).toHaveTextContent('Zone gehört zu einem Gebiet'));
    expect(hinweis()).toHaveTextContent('Zone nicht aufgehoben');
    expect(toasts()).toBe(0);
  });

  it('Zeichen am Punkt abgelehnt: Grund in der Schnellwahl; erneut räumt; wieder öffnen ohne Grund (LLH-2576)', async () => {
    let versuch = 0;
    let freigeben: () => void = () => {};
    basisHandler([
      http.post('/api/incidents/1/free-symbols', async () => {
        versuch += 1;
        if (versuch !== 2) return ablehnen('Ansicht gelöscht');
        await new Promise<void>((r) => (freigeben = r));
        return ablehnen('Ansicht gelöscht');
      }),
    ]);
    merkeZuletztVerwendet({ zeichen_spec: RTW_SPEC });
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('kontext-langer-druck'));
    const wahl = await screen.findByRole('dialog', { name: 'Hier setzen' });
    await user.click(within(wahl).getByRole('button', { name: /Rettungswagen/ }));
    await waitFor(() => expect(wahl).toHaveTextContent('Ansicht gelöscht'));
    expect(wahl).toHaveTextContent('Zeichen nicht angelegt');
    expect(screen.getByRole('dialog', { name: 'Hier setzen' })).toBe(wahl);
    expect(hinweis()).toBeNull();
    expect(toasts()).toBe(0);

    // Zweiter Versuch mit zurückgehaltener Antwort: der alte Grund ist weg, die Kachel gesperrt.
    await user.click(within(wahl).getByRole('button', { name: /Rettungswagen/ }));
    await waitFor(() => expect(versuch).toBe(2));
    expect(wahl).not.toHaveTextContent('Ansicht gelöscht');
    expect(within(wahl).getByRole('button', { name: /Rettungswagen/ })).toBeDisabled();
    act(() => freigeben());
    await waitFor(() => expect(wahl).toHaveTextContent('Ansicht gelöscht'));

    // Schließen und wieder öffnen: kein alter Grund.
    await user.click(within(wahl).getByRole('button', { name: 'Schließen' }));
    expect(screen.queryByRole('dialog', { name: 'Hier setzen' })).toBeNull();
    await user.click(screen.getByText('kontext-langer-druck'));
    const neu = await screen.findByRole('dialog', { name: 'Hier setzen' });
    expect(neu).not.toHaveTextContent('Ansicht gelöscht');
  });

  // Die Ausnahme: ein Kartenbild lädt ohne Handlung im Hintergrund nach, ohne Ort (ERLAUBT im
  // Wächter). Es bleibt beim Toast und nicht im Hinweis über der Karte.
  it('Kartenbild lädt nicht nach: Toast, kein Kartenhinweis', async () => {
    const BILD = {
      id: 3,
      einsatz_id: 1,
      name: 'lageplan.png',
      mime: 'image/png',
      groesse: 1,
      ecken_json: JSON.stringify([
        [9.0, 50.0],
        [9.1, 50.0],
        [9.1, 49.9],
        [9.0, 49.9],
      ]),
      opazitaet: 80,
      sichtbar: true,
      reihenfolge: 1,
      hochgeladen_von: 1,
      erstellt_at: '',
      geaendert_at: '',
    };
    basisHandler([
      http.get('/api/incidents/1/map/background-images', () => HttpResponse.json([BILD])),
      http.get(
        '/api/incidents/1/map/background-images/3/download',
        () => new HttpResponse(null, { status: 404 }),
      ),
    ]);
    renderSeite();
    await waitFor(() =>
      expect(document.querySelector('.ant-message-error')).toHaveTextContent(
        'Kartenbild nicht geladen',
      ),
    );
    expect(hinweis()).toBeNull();
  });

  it('Neue Ansicht abgelehnt: Grund im Dialog, kein Toast', async () => {
    basisHandler([http.post('/api/incidents/1/map-views', () => ablehnen('Name vergeben'))]);
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByLabelText('Ansichts-Aktionen'));
    await user.click(await screen.findByRole('menuitem', { name: /Neue Ansicht/ }));
    const dialog = await waitFor(() => {
      const el = [...document.querySelectorAll<HTMLElement>('.ant-modal')].find((m) =>
        m.textContent?.includes('Neue Ansicht'),
      );
      expect(el).toBeDefined();
      return el!;
    });
    await user.type(within(dialog).getByLabelText('Ansichts-Name', { selector: 'input' }), 'Nord');
    await user.click(within(dialog).getByRole('button', { name: /Speichern/, hidden: true }));
    await waitFor(() => expect(dialog).toHaveTextContent('Name vergeben'));
    expect(dialog).not.toHaveClass('ant-zoom-leave');
    expect(toasts()).toBe(0);
  });

  it('Als Standard abgelehnt: Grund im Paneel „Kartenansicht“, kein Toast', async () => {
    basisHandler([
      http.get('/api/incidents/1/map-views', () =>
        HttpResponse.json([
          {
            id: 1,
            einsatz_id: 1,
            name: 'Standard',
            reihenfolge: 0,
            ist_standard: true,
            erstellt_at: '',
            geaendert_at: '',
          },
          {
            id: 2,
            einsatz_id: 1,
            name: 'Nord',
            reihenfolge: 1,
            ist_standard: false,
            erstellt_at: '',
            geaendert_at: '',
          },
        ]),
      ),
      http.patch('/api/incidents/1/map-views/2', () => ablehnen('Keine Berechtigung')),
    ]);
    const user = userEvent.setup();
    renderSeite('/einsaetze/1/lagekarte?ansicht=2');
    await user.click(await screen.findByLabelText('Ansichts-Aktionen'));
    await user.click(await screen.findByRole('menuitem', { name: /Als Standard/ }));
    const paneel = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-lfh="ansicht-fehler"]');
      expect(el).not.toBeNull();
      return el!;
    });
    expect(paneel).toHaveTextContent('Keine Berechtigung');
    expect(paneel).toHaveTextContent('Nicht als Standardansicht gesetzt');
    expect(hinweis()).toBeNull();
    expect(toasts()).toBe(0);
  });

  it('In dieser Ansicht speichern abgelehnt: Grund im Paneel, der nächste Versuch räumt', async () => {
    let versuch = 0;
    let freigeben: () => void = () => {};
    basisHandler([
      http.patch('/api/incidents/1/map-views/1', async () => {
        versuch += 1;
        if (versuch === 1) return ablehnen('Ansicht gesperrt');
        await new Promise<void>((r) => (freigeben = r));
        return ablehnen('Ansicht gesperrt');
      }),
    ]);
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    await user.click(screen.getByRole('switch', { name: 'Schäden' }));
    await user.click(await screen.findByRole('button', { name: /In dieser Ansicht speichern/ }));
    const fehler = () => document.querySelector('[data-lfh="ansicht-fehler"]');
    await waitFor(() => expect(fehler()).toHaveTextContent('Ansicht gesperrt'));
    expect(fehler()).toHaveTextContent('Ansicht nicht gespeichert');
    expect(toasts()).toBe(0);
    await user.click(screen.getByRole('button', { name: /In dieser Ansicht speichern/ }));
    await waitFor(() => expect(versuch).toBe(2));
    expect(fehler()).toBeNull();
    act(() => freigeben());
    await waitFor(() => expect(fehler()).toHaveTextContent('Ansicht gesperrt'));
  });
});

/**
 * Kartenhinweis und Paneel „Kartenansicht“ nach dem Review (LFH-1077): jeder Grund lässt sich
 * schließen, Bildaktionen melden am Kartenhinweis, ein Ansichtsgrund gehört seiner Ansicht und
 * wandert bei ausgeblendeter Leiste in den Kartenhinweis.
 */
describe('LFH-1077: Kartenhinweis und Ansichtsgründe', () => {
  const ablehnen = (text: string, status = 422) => HttpResponse.json({ error: text }, { status });
  const hinweis = () => screen.queryByTestId('karten-speicherfehler');
  const paneelFehler = () => document.querySelector('[data-lfh="ansicht-fehler"]');
  const toasts = () => document.querySelectorAll('.ant-message-notice').length;
  const ZWEI_ANSICHTEN = http.get('/api/incidents/1/map-views', () =>
    HttpResponse.json([
      {
        id: 1,
        einsatz_id: 1,
        name: 'Standard',
        reihenfolge: 0,
        ist_standard: true,
        erstellt_at: '',
        geaendert_at: '',
      },
      {
        id: 2,
        einsatz_id: 1,
        name: 'Nord',
        reihenfolge: 1,
        ist_standard: false,
        erstellt_at: '',
        geaendert_at: '',
      },
    ]),
  );

  it('ein Grund über der Karte lässt sich schließen', async () => {
    basisHandler([http.post('/api/incidents/1/zones', () => ablehnen('Geometrie ungültig'))]);
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    await waehleWerkzeug(user, 'Gefahrengebiet');
    await user.click(await screen.findByText('zone-fertig'));
    await user.click(await screen.findByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(hinweis()).toHaveTextContent('Geometrie ungültig'));

    await user.click(within(hinweis()!).getByRole('button', { name: 'Hinweis schließen' }));
    await waitFor(() => expect(hinweis()).toBeNull());
    expect(toasts()).toBe(0);
  });

  it('Verorten abgelehnt, Platzieren abgebrochen: der Grund geht mit', async () => {
    basisHandler([
      http.get('/api/incidents/1/units', () => HttpResponse.json([EINHEIT_NICHT_VERORTET])),
      http.patch('/api/incidents/1/units/2/position', () => ablehnen('Einheit aufgelöst')),
    ]);
    const user = userEvent.setup();
    objekteVorn();
    renderSeite();
    const item = await objektZeile('Zug 1');
    await user.click(within(item).getByRole('button', { name: 'Platzieren' }));
    await user.click(await screen.findByText('karte-klick'));
    await waitFor(() => expect(hinweis()).toHaveTextContent('Einheit aufgelöst'));
    await user.click(screen.getAllByRole('button', { name: 'Abbrechen' })[0]);
    await waitFor(() => expect(hinweis()).toBeNull());
  });

  it('Bildsichtbarkeit abgelehnt: Grund über der Karte, kein Toast', async () => {
    const BILD = {
      id: 3,
      einsatz_id: 1,
      name: 'lageplan.png',
      mime: 'image/png',
      groesse: 1,
      ecken_json: JSON.stringify([
        [9.0, 50.0],
        [9.1, 50.0],
        [9.1, 49.9],
        [9.0, 49.9],
      ]),
      opazitaet: 80,
      sichtbar: true,
      reihenfolge: 1,
      hochgeladen_von: 1,
      erstellt_at: '',
      geaendert_at: '',
    };
    basisHandler([
      http.get('/api/incidents/1/map/background-images', () => HttpResponse.json([BILD])),
      http.get(
        '/api/incidents/1/map/background-images/3/download',
        () =>
          new HttpResponse(new TextEncoder().encode('pixeldata'), {
            status: 200,
            headers: { 'Content-Type': 'image/png' },
          }),
      ),
      http.patch('/api/incidents/1/map/background-images/3', () =>
        ablehnen('Keine Berechtigung', 403),
      ),
    ]);
    const user = userEvent.setup();
    renderSeite();
    // Die Untergruppe „Bild-Hintergründe“ steht in der Vorgabe offen, ihre Gruppe zu.
    await user.click(await screen.findByRole('button', { name: /^Hintergrund/ }));
    await user.click(await screen.findByRole('switch', { name: 'lageplan.png' }));
    await waitFor(() => expect(hinweis()).toHaveTextContent('Keine Berechtigung'));
    expect(hinweis()).toHaveTextContent('Bild nicht geändert · lageplan.png');
    expect(toasts()).toBe(0);
  });

  it('steht „Objekte“ vorn, wandert ein Ansichtsgrund in den Kartenhinweis — und zurück (LLH-1028)', async () => {
    basisHandler([
      ZWEI_ANSICHTEN,
      http.patch('/api/incidents/1/map-views/1', () => ablehnen('Ansicht gesperrt')),
    ]);
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    await user.click(screen.getByRole('switch', { name: 'Schäden' }));
    await user.click(await screen.findByRole('button', { name: /In dieser Ansicht speichern/ }));
    await waitFor(() => expect(paneelFehler()).toHaveTextContent('Ansicht gesperrt'));
    expect(hinweis()).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'Objekte' }));
    // Ein Grund steht nie unsichtbar (LFH-1077): die Ebenen sind verborgen, also über der Karte.
    expect(paneelFehler()).toBeNull();
    expect(hinweis()).toHaveTextContent('Ansicht gesperrt');
    await user.click(screen.getByRole('tab', { name: 'Ebenen' }));
    expect(paneelFehler()).toHaveTextContent('Ansicht gesperrt');
    expect(hinweis()).toBeNull();
  });

  it('Ansicht nicht gespeichert, dann Ansicht gewechselt: kein alter Grund', async () => {
    basisHandler([
      ZWEI_ANSICHTEN,
      http.patch('/api/incidents/1/map-views/1', () => ablehnen('Ansicht gesperrt')),
    ]);
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    await user.click(screen.getByRole('switch', { name: 'Schäden' }));
    await user.click(await screen.findByRole('button', { name: /In dieser Ansicht speichern/ }));
    await waitFor(() => expect(paneelFehler()).toHaveTextContent('Ansicht gesperrt'));
    expect(paneelFehler()).toHaveTextContent('Ansicht nicht gespeichert · Standard');

    await user.click(screen.getByRole('combobox', { name: 'Kartenansicht wählen' }));
    await user.click(
      await screen.findByText(
        (_, el) => el?.className === 'ant-select-item-option-content' && el?.textContent === 'Nord',
      ),
    );
    await waitFor(() => expect(paneelFehler()).toBeNull());
    expect(hinweis()).toBeNull();
    // Die Kartenansicht steht fest im Kopf der Ebenen (LLH-1028), sie klappt nicht.
    expect(screen.queryByRole('button', { name: /^Kartenansicht/ })).toBeNull();
  });

  // LFH-1140: Mutationsprobe für das Räumen am Schlüssel `standard` beim Verlassen der Ansicht.
  it('Als Standard abgelehnt, dann Ansicht gewechselt: der Grund geht mit, auch nicht über die Karte', async () => {
    basisHandler([
      ZWEI_ANSICHTEN,
      http.patch('/api/incidents/1/map-views/2', () => ablehnen('Keine Berechtigung')),
    ]);
    const user = userEvent.setup();
    renderSeite('/einsaetze/1/lagekarte?ansicht=2');
    await user.click(await screen.findByLabelText('Ansichts-Aktionen'));
    await user.click(await screen.findByRole('menuitem', { name: /Als Standard/ }));
    await waitFor(() => expect(paneelFehler()).toHaveTextContent('Keine Berechtigung'));
    expect(paneelFehler()).toHaveTextContent('Nicht als Standardansicht gesetzt · Nord');

    await user.click(screen.getByRole('combobox', { name: 'Kartenansicht wählen' }));
    await user.click(
      await screen.findByText(
        (_, el) =>
          el?.className === 'ant-select-item-option-content' && el?.textContent === 'Standard',
      ),
    );
    await waitFor(() => expect(paneelFehler()).toBeNull());
    // Ohne das Räumen wanderte der Grund der verlassenen Ansicht in den Kartenhinweis.
    expect(hinweis()).toBeNull();
    expect(toasts()).toBe(0);
  });

  it('Ablehnung erst nach dem Ansichtswechsel: Grund über der Karte, nicht im neuen Paneel', async () => {
    let freigeben: () => void = () => {};
    basisHandler([
      ZWEI_ANSICHTEN,
      http.patch('/api/incidents/1/map-views/1', async () => {
        await new Promise<void>((r) => (freigeben = r));
        return ablehnen('Ansicht gesperrt');
      }),
    ]);
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    await user.click(screen.getByRole('switch', { name: 'Schäden' }));
    await user.click(await screen.findByRole('button', { name: /In dieser Ansicht speichern/ }));
    await user.click(screen.getByRole('combobox', { name: 'Kartenansicht wählen' }));
    await user.click(
      await screen.findByText(
        (_, el) => el?.className === 'ant-select-item-option-content' && el?.textContent === 'Nord',
      ),
    );
    act(() => freigeben());
    await waitFor(() => expect(hinweis()).toHaveTextContent('Ansicht gesperrt'));
    expect(hinweis()).toHaveTextContent('Ansicht nicht gespeichert · Standard');
    expect(paneelFehler()).toBeNull();
    expect(toasts()).toBe(0);
  });

  it('Ansicht nicht gespeichert, Leiste ausgeblendet: der Grund steht über der Karte', async () => {
    setzeViewportBreite(768);
    basisHandler([http.patch('/api/incidents/1/map-views/1', () => ablehnen('Gesperrt'))]);
    const user = userEvent.setup();
    renderSeite();
    await screen.findByText('marker-schaden-9');
    await user.click(screen.getByRole('switch', { name: 'Schäden' }));
    await user.click(await screen.findByRole('button', { name: /In dieser Ansicht speichern/ }));
    await waitFor(() => expect(paneelFehler()).toHaveTextContent('Gesperrt'));
    expect(hinweis()).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Leiste ausblenden' }));
    await waitFor(() => expect(hinweis()).toHaveTextContent('Gesperrt'));
    expect(hinweis()).toHaveTextContent('Ansicht nicht gespeichert');
    expect(paneelFehler()).toBeNull();

    // Geschlossen über der Karte: auch eingeblendet steht er nicht mehr im Paneel.
    await user.click(within(hinweis()!).getByRole('button', { name: 'Hinweis schließen' }));
    await waitFor(() => expect(hinweis()).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Leiste einblenden' }));
    expect(paneelFehler()).toBeNull();
    expect(toasts()).toBe(0);
  });
});

/**
 * Eine Antwort, die erst nach dem Einsatzwechsel eintrifft, gehört dem alten Einsatz (LFH-1138,
 * `frontend/AGENTS.md`, „Rückwege und Fehler“): sie aktiviert keine Ansicht und räumt keine. Das
 * Layout keyt sein `Outlet` nicht, die Seite bleibt über den Wechsel dieselbe.
 */
describe('LFH-1138: späte Ansichts-Antwort nach dem Einsatzwechsel', () => {
  const ANSICHT = {
    einsatz_id: 1,
    reihenfolge: 0,
    erstellt_at: '',
    geaendert_at: '',
  };
  const ZWEI_ANSICHTEN = http.get('/api/incidents/1/map-views', () =>
    HttpResponse.json([
      { ...ANSICHT, id: 1, name: 'Standard', ist_standard: true },
      { ...ANSICHT, id: 2, name: 'Nord', reihenfolge: 1, ist_standard: false },
    ]),
  );
  /** Einsatz B: eigene Ansicht 9, alles übrige wie in A (über die Handler von A beantwortet). */
  const EINSATZ_B = [
    http.get('/api/incidents/2', () => HttpResponse.json({ ...EINSATZ, id: 2 })),
    http.get('/api/incidents/2/map-views', () =>
      HttpResponse.json([
        { ...ANSICHT, einsatz_id: 2, id: 9, name: 'B-Standard', ist_standard: true },
      ]),
    ),
    http.get('/api/incidents/2/*', ({ request }) =>
      fetch(request.url.replace('/api/incidents/2/', '/api/incidents/1/')),
    ),
  ];

  function Ort() {
    const navigate = useNavigate();
    const loc = useLocation();
    return (
      <>
        <button type="button" onClick={() => void navigate('/einsaetze/2/lagekarte?ansicht=9')}>
          Zu Einsatz B
        </button>
        <div data-testid="ort">{loc.pathname + loc.search}</div>
      </>
    );
  }
  function renderMitWechsel(route: string) {
    return renderMitProviders(
      <>
        <Ort />
        <Routes>
          <Route path="/einsaetze/:id/lagekarte" element={<LagekartePage />} />
        </Routes>
      </>,
      { route },
    );
  }
  const ort = () => screen.getByTestId('ort').textContent;
  async function offenerDialog(titel: string) {
    return waitFor(() => {
      const el = [...document.querySelectorAll<HTMLElement>('.ant-modal')].find((m) =>
        m.textContent?.includes(titel),
      );
      expect(el).toBeDefined();
      return el!;
    });
  }
  /** Gibt die Antwort frei und wartet, bis die Mutation durch ist. */
  async function antworte(client: QueryClient, gibFrei: () => void) {
    await act(async () => gibFrei());
    await waitFor(() => expect(client.isMutating()).toBe(0));
  }
  async function wechsleNachB() {
    fireEvent.click(screen.getByRole('button', { name: 'Zu Einsatz B' }));
    await waitFor(() => expect(ort()).toBe('/einsaetze/2/lagekarte?ansicht=9'));
    await screen.findByText('B-Standard');
  }

  it('eine spät angelegte Ansicht aus A wird in B nicht aktiviert', async () => {
    let gibFrei: () => void = () => {};
    let angefragt = false;
    basisHandler([
      ...EINSATZ_B,
      http.post('/api/incidents/1/map-views', async () => {
        angefragt = true;
        await new Promise<void>((r) => (gibFrei = r));
        return HttpResponse.json(
          { ...ANSICHT, id: 5, name: 'Nord', ist_standard: false },
          { status: 201 },
        );
      }),
    ]);
    const user = userEvent.setup();
    const { client } = renderMitWechsel('/einsaetze/1/lagekarte');
    await user.click(await screen.findByLabelText('Ansichts-Aktionen'));
    await user.click(await screen.findByRole('menuitem', { name: /Neue Ansicht/ }));
    const dialog = await offenerDialog('Neue Ansicht');
    await user.type(within(dialog).getByLabelText('Ansichts-Name', { selector: 'input' }), 'Nord');
    await user.click(within(dialog).getByRole('button', { name: /Speichern/, hidden: true }));
    await waitFor(() => expect(angefragt).toBe(true));

    await wechsleNachB();
    // Ohne Riegel führte die Antwort jetzt zurück nach `/einsaetze/1/lagekarte?ansicht=5`.
    await antworte(client, gibFrei);

    expect(ort()).toBe('/einsaetze/2/lagekarte?ansicht=9');
    expect(screen.queryByText(/Ansicht „Nord" angelegt/)).toBeNull();
  });

  it('eine spät gelöschte aktive Ansicht aus A räumt die Ansicht von B nicht', async () => {
    let gibFrei: () => void = () => {};
    let angefragt = false;
    basisHandler([
      ...EINSATZ_B,
      ZWEI_ANSICHTEN,
      http.delete('/api/incidents/1/map-views/2', async () => {
        angefragt = true;
        await new Promise<void>((r) => (gibFrei = r));
        return new HttpResponse(null, { status: 204 });
      }),
    ]);
    const user = userEvent.setup();
    const { client } = renderMitWechsel('/einsaetze/1/lagekarte?ansicht=2');
    await user.click(await screen.findByLabelText('Ansichts-Aktionen'));
    await user.click(await screen.findByRole('menuitem', { name: /Löschen/ }));
    const dialog = await offenerDialog('löschen');
    await user.click(within(dialog).getByRole('button', { name: 'Löschen', hidden: true }));
    await waitFor(() => expect(angefragt).toBe(true));

    await wechsleNachB();
    await antworte(client, gibFrei);

    expect(ort()).toBe('/einsaetze/2/lagekarte?ansicht=9');
    expect(screen.queryByText('Ansicht gelöscht')).toBeNull();
  });
  it('„Als Standard“ aus A quittiert in B nicht', async () => {
    let gibFrei: () => void = () => {};
    let angefragt = false;
    basisHandler([
      ...EINSATZ_B,
      ZWEI_ANSICHTEN,
      http.patch('/api/incidents/1/map-views/2', async () => {
        angefragt = true;
        await new Promise<void>((r) => (gibFrei = r));
        return HttpResponse.json({ ...ANSICHT, id: 2, name: 'Nord', ist_standard: true });
      }),
    ]);
    const user = userEvent.setup();
    const { client } = renderMitWechsel('/einsaetze/1/lagekarte?ansicht=2');
    await user.click(await screen.findByLabelText('Ansichts-Aktionen'));
    await user.click(await screen.findByRole('menuitem', { name: /Als Standard/ }));
    await waitFor(() => expect(angefragt).toBe(true));

    await wechsleNachB();
    await antworte(client, gibFrei);

    expect(screen.queryByText('Als Standardansicht gesetzt')).toBeNull();
    expect(ort()).toBe('/einsaetze/2/lagekarte?ansicht=9');
  });

  it('„In dieser Ansicht speichern“ aus A quittiert in B nicht', async () => {
    let gibFrei: () => void = () => {};
    let angefragt = false;
    basisHandler([
      ...EINSATZ_B,
      http.patch('/api/incidents/1/map-views/1', async () => {
        angefragt = true;
        await new Promise<void>((r) => (gibFrei = r));
        return HttpResponse.json({ ...ANSICHT, id: 1, name: 'Standard', ist_standard: true });
      }),
    ]);
    const user = userEvent.setup();
    const { client } = renderMitWechsel('/einsaetze/1/lagekarte');
    await screen.findByText('marker-schaden-9');
    await user.click(screen.getByRole('switch', { name: 'Schäden' }));
    await user.click(await screen.findByRole('button', { name: /In dieser Ansicht speichern/ }));
    await waitFor(() => expect(angefragt).toBe(true));

    await wechsleNachB();
    await antworte(client, gibFrei);

    expect(screen.queryByText('In der Ansicht gespeichert')).toBeNull();
    expect(ort()).toBe('/einsaetze/2/lagekarte?ansicht=9');
  });

  /** Neue Ansicht „Nord“ in A anlegen; die Antwort hält bis `gibFrei`. */
  async function legeNordAn(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByLabelText('Ansichts-Aktionen'));
    await user.click(await screen.findByRole('menuitem', { name: /Neue Ansicht/ }));
    const dialog = await offenerDialog('Neue Ansicht');
    await user.type(within(dialog).getByLabelText('Ansichts-Name', { selector: 'input' }), 'Nord');
    await user.click(within(dialog).getByRole('button', { name: /Speichern/, hidden: true }));
  }
  function verzoegertesAnlegen() {
    const lauf = { angefragt: false, gibFrei: () => {} };
    return {
      lauf,
      handler: http.post('/api/incidents/1/map-views', async () => {
        lauf.angefragt = true;
        await new Promise<void>((r) => (lauf.gibFrei = r));
        return HttpResponse.json(
          { ...ANSICHT, id: 5, name: 'Nord', ist_standard: false },
          { status: 201 },
        );
      }),
    };
  }

  // LLH-1154: eine Anfrage aus A sperrt in B nichts. Die Mutation lebt über den Wechsel weiter, ihr
  // `isPending` gehört aber A.
  it('ein laufendes Anlegen aus A sperrt die Ansichtswahl in B nicht', async () => {
    const { lauf, handler } = verzoegertesAnlegen();
    basisHandler([...EINSATZ_B, handler]);
    const user = userEvent.setup();
    const { client } = renderMitWechsel('/einsaetze/1/lagekarte');
    await legeNordAn(user);
    await waitFor(() => expect(lauf.angefragt).toBe(true));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Ansichts-Aktionen' })).toHaveClass(
        'ant-btn-loading',
      ),
    );

    await wechsleNachB();

    expect(screen.getByRole('button', { name: 'Ansichts-Aktionen' })).not.toHaveClass(
      'ant-btn-loading',
    );
    expect(screen.getByRole('combobox', { name: 'Kartenansicht wählen' })).toBeEnabled();
    await antworte(client, lauf.gibFrei);
  });

  it('ein laufendes Speichern aus A lädt in B nicht', async () => {
    let gibFrei: () => void = () => {};
    let angefragt = false;
    basisHandler([
      ...EINSATZ_B,
      http.patch('/api/incidents/1/map-views/1', async () => {
        angefragt = true;
        await new Promise<void>((r) => (gibFrei = r));
        return HttpResponse.json({ ...ANSICHT, id: 1, name: 'Standard', ist_standard: true });
      }),
    ]);
    const user = userEvent.setup();
    const { client } = renderMitWechsel('/einsaetze/1/lagekarte');
    await screen.findByText('marker-schaden-9');
    await user.click(screen.getByRole('switch', { name: 'Schäden' }));
    await user.click(await screen.findByRole('button', { name: /In dieser Ansicht speichern/ }));
    await waitFor(() => expect(angefragt).toBe(true));

    await wechsleNachB();
    await user.click(screen.getByRole('switch', { name: 'Schäden' }));

    expect(
      await screen.findByRole('button', { name: /In dieser Ansicht speichern/ }),
    ).not.toHaveClass('ant-btn-loading');
    await antworte(client, gibFrei);
  });
});

/**
 * Wer die Lagekarte verlässt, bevor die Antwort einer Ansichts-Handlung da ist, bleibt, wo er hin
 * wollte (LLH-1154): das alte `setSearchParams` führte sonst zurück auf die Lagekarte. Der
 * Einsatz-Riegel aus LFH-1138 greift hier nicht, der Einsatz ist derselbe.
 */
describe('LLH-1154: späte Ansichts-Antwort nach Verlassen der Lagekarte', () => {
  const ANSICHT = { einsatz_id: 1, reihenfolge: 0, erstellt_at: '', geaendert_at: '' };

  function Ort() {
    const navigate = useNavigate();
    const loc = useLocation();
    return (
      <>
        <button type="button" onClick={() => void navigate('/einsaetze/1/etb')}>
          Zum ETB
        </button>
        <div data-testid="ort">{loc.pathname + loc.search}</div>
      </>
    );
  }
  function renderMitAusgang(route: string) {
    return renderMitProviders(
      <>
        <Ort />
        <Routes>
          <Route path="/einsaetze/:id/lagekarte" element={<LagekartePage />} />
          <Route path="/einsaetze/:id/etb" element={<div>ETB-Seite</div>} />
        </Routes>
      </>,
      { route },
    );
  }
  const ort = () => screen.getByTestId('ort').textContent;
  async function offenerDialog(titel: string) {
    return waitFor(() => {
      const el = [...document.querySelectorAll<HTMLElement>('.ant-modal')].find((m) =>
        m.textContent?.includes(titel),
      );
      expect(el).toBeDefined();
      return el!;
    });
  }
  async function verlasse() {
    fireEvent.click(screen.getByRole('button', { name: 'Zum ETB' }));
    await screen.findByText('ETB-Seite');
  }
  async function antworte(client: QueryClient, gibFrei: () => void) {
    await act(async () => gibFrei());
    await waitFor(() => expect(client.isMutating()).toBe(0));
  }

  it('eine spät angelegte Ansicht führt nicht zurück auf die Lagekarte', async () => {
    let gibFrei: () => void = () => {};
    let angefragt = false;
    basisHandler([
      http.post('/api/incidents/1/map-views', async () => {
        angefragt = true;
        await new Promise<void>((r) => (gibFrei = r));
        return HttpResponse.json(
          { ...ANSICHT, id: 5, name: 'Nord', ist_standard: false },
          { status: 201 },
        );
      }),
    ]);
    const user = userEvent.setup();
    const { client } = renderMitAusgang('/einsaetze/1/lagekarte');
    await user.click(await screen.findByLabelText('Ansichts-Aktionen'));
    await user.click(await screen.findByRole('menuitem', { name: /Neue Ansicht/ }));
    const dialog = await offenerDialog('Neue Ansicht');
    await user.type(within(dialog).getByLabelText('Ansichts-Name', { selector: 'input' }), 'Nord');
    await user.click(within(dialog).getByRole('button', { name: /Speichern/, hidden: true }));
    await waitFor(() => expect(angefragt).toBe(true));

    await verlasse();
    // Ohne Riegel führte die Antwort jetzt nach `/einsaetze/1/lagekarte?ansicht=5`.
    await antworte(client, gibFrei);

    expect(ort()).toBe('/einsaetze/1/etb');
    expect(screen.getByText('ETB-Seite')).toBeInTheDocument();
    expect(screen.queryByText(/Ansicht „Nord" angelegt/)).toBeNull();
  });

  it('eine spät gelöschte aktive Ansicht führt nicht zurück auf die Lagekarte', async () => {
    let gibFrei: () => void = () => {};
    let angefragt = false;
    basisHandler([
      http.get('/api/incidents/1/map-views', () =>
        HttpResponse.json([
          { ...ANSICHT, id: 1, name: 'Standard', ist_standard: true },
          { ...ANSICHT, id: 2, name: 'Nord', reihenfolge: 1, ist_standard: false },
        ]),
      ),
      http.delete('/api/incidents/1/map-views/2', async () => {
        angefragt = true;
        await new Promise<void>((r) => (gibFrei = r));
        return new HttpResponse(null, { status: 204 });
      }),
    ]);
    const user = userEvent.setup();
    const { client } = renderMitAusgang('/einsaetze/1/lagekarte?ansicht=2');
    await user.click(await screen.findByLabelText('Ansichts-Aktionen'));
    await user.click(await screen.findByRole('menuitem', { name: /Löschen/ }));
    const dialog = await offenerDialog('löschen');
    await user.click(within(dialog).getByRole('button', { name: 'Löschen', hidden: true }));
    await waitFor(() => expect(angefragt).toBe(true));

    await verlasse();
    await antworte(client, gibFrei);

    expect(ort()).toBe('/einsaetze/1/etb');
    expect(screen.queryByText('Ansicht gelöscht')).toBeNull();
  });
});

describe('LLH-1057: Abschnitt fokussieren', () => {
  const flaeche = (w: number, s: number) =>
    JSON.stringify({
      type: 'Polygon',
      coordinates: [
        [
          [w, s],
          [w + 0.1, s],
          [w + 0.1, s + 0.1],
          [w, s],
        ],
      ],
    });
  const NORD = {
    ...ABSCHNITT_OHNE_FLAECHE,
    ueber_abschnitt_id: null,
    flaeche_geojson: flaeche(8.6, 50.1),
  };
  const SUED = {
    ...ABSCHNITT_OHNE_FLAECHE,
    id: 4,
    name: 'EA Süd',
    ueber_abschnitt_id: null,
    flaeche_geojson: flaeche(8.6, 49.9),
  };
  // Gruppe A gehört zu EA Süd: im Fokus auf EA Nord ist sie fremd.
  const GRUPPE_SUED = {
    ...EINHEIT_VERORTET,
    ueber_einheit_id: null,
    abschnitt_id: 4,
    abschnitt_name: 'EA Süd',
  };
  const handler = () =>
    basisHandler([
      http.get('/api/incidents/1/sectors', () => HttpResponse.json([NORD, SUED])),
      http.get('/api/incidents/1/units', () => HttpResponse.json([GRUPPE_SUED])),
    ]);
  const band = () => document.querySelector('[data-lfh="fokus-band"]');

  beforeEach(() => {
    kartenHandle.fokussiere.mockClear();
    kartenHandle.stelleKameraHer.mockClear();
  });

  it('?abschnitt= fokussiert, dämpft fremde Kräfte und Flächen, räumt den Parameter', async () => {
    handler();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?abschnitt=3');
    await waitFor(() => expect(band()).toHaveTextContent('EA Nord'));
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('abschnitt'),
    );
    // Anflug auf die Fläche von EA Nord.
    expect(kartenHandle.fokussiere).toHaveBeenCalledWith([
      [8.6, 50.1],
      [8.7, 50.2],
    ]);
    // Gedämpft, nicht entfernt: die fremde Gruppe und das Zeichen von EA Süd stehen noch da.
    expect(screen.getByText('marker-einheit-1')).toHaveAttribute('data-gedaempft', 'ja');
    expect(screen.getByText('marker-abschnitt-4')).toHaveAttribute('data-gedaempft', 'ja');
    expect(screen.getByText('marker-abschnitt-3')).not.toHaveAttribute('data-gedaempft');
    expect(screen.getByText('marker-schaden-9')).not.toHaveAttribute('data-gedaempft');
    const flaechen = flaechenProps[flaechenProps.length - 1] as { id: number; gedaempft?: true }[];
    expect(flaechen.map((f) => [f.id, f.gedaempft ?? false])).toEqual([
      [3, false],
      [4, true],
    ]);
  });

  it('ein unbekannter Abschnitt im Link wird geräumt, ohne Fokus', async () => {
    handler();
    renderSeiteMitSonde('/einsaetze/1/lagekarte?abschnitt=99');
    await screen.findByText('marker-abschnitt-3');
    await waitFor(() =>
      expect(screen.getByTestId('location-search')).not.toHaveTextContent('abschnitt'),
    );
    expect(band()).toBeNull();
    expect(kartenHandle.fokussiere).not.toHaveBeenCalled();
  });

  it('Einstieg über den Inspector; „Fokus aufheben“ stellt die Kamera wieder her', async () => {
    handler();
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('marker-abschnitt-4'));
    await user.click(await screen.findByRole('button', { name: 'Abschnitt fokussieren' }));
    expect(band()).toHaveTextContent('EA Süd');
    // Für den fokussierten Abschnitt steht die Handlung nicht noch einmal.
    expect(screen.queryByRole('button', { name: 'Abschnitt fokussieren' })).toBeNull();
    expect(screen.getByText('marker-einheit-1')).not.toHaveAttribute('data-gedaempft');
    expect(screen.getByText('marker-abschnitt-3')).toHaveAttribute('data-gedaempft', 'ja');

    await user.click(screen.getByRole('button', { name: 'Fokus aufheben' }));
    expect(band()).toBeNull();
    expect(kartenHandle.stelleKameraHer).toHaveBeenCalledWith({
      center: [8.5, 50],
      zoom: 9,
      bearing: 0,
    });
    expect(screen.getByText('marker-abschnitt-3')).not.toHaveAttribute('data-gedaempft');
  });

  it('Esc hebt erst die Auswahl auf, dann den Fokus', async () => {
    handler();
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByText('marker-abschnitt-3'));
    await user.click(await screen.findByRole('button', { name: 'Abschnitt fokussieren' }));
    expect(band()).toHaveTextContent('EA Nord');
    expect(document.querySelector('[data-lfh="fokus-band"] [aria-keyshortcuts]')).toBeNull();

    await user.keyboard('{Escape}');
    // Die Auswahl ist zu, der Fokus steht noch — und nimmt jetzt Esc.
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Abschnitt fokussieren' })).toBeNull(),
    );
    expect(band()).toHaveTextContent('EA Nord');
    expect(screen.getByRole('button', { name: 'Fokus aufheben' })).toHaveAttribute(
      'aria-keyshortcuts',
      'Escape',
    );

    await user.keyboard('{Escape}');
    expect(band()).toBeNull();
    expect(kartenHandle.stelleKameraHer).toHaveBeenCalledTimes(1);
  });
});

/**
 * Link-Aufträge gelten einmal je Verlaufseintrag (LLH-1361, `routing/useLinkAuftrag.ts`). Das
 * Räumen ist eine Navigation, die React Router in einer Transition rendert; bis dahin sehen weitere
 * Renders noch den Auftrag. Je Auftrag zwei Fälle:
 *
 * - Hängender Router-Commit (`AdresseSteht`): Die Person macht den Auftrag rückgängig, danach ändert
 *   sich eine Abhängigkeit seines Effekts (Live-Daten, Rechte, Einstellungen, Bildschirmbreite).
 *   Der Auftrag wirkt nicht noch einmal.
 * - Ein neuer Link derselben Art ist ein neuer Verlaufseintrag und wirkt wieder.
 */
describe('LLH-1361: Link-Aufträge gelten einmal je Verlaufseintrag', () => {
  const POLYGON =
    '{"type":"Polygon","coordinates":[[[8.6,50.1],[8.7,50.1],[8.7,50.2],[8.6,50.1]]]}';
  const ZONE_GG = {
    id: 7,
    einsatz_id: 1,
    typ: 'gefahrengebiet',
    geometrie_typ: 'Polygon',
    geometrie: POLYGON,
    label: 'GG-Zone',
    farbe: null,
    notiz: null,
    gefahrengebiet_id: 10,
    erstellt_von: 1,
    erstellt_at: '',
    geaendert_at: '',
  };
  const GEBIET = {
    id: 10,
    einsatz_id: 1,
    label: 'Nord',
    zonen_ids: [7],
    hoechste_warnstufe: 'keine',
  };
  const ZONE_EB = {
    ...ZONE_GG,
    id: 8,
    typ: 'evakuierungsbezirk',
    label: null,
    gefahrengebiet_id: null,
    evakuierungsbezirk_id: 5,
  };
  const UFER = {
    id: 5,
    einsatz_id: 1,
    bezeichnung: 'Uferstraße 12–40',
    plan_personen: 640,
    plan_erhebung: 'geschaetzt',
    raeumung: 'laeuft',
    flaechen: 1,
    angelegt_at: '',
  };
  const NORD = { ...ABSCHNITT_OHNE_FLAECHE, ueber_abschnitt_id: null, flaeche_geojson: POLYGON };
  type Nutzer = ReturnType<typeof userEvent.setup>;

  /** Zählt die Datenstände: 0 beim Öffnen, danach je {@link abhaengigkeitNeu} eins mehr. */
  let runde = 0;
  beforeEach(() => {
    runde = 0;
    objekteVorn();
  });

  interface Fall {
    name: string;
    route: string;
    /** Antworten, die sich mit der Runde ändern: daran hängt eine Abhängigkeit des Effekts. */
    handler?: () => Parameters<typeof basisHandler>[0];
    /** Eine Änderung außerhalb der Daten (Bildschirmbreite). */
    aendern?: () => void;
    /** Wartet, bis der Auftrag gewirkt hat. */
    gewirkt: () => Promise<unknown>;
    /** Macht ihn so rückgängig, wie eine Person es täte. */
    aufheben: (user: Nutzer) => Promise<unknown>;
    /** Steht seine Wirkung (wieder)? */
    wirkt: () => boolean;
  }

  const FAELLE: Fall[] = [
    {
      name: 'Gefahrengebiet',
      route: '/einsaetze/1/lagekarte?gefahrengebiet=10',
      // Eine Zone ändert sich (Live-Ereignis): neue Zonenliste.
      handler: () => [
        http.get('/api/incidents/1/zones', () =>
          HttpResponse.json([{ ...ZONE_GG, geaendert_at: String(runde) }]),
        ),
        http.get('/api/incidents/1/hazard-areas', () => HttpResponse.json([GEBIET])),
      ],
      gewirkt: () => screen.findByLabelText('Gehört zu Gefahrengebiet'),
      aufheben: (user) => user.keyboard('{Escape}'),
      wirkt: () => screen.queryByLabelText('Gehört zu Gefahrengebiet') != null,
    },
    {
      name: 'Evakuierungsbezirk',
      route: '/einsaetze/1/lagekarte?evakuierungsbezirk=5',
      handler: () => [
        http.get('/api/incidents/1/zones', () =>
          HttpResponse.json([{ ...ZONE_EB, geaendert_at: String(runde) }]),
        ),
        http.get('/api/incidents/1/evacuation', () => HttpResponse.json({ bezirke: [UFER] })),
      ],
      gewirkt: () => screen.findByLabelText('Gehört zu Evakuierungsbezirk'),
      aufheben: (user) => user.keyboard('{Escape}'),
      wirkt: () => screen.queryByLabelText('Gehört zu Evakuierungsbezirk') != null,
    },
    {
      name: 'Platzieren',
      route: '/einsaetze/1/lagekarte?platzieren=schaden:10',
      // Die Modulfreigaben ändern sich (ein anderes Modul wird gesperrt).
      handler: () => [
        http.get('/api/incidents/1/module-access', () =>
          HttpResponse.json(freigabenFixture(runde > 0 ? { personen: { zugriff: false } } : {})),
        ),
      ],
      gewirkt: () => waitFor(() => expect(platzierModusAn()).toBe(true)),
      aufheben: async (user) =>
        user.click(await screen.findByRole('button', { name: 'Abbrechen' })),
      wirkt: platzierModusAn,
    },
    {
      name: 'Zeichnen',
      route: '/einsaetze/1/lagekarte?zeichnen=gefahrengebiet',
      // Die Bezirksliste lädt neu (der Fall aus PR #878).
      handler: () => [
        http.get('/api/incidents/1/evacuation', () =>
          HttpResponse.json({ bezirke: runde > 0 ? [UFER] : [] }),
        ),
      ],
      gewirkt: () => screen.findByText('Gefahrengebiet · Fläche'),
      aufheben: (user) => user.keyboard('{Escape}'),
      wirkt: () => screen.queryByText('Gefahrengebiet · Fläche') != null,
    },
    {
      name: 'Zentrum',
      route: '/einsaetze/1/lagekarte?zentrum=52.52,13.405',
      // Das Koordinatenformat des Einsatzes ändert sich (`EinsatzAnzeigeProvider`): neue Formatter.
      handler: () => [
        http.get('/api/incidents/1/settings', () =>
          HttpResponse.json({
            ...EINSTELLUNGEN,
            koordinatenformat: runde > 0 ? 'utm' : null,
          }),
        ),
      ],
      gewirkt: () => screen.findByRole('region', { name: 'Suchnadel' }),
      aufheben: (user) => user.click(screen.getByRole('button', { name: 'Suchnadel entfernen' })),
      wirkt: () => screen.queryByRole('region', { name: 'Suchnadel' }) != null,
    },
    {
      name: 'Ort',
      route: '/einsaetze/1/lagekarte?ort=Rathaus',
      handler: () => [
        http.get('/api/incidents/1/map/place-search', () =>
          HttpResponse.json({
            zustand: 'ok',
            treffer: [
              { lat: 51.1, lon: 10.4, name: 'Rathaus, A' },
              { lat: 48.1, lon: 11.5, name: 'Rathaus, B' },
            ],
          }),
        ),
      ],
      // Das Gerät dreht sich (Tablet hochkant): die Leiste wechselt ihre Klasse.
      aendern: () => setzeViewportBreite(390),
      gewirkt: () =>
        waitFor(() => expect(screen.getByLabelText('Kartenobjekte suchen')).toHaveValue('Rathaus')),
      aufheben: (user) => user.clear(screen.getByLabelText('Kartenobjekte suchen')),
      wirkt: () =>
        (screen.queryByLabelText('Kartenobjekte suchen') as HTMLInputElement | null)?.value ===
        'Rathaus',
    },
    {
      name: 'Abschnitt',
      route: '/einsaetze/1/lagekarte?abschnitt=3',
      handler: () => [
        http.get('/api/incidents/1/sectors', () =>
          HttpResponse.json([{ ...NORD, tz_fachaufgabe: runde > 0 ? 'Sanitätsdienst' : null }]),
        ),
      ],
      gewirkt: () =>
        waitFor(() =>
          expect(document.querySelector('[data-lfh="fokus-band"]')).toHaveTextContent('EA Nord'),
        ),
      aufheben: async (user) =>
        user.click(await screen.findByRole('button', { name: 'Fokus aufheben' })),
      wirkt: () => document.querySelector('[data-lfh="fokus-band"]') != null,
    },
  ];

  /** Eine Abhängigkeit des Effekts ändert sich: neue Daten (und ggf. eine neue Breite). */
  async function abhaengigkeitNeu(fall: Fall, client: QueryClient) {
    runde += 1;
    await act(async () => {
      fall.aendern?.();
      await client.invalidateQueries();
    });
    await waitFor(() => expect(client.isFetching()).toBe(0));
  }

  /** Ein Link derselben Art aus der App: ein neuer Verlaufseintrag mit demselben Auftrag. */
  function NeuerLink({ ziel }: { ziel: string }) {
    const navigate = useNavigate();
    return <button onClick={() => navigate(ziel)}>neuer-link</button>;
  }

  it.each(FAELLE)(
    '$name: ein hängender Router-Commit wendet den Auftrag nicht noch einmal an',
    async (fall) => {
      basisHandler(fall.handler?.());
      const user = userEvent.setup();
      const { client } = renderMitProviders(
        <AdresseSteht>
          <EinsatzAnzeigeProvider einsatzId={1}>
            <Routes>
              <Route path="/einsaetze/:id/lagekarte" element={<LagekartePage />} />
            </Routes>
          </EinsatzAnzeigeProvider>
        </AdresseSteht>,
        { route: fall.route },
      );
      await fall.gewirkt();
      await fall.aufheben(user);
      await waitFor(() => expect(fall.wirkt()).toBe(false));

      await abhaengigkeitNeu(fall, client);
      expect(fall.wirkt()).toBe(false);
    },
  );

  it.each(FAELLE)('$name: ein neuer Link derselben Art wirkt wieder', async (fall) => {
    basisHandler(fall.handler?.());
    const user = userEvent.setup();
    renderMitProviders(
      <>
        <EinsatzAnzeigeProvider einsatzId={1}>
          <Routes>
            <Route path="/einsaetze/:id/lagekarte" element={<LagekartePage />} />
          </Routes>
        </EinsatzAnzeigeProvider>
        <NeuerLink ziel={fall.route} />
        <LocationSonde />
      </>,
      { route: fall.route },
    );
    await fall.gewirkt();
    await waitFor(() => expect(screen.getByTestId('location-search')).toBeEmptyDOMElement());
    await fall.aufheben(user);
    await waitFor(() => expect(fall.wirkt()).toBe(false));

    await user.click(screen.getByRole('button', { name: 'neuer-link' }));
    await fall.gewirkt();
    await waitFor(() => expect(screen.getByTestId('location-search')).toBeEmptyDOMElement());
  });
});

/**
 * Schnellweg „Als maßgeblichen Pegel festlegen“ an einem PEGELONLINE-Punkt (LLH-2282): die Route
 * fordert `wetter-pegel:write`, nicht das Schreibrecht der Lagekarte.
 */
describe('LagekartePage · Pegel festlegen folgt dem Recht in Wetter & Pegel (LLH-2282)', () => {
  async function pegelPunktWaehlen(rechte?: string[]) {
    basisHandler([
      ...(rechte
        ? [
            http.get('/api/incidents/1', () =>
              HttpResponse.json({ ...EINSATZ, meine_rolle: 'beobachter', meine_rechte: rechte }),
            ),
          ]
        : []),
      http.get('/api/incidents/1/gauges', () => HttpResponse.json([])),
    ]);
    const user = userEvent.setup();
    renderSeite();
    await user.click(await screen.findByRole('button', { name: 'fachebene-pegel-klick' }));
    await screen.findByText('WESER');
  }

  it('Einsatzleitung sieht den Knopf wie vorher', async () => {
    await pegelPunktWaehlen();
    expect(
      await screen.findByRole('button', { name: 'Als maßgeblichen Pegel festlegen' }),
    ).toBeInTheDocument();
  });

  it('eigene Rolle „S2 Lage“ (nur Lagekarte schreiben): kein Knopf', async () => {
    await pegelPunktWaehlen(['module:lagekarte:write']);
    // Die Rechte sind da und die Karte ist beschreibbar (Schnellwahl am Punkt), der Pegel-Knopf
    // aber nicht.
    await waitFor(() => expect(screen.getByTestId('kontext-ort')).toHaveTextContent('an'));
    await screen.findByText('Kein aktueller Messwert');
    expect(screen.queryByRole('button', { name: 'Als maßgeblichen Pegel festlegen' })).toBeNull();
  });

  it('eigene Rolle mit Schreibrecht in Wetter & Pegel: Knopf da', async () => {
    await pegelPunktWaehlen(['module:wetter-pegel:write']);
    expect(
      await screen.findByRole('button', { name: 'Als maßgeblichen Pegel festlegen' }),
    ).toBeInTheDocument();
  });
});

/** Arbeitsmodus (LLH-2305): die Karte baut ihren Kopf selbst, deshalb hier eigens geprüft. */
describe('LagekartePage · Arbeitsmodus (LLH-2305)', () => {
  function mitModus(modus: Partial<Arbeitsmodus>) {
    const voll: Arbeitsmodus = {
      aktiv: false,
      verfuegbar: true,
      einschalten: vi.fn(),
      verlassen: vi.fn(),
      ...modus,
    };
    basisHandler();
    renderMitProviders(
      <EinsatzRahmenProvider value={einsatzFixture({ id: 1, bezeichnung: 'Hochwasser' })}>
        <ArbeitsmodusProvider value={voll}>
          <Routes>
            <Route path="/einsaetze/:id/lagekarte" element={<LagekartePage />} />
          </Routes>
        </ArbeitsmodusProvider>
      </EinsatzRahmenProvider>,
      { route: '/einsaetze/1/lagekarte' },
    );
    return voll;
  }

  it('bietet „Arbeitsmodus“ im eigenen Seitenkopf an', async () => {
    const modus = mitModus({});
    // Erst die geladene Karte: das Gerippe davor ist eine `EinsatzSeite` mit eigenem Knopf.
    await screen.findByTestId('kartenflaeche-stub');
    const knopf = screen.getByRole('button', { name: 'Arbeitsmodus' });
    expect(document.querySelector('[data-lfh="seitenkopf-aktionen"]')).toContainElement(knopf);
    await userEvent.click(knopf);
    expect(modus.einschalten).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'Einsätze' })).toBeInTheDocument();
  });

  it('im Modus ohne Ortspfad und ohne Einstieg', async () => {
    mitModus({ aktiv: true });
    await screen.findByTestId('kartenflaeche-stub');
    expect(screen.queryByRole('link', { name: 'Einsätze' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Arbeitsmodus' })).toBeNull();
  });
});
