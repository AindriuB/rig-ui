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

type Fixture = Named & { states: Named[]; groups?: Named[] };
const read = <T>(folder: string) =>
  files(join(root, folder)).map((file) => JSON.parse(readFileSync(file, 'utf8')) as T);
// A map fixture holds one workflow name, with the states of each of its versions.
const maps = read<Named & { versions: { states: Named[] }[] }>('fixtures/maps').map(
  ({ name, versions }): Fixture => ({ name, states: versions.flatMap((v) => v.states) }),
);
const workflows = [...read<Fixture>('fixtures/workflows'), ...maps];
const names = new Set(
  workflows.flatMap((w) => [w, ...w.states, ...(w.groups ?? [])].map((n) => n.name)),
);
// Words such as "open" are ordinary English, so reader text fails only for these.
const groups = new Set(workflows.flatMap((w) => (w.groups ?? []).map((g) => g.name)));
const readerNames = new Set([...names].filter((name) => /[_-]/.test(name) || groups.has(name)));

interface Word {
  value: string;
  /** `reader` is JSX text or a fixed part of a template literal with substitutions. */
  kind: 'literal' | 'reader' | 'key';
}

const isKey = (node: ts.Identifier) =>
  (ts.isPropertyAssignment(node.parent) ||
    ts.isShorthandPropertyAssignment(node.parent) ||
    ts.isPropertyAccessExpression(node.parent)) &&
  node.parent.name === node;

/** Variables of the file that are passed as `className={name}`. */
function classVariables(source: ts.SourceFile) {
  const found = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isJsxAttribute(node) && node.name.getText() === 'className') {
      const value = node.initializer;
      if (value && ts.isJsxExpression(value) && value.expression) {
        if (ts.isIdentifier(value.expression)) found.add(value.expression.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Every string literal, JSX text, object key, property access and CSS class in a source file. */
function words(file: string, text: string): Word[] {
  if (file.endsWith('.css')) {
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '');
    const strings = [...code.matchAll(/(["'])(.*?)\1/g)].map((m) => m[2]);
    const classes = [...code.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1]);
    return [...strings, ...classes].map((value) => ({ value, kind: 'literal' }));
  }
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const classLists = classVariables(source);
  const found: Word[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateLiteralToken(node)) {
      const value = node.text.trim();
      // Split too, so one class in a longer className is still seen.
      let parent: ts.Node | undefined = node.parent;
      while (parent && !ts.isJsxAttribute(parent)) parent = parent.parent;
      const isClass =
        parent?.name.getText() === 'className' ||
        (ts.isVariableDeclaration(node.parent) && classLists.has(node.parent.name.getText()));
      const kind: Word['kind'] = isClass || ts.isStringLiteralLike(node) ? 'literal' : 'reader';
      found.push(...(isClass ? value.split(/\s+/) : [value]).map((v) => ({ value: v, kind })));
    } else if (ts.isIdentifier(node) && isKey(node)) {
      found.push({ value: node.text, kind: 'key' });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const inText = (text: string) =>
  [...readerNames].filter((n) => new RegExp(`(?<![\\w-])${escaped(n)}(?![\\w-])`).test(text));

// Keys and properties are held to `readerNames` too: plain words such as `open` are members of
// HQ's own types, so `{planned: 0}` stays unseen.
const named = (file: string, text: string) =>
  words(file, text).flatMap(({ value, kind }) => {
    if (kind === 'reader') return inText(value);
    return (kind === 'key' ? readerNames : names).has(value) ? [value] : [];
  });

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

  it('finds a reader name as a whole word inside longer reader text', () => {
    const tsx = `const a = <p>Waiting in pr_open for {n} days</p>;
      const b = \`\${n} tasks in ci_green\`;
      const c = <p>Still open, not pr_opened or re-pr_open</p>;`;
    expect(named('sample.tsx', tsx)).toEqual(['pr_open', 'ci_green']);
  });

  it('finds names planted from the map fixtures', () => {
    const tsx = `const a = 'revising';
      const b = <p>Waiting in rework-bay today</p>;
      const c = 'grant-review';`;
    expect(named('sample.tsx', tsx)).toEqual(['revising', 'rework-bay', 'grant-review']);
  });

  it('finds a reader name used as an object key or property', () => {
    const tsx = `const a = { pr_open: 0, planned: 0 };
      const b = counts.ci_green + counts.open;
      const c = { design_review };`;
    expect(named('sample.ts', tsx)).toEqual(['pr_open', 'ci_green', 'design_review']);
  });

  it('reads a className variable of the same file as a class list', () => {
    const tsx = `const cls = 'ring merged';
      const other = 'ring merged';
      const a = <p className={cls}>{other}</p>;`;
    expect(named('sample.tsx', tsx)).toEqual(['merged']);
  });

  it('names no workflow, state or group', () => {
    const sources = files(root)
      .map((file) => relative(root, file))
      .filter((file) => /\.(ts|tsx|css)$/.test(file))
      .filter((file) => !/\.test\.tsx?$/.test(file) && !file.startsWith('fixtures/'));
    expect(sources).toContain('rings.ts');
    expect(sources).toContain('map/layout.ts');
    const hits = sources.flatMap((file) =>
      named(file, readFileSync(join(root, file), 'utf8')).map((word) => `${file}: ${word}`),
    );
    expect(hits).toEqual([]);
  });
});
