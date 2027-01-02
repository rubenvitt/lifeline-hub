import { useQueryClient } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { erledigeErinnerung } from '../../api/erinnerungen';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinsatzAnzeige, ModulFreigaben } from '../../api/types';
import { returnUebernahme, startUebernahme } from '../../api/uebernahmen';
import { useAuth } from '../../auth/AuthContext';
import { istSprungGesperrt, type ModulKey } from '../../einsatz/modulRegistry';
import { darfZielmodulSchreiben } from '../../einsatz/schreibrecht';
import { useGeraetDarf } from '../../geraet/geraetSicht';
import {
  abloesungPfad,
  auftraegePfad,
  kraefteuebersichtPfad,
  nachforderungenPfad,
} from '../../routing/deeplinks';
import { platzStandVonAussen } from '../../routing/platzAdresse';
import { ZeilenTaste } from '../auftraege/AuftragZeile';
import { useAuftragSchritte } from '../auftraege/useAuftragSchritte';
import {
  getZeilenSchritt,
  useZeilenSchritte,
  type ZeilenSchritt,
} from '../auftraege/useZeilenSchritte';

import { useSchritte } from '../kraefte/SchritteContext';
import { auftragName } from '../auftraege/zeilenText';
import { buildThenReload } from '../liste/buildThenReload';
import { ZeileBestaetigen } from '../meldungen/EmpfangBestaetigen';
import { getNaechsterSchritt, type SchrittKey } from '../meldungen/naechsterSchritt';
import { UEBER_FUNK } from '../meldungen/sperre';
import { useMeldungSchritte } from '../meldungen/useMeldungSchritte';
import type { Sache } from './sachen';
import { getZiel } from './ziel';

/** Die Module, deren Sachen sich übernehmen lassen, je Bezug des Servers. */
const MODUL_JE_BEZUG: Record<string, ModulKey> = {
  meldung: 'meldungen',
  auftrag: 'auftraege',
  abloesung: 'abloesung',
  person: 'personen',
};

/** Kurz und eindeutig: Der Wortlaut einer Meldung ist zu lang für Taste und Quittung. */
const nameVon = ({ ding, satz }: Sache): string =>
  ding.typ === 'meldung'
    ? `Nr. ${ding.meldung.lfd_nr}`
    : ding.typ === 'auftrag'
      ? auftragName(ding.auftrag)
      : satz;

/**
 * Der nächste Schritt neben einer Zeile. Was auch ein Druck auf die Zeile täte, steht nicht noch einmal
 * als Taste da. `null`: Hier geht nichts, das Öffnen ausgenommen.
 */
export function useSacheTasten(
  einsatzId: number,
  {
    einsatz,
    freigaben,
    isOhneNetz,
  }: {
    einsatz: EinsatzAnzeige | undefined;
    freigaben: ModulFreigaben | undefined;
    isOhneNetz: boolean;
  },
) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const benutzerId = useAuth().benutzer?.id;
  const darfFremdeModule = useGeraetDarf()('fremde-module');
  const zeilen = useZeilenSchritte();
  const meldungen = useMeldungSchritte(einsatzId);
  const auftraege = useAuftragSchritte(einsatzId);
  const { end } = useSchritte().wege;
  const gesperrt = isOhneNetz ? 'ohne Netz' : undefined;

  const darf = (modul: ModulKey) =>
    darfFremdeModule && darfZielmodulSchreiben(einsatz, modul, freigaben);

  const allgemein = useMemo(() => {
    const thenReload = buildThenReload(queryClient, [
      einsatzKeys.uebernahmen(einsatzId),
      einsatzKeys.erinnerungen(einsatzId),
      einsatzKeys.modulZaehler(einsatzId),
      einsatzKeys.alarme(einsatzId),
      einsatzKeys.etb(einsatzId),
    ]);
    return {
      uebernimm: thenReload(async (s: Sache) => {
        await startUebernahme(einsatzId, s.bezug!);
        end(s.key, `${nameVon(s)}: übernommen`);
      }),
      gibAb: thenReload(async (s: Sache) => {
        await returnUebernahme(einsatzId, s.bearbeiter!.uebernahme!.id);
        end(s.key, `${nameVon(s)}: abgegeben`);
      }),
      erledige: thenReload(async (s: Sache, id: number) => {
        await erledigeErinnerung(einsatzId, id);
        end(s.key, `${nameVon(s)}: erledigt`);
      }),
    };
  }, [einsatzId, queryClient, end]);

  const renderSchritt = (s: Sache, text: string, tu: () => Promise<void>) => {
    const schritt: ZeilenSchritt = {
      sache: s.key,
      pfad: getZiel(einsatzId, s, freigaben) ?? '',
      text,
      scheitert: `${nameVon(s)}: „${text}“ nicht gespeichert`,
      tu,
    };
    return renderZeilenSchritt(s, schritt);
  };
  const renderZeilenSchritt = (s: Sache, schritt: ZeilenSchritt) => (
    <ZeilenTaste
      key={schritt.text}
      an={nameVon(s)}
      text={schritt.text}
      gesperrt={gesperrt}
      laeuft={zeilen.laeuftAn(schritt.sache)}
      onClick={() => void zeilen.run(schritt)}
    />
  );
  const renderWeg = (s: Sache, text: string, tu: () => void) => (
    <ZeilenTaste
      key={text}
      an={nameVon(s)}
      text={text}
      laeuft={false}
      onClick={() => !zeilen.isRuhe() && tu()}
    />
  );
  const openAuftragFormular = () =>
    void navigate(auftraegePfad(einsatzId, { erteilen: 'frei' }), {
      state: platzStandVonAussen(auftraegePfad(einsatzId)),
    });

  const renderMeldung = (s: Sache, m: Extract<Sache['ding'], { typ: 'meldung' }>['meldung']) => {
    const je: Partial<Record<SchrittKey, () => ReactNode>> = {
      bestaetigen: () => (
        <ZeileBestaetigen
          key="bestaetigen"
          meldung={m}
          gesperrt={isOhneNetz ? UEBER_FUNK : undefined}
          ziel={getZiel(einsatzId, s, freigaben) ?? ''}
          bestaetige={meldungen.bestaetige}
        />
      ),
      lesen: () => renderSchritt(s, 'Gelesen', () => meldungen.lies(m)),
      uebernehmen: () => renderSchritt(s, 'Ich übernehme das', () => meldungen.uebernimm(m)),
      erledigen: () => renderSchritt(s, 'Erledigt', () => meldungen.erledige(m)),
    };
    const uebernahme = s.bearbeiter?.uebernahme;
    // Was jemand anders hat, nimmt ihm niemand von hier ab: Das fragt in der Akte nach.
    if (s.bearbeiter && !s.bearbeiter.isIch) return [];
    const [erster] = getNaechsterSchritt(m, uebernahme, { darf: true, benutzerId }).fuss;
    return [
      je[erster]?.(),
      s.bearbeiter?.isIch &&
        uebernahme &&
        erster !== 'bestaetigen' &&
        renderSchritt(s, 'Abgeben', () => meldungen.gibAb(m, uebernahme.id)),
    ];
  };

  /** Übernehmen, oder abgeben, was man selbst hat. */
  const renderUebernahme = (s: Sache) => {
    if (!s.bezug || !darf(MODUL_JE_BEZUG[s.bezug.reference_type])) return null;
    if (!s.bearbeiter) return renderSchritt(s, 'Ich übernehme das', () => allgemein.uebernimm(s));
    return (
      s.bearbeiter.isIch &&
      s.bearbeiter.uebernahme &&
      renderSchritt(s, 'Abgeben', () => allgemein.gibAb(s))
    );
  };

  const renderTeile = (s: Sache): ReactNode[] => {
    const { ding } = s;
    switch (ding.typ) {
      case 'meldung':
        return darf('meldungen') ? renderMeldung(s, ding.meldung) : [];
      case 'auftrag': {
        const schritt = darf('auftraege') && getZeilenSchritt(einsatzId, ding.auftrag, auftraege);
        return [schritt && renderZeilenSchritt(s, schritt), renderUebernahme(s)];
      }
      case 'abloesung':
      case 'person':
        return [renderUebernahme(s)];
      case 'erinnerung':
        return [
          darf('erinnerungen') &&
            renderSchritt(s, 'Erledigt', () => allgemein.erledige(s, ding.erinnerung.id)),
        ];
      case 'nachforderung':
        return [];
      case 'mehrere':
        break;
    }
    switch (s.art) {
      case 'kritisch':
        return [darf('auftraege') && renderWeg(s, 'Auftrag erteilen', openAuftragFormular)];
      case 'rueckmeldung':
        return [
          ding.bezug.length === 1 &&
            darf('meldungen') &&
            !istSprungGesperrt('kraefteuebersicht', freigaben) &&
            renderWeg(
              s,
              'Rückmeldung eintragen',
              () =>
                void navigate(`${kraefteuebersichtPfad(einsatzId)}?rueckmeldung=${ding.bezug[0]}`),
            ),
        ];
      case 'ausfall':
        return [
          darf('nachforderungen') &&
            renderWeg(
              s,
              'Ersatz anfordern',
              () => void navigate(nachforderungenPfad(einsatzId, { neu: true })),
            ),
        ];
      case 'zu_lang':
      case 'ruhe_zu_kurz':
        return [
          darf('abloesung') &&
            renderWeg(s, 'Ablösung planen', () => void navigate(abloesungPfad(einsatzId))),
        ];
      default:
        return [];
    }
  };

  return {
    isRuhe: zeilen.isRuhe,
    render: (s: Sache): ReactNode => {
      const teile = renderTeile(s).filter(Boolean);
      return teile.length > 0 ? <>{teile}</> : null;
    },
  };
}
