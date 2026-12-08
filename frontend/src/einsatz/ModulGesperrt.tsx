import { Button } from 'antd';
import { useNavigate } from 'react-router';
import { IconSchloss } from '../icons';
import Paneel from '../components/instrument/Paneel';
import { schriftStil, useRollen } from '../components/instrument/rollenwerte';
import Stapel from '../components/instrument/Stapel';
import Textstufe from '../components/instrument/Textstufe';
import type { PlatzhalterRueckweg } from '../components/Platzhalter';
import { flaeche } from '../theme/tokens';
import { KEINE_BERECHTIGUNG, type ModulEintrag } from './modulRegistry';
import { werDarf } from './rollenVokabular';

interface Props {
  modul: ModulEintrag;
  /** Der Server meldet `sichtbar: false` — das Modul ist im Einsatz ausgeblendet. */
  ausgeblendet: boolean;
  /**
   * Die eigene Rolle liest das Modul nicht (LLH-2526, `liestModul`). Geht vor `ausgeblendet`: der
   * Server meldet dann ebenfalls `sichtbar: false`, helfen kann aber nur eine andere Rolle.
   */
  liestNicht?: boolean;
  /** Weg in ein freies Modul (`freiesRueckwegModul`); fehlt er, steht keine Aktion da. */
  rueckweg?: PlatzhalterRueckweg;
  /**
   * Pfad zu Einstellungen › Module, nur wenn die Person die Freigaben verwaltet (`darfModuleVerwalten`).
   * Ohne ihn steht nur die Sperrzeile da (LFH-1078: zeigen statt erklären).
   */
  freigabenPfad?: string;
  /**
   * Anzeigenamen der Mitglieder, die Module freigeben (LLH-1819; seit LLH-2282 nach dem Recht
   * `incident:modules`, nicht nach der Rolle): sie erteilen die Freigabe. `undefined` oder leer = unbekannt, dann steht der Satz ohne Namen.
   */
  einsatzleitung?: string[];
  /** Anzeigenamen der Mitglieder mit `incident:members` (LLH-2526), nur bei `liestNicht`. */
  zugriffVerwalter?: string[];
}

/** Wer eine andere Rolle gibt (LLH-2526), wie {@link ansprechpartnerZeile}. */
function rollenZeile(namen: string[] | undefined): string {
  const wer = `Rolle ändert, ${werDarf('incident:members')}`;
  return namen && namen.length > 0 ? `${wer}: ${namen.join(', ')}` : `${wer}.`;
}

/**
 * Wer die Freigabe erteilt (LLH-1819); ohne Namen ein Satz statt einer leeren Aufzählung. Nach dem
 * Recht, nicht nach einer Rolle (LLH-2282): eine eigene Rolle kann es tragen.
 */
function ansprechpartnerZeile(einsatzleitung: string[] | undefined): string {
  const wer = `Freigabe erteilt, ${werDarf('incident:modules')}`;
  return einsatzleitung && einsatzleitung.length > 0
    ? `${wer}: ${einsatzleitung.join(', ')}`
    : `${wer}.`;
}

/**
 * Hinweis des Modulwächters (LFH-888, Spec `modul-freigabe`, design.md D2): steht im Einsatzrahmen
 * an der Stelle der Modulseite, wenn der Server für das Modul der Route `zugriff: false` meldet.
 * EINE Gestalt für jeden Weg hinein (Deeplink, Lesezeichen, Verweis in einer Datenzeile) statt
 * des 403-Zustands der jeweiligen Seite.
 *
 * Form wie `components/Platzhalter.tsx`: ein schmales Paneel, Info statt Rot (eine Sperre ist keine
 * Gefahr), der Rückweg als EINE Primäraktion; wer die Freigaben verwaltet, bekommt daneben den Weg
 * in Einstellungen › Module. Anders als dort trägt der Modulname das `h1`, über dem Paneel: die
 * Modulseite, die sonst den Seitentitel stellt, wird nicht gerendert.
 */
export default function ModulGesperrt({
  modul,
  ausgeblendet,
  liestNicht = false,
  rueckweg,
  freigabenPfad: freigabenPfadRoh,
  einsatzleitung,
  zugriffVerwalter,
}: Props) {
  // Ohne Lesen hilft keine Modulfreigabe: der Knopf dorthin entfällt.
  const freigabenPfad = liestNicht ? undefined : freigabenPfadRoh;
  const navigate = useNavigate();
  const { token, rollen } = useRollen();
  return (
    <div
      style={{
        maxWidth: flaeche.seiteSchmal,
        marginInline: 'auto',
        marginBlockStart: token.marginLG,
        display: 'flex',
        flexDirection: 'column',
        gap: token.marginSM,
      }}
    >
      {/* Das h1 steht vor dem Paneel: dessen Überschrift ist ein h2, die Gliederung beginnt oben. */}
      <h1
        style={{
          ...schriftStil('seitentitel'),
          margin: 0,
          color: rollen.text,
          display: 'flex',
          alignItems: 'center',
          gap: token.marginXS,
        }}
      >
        <IconSchloss aria-hidden />
        {modul.label}
      </h1>
      <Paneel titel={KEINE_BERECHTIGUNG} koerperPolster>
        <Stapel abstand="sm">
          {/* Eine Sperrzeile (LFH-1078, Spec `modul-freigabe`): Modul und Grund stehen schon in h1 und
             Paneeltitel. Wo die Freigaben liegen, zeigt der Knopf statt eines Satzes. */}
          <Textstufe als="p" stufe="textKlein" ton="text2">
            {liestNicht
              ? 'Die eigene Rolle liest dieses Modul nicht'
              : ausgeblendet
                ? 'In diesem Einsatz ausgeblendet'
                : 'Für die eigene Rolle nicht freigegeben'}
          </Textstufe>
          {/* Wen man fragt (LLH-1819). Wer die Freigaben selbst verwaltet, hat den Knopf statt
             eines Namens. */}
          {!freigabenPfad && (
            <Textstufe als="p" stufe="textKlein" ton="text2">
              {liestNicht ? rollenZeile(zugriffVerwalter) : ansprechpartnerZeile(einsatzleitung)}
            </Textstufe>
          )}
          {(rueckweg || freigabenPfad) && (
            <Stapel richtung="zeile" umbruch abstand="xs">
              {rueckweg && (
                <Button type="primary" onClick={() => void navigate(rueckweg.pfad)}>
                  {rueckweg.label}
                </Button>
              )}
              {freigabenPfad && (
                <Button onClick={() => void navigate(freigabenPfad)}>Modulfreigaben öffnen</Button>
              )}
            </Stapel>
          )}
        </Stapel>
      </Paneel>
    </div>
  );
}
