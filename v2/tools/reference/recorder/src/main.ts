// Records groups on the reference panel. record.sh starts it, inside a container on the panel's network address:
//   node v2/tools/reference/recorder/src/main.ts <folder of the panel> <where to> <seed> <group>...
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checksum, makeDataset } from '@panel/dataset';
import { inSession, type DatabaseOptions } from '@panel/db/tools';
import { PanelDatabase } from './database.ts';
import { writeFile } from './format.ts';
import { groups } from './groups/index.ts';
import { Panel } from './panel.ts';
import { Recorder } from './record.ts';

const versionsFile = new URL('../../versions.json', import.meta.url);
const size = 'small';
const options: DatabaseOptions = {
  server: { host: '127.0.0.1', port: 3306 },
  name: 'sspanel',
  user: 'root',
  password: 'reference',
};

function readVersions(): Record<string, string> {
  const versions: unknown = JSON.parse(readFileSync(versionsFile, 'utf8'));
  if (typeof versions !== 'object' || versions === null) throw new Error('versions.json holds no versions');
  return Object.fromEntries(Object.entries(versions).map(([name, value]) => [name, String(value)]));
}

const [folder = '', out = '', seedText = '', ...names] = process.argv.slice(2);
if (!/^\d+$/.test(seedText) || names.length === 0) throw new Error('see the first lines of main.ts for how to call it');
const seed = Number(seedText);
const chosen = names.map((name) => {
  const group = groups.find((one) => one.name === name);
  if (!group) throw new Error(`there is no group ${name}; there are ${groups.map((one) => one.name).join(', ')}`);
  return group;
});

const { commit = '', ...versions } = readVersions();
const dataset = makeDataset(seed, size);
const panel = new Panel(folder);
try {
  await inSession(options, async (session) => {
    const database = await PanelDatabase.open(session, options, dataset);
    const recorder = await Recorder.start(panel, database, dataset);
    for (const { name: group, files } of chosen) {
      const origin = { group, commit, seed, size, dataset: checksum(dataset), versions };
      const where = join(out, group);
      rmSync(where, { recursive: true, force: true });
      mkdirSync(where, { recursive: true });
      const start = performance.now();
      let [count, bytes] = [0, 0];
      for (const file of files) {
        const recordings = await recorder.file(file);
        const text = writeFile({ origin, recordings });
        writeFileSync(join(where, `${file.name}.txt`), text);
        count += recordings.length;
        bytes += Buffer.byteLength(text);
      }
      await recorder.finish();
      const seconds = ((performance.now() - start) / 1000).toFixed(1);
      console.log(`${group}: ${count} recordings, ${Math.ceil(bytes / 1024)} KB, in ${seconds} s`);
    }
  });
} finally {
  panel.close();
}
