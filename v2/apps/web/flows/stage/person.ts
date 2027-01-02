import type { Browser, BrowserContext, Page, Request } from 'playwright';
import { patienceMs } from '../../tools/steps.ts';
import { expect } from './expect.ts';
import type { Size } from './flow.ts';
import { hearAll, isOfTheStage } from './steps.ts';
import type { World } from './world.ts';

/** Moves the clock of the browser along with that of the panel. Timers keep running as they do for everybody. */
const shiftTime = (ahead: number): string => `(() => {
  const key = Symbol.for('ahead');
  const shifted = key in globalThis;
  globalThis[key] = ${ahead};
  if (shifted) return;
  const Real = Date;
  globalThis.Date = class Date extends Real {
    constructor(...given) {
      if (given.length === 0) super(Real.now() + globalThis[key]);
      else super(...given);
    }
    static now() {
      return Real.now() + globalThis[key];
    }
  };
})()`;

/** Lets the page remember which answers it is reading at the moment. */
const remembersWhatItReads = `(() => {
  const reading = (globalThis[Symbol.for('reading')] = new Set());
  const { text } = Response.prototype;
  Response.prototype.text = function () {
    const whole = text.call(this);
    const isOver = () => reading.delete(whole);
    reading.add(whole);
    whole.then(isOver, isOver);
    return whole;
  };
})()`;

/**
 * Waits until the page has read the answers that are there, and has drawn what is in them. That takes it one timer, and
 * may make it ask for more.
 */
const hasRead = `(async () => {
  await Promise.allSettled(globalThis[Symbol.for('reading')] ?? []);
  await new Promise((done) => setTimeout(() => setTimeout(done)));
})()`;

/** How a line begins that the browser writes itself, for every answer that is a refusal. No page can keep it from that. */
const ownLine = 'Failed to load resource: ';

/** Nobody is signed in, and that is how a page finds out. */
const always = '401 GET /api/v1/session';

let people = 0;

/** Somebody with a browser of their own, which keeps its cookies, and an address of their own. */
export class Person {
  /** A network of its own, so that the limits of one person are nobody else's. */
  readonly address = `2001:db8:0:${(++people).toString(16)}::1`;
  readonly browser: BrowserContext;
  readonly #world: World;
  /** Everything that must not be written, asked for or kept anywhere: the passwords of this flow. */
  readonly #secrets: ReadonlySet<string>;
  readonly #requests: Request[] = [];
  readonly #underWay = new Set<Request>();
  /** How many questions to the panel, and ends of them, the browser has told of. */
  #told = 0;
  readonly #problems: string[] = [];
  readonly #refused: { readonly what: string; readonly url: string }[] = [];
  readonly #lines: { readonly text: string; readonly url: string }[] = [];
  readonly #expected = new Set<string>([always]);

  private constructor(world: World, browser: BrowserContext, secrets: ReadonlySet<string>) {
    this.#world = world;
    this.browser = browser;
    this.#secrets = secrets;
  }

  static async arrive(chromium: Browser, world: World, size: Size, secrets: ReadonlySet<string>): Promise<Person> {
    const { width, height, isPhone } = size;
    const context = await chromium.newContext({
      baseURL: world.address,
      viewport: { width, height },
      isMobile: isPhone,
      hasTouch: isPhone,
      locale: 'zh-CN',
    });
    context.setDefaultTimeout(patienceMs);
    const person = new Person(world, context, secrets);
    await context.setExtraHTTPHeaders({ 'x-forwarded-for': person.address });
    await context.addInitScript(shiftTime(world.ahead()));
    await context.addInitScript(remembersWhatItReads);
    await context.addInitScript(`document.addEventListener('securitypolicyviolation', (event) => {
      console.error('the security policy forbids it:', event.violatedDirective, event.blockedURI);
    })`);
    context.on('page', (page) => {
      person.#watch(page);
    });
    return person;
  }

  /** The addresses and methods that this browser asked for so far, such as "POST /api/v1/session". */
  get requests(): readonly string[] {
    return this.#requests.map(nameOf);
  }

  /** A new tab with this page, which is there as soon as its own files are. */
  async open(path: string): Promise<Page> {
    const page = await this.browser.newPage();
    await page.goto(path);
    return page;
  }

  /**
   * Waits until every file that was asked for is there, and one with each of these names among them. For a flow that
   * takes the server away: what a page still loads at that moment would be missing by chance.
   */
  async hasFiles(...names: readonly string[]): Promise<void> {
    const missing = async (): Promise<string[]> => {
      // a page asks for a font only when it draws the first letter of it, which can be after the letter is found there
      const pages = this.browser.pages();
      await Promise.all(pages.map((page) => page.evaluate('document.fonts.ready.then(() => null)')));
      await Promise.all(pages.map(hearAll));
      return [
        ...names.filter((name) => !this.#requests.some((request) => nameOf(request).includes(`/assets/${name}-`))),
        ...[...this.#underWay].map(nameOf).filter((request) => !request.includes('/api/')),
      ];
    };
    await expect.poll(missing, 'files that are not there yet').toEqual([]);
  }

  /**
   * Waits until the panel has answered everything that the pages asked it, or cannot, and the pages know. A page that
   * asks again and again counts the time to its next question from there.
   */
  async hasAnswers(): Promise<void> {
    const left = (): string[] => [...this.#underWay].filter(isOfThePanel).map(nameOf);
    const asked = async (): Promise<string[]> => {
      if (left().length > 0) return left();
      const before = this.#told;
      const pages = this.browser.pages();
      // the browser tells of an answer before its page has read it
      await Promise.all(pages.map((page) => page.evaluate(hasRead)));
      // where a flow keeps requests, the browser stops each one before it tells of it, and that can take longer
      await Promise.all(pages.map(hearAll));
      // an answer that came in the meantime is not read yet, even if its question came in the meantime too
      return this.#told === before ? left() : [...left(), 'one that came just now'];
    };
    const message = 'questions that have no answer yet';
    await expect.poll(asked, { message, intervals: [20, 50, 100] }).toEqual([]);
  }

  /**
   * A refusal that belongs to the flow, such as "401 POST /api/v1/session", or "no answer GET /api/v1/session". Any
   * other is a fault, and so is one that never comes.
   */
  expect(...refusals: readonly string[]): void {
    for (const refusal of refusals) this.#expected.add(refusal);
  }

  /** The browser's clock goes where that of the panel is. */
  async followClock(): Promise<void> {
    const shift = shiftTime(this.#world.ahead());
    await this.browser.addInitScript(shift);
    await Promise.all(this.browser.pages().map((page) => page.evaluate(shift)));
  }

  /** Everything that was wrong in this browser. Closes it. */
  async leave(): Promise<string[]> {
    const problems = [...this.#problems];
    const came = new Set(this.#refused.map(({ what }) => what));
    for (const what of came) if (!this.#expected.has(what)) problems.push(`not expected: ${what}`);
    for (const what of this.#expected) {
      if (what !== always && !came.has(what)) problems.push(`it was expected and never came: ${what}`);
    }
    const urls = new Set(this.#refused.map(({ url }) => url));
    for (const { text, url } of this.#lines) {
      if (!text.startsWith(ownLine) || !urls.has(url)) problems.push(`console: ${text} ${url}`);
    }
    problems.push(...(await this.#leaks()));
    await this.browser.close();
    return problems;
  }

  #tell(request: Request): void {
    if (isOfThePanel(request)) this.#told++;
  }

  #watch(page: Page): void {
    page.on('console', (message) => {
      if (isOfTheStage(message.location().url)) return;
      this.#lines.push({ text: message.text(), url: message.location().url });
    });
    page.on('pageerror', (error) => this.#problems.push(`exception: ${error.message}`));
    page.on('crash', () => this.#problems.push('the page crashed'));
    page.on('request', (request) => {
      if (isOfTheStage(request.url())) return;
      this.#requests.push(request);
      this.#underWay.add(request);
      this.#tell(request);
      if (new URL(request.url()).origin !== this.#world.address) {
        this.#problems.push(`asks another server: ${request.url()}`);
      }
    });
    page.on('response', (response) => {
      if (response.status() < 400) return;
      this.#refused.push({ what: `${response.status()} ${nameOf(response.request())}`, url: response.url() });
    });
    page.on('requestfinished', (request) => {
      this.#underWay.delete(request);
      this.#tell(request);
    });
    page.on('requestfailed', (request) => {
      if (isOfTheStage(request.url())) return;
      this.#underWay.delete(request);
      this.#tell(request);
      // somebody left the page, or no longer wants the answer
      if (request.failure()?.errorText === 'net::ERR_ABORTED') return;
      this.#refused.push({ what: `no answer ${nameOf(request)}`, url: request.url() });
    });
  }

  /**
   * Places where a password is and must not be, and what the pages keep in the browser although they keep nothing there:
   * who is signed in is in their memory only. It names the place and never what is in it.
   */
  async #leaks(): Promise<string[]> {
    const storage = await this.browser.storageState({ indexedDB: true });
    const kept = JSON.stringify(storage);
    // it names an address only when something of it is there: in the local storage, or a database
    const names = storage.origins.map(({ localStorage }) => localStorage.map(({ name }) => name).join(', '));
    const pages = await Promise.all(
      this.browser.pages().map(async (page) => {
        const [text, state, keys] = await Promise.all([
          page.evaluate<string>('document.body.innerText'),
          page.evaluate<string>('JSON.stringify([history.state, name, { ...sessionStorage }, location.href])'),
          page.evaluate<string[]>('Object.keys(sessionStorage)'),
        ]);
        return { text, state, keys };
      }),
    );
    const places: Readonly<Record<string, string>> = {
      'an address': this.#requests.map((request) => request.url()).join('\n'),
      'a request that is not the sign-in': this.#requests
        .filter((request) => nameOf(request) !== 'POST /api/v1/session')
        .map((request) => request.postData() ?? '')
        .join('\n'),
      'the console': this.#lines.map(({ text }) => text).join('\n'),
      'a cookie or the storage of the browser': kept,
      'the text of a page': pages.map(({ text }) => text).join('\n'),
      'the history or the storage of a tab': pages.map(({ state }) => state).join('\n'),
      'the log of the server': this.#world.log(),
    };
    const isIn = (text: string): boolean =>
      [...this.#secrets].some((secret) => formsOf(secret).some((form) => text.includes(form)));
    // where each page was scrolled to, which the router keeps
    const isKnown = (key: string): boolean => key.startsWith('tsr-scroll-restoration');
    return [
      ...Object.entries(places)
        .filter(([, text]) => isIn(text))
        .map(([place]) => `a password is in ${place}`),
      ...names.map((name) => `a page keeps ${name || 'a database'} in the storage of the browser`),
      ...pages
        .flatMap(({ keys }) => keys.filter((key) => !isKnown(key)))
        .map((key) => `a page keeps "${key}" in the storage of its tab`),
    ];
  }
}

/** A text as it is, and as an address writes it. */
const formsOf = (text: string): string[] => [
  text,
  encodeURIComponent(text),
  new URLSearchParams([['', text]]).toString().slice(1),
];

/** Whether it is a question to the panel, and not a file of the page. */
const isOfThePanel = (request: Request): boolean => new URL(request.url()).pathname.includes('/api/');
const nameOf = (request: Request): string => `${request.method()} ${new URL(request.url()).pathname}`;
