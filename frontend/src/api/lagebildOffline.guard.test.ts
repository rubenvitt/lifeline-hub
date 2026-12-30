import { describe, expect, it } from 'vitest';
import { QueryClient, dehydrate, hydrate, onlineManager } from '@tanstack/react-query';
import {
  EINSATZ_KEYS,
  GLOBAL_KEYS,
  LAGEBILD_OFFLINE,
  einsatzKeys,
  istLagebildOfflineKey,
} from './queryKeys';
import { lagebildDehydrierOptionen, lagebildSperren } from '../offline/lagebildFilter';
import { HOECHSTLIEGEZEIT_MS } from '../offline/lagebildStart';

// Guard auf die Allowlist des Lagebilds (LFH-723, design.md D3): was nicht gelistet ist,
// landet NIE auf der Platte — auch dann nicht, wenn es im Tab geladen war. Geprüft wird
// gegen JEDEN verwalteten Prefix der Registry, damit ein neuer Prefix nicht still
// mitgeschrieben wird (er erscheint dann nicht in der Erwartung und färbt den Test rot).

/** Die erwartete Menge, als LITERALE gegen die Registry-Konstanten — sonst prüfte die
 *  Allowlist sich selbst. */
const ERWARTET_EINSATZ = new Set([
  'einsatz',
  'einsatz-modul-freigaben',
  'einsatz-einstellungen',
  'einsatz-modul-zaehler',
  'etb',
  'einsatz-einheiten',
  'einsatz-personal',
  'einsatz-fahrzeuge',
  'einsatz-material',
  'einsatz-abschnitte',
  'einsatz-auftraege',
  'einsatz-kraefte-zeitachse',
  'einsatz-befehle',
  'einsatz-personen',
  // Auswahl ohne Freitexte (LFH-940, D8): Personensuche der Palette ohne Netz.
  'einsatz-personen-auswahl',
  // Vorschläge zum Rettungsmittel (LLH-1332, design.md D4): Verbleib ohne Netz mit Eigentransport.
  // Funkrufnamen und fremde Rettungsmittel, gebundene Geräte nur aus den eigenen Personen.
  'einsatz-personen-transportmittel',
  // Krankenhäuser als Ziel des Transports (LLH-2551): Bezeichnung, Ort, Fachrichtungen, keine
  // Rufnummer.
  'einsatz-personen-krankenhaeuser',
  'einsatz-uhs',
  'einsatz-zonen',
  'einsatz-freie-zeichen',
  'gefahrengebiete',
  'einsatz-schaeden',
  'einsatz-schaden-marker',
  // Tiermarker der Lagekarte (LLH-2492): Art, Status, Koordinate; die Liste `einsatz-tiere` bleibt
  // draußen (Halterkontakt, Kennzeichnung).
  'einsatz-tier-marker',
  'einsatz-lagemeldungen',
  'einsatz-fuehrungskraefte',
  // Eigene Führungsstelle (LLH-2492, Entscheidung Ruben 05.12.2026, LLH-2315): Funkplan,
  // Kommunikationsplan und Lagekarte brauchen sie ohne Netz; gekürzt ohne Adresse, Verbindungen
  // und Vermerke (`offline/lagebildKuerzung.ts`).
  'einsatz-fuehrungsstelle',
  // Mitglieder (LLH-2492, LLH-2315): die Besetzung in Kommunikationsplan, Organigramm und Skizze
  // lebt davon; gekürzt ohne Benutzernamen.
  'einsatz-mitglieder',
  'einsatz-betreuung',
  // Liste der Bereitstellungsräume mit Belegung (LLH-1318, Entscheidung Ruben 01.11.2026):
  // ungekürzt wie die Betreuungsstellen; Verlauf und Dialogdaten bleiben draußen.
  'einsatz-br',
  // Seite eines Raums (LLH-2492, Entscheidung Ruben 05.12.2026, LLH-2315, lockert LLH-1318):
  // ungekürzt wie die Liste; ohne sie öffnet sich nach dem Neuladen ohne Netz kein Raum.
  'einsatz-br-detail',
  // Eigenes Modul seit LLH-1034: Räumungsstand gehört zum Lagebild ohne Netz.
  'einsatz-evakuierung',
  'einsatz-karten-ansicht',
  'einsatz-kartenbilder',
  // Fremdebenen der Lagekarte (LLH-2099): Liste und normiertes GeoJSON je Ebene.
  'einsatz-fremdebenen',
  'einsatz-fremdebene-daten',
  'einsatz-lage-snapshot',
  // Verlauf der eigenen Benachrichtigungen (LLH-1422): lesbar ohne Netz, „Alle gelesen“ wird
  // vorgemerkt. Die Detailzeile trägt nur Retain-Spalten (Nummern, Labels), keine Freitexte.
  'einsatz-benachrichtigung-verlauf',
  // Offene Alarme und wer sie hat: Ohne Netz stünde sonst nach einem Neuladen kein Alarm mehr da.
  'einsatz-alarme',
  'einsatz-uebernahmen',
  // Ohne Personenbezug (LLH-2315, Paket A / LLH-2491): Sachtext, externe Daten, Einheiten und Zeiten.
  // Gefahrenmatrix: Bewertung je Gebiet, nur Sachtext.
  'gefahrenmatrix',
  // Pegel samt Vorhersage und Verlauf, Wetter: extern, mit Mess- bzw. Abrufzeit und „veraltet“.
  'einsatz-pegel',
  'einsatz-wetter',
  // Ablösung und Schichtplan: Einheiten und Zeiten; die Druckansicht hat einen eigenen Prefix.
  'einsatz-abloesungen',
  // Verpflegung: die Ausgabe ist vormerkbar, also muss es etwas zum Zählen geben.
  'einsatz-verpflegung',
  // Sprechgruppen des Einsatzes: Funkplan und Fernmeldeskizze ohne Netz.
  'einsatz-sprechgruppen',
  // Lagebesprechung, Stand und Verlauf (löst LLH-1111 ab): lesbar, vorgemerkt wird nichts.
  'einsatz-lagebesprechung',
]);
const ERWARTET_GLOBAL = new Set([
  'einsaetze',
  'karte-config',
  'organisation',
  'fahrzeug-status',
  'benutzer-einstellungen',
  // PZC-Listen (LLH-2550): Fachdaten ohne Personenbezug; der Transport merkt ohne Netz mit Code vor.
  'pzc-listen',
]);

function geschriebeneKeys(qc: QueryClient): unknown[][] {
  return dehydrate(qc, lagebildDehydrierOptionen(qc)).queries.map((q) => q.queryKey as unknown[]);
}

describe('istLagebildOfflineKey', () => {
  it('nimmt gelistete Einsatz-Keys samt Sub-Keys', () => {
    expect(istLagebildOfflineKey(einsatzKeys.etbListe(7, {}))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.personen(7))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.einsatz(7))).toBe(true);
  });

  it('nimmt vom ETB nur die festen Ansichten (LFH-939, design.md D4)', () => {
    // Fest: ohne Filter, je Typ, feste Ausschnitte (Überblick, Lage-Dashboard), Lesemarke.
    expect(istLagebildOfflineKey(einsatzKeys.etbListe(7, {}))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.etbListe(7, { typ: 'meldung' }))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.etbListe(7, { typ: 'entscheidung', limit: 50 }))).toBe(
      true,
    );
    expect(istLagebildOfflineKey(einsatzKeys.etbListe(7, { limit: 30 }))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.etbZaehler(7, {}))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.etbZaehler(7, { typ: 'lage' }))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.etbLesemarke(7))).toBe(true);
    // Die Vorgabe der Seite blendet Systemeinträge aus (kwc2yszv D6): ihr Ausschluss ist ein
    // Schalter, keine freie Eingabe, und die Vorgabe-Ansicht muss ohne Netz lesbar bleiben.
    expect(istLagebildOfflineKey(einsatzKeys.etbListe(7, { ohne_system: true }))).toBe(true);
    expect(
      istLagebildOfflineKey(einsatzKeys.etbListe(7, { typ: 'meldung', ohne_system: true })),
    ).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.etbZaehler(7, { ohne_system: true }))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.etbListe(7, { ohne_system: true, q: 'x' }))).toBe(
      false,
    );
    // Frei: jede Eingabe der Person, auch im Zähler.
    expect(istLagebildOfflineKey(einsatzKeys.etbListe(7, { q: 'x' }))).toBe(false);
    expect(istLagebildOfflineKey(einsatzKeys.etbListe(7, { typ: 'meldung', q: 'x' }))).toBe(false);
    expect(istLagebildOfflineKey(einsatzKeys.etbListe(7, { von: '2026-10-01' }))).toBe(false);
    expect(istLagebildOfflineKey(einsatzKeys.etbListe(7, { einheit_id: 3 }))).toBe(false);
    expect(istLagebildOfflineKey(einsatzKeys.etbListe(7, { before_lfd_nr: 5, limit: 1 }))).toBe(
      false,
    );
    expect(istLagebildOfflineKey(einsatzKeys.etbListe(7, { limit: 100, bezug: 'x' }))).toBe(false);
    expect(istLagebildOfflineKey(einsatzKeys.etbListe(7, { lageentwicklung: 4 }))).toBe(false);
    expect(istLagebildOfflineKey(einsatzKeys.etbZaehler(7, { q: 'x' }))).toBe(false);
    // Ein unbekannter Sub-Key fällt heraus (Positivliste).
    expect(istLagebildOfflineKey(['etb', 7, 'neu'])).toBe(false);
  });

  it('nimmt von den Meldungen die festen Ansichten (LLH-2492)', () => {
    expect(istLagebildOfflineKey(einsatzKeys.meldungenPhase(7, 'offen', 'alle'))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.meldungenPhase(7, 'offen', 'intern'))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.meldungenPhase(7, 'offen', 'extern'))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.meldungKennzahlen(7, 'alle'))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.meldungenBestaetigungUeberfaellig(7, 'alle'))).toBe(
      true,
    );
    expect(istLagebildOfflineKey(einsatzKeys.meldungenRueckmeldungen(7))).toBe(true);
    // Seiten der abgeschlossenen, Einzelabruf und Vollliste bleiben draußen.
    expect(istLagebildOfflineKey(einsatzKeys.meldungenPhase(7, 'abgeschlossen', 'alle'))).toBe(
      false,
    );
    expect(istLagebildOfflineKey(einsatzKeys.meldungEinzeln(7, 3))).toBe(false);
    expect(istLagebildOfflineKey(einsatzKeys.meldungen(7))).toBe(false);
    expect(istLagebildOfflineKey(['einsatz-meldungen', 7, 'andere'])).toBe(false);
  });

  it('nimmt vom Fernmeldewesen Kommunikationsplan und Skizze (LFH-848, LLH-2315)', () => {
    expect(istLagebildOfflineKey(einsatzKeys.fernmeldewesenKommunikationsplan(7))).toBe(true);
    // Die Fernmeldeskizze (LFH-893) ist seit LLH-2315 lesbar; bearbeitet wird sie nur mit Server.
    expect(istLagebildOfflineKey(einsatzKeys.fernmeldewesenSkizze(7))).toBe(true);
    expect(istLagebildOfflineKey(['einsatz-fernmeldewesen', 7])).toBe(false);
    expect(istLagebildOfflineKey(['einsatz-fernmeldewesen', 7, 'neu'])).toBe(false);
  });

  it('nimmt vom Fernmeldewesen die Fassungen, Liste und Dokument (LLH-2606)', () => {
    expect(istLagebildOfflineKey(einsatzKeys.fernmeldewesenFassungen(7))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.fernmeldewesenFassung(7, 3))).toBe(true);
  });

  it('nimmt von den Erinnerungen nur die offenen und die Kennzahlen (LLH-2315)', () => {
    expect(istLagebildOfflineKey(einsatzKeys.erinnerungenPhase(7, 'offen'))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.erinnerungKennzahlen(7))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.erinnerungenPhase(7, 'abgeschlossen'))).toBe(false);
    // Ein tieferer Key zählt nach Stelle 2 (Muster Rückmeldungen, Review Focus 1 des Plans).
    expect(istLagebildOfflineKey(['einsatz-erinnerungen', 7, 'offen', 'x'])).toBe(true);
    expect(istLagebildOfflineKey(['einsatz-erinnerungen', 7, 'abgeschlossen', 'x'])).toBe(false);
    expect(istLagebildOfflineKey(einsatzKeys.erinnerungen(7))).toBe(false);
  });

  it('nimmt Ablösung und Schichtplan, nicht die Druckansicht (LLH-2315)', () => {
    expect(istLagebildOfflineKey(einsatzKeys.abloesungListe(7, 'laufend'))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.schichtplan(7))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.schichtplanWechsel(7, 3))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.schichtplanDruck(7))).toBe(false);
  });

  it('nimmt Pegel samt Vorhersage und Verlauf, Wetter und Gefahrenmatrix (LLH-2315)', () => {
    expect(istLagebildOfflineKey(einsatzKeys.pegelVorhersage(7, 2))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.pegelVerlauf(7))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.wetter(7))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.gefahrenmatrix(7, 4))).toBe(true);
  });

  // Gehört zu LLH-2494 (Anruf vormerken): bis dahin bleibt das ganze Modul draußen.
  it('nimmt unter dem alten Stab-Prefix nichts offline (LLH-1180, i6k6mzed)', () => {
    expect(istLagebildOfflineKey(['einsatz-stab', 7, 'kommunikationsplan'])).toBe(false);
    expect(istLagebildOfflineKey(['einsatz-stab', 7])).toBe(false);
  });

  it('nimmt den Verlauf der Benachrichtigungen offline (LLH-1422)', () => {
    expect(istLagebildOfflineKey(einsatzKeys.benachrichtigungVerlauf(7))).toBe(true);
  });

  it('nimmt von den Bereitstellungsräumen Liste und Seite eines Raums (LLH-1318, gelockert LLH-2492)', () => {
    expect(istLagebildOfflineKey(einsatzKeys.br(7))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.brDetail(7, 3))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.brVerlauf(7, 3))).toBe(false);
    expect(istLagebildOfflineKey(einsatzKeys.brErwartet(7, 3))).toBe(false);
    expect(istLagebildOfflineKey(einsatzKeys.brStammTreffer(7, 3, 'hlf'))).toBe(false);
  });

  // Ausdrücklich draußen (LLH-1492, design.md D13): die Anträge sind ein Stand des Servers dieser
  // Instanz. Ohne Verbindung zu ihr trägt die Warteschlange das Erfasste; ein alter Antragsstand
  // von der Platte zeigte „ausstehend“, was längst übernommen oder abgelehnt ist.
  it('nimmt die Anträge am Spiegel nicht offline (LLH-1492)', () => {
    expect(istLagebildOfflineKey(einsatzKeys.antraege(7))).toBe(false);
    expect(ERWARTET_EINSATZ.has('einsatz-antraege')).toBe(false);
  });

  // Ausdrücklich draußen (LLH-2112): Vorschläge sind unverifiziert und laufen nach 12 h ab; ohne
  // Netz ließe sich keiner übernehmen oder verwerfen.
  it('nimmt die Vorschläge des Maschinen-Eingangs nicht offline (LLH-2112)', () => {
    expect(istLagebildOfflineKey(einsatzKeys.meldungVorschlaege(7))).toBe(false);
    expect(ERWARTET_EINSATZ.has('einsatz-meldung-vorschlaege')).toBe(false);
  });

  it('nimmt die Tiermarker offline, die Tierliste nicht (LLH-2492)', () => {
    expect(istLagebildOfflineKey(einsatzKeys.tierMarker(7))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.tiere(7))).toBe(false);
  });

  it('nimmt die Lagebesprechung samt Verlauf offline (LLH-2315, löst LLH-1111 ab)', () => {
    expect(istLagebildOfflineKey(einsatzKeys.lagebesprechung(7))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.lagebesprechungen(7))).toBe(true);
  });

  it('verlangt an Stelle 1 eine Einsatz-ID', () => {
    expect(istLagebildOfflineKey(['etb'])).toBe(false);
    expect(istLagebildOfflineKey(['etb', 'x'])).toBe(false);
  });

  it('nimmt die gelisteten globalen Keys', () => {
    expect(istLagebildOfflineKey(['karte-config'])).toBe(true);
    expect(istLagebildOfflineKey(['fahrzeug-status'])).toBe(true);
    expect(istLagebildOfflineKey(['benutzer'])).toBe(false);
  });

  it('führt die Allowlist mit den Werten der Registry', () => {
    expect(new Set(LAGEBILD_OFFLINE.einsatz)).toEqual(ERWARTET_EINSATZ);
    expect(new Set(LAGEBILD_OFFLINE.global)).toEqual(ERWARTET_GLOBAL);
  });
});

describe('Guard: nur die Allowlist erreicht die Platte', () => {
  it('schreibt aus einem Cache mit JEDEM verwalteten Prefix genau die Allowlist', () => {
    const qc = new QueryClient();
    for (const prefix of Object.values(EINSATZ_KEYS)) qc.setQueryData([prefix, 7], { x: 1 });
    qc.setQueryData(['einsatz-meldungen', 7, 'rueckmeldungen'], { x: 1 });
    qc.setQueryData(['einsatz-erinnerungen', 7, 'offen'], { x: 1 });
    qc.setQueryData(['einsatz-erinnerungen', 7, 'abgeschlossen'], { x: 1 });
    qc.setQueryData(['einsatz-erinnerungen', 7, 'kennzahlen'], { x: 1 });
    qc.setQueryData(['einsatz-fernmeldewesen', 7, 'skizze'], { x: 1 });
    qc.setQueryData(['einsatz-fernmeldewesen', 7, 'kommunikationsplan'], { x: 1 });
    qc.setQueryData(['einsatz-fernmeldewesen', 7, 'fassungen'], []);
    for (const prefix of Object.values(GLOBAL_KEYS)) qc.setQueryData([prefix], { x: 1 });

    const geschrieben = geschriebeneKeys(qc);
    const einsatzPrefixe = new Set(
      geschrieben.filter((k) => typeof k[1] === 'number' && k.length === 2).map((k) => k[0]),
    );
    const globalPrefixe = new Set(geschrieben.filter((k) => k.length === 1).map((k) => k[0]));
    expect(einsatzPrefixe).toEqual(ERWARTET_EINSATZ);
    expect(globalPrefixe).toEqual(ERWARTET_GLOBAL);
    // Von den Meldungen genau der Rückmeldungs-Key, nicht die Liste.
    expect(geschrieben.filter((k) => k[0] === 'einsatz-meldungen')).toEqual([
      ['einsatz-meldungen', 7, 'rueckmeldungen'],
    ]);
    // Von den Erinnerungen nur offen und Kennzahlen (LLH-2315), nie die abgeschlossenen.
    expect(
      geschrieben
        .filter((k) => k[0] === 'einsatz-erinnerungen')
        .map((k) => k[2])
        .sort(),
    ).toEqual(['kennzahlen', 'offen']);
    // Vom Fernmeldewesen Kommunikationsplan, Skizze und Fassungen, nicht der bloße Prefix.
    expect(
      geschrieben
        .filter((k) => k[0] === 'einsatz-fernmeldewesen')
        .map((k) => k[2])
        .sort(),
    ).toEqual(['fassungen', 'kommunikationsplan', 'skizze']);
  });

  it('schreibt keine Fehler- und keine Ladezustände', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await qc
      .fetchQuery({
        queryKey: einsatzKeys.personen(7),
        queryFn: () => Promise.reject(new Error('weg')),
      })
      .catch(() => {});
    void qc.prefetchQuery({
      queryKey: einsatzKeys.einsatz(7),
      queryFn: () => new Promise(() => {}),
    });
    expect(geschriebeneKeys(qc)).toEqual([]);
  });
});

describe('Guard: die Module ohne Personenbezug überstehen ein hydrate ohne Server (LLH-2315)', () => {
  // Der Weg des Feldes in klein: was der Persister schreibt, kommt in einem frischen Client an.
  it.each([
    ['Gefahrenmatrix', einsatzKeys.gefahrenmatrix(7, 4)],
    ['Pegel', einsatzKeys.pegel(7)],
    ['Pegelverlauf', einsatzKeys.pegelVerlauf(7)],
    ['Pegelvorhersage', einsatzKeys.pegelVorhersage(7, 2)],
    ['Wetter', einsatzKeys.wetter(7)],
    ['Ablösungen', einsatzKeys.abloesungListe(7, 'laufend')],
    ['Schichtplan', einsatzKeys.schichtplan(7)],
    ['Verpflegung', einsatzKeys.verpflegung(7)],
    ['Fernmeldeskizze', einsatzKeys.fernmeldewesenSkizze(7)],
    ['Sprechgruppen', einsatzKeys.sprechgruppen(7)],
    ['Lagebesprechung', einsatzKeys.lagebesprechung(7)],
    ['Lagebesprechungen', einsatzKeys.lagebesprechungen(7)],
    ['offene Erinnerungen', einsatzKeys.erinnerungenPhase(7, 'offen')],
    ['Kennzahlen der Erinnerungen', einsatzKeys.erinnerungKennzahlen(7)],
  ] as const)('%s', (_name, key) => {
    const qc = new QueryClient();
    const daten = { stand: 'vorgehalten' };
    qc.setQueryData(key, daten);
    const neu = new QueryClient();
    hydrate(neu, dehydrate(qc, lagebildDehydrierOptionen(qc)));
    expect(neu.getQueryData(key)).toEqual(daten);
  });
});

describe('Guard: ein Fehler MIT Daten ist ein Stand', () => {
  // Fällt der Server im laufenden Tab weg, behalten die Queries nach dem Fehler ihren letzten
  // guten Stand. Der muss auf der Platte bleiben, sonst fände das Neuladen ohne Netz nichts.
  it('schreibt eine gescheiterte Aktualisierung mit ihrem letzten Stand', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(einsatzKeys.personen(7), [{ id: 1 }]);
    await qc
      .fetchQuery({
        queryKey: einsatzKeys.personen(7),
        queryFn: () => Promise.reject(new Error('Leitung weg')),
        staleTime: 0,
      })
      .catch(() => {});
    expect(qc.getQueryState(einsatzKeys.personen(7))?.status).toBe('error');
    expect(geschriebeneKeys(qc)).toEqual([einsatzKeys.personen(7)]);
  });
});

describe('Guard: keine Mutationen auf der Platte (Review LFH-723, Befund 1)', () => {
  // Ohne eigene Regel nähme `dehydrate` jede PAUSIERTE Mutation samt `variables` mit — ohne
  // Netz pausiert jede mit networkMode 'online' (TanStacks Vorgabe; `erzeugeQueryClient` setzt
  // seit LLH-1950 'always', eine Mutation darf 'online' aber ausdrücklich wählen).
  it('schreibt eine ohne Netz pausierte Mutation nicht', async () => {
    const qc = new QueryClient();
    onlineManager.setOnline(false);
    try {
      void qc
        .getMutationCache()
        .build(qc, { mutationFn: async (v: { nachricht: string }) => v })
        .execute({ nachricht: 'Chat-Text mit Namen' })
        .catch(() => {});
      await new Promise((r) => setTimeout(r, 0));
      expect(qc.getMutationCache().getAll()[0]?.state.isPaused).toBe(true);
      expect(dehydrate(qc, lagebildDehydrierOptionen(qc)).mutations).toEqual([]);
    } finally {
      onlineManager.setOnline(true);
    }
  });
});

describe('Guard: jeder Einzelstand hat die Höchstliegezeit (Review LFH-723, Befund 3)', () => {
  // `bestaetigtAt` gilt je Benutzer. Ein Einsatz, den niemand mehr öffnet, trüge sonst seinen
  // alten Stand unbegrenzt weiter, solange die Person anderswo arbeitet.
  it('schreibt einen Stand nicht, dessen letzter Abruf älter als 24 h ist', () => {
    const qc = new QueryClient();
    qc.setQueryData(einsatzKeys.personen(7), [], {
      updatedAt: Date.now() - HOECHSTLIEGEZEIT_MS - 1,
    });
    qc.setQueryData(einsatzKeys.personen(8), [], { updatedAt: Date.now() - 60_000 });
    expect(geschriebeneKeys(qc)).toEqual([einsatzKeys.personen(8)]);
  });
});

describe('Sperrmarke nach Rechteentzug (design.md D6)', () => {
  it('hält einen gesperrten Einsatz ganz von der Platte fern, andere Einsätze nicht', () => {
    const qc = new QueryClient();
    qc.setQueryData(einsatzKeys.personen(7), []);
    qc.setQueryData(einsatzKeys.einsatz(7), { id: 7 });
    qc.setQueryData(einsatzKeys.personen(8), []);
    lagebildSperren(qc, einsatzKeys.einsatz(7), 'einsatz');
    expect(geschriebeneKeys(qc)).toEqual([einsatzKeys.personen(8)]);
  });

  it('hält bei einem gesperrten Modul nur dessen Prefix im Einsatz fern', () => {
    const qc = new QueryClient();
    qc.setQueryData(einsatzKeys.personen(7), []);
    qc.setQueryData(einsatzKeys.einheiten(7), []);
    lagebildSperren(qc, einsatzKeys.personen(7), 'prefix');
    expect(geschriebeneKeys(qc)).toEqual([einsatzKeys.einheiten(7)]);
  });
});

describe('Informationstelefon ohne Netz (LLH-2494)', () => {
  it('hält die Zählung vor, nicht Liste und einzelne Anrufe', () => {
    expect(istLagebildOfflineKey(einsatzKeys.infotelefonZaehler(7))).toBe(true);
    expect(istLagebildOfflineKey(einsatzKeys.infotelefonListe(7, 'alle'))).toBe(false);
    expect(istLagebildOfflineKey(einsatzKeys.infotelefonAnruf(7, 1))).toBe(false);
    expect(istLagebildOfflineKey(einsatzKeys.infotelefon(7))).toBe(false);
  });
});
