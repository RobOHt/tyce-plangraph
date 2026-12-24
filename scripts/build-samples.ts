/** Saves what the reader finds in the sample sets, so the page can open them at once. */
import { writeFileSync } from 'node:fs';
import { pack, readSet } from './read-set';

const dir = new URL('../public/sets/', import.meta.url).pathname;
for (const id of ['fema-p-1100-2b', 'living-light']) {
  const json = pack(await readSet(`${dir}${id}.pdf`));
  writeFileSync(`${dir}${id}.json`, json);
  console.log(id, `${(json.length / 1024).toFixed(0)} KB`);
}
process.exit(0);
