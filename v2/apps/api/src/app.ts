import type { HttpBindings } from '@hono/node-server';
import { RESPONSE_ALREADY_SENT } from '@hono/node-server/utils/response';
import { DatabaseError, inSecondLine } from '@panel/db';
import { Hono, type Context } from 'hono';
import { matchedRoutes } from 'hono/route';
import { addressFinder } from './access/address.ts';
import { changesState, isForPrograms, refuseForeignPage, refuseForgedRequest } from './access/forgery.ts';
import { admit } from './access/gate.ts';
import { secretsOf } from './config/config.ts';
import { ProblemError, problemResponse } from './errors/problem.ts';
import { once, type StoredAnswer } from './idempotency/idempotency.ts';
import { LateError } from './load/late.ts';
import { describeFailure, valuesOf } from './log/failure.ts';
import type { Log } from './log/log.ts';
import { newRequestId } from './log/request-id.ts';
import { answerChecker, AnswerMismatch } from './routing/answer.ts';
import { faultsOf } from './routing/faults.ts';
import type { Feature } from './routing/feature.ts';
import { checkInput, isJson, parseJsonBody, readBody } from './routing/input.ts';
import type { RawCall, RawMount, RawReply } from './routing/raw.ts';
import type { Answer, Route } from './routing/route.ts';
import type { Services } from './services.ts';
import type { Web } from './web/web.ts';

const healthPath = '/api/v1/health';

interface Env {
  Bindings: Partial<HttpBindings>;
  Variables: {
    requestId: string;
    /** Whoever sent the request. */
    address: string;
    log: Log;
    /** The address as the route wrote it, never as it was asked for: that can hold a token. */
    route: string | null;
    /** The status of an answer that did not go through Hono. */
    rawStatus: number | undefined;
    /** What was read of the body, so that it can be kept out of the log. */
    body: Uint8Array | undefined;
  };
}
export type App = Hono<Env>;

export interface AppOptions {
  readonly features: readonly Feature[];
  /** The web apps. Without them every address that no feature has gets 404. */
  readonly web?: Web;
  /** Told about every answer that was compared with its description. */
  readonly onAnswer?: (route: Route, status: number, wrong: readonly string[]) => void;
}

const defaultBodyLimit = 1024 * 1024;
/** Everything below it belongs to the API: an address that it does not have is a failure of the API, not a page. */
const isForApi = (path: string): boolean => path === '/api' || path.startsWith('/api/');
const honoPath = (path: string): string => path.replaceAll(/\{([^}]*)\}/g, ':$1');

function logFailure(context: Context<Env>, services: Services, error: unknown): void {
  const body = context.var.body && new TextDecoder().decode(context.var.body);
  const secrets = [...secretsOf(services.config), ...valuesOf(context.req.raw, body, context.var.route)];
  context.var.log.error({ route: context.var.route, error: describeFailure(error, secrets) }, 'unexpected error');
}

function answerHeaders(requestId: string, more: Answer['headers']): Headers {
  const headers = new Headers({ 'cache-control': 'no-store', 'x-request-id': requestId });
  for (const [name, value] of Object.entries(more ?? {})) {
    headers.delete(name);
    for (const one of typeof value === 'string' ? [value] : value) headers.append(name, one);
  }
  return headers;
}

function mountRoute(app: App, route: Route, services: Services, onAnswer: AppOptions['onAnswer']): void {
  const checkAnswer = answerChecker(route);
  const strict = services.config.environment !== 'production';

  app.on(route.method.toUpperCase(), honoPath(route.path), async (context) => {
    const { requestId, log } = context.var;
    const { raw } = context.req;
    context.set('route', route.path);
    if (route.onlyFromOwnPages) refuseForeignPage(raw.headers, services.config.baseUrl);
    const principal = await admit(route.access, context, services, context.var.address);

    let bytes: Uint8Array = new Uint8Array();
    if (changesState(route.method.toUpperCase())) {
      const type = raw.headers.get('content-type');
      if (type === null ? route.body !== undefined : !isJson(type)) throw new ProblemError('unsupported_media_type');
      bytes = await readBody(raw, route.bodyLimit ?? defaultBodyLimit);
      context.set('body', bytes);
    }
    const input = checkInput(route, context, route.body ? parseJsonBody(bytes) : undefined);

    const perform = async (): Promise<StoredAnswer> => {
      const answer = await route.handle({
        ...input,
        principal,
        address: context.var.address,
        services,
        db: services.database.unit(),
        log,
        requestId,
        request: raw,
      });
      const { status, text, wrong } = checkAnswer(answer);
      onAnswer?.(route, status, wrong);
      if (wrong.length > 0) {
        if (strict)
          throw new AnswerMismatch(`the answer ${status} does not match its description: ${wrong.join('; ')}`);
        log.error({ route: route.path, status, wrong }, 'an answer does not match its description');
      }
      return { status, text, headers: answer.headers ?? {} };
    };

    const idempotencyKey = raw.headers.get('idempotency-key');
    let answer: StoredAnswer & { repeated?: boolean };
    if (route.method === 'post' && principal && idempotencyKey !== null) {
      const { pathname, search } = new URL(raw.url);
      const request = [route.method, pathname + search, bytes];
      const { redis, config } = services;
      answer = await once({ redis, log, key: config.key, idempotencyKey, caller: principal.id, request }, perform);
    } else {
      answer = await perform();
    }
    const headers = answerHeaders(requestId, answer.headers);
    if (answer.text !== null) headers.set('content-type', 'application/json');
    if (answer.repeated === true) headers.set('idempotency-replayed', 'true');
    return new Response(answer.text, { status: answer.status, headers });
  });
}

/** Node's own answer object. There is none when a test calls the application without a server. */
const outgoingOf = (env: Partial<HttpBindings> | undefined): HttpBindings['outgoing'] | undefined => env?.outgoing;

/** The other end of the connection. A test that calls the application without a server is on the same machine. */
const peerOf = (env: Partial<HttpBindings> | undefined): string => env?.incoming?.socket.remoteAddress ?? '127.0.0.1';

/** Sends a raw answer past everything that would complete or correct it. */
function sendRaw(context: Context<Env>, { status, headers, body }: RawReply): Response {
  context.set('rawStatus', status);
  const outgoing = outgoingOf(context.env);
  if (!outgoing) {
    const bytes = Buffer.from(body);
    return new Response(bytes.length > 0 ? bytes : null, { status, headers: headers.map(([n, v]) => [n, v]) });
  }
  outgoing.writeHead(status, headers.flat());
  outgoing.end(body);
  return RESPONSE_ALREADY_SENT;
}

/** Turns a handler of raw answers into one of Hono's. */
const answerRaw =
  (mount: RawMount, services: Services) =>
  (route: string, handle: RawMount['otherwise']) =>
  async (context: Context<Env>): Promise<Response> => {
    context.set('route', route);
    const call: RawCall = {
      params: context.req.param(),
      request: context.req.raw,
      address: context.var.address,
      body: async () => {
        const bytes = context.var.body ?? (await readBody(context.req.raw, mount.bodyLimit));
        context.set('body', bytes);
        return bytes;
      },
      services,
      db: services.database.unit(),
      log: context.var.log,
    };
    try {
      return sendRaw(context, await handle(call));
    } catch (error) {
      if (!(error instanceof ProblemError)) logFailure(context, services, error);
      return sendRaw(context, mount.failure(error));
    }
  };

function mountRaw(app: App, mount: RawMount, services: Services): void {
  const answer = answerRaw(mount, services);
  for (const { method, path, handle } of mount.routes) {
    app.on(method.toUpperCase(), honoPath(mount.prefix + path), answer(mount.prefix + path, handle));
  }
  app.all(`${mount.prefix}/*`, answer(`${mount.prefix}/*`, mount.otherwise));
}

/** For every address that has a route: the methods it has none for get 405 and hear which ones there are. */
function refuseOtherMethods(app: App, routes: readonly Route[]): void {
  const methods = new Map<string, Set<string>>();
  for (const { method, path } of routes) {
    const known = methods.get(honoPath(path)) ?? new Set();
    known.add(method.toUpperCase());
    if (method === 'get') known.add('HEAD');
    methods.set(honoPath(path), known);
  }
  for (const path of methods.keys()) {
    app.all(path, (context) => {
      const allowed = new Set(matchedRoutes(context).flatMap((matched) => [...(methods.get(matched.path) ?? [])]));
      context.set('route', routes.find((route) => honoPath(route.path) === path)?.path ?? null);
      throw new ProblemError('method_not_allowed', { headers: { allow: [...allowed].sort().join(', ') } });
    });
  }
}

/** Puts the server's application together. Refuses features that do not describe themselves completely. */
export function createApp(services: Services, { features, web, onAnswer }: AppOptions): App {
  const faults = faultsOf(features);
  if (faults.length > 0) {
    throw new Error(
      `these routes cannot be served:\n${faults.map(({ where, fault }) => `${where} ${fault}`).join('\n')}`,
    );
  }
  const { clock, config } = services;
  const app: App = new Hono<Env>();
  const addressOf = addressFinder(config.http.trustedProxies);
  let mayWarn = config.http.trustedProxies.length === 0;

  app.use(async (context, next) => {
    const start = clock.now().getTime();
    const requestId = newRequestId(clock);
    const log = services.log.child({ requestId });
    context.set('requestId', requestId);
    const forwardedFor = context.req.raw.headers.get('x-forwarded-for');
    context.set('address', addressOf(peerOf(context.env), forwardedFor));
    context.set('log', log);
    if (mayWarn && forwardedFor !== null) {
      mayWarn = false;
      services.log.warn(
        'a request came with X-Forwarded-For, but PANEL_TRUSTED_PROXIES is empty: if a web server stands in front of the panel, everybody seems to have its address and shares its limits',
      );
    }
    context.set('route', null);
    await next();
    log.info(
      {
        method: context.req.method,
        route: context.var.route,
        status: context.var.rawStatus ?? context.res.status,
        ms: clock.now().getTime() - start,
      },
      'request',
    );
  });
  // the pages count from it, and every other time in an answer goes by the clock of the panel too
  app.use('/api/*', async (context, next) => {
    await next();
    context.res.headers.set('date', clock.now().toUTCString());
  });
  app.use(async (context, next) => {
    refuseForgedRequest(context.req.raw, context.req.path, config.baseUrl);
    await next();
  });
  // pages must never hold up the nodes and the customers' apps, however many are open and however slow the database is.
  // This holds for all that such a request asks, and for the question who sends it. Busy pages are no reason to say that
  // the database does not answer, so the health address stays out of it
  app.use('/api/v1/*', (context, next) => (context.req.path === healthPath ? next() : inSecondLine(next)));

  const mounts = features.flatMap((feature) => feature.raw ?? []);
  for (const mount of mounts) mountRaw(app, mount, services);
  const routes = features.flatMap((feature) => feature.routes ?? []);
  for (const route of routes) mountRoute(app, route, services, onAnswer);
  refuseOtherMethods(app, routes);

  app.notFound(async (context) => {
    const { path, raw } = context.req;
    // a program that writes the address in capitals is still a program, and has no use for a page of the web apps
    const mount = mounts.find(({ prefix }) => `${path.toLowerCase()}/`.startsWith(`${prefix}/`));
    if (mount) return answerRaw(mount, services)(`${mount.prefix}/*`, mount.otherwise)(context);
    if (web && !isForApi(path) && !isForPrograms(path)) {
      const { route, response } = await web(raw);
      context.set('route', route);
      return response;
    }
    return problemResponse(new ProblemError('not_found'), context.var.requestId);
  });
  app.onError((error, context) => {
    if (error instanceof ProblemError) return problemResponse(error, context.var.requestId);
    logFailure(context, services, error);
    // nothing is wrong with the request, and it can succeed when the database is back, or less slow
    const isForNow = (error instanceof DatabaseError && error.isAway) || error instanceof LateError;
    const answer = isForNow
      ? new ProblemError('unavailable', { headers: { 'retry-after': '5' } })
      : new ProblemError('internal_error');
    return problemResponse(answer, context.var.requestId);
  });
  const { fetch } = app;
  app.fetch = async (request, env, execution) => {
    const response = await fetch(request, env, execution);
    // for HEAD, Hono makes a new answer of the one for GET, and the server would send that one after it
    return env && outgoingOf(env)?.headersSent === true ? RESPONSE_ALREADY_SENT : response;
  };
  return app;
}
