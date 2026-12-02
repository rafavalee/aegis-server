import { mkdir, writeFile } from 'node:fs/promises';

const ref = process.env.REACT_BITS_REF ?? 'main';
const origin = 'https://raw.githubusercontent.com/DavidHDev/react-bits/';
const sources = [
  ['src/ts-default/Backgrounds/Topography/Topography.tsx', 'dashboard/react-bits/Topography.tsx'],
  ['src/ts-default/Backgrounds/Topography/Topography.css', 'dashboard/react-bits/Topography.css'],
  ['src/ts-default/TextAnimations/CountUp/CountUp.tsx', 'dashboard/react-bits/CountUp.tsx'],
  ['LICENSE.md', 'dashboard/public/react-bits-license.txt'],
];
await Promise.all(['dashboard/react-bits', 'dashboard/public'].map(path => mkdir(path, { recursive: true })));
await Promise.all(sources.map(async ([source, target]) => {
  const response = await fetch(`${origin}${encodeURIComponent(ref)}/${source}`, {
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`React Bits: ${source} devolveu HTTP ${response.status}`);
  await writeFile(target, await response.text());
}));
