import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderMitProviders } from '../test/utils';
import GespieltMarke from './GespieltMarke';

describe('GespieltMarke', () => {
  it('nennt die Rolle, die es gespielt hat', () => {
    renderMitProviders(<GespieltMarke rolle="UHS 1" />);
    const marke = screen.getByText('gespielt · UHS 1');
    expect(marke.closest('[data-lfh="gespielt"]')).toHaveAttribute(
      'title',
      'Von der App gespielt: UHS 1',
    );
  });

  it('fehlt bei echten Einträgen', () => {
    renderMitProviders(<GespieltMarke rolle={undefined} />);
    expect(document.querySelector('[data-lfh="gespielt"]')).toBeNull();
  });
});
