import { beforeAll, expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { Kennung } from './Kennung';

beforeAll(() => applyLebenslinieCss('Kennung'));

test('eine Kennung steht ganz da: fester Schriftschnitt, kein Umbruch, kein Schrumpfen', () => {
  const lang = 'Florian Musterstadt 46/83-1';
  render(
    <LebenslinieWurzel>
      <Kennung>{lang}</Kennung>
    </LebenslinieWurzel>,
  );
  const s = getComputedStyle(screen.getByText(lang));
  expect(s.whiteSpace).toBe('nowrap');
  expect(s.flexShrink).toBe('0');
  expect(s.textOverflow).not.toBe('ellipsis');
  expect(s.fontFamily).toContain('JetBrains Mono');
});
