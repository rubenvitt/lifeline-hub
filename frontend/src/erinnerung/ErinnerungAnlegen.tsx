import { App, Button, Form, Space, theme } from 'antd';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { legeErinnerungAn } from '../api/erinnerungen';
import { FRAME_QUERY } from '../api/frameQuery';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzAnzeige, Erinnerung, ModulFreigaben, NeueErinnerung } from '../api/types';
import { EinsatzAnzeigeProvider } from '../anzeige/AnzeigeKonventionenContext';
import { useCommandPaletteOptional } from '../command-palette/CommandPaletteProvider';
import { ErfassungsModal, type Speicherung } from '../components/Erfassung';
import { Kennung, schriftStil, useRollen } from '../components/instrument';
import { darfZielmodulSchreiben } from '../einsatz/schreibrecht';
import { istKeyFreigegeben } from '../einsatz/modulRegistry';
import { useFunktionsVorschlaege } from '../fuehrung/useFunktionsVorschlaege';
import { useGeraetDarf } from '../geraet/geraetSicht';
import { IconKreuz } from '../icons';
import { erinnerungenPfad } from '../routing/deeplinks';
import {
  ErinnerungFelder,
  erinnerungAusWerten,
  erinnerungStartwerte,
  type ErinnerungFormWerte,
} from './ErinnerungFormular';
import { bezugKennung as bezugWortKennung } from './bezugWort';
import { ERINNERUNG_ANLEGEN_EVENT } from './ereignis';

/**
 * Erinnerung von überall anlegen (LLH-2312, Entwurf
 * `docs/superpowers/specs/2026-12-15-dcz6t7i2-erinnerungen-ueberall-design.md`): EIN Dialog
 * „Neue Erinnerung“ über der aktuellen Seite, gehalten im Einsatzrahmen. Wege dorthin: das Kürzel
 * Strg+Shift+E (⌘⇧E), die Sprungpalette (über {@link ERINNERUNG_ANLEGEN_EVENT}, sie lebt über dem
 * Rahmen), das ⋮ an Meldung und Auftrag und der Block in den Eingängen ({@link useErinnerungAnlegen}).
 */

/** Ein Bezug, den der Server für eine Erinnerung kennt (`src/routes/erinnerung.rs`, Allowlist). */
export interface ErinnerungBezug {
  typ: 'meldung' | 'auftrag';
  id: number;
  /** Laufende Nummer im Einsatz; ohne steht nur das Wort. */
  lfdNr: number | null;
  /** Wortlaut der Meldung bzw. Text des Auftrags, für Titelvorschlag und Anzeige. */
  text: string;
}

export { ERINNERUNG_ANLEGEN_EVENT };

/** „Meldung #12“ bzw. „Auftrag“ ohne Nummer. */
export function bezugKennung(b: Pick<ErinnerungBezug, 'typ' | 'lfdNr'>): string {
  return bezugWortKennung(b.typ, b.lfdNr);
}

/**
 * Titelvorschlag aus dem Bezug: „Meldung #12: Wortlaut“, eine Zeile, über 80 Zeichen auf 77 und
 * „…“ gekürzt wie die Wiedervorlage (`etb/WiedervorlageModal.tsx`).
 */
export function erinnerungsTitel(b: ErinnerungBezug): string {
  const eineZeile = b.text.replace(/\s+/g, ' ').trim();
  const ganz = eineZeile ? `${bezugKennung(b)}: ${eineZeile}` : bezugKennung(b);
  return ganz.length > 80 ? `${ganz.slice(0, 77)}…` : ganz;
}

/** Strg+Shift+E, am Mac ⌘⇧E; kein Alt (AltGr+E ist „€“). Die Marke trägt die Palettenzeile
 *  (`DIALOG_SCHNELLAKTIONEN` in `command-palette/befehle.ts`). */
export function istErinnerungKuerzel(e: KeyboardEvent): boolean {
  return (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key === 'e' || e.key === 'E');
}

interface Wert {
  oeffne: ((bezug?: ErinnerungBezug) => void) | null;
  melde: (b: ErinnerungBezug) => () => void;
}

const ErinnerungAnlegenContext = createContext<Wert | null>(null);

/**
 * Öffnet den Dialog „Neue Erinnerung“, optional mit Bezug. `null` außerhalb des Einsatzrahmens und
 * ohne Recht (Schreiben in den Erinnerungen samt Freigabe, kein Gerät): dann bietet niemand den
 * Weg an.
 */
export function useErinnerungAnlegen(): ((bezug?: ErinnerungBezug) => void) | null {
  return useContext(ErinnerungAnlegenContext)?.oeffne ?? null;
}

/**
 * Eine Karte meldet ihren Bezug, solange sie steht: Kürzel und Palette finden über den Fokus
 * (`[data-meldung-id]`, `[data-auftrag-id]`) nur die Id, Nummer und Text kommen von hier.
 */
export function useBezugAnmelden(b: ErinnerungBezug | null): void {
  const melde = useContext(ErinnerungAnlegenContext)?.melde;
  const typ = b?.typ;
  const id = b?.id;
  const lfdNr = b?.lfdNr ?? null;
  const text = b?.text ?? '';
  useEffect(() => {
    if (!melde || typ == null || id == null) return;
    return melde({ typ, id, lfdNr, text });
  }, [melde, typ, id, lfdNr, text]);
}

const KARTEN_WAHL = '[data-meldung-id],[data-auftrag-id]';

export function ErinnerungAnlegenProvider({
  einsatzId,
  einsatz,
  freigaben,
  children,
}: {
  einsatzId: number;
  einsatz: Pick<EinsatzAnzeige, 'status' | 'fuehrung' | 'spiegel' | 'meine_rechte'> | undefined;
  freigaben: ModulFreigaben | undefined;
  children: ReactNode;
}) {
  const geraetDarf = useGeraetDarf();
  const darf =
    darfZielmodulSchreiben(einsatz, 'erinnerungen', freigaben) &&
    istKeyFreigegeben('erinnerungen', freigaben) &&
    geraetDarf('fremde-module');
  const palette = useCommandPaletteOptional();
  const paletteOffen = palette?.offen ?? false;
  const [auftrag, setAuftrag] = useState<{ bezug: ErinnerungBezug | null } | null>(null);
  const offen = auftrag !== null;

  // Dieselbe Meldung kann zweimal stehen (Listenkarte und Detail): je Schlüssel alle Anmeldungen,
  // damit das Abmelden der einen die andere nicht mitnimmt.
  const bezuege = useRef(new Map<string, ErinnerungBezug[]>());
  const melde = useCallback((b: ErinnerungBezug) => {
    const schluessel = `${b.typ}:${b.id}`;
    bezuege.current.set(schluessel, [...(bezuege.current.get(schluessel) ?? []), b]);
    return () => {
      const rest = (bezuege.current.get(schluessel) ?? []).filter((x) => x !== b);
      if (rest.length > 0) bezuege.current.set(schluessel, rest);
      else bezuege.current.delete(schluessel);
    };
  }, []);
  const bezugVon = useCallback((el: Element | null): ErinnerungBezug | null => {
    const karte = el?.closest(KARTEN_WAHL);
    if (!karte) return null;
    const meldung = karte.getAttribute('data-meldung-id');
    const typ: ErinnerungBezug['typ'] = meldung != null ? 'meldung' : 'auftrag';
    const id = Number(meldung ?? karte.getAttribute('data-auftrag-id'));
    if (!Number.isInteger(id)) return null;
    // Nur angemeldete Karten: eine fremde Fläche mit derselben Marke (Lagemeldungen) ist kein Bezug.
    const angemeldet = bezuege.current.get(`${typ}:${id}`);
    return angemeldet?.[angemeldet.length - 1] ?? null;
  }, []);

  const oeffne = useCallback((bezug?: ErinnerungBezug) => {
    setAuftrag({ bezug: bezug ?? null });
  }, []);

  // Die Palette nimmt den Fokus an sich; ihr Bezug ist die Karte, die ihn vorher hatte. Ein Klick
  // auf freie Fläche verschiebt keinen Fokus, zählt aber als neue Stelle.
  const letzterFokus = useRef<Element | null>(null);
  useEffect(() => {
    const merke = (e: Event) => {
      if (!(e.target instanceof Element) || e.target.closest('[role="dialog"]')) return;
      letzterFokus.current = e.target;
    };
    window.addEventListener('focusin', merke);
    window.addEventListener('pointerdown', merke, true);
    return () => {
      window.removeEventListener('focusin', merke);
      window.removeEventListener('pointerdown', merke, true);
    };
  }, []);

  useEffect(() => {
    if (!darf || offen || paletteOffen) return;
    const aufTaste = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing || !istErinnerungKuerzel(e)) return;
      // Kein zweiter Dialog über einem offenen (Meldung erfassen, Vollzug …).
      if (document.activeElement?.closest('[role="dialog"]')) return;
      e.preventDefault();
      oeffne(bezugVon(document.activeElement) ?? undefined);
    };
    window.addEventListener('keydown', aufTaste);
    return () => window.removeEventListener('keydown', aufTaste);
  }, [darf, offen, paletteOffen, oeffne, bezugVon]);

  useEffect(() => {
    if (!darf) return;
    const aufWunsch = (ev: Event) => {
      if ((ev as CustomEvent<{ einsatzId?: number }>).detail?.einsatzId !== einsatzId) return;
      const ziel = letzterFokus.current?.isConnected ? letzterFokus.current : null;
      oeffne(bezugVon(ziel) ?? undefined);
    };
    window.addEventListener(ERINNERUNG_ANLEGEN_EVENT, aufWunsch);
    return () => window.removeEventListener(ERINNERUNG_ANLEGEN_EVENT, aufWunsch);
  }, [darf, einsatzId, oeffne, bezugVon]);

  // Ein Einsatzwechsel schließt den Dialog: sein Bezug gehört zum alten Einsatz.
  useEffect(() => setAuftrag(null), [einsatzId]);
  useEffect(() => {
    if (!darf) setAuftrag(null);
  }, [darf]);

  const wert = useMemo<Wert>(
    () => ({ oeffne: darf ? oeffne : null, melde }),
    [darf, oeffne, melde],
  );

  return (
    <ErinnerungAnlegenContext.Provider value={wert}>
      {children}
      {darf && (
        <EinsatzAnzeigeProvider einsatzId={einsatzId}>
          <ErinnerungAnlegenDialog
            einsatzId={einsatzId}
            auftrag={auftrag}
            onClose={() => setAuftrag(null)}
          />
        </EinsatzAnzeigeProvider>
      )}
    </ErinnerungAnlegenContext.Provider>
  );
}

function ErinnerungAnlegenDialog({
  einsatzId,
  auftrag,
  onClose,
}: {
  einsatzId: number;
  auftrag: { bezug: ErinnerungBezug | null } | null;
  onClose: () => void;
}) {
  const { token } = theme.useToken();
  const { rollen } = useRollen();
  const { message } = App.useApp();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [form] = Form.useForm<ErinnerungFormWerte>();
  const funktionen = useFunktionsVorschlaege(einsatzId, FRAME_QUERY);
  const [bezug, setBezug] = useState<ErinnerungBezug | null>(null);
  useEffect(() => setBezug(auftrag?.bezug ?? null), [auftrag]);

  /*
   * Kein `onError`: den Grund zeigt die Hülle im Dialog (`speicherung`, LFH-1077). Der Einsatz
   * reist in den `variables` mit, ein Einsatzwechsel meldet nicht am neuen Ort.
   */
  const mutation = useMutation({
    mutationFn: (v: { einsatzId: number; daten: NeueErinnerung }) =>
      legeErinnerungAn(v.einsatzId, v.daten),
    onSuccess: (neu: Erinnerung, v) => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.erinnerungen(v.einsatzId) });
      const schluessel = `erinnerung-angelegt-${neu.id}`;
      message.open({
        key: schluessel,
        type: 'success',
        content: (
          <Space>
            <span>Erinnerung angelegt</span>
            <Button
              type="link"
              onClick={() => {
                message.destroy(schluessel);
                navigate(erinnerungenPfad(v.einsatzId, { erinnerung: neu.id }));
              }}
            >
              Anzeigen
            </Button>
          </Space>
        ),
      });
    },
  });
  const diesesAnlegen = mutation.variables?.einsatzId === einsatzId;
  const speicherung: Speicherung = {
    error: diesesAnlegen ? mutation.error : null,
    isPending: diesesAnlegen && mutation.isPending,
    reset: mutation.reset,
  };

  const absenden = (w: ErinnerungFormWerte) =>
    Promise.resolve().then(() =>
      mutation.mutateAsync({
        einsatzId,
        daten: {
          ...erinnerungAusWerten(w, funktionen.katalog),
          ...(bezug ? { bezug_typ: bezug.typ, bezug_id: bezug.id } : {}),
        },
      }),
    );

  return (
    <ErfassungsModal<ErinnerungFormWerte>
      offen={auftrag !== null}
      titel="Neue Erinnerung"
      form={form}
      erfassenText="Erfassen"
      laeuft={speicherung.isPending}
      onErfassen={absenden}
      onFertig={onClose}
      onAbbrechen={onClose}
      speicherung={speicherung}
      speicherFehlerTitel="Erinnerung nicht angelegt"
      speicherFehlerFallback="Anlegen fehlgeschlagen"
      initialValues={
        auftrag
          ? erinnerungStartwerte(auftrag.bezug ? erinnerungsTitel(auftrag.bezug) : '')
          : undefined
      }
    >
      {bezug && (
        <div
          data-lfh="erinnerung-bezug"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: token.marginXS,
            marginBottom: token.marginSM,
            minWidth: 0,
          }}
        >
          <Kennung stufe="mono">{`› ${bezugKennung(bezug)}`}</Kennung>
          {bezug.text && (
            <span
              style={{
                ...schriftStil('meta'),
                color: rollen.gedaempft,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                minWidth: 0,
                flex: 1,
              }}
            >
              {bezug.text}
            </span>
          )}
          <Button
            type="text"
            icon={<IconKreuz />}
            aria-label="Bezug entfernen"
            onClick={() => setBezug(null)}
            style={{ marginInlineStart: 'auto' }}
          />
        </div>
      )}
      <ErinnerungFelder funktionen={funktionen} />
    </ErfassungsModal>
  );
}
