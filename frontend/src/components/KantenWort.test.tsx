import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { HandyRahmen } from '../test/HandyRahmen';
import { renderMitProviders } from '../test/utils';
import KantenWort from './KantenWort';

describe('KantenWort', () => {
  it('im bisherigen Rahmen steht nichts, dort sagt es die Kante', () => {
    renderMitProviders(<KantenWort>nicht gespeichert</KantenWort>);
    expect(screen.queryByText('nicht gespeichert')).toBeNull();
  });

  it('im neuen Rahmen steht das Wort mit Zeichen', () => {
    renderMitProviders(
      <HandyRahmen>
        <KantenWort>nicht gespeichert</KantenWort>
      </HandyRahmen>,
    );
    expect(screen.getByText('nicht gespeichert')).toHaveAttribute('data-statt-kante', 'alarm');
  });
});
