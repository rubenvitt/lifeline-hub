import { expect, type Page } from '@playwright/test';
import { E2E_STANDARD_RUFNAME } from './globale-vorbereitung';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
  type Konto,
} from './rollen-kern';

/**
 * Die Seiten eines Einsatzes und eine gefüllte Übungslage dazu, für jede Messung über alle Seiten
 * am Handy. Kern statt Spec, weil Playwright keinen Import aus einer Spec zulässt.
 */

export type Oberflaeche = 'bisherig' | 'neu';

/** Kennungen der gesäten Akten; aus ihnen entstehen die Pfade der Detailseiten. */
export interface Lage {
  einsatzId: string;
  konten: Record<Oberflaeche, Konto>;
  raum: number;
  uhs: number;
  tier: number;
  person: number;
  schaden: number;
  einheit: number;
  bericht: number;
}

export interface Seite {
  name: string;
  /** Unter `/einsaetze/<id>/`. */
  pfad: string | ((lage: Lage) => string);
  /** Gesäter Text, ohne den eine leere oder noch ladende Seite gemessen würde. */
  anker?: string;
}

/** Lang wie im Betrieb: Er bricht am Handy um und reicht bis an die Tasten rechts. */
export const WORTLAUT =
  'Pegel Mühlbach seit 14:00 Uhr um 35 cm gestiegen, Deich hält, Unterstadt bleibt trocken. ' +
  'Zwei Trupps sichern die Sandsackreihe an der Brückenstraße.';
const SOFORT = 'Wasser läuft in den Keller des Umspannwerks';
/** Eine Notiz am Informationstelefon, so lang wie {@link WORTLAUT}. */
export const ANRUF = `Wasser im Keller. ${WORTLAUT}`;
export const RAUM = 'Parkplatz Stadion Nord';
export const HILFSSTELLE = 'Turnhalle Musterstadt';

export const SEITEN: readonly Seite[] = [
  { name: 'Überblick', pfad: 'ueberblick' },
  { name: 'Einsatztagebuch', pfad: 'etb', anker: 'Deichwache steht' },
  { name: 'Einsatzdaten', pfad: 'einsatzdaten' },
  { name: 'Einsatzabschnitte', pfad: 'einsatzabschnitte', anker: 'Unterabschnitt Brückenstraße' },
  { name: 'Aufträge', pfad: 'auftraege', anker: 'Deich sichern' },
  { name: 'Lagebesprechung', pfad: 'lagebesprechung' },
  { name: 'Dokumente', pfad: 'dokumente' },
  { name: 'Kräfte', pfad: 'kraefteuebersicht', anker: 'Betreuungszug' },
  { name: 'Fahrzeuge', pfad: 'fahrzeuge' },
  { name: 'Material', pfad: 'material' },
  { name: 'Verpflegung', pfad: 'verpflegung' },
  { name: 'Bereitstellungsräume', pfad: 'bereitstellungsraeume', anker: RAUM },
  { name: 'Nachforderungen', pfad: 'nachforderungen' },
  { name: 'Ablösung', pfad: 'abloesung' },
  { name: 'Betroffene', pfad: 'personen', anker: 'Yilmaz' },
  { name: 'Unfallhilfsstellen', pfad: 'unfallhilfsstellen', anker: HILFSSTELLE },
  { name: 'Evakuierung', pfad: 'evakuierung' },
  { name: 'Betreuung', pfad: 'betreuung' },
  { name: 'Tiere', pfad: 'tiere', anker: 'Rex' },
  { name: 'Schäden', pfad: 'schaeden', anker: 'Markt 1' },
  { name: 'Lagebild', pfad: 'lage-dashboard' },
  { name: 'Lagekarte', pfad: 'lagekarte' },
  { name: 'Lageberichte', pfad: 'lageberichte', anker: 'Lage am Mittag' },
  { name: 'Gefahren', pfad: 'gefahren' },
  { name: 'Wetter und Pegel', pfad: 'wetter-pegel' },
  { name: 'Lagemeldungen', pfad: 'lagemeldungen', anker: WORTLAUT },
  { name: 'Chat', pfad: 'chat', anker: 'Sind am Deich' },
  { name: 'Erinnerungen', pfad: 'erinnerungen' },
  { name: 'Meldungen', pfad: 'meldungen', anker: SOFORT },
  { name: 'Fernmeldewesen', pfad: 'fernmeldewesen' },
  { name: 'Informationstelefon', pfad: 'infotelefon', anker: ANRUF },
  { name: 'Einstellungen', pfad: 'einstellungen/allgemein' },
  { name: 'Aufnahme', pfad: 'personen/aufnahme' },
  { name: 'Einheit', pfad: (l) => `einheiten/${l.einheit}`, anker: 'Betreuungszug' },
  { name: 'Betroffener', pfad: (l) => `personen/${l.person}`, anker: 'Yilmaz' },
  { name: 'Unfallhilfsstelle', pfad: (l) => `unfallhilfsstellen/${l.uhs}`, anker: HILFSSTELLE },
  { name: 'Bereitstellungsraum', pfad: (l) => `bereitstellungsraeume/${l.raum}`, anker: RAUM },
  { name: 'Lagebericht', pfad: (l) => `lageberichte/${l.bericht}`, anker: 'Lage am Mittag' },
  { name: 'Schaden', pfad: (l) => `schaeden/${l.schaden}`, anker: 'Markt 1' },
  { name: 'Tier', pfad: (l) => `tiere/${l.tier}`, anker: 'Rex' },
];

/**
 * Ein Rundgang in Teilen, je Teil ein Test mit eigener Frist: Auf der CI kostet eine Seite um 6 s,
 * alle in einem Test liefen in die Frist. Der Titel nennt den ersten und den letzten Namen.
 */
export function inTeilen<T extends { name: string }>(liste: readonly T[], groesse = 10) {
  return Array.from({ length: Math.ceil(liste.length / groesse) }, (_, i) => {
    const teil = liste.slice(i * groesse, (i + 1) * groesse);
    return { teil, titel: `${teil[0].name} bis ${teil[teil.length - 1].name}` };
  });
}

export const seitenPfad = (seite: Seite, lage: Lage) =>
  `/einsaetze/${lage.einsatzId}/${typeof seite.pfad === 'string' ? seite.pfad : seite.pfad(lage)}`;

/** Sät die Übungslage und je Oberfläche ein Konto; die Sitzung bleibt auf dem letzten Konto. */
export async function saeLage(page: Page): Promise<Lage> {
  await anmeldenAlsAdmin(page, { startseite: false });
  const sende = async (pfad: string, data: unknown = {}) => {
    const antwort = await page.request.post(pfad, { data });
    const text = await antwort.text();
    expect(antwort.ok(), `${pfad}: ${antwort.status()} ${text}`).toBe(true);
    return (text ? (JSON.parse(text) as { id: number }).id : 0) ?? 0;
  };
  // Die neue Oberfläche zeigt nur Übungen.
  const einsatzId = String(
    await sende('/api/incidents', {
      bezeichnung: 'Übung Starkregen Landkreis Musterstadt Nord',
      einsatzart: 'uebung',
    }),
  );
  const saee = (pfad: string, data?: unknown) => sende(`/api/incidents/${einsatzId}/${pfad}`, data);

  const konten = {
    bisherig: await benutzerAnlegen(page, 'fuehrungspersonal'),
    neu: await benutzerAnlegen(page, 'fuehrungspersonal'),
  };
  for (const konto of Object.values(konten))
    await mitgliedEintragen(page, einsatzId, konto.id, 'einsatzleitung');
  const schalter = await page.request.patch(`/api/users/${konten.neu.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(schalter.ok(), await schalter.text()).toBe(true);

  const raum = await saee('staging-areas', { bezeichnung: RAUM, standort: 'Stadionstraße 1' });
  await saee(`staging-areas/${raum}/status`, { status: 'aktiv' });
  const uhs = await saee('uhs', { typ: 'behandlungsplatz', bezeichnung: HILFSSTELLE });
  const tier = await saee('animals', { spezies: 'hund', rufname: 'Rex' });
  const person = await saee('persons', { name: 'Yilmaz', vorname: 'Ayse' });
  const schaden = await saee('damages', { typ: 'sachschaden', ausmass: 'gering', ort: 'Markt 1' });
  const einheit = await saee('units', { name: 'Betreuungszug Musterstadt' });
  const bericht = await saee('situation-reports', {
    vorlage: 'freitext',
    titel: 'Lage am Mittag',
    abschnitte: [{ schluessel: 'text', text: 'Pegel steigt' }],
  });
  await saee('tasks', {
    auftrag_text: 'Deich sichern',
    empfaenger: [{ empfaenger_typ: 'einheit', einheit_id: einheit }],
  });
  const abschnitt = await saee('sectors', { name: 'Abschnitt Unterstadt' });
  await saee('sectors', { name: 'Unterabschnitt Brückenstraße', ueber_abschnitt_id: abschnitt });
  const meldung = {
    absender: 'Florian Nord 1',
    meldeweg: 'funk',
    ereigniszeit: '2026-10-01 09:30:00',
  };
  await saee('reports', { ...meldung, meldungsart: 'lagemeldung', inhalt: WORTLAUT });
  const sofort = await saee('reports', {
    ...meldung,
    meldungsart: 'sofortmeldung',
    prioritaet: 'sofort',
    bestaetigung_pflicht: true,
    inhalt: SOFORT,
  });
  await saee(`reports/${sofort}/confirm`);
  await saee('etb', {
    typ: 'meldung',
    inhalt: 'Deichwache steht',
    von: 'ELW 1',
    an: 'Leitstelle',
  });
  await saee('staff/info-line', {
    anliegen: 'hinweis',
    notiz: ANRUF,
    rueckruf: '0171 001',
    rueckruf_noetig: true,
  });
  const kanaele = await page.request.get(`/api/incidents/${einsatzId}/chat/channels`);
  expect(kanaele.ok(), await kanaele.text()).toBe(true);
  const [kanal] = (await kanaele.json()) as { id: number }[];
  await saee(`chat/channels/${kanal.id}/messages`, {
    inhalt: 'Sind am Deich, Lage ruhig',
    anhang_ids: [],
  });

  // Gemessen wird der Alltag: ohne „Aufgenommen in …“ und ohne die Frage nach dem Rufnamen.
  for (const konto of Object.values(konten)) {
    await benachrichtigungenQuittieren(konto);
    await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
    const rufname = await page.request.put('/api/user-settings/etb_standard_rufname', {
      data: { wert: JSON.stringify(E2E_STANDARD_RUFNAME) },
    });
    expect(rufname.ok(), await rufname.text()).toBe(true);
  }
  return { einsatzId, konten, raum, uhs, tier, person, schaden, einheit, bericht };
}

/**
 * Füllt die Listen, die `saeLage` leer lässt, je mit einem Eintrag. Läuft direkt nach `saeLage`: Die
 * Sitzung steht dann auf einem Konto der Einsatzleitung.
 */
export async function saeListen(page: Page, { einsatzId, einheit }: Lage) {
  const basis = `/api/incidents/${einsatzId}`;
  const sende = async (pfad: string, data: unknown) => {
    const antwort = await page.request.post(`${basis}/${pfad}`, { data });
    expect(antwort.ok(), `${pfad}: ${antwort.status()} ${await antwort.text()}`).toBe(true);
    return ((await antwort.json()) as { id: number }).id;
  };
  await sende('material', { adhoc: { bezeichnung: 'Wolldecke' }, menge: 5, art: 'verbrauchsgut' });
  // Eine Marke für den Überblick.
  await sende('reminders', {
    titel: 'Lagemeldung an die Leitstelle',
    faellig_at: new Date(Date.now() + 3_600_000).toISOString().slice(0, 16).replace('T', ' '),
  });
  await sende('personnel', { adhoc: { name: 'Mustermann, Max' } });
  await sende('vehicles', {
    adhoc: { funkrufname: 'Rotkreuz Musterstadt 1/83-1', kennzeichen: 'MU-RK 831' },
  });
  await sende('care/positions', {
    bezeichnung: 'Gesamtschule',
    art: 'notunterkunft',
    kapazitaet_personen: 80,
  });
  await sende('evacuation/districts', {
    bezeichnung: 'Uferstraße 12–40',
    plan_personen: 640,
    plan_erhebung: 'geschaetzt',
  });
  const stunde = 3_600_000;
  const fenster = await sende('catering/time-slots', {
    bezeichnung: 'Mittag Deich',
    von_at: new Date(Date.now() - stunde).toISOString(),
    bis_at: new Date(Date.now() + stunde).toISOString(),
    bedarf_kraefte: 30,
    bedarf_betreute: 10,
    sonderkost: {},
  });
  await sende(`catering/time-slots/${fenster}/distributions`, { menge: 20, sonderkost: {} });
  await sende('resource-requests', {
    art: 'Sandsäcke',
    anzahl: 2000,
    adressat_kategorie: 'leitstelle',
  });
  await sende('reliefs', { einheit_id: einheit, rhythmus_minuten: 360 });
  await sende('orders', { vorlage: 'befehl_lad', titel: 'Befehl an Abschnitt Unterstadt' });
  // Was die Vorgabe der Liste verbirgt: Wo eine Zeile das sagt, steht sie über dem ersten Eintrag.
  const befehl = await sende('orders', {
    vorlage: 'befehl_lad',
    titel: 'Befehl an Abschnitt Oberstadt',
    abschnitte: [{ schluessel: 'auftrag', text: 'Deich sichern' }],
  });
  await sende(`orders/${befehl}/release`, {});
  await sende('animals', { spezies: 'katze', rufname: 'Minka', status: 'vermisst' });
  const uebergeben = await sende('damages', {
    typ: 'sachschaden',
    ausmass: 'gering',
    ort: 'Hafen 3',
  });
  await sende(`damages/${uebergeben}/hand-over`, { uebergeben_an: 'Bauhof' });
  await sende('zones', {
    typ: 'gefahrengebiet',
    geometrie_typ: 'Polygon',
    geometrie: JSON.stringify({
      type: 'Polygon',
      coordinates: [
        [
          [10.0, 50.0],
          [10.01, 50.0],
          [10.01, 50.01],
          [10.0, 50.0],
        ],
      ],
    }),
    label: 'Unterstadt',
  });
  const gebiete = await page.request.get(`${basis}/hazard-areas`);
  const [gebiet] = (await gebiete.json()) as { id: number }[];
  const wertung = await page.request.put(`${basis}/hazard-areas/${gebiet.id}/matrix/rating`, {
    data: {
      gefahrentyp: 'ertrinken',
      schutzobjekt: 'menschen',
      warnstufe: 'hoch',
      beschreibung: null,
      gemeldet_von: null,
    },
  });
  expect(wertung.ok(), `rating: ${wertung.status()} ${await wertung.text()}`).toBe(true);
  const dokument = await page.request.post(`${basis}/documents`, {
    multipart: {
      datei: { name: 'deichplan.txt', mimeType: 'text/plain', buffer: Buffer.from('Deichplan') },
      titel: 'Deichplan Musterstadt',
      kategorie: 'sonstiges',
    },
  });
  expect(dokument.ok(), `documents: ${dokument.status()} ${await dokument.text()}`).toBe(true);
}

/** Wartet, bis die Seite ihre Daten zeigt: Der leere Rahmen läuft nirgends über. */
export async function seiteSteht(page: Page, { anker }: Seite, oberflaeche: Oberflaeche) {
  await expect(page.locator('[data-lfh="ll-rahmen-kopf"]')).toHaveCount(
    oberflaeche === 'neu' ? 1 : 0,
  );
  // Am Handy deckt in der neuen Oberfläche eine offene Akte die Seite samt `h1` ab.
  await expect(page.getByRole('main').getByRole('heading').first()).toBeAttached();
  if (anker) {
    // Der letzte Eintrag des Pfads trägt denselben Namen und ist verborgen.
    const text = page.getByRole('main').getByText(anker).filter({ visible: true });
    await expect(text.first()).toBeVisible();
  }
  await expect(page.locator('main :is(.ant-skeleton, .ant-spin-spinning)')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}
