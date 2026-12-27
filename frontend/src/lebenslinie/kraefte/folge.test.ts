import { describe, expect, it } from 'vitest';
import { eintreffenFolge, rueckmeldungFolge } from './folge';

const RUECKMELDUNG = {
  isSpiegel: false,
  isOffline: false,
  autoEtb: true,
  weg: 'funk',
  zeit: '1902',
} as const;

describe('rueckmeldungFolge', () => {
  it('sagt, was daraus wird, auf welchem Weg und für wann', () => {
    expect(rueckmeldungFolge(RUECKMELDUNG)).toBe(
      'wird Meldung und ETB-Eintrag, über Funk, 1902. Lässt sich nicht zurücknehmen.',
    );
    expect(rueckmeldungFolge({ ...RUECKMELDUNG, autoEtb: false, weg: 'persoenlich' })).toBe(
      'wird nur Meldung, persönlich, 1902. Lässt sich nicht zurücknehmen.',
    );
  });

  it('behauptet keinen ETB-Eintrag, solange die Einstellung unbekannt ist', () => {
    expect(rueckmeldungFolge({ ...RUECKMELDUNG, autoEtb: undefined })).toBe(
      'wird Meldung, ETB-Eintrag je nach Einstellung, über Funk, 1902. Lässt sich nicht zurücknehmen.',
    );
  });

  it('sagt ohne Netz und am Spiegel, dass es noch keine Meldung ist', () => {
    expect(rueckmeldungFolge({ ...RUECKMELDUNG, isOffline: true })).toBe(
      'wird vorgemerkt und später gesendet, über Funk, 1902. Lässt sich nicht zurücknehmen.',
    );
    expect(rueckmeldungFolge({ ...RUECKMELDUNG, isSpiegel: true, weg: 'sonstige' })).toBe(
      'wird beantragt, auf anderem Weg, 1902. Lässt sich nicht zurücknehmen.',
    );
  });

  it('lässt eine Zeit weg, die sich nicht lesen lässt', () => {
    expect(rueckmeldungFolge({ ...RUECKMELDUNG, zeit: null })).toBe(
      'wird Meldung und ETB-Eintrag, über Funk. Lässt sich nicht zurücknehmen.',
    );
  });
});

describe('eintreffenFolge', () => {
  it('nennt, was in den Einsatz kommt', () => {
    expect(eintreffenFolge({ als: 'einheiten', einheiten: 2, zeit: '1902' })).toBe(
      'wird 2 Einheiten im Einsatz und ETB-Eintrag, 1902',
    );
    expect(eintreffenFolge({ als: 'einheiten', einheiten: 1, zeit: '1902' })).toBe(
      'wird 1 Einheit im Einsatz und ETB-Eintrag, 1902',
    );
    expect(eintreffenFolge({ als: 'material', einheiten: 0, zeit: '1902' })).toBe(
      'wird Material im Einsatz und ETB-Eintrag, 1902',
    );
    expect(eintreffenFolge({ als: 'melden', einheiten: 0, zeit: '1902' })).toBe(
      'wird nur ETB-Eintrag, 1902',
    );
  });
});
