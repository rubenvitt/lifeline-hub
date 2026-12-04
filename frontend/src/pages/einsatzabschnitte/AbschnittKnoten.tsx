import { IconPerson, IconTelefon } from '../../icons';
import { Button, theme } from 'antd';
import { Stapel, Status, Textstufe, monoStil, schriftStil } from '../../components/instrument';
import type { Einsatzabschnitt, Staerke } from '../../api/types';
import StaerkeAnzeige from '../../anzeige/StaerkeAnzeige';
import { telefonVerbindungen } from '../../components/verbindungen';
import { abschnittLagezustand } from '../../theme/statusFarben';

interface Props {
  abschnitt: Einsatzabschnitt;
  /** Kumuliert über die Unterabschnitte (`abschnittStaerken(...).inklUnter`). */
  staerke: Staerke | null;
  /** Direkt zugeordnete Einheiten. */
  anzahlEinheiten: number;
  /**
   * Ausweg des Etiketts „ohne Leiter“ (LLH-2431, `frontend/AGENTS.md`, „Ein Hinweis trägt seinen
   * Ausweg“): wählt den Abschnitt und öffnet das Feld „Abschnittsleiter“. Fehlt er (nur Ansicht),
   * bleibt das Etikett allein; den Grund nennt die Seite über dem Block (M16, M45).
   */
  onLeiterEintragen?: () => void;
}

/**
 * Ein Knoten des Gliederungsbaums als Übersicht: Name · Lagezustand · Stärke inkl.
 * Unterabschnitte · Einheitenzahl · Leiter bzw. „ohne Leiter" · Funk.
 *
 * Farben nur aus Tokens, damit der Dunkelmodus den Kontrast hält. Jede Statusfarbe steht mit
 * sichtbarem Wort (WCAG 1.4.1, „Rot bedient nichts" in `frontend/AGENTS.md`): ein reiner
 * Farbpunkt für die Führung las sich in Gelb wie der Lagezustand „angespannt" (LFH-962). Deshalb
 * zeigt ein besetzter Abschnitt nur den Leiternamen, ein unbesetzter den Chip „ohne Leiter", und
 * der Lagezustand steht in derselben Form wie im Überblick (`Status` am Rand, leer = nicht
 * beurteilt). Icons in `aria-hidden`-Hülle, weil antd-Icons `role="img"` mit englischem Namen
 * mitbringen.
 */
export default function AbschnittKnoten({
  abschnitt,
  staerke,
  anzahlEinheiten,
  onLeiterEintragen,
}: Props) {
  const { token } = theme.useToken();
  const besetzt = abschnitt.leiter_id != null;
  const lage = abschnitt.lagezustand ? abschnittLagezustand[abschnitt.lagezustand] : null;
  return (
    <Stapel als="span" richtung="zeile" umbruch ausrichten="mitte" abstand="xxs">
      <span>{abschnitt.name}</span>
      {lage && <Status darstellung={lage} />}
      {/* Zahlen in Mono, kein farbiges Etikett: Blau ist die Bedienrolle. */}
      <span style={{ ...monoStil('monoKlein'), color: token.colorText }}>
        <StaerkeAnzeige wert={staerke} />
      </span>
      <span style={{ ...schriftStil('textKlein'), color: token.colorTextSecondary }}>
        {/* Was gezählt wird, steht dran (LFH-973): nur die direkt zugeordneten, der Überblick
            zählt „inkl. UA“. */}
        <span style={monoStil('monoKlein')}>{anzahlEinheiten}</span>
        {anzahlEinheiten === 1 ? ' Einheit' : ' Einheiten'} direkt
      </span>
      {!besetzt && <Status groesse="klein" ton="achtung" wort="ohne Leiter" />}
      {!besetzt && onLeiterEintragen && (
        // `small`: die Zeile des Baums trägt `controlHeightSM` (wie `KennungsLink klein`).
        <Button
          size="small"
          aria-label={`Leiter eintragen für Abschnitt ${abschnitt.name}`}
          onClick={(e) => {
            // Der Klick gehört dem Knopf: die Zeile wählte den schon gewählten Knoten sonst ab.
            e.stopPropagation();
            onLeiterEintragen();
          }}
        >
          Leiter eintragen
        </Button>
      )}
      {abschnitt.leiter_name && (
        <Textstufe ton="gedaempft">
          <span aria-hidden="true">
            <IconPerson />
          </span>{' '}
          {abschnitt.leiter_name}
        </Textstufe>
      )}
      {telefonVerbindungen(abschnitt.verbindungen).length > 0 && (
        <span
          aria-hidden="true"
          title="Telefon hinterlegt"
          style={{ color: token.colorTextSecondary }}
        >
          <IconTelefon />
        </span>
      )}
    </Stapel>
  );
}
