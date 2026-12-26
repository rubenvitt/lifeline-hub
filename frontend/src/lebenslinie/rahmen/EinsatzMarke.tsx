import './EinsatzMarke.css';

const WORT = { uebung: 'ÜBUNG', kopie: 'Kopie' } as const;

/** Was für ein Einsatz es ist, neben seinem Namen. Kürzt nie. */
export const EinsatzMarke = ({ art }: { art: keyof typeof WORT }) => (
  <span className={`ll-einsatzmarke ll-einsatzmarke-${art}`}>{WORT[art]}</span>
);
