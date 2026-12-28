/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { stateColour } from '../../theme';

const css = (path: string) => readFileSync(join(process.cwd(), 'src', path), 'utf8');

function luminance(hex: string) {
  return [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
}

// The shared chip's tinted background leaves some state colours under 4.5:1 in the light theme.
test.each(['dark', 'light'] as const)('state chips on Tasks are readable in %s', (theme) => {
  const token = /\.sf \.ui-chip \{\s*background: var\((--[\w-]+)\);/.exec(
    css('features/simpleflow/tasks.css'),
  )?.[1];
  const block = css('theme/app.css').split(`html[data-theme='${theme}']:root {`)[1]!;
  const background = new RegExp(`${token}: (#[0-9a-f]{6});`).exec(block.split('}')[0]!)?.[1];
  expect(background, 'the chip background on Tasks').toBeDefined();

  const states = ['planned', 'implementing', 'reviewed', 'verified', 'merged', 'a', 'b', 'c', 'd'];
  for (const state of states) {
    const [light, dark] = [stateColour(state, theme), background!]
      .map(luminance)
      .sort((a, b) => b - a) as [number, number];
    expect((light + 0.05) / (dark + 0.05), state).toBeGreaterThanOrEqual(4.5);
  }
});
