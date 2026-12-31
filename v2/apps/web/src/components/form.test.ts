import { describe, expect, it } from 'vitest';
import { ApiProblem } from '../api/problem.ts';
import { componentsZh } from '../wording/shared.zh.ts';
import { refusal } from './form.tsx';

const refused = (fields: readonly string[]): ApiProblem =>
  new ApiProblem({
    title: 'x',
    status: 422,
    code: 'validation_failed',
    errors: fields.map((field) => ({ field, code: 'wrong', message: `${field} is wrong` })),
    request_id: null,
  });

describe('a refused form', () => {
  it('marks the fields it has', () => {
    expect(refusal(refused(['name']), ['name', 'speed'], componentsZh)).toEqual({
      form: componentsZh.problems.checkFields,
      fields: { name: 'name is wrong' },
    });
  });

  it('does not swallow the message for a field it does not have', () => {
    const { form, fields } = refusal(refused(['server_ip']), ['name'], componentsZh);
    expect(fields).toEqual({});
    expect(form).toContain('server_ip: server_ip is wrong');
  });

  it('never shows the text of an unexpected error', () => {
    const { form } = refusal(new Error('secret inner detail'), ['name'], componentsZh);
    expect(form).toBe(componentsZh.problems.server);
  });
});
