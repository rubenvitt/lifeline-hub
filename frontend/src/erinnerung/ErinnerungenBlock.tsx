import { App, Button } from 'antd';
import { Link } from 'react-router';
import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ladeEinsatz, ladeModulFreigaben } from '../api/einsaetze';
import { listeOffeneErinnerungen, oeffneErinnerung } from '../api/erinnerungen';
import { ApiError } from '../api/client';
import { einsatzKeys } from '../api/queryKeys';
import type { Erinnerung } from '../api/types';
import ZeitAnzeige from '../anzeige/ZeitAnzeige';
import { useAuthOptional } from '../auth/AuthContext';
import { Augenbraue, Stapel, Status, schriftStil, useRollen } from '../components/instrument';
import { ZeilenFehler } from '../components/SpeicherHinweis';
import { useMinutenTakt } from '../components/useMinutenTakt';
import { useZeilenFehler } from '../components/useZeilenFehler';
import { istKeyFreigegeben } from '../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { useGeraetDarf } from '../geraet/geraetSicht';
import { ERINNERUNG_HANDLUNG } from '../kommunikation';
import { zeigeRueckgaengig } from '../kommunikation/rueckgaengig';
import { saveErinnerungAbschlussOfflineCapable } from '../offline/schreiben';
import { useVorgemerkteSchreibaktionen } from '../offline/useVorgemerkteSchreibaktionen';
import { vorgemerktDauer, vorgemerktText } from '../offline/vorgemerktText';
import { erinnerungenPfad } from '../routing/deeplinks';
import { amBezugGetragen, type BezugModul } from './amBezug';
import { bezugKennung } from './bezugWort';
import { useErinnerungAnlegen } from './ErinnerungAnlegen';
import { ERINNERUNG_FAELLIG, istFaellig } from './erinnerungZustand';
import { useAmBezugTraeger } from './useAmBezugTraeger';

/** Höchstens so viele noch nicht fällige Erinnerungen stehen unter den fälligen. */
export const NAECHSTE_HOECHSTENS = 3;

const nachFaelligkeit = (a: Erinnerung, b: Erinnerung) =>
  (a.faellig_at ?? '￿').localeCompare(b.faellig_at ?? '￿');

/**
 * Was der Block zeigt (LLH-2312): alle fälligen, danach die nächsten drei noch nicht fälligen, je
 * nach Fälligkeit. Automatische Fristen, die ihr offener Bezug schon trägt, fehlen wie im Zähler
 * (LLH-1908, {@link amBezugGetragen}).
 */
export function blockAuswahl(
  offen: readonly Erinnerung[],
  jetzt: number,
  traegt: (modul: BezugModul, bezugId: number) => boolean,
): { faellig: Erinnerung[]; naechste: Erinnerung[] } {
  const sichtbar = offen.filter((e) => e.status === 'offen' && !amBezugGetragen(e, traegt));
  return {
    faellig: sichtbar.filter((e) => istFaellig(e, jetzt)).sort(nachFaelligkeit),
    naechste: sichtbar
      .filter((e) => !istFaellig(e, jetzt))
      .sort(nachFaelligkeit)
      .slice(0, NAECHSTE_HOECHSTENS),
  };
}

/**
 * Block „Erinnerungen“ in den Eingängen (LLH-2312, Entwurf
 * `docs/superpowers/specs/2026-12-15-dcz6t7i2-erinnerungen-ueberall-design.md`, Variante B): die
 * offenen Erinnerungen von jeder Seite aus, ohne eigenen Kopfknopf. Steht nur, wenn das Modul
 * Erinnerungen frei ist. Erledigt und Erübrigt an fälligen Zeilen wie auf der Seite, mit
 * Rückgängig und ohne Netz vorgemerkt (LLH-2495). Die Zahl der Eingänge bleibt unberührt.
 *
 * `offen`: die Klappfläche steht. Nur dann fragt der Block die Bezüge ab, die eine automatische
 * Frist tragen; die offenen Erinnerungen selbst teilen den Schlüssel der Seite.
 */
export default function ErinnerungenBlock({
  einsatzId,
  offen,
  schliessen,
}: {
  einsatzId: number;
  offen: boolean;
  schliessen: () => void;
}) {
  const { token, rollen } = useRollen();
  const { message } = App.useApp();
  const qc = useQueryClient();
  const jetzt = useMinutenTakt();
  const benutzer = useAuthOptional()?.benutzer ?? null;
  const geraetDarf = useGeraetDarf();
  const anlegen = useErinnerungAnlegen();

  const freigabenQuery = useQuery({
    queryKey: einsatzKeys.modulFreigaben(einsatzId),
    queryFn: () => ladeModulFreigaben(einsatzId),
  });
  const frei =
    istKeyFreigegeben('erinnerungen', freigabenQuery.data) && geraetDarf('fremde-module');
  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: frei,
  });
  const offeneQuery = useQuery({
    queryKey: einsatzKeys.erinnerungenPhase(einsatzId, 'offen'),
    queryFn: () => listeOffeneErinnerungen(einsatzId),
    enabled: frei,
  });
  const { traegt } = useAmBezugTraeger(einsatzId, frei && offen);
  const darfSchreiben = darfImEinsatzSchreiben(einsatzQuery.data, 'erinnerungen');

  const vorgemerkt = new Map(
    useVorgemerkteSchreibaktionen(benutzer?.id, einsatzId, 'erinnerung_abschluss').map(
      (v) => [v.aktion.erinnerung_id, v.aktion.daten.ziel] as const,
    ),
  );
  const zeilenFehler = useZeilenFehler<number>();
  // Eine Antwort, die nach einem Einsatzwechsel eintrifft, gehört zum alten Einsatz: dessen
  // Liste neu laden, aber keine Zeilenfehler oder Hinweise in den neuen tragen.
  const einsatzJetzt = useRef(einsatzId);
  useEffect(() => {
    einsatzJetzt.current = einsatzId;
  }, [einsatzId]);
  const nochDa = (eid: number) => eid === einsatzJetzt.current;
  const invalidiere = (eid: number) =>
    qc.invalidateQueries({ queryKey: einsatzKeys.erinnerungen(eid) });
  const wiederOeffnen = useMutation({
    mutationFn: (v: { einsatzId: number; id: number }) => oeffneErinnerung(v.einsatzId, v.id),
    onSuccess: (_d, v) => invalidiere(v.einsatzId),
    onError: (e, v) => {
      if (nochDa(v.einsatzId)) zeilenFehler.melde(v.id, e, 'Rückgängig fehlgeschlagen');
    },
  });
  const abschluss = useMutation({
    networkMode: 'always',
    mutationFn: (v: { einsatzId: number; e: Erinnerung; ziel: 'erledigt' | 'quittiert' }) => {
      if (!benutzer) throw new Error('Nicht angemeldet');
      return saveErinnerungAbschlussOfflineCapable(
        benutzer.id,
        v.einsatzId,
        { id: v.e.id, titel: v.e.titel },
        v.ziel,
      );
    },
    onMutate: (v) => zeilenFehler.beginne(v.e.id),
    onSuccess: (ergebnis, v) => {
      const text = v.ziel === 'erledigt' ? 'Erinnerung erledigt' : 'Erinnerung erübrigt';
      if (ergebnis.zustand === 'vorgemerkt') {
        message.warning(vorgemerktText(ergebnis.grund, text), vorgemerktDauer(ergebnis.grund));
        return;
      }
      void invalidiere(v.einsatzId);
      if (!nochDa(v.einsatzId)) return;
      zeigeRueckgaengig(message, text, () =>
        wiederOeffnen.mutate({ einsatzId: v.einsatzId, id: v.e.id }),
      );
    },
    onError: (e, v) => {
      if (e instanceof ApiError && e.status === 422) void invalidiere(v.einsatzId);
      if (!nochDa(v.einsatzId)) return;
      zeilenFehler.melde(
        v.e.id,
        e,
        v.ziel === 'erledigt' ? 'Erledigen fehlgeschlagen' : 'Erübrigen fehlgeschlagen',
      );
    },
  });

  if (!frei) return null;
  const { faellig, naechste } = blockAuswahl(offeneQuery.data ?? [], jetzt, traegt);
  const leer = faellig.length === 0 && naechste.length === 0;

  const zeile = (e: Erinnerung, istFaelligeZeile: boolean) => {
    const ziel = vorgemerkt.get(e.id);
    const grund = zeilenFehler.grund(e.id);
    const bezug = e.bezug_typ ? `› ${bezugKennung(e.bezug_typ, e.bezug_lfd_nr)}` : null;
    return (
      <li
        key={e.id}
        data-lfh="eingaenge-erinnerung"
        data-faellig={istFaelligeZeile ? 'true' : undefined}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: token.paddingXXS,
          paddingBlock: token.paddingXS,
          borderTop: `1px solid ${token.colorBorderSecondary}`,
        }}
      >
        <Stapel als="span" richtung="zeile" ausrichten="mitte" abstand="xs" umbruch>
          {e.faellig_at && (
            <span style={{ ...schriftStil('meta'), color: rollen.gedaempft }}>
              <ZeitAnzeige wert={e.faellig_at} rolle="kurz" />
            </span>
          )}
          <Link
            to={erinnerungenPfad(einsatzId, { erinnerung: e.id })}
            onClick={schliessen}
            style={{ fontWeight: 600, minWidth: 0, overflowWrap: 'anywhere' }}
          >
            {e.titel}
          </Link>
          {istFaelligeZeile && (
            <Status groesse="klein" ton={ERINNERUNG_FAELLIG.ton} wort={ERINNERUNG_FAELLIG.wort} />
          )}
          {ziel && (
            <Status
              groesse="klein"
              ton="achtung"
              wort={ziel === 'erledigt' ? 'Erledigt vorgemerkt' : 'Erübrigt vorgemerkt'}
            />
          )}
        </Stapel>
        {bezug && <span style={{ ...schriftStil('meta'), color: rollen.gedaempft }}>{bezug}</span>}
        {istFaelligeZeile && darfSchreiben && (
          <Stapel als="span" richtung="zeile" abstand="xs">
            <Button
              disabled={ziel != null}
              onClick={() => abschluss.mutate({ einsatzId, e, ziel: 'quittiert' })}
            >
              {ERINNERUNG_HANDLUNG.quittiert}
            </Button>
            <Button
              type="primary"
              disabled={ziel != null}
              onClick={() => abschluss.mutate({ einsatzId, e, ziel: 'erledigt' })}
            >
              {ERINNERUNG_HANDLUNG.erledigt}
            </Button>
          </Stapel>
        )}
        {grund && <ZeilenFehler fehler={grund.fehler} fallback={grund.fallback} />}
      </li>
    );
  };

  return (
    <section
      aria-label="Erinnerungen"
      data-lfh="eingaenge-erinnerungen"
      style={{
        marginBlock: token.marginSM,
        paddingBlockEnd: token.paddingXXS,
        borderBottom: `1px solid ${token.colorBorderSecondary}`,
      }}
    >
      <Stapel richtung="zeile" ausrichten="mitte" verteilen="between" abstand="xs">
        <Augenbraue als="h3">Erinnerungen</Augenbraue>
        {anlegen && (
          <Button
            onClick={() => {
              schliessen();
              anlegen();
            }}
          >
            Erinnerung anlegen
          </Button>
        )}
      </Stapel>
      {offeneQuery.isPending && offeneQuery.fetchStatus !== 'idle' ? (
        <p style={{ color: token.colorTextSecondary }}>Wird geladen …</p>
      ) : offeneQuery.isError && !offeneQuery.data ? (
        <p style={{ color: token.colorTextSecondary }}>Erinnerungen nicht geladen.</p>
      ) : leer ? (
        <p style={{ color: token.colorTextSecondary }}>Keine offenen Erinnerungen.</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {faellig.map((e) => zeile(e, true))}
          {naechste.map((e) => zeile(e, false))}
        </ul>
      )}
      <Link
        to={erinnerungenPfad(einsatzId)}
        onClick={schliessen}
        style={{ display: 'inline-flex', alignItems: 'center', minHeight: token.controlHeight }}
      >
        Alle Erinnerungen →
      </Link>
    </section>
  );
}
