import type { AdapterAnzeige, AdapterArtAnzeige, AdapterListe } from '../api/types';

/**
 * Testdaten der Adapter-Verwaltung (LLH-2018). Die Art „Beispiel-Alarmquelle“ ist erfunden: in
 * Produktion gibt es noch keine (`Verzeichnis::produktiv()` ist leer).
 */
export const BEISPIEL_ART: AdapterArtAnzeige = {
  code: 'beispiel',
  bezeichnung: 'Beispiel-Alarmquelle',
  felder: [
    { name: 'url', bezeichnung: 'Adresse', typ: 'url', pflicht: true, max: 512 },
    { name: 'standort', bezeichnung: 'Standort-Kennung', typ: 'text', pflicht: false, max: 40 },
  ],
  plaetze: [
    { name: 'token', bezeichnung: 'API-Schlüssel', pflicht: true },
    { name: 'kennwort', bezeichnung: 'Kennwort des Abrufkontos', pflicht: false },
  ],
  intervall_min_s: 30,
  intervall_vorschlag_s: 60,
  http_im_lan: false,
  zweck: 'abruf',
  is_alarm: false,
  nimmt_ausloeser: false,
};

/** Eine Versand-Art (LLH-2126): prüft im festen Takt nur die Verbindung. */
export const SMTP_ART: AdapterArtAnzeige = {
  code: 'smtp',
  bezeichnung: 'E-Mail (SMTP)',
  felder: [
    { name: 'host', bezeichnung: 'Server', typ: 'host', pflicht: true, max: 253 },
    { name: 'absender', bezeichnung: 'Absenderadresse', typ: 'text', pflicht: true, max: 254 },
  ],
  plaetze: [{ name: 'passwort', bezeichnung: 'Passwort', pflicht: false }],
  intervall_min_s: 900,
  intervall_vorschlag_s: 3600,
  http_im_lan: false,
  zweck: 'versand',
  is_alarm: false,
  nimmt_ausloeser: false,
};

/** Divera 24/7 (LLH-1193): ruft Alarme ab und trägt die Freigabe des Aufgabenträgers. */
export const DIVERA_ART: AdapterArtAnzeige = {
  code: 'divera',
  bezeichnung: 'Divera 24/7',
  felder: [],
  plaetze: [{ name: 'accesskey', bezeichnung: 'Accesskey', pflicht: true }],
  intervall_min_s: 30,
  intervall_vorschlag_s: 60,
  http_im_lan: false,
  zweck: 'abruf',
  is_alarm: true,
  nimmt_ausloeser: true,
};

/** Eine Divera-Anbindung zu {@link DIVERA_ART}, ohne Freigabe. */
export function diveraAdapterFixture(
  id: string,
  extra: Partial<AdapterAnzeige> = {},
): AdapterAnzeige {
  return adapterFixture(id, {
    art: 'divera',
    art_bezeichnung: 'Divera 24/7',
    einstellungen: {} as never,
    geheimnisse: [
      {
        name: 'accesskey',
        bezeichnung: 'Accesskey',
        pflicht: true,
        is_gesetzt: true,
        is_unlesbar: false,
      },
    ],
    ...extra,
  });
}

/** Postfach (IMAP, LLH-1195): holt Alarmdepeschen per Mail ab; hier mit zwei Freitext-Feldern. */
export const POSTFACH_ART: AdapterArtAnzeige = {
  code: 'postfach',
  bezeichnung: 'Postfach (IMAP)',
  felder: [
    { name: 'host', bezeichnung: 'Server', typ: 'host', pflicht: true, max: 253 },
    { name: 'benutzer', bezeichnung: 'Benutzer', typ: 'text', pflicht: true, max: 256 },
    { name: 'absender', bezeichnung: 'Erlaubte Absender', typ: 'text', pflicht: true, max: 2048 },
    { name: 'profil', bezeichnung: 'Profil', typ: 'text', pflicht: true, max: 20 },
    {
      name: 'freitext_stichwort',
      bezeichnung: 'Bezeichnung Stichwort',
      typ: 'text',
      pflicht: false,
      max: 500,
    },
    {
      name: 'freitext_meldung',
      bezeichnung: 'Bezeichnung Meldung',
      typ: 'text',
      pflicht: false,
      max: 500,
    },
  ],
  plaetze: [{ name: 'passwort', bezeichnung: 'Passwort', pflicht: true }],
  intervall_min_s: 15,
  intervall_vorschlag_s: 30,
  http_im_lan: false,
  zweck: 'abruf',
  is_alarm: true,
  nimmt_ausloeser: false,
};

/** Eine Postfach-Anbindung zu {@link POSTFACH_ART}. */
export function postfachAdapterFixture(
  id: string,
  extra: Partial<AdapterAnzeige> = {},
): AdapterAnzeige {
  return adapterFixture(id, {
    art: 'postfach',
    art_bezeichnung: 'Postfach (IMAP)',
    einstellungen: {
      host: 'imap.example.org',
      benutzer: 'alarm@example.org',
      absender: '@leitstelle.example',
      profil: 'freitext',
    } as never,
    intervall_s: 30,
    geheimnisse: [
      {
        name: 'passwort',
        bezeichnung: 'Passwort',
        pflicht: true,
        is_gesetzt: true,
        is_unlesbar: false,
      },
    ],
    ...extra,
  });
}

/** Eine SMTP-Anbindung zu {@link SMTP_ART}. */
export function smtpAdapterFixture(
  id: string,
  extra: Partial<AdapterAnzeige> = {},
): AdapterAnzeige {
  return adapterFixture(id, {
    art: 'smtp',
    art_bezeichnung: 'E-Mail (SMTP)',
    einstellungen: { host: 'mail.example.org', absender: 'einsatz@example.org' } as never,
    intervall_s: 3600,
    letzte_anzahl: 0,
    geheimnisse: [
      {
        name: 'passwort',
        bezeichnung: 'Passwort',
        pflicht: false,
        is_gesetzt: true,
        is_unlesbar: false,
      },
    ],
    ...extra,
  });
}

export function adapterFixture(id: string, extra: Partial<AdapterAnzeige> = {}): AdapterAnzeige {
  return {
    id,
    art: 'beispiel',
    art_bezeichnung: 'Beispiel-Alarmquelle',
    name: `Adapter ${id}`,
    einstellungen: { url: 'https://alarm.example/api', standort: 'WA-01' } as never,
    intervall_s: 60,
    lan_erlaubt: false,
    zustand: 'ok',
    fehlversuche: 0,
    letzter_erfolg_at: '2026-11-22 08:37:00',
    letzte_anzahl: 4,
    naechster_abruf_at: '2026-11-22 08:38:00',
    geheimnisse: [
      {
        name: 'token',
        bezeichnung: 'API-Schlüssel',
        pflicht: true,
        is_gesetzt: true,
        gesetzt_at: '2026-11-21 17:04:00',
        gesetzt_von_name: 'R. Vitt',
        is_unlesbar: false,
      },
      {
        name: 'kennwort',
        bezeichnung: 'Kennwort des Abrufkontos',
        pflicht: false,
        is_gesetzt: false,
        is_unlesbar: false,
      },
    ],
    angelegt_at: '2026-11-21 17:02:00',
    geaendert_at: '2026-11-21 17:04:00',
    ...extra,
  };
}

export function adapterListeFixture(extra: Partial<AdapterListe> = {}): AdapterListe {
  return {
    adapter: [adapterFixture('a1')],
    arten: [BEISPIEL_ART],
    speicher: 'bereit',
    speicher_fingerabdruck: '7f3a9c21e04b5d86',
    ...extra,
  };
}
