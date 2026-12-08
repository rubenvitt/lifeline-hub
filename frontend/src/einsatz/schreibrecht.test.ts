import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  WIEDEREROEFFNEN_STUNDEN,
  darfBeantragen,
  darfErfassungBeantragen,
  darfImEinsatzErfassen,
  darfMeldungKorrigieren,
  darfNachreichenVerwerfen,
  istMitarbeit,
  darfEinsatzWiedereroeffnen,
  darfEinsatzleitungBestimmen,
  darfEinsatzLeiten,
  darfImEinsatzSchreiben,
  darfEinsatzVerwalten,
  darfFuehrungBedienen,
  darfFuehrungUnterschreiben,
  darfModuleVerwalten,
  darfOriginalLaden,
  darfVerwaltung,
  istAdmin,
  istBeobachter,
  istEinsatzLeitung,
  fuehrtHier,
  istSpiegel,
  isEinsatzGesperrt,
  wiedereroeffnenBis,
} from './schreibrecht';

// Wahrheitstabelle für die zentrale Schreibrecht-Regel (LFH-234). Pinnt die beiden bewussten
// Verhaltensentscheidungen: (a) Modul-Schreibwege nur mit Einsatzrolle, die System-Rolle Admin
// zählt dort nicht (LFH-1118, wie der Server), (b) Null-Rolle ohne Schreibrecht.

const aktiv = { status: 'aktiv' as const };
const zu = { status: 'abgeschlossen' as const };
const admin = { system_rolle: 'admin' as const };
const keiner = { system_rolle: 'keiner' as const };

describe('darfImEinsatzSchreiben', () => {
  it('erlaubt Einsatzleitung im aktiven Einsatz', () => {
    expect(darfImEinsatzSchreiben({ ...aktiv, meine_rolle: 'einsatzleitung' })).toBe(true);
  });

  it('erlaubt Führungspersonal im aktiven Einsatz', () => {
    expect(darfImEinsatzSchreiben({ ...aktiv, meine_rolle: 'fuehrungspersonal' })).toBe(true);
  });

  it('verweigert Beobachter', () => {
    expect(darfImEinsatzSchreiben({ ...aktiv, meine_rolle: 'beobachter' })).toBe(false);
  });

  it('verweigert fehlende Einsatz-Rolle (Null-Leak-Tightening ggü. alter B/C-Semantik)', () => {
    expect(darfImEinsatzSchreiben({ ...aktiv, meine_rolle: null })).toBe(false);
  });

  it('kennt keinen Admin-Zweig: der Server lehnt den Admin ohne Schreibrolle mit 403 ab (LFH-1118)', () => {
    // Die Regel nimmt nur den Einsatz; ein Benutzer-Argument (und damit ein Admin-Zweig) passt
    // nicht in die Signatur.
    expect(darfImEinsatzSchreiben).toHaveLength(1);
    // @ts-expect-error — kein Benutzer-Parameter
    expect(darfImEinsatzSchreiben({ ...aktiv, meine_rolle: null }, admin)).toBe(false);
  });

  it('verweigert im abgeschlossenen Einsatz auch der Einsatzleitung (aktiv bleibt vorausgesetzt)', () => {
    expect(darfImEinsatzSchreiben({ ...zu, meine_rolle: 'einsatzleitung' })).toBe(false);
  });

  it('ist fail-closed bei fehlendem Einsatz', () => {
    expect(darfImEinsatzSchreiben(undefined)).toBe(false);
    expect(darfImEinsatzSchreiben(null)).toBe(false);
  });
});

// Einsatzrolle Mitarbeit (LLH-1817): erfasst, ändert sonst nichts.
describe('Mitarbeit (LLH-1817)', () => {
  const spiegel = {
    gegenstelle: 'ELW 1',
    beendet: false,
    antraege_ausstehend: 0,
    antraege_abgelehnt: 0,
    bruchstelle: 0,
  };
  const spiegelBeendet = { ...spiegel, beendet: true };
  const rollen = ['einsatzleitung', 'fuehrungspersonal', 'mitarbeit', 'beobachter', null] as const;
  const erfasst = (r: (typeof rollen)[number]) =>
    r === 'einsatzleitung' || r === 'fuehrungspersonal' || r === 'mitarbeit';
  const schreibt = (r: (typeof rollen)[number]) =>
    r === 'einsatzleitung' || r === 'fuehrungspersonal';

  it.each(rollen)(
    'Rolle %s: Wahrheitstabelle für aktiv, abgeschlossen, Spiegel, Spiegel beendet',
    (r) => {
      expect(darfImEinsatzErfassen({ ...aktiv, meine_rolle: r })).toBe(erfasst(r));
      expect(darfImEinsatzErfassen({ ...zu, meine_rolle: r })).toBe(false);
      expect(darfImEinsatzErfassen({ ...aktiv, meine_rolle: r, spiegel })).toBe(false);
      expect(darfImEinsatzErfassen({ ...aktiv, meine_rolle: r, spiegel: spiegelBeendet })).toBe(
        false,
      );

      expect(darfErfassungBeantragen({ ...aktiv, meine_rolle: r })).toBe(erfasst(r));
      expect(darfErfassungBeantragen({ ...zu, meine_rolle: r })).toBe(false);
      expect(darfErfassungBeantragen({ ...aktiv, meine_rolle: r, spiegel })).toBe(erfasst(r));
      expect(darfErfassungBeantragen({ ...aktiv, meine_rolle: r, spiegel: spiegelBeendet })).toBe(
        false,
      );

      // Die engeren Gates bleiben für Mitarbeit zu.
      expect(darfImEinsatzSchreiben({ ...aktiv, meine_rolle: r })).toBe(schreibt(r));
      expect(darfBeantragen({ ...aktiv, meine_rolle: r, spiegel })).toBe(schreibt(r));
      expect(darfNachreichenVerwerfen({ ...aktiv, meine_rolle: r })).toBe(schreibt(r));
    },
  );

  it('erkennt Mitarbeit nur an der Rolle', () => {
    expect(istMitarbeit({ ...aktiv, meine_rolle: 'mitarbeit' })).toBe(true);
    expect(istMitarbeit({ ...aktiv, meine_rolle: 'fuehrungspersonal' })).toBe(false);
    expect(istMitarbeit(undefined)).toBe(false);
  });

  it('korrigiert eine Meldung nur an der eigenen, die weder in der Lage steht noch Lagemeldung ist', () => {
    const e = { ...aktiv, meine_rolle: 'mitarbeit' as const };
    const eigene = { erfasst_von_id: 5, lagerelevant: false, meldungsart: 'anfrage' as const };
    expect(darfMeldungKorrigieren(e, eigene, 5)).toBe(true);
    expect(darfMeldungKorrigieren(e, eigene, 6)).toBe(false);
    expect(darfMeldungKorrigieren(e, eigene, undefined)).toBe(false);
    expect(darfMeldungKorrigieren(e, { ...eigene, lagerelevant: true }, 5)).toBe(false);
    expect(darfMeldungKorrigieren(e, { ...eigene, meldungsart: 'lagemeldung' }, 5)).toBe(false);
    expect(darfMeldungKorrigieren({ ...zu, meine_rolle: 'mitarbeit' }, eigene, 5)).toBe(false);
    expect(darfMeldungKorrigieren({ ...e, spiegel }, eigene, 5)).toBe(false);
    expect(darfMeldungKorrigieren({ ...aktiv, meine_rolle: 'beobachter' }, eigene, 5)).toBe(false);
    // Wer schreiben darf, korrigiert jede.
    const el = { ...aktiv, meine_rolle: 'einsatzleitung' as const };
    expect(darfMeldungKorrigieren(el, { ...eigene, lagerelevant: true }, 6)).toBe(true);
  });

  it('ist fail-closed bei fehlendem Einsatz', () => {
    expect(darfImEinsatzErfassen(undefined)).toBe(false);
    expect(darfErfassungBeantragen(null)).toBe(false);
  });
});

// LLH-1675: Wann eine Seite „Nur Ansicht“ mit Grund zeigt, ohne dass die Rolle ihn trägt.
describe('isEinsatzGesperrt', () => {
  const spiegel = {
    gegenstelle: 'ELW 1',
    beendet: false,
    antraege_ausstehend: 0,
    antraege_abgelehnt: 0,
    bruchstelle: 0,
  };
  it('sperrt den abgeschlossenen Einsatz und den Spiegel, auch für die Einsatzleitung', () => {
    expect(isEinsatzGesperrt({ ...zu, meine_rolle: 'einsatzleitung' })).toBe(true);
    expect(isEinsatzGesperrt({ ...aktiv, meine_rolle: 'einsatzleitung', spiegel })).toBe(true);
  });
  it('nicht den aktiven eigenen Einsatz, auch ohne Rolle', () => {
    expect(isEinsatzGesperrt({ ...aktiv, meine_rolle: 'einsatzleitung' })).toBe(false);
    expect(isEinsatzGesperrt({ ...aktiv, meine_rolle: null, spiegel: null })).toBe(false);
  });
});

describe('darfEinsatzLeiten', () => {
  it('erlaubt die Einsatzleitung im aktiven Einsatz', () => {
    expect(darfEinsatzLeiten({ ...aktiv, meine_rolle: 'einsatzleitung' })).toBe(true);
  });

  it('kennt keinen Admin-Zweig: der Server lehnt den Admin ohne Einsatzleitung mit 403 ab (LFH-1118)', () => {
    expect(darfEinsatzLeiten).toHaveLength(1);
    // @ts-expect-error — kein Benutzer-Parameter
    expect(darfEinsatzLeiten({ ...aktiv, meine_rolle: 'fuehrungspersonal' }, admin)).toBe(false);
  });

  it('verweigert Führungspersonal und Beobachter', () => {
    expect(darfEinsatzLeiten({ ...aktiv, meine_rolle: 'fuehrungspersonal' })).toBe(false);
    expect(darfEinsatzLeiten({ ...aktiv, meine_rolle: 'beobachter' })).toBe(false);
  });

  it('verweigert im abgeschlossenen Einsatz', () => {
    expect(darfEinsatzLeiten({ ...zu, meine_rolle: 'einsatzleitung' })).toBe(false);
  });

  it('ist fail-closed bei fehlendem Einsatz', () => {
    expect(darfEinsatzLeiten(undefined)).toBe(false);
  });
});

describe('darfModuleVerwalten (LFH-995)', () => {
  const eigeneOrg = { ...aktiv, org_id: 1 };
  const adminOrg1 = { system_rolle: 'admin' as const, org_id: 1 };
  const adminOrg2 = { system_rolle: 'admin' as const, org_id: 2 };

  it('erlaubt die Einsatzleitung, auch als Admin einer fremden Org', () => {
    expect(darfModuleVerwalten({ ...eigeneOrg, meine_rolle: 'einsatzleitung' }, undefined)).toBe(
      true,
    );
    expect(darfModuleVerwalten({ ...eigeneOrg, meine_rolle: 'einsatzleitung' }, adminOrg2)).toBe(
      true,
    );
  });

  it('erlaubt den Admin nur in der Org des Einsatzes', () => {
    expect(darfModuleVerwalten({ ...eigeneOrg, meine_rolle: null }, adminOrg1)).toBe(true);
    expect(darfModuleVerwalten({ ...eigeneOrg, meine_rolle: null }, adminOrg2)).toBe(false);
    expect(darfModuleVerwalten({ ...eigeneOrg, meine_rolle: 'fuehrungspersonal' }, adminOrg2)).toBe(
      false,
    );
  });

  it('verweigert im abgeschlossenen Einsatz und ohne Einsatz', () => {
    expect(
      darfModuleVerwalten(
        { status: 'abgeschlossen', org_id: 1, meine_rolle: 'einsatzleitung' },
        adminOrg1,
      ),
    ).toBe(false);
    expect(darfModuleVerwalten(undefined, adminOrg1)).toBe(false);
  });
});

describe('darfEinsatzVerwalten (LFH-1066)', () => {
  const eigeneOrg = { ...aktiv, org_id: 1 };
  const adminOrg1 = { system_rolle: 'admin' as const, org_id: 1 };
  const adminOrg2 = { system_rolle: 'admin' as const, org_id: 2 };
  const keinerOrg2 = { system_rolle: 'keiner' as const, org_id: 2 };

  it('erlaubt Einsatzverwaltung und Führungspersonal, auch über die Org-Grenze', () => {
    for (const meine_rolle of ['einsatzleitung', 'fuehrungspersonal'] as const) {
      expect(darfEinsatzVerwalten({ ...eigeneOrg, meine_rolle }, keinerOrg2)).toBe(true);
      expect(darfEinsatzVerwalten({ ...eigeneOrg, meine_rolle }, adminOrg2)).toBe(true);
    }
  });

  it('erlaubt den Admin ohne Schreibrolle nur in der Org des Einsatzes', () => {
    expect(darfEinsatzVerwalten({ ...eigeneOrg, meine_rolle: null }, adminOrg1)).toBe(true);
    expect(darfEinsatzVerwalten({ ...eigeneOrg, meine_rolle: 'beobachter' }, adminOrg1)).toBe(true);
    expect(darfEinsatzVerwalten({ ...eigeneOrg, meine_rolle: null }, adminOrg2)).toBe(false);
    expect(darfEinsatzVerwalten({ ...eigeneOrg, meine_rolle: 'beobachter' }, adminOrg2)).toBe(
      false,
    );
  });

  it('verweigert Beobachter ohne Admin, den abgeschlossenen Einsatz und fehlende Daten', () => {
    expect(darfEinsatzVerwalten({ ...eigeneOrg, meine_rolle: 'beobachter' }, keinerOrg2)).toBe(
      false,
    );
    expect(
      darfEinsatzVerwalten(
        { status: 'abgeschlossen', org_id: 1, meine_rolle: 'einsatzleitung' },
        adminOrg1,
      ),
    ).toBe(false);
    expect(darfEinsatzVerwalten(undefined, adminOrg1)).toBe(false);
    expect(darfEinsatzVerwalten({ ...eigeneOrg, meine_rolle: null }, undefined)).toBe(false);
  });
});

describe('istEinsatzLeitung (strikt EL, aktiv-frei, ohne Admin)', () => {
  it('ist wahr für die Einsatzleitung – unabhängig vom Status', () => {
    expect(istEinsatzLeitung({ ...aktiv, meine_rolle: 'einsatzleitung' })).toBe(true);
    expect(istEinsatzLeitung({ ...zu, meine_rolle: 'einsatzleitung' })).toBe(true);
  });

  it('schließt Admin und Führungspersonal/Beobachter aus (EL-Read-Gate ohne Admin-Delta)', () => {
    expect(istEinsatzLeitung({ ...aktiv, meine_rolle: 'fuehrungspersonal' })).toBe(false);
    expect(istEinsatzLeitung({ ...aktiv, meine_rolle: 'beobachter' })).toBe(false);
    expect(istEinsatzLeitung({ ...aktiv, meine_rolle: null })).toBe(false);
  });

  it('ist fail-closed bei fehlendem Einsatz', () => {
    expect(istEinsatzLeitung(undefined)).toBe(false);
  });
});

describe('istBeobachter', () => {
  it('unterscheidet Beobachter von anderen Rollen', () => {
    expect(istBeobachter({ ...aktiv, meine_rolle: 'beobachter' })).toBe(true);
    expect(istBeobachter({ ...aktiv, meine_rolle: 'einsatzleitung' })).toBe(false);
    expect(istBeobachter({ ...aktiv, meine_rolle: null })).toBe(false);
    expect(istBeobachter(undefined)).toBe(false);
  });
});

describe('istAdmin', () => {
  it('erkennt die System-Admin-Rolle', () => {
    expect(istAdmin(admin)).toBe(true);
    expect(istAdmin(keiner)).toBe(false);
    expect(istAdmin(undefined)).toBe(false);
    expect(istAdmin(null)).toBe(false);
  });
});

// ORG-Achse (LFH-328) — bewusst ohne Einsatz-Argument: `darfVerwaltung` kennt weder `status`
// noch `meine_rolle`. Wahrheitstabelle über die zwei Benutzer-Felder.
describe('darfVerwaltung', () => {
  it('öffnet die Verwaltung für System-Admin UND Führungskraft', () => {
    expect(darfVerwaltung({ system_rolle: 'admin', org_rolle: 'keine' })).toBe(true);
    expect(darfVerwaltung({ system_rolle: 'keiner', org_rolle: 'fuehrungskraft' })).toBe(true);
    expect(darfVerwaltung({ system_rolle: 'admin', org_rolle: 'fuehrungskraft' })).toBe(true);
  });
  it('sperrt Benutzer ohne beide Rollen und fehlende Kontexte', () => {
    expect(darfVerwaltung({ system_rolle: 'keiner', org_rolle: 'keine' })).toBe(false);
    expect(darfVerwaltung(undefined)).toBe(false);
    expect(darfVerwaltung(null)).toBe(false);
  });
});

describe('darfOriginalLaden (LFH-747)', () => {
  it('erlaubt die Einsatzleitung, auch im abgeschlossenen Einsatz', () => {
    expect(darfOriginalLaden({ ...aktiv, meine_rolle: 'einsatzleitung' })).toBe(true);
    expect(darfOriginalLaden({ ...zu, meine_rolle: 'einsatzleitung' })).toBe(true);
  });

  it('erlaubt den System-Admin ohne Einsatz-Rolle', () => {
    expect(darfOriginalLaden({ ...zu, meine_rolle: null }, admin)).toBe(true);
  });

  it('verweigert Führungspersonal, Beobachter und Unbekannte', () => {
    expect(darfOriginalLaden({ ...aktiv, meine_rolle: 'fuehrungspersonal' }, keiner)).toBe(false);
    expect(darfOriginalLaden({ ...aktiv, meine_rolle: 'beobachter' }, keiner)).toBe(false);
    expect(darfOriginalLaden(undefined, undefined)).toBe(false);
  });
});

// Führung je Einsatz (LLH-1491, Spec `instanz-fuehrung`): führt eine gekoppelte Instanz, ist der
// Einsatz hier ein Spiegel, und nur der Spiegel sperrt (LLH-1641). Bedienen darf die Führung die
// Einsatzleitung oder der Admin der Einsatz-Org, auch am abgeschlossenen Einsatz.
describe('Führung je Einsatz (LLH-1491)', () => {
  const hier = { fuehrend: true, bei: 'ELW 1', epoche: 1, offen: false, beendet: false };
  const hub = { fuehrend: false, bei: 'Hub Nord', epoche: 3, offen: false, beendet: false };
  const el = { ...aktiv, meine_rolle: 'einsatzleitung' as const };
  const orgAdmin = { ...admin, org_id: 1 };
  const orgKeiner = { ...keiner, org_id: 1 };

  it('ohne Akte und mit eigener Führung schreibt die Instanz', () => {
    expect(fuehrtHier(undefined)).toBe(true);
    expect(fuehrtHier({})).toBe(true);
    expect(fuehrtHier({ fuehrung: hier })).toBe(true);
    expect(darfImEinsatzSchreiben({ ...el, fuehrung: hier })).toBe(true);
  });

  it('führt eine andere Instanz, sperrt der Spiegel Schreiben, Leiten und Verwalten (LLH-1641)', () => {
    const spiegel = {
      gegenstelle: 'Hub Nord',
      beendet: false,
      antraege_ausstehend: 0,
      antraege_abgelehnt: 0,
      bruchstelle: 0,
    };
    expect(fuehrtHier({ fuehrung: hub })).toBe(false);
    expect(darfImEinsatzSchreiben({ ...el, fuehrung: hub, spiegel })).toBe(false);
    expect(darfEinsatzLeiten({ ...el, fuehrung: hub, spiegel })).toBe(false);
    expect(darfEinsatzVerwalten({ ...el, org_id: 1, fuehrung: hub, spiegel }, orgAdmin)).toBe(
      false,
    );
    expect(darfModuleVerwalten({ ...el, org_id: 1, fuehrung: hub, spiegel }, orgAdmin)).toBe(false);
    expect(darfBeantragen({ ...el, fuehrung: hub, spiegel })).toBe(true);
  });

  it('die Akte allein sperrt nicht: eine Schranke, der Spiegel (LLH-1641)', () => {
    expect(darfImEinsatzSchreiben({ ...el, fuehrung: hub })).toBe(true);
    expect(darfBeantragen({ ...el, fuehrung: hub })).toBe(true);
  });

  it('die Führung bedienen Einsatzleitung und Admin der Einsatz-Org, unabhängig von Status und Führung', () => {
    expect(darfFuehrungBedienen({ ...el, org_id: 1, fuehrung: hub }, orgKeiner)).toBe(true);
    expect(
      darfFuehrungBedienen({ ...zu, meine_rolle: 'einsatzleitung', org_id: 1 }, orgKeiner),
    ).toBe(true);
    expect(
      darfFuehrungBedienen({ ...aktiv, meine_rolle: null, org_id: 1 }, { ...admin, org_id: 1 }),
    ).toBe(true);
    expect(
      darfFuehrungBedienen({ ...aktiv, meine_rolle: null, org_id: 1 }, { ...admin, org_id: 2 }),
    ).toBe(false);
    expect(
      darfFuehrungBedienen(
        { ...aktiv, meine_rolle: 'fuehrungspersonal', org_id: 1 },
        { ...keiner, org_id: 1 },
      ),
    ).toBe(false);
    expect(darfFuehrungBedienen(undefined, orgAdmin)).toBe(false);
  });

  it('mit eigener Unterschrift übernimmt nur ein Admin der Einsatz-Org (LLH-1676)', () => {
    const e = { ...el, org_id: 1, fuehrung: hub };
    expect(darfFuehrungUnterschreiben(e, { ...admin, org_id: 1 })).toBe(true);
    expect(darfFuehrungUnterschreiben(e, { ...admin, org_id: 2 })).toBe(false);
    expect(darfFuehrungUnterschreiben(e, { ...keiner, org_id: 1 })).toBe(false);
    expect(darfFuehrungUnterschreiben(undefined, { ...admin, org_id: 1 })).toBe(false);
  });
});

// Spiegel (LLH-1492, design.md D13): eine andere Instanz führt den Einsatz. Die Bedienung ist wie
// beim Beobachter, nur die beantragbaren Erfassungen bleiben offen (`darfBeantragen`).
describe('Spiegel (LLH-1492, D13)', () => {
  const spiegel = {
    gegenstelle: 'ELW 1',
    letzter_abgleich_at: '2026-11-10 08:00:00',
    beendet: false,
    antraege_ausstehend: 0,
    antraege_abgelehnt: 0,
    bruchstelle: 0,
  };
  const el = { ...aktiv, meine_rolle: 'einsatzleitung' as const, spiegel };
  const fuePers = { ...aktiv, meine_rolle: 'fuehrungspersonal' as const, spiegel };

  it('erkennt den Spiegel am Feld spiegel', () => {
    expect(istSpiegel(el)).toBe(true);
    expect(istSpiegel({ ...aktiv, meine_rolle: 'einsatzleitung', spiegel: null })).toBe(false);
    expect(istSpiegel({ ...aktiv, meine_rolle: 'einsatzleitung' })).toBe(false);
    expect(istSpiegel(undefined)).toBe(false);
  });

  it('sperrt Schreiben und Leiten wie beim Beobachter', () => {
    expect(darfImEinsatzSchreiben(el)).toBe(false);
    expect(darfImEinsatzSchreiben(fuePers)).toBe(false);
    expect(darfEinsatzLeiten(el)).toBe(false);
  });

  it('sperrt Verwaltung und Module, auch für den Admin der Org', () => {
    const adminOrg1 = { system_rolle: 'admin' as const, org_id: 1 };
    expect(darfEinsatzVerwalten({ ...el, org_id: 1 }, adminOrg1)).toBe(false);
    expect(darfModuleVerwalten({ ...el, org_id: 1 }, adminOrg1)).toBe(false);
    expect(darfEinsatzVerwalten({ ...el, meine_rolle: null, org_id: 1 }, adminOrg1)).toBe(false);
  });

  it('darfBeantragen: Schreibrollen im aktiven Spiegel', () => {
    expect(darfBeantragen(el)).toBe(true);
    expect(darfBeantragen(fuePers)).toBe(true);
  });

  it('darfBeantragen: nicht für Beobachter, ohne Rolle, abgeschlossen oder nach beendetem Abgleich', () => {
    expect(darfBeantragen({ ...el, meine_rolle: 'beobachter' })).toBe(false);
    expect(darfBeantragen({ ...el, meine_rolle: null })).toBe(false);
    expect(darfBeantragen({ ...el, status: 'abgeschlossen' })).toBe(false);
    expect(darfBeantragen({ ...el, spiegel: { ...spiegel, beendet: true } })).toBe(false);
    expect(darfBeantragen(undefined)).toBe(false);
  });

  it('darfBeantragen gleicht ohne Spiegel dem Schreibrecht', () => {
    for (const meine_rolle of [
      'einsatzleitung',
      'fuehrungspersonal',
      'beobachter',
      null,
    ] as const) {
      for (const status of ['aktiv', 'abgeschlossen'] as const) {
        const e = { status, meine_rolle };
        expect(darfBeantragen(e)).toBe(darfImEinsatzSchreiben(e));
      }
    }
  });
});

describe('darfEinsatzWiedereroeffnen (LLH-1814)', () => {
  // Abgeschlossen um 10:00 UTC; die Frist endet 24 Stunden später.
  const abgeschlossen = {
    status: 'abgeschlossen' as const,
    abgeschlossen_at: '2026-11-16 10:00:00',
    org_id: 1,
  };
  const zweiStundenDanach = Date.parse('2026-11-16T12:00:00Z');
  const adminDerOrg = { system_rolle: 'admin' as const, org_id: 1 };
  const adminFremd = { system_rolle: 'admin' as const, org_id: 2 };
  const ohneSystemrolle = { system_rolle: 'keiner' as const, org_id: 1 };

  it('erlaubt der Einsatzleitung binnen der Frist', () => {
    expect(
      darfEinsatzWiedereroeffnen(
        { ...abgeschlossen, meine_rolle: 'einsatzleitung' },
        ohneSystemrolle,
        zweiStundenDanach,
      ),
    ).toBe(true);
  });

  it('erlaubt dem System-Admin der Einsatz-Org auch ohne Einsatzrolle', () => {
    expect(
      darfEinsatzWiedereroeffnen(
        { ...abgeschlossen, meine_rolle: null },
        adminDerOrg,
        zweiStundenDanach,
      ),
    ).toBe(true);
  });

  it('verweigert dem System-Admin einer fremden Org', () => {
    expect(
      darfEinsatzWiedereroeffnen(
        { ...abgeschlossen, meine_rolle: null },
        adminFremd,
        zweiStundenDanach,
      ),
    ).toBe(false);
  });

  it.each(['fuehrungspersonal', 'beobachter', null] as const)('verweigert %s', (meine_rolle) => {
    expect(
      darfEinsatzWiedereroeffnen(
        { ...abgeschlossen, meine_rolle },
        ohneSystemrolle,
        zweiStundenDanach,
      ),
    ).toBe(false);
  });

  it('verweigert am Spiegel, auch der Einsatzleitung', () => {
    expect(
      darfEinsatzWiedereroeffnen(
        {
          ...abgeschlossen,
          meine_rolle: 'einsatzleitung',
          spiegel: {
            gegenstelle: 'Hub Nord',
            beendet: false,
            antraege_ausstehend: 0,
            antraege_abgelehnt: 0,
            bruchstelle: 0,
          },
        },
        adminDerOrg,
        zweiStundenDanach,
      ),
    ).toBe(false);
  });

  it('verweigert an einem aktiven Einsatz', () => {
    expect(
      darfEinsatzWiedereroeffnen(
        { status: 'aktiv', abgeschlossen_at: null, org_id: 1, meine_rolle: 'einsatzleitung' },
        adminDerOrg,
        zweiStundenDanach,
      ),
    ).toBe(false);
  });

  it('endet an der Fristgrenze: eine Sekunde davor ja, auf der Grenze nein', () => {
    const el = { ...abgeschlossen, meine_rolle: 'einsatzleitung' as const };
    expect(darfEinsatzWiedereroeffnen(el, null, Date.parse('2026-11-17T09:59:59Z'))).toBe(true);
    expect(darfEinsatzWiedereroeffnen(el, null, Date.parse('2026-11-17T10:00:00Z'))).toBe(false);
    expect(darfEinsatzWiedereroeffnen(el, null, Date.parse('2026-11-17T11:00:00Z'))).toBe(false);
  });

  it('verweigert ohne lesbaren Abschlusszeitpunkt (fail-closed)', () => {
    const el = { ...abgeschlossen, meine_rolle: 'einsatzleitung' as const };
    expect(
      darfEinsatzWiedereroeffnen({ ...el, abgeschlossen_at: null }, null, zweiStundenDanach),
    ).toBe(false);
    expect(
      darfEinsatzWiedereroeffnen({ ...el, abgeschlossen_at: 'kaputt' }, null, zweiStundenDanach),
    ).toBe(false);
    expect(darfEinsatzWiedereroeffnen(undefined, adminDerOrg, zweiStundenDanach)).toBe(false);
  });

  it('nennt das Ende der Frist als Wire-Zeit (UTC)', () => {
    expect(wiedereroeffnenBis(abgeschlossen)).toBe('2026-11-17 10:00:00');
    expect(wiedereroeffnenBis({ abgeschlossen_at: null })).toBeNull();
  });

  it('hält die Frist gleich der Schonfrist des Servers (NACHLAUF_STUNDEN)', () => {
    // Gelesen wird die Quelle, damit eine dort geänderte Zahl hier rot wird statt still
    // auseinanderzulaufen; der Server bleibt die Wahrheit.
    const quelle = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '../../../src/einsatz/berechtigung.rs'),
      'utf8',
    );
    const treffer = /pub const NACHLAUF_STUNDEN: i64 = (\d+);/.exec(quelle);
    expect(treffer).not.toBeNull();
    expect(WIEDEREROEFFNEN_STUNDEN).toBe(Number(treffer![1]));
  });
});

describe('darfEinsatzleitungBestimmen (LLH-2283, Notweg)', () => {
  const offen = { ...aktiv, meine_rolle: null, org_id: 1 };
  const fk = { ...keiner, org_rolle: 'fuehrungskraft' as const, org_id: 1 };
  const ohne = { ...keiner, org_rolle: 'keine' as const, org_id: 1 };
  const orgAdmin = { ...admin, org_rolle: 'keine' as const, org_id: 1 };
  const spiegel = {
    gegenstelle: 'Hub Nord',
    beendet: false,
    antraege_ausstehend: 0,
    antraege_abgelehnt: 0,
    bruchstelle: 0,
  };

  it('System-Admin und Führungskraft der Einsatz-Org dürfen', () => {
    expect(darfEinsatzleitungBestimmen(offen, orgAdmin)).toBe(true);
    expect(darfEinsatzleitungBestimmen(offen, fk)).toBe(true);
    expect(darfEinsatzleitungBestimmen({ ...offen, meine_rolle: 'beobachter' }, fk)).toBe(true);
  });

  it('fremde Org, ohne Org-Rolle, Spiegel oder abgeschlossen: nein', () => {
    expect(darfEinsatzleitungBestimmen(offen, { ...fk, org_id: 2 })).toBe(false);
    expect(darfEinsatzleitungBestimmen(offen, ohne)).toBe(false);
    expect(darfEinsatzleitungBestimmen({ ...offen, meine_rolle: 'einsatzleitung' }, ohne)).toBe(
      false,
    );
    expect(darfEinsatzleitungBestimmen({ ...offen, spiegel }, fk)).toBe(false);
    expect(darfEinsatzleitungBestimmen({ ...offen, status: 'abgeschlossen' }, fk)).toBe(false);
    expect(darfEinsatzleitungBestimmen(offen, null)).toBe(false);
  });
});
