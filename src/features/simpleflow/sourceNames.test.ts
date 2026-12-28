/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

// Rings come only from the definition, so page source must not name a workflow, state or group.
const root = join(process.cwd(), 'src/features/simpleflow');

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );

interface Named {
  name: string;
}

const workflows = files(join(root, 'fixtures/workflows')).map(
  (file) => JSON.parse(readFileSync(file, 'utf8')) as Named & { states: Named[]; groups?: Named[] },
);
const names = new Set(
  workflows.flatMap((w) => [w, ...w.states, ...(w.groups ?? [])].map((n) => n.name)),
);
// Words such as "open" are ordinary English, so reader text fails only for these.
const groups = new Set(workflows.flatMap((w) => (w.groups ?? []).map((g) => g.name)));
const readerNames = new Set([...names].filter((name) => /[_-]/.test(name) || groups.has(name)));

interface Word {
  value: string;
  /** JSX text or a fixed part of a template literal with substitutions. */
  reader: boolean;
}

/** Every string literal, JSX text and CSS class in a source file. */
function words(file: string, text: string): Word[] {
  if (file.endsWith('.css')) {
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '');
    const strings = [...code.matchAll(/(["'])(.*?)\1/g)].map((m) => m[2]);
    const classes = [...code.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1]);
    return [...strings, ...classes].map((value) => ({ value, reader: false }));
  }
  const found: Word[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateLiteralToken(node)) {
      const value = node.text.trim();
      // Split too, so one class in a longer className is still seen.
      let parent: ts.Node | undefined = node.parent;
      while (parent && !ts.isJsxAttribute(parent)) parent = parent.parent;
      const isClass = parent?.name.getText() === 'className';
      const reader = !isClass && !ts.isStringLiteralLike(node);
      found.push(...(isClass ? value.split(/\s+/) : [value]).map((v) => ({ value: v, reader })));
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  return found;
}

const named = (file: string, text: string) =>
  words(file, text)
    .filter(({ value, reader }) => (reader ? readerNames : names).has(value))
    .map(({ value }) => value);

describe('simple flow source', () => {
  it('finds names planted in a sample', () => {
    const tsx = `// 'ready'
      const a = 'planned';
      const b = <p className={\`ring merged\`}> Authoring </p>;
      const c = \`kit-loop\`;
      const d = 'not planned yet';
      const e = <p>open</p>;
      const f = <p>{n} changes</p>;
      const g = \`\${n} open\`;
      const h = <p>kit-loop</p>;
      const i = \`\${n} Authoring\`;
      const j = <p className={\`ring \${n} changes\`} />;`;
    expect(named('sample.tsx', tsx)).toEqual([
      'planned',
      'merged',
      'Authoring',
      'kit-loop',
      'kit-loop',
      'Authoring',
      'changes',
    ]);
    const css = `/* .ready */ .ring.verified:hover { content: 'dropped'; margin: 0.5em; }`;
    expect(named('sample.css', css)).toEqual(['dropped', 'verified']);
  });

  it('names no workflow, state or group', () => {
    const sources = files(root)
      .map((file) => relative(root, file))
      .filter((file) => /\.(ts|tsx|css)$/.test(file))
      .filter((file) => !/\.test\.tsx?$/.test(file) && !file.startsWith('fixtures/'));
    expect(sources).toContain('rings.ts');
    const hits = sources.flatMap((file) =>
      named(file, readFileSync(join(root, file), 'utf8')).map((word) => `${file}: ${word}`),
    );
    expect(hits).toEqual([]);
  });
});
