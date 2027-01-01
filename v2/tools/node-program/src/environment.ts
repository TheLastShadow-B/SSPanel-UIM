import { resolve } from 'node:path';
import type { DatabaseOptions } from '@panel/db/tools';
import { z } from 'zod';
import { sides } from './sides.ts';

/** What can be broken on purpose between the node and the new panel, to see that the run notices. */
export const faults = ['wrong-key', 'renamed-field', 'new-etag', 'traffic-500'] as const;
export type Fault = (typeof faults)[number];

const schema = z.object({
  NODE_PROGRAM_SIDE: z.enum(sides),
  NODE_PROGRAM_FAULT: z.enum(faults).optional(),
  NODE_PROGRAM_DIR: z.string().min(1),
  NODE_PROGRAM_PANEL: z.string().regex(/^[\w.-]+:\d+$/),
  NODE_PROGRAM_KEY: z.string().min(1),
  NODE_PROGRAM_DB_HOST: z.string().min(1),
  NODE_PROGRAM_DB_USER: z.string().min(1),
  NODE_PROGRAM_DB_PASSWORD: z.string().min(1),
  NODE_PROGRAM_DB_NAME: z.string().min(1),
  NODE_PROGRAM_LAB_V4: z.ipv4(),
  NODE_PROGRAM_NODE_V4: z.ipv4(),
  NODE_PROGRAM_NODE_V6: z.ipv6(),
  NODE_PROGRAM_CLIENT_V4: z.ipv4(),
  NODE_PROGRAM_XRAY_V4: z.ipv4(),
  NODE_PROGRAM_CLIENT_V6: z.ipv6(),
  NODE_PROGRAM_SECOND_V6: z.ipv6(),
});
const read = schema.parse(process.env);
const [panelHost = '', panelPort = ''] = read.NODE_PROGRAM_PANEL.split(':');

/** What run.sh says about this half of the run. Every name of an address is a container of this network. */
export const environment = {
  side: read.NODE_PROGRAM_SIDE,
  fault: read.NODE_PROGRAM_FAULT,
  /** A folder that all containers of this half have in common. */
  folder: read.NODE_PROGRAM_DIR,
  panel: { host: panelHost, port: Number(panelPort) },
  nodeKey: read.NODE_PROGRAM_KEY,
  labAddress: read.NODE_PROGRAM_LAB_V4,
  nodeAddress: read.NODE_PROGRAM_NODE_V4,
  nodeAddressV6: read.NODE_PROGRAM_NODE_V6,
  clientAddress: read.NODE_PROGRAM_CLIENT_V4,
  xrayAddress: read.NODE_PROGRAM_XRAY_V4,
  clientAddressV6: read.NODE_PROGRAM_CLIENT_V6,
  secondAddressV6: read.NODE_PROGRAM_SECOND_V6,
} as const;

export const inFolder = (...path: readonly string[]): string => resolve(environment.folder, ...path);

export const database: DatabaseOptions = {
  server: { host: read.NODE_PROGRAM_DB_HOST, port: 3306 },
  user: read.NODE_PROGRAM_DB_USER,
  password: read.NODE_PROGRAM_DB_PASSWORD,
  name: read.NODE_PROGRAM_DB_NAME,
};
