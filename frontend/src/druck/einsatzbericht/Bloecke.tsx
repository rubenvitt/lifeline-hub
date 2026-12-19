import { theme, type GlobalToken } from 'antd';
import type { CSSProperties, ReactNode } from 'react';
import Markdown from '../../components/Markdown';
import { monoStil } from '../../components/instrument';
import { Bilanz } from '../../components/instrument/diagramm';
import { bilanzFarbe } from '../../theme/statusFarben';
import { VerlaufBild, VerlaufLegende } from '../../kraefte/verlauf/VerlaufBild';
import type { Abschnitt, Einsatzbericht, Inhalt } from './verdichtung';
import { BEGINNT_MIT_ZIFFER, Titelfolge, ZeilenListe, type Titel } from '../ZeilenListe';
import '../druckansichtSchmal.css';

/**
 * Die gewählten Blöcke des Einsatzberichts auf Papier (LFH-726, Auswahl LFH-902). Bildet nur das
 * verdichtete Objekt ab (design.md D5) und kann deshalb nichts zeigen, was die Verdichtung nicht
 * hineingegeben hat — auch keinen abgewählten Block.
 *
 * Gliederung: der Druckkopf trägt `h2` („Einsatzbericht“), die Blöcke `h3`, ihre Abschnitte `h4`,
 * die Abschnitte des Lageberichts `h5`. Umbruchregeln (Überschrift bleibt beim Text, Zeile nicht
 * zerrissen, Tabellenkopf je Seite) kommen aus `druck/druck.css`.
 *
 * Titel stehen im Titelblock (LFH-1098, `druck/AGENTS.md`): Firefox setzt `break-after: avoid`
 * nicht um, ein Titel bliebe dort allein am Seitenende. Deshalb reichen Block und Abschnitt ihre
 * Titel an das erste Inhaltsstück weiter ({@link Titel}), und das stellt sie mit seinem ersten Teil
 * in eine Hülle `data-lfh="titelblock"`: die erste Zeile einer Liste, den Vermerk, den ersten Block
 * des Lageberichtstexts (über `Markdown titel`) oder, nur in Firefox, eine kurze Tabelle ganz. Eine
 * lange Tabelle wanderte ganz mit und ließe davor eine fast leere Seite; vor ihr stehen die Titel
 * mit Kopf und erster Zeile in einem Deckel ({@link Deckel}, LFH-1124).
 * Titel und Etikett-Wert-Liste teilt der Auftragsdruck; sie stehen in `druck/ZeilenListe.tsx`.
 *
 * Tabellen sind schlichtes HTML wie im ETB-Druck (`etb/EtbDruckTabelle.tsx`, benannte Ausnahme):
 * ein Vordruck ohne Sortierung, Filter oder Zeilenaktion, kein Bedienort. Am schmalen Schirm
 * steht eine Zeit zweizeilig, und was dann noch nicht passt, rollt in der Tabelle statt in der
 * Seite (`druck/druckansichtSchmal.css`, LFH-956).
 */

/** Reine Nummer, Datum oder Uhrzeit bricht nicht um; Freitext (auch ein Titel) immer. */
const NUR_ZAHL_ODER_ZEIT = /^[\d.: ]+$/;
/**
 * Bis zu so vielen Zeilen wandert eine Tabelle in Firefox mit ihrem Titel ganz auf die nächste
 * Seite. Mehr hielte er nicht zusammen, ohne davor eine halbe Seite leer zu lassen.
 */
export const KURZE_TABELLE = 12;

/**
 * Einheitenzeilen je Bild des Kräfteverlaufs (LLH-2546). Ein SVG bricht auf Papier nicht um; mit
 * der Stärke darüber passt ein Stück dieser Größe auf eine A4-Seite.
 */
export const ZEILEN_JE_BILD = 20;

/**
 * Breite des Kräfteverlaufs in px: A4 hoch bei 15 mm Rand (`druck.css`) lässt 180 mm ≈ 680 px.
 * Das Bild misst sich am Bildschirm; beim Drucken misst es nicht neu (ResizeObserver läuft nicht
 * im Drucklayout). Gedeckelt auf die Papierbreite stimmen Bildschirm und Blatt überein.
 */
export const DRUCK_BILD_BREITE = 680;

/** Ausschnitte `[von, bis)` der Einheitenzeilen, je Bild höchstens `je` Zeilen; mindestens einer. */
export function bildStuecke(zeilen: number, je = ZEILEN_JE_BILD): { von: number; bis: number }[] {
  const stuecke: { von: number; bis: number }[] = [];
  for (let von = 0; von < Math.max(1, zeilen); von += je)
    stuecke.push({ von, bis: Math.min(zeilen, von + je) });
  return stuecke;
}

/**
 * Titel im Fluss vor dem Inhalt in einer Hülle, die `druck/druck.css` nicht brechen lässt. Ohne
 * Titel nur der Inhalt. Die Hülle hat weder Rand noch Polster: die Abstände bleiben die alten.
 *
 * Um eine Tabelle heißt die Hülle `titelblock-tabelle` und hält nur in Firefox zusammen
 * (`druck.css`): Chromium hält Titel, Kopf und erste Zeile schon über `break-after: avoid`
 * zusammen und bricht die Tabelle danach; eine ganze Tabelle mitzunehmen, änderte dort das Blatt.
 */
function Titelblock({
  titel,
  tabelle = false,
  children,
}: {
  titel: readonly Titel[];
  tabelle?: boolean;
  children: ReactNode;
}) {
  if (titel.length === 0) return <>{children}</>;
  return (
    <div data-lfh={tabelle ? 'titelblock-tabelle' : 'titelblock'}>
      <Titelfolge titel={titel} />
      {children}
    </div>
  );
}

/**
 * Rolle einer Tabelle am Deckel (LFH-1124): `einfach` ohne Deckel; `deckel` die Kopie im Deckel
 * (Kopf, erste Zeile, Maßzeilen); `unter-deckel` die echte Tabelle dahinter.
 */
type TabellenRolle = 'einfach' | 'deckel' | 'unter-deckel';

/**
 * Zeilenhöhe des Kopfes in px. Am Deckel setzt `druck.css` sie im Firefox-Druck an den Kopf beider
 * Tabellen, und aus ihr ist die Kopfhöhe gerechnet, um die die echte Tabelle unter den Deckel rückt.
 */
function kopfZeilenhoehe(token: GlobalToken): number {
  return Math.round(token.fontSize * token.lineHeight);
}

function TabellenAnzeige({
  inhalt,
  rolle = 'einfach',
}: {
  inhalt: Extract<Inhalt, { art: 'tabelle' }>;
  rolle?: TabellenRolle;
}) {
  const { token } = theme.useToken();
  const zelle: CSSProperties = {
    textAlign: 'start',
    verticalAlign: 'top',
    padding: `${token.paddingXXS}px ${token.paddingXS}px`,
    borderBlockEnd: `${token.lineWidth}px solid ${token.colorBorderSecondary}`,
  };
  const zeilenhoehe = kopfZeilenhoehe(token);
  /** Markierung einer Zeile: Maßzeile im Deckel, erste Zeile der echten Tabelle. */
  const marke = (i: number): string | undefined =>
    rolle === 'deckel' && i > 0
      ? 'masszeile'
      : rolle === 'unter-deckel' && i === 0
        ? 'deckel-erste-zeile'
        : undefined;
  // Zeilenhöhe des Kopfes für `druck.css`; außerhalb des Firefox-Drucks liest sie niemand.
  const kopfzeile = { '--druck-kopfzeile': `${zeilenhoehe}px` } as CSSProperties;
  const tabelle = (
    <table
      data-lfh={rolle === 'deckel' ? 'deckel-tabelle' : undefined}
      aria-hidden={rolle === 'deckel' ? true : undefined}
      style={{
        // Die Kopie zeigt nur der Firefox-Druck (`druck/druck.css`).
        ...(rolle === 'deckel' ? { display: 'none', ...kopfzeile } : {}),
        width: '100%',
        borderCollapse: 'collapse',
        fontSize: token.fontSize,
        marginBlockEnd: rolle === 'deckel' ? 0 : token.marginXS,
      }}
    >
      <thead>
        <tr>
          {inhalt.kopf.map((k) => (
            <th
              key={k}
              scope="col"
              style={{
                ...zelle,
                borderBlockEnd: `${token.lineWidth}px solid ${token.colorBorder}`,
                fontWeight: 600,
              }}
            >
              {k}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {inhalt.zeilen.map((zeile, i) => {
          const m = marke(i);
          return (
            <tr key={i} data-lfh={m}>
              {zeile.map((wert, j) => (
                <td
                  key={j}
                  className={NUR_ZAHL_ODER_ZEIT.test(wert) ? 'druckansicht-zeit' : undefined}
                  style={{
                    ...zelle,
                    whiteSpace: NUR_ZAHL_ODER_ZEIT.test(wert) ? 'nowrap' : 'pre-wrap',
                    ...(BEGINNT_MIT_ZIFFER.test(wert) ? monoStil(token.fontSize) : {}),
                  }}
                >
                  {/* Die Hülle verliert im Firefox-Druck ihre Höhe, nicht ihre Breite. Inline,
                      damit Text und Kopieren am Bildschirm bleiben, wie sie waren. */}
                  {m ? <span>{wert}</span> : wert}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  // Die Kopie ohne eigene Hülle: ein leerer Block zwischen Titel und Tabelle trennte in Chromium
  // den Titel von der Tabelle.
  if (rolle === 'deckel') return tabelle;
  return (
    <div
      className="druckansicht-bildlauf"
      data-lfh={rolle === 'unter-deckel' ? 'unter-deckel' : undefined}
      style={
        rolle === 'unter-deckel'
          ? ({
              ...kopfzeile,
              '--druck-kopfhoehe': `${zeilenhoehe + 2 * token.paddingXXS + token.lineWidth}px`,
            } as CSSProperties)
          : undefined
      }
    >
      {tabelle}
    </div>
  );
}

/**
 * Titel vor einer langen Tabelle (LFH-1124). Firefox lässt einen Titel und selbst den Spaltenkopf
 * allein am Seitenende; nähme eine Hülle die ganze Tabelle mit, bliebe davor fast eine Seite leer.
 * Der Deckel trägt deshalb die Titel und eine Kopie der Tabelle, von der nur Kopf und erste Zeile
 * Höhe haben; die übrigen Zeilen stehen als Maßzeilen darin, damit beide Tabellen dieselben
 * Spalten bekommen. Die echte Tabelle folgt. Im Firefox-Druck bricht der Deckel nicht, deckt mit
 * Papiergrund und liegt über der echten Tabelle, die um ihre Kopfhöhe hochgezogen ist und deren
 * erste Zeile dort keine Höhe hat; sie bricht zwischen ihren Zeilen und wiederholt den Kopf.
 * Überall sonst ist die Kopie ausgeblendet und die echte Tabelle steht wie ohne Deckel
 * (`druck/druck.css`, Herleitung
 * `openspec/changes/archive/2026-10-10-lfh-1124-firefox-titel-lange-tabelle/design.md`).
 */
function Deckel({
  titel,
  inhalt,
}: {
  titel: readonly Titel[];
  inhalt: Extract<Inhalt, { art: 'tabelle' }>;
}) {
  return (
    <>
      {/* Ohne Box außerhalb des Firefox-Drucks: dort hielte Chromium den Titel über
          `break-after: avoid` nicht mehr bei der Tabelle, wenn eine Hülle dazwischen stünde. */}
      <div data-lfh="titelblock-deckel" style={{ display: 'contents' }}>
        <Titelfolge titel={titel} />
        <TabellenAnzeige inhalt={inhalt} rolle="deckel" />
      </div>
      <TabellenAnzeige inhalt={inhalt} rolle="unter-deckel" />
    </>
  );
}

/** `titel`: die Titel davor (Block, Abschnitt), nur am ersten Inhaltsstück eines Abschnitts. */
function InhaltAnzeige({ inhalt, titel }: { inhalt: Inhalt; titel: readonly Titel[] }) {
  const { token } = theme.useToken();
  switch (inhalt.art) {
    case 'zeilen': {
      const eigener: Titel[] = inhalt.titel
        ? [
            {
              ebene: 5,
              text: inhalt.titel,
              stil: { fontSize: token.fontSize },
              oben: token.marginXS,
              unten: 2,
            },
          ]
        : [];
      return <ZeilenListe titel={[...titel, ...eigener]} zeilen={inhalt.zeilen} />;
    }
    case 'tabelle':
      if (inhalt.zeilen.length > KURZE_TABELLE) {
        if (titel.length === 0) return <TabellenAnzeige inhalt={inhalt} />;
        return <Deckel titel={titel} inhalt={inhalt} />;
      }
      return (
        <Titelblock titel={titel} tabelle>
          <TabellenAnzeige inhalt={inhalt} />
        </Titelblock>
      );
    case 'vermerk':
      return (
        <Titelblock titel={titel}>
          <p style={{ margin: `0 0 ${token.marginXS}px`, fontStyle: 'italic' }}>{inhalt.text}</p>
        </Titelblock>
      );
    case 'bilanz':
      return (
        <Titelblock titel={titel}>
          <div data-lfh="bericht-bilanz" style={{ marginBottom: token.marginXS }}>
            <Bilanz
              titel={inhalt.titel}
              schritte={inhalt.schritte}
              farbe={(t) => bilanzFarbe(t, token)}
              hoehe={96}
              ersatzBreite={640}
              kennung="bericht-bilanz-bild"
            />
            {inhalt.satz && <p style={{ margin: `${token.marginXXS}px 0 0` }}>{inhalt.satz}</p>}
          </div>
        </Titelblock>
      );
    case 'kraefteverlauf': {
      // Je Stück ein Bild mit eigener Stundenleiste; nur das erste trägt die Stärke und die Titel.
      const stuecke = bildStuecke(inhalt.verlauf.zeilen.length);
      return (
        <>
          {stuecke.map((stueck, i) => (
            <Titelblock key={stueck.von} titel={i === 0 ? titel : []}>
              <div
                data-lfh="bericht-kraefteverlauf"
                style={{
                  breakInside: 'avoid',
                  marginBottom: token.marginXS,
                  maxWidth: DRUCK_BILD_BREITE,
                }}
              >
                <VerlaufBild
                  verlauf={inhalt.verlauf}
                  fenster={inhalt.fenster}
                  laufend={false}
                  zeilen={stueck}
                  mitStaerke={i === 0}
                  ohneStaerke={inhalt.ohneStaerke ?? undefined}
                  ersatzBreite={DRUCK_BILD_BREITE}
                  kennung="bericht-kraefteverlauf-bild"
                />
                {i === stuecke.length - 1 && <VerlaufLegende laufend={inhalt.vorlaeufig} />}
              </div>
            </Titelblock>
          ))}
        </>
      );
    }
    case 'markdown':
      return (
        <>
          {inhalt.abschnitte.map((a, i) => {
            const eigener: Titel = {
              ebene: 5,
              text: a.titel,
              stil: { fontSize: token.fontSize },
              oben: token.marginXS,
              unten: 0,
            };
            // Der Abschnittstitel (und vor dem ersten die Titel davor) steht über `Markdown titel`
            // im Titelblock mit dem ersten Block des Textes (`components/markdownTitelbloecke.ts`).
            return (
              <section key={`${a.titel}-${i}`}>
                <Markdown
                  unterEbene={5}
                  titel={<Titelfolge titel={i === 0 ? [...titel, eigener] : [eigener]} />}
                >
                  {a.text}
                </Markdown>
              </section>
            );
          })}
        </>
      );
  }
}

function AbschnittAnzeige({ abschnitt, titel }: { abschnitt: Abschnitt; titel: readonly Titel[] }) {
  const { token } = theme.useToken();
  const alle: Titel[] = abschnitt.titel
    ? [
        ...titel,
        {
          ebene: 4,
          text: abschnitt.titel,
          stil: { fontSize: token.fontSizeLG },
          oben: token.marginSM,
          unten: token.marginXXS,
        },
      ]
    : [...titel];
  return (
    <section>
      {abschnitt.inhalt.length === 0 && <Titelfolge titel={alle} />}
      {abschnitt.inhalt.map((inhalt, i) => (
        <InhaltAnzeige key={i} inhalt={inhalt} titel={i === 0 ? alle : []} />
      ))}
    </section>
  );
}

export default function Bloecke({ bericht }: { bericht: Einsatzbericht }) {
  const { token } = theme.useToken();
  return (
    <>
      {bericht.bloecke.map((b) => {
        const titel: Titel = {
          ebene: 3,
          text: b.titel,
          stil: {
            fontSize: token.fontSizeHeading5,
            borderBlockEnd: `1px solid ${token.colorBorder}`,
          },
          oben: token.marginLG,
          unten: token.marginXS,
        };
        return (
          <section key={b.schluessel} data-lfh={`einsatzbericht-block-${b.schluessel}`}>
            {b.abschnitte.length === 0 && <Titelfolge titel={[titel]} />}
            {b.abschnitte.map((a, i) => (
              <AbschnittAnzeige
                key={`${a.titel ?? ''}-${i}`}
                abschnitt={a}
                titel={i === 0 ? [titel] : []}
              />
            ))}
          </section>
        );
      })}
    </>
  );
}
