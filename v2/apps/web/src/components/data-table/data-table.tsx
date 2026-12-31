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
import { useDeferredValue, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import ArrowDown from 'reicon-react/icons/ArrowDown';
import ArrowUp from 'reicon-react/icons/ArrowUp';
import More from 'reicon-react/icons/More';
import { Checkbox } from '../../ui/checkbox.tsx';
import { Button } from '../../ui/button.tsx';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '../../ui/dropdown-menu.tsx';
import { Icon } from '../icon.tsx';
import { EmptyState, FailedState, LoadingRows } from '../states.tsx';
import { useComponentWording } from '../wording.ts';
import { emptyList, isFiltered, type ListState } from './address.ts';
import type { Column, Filter } from './column.ts';
import { keepFocus } from './keep-focus.ts';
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
  /** The menu of one row, for what does not need the item to be open. A phone does not show it: the open item must. */
  readonly rowMenu?: (row: Row) => ReactNode;
  /** What to show when there is nothing at all, which is not the same as "nothing matches". */
  readonly empty: { readonly title: string; readonly action?: ReactNode };
  readonly failedTitle: string;
}

/** Below this width a list is not a table any more. */
const phoneWidth = 600;
const headerHeight = 44;
const tableRowHeight = 52;
const phoneRowHeight = 56;

export function DataTable<Row extends object>(props: DataTableProps<Row>) {
  const { name, load, filters = [], list, onListChange, columns, empty, failedTitle } = props;
  const wording = useComponentWording();
  // the boxes are on the page because somebody asked for them, not because a pointer is near
  const [choosing, setChoosing] = useState(false);
  if (load.state === 'failed') return <FailedState title={failedTitle} error={load.error} onRetry={load.retry} />;
  if (load.state === 'ready' && load.rows.length === 0) return <EmptyState {...empty} />;
  return (
    <section
      aria-label={name}
      aria-busy={load.state === 'loading'}
      className="@container flex min-w-0 flex-1 flex-col gap-6"
    >
      <ListTools columns={columns} filters={filters} list={list} onListChange={onListChange}>
        {props.selectionActions && !choosing && (
          <Button
            variant="ghost"
            className="-mr-5 ml-auto hidden touch:inline-flex"
            onClick={() => {
              setChoosing(true);
            }}
          >
            {wording.table.select}
          </Button>
        )}
      </ListTools>
      {load.state === 'loading' ? (
        <LoadingRows rows={8} />
      ) : (
        <Rows {...props} rows={load.rows} choosing={choosing} onChoosingChange={setChoosing} />
      )}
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
  rowMenu,
  choosing,
  onChoosingChange,
}: DataTableProps<Row> & {
  readonly rows: readonly Row[];
  readonly choosing: boolean;
  readonly onChoosingChange: (choosing: boolean) => void;
}) {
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
    offset: top + (phone ? 0 : headerHeight),
    keep: rows.findIndex((row) => row.id === reachable),
    keyOf: (index) => rows[index]?.id ?? String(index),
  });

  // ends the move before, when the next one begins
  const endMove = useRef<() => void>(() => undefined);

  /** Moves the keyboard to another row, to the same control as before. The row may not be on the page yet. */
  const goTo = (index: number, control: string): void => {
    const place = Math.max(0, Math.min(index, rows.length - 1));
    const row = rows[place];
    if (!row) return;
    setActive(row.id);
    view.scrollTo(place);
    endMove.current();
    endMove.current = keepFocus(
      () => frame.current?.querySelector(`[data-row="${CSS.escape(row.id)}"] [data-control="${control}"]`),
      () => {
        view.scrollTo(place);
      },
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    // the button of a row's menu opens it with the arrow keys
    if (event.defaultPrevented) return;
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
    rows: view.rows.flatMap(({ index, key, gap }) => {
      const row = rows[index];
      if (!row) return [];
      return [{ index, key, gap, id: row.id, item: row.original, selected: selection[row.id] === true }];
    }),
    after: view.after,
    measure: view.measure,
    reachable,
    openId,
    rowName,
    onOpen,
    onReach: setActive,
    rowMenu,
    showBoxes: choosing || chosen.length > 0,
    onSelect: selectionActions
      ? (id, selected) => {
          setSelection((now) => {
            const others = Object.entries(now).filter(([other]) => other !== id);
            return Object.fromEntries(selected ? [...others, [id, true]] : others);
          });
        }
      : undefined,
  };

  const stop = (): void => {
    setSelection({});
    onChoosingChange(false);
  };

  return (
    <div className="flex flex-col gap-6" onKeyDown={onKeyDown}>
      <p id={keysId} className="sr-only">
        {wording.table.keys}
      </p>
      {/* the boxes stand in the margin of the page, so that the names line up with its title */}
      <div ref={frame} className={cn(selectionActions && 'lg:-ml-10', rowMenu && 'lg:-mr-10')}>
        {rows.length === 0 ? (
          <EmptyState title={wording.table.noMatch} />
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
      <p role="status" className="flex min-h-10 flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
        <span className="sr-only">{wording.table.count(rows.length)}</span>
        {hidden > 0 && isFiltered(list) && (
          <>
            <span>{wording.table.hidden(hidden)}</span>
            <Button
              variant="link"
              className="px-0"
              onClick={() => {
                onListChange({ ...emptyList, sort: list.sort });
              }}
            >
              {wording.table.clearFilters}
            </Button>
          </>
        )}
      </p>
      {selectionActions && (choosing || chosen.length > 0) && (
        <div
          role="group"
          aria-label={wording.table.actions}
          className="sticky bottom-[calc(var(--bottom-menu,0px)+1rem)] z-30 mx-auto flex max-w-full items-center gap-1 rounded-xl bg-popover p-2 text-sm shadow-float"
        >
          <span role="status" className="px-4 font-medium whitespace-nowrap tabular-nums">
            {wording.table.selected(chosen.length)}
          </span>
          {chosen.length > 0 &&
            selectionActions(
              chosen.map((row) => row.original),
              stop,
            )}
          <Button variant="ghost" onClick={stop}>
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
    readonly gap: number;
    readonly id: string;
    readonly item: Row;
    readonly selected: boolean;
  }[];
  readonly after: number;
  readonly measure: (element: Element | null) => void;
  readonly reachable: string | null;
  readonly openId: string | null;
  readonly rowName: (row: Row) => string;
  readonly onOpen: ((row: Row) => void) | undefined;
  readonly onReach: (id: string) => void;
  readonly onSelect: ((id: string, selected: boolean) => void) | undefined;
  readonly rowMenu: ((row: Row) => ReactNode) | undefined;
  /** The boxes of all rows are seen, not only that of the row under the pointer. */
  readonly showBoxes: boolean;
}

const show = <Row extends object>(column: Column<Row>, row: Row): ReactNode =>
  column.cell ? column.cell(row) : (column.value(row) ?? '–');

function TableRows<Row extends object>({
  name,
  keysId,
  total,
  columns,
  rows,
  after,
  measure,
  reachable,
  openId,
  rowName,
  onOpen,
  onReach,
  onSelect,
  rowMenu,
  showBoxes,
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
  const span = columns.length + (onSelect ? 1 : 0) + (rowMenu ? 1 : 0);
  return (
    <table
      aria-label={name}
      aria-describedby={keysId}
      // the header counts as a row; the rows that are not on the page count too
      aria-rowcount={total + 1}
      className="w-full table-fixed border-separate border-spacing-0 text-sm"
    >
      <colgroup>
        {onSelect && <col className="w-10" />}
        {columns.map((column) => (
          <col key={column.id} style={{ width: column.width }} />
        ))}
        {rowMenu && <col className="w-10" />}
      </colgroup>
      <thead>
        <tr aria-rowindex={1} className="reveal-area" data-busy={showBoxes || undefined}>
          {onSelect && (
            <th scope="col" className="sticky top-0 z-20 h-11 bg-background pr-2 pl-2 text-left">
              <Checkbox
                className="reveal"
                aria-label={wording.table.selectAll}
                checked={allSelected === true}
                indeterminate={allSelected === 'some'}
                onCheckedChange={onSelectAll}
              />
            </th>
          )}
          {columns.map((column) => (
            <HeaderCell
              key={column.id}
              column={column}
              // the names line up with the title of the page
              flushLeft={onSelect !== undefined && column === columns[0]}
              flushRight={rowMenu !== undefined && column === columns.at(-1)}
              list={list}
              onListChange={onListChange}
            />
          ))}
          {rowMenu && <td className="sticky top-0 z-20 h-11 bg-background" />}
        </tr>
      </thead>
      <tbody>
        {rows.flatMap(({ index, key, gap, id, item, selected }) => {
          const reach = id === reachable ? 0 : -1;
          const line = (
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
              // for the pointer the whole row is the button; the keyboard has the one around the name
              onClick={
                onOpen &&
                whenBeside(() => {
                  onOpen(item);
                })
              }
              className={cn(
                'reveal-area hover:*:bg-muted data-current:*:bg-muted data-selected:*:bg-muted',
                onOpen && 'cursor-pointer',
              )}
            >
              {onSelect && (
                <td className="h-13 rounded-l-md pr-2 pl-2">
                  <Checkbox
                    className={cn(!showBoxes && 'reveal')}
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
                const look = cn(
                  'h-13 px-2',
                  !onSelect && 'first:rounded-l-md first:pl-4',
                  rowMenu ? place === columns.length - 1 && 'pr-0' : 'last:rounded-r-md last:pr-4',
                  column.numeric && 'text-right tabular-nums',
                );
                if (place > 0) {
                  return (
                    <td key={column.id} className={cn(look, 'truncate text-muted-foreground')}>
                      {content}
                    </td>
                  );
                }
                return (
                  <th key={column.id} scope="row" className={cn(look, 'text-left font-medium', onSelect && 'pl-0')}>
                    {onOpen ? (
                      <button
                        type="button"
                        data-control="open"
                        tabIndex={reach}
                        aria-current={id === openId || undefined}
                        className="block max-w-full cursor-pointer truncate rounded-sm aria-[current]:text-primary"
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
              {rowMenu && (
                <td className="h-13 rounded-r-md p-0">
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      data-control="menu"
                      tabIndex={reach}
                      aria-label={wording.table.rowActions(rowName(item))}
                      render={<Button variant="ghost" size="icon" className="reveal hover:bg-muted-strong" />}
                    >
                      <Icon of={More} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">{rowMenu(item)}</DropdownMenuContent>
                  </DropdownMenu>
                </td>
              )}
            </tr>
          );
          return gap > 0 ? [<Gap key={`${key}:gap`} height={gap} span={span} />, line] : [line];
        })}
        {after > 0 && <Gap height={after} span={span} />}
      </tbody>
    </table>
  );
}

/** A click on a row counts for the row unless it was meant for something in it. The menu of a row is not in it. */
const whenBeside =
  (act: () => void) =>
  (event: MouseEvent<HTMLElement>): void => {
    const { target, currentTarget } = event;
    if (!(target instanceof Element) || !currentTarget.contains(target)) return;
    if (target.closest('button, a, input, label, [role="checkbox"]')) return;
    act();
  };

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
  flushLeft,
  flushRight,
  list,
  onListChange,
}: {
  readonly column: Column<Row>;
  /** Without a margin at that side. */
  readonly flushLeft: boolean;
  readonly flushRight: boolean;
  readonly list: ListState;
  readonly onListChange: (list: ListState) => void;
}) {
  const sorted = list.sort?.column === column.id ? list.sort : null;
  return (
    <th
      scope="col"
      aria-sort={sorted ? (sorted.descending ? 'descending' : 'ascending') : undefined}
      className={cn(
        'sticky top-0 z-20 h-11 bg-background px-2 text-left font-normal text-muted-foreground',
        flushLeft && 'pl-0',
        flushRight && 'pr-0',
        column.numeric && 'text-right',
      )}
    >
      {column.sortable ? (
        <button
          type="button"
          className={cn(
            'inline-flex h-10 max-w-full cursor-pointer items-center rounded-sm hover:text-foreground',
            // the arrow stands before the word of a column of numbers, so that word and numbers stay in line
            column.numeric && 'flex-row-reverse',
            sorted && 'font-medium text-foreground',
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
          {sorted && <Icon of={sorted.descending ? ArrowDown : ArrowUp} />}
        </button>
      ) : (
        <span className="truncate">{column.header}</span>
      )}
    </th>
  );
}

/** On a phone each item is one line: its name, its state, and the one fact that matters at a glance. */
function PhoneRows<Row extends object>({
  name,
  columns,
  rows,
  after,
  measure,
  reachable,
  openId,
  rowName,
  onOpen,
  onReach,
  onSelect,
  showBoxes,
}: RowParts<Row> & { readonly name: string }) {
  const wording = useComponentWording();
  const title = columns.find((column) => column.phone === 'title') ?? columns[0];
  const state = columns.find((column) => column.phone === 'state');
  const detail = columns.find((column) => column.phone === 'detail');
  return (
    <ul aria-label={name} style={{ paddingBottom: after }}>
      {rows.map(({ index, key, gap, id, item, selected }) => {
        const reach = id === reachable ? 0 : -1;
        const parts = (
          <>
            <span className="min-w-0 flex-1 truncate font-medium">{title && show(title, item)}</span>
            {state && <span className="w-24 shrink-0">{show(state, item)}</span>}
            {detail && (
              <span className="w-14 shrink-0 text-right text-muted-foreground tabular-nums">
                {detail.phoneText ? detail.phoneText(item) : show(detail, item)}
              </span>
            )}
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
            style={{ marginTop: gap }}
            className="flex min-h-14 items-center gap-2"
          >
            {onSelect && showBoxes && (
              <Checkbox
                data-control="select"
                tabIndex={reach}
                aria-label={wording.table.selectRow(rowName(item))}
                checked={selected}
                onCheckedChange={(next) => {
                  onSelect(id, next);
                }}
              />
            )}
            {onOpen ? (
              <button
                type="button"
                data-control="open"
                tabIndex={reach}
                aria-current={id === openId || undefined}
                className="flex min-w-0 flex-1 items-center gap-2 self-stretch rounded-sm text-left"
                onClick={() => {
                  onOpen(item);
                }}
              >
                {parts}
              </button>
            ) : (
              <div className="flex min-w-0 flex-1 items-center gap-2">{parts}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
