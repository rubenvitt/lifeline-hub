import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { einsatzKeys } from '../api/queryKeys';
import type { BenachrichtigungVerlauf, OpenAlarm, OpenAlarms } from '../api/types';
import { ArbeitsplatzProvider } from '../arbeitsplatz/ArbeitsplatzProvider';
import { setzeAlarmMute, setzeTonTor, spieleAlarmTon } from './alarmTon';
import {
  TON_HALTEN_MS,
  TON_VORTRITT_MS,
  erstelleTonTor,
  TON_BESTAETIGUNG_MS,
  TON_RUNDEN,
  useMeldeImArbeitsplatz,
  useQuittungenImArbeitsplatz,
  type ArbeitsplatzMeldung,
} from './arbeitsplatzAlarm';
import { quittiert } from './benachrichtigungGedaechtnis';

/**
 * Alarm einmal je Arbeitsplatz (LLH-2728). Der Ton: zwei Tore an einer gemeinsamen Web-Lock-Attrappe,
 * wie zwei Fenster im selben Browser. Gesehen und Gelesen: zwei Provider in einem Prozess, Node stellt
 * `BroadcastChannel` zwischen ihnen zu. Den Ablauf mit echtem Server zeigt
 * `e2e/arbeitsplatz-alarm.spec.ts`.
 */

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setzeAlarmMute(false);
});

/** `navigator.locks` mit `ifAvailable`: Wer die Sperre nicht sofort bekommt, bekommt `null`. */
class Sperren {
  gehalten = new Set<string>();
  request(
    name: string,
    _optionen: { ifAvailable?: boolean },
    rueckruf: (sperre: { name: string } | null) => unknown,
  ): Promise<unknown> {
    if (this.gehalten.has(name)) return Promise.resolve(rueckruf(null));
    this.gehalten.add(name);
    return Promise.resolve(rueckruf({ name })).finally(() => this.gehalten.delete(name));
  }
}

/** Was die Fenster über den Kanal melden: gespielte Anlässe, gemerkt wie im Hook. */
class Kanal {
  private gespielt = new Map<string, number>();
  add(s: string) {
    this.gespielt.set(s, Date.now());
  }
  has(s: string) {
    const am = this.gespielt.get(s);
    return am !== undefined && Date.now() - am <= TON_HALTEN_MS;
  }
}

function tor(
  sperren: Sperren,
  opts: { vorn: boolean; frei?: boolean; kanal?: Kanal; stumm?: boolean },
) {
  const kanal = opts.kanal ?? new Kanal();
  return erstelleTonTor({
    kanalName: 'lfh-arbeitsplatz:7',
    istVorn: () => opts.vorn,
    istFrei: () => opts.frei ?? true,
    sperren: sperren as unknown as LockManager,
    // `stumm`: das Fenster spielt, aber seine Meldung kommt nie an.
    meldeGespielt: (s) => {
      if (!opts.stumm) kanal.add(s);
    },
    istGespielt: (s) => kanal.has(s),
  });
}

describe('Ton einmal je Arbeitsplatz', () => {
  it('zwei Fenster, ein Alarm: das zuletzt bediente spielt, das andere bleibt still', async () => {
    vi.useFakeTimers();
    const sperren = new Sperren();
    const vorn = vi.fn();
    const hinten = vi.fn();
    // Das hintere hört den Alarm zuerst: Es wartet trotzdem.
    tor(sperren, { vorn: false })('b-40-', hinten);
    tor(sperren, { vorn: true })('b-40-', vorn);
    await vi.advanceTimersByTimeAsync(TON_VORTRITT_MS * 3);
    expect(vorn).toHaveBeenCalledTimes(1);
    expect(hinten).not.toHaveBeenCalled();
  });

  it('zeigt das vordere den Alarm nicht, spielt das nächste nach dem Vortritt', async () => {
    vi.useFakeTimers();
    const sperren = new Sperren();
    const frei = vi.fn();
    const gesperrt = vi.fn();
    tor(sperren, { vorn: false, frei: false })('b-41-', gesperrt);
    tor(sperren, { vorn: false })('b-41-', frei);
    await vi.advanceTimersByTimeAsync(TON_VORTRITT_MS - 1);
    expect(frei).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(TON_VORTRITT_MS * 2);
    // Wessen Ton der Browser sperrt, lässt dem anderen den Vortritt.
    expect(frei).toHaveBeenCalledTimes(1);
    expect(gesperrt).not.toHaveBeenCalled();
  });

  it('ist der Ton im zuletzt bedienten gesperrt, spielt ein freies (LLH-2678)', async () => {
    vi.useFakeTimers();
    const sperren = new Sperren();
    const gesperrt = vi.fn();
    const frei = vi.fn();
    tor(sperren, { vorn: true, frei: false })('b-44-', gesperrt);
    tor(sperren, { vorn: false })('b-44-', frei);
    await vi.advanceTimersByTimeAsync(TON_VORTRITT_MS * 4);
    // Ein bedientes Fenster, in dem der Browser den Ton sperrt, ruft nicht vor einem freien.
    expect(frei).toHaveBeenCalledTimes(1);
    expect(gesperrt).not.toHaveBeenCalled();
  });

  it('bleibt der Ton im rufenden Fenster gesperrt, ruft ein später fragendes trotzdem (LLH-2678)', async () => {
    vi.useFakeTimers();
    const sperren = new Sperren();
    const gesperrt = vi.fn();
    const spaet = vi.fn();
    // Das einzige Fenster, das zuerst fragt, kann nicht spielen (Ton gesperrt).
    tor(sperren, { vorn: true, frei: false })('b-45-', gesperrt);
    await vi.advanceTimersByTimeAsync(TON_VORTRITT_MS * 3);
    expect(gesperrt).toHaveBeenCalledTimes(1);
    // Ein freies Fenster fragt erst danach (gedrosselter Hintergrund-Tab): Lieber doppelt als stumm.
    tor(sperren, { vorn: false })('b-45-', spaet);
    await vi.advanceTimersByTimeAsync(TON_VORTRITT_MS * 2);
    expect(spaet).toHaveBeenCalledTimes(1);
  });

  it('hält ein eingefrorenes Fenster die Sperre, ruft das andere nach der Frist (LLH-2678)', async () => {
    vi.useFakeTimers();
    const sperren = new Sperren();
    const kanal = new Kanal();
    // Eingefroren: Die Sperre ist vergeben, ihr Rückruf läuft erst nach dem Auftauen.
    sperren.gehalten.add('lfh-arbeitsplatz:7:ton:b-46-');
    const wach = vi.fn();
    tor(sperren, { vorn: false, kanal })('b-46-', wach);
    await vi.advanceTimersByTimeAsync(TON_VORTRITT_MS + TON_BESTAETIGUNG_MS - 1);
    expect(wach).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(TON_VORTRITT_MS + 1);
    expect(wach).toHaveBeenCalledTimes(1);
    // Taut das eingefrorene auf, ruft es nicht mehr: Das andere hat es gemeldet.
    sperren.gehalten.clear();
    const aufgetaut = vi.fn();
    tor(sperren, { vorn: true, kanal })('b-46-', aufgetaut);
    await vi.advanceTimersByTimeAsync(1);
    expect(aufgetaut).not.toHaveBeenCalled();
  });

  it('meldet das spielende Fenster sich, bleibt das andere nach der Frist still', async () => {
    vi.useFakeTimers();
    const sperren = new Sperren();
    const kanal = new Kanal();
    const vorn = vi.fn();
    const hinten = vi.fn();
    tor(sperren, { vorn: true, kanal })('b-47-', vorn);
    tor(sperren, { vorn: false, kanal })('b-47-', hinten);
    await vi.advanceTimersByTimeAsync(TON_BESTAETIGUNG_MS * TON_RUNDEN * 2);
    expect(vorn).toHaveBeenCalledTimes(1);
    expect(hinten).not.toHaveBeenCalled();
  });

  it('kommt keine Meldung an, ruft das andere nach Runden selbst: lieber doppelt als stumm', async () => {
    vi.useFakeTimers();
    const sperren = new Sperren();
    const kanal = new Kanal();
    const vorn = vi.fn();
    const hinten = vi.fn();
    tor(sperren, { vorn: true, kanal, stumm: true })('b-48-', vorn);
    tor(sperren, { vorn: false, kanal })('b-48-', hinten);
    await vi.advanceTimersByTimeAsync(TON_BESTAETIGUNG_MS * TON_RUNDEN * 2);
    expect(vorn).toHaveBeenCalledTimes(1);
    expect(hinten).toHaveBeenCalledTimes(1);
  });

  it('ist das Fenster mit dem Ton weg, spielt beim nächsten Alarm das verbliebene', async () => {
    vi.useFakeTimers();
    const sperren = new Sperren();
    const bleibt = vi.fn();
    tor(sperren, { vorn: true })('b-42-', () => {});
    tor(sperren, { vorn: false })('b-42-', bleibt);
    await vi.advanceTimersByTimeAsync(TON_VORTRITT_MS * 3);
    expect(bleibt).not.toHaveBeenCalled();
    // Das vordere ist zu; der nächste Alarm hat eine eigene Sperre.
    tor(sperren, { vorn: false })('b-43-', bleibt);
    await vi.advanceTimersByTimeAsync(TON_VORTRITT_MS * 3);
    expect(bleibt).toHaveBeenCalledTimes(1);
  });

  it('ruft derselbe Alarm nach der Haltezeit wieder, klingt er wieder', async () => {
    vi.useFakeTimers();
    const sperren = new Sperren();
    const spiele = vi.fn();
    const t = tor(sperren, { vorn: true });
    t('n-5', spiele);
    t('n-5', spiele);
    await vi.advanceTimersByTimeAsync(TON_HALTEN_MS + 1);
    t('n-5', spiele);
    await vi.advanceTimersByTimeAsync(1);
    expect(spiele).toHaveBeenCalledTimes(2);
  });

  it('ohne Web Locks spielt jedes Fenster wie bisher', () => {
    const spiele = vi.fn();
    erstelleTonTor({ kanalName: 'k', istVorn: () => false, sperren: null })('b-1-', spiele);
    expect(spiele).toHaveBeenCalledTimes(1);
  });

  it('spieleAlarmTon gibt einen Anlass mit Schlüssel ans Tor, stumm gar nicht', () => {
    const anTor = vi.fn();
    const weg = setzeTonTor(anTor);
    try {
      spieleAlarmTon('alarm', 'b-7-');
      expect(anTor).toHaveBeenCalledWith('b-7-', expect.any(Function));
      setzeAlarmMute(true);
      spieleAlarmTon('alarm', 'b-8-');
      expect(anTor).toHaveBeenCalledTimes(1);
    } finally {
      weg();
    }
  });
});

function alarm(id: number): OpenAlarm {
  return {
    notification: {
      id,
      einsatz_id: 5,
      art: 'sofortmeldung',
      stufe: 'alarm',
      bezug_typ: 'meldung',
      bezug_id: id * 10,
      erstellt_at: '2026-12-28 10:00:00',
      titel: 'Sofortmeldung',
      pfad: `/einsaetze/5/meldungen/${id * 10}`,
    },
    older_unseen_ids: [],
    takeover_references: [],
    ends_when_seen: false,
  } as unknown as OpenAlarm;
}

const melder = new Map<string, ArbeitsplatzMeldung>();

function Sender({ id }: { id: string }) {
  const melde = useMeldeImArbeitsplatz();
  useEffect(() => {
    melder.set(id, melde);
  }, [id, melde]);
  return null;
}

function Empfaenger({
  toasts,
  eingang,
}: {
  toasts: { entferneBenachrichtigung: (id: number) => void };
  eingang: { entferneBenachrichtigung: (id: number) => void; entferneBis: (bis: number) => void };
}) {
  useQuittungenImArbeitsplatz(5, toasts, eingang);
  return null;
}

describe('Gesehen und Gelesen über den Kanal', () => {
  it('nimmt das andere Fenster sofort mit, ohne erneut zu quittieren', async () => {
    const qc = new QueryClient();
    qc.setQueryData<OpenAlarms>(einsatzKeys.alarme(5), {
      entries: [alarm(4)],
      total: 1,
      unseen: 1,
    } as unknown as OpenAlarms);
    qc.setQueryData<BenachrichtigungVerlauf>(einsatzKeys.benachrichtigungVerlauf(5), {
      eintraege: [
        { id: 4, stufe: 'alarm', quittiert_at: null },
        { id: 6, stufe: 'hinweis', quittiert_at: null },
        { id: 8, stufe: 'hinweis', quittiert_at: null },
      ],
      ungelesen: 2,
    } as unknown as BenachrichtigungVerlauf);
    const toasts = { entferneBenachrichtigung: vi.fn() };
    const eingang = { entferneBenachrichtigung: vi.fn(), entferneBis: vi.fn() };

    render(
      <MemoryRouter initialEntries={['/einsaetze/5/etb']}>
        <ArbeitsplatzProvider benutzerId={7} fensterId="links">
          <Sender id="links" />
        </ArbeitsplatzProvider>
      </MemoryRouter>,
    );
    render(
      <MemoryRouter initialEntries={['/einsaetze/5/lagekarte']}>
        <QueryClientProvider client={qc}>
          <ArbeitsplatzProvider benutzerId={7} fensterId="rechts">
            <Empfaenger toasts={toasts} eingang={eingang} />
          </ArbeitsplatzProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(melder.get('links')).toBeDefined());

    // Bis die Abonnements stehen, kann die erste Nachricht verhallen: wiederholen.
    await waitFor(() => {
      melder.get('links')!.gesehen(5, [4]);
      expect(toasts.entferneBenachrichtigung).toHaveBeenCalledWith(4);
    });
    expect(eingang.entferneBenachrichtigung).toHaveBeenCalledWith(4);
    expect(quittiert.has(4)).toBe(true);
    const alarme = qc.getQueryData<OpenAlarms>(einsatzKeys.alarme(5))!;
    expect(alarme.unseen).toBe(0);
    expect(alarme.entries[0].notification.quittiert_at).toBeTruthy();
    expect(
      qc.getQueryData<BenachrichtigungVerlauf>(einsatzKeys.benachrichtigungVerlauf(5))!.eintraege[0]
        .quittiert_at,
    ).toBeTruthy();

    await act(async () => melder.get('links')!.gelesen(5, 6));
    await waitFor(() => expect(eingang.entferneBis).toHaveBeenCalledWith(6));
    const verlauf = qc.getQueryData<BenachrichtigungVerlauf>(
      einsatzKeys.benachrichtigungVerlauf(5),
    )!;
    expect(verlauf.ungelesen).toBe(1);
  });
});
