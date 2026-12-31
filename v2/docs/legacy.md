# Output that is the same as PHP's

`v2/packages/legacy` prints JSON, ETags, YAML and times byte for byte as the old panel does. The answers to the nodes (`/mod_mu`) and the subscription files (`/sub`) are built with it, and nothing else is: the new API has ordinary JSON.

## Writing an answer

```ts
import { matchesEtag, nodeAnswer, phpFloat, phpMap, toPhpYaml } from '@panel/legacy';

const users = rows.map((row) => ({
  id: row.id, //                                a number is a PHP int
  u: row.u, //                                  so is a bigint, up to 64 bits
  node_speedlimit: phpFloat(row.speedlimit), // a float has to say so
  passwd: row.passwd,
}));
const { body, etag } = nodeAnswer(users); // {"ret":1,"data":…}, and the hash of the data part alone
if (matchesEtag(etag, request.header('If-None-Match'))) return new Response(null, { status: 304 });
return new Response(body, { headers: { ETag: etag } });

const file = toPhpYaml({
  'mixed-port': 7890,
  proxies: [{ name: '香港 01', port: 443, 'plugin-opts': null }],
  hosts: phpMap([
    ['router', '192.0.2.1'],
    [7, 'a key that reads as a number'],
  ]),
});
```

- **Ints and floats** print differently: a float of 10^17 is `1.0e+17`. A plain number with a fraction, or too large for JavaScript to hold exactly, is refused.
- **Keys** keep their order. JavaScript moves a key such as `7` to the front of an object, so an object with one is refused; `phpMap` takes any key in any order.
- **An array is a list** when its keys are 0 to n-1 in order, as in PHP. An empty object is therefore `[]`, never `{}`.
- **What PHP refuses** throws `PhpEncodeError`: in JSON infinity, NAN and more than 512 levels, in both formats a string that is not valid UTF-8. Bytes from a source that may hold such strings go in as a `Uint8Array`. The levels are those of the whole body, so `nodeAnswer` takes data of up to 511.
- **What is no PHP value** throws a `TypeError`: `undefined` above all, because PHP prints a null and a missing key differently. Write `null` or leave the key out.
- **One case where PHP writes and we refuse**, in YAML: a string that starts with a word such as `null`, followed by a NUL and by bytes that are an encoded surrogate or lie beyond U+10FFFF. No column with the character set utf8mb4 or utf8mb3 can hold such bytes.
- **A type for a row** has to be a `type`, not an `interface`; the compiler does not accept an interface as a `PhpValue`.
- A 304 of the old panel has no `ETag` header.

## Reading JSON

`fromPhpJson(text)` is `json_decode($text, true)`, for text that the old panel reads and writes again, and for reports whose errors have to be the same as before. `toPhpJson` writes the result as PHP does.

- `{…}` becomes a `PhpMap`, which keeps the order and takes any key, and `[…]` an array. A map whose keys are 0 to n-1 in order is written as a list, as in PHP.
- A whole number is an int up to 64 bits, a `number` or a `bigint`, and a `PhpFloat` beyond. One with a fraction or an exponent is a `PhpFloat`.
- What is no JSON for PHP gives `null`, and so does the text `null`. That is also `TRUE`, half of a surrogate pair, bytes that are no UTF-8, and more than 511 levels.
- `fromPhpJson(text, { objects: true })` is `json_decode($text)`. It refuses a key that begins with a NUL. Do not write its result again: PHP would write each map as an object.

- `decodePhpJson` is the same, but throws a `PhpDecodeError` whose message is that of `json_last_error_msg()`. Its option `depth` is the one of `json_decode()`.
- `phpArrayList` gives the values of an array that `array_is_list()` takes for a list.

Compared once with `json_decode()` and `json_encode()` of PHP 8.4.29 on 150,000 random texts, of which half were JSON. The messages were compared on 1,200,000 texts, most of them broken.

## Numbers

What a node reports is calculated as PHP does it, because the last digits are written to the database.

- `toPhpNumber(value)` is what a value is in `$value + 0`: an int or a float, and an error for what PHP does not calculate with. `toPhpInt`, `toPhpFloat` and `isTrue` are `(int)`, `(float)` and `if`. All of them take a `PhpMap` for an object, so they belong to JSON that was read with `objects`; `phpInt` and `phpBool` below take it for an array.
- `phpSum` and `phpProduct` stay exact as long as both numbers are ints and the result has 64 bits. With a float they calculate with floats.
- `numberText(number)` is `(string) $number`, which PHP sends to the database: an int in full, a float with 14 digits, such as `1.2345678901235E+17`.
- `inWholeColumn(number)` is what a column `BIGINT UNSIGNED` holds after that. It throws where the database refuses. `fromWholeColumn` is what PHP reads from there.

Compared once with PHP 8.4.29 on 800,000 random texts, as many numbers and half as many pairs of numbers. One thing is different: PHP misreads a text of 19 digits and more that ends in `e+` or `e-` without a digit behind it.

## Values of the wrong kind

The settings of a node are JSON that people write by hand: a port comes as `"443"`, a switch as `"0"`, a list as a text. PHP makes something out of all of them, and the subscriptions show what. These functions do the same:

| Function | In PHP |
| --- | --- |
| `phpAt(value, 'a', 0)` | `$value['a'][0] ?? null`. A number takes one byte out of a text |
| `phpFirst(a, b)` | `$a ?? $b` |
| `phpInt`, `phpBool`, `phpText` | `(int)`, `(bool)`, `(string)` |
| `phpIsPositive(value)` | `$value > 0` |
| `phpTrim(text)` | `trim()` |
| `isPhpArray`, `phpValues`, `phpMapOf` | `is_array()`, `array_values()`, and a copy that can be changed |
| `phpMerge(a, b)`, `phpAppend(array, values)` | `array_merge()`, `$array[] = $value` |

Compared once with PHP 8.4.29 on 60,000 random values: the three casts, `> 0` and `trim()`. `(string)` of a float rounds to 14 digits, the setting `precision`, and in the middle between two numbers to the even one.

## Reading a query

`phpQuery(query)` reads what stands behind the `?` as PHP fills `$_GET`: of a name that is there twice the last one counts, a dot or a space in a name becomes `_`, and `key[]=a` is an array, for which it returns `phpArray` instead of the content. Compared once with `parse_str()` on 60,000 random queries.

## Times

`phpDateTime(at, zone)` is `date('Y-m-d H:i:s')`, `phpHour(at, zone)` is `date('H')`, `phpTime(at)` is `time()` and `phpStrtotime(text, zone)` is `strtotime()` of a DATETIME column. None of them reads the clock: pass in `clock.now()`. The zone is the one from the configuration, `Asia/Shanghai` unless it was changed.

`phpStrtotime('')` is `false`, which the old panel prints as nothing. The skipped hour in spring is read as if the clock had not changed, and of a doubled hour in autumn the first one counts.

The history of the zones comes with Node, and PHP has its own. Compared on 31 December 2026, at every change of every zone up to 2100, with 2026e in Node and 2026.6 in the reference:

- Asia/Shanghai and UTC are the same throughout.
- After 1970 only Cuba differs, between 1 November 2026 and 14 March 2027: its new rule came with the later version.
- Before 1970, 116 zones differ, for example America/Sao_Paulo until 1966. PHP keeps local records that Node leaves out.

## How we know

`v2/bin/panel host v2/tools/legacy/compare.sh` makes random values, has PHP in the reference image and this code encode them, and compares the bytes. It aims at the hard cases on purpose; `generate.ts` and `generate-text.ts` say which. Both sides also describe the value that they have in memory, and the descriptions must be the same, so a value cannot change on the way unnoticed. Then it compares the settings that the subscriptions start from, without nodes, with 12 and with 200. On a difference it prints the seed and the smallest value that still differs; `--seed` repeats a run.

`v2/bin/panel check legacy` does without PHP. It repeats the cases in `v2/packages/cli/src/checks/legacy/cases.txt`, which PHP answered once. They are chosen in `v2/tools/legacy/cases.ts`, at least one for each rule, and are valid for one version of the reference. To renew them:

```sh
v2/bin/panel host v2/tools/legacy/compare.sh --write-cases
v2/bin/panel run --pull v2/.out/legacy-cases.txt -- true
cp v2/.out/legacy-cases.txt v2/packages/cli/src/checks/legacy/cases.txt
```

The code follows the C sources of PHP 8.4.29, of the yaml extension 2.3.0 and of libyaml 0.2.5, and names the function of each rule. Read those when something differs.
