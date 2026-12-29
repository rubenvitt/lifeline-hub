import { Button } from 'antd';
import { Link } from 'react-router';
import type { AbrufZustand } from '../../api/abrufZustand';
import { ZUSTAND_GRUND } from '../../api/abrufZustand';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { staerkeText } from '../../anzeige/staerke';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { Augenbraue, monoStil, schriftStil, useRollen } from '../../components/instrument';
import { statusFlaeche } from '../../components/instrument/statusFlaeche';
import { IconPlus } from '../../icons';
import { einheitDetailPfad } from '../../routing/deeplinks';
import type { ErwarteteZeile } from '../erwartet';
import type { GliederungEinheit, GliederungGruppe } from './arbeitsplatzKern';
import { innenkante } from '../../theme/randkante';

interface ArbeitsplatzGliederungProps {
  einsatzId: number;
  /** Die geöffnete Einheit. */
  einheitId: number;
  gruppen: readonly GliederungGruppe[];
  zustand: AbrufZustand;
  erwartet: { zustand: AbrufZustand; zeilen: readonly ErwarteteZeile[] };
  /** „+ Einheit“; ohne Schreibrecht fehlt der Knopf. */
  onBilden?: () => void;
}

/**
 * Die Gliederung links im Arbeitsplatz (LLH-2542, Entwurf LLH-2294): alle Einheiten in der Folge
 * der Tafel, je Abschnitt mit Stärke, die geöffnete hervorgehoben. Jede Einheit trägt ihren
 * schwersten Hinweis als Quadrat UND Wort (Prüfliste 6, nie nur Farbe); der ganze Satz steht im
 * `title`. Ein Klick wechselt die Einheit, die Gliederung bleibt stehen. Darunter „Erwartet“.
 */
export default function ArbeitsplatzGliederung({
  einsatzId,
  einheitId,
  gruppen,
  zustand,
  erwartet,
  onBilden,
}: ArbeitsplatzGliederungProps) {
  const { token, rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  return (
    <nav aria-label="Gliederung" data-lfh="arbeitsplatz-gliederung" className="arbeitsplatz-spalte">
      <div className="arbeitsplatz-spaltenkopf">
        <Augenbraue als="h2">Gliederung</Augenbraue>
        {onBilden && (
          <Button
            onClick={onBilden}
            icon={
              <span aria-hidden style={{ display: 'inline-flex' }}>
                <IconPlus />
              </span>
            }
          >
            Einheit
          </Button>
        )}
      </div>
      {zustand !== 'daten' && gruppen.length === 0 ? (
        <p
          style={{ margin: token.paddingSM, color: rollen.gedaempft, ...schriftStil('textKlein') }}
        >
          {zustand === 'laden' ? 'Gliederung lädt …' : ZUSTAND_GRUND[zustand]}
        </p>
      ) : (
        gruppen.map((g) => (
          <section key={g.key} data-lfh="gliederung-gruppe" data-key={g.key}>
            <div className="arbeitsplatz-gruppenkopf">
              <Augenbraue als="h3">{g.titel}</Augenbraue>
              {g.staerke && (
                <span style={{ ...monoStil('monoKlein', 500), color: rollen.text2 }} title="Stärke">
                  {staerkeText(g.staerke)}
                </span>
              )}
            </div>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {g.eintraege.map((e) =>
                e.art === 'unterabschnitt' ? (
                  <li
                    key={e.key}
                    style={{
                      padding: `${token.paddingXXS}px ${token.paddingSM}px`,
                      color: rollen.text2,
                      ...schriftStil('textKlein'),
                    }}
                  >
                    {e.name}
                  </li>
                ) : (
                  <li key={e.key}>
                    <Eintrag einsatzId={einsatzId} eintrag={e} offen={e.einheitId === einheitId} />
                  </li>
                ),
              )}
            </ul>
          </section>
        ))
      )}
      {erwartet.zeilen.length > 0 && (
        <section data-lfh="gliederung-erwartet" className="arbeitsplatz-erwartet">
          <Augenbraue als="h3">Erwartet</Augenbraue>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {erwartet.zeilen.map((z) => (
              <li key={z.schluessel} style={{ ...schriftStil('text'), color: rollen.text }}>
                {z.titel}
                {z.wer.length > 0 && (
                  <span style={{ color: rollen.text2, ...schriftStil('textKlein') }}>
                    {' '}
                    {z.wer.join(', ')}
                  </span>
                )}
                {z.eintreffen && (
                  <span
                    style={{
                      ...monoStil('monoKlein'),
                      color: z.ueberfaellig ? rollen.achtungText : rollen.text2,
                    }}
                  >
                    {' · '}
                    {zeitKurz(z.eintreffen, konventionen)}
                    {z.ueberfaellig && ' überfällig'}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </nav>
  );
}

function Eintrag({
  einsatzId,
  eintrag: e,
  offen,
}: {
  einsatzId: number;
  eintrag: GliederungEinheit;
  offen: boolean;
}) {
  const { token, rollen } = useRollen();
  const ton = e.ton ? statusFlaeche(rollen, e.ton) : null;
  return (
    <Link
      to={einheitDetailPfad(einsatzId, e.einheitId)}
      aria-current={offen ? 'page' : undefined}
      data-lfh="gliederung-einheit"
      data-key={e.key}
      data-ton={e.ton ?? undefined}
      title={e.hinweise ?? undefined}
      className="arbeitsplatz-eintrag"
      style={{
        paddingInlineStart: token.paddingSM + e.tiefe * token.paddingMD,
        background: offen ? rollen.bedienFlaeche : undefined,
        boxShadow: offen ? innenkante(rollen.bedien) : undefined,
        color: rollen.text,
        fontWeight: offen ? 600 : undefined,
      }}
    >
      <span
        aria-hidden
        style={{
          width: token.marginXS,
          height: token.marginXS,
          flex: '0 0 auto',
          background: ton ? ton.kante : rollen.schwach,
        }}
      />
      {/* Name und Hinweiswort teilen sich die Mitte und brechen als Ganzes um: das Wort rückt
          unter den Namen, statt den Namen mitten im Wort zu trennen. */}
      <span
        style={{
          flex: '1 1 auto',
          minWidth: 0,
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'baseline',
          columnGap: token.marginXS,
        }}
      >
        <span style={{ overflowWrap: 'break-word', minWidth: 0 }}>{e.name}</span>
        {e.wort && (
          <span
            data-lfh="gliederung-hinweis"
            style={{ ...schriftStil('textKlein'), color: ton?.text, whiteSpace: 'nowrap' }}
          >
            {e.wort}
          </span>
        )}
      </span>
      {e.zahl != null && (
        <span
          title="Personen"
          style={{
            ...monoStil('monoKlein', 500),
            color: rollen.text2,
            minWidth: '2ch',
            textAlign: 'end',
          }}
        >
          {e.zahl}
        </span>
      )}
    </Link>
  );
}
