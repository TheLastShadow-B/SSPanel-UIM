import { cn } from 'cn';
import { useEffect, useId, useState, type ReactNode, type RefObject } from 'react';
import ChevronDown from 'reicon-react/icons/ChevronDown';
import ChevronUp from 'reicon-react/icons/ChevronUp';
import Search from 'reicon-react/icons/Search';
import { Button } from '../../ui/button.tsx';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../../ui/dropdown-menu.tsx';
import { Input } from '../../ui/input.tsx';
import { Icon } from '../icon.tsx';
import { useComponentWording } from '../wording.ts';
import { isFiltered, type ListState } from './address.ts';
import type { Column, Filter } from './column.ts';

const usual = 'usual';

/**
 * What stands above a list: the search, a menu for each filter, and on a phone the order. The filters come up when
 * somebody is at work here, and stay while one of them is in use. A phone has no room for them: there they and the
 * order are behind one button, which says how many of them are in use.
 */
export function ListTools<Row extends object>({
  columns,
  filters,
  list,
  onListChange,
  search,
  children,
}: {
  readonly columns: readonly Column<Row>[];
  readonly filters: readonly Filter<Row>[];
  readonly list: ListState;
  readonly onListChange: (list: ListState) => void;
  /** The field of the search, for what leads the keyboard there. */
  readonly search: RefObject<HTMLInputElement | null>;
  readonly children?: ReactNode;
}) {
  const wording = useComponentWording();
  const menusId = useId();
  const [isOpen, setIsOpen] = useState(false);

  // "/" goes to the search from anywhere on the page, unless somebody is typing
  useEffect(() => {
    const listen = (event: KeyboardEvent): void => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const { target } = event;
      if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable], [role="dialog"]'))
        return;
      event.preventDefault();
      search.current?.focus();
    };
    document.addEventListener('keydown', listen);
    return () => {
      document.removeEventListener('keydown', listen);
    };
  }, [search]);

  const sortable = columns.filter((column) => column.sortable);
  const order = list.sort ? `${list.sort.descending ? '-' : ''}${list.sort.column}` : usual;
  const sorted = sortable.find((column) => column.id === list.sort?.column);
  const inUse = filters.filter(({ id }) => (list.filters[id] ?? []).length > 0).length + (sorted ? 1 : 0);

  return (
    <div className="reveal-area flex flex-wrap items-center gap-2" data-busy={isFiltered(list) || undefined}>
      <div className="relative flex min-w-32 flex-1 items-center @min-[600px]:max-w-72 @min-[600px]:min-w-40">
        <Icon of={Search} className="absolute left-3 text-muted-foreground" />
        <Input
          ref={search}
          type="search"
          aria-label={wording.table.search}
          placeholder={wording.table.search}
          maxLength={100}
          className="pl-10"
          value={list.search}
          onChange={(event) => {
            onListChange({ ...list, search: event.target.value });
          }}
        />
      </div>
      {filters.length > 0 && (
        <Button
          variant="ghost"
          aria-expanded={isOpen}
          aria-controls={menusId}
          // what is in use is always seen, also where a pointer has to come near for the rest
          className={cn('pr-1 pl-3 @min-[600px]:hidden', inUse === 0 && 'reveal')}
          onClick={() => {
            setIsOpen(!isOpen);
          }}
        >
          {wording.table.filterAndSort}
          {inUse > 0 && <span className="text-primary">{wording.table.chosen(inUse)}</span>}
          <Icon of={isOpen ? ChevronUp : ChevronDown} className="text-muted-foreground" />
        </Button>
      )}
      <div
        id={menusId}
        className={cn(
          'order-last -ml-3 min-w-0 grow basis-full flex-wrap items-center @min-[600px]:order-none @min-[600px]:ml-0 @min-[600px]:flex @min-[600px]:basis-auto',
          isOpen || filters.length === 0 ? 'flex' : 'hidden',
        )}
      >
        {filters.map((filter) => {
          const chosen = list.filters[filter.id] ?? [];
          const words = filter.options.filter(({ value }) => chosen.includes(value)).map(({ label }) => label);
          // many of them would be wider than a phone
          const shown = words.length > 2 ? wording.table.chosen(words.length) : words.join(', ');
          return (
            <DropdownMenu key={filter.id}>
              <DropdownMenuTrigger
                render={<Button variant="ghost" className="reveal pr-1 pl-3 @min-[800px]:pr-3 @min-[800px]:pl-4" />}
              >
                {filter.label}
                {words.length > 0 && <span className="text-primary">{shown}</span>}
                <span className="sr-only">{wording.table.filter}</span>
                <Icon of={ChevronDown} className="text-muted-foreground" />
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {filter.options.map((option) => (
                  <DropdownMenuCheckboxItem
                    key={option.value}
                    checked={chosen.includes(option.value)}
                    closeOnClick={false}
                    onCheckedChange={(checked) => {
                      const next = checked
                        ? [...chosen, option.value]
                        : chosen.filter((value) => value !== option.value);
                      onListChange({ ...list, filters: { ...list.filters, [filter.id]: next } });
                    }}
                  >
                    {option.label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        })}
        {sortable.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" className="reveal pr-1 pl-3 @min-[600px]:hidden" />}>
              {wording.table.sortBy}
              {sorted && (
                <span className="text-primary">
                  {wording.table[list.sort?.descending ? 'descending' : 'ascending'](sorted.header)}
                </span>
              )}
              <Icon of={ChevronDown} className="text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuRadioGroup
                value={order}
                onValueChange={(next: string) => {
                  const column = next.replace(/^-/, '');
                  onListChange({
                    ...list,
                    sort: next === usual ? null : { column, descending: next.startsWith('-') },
                  });
                }}
              >
                {/* an order is one choice, and the list is seen at once; a filter can have several, so its menu stays */}
                <DropdownMenuRadioItem value={usual} closeOnClick>
                  {wording.table.sortDefault}
                </DropdownMenuRadioItem>
                {sortable.flatMap((column) => [
                  <DropdownMenuRadioItem key={column.id} value={column.id} closeOnClick>
                    {wording.table.ascending(column.header)}
                  </DropdownMenuRadioItem>,
                  <DropdownMenuRadioItem key={`-${column.id}`} value={`-${column.id}`} closeOnClick>
                    {wording.table.descending(column.header)}
                  </DropdownMenuRadioItem>,
                ])}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {children}
    </div>
  );
}
