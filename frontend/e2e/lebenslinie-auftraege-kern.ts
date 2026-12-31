import { expect, type Page } from '@playwright/test';

// Was die Specs der neuen Seite „Aufträge und Befehle“ an Aufträgen anlegen.

interface Gesaet {
  id: number;
  empfaenger: { id: number }[];
}

export const wireVor = (minuten: number) =>
  new Date(Date.now() - minuten * 60_000).toISOString().slice(0, 19).replace('T', ' ');

export const sende = async <T extends { id: number } = Gesaet>(
  page: Page,
  pfad: string,
  data: object = {},
  method: 'POST' | 'PATCH' = 'POST',
): Promise<T> => {
  const r = await page.request.fetch(pfad, { method, data });
  expect(r.ok(), `${pfad}: ${r.status()} ${await r.text()}`).toBe(true);
  return (await r.json()) as T;
};
/** Erteilt vor so vielen Minuten; `quittiert` die ersten so vielen Empfänger. */
export const erteile = async (
  page: Page,
  einsatz: string,
  vor: number,
  auftrag_text: string,
  { an, quittiert = 0, ...mehr }: { an: string[]; quittiert?: number } & Record<string, unknown>,
) => {
  const auftrag = await sende(page, `/api/incidents/${einsatz}/tasks`, {
    auftrag_text,
    erteilt_at: wireVor(vor),
    empfaenger: an.map((extern_bezeichnung) => ({
      empfaenger_typ: 'extern',
      extern_kategorie: 'andere_bos',
      extern_bezeichnung,
    })),
    ...mehr,
  });
  for (const e of auftrag.empfaenger.slice(0, quittiert))
    await sende(
      page,
      `/api/incidents/${einsatz}/tasks/${auftrag.id}/recipients/${e.id}/acknowledge`,
    );
  return auftrag.id;
};
