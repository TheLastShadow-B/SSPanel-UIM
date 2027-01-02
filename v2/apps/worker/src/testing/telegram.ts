import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { text } from 'node:stream/consumers';
import { z } from 'zod';

/** The made-up bot and chat of the tests. */
export const token = '123456789:made-up-token-of-the-tests_AAAAAAAAAAAA';
export const chat = '-1001234567890';

const request = z.strictObject({
  chat_id: z.string(),
  text: z.string().min(1).max(4096),
  link_preview_options: z.strictObject({ is_disabled: z.literal(true) }),
  reply_parameters: z.strictObject({ message_id: z.int(), allow_sending_without_reply: z.literal(true) }).optional(),
});

/** A message as it arrived, and when that was by the clock of the panel. */
export interface Arrived {
  readonly id: number;
  readonly text: string;
  readonly replyTo: number | undefined;
  readonly at: number;
}

/** What the stand-in does with a request. `take` is what Telegram does with a good one. */
export type Behaviour = (answer: {
  readonly message: Omit<Arrived, 'id'>;
  readonly take: () => number;
  readonly response: ServerResponse;
}) => void | Promise<void>;

export const refuse =
  (status: number, description: string, parameters?: { readonly retry_after: number }): Behaviour =>
  ({ response }) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ok: false, error_code: status, description, ...(parameters && { parameters }) }));
  };

const good: Behaviour = ({ take, response }) => {
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ ok: true, result: { message_id: take(), date: 0, chat: { id: -1, type: 'group' } } }));
};

/** Stands in for Telegram. No test ever talks to the real one. */
export class TelegramStandIn {
  readonly arrived: Arrived[] = [];
  /** How many requests there were, taken or not. */
  asked = 0;
  #behaviour: Behaviour = good;
  #next = 1;
  readonly #now: () => number;
  readonly #server = createServer((incoming, response) => {
    void this.#answer(incoming, response);
  });
  url = '';

  constructor(now: () => number) {
    this.#now = now;
  }

  #port = 0;
  /** Is there, for the first time or again. */
  async listen(): Promise<void> {
    this.#server.listen(this.#port, '127.0.0.1');
    await once(this.#server, 'listening');
    const address = this.#server.address();
    this.#port = typeof address === 'object' && address !== null ? address.port : 0;
    this.url = `http://127.0.0.1:${this.#port}`;
  }

  /** Is away: nobody can open a connection to it. */
  async close(): Promise<void> {
    if (!this.#server.listening) return;
    const closed = once(this.#server, 'close');
    this.#server.close();
    this.#server.closeAllConnections();
    await closed;
  }

  /** From now on it does this instead of taking what comes. Without an argument it is as it should be. */
  behave(behaviour: Behaviour = good): void {
    this.#behaviour = behaviour;
  }

  async #answer(incoming: IncomingMessage, response: ServerResponse): Promise<void> {
    this.asked++;
    const body = await text(incoming);
    if (incoming.method !== 'POST' || incoming.url !== `/bot${token}/sendMessage`) {
      await refuse(404, 'Not Found')({ message: { text: '', replyTo: undefined, at: 0 }, take: () => 0, response });
      return;
    }
    const parsed = request.safeParse(JSON.parse(body));
    if (!parsed.success || parsed.data.chat_id !== chat) {
      await refuse(400, 'Bad Request')({ message: { text: '', replyTo: undefined, at: 0 }, take: () => 0, response });
      return;
    }
    const message = { text: parsed.data.text, replyTo: parsed.data.reply_parameters?.message_id, at: this.#now() };
    const take = (): number => {
      const id = this.#next++;
      this.arrived.push({ id, ...message });
      return id;
    };
    await this.#behaviour({ message, take, response });
  }
}
