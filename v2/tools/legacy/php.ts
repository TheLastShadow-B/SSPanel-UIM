import { createReadStream, createWriteStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { readWire } from '../../packages/cli/src/checks/legacy/read.ts';
import { array, object, parseJson, string } from '../../packages/cli/src/lib/json.ts';
import type { Answer, Question } from '../../packages/legacy/src/testing/questions.ts';
import type { Wire } from '../../packages/legacy/src/testing/wire.ts';

export interface Profile {
  readonly name: string;
  readonly value: Wire;
  readonly json: Answer;
  readonly yaml: Answer;
}

/** PHP in the reference image: answer.php at the other end of two pipes. */
export class Php {
  readonly #questions = createWriteStream('/pipes/questions');
  readonly #answers = createInterface({ input: createReadStream('/pipes/answers'), crlfDelay: Infinity })[
    Symbol.asyncIterator
  ]();

  async #ask(lines: readonly object[]): Promise<unknown[]> {
    this.#questions.write(lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    const answers: unknown[] = [];
    while (answers.length < lines.length) {
      const { done, value } = await this.#answers.next();
      if (done) throw new Error('PHP stopped before it had answered everything; its message is above');
      answers.push(parseJson(value));
    }
    return answers;
  }

  async answers(questions: readonly Question[]): Promise<Answer[]> {
    return (await this.#ask(questions)).map(readAnswer);
  }

  /** The settings that the subscriptions start from, with these nodes in them. */
  async profiles(nodes: Wire): Promise<Profile[]> {
    const [profiles] = await this.#ask([{ function: 'profiles', value: nodes }]);
    return array(profiles, 'the profiles').map((item) => {
      const profile = object(item, 'a profile');
      return {
        name: string(profile['name'], 'name'),
        value: readWire(profile['value']),
        json: readAnswer(profile['json']),
        yaml: readAnswer(profile['yaml']),
      };
    });
  }

  /**
   * Ends PHP and waits until it is gone. Without the wait this program could not end: it would be
   * stuck reading a pipe that PHP keeps open for as long as it is asked nothing and told nothing.
   */
  async close(): Promise<void> {
    this.#questions.end();
    while (!(await this.#answers.next()).done);
  }
}

function readAnswer(value: unknown): Answer {
  const { got, output } = object(value, 'an answer');
  return {
    got: string(got, 'got'),
    output: output === null ? null : Buffer.from(string(output, 'output'), 'base64').toString('utf8'),
  };
}
