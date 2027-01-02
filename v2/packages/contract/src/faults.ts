import { z } from 'zod';
import { list } from './answers.ts';

/** Where a fault can be. */
export const faultPlaces = ['node', 'entry', 'china', 'watcher', 'page', 'panel'] as const;
/** How far a connection can get, each step after those before it. */
export const connectionSteps = ['nothing', 'name', 'connection', 'sign_in', 'page'] as const;

const id = z.int().positive();
const time = z.iso.datetime({ offset: true });

const place = z.enum(faultPlaces).meta({
  id: 'FaultPlace',
  description:
    'Where it is broken, as far as the watchers can tell. They are programs in several places that use every node as a ' +
    'customer does, twice a minute. `node`: nobody gets through to the node, from anywhere. `entry`: nobody gets through ' +
    'an address by which nodes are reached; or, when it is about a node, it is reached through some of its addresses ' +
    'and not through others. `china`: it works from outside of China and not from inside. `watcher`: a watcher says ' +
    'nothing, or nothing works from where it is, so the nodes are not to blame; or, when it is about a node, only some ' +
    'place outside of China does not reach it. `page`: one of the two pages that the watchers fetch does not come ' +
    'through any node, and the nodes are fine. `panel`: a node does not check in. Customers can often still use it, ' +
    'but no traffic is booked and no ban arrives',
});

const named = z.object({
  id: id.meta({ description: 'Its number' }),
  name: z.string().meta({ description: 'Plain text, as the operator wrote it: it can hold markup' }),
});

const subject = z
  .object({
    kind: z.enum(['node', 'entry', 'watcher', 'all_watchers', 'watchers_in_china', 'page', 'panel']).meta({
      description:
        '`panel`: no node at all checks in, so it is the panel or the way to it. `all_watchers`, `watchers_in_china`: ' +
        'the last one of them was switched off, so nobody tests the nodes, or nobody does so from China',
    }),
    id: id.nullable().meta({ description: 'The number of the node, the watcher or the page. Null for the others' }),
    name: z.string().meta({
      description:
        'The name that the node or the watcher had when the fault began; it can have another one now, or be gone. For ' +
        'an entry its address. Empty for the others. Plain text',
    }),
  })
  .meta({ description: 'What the fault is about' });

const evidence = z
  .object({
    reached: z
      .enum(connectionSteps)
      .nullable()
      .meta({
        description:
          'How far the best of the connections got that failed. `nothing`: the name led to no address. `name`: no ' +
          'connection could be opened. `connection`: the node did not let the customer in. `sign_in`: no page came ' +
          'through it. Null when it is not about connections',
      }),
    entries: z.array(z.string()).meta({ description: 'The addresses through which it fails' }),
    watchers: z
      .array(z.object({ id, name: z.string().nullable() }))
      .meta({ description: 'The watchers from which it fails. A name is null when the watcher is gone' }),
    works_elsewhere: z.boolean().nullable().meta({
      description: 'True when it is certain that others still get through. Null when that is not known',
    }),
    trouble: z
      .enum(['silent', 'idle', 'cut_off'])
      .nullable()
      .meta({
        description:
          'What is wrong with a watcher. `silent`: it says nothing. `idle`: it speaks and tests no node. `cut_off`: ' +
          'nothing works from there. Null for everything else',
      }),
  })
  .meta({ description: 'What the watchers saw last while it was broken' });

export const fault = z
  .object({
    id: id.meta({ description: 'The number of the fault' }),
    place,
    subject,
    unstable: z.boolean().meta({
      description: 'It came back more than three times within an hour. It ends only after an hour without trouble',
    }),
    began: time.meta({ description: 'When the first connection failed, or when somebody was last heard' }),
    certain: time.meta({ description: 'When it was certain. Three connections in a row have to fail' }),
    ended: time.nullable().meta({ description: 'Since when it works again. Null while it is open' }),
    end_reason: z
      .enum(['over', 'hidden', 'deleted', 'not_tested', 'not_watched', 'taken_in'])
      .nullable()
      .meta({
        description:
          '`over`: it works again. `hidden`, `deleted`: what it was about was hidden or deleted, or is a watcher that ' +
          'was switched off, and nobody knows whether it would work. `not_tested`: no node uses this address any more. ' +
          '`not_watched`: those of the watchers that saw it were switched off, or have not tested it for an hour, and ' +
          'nobody knows whether it works. `taken_in`: another fault explains it. Null while it is open',
      }),
    taken_in_by: id.nullable().meta({ description: 'The fault that explains it. Null for every other reason' }),
    affected: z.array(named).meta({
      description:
        'Every node that it has taken away from customers, or cut off from the panel, since it began, with the names ' +
        'of that time. A node in it can work again',
    }),
    evidence,
    told: z.enum(['no', 'waiting', 'sent']).meta({
      description:
        'Whether the operator was told. `no`: it is muted, it is about a page, or nobody is set up to be told. ' +
        '`waiting`: the message is stored and has not gone out yet. `sent`: it has',
    }),
    muted_until: time.nullable().meta({
      description: 'Nothing is told about it before this time. Null when it is not muted, and when it has ended',
    }),
  })
  .meta({ id: 'Fault' });

const cursor = /^(0|[1-9][0-9]{0,9})-[1-9][0-9]{0,15}$/;

/** Each can be given once. A name that is not here is refused, not ignored. */
export const faultQuestions = z
  .strictObject({
    state: z
      .enum(['open', 'ended'])
      .default('open')
      .meta({ description: '`open`: what is broken now, all at once. `ended`: what was broken, by page' }),
    cursor: z.string().regex(cursor).optional().meta({
      description: 'For ended ones: `next_cursor` of the page before this one. Without it, the first page comes',
    }),
    limit: z
      .string()
      .regex(/^[1-9][0-9]{0,2}$/)
      .transform(Number)
      .pipe(z.number().max(100))
      .optional()
      .meta({
        type: 'integer',
        minimum: 1,
        maximum: 100,
        description: 'For ended ones: how many at most. 50 when it is not given',
      }),
  })
  .refine(({ state, cursor: from, limit }) => state === 'ended' || (from === undefined && limit === undefined), {
    error: 'open faults come all at once',
    path: ['state'],
  });

const answer = list(fault);
export const faultList = answer.extend({
  meta: answer.shape.meta.extend({
    total: z.int().nonnegative().meta({ description: 'How many there are in this state, on all pages' }),
    last_look: time.nullable().meta({
      description: 'When the worker last looked at the nodes. Null when it never did',
    }),
    is_looking: z.boolean().meta({
      description:
        'Whether that was less than a minute ago. When it is false, the worker stands still, and a list without open ' +
        'faults does not mean that all is well',
    }),
    notices_silence: z.boolean().meta({
      description:
        'Whether a node or a watcher that falls silent would be noticed. False when the worker has looked too seldom ' +
        'for five minutes or more: it looks, and cannot tell who has fallen silent',
    }),
    is_anybody_told: z.boolean().meta({
      description:
        'Whether somebody is set who hears of faults. When it is false, every fault is kept and nobody is told, and ' +
        'the page has to say so. That Telegram takes no message for a while is not meant: then `told` is `waiting`',
    }),
    settings_to_mend: z.array(z.enum(['telegram_token', 'telegram_operator_chat', 'telegram_chatid'])).meta({
      description:
        'The settings because of which nobody is told: they are empty, or not what they have to be. ' +
        '`telegram_operator_chat` has to be the number of a chat, and not the one in `telegram_chatid`, which is the ' +
        'group of the customers. When `telegram_chatid` is a name, nobody can tell whether it is the same chat, so it ' +
        'has to be a number too. What is in them is not said. Empty when somebody is told',
    }),
  }),
});
