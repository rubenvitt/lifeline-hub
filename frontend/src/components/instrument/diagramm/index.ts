/**
 * Diagramm-Baukasten (LLH-2359, ADR-0139): reine Kerne für Zeit, Wert, Pfade, Säulen, Spannen
 * und Ablesung, darüber dünne SVG-Bausteine. Ein Diagramm nimmt `Diagramm` als Rahmen und baut
 * seinen Inhalt aus den Formen und Zeichen; die Geometrie rechnet ein Kern, Vitest pinnt sie.
 */
export { default as Bilanz, type BilanzProps } from './Bilanz';
export {
  bilanzAblesung,
  bilanzAussage,
  bilanzFehler,
  bilanzSaeulen,
  bilanzWert,
  type Bilanzschritt,
  type BilanzTon,
  type Bilanzteil,
} from './bilanzKern';
export { default as Diagramm, ablesungsText, type AblesungInhalt, type Feld } from './Diagramm';
export { default as Legende, type LegendeProps, type LegendenFarbe } from './Legende';
export { ausgeblendetSatz, istAusblendbar, schalteReihe, sichtbareReihen } from './legendeKern';
export { Saeulen, Spannenbalken, Verlaufspfad } from './Formen';
export { default as Wasserfall, type WasserfallProps, type WasserfallZeile } from './Wasserfall';
export {
  Ablesungsband,
  Ablesungslinie,
  Bezugslinie,
  Grundlinie,
  JetztLinie,
  Punktmarke,
  Zeitachse,
  type Achseneintrag,
} from './Zeichen';
export { bandAn, naechsterPunkt, tastenSchritt, zeileAn, type Ableserichtung } from './ablesung';
export { linienPfad, obenRundRechteck, runde, stufenPfad, type Punkt } from './pfade';
export { MINDEST_TEIL, saeulenGeometrie, type Saeule, type Saeulenteil } from './saeulen';
export { spannenGeometrie, type Phase, type Phasenbalken, type Spannenzeile } from './spannen';
export {
  abbruchStrecke,
  phasenAblesung,
  phasenAusStempeln,
  phasenNachStand,
  wasserfallFenster,
  zeilenDauerMs,
  zeilenStand,
  zeilenWert,
  type Abbruch,
  type Stempel,
  type Vorgangszeile,
  type Zeilenstand,
} from './wasserfallKern';
export { wertskala, type Wertskala, type WertskalaOptionen } from './wertskala';
export {
  bandVon,
  fensterBisJuengstem,
  fensterUeber,
  jetztX,
  stundenFenster,
  stundenTicks,
  zeitX,
  type Stundenband,
  type Zeitfenster,
  type Zeittick,
} from './zeitskala';
