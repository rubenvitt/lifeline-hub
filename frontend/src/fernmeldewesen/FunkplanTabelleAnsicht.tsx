import { Button } from 'antd';
import { useContext, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ZeilenFehler } from '../components/SpeicherHinweis';
import { Kennung, monoStil, schriftStil, useRollen } from '../components/instrument';
import { MenueAusloeser } from '../components/MenueAusloeser';
import { linkZeilenzielStil } from '../components/linkZeilenziel';
import { useViewport } from '../components/useViewport';
import { verbindungsVerweis } from '../components/verbindungen';
import { NichtGeladenZelle } from '../offline/NichtGeladen';
import { AmOrt, LueckeAmOrt } from './eingabeAmOrt/EingabeAmOrt';
import type { FunkplanBlock, FunkplanTabelle, FunkplanTabellenZeile } from './funkplanTabelle';
import {
  KanalTeilnehmerKontext,
  kanalWeitere,
  kanalZeichen,
  type KanalBedienung,
} from './kanalBedienung';
import { rechtGrund } from './skizze/bedienung';
import {
  BEDINGUNGSZEICHEN_HOEHE,
  Bedingungszeichen,
  bedingungszeichenBreite,
} from './skizzenZeichen';

/**
 * Der Funkplan als Tabelle je Sprechgruppe (LLH-2602, DV 810.3 Anl. 7, Entwurf LLH-2309 Bild F1).
 * Eine echte Tabelle mit einem `tbody` je Block: Kopf mit laufender Nummer, Langsechseck, Zweck
 * und Bedingung, darunter die Stellen mit Lfd a, b, c …. Kein Sortieren, kein Filter.
 *
 * - **Bearbeiten am Ort:** Rufname, Telefon und Sprechgruppe einer Stelle öffnen die Eingabe am Ort
 *   (`eingabeAmOrt/`, LLH-2600); Lücken stehen als gestricheltes Feld mit Wort dort, wo die Angabe
 *   fehlt, und tragen `data-luecke` für den Sprung im Plankopf (LLH-2603).
 * - **Kanalbelegung** (aus dem früheren Reiter „Sprechgruppen“, LLH-2413): ⋮ am Blockkopf mit
 *   „Teilnehmer hinzufügen …“ (bei einsatzlokalen dazu „Bearbeiten …“, „Entfernen“), ⋮ an der
 *   Zeile mit „Aus ‹Zeichen› lösen“; eine gelöste Stelle hält ihren Platz, gedämpft und
 *   ohne Link, mit „Rückgängig“. Geschrieben wird nur über `SkizzenAktionen` (`kanalBedienung.tsx`).
 * - **Telefon** ist personenbezogen: am Schirm ab `xl`, im Druck immer (LLH-1134); darunter steht
 *   die Lücke „+ Telefon“ in der Bemerkung.
 * - **Schmal** (unter `md`): Rufname, Telefon und Bemerkung rücken als zweite Zeile unter die
 *   Stelle; keine Karten, kein Querbildlauf.
 */
/** Nur für Vorleser: der Kopf der ⋮-Spalte trägt kein sichtbares Wort. */
const NUR_VORGELESEN: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
};

export default function FunkplanTabelleAnsicht({
  tabelle,
  druckt,
  bedienung,
}: {
  tabelle: FunkplanTabelle;
  druckt: boolean;
  /** `null` im Druck: keine ⋮, keine Eingabe am Ort. */
  bedienung: KanalBedienung | null;
}) {
  const { token, rollen } = useRollen();
  const { abBreite } = useViewport();
  const schmal = !druckt && !abBreite('md');
  const mitTelefon = druckt || abBreite('xl');
  const mitAktion = !druckt && bedienung != null;
  const spalten = 3 + (schmal ? 0 : 1 + (mitTelefon ? 1 : 0) + 1) + (mitAktion ? 1 : 0);
  const kopf: CSSProperties = {
    ...schriftStil('augenbraue'),
    color: rollen.gedaempft,
    textAlign: 'start',
    padding: `${token.paddingXS}px ${token.paddingSM}px`,
    borderBottom: `1px solid ${rollen.linie}`,
  };
  return (
    <table
      aria-label="Funkplan"
      data-lfh="funkplan-tabelle"
      style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}
    >
      <colgroup>
        {/* Im Druck (A4 hoch, 680 px) schmaler, sonst bliebe der Stelle kaum Platz. */}
        <col style={{ width: druckt ? 32 : 48 }} />
        <col />
        {!schmal && <col style={{ width: druckt ? '20%' : '22%' }} />}
        <col style={{ width: druckt || schmal ? 128 : 144 }} />
        {!schmal && mitTelefon && <col style={{ width: druckt ? 120 : 168 }} />}
        {!schmal && <col style={{ width: druckt ? '14%' : '16%' }} />}
        {mitAktion && <col style={{ width: token.controlHeight + token.paddingSM * 2 }} />}
      </colgroup>
      <thead>
        <tr>
          <th scope="col" style={kopf}>
            Lfd
          </th>
          <th scope="col" style={kopf}>
            Stelle
          </th>
          {!schmal && (
            <th scope="col" style={kopf}>
              Rufname
            </th>
          )}
          <th scope="col" style={kopf}>
            Rolle
          </th>
          {!schmal && mitTelefon && (
            <th scope="col" style={kopf}>
              Telefon
            </th>
          )}
          {!schmal && (
            <th scope="col" style={kopf}>
              Bemerkung
            </th>
          )}
          {mitAktion && (
            <th scope="col" style={kopf}>
              <span style={NUR_VORGELESEN}>Aktionen</span>
            </th>
          )}
        </tr>
      </thead>
      {tabelle.bloecke.map((b) => (
        <Block
          key={b.key}
          block={b}
          spalten={spalten}
          schmal={schmal}
          mitTelefon={mitTelefon}
          druckt={druckt}
          bedienung={mitAktion ? bedienung : null}
        />
      ))}
    </table>
  );
}

function Block({
  block: b,
  spalten,
  schmal,
  mitTelefon,
  druckt,
  bedienung,
}: {
  block: FunkplanBlock;
  spalten: number;
  schmal: boolean;
  mitTelefon: boolean;
  druckt: boolean;
  bedienung: KanalBedienung | null;
}) {
  const { token, rollen } = useRollen();
  const zelle: CSSProperties = {
    padding: `${token.paddingXS}px ${token.paddingSM}px`,
    borderBottom: `1px solid ${rollen.linie}`,
    verticalAlign: 'top',
  };
  const weitere = bedienung && b.kanal ? kanalWeitere(bedienung, { mitZuordnen: true }) : null;
  const zeichen = b.sprechgruppe
    ? kanalZeichen({
        betriebsart: b.sprechgruppe.betriebsart,
        bezeichnung: b.sprechgruppe.bezeichnung,
      })
    : null;
  const lueckenZeile = (inhalt: ReactNode) => (
    <tr>
      <td style={zelle} />
      <td colSpan={spalten - 1} style={{ ...zelle, background: rollen.achtungFlaeche }}>
        {inhalt}
      </td>
    </tr>
  );
  return (
    <tbody data-block={b.key} style={{ breakInside: 'avoid' }}>
      <tr>
        <th
          scope="rowgroup"
          colSpan={weitere ? spalten - 1 : spalten}
          style={{
            ...zelle,
            textAlign: 'start',
            fontWeight: 'normal',
            paddingBlock: token.paddingSM,
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: token.marginSM,
            }}
          >
            {b.nummer != null && <span style={monoStil('monoGross', 500)}>{b.nummer}</span>}
            {b.sprechgruppe ? (
              <Langsechseck
                betriebsart={b.sprechgruppe.betriebsart}
                bezeichnung={b.sprechgruppe.bezeichnung}
              />
            ) : (
              <span
                style={{
                  color: rollen.achtungText,
                  border: `1px dashed ${rollen.achtung}`,
                  padding: `0 ${token.paddingSM}px`,
                }}
              >
                ohne Sprechgruppe
              </span>
            )}
            {b.zweck && <strong>{b.zweck}</strong>}
            {b.bedingung && (
              <span style={{ ...schriftStil('textKlein'), color: rollen.gedaempft }}>
                {b.bedingung}
              </span>
            )}
            {b.teilnehmer.art !== 'vollstaendig' && (
              <span style={{ color: rollen.gedaempft }}>
                {`unvollständig · ${b.teilnehmer.fehlend.map((f) => f.name).join(', ')}`}
              </span>
            )}
          </span>
        </th>
        {weitere && b.kanal && (
          <td style={{ ...zelle, textAlign: 'end' }}>
            <MenueAusloeser
              eintraege={weitere.eintraege(b.kanal)}
              zugaenglicherName={weitere.zugaenglicherName(b.kanal)}
              onWahl={(key) => weitere.onWahl(key, b.kanal!)}
            />
          </td>
        )}
      </tr>
      {b.zeilen.map((z) => (
        <Zeile
          key={z.key}
          zeile={z}
          block={b}
          zeichen={zeichen}
          zelle={zelle}
          schmal={schmal}
          mitTelefon={mitTelefon}
          druckt={druckt}
          bedienung={bedienung}
        />
      ))}
      {b.ohneZuordnung &&
        lueckenZeile(
          <LueckenKnopf
            luecke={`${b.key}:lokal-ohne-zuordnung`}
            wort="+ Teilnehmer"
            onKlick={
              bedienung?.aktionen && b.sprechgruppe
                ? () => bedienung.onZuordnen(b.sprechgruppe!.id)
                : null
            }
          />,
        )}
      {b.einTeilnehmer &&
        lueckenZeile(
          <LueckenKnopf
            luecke={`${b.key}:ein-teilnehmer`}
            wort={
              b.zeilen.length === 0
                ? '+ Teilnehmer: keiner im Netz'
                : '+ Teilnehmer: nur einer im Netz'
            }
            onKlick={
              bedienung?.aktionen && b.sprechgruppe
                ? () => bedienung.onZuordnen(b.sprechgruppe!.id)
                : null
            }
          />,
        )}
    </tbody>
  );
}

/** Langsechseck (BBK J.5) in Zeilenhöhe; Zeichen nur aus `skizzenZeichen.tsx`. */
function Langsechseck({
  betriebsart,
  bezeichnung,
}: {
  betriebsart: NonNullable<FunkplanBlock['sprechgruppe']>['betriebsart'];
  bezeichnung: string;
}) {
  const breite = bedingungszeichenBreite(betriebsart, bezeichnung) + 4;
  const hoehe = BEDINGUNGSZEICHEN_HOEHE + 4;
  return (
    <svg width={breite} height={hoehe} viewBox={`0 0 ${breite} ${hoehe}`} style={{ flex: 'none' }}>
      <Bedingungszeichen
        x={breite / 2}
        y={hoehe / 2}
        betriebsart={betriebsart}
        bezeichnung={bezeichnung}
      />
    </svg>
  );
}

/** Eine Lücke, die nicht am Feld einer Stelle hängt (Teilnehmer eines Kanals): öffnet „zuordnen“. */
export function LueckenKnopf({
  luecke,
  wort,
  onKlick,
}: {
  luecke: string;
  wort: string;
  /** `null` ohne Schreibweg: dann bleibt die Lücke lesbares, fokussierbares Ziel. */
  onKlick: (() => void) | null;
}) {
  const { token, rollen } = useRollen();
  const stil: CSSProperties = {
    color: rollen.achtungText,
    border: `1px dashed ${rollen.achtung}`,
    background: 'transparent',
    padding: `0 ${token.paddingSM}px`,
    minHeight: token.controlHeight,
    font: 'inherit',
    cursor: onKlick ? 'pointer' : 'default',
  };
  return onKlick ? (
    <button type="button" data-luecke={luecke} style={stil} onClick={onKlick}>
      {wort}
    </button>
  ) : (
    <span data-luecke={luecke} tabIndex={0} style={{ ...stil, display: 'inline-block' }}>
      {wort}
    </span>
  );
}

function Leer() {
  const { rollen } = useRollen();
  return <span style={{ color: rollen.gedaempft }}>—</span>;
}

function Zeile({
  zeile: z,
  block,
  zeichen,
  zelle,
  schmal,
  mitTelefon,
  druckt,
  bedienung,
}: {
  zeile: FunkplanTabellenZeile;
  block: FunkplanBlock;
  zeichen: string | null;
  zelle: CSSProperties;
  schmal: boolean;
  mitTelefon: boolean;
  druckt: boolean;
  bedienung: KanalBedienung | null;
}) {
  const { token, rollen } = useRollen();
  const kanal = useContext(KanalTeilnehmerKontext);
  const posten =
    kanal && block.kanal && z.teilnehmer ? kanal.posten(block.kanal, z.teilnehmer) : null;
  const isGeloest = posten != null && kanal != null && kanal.isGeloest(posten);
  const grund = posten != null && kanal != null ? kanal.grund(posten) : null;
  const istLuecke =
    z.luecken.ohneFunkrufname || z.luecken.ohneTelefon || z.luecken.ohneSprechgruppe;
  // Auf Papier ist der Rufname Text, kein Auslöser der Eingabe am Ort.
  const stelleSchreibbar = !druckt && z.art !== 'komponente';

  const stelle = (
    <span style={{ overflowWrap: 'anywhere', color: isGeloest ? rollen.gedaempft : undefined }}>
      {z.ziel && !isGeloest ? (
        <Link to={z.ziel} style={linkZeilenzielStil(token)}>
          {z.name}
        </Link>
      ) : (
        <span>{z.name}</span>
      )}
      {z.zusatz && (
        <>
          {' · '}
          <span style={{ color: rollen.gedaempft }}>{z.zusatz}</span>
        </>
      )}
    </span>
  );

  const rufname = z.luecken.ohneFunkrufname ? (
    <LueckeAmOrt stelle={z.stelle} feld="rufname" />
  ) : z.rufname ? (
    stelleSchreibbar && z.art !== 'extern' ? (
      <AmOrt stelle={z.stelle} feld="rufname">
        <Kennung stufe="monoKlein">{z.rufname}</Kennung>
      </AmOrt>
    ) : (
      <Kennung stufe="monoKlein">{z.rufname}</Kennung>
    )
  ) : (
    <Leer />
  );

  const rolle = z.luecken.ohneSprechgruppe ? (
    <LueckeAmOrt stelle={z.stelle} feld="sprechgruppe" wort="+ Sprechgruppe" />
  ) : z.rolle === 'leitet' ? (
    'leitet'
  ) : z.rolle === 'teilnehmer' ? (
    <span style={{ color: rollen.gedaempft }}>Teilnehmer</span>
  ) : (
    <Leer />
  );

  const telefon = z.telefonNichtGeladen ? (
    <NichtGeladenZelle />
  ) : z.luecken.ohneTelefon ? (
    <LueckeAmOrt stelle={z.stelle} feld="telefon" wort="+ Telefon" art="ohne-telefon" />
  ) : z.telefon.length === 0 ? (
    <Leer />
  ) : (
    <span style={{ display: 'inline-flex', flexDirection: 'column' }}>
      {z.telefon.map((v) => {
        const verweis = verbindungsVerweis(v.mittel, v.wert);
        const nummer = <span style={monoStil('monoKlein')}>{v.wert}</span>;
        return <span key={v.id}>{verweis ? <a href={verweis}>{nummer}</a> : nummer}</span>;
      })}
    </span>
  );

  const bemerkungTeile = [
    ...(z.auchIn.length > 0 ? [`auch in ${z.auchIn.join(', ')}`] : []),
    ...(z.geplant ? ['geplant'] : []),
    ...(z.ueber ? [`über ${z.ueber}`] : []),
  ];
  const bemerkung = (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: token.marginXS }}>
      {bemerkungTeile.length > 0 && <span>{bemerkungTeile.join(' · ')}</span>}
      {/* Ohne Spalte Telefon (unter xl) steht die Lücke hier, damit ‹ › sie erreicht. */}
      {!mitTelefon && !z.telefonNichtGeladen && z.luecken.ohneTelefon && (
        <LueckeAmOrt stelle={z.stelle} feld="telefon" wort="+ Telefon" art="ohne-telefon" />
      )}
      {z.luecken.keineGemeinsameMit && (
        <LueckeAmOrt
          stelle={z.stelle}
          feld="sprechgruppe"
          art="keine-gemeinsame"
          wort={`keine gemeinsame mit ${z.luecken.keineGemeinsameMit}`}
        />
      )}
    </span>
  );

  const aktion =
    bedienung && posten && kanal && zeichen ? (
      <ZeilenAktion
        name={z.name}
        zeichen={zeichen}
        stelle={z.stelle}
        isGeloest={isGeloest}
        laeuft={kanal.isLaufend(posten)}
        rueckgaengigLaeuft={kanal.isRueckgaengigLaufend(posten)}
        onLoese={() => kanal.loese(posten)}
        onRueckgaengig={() => kanal.rueckgaengig(posten)}
        bedienung={bedienung}
      />
    ) : null;

  return (
    <tr
      data-stelle={z.stelle}
      style={istLuecke ? { background: rollen.achtungFlaeche } : undefined}
    >
      <td style={{ ...zelle, ...monoStil('monoKlein'), color: rollen.gedaempft }}>{z.lfd}</td>
      <td style={zelle}>
        {stelle}
        {schmal && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: token.marginSM }}>
            {rufname}
            {mitTelefon && telefon}
            {bemerkung}
          </div>
        )}
        {grund && <ZeilenFehler fehler={grund.fehler} fallback={grund.fallback} />}
      </td>
      {!schmal && <td style={zelle}>{rufname}</td>}
      <td style={{ ...zelle, whiteSpace: 'nowrap' }}>{rolle}</td>
      {!schmal && mitTelefon && <td style={zelle}>{telefon}</td>}
      {!schmal && <td style={zelle}>{bemerkung}</td>}
      {bedienung && <td style={{ ...zelle, textAlign: 'end' }}>{aktion}</td>}
    </tr>
  );
}

/**
 * ⋮ an der Zeile: „Aus ‹Zeichen› lösen“. Gelöst hält die Zeile ihren Platz (Name gedämpft, ohne
 * Link), an der Stelle des ⋮ steht „Rückgängig“ (LLH-2413).
 */
function ZeilenAktion({
  name,
  zeichen,
  stelle,
  isGeloest,
  laeuft,
  rueckgaengigLaeuft,
  onLoese,
  onRueckgaengig,
  bedienung,
}: {
  name: string;
  zeichen: string;
  stelle: string;
  isGeloest: boolean;
  laeuft: boolean;
  rueckgaengigLaeuft: boolean;
  onLoese: () => void;
  onRueckgaengig: () => void;
  bedienung: KanalBedienung;
}) {
  const netzStelle = bedienung.netz.stellen.find((st) => st.key === stelle);
  const rechtText =
    bedienung.aktionen != null && netzStelle && !netzStelle.schreibbar
      ? rechtGrund(netzStelle.recht)
      : null;
  const isGesperrt = bedienung.aktionen === null || !!rechtText;
  if (isGeloest) {
    return (
      <Button
        aria-label={`Rückgängig: ${name} zurück zu ${zeichen}`}
        loading={rueckgaengigLaeuft}
        onClick={onRueckgaengig}
      >
        Rückgängig
      </Button>
    );
  }
  return (
    <MenueAusloeser
      eintraege={[
        {
          key: 'loesen',
          label: `Aus ${zeichen} lösen${rechtText ? ` (${rechtText})` : ''}`,
          ...(isGesperrt ? { gesperrt: true as const } : {}),
        },
      ]}
      zugaenglicherName={`Aktionen zu ${name} (${zeichen})`}
      laeuft={laeuft}
      onWahl={onLoese}
    />
  );
}
