import { Button, Input, Modal } from 'antd';
import { useId, useRef, useState } from 'react';
import { Augenbraue, schriftStil, useRollen } from '../../components/instrument';
import { useNewGesture } from '../../pages/einsatzabschnitte/useNewGesture';

/** Ein wählbares Ziel: Einheit, Fahrzeug einer Einheit oder „Keiner Einheit unterstellt“. */
export interface ZielOption {
  key: string;
  label: string;
  /** Einrückung: Tiefe der Einheit im Baum, ein Fahrzeug eine Stufe darunter. */
  tiefe: number;
  /** Grund, warum es nicht wählbar ist; `null` wählbar. */
  gesperrt: string | null;
}

export interface ZielOptionGruppe {
  /** Abschnitt; `null` ohne Gruppierung. */
  titel: string | null;
  optionen: readonly ZielOption[];
}

/** Was der Dialog fragt; `null` = zu. */
export interface ZielFrage {
  titel: string;
  gruppen: readonly ZielOptionGruppe[];
  onWahl: (key: string) => void;
}

/**
 * „In Einheit …“ und „Unterstellen unter …“ auf der Tafel (LLH-2541): der Weg ohne Ziehen, für
 * Tastatur und Touch (WCAG 2.5.7). Ein Ziel wählen IST der Schritt; der Dialog schließt sofort,
 * die Quittung über der Tafel nennt Ergebnis und Rückgängig. Gesperrtes steht mit Grund da.
 * Muster `pages/einsatzabschnitte/VerschiebenDialog.tsx`.
 */
export default function ZielWahl({
  frage,
  onSchliessen,
  nachDemSchliessen,
}: {
  frage: ZielFrage | null;
  onSchliessen: () => void;
  /** Nach dem Ausblenden: der Aufrufer setzt den Fokus zurück an den Auslöser. */
  nachDemSchliessen?: () => void;
}) {
  const { token, rollen } = useRollen();
  const listeRef = useRef<HTMLDivElement>(null);
  const [suche, setSuche] = useState('');
  const idPraefix = useId();
  // Erst eine neue Geste handelt: das Enter, das den Dialog aus dem Menü öffnete, nicht.
  const isNewGesture = useNewGesture(frage !== null);
  const abbrechen = () => {
    if (isNewGesture()) onSchliessen();
  };
  const s = suche.trim().toLocaleLowerCase('de');
  const gruppen = (frage?.gruppen ?? [])
    .map((g) => ({
      ...g,
      optionen: s
        ? g.optionen.filter((o) => o.label.toLocaleLowerCase('de').includes(s))
        : g.optionen,
    }))
    .filter((g) => g.optionen.length > 0);
  return (
    <Modal
      open={frage !== null}
      title={frage?.titel}
      onCancel={abbrechen}
      mask={{ closable: false }}
      focusable={{ focusTriggerAfterClose: false }}
      afterClose={() => {
        setSuche('');
        nachDemSchliessen?.();
      }}
      destroyOnHidden
      footer={<Button onClick={abbrechen}>Abbrechen</Button>}
    >
      <Input
        autoFocus
        allowClear
        aria-label="Suchen"
        placeholder="Suchen"
        value={suche}
        onChange={(e) => setSuche(e.target.value)}
        style={{ marginBottom: token.marginSM }}
      />
      <div
        ref={listeRef}
        data-lfh="ziel-wahl"
        style={{ display: 'grid', gap: token.marginXS, maxHeight: '60vh', overflowY: 'auto' }}
      >
        {gruppen.length === 0 && (
          <span style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}>Kein Treffer</span>
        )}
        {gruppen.map((g, gi) => (
          <section key={g.titel ?? `g${gi}`} aria-label={g.titel ?? undefined}>
            {g.titel != null && (
              <Augenbraue als="h4" style={{ margin: 0 }}>
                {g.titel}
              </Augenbraue>
            )}
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {g.optionen.map((o) => {
                const grundId = `${idPraefix}-${o.key}`;
                return (
                  <li key={o.key}>
                    <Button
                      type="text"
                      block
                      data-lfh="ziel-option"
                      disabled={o.gesperrt != null}
                      aria-describedby={o.gesperrt != null ? grundId : undefined}
                      onClick={() => {
                        if (!frage || !isNewGesture()) return;
                        onSchliessen();
                        frage.onWahl(o.key);
                      }}
                      style={{
                        justifyContent: 'flex-start',
                        paddingInlineStart: token.paddingSM + o.tiefe * token.paddingLG,
                        height: 'auto',
                        whiteSpace: 'normal',
                        textAlign: 'start',
                      }}
                    >
                      {o.label}
                      {o.gesperrt != null && (
                        <span
                          id={grundId}
                          style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}
                        >
                          {` · ${o.gesperrt}`}
                        </span>
                      )}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
