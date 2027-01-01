import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queueLeerenFuerTests } from '../../offline/queue';
import { benutzerFixture } from '../../test/fixtures';
import { setzeOnline } from '../../test/utils';
import { rechteFuer } from '../../test/rechte';
import { gruppen, imRahmen, ort, renderSeite, resetStand, stand } from './betroffeneUmgebung';
import { saveGliederung } from './gliederungStore';
import { gesichtet, person } from './personFixture';

beforeEach(async () => {
  await queueLeerenFuerTests();
  localStorage.clear();
  saveGliederung('sichtung');
  resetStand();
});
afterEach(() => {
  setzeOnline(true);
  vi.restoreAllMocks();
});

const steht = (text: string | RegExp) => screen.findByText(text);
const taste = (name: string | RegExp) => screen.findByRole('button', { name });
const suche = () => screen.getByRole('textbox', { name: /Suche/ });
const zeigt = (...erwartet: string[]) => waitFor(() => expect(gruppen()).toEqual(erwartet));
/** Eine Zustandszeile, „Betroffene: nicht geladen“. */
const meldet = (text: string) =>
  waitFor(() => expect(screen.getAllByRole('status').map((z) => z.textContent)).toContain(text));
const seite = () => document.querySelector<HTMLElement>('.ll-listenseite')!;

describe('Liste', () => {
  beforeEach(() => {
    stand.personen = [
      person(1, { name: 'Muster', vorname: 'Ida' }),
      person(2, gesichtet('sk1')),
      person(3, { ...gesichtet('sk3'), aktuelle_uhs_id: 3 }),
      person(4, { status: 'vermisst', name: 'Beispiel' }),
      person(5, { ...gesichtet('sk2'), versorgung: 'abgeschlossen' }),
    ];
  });

  it('stellt die nicht Gesichteten voran und zählt nur Angetroffene', async () => {
    renderSeite();
    await zeigt(
      'Nicht gesichtet 1: person-101',
      'SK I, akut 1: person-102',
      'SK III, leicht 1: person-103',
      'Vermisst 1: person-104',
    );
    expect(await taste('nicht gesichtet 1')).toBeInTheDocument();
    expect(await taste('SK II schwer 0')).toBeInTheDocument();
    expect(await steht('1 Abgeschlossene nicht gezeigt')).toBeInTheDocument();
    await userEvent.click(await taste('Zeigen'));
    expect(ort()).toBe('personen?abgeschlossen=1');
    expect(gruppen()).toContain('SK II, schwer 1: person-105');
    await userEvent.click(await taste('Ausblenden'));
    expect(ort()).toBe('personen');
  });

  it('sagt von Vermissten nicht, sie seien nicht gesichtet', async () => {
    renderSeite();
    const zeile = await taste(/Beispiel/);
    expect(zeile).toHaveTextContent(/^vermisst/);
    expect(zeile).not.toHaveTextContent('nicht gesichtet');
  });

  it('sagt in der Zeile, wer kontaminiert ist', async () => {
    stand.personen = [person(1, { name: 'Muster', kontamination: true }), person(2)];
    renderSeite();
    expect(await taste(/Muster/)).toHaveTextContent('kontaminiert');
    expect(screen.getAllByText('kontaminiert')).toHaveLength(1);
  });

  it('öffnet mit einem Tipp die Akte und sagt vorher, dass es protokolliert wird', async () => {
    renderSeite();
    expect(await steht('Antippen öffnet die Akte, das wird protokolliert.')).toBeInTheDocument();
    await userEvent.click(await taste(/Muster, Ida/));
    expect(ort()).toBe('personen/101');
  });

  // Jeder Abruf einer einzelnen Person schreibt eine Zeile ins Protokoll der Zugriffe.
  it('lädt nie eine einzelne Person, auch nicht beim Filtern, Suchen und Zeigen', async () => {
    renderSeite();
    const zeile = await taste(/Muster, Ida/);
    await userEvent.hover(zeile);
    act(() => zeile.focus());
    await userEvent.click(await taste('SK I akut 1'));
    await userEvent.click(await taste('SK I akut 1'));
    await userEvent.type(suche(), 'Muster');
    await zeigt('Nicht gesichtet 1: person-101');
    expect(stand.abrufe.filter((a) => a.includes('/persons'))).toEqual(['GET /persons']);
  });

  it('schreibt weder einen Namen noch die Suche in Adresse und Titel', async () => {
    renderSeite();
    await taste(/Muster, Ida/);
    await userEvent.type(suche(), 'Muster');
    expect(await steht('1 von 4')).toBeInTheDocument();
    expect(ort()).toBe('personen');
    expect(screen.getByTestId('titel')).toHaveTextContent(/^Betroffene$/);
    expect(JSON.stringify({ ...localStorage })).not.toContain('Muster');
  });

  it('filtert nach Sichtung, und die Zahl stimmt mit der Liste überein', async () => {
    renderSeite('personen?filter=vermisst');
    expect(await steht('1 von 4: Vermisst')).toBeInTheDocument();
    await zeigt('Vermisst 1: person-104');
    await userEvent.click(await taste('SK I akut 1'));
    expect(ort()).toBe('personen?sichtung=sk1');
    await zeigt('SK I, akut 1: person-102');
    await userEvent.click(await taste('SK II schwer 0'));
    expect(await steht('Niemand mit SK II.')).toBeInTheDocument();
    await userEvent.click(await taste('Alle zeigen'));
    expect(ort()).toBe('personen');
  });

  it('hebt auf, was ein Link eingrenzt', async () => {
    renderSeite('personen?luecken=1&f.verbleib=offen');
    expect(await steht('2 von 4: Verbleib offen')).toBeInTheDocument();
    await userEvent.click(await taste('aufheben'));
    expect(ort()).toBe('personen');
  });

  it('gliedert nach Ort und merkt es sich, einen Filter nie', async () => {
    renderSeite();
    await userEvent.click(await imRahmen('Nach Ort gliedern'));
    await zeigt(
      'Verbleib offen 2: person-101, person-102',
      'UHS Nord 1: person-103',
      'Vermisst 1: person-104',
    );
    await userEvent.click(await taste('SK I akut 1'));
    expect(Object.entries(localStorage)).toContainEqual(['lfh:betroffene:gliederung', 'ort']);
    expect(JSON.stringify({ ...localStorage })).not.toContain('sk1');
  });

  it('?ansicht=raster gliedert nach Sichtung, ohne es sich zu merken', async () => {
    saveGliederung('ort');
    renderSeite('personen?ansicht=raster');
    await waitFor(() => expect(gruppen()[0]).toBe('Nicht gesichtet 1: person-101'));
    expect(localStorage.getItem('lfh:betroffene:gliederung')).toBe('ort');
    await userEvent.click(await imRahmen('Nicht gliedern'));
    expect(ort()).toBe('personen');
    await zeigt('Betroffene 4: person-101, person-102, person-103, person-104');
  });

  it('nennt die Hilfsstelle ohne Recht an ihr nur so und fragt nicht nach ihr', async () => {
    stand.freigaben = { unfallhilfsstellen: { zugriff: false } };
    renderSeite();
    expect(await steht('Hilfsstelle')).toBeInTheDocument();
    expect(stand.abrufe.filter((a) => a.includes('/uhs'))).toEqual([]);
  });
});

describe('Alte Links', () => {
  it.each([
    ['personen?person=101', 'personen/101'],
    ['personen?aufnahme_uhs=3&aufnahme_person=101', 'personen/101?aufnahme_uhs=3'],
  ])('%s führt zur Akte', async (von, nach) => {
    renderSeite(von);
    await waitFor(() => expect(ort()).toBe(nach));
  });

  it('?person= ohne Nummer fällt weg', async () => {
    renderSeite('personen?person=alle');
    await waitFor(() => expect(ort()).toBe('personen'));
  });

  it('führt unter „Mehr“ zu den Seiten von heute', async () => {
    renderSeite();
    await userEvent.click(await imRahmen('Vermisste abgleichen'));
    expect(ort()).toContain('liste=bisher');
    expect(ort()).toContain('filter=vermisst');
  });
});

describe('Erfassen', () => {
  const erfasse = async () => {
    const maske = await screen.findByRole('dialog', undefined, { timeout: 20_000 });
    await userEvent.click(
      within(maske).getByRole('button', { name: /^Person erfassen|^Erfassen/ }),
    );
  };

  it('nennt die Nummer, bis jemand sie wegdrückt, und zeigt die Person', async () => {
    renderSeite('personen?sichtung=sk1');
    await steht('Niemand mit SK I.');
    await userEvent.click(await imRahmen('Person erfassen'));
    await erfasse();
    expect(await steht('Erfasst als R-002')).toBeInTheDocument();
    expect(ort()).toBe('personen');
    await zeigt('Nicht gesichtet 2: person-101, person-102');
    await userEvent.click(await taste('Hinweis schließen'));
    expect(screen.queryByText('Erfasst als R-002')).toBeNull();
    expect(stand.abrufe.filter((a) => /persons\/\d/.test(a))).toEqual([]);
  }, 30_000);

  it('?neu=1 öffnet die Maske einmal', async () => {
    renderSeite('personen?neu=1');
    expect(await screen.findByRole('dialog', undefined, { timeout: 20_000 })).toBeInTheDocument();
    await waitFor(() => expect(ort()).toBe('personen'));
  }, 30_000);

  it('zeigt ohne Antwort die vorgemerkte Person, ohne sie zu zählen', async () => {
    stand.erfassen = 'netz';
    renderSeite();
    await userEvent.click(await imRahmen('Person erfassen'));
    await erfasse();
    await waitFor(() => expect(gruppen()[0]).toMatch(/^Nicht gesendet/));
    expect(seite()).toHaveTextContent('noch ohne Nummer');
    expect(await taste('nicht gesichtet 1')).toBeInTheDocument();
  }, 30_000);

  it('sperrt es ohne Recht und öffnet auch mit ?neu=1 nichts', async () => {
    stand.einsatz = {
      ...stand.einsatz,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    };
    stand.personen = [];
    renderSeite('personen?neu=1');
    await steht('Noch keine Person erfasst.');
    await waitFor(() => expect(ort()).toBe('personen'));
    expect(await imRahmen('Person erfassen')).toHaveAttribute('aria-disabled', 'true');
    expect(within(seite()).queryByRole('button', { name: 'Person erfassen' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Zustände', () => {
  const ohneZahl = () => {
    expect(screen.getByRole('button', { name: /^nicht gesichtet/ }).textContent).not.toMatch(/\d/);
    expect(seite()).not.toHaveTextContent(/niemand|Noch keine/i);
  };

  it('lädt: keine Zahl, keine Aussage', async () => {
    stand.stoerung = 'nie';
    renderSeite();
    await meldet('Betroffene: lädt');
    ohneZahl();
  });

  it('Fehler: keine Zahl, erneut laden holt die Liste', async () => {
    stand.stoerung = 500;
    renderSeite();
    await meldet('Betroffene: nicht geladen');
    ohneZahl();
    stand.stoerung = undefined;
    await userEvent.click(await taste(/Erneut/));
    await zeigt('Nicht gesichtet 1: person-101');
  });

  it('kein Recht: keine Zahl', async () => {
    stand.stoerung = 403;
    renderSeite();
    await waitFor(() => expect(seite()).toHaveTextContent(/Berechtigung|Freigabe|gesperrt/));
    ohneZahl();
  });

  it('leer: bietet beide Wege an', async () => {
    stand.personen = [];
    renderSeite();
    await steht('Noch keine Person erfasst.');
    for (const name of ['Person erfassen', 'Vermisst melden'])
      expect(within(seite()).getByRole('button', { name })).toBeInTheDocument();
  });

  it('ohne Netz: die Liste bleibt, mit ihrem Stand', async () => {
    renderSeite();
    await zeigt('Nicht gesichtet 1: person-101');
    act(() => setzeOnline(false));
    expect(await steht(/^Stand .*, ohne Netz/)).toBeInTheDocument();
    await zeigt('Nicht gesichtet 1: person-101');
  });

  it('geschwärzt: behauptet nicht, der Name sei unbekannt', async () => {
    stand.einsatz = { ...stand.einsatz, teilschwaerzungen: 1 };
    renderSeite();
    expect(await steht('Unbekannt oder geschwärzt')).toBeInTheDocument();
  });

  it('lässt Neues warten, solange jemand zielt, nicht aber eine Person ohne Sichtung', async () => {
    stand.personen = [person(1, gesichtet('sk1')), person(2, gesichtet('sk3'))];
    renderSeite();
    await zeigt('SK I, akut 1: person-101', 'SK III, leicht 1: person-102');
    fireEvent.pointerMove(await taste(/R-002/));
    stand.personen = [...stand.personen, person(3, gesichtet('sk1')), person(4)];
    await act(() => stand.client.invalidateQueries());
    expect(await taste('2 neue Personen')).toBeInTheDocument();
    expect(gruppen()).toEqual([
      'Nicht gesichtet 1: person-104',
      'SK I, akut 2: person-101',
      'SK III, leicht 1: person-102',
    ]);
    fireEvent.pointerMove(document.querySelector('.ll-fragen')!);
    await waitFor(() => expect(gruppen()).toContain('SK I, akut 2: person-101, person-103'));
  });

  it('die eigene steht sofort da', async () => {
    renderSeite();
    await zeigt('Nicht gesichtet 1: person-101');
    stand.personen = [...stand.personen, person(2, { erfasst_von: benutzerFixture().id })];
    await act(() => stand.client.invalidateQueries());
    await zeigt('Nicht gesichtet 2: person-101, person-102');
  });
});
