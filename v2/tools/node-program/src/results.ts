import { z } from 'zod';

/** What has to hold besides what every node has to do, in the order in which it is printed. */
export const points = {
  refused: 'customers who may not connect get through no node',
  devices: 'with more devices than allowed a customer is let in nowhere, and one with as many as allowed stays',
  customerSpeed: 'the limit of speed of a customer holds',
  nodeSpeed: 'the limit of speed of a node holds',
  books: 'what the panel booked for each customer is what the nodes reported, times the rate',
  hours: 'the log of hours has the same traffic',
  quiet: 'when nothing changes, every answer is 304',
  followed: 'every node knows a change within one cycle',
  banned: 'a customer who is banned is let in no more',
  added: 'a customer who is added is let in',
  letIn: 'customers who were refused are let in once they may connect',
  port: 'a node whose port changes listens on the new one only',
  settings: 'nodes whose key or path changes work with the new one',
  away: 'the nodes go on without the panel',
  kept: 'after the panel was away nothing is lost and nothing counts twice',
  probes: 'nodes that measure connections report them',
  log: 'the log of XrayR has no line about a failure with the panel, but for the time when it was away',
} as const;
export type PointName = keyof typeof points;
export const pointNames = Object.keys(points).filter((name): name is PointName => name in points);

const nodeResult = z.object({ ok: z.boolean(), said: z.string() });
const pointResult = z.object({ ok: z.boolean(), said: z.string() });

/** What one half of the run found out, as it is handed to the comparison. */
export const results = z.object({
  /** Why it ended before its end, if it did. */
  stopped: z.string().optional(),
  nodes: z.record(z.string(), nodeResult),
  points: z.partialRecord(z.enum(pointNames), pointResult),
  /** The first and the last answer to each question of each node. */
  answers: z.record(z.string(), z.string()),
  /** What XrayR said about the kinds that it does not manage. */
  unsupported: z.record(z.string(), z.string()),
  /** What is worth knowing and is no failure. */
  notes: z.array(z.string()),
});
export type Results = z.infer<typeof results>;
