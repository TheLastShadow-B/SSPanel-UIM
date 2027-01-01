// @vitest-environment happy-dom
import { cleanup, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { toast } from 'sonner';
import { afterEach, expect, it } from 'vitest';
import { ApiProblem } from '../api/problem.ts';
import { componentsZh } from '../wording/shared.zh.ts';
import { useMessages } from './toaster.tsx';
import { ComponentWordingProvider } from './wording.ts';

afterEach(cleanup);

it('says what failed, and not that somebody left the page for which it was asked', () => {
  const wrapper = ({ children }: { readonly children: ReactNode }) =>
    createElement(ComponentWordingProvider, { value: componentsZh }, children);
  const { result } = renderHook(() => useMessages(), { wrapper });
  const said = (): unknown[] => toast.getHistory().map((one) => 'title' in one && one.title);
  result.current.fail(new DOMException('the page was left', 'AbortError'));
  expect(said()).toEqual([]);
  result.current.fail(new ApiProblem({ title: '', status: 0, code: 'no_connection', errors: [], request_id: null }));
  expect(said()).toEqual([componentsZh.problems.noConnection]);
});
