import { describe, expect, it } from 'vitest';
import { ApiProblem } from '../api/problem.ts';
import { componentsZh } from '../wording/shared.zh.ts';
import { refusal } from './form.tsx';

const { fieldProblems, problems } = componentsZh;
const refused = (faults: Readonly<Record<string, string>>): ApiProblem =>
  new ApiProblem({
    title: 'x',
    status: 422,
    code: 'validation_failed',
    errors: Object.entries(faults).map(([field, code]) => ({ field, code })),
    request_id: null,
  });

describe('a refused form', () => {
  it('marks the fields it has, in words for the reason', () => {
    const error = refused({ name: 'too_large', speed: 'required', group: 'constructor' });
    expect(refusal(error, ['name', 'speed', 'group'], componentsZh)).toEqual({
      form: { error },
      fields: { name: fieldProblems.tooLarge, speed: fieldProblems.required, group: fieldProblems.other },
    });
  });

  it('prefers the words of the page for its own field', () => {
    const { fields } = refusal(refused({ name: 'taken', speed: 'taken' }), ['name', 'speed'], componentsZh, {
      name: { taken: 'this name is taken' },
    });
    expect(fields).toEqual({ name: 'this name is taken', speed: fieldProblems.other });
  });

  it('says that there is something wrong with a field it does not have, and not with the name of the field', () => {
    const { form, fields } = refusal(refused({ server_ip: 'required' }), ['name'], componentsZh);
    expect(fields).toEqual({});
    expect(form).toMatchObject({ text: problems.hiddenField });
  });

  it('keeps what went wrong otherwise, so that its code decides what is shown', () => {
    const error = new Error('secret inner detail');
    expect(refusal(error, ['name'], componentsZh)).toEqual({ form: { error }, fields: {} });
  });
});
