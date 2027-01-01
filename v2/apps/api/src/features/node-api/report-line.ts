import { phpTime } from '@panel/legacy';
import { turns } from '../../load/turns.ts';
import type { RawReply } from '../../routing/raw.ts';
import type { Services } from '../../services.ts';
import { nobody } from './answer.ts';

/**
 * How long after the first one a report with the same bytes is the same report. A node that hears nothing for 5 seconds
 * sends it again, up to three times and after a pause of up to 2 seconds, so the last one comes at most 21 seconds after
 * the first. The next report can have the same bytes by chance, and it counts, also when a node reports every 30
 * seconds. The table keeps whole seconds, so they are compared here as well: 26 seconds later it is always another one.
 */
const sameForSeconds = 25;

export const isSameReport = (first: Date, again: Date): boolean =>
  Math.abs(phpTime(again) - phpTime(first)) <= sameForSeconds;

/** Nobody waits for the answer to a report any more, so it was not booked: the node sends it again. */
export class NobodyWaits extends Error {
  override readonly name = 'NobodyWaits';
}

/** A report that waits for its turn or is being booked. */
interface UnderWay {
  readonly arrived: Date;
  /** Everybody who waits for its answer: the node, once for each time that it sent the report. */
  readonly requests: Request[];
  /** Undefined when it was not booked. */
  readonly answer: Promise<RawReply | undefined>;
}

/** What a report has to know about when it is booked. */
export interface Booking {
  /** When it arrived for the first time. */
  readonly arrived: Date;
  /** Whether somebody still waits for the answer. */
  readonly isAwaited: () => boolean;
}

/**
 * The reports that nodes have sent and that have no answer yet. Two are booked at a time, in the order in which they
 * came, and the others wait without a connection to the database: nodes tend to report in the same second, and
 * everybody else needs the panel too.
 *
 * When a report is sent again before it has its answer, it is not booked again, but gets the same answer. Its place in
 * the line is that of the first one. If that one failed, the next one takes its place.
 */
class ReportLine {
  readonly #takeTurn = turns(2);
  readonly #underWay = new Map<string, UnderWay>();

  /** `name` is the same for reports that are the same. */
  async take(
    name: string,
    { arrived, request }: { readonly arrived: Date; readonly request: Request },
    book: (booking: Booking) => Promise<RawReply>,
  ): Promise<RawReply> {
    for (;;) {
      const same = this.#underWay.get(name);
      if (!same || !isSameReport(same.arrived, arrived)) return this.#begin(name, arrived, request, book);
      same.requests.push(request);
      const answer = await same.answer;
      if (answer) return answer;
    }
  }

  #begin(
    name: string,
    arrived: Date,
    request: Request,
    book: (booking: Booking) => Promise<RawReply>,
  ): Promise<RawReply> {
    const requests = [request];
    const isAwaited = (): boolean => requests.some(({ signal }) => !signal.aborted);
    const booked = this.#takeTurn(async () => {
      try {
        return isAwaited() ? await book({ arrived, isAwaited }) : nobody;
      } catch (error) {
        if (error instanceof NobodyWaits) return nobody;
        throw error;
      } finally {
        // before anybody hears what came of it, so that somebody else can begin
        if (this.#underWay.get(name) === mine) this.#underWay.delete(name);
      }
    });
    const mine: UnderWay = {
      arrived,
      requests,
      answer: booked.then(
        (answer) => (answer === nobody ? undefined : answer),
        () => undefined,
      ),
    };
    this.#underWay.set(name, mine);
    return booked;
  }
}

const lines = new WeakMap<Services, ReportLine>();

/** The line of this program. */
export function reportLine(services: Services): ReportLine {
  const line = lines.get(services) ?? new ReportLine();
  lines.set(services, line);
  return line;
}
