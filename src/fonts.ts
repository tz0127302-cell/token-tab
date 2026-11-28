import fraunces400 from '@fontsource/fraunces/files/fraunces-latin-400-normal.woff2?url';
import frauncesItalic from '@fontsource/fraunces/files/fraunces-latin-400-italic.woff2?url';
import fraunces600 from '@fontsource/fraunces/files/fraunces-latin-600-normal.woff2?url';
import fraunces700 from '@fontsource/fraunces/files/fraunces-latin-700-normal.woff2?url';
import fraunces700Italic from '@fontsource/fraunces/files/fraunces-latin-700-italic.woff2?url';
import jet400 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2?url';
import jet500 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2?url';

const FACES = [
  { family: 'Fraunces', url: fraunces400, weight: 400, style: 'normal' },
  { family: 'Fraunces', url: frauncesItalic, weight: 400, style: 'italic' },
  { family: 'Fraunces', url: fraunces600, weight: 600, style: 'normal' },
  { family: 'Fraunces', url: fraunces700, weight: 700, style: 'normal' },
  { family: 'Fraunces', url: fraunces700Italic, weight: 700, style: 'italic' },
  { family: 'JetBrains Mono', url: jet400, weight: 400, style: 'normal' },
  { family: 'JetBrains Mono', url: jet500, weight: 500, style: 'normal' },
];

async function toDataUrl(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Font failed to load.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = '';
  const size = 0x8000;
  for (let index = 0; index < bytes.length; index += size) {
    binary += String.fromCharCode(...bytes.subarray(index, index + size));
  }
  return `data:font/woff2;base64,${btoa(binary)}`;
}

let pending: Promise<string> | null = null;

/** Embedded faces so a downloaded SVG matches the on-screen check without a network font. */
export function receiptFontCss(): Promise<string> {
  if (!pending) {
    pending = Promise.all(
      FACES.map(async (face) => {
        const data = await toDataUrl(face.url);
        return `@font-face{font-family:'${face.family}';src:url('${data}') format('woff2');font-weight:${face.weight};font-style:${face.style};font-display:swap;}`;
      }),
    )
      .then((rules) => rules.join(''))
      .catch(() => '');
  }
  return pending;
}
