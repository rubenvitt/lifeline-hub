import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EinsatzAnzeige } from '../../api/types';
import { setzeUngewoehnlichSperre } from '../../components/ungewoehnlichRiegel';
import { queueLaden, queueLeerenFuerTests } from '../../offline/queue';
import { benutzerFixture } from '../../test/fixtures';
import { rechteFuer } from '../../test/rechte';
import { setzeOnline } from '../../test/utils';
import { meldung, SOFORT } from '../meldungen/meldungFixture';
import {
  aendere,
  akte,
  erteile,
  fuss,
  gruppen,
  hell,
  ort,
  quittung,
  renderSeite,
  resetStand,
  stand,
} from './auftraegeUmgebung';

beforeEach(async () => {
  localStorage.clear();
  await queueLeerenFuerTests();
  resetStand();
});
afterEach(() => setzeOnline(true));

const taste = (name: string | RegExp) => screen.findByRole('button', { name });
const formular = () => akte('Neuer Auftrag');
const keinFormular = () =>
  expect(screen.queryByRole('complementary', { name: 'Neuer Auftrag' })).toBeNull();
/** Die Taste unten im Formular; die der Seite heißt anfangs genauso. */
const sende = async (name: string | RegExp = 'Auftrag erteilen') =>
  userEvent.click(within(await formular()).getByRole('button', { name }));
/** Was oben im Formular steht; der Fuß wiederholt es gekürzt. */
const abgelehnt = () =>
  waitFor(() => {
    const satz = document.querySelector('.ll-platz-teil:not([hidden]) .ll-akte-ablehnung');
    if (!satz) throw new Error('keine Ablehnung');
    return satz.textContent;
  });
const text = () => screen.findByRole('textbox', { name: 'Auftrag' });
const waehle = async (name: string) =>
  userEvent.click(await screen.findByRole('checkbox', { name }));
const an = () => screen.getByRole('group', { name: 'An wen' });
const zurueck = async () =>
  userEvent.click(within(await formular()).getByRole('button', { name: 'Schließen' }));
const druecke = async (name: string | RegExp) => userEvent.click(await taste(name));
const oeffne = async (ziel = 'auftraege?erteilen=frei') => {
  renderSeite(ziel);
  await formular();
  await screen.findByRole('checkbox', { name: 'Trupp 1' });
};
const fuelle = async (was = 'Deich sichern') => {
  await waehle('Trupp 1');
  await userEvent.type(await text(), was);
};
const gesendet = () => stand.schritte.filter((s) => s.startsWith('erteile'));
const verlasse = async () => {
  act(() => stand.geh('/weg'));
  await screen.findByText('woanders');
};
/** Hält die Antwort auf, bis das Ergebnis gerufen wird. */
const halte = () => {
  let weiter = () => {};
  stand.halt = new Promise((los) => (weiter = los));
  return () => act(async () => weiter());
};
const nurLesen = () => {
  stand.einsatz = {
    ...stand.einsatz,
    meine_rolle: 'beobachter',
    meine_rechte: rechteFuer('beobachter'),
  } as EinsatzAnzeige;
};
const einAuftrag = (daten: Partial<Parameters<typeof erteile>[0]> = {}) =>
  erteile({
    auftrag_text: 'Deich sichern',
    empfaenger: [{ empfaenger_typ: 'einheit', einheit_id: 1 }],
    ...daten,
  } as Parameters<typeof erteile>[0]);

describe('Öffnen', () => {
  it('steht im Platz der Seite; „zurück“ schließt und behält das Angefangene', async () => {
    renderSeite('auftraege?frage=quittung');
    await druecke('Auftrag erteilen');
    await formular();
    expect(ort()).toBe('auftraege?frage=quittung&erteilen=frei');
    await fuelle();
    await zurueck();
    expect(ort()).toBe('auftraege?frage=quittung');
    keinFormular();
    await druecke('Auftrag erteilen');
    expect(await text()).toHaveValue('Deich sichern');
    expect(screen.getByRole('checkbox', { name: 'Trupp 1' })).toBeChecked();
  });

  it('fragt an wen, was, bis wann; alles andere steht erst auf Druck da', async () => {
    await oeffne();
    const folge = [
      an(),
      await text(),
      screen.getByRole('radiogroup', { name: 'Erledigen bis' }),
      await taste('Quittieren bis'),
    ];
    for (const [i, e] of folge.slice(1).entries())
      expect(folge[i].compareDocumentPosition(e)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    for (const name of ['Dringlichkeit', 'Zielort', 'Mittel', 'Verbindung', 'Sicherheit'])
      expect(await taste(name)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Mittel' })).toBeNull();
    await druecke('Mittel');
    expect(await screen.findByRole('textbox', { name: 'Mittel' })).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Mittel' })).toBeNull();
    expect(screen.queryByRole('radio', { checked: true })).toBeNull();
  });

  it('bietet Seltenes hinter „Weitere Angaben“', async () => {
    await oeffne();
    expect(screen.queryByRole('button', { name: 'Absicht' })).toBeNull();
    await druecke('Weitere Angaben');
    await druecke('Absicht');
    expect(await screen.findByRole('textbox', { name: 'Absicht' })).toHaveFocus();
  });

  it('setzt den Fokus in das erste leere Feld', async () => {
    renderSeite('auftraege?erteilen=frei');
    await formular();
    const suche = screen.getByRole('textbox', { name: 'Andere Stelle suchen oder eintippen' });
    expect(suche).toHaveFocus();
    await waehle('Trupp 1');
    await zurueck();
    await druecke('Auftrag erteilen');
    await waitFor(async () => expect(await text()).toHaveFocus());
  });

  it('holt mit dem Finger keine Bildschirmtastatur vor die Einheiten', async () => {
    localStorage.setItem('lifeline-hub.dichte', 'komfortabel');
    renderSeite('auftraege?erteilen=frei');
    await formular();
    expect(an()).toHaveFocus();
  });

  it('ist ohne Recht gesperrt, mit Grund', async () => {
    nurLesen();
    renderSeite();
    await waitFor(async () =>
      expect(await taste('Auftrag erteilen')).toHaveAttribute('aria-disabled', 'true'),
    );
    await druecke('Auftrag erteilen');
    keinFormular();
  });
});

describe('?neu=1', () => {
  it('öffnet das Formular und räumt sich aus der Adresse', async () => {
    renderSeite('auftraege?auftrag=1&neu=1');
    await formular();
    expect(ort()).toBe('auftraege?erteilen=frei');
    await zurueck();
    expect(ort()).toBe('auftraege');
    keinFormular();
  });

  it('öffnet ohne Recht nichts, räumt aber auch dann', async () => {
    nurLesen();
    renderSeite('auftraege?auftrag=1&neu=1');
    // Was sonst in der Adresse steht, bleibt offen.
    await waitFor(() => expect(ort()).toBe('auftraege?auftrag=1'));
    keinFormular();
  });
});

describe('Erteilen', () => {
  it('nennt an der Taste, an wen, und zeigt danach den neuen Auftrag', async () => {
    await oeffne();
    expect(hell()).toMatch(/^Auftrag erteilen/);
    await waehle('Trupp 1');
    expect(hell()).toMatch(/^An Trupp 1 erteilen/);
    await waehle('Trupp 4');
    await waehle('Nord');
    expect(hell()).toMatch(/^An 3 Stellen erteilen/);
    await userEvent.type(await text(), 'Deich sichern');
    await userEvent.click(await screen.findByRole('radio', { name: '30 min' }));
    await druecke('An 3 Stellen erteilen');
    await akte('Auftrag 2');
    expect(ort()).toBe('auftraege?auftrag=2');
    expect(quittung()).toContain('Auftrag 2 an Trupp 1, Trupp 4 und Nord erteilt');
    // Zurück nimmt ihn nur, wer ihn mit Grund aufhebt.
    expect(quittung()).not.toContain('Zurücknehmen');
    expect(stand.erteilt).toMatchObject({
      auftrag_text: 'Deich sichern',
      empfaenger: [{ einheit_id: 1 }, { einheit_id: 4 }, { abschnitt_id: 5 }],
      erledigungsfrist_at: expect.any(String),
    });
    expect(stand.erteilt).not.toHaveProperty('frist_at');
    // Nach „zurück“ und erneutem Öffnen ist es leer.
    await userEvent.click(await taste('Auftrag erteilen'));
    expect(await text()).toHaveValue('');
  });

  it('führt der Reihe nach zu dem, was fehlt, mit einem Satz', async () => {
    await oeffne();
    await sende();
    expect(an()).toHaveAccessibleDescription('Mindestens eine Stelle ist nötig.');
    expect(an()).toHaveFocus();
    await waehle('Trupp 1');
    await druecke('An Trupp 1 erteilen');
    expect(await text()).toHaveFocus();
    expect(await text()).toHaveAccessibleDescription('Ein Auftragstext ist nötig.');
    expect(gesendet()).toEqual([]);
    await userEvent.type(await text(), 'Los');
    await druecke('An Trupp 1 erteilen');
    await waitFor(() => expect(gesendet()).toEqual(['erteile Los']));
  });

  it('erteilt mit einem Doppeldruck nur einen', async () => {
    await oeffne();
    await fuelle();
    const los = halte();
    const senden = await taste('An Trupp 1 erteilen');
    // Beide, bevor das Bild den ersten zeigt.
    act(() => {
      senden.click();
      senden.click();
    });
    await waitFor(() => expect(gesendet()).toHaveLength(1));
    await druecke(/An Trupp 1 erteilen|Wird erteilt/);
    await userEvent.type(await text(), '{Control>}{Enter}{/Control}');
    await los();
    await akte('Auftrag 2');
    expect(gesendet()).toHaveLength(1);
  });

  it('trägt mit dem zweiten Tipp des Doppeltipps, der es öffnet, nichts ein', async () => {
    setzeUngewoehnlichSperre(400);
    renderSeite();
    await druecke('Auftrag erteilen');
    await sende();
    expect(an()).not.toHaveAccessibleDescription();
  });

  it('behält auf Wunsch Stellen und Dringlichkeit für den nächsten, nicht die Frist', async () => {
    await oeffne();
    await fuelle();
    await userEvent.click(await screen.findByRole('radio', { name: '30 min' }));
    await druecke('Dringlichkeit');
    await userEvent.click(await screen.findByRole('radio', { name: 'Dringend' }));
    await waehle('Werte behalten');
    await druecke('An Trupp 1 erteilen');
    await waitFor(() => expect(quittung()).toContain('Auftrag 2 an Trupp 1 erteilt'));
    expect(ort()).toBe('auftraege?erteilen=frei');
    await waitFor(async () => expect(await text()).toHaveValue(''));
    expect(await text()).toHaveFocus();
    expect(screen.getByRole('checkbox', { name: 'Trupp 1' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Dringend' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '30 min' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Werte behalten' })).toBeChecked();
    await waitFor(() => expect(gruppen()[0]).toContain('auftrag-2'));
    // Geht das Formular zu, ist auch das Behaltene weg.
    await zurueck();
    await druecke('Auftrag erteilen');
    expect(await screen.findByRole('checkbox', { name: 'Trupp 1' })).not.toBeChecked();
  });

  it('nimmt nur den Teil des Filters weg, der den neuen verbirgt', async () => {
    await oeffne('auftraege?frage=laeuft&empf=einheit:1&erteilen=frei');
    await fuelle();
    await druecke('An Trupp 1 erteilen');
    await akte('Auftrag 2');
    await waitFor(() => expect(ort()).toBe('auftraege?empf=einheit:1&auftrag=2'));
    await userEvent.click(await taste('Schließen'));
    await waitFor(() => expect(ort()).toBe('auftraege?empf=einheit:1'));
    expect(gruppen()).toEqual([expect.stringContaining('auftrag-2')]);
  });

  it('bietet zum Quittieren zuerst die Vorgabe; „ohne“ fehlt dann', async () => {
    stand.vorgabe = 10;
    await oeffne();
    await druecke('Quittieren bis');
    const reihe = await screen.findByRole('radiogroup', { name: 'Quittieren bis' });
    await waitFor(() =>
      expect(
        within(reihe)
          .getAllByRole('radio')
          .map((r) => r.textContent),
      ).toEqual(['Vorgabe, 10 min', '5 min', '15 min', '30 min', 'Uhrzeit']),
    );
    expect(within(reihe).queryByRole('radio', { checked: true })).toBeNull();
  });

  it('sagt bei einer Uhrzeit, wann das ist, und führt zu einer, die es nicht gibt', async () => {
    await oeffne();
    await fuelle();
    await userEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Erledigen bis' })).getByRole('radio', {
        name: 'Uhrzeit',
      }),
    );
    const uhr = await screen.findByRole('textbox', { name: 'Erledigen bis, Uhrzeit' });
    expect(uhr).toHaveFocus();
    await userEvent.type(uhr, 'bald');
    await druecke('An Trupp 1 erteilen');
    expect(uhr).toHaveAccessibleDescription('Zeit nicht lesbar. Beispiel: 1405');
    expect(uhr).toHaveFocus();
    expect(gesendet()).toEqual([]);
    await userEvent.clear(uhr);
    await userEvent.type(uhr, '+45');
    expect(uhr).toHaveAccessibleDescription(/^Also bis \d{4}|^Also bis morgen/);
  });
});

describe('Entwurf', () => {
  it('hängt nicht an Filter oder Adresse der Liste', async () => {
    await oeffne('auftraege?frage=quittung&erteilen=frei');
    await fuelle();
    await verlasse();
    act(() => stand.geh('/einsaetze/7/auftraege?richtung=extern&erteilen=frei'));
    expect(await text()).toHaveValue('Deich sichern');
    expect(await screen.findByText(/^Angefangen/)).toBeInTheDocument();
    await druecke('Verwerfen');
    await waitFor(async () => expect(await text()).toHaveValue(''));
  });

  it('hat nach einer Ablehnung noch alles, und der Rahmen sagt sie, wenn jemand weiter ist', async () => {
    await oeffne();
    await fuelle();
    await druecke('Mittel');
    await userEvent.type(await screen.findByRole('textbox', { name: 'Mittel' }), 'Pumpe');
    stand.ablehnung = { erteile: 'Einsatz ist beendet' };
    const los = halte();
    await druecke('An Trupp 1 erteilen');
    await waitFor(() => expect(gesendet()).toHaveLength(1));
    await verlasse();
    await los();
    expect(
      await screen.findByText('Auftrag an Trupp 1 nicht erteilt: Einsatz ist beendet'),
    ).toBeVisible();
    await druecke('Öffnen');
    expect(await text()).toHaveValue('Deich sichern');
    expect(screen.getByRole('textbox', { name: 'Mittel' })).toHaveValue('Pumpe');
    expect(await screen.findByRole('checkbox', { name: 'Trupp 1' })).toBeChecked();
    expect(await abgelehnt()).toBe('Nicht erteilt: Einsatz ist beendet');
  });
});

describe('Geht die Antwort verloren', () => {
  it('lädt neu und zeigt den Auftrag, der angekommen ist', async () => {
    await oeffne();
    await fuelle();
    stand.antwortVerloren = 'erteile';
    await sende('An Trupp 1 erteilen');
    await akte('Auftrag 2');
    expect(quittung()).toContain('Auftrag 2 an Trupp 1 erteilt');
    expect(gesendet()).toHaveLength(1);
  });

  it('sagt „ungewiss“, behält die Eingabe und sieht vor dem nächsten Senden nach', async () => {
    await oeffne();
    await fuelle();
    stand.ohneAntwort = 'erteile';
    await sende('An Trupp 1 erteilen');
    expect(await abgelehnt()).toMatch(/^Ungewiss, ob erteilt/);
    expect(await text()).toHaveValue('Deich sichern');
    // Er kam spät doch noch an.
    einAuftrag();
    stand.ohneAntwort = undefined;
    await sende('An Trupp 1 erteilen');
    await akte('Auftrag 2');
    expect(gesendet()).toHaveLength(1);
  });

  it('sendet noch einmal, wenn es ihn am Server nicht gibt', async () => {
    await oeffne();
    await fuelle();
    stand.ohneAntwort = 'erteile';
    await sende('An Trupp 1 erteilen');
    expect(await abgelehnt()).toMatch(/^Ungewiss, ob erteilt/);
    stand.ohneAntwort = undefined;
    await sende('An Trupp 1 erteilen');
    await akte('Auftrag 2');
    expect(gesendet()).toHaveLength(2);
    expect(stand.auftraege).toHaveLength(2);
  });

  it('sendet nichts, solange niemand sagen kann, ob es ihn schon gibt', async () => {
    await oeffne();
    await fuelle();
    stand.ohneAntwort = 'erteile';
    stand.stoerung = { alle: 500 };
    await sende('An Trupp 1 erteilen');
    expect(await abgelehnt()).toMatch(/^Ungewiss, ob erteilt/);
    stand.ohneAntwort = undefined;
    await sende('An Trupp 1 erteilen');
    await waitFor(async () => expect(await abgelehnt()).toMatch(/^Nicht noch einmal gesendet/));
    expect(gesendet()).toHaveLength(1);
    expect(await text()).toHaveValue('Deich sichern');
  });

  it('sagt es, wenn der erste doch ankam und hier inzwischen anderes steht', async () => {
    await oeffne();
    await fuelle();
    stand.ohneAntwort = 'erteile';
    await sende('An Trupp 1 erteilen');
    expect(await abgelehnt()).toMatch(/^Ungewiss, ob erteilt/);
    einAuftrag();
    stand.ohneAntwort = undefined;
    await userEvent.type(await text(), ' und räumen');
    await sende('An Trupp 1 erteilen');
    await waitFor(async () => expect(await abgelehnt()).toMatch(/Auftrag 2 ist schon erteilt/));
    expect(gesendet()).toHaveLength(1);
    // Der nächste Druck geschieht im Wissen darum.
    await sende('An Trupp 1 erteilen');
    await akte('Auftrag 3');
    expect(gesendet()).toHaveLength(2);
  });
});

describe('Aus einer Sofortmeldung', () => {
  beforeEach(() => {
    stand.meldungen = [meldung(66, { ...SOFORT, absender: 'RK 1', inhalt: 'Person im Keller' })];
  });

  it('öffnet an ihrer Zeile, nennt sie und geht über ihre Route hinaus', async () => {
    renderSeite();
    await druecke('Auftrag erteilen aus Nr. 166');
    const offen = await formular();
    expect(ort()).toBe('auftraege?erteilen=66');
    expect(within(offen).getByRole('link', { name: 'Aus Nr. 166' })).toBeVisible();
    expect(await text()).toHaveValue('RK 1: Person im Keller');
    expect(screen.queryByRole('checkbox', { name: 'Werte behalten' })).toBeNull();
    await waehle('Trupp 4');
    await druecke('An Trupp 4 erteilen');
    await akte('Auftrag 2');
    await waitFor(() =>
      expect(stand.schritte).toEqual(['erteileAusMeldung 66', 'status 66 in_bearbeitung']),
    );
    expect(quittung()).toContain('Auftrag 2 an Trupp 4 erteilt');
  });

  it('hat ihren eigenen Entwurf', async () => {
    await oeffne();
    await fuelle();
    act(() => stand.geh('/einsaetze/7/auftraege?erteilen=66'));
    await waitFor(async () => expect(await text()).toHaveValue('RK 1: Person im Keller'));
    act(() => stand.geh('/einsaetze/7/auftraege?erteilen=frei'));
    await waitFor(async () => expect(await text()).toHaveValue('Deich sichern'));
  });

  it('geht nicht mehr hinaus, sobald jemand anders ihn erteilt hat', async () => {
    await oeffne('auftraege?erteilen=66');
    stand.meldungen = [{ ...stand.meldungen[0], auftrag_id: 1 }];
    await act(() => stand.client.invalidateQueries());
    await waehle('Trupp 1');
    expect(await screen.findByText('Nr. 166 hat schon einen Auftrag')).toBeVisible();
    await druecke('An Trupp 1 erteilen');
    expect(stand.schritte).toEqual([]);
    await druecke('Diesen Auftrag öffnen');
    await akte('Auftrag 1');
  });

  it('findet ihn nach einer verlorenen Antwort über die Meldung', async () => {
    await oeffne('auftraege?erteilen=66');
    await waehle('Trupp 1');
    stand.antwortVerloren = 'erteileAusMeldung';
    await druecke('An Trupp 1 erteilen');
    await akte('Auftrag 2');
    expect(gesendet()).toHaveLength(1);
  });

  it('bietet die Taste nur, wer auch Meldungen schreibt', async () => {
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: stand.einsatz.meine_rechte?.filter((r) => r !== 'module:meldungen:write'),
    } as EinsatzAnzeige;
    renderSeite();
    await screen.findByText('Person im Keller');
    await taste('Auftrag erteilen');
    expect(screen.queryByRole('button', { name: 'Auftrag erteilen aus Nr. 166' })).toBeNull();
  });
});

describe('Ohne Netz', () => {
  it('sperrt das Erteilen mit Grund und merkt auf Druck einen Tagebucheintrag vor', async () => {
    await oeffne();
    await fuelle();
    act(() => setzeOnline(false));
    await waitFor(async () =>
      expect(await taste(/An Trupp 1 erteilen/)).toHaveAccessibleDescription('ohne Netz'),
    );
    expect(await taste('Als Tagebucheintrag vormerken')).toBeInTheDocument();
    await druecke('Als Tagebucheintrag vormerken');
    await waitFor(() => expect(quittung()).toContain('Vorgemerkt, noch nicht erteilt'));
    const wartende = await queueLaden(benutzerFixture().id, 7);
    expect(wartende.map((w) => w.eintrag)).toMatchObject([
      { typ: 'anordnung', inhalt: 'Deich sichern', an: 'Trupp 1', von: 'Nutzer' },
    ]);
    // Der Auftrag fehlt noch: Er bleibt stehen, und dasselbe geht nicht zweimal ins Tagebuch.
    expect(await text()).toHaveValue('Deich sichern');
    expect(screen.queryByRole('button', { name: 'Als Tagebucheintrag vormerken' })).toBeNull();
    expect(gesendet()).toEqual([]);
  });

  it('öffnet auch aus der Sofortmeldung noch, zum Vormerken', async () => {
    stand.meldungen = [meldung(66, { ...SOFORT, absender: 'RK 1', inhalt: 'Person im Keller' })];
    renderSeite();
    await taste('Auftrag erteilen aus Nr. 166');
    act(() => setzeOnline(false));
    await druecke('Auftrag erteilen aus Nr. 166');
    await formular();
    expect(await text()).toHaveValue('RK 1: Person im Keller');
    expect(await taste('Als Tagebucheintrag vormerken')).toBeInTheDocument();
  });

  it('nennt im Eintrag die Meldung, aus der er kommt', async () => {
    stand.meldungen = [meldung(66, { ...SOFORT, absender: 'RK 1', inhalt: 'Person im Keller' })];
    renderSeite();
    await druecke('Auftrag erteilen aus Nr. 166');
    await formular();
    await waehle('Trupp 1');
    act(() => setzeOnline(false));
    await druecke('Als Tagebucheintrag vormerken');
    await waitFor(() => expect(quittung()).toContain('Vorgemerkt, noch nicht erteilt'));
    const wartende = await queueLaden(benutzerFixture().id, 7);
    expect(wartende.map((w) => w.eintrag.inhalt)).toEqual([
      'RK 1: Person im Keller\nAus Meldung #166',
    ]);
  });

  it('bietet das Vormerken nur, wer ins Tagebuch schreiben darf', async () => {
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: stand.einsatz.meine_rechte?.filter((r) => r !== 'module:etb:write'),
    } as EinsatzAnzeige;
    await oeffne();
    act(() => setzeOnline(false));
    await screen.findByText('ohne Netz', { selector: '.ll-akte-fuss *' });
    expect(fuss()).toHaveLength(1);
  });
});

it('zeigt eine geänderte Liste, ohne das Formular zu stören', async () => {
  await oeffne();
  await fuelle();
  aendere(1, () => ({ auftrag_text: 'Neu' }));
  await act(() => stand.client.invalidateQueries());
  expect(await text()).toHaveValue('Deich sichern');
});
