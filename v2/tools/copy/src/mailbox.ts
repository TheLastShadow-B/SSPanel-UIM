import { setTimeout as wait } from 'node:timers/promises';
import { z } from 'zod';

export interface Mail {
  readonly id: string;
  readonly from: string;
  readonly to: readonly string[];
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  /** Every web address in it, each once, in the order they appear. */
  readonly links: readonly string[];
}

const person = z.object({ Address: z.string() });
const people = z.array(person).nullish();
const list = z.object({ messages: z.array(z.object({ ID: z.string(), To: people, Cc: people, Bcc: people })) });
const message = z.object({
  ID: z.string(),
  From: person.nullish(),
  To: people,
  Subject: z.string(),
  Text: z.string(),
  HTML: z.string(),
});

const plain = (html: string): string =>
  html
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');

export function linksOf(html: string, text: string): string[] {
  const fromHtml = [...html.matchAll(/\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map(([, a, b]) => plain(a ?? b ?? ''));
  // a full stop or a bracket after an address belongs to the sentence
  const fromText = [...text.matchAll(/https?:\/\/[^\s<>"']+/g)].map(([address]) =>
    address.replace(/[.,;:!?)\]]+$/, ''),
  );
  return [...new Set([...fromHtml, ...fromText].filter((address) => /^https?:\/\//.test(address)))];
}

/** The mailbox of the copy, which keeps every mail that the panel sends and passes none on. */
export class Mailbox {
  readonly #address: string;

  constructor(address: string) {
    this.#address = address;
  }

  async #ask(path: string, init: RequestInit = {}): Promise<Response> {
    const response = await fetch(new URL(path, this.#address), { ...init, signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`the mailbox answered ${response.status}`);
    return response;
  }

  /** Waits for a mail to this address and reads it: the newest one, if there are several. */
  async waitFor(address: string, { seconds = 10 }: { readonly seconds?: number } = {}): Promise<Mail> {
    const wanted = address.toLowerCase();
    for (let left = seconds * 10; ; left--) {
      const { messages } = list.parse(await (await this.#ask('/api/v1/messages?limit=500')).json());
      const found = messages.find(({ To, Cc, Bcc }) =>
        [To, Cc, Bcc].some((all) => all?.some(({ Address }) => Address.toLowerCase() === wanted)),
      );
      if (found) return this.#read(found.ID);
      if (left <= 0)
        throw new Error(`no mail to ${address} after ${seconds} seconds; the box holds ${messages.length}`);
      await wait(100);
    }
  }

  async #read(id: string): Promise<Mail> {
    const { From, To, Subject, Text, HTML } = message.parse(await (await this.#ask(`/api/v1/message/${id}`)).json());
    return {
      id,
      from: From?.Address ?? '',
      to: (To ?? []).map(({ Address }) => Address),
      subject: Subject,
      text: Text,
      html: HTML,
      links: linksOf(HTML, Text),
    };
  }

  async count(): Promise<number> {
    const { messages } = list.parse(await (await this.#ask('/api/v1/messages?limit=500')).json());
    return messages.length;
  }

  async empty(): Promise<void> {
    await this.#ask('/api/v1/messages', { method: 'DELETE' });
  }
}
