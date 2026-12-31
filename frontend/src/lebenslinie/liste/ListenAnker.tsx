import { Component, createRef, type ReactNode } from 'react';
import { abonniereRahmenOben, readRahmenOben } from '../../components/rahmenOben';
import type { Zielen } from './zielen';

interface ListenAnkerProps {
  zielen: Zielen;
  isZielend: boolean;
  /** Ändert sie sich, zeigt die Liste etwas anderes: Dann gibt es nichts festzuhalten. */
  ansicht: string;
  children: ReactNode;
}

interface Anker {
  element: Element;
  /** Findet sie wieder, wenn sie in einer anderen Gruppe neu gebaut wurde. */
  id: string | null;
  oben: number;
  /** Beim Zielen je Zeile ihre Höhe. */
  hoehen: ReadonlyMap<HTMLElement, number> | null;
}

/** „Ältere laden“ rückt mit den neuen Zeilen nach unten: Wer sie drückt, will sie dort sehen, wo es stand. */
const isNachladen = (element: Element) => element.closest('.ll-listenseite-unten') !== null;

/**
 * Hält fest, was unter dem Finger steht: Kommt darüber etwas dazu, rollt die Seite um dieselbe Höhe
 * mit. Reicht ihr Weg nicht, bekommt die Liste so lange Platz am Rand. Keine Zeile wird beim Zielen
 * niedriger, sonst rückten die darunter hoch. Auch die Alarmzeile des Rahmens zählt: Sie kommt gerade
 * dann, wenn eine Sofortmeldung eintrifft.
 *
 * Eine Klasse, weil nur `getSnapshotBeforeUpdate` das Bild davor misst. `overflow-anchor` kennt nicht
 * jeder Browser, und ganz oben hält es nichts fest.
 */
export class ListenAnker extends Component<ListenAnkerProps> {
  private readonly liste = createRef<HTMLDivElement>();
  private readonly oben = createRef<HTMLDivElement>();
  private readonly unten = createRef<HTMLDivElement>();
  private gesperrt: HTMLElement[] = [];

  private findAnker(): Element | null {
    const liste = this.liste.current;
    if (!liste || liste.closest('[inert]')) return null;
    const { zielen, isZielend } = this.props;
    const stelle = zielen.getStelle();
    if (stelle && liste.contains(stelle) && !isNachladen(stelle)) return stelle;
    const kante = readRahmenOben();
    // Ohne Hand auf der Liste wächst sie sichtbar, solange ihr Anfang im Bild ist.
    const isAnders = !isZielend || zielen.hasFinger();
    if (isAnders && liste.getBoundingClientRect().top >= kante) return null;
    const aktiv = document.activeElement;
    if (isZielend && aktiv && liste.contains(aktiv) && !isNachladen(aktiv))
      return aktiv.closest('li') ?? aktiv;
    return (
      [...liste.querySelectorAll('.ll-zeilen-liste > li')].find(
        (li) => li.getBoundingClientRect().bottom > kante,
      ) ?? null
    );
  }

  /**
   * Wo der Inhalt der Seite beginnt. Rollen ändert es nicht, nur was der Rahmen darüber zeigt. Nicht die
   * Liste selbst: Was in der Seite über ihr aufklappt, etwa „Filter“, soll zu sehen sein.
   */
  private beginn = 0;
  private readBeginn = () => {
    const liste = this.liste.current!;
    return (
      (liste.closest('.ll-seite-inhalt') ?? liste).getBoundingClientRect().top + window.scrollY
    );
  };

  private readonly onRahmen = () => {
    if (!this.liste.current) return;
    const um = this.readBeginn() - this.beginn;
    this.beginn += um;
    if (Math.abs(um) < 0.5) return;
    const element = this.findAnker();
    if (element) this.hold(element, element.getBoundingClientRect().top - um, this.props.isZielend);
  };

  /**
   * Meldet, was im Rahmen über der Seite kommt, geht oder umbricht. Eine ganze Zeile, etwa „Offline“, meldet der
   * Baum noch vor dem nächsten Bild: Danach läge die Maus neben der Liste, und nichts hielte sie mehr.
   * Den Rest meldet die Höhe der Seite, ein Bild später wie `rahmenOben.ts`.
   */
  private observeRahmen(): () => void {
    const baum = new MutationObserver(this.onRahmen);
    for (let e = this.liste.current!.parentElement; e; e = e.parentElement)
      baum.observe(e, { childList: true });
    let bild = 0;
    const hoehe = new ResizeObserver(() => {
      cancelAnimationFrame(bild);
      bild = requestAnimationFrame(this.onRahmen);
    });
    hoehe.observe(document.body);
    const abmelden = abonniereRahmenOben(this.onRahmen);
    return () => {
      baum.disconnect();
      hoehe.disconnect();
      cancelAnimationFrame(bild);
      abmelden();
    };
  }

  private abmelden: (() => void)[] = [];
  override componentDidMount() {
    this.beginn = this.readBeginn();
    this.abmelden = [this.props.zielen.start(() => this.liste.current), this.observeRahmen()];
  }
  override componentWillUnmount() {
    for (const melde of this.abmelden) melde();
  }

  override getSnapshotBeforeUpdate(vorher: ListenAnkerProps): Anker | null {
    if (vorher.ansicht !== this.props.ansicht) return null;
    // Was der Rahmen noch nicht gemeldet hat, wäre sonst verschluckt: `componentDidUpdate` liest den
    // neuen Beginn.
    this.onRahmen();
    const element = this.findAnker();
    if (!element) return null;
    const zeilen = this.liste.current!.querySelectorAll<HTMLElement>('.ll-zeilen-liste > li');
    return {
      element,
      id: element.querySelector('.ll-zeilen-zeile')?.id || null,
      oben: element.getBoundingClientRect().top,
      hoehen: this.props.isZielend
        ? new Map([...zeilen].map((li) => [li, li.getBoundingClientRect().height]))
        : null,
    };
  }

  override componentDidUpdate(vorher: ListenAnkerProps, _: unknown, anker: Anker | null) {
    const { zielen, isZielend, ansicht } = this.props;
    if (!isZielend || vorher.ansicht !== ansicht) this.release();
    if (anker) {
      for (const [li, hoehe] of anker.hoehen ?? []) {
        if (!isZielend || !li.isConnected || li.getBoundingClientRect().height >= hoehe - 0.5)
          continue;
        li.style.minHeight = `${hoehe}px`;
        this.gesperrt.push(li);
      }
      const element = anker.element.isConnected
        ? anker.element
        : anker.id && document.getElementById(anker.id)?.closest('li');
      if (element) this.hold(element, anker.oben, isZielend);
    }
    this.beginn = this.readBeginn();
    zielen.check();
  }

  private hold(element: Element, oben: number, hasPlatz: boolean) {
    const weg = () => element.getBoundingClientRect().top - oben;
    if (Math.abs(weg()) < 0.5) return;
    this.props.zielen.rolle(weg());
    const rest = weg();
    if (!hasPlatz || Math.abs(rest) < 0.5) return;
    if (rest < 0) {
      this.addPlatz(this.oben, -rest);
      return;
    }
    // Eine Seite, kürzer als der Schirm, rollt erst, wenn sie ihn füllt: Erst reichlich, dann das
    // Übrige wieder weg.
    const vorher = this.unten.current!.offsetHeight;
    this.addPlatz(this.unten, rest + window.innerHeight);
    this.props.zielen.rolle(weg());
    const { scrollHeight, clientHeight } = document.documentElement;
    const uebrig = Math.floor(scrollHeight - clientHeight - window.scrollY);
    this.addPlatz(this.unten, -Math.min(uebrig, this.unten.current!.offsetHeight - vorher));
  }

  private addPlatz(wo: typeof this.oben, um: number) {
    wo.current!.style.height = `${wo.current!.offsetHeight + um}px`;
  }

  private release() {
    for (const li of this.gesperrt) li.style.minHeight = '';
    this.gesperrt = [];
    for (const platz of [this.oben, this.unten]) platz.current!.style.height = '';
  }

  override render() {
    return (
      <div ref={this.liste} className="ll-listenseite-liste">
        <div ref={this.oben} />
        {this.props.children}
        <div ref={this.unten} />
      </div>
    );
  }
}
