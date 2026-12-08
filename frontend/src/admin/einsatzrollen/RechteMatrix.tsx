import { useState, type CSSProperties } from 'react';
import { Button, Checkbox } from 'antd';
import { IconChevronRechts, IconChevronRunter } from '../../icons';
import { useRollen } from '../../components/instrument';
import { MODUL_STUFE_NAME } from '../../einsatz/rollenVokabular';
import { umschalten, zustand, type MatrixKategorie, type Rechtemenge } from './rechteMenge';

/**
 * Matrix der Modulrechte einer Einsatzrolle (LLH-2282, Entwurf §10): Zeilen sind die Module nach
 * Kategorie der Navigation, Spalten Lesen, Erfassen, Schreiben. Lesen ist vorerst kein Recht und
 * steht gesperrt und gesetzt; Erfassen gibt es nur in Meldungen, Chat, ETB und Dokumente. Die Kopfzeile einer
 * Kategorie schaltet ihre Module je Spalte und zeigt den Teilzustand.
 *
 * Eine echte Tabelle: Zeilen- und Spaltenkopf benennen jedes Kästchen für den Vorleser, und jedes
 * Kästchen trägt zusätzlich seinen Namen („Lagekarte · Schreiben“). Das Kästchen hat keinen Text
 * und damit keinen Boden aus dem Kontext (`frontend/AGENTS.md`, „Beschriftetes Kästchen“); seine
 * Trefffläche ist deshalb die Steuerhöhe der Stufe in beiden Achsen.
 */
export interface RechteMatrixProps {
  kategorien: MatrixKategorie[];
  menge: Rechtemenge;
  onChange: (neu: Set<string>) => void;
  gesperrt: boolean;
}

type Spalte = 'record' | 'write';

export default function RechteMatrix({ kategorien, menge, onChange, gesperrt }: RechteMatrixProps) {
  const { token, rollen } = useRollen();
  const [zu, setZu] = useState<ReadonlySet<string>>(new Set());

  const ziel: CSSProperties = {
    minHeight: token.controlHeight,
    minWidth: token.controlHeight,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    marginInlineEnd: 0,
  };
  const zelle: CSSProperties = {
    paddingBlock: 0,
    paddingInline: token.paddingXS,
    borderTop: `1px solid ${rollen.linie}`,
    textAlign: 'center',
  };
  const kopfZelle: CSSProperties = {
    ...zelle,
    borderTop: 0,
    paddingBlock: token.paddingXS,
    color: rollen.text2,
    fontWeight: 500,
  };
  const zeilenKopf: CSSProperties = {
    ...zelle,
    textAlign: 'start',
    fontWeight: 400,
    paddingInlineStart: token.paddingLG,
  };

  const rechteDerSpalte = (k: MatrixKategorie, spalte: Spalte) =>
    k.module.flatMap((m) => {
      const recht = spalte === 'write' ? m.schreiben : m.erfassen;
      return recht ? [recht] : [];
    });

  return (
    <table style={{ width: '100%', borderCollapse: 'collapse' }} aria-label="Rechte in Modulen">
      <thead>
        <tr>
          <th scope="col" style={{ ...kopfZelle, textAlign: 'start' }}>
            Modul
          </th>
          <th scope="col" style={kopfZelle}>
            {MODUL_STUFE_NAME.read}
          </th>
          <th scope="col" style={kopfZelle}>
            {MODUL_STUFE_NAME.record}
          </th>
          <th scope="col" style={kopfZelle}>
            {MODUL_STUFE_NAME.write}
          </th>
        </tr>
      </thead>
      {kategorien.map((k) => {
        const offen = !zu.has(k.key);
        const gruppenKaestchen = (spalte: Spalte) => {
          const rechte = rechteDerSpalte(k, spalte);
          if (rechte.length === 0) return null;
          const z = zustand({ rechte }, menge);
          return (
            <Checkbox
              aria-label={`Alle in ${k.label} · ${MODUL_STUFE_NAME[spalte]}`}
              checked={z === 'an'}
              indeterminate={z === 'teil'}
              aria-checked={z === 'teil' ? 'mixed' : z === 'an'}
              disabled={gesperrt}
              style={ziel}
              onChange={() => onChange(umschalten({ rechte }, menge))}
            />
          );
        };
        return (
          <tbody key={k.key}>
            <tr style={{ background: rollen.flaeche2 }}>
              <th scope="rowgroup" style={{ ...zelle, textAlign: 'start' }}>
                {/* Auf- und Zuklappen ist keine Änderung: auch in einer gesperrten Rolle bedienbar,
                    gegen die Sperre, die das umgebende Formular weiterreicht. */}
                <Button
                  type="text"
                  disabled={false}
                  aria-expanded={offen}
                  icon={offen ? <IconChevronRunter size={14} /> : <IconChevronRechts size={14} />}
                  onClick={() =>
                    setZu((alt) => {
                      const neu = new Set(alt);
                      if (offen) neu.add(k.key);
                      else neu.delete(k.key);
                      return neu;
                    })
                  }
                  style={{ fontWeight: 600, paddingInline: token.paddingXS }}
                >
                  {k.label}
                </Button>
              </th>
              <td style={zelle}>
                <Checkbox
                  aria-label={`Alle in ${k.label} · ${MODUL_STUFE_NAME.read}`}
                  checked
                  disabled
                  style={ziel}
                />
              </td>
              <td style={zelle}>{gruppenKaestchen('record')}</td>
              <td style={zelle}>{gruppenKaestchen('write')}</td>
            </tr>
            {offen &&
              k.module.map((m) => (
                <tr key={m.key}>
                  <th scope="row" style={zeilenKopf}>
                    {m.label}
                  </th>
                  <td style={zelle}>
                    <Checkbox
                      aria-label={`${m.label} · ${MODUL_STUFE_NAME.read}`}
                      checked
                      disabled
                      style={ziel}
                    />
                  </td>
                  <td style={zelle}>
                    {m.erfassen ? (
                      <Checkbox
                        aria-label={`${m.label} · ${MODUL_STUFE_NAME.record}`}
                        checked={menge.has(m.erfassen)}
                        disabled={gesperrt}
                        style={ziel}
                        onChange={() => onChange(umschalten(m.erfassen as string, menge))}
                      />
                    ) : null}
                  </td>
                  <td style={zelle}>
                    <Checkbox
                      aria-label={`${m.label} · ${MODUL_STUFE_NAME.write}`}
                      checked={menge.has(m.schreiben)}
                      disabled={gesperrt}
                      style={ziel}
                      onChange={() => onChange(umschalten(m.schreiben, menge))}
                    />
                  </td>
                </tr>
              ))}
          </tbody>
        );
      })}
    </table>
  );
}
