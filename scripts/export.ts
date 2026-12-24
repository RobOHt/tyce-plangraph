/** Writes everything found in a set to a file. Usage: npx vite-node scripts/export.ts set.pdf out.json */
import { writeFileSync } from 'node:fs';
import { pack, readSet } from './read-set';
const [path, out] = process.argv.slice(2);
writeFileSync(out!, pack((await readSet(path!)).graph));
process.exit(0);
