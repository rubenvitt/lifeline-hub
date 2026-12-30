import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { vi } from 'vitest';
import { einsatzKeys } from '../../api/queryKeys';
import { alsEingabe } from '../../components/verbindungen';
import type {
  Auftrag,
  Einheit,
  EinheitPerioden,
  EinheitTyp,
  EinheitVorlage,
  EinsatzFahrzeug,
  EinsatzMaterial,
  EinsatzPersonal,
  Fahrzeug,
  FahrzeugStatus,
  Personal,
  Rueckmeldungen,
  Sprechgruppe,
  VorlageVorschau,
  ZeilenGrund,
  ZeitachseEreignis,
} from '../../api/types';
import { benutzerFixture, freigabenFixture } from '../../test/fixtures';
import { server } from '../../test/server';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { AblehnungPlatz, QuittungPlatz, QuittungProvider } from '../bausteine';
import { SeiteProvider } from '../rahmen/SeiteContext';
import { abschnitt, einheit, EINSATZ, KEINE_RUECKMELDUNGEN, person } from './kraefteFixture';
import KraefteSeite from './KraefteSeite';
import { SchritteProvider } from './SchritteContext';

/**
 * Die Kräfteseite mit einem kleinen Stand hinter msw, für die Tests ihrer Akte: So zählt auch, was
 * gesendet wird. Wer sie nutzt, leert den
 * Browserspeicher, ruft `resetStand` vor und `clearStand` nach jedem Test.
 */

export const KATALOG = [
  { id: 2, label: 'Frei auf Wache', fms_anker: 2, kategorie: 'verfuegbar', sortier: 1 },
  { id: 3, label: 'Auf Anfahrt', fms_anker: 3, kategorie: 'gebunden', sortier: 2 },
  { id: 4, label: 'Am Einsatzort', fms_anker: 4, kategorie: 'gebunden', sortier: 3 },
] as FahrzeugStatus[];

export const fahrzeug = (
  id: number,
  funkrufname: string,
  einheit_id: number | null,
  status_id: number | null,
) =>
  ({
    id,
    einsatz_id: 7,
    fahrzeug_id: 100 + id,
    funkrufname,
    einheit_id,
    status_id,
    status_label: KATALOG.find((s) => s.id === status_id)?.label ?? null,
    status_kategorie: KATALOG.find((s) => s.id === status_id)?.kategorie ?? null,
  }) as unknown as EinsatzFahrzeug;

/** Die Einheit mit eigenem Stand, gesetzt um 1412. */
export const mitStand = (e: Einheit, status_id: number | null) => {
  const s = KATALOG.find((k) => k.id === status_id);
  return {
    ...e,
    status: s
      ? {
          kategorie: s.kategorie,
          quelle: 'hand',
          status: { ...s, status_id },
          seit: '2026-01-01 14:12:00',
          verteilung: [],
        }
      : { kategorie: 'verfuegbar', quelle: 'ohne', verteilung: [] },
  } as unknown as Einheit;
};

export const gruppe = (id: number, betriebsart: 'TMO' | 'DMO' = 'TMO', bezeichnung = String(id)) =>
  ({ id, bezeichnung, betriebsart, einsatz_lokal: false }) as Sprechgruppe;

const achse = (eid: number) =>
  HttpResponse.json({ ereignisse: stand.zeitachse[eid] ?? [], perioden: [] });
const fuege = (eid: number, neue: ZeitachseEreignis[]) => {
  stand.zeitachse[eid] = [...(stand.zeitachse[eid] ?? []), ...neue].sort((a, b) =>
    a.zeitpunkt_at.localeCompare(b.zeitpunkt_at),
  );
  return achse(eid);
};

/** Ein Ereignis der Zeitachse. */
export const ereignis = (
  id: number,
  art: ZeitachseEreignis['art'],
  zeitpunkt_at: string,
  teil: Partial<ZeitachseEreignis> = {},
): ZeitachseEreignis => ({
  id,
  art,
  zeitpunkt_at,
  quelle: 'status',
  erfasst_at: zeitpunkt_at,
  erfasst_von: 1,
  ...teil,
});

/** Ein Posten Material; `ort` nennt seine Spalte: `{ einheit_id: 1 }`. */
export const posten = (id: number, bezeichnung: string, teil: Partial<EinsatzMaterial> = {}) =>
  ({
    id,
    einsatz_id: 7,
    bezeichnung,
    art: 'geraet',
    menge: 1,
    ausgegeben: 0,
    status: 'einsatzbereit',
    einheit_id: null,
    einsatz_fahrzeug_id: null,
    uhs_id: null,
    br_id: null,
    ...teil,
  }) as EinsatzMaterial;

interface Stand {
  einheiten: Einheit[];
  aufgeloeste: Einheit[];
  fahrzeuge: EinsatzFahrzeug[];
  personal: EinsatzPersonal[];
  material: EinsatzMaterial[];
  sprechgruppen: Sprechgruppe[];
  /** Der Bestand; `null`, wo ihn niemand lesen darf. */
  stammPersonal: Personal[] | null;
  stammFahrzeuge: Fahrzeug[] | null;
  einheitTypen: EinheitTyp[];
  vorlagen: EinheitVorlage[];
  /** Was die Vorschau der Vorlage liefert, deren `vorlage_id` sie trägt. */
  vorschauen: VorlageVorschau[];
  auftraege: Auftrag[];
  rueckmeldungen: Rueckmeldungen;
  perioden: EinheitPerioden[];
  /** Die Zeitachse jeder Einheit, zu der es eine gibt. */
  zeitachse: Record<number, ZeitachseEreignis[]>;
  einsatz: typeof EINSATZ;
  freigaben: Parameters<typeof freigabenFixture>[0];
  /** Was geschrieben wurde: „PATCH units/1“ mit dem Body. */
  gesendet: [string, unknown][];
  /** Welche Bewegungen des Materials gebucht sind, an ihrer `client_id`. */
  bewegungen: Set<string>;
  /** Steht das nächste Schreiben an, wartet es auf `weiter`. */
  halt: Promise<void> | null;
  client: QueryClient;
  geh: (pfad: string | number) => void;
  ort: () => string;
  gehMit: (pfad: string, state: object) => void;
}
/** Was hinter msw steht. Ein Test ändert es, `neuLaden` holt es. */
export const stand = {} as Stand;

export const API = '/api/incidents/7';
export const veraltet = () =>
  HttpResponse.json({ error: 'veraltet', grund: 'veraltet' }, { status: 409 });
export const note = async (request: Request) => {
  const text = await request.text();
  const { pathname, search } = new URL(request.url);
  stand.gesendet.push([
    `${request.method} ${pathname.slice(API.length + 1)}${search}`,
    text ? JSON.parse(text) : null,
  ]);
  if (stand.halt) await stand.halt;
  return text ? JSON.parse(text) : null;
};
export const stop = () => {
  let weiter!: () => void;
  stand.halt = new Promise((r) => (weiter = r));
  return () => {
    stand.halt = null;
    weiter();
  };
};

/** Ab `von` die erste Id, die noch niemand trägt. */
const freieId = (liste: readonly { id: number }[], von: number): number =>
  liste.some((x) => x.id === von) ? freieId(liste, von + 1) : von;
const LEER = () => new HttpResponse(null, { status: 204 });
const stamm = (liste: object[] | null) =>
  liste ? HttpResponse.json(liste) : HttpResponse.json({ error: 'verboten' }, { status: 403 });

/** Bucht eine Bewegung des Materials; dieselbe `client_id` wie der Server nur einmal. */
export const bucheBewegung = (
  id: number,
  { kind, quantity, client_id }: { kind: string; quantity: number; client_id: string },
) => {
  if (stand.bewegungen.has(client_id)) return;
  stand.bewegungen.add(client_id);
  stand.material = stand.material.map((x) =>
    x.id === id
      ? { ...x, ausgegeben: x.ausgegeben + (kind === 'issue' ? quantity : -quantity) }
      : x,
  );
};

/** Legt eine Einheit an, wie es der Server beim Bilden tut. */
export const bilde = (name: string, teil: Partial<Einheit> = {}) => {
  const neu = einheit(freieId(stand.einheiten, 50), name, teil.abschnitt_id ?? null, teil);
  stand.einheiten = [...stand.einheiten, neu];
  return neu;
};
/** Bildet die Einheiten der Vorlage, die oberste unter ihrem gewählten Namen. */
export const bildeAusVorlage = (body: {
  vorlage_id: number;
  name: string;
  abschnitt_id: number | null;
}) => {
  const [, ...unter] = stand.vorschauen.find((v) => v.vorlage_id === body.vorlage_id)!.knoten;
  const wurzel = bilde(body.name, { abschnitt_id: body.abschnitt_id });
  return [wurzel, ...unter.map((k) => bilde(k.name, { ueber_einheit_id: wurzel.id }))];
};

/** Der Stand vor jedem Test, mit allen Wegen, die liest oder schreibt, wer eine Einheit führt. */
export const resetStand = () => {
  stand.gesendet = [];
  stand.bewegungen = new Set();
  stand.halt = null;
  stand.einsatz = EINSATZ;
  stand.einheiten = [
    einheit(1, 'San-Zug', 10),
    einheit(2, 'Betreuungsgruppe', 11),
    einheit(3, 'Logistiktrupp', null),
    einheit(4, 'Trupp Süd', null, { ueber_einheit_id: 1 }),
  ];
  stand.aufgeloeste = [];
  stand.personal = [person(1, 1), person(2, 1)];
  stand.material = [];
  stand.sprechgruppen = [gruppe(311), gruppe(312), gruppe(505, 'DMO')];
  stand.stammPersonal = null;
  stand.stammFahrzeuge = null;
  stand.einheitTypen = [];
  stand.vorlagen = [];
  stand.vorschauen = [];
  stand.auftraege = [];
  stand.rueckmeldungen = KEINE_RUECKMELDUNGEN;
  stand.perioden = [];
  stand.zeitachse = {};
  stand.freigaben = {};
  stand.fahrzeuge = [
    fahrzeug(20, 'Musterstadt 83-1', 1, 2),
    fahrzeug(21, 'Musterstadt 83-2', 1, 4),
  ];
  server.use(
    http.get('/api/auth/me', () => HttpResponse.json(benutzerFixture())),
    http.get('/api/user-settings', () => HttpResponse.json({ eintraege: {} })),
    http.get(API, () => HttpResponse.json(stand.einsatz)),
    http.get(`${API}/module-access`, () => HttpResponse.json(freigabenFixture(stand.freigaben))),
    http.get(`${API}/settings`, () => HttpResponse.json({ auto_etb_eintraege: 1 })),
    http.get(`${API}/sectors`, () =>
      HttpResponse.json([
        abschnitt(10, 'Sanitätsdienst'),
        abschnitt(11, 'Betreuung'),
        abschnitt(12, 'Nord', { ueber_abschnitt_id: 11 }),
        abschnitt(13, 'Bereitstellung'),
      ]),
    ),
    http.get(`${API}/units`, ({ request }) =>
      HttpResponse.json(new URL(request.url).search ? stand.aufgeloeste : stand.einheiten),
    ),
    http.get('/api/unit-types', () => HttpResponse.json(stand.einheitTypen)),
    http.get('/api/unit-templates', () => HttpResponse.json(stand.vorlagen)),
    http.get(`${API}/units/from-template/:id`, ({ params }) => {
      const v = stand.vorschauen.find((x) => x.vorlage_id === Number(params.id));
      return v
        ? HttpResponse.json(v)
        : HttpResponse.json({ error: 'nicht gefunden' }, { status: 404 });
    }),
    http.post(`${API}/units/from-template`, async ({ request }) => {
      const body = await note(request);
      const ids = bildeAusVorlage(body).map((e) => e.id);
      return HttpResponse.json(
        {
          einheit_id: ids[0],
          einheit_ids: ids,
          fahrzeuge: body.fahrzeuge.map((f: { fahrzeug_id: number }) => f.fahrzeug_id),
          personal: body.personal.map((p: { personal_id: number }) => p.personal_id),
          material: body.material.map(
            (m: { vorlage_material_id: number }) => m.vorlage_material_id,
          ),
        },
        { status: 201 },
      );
    }),
    http.post(`${API}/units`, async ({ request }) => {
      const { name, ...rest } = await note(request);
      return HttpResponse.json(bilde(name, rest), { status: 201 });
    }),
    http.get(`${API}/vehicles`, ({ request }) =>
      HttpResponse.json(new URL(request.url).search ? [] : stand.fahrzeuge),
    ),
    http.get(`${API}/personnel`, ({ request }) =>
      HttpResponse.json(new URL(request.url).search ? [] : stand.personal),
    ),
    http.get(`${API}/reports/check-ins`, () => HttpResponse.json(stand.rueckmeldungen)),
    http.get(`${API}/tasks`, () => HttpResponse.json(stand.auftraege)),
    http.get(`${API}/units/timeline`, () => HttpResponse.json(stand.perioden)),
    http.get(`${API}/:segment/timeline/limits`, () =>
      HttpResponse.json({ max_dienst_minuten: 720, min_ruhe_minuten: 480 }),
    ),
    http.get('/api/vehicle-statuses', () => HttpResponse.json(KATALOG)),
    // Der Bestand gehört einem anderen Modul: Wer hier umgliedert, darf ihn oft nicht lesen.
    http.get('/api/vehicles', () => stamm(stand.stammFahrzeuge)),
    http.get('/api/personnel', () => stamm(stand.stammPersonal)),
    http.put(`${API}/personnel/:id/placement`, async ({ request, params }) => {
      const { unit_id, vehicle_id, expected } = await note(request);
      const p = stand.personal.find((x) => x.id === Number(params.id))!;
      if (
        expected &&
        (expected.unit_id !== (p.einheit_id ?? null) ||
          expected.vehicle_id !== (p.fahrzeug_id ?? null))
      )
        return veraltet();
      // Ein Fahrzeug nimmt der Server nur zusammen mit seiner Einheit.
      const ziel = stand.fahrzeuge.find((f) => f.id === vehicle_id);
      if (ziel && (unit_id === null || ziel.einheit_id !== unit_id))
        return HttpResponse.json(
          { error: `Das Fahrzeug «${ziel.funkrufname}» gehört nicht zur Einheit` },
          { status: 422 },
        );
      stand.personal = stand.personal.map((x) =>
        x === p ? { ...x, einheit_id: unit_id, fahrzeug_id: vehicle_id } : x,
      );
      return LEER();
    }),
    http.put(`${API}/units/:eid/personnel/:id`, async ({ request, params }) => {
      await note(request);
      const [eid, id] = [Number(params.eid), Number(params.id)];
      stand.personal = stand.personal.map((p) => (p.id === id ? { ...p, einheit_id: eid } : p));
      if (new URL(request.url).searchParams.has('als_fuehrer'))
        stand.einheiten = stand.einheiten.map((e) => (e.id === eid ? { ...e, fuehrer_id: id } : e));
      return LEER();
    }),
    // Wie das Fahrzeug geht auch die Person allein: Sie bleibt, worauf sie sitzt.
    http.delete(`${API}/units/:eid/personnel/:id`, async ({ request, params }) => {
      await note(request);
      stand.personal = stand.personal.map((p) =>
        p.id === Number(params.id) ? { ...p, einheit_id: null } : p,
      );
      return LEER();
    }),
    http.put(`${API}/vehicles/:id/crew/:ep`, async ({ request, params }) => {
      await note(request);
      stand.personal = stand.personal.map((p) =>
        p.id === Number(params.ep) ? { ...p, fahrzeug_id: Number(params.id) } : p,
      );
      return LEER();
    }),
    http.put(`${API}/units/:eid/vehicles/:id`, async ({ request, params }) => {
      await note(request);
      const f = stand.fahrzeuge.find((x) => x.id === Number(params.id))!;
      const abfrage = new URL(request.url).searchParams;
      const gesehen = abfrage.get('expected_unit_id');
      if (gesehen !== null && Number(gesehen) !== f.einheit_id) return veraltet();
      if (abfrage.has('expected_unassigned') && f.einheit_id != null) return veraltet();
      const eid = Number(params.eid);
      // Mit geht, wer zu keiner oder zur bisherigen Einheit gehört, außer ihrem Führer.
      const fuehrer = stand.einheiten.find((e) => e.id === f.einheit_id)?.fuehrer_id;
      stand.personal = stand.personal.map((p) =>
        p.fahrzeug_id === f.id &&
        (p.einheit_id == null || p.einheit_id === f.einheit_id) &&
        p.id !== fuehrer
          ? { ...p, einheit_id: eid }
          : p,
      );
      stand.fahrzeuge = stand.fahrzeuge.map((x) =>
        x === f ? { ...x, einheit_id: eid, aktueller_br_id: null } : x,
      );
      return LEER();
    }),
    http.delete(`${API}/units/:eid/vehicles/:id`, async ({ request, params }) => {
      await note(request);
      const f = stand.fahrzeuge.find((x) => x.id === Number(params.id));
      if (f?.einheit_id !== Number(params.eid))
        return HttpResponse.json({ error: 'Nicht gefunden' }, { status: 404 });
      stand.fahrzeuge = stand.fahrzeuge.map((x) =>
        x.id === Number(params.id) ? { ...x, einheit_id: null } : x,
      );
      return LEER();
    }),
    http.post(`${API}/vehicles/:id/crew`, async ({ request, params }) => {
      const { ep_ids, expected } = await note(request);
      const wen = stand.personal.filter((p) => ep_ids.includes(p.id));
      if (
        expected &&
        wen.some(
          (p) =>
            (p.einheit_id ?? null) !== expected.unit_id ||
            (p.fahrzeug_id ?? null) !== expected.vehicle_id,
        )
      )
        return veraltet();
      stand.personal = stand.personal.map((p) =>
        wen.includes(p) ? { ...p, fahrzeug_id: Number(params.id) } : p,
      );
      return LEER();
    }),
    http.post(`${API}/personnel/bulk`, async ({ request }) => {
      const { personal_ids, einheit_id, fahrzeug_id } = await note(request);
      const neu = {
        ...person(90, einheit_id),
        personal_id: personal_ids[0],
        fahrzeug_id,
        name: stand.stammPersonal!.find((p) => p.id === personal_ids[0])!.name,
      };
      stand.personal = [...stand.personal, neu];
      return HttpResponse.json([neu], { status: 201 });
    }),
    http.post(`${API}/vehicles/bulk`, async ({ request }) => {
      const { fahrzeug_ids, einheit_id } = await note(request);
      const { funkrufname } = stand.stammFahrzeuge!.find((f) => f.id === fahrzeug_ids[0])!;
      const neu = { ...fahrzeug(91, funkrufname, einheit_id, null), fahrzeug_id: fahrzeug_ids[0] };
      stand.fahrzeuge = [...stand.fahrzeuge, neu];
      return HttpResponse.json([neu], { status: 201 });
    }),
    http.post(`${API}/personnel`, async ({ request }) => {
      const { adhoc } = await note(request);
      const neu = { ...person(freieId(stand.personal, 92), null), name: adhoc.name };
      stand.personal = [...stand.personal, neu];
      return HttpResponse.json(neu, { status: 201 });
    }),
    http.post(`${API}/vehicles`, async ({ request }) => {
      const { adhoc } = await note(request);
      const id = freieId(stand.fahrzeuge, 93);
      const neu = { ...fahrzeug(id, adhoc.funkrufname, null, null), fahrzeug_id: null };
      stand.fahrzeuge = [...stand.fahrzeuge, neu];
      return HttpResponse.json(neu, { status: 201 });
    }),
    http.get(`${API}/units/:eid/timeline`, ({ params }) => achse(Number(params.eid))),
    http.post(`${API}/units/:eid/timeline`, async ({ request, params }) => {
      const { art, zeitpunkt_at, notiz } = await note(request);
      return fuege(Number(params.eid), [
        ereignis(901, art, zeitpunkt_at, { quelle: 'nachtrag', notiz }),
      ]);
    }),
    http.post(`${API}/units/:eid/timeline/period`, async ({ request, params }) => {
      const { alarmierung_at, eintreffen_at, entlassung_at, notiz } = await note(request);
      const teil = { quelle: 'nachtrag', notiz } as const;
      return fuege(Number(params.eid), [
        ...(alarmierung_at ? [ereignis(902, 'alarmierung', alarmierung_at, teil)] : []),
        ...(eintreffen_at ? [ereignis(903, 'eintreffen', eintreffen_at, teil)] : []),
        ereignis(904, 'entlassung', entlassung_at, teil),
      ]);
    }),
    http.post(`${API}/units/:eid/timeline/:id/:was`, async ({ request, params }) => {
      const { grund, zeitpunkt_at } = await note(request);
      const eid = Number(params.eid);
      const alt = stand.zeitachse[eid].find((e) => e.id === Number(params.id))!;
      stand.zeitachse[eid] = stand.zeitachse[eid].map((e) =>
        e === alt
          ? { ...e, gestrichen_at: zeitpunkt_at ?? e.zeitpunkt_at, streichgrund: grund }
          : e,
      );
      return fuege(
        eid,
        params.was === 'correct'
          ? [ereignis(900, alt.art, zeitpunkt_at, { quelle: 'nachtrag' })]
          : [],
      );
    }),
    http.get(`${API}/talk-groups`, () => HttpResponse.json(stand.sprechgruppen)),
    http.post(`${API}/talk-groups`, async ({ request }) => {
      const { bezeichnung, betriebsart } = await note(request);
      const neu = gruppe(900, betriebsart, bezeichnung);
      stand.sprechgruppen = [...stand.sprechgruppen, neu];
      return HttpResponse.json(neu, { status: 201 });
    }),
    ...(['put', 'delete'] as const).map((methode) =>
      http[methode](`${API}/units/:eid/talk-groups/:id`, async ({ request, params }) => {
        await note(request);
        const id = Number(params.id);
        stand.einheiten = stand.einheiten.map((e) => {
          if (e.id !== Number(params.eid)) return e;
          const ohne = e.sprechgruppen.filter((s) => s.id !== id);
          const s = stand.sprechgruppen.find((x) => x.id === id)!;
          return { ...e, sprechgruppen: methode === 'put' ? [...ohne, s] : ohne };
        });
        return LEER();
      }),
    ),
    http.get(`${API}/material`, ({ request }) =>
      HttpResponse.json(new URL(request.url).search ? [] : stand.material),
    ),
    http.patch(`${API}/material/:id`, async ({ request, params }) => {
      const { erwartet, ...patch } = await note(request);
      const alt = stand.material.find((x) => x.id === Number(params.id))!;
      const { ort, ...rest } = erwartet ?? {};
      const gesehen = Object.entries({ ...ort, ...rest });
      if (gesehen.some(([k, v]) => alt[k as keyof EinsatzMaterial] !== v)) return veraltet();
      const ortNeu = Object.keys(patch).some((k) => k.endsWith('_id'))
        ? { einheit_id: null, einsatz_fahrzeug_id: null, uhs_id: null, br_id: null }
        : {};
      const neu = { ...alt, ...ortNeu, ...patch };
      stand.material = stand.material.map((x) => (x === alt ? neu : x));
      return HttpResponse.json({
        ...neu,
        ...(patch.status && {
          status_ruecknahme: { status: patch.status, vorher_status: alt.status, gesetzt_at: 'x' },
        }),
      });
    }),
    http.post(`${API}/material/:id/status/undo`, async ({ request, params }) => {
      const { vorher_status } = await note(request);
      stand.material = stand.material.map((x) =>
        x.id === Number(params.id) ? { ...x, status: vorher_status } : x,
      );
      return HttpResponse.json(stand.material.find((x) => x.id === Number(params.id)));
    }),
    http.post(`${API}/material/:id/movements`, async ({ request, params }) => {
      bucheBewegung(Number(params.id), await note(request));
      const material = stand.material.find((x) => x.id === Number(params.id));
      return HttpResponse.json({ movement: {}, material }, { status: 201 });
    }),
    http.post(`${API}/material/:id/split`, async ({ request, params }) => {
      const { menge, expected, ...ort } = await note(request);
      const alt = stand.material.find((x) => x.id === Number(params.id))!;
      if (Object.entries(expected ?? {}).some(([k, v]) => alt[k as keyof EinsatzMaterial] !== v))
        return veraltet();
      const paar = [
        { ...alt, menge: alt.menge - menge },
        posten(94, alt.bezeichnung, { art: alt.art, menge, ...ort }),
      ];
      stand.material = [...stand.material.filter((x) => x !== alt), ...paar];
      return HttpResponse.json(paar, { status: 201 });
    }),
    http.post(`${API}/material`, async ({ request }) => {
      const { adhoc, ...rest } = await note(request);
      const neu = posten(95, adhoc.bezeichnung, rest);
      stand.material = [...stand.material, neu];
      return HttpResponse.json(neu, { status: 201 });
    }),
    http.patch(`${API}/units/:eid`, async ({ request, params }) => {
      const { erwartet, ...patch } = await note(request);
      const e = stand.einheiten.find((x) => x.id === Number(params.eid))!;
      const alt = e as unknown as Record<string, unknown>;
      if (
        Object.entries(erwartet ?? {}).some(
          ([k, v]) =>
            // Verbindungen vergleicht der Server ohne Id und ohne leeren Hinweis.
            JSON.stringify(k === 'verbindungen' ? alsEingabe(e.verbindungen) : (alt[k] ?? null)) !==
            JSON.stringify(v),
        )
      )
        return veraltet();
      stand.einheiten = stand.einheiten.map((x) => (x === e ? { ...x, ...patch } : x));
      return HttpResponse.json({ ...e, ...patch });
    }),
    http.patch(`${API}/vehicles/:id`, async ({ request, params }) => {
      const { status_id, erwartet } = await note(request);
      const f = stand.fahrzeuge.find((x) => x.id === Number(params.id))!;
      if (erwartet && erwartet.status_id !== (f.status_id ?? null)) return veraltet();
      const neu = { ...fahrzeug(f.id, f.funkrufname, f.einheit_id!, status_id) };
      stand.fahrzeuge = stand.fahrzeuge.map((x) => (x === f ? neu : x));
      return HttpResponse.json({
        ...neu,
        status_ruecknahme: { status_id, vorher_status_id: f.status_id, gesetzt_at: 'x' },
      });
    }),
    http.post(`${API}/vehicles/:id/status/undo`, async ({ request, params }) => {
      const { vorher_status_id } = await note(request);
      const f = stand.fahrzeuge.find((x) => x.id === Number(params.id))!;
      const neu = fahrzeug(f.id, f.funkrufname, f.einheit_id!, vorher_status_id);
      stand.fahrzeuge = stand.fahrzeuge.map((x) => (x === f ? neu : x));
      return HttpResponse.json(neu);
    }),
    http.put(`${API}/units/:eid/status`, async ({ request, params }) => {
      const { status_id, erwartet } = await note(request);
      const e = stand.einheiten.find((x) => x.id === Number(params.eid))!;
      const vorher = e.status?.status?.status_id ?? null;
      if (erwartet && erwartet.status_id !== vorher) return veraltet();
      const neu = mitStand(e, status_id);
      stand.einheiten = stand.einheiten.map((x) => (x === e ? neu : x));
      return HttpResponse.json({
        ...neu,
        status_ruecknahme: { status_id, vorher_status_id: vorher, gesetzt_at: 'x' },
      });
    }),
    // Was die Tafel sonst noch liest, ist leer.
    http.get('/api/*', () => HttpResponse.json([])),
  );
};
export const clearStand = () => {
  setzeOnline(true);
  vi.useRealTimers();
  vi.restoreAllMocks();
};

function Umgebung() {
  stand.client = useQueryClient();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  stand.geh = (pfad) => (typeof pfad === 'number' ? navigate(pfad) : navigate(pfad));
  stand.ort = () => screen.getByTestId('adresse').textContent!;
  stand.gehMit = (pfad, state) => navigate(pfad, { state });
  return (
    <>
      <p data-testid="adresse">{pathname + search}</p>
      <QuittungPlatz />
      <AblehnungPlatz onOeffnen={(ziel) => navigate(ziel)} />
    </>
  );
}
/** Wie der Rahmen: Er bleibt beim Wechsel der Seite stehen, je Einsatz ein eigener. */
function Rahmen({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const einsatzId = Number(/^\/einsaetze\/(\d+)/.exec(pathname)?.[1] ?? 7);
  return (
    <QuittungProvider key={einsatzId}>
      <SchritteProvider einsatzId={einsatzId}>{children}</SchritteProvider>
    </QuittungProvider>
  );
}
/** `imRouter` steht neben der Seite, etwa eine Verlassen-Rückfrage; dann läuft sie im Data Router. */
export const renderSeite = (suche = '?einheit=1', client?: QueryClient, imRouter?: ReactNode) =>
  renderMitProviders(
    <ThemeModeProvider>
      <SeiteProvider isNeu>
        <Rahmen>
          <Umgebung />
          {imRouter}
          <Routes>
            <Route path="/einsaetze/:id/kraefteuebersicht" element={<KraefteSeite />} />
            <Route path="/einsaetze/:id/einheiten/:einheitId" element={<KraefteSeite />} />
            <Route path="/weg" element={<p>woanders</p>} />
          </Routes>
        </Rahmen>
      </SeiteProvider>
    </ThemeModeProvider>,
    {
      route: `/einsaetze/7/kraefteuebersicht${suche}`,
      client,
      datenRouter: imRouter !== undefined,
    },
  );

export const akte = (titel = 'San-Zug') => screen.findByRole('complementary', { name: titel });
export const knopf = async (name: string | RegExp, in_?: HTMLElement) =>
  within(in_ ?? (await akte())).findByRole('button', { name });
export const spalte = (name: string) => screen.getByRole('region', { name });
export const quittung = () => screen.getByRole('status', { name: 'Quittung' });
export const druecke = async (name: string | RegExp, in_?: HTMLElement) =>
  userEvent.click(await knopf(name, in_));
export const vergehe = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** Was im Rahmen steht, weil die Akte es nicht mehr zeigen konnte. */
export const imRahmen = () => document.querySelector('.ll-rahmen-ablehnung')?.textContent ?? '';
export const neuLaden = () => act(() => stand.client.invalidateQueries());

const LISTEN = {
  units: einsatzKeys.einheiten(7),
  personnel: einsatzKeys.personal(7),
  vehicles: einsatzKeys.fahrzeuge(7),
  material: einsatzKeys.material(7),
};
/** Die Listen der Kräfte laden nicht mehr, bis jemand das Ergebnis ruft. Ohne `status` fehlt die Verbindung. */
export const ladeNichts = (status?: number) => {
  let isWeg = true;
  server.use(
    ...Object.keys(LISTEN).map((pfad) =>
      http.get(`${API}/${pfad}`, () => {
        if (!isWeg) return undefined;
        return status ? HttpResponse.json({ error: 'x' }, { status }) : HttpResponse.error();
      }),
    ),
  );
  return () => {
    isWeg = false;
  };
};
/** Setzt die Listen am Gerät, wie es ein eigener Schritt an der Tafel tut. Vom Server kommt dabei nichts. */
export const setzeLokal = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 5));
    for (const queryKey of Object.values(LISTEN))
      stand.client.setQueryData<unknown[]>(queryKey, (alt) => alt && [...alt]);
    await new Promise((r) => setTimeout(r, 5));
  });

/** Klappt einen Teil der Akte auf; steht er schon offen, bleibt er es. */
export const klappe = async (titel: string, in_?: HTMLElement) => {
  const kopf = [...(in_ ?? (await akte())).querySelectorAll('summary')].find((s) =>
    s.textContent!.startsWith(titel),
  );
  if (!kopf) throw new Error(`Klappe „${titel}“ fehlt`);
  if (!kopf.parentElement!.hasAttribute('open')) await userEvent.click(kopf);
};

/** Das nächste Schreiben an `pfad` lehnt der Server ab. */
export const lehneAb = (
  pfad: string,
  error: string,
  methode: 'patch' | 'put' | 'post' | 'delete' = 'patch',
  { status = 422, ...rest }: { status?: number; zeilen?: ZeilenGrund[]; grund?: string } = {},
) =>
  server.use(
    http[methode](
      `${API}/${pfad}`,
      async ({ request }) => {
        await note(request);
        return HttpResponse.json({ error, ...rest }, { status });
      },
      { once: true },
    ),
  );

/** Das nächste Schreiben an `pfad` geht hinaus, aber die Antwort bleibt aus (LLH-2740). */
export const verliertAntwort = (
  pfad: string,
  methode: 'patch' | 'put' | 'post' | 'delete' = 'patch',
) =>
  server.use(
    http[methode](
      `${API}/${pfad}`,
      async ({ request }) => {
        await note(request);
        return HttpResponse.error();
      },
      { once: true },
    ),
  );

/** Einsatz 8 ist derselbe Stand unter anderer Nummer. */
export const zeigeAuchAcht = () => {
  const ACHT = '/api/incidents/8';
  server.use(
    http.get(`${ACHT}/*`, ({ request }) => fetch(request.url.replace(ACHT, API))),
    http.get(ACHT, () => HttpResponse.json({ ...EINSATZ, id: 8 })),
  );
};

/** Beim nächsten Schreiben an `pfad` geschieht `tu`, aber die Antwort kommt nicht an. */
export const verliereAntwort = (
  pfad: string,
  methode: 'patch' | 'put' | 'post' | 'delete',
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- wie `note`: der Body, wie er kam
  tu: (body: any) => void = () => undefined,
) =>
  server.use(
    http[methode](
      `${API}/${pfad}`,
      async ({ request }) => {
        tu(await note(request));
        return HttpResponse.error();
      },
      { once: true },
    ),
  );
