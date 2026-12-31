import {
  columnFilteringFeature,
  createFilteredRowModel,
  createSortedRowModel,
  globalFilteringFeature,
  rowSelectionFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowSelectionState,
} from '@tanstack/react-table';
import { cn } from 'cn';
import { ArrowDownIcon, ArrowUpIcon, ChevronRightIcon } from 'lucide-react';
import { useDeferredValue, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Checkbox } from '../../ui/checkbox.tsx';
import { Button } from '../../ui/button.tsx';
import { EmptyState, FailedState, LoadingRows } from '../states.tsx';
import { useComponentWording } from '../wording.ts';
import { emptyList, isFiltered, type ListState } from './address.ts';
import type { Column, Filter } from './column.ts';
import { ListTools } from './list-tools.tsx';
import { usePlace } from './use-place.ts';
import { useRowsInView } from './use-rows-in-view.ts';

/** Names in Chinese order, and "HK 2" before "HK 10". */
const order = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

const features = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  rowSortingFeature,
  rowSelectionFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
});

function compare(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return order.compare(String(a), String(b));
}

const wordsOf = <Row extends object>(column: Column<Row>, row: Row): string =>
  column.searchText?.(row) ?? String(column.value(row) ?? '');

/** The rows, or why there are none. */
export type Load<Row extends object> =
  | { readonly state: 'loading' }
  | { readonly state: 'failed'; readonly error: unknown; readonly retry: () => void }
  | { readonly state: 'ready'; readonly rows: readonly Row[] };

export interface DataTableProps<Row extends object> {
  /** What the list holds, for people who hear it: "Nodes". */
  readonly name: string;
  readonly load: Load<Row>;
  readonly columns: readonly Column<Row>[];
  readonly filters?: readonly Filter<Row>[];
  readonly rowId: (row: Row) => string;
  readonly rowName: (row: Row) => string;
  readonly list: ListState;
  readonly onListChange: (list: ListState) => void;
  /** Opens an item. Without it the names are plain text. */
  readonly onOpen?: (row: Row) => void;
  readonly openId?: string | null;
  /** The buttons for the rows that are selected. Without it nothing can be selected. */
  readonly selectionActions?: (rows: readonly Row[], clear: () => void) => ReactNode;
  /** What to show when there is nothing at all, which is not the same as "nothing matches". */
  readonly empty: { readonly title: string; readonly help?: string; readonly action?: ReactNode };
  readonly failedTitle: string;
}

/** Below this width a list is not a table any more. */
const phoneWidth = 600;
const tableRowHeight = 44;
const phoneRowHeight = 64;

export function DataTable<Row extends object>(props: DataTableProps<Row>) {
  const { name, load, filters = [], list, onListChange, columns, empty, failedTitle } = props;
  if (load.state === 'failed') return <FailedState title={failedTitle} error={load.error} onRetry={load.retry} />;
  if (load.state === 'ready' && load.rows.length === 0) return <EmptyState {...empty} />;
  return (
    <section
      aria-label={name}
      aria-busy={load.state === 'loading'}
      className="@container flex min-w-0 flex-1 flex-col gap-3"
    >
      <ListTools columns={columns} filters={filters} list={list} onListChange={onListChange} />
      {load.state === 'loading' ? <LoadingRows rows={8} /> : <Rows {...props} rows={load.rows} />}
    </section>
  );
}

function Rows<Row extends object>({
  name,
  rows: data,
  columns,
  filters = [],
  rowId,
  rowName,
  list,
  onListChange,
  onOpen,
  openId = null,
  selectionActions,
}: DataTableProps<Row> & { readonly rows: readonly Row[] }) {
  const wording = useComponentWording();
  const keysId = useId();
  const frame = useRef<HTMLDivElement>(null);
  const { top, width } = usePlace(frame);
  const phone = width < phoneWidth;
  const [selection, setSelection] = useState<RowSelectionState>({});
  // where the keyboard is; only this row can be reached with Tab, so a long list is one stop and not thousands
  const [active, setActive] = useState<string | null>(null);

  // typing stays quick while a long list is still being narrowed down
  const wanted = useDeferredValue(list);

  const definitions: ColumnDef<typeof features, Row>[] = [
    ...columns.map((column): ColumnDef<typeof features, Row> => ({
      id: column.id,
      // "undefined" is what TanStack Table puts last in either direction
      accessorFn: (row) => column.value(row) ?? undefined,
      sortUndefined: 'last',
      sortFn: (a, b) => compare(a.getValue(column.id), b.getValue(column.id)),
      filterFn: () => true,
    })),
    ...filters.map((filter): ColumnDef<typeof features, Row> => ({
      id: `filter:${filter.id}`,
      accessorFn: filter.value,
      filterFn: (row, id, chosen: readonly string[]) => chosen.includes(String(row.getValue(id))),
      enableGlobalFilter: false,
    })),
  ];

  const table = useTable({
    features,
    columns: definitions,
    data,
    getRowId: rowId,
    enableRowSelection: selectionActions !== undefined,
    // one look at each row is enough; the function reads all columns itself
    getColumnCanGlobalFilter: (column) => column.id === columns[0]?.id,
    globalFilterFn: (row, _id, search: string) => {
      const words = columns.map((column) => wordsOf(column, row.original).toLowerCase());
      return search.split(/\s+/).every((part) => words.some((text) => text.includes(part)));
    },
    state: {
      globalFilter: wanted.search.trim().toLowerCase() || undefined,
      columnFilters: filters.flatMap((filter) => {
        const chosen = wanted.filters[filter.id] ?? [];
        return chosen.length > 0 ? [{ id: `filter:${filter.id}`, value: chosen }] : [];
      }),
      sorting: wanted.sort ? [{ id: wanted.sort.column, desc: wanted.sort.descending }] : [],
      rowSelection: selection,
    },
    onRowSelectionChange: setSelection,
  });

  const rows = table.getRowModel().rows;
  const chosen = rows.filter((row) => selection[row.id] === true);
  const hidden = data.length - rows.length;
  const reachable = rows.some((row) => row.id === active) ? active : (rows[0]?.id ?? null);

  const view = useRowsInView({
    count: rows.length,
    rowHeight: phone ? phoneRowHeight : tableRowHeight,
    // the header of the table is as high as a row
    offset: top + (phone ? 0 : tableRowHeight),
    keyOf: (index) => rows[index]?.id ?? String(index),
  });

  /** Moves the keyboard to another row, to the same control as before. The row may not be on the page yet. */
  const goTo = (index: number, control: string): void => {
    const row = rows[Math.max(0, Math.min(index, rows.length - 1))];
    if (!row) return;
    setActive(row.id);
    view.scrollTo(rows.indexOf(row));
    let tries = 0;
    const focus = (): void => {
      const target = frame.current?.querySelector<HTMLElement>(
        `[data-row="${CSS.escape(row.id)}"] [data-control="${control}"]`,
      );
      if (target) target.focus({ preventScroll: true });
      else if (tries++ < 20) requestAnimationFrame(focus);
    };
    requestAnimationFrame(focus);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.altKey || event.ctrlKey || event.metaKey || !(event.target instanceof HTMLElement)) return;
    const control = event.target.dataset['control'];
    const id = event.target.closest<HTMLElement>('[data-row]')?.dataset['row'];
    if (control === undefined || id === undefined) return;
    const index = rows.findIndex((row) => row.id === id);
    const page = Math.max(1, Math.floor(window.innerHeight / tableRowHeight) - 4);
    const steps: Record<string, number> = {
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      PageDown: index + page,
      PageUp: index - page,
      Home: 0,
      End: rows.length - 1,
    };
    const next = steps[event.key];
    if (next !== undefined) {
      event.preventDefault();
      goTo(next, control);
    } else if (event.key === 'x' && selectionActions) {
      event.preventDefault();
      rows[index]?.toggleSelected();
    }
  };

  const parts: RowParts<Row> = {
    columns: phone ? columns : columns.filter((column) => column.fromWidth === undefined || width >= column.fromWidth),
    rows: view.rows.flatMap(({ index, key }) => {
      const row = rows[index];
      if (!row) return [];
      return [{ index, key, id: row.id, item: row.original, selected: selection[row.id] === true }];
    }),
    before: view.before,
    after: view.after,
    measure: view.measure,
    reachable,
    openId,
    rowName,
    onOpen,
    onReach: setActive,
    onSelect: selectionActions
      ? (id, selected) => {
          setSelection((now) => {
            const others = Object.entries(now).filter(([other]) => other !== id);
            return Object.fromEntries(selected ? [...others, [id, true]] : others);
          });
        }
      : undefined,
  };

  return (
    <div className="flex flex-col gap-3" onKeyDown={onKeyDown}>
      <p id={keysId} className="sr-only">
        {wording.table.keys}
      </p>
      <div ref={frame} className={cn(phone && 'border-t')}>
        {rows.length === 0 ? (
          <EmptyState title={wording.table.noMatch} help={wording.table.noMatchHelp} />
        ) : phone ? (
          <PhoneRows {...parts} name={name} />
        ) : (
          <TableRows
            {...parts}
            name={name}
            keysId={keysId}
            total={rows.length}
            list={list}
            onListChange={onListChange}
            allSelected={chosen.length === rows.length ? true : chosen.length > 0 ? 'some' : false}
            onSelectAll={(selected) => {
              setSelection(selected ? Object.fromEntries(rows.map((row) => [row.id, true])) : {});
            }}
          />
        )}
      </div>
      <p role="status" className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
        <span>{wording.table.count(rows.length)}</span>
        {hidden > 0 && isFiltered(list) && (
          <>
            <span>{wording.table.hidden(hidden)}</span>
            <Button
              variant="link"
              className="h-auto px-0"
              onClick={() => {
                onListChange({ ...emptyList, sort: list.sort });
              }}
            >
              {wording.table.clearFilters}
            </Button>
          </>
        )}
      </p>
      {selectionActions && chosen.length > 0 && (
        <div
          role="group"
          aria-label={wording.table.actions}
          className="sticky bottom-[calc(var(--bottom-menu,0px)+1rem)] z-30 mx-auto flex max-w-full flex-wrap items-center gap-2 rounded-xl border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md"
        >
          <span role="status" className="px-1 font-medium tabular-nums">
            {wording.table.selected(chosen.length)}
          </span>
          {selectionActions(
            chosen.map((row) => row.original),
            () => {
              setSelection({});
            },
          )}
          <Button
            variant="ghost"
            onClick={() => {
              setSelection({});
            }}
          >
            {wording.table.clearSelection}
          </Button>
        </div>
      )}
    </div>
  );
}

interface RowParts<Row extends object> {
  readonly columns: readonly Column<Row>[];
  readonly rows: readonly {
    readonly index: number;
    readonly key: string;
    readonly id: string;
    readonly item: Row;
    readonly selected: boolean;
  }[];
  readonly before: number;
  readonly after: number;
  readonly measure: (element: Element | null) => void;
  readonly reachable: string | null;
  readonly openId: string | null;
  readonly rowName: (row: Row) => string;
  readonly onOpen: ((row: Row) => void) | undefined;
  readonly onReach: (id: string) => void;
  readonly onSelect: ((id: string, selected: boolean) => void) | undefined;
}

const show = <Row extends object>(column: Column<Row>, row: Row): ReactNode =>
  column.cell ? column.cell(row) : (column.value(row) ?? '–');

function TableRows<Row extends object>({
  name,
  keysId,
  total,
  columns,
  rows,
  before,
  after,
  measure,
  reachable,
  openId,
  rowName,
  onOpen,
  onReach,
  onSelect,
  list,
  onListChange,
  allSelected,
  onSelectAll,
}: RowParts<Row> & {
  readonly name: string;
  readonly keysId: string;
  readonly total: number;
  readonly list: ListState;
  readonly onListChange: (list: ListState) => void;
  readonly allSelected: boolean | 'some';
  readonly onSelectAll: (selected: boolean) => void;
}) {
  const wording = useComponentWording();
  const span = columns.length + (onSelect ? 1 : 0);
  return (
    <table
      aria-label={name}
      aria-describedby={keysId}
      // the header counts as a row; the rows that are not on the page count too
      aria-rowcount={total + 1}
      className="w-full table-fixed border-separate border-spacing-0 text-sm"
    >
      <colgroup>
        {onSelect && <col style={{ width: '2.5rem' }} />}
        {columns.map((column) => (
          <col key={column.id} style={{ width: column.width }} />
        ))}
      </colgroup>
      <thead>
        <tr aria-rowindex={1}>
          {onSelect && (
            <th scope="col" className="sticky top-0 z-20 h-11 border-b bg-background pl-2 text-left">
              <Checkbox
                aria-label={wording.table.selectAll}
                checked={allSelected === true}
                indeterminate={allSelected === 'some'}
                onCheckedChange={onSelectAll}
              />
            </th>
          )}
          {columns.map((column) => (
            <HeaderCell key={column.id} column={column} list={list} onListChange={onListChange} />
          ))}
        </tr>
      </thead>
      <tbody>
        {before > 0 && <Gap height={before} span={span} />}
        {rows.map(({ index, key, id, item, selected }) => {
          const reach = id === reachable ? 0 : -1;
          return (
            <tr
              key={key}
              ref={measure}
              data-index={index}
              data-row={id}
              aria-rowindex={index + 2}
              data-selected={selected || undefined}
              data-current={id === openId || undefined}
              onFocus={() => {
                onReach(id);
              }}
              className="group/row hover:bg-muted/50 data-current:bg-muted data-selected:bg-muted"
            >
              {onSelect && (
                <td className="h-11 border-b pl-2">
                  <Checkbox
                    data-control="select"
                    tabIndex={reach}
                    aria-label={wording.table.selectRow(rowName(item))}
                    checked={selected}
                    onCheckedChange={(next) => {
                      onSelect(id, next);
                    }}
                  />
                </td>
              )}
              {columns.map((column, place) => {
                const content = show(column, item);
                const look = cn('h-11 truncate border-b px-2', column.numeric && 'text-right tabular-nums');
                if (place > 0) {
                  return (
                    <td key={column.id} className={look}>
                      {content}
                    </td>
                  );
                }
                return (
                  <th key={column.id} scope="row" className={cn(look, 'text-left font-medium')}>
                    {onOpen ? (
                      <button
                        type="button"
                        data-control="open"
                        tabIndex={reach}
                        aria-current={id === openId || undefined}
                        className="max-w-full truncate rounded-sm outline-none hover:underline hover:underline-offset-4 focus-visible:ring-3 focus-visible:ring-ring/50"
                        onClick={() => {
                          onOpen(item);
                        }}
                      >
                        {content}
                      </button>
                    ) : (
                      content
                    )}
                  </th>
                );
              })}
            </tr>
          );
        })}
        {after > 0 && <Gap height={after} span={span} />}
      </tbody>
    </table>
  );
}

/** Stands for the rows that are not on the page, so that the scroll bar is right. */
function Gap({ height, span }: { readonly height: number; readonly span: number }) {
  return (
    <tr aria-hidden>
      <td colSpan={span} style={{ height, padding: 0 }} />
    </tr>
  );
}

function HeaderCell<Row extends object>({
  column,
  list,
  onListChange,
}: {
  readonly column: Column<Row>;
  readonly list: ListState;
  readonly onListChange: (list: ListState) => void;
}) {
  const sorted = list.sort?.column === column.id ? list.sort : null;
  const Arrow = sorted?.descending ? ArrowDownIcon : ArrowUpIcon;
  return (
    <th
      scope="col"
      aria-sort={sorted ? (sorted.descending ? 'descending' : 'ascending') : undefined}
      className={cn(
        'sticky top-0 z-20 h-11 border-b bg-background px-2 text-left font-normal text-muted-foreground',
        column.numeric && 'text-right',
      )}
    >
      {column.sortable ? (
        <button
          type="button"
          className={cn(
            'inline-flex max-w-full items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50',
            sorted && 'text-foreground',
          )}
          onClick={() => {
            // up, down, then the usual order again
            const next = !sorted
              ? { column: column.id, descending: false }
              : sorted.descending
                ? null
                : { column: column.id, descending: true };
            onListChange({ ...list, sort: next });
          }}
        >
          <span className="truncate">{column.header}</span>
          {sorted && <Arrow aria-hidden className="size-3.5 shrink-0" />}
        </button>
      ) : (
        <span className="truncate">{column.header}</span>
      )}
    </th>
  );
}

/** On a phone each item is two lines: its name and state, then the few facts that matter at a glance. */
function PhoneRows<Row extends object>({
  name,
  columns,
  rows,
  before,
  after,
  measure,
  reachable,
  openId,
  rowName,
  onOpen,
  onReach,
  onSelect,
}: RowParts<Row> & { readonly name: string }) {
  const wording = useComponentWording();
  const title = columns.find((column) => column.phone === 'title') ?? columns[0];
  const state = columns.find((column) => column.phone === 'state');
  const details = columns.filter((column) => column.phone === 'detail');
  return (
    <ul aria-label={name} style={{ paddingTop: before, paddingBottom: after }}>
      {rows.map(({ index, key, id, item, selected }) => {
        const reach = id === reachable ? 0 : -1;
        const facts = details.flatMap((column) => {
          const text = column.phoneText ? column.phoneText(item) : column.value(item);
          return text === null ? [] : [String(text)];
        });
        const lines = (
          <>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="flex items-center justify-between gap-3">
                <span className="truncate font-medium">{title && show(title, item)}</span>
                {state && <span className="shrink-0">{show(state, item)}</span>}
              </span>
              {facts.length > 0 && (
                <span className="truncate text-sm text-muted-foreground tabular-nums">{facts.join(' · ')}</span>
              )}
            </span>
            {onOpen && <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
          </>
        );
        return (
          <li
            key={key}
            ref={measure}
            data-index={index}
            data-row={id}
            data-selected={selected || undefined}
            data-current={id === openId || undefined}
            onFocus={() => {
              onReach(id);
            }}
            className="flex min-h-16 items-center border-b data-current:bg-muted data-selected:bg-muted"
          >
            {onSelect && (
              <label className="flex size-11 shrink-0 items-center justify-center">
                <Checkbox
                  data-control="select"
                  tabIndex={reach}
                  aria-label={wording.table.selectRow(rowName(item))}
                  checked={selected}
                  onCheckedChange={(next) => {
                    onSelect(id, next);
                  }}
                />
              </label>
            )}
            {onOpen ? (
              <button
                type="button"
                data-control="open"
                tabIndex={reach}
                aria-current={id === openId || undefined}
                className="flex min-w-0 flex-1 items-center gap-2 self-stretch rounded-sm px-1 py-2.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                onClick={() => {
                  onOpen(item);
                }}
              >
                {lines}
              </button>
            ) : (
              <div className="flex min-w-0 flex-1 items-center gap-2 px-1 py-2.5">{lines}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
