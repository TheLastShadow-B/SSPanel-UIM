# Would a check notice a fault?

`v2/tools/mutation` changes the code in every small way that [Stryker](https://stryker-mutator.io) knows, one change at a time: `<` becomes `<=`, a condition becomes `false`, a text becomes empty. After each change the tests run. A change that no check notices is a fault that could get in the same way.

```sh
v2/bin/panel run --pull v2/.out/mutation -- node v2/tools/mutation/src/main.ts legacy
v2/bin/panel run --pull v2/.out/mutation -- node v2/tools/mutation/src/main.ts legacy yaml     # only files with "yaml" in their name
v2/bin/panel run --pull v2/.out/mutation -- node v2/tools/mutation/src/main.ts legacy --fresh  # forget the last run
```

It is not part of `panel check`, because it takes minutes, on four cores:

| Part | What it is | Minutes |
| --- | --- | --- |
| `core` | the package with this name | two |
| `legacy` | the package with this name | five to nine |
| `load` | `apps/api/src/load` | four |
| `node-read` | `apps/api/src/features/node-api`: who may ask, and what the nodes hear | 13 to 19 |
| `node-write` | the same folder: what the nodes report | 13 to 20 |
| `passwords` | `apps/api/src/passwords` | four to eight |
| `sessions` | `apps/api/src/sessions` and `apps/api/src/access` | 10 to 16 |
| `sign-in` | `apps/api/src/features/session` | 10 to 15 |
| `sub-formats` | `apps/api/src/features/subscription`: what stands in the file of an app | about eight |
| `sub-request` | the same folder: who gets a subscription and what surrounds it | about eight |

The longer times are those of a machine on which others work too. Give a run more time with `--timeout`, in seconds, when it can take longer than 20 minutes.

## What it does

1. It makes a copy of `v2/` inside the container and lets Stryker try every change there against the tests of the part.
2. What the tests did not notice is tried against the second check of the part, if it has one.
3. What is left has to be in the list of the part. The command fails when something is not, and when a line of the list fits nothing any more.

It remembers results in `v2/.out/mutation/<part>`. When only tests have changed since, it tries again what those tests could change. When anything else in `v2/` has changed, except documents and lists, it tries everything, because a result can depend on any of it.

## Reading the answer

```
unnoticed: packages/core/src/money/money.ts:57  return this.#minor < other.#minor ? -1 : 1;
    this.#minor < other.#minor → this.#minor <= other.#minor
```

The first line says where the change begins, the second what stood there and what stood there instead. `(no. 2)` behind a line means that it is the second place in the file with this text and this change. All of them are in `problems.txt`, and `stryker.txt` is what Stryker said.

For each one, ask what somebody would see if the code were like that:

- **Something wrong**: write a test that says the rule in a plain sentence. What the old panel does is the answer of PHP, not of our code.
- **The old panel would be right and our code wrong**: that is a fault. Report it before you repair it.
- **Nothing, ever**: add a line to the list.

## The list

`v2/tools/mutation/parts/<part>/unnoticed.txt` has one line for each change, with four columns between tabs: the file, the line of the code, the change, and the reason. `v2/.out/mutation/<part>/unexplained.txt` has the lines that are missing, ready but for the reason.

There are three good reasons:

- The change gives the same result for every input. Say why.
- It touches only the text of a message for the log.
- No value that can reach this line makes a difference. Say what makes sure of that.

"It is unlikely" and "it is hard to test" are none.

## Adding a part

Make `v2/tools/mutation/parts/<name>/part.ts`; there is no list to edit.

```ts
import type { Part } from '../../src/part.ts';

const part: Part = {
  code: ['apps/api/src/features/<name>/**/*.ts', '!apps/api/src/features/<name>/testing.ts'],
  tests: ['apps/api/src/features/<name>/**/*.test.ts'],
  secondCheck: { name: 'recordings', args: ['<group>'] },
};
export default part;
```

Tests are never changed themselves. The second check runs once for each change that is left, four at the same time, each in a copy of its own. So give it arguments that make it short: `legacy` takes a fifth of a second, and the recordings of `mod_mu-read` about a minute. What it said is remembered after each change, so a run that was stopped goes on where it was.

The tests must not depend on luck: one that fails now and then makes changes look noticed that are not. Four run at the same time, each with every possible change in the files, which makes the code slower; so before a list is made, run the unchanged code some times like that. When they take too long after a change, they run once more with more time, because that can be a slow moment of the machine; a change that makes a test hang is noticed then, too. So leave out a test that measures time and has little room, as `node-read` does with `customers-time.test.ts`. What only makes the code slower is then in the list.

A change is not seen by a test that starts the code as another program. The second check does see it there.

What runs inside Redis or the database is a text for Stryker, which it can only empty as a whole. So for the two scripts that count in `features/session/limits.ts` and `access/limits.ts` the tests have to be looked at by hand when the scripts change.
