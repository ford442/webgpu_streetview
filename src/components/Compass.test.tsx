// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import Compass from './Compass';

describe('Compass', () => {
  it('sits below the banner stack and inside the safe area', () => {
    const html = renderToStaticMarkup(<Compass heading={0} />);
    expect(html).toContain('var(--sv-banner-h');
    expect(html).toContain('var(--sv-safe-top');
    expect(html).toContain('var(--sv-safe-left');
  });
});
