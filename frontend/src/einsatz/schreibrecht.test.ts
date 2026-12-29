import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { EinsatzAnzeige, EinsatzRolle } from '../api/types';
import { geraeteRechteFuer, rechteFuer } from '../test/rechte';
import { EINSATZ_RECHTE, ERFASSBARE_MODULE } from './rechte';
import {
  WIEDEREROEFFNEN_STUNDEN,
  darfBeantragen,
  darfEinsatzVerwalten,
  darfEinsatzWiedereroeffnen,
  darfEinsatzleitungBestimmen,
  darfErfassungBeantragen,
  darfFuehrungBedienen,
  darfFuehrungUnterschreiben,
  darfImEinsatzErfassen,
  darfImEinsatzSchreiben,
  darfLeitungsaktion,
  darfMeldungKorrigieren,
  darfModuleVerwalten,
  darfNachreichenVerwerfen,
  darfOriginalLaden,
  darfVerwaltung,
  darfZielmodulBeantragen,
  darfZielmodulErfassen,
  darfZielmodulSchreiben,
  darfZugriffVerwalten,
  fuehrtHier,
  hatRecht,
  isEinsatzGesperrt,
  istAdmin,
  istSpiegel,
  nurErfassen,
  wiedereroeffnenBis,
} from './schreibrecht';

// Wahrheitstabelle für die zentrale Schreibrecht-Regel (LFH-234, seit LLH-2282 über die Rechte
// des Einsatzkopfs). Pinnt die bewussten Verhaltensentscheidungen: (a) Modul-Schreibwege nur mit
// Recht aus der Mitgliedschaft, die System-Rolle Admin zählt dort nicht (LFH-1118, wie der
// Server), (b) ohne Rechte kein Schreibrecht, (c) die Rolle entscheidet nichts, nur die Rechte.

const admin = { system_rolle: 'admin' as const };
const keiner = { system_rolle: 'keiner' as const };
/** Ein aktiver Einsatz mit den Rechten der mitgelieferten Rolle. */
const mit = (rolle: EinsatzRolle | null, status: 'aktiv' | 'abgeschlossen' = 'aktiv') => ({
  status,
  meine_rechte: rechteFuer(rolle),
});
const spiegel = {
  gegenstelle: 'ELW 1',
  beendet: false,
  antraege_ausstehend: 0,
  antraege_abgelehnt: 0,
  bruchstelle: 0,
};
const spiegelBeendet = { ...spiegel, beendet: true };

describe('Rechte des Einsatzkopfs (LLH-2282)', () => {
  it('hatRecht fragt nur die Menge, nie die Rolle', () => {
    const e = { meine_rolle: 'beobachter' as const, meine_rechte: ['incident:members'] };
    expect(hatRecht(e, 'incident:members')).toBe(true);
    expect(hatRecht(e, 'incident:edit')).toBe(false);
    expect(hatRecht(mit('einsatzleitung'), 'incident:command')).toBe(true);
    expect(hatRecht(mit('einsatzleitung'), 'incident:exercise')).toBe(true);
    expect(hatRecht(mit('fuehrungspersonal'), 'incident:exercise')).toBe(false);
    expect(hatRecht(undefined, 'incident:edit')).toBe(false);
    expect(hatRecht(null, 'incident:edit')).toBe(false);
  });

  it('eigene Rolle schreibt nur in ihren Modulen', () => {
    // Die Grundstufe einer eigenen Rolle mit nur einem Modul ist Beobachter (`grundstufe`).
    const s2 = {
      status: 'aktiv' as const,
      meine_rolle: 'beobachter' as const,
      meine_rechte: ['module:lagekarte:write', 'module:etb:record'],
    };
    expect(darfImEinsatzSchreiben(s2, 'lagekarte')).toBe(true);
    expect(darfImEinsatzSchreiben(s2, 'einheiten')).toBe(false);
    expect(darfImEinsatzSchreiben(s2, 'etb')).toBe(false);
    expect(darfImEinsatzErfassen(s2, 'lagekarte')).toBe(true);
    expect(darfImEinsatzErfassen(s2, 'etb')).toBe(true);
    expect(darfImEinsatzErfassen(s2, 'chat')).toBe(false);
    // `null` = in irgendeinem Modul, wie das Gate ohne Modul (Kopfdaten, Anhänge).
    expect(darfImEinsatzSchreiben(s2, null)).toBe(true);
    expect(darfImEinsatzErfassen(s2, null)).toBe(true);
    expect(darfBeantragen(s2, 'lagekarte')).toBe(true);
    expect(darfBeantragen(s2, 'personen')).toBe(false);
    expect(darfErfassungBeantragen(s2, 'etb')).toBe(true);
    expect(darfErfassungBeantragen(s2, 'meldungen')).toBe(false);
    // Die nicht ausblendbaren Module tragen keine Modulrechte; dort schreibt `incident:edit`.
    expect(darfImEinsatzSchreiben(s2, 'einsatz-einstellungen')).toBe(false);
    expect(
      darfImEinsatzSchreiben({ ...s2, meine_rechte: ['incident:edit'] }, 'einsatz-einstellungen'),
    ).toBe(true);
    expect(darfImEinsatzSchreiben({ ...s2, meine_rechte: ['incident:edit'] }, null)).toBe(false);
    // Kein Recht auf den Einsatz folgt aus einem Modulrecht.
    expect(darfZugriffVerwalten(s2)).toBe(false);
  });

  it('schreiben schließt erfassen ein, auch bei unvollständiger Menge', () => {
    const nurWrite = { status: 'aktiv' as const, meine_rechte: ['module:chat:write'] };
    expect(darfImEinsatzErfassen(nurWrite, 'chat')).toBe(true);
    expect(darfErfassungBeantragen(nurWrite, 'chat')).toBe(true);
    expect(nurErfassen(nurWrite, 'chat')).toBe(false);
  });

  it('nurErfassen gilt je Modul', () => {
    const e = {
      status: 'aktiv' as const,
      meine_rechte: ['module:etb:record', 'module:chat:write', 'module:chat:record'],
    };
    expect(nurErfassen(e, 'etb')).toBe(true);
    expect(nurErfassen(e, 'chat')).toBe(false);
    expect(nurErfassen(e, 'meldungen')).toBe(false);
    // Über alle Module: erfasst irgendwo, schreibt nirgends — wie `erfasst_nur(None)`.
    expect(nurErfassen(e, null)).toBe(false);
    expect(nurErfassen({ meine_rechte: ['module:etb:record'] }, null)).toBe(true);
    expect(nurErfassen(mit('mitarbeit'), 'meldungen')).toBe(true);
    expect(nurErfassen(mit('fuehrungspersonal'), 'meldungen')).toBe(false);
    expect(nurErfassen(mit('beobachter'), 'meldungen')).toBe(false);
    expect(nurErfassen(undefined, 'etb')).toBe(false);
  });

  it('Gerät mit Rechten seiner Ansicht', () => {
    // Ein Gerät ist nie Mitglied: der Server schickt die Rechte seiner Ansicht ohne Führung.
    const tablet = {
      status: 'aktiv' as const,
      meine_rolle: 'fuehrungspersonal' as const,
      meine_rechte: geraeteRechteFuer('fuehrungspersonal'),
    };
    expect(darfImEinsatzSchreiben(tablet, 'unfallhilfsstellen')).toBe(true);
    expect(darfImEinsatzSchreiben(tablet, 'personen')).toBe(true);
    expect(darfBeantragen(tablet, 'meldungen')).toBe(true);
    expect(hatRecht(tablet, 'incident:leadership')).toBe(false);
    expect(darfZugriffVerwalten(tablet)).toBe(false);
    const lagemonitor = {
      status: 'aktiv' as const,
      meine_rolle: 'beobachter' as const,
      meine_rechte: geraeteRechteFuer('beobachter'),
    };
    expect(darfImEinsatzSchreiben(lagemonitor, null)).toBe(false);
    expect(darfImEinsatzErfassen(lagemonitor, null)).toBe(false);
  });

  it('Spiegel sperrt weiter', () => {
    const el = { ...mit('einsatzleitung'), spiegel };
    expect(darfImEinsatzSchreiben(el, 'lagekarte')).toBe(false);
    expect(darfImEinsatzErfassen(el, 'etb')).toBe(false);
    expect(darfZugriffVerwalten(el)).toBe(false);
    expect(darfLeitungsaktion(el, 'incident:devices')).toBe(false);
    expect(darfModuleVerwalten({ ...el, org_id: 1 }, { ...admin, org_id: 1 })).toBe(false);
    expect(darfEinsatzVerwalten({ ...el, org_id: 1 }, { ...admin, org_id: 1 })).toBe(false);
    // Offen bleiben die beantragbaren Erfassungen, solange der Abgleich läuft.
    expect(darfBeantragen(el, 'personen')).toBe(true);
    expect(darfErfassungBeantragen(el, 'etb')).toBe(true);
    expect(darfBeantragen({ ...el, spiegel: spiegelBeendet }, 'personen')).toBe(false);
    expect(darfErfassungBeantragen({ ...el, spiegel: spiegelBeendet }, 'etb')).toBe(false);
    expect(isEinsatzGesperrt(el)).toBe(true);
  });

  it('spiegelt die Schlüssel des Backend-Katalogs (`crates/lifeline-einsatz/src/einsatz/recht.rs`)', () => {
    const quelle = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        '../../../crates/lifeline-einsatz/src/einsatz/recht.rs',
      ),
      'utf8',
    );
    const einsatzRechte = [...quelle.matchAll(/=> "(incident:[a-z_]+)",/g)].map((m) => m[1]);
    expect(einsatzRechte).toEqual([...EINSATZ_RECHTE]);
    const erfassbar = /const ERFASSBARE_MODULE: \[&str; \d+\] = \[([^\]]*)\];/.exec(quelle);
    expect(erfassbar).not.toBeNull();
    expect([...erfassbar![1].matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual([
      ...ERFASSBARE_MODULE,
    ]);
  });
});

describe('darfZielmodulSchreiben (Querwege, LLH-2282)', () => {
  // „S2 Lage“ aus dem Entwurf: schreibt die Lagekarte, sonst nichts.
  const s2 = { status: 'aktiv' as const, meine_rechte: ['module:lagekarte:write'] };
  const s2MitEvakuierung = {
    ...s2,
    meine_rechte: [...s2.meine_rechte, 'module:evakuierung:write'],
  };

  it('verlangt das Schreibrecht im Zielmodul, nicht nur im Quellmodul', () => {
    expect(darfImEinsatzSchreiben(s2, 'lagekarte')).toBe(true);
    expect(darfZielmodulSchreiben(s2, 'evakuierung', undefined)).toBe(false);
    expect(darfZielmodulSchreiben(s2MitEvakuierung, 'evakuierung', undefined)).toBe(true);
  });

  it('verlangt zusätzlich die Freigabe des Zielmoduls', () => {
    const gesperrt = { evakuierung: { zugriff: false } } as unknown as Parameters<
      typeof darfZielmodulSchreiben
    >[2];
    expect(darfZielmodulSchreiben(s2MitEvakuierung, 'evakuierung', gesperrt)).toBe(false);
  });

  it('ist für die mitgelieferten Rollen wie das Schreibrecht im Ziel', () => {
    for (const rolle of [
      'einsatzleitung',
      'fuehrungspersonal',
      'mitarbeit',
      'beobachter',
    ] as const) {
      expect(darfZielmodulSchreiben(mit(rolle), 'auftraege', undefined)).toBe(
        darfImEinsatzSchreiben(mit(rolle), 'auftraege'),
      );
    }
  });

  it('sperrt im abgeschlossenen Einsatz und am Spiegel', () => {
    expect(darfZielmodulSchreiben(mit('einsatzleitung', 'abgeschlossen'), 'etb', undefined)).toBe(
      false,
    );
    expect(darfZielmodulSchreiben({ ...mit('einsatzleitung'), spiegel }, 'etb', undefined)).toBe(
      false,
    );
  });
});

describe('darfZielmodulErfassen (RTW anfordern, LLH-2525)', () => {
  // Ein Handy der Einheit erfasst nur in Meldungen, schreibt dort aber nicht.
  const erfasstMeldungen = { status: 'aktiv' as const, meine_rechte: ['module:meldungen:record'] };

  it('genügt das Erfassungsrecht im Ziel', () => {
    expect(darfZielmodulErfassen(erfasstMeldungen, 'meldungen', undefined)).toBe(true);
    expect(darfZielmodulErfassen(mit('fuehrungspersonal'), 'meldungen', undefined)).toBe(true);
  });

  it('verlangt ein Recht im Ziel, nicht in irgendeinem Modul', () => {
    const nurPersonen = { status: 'aktiv' as const, meine_rechte: ['module:personen:write'] };
    expect(darfZielmodulErfassen(nurPersonen, 'meldungen', undefined)).toBe(false);
  });

  it('verlangt die Freigabe des Ziels und sperrt am Spiegel', () => {
    const gesperrt = { meldungen: { zugriff: false } } as unknown as Parameters<
      typeof darfZielmodulErfassen
    >[2];
    expect(darfZielmodulErfassen(erfasstMeldungen, 'meldungen', gesperrt)).toBe(false);
    expect(darfZielmodulErfassen({ ...erfasstMeldungen, spiegel }, 'meldungen', undefined)).toBe(
      false,
    );
  });
});

describe('darfZielmodulBeantragen (Registrieren an der Betreuungsstelle, LLH-2282)', () => {
  // „Betreuungsstelle“ aus dem Entwurf: schreibt Betreuung und Verpflegung, nicht Personen.
  const betreuungsstelle = {
    status: 'aktiv' as const,
    meine_rechte: ['module:betreuung:write', 'module:verpflegung:write'],
  };

  it('verlangt das Schreibrecht in Personen', () => {
    expect(darfZielmodulBeantragen(betreuungsstelle, 'personen', undefined)).toBe(false);
    expect(darfZielmodulBeantragen(mit('fuehrungspersonal'), 'personen', undefined)).toBe(true);
  });

  it('bleibt am Spiegel ein Antrag wie bisher, nicht gesperrt', () => {
    expect(
      darfZielmodulBeantragen({ ...mit('fuehrungspersonal'), spiegel }, 'personen', undefined),
    ).toBe(true);
  });

  it('verlangt die Freigabe der Personen', () => {
    const gesperrt = { personen: { zugriff: false } } as unknown as Parameters<
      typeof darfZielmodulBeantragen
    >[2];
    expect(darfZielmodulBeantragen(mit('fuehrungspersonal'), 'personen', gesperrt)).toBe(false);
  });
});

describe('darfImEinsatzSchreiben', () => {
  it('erlaubt Einsatzleitung und Führungspersonal im aktiven Einsatz', () => {
    expect(darfImEinsatzSchreiben(mit('einsatzleitung'), 'lagekarte')).toBe(true);
    expect(darfImEinsatzSchreiben(mit('fuehrungspersonal'), 'lagekarte')).toBe(true);
  });

  it('verweigert Beobachter, Mitarbeit und fehlende Rechte', () => {
    expect(darfImEinsatzSchreiben(mit('beobachter'), 'lagekarte')).toBe(false);
    expect(darfImEinsatzSchreiben(mit('mitarbeit'), 'etb')).toBe(false);
    expect(darfImEinsatzSchreiben(mit(null), null)).toBe(false);
    // Ein älterer Einsatzkopf ohne Rechte schreibt nicht (fail-closed).
    const alt = {
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
    } as unknown as EinsatzAnzeige;
    expect(darfImEinsatzSchreiben(alt, null)).toBe(false);
    expect(darfImEinsatzErfassen(alt, null)).toBe(false);
  });

  it('kennt keinen Admin-Zweig: der Server lehnt den Admin ohne Schreibrecht mit 403 ab (LFH-1118)', () => {
    // Die Regel nimmt nur Einsatz und Modul; ein Benutzer-Argument passt nicht in die Signatur.
    expect(darfImEinsatzSchreiben).toHaveLength(2);
    // @ts-expect-error — kein Benutzer-Parameter
    expect(darfImEinsatzSchreiben(mit(null), null, admin)).toBe(false);
  });

  it('verweigert im abgeschlossenen Einsatz auch der Einsatzleitung (aktiv bleibt vorausgesetzt)', () => {
    expect(darfImEinsatzSchreiben(mit('einsatzleitung', 'abgeschlossen'), 'lagekarte')).toBe(false);
  });

  it('ist fail-closed bei fehlendem Einsatz', () => {
    expect(darfImEinsatzSchreiben(undefined, null)).toBe(false);
    expect(darfImEinsatzSchreiben(null, 'etb')).toBe(false);
  });
});

// Erfassen (LLH-1817; seit LLH-2282 die Stufe `record` je Modul): die mitgelieferte Mitarbeit
// erfasst in Meldungen, Chat, ETB und Dokumente (Eingang, LLH-2292), ändert sonst nichts.
describe('Erfassen (LLH-1817)', () => {
  const rollen = ['einsatzleitung', 'fuehrungspersonal', 'mitarbeit', 'beobachter', null] as const;
  const erfasst = (r: (typeof rollen)[number]) =>
    r === 'einsatzleitung' || r === 'fuehrungspersonal' || r === 'mitarbeit';
  const schreibt = (r: (typeof rollen)[number]) =>
    r === 'einsatzleitung' || r === 'fuehrungspersonal';

  it.each(rollen)(
    'Rolle %s: Wahrheitstabelle für aktiv, abgeschlossen, Spiegel, Spiegel beendet',
    (r) => {
      const a = mit(r);
      const z = mit(r, 'abgeschlossen');
      expect(darfImEinsatzErfassen(a, 'etb')).toBe(erfasst(r));
      expect(darfImEinsatzErfassen(z, 'etb')).toBe(false);
      expect(darfImEinsatzErfassen({ ...a, spiegel }, 'etb')).toBe(false);
      expect(darfImEinsatzErfassen({ ...a, spiegel: spiegelBeendet }, 'etb')).toBe(false);

      expect(darfErfassungBeantragen(a, 'meldungen')).toBe(erfasst(r));
      expect(darfErfassungBeantragen(z, 'meldungen')).toBe(false);
      expect(darfErfassungBeantragen({ ...a, spiegel }, 'meldungen')).toBe(erfasst(r));
      expect(darfErfassungBeantragen({ ...a, spiegel: spiegelBeendet }, 'meldungen')).toBe(false);

      // Die engeren Gates bleiben für Mitarbeit zu.
      expect(darfImEinsatzSchreiben(a, 'etb')).toBe(schreibt(r));
      expect(darfBeantragen({ ...a, spiegel }, 'personen')).toBe(schreibt(r));
      expect(darfNachreichenVerwerfen(a)).toBe(schreibt(r));
      // Erfassen gibt es nur in Meldungen, Chat, ETB und Dokumente.
      expect(darfImEinsatzErfassen(a, 'dokumente')).toBe(erfasst(r));
      expect(darfImEinsatzErfassen(a, 'lagekarte')).toBe(schreibt(r));
    },
  );

  it('korrigiert eine Meldung nur an der eigenen, die weder in der Lage steht noch Lagemeldung ist', () => {
    const e = mit('mitarbeit');
    const eigene = { erfasst_von_id: 5, lagerelevant: false, meldungsart: 'anfrage' as const };
    expect(darfMeldungKorrigieren(e, eigene, 5)).toBe(true);
    expect(darfMeldungKorrigieren(e, eigene, 6)).toBe(false);
    expect(darfMeldungKorrigieren(e, eigene, undefined)).toBe(false);
    expect(darfMeldungKorrigieren(e, { ...eigene, lagerelevant: true }, 5)).toBe(false);
    expect(darfMeldungKorrigieren(e, { ...eigene, meldungsart: 'lagemeldung' }, 5)).toBe(false);
    expect(darfMeldungKorrigieren(mit('mitarbeit', 'abgeschlossen'), eigene, 5)).toBe(false);
    expect(darfMeldungKorrigieren({ ...e, spiegel }, eigene, 5)).toBe(false);
    expect(darfMeldungKorrigieren(mit('beobachter'), eigene, 5)).toBe(false);
    // Wer in Meldungen schreiben darf, korrigiert jede; Schreiben in einem anderen Modul genügt nicht.
    expect(
      darfMeldungKorrigieren(mit('einsatzleitung'), { ...eigene, lagerelevant: true }, 6),
    ).toBe(true);
    const andersWo = {
      status: 'aktiv' as const,
      meine_rechte: ['module:meldungen:record', 'module:lagekarte:write'],
    };
    expect(darfMeldungKorrigieren(andersWo, eigene, 5)).toBe(true);
    expect(darfMeldungKorrigieren(andersWo, eigene, 6)).toBe(false);
  });

  it('ist fail-closed bei fehlendem Einsatz', () => {
    expect(darfImEinsatzErfassen(undefined, 'etb')).toBe(false);
    expect(darfErfassungBeantragen(null, 'etb')).toBe(false);
  });
});

// LLH-1675: Wann eine Seite „Nur Ansicht“ mit Grund zeigt, ohne dass die Rechte ihn tragen.
describe('isEinsatzGesperrt', () => {
  it('sperrt den abgeschlossenen Einsatz und den Spiegel, auch für die Einsatzleitung', () => {
    expect(isEinsatzGesperrt(mit('einsatzleitung', 'abgeschlossen'))).toBe(true);
    expect(isEinsatzGesperrt({ ...mit('einsatzleitung'), spiegel })).toBe(true);
  });
  it('nicht den aktiven eigenen Einsatz, auch ohne Rechte', () => {
    expect(isEinsatzGesperrt(mit('einsatzleitung'))).toBe(false);
    expect(isEinsatzGesperrt({ ...mit(null), spiegel: null })).toBe(false);
  });
});

describe('darfZugriffVerwalten und darfLeitungsaktion', () => {
  it('erlaubt mit `incident:members` im aktiven Einsatz', () => {
    expect(darfZugriffVerwalten(mit('einsatzleitung'))).toBe(true);
    expect(darfZugriffVerwalten({ status: 'aktiv', meine_rechte: ['incident:members'] })).toBe(
      true,
    );
  });

  it('kennt keinen Admin-Zweig: der Server lehnt den Admin ohne Recht mit 403 ab (LFH-1118)', () => {
    expect(darfZugriffVerwalten).toHaveLength(1);
    // @ts-expect-error — kein Benutzer-Parameter
    expect(darfZugriffVerwalten(mit('fuehrungspersonal'), admin)).toBe(false);
  });

  it('verweigert Führungspersonal und Beobachter', () => {
    expect(darfZugriffVerwalten(mit('fuehrungspersonal'))).toBe(false);
    expect(darfZugriffVerwalten(mit('beobachter'))).toBe(false);
  });

  it('verweigert im abgeschlossenen Einsatz und ohne Einsatz', () => {
    expect(darfZugriffVerwalten(mit('einsatzleitung', 'abgeschlossen'))).toBe(false);
    expect(darfZugriffVerwalten(undefined)).toBe(false);
  });

  it('darfLeitungsaktion fragt genau das eine Recht', () => {
    const geraete = { status: 'aktiv' as const, meine_rechte: ['incident:devices'] };
    expect(darfLeitungsaktion(geraete, 'incident:devices')).toBe(true);
    expect(darfLeitungsaktion(geraete, 'incident:helpers')).toBe(false);
    expect(darfLeitungsaktion({ ...geraete, status: 'abgeschlossen' }, 'incident:devices')).toBe(
      false,
    );
  });
});

describe('darfModuleVerwalten (LFH-995)', () => {
  const eigeneOrg = (rolle: EinsatzRolle | null) => ({ ...mit(rolle), org_id: 1 });
  const adminOrg1 = { system_rolle: 'admin' as const, org_id: 1 };
  const adminOrg2 = { system_rolle: 'admin' as const, org_id: 2 };

  it('erlaubt `incident:modules`, auch als Admin einer fremden Org', () => {
    expect(darfModuleVerwalten(eigeneOrg('einsatzleitung'), undefined)).toBe(true);
    expect(darfModuleVerwalten(eigeneOrg('einsatzleitung'), adminOrg2)).toBe(true);
    expect(
      darfModuleVerwalten({ ...eigeneOrg(null), meine_rechte: ['incident:modules'] }, undefined),
    ).toBe(true);
  });

  it('erlaubt den Admin nur in der Org des Einsatzes', () => {
    expect(darfModuleVerwalten(eigeneOrg(null), adminOrg1)).toBe(true);
    expect(darfModuleVerwalten(eigeneOrg(null), adminOrg2)).toBe(false);
    expect(darfModuleVerwalten(eigeneOrg('fuehrungspersonal'), adminOrg2)).toBe(false);
  });

  it('verweigert im abgeschlossenen Einsatz und ohne Einsatz', () => {
    expect(
      darfModuleVerwalten({ ...mit('einsatzleitung', 'abgeschlossen'), org_id: 1 }, adminOrg1),
    ).toBe(false);
    expect(darfModuleVerwalten(undefined, adminOrg1)).toBe(false);
  });
});

describe('darfEinsatzVerwalten (LFH-1066)', () => {
  const eigeneOrg = (rolle: EinsatzRolle | null) => ({ ...mit(rolle), org_id: 1 });
  const adminOrg1 = { system_rolle: 'admin' as const, org_id: 1 };
  const adminOrg2 = { system_rolle: 'admin' as const, org_id: 2 };
  const keinerOrg2 = { system_rolle: 'keiner' as const, org_id: 2 };

  it('erlaubt `incident:edit` (Einsatzleitung, Führungspersonal), auch über die Org-Grenze', () => {
    for (const rolle of ['einsatzleitung', 'fuehrungspersonal'] as const) {
      expect(darfEinsatzVerwalten(eigeneOrg(rolle), keinerOrg2)).toBe(true);
      expect(darfEinsatzVerwalten(eigeneOrg(rolle), adminOrg2)).toBe(true);
    }
  });

  it('erlaubt den Admin ohne Recht nur in der Org des Einsatzes', () => {
    expect(darfEinsatzVerwalten(eigeneOrg(null), adminOrg1)).toBe(true);
    expect(darfEinsatzVerwalten(eigeneOrg('beobachter'), adminOrg1)).toBe(true);
    expect(darfEinsatzVerwalten(eigeneOrg(null), adminOrg2)).toBe(false);
    expect(darfEinsatzVerwalten(eigeneOrg('beobachter'), adminOrg2)).toBe(false);
  });

  it('verweigert ohne Recht und Admin, den abgeschlossenen Einsatz und fehlende Daten', () => {
    expect(darfEinsatzVerwalten(eigeneOrg('beobachter'), keinerOrg2)).toBe(false);
    expect(darfEinsatzVerwalten(eigeneOrg('mitarbeit'), keinerOrg2)).toBe(false);
    expect(
      darfEinsatzVerwalten({ ...mit('einsatzleitung', 'abgeschlossen'), org_id: 1 }, adminOrg1),
    ).toBe(false);
    expect(darfEinsatzVerwalten(undefined, adminOrg1)).toBe(false);
    expect(darfEinsatzVerwalten(eigeneOrg(null), undefined)).toBe(false);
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
  it('erlaubt `incident:sharing` (Einsatzleitung), auch im abgeschlossenen Einsatz', () => {
    expect(darfOriginalLaden(mit('einsatzleitung'))).toBe(true);
    expect(darfOriginalLaden(mit('einsatzleitung', 'abgeschlossen'))).toBe(true);
  });

  it('erlaubt den System-Admin ohne Einsatz-Rolle', () => {
    expect(darfOriginalLaden(mit(null, 'abgeschlossen'), admin)).toBe(true);
  });

  it('verweigert Führungspersonal, Beobachter und Unbekannte', () => {
    expect(darfOriginalLaden(mit('fuehrungspersonal'), keiner)).toBe(false);
    expect(darfOriginalLaden(mit('beobachter'), keiner)).toBe(false);
    expect(darfOriginalLaden(undefined, undefined)).toBe(false);
  });
});

// Führung je Einsatz (LLH-1491, Spec `instanz-fuehrung`): führt eine gekoppelte Instanz, ist der
// Einsatz hier ein Spiegel, und nur der Spiegel sperrt (LLH-1641). Bedienen darf die Führung, wer
// `incident:command` trägt, oder der Admin der Einsatz-Org, auch am abgeschlossenen Einsatz.
describe('Führung je Einsatz (LLH-1491)', () => {
  const hier = { fuehrend: true, bei: 'ELW 1', epoche: 1, offen: false, beendet: false };
  const hub = { fuehrend: false, bei: 'Hub Nord', epoche: 3, offen: false, beendet: false };
  const el = mit('einsatzleitung');
  const orgAdmin = { ...admin, org_id: 1 };
  const orgKeiner = { ...keiner, org_id: 1 };

  it('ohne Akte und mit eigener Führung schreibt die Instanz', () => {
    expect(fuehrtHier(undefined)).toBe(true);
    expect(fuehrtHier({})).toBe(true);
    expect(fuehrtHier({ fuehrung: hier })).toBe(true);
    expect(darfImEinsatzSchreiben({ ...el, fuehrung: hier }, 'lagekarte')).toBe(true);
  });

  it('führt eine andere Instanz, sperrt der Spiegel Schreiben, Leiten und Verwalten (LLH-1641)', () => {
    const spiegelHub = { ...spiegel, gegenstelle: 'Hub Nord' };
    expect(fuehrtHier({ fuehrung: hub })).toBe(false);
    expect(darfImEinsatzSchreiben({ ...el, fuehrung: hub, spiegel: spiegelHub }, null)).toBe(false);
    expect(darfZugriffVerwalten({ ...el, fuehrung: hub, spiegel: spiegelHub })).toBe(false);
    expect(
      darfEinsatzVerwalten({ ...el, org_id: 1, fuehrung: hub, spiegel: spiegelHub }, orgAdmin),
    ).toBe(false);
    expect(
      darfModuleVerwalten({ ...el, org_id: 1, fuehrung: hub, spiegel: spiegelHub }, orgAdmin),
    ).toBe(false);
    expect(darfBeantragen({ ...el, fuehrung: hub, spiegel: spiegelHub }, 'personen')).toBe(true);
  });

  it('die Akte allein sperrt nicht: eine Schranke, der Spiegel (LLH-1641)', () => {
    expect(darfImEinsatzSchreiben({ ...el, fuehrung: hub }, 'lagekarte')).toBe(true);
    expect(darfBeantragen({ ...el, fuehrung: hub }, 'personen')).toBe(true);
  });

  it('die Führung bedienen `incident:command` und Admin der Einsatz-Org, unabhängig von Status und Führung', () => {
    expect(darfFuehrungBedienen({ ...el, org_id: 1, fuehrung: hub }, orgKeiner)).toBe(true);
    expect(
      darfFuehrungBedienen({ ...mit('einsatzleitung', 'abgeschlossen'), org_id: 1 }, orgKeiner),
    ).toBe(true);
    expect(darfFuehrungBedienen({ ...mit(null), org_id: 1 }, { ...admin, org_id: 1 })).toBe(true);
    expect(darfFuehrungBedienen({ ...mit(null), org_id: 1 }, { ...admin, org_id: 2 })).toBe(false);
    expect(
      darfFuehrungBedienen({ ...mit('fuehrungspersonal'), org_id: 1 }, { ...keiner, org_id: 1 }),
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
// ohne Rechte, nur die beantragbaren Erfassungen bleiben offen (`darfBeantragen`).
describe('Spiegel (LLH-1492, D13)', () => {
  const spiegelMitAbgleich = { ...spiegel, letzter_abgleich_at: '2026-11-10 08:00:00' };
  const el = { ...mit('einsatzleitung'), spiegel: spiegelMitAbgleich };
  const fuePers = { ...mit('fuehrungspersonal'), spiegel: spiegelMitAbgleich };

  it('erkennt den Spiegel am Feld spiegel', () => {
    expect(istSpiegel(el)).toBe(true);
    expect(istSpiegel({ ...mit('einsatzleitung'), spiegel: null })).toBe(false);
    expect(istSpiegel(mit('einsatzleitung') as Pick<EinsatzAnzeige, 'spiegel'>)).toBe(false);
    expect(istSpiegel(undefined)).toBe(false);
  });

  it('sperrt Schreiben und Leiten wie ohne Rechte', () => {
    expect(darfImEinsatzSchreiben(el, 'lagekarte')).toBe(false);
    expect(darfImEinsatzSchreiben(fuePers, 'lagekarte')).toBe(false);
    expect(darfZugriffVerwalten(el)).toBe(false);
  });

  it('sperrt Verwaltung und Module, auch für den Admin der Org', () => {
    const adminOrg1 = { system_rolle: 'admin' as const, org_id: 1 };
    expect(darfEinsatzVerwalten({ ...el, org_id: 1 }, adminOrg1)).toBe(false);
    expect(darfModuleVerwalten({ ...el, org_id: 1 }, adminOrg1)).toBe(false);
    expect(darfEinsatzVerwalten({ ...el, meine_rechte: [], org_id: 1 }, adminOrg1)).toBe(false);
  });

  it('darfBeantragen: mit Schreibrecht im Modul am aktiven Spiegel', () => {
    expect(darfBeantragen(el, 'personen')).toBe(true);
    expect(darfBeantragen(fuePers, 'personen')).toBe(true);
  });

  it('darfBeantragen: nicht ohne Schreibrecht, abgeschlossen oder nach beendetem Abgleich', () => {
    expect(darfBeantragen({ ...el, meine_rechte: rechteFuer('beobachter') }, 'personen')).toBe(
      false,
    );
    expect(darfBeantragen({ ...el, meine_rechte: [] }, 'personen')).toBe(false);
    expect(darfBeantragen({ ...el, status: 'abgeschlossen' }, 'personen')).toBe(false);
    expect(darfBeantragen({ ...el, spiegel: { ...spiegel, beendet: true } }, 'personen')).toBe(
      false,
    );
    expect(darfBeantragen(undefined, 'personen')).toBe(false);
  });

  it('darfBeantragen gleicht ohne Spiegel dem Schreibrecht', () => {
    for (const rolle of ['einsatzleitung', 'fuehrungspersonal', 'beobachter', null] as const) {
      for (const status of ['aktiv', 'abgeschlossen'] as const) {
        const e = mit(rolle, status);
        expect(darfBeantragen(e, 'personen')).toBe(darfImEinsatzSchreiben(e, 'personen'));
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

  it('erlaubt mit `incident:close` (Einsatzleitung) binnen der Frist', () => {
    expect(
      darfEinsatzWiedereroeffnen(
        { ...abgeschlossen, meine_rechte: rechteFuer('einsatzleitung') },
        ohneSystemrolle,
        zweiStundenDanach,
      ),
    ).toBe(true);
  });

  it('erlaubt dem System-Admin der Einsatz-Org auch ohne Einsatzrolle', () => {
    expect(
      darfEinsatzWiedereroeffnen(
        { ...abgeschlossen, meine_rechte: [] },
        adminDerOrg,
        zweiStundenDanach,
      ),
    ).toBe(true);
  });

  it('verweigert dem System-Admin einer fremden Org', () => {
    expect(
      darfEinsatzWiedereroeffnen(
        { ...abgeschlossen, meine_rechte: [] },
        adminFremd,
        zweiStundenDanach,
      ),
    ).toBe(false);
  });

  it.each(['fuehrungspersonal', 'beobachter', null] as const)('verweigert %s', (rolle) => {
    expect(
      darfEinsatzWiedereroeffnen(
        { ...abgeschlossen, meine_rechte: rechteFuer(rolle) },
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
          meine_rechte: rechteFuer('einsatzleitung'),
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
        {
          status: 'aktiv',
          abgeschlossen_at: null,
          org_id: 1,
          meine_rechte: rechteFuer('einsatzleitung'),
        },
        adminDerOrg,
        zweiStundenDanach,
      ),
    ).toBe(false);
  });

  it('endet an der Fristgrenze: eine Sekunde davor ja, auf der Grenze nein', () => {
    const el = { ...abgeschlossen, meine_rechte: rechteFuer('einsatzleitung') };
    expect(darfEinsatzWiedereroeffnen(el, null, Date.parse('2026-11-17T09:59:59Z'))).toBe(true);
    expect(darfEinsatzWiedereroeffnen(el, null, Date.parse('2026-11-17T10:00:00Z'))).toBe(false);
    expect(darfEinsatzWiedereroeffnen(el, null, Date.parse('2026-11-17T11:00:00Z'))).toBe(false);
  });

  it('verweigert ohne lesbaren Abschlusszeitpunkt (fail-closed)', () => {
    const el = { ...abgeschlossen, meine_rechte: rechteFuer('einsatzleitung') };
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
      join(
        dirname(fileURLToPath(import.meta.url)),
        '../../../crates/lifeline-einsatz/src/einsatz/berechtigung.rs',
      ),
      'utf8',
    );
    const treffer = /pub const NACHLAUF_STUNDEN: i64 = (\d+);/.exec(quelle);
    expect(treffer).not.toBeNull();
    expect(WIEDEREROEFFNEN_STUNDEN).toBe(Number(treffer![1]));
  });
});

describe('darfEinsatzleitungBestimmen (LLH-2283, Notweg)', () => {
  const offen = { ...mit(null), org_id: 1 };
  const fk = { ...keiner, org_rolle: 'fuehrungskraft' as const, org_id: 1 };
  const ohne = { ...keiner, org_rolle: 'keine' as const, org_id: 1 };
  const orgAdmin = { ...admin, org_rolle: 'keine' as const, org_id: 1 };

  it('System-Admin und Führungskraft der Einsatz-Org dürfen', () => {
    expect(darfEinsatzleitungBestimmen(offen, orgAdmin)).toBe(true);
    expect(darfEinsatzleitungBestimmen(offen, fk)).toBe(true);
    expect(darfEinsatzleitungBestimmen({ ...mit('beobachter'), org_id: 1 }, fk)).toBe(true);
  });

  it('fremde Org, ohne Org-Rolle, Spiegel oder abgeschlossen: nein', () => {
    expect(darfEinsatzleitungBestimmen(offen, { ...fk, org_id: 2 })).toBe(false);
    expect(darfEinsatzleitungBestimmen(offen, ohne)).toBe(false);
    expect(darfEinsatzleitungBestimmen({ ...mit('einsatzleitung'), org_id: 1 }, ohne)).toBe(false);
    expect(darfEinsatzleitungBestimmen({ ...offen, spiegel }, fk)).toBe(false);
    expect(darfEinsatzleitungBestimmen({ ...offen, status: 'abgeschlossen' }, fk)).toBe(false);
    expect(darfEinsatzleitungBestimmen(offen, null)).toBe(false);
  });
});
