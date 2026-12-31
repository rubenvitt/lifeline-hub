import {
  createContext,
  memo,
  useContext,
  useMemo,
  type ComponentPropsWithoutRef,
  type ComponentType,
  type JSX,
  type ReactNode,
} from 'react';
import ReactMarkdown, {
  defaultUrlTransform,
  type Components,
  type ExtraProps,
  type Options,
} from 'react-markdown';
import remarkGfm from 'remark-gfm';
import titelbloecke, { TITELPLATZ } from './markdownTitelbloecke';
import fundstellenMarkieren from './markdownFundstellen';
import { suchphrasen } from './volltextFundstellen';
import './Markdown.css';

type Variante = 'kompakt' | 'dokument';

interface Props {
  /** Markdown-Quelltext. */
  children: string;
  /**
   * `dokument` (Default): großzügige Typografie für die Lagebericht-Anzeige.
   * `kompakt`: gedämpfte Block-Margins für ETB-Tabellenzellen.
   */
  variante?: Variante;
  /**
   * Ebene der nächsten Überschrift über dem Text (Seitentitel = 1, Paneel = 2, …). Pflicht,
   * weil nur der Einbauort sie kennt — siehe {@link zielEbene}.
   */
  unterEbene: UnterEbene;
  /**
   * Abschnittstitel des Einbauorts. Er steht im selben Titelblock wie der erste Block des Textes
   * (`markdownTitelbloecke.ts`), damit er im Druck nicht allein am Seitenende bleibt (LFH-1008).
   */
  titel?: ReactNode;
  /**
   * Begriff der Volltextsuche: seine Fundstellen werden im gerenderten Text markiert (LFH-1056,
   * `markdownFundstellen.ts`). Fehlt er, rendert der Text wie immer, auch im Druck.
   */
  fundstellen?: string;
  /**
   * Renderer für Bilder (`![Alt](pfad)`), nur für Einbauorte, deren Texte Bilder tragen dürfen
   * (die Hilfe, LFH-1128: setzt die gebaute Adresse ein, lädt verzögert). Er bekommt den Pfad aus
   * dem Text, auch einen relativen (`../bilder/…`), und entscheidet selbst, was er lädt. Fehlt er,
   * entsteht kein `<img>`, nur der Alt-Text ({@link BildAlsText}, LLH-2204). Eine stabile
   * Komponente übergeben (Modulebene), sonst baut jeder Render die Komponententabelle neu.
   */
  bild?: ComponentType<JSX.IntrinsicElements['img'] & ExtraProps>;
}

/** Ebene einer Überschrift, die über einem Markdown-Text stehen kann (h1 … h5). */
export type UnterEbene = 1 | 2 | 3 | 4 | 5;

type Ebene = 1 | 2 | 3 | 4 | 5 | 6;

/**
 * Überschriften im Inhalt stehen UNTER der Gliederung der Seite, nie neben ihr: ein
 * `# Lageüberblick` im Text gliedert INNERHALB des Eintrags.
 *
 * Wie tief das ist, weiß nur der EINBAUORT (LFH-621), wie bei `Paneel ueberschrift` und
 * `Augenbraue als`. `unterEbene` nennt die Ebene der nächsten Überschrift über dem Text, `#` wird
 * die Stufe darunter, `##` die nächste usw. Kein fester Versatz, sonst fielen `###` und tiefer
 * auch dort auf `h6` zusammen, wo nur der Seitentitel darübersteht. `h6` ist der Boden; ARIA-
 * Stufen über 6 werten Vorleser uneinheitlich aus.
 *
 * Die OPTIK bleibt die der Quellebene: die Klasse `md-h<n>` trägt die ursprüngliche Stufe,
 * `Markdown.css` setzt die Größe daran statt am Tag.
 */
function zielEbene(quelle: Ebene, unterEbene: UnterEbene): Ebene {
  return Math.min(6, quelle + unterEbene) as Ebene;
}

function ueberschrift(quelle: Ebene, unterEbene: UnterEbene) {
  const Tag = `h${zielEbene(quelle, unterEbene)}` as const;
  function Ueberschrift(props: ComponentPropsWithoutRef<'h1'> & { node?: unknown }) {
    // `node` (hast-Knoten von react-markdown) gehört nicht ans DOM.
    const { className, ...rest } = props;
    delete rest.node;
    return <Tag {...rest} className={[`md-h${quelle}`, className].filter(Boolean).join(' ')} />;
  }
  return Ueberschrift;
}

/** Der Titel des Einbauorts für den Platzhalter — über Kontext, damit die Tabellen stabil bleiben. */
const TitelKontext = createContext<ReactNode>(null);

/** Markdown selbst erzeugt keine `div` (kein rohes HTML); hier kommen nur die Titelhüllen an. */
function Block(props: ComponentPropsWithoutRef<'div'> & { node?: unknown }) {
  const titel = useContext(TitelKontext);
  const rest = { ...props };
  delete rest.node;
  if ((rest as Record<string, unknown>)['data-lfh'] === TITELPLATZ) {
    return <div {...rest}>{titel}</div>;
  }
  return <div {...rest} />;
}

/**
 * Linkziele, die ein Nutzertext tragen darf (LLH-2204): `http:`, `https:`, `mailto:`, ein Pfad
 * derselben Herkunft (genau ein führendes `/`; `//host` und `/\host` liest der Browser als fremde
 * Herkunft) und ein Sprung im selben Text (`#…`, Fußnoten von GFM). Alles andere verliert sein
 * Ziel, der Linktext bleibt.
 */
const EXTERNES_ZIEL = /^(?:https?|mailto):/i;
const ERLAUBTES_ZIEL = /^(?:(?:https?|mailto):|\/(?![/\\])|#)/i;

/**
 * URL-Transformation für react-markdown. Links (`href`) nur mit erlaubtem Ziel. Bildpfade
 * (`src`) behalten auch relative Formen (`../bilder/…`), denn sie erreichen nur den `bild`-
 * Renderer des Einbauorts; ohne ihn entsteht gar kein `<img>`. Gefährliche Schemata entschärft
 * dort weiterhin `defaultUrlTransform`.
 */
function sicheresZiel(url: string, key: string): string | undefined {
  if (key === 'href') return ERLAUBTES_ZIEL.test(url) ? url : undefined;
  return defaultUrlTransform(url);
}

/**
 * Link im Text. Ohne erlaubtes Ziel (s. {@link sicheresZiel}) nur sein Text, kein totes `<a>`,
 * das wie ein Link aussähe. Externe Ziele öffnen wie bisher im selben Tab, aber ohne `opener`
 * und ohne Referrer: die fremde Seite erfährt nicht, aus welcher Seite der App sie kam.
 */
function Verweis(props: ComponentPropsWithoutRef<'a'> & ExtraProps) {
  const { href, children, ...rest } = props;
  delete rest.node;
  if (!href) return <span>{children}</span>;
  const extern = EXTERNES_ZIEL.test(href);
  return (
    <a {...rest} href={href} rel={extern ? 'noopener noreferrer' : rest.rel}>
      {children}
    </a>
  );
}

/**
 * Bild ohne Renderer des Einbauorts (LLH-2204): kein `<img>`. Ein Bild aus einem Nutzertext lüde
 * beim Ansehen eine beliebige Adresse, mit der Sitzung (Endpunkt derselben Herkunft) oder als
 * Verfolgung (fremder Server). Es steht nur der Alt-Text da; ohne Alt-Text nichts.
 */
function BildAlsText({ alt }: JSX.IntrinsicElements['img'] & ExtraProps) {
  if (!alt) return null;
  return <span className="md-bild-text">Bild: {alt}</span>;
}

/** Je Einbauebene EINE stabile Komponententabelle — eine neue Tabelle je Render ließe
 *  react-markdown jede Überschrift neu einhängen. */
const KOMPONENTEN = Object.fromEntries(
  ([1, 2, 3, 4, 5] as const).map((unter) => [
    unter,
    {
      h1: ueberschrift(1, unter),
      h2: ueberschrift(2, unter),
      h3: ueberschrift(3, unter),
      h4: ueberschrift(4, unter),
      h5: ueberschrift(5, unter),
      h6: ueberschrift(6, unter),
      div: Block,
      a: Verweis,
      img: BildAlsText,
    } satisfies Components,
  ]),
) as Record<UnterEbene, Components>;

/** Eine Plugin-Liste für alle Aufrufe: ein neues Array je Render stieße den Parse jedes Mal an. */
const REMARK_PLUGINS = [remarkGfm];
type PluggableList = NonNullable<Options['rehypePlugins']>;
const REHYPE_PLUGINS: PluggableList = [titelbloecke];
const REHYPE_PLUGINS_MIT_KOPF: PluggableList = [[titelbloecke, { kopf: true }]];

/**
 * Rendert Markdown sicher als formatiertes HTML.
 *
 * Sicherheit: react-markdown lässt per Default **kein** rohes HTML durch (kein `rehype-raw`).
 * Linkziele filtert {@link sicheresZiel} auf `http:`, `https:`, `mailto:`, Pfade derselben
 * Herkunft und Sprünge im Text; externe Links tragen `rel="noopener noreferrer"`. Bilder lädt
 * nur der `bild`-Renderer eines Einbauorts, sonst steht der Alt-Text da (LLH-2204, Security-
 * Review FE-01: kein Abruf fremder oder eigener Adressen beim bloßen Ansehen eines Eintrags).
 */
function Markdown({
  children,
  variante = 'dokument',
  unterEbene,
  titel,
  fundstellen,
  bild,
}: Props) {
  const mitKopf = titel !== undefined && titel !== null;
  const basis = mitKopf ? REHYPE_PLUGINS_MIT_KOPF : REHYPE_PLUGINS;
  // Je Begriff EINE Liste: eine neue je Render stieße den Parse an (s. `REMARK_PLUGINS`).
  const rehypePlugins = useMemo<PluggableList>(() => {
    const phrasen = fundstellen ? suchphrasen(fundstellen) : [];
    return phrasen.length > 0 ? [...basis, [fundstellenMarkieren, { phrasen }]] : basis;
  }, [basis, fundstellen]);
  // Ohne Bild-Renderer die feste Tabelle der Ebene; mit ihm eine je Renderer (s. `KOMPONENTEN`).
  const komponenten = useMemo<Components>(
    () => (bild ? { ...KOMPONENTEN[unterEbene], img: bild } : KOMPONENTEN[unterEbene]),
    [bild, unterEbene],
  );
  return (
    <div className={`markdown markdown--${variante}`}>
      <TitelKontext.Provider value={titel}>
        <ReactMarkdown
          remarkPlugins={REMARK_PLUGINS}
          rehypePlugins={rehypePlugins}
          components={komponenten}
          urlTransform={sicheresZiel}
        >
          {children}
        </ReactMarkdown>
      </TitelKontext.Provider>
    </div>
  );
}

/** Was von Markdown im bloßen Text bleibt: die Fundstelle und der Alt-Text eines Bilds. */
const TEXT_ELEMENTE = ['mark', 'img'];
const KEIN_PLUGIN: PluggableList = [];

/**
 * Derselbe Text ohne Gliederung und ohne Zeichen, als Fließtext ohne Blöcke: für die geschlossene Zeile
 * eines gegliederten Eintrags, die selbst eine Taste ist. Zwischen den Blöcken bleibt der Umbruch.
 */
export const MarkdownText = memo(function MarkdownText({
  children,
  fundstellen,
}: Pick<Props, 'children' | 'fundstellen'>) {
  const rehypePlugins = useMemo<PluggableList>(() => {
    const phrasen = fundstellen ? suchphrasen(fundstellen) : [];
    return phrasen.length > 0 ? [[fundstellenMarkieren, { phrasen }]] : KEIN_PLUGIN;
  }, [fundstellen]);
  return (
    <ReactMarkdown
      remarkPlugins={REMARK_PLUGINS}
      rehypePlugins={rehypePlugins}
      components={KOMPONENTEN[1]}
      allowedElements={TEXT_ELEMENTE}
      unwrapDisallowed
    >
      {children}
    </ReactMarkdown>
  );
});

/**
 * Gemerkt (LFH-947): alle Eigenschaften sind Werte, ein Rerender des Aufrufers mit demselben
 * Text parst nicht neu. Die Zeitachse rendert hunderte davon. Ausnahme ist `titel`, ein
 * Element; das reichen nur die Lesefassungen der Vorlagendokumente und der Einsatzbericht herein,
 * nicht die Zeitachse. `bild` ist eine Komponente auf Modulebene (nur die Hilfe), also stabil.
 */
export default memo(Markdown);
