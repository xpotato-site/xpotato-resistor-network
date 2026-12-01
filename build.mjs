import { mkdir, copyFile } from 'node:fs/promises';

const source = new URL('./src/', import.meta.url);
const destination = new URL('./dist/resistor-network/', import.meta.url);
await mkdir(destination, { recursive: true });
for (const name of ['index.html', 'style.css', 'main.mjs', 'model.mjs']) {
  await copyFile(new URL(name, source), new URL(name, destination));
}
