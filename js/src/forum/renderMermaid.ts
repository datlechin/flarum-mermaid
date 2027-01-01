import type { Mermaid } from 'mermaid';
import buildMermaidConfig from './mermaidConfig';

// Mermaid bakes the palette and the font into each SVG, so the source is kept to draw it again when the colour scheme changes.
const diagrams = new Map<HTMLElement, string>();

// Lets a running redraw stop when a newer colour scheme change overtakes it.
let generation = 0;

export default async function renderMermaidIn(root: ParentNode): Promise<void> {
  const blocks = root.querySelectorAll<HTMLElement>('code.language-mermaid:not([data-mermaid-rendered])');
  if (blocks.length === 0) return;

  forgetDetachedDiagrams();

  const mermaid = await getMermaid();

  for (const block of Array.from(blocks)) {
    block.setAttribute('data-mermaid-rendered', '1');
    await renderBlock(mermaid, block);
  }
}

export function watchColorScheme(): void {
  // Flarum also resolves `auto` and OS changes onto this attribute.
  const observer = new MutationObserver(() => void reconfigure());

  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}

async function reconfigure(): Promise<void> {
  if (!mermaidPromise) return;

  const current = ++generation;

  let mermaid: Mermaid;

  try {
    mermaid = await mermaidPromise;
  } catch {
    return;
  }

  if (current !== generation) return;

  applyConfig(mermaid);

  for (const [wrapper, source] of diagrams) {
    if (current !== generation) return;

    if (!wrapper.isConnected) {
      diagrams.delete(wrapper);
      continue;
    }

    // If it fails, the SVG already on screen stays.
    await draw(mermaid, wrapper, source).catch(() => {});
  }
}

function forgetDetachedDiagrams(): void {
  for (const wrapper of diagrams.keys()) {
    if (!wrapper.isConnected) diagrams.delete(wrapper);
  }
}

async function renderBlock(mermaid: Mermaid, block: HTMLElement): Promise<void> {
  const source = block.textContent ?? '';

  // render() leaves Mermaid's error graphic in <body> for an invalid diagram.
  const valid = await mermaid.parse(source, { suppressErrors: true }).catch(() => false);
  if (!valid) {
    block.setAttribute('data-mermaid-error', '1');
    return;
  }

  const wrapper = document.createElement('div');
  wrapper.className = 'MermaidDiagram';

  try {
    await draw(mermaid, wrapper, source);
  } catch (err) {
    block.setAttribute('data-mermaid-error', '1');
    block.setAttribute('title', err instanceof Error ? err.message : String(err));
    return;
  }

  (block.closest('pre') ?? block).replaceWith(wrapper);
  diagrams.set(wrapper, source);
}

async function draw(mermaid: Mermaid, wrapper: HTMLElement, source: string): Promise<void> {
  const id = `mermaid-${diagramId()}`;

  try {
    const { svg } = await mermaid.render(id, source);
    wrapper.innerHTML = svg;
  } finally {
    // Mermaid's temporary container, which it leaves behind on failure.
    document.getElementById(`d${id}`)?.remove();
  }
}

let mermaidPromise: Promise<Mermaid> | null = null;

function getMermaid(): Promise<Mermaid> {
  if (!mermaidPromise) {
    // Core serves the chunk from the forum's assets. See webpack.config.cjs.
    mermaidPromise = import('mermaid')
      .then(({ default: mermaid }) => initializeMermaid(mermaid))
      .catch((err) => {
        // So the next post to render tries again.
        mermaidPromise = null;
        throw err;
      });
  }

  return mermaidPromise;
}

function initializeMermaid(lib: Mermaid): Mermaid {
  applyConfig(lib);
  return lib;
}

function applyConfig(lib: Mermaid): void {
  try {
    lib.initialize(buildMermaidConfig());
  } catch (err) {
    // Mermaid throws on a colour it can't parse, and a forum can put anything in its custom properties.
    console.error('[datlechin-mermaid] Could not apply the forum palette, using a stock mermaid theme instead.', err);

    lib.initialize(buildMermaidConfig({ stockTheme: true }));
  }
}

let diagramCounter = 0;

function diagramId(): string {
  // Not crypto.randomUUID(), which is missing on forums served over plain HTTP.
  return `${++diagramCounter}`;
}
