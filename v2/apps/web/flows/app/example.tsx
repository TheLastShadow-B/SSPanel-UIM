import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from '../../src/api/context.ts';
import { isObject, isText, readData } from '../../src/api/read.ts';
import { Form, useAppForm, useSave } from '../../src/components/form.tsx';
import { LoadingRows } from '../../src/components/states.tsx';
import { PageHeader } from '../../src/shell/page-header.tsx';

/** What tools/copy/flows/example-route.ts answers: what this account wrote last. */
const readNote = readData(isObject<{ text: string; author: string }>({ text: isText, author: isText }));

/** Reads something of the account and changes it, the way later pages will. */
export function Page() {
  const api = useApi();
  const queries = useQueryClient();
  const note = useQuery({
    queryKey: ['example'],
    queryFn: ({ signal }) => api.get('/example', readNote, { signal }),
  });
  const save = useSave(async (values: { text: string }) => {
    queries.setQueryData(['example'], await api.send('POST', '/example', readNote, { body: values }));
  });
  const form = useAppForm({ defaultValues: { text: '' }, validators: { onSubmitAsync: save.validate } });
  return (
    <>
      <PageHeader title="留言" />
      <div className="flex max-w-88 flex-col gap-6">
        {note.data ? <p>{`${note.data.author}：${note.data.text || '还没有留言。'}`}</p> : <LoadingRows rows={1} />}
        <Form className="flex flex-col items-start gap-6" onSend={() => form.handleSubmit()}>
          <form.AppField name="text">{(field) => <field.TextField label="新留言" autoComplete="off" />}</form.AppField>
          <form.AppForm>
            <form.FormProblem />
            <form.SubmitButton
              saved={save.saved}
              labels={{ idle: '保存', working: '正在保存', done: '已保存', failed: '重试' }}
            />
          </form.AppForm>
        </Form>
      </div>
    </>
  );
}
