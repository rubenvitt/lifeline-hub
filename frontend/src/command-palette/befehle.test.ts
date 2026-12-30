import { describe, it, expect, vi } from 'vitest';
import {
  baueBefehle,
  SCHNELLAKTION_IDS,
  kuerzelFuerTastaturAktion,
  tastaturAktionFuerEreignis,
  TASTATUR_AKTIONEN,
  TASTATUR_AKTION_REIHENFOLGE,
} from './befehle';
import { filtereBefehle, ordneTreffer } from './fuzzy';
import { modulRegistry } from '../einsatz/modulRegistry';
import { sprungmarken } from '../einsatz/sprungmarken';
import { GRUPPEN_REIHENFOLGE } from './typen';
import type { BefehlKontext } from './typen';
import type { BenutzerAnzeige, EinsatzAnzeige, Koordinatenformat } from '../api/types';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../test/fixtures';

const fuehrungskraft = benutzerFixture({ anzeigename: 'EL', org_rolle: 'fuehrungskraft' });
const sichter: BenutzerAnzeige = { ...fuehrungskraft, id: 2, org_rolle: 'keine' };
const admin: BenutzerAnzeige = { ...fuehrungskraft, id: 3, system_rolle: 'admin' };

function kontext(over: Partial<BefehlKontext> = {}): BefehlKontext {
  return {
    einsatzId: 5,
    benutzer: fuehrungskraft,
    einsaetze: [],
    freigaben: freigabenFixture(),
    darfSchreibenIn: () => true,
    navigate: vi.fn(),
    setThemeModus: vi.fn(),
    setDichte: vi.fn(),
    setHelligkeit: vi.fn(),
    setKoordinaten: vi.fn(),
    setZeitdarstellung: vi.fn(),
    abmelden: vi.fn(),
    ...over,
  };
}

describe('baueBefehle — Module', () => {
  it('listet fertige Module im Einsatz-Kontext und navigiert', () => {
    const k = kontext();
    const b = baueBefehle(k);
    const etb = b.find((x) => x.id === 'modul:etb');
    expect(etb).toBeDefined();
    etb!.ausfuehren();
    expect(k.navigate).toHaveBeenCalledWith('/einsaetze/5/etb');
  });
  it('trägt die Registry-Beschreibung als Nebenzeile jedes Modulbefehls (LFH-965)', () => {
    const b = baueBefehle(kontext());
    const module = b.filter((x) => x.id.startsWith('modul:'));
    expect(module.length).toBeGreaterThan(0);
    for (const befehl of module) {
      const m = modulRegistry.find((r) => `modul:${r.key}` === befehl.id)!;
      expect(befehl.nebenzeile, befehl.id).toBe(m.beschreibung);
    }
    expect(b.find((x) => x.id === 'modul:personen')?.nebenzeile).toBe(
      'Vermisste, Betroffene, Patienten',
    );
  });
  it('blendet Module ohne Einsatz-Kontext ganz aus', () => {
    const b = baueBefehle(kontext({ einsatzId: null }));
    expect(b.some((x) => x.gruppe === 'module')).toBe(false);
    expect(b.some((x) => x.gruppe === 'schnellaktionen')).toBe(false);
  });
  it('sperrt Module ohne Zugriff aus (Freigabe des Servers, z. B. Org-Vorgabe)', () => {
    const freigaben = freigabenFixture({ etb: { zugriff: false } });
    expect(baueBefehle(kontext()).some((x) => x.id === 'modul:etb')).toBe(true);
    expect(baueBefehle(kontext({ freigaben })).some((x) => x.id === 'modul:etb')).toBe(false);
  });
  it('versteckt unsichtbar geschaltete Module, auch wenn der Zugriff bleibt (Admin)', () => {
    const freigaben = freigabenFixture({ etb: { sichtbar: false, zugriff: true } });
    expect(
      baueBefehle(kontext({ benutzer: admin, freigaben })).some((x) => x.id === 'modul:etb'),
    ).toBe(false);
  });
  /** Unbekannt heißt nicht freigegeben (LFH-669): solange die Freigaben laden, kein Modul. */
  it('bietet ohne Freigaben kein Modul und keine Schnellaktion an', () => {
    const b = baueBefehle(kontext({ freigaben: undefined }));
    expect(b.some((x) => x.gruppe === 'module')).toBe(false);
    expect(b.some((x) => x.gruppe === 'schnellaktionen')).toBe(false);
    expect(b.some((x) => x.id === 'nav:einsaetze')).toBe(true);
  });
  it('bietet ein Modul ohne Eintrag in den Freigaben nicht an', () => {
    const freigaben = freigabenFixture();
    delete freigaben.etb;
    expect(baueBefehle(kontext({ freigaben })).some((x) => x.id === 'modul:etb')).toBe(false);
  });
});

describe('baueBefehle — Navigation/Berechtigung', () => {
  it('zeigt die Benutzerverwaltung nur für System-Admins', () => {
    expect(baueBefehle(kontext({ benutzer: admin })).some((x) => x.id === 'nav:benutzer')).toBe(
      true,
    );
    expect(
      baueBefehle(kontext({ benutzer: fuehrungskraft })).some((x) => x.id === 'nav:benutzer'),
    ).toBe(false);
  });
  // Topbar, Route und Palette teilen sich `darfVerwaltung`.
  it('zeigt Verwaltung und Stammdaten auch der Führungskraft', () => {
    const b = baueBefehle(kontext({ benutzer: fuehrungskraft }));
    expect(b.some((x) => x.id === 'nav:admin')).toBe(true);
    expect(b.some((x) => x.id === 'nav:stammdaten')).toBe(true);
    expect(b.some((x) => x.id === 'nav:planungen')).toBe(true);
  });
  it('verbirgt Verwaltung und Stammdaten vor Benutzern ohne Org-Rolle', () => {
    const b = baueBefehle(kontext({ benutzer: sichter }));
    expect(b.some((x) => x.id === 'nav:admin')).toBe(false);
    expect(b.some((x) => x.id === 'nav:stammdaten')).toBe(false);
    expect(b.some((x) => x.id === 'nav:planungen')).toBe(false);
  });
  it('bietet „Karte“ jedem Konto an, auch ohne Rolle und Einsatz (LLH-2574)', () => {
    const b = baueBefehle(kontext({ einsatzId: null, benutzer: sichter }));
    expect(b.find((x) => x.id === 'nav:karte')?.label).toBe('Karte');
  });
  /** Spec `sprungpalette`, „Die Hilfe steht in der Palette“. */
  it('führt „Hilfe“ als ersten Treffer zu „hilfe“, auch ohne Einsatz', () => {
    for (const k of [kontext(), kontext({ einsatzId: null, benutzer: sichter })]) {
      const b = baueBefehle(k);
      const treffer = ordneTreffer(filtereBefehle(b, 'hilfe'), 'hilfe');
      expect(treffer[0]?.id).toBe('nav:hilfe');
    }
    const k = kontext();
    baueBefehle(k)
      .find((x) => x.id === 'nav:hilfe')!
      .ausfuehren();
    expect(k.navigate).toHaveBeenCalledWith('/hilfe');
  });
  it('bietet immer Abmelden + Alle Einsätze', () => {
    const b = baueBefehle(kontext({ einsatzId: null, benutzer: sichter }));
    expect(b.some((x) => x.id === 'nav:abmelden')).toBe(true);
    expect(b.some((x) => x.id === 'nav:einsaetze')).toBe(true);
  });
});

const aktiverEinsatz = einsatzFixture({ id: 7, bezeichnung: 'Hochwasser Nord', stichwort: 'THW' });
const beendet: EinsatzAnzeige = {
  ...aktiverEinsatz,
  id: 8,
  bezeichnung: 'Altfall',
  status: 'abgeschlossen',
};

/** Spec `sprungpalette`, „Module sind über Synonyme auffindbar“ (y3zh5ymv D2). */
describe('baueBefehle — Synonyme der Module', () => {
  it.each([
    ['meldebild', 'modul:kraefteuebersicht'],
    ['stärke', 'modul:kraefteuebersicht'],
    ['kraefte', 'modul:kraefteuebersicht'],
    ['tagebuch', 'modul:etb'],
    ['bhp', 'modul:unfallhilfsstellen'],
    ['rtw', 'modul:fahrzeuge'],
  ])('„%s“ findet %s', (q, id) => {
    const treffer = ordneTreffer(filtereBefehle(baueBefehle(kontext()), q), q).map((x) => x.id);
    expect(treffer).toContain(id);
  });
  /** Spec `sprungpalette`, „Ein Treffer braucht Wortanfang oder Teilwort“, an der echten Liste. */
  it('stellt die Spec-Fälle an der echten Liste auf den ersten Platz', () => {
    const erster = (q: string) =>
      ordneTreffer(filtereBefehle(baueBefehle(kontext({ benutzer: admin })), q), q)[0]?.id;
    expect(erster('kraefte')).toBe('modul:kraefteuebersicht');
    // Szenario „Funk findet den Funkplan“: seit LLH-2601 öffnet das Modul den Kommunikationsplan,
    // den Funkplan öffnet die Marke, und sie steht vorn.
    expect(erster('funk')).toBe('ansicht:funkplan');
    expect(erster('hilfe')).toBe('nav:hilfe');
  });
  it('lässt „rtw“ an der echten Liste weder Lagekarte noch Zeichnen noch Benutzer treffen', () => {
    const treffer = filtereBefehle(baueBefehle(kontext({ benutzer: admin })), 'rtw').map(
      (x) => x.befehl.id,
    );
    expect(treffer).toContain('modul:fahrzeuge');
    for (const id of ['modul:lagekarte', 'aktion:lagekarte-gefahrengebiet', 'nav:benutzer']) {
      expect(treffer).not.toContain(id);
    }
  });
  it('zeigt ein Synonym nicht unter dem Modul', () => {
    const modul = baueBefehle(kontext()).find((x) => x.id === 'modul:kraefteuebersicht')!;
    expect(modul.nebenzeile).not.toMatch(/Meldebild/);
  });
});

describe('baueBefehle — Schnellaktionen', () => {
  /** Spec `sprungpalette`, „Schnellaktionen nach Nutzung geordnet“ (y3zh5ymv D5). */
  describe('Ordnung nach Nutzung', () => {
    const aktionen = (k: BefehlKontext) =>
      baueBefehle(k)
        .filter((x) => x.gruppe === 'schnellaktionen')
        .map((x) => x.id);

    it('stellt die häufigste Schnellaktion zuerst, bei Gleichstand gilt die feste Folge', () => {
      const ids = aktionen(
        kontext({
          schnellaktionZaehlung: {
            'aktion:infotelefon-anruf': 3,
            'aktion:tiere': 1,
            'aktion:etb': 1,
          },
        }),
      );
      expect(ids.slice(0, 4)).toEqual([
        'aktion:infotelefon-anruf',
        'aktion:etb',
        'aktion:tiere',
        'aktion:personen',
      ]);
    });

    it('zählt eine ausgeführte Schnellaktion, auch aus „Zuletzt ausgeführt“', () => {
      const zaehle = vi.fn();
      const b = baueBefehle(
        kontext({
          zaehleSchnellaktion: zaehle,
          merkeBefehl: vi.fn(),
          zuletztBefehlIds: ['aktion:etb'],
        }),
      );
      b.find((x) => x.id === 'aktion:personen')!.ausfuehren();
      expect(zaehle).toHaveBeenLastCalledWith('aktion:personen');
      b.find((x) => x.id === 'ausgefuehrt:aktion:etb')!.ausfuehren();
      expect(zaehle).toHaveBeenLastCalledWith('aktion:etb');
    });

    it('zählt keine andere Zeile', () => {
      const zaehle = vi.fn();
      const b = baueBefehle(kontext({ zaehleSchnellaktion: zaehle }));
      b.find((x) => x.id === 'modul:etb')!.ausfuehren();
      b.find((x) => x.id === 'nav:profil')!.ausfuehren();
      expect(zaehle).not.toHaveBeenCalled();
    });
  });

  it('verdrahtet die Schnellaktionen mit ?neu=1 für Berechtigte', () => {
    const k = kontext();
    const b = baueBefehle(k);
    const person = b.find((x) => x.id === 'aktion:personen');
    expect(person).toBeDefined();
    person!.ausfuehren();
    expect(k.navigate).toHaveBeenCalledWith('/einsaetze/5/personen?neu=1');
    // Ohne gezählte Ausführungen die feste Folge (Spec `sprungpalette`, „Schnellaktionen nach
    // Nutzung geordnet“).
    expect(b.map((x) => x.id).filter((id) => id.startsWith('aktion:'))).toEqual([
      'aktion:personen',
      'aktion:etb',
      'aktion:meldung-erfassen',
      'aktion:lagemeldung-erfassen',
      'aktion:auftrag-erteilen',
      'aktion:nachforderung-stellen',
      'aktion:fahrzeugstatus',
      'aktion:unfallhilfsstellen',
      'aktion:schaeden',
      'aktion:stab',
      'aktion:dokumente',
      'aktion:tiere',
      'aktion:bereitstellungsraeume',
      'aktion:einsatzabschnitte',
      'aktion:lagekarte-gefahrengebiet',
      'aktion:infotelefon-anruf',
    ]);
  });
  describe('Dialogzeile „Erinnerung anlegen“ (LLH-2312)', () => {
    const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)';

    it('öffnet den Dialog statt zu springen, zählt und steht hinter der festen Folge', () => {
      const oeffneDialog = vi.fn();
      const zaehle = vi.fn();
      const k = kontext({ oeffneDialog, zaehleSchnellaktion: zaehle });
      const b = baueBefehle(k);
      const zeile = b.find((x) => x.id === 'aktion:erinnerung-anlegen');
      expect(zeile).toMatchObject({
        gruppe: 'schnellaktionen',
        label: 'Erinnerung anlegen',
        kontext: 'Erinnerungen',
        kuerzel: 'Strg + Shift + E',
      });
      expect(zeile!.ziel).toBeUndefined();
      expect(zeile!.schlagworte).toEqual(expect.arrayContaining(['wecker', 'frist', 'termin']));
      zeile!.ausfuehren();
      expect(oeffneDialog).toHaveBeenCalledWith('erinnerung-anlegen');
      expect(zaehle).toHaveBeenCalledWith('aktion:erinnerung-anlegen');
      expect(k.navigate).not.toHaveBeenCalled();
      const ids = b.map((x) => x.id).filter((id) => id.startsWith('aktion:'));
      expect(ids[ids.length - 1]).toBe('aktion:erinnerung-anlegen');
    });

    it('zeigt am Mac ⌘⇧E', () => {
      const b = baueBefehle(kontext({ oeffneDialog: vi.fn(), userAgent: MAC }));
      expect(b.find((x) => x.id === 'aktion:erinnerung-anlegen')?.kuerzel).toBe('⌘ ⇧ E');
    });

    it('fehlt ohne Öffner, ohne Schreibrecht in den Erinnerungen und ohne Freigabe', () => {
      const id = 'aktion:erinnerung-anlegen';
      expect(baueBefehle(kontext()).some((x) => x.id === id)).toBe(false);
      expect(
        baueBefehle(
          kontext({ oeffneDialog: vi.fn(), darfSchreibenIn: (m) => m !== 'erinnerungen' }),
        ).some((x) => x.id === id),
      ).toBe(false);
      expect(
        baueBefehle(
          kontext({
            oeffneDialog: vi.fn(),
            freigaben: freigabenFixture({ erinnerungen: { zugriff: false } }),
          }),
        ).some((x) => x.id === id),
      ).toBe(false);
    });

    it('zählt mit: die Id gehört zu den Schnellaktionen', () => {
      expect(SCHNELLAKTION_IDS).toContain('aktion:erinnerung-anlegen');
    });
  });

  /**
   * Die Ziele stammen aus `routing/deeplinks.ts`: `/unfallhilfsstellen` und
   * `/bereitstellungsraeume` zeigen auf Seiten, die `?neu=1` nicht lesen, die Schnellaktion
   * braucht jeweils die Listenroute.
   */
  it('baut die Schnellaktions-Ziele über die Deeplink-Registry (UHS und BR auf die Listenroute)', () => {
    const k = kontext();
    const b = baueBefehle(k);
    for (const [id, ziel] of [
      ['aktion:personen', '/einsaetze/5/personen?neu=1'],
      ['aktion:etb', '/einsaetze/5/etb?neu=1'],
      ['aktion:meldung-erfassen', '/einsaetze/5/meldungen?neu=1'],
      ['aktion:lagemeldung-erfassen', '/einsaetze/5/lagemeldungen?neu=1'],
      ['aktion:auftrag-erteilen', '/einsaetze/5/auftraege?neu=1'],
      ['aktion:nachforderung-stellen', '/einsaetze/5/nachforderungen?neu=1'],
      ['aktion:fahrzeugstatus', '/einsaetze/5/fahrzeuge?ansicht=tableau'],
      ['aktion:unfallhilfsstellen', '/einsaetze/5/unfallhilfsstellen/liste?neu=1'],
      ['aktion:schaeden', '/einsaetze/5/schaeden?neu=1'],
      ['aktion:stab', '/einsaetze/5/lagebesprechung?neu=1'],
      ['aktion:dokumente', '/einsaetze/5/dokumente?neu=1'],
      ['aktion:tiere', '/einsaetze/5/tiere?neu=1'],
      ['aktion:bereitstellungsraeume', '/einsaetze/5/bereitstellungsraeume/liste?neu=1'],
      ['aktion:einsatzabschnitte', '/einsaetze/5/einsatzabschnitte?neu=1'],
      ['aktion:lagekarte-gefahrengebiet', '/einsaetze/5/lagekarte?zeichnen=gefahrengebiet'],
      ['aktion:infotelefon-anruf', '/einsaetze/5/infotelefon?neu=1'],
    ] as const) {
      b.find((x) => x.id === id)!.ausfuehren();
      expect(k.navigate).toHaveBeenCalledWith(ziel);
    }
  });
  /** Spec `sprungpalette`, „Meldung, Auftrag, Nachforderung und Fahrzeugstatus aus der Palette“. */
  it.each([
    ['aktion:meldung-erfassen', 'Meldung erfassen', 'meldungen'],
    ['aktion:lagemeldung-erfassen', 'Lagemeldung erfassen', 'lagemeldungen'],
    ['aktion:auftrag-erteilen', 'Auftrag erteilen', 'auftraege'],
    ['aktion:nachforderung-stellen', 'Nachforderung stellen', 'nachforderungen'],
    ['aktion:fahrzeugstatus', 'Fahrzeugstatus setzen', 'fahrzeuge'],
  ] as const)('führt „%s“ mit Beschriftung und Trägermodul', (id, label, modulKey) => {
    const m = modulRegistry.find((x) => x.key === modulKey)!;
    const zeile = baueBefehle(kontext()).find((x) => x.id === id)!;
    expect(zeile).toMatchObject({ label, kontext: m.label, icon: m.icon });
    const ohneTraeger = freigabenFixture({ [modulKey]: { zugriff: false } });
    expect(baueBefehle(kontext({ freigaben: ohneTraeger })).some((x) => x.id === id)).toBe(false);
  });
  it('verlangt für „Lagemeldung erfassen“ auch die Freigabe der Meldungen', () => {
    const freigaben = freigabenFixture({ meldungen: { zugriff: false } });
    const ids = baueBefehle(kontext({ freigaben })).map((x) => x.id);
    expect(ids).not.toContain('aktion:lagemeldung-erfassen');
    expect(ids).not.toContain('aktion:meldung-erfassen');
    expect(ids).toContain('modul:lagemeldungen');
  });
  it('findet die neuen Zeilen über ihre Wörter als ersten Treffer', () => {
    const b = baueBefehle(kontext());
    for (const [q, id] of [
      ['meldung erfassen', 'aktion:meldung-erfassen'],
      ['auftrag erteilen', 'aktion:auftrag-erteilen'],
      ['nachforderung stellen', 'aktion:nachforderung-stellen'],
      ['fahrzeugstatus', 'aktion:fahrzeugstatus'],
    ] as const) {
      expect(ordneTreffer(filtereBefehle(b, q), q)[0]?.id, q).toBe(id);
    }
  });
  /**
   * LFH-1055: Schnellaktionen tragen Icon und Namen des Trägermoduls, die Beschriftung heißt
   * Objekt + Verb. Wer die alte Beschriftung („Neuer ETB-Eintrag“) gewohnt ist, findet sie weiter.
   */
  it('zeigt Icon und Namen des Trägermoduls und heißt Objekt + Verb (LFH-1055)', () => {
    const b = baueBefehle(kontext());
    const etb = b.find((x) => x.id === 'aktion:etb')!;
    const modulEtb = b.find((x) => x.id === 'modul:etb')!;
    expect(etb.label).toBe('ETB-Eintrag schreiben');
    expect(etb.kontext).toBe(modulEtb.label);
    expect(etb.icon).toBe(modulEtb.icon);
    expect(b.find((x) => x.id === 'aktion:personen')!.label).toBe('Person erfassen');
    // Träger ist das eigene Modul Informationstelefon (i6k6mzed, design.md D3).
    const anruf = b.find((x) => x.id === 'aktion:infotelefon-anruf')!;
    const modulInfotelefon = b.find((x) => x.id === 'modul:infotelefon')!;
    expect(anruf.label).toBe('Anruf erfassen');
    expect(anruf.kontext).toBe('Informationstelefon');
    expect(anruf.icon).toBe(modulInfotelefon.icon);
  });
  it('führt „Anruf erfassen“ nur mit Schreibrecht und freiem Informationstelefon', () => {
    const hat = (k: BefehlKontext) =>
      baueBefehle(k).some((x) => x.id === 'aktion:infotelefon-anruf');
    expect(hat(kontext())).toBe(true);
    expect(hat(kontext({ darfSchreibenIn: () => false }))).toBe(false);
    expect(hat(kontext({ freigaben: freigabenFixture({ infotelefon: { zugriff: false } }) }))).toBe(
      false,
    );
    expect(
      hat(kontext({ freigaben: freigabenFixture({ infotelefon: { sichtbar: false } }) })),
    ).toBe(false);
    const q = 'bürgertelefon anruf';
    expect(ordneTreffer(filtereBefehle(baueBefehle(kontext()), q), q)[0]?.id).toBe(
      'aktion:infotelefon-anruf',
    );
  });
  it.each([
    ['neuer etb', 'aktion:etb'],
    ['neue person', 'aktion:personen'],
    ['neue unfallhilfsstelle', 'aktion:unfallhilfsstellen'],
    ['neuen schaden', 'aktion:schaeden'],
    ['neues tier', 'aktion:tiere'],
    ['neuen bereitstellungsraum', 'aktion:bereitstellungsraeume'],
    ['neuen einsatzabschnitt', 'aktion:einsatzabschnitte'],
  ])(
    'die alte Beschriftung „%s“ findet die Schnellaktion als ersten Treffer (LFH-1055)',
    (q, id) => {
      const b = baueBefehle(kontext());
      expect(ordneTreffer(filtereBefehle(b, q), q)[0]?.id).toBe(id);
    },
  );
  /**
   * „Gefahrengebiet zeichnen“ (LFH-825, Spec `sprungpalette`): Träger ist die Lagekarte, nicht
   * das Modul Gefahren — gezeichnet wird auf der Karte, und das Werkzeugmenü dort fragt die
   * Gefahren-Freigabe ebenfalls nicht.
   */
  describe('Gefahrengebiet zeichnen (LFH-825)', () => {
    const ID = 'aktion:lagekarte-gefahrengebiet';
    it('springt in den Zeichenmodus der Lagekarte, auch im anderen Fenster', () => {
      const k = kontext();
      const zeile = baueBefehle(k).find((x) => x.id === ID)!;
      expect(zeile.label).toBe('Gefahrengebiet zeichnen');
      expect(zeile.gruppe).toBe('schnellaktionen');
      zeile.ausfuehren('anderesFenster');
      expect(k.navigate).toHaveBeenCalledWith(
        '/einsaetze/5/lagekarte?zeichnen=gefahrengebiet',
        'anderesFenster',
      );
    });
    it('fehlt ohne Schreibrecht im Einsatz', () => {
      const b = baueBefehle(kontext({ darfSchreibenIn: () => false }));
      expect(b.some((x) => x.id === ID)).toBe(false);
    });
    it('fehlt, wenn die Lagekarte nicht freigegeben ist', () => {
      for (const teil of [{ sichtbar: false }, { zugriff: false }]) {
        const freigaben = freigabenFixture({ lagekarte: teil });
        expect(baueBefehle(kontext({ freigaben })).some((x) => x.id === ID)).toBe(false);
      }
    });
    it('erscheint ohne Freigabe des Moduls Gefahren', () => {
      const freigaben = freigabenFixture({ gefahrenzonen: { sichtbar: false, zugriff: false } });
      expect(baueBefehle(kontext({ freigaben })).some((x) => x.id === ID)).toBe(true);
    });
  });
  it('folgt dem Modulfilter: versteckte Trägermodule liefern keine Schnellaktion', () => {
    const freigaben = freigabenFixture({ etb: { sichtbar: false } });
    expect(baueBefehle(kontext({ freigaben })).some((x) => x.id === 'aktion:etb')).toBe(false);
  });
  // LLH-1111: „Lagebesprechung abschließen“ hängt an der Lagebesprechung; die Id bleibt
  // `aktion:stab` (Gedächtnis „Zuletzt ausgeführt“, gespeicherter Schlüssel).
  it('Lagebesprechung abschließen folgt dem Modul Lagebesprechung', () => {
    const zeile = baueBefehle(kontext()).find((x) => x.id === 'aktion:stab');
    expect(zeile?.label).toBe('Lagebesprechung abschließen');
    const ohneLb = freigabenFixture({ lagebesprechung: { sichtbar: false } });
    expect(baueBefehle(kontext({ freigaben: ohneLb })).some((x) => x.id === 'aktion:stab')).toBe(
      false,
    );
  });
  it('folgt dem Zugriff: gesperrte Trägermodule liefern keine Schnellaktion', () => {
    const freigaben = freigabenFixture({ etb: { zugriff: false } });
    expect(baueBefehle(kontext({ freigaben })).some((x) => x.id === 'aktion:etb')).toBe(false);
    expect(baueBefehle(kontext()).some((x) => x.id === 'aktion:etb')).toBe(true);
  });
  /**
   * „Mitglied aufnehmen“ (LFH-1170, Spec `einsatz-zugriff`): Mitglieder aufnehmen darf nur, wer
   * den Zugriff eines laufenden Einsatzes verwaltet (`incident:members`, LLH-2282). Schreibrecht in
   * den Modulen (Führungspersonal) reicht nicht.
   */
  describe('Mitglied aufnehmen (LFH-1170)', () => {
    const ID = 'aktion:mitglied-aufnehmen';
    it('springt für die Einsatzleitung in die Personenauswahl der Sektion „Zugriff“', () => {
      const k = kontext({ darfZugriffVerwalten: true });
      const b = baueBefehle(k);
      const zeile = b.find((x) => x.id === ID)!;
      expect(zeile.label).toBe('Mitglied aufnehmen');
      expect(zeile.gruppe).toBe('schnellaktionen');
      expect(zeile.kontext).toBe(b.find((x) => x.id === 'modul:einsatz-einstellungen')!.label);
      zeile.ausfuehren();
      expect(k.navigate).toHaveBeenCalledWith('/einsaetze/5/einstellungen/zugriff?neu=1');
    });
    it('steht hinter den älteren Zeilen; die übrigen behalten ihre Reihenfolge', () => {
      const ids = baueBefehle(kontext({ darfZugriffVerwalten: true }))
        .map((x) => x.id)
        .filter((id) => id.startsWith('aktion:'));
      // Hinter „Gefahrengebiet zeichnen“, vor der jüngeren Zeile „Anruf erfassen“ (LLH-1127).
      expect(ids.indexOf(ID)).toBe(ids.indexOf('aktion:lagekarte-gefahrengebiet') + 1);
      expect(ids.filter((id) => id !== ID)).toEqual(
        baueBefehle(kontext())
          .map((x) => x.id)
          .filter((id) => id.startsWith('aktion:')),
      );
    });
    it('fehlt ohne das Recht, den Zugriff zu verwalten, auch mit Schreibrecht (Führungspersonal)', () => {
      expect(baueBefehle(kontext()).some((x) => x.id === ID)).toBe(false);
      expect(baueBefehle(kontext({ darfZugriffVerwalten: false })).some((x) => x.id === ID)).toBe(
        false,
      );
    });
    it('braucht kein Schreibrecht in einem Modul: das Recht, den Zugriff zu verwalten, genügt', () => {
      const b = baueBefehle(kontext({ darfSchreibenIn: () => false, darfZugriffVerwalten: true }));
      expect(b.some((x) => x.id === ID)).toBe(true);
    });
    it('„person“ führt auch für die Einsatzleitung zuerst zur Erfassung, nicht in den Zugriff', () => {
      const b = baueBefehle(kontext({ darfZugriffVerwalten: true }));
      expect(ordneTreffer(filtereBefehle(b, 'person'), 'person')[0]?.id).toBe('aktion:personen');
    });
    it('findet sich über „mitglied“ und „zugriff“', () => {
      const b = baueBefehle(kontext({ darfZugriffVerwalten: true }));
      for (const q of ['mitglied aufnehmen', 'zugriff']) {
        expect(ordneTreffer(filtereBefehle(b, q), q)[0]?.id).toBe(ID);
      }
    });
  });
  /**
   * Erfassen ohne Schreibrecht (LLH-2006): Die Einsatzrolle Mitarbeit erfasst ETB-Einträge und
   * Meldungen, sonst nichts (LLH-1817). Am Spiegel stellt die Schreibrolle dort einen Antrag. In
   * beiden Fällen sagt `darfErfassenIn` ja, `darfSchreibenIn` nein.
   */
  describe('Erfassen ohne Schreibrecht (LLH-2006)', () => {
    const nurErfassen = () => kontext({ darfSchreibenIn: () => false, darfErfassenIn: () => true });
    const aktionen = (k: BefehlKontext) =>
      baueBefehle(k)
        .map((x) => x.id)
        .filter((id) => id.startsWith('aktion:'));
    it('führt genau „ETB-Eintrag schreiben“ und „Meldung erfassen“', () => {
      expect(aktionen(nurErfassen())).toEqual(['aktion:etb', 'aktion:meldung-erfassen']);
    });
    it('springt in die Erfassung von ETB und Meldungen', () => {
      const k = nurErfassen();
      const b = baueBefehle(k);
      b.find((x) => x.id === 'aktion:etb')!.ausfuehren();
      expect(k.navigate).toHaveBeenLastCalledWith('/einsaetze/5/etb?neu=1');
      b.find((x) => x.id === 'aktion:meldung-erfassen')!.ausfuehren();
      expect(k.navigate).toHaveBeenLastCalledWith('/einsaetze/5/meldungen?neu=1');
    });
    it('folgt weiter dem Modulfilter', () => {
      const freigaben = freigabenFixture({ meldungen: { zugriff: false } });
      expect(aktionen({ ...nurErfassen(), freigaben })).toEqual(['aktion:etb']);
    });
    it('ohne Erfassungs- und Schreibrecht bleibt die Gruppe leer (Beobachter)', () => {
      expect(
        aktionen(kontext({ darfSchreibenIn: () => false, darfErfassenIn: () => false })),
      ).toEqual([]);
    });
    it('mit Schreibrecht stehen beide Zeilen auch ohne gesetztes `darfErfassenIn`', () => {
      const ids = aktionen(kontext());
      expect(ids).toContain('aktion:etb');
      expect(ids).toContain('aktion:meldung-erfassen');
    });
  });
  it('versteckt ALLE Schnellaktionen ohne Schreibrecht in jedem Modul (Beobachter/abgeschlossen)', () => {
    const b = baueBefehle(kontext({ darfSchreibenIn: () => false }));
    expect(b.some((x) => x.id.startsWith('aktion:'))).toBe(false);
    // Modul-Navigation bleibt trotzdem sichtbar
    expect(b.some((x) => x.id === 'modul:etb')).toBe(true);
  });
  it('eine eigene Rolle sieht nur die Schnellaktionen der Module, in denen sie schreibt (LLH-2282)', () => {
    const schreibtIn = new Set(['etb', 'schaeden']);
    const ids = baueBefehle(kontext({ darfSchreibenIn: (m) => schreibtIn.has(m) }))
      .map((x) => x.id)
      .filter((id) => id.startsWith('aktion:'));
    expect(ids).toEqual(['aktion:etb', 'aktion:schaeden']);
  });
  it('„Lagemeldung erfassen“ fragt das Schreibrecht in den Meldungen, nicht in den Lagemeldungen', () => {
    const lagemeldung = (schreibtIn: string) =>
      baueBefehle(kontext({ darfSchreibenIn: (m) => m === schreibtIn })).some(
        (x) => x.id === 'aktion:lagemeldung-erfassen',
      );
    expect(lagemeldung('meldungen')).toBe(true);
    expect(lagemeldung('lagemeldungen')).toBe(false);
  });
});

describe('baueBefehle — Einsatz-Wechsel', () => {
  it('listet nur aktive Einsätze', () => {
    const k = kontext({ einsaetze: [aktiverEinsatz, beendet] });
    const b = baueBefehle(k);
    expect(b.some((x) => x.id === 'einsatz:7')).toBe(true);
    expect(b.some((x) => x.id === 'einsatz:8')).toBe(false);
    b.find((x) => x.id === 'einsatz:7')!.ausfuehren();
    expect(k.navigate).toHaveBeenCalledWith('/einsaetze/7');
  });

  it('bleibt im Modul der Seite, auf der die Palette offen ist, auch für Strg+↵ (LLH-1821)', () => {
    const k = kontext({ einsaetze: [aktiverEinsatz], aktuellerModulKey: 'fahrzeuge' });
    const zeile = baueBefehle(k).find((x) => x.id === 'einsatz:7')!;
    // Die Marke trägt den Hinweis: ↵, Strg+↵ und Strg+Klick nehmen dasselbe Ziel.
    expect(zeile.ziel).toBe('/einsaetze/7?modul=fahrzeuge');
    zeile.ausfuehren();
    expect(k.navigate).toHaveBeenLastCalledWith('/einsaetze/7?modul=fahrzeuge');
    zeile.ausfuehren('anderesFenster');
    expect(k.navigate).toHaveBeenLastCalledWith('/einsaetze/7?modul=fahrzeuge', 'anderesFenster');
  });

  it('zeichnet die Ankunft im selben Modul nicht als Besuch auf (LLH-1821)', () => {
    const merkeModulBesuch = vi.fn();
    const k = kontext({
      einsaetze: [aktiverEinsatz],
      aktuellerModulKey: 'fahrzeuge',
      merkeModulBesuch,
    });
    const zeile = baueBefehle(k).find((x) => x.id === 'einsatz:7')!;
    zeile.ausfuehren();
    zeile.ausfuehren('anderesFenster');
    expect(merkeModulBesuch).not.toHaveBeenCalled();
  });

  it('springt außerhalb eines Moduls ohne Hinweis', () => {
    const k = kontext({ einsatzId: null, einsaetze: [aktiverEinsatz], aktuellerModulKey: null });
    expect(baueBefehle(k).find((x) => x.id === 'einsatz:7')!.ziel).toBe('/einsaetze/7');
  });

  it('kennzeichnet eine Übung und findet sie über „Übung“ (LLH-1725)', () => {
    const uebung: EinsatzAnzeige = { ...aktiverEinsatz, id: 9, einsatzart: 'uebung' };
    const b = baueBefehle(kontext({ einsaetze: [aktiverEinsatz, uebung] }));
    const zeile = b.find((x) => x.id === 'einsatz:9')!;
    expect(zeile.uebung).toBe(true);
    expect(zeile.schlagworte).toContain('Übung');
    expect(b.find((x) => x.id === 'einsatz:7')!.uebung).toBeUndefined();
  });
});

describe('baueBefehle — Schnelleinstellungen', () => {
  it('schaltet Theme und Koordinatensystem', () => {
    const k = kontext();
    const b = baueBefehle(k);
    b.find((x) => x.id === 'theme:dark')!.ausfuehren();
    expect(k.setThemeModus).toHaveBeenCalledWith('dark');
    b.find((x) => x.id === 'koord:mgrs')!.ausfuehren();
    expect(k.setKoordinaten).toHaveBeenCalledWith('mgrs' as Koordinatenformat);
  });

  it('schaltet die Zeitdarstellung dieses Geräts, auch zurück auf die Vorgabe (LLH-1053)', () => {
    const k = kontext();
    const b = baueBefehle(k);
    b.find((x) => x.id === 'zeit:datum_uhrzeit')!.ausfuehren();
    expect(k.setZeitdarstellung).toHaveBeenCalledWith('datum_uhrzeit');
    b.find((x) => x.id === 'zeit:taktisch')!.ausfuehren();
    expect(k.setZeitdarstellung).toHaveBeenCalledWith('taktisch');
    const vorgabe = b.find((x) => x.id === 'zeit:vorgabe')!;
    expect(vorgabe.label).toBe('Zeitdarstellung: Vorgabe des Einsatzes');
    vorgabe.ausfuehren();
    expect(k.setZeitdarstellung).toHaveBeenCalledWith(null);
  });

  it('Schnelleinstellung Bediendichte ruft setDichte mit der Stufe', () => {
    // Die Palette trägt alle drei Stufen als Weg neben dem Benutzermenü.
    const k = kontext();
    const b = baueBefehle(k);
    for (const id of ['dichte:kompakt', 'dichte:komfortabel', 'dichte:handschuh']) {
      const treffer = b.find((x) => x.id === id);
      expect(treffer, id).toBeDefined();
      expect(treffer!.gruppe, id).toBe('einstellungen');
    }
    b.find((x) => x.id === 'dichte:handschuh')!.ausfuehren();
    expect(k.setDichte).toHaveBeenCalledWith('handschuh');
    // Die Achsen bleiben getrennt: ein Dichte-Befehl rührt das Farbschema nicht an.
    expect(k.setThemeModus).not.toHaveBeenCalled();
  });

  it('Licht und Hand tragen die Wörter des neuen Rahmens, die alten finden weiter (LLH-2688)', () => {
    const b = baueBefehle(kontext());
    const label = (id: string) => b.find((x) => x.id === id)!.label;
    expect(['theme:light', 'theme:dark', 'theme:system'].map(label)).toEqual([
      'Licht: Tag',
      'Licht: Dämmerung',
      'Licht: Gerät',
    ]);
    expect(['dichte:kompakt', 'dichte:komfortabel', 'dichte:handschuh'].map(label)).toEqual([
      'Hand: Maus',
      'Hand: Finger',
      'Hand: Handschuh',
    ]);
    const ids = (suche: string) => filtereBefehle(b, suche).map((t) => t.befehl.id);
    expect(ids('dunkel')).toContain('theme:dark');
    expect(ids('komfortabel')).toContain('dichte:komfortabel');
  });

  it('Schnelleinstellung Helligkeit ruft setHelligkeit mit der Stufe (LFH-397)', () => {
    // Setzt die WAHL; die Warnsperre sitzt an der wirksamen Stufe im Provider und gilt
    // deshalb auch auf diesem Weg.
    const k = kontext();
    const b = baueBefehle(k);
    for (const s of [100, 80, 60, 40, 20]) {
      const treffer = b.find((x) => x.id === `helligkeit:${s}`);
      expect(treffer, String(s)).toBeDefined();
      expect(treffer!.gruppe, String(s)).toBe('einstellungen');
      expect(treffer!.label, String(s)).toBe(`Helligkeit: ${s} %`);
    }
    b.find((x) => x.id === 'helligkeit:40')!.ausfuehren();
    expect(k.setHelligkeit).toHaveBeenCalledWith(40);
    expect(k.setDichte).not.toHaveBeenCalled();
  });
});

describe('Tastaturaktionen', () => {
  it.each([
    [{ key: 's', ctrlKey: true, metaKey: false }, 'speichern'],
    [{ key: 'S', ctrlKey: false, metaKey: true }, 'speichern'],
    [{ key: 'Enter', ctrlKey: true, metaKey: false }, 'speichern'],
    [{ key: 'Backspace', ctrlKey: false, metaKey: true }, 'filter-zuruecksetzen'],
    [{ key: 'Escape', ctrlKey: false, metaKey: false }, 'verwerfen'],
    [{ key: 'Enter', ctrlKey: false, metaKey: false }, null],
    [{ key: 'Backspace', ctrlKey: false, metaKey: false }, null],
  ] as const)('ordnet %o der Aktion %s zu', (taste, erwartet) => {
    expect(
      tastaturAktionFuerEreignis({
        ...taste,
        defaultPrevented: false,
        repeat: false,
      }),
    ).toBe(erwartet);
  });

  it('ignoriert bereits behandelte und wiederholte Mutationsereignisse', () => {
    expect(
      tastaturAktionFuerEreignis({
        key: 's',
        ctrlKey: true,
        metaKey: false,
        defaultPrevented: true,
        repeat: false,
      }),
    ).toBeNull();
    expect(
      tastaturAktionFuerEreignis({
        key: 's',
        ctrlKey: true,
        metaKey: false,
        defaultPrevented: false,
        repeat: true,
      }),
    ).toBeNull();
  });

  it.each([
    { key: 's', ctrlKey: true, metaKey: false, shiftKey: true },
    { key: 'Enter', ctrlKey: false, metaKey: true, altKey: true },
    { key: 'Backspace', ctrlKey: true, metaKey: false, altKey: true },
    { key: 'Escape', ctrlKey: false, metaKey: false, shiftKey: true },
  ])('ignoriert zusätzliche Shift-/Alt-Modifier: %o', (taste) => {
    expect(
      tastaturAktionFuerEreignis({
        ...taste,
        defaultPrevented: false,
        repeat: false,
      }),
    ).toBeNull();
  });

  it('ignoriert Mutationsereignisse während einer IME-Komposition', () => {
    const ereignis = {
      key: 'Enter',
      ctrlKey: true,
      metaKey: false,
      defaultPrevented: false,
      repeat: false,
      isComposing: true,
    };
    expect(tastaturAktionFuerEreignis(ereignis)).toBeNull();
  });

  it('liefert plattformgerechte sichtbare Kürzel', () => {
    expect(kuerzelFuerTastaturAktion('speichern', 'Mozilla/5.0 (Macintosh; Intel Mac OS X)')).toBe(
      '⌘ S / ⌘ ↵',
    );
    expect(kuerzelFuerTastaturAktion('speichern', 'Mozilla/5.0 (X11; Linux x86_64)')).toBe(
      'Strg + S / Strg + ↵',
    );
    expect(kuerzelFuerTastaturAktion('verwerfen', 'Mozilla/5.0 (X11; Linux x86_64)')).toBe('Esc');
    expect(kuerzelFuerTastaturAktion('filter-zuruecksetzen', 'Mozilla/5.0 (Macintosh)')).toBe(
      '⌘ ⌫',
    );
    // Gegenaussage: eine Aktion OHNE Tastenweg hat kein Kürzel.
    expect(kuerzelFuerTastaturAktion('neue-zeile', 'Mozilla/5.0 (X11; Linux x86_64)')).toBeNull();
    expect(kuerzelFuerTastaturAktion('spalten', 'Mozilla/5.0 (Macintosh)')).toBeNull();
    expect(
      kuerzelFuerTastaturAktion('status-setzen', 'Mozilla/5.0 (X11; Linux x86_64)'),
    ).toBeNull();
    expect(kuerzelFuerTastaturAktion('status-setzen', 'Mozilla/5.0 (Macintosh)')).toBeNull();
  });

  it.each([
    { key: 'Escape', ctrlKey: false, metaKey: false },
    { key: 's', ctrlKey: true, metaKey: false },
    { key: 's', ctrlKey: false, metaKey: true },
    { key: 'Enter', ctrlKey: true, metaKey: false },
    { key: 'Enter', ctrlKey: false, metaKey: true },
    { key: 'Backspace', ctrlKey: true, metaKey: false },
    { key: 'Backspace', ctrlKey: false, metaKey: true },
  ])('„Status setzen“ belegt keine der belegten Tasten (LFH-507): %o', (taste) => {
    expect(
      tastaturAktionFuerEreignis({ ...taste, defaultPrevented: false, repeat: false }),
    ).not.toBe('status-setzen');
  });

  it('„Status setzen“ steht ohne Kürzel ganz hinten unter „Aktionen“ (LFH-507)', () => {
    const b = baueBefehle(
      kontext({
        tastaturAktionen: { 'status-setzen': vi.fn(), 'neue-zeile': vi.fn(), spalten: vi.fn() },
        userAgent: 'Mozilla/5.0 (Macintosh)',
      }),
    );
    const aktionen = b.filter((x) => x.gruppe === 'aktionen');
    expect(aktionen.map((x) => x.id)).toEqual([
      'tastatur:neue-zeile',
      'tastatur:spalten',
      'tastatur:status-setzen',
    ]);
    const befehl = aktionen[aktionen.length - 1];
    expect(befehl.label).toBe('Status setzen');
    expect('kuerzel' in befehl).toBe(false);
  });

  it('erzeugt nur für registrierte Callbacks sichtbare Aktionsbefehle', () => {
    const speichern = vi.fn();
    const filterZuruecksetzen = vi.fn();
    const b = baueBefehle(
      kontext({
        tastaturAktionen: {
          speichern,
          'filter-zuruecksetzen': filterZuruecksetzen,
        },
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
      }),
    );

    const aktionsbefehle = b.filter((x) => x.gruppe === 'aktionen');
    expect(aktionsbefehle.map(({ id, label, kuerzel }) => ({ id, label, kuerzel }))).toEqual([
      { id: 'tastatur:speichern', label: 'Speichern', kuerzel: 'Strg + S / Strg + ↵' },
      {
        id: 'tastatur:filter-zuruecksetzen',
        label: 'Filter zurücksetzen',
        kuerzel: 'Strg + Rücktaste',
      },
    ]);
    expect(aktionsbefehle.some((x) => x.id === 'tastatur:verwerfen')).toBe(false);

    aktionsbefehle[0].ausfuehren();
    aktionsbefehle[1].ausfuehren();
    expect(speichern).toHaveBeenCalledTimes(1);
    expect(filterZuruecksetzen).toHaveBeenCalledTimes(1);
  });

  it('eine Aktion ohne Tastenbindung trägt KEIN Kürzel', () => {
    const neueZeile = vi.fn();
    const b = baueBefehle(
      kontext({
        tastaturAktionen: { 'neue-zeile': neueZeile },
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
      }),
    );

    const befehl = b.find((x) => x.id === 'tastatur:neue-zeile');
    expect(befehl).toBeDefined();
    expect(befehl!.label).toBe('Neue Zeile');
    /*
     * `in` statt `toBeUndefined()`: ein gesetztes `kuerzel: undefined` wäre von einem fehlenden
     * Schlüssel nicht zu unterscheiden. Sonst trüge eine ungebundene Aktion ein fremdes Kürzel.
     */
    expect('kuerzel' in befehl!).toBe(false);

    befehl!.ausfuehren();
    expect(neueZeile).toHaveBeenCalledTimes(1);
  });

  it('zeigt das Kürzel weiter an, wo eine Tastenbindung existiert', () => {
    // Positivhälfte zur Aussage darüber: der Zweig ist nicht pauschal abgeschaltet.
    const b = baueBefehle(
      kontext({
        tastaturAktionen: { speichern: vi.fn() },
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
      }),
    );
    const befehl = b.find((x) => x.id === 'tastatur:speichern');
    expect('kuerzel' in befehl!).toBe(true);
    expect(befehl!.kuerzel).toBe('Strg + S / Strg + ↵');
  });

  it('die Ordnungsliste deckt jede TastaturAktionId genau einmal', () => {
    /*
     * Das Record erzwingt die Vollständigkeit der DEFINITIONEN (TS2741), die REIHENFOLGE nicht;
     * eine Id ohne Eintrag in der Ordnungsliste erschiene sonst still nie in der Palette.
     */
    expect([...TASTATUR_AKTION_REIHENFOLGE].sort()).toEqual(Object.keys(TASTATUR_AKTIONEN).sort());
    expect(new Set(TASTATUR_AKTION_REIHENFOLGE).size).toBe(TASTATUR_AKTION_REIHENFOLGE.length);
  });
});

describe('baueBefehle · Gruppenordnung und Zuletzt (LFH-337 · M11/H12)', () => {
  it('ordnet Schnellaktionen VOR Module', () => {
    // Die Aussage hängt an GRUPPEN_REIHENFOLGE, nicht an der Einfügereihenfolge in baueBefehle.
    const s = GRUPPEN_REIHENFOLGE.indexOf('schnellaktionen');
    const m = GRUPPEN_REIHENFOLGE.indexOf('module');
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThan(m);
  });

  it('ordnet Zuletzt zwischen Schnellaktionen und Module', () => {
    const s = GRUPPEN_REIHENFOLGE.indexOf('schnellaktionen');
    const z = GRUPPEN_REIHENFOLGE.indexOf('zuletzt');
    const m = GRUPPEN_REIHENFOLGE.indexOf('module');
    expect(s).toBeLessThan(z);
    expect(z).toBeLessThan(m);
  });

  it('baut aus den gemerkten Schlüsseln Zuletzt-Befehle', () => {
    const befehle = baueBefehle({ ...kontext(), einsatzId: 1, zuletztModulKeys: ['etb'] });
    const zuletzt = befehle.filter((b) => b.gruppe === 'zuletzt');
    expect(zuletzt).toHaveLength(1);
    // modulRegistry führt 'etb' unter dem Label 'ETB'; baueBefehle übernimmt `m.label` unverändert.
    expect(zuletzt[0].label).toBe('ETB');
  });

  /**
   * PAAR mit der Zeile darüber: das Modul, auf dessen Seite die Palette geöffnet wurde, fällt aus
   * der Abkürzung. Das ist der Normalfall, weil `merkeModulBesuch` bei jeder Modulwahl schreibt.
   * Die zweite Hälfte („ein ANDERES Modul bleibt“) trägt: ein Riegel, der die ganze Gruppe leert,
   * wäre sonst ebenso grün.
   */
  it('lässt das Modul, auf dem man steht, aus Zuletzt heraus', () => {
    const befehle = baueBefehle({
      ...kontext(),
      einsatzId: 1,
      zuletztModulKeys: ['etb', 'personen'],
      aktuellerModulKey: 'etb',
    });
    expect(befehle.filter((b) => b.gruppe === 'zuletzt').map((b) => b.id)).toEqual([
      'zuletzt:personen',
    ]);
  });

  it('nimmt ein ausgeblendetes Modul NICHT in Zuletzt auf', () => {
    // Gegenaussage: ohne sie stünde ein entzogenes Modul unbewiesen weiter als Abkürzung da.
    const befehle = baueBefehle({
      ...kontext(),
      einsatzId: 1,
      zuletztModulKeys: ['etb'],
      freigaben: freigabenFixture({ etb: { sichtbar: false } }),
    });
    expect(befehle.filter((b) => b.gruppe === 'zuletzt')).toEqual([]);
  });

  it('nimmt ein gesperrtes Modul NICHT in Zuletzt auf', () => {
    // Zweiter Freigabe-Filter: `sichtbar` und `zugriff` sind getrennte Angaben des Servers; die
    // Zuletzt-Schleife muss BEIDE anwenden.
    const befehle = baueBefehle({
      ...kontext(),
      einsatzId: 1,
      zuletztModulKeys: ['etb'],
      freigaben: freigabenFixture({ etb: { zugriff: false } }),
    });
    expect(befehle.filter((b) => b.gruppe === 'zuletzt')).toEqual([]);
  });

  /**
   * Die Palette ist ein Weg der BEWUSSTEN Modulwahl und zeichnet auf. `baueBefehle` bleibt rein:
   * es ruft nur den injizierten Callback.
   */
  it('meldet beim Ausführen eines Modul-Befehls den Besuch, bevor es navigiert', () => {
    const reihenfolge: string[] = [];
    const merkeModulBesuch = vi.fn((key: string) => reihenfolge.push(`merke:${key}`));
    const navigate = vi.fn((p: string) => reihenfolge.push(`nav:${p}`));
    const befehle = baueBefehle({ ...kontext({ navigate }), merkeModulBesuch });

    befehle.find((b) => b.id === 'modul:etb')!.ausfuehren();

    expect(merkeModulBesuch).toHaveBeenCalledWith('etb');
    // Erst merken, dann navigieren: der Routenwechsel löst den Render aus, der den Speicher liest.
    expect(reihenfolge).toEqual(['merke:etb', 'nav:/einsaetze/5/etb']);
  });

  it('meldet den Besuch auch beim Ausführen eines Zuletzt-Befehls', () => {
    // Zweiter Weg, eigene Schleife: sie muss dasselbe tun wie die Modul-Schleife.
    const merkeModulBesuch = vi.fn();
    const befehle = baueBefehle({ ...kontext(), zuletztModulKeys: ['etb'], merkeModulBesuch });

    befehle.find((b) => b.id === 'zuletzt:etb')!.ausfuehren();

    expect(merkeModulBesuch).toHaveBeenCalledWith('etb');
  });

  /**
   * LFH-436 kehrt die Gegenaussage aus LFH-337 um: ein Griff zur Schnellaktion führt in genau EIN
   * Modul und ist damit eine Wahl. Gemerkt wird das MODUL; die Aktion selbst trägt das
   * Befehls-Gedächtnis (`ausgefuehrt:`), eine Dublette entsteht nicht.
   */
  it('meldet beim Ausführen einer Schnellaktion ihr Modul, bevor es navigiert', () => {
    const reihenfolge: string[] = [];
    const merkeModulBesuch = vi.fn((key: string) => reihenfolge.push(`merke:${key}`));
    const navigate = vi.fn((p: string) => reihenfolge.push(`nav:${p}`));
    const befehle = baueBefehle({ ...kontext({ navigate }), merkeModulBesuch });

    befehle.find((b) => b.id === 'aktion:etb')!.ausfuehren();

    expect(reihenfolge).toEqual(['merke:etb', 'nav:/einsaetze/5/etb?neu=1']);
  });

  it('vergibt Zuletzt-Befehlen eigene ids, die nicht mit den Modul-Befehlen kollidieren', () => {
    // Dieselbe id zweimal im Baum machte `aria-activedescendant` mehrdeutig und die React-Keys
    // instabil.
    const befehle = baueBefehle({ ...kontext(), einsatzId: 1, zuletztModulKeys: ['etb'] });
    const ids = befehle.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

/**
 * Das Gedächtnis zuletzt AUSGEFÜHRTER Befehle: `merkeBefehl` an der SCHREIBseite (welche Gruppen
 * dürfen hinein) und die Auflösung an der LESEseite (IDs gegen die gerade gebaute Liste).
 */
describe('baueBefehle — Zuletzt ausgeführt', () => {
  it('baut aus gemerkten IDs eine eigene Gruppe in der Reihenfolge der IDs', () => {
    const b = baueBefehle({ ...kontext(), zuletztBefehlIds: ['koord:utm', 'nav:profil'] });
    const gruppe = b.filter((x) => x.gruppe === 'ausgefuehrt');

    expect(gruppe.map((x) => x.id)).toEqual(['ausgefuehrt:koord:utm', 'ausgefuehrt:nav:profil']);
    expect(gruppe.map((x) => x.label)).toEqual(['Koordinaten: UTM', 'Profil']);
  });

  /**
   * IDs statt Beschriftungen: eine ID, die die aktuelle Liste nicht enthält, erzeugt keine Zeile.
   * Geprüft über das entzogene Recht (`nav:admin` nur mit `darfVerwaltung`).
   */
  it('löst eine ID nicht auf, die es in der aktuellen Liste nicht mehr gibt', () => {
    const mitRecht = baueBefehle({
      ...kontext({ benutzer: admin }),
      zuletztBefehlIds: ['nav:admin'],
    });
    expect(mitRecht.some((x) => x.id === 'ausgefuehrt:nav:admin')).toBe(true);

    const ohneRecht = baueBefehle({
      ...kontext({ benutzer: sichter }),
      zuletztBefehlIds: ['nav:admin'],
    });
    expect(ohneRecht.some((x) => x.gruppe === 'ausgefuehrt')).toBe(false);
    // Gegenprobe: die Gruppe ist leer, nicht die ganze Liste.
    expect(ohneRecht.some((x) => x.id === 'nav:profil')).toBe(true);
  });

  it('erfindet keine Zeile für eine unbekannte ID', () => {
    const b = baueBefehle({ ...kontext(), zuletztBefehlIds: ['gibt:es:nicht'] });
    expect(b.some((x) => x.gruppe === 'ausgefuehrt')).toBe(false);
  });

  /**
   * Der Dublettenriegel greift auch beim LESEN: ein älterer Client kannte die Regel nicht, sonst
   * stünde dasselbe Modul zum DRITTEN Mal in der Liste.
   */
  it('löst eine gemerkte Modul-ID NICHT auf, auch wenn sie im Serverstand steht', () => {
    const b = baueBefehle({
      ...kontext(),
      zuletztModulKeys: ['etb'],
      zuletztBefehlIds: ['modul:etb', 'zuletzt:etb'],
    });
    expect(b.some((x) => x.gruppe === 'ausgefuehrt')).toBe(false);
  });

  it('vergibt Ausgeführt-Befehlen eigene ids, die mit nichts kollidieren', () => {
    const ids = baueBefehle({
      ...kontext(),
      zuletztModulKeys: ['etb'],
      zuletztBefehlIds: ['nav:profil', 'koord:utm'],
    }).map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('baueBefehle — was ins Gedächtnis kommt', () => {
  it('meldet das Ausführen eines Navigations-, Einstellungs- und Schnellaktions-Befehls', () => {
    for (const id of ['nav:profil', 'koord:utm', 'aktion:personen']) {
      const merkeBefehl = vi.fn();
      baueBefehle({ ...kontext(), merkeBefehl })
        .find((b) => b.id === id)!
        .ausfuehren();
      expect(merkeBefehl, id).toHaveBeenCalledWith(id);
    }
  });

  it('meldet das Ausführen NICHT für Module, Zuletzt und Tastatur-Aktionen', () => {
    const merkeBefehl = vi.fn();
    const b = baueBefehle({
      ...kontext(),
      zuletztModulKeys: ['etb'],
      merkeBefehl,
      tastaturAktionen: { speichern: vi.fn() },
    });
    for (const id of ['modul:etb', 'zuletzt:etb', 'tastatur:speichern']) {
      b.find((x) => x.id === id)!.ausfuehren();
    }
    expect(merkeBefehl).not.toHaveBeenCalled();
  });

  it('führt den gemerkten Befehl weiterhin aus — merken ersetzt nichts', () => {
    const navigate = vi.fn();
    const reihenfolge: string[] = [];
    const merkeBefehl = vi.fn(() => reihenfolge.push('merke'));
    const b = baueBefehle({
      ...kontext({
        navigate: (p: string) => {
          reihenfolge.push('nav');
          navigate(p);
        },
      }),
      merkeBefehl,
    });

    b.find((x) => x.id === 'nav:profil')!.ausfuehren();

    expect(navigate).toHaveBeenCalledWith('/profil');
    expect(reihenfolge).toEqual(['merke', 'nav']);
  });

  /**
   * Eine Gedächtniszeile meldet die ID des ORIGINALS, sonst wüchse ein `ausgefuehrt:ausgefuehrt:…`
   * an, das nicht mehr auflöst.
   */
  /**
   * Abmelden gehört NICHT ins Gedächtnis: als oberste, vorausgewählte Zeile beendete
   * `Strg/⌘+K` + Enter die Sitzung. Ausgeführt wird es weiterhin.
   */
  it('meldet das Ausführen von Abmelden NICHT, öffnet aber die Rückfrage (LLH-1730)', () => {
    const merkeBefehl = vi.fn();
    const abmelden = vi.fn();

    baueBefehle({ ...kontext({ abmelden }), merkeBefehl })
      .find((x) => x.id === 'nav:abmelden')!
      .ausfuehren();

    expect(abmelden).toHaveBeenCalledTimes(1);
    expect(merkeBefehl).not.toHaveBeenCalled();
  });

  /** Der Ausschluss gilt AUCH BEIM LESEN: ein älterer Serverstand kann Abmelden schon tragen. */
  it('löst ein gemerktes Abmelden nicht auf, auch wenn es im Serverstand steht', () => {
    const b = baueBefehle({ ...kontext(), zuletztBefehlIds: ['nav:abmelden'] });

    expect(b.some((x) => x.gruppe === 'ausgefuehrt')).toBe(false);
    // Gegenprobe: der Befehl selbst steht weiter in der Navigation.
    expect(b.some((x) => x.id === 'nav:abmelden')).toBe(true);
  });

  it('meldet beim Griff ins Gedächtnis die ID des Originals', () => {
    const merkeBefehl = vi.fn();
    const b = baueBefehle({ ...kontext(), zuletztBefehlIds: ['nav:profil'], merkeBefehl });

    b.find((x) => x.id === 'ausgefuehrt:nav:profil')!.ausfuehren();

    expect(merkeBefehl).toHaveBeenCalledWith('nav:profil');
    expect(merkeBefehl).toHaveBeenCalledTimes(1);
  });
});

/**
 * Die Öffnungsart läuft als Argument durch `ausfuehren` bis zu `navigate`; `ziel` ist die Marke
 * für Strg/⌘+↵. Einzige Fehlerrichtung: ein Bauort setzt `ziel`, reicht das Argument aber nicht
 * durch, dann öffnet „anderes Fenster“ still hier. Der Kontext belegt JEDE Gruppe, auch das
 * Gedächtnis (Spread-Kopie mit eigener Wicklung).
 */
describe('baueBefehle — Öffnungsart und Ziel (LFH-645)', () => {
  function vollerKontext() {
    return kontext({
      benutzer: admin,
      einsaetze: [
        {
          id: 7,
          bezeichnung: 'Hochwasser',
          status: 'aktiv',
        } as EinsatzAnzeige,
      ],
      zuletztModulKeys: ['etb'],
      zuletztBefehlIds: ['nav:profil', 'aktion:personen'],
      merkeBefehl: vi.fn(),
      merkeModulBesuch: vi.fn(),
      tastaturAktionen: { speichern: vi.fn() },
      oeffneHilfe: vi.fn(),
    });
  }

  it('belegt jede Befehlsgruppe (sonst prüft der Guard weniger, als er behauptet)', () => {
    const gruppen = new Set(baueBefehle(vollerKontext()).map((b) => b.gruppe));
    // `koordinate`, `ortssuche` und `datensaetze` baut `baueBefehle` nicht — sie haben eigene
    // Guards (`koordinatenSprung.test.ts`, `adressSprung.test.ts`, `datensaetze.test.ts`).
    const eigene = new Set(['koordinate', 'ortssuche', 'datensaetze']);
    for (const g of GRUPPEN_REIHENFOLGE.filter((x) => !eigene.has(x))) {
      expect(gruppen, g).toContain(g);
    }
  });

  it('jede Zeile mit Ziel navigiert mit der verlangten Öffnungsart auf genau dieses Ziel', () => {
    const k = vollerKontext();
    const mitZiel = baueBefehle(k).filter((b) => b.ziel !== undefined);
    expect(mitZiel.length).toBeGreaterThan(10);
    for (const b of mitZiel) {
      vi.mocked(k.navigate).mockClear();
      b.ausfuehren('anderesFenster');
      expect(k.navigate, b.id).toHaveBeenCalledTimes(1);
      expect(k.navigate, b.id).toHaveBeenCalledWith(b.ziel, 'anderesFenster');
    }
  });

  it('ohne Ziel sind ausschliesslich Aktionen, Einstellungen und Abmelden', () => {
    const ohneZiel = baueBefehle(vollerKontext()).filter((b) => b.ziel === undefined);
    for (const b of ohneZiel) {
      expect(
        b.gruppe === 'aktionen' ||
          b.gruppe === 'einstellungen' ||
          b.id === 'nav:abmelden' ||
          // Die Hilfe-Seitenleiste öffnet sich neben der Seite, sie ist kein Sprung (LLH-1824).
          b.id.startsWith('hilfe:'),
        b.id,
      ).toBe(true);
    }
  });

  it('die Gedächtniszeile trägt das Ziel ihres Originals', () => {
    const b = baueBefehle(vollerKontext());
    const original = b.find((x) => x.id === 'nav:profil')!;
    const kopie = b.find((x) => x.id === 'ausgefuehrt:nav:profil')!;
    expect(kopie.ziel).toBe('/profil');
    expect(kopie.ziel).toBe(original.ziel);
  });

  it('der neue Tab merkt sich Befehl und Modulbesuch wie ein normales Öffnen', () => {
    const k = vollerKontext();
    const b = baueBefehle(k);
    b.find((x) => x.id === 'nav:stammdaten')!.ausfuehren('anderesFenster');
    expect(k.merkeBefehl).toHaveBeenCalledWith('nav:stammdaten');
    b.find((x) => x.id === 'modul:etb')!.ausfuehren('anderesFenster');
    expect(k.merkeModulBesuch).toHaveBeenCalledWith('etb');
    expect(k.navigate).toHaveBeenLastCalledWith('/einsaetze/5/etb', 'anderesFenster');
  });

  it('ohne Argument bleibt es beim bisherigen Öffnen im aktuellen Tab', () => {
    const k = vollerKontext();
    baueBefehle(k)
      .find((x) => x.id === 'nav:profil')!
      .ausfuehren();
    const [pfad, oeffnung] = vi.mocked(k.navigate).mock.calls[0];
    expect(pfad).toBe('/profil');
    expect(oeffnung ?? 'hier').toBe('hier');
  });
});

describe('baueBefehle — Einsatzbericht (LFH-726)', () => {
  it('springt im Einsatz auf die Druckansicht des Berichts und ist über „Einsatzbericht“ findbar', () => {
    const k = kontext();
    const b = baueBefehle(k).find((x) => x.id === 'sprung:einsatzbericht');
    expect(b).toBeDefined();
    expect(b!.label).toBe('Einsatzbericht – Druckansicht');
    expect(b!.gruppe).toBe('module');
    b!.ausfuehren();
    expect(k.navigate).toHaveBeenCalledWith('/einsaetze/5/einsatzdaten/bericht');
  });

  it('fehlt ohne Einsatz-Kontext', () => {
    expect(
      baueBefehle(kontext({ einsatzId: null })).some((x) => x.id === 'sprung:einsatzbericht'),
    ).toBe(false);
  });

  it('steht auch für Beobachter da: der Bericht prüft die Rechte je Quelle selbst', () => {
    expect(
      baueBefehle(kontext({ darfSchreibenIn: () => false })).some(
        (x) => x.id === 'sprung:einsatzbericht',
      ),
    ).toBe(true);
  });
});

describe('baueBefehle — Einsatzakte (LLH-1835)', () => {
  it('springt im Einsatz auf die Druckansicht der Akte und ist über „Akte“ findbar', () => {
    const k = kontext();
    const b = baueBefehle(k).find((x) => x.id === 'sprung:einsatzakte');
    expect(b).toBeDefined();
    expect(b!.label).toBe('Einsatzakte – Druckansicht');
    b!.ausfuehren();
    expect(k.navigate).toHaveBeenCalledWith('/einsaetze/5/einsatzdaten/akte');
    expect(ordneTreffer(filtereBefehle(baueBefehle(k), 'akte'), 'akte')[0]?.id).toBe(
      'sprung:einsatzakte',
    );
  });

  it('fehlt ohne Einsatz-Kontext', () => {
    expect(
      baueBefehle(kontext({ einsatzId: null })).some((x) => x.id === 'sprung:einsatzakte'),
    ).toBe(false);
  });
});

describe('baueBefehle — Ansichten (LLH-1127)', () => {
  // LLH-1180: die Ansichten des Fernmeldewesens hängen an dessen Freigabe.
  const FERNMELDEWESEN = ['funkplan', 'fernmeldeskizze'];
  // Ohne die Zeilen des Arbeitsmodus (LLH-2305): sie stehen in derselben Gruppe, sind aber keine Marke.
  const ansichten = (k: BefehlKontext) =>
    baueBefehle(k).filter(
      (b) => b.gruppe === 'ansichten' && !b.id.startsWith('ansicht:arbeitsmodus:'),
    );
  const suche = (k: BefehlKontext, q: string) =>
    ordneTreffer(filtereBefehle(baueBefehle(k), q), q).map((b) => b.label);

  it('führt jede Sprungmarke mit Ziel, Icon und Namen ihres Zielmoduls', () => {
    const k = kontext();
    const zeilen = ansichten(k);
    expect(zeilen.map((b) => b.id)).toEqual(sprungmarken.map((m) => `ansicht:${m.key}`));
    for (const marke of sprungmarken) {
      const zeile = zeilen.find((b) => b.id === `ansicht:${marke.key}`)!;
      const ziel = modulRegistry.find((m) => m.key === marke.zielModul)!;
      expect(zeile.label, marke.key).toBe(marke.label);
      expect(zeile.kontext, marke.key).toBe(ziel.label);
      expect(zeile.icon, marke.key).toBe(ziel.icon);
      expect(zeile.ziel, marke.key).toBe(marke.pfad(5));
    }
    zeilen.find((b) => b.id === 'ansicht:fernmeldeskizze')!.ausfuehren();
    expect(k.navigate).toHaveBeenCalledWith('/einsaetze/5/fernmeldewesen/funkplan?ansicht=skizze');
  });

  it('bietet keine Marke an, deren Zielmodul gesperrt oder ausgeblendet ist', () => {
    const ohneFernmeldewesen = ansichten(
      kontext({ freigaben: freigabenFixture({ fernmeldewesen: { zugriff: false } }) }),
    );
    for (const key of FERNMELDEWESEN)
      expect(
        ohneFernmeldewesen.some((b) => b.id === `ansicht:${key}`),
        key,
      ).toBe(false);

    const ausgeblendet = ansichten(
      kontext({ freigaben: freigabenFixture({ etb: { sichtbar: false } }) }),
    );
    expect(ausgeblendet.some((b) => b.id === 'ansicht:entscheidungen')).toBe(false);
    expect(ausgeblendet.some((b) => b.id === 'ansicht:funkplan')).toBe(true);
  });

  it('bietet „Ohne Schicht“ nur an, wenn auch die Einheiten frei sind (LLH-1312)', () => {
    const ohneEinheiten = ansichten(
      kontext({ freigaben: freigabenFixture({ einheiten: { zugriff: false } }) }),
    );
    expect(ohneEinheiten.some((b) => b.id === 'ansicht:ohne-schicht')).toBe(false);
    // Gegenprobe: die übrigen Marken der Kräfte bleiben.
    expect(ohneEinheiten.some((b) => b.id === 'ansicht:fms-tableau')).toBe(true);
    expect(ansichten(kontext()).some((b) => b.id === 'ansicht:ohne-schicht')).toBe(true);
  });

  it('fehlt ohne Einsatz und solange die Freigaben laden', () => {
    expect(ansichten(kontext({ einsatzId: null }))).toEqual([]);
    expect(ansichten(kontext({ freigaben: undefined }))).toEqual([]);
  });

  it('findet die Arbeitsseiten von Stab und Fernmeldewesen über Namen und Schlagworte', () => {
    const k = kontext();
    // LLH-2601: das Modul öffnet den Kommunikationsplan; „Funk“ trifft die Marke „Funkplan“.
    expect(suche(k, 'Funk')[0]).toBe('Funkplan');
    // Das Informationstelefon ist ein Modul (i6k6mzed), keine Marke mehr.
    expect(suche(k, 'Info')).toContain('Informationstelefon');
    expect(ansichten(k).some((b) => b.id === 'ansicht:infotelefon')).toBe(false);
    expect(suche(k, 'sprechgruppe')[0]).toBe('Fernmeldeskizze');
    expect(suche(k, 'Kommunikationsplan')[0]).toBe('Fernmeldewesen');
    expect(suche(k, 'Leitstelle')).toContain('Fernmeldewesen');
    expect(suche(k, 'entscheid')).toContain('Entscheidungen');
    // LLH-1078: wer „Anforderung“ sucht, findet die Nachforderungen über ihre Beschreibung.
    expect(suche(k, 'Anforderung')).toContain('Nachforderungen');
  });

  it('steht direkt hinter „Module“ und ist merkbar', () => {
    expect(GRUPPEN_REIHENFOLGE.indexOf('ansichten')).toBe(
      GRUPPEN_REIHENFOLGE.indexOf('module') + 1,
    );
    const k = kontext({ merkeBefehl: vi.fn() });
    baueBefehle(k)
      .find((b) => b.id === 'ansicht:funkplan')!
      .ausfuehren();
    expect(k.merkeBefehl).toHaveBeenCalledWith('ansicht:funkplan');
  });
});

describe('baueBefehle — Hilfe zur Seite (LLH-1824)', () => {
  it('bietet „Hilfe zu dieser Seite“ und „Tastenkürzel“ an und öffnet den Reiter', () => {
    const oeffneHilfe = vi.fn();
    const b = baueBefehle(kontext({ oeffneHilfe }));
    const seite = b.find((x) => x.id === 'hilfe:seite');
    const kuerzel = b.find((x) => x.id === 'hilfe:kuerzel');
    expect(seite?.label).toBe('Hilfe zu dieser Seite');
    expect(kuerzel?.label).toBe('Tastenkürzel');
    seite!.ausfuehren();
    expect(oeffneHilfe).toHaveBeenLastCalledWith('seite');
    kuerzel!.ausfuehren();
    expect(oeffneHilfe).toHaveBeenLastCalledWith('kuerzel');
  });

  it('ohne Hilfe-Leiste (Hilfeseite, Gerät) fehlen beide', () => {
    const ids = baueBefehle(kontext()).map((x) => x.id);
    expect(ids).not.toContain('hilfe:seite');
    expect(ids).not.toContain('hilfe:kuerzel');
  });

  it('bei Berührung gibt es keine Tastenkürzel', () => {
    const ids = baueBefehle(kontext({ oeffneHilfe: vi.fn(), istBeruehrung: true })).map(
      (x) => x.id,
    );
    expect(ids).toContain('hilfe:seite');
    expect(ids).not.toContain('hilfe:kuerzel');
  });

  it('„hilfe“ findet erst die Hilfe, dann die Hilfe zu dieser Seite', () => {
    const b = baueBefehle(kontext({ oeffneHilfe: vi.fn() }));
    const ids = ordneTreffer(filtereBefehle(b, 'hilfe'), 'hilfe').map((x) => x.id);
    expect(ids.slice(0, 2)).toEqual(['nav:hilfe', 'hilfe:seite']);
  });
});

describe('baueBefehle — Rundgang (LLH-1990)', () => {
  it('mit Starter steht „Rundgang“ in der Palette und startet ihn', () => {
    const starteRundgang = vi.fn();
    const b = baueBefehle(kontext({ starteRundgang })).find((x) => x.id === 'hilfe:rundgang');
    expect(b?.label).toBe('Rundgang');
    b!.ausfuehren!();
    expect(starteRundgang).toHaveBeenCalledOnce();
  });

  it('ohne Starter kein Befehl', () => {
    expect(baueBefehle(kontext()).some((x) => x.id === 'hilfe:rundgang')).toBe(false);
  });
});

describe('baueBefehle — Arbeitsmodus (LLH-2305)', () => {
  const zeilen = (k: BefehlKontext) =>
    baueBefehle(k).filter((b) => b.id.startsWith('ansicht:arbeitsmodus:'));

  it('bietet ETB und Lagekarte im Arbeitsmodus in der Gruppe „Ansichten“ an', () => {
    const k = kontext();
    const z = zeilen(k);
    expect(z.map((b) => [b.id, b.label, b.gruppe, b.ziel])).toEqual([
      [
        'ansicht:arbeitsmodus:etb',
        'ETB im Arbeitsmodus',
        'ansichten',
        '/einsaetze/5/etb?arbeitsmodus=1',
      ],
      [
        'ansicht:arbeitsmodus:lagekarte',
        'Lagekarte im Arbeitsmodus',
        'ansichten',
        '/einsaetze/5/lagekarte?arbeitsmodus=1',
      ],
    ]);
    expect(z[0].schlagworte).toEqual(expect.arrayContaining(['zen', 'vollbild']));
    z[1].ausfuehren();
    expect(k.navigate).toHaveBeenCalledWith('/einsaetze/5/lagekarte?arbeitsmodus=1');
  });

  it('fehlt bei gesperrtem Modul und steht auch ohne Schreibrecht', () => {
    const gesperrt = zeilen(kontext({ freigaben: freigabenFixture({ etb: { zugriff: false } }) }));
    expect(gesperrt.map((b) => b.id)).toEqual(['ansicht:arbeitsmodus:lagekarte']);
    const nurLesen = zeilen(kontext({ darfSchreibenIn: () => false }));
    expect(nurLesen).toHaveLength(2);
  });
});
